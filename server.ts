import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { generateMap } from './src/shared/mapGen.ts';
import {
  ALLOWED_EMOTES,
  ALLOWED_QUICK_MESSAGES,
  type ActiveRaceEvent,
  type BubbleKind,
  type CarType,
  type ClientMessage,
  type ClosestFinishInfo,
  type GameMap,
  type GameMode,
  type PlayerInfo,
  type PlayerRole,
  type RaceEventType,
  type RaceResultsSummary,
  type RoomPhase,
  type RoomSnapshot,
  type ServerMessage,
  type TeamId,
} from './src/shared/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS_PER_ROOM = 8;
const PREVIEW_DURATION_MS = 10_000;
const POST_FIRST_FINISH_GRACE_MS = 45_000;
const PHOTO_FINISH_THRESHOLD_MS = 1500;

const EVENT_CONFIG: Record<
  RaceEventType,
  { label: string; description: string; durationMs: number }
> = {
  fog: { label: 'Dense Fog', description: 'Low visibility ahead!', durationMs: 9000 },
  low_grip: { label: 'Low Grip', description: 'Slippery roads — steer smooth!', durationMs: 8000 },
  speed_boost: { label: 'Turbo Surge', description: 'Speed boost for everyone!', durationMs: 7000 },
  reverse_controls: {
    label: 'Reverse Controls',
    description: 'Left & Right flipped!',
    durationMs: 6000,
  },
};

const WINNER_TITLES = [
  'The Road King!',
  'Nobody Can Catch You!',
  'Turbo Legend on Wheels!',
  'Official Shortcut Genius!',
  'Born for the Checkered Flag!',
  'Speed Limit? Never Heard of It!',
  'Asphalt Wizard!',
];

const PHOTO_FINISH_TITLES = [
  'Won by a Bumper!',
  'Blink and You Missed It!',
  'Heart-Stopping Photo Finish!',
];

interface ServerPlayer extends PlayerInfo {
  ws: WebSocket | null;
  disconnectTimer?: ReturnType<typeof setTimeout>;
  lastBubbleSentAt?: number;
}

interface ServerRoom {
  code: string;
  isPublic: boolean;
  gameMode: GameMode;
  phase: RoomPhase;
  players: Map<string, ServerPlayer>;
  map: GameMap | null;
  previewEndsAt: number | null;
  raceStartedAt: number | null;
  roundEndsAt: number | null;
  roundNumber: number;
  finishCounter: number;
  activeEvent: ActiveRaceEvent | null;
  nextEventAt: number | null;
  lastEventType: RaceEventType | null;
  resultsSummary: RaceResultsSummary | null;
}

const rooms = new Map<string, ServerRoom>();
const socketMeta = new Map<WebSocket, { playerId: string; roomCode: string }>();

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Math.floor(10000 + Math.random() * 89999));
}

function makePlayerId(): string {
  return `p_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function sanitizeName(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 16);
  return cleaned || 'Racer';
}

function sanitizeCarType(raw?: string): CarType {
  if (raw === 'open' || raw === 'muscle' || raw === 'buggy') return raw;
  return 'sport';
}

function serializePlayer(p: ServerPlayer): PlayerInfo {
  return {
    id: p.id,
    name: p.name,
    colorId: p.colorId,
    carType: p.carType ?? 'sport',
    team: p.team ?? 'A',
    role: p.role ?? 'driver',
    isHost: p.isHost,
    ready: p.ready,
    connected: p.connected,
    x: p.x,
    y: p.y,
    angle: p.angle,
    speed: p.speed,
    checkpointHit: p.checkpointHit,
    finishedAt: p.finishedAt,
    finishTimeMs: p.finishTimeMs,
    rank: p.rank,
    honkUntil: p.honkUntil,
    bubbleText: p.bubbleText,
    bubbleKind: p.bubbleKind,
    bubbleUntil: p.bubbleUntil,
  };
}

function serializeRoom(room: ServerRoom): RoomSnapshot {
  return {
    code: room.code,
    isPublic: room.isPublic,
    gameMode: room.gameMode,
    phase: room.phase,
    players: Array.from(room.players.values()).map(serializePlayer),
    map: room.map,
    previewEndsAt: room.previewEndsAt,
    raceStartedAt: room.raceStartedAt,
    roundEndsAt: room.roundEndsAt,
    serverNow: Date.now(),
    roundNumber: room.roundNumber,
    activeEvent: room.activeEvent,
    resultsSummary: room.resultsSummary,
  };
}

function send(ws: WebSocket | null, msg: ServerMessage) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoomState(room: ServerRoom) {
  const payload = JSON.stringify({ type: 'room:state', room: serializeRoom(room) } satisfies ServerMessage);
  for (const p of room.players.values()) {
    if (p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(payload);
    }
  }
}

function broadcastMessage(room: ServerRoom, msg: ServerMessage) {
  const payload = JSON.stringify(msg);
  for (const p of room.players.values()) {
    if (p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(payload);
    }
  }
}

function assignHostIfNeeded(room: ServerRoom) {
  const list = Array.from(room.players.values());
  if (list.length === 0) return;
  const hasConnectedHost = list.some((p) => p.isHost && p.connected);
  if (!hasConnectedHost) {
    for (const p of list) p.isHost = false;
    const nextHost = list.find((p) => p.connected) ?? list[0];
    nextHost.isHost = true;
  }
}

function removePlayerFromRoom(room: ServerRoom, playerId: string) {
  const player = room.players.get(playerId);
  if (!player) return;
  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
  room.players.delete(playerId);
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  assignHostIfNeeded(room);
  checkRaceCompletion(room);
  broadcastRoomState(room);
}

function assignTeamBalanced(room: ServerRoom) {
  const list = Array.from(room.players.values());
  list.forEach((p, idx) => {
    // Pair A&B -> Group A (Driver, Navigator), C&D -> Group B (Driver, Navigator)
    const team: TeamId = idx % 4 < 2 ? 'A' : 'B';
    p.team = team;
    const sameTeam = list.slice(0, idx).filter((other) => other.team === team);
    const hasDriver = sameTeam.some((other) => other.role === 'driver');
    p.role = hasDriver ? 'navigator' : 'driver';
  });
}

function ensureTeamHasDriver(room: ServerRoom, team: TeamId) {
  const members = Array.from(room.players.values()).filter((p) => p.team === team);
  if (members.length === 0) return;
  if (!members.some((m) => m.role === 'driver')) {
    members[0].role = 'driver';
  }
}

function scheduleNextEventAt(now: number): number {
  return now + 20_000 + Math.floor(Math.random() * 10_000);
}

function pickRandomEventType(lastType: RaceEventType | null): RaceEventType {
  const all: RaceEventType[] = ['fog', 'low_grip', 'speed_boost', 'reverse_controls'];
  const pool = lastType ? all.filter((t) => t !== lastType) : all;
  return pool[Math.floor(Math.random() * pool.length)];
}

function buildResultsSummary(room: ServerRoom): RaceResultsSummary {
  const allPlayers = Array.from(room.players.values());
  const candidates =
    room.gameMode === 'team'
      ? allPlayers.filter((p) => (p.role ?? 'driver') !== 'navigator')
      : allPlayers;

  const finishers = candidates
    .filter((p) => p.finishTimeMs !== null)
    .sort((a, b) => {
      if ((a.finishTimeMs ?? 0) !== (b.finishTimeMs ?? 0)) {
        return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
      }
      return (a.rank ?? 99) - (b.rank ?? 99);
    });

  let closestFinish: ClosestFinishInfo | null = null;
  if (finishers.length >= 2) {
    let bestGap = Infinity;
    for (let i = 0; i < finishers.length - 1; i++) {
      const a = finishers[i];
      const b = finishers[i + 1];
      const gap = Math.max(0, (b.finishTimeMs ?? 0) - (a.finishTimeMs ?? 0));
      if (gap < bestGap) {
        bestGap = gap;
        closestFinish = {
          firstId: a.id,
          secondId: b.id,
          firstName: room.gameMode === 'team' ? `Group ${a.team ?? 'A'} (${a.name})` : a.name,
          secondName: room.gameMode === 'team' ? `Group ${b.team ?? 'A'} (${b.name})` : b.name,
          firstTimeMs: a.finishTimeMs ?? 0,
          secondTimeMs: b.finishTimeMs ?? 0,
          gapMs: gap,
          involvesWinner: i === 0,
          isPhotoFinish: gap <= PHOTO_FINISH_THRESHOLD_MS,
        };
      }
    }
  }

  const photoFinish = Boolean(closestFinish && closestFinish.isPhotoFinish);
  const titlePool =
    photoFinish && closestFinish?.involvesWinner
      ? [...PHOTO_FINISH_TITLES, ...WINNER_TITLES.slice(0, 3)]
      : WINNER_TITLES;
  const winnerTitle = titlePool[Math.floor(Math.random() * titlePool.length)];

  return {
    winnerTitle,
    closestFinish,
    photoFinish,
  };
}

function finalizeRaceResults(room: ServerRoom, now: number) {
  if (room.phase === 'RESULTS') return;
  room.phase = 'RESULTS';
  room.roundEndsAt = now;
  room.activeEvent = null;
  room.nextEventAt = null;
  room.resultsSummary = buildResultsSummary(room);
  broadcastRoomState(room);
}

function startNewRound(room: ServerRoom) {
  const map = generateMap();
  room.map = map;
  room.roundNumber += 1;
  room.finishCounter = 0;
  const now = Date.now();
  room.previewEndsAt = now + PREVIEW_DURATION_MS;
  room.raceStartedAt = room.previewEndsAt;
  room.roundEndsAt = null;
  room.activeEvent = null;
  room.nextEventAt = null;
  room.lastEventType = null;
  room.resultsSummary = null;
  room.phase = 'PREVIEW';

  if (room.gameMode === 'team') {
    ensureTeamHasDriver(room, 'A');
    ensureTeamHasDriver(room, 'B');
    for (const p of room.players.values()) {
      const slot = map.startSlots[(p.team === 'B' ? 1 : 0) % map.startSlots.length];
      p.x = slot.x;
      p.y = slot.y;
      p.angle = slot.angle;
      p.speed = 0;
      p.checkpointHit = false;
      p.finishedAt = null;
      p.finishTimeMs = null;
      p.rank = null;
      p.honkUntil = 0;
      p.bubbleText = undefined;
      p.bubbleKind = undefined;
      p.bubbleUntil = 0;
    }
  } else {
    let idx = 0;
    for (const p of room.players.values()) {
      const slot = map.startSlots[idx % map.startSlots.length];
      p.x = slot.x;
      p.y = slot.y;
      p.angle = slot.angle;
      p.speed = 0;
      p.checkpointHit = false;
      p.finishedAt = null;
      p.finishTimeMs = null;
      p.rank = null;
      p.honkUntil = 0;
      p.bubbleText = undefined;
      p.bubbleKind = undefined;
      p.bubbleUntil = 0;
      idx++;
    }
  }

  broadcastRoomState(room);
}

function checkRaceCompletion(room: ServerRoom) {
  if (room.phase !== 'RACING') return;
  const activeConnected = Array.from(room.players.values()).filter((p) => p.connected);
  if (activeConnected.length === 0) {
    finalizeRaceResults(room, Date.now());
    return;
  }
  const racers =
    room.gameMode === 'team'
      ? activeConnected.filter((p) => (p.role ?? 'driver') === 'driver')
      : activeConnected;
  const checkList = racers.length > 0 ? racers : activeConnected;
  const allDone = checkList.every((p) => p.finishedAt !== null);
  if (allDone) {
    finalizeRaceResults(room, Date.now());
  }
}

function createRoomWithPlayer(
  ws: WebSocket,
  name: string,
  colorId: string,
  carType: CarType | undefined,
  isPublic: boolean,
  gameMode: GameMode = 'ffa'
) {
  const code = makeRoomCode();
  const playerId = makePlayerId();
  const player: ServerPlayer = {
    id: playerId,
    name: sanitizeName(name),
    colorId: colorId || 'crimson',
    carType: sanitizeCarType(carType),
    team: 'A',
    role: 'driver',
    isHost: true,
    ready: true,
    connected: true,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    checkpointHit: false,
    finishedAt: null,
    finishTimeMs: null,
    rank: null,
    honkUntil: 0,
    ws,
  };
  const room: ServerRoom = {
    code,
    isPublic,
    gameMode,
    phase: 'LOBBY',
    players: new Map([[playerId, player]]),
    map: null,
    previewEndsAt: null,
    raceStartedAt: null,
    roundEndsAt: null,
    roundNumber: 0,
    finishCounter: 0,
    activeEvent: null,
    nextEventAt: null,
    lastEventType: null,
    resultsSummary: null,
  };
  rooms.set(code, room);
  socketMeta.set(ws, { playerId, roomCode: code });
  send(ws, { type: 'session:welcome', playerId, room: serializeRoom(room) });
}

function joinExistingRoom(
  ws: WebSocket,
  room: ServerRoom,
  name: string,
  colorId: string,
  carType: CarType | undefined
) {
  if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
    send(ws, { type: 'room:error', message: 'Room is full (max 8 players).' });
    return;
  }
  if (room.phase === 'PREVIEW' || room.phase === 'RACING') {
    send(ws, { type: 'room:error', message: 'Race already in progress. Wait for the round to finish.' });
    return;
  }
  const existingList = Array.from(room.players.values());
  const teamACount = existingList.filter((p) => (p.team ?? 'A') === 'A').length;
  const teamBCount = existingList.filter((p) => (p.team ?? 'A') === 'B').length;
  const assignedTeam: TeamId = teamACount < 2 ? 'A' : teamBCount < 2 ? 'B' : teamACount <= teamBCount ? 'A' : 'B';
  const teamHasDriver = existingList.some((p) => (p.team ?? 'A') === assignedTeam && (p.role ?? 'driver') === 'driver');
  const assignedRole: PlayerRole = room.gameMode === 'team' ? (teamHasDriver ? 'navigator' : 'driver') : 'driver';

  const playerId = makePlayerId();
  const player: ServerPlayer = {
    id: playerId,
    name: sanitizeName(name),
    colorId: colorId || 'cobalt',
    carType: sanitizeCarType(carType),
    team: assignedTeam,
    role: assignedRole,
    isHost: false,
    ready: true,
    connected: true,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    checkpointHit: false,
    finishedAt: null,
    finishTimeMs: null,
    rank: null,
    honkUntil: 0,
    ws,
  };
  room.players.set(playerId, player);
  socketMeta.set(ws, { playerId, roomCode: room.code });
  send(ws, { type: 'session:welcome', playerId, room: serializeRoom(room) });
  broadcastRoomState(room);
}

// 20 Hz Server Tick Loop
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase === 'PREVIEW' && room.previewEndsAt !== null && now >= room.previewEndsAt) {
      room.phase = 'RACING';
      room.raceStartedAt = now;
      room.nextEventAt = scheduleNextEventAt(now);
      broadcastRoomState(room);
      continue;
    }

    if (room.phase === 'RACING') {
      if (room.roundEndsAt !== null && now >= room.roundEndsAt) {
        finalizeRaceResults(room, now);
        continue;
      }

      // Server-authoritative Random Race Events (20-30s gap, never overlapping)
      if (room.activeEvent && now >= room.activeEvent.endsAt) {
        room.activeEvent = null;
        room.nextEventAt = scheduleNextEventAt(now);
        broadcastMessage(room, { type: 'race:event', event: null, serverNow: now });
      } else if (
        !room.activeEvent &&
        room.nextEventAt !== null &&
        now >= room.nextEventAt &&
        room.finishCounter === 0
      ) {
        const type = pickRandomEventType(room.lastEventType);
        const cfg = EVENT_CONFIG[type];
        room.lastEventType = type;
        room.nextEventAt = null;
        room.activeEvent = {
          id: `evt_${now}_${Math.random().toString(36).slice(2, 6)}`,
          type,
          label: cfg.label,
          description: cfg.description,
          startedAt: now,
          endsAt: now + cfg.durationMs,
        };
        broadcastMessage(room, {
          type: 'race:event',
          event: room.activeEvent,
          serverNow: now,
        });
      }

      const positions = Array.from(room.players.values()).map((p) => ({
        id: p.id,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        angle: Math.round(p.angle * 1000) / 1000,
        speed: Math.round(p.speed),
        honkUntil: p.honkUntil,
      }));
      broadcastMessage(room, {
        type: 'race:positions',
        serverNow: now,
        players: positions,
      });
    }
  }
}, 50);

async function bootstrap() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'room:create') {
        const mode: GameMode = msg.gameMode === 'team' ? 'team' : 'ffa';
        createRoomWithPlayer(ws, msg.name, msg.colorId, msg.carType, Boolean(msg.isPublic), mode);
        return;
      }

      if (msg.type === 'room:quick_play') {
        const mode: GameMode = msg.gameMode === 'team' ? 'team' : 'ffa';
        let openRoom: ServerRoom | undefined;
        for (const r of rooms.values()) {
          if (
            r.isPublic &&
            r.gameMode === mode &&
            r.phase === 'LOBBY' &&
            r.players.size < MAX_PLAYERS_PER_ROOM
          ) {
            openRoom = r;
            break;
          }
        }
        if (openRoom) {
          joinExistingRoom(ws, openRoom, msg.name, msg.colorId, msg.carType);
        } else {
          createRoomWithPlayer(ws, msg.name, msg.colorId, msg.carType, true, mode);
        }
        return;
      }

      if (msg.type === 'room:join') {
        const code = String(msg.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'room:error', message: `Room "${code}" not found.` });
          return;
        }
        joinExistingRoom(ws, room, msg.name, msg.colorId, msg.carType);
        return;
      }

      if (msg.type === 'room:rejoin') {
        const code = String(msg.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        const existing = room?.players.get(msg.playerId);
        if (!room || !existing) {
          send(ws, { type: 'room:error', message: 'Session expired.' });
          return;
        }
        if (existing.disconnectTimer) {
          clearTimeout(existing.disconnectTimer);
          existing.disconnectTimer = undefined;
        }
        existing.ws = ws;
        existing.connected = true;
        socketMeta.set(ws, { playerId: existing.id, roomCode: room.code });
        send(ws, { type: 'session:welcome', playerId: existing.id, room: serializeRoom(room) });
        broadcastRoomState(room);
        return;
      }

      const meta = socketMeta.get(ws);
      if (!meta) return;
      const room = rooms.get(meta.roomCode);
      const player = room?.players.get(meta.playerId);
      if (!room || !player) return;

      switch (msg.type) {
        case 'room:leave': {
          socketMeta.delete(ws);
          removePlayerFromRoom(room, player.id);
          break;
        }
        case 'lobby:ready': {
          if (room.phase !== 'LOBBY') return;
          player.ready = Boolean(msg.ready);
          broadcastRoomState(room);
          break;
        }
        case 'lobby:color': {
          if (room.phase !== 'LOBBY') return;
          player.colorId = msg.colorId;
          broadcastRoomState(room);
          break;
        }
        case 'lobby:car': {
          if (room.phase !== 'LOBBY') return;
          player.carType = sanitizeCarType(msg.carType);
          broadcastRoomState(room);
          break;
        }
        case 'lobby:mode': {
          if (!player.isHost || room.phase !== 'LOBBY') return;
          room.gameMode = msg.gameMode === 'team' ? 'team' : 'ffa';
          if (room.gameMode === 'team') {
            assignTeamBalanced(room);
          } else {
            for (const p of room.players.values()) {
              p.role = 'driver';
            }
          }
          broadcastRoomState(room);
          break;
        }
        case 'lobby:team': {
          if (room.phase !== 'LOBBY' || room.gameMode !== 'team') return;
          const targetTeam: TeamId = msg.team === 'B' ? 'B' : 'A';
          if (player.team === targetTeam) return;
          player.team = targetTeam;
          const targetHasDriver = Array.from(room.players.values()).some(
            (p) => p.id !== player.id && p.team === targetTeam && p.role === 'driver'
          );
          if (player.role === 'driver' && targetHasDriver) {
            player.role = 'navigator';
          } else if (!targetHasDriver) {
            player.role = 'driver';
          }
          broadcastRoomState(room);
          break;
        }
        case 'lobby:role': {
          if (room.phase !== 'LOBBY' || room.gameMode !== 'team') return;
          const desired: PlayerRole = msg.role === 'navigator' ? 'navigator' : 'driver';
          if (desired === 'driver') {
            // Swap existing driver on the same team to navigator
            for (const p of room.players.values()) {
              if (p.id !== player.id && p.team === player.team && p.role === 'driver') {
                p.role = 'navigator';
              }
            }
          }
          player.role = desired;
          broadcastRoomState(room);
          break;
        }
        case 'lobby:start': {
          if (room.phase !== 'LOBBY') return;
          startNewRound(room);
          break;
        }
        case 'race:update': {
          if (room.phase !== 'RACING' || !room.map) return;
          if (room.gameMode === 'team' && (player.role ?? 'driver') !== 'driver') return;
          const clampedX = Math.max(0, Math.min(room.map.width, Number(msg.x) || 0));
          const clampedY = Math.max(0, Math.min(room.map.height, Number(msg.y) || 0));
          player.x = clampedX;
          player.y = clampedY;
          player.angle = Number(msg.angle) || 0;
          player.speed = Number(msg.speed) || 0;
          if (room.gameMode === 'team') {
            for (const mate of room.players.values()) {
              if (mate.id !== player.id && mate.team === player.team && mate.role === 'navigator') {
                mate.x = player.x;
                mate.y = player.y;
                mate.angle = player.angle;
                mate.speed = player.speed;
              }
            }
          }
          break;
        }
        case 'race:honk': {
          if (room.phase !== 'RACING' && room.phase !== 'PREVIEW') return;
          const until = Date.now() + 900;
          player.honkUntil = until;
          broadcastMessage(room, {
            type: 'race:honk',
            playerId: player.id,
            name: player.name,
            until,
          });
          break;
        }
        case 'race:emote': {
          if (room.phase !== 'RACING' && room.phase !== 'PREVIEW') return;
          const now = Date.now();
          if (player.lastBubbleSentAt && now - player.lastBubbleSentAt < 600) return;
          const emote = String(msg.emote || '');
          if (!(ALLOWED_EMOTES as readonly string[]).includes(emote)) return;
          player.lastBubbleSentAt = now;
          const until = now + 3000;
          player.bubbleKind = 'emote';
          player.bubbleText = emote;
          player.bubbleUntil = until;
          broadcastMessage(room, {
            type: 'race:bubble',
            playerId: player.id,
            name: player.name,
            kind: 'emote',
            text: emote,
            until,
          });
          break;
        }
        case 'race:chat': {
          if (room.phase !== 'RACING' && room.phase !== 'PREVIEW') return;
          const now = Date.now();
          if (player.lastBubbleSentAt && now - player.lastBubbleSentAt < 600) return;
          const message = String(msg.message || '');
          if (!(ALLOWED_QUICK_MESSAGES as readonly string[]).includes(message)) return;
          player.lastBubbleSentAt = now;
          const until = now + 3500;
          player.bubbleKind = 'chat';
          player.bubbleText = message;
          player.bubbleUntil = until;
          broadcastMessage(room, {
            type: 'race:bubble',
            playerId: player.id,
            name: player.name,
            kind: 'chat',
            text: message,
            until,
          });
          break;
        }
        case 'race:checkpoint': {
          if (room.phase !== 'RACING' || !room.map?.checkpoint || player.checkpointHit) return;
          const cp = room.map.checkpoint;
          const dist = Math.hypot(player.x - cp.x, player.y - cp.y);
          if (dist <= cp.r + 48) {
            player.checkpointHit = true;
            if (room.gameMode === 'team') {
              for (const mate of room.players.values()) {
                if (mate.team === player.team) mate.checkpointHit = true;
              }
            }
            broadcastRoomState(room);
          }
          break;
        }
        case 'race:finish': {
          if (room.phase !== 'RACING' || !room.map || player.finishedAt !== null) return;
          if (room.gameMode === 'team' && (player.role ?? 'driver') !== 'driver') return;
          const dest = room.map.destination;
          const dist = Math.hypot(player.x - dest.x, player.y - dest.y);
          if (dist <= dest.r + 48) {
            const now = Date.now();
            room.finishCounter += 1;
            player.finishedAt = now;
            player.rank = room.finishCounter;
            player.finishTimeMs = Math.max(500, now - (room.raceStartedAt ?? now));
            if (room.gameMode === 'team') {
              for (const mate of room.players.values()) {
                if (mate.id !== player.id && mate.team === player.team) {
                  mate.finishedAt = player.finishedAt;
                  mate.rank = player.rank;
                  mate.finishTimeMs = player.finishTimeMs;
                }
              }
            }
            if (room.finishCounter === 1 && room.roundEndsAt === null) {
              room.roundEndsAt = now + POST_FIRST_FINISH_GRACE_MS;
            }
            broadcastMessage(room, {
              type: 'race:player_finished',
              playerId: player.id,
              name: room.gameMode === 'team' ? `Group ${player.team} (${player.name})` : player.name,
              rank: player.rank,
              finishTimeMs: player.finishTimeMs,
            });
            broadcastRoomState(room);
            checkRaceCompletion(room);
          }
          break;
        }
        case 'nav:callout': {
          if (room.phase !== 'RACING' || room.gameMode !== 'team') return;
          const team: TeamId = player.team ?? 'A';
          const callout: ServerMessage = {
            type: 'nav:callout',
            fromName: player.name,
            team,
            label: String(msg.label || '').trim().slice(0, 32),
            targetX: typeof msg.targetX === 'number' ? msg.targetX : undefined,
            targetY: typeof msg.targetY === 'number' ? msg.targetY : undefined,
          };
          for (const mate of room.players.values()) {
            if (mate.team === team && mate.ws && mate.ws.readyState === WebSocket.OPEN) {
              mate.ws.send(JSON.stringify(callout));
            }
          }
          break;
        }
        case 'race:play_again': {
          if (room.phase !== 'RESULTS') return;
          for (const p of room.players.values()) {
            p.ready = true;
            p.finishedAt = null;
            p.finishTimeMs = null;
            p.rank = null;
            p.checkpointHit = false;
            p.bubbleText = undefined;
            p.bubbleKind = undefined;
            p.bubbleUntil = 0;
          }
          room.phase = 'LOBBY';
          room.map = null;
          room.previewEndsAt = null;
          room.raceStartedAt = null;
          room.roundEndsAt = null;
          room.activeEvent = null;
          room.nextEventAt = null;
          room.resultsSummary = null;
          broadcastRoomState(room);
          break;
        }
      }
    });

    ws.on('close', () => {
      const meta = socketMeta.get(ws);
      if (!meta) return;
      socketMeta.delete(ws);
      const room = rooms.get(meta.roomCode);
      const player = room?.players.get(meta.playerId);
      if (!room || !player) return;

      player.connected = false;
      player.ws = null;
      assignHostIfNeeded(room);
      broadcastRoomState(room);
      checkRaceCompletion(room);

      player.disconnectTimer = setTimeout(() => {
        const currentRoom = rooms.get(meta.roomCode);
        const currentPlayer = currentRoom?.players.get(meta.playerId);
        if (currentRoom && currentPlayer && !currentPlayer.connected) {
          removePlayerFromRoom(currentRoom, meta.playerId);
        }
      }, 8000);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Reco Race server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
