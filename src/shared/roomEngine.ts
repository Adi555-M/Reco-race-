import { generateMap } from './mapGen.ts';
import {
  CAR_COLORS,
  type ActiveRaceEvent,
  type CarType,
  type ClientMessage,
  type ClosestFinishInfo,
  type FakeFinishSpot,
  type GameMap,
  type GameMode,
  type PlayerInfo,
  type PlayerRole,
  type RaceEventType,
  type RaceResultsSummary,
  type RoadBlockBarrier,
  type RoomPhase,
  type RoomSnapshot,
  type ServerMessage,
  type SurgeTrafficCar,
  type TeamId,
} from './types.ts';

export const MAX_PLAYERS_PER_ROOM = 8;
export const PREVIEW_DURATION_MS = 10_000;
export const FINISH_APPROACH_COUNTDOWN_MS = 10_000;
export const FINISH_APPROACH_RADIUS_M = 100;
export const PHOTO_FINISH_THRESHOLD_MS = 1500;

export const EVENT_CONFIG: Record<
  RaceEventType,
  { label: string; description: string; durationMs: number }
> = {
  fog: { label: 'Dense Fog', description: 'Blurry road & no borders!', durationMs: 9000 },
  low_grip: { label: 'Slippery Road', description: 'Low grip & no borders!', durationMs: 8000 },
  speed_boost: { label: 'Turbo Surge', description: 'Speed boost for everyone!', durationMs: 7000 },
  reverse_controls: {
    label: 'Reverse Controls',
    description: 'Left & Right flipped for 10s!',
    durationMs: 10_000,
  },
  ghost_car: {
    label: 'Ghost Car!',
    description: 'Check car color or spelling to spot the fake!',
    durationMs: 12_000,
  },
  traffic_surge: {
    label: 'Traffic Surge!',
    description: 'Dodge the AI cars ahead!',
    durationMs: 6000,
  },
  fake_finish: {
    label: 'Fake Finish Ahead!',
    description: 'Real finish line is further ahead!',
    durationMs: 12_000,
  },
  road_block: {
    label: 'Road Block!',
    description: 'Barrier ahead for 3s — steer around!',
    durationMs: 3000,
  },
  swap_positions: {
    label: 'Swap Positions!',
    description: 'Two racers just traded places!',
    durationMs: 4000,
  },
  bouncy_cars: {
    label: 'Bouncy Cars!',
    description: 'Bounce sky-high to spot Finish — spin 2s on landing!',
    durationMs: 10_000,
  },
};

export const WINNER_TITLES = [
  'The Road King!',
  'Nobody Can Catch You!',
  'Turbo Legend on Wheels!',
  'Official Shortcut Genius!',
  'Born for the Checkered Flag!',
  'Speed Limit? Never Heard of It!',
  'Asphalt Wizard!',
];

export const PHOTO_FINISH_TITLES = [
  'Won by a Bumper!',
  'Blink and You Missed It!',
  'Heart-Stopping Photo Finish!',
];

export interface EnginePlayer extends PlayerInfo {
  lastBubbleSentAt?: number;
}

export interface EngineRoom {
  code: string;
  isPublic: boolean;
  gameMode: GameMode;
  phase: RoomPhase;
  players: Map<string, EnginePlayer>;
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
  ghostTargetAngle?: number;
}

export interface EngineCallbacks {
  sendToPlayer: (playerId: string, msg: ServerMessage) => void;
  broadcastRoomState: (room: EngineRoom) => void;
  broadcastMessage: (room: EngineRoom, msg: ServerMessage) => void;
  onPlayerRemoved?: (room: EngineRoom, playerId: string) => void;
  onRoomEmpty?: (room: EngineRoom) => void;
  onPhaseChanged?: (room: EngineRoom) => void;
}

export function makeRoomCode(hasCode?: (code: string) => boolean): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!hasCode || !hasCode(code)) return code;
  }
  return String(Math.floor(10000 + Math.random() * 89999));
}

export function makePlayerId(): string {
  return `p_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function sanitizeName(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 16);
  return cleaned || 'Racer';
}

export function sanitizeCarType(raw?: string): CarType {
  if (raw === 'open' || raw === 'muscle' || raw === 'buggy') return raw;
  return 'sport';
}

export function makeMinorTypoName(rawName: string): string {
  const name = rawName.trim() || 'Racer';
  const chars = name.split('');
  // 1. Try swapping two different adjacent letters near the middle/end
  for (let i = Math.max(1, chars.length - 3); i >= 1; i--) {
    const a = chars[i];
    const b = chars[i + 1];
    if (a && b && /[a-zA-Z]/.test(a) && /[a-zA-Z]/.test(b) && a.toLowerCase() !== b.toLowerCase()) {
      chars[i] = b;
      chars[i + 1] = a;
      return chars.join('');
    }
  }
  // 2. Try swapping one vowel/consonant cleanly
  const swaps: Record<string, string> = {
    a: 'e',
    e: 'a',
    i: 'y',
    o: 'u',
    u: 'o',
    s: 'z',
    c: 'k',
    A: 'E',
    E: 'A',
    I: 'Y',
    O: 'U',
  };
  for (let i = 1; i < chars.length; i++) {
    if (swaps[chars[i]]) {
      chars[i] = swaps[chars[i]];
      return chars.join('');
    }
  }
  // 3. Fallback: subtle doubled last letter
  const last = chars[chars.length - 1];
  if (chars.length < 16) return `${name}${last}`;
  return `${name.slice(0, -1)}r`;
}

export function pickGhostColorId(players: EnginePlayer[], targetColorId: string): string {
  const used = new Set(players.map((p) => p.colorId));
  const unused = CAR_COLORS.filter((c) => !used.has(c.id));
  if (unused.length > 0) {
    return unused[Math.floor(Math.random() * unused.length)].id;
  }
  const diff = CAR_COLORS.filter((c) => c.id !== targetColorId);
  return (diff[Math.floor(Math.random() * diff.length)] ?? CAR_COLORS[0]).id;
}

function findRoadAheadSpot(
  map: GameMap,
  px: number,
  py: number,
  heading: number,
  aheadDist: number
): { x: number; y: number; angle: number } {
  const targetX = Math.max(60, Math.min(map.width - 60, px + Math.cos(heading) * aheadDist));
  const targetY = Math.max(60, Math.min(map.height - 60, py + Math.sin(heading) * aheadDist));

  let bestDist = Infinity;
  let bestX = targetX;
  let bestY = targetY;
  let bestAngle = heading;

  for (const r of map.roads) {
    if (r.isShortcut) continue;
    const dx = r.bx - r.ax;
    const dy = r.by - r.ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 100) continue;
    let t = ((targetX - r.ax) * dx + (targetY - r.ay) * dy) / lenSq;
    t = Math.max(0.15, Math.min(0.85, t));
    const cx = r.ax + t * dx;
    const cy = r.ay + t * dy;
    const d = Math.hypot(targetX - cx, targetY - cy);
    if (d < bestDist) {
      bestDist = d;
      bestX = cx;
      bestY = cy;
      let roadAng = Math.atan2(dy, dx);
      if (Math.cos(roadAng - heading) < 0) roadAng += Math.PI;
      bestAngle = roadAng;
    }
  }

  return { x: bestX, y: bestY, angle: bestAngle };
}

function collectDriverClusters(drivers: EnginePlayer[], clusterRadius = 380): EnginePlayer[] {
  const clusters: EnginePlayer[] = [];
  for (const d of drivers) {
    if (!clusters.some((c) => Math.hypot(c.x - d.x, c.y - d.y) < clusterRadius)) {
      clusters.push(d);
    }
    if (clusters.length >= 3) break;
  }
  return clusters;
}

export function serializePlayer(p: EnginePlayer): PlayerInfo {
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

export function serializeRoom(room: EngineRoom, serverNow = Date.now()): RoomSnapshot {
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
    serverNow,
    roundNumber: room.roundNumber,
    activeEvent: room.activeEvent,
    resultsSummary: room.resultsSummary,
  };
}

export function assignHostIfNeeded(room: EngineRoom) {
  const list = Array.from(room.players.values());
  if (list.length === 0) return;
  const hasConnectedHost = list.some((p) => p.isHost && p.connected);
  if (!hasConnectedHost) {
    for (const p of list) p.isHost = false;
    const nextHost = list.find((p) => p.connected) ?? list[0];
    nextHost.isHost = true;
  }
}

export function assignTeamBalanced(room: EngineRoom) {
  const list = Array.from(room.players.values());
  list.forEach((p, idx) => {
    const team: TeamId = idx % 4 < 2 ? 'A' : 'B';
    p.team = team;
    const sameTeam = list.slice(0, idx).filter((other) => other.team === team);
    const hasDriver = sameTeam.some((other) => other.role === 'driver');
    p.role = hasDriver ? 'navigator' : 'driver';
  });
}

export function ensureTeamHasDriver(room: EngineRoom, team: TeamId) {
  const members = Array.from(room.players.values()).filter((p) => p.team === team);
  if (members.length === 0) return;
  if (!members.some((m) => m.role === 'driver')) {
    members[0].role = 'driver';
  }
}

export function scheduleNextEventAt(now: number, isFirst = false): number {
  if (isFirst) {
    return now + 15_000 + Math.floor(Math.random() * 7000);
  }
  return now + 20_000 + Math.floor(Math.random() * 10_000);
}

export function pickRandomEventType(
  lastType: RaceEventType | null,
  activeDriversCount: number
): RaceEventType {
  const all: RaceEventType[] = [
    'fog',
    'low_grip',
    'speed_boost',
    'reverse_controls',
    'ghost_car',
    'traffic_surge',
    'fake_finish',
    'road_block',
    'bouncy_cars',
  ];
  if (activeDriversCount >= 2) {
    all.push('swap_positions');
  }
  const pool = lastType ? all.filter((t) => t !== lastType) : all;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function buildResultsSummary(room: EngineRoom): RaceResultsSummary {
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

export function finalizeRaceResults(room: EngineRoom, now: number, cb: EngineCallbacks) {
  if (room.phase === 'RESULTS') return;
  room.phase = 'RESULTS';
  room.roundEndsAt = now;
  room.activeEvent = null;
  room.nextEventAt = null;
  room.resultsSummary = buildResultsSummary(room);
  cb.onPhaseChanged?.(room);
  cb.broadcastRoomState(room);
}

export function startNewRound(room: EngineRoom, cb: EngineCallbacks) {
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

  cb.onPhaseChanged?.(room);
  cb.broadcastRoomState(room);
}

export function checkRaceCompletion(room: EngineRoom, cb: EngineCallbacks) {
  if (room.phase !== 'RACING') return;
  const activeConnected = Array.from(room.players.values()).filter((p) => p.connected);
  if (activeConnected.length === 0) {
    finalizeRaceResults(room, Date.now(), cb);
    return;
  }
  const racers =
    room.gameMode === 'team'
      ? activeConnected.filter((p) => (p.role ?? 'driver') === 'driver')
      : activeConnected;
  const checkList = racers.length > 0 ? racers : activeConnected;
  const allDone = checkList.every((p) => p.finishedAt !== null);
  if (allDone) {
    finalizeRaceResults(room, Date.now(), cb);
  }
}

export function removePlayerFromEngineRoom(
  room: EngineRoom,
  playerId: string,
  cb: EngineCallbacks
) {
  const player = room.players.get(playerId);
  if (!player) return;
  room.players.delete(playerId);
  cb.onPlayerRemoved?.(room, playerId);
  if (room.players.size === 0) {
    cb.onRoomEmpty?.(room);
    return;
  }
  assignHostIfNeeded(room);
  checkRaceCompletion(room, cb);
  cb.broadcastRoomState(room);
}

export function createEngineRoom(opts: {
  code: string;
  hostId: string;
  name: string;
  colorId: string;
  carType?: CarType;
  isPublic: boolean;
  gameMode: GameMode;
}): { room: EngineRoom; host: EnginePlayer } {
  const host: EnginePlayer = {
    id: opts.hostId,
    name: sanitizeName(opts.name),
    colorId: opts.colorId || 'crimson',
    carType: sanitizeCarType(opts.carType),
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
  };
  const room: EngineRoom = {
    code: opts.code,
    isPublic: opts.isPublic,
    gameMode: opts.gameMode,
    phase: 'LOBBY',
    players: new Map([[opts.hostId, host]]),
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
  return { room, host };
}

export function addPlayerToEngineRoom(
  room: EngineRoom,
  opts: {
    playerId: string;
    name: string;
    colorId: string;
    carType?: CarType;
  }
): { ok: true; player: EnginePlayer } | { ok: false; error: string } {
  const existing = room.players.get(opts.playerId);
  if (existing) {
    existing.connected = true;
    existing.name = sanitizeName(opts.name);
    existing.colorId = opts.colorId || existing.colorId;
    existing.carType = sanitizeCarType(opts.carType ?? existing.carType);
    return { ok: true, player: existing };
  }

  if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
    return { ok: false, error: 'Room is full (max 8 players).' };
  }
  if (room.phase === 'PREVIEW' || room.phase === 'RACING') {
    return { ok: false, error: 'Race already in progress. Wait for the round to finish.' };
  }

  const existingList = Array.from(room.players.values());
  const teamACount = existingList.filter((p) => (p.team ?? 'A') === 'A').length;
  const teamBCount = existingList.filter((p) => (p.team ?? 'A') === 'B').length;
  const assignedTeam: TeamId =
    teamACount < 2 ? 'A' : teamBCount < 2 ? 'B' : teamACount <= teamBCount ? 'A' : 'B';
  const teamHasDriver = existingList.some(
    (p) => (p.team ?? 'A') === assignedTeam && (p.role ?? 'driver') === 'driver'
  );
  const assignedRole: PlayerRole =
    room.gameMode === 'team' ? (teamHasDriver ? 'navigator' : 'driver') : 'driver';

  const player: EnginePlayer = {
    id: opts.playerId,
    name: sanitizeName(opts.name),
    colorId: opts.colorId || 'cobalt',
    carType: sanitizeCarType(opts.carType),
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
  };
  room.players.set(opts.playerId, player);
  return { ok: true, player };
}

function buildTriggeredEvent(
  room: EngineRoom,
  type: RaceEventType,
  now: number,
  activeDrivers: EnginePlayer[]
): ActiveRaceEvent {
  const cfg = EVENT_CONFIG[type];
  const evt: ActiveRaceEvent = {
    id: `evt_${now}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    label: cfg.label,
    description: cfg.description,
    startedAt: now,
    endsAt: now + cfg.durationMs,
  };

  const map = room.map;
  if (!map || activeDrivers.length === 0) return evt;

  if (type === 'ghost_car') {
    const allPlayers = Array.from(room.players.values());
    const others = activeDrivers.filter((p) => !p.isHost);
    const friend =
      others.length > 0
        ? others[Math.floor(Math.random() * others.length)]
        : activeDrivers[Math.floor(Math.random() * activeDrivers.length)];
    const ghostName = makeMinorTypoName(friend.name);
    const ghostColor = pickGhostColorId(allPlayers, friend.colorId);
    const anchor = activeDrivers[Math.floor(Math.random() * activeDrivers.length)];
    const lateral = (Math.random() < 0.5 ? -1 : 1) * 28;
    const gx = Math.max(40, Math.min(map.width - 40, anchor.x + Math.cos(anchor.angle) * 70 - Math.sin(anchor.angle) * lateral));
    const gy = Math.max(40, Math.min(map.height - 40, anchor.y + Math.sin(anchor.angle) * 70 + Math.cos(anchor.angle) * lateral));
    evt.ghostCar = {
      name: ghostName,
      colorId: ghostColor,
      carType: friend.carType ?? 'sport',
      x: gx,
      y: gy,
      angle: anchor.angle,
    };
    evt.description = `Spot the different car color or "${ghostName}" typo!`;
    room.ghostTargetAngle = anchor.angle;
  } else if (type === 'traffic_surge') {
    const clusters = collectDriverClusters(activeDrivers);
    const surgeCars: SurgeTrafficCar[] = [];
    for (let ci = 0; ci < clusters.length; ci++) {
      const d = clusters[ci];
      const lanes = [-14, 0, 14, -12, 12];
      const dists = [170, 235, 300, 360, 420];
      for (let k = 0; k < 5; k++) {
        const spot = findRoadAheadSpot(map, d.x, d.y, d.angle, dists[k]);
        const perpX = -Math.sin(spot.angle);
        const perpY = Math.cos(spot.angle);
        const oncoming = k % 2 === 1;
        surgeCars.push({
          id: `surge_${now}_${ci}_${k}`,
          x: spot.x + perpX * lanes[k],
          y: spot.y + perpY * lanes[k],
          angle: oncoming ? spot.angle + Math.PI : spot.angle,
          speed: oncoming ? 62 : 28,
          colorId: CAR_COLORS[(ci * 3 + k) % CAR_COLORS.length].id,
        });
      }
    }
    evt.surgeCars = surgeCars;
  } else if (type === 'fake_finish') {
    const clusters = collectDriverClusters(activeDrivers);
    const fakeFinishes: FakeFinishSpot[] = [];
    for (let ci = 0; ci < clusters.length; ci++) {
      const d = clusters[ci];
      const spot = findRoadAheadSpot(map, d.x, d.y, d.angle, 230);
      if (Math.hypot(spot.x - map.destination.x, spot.y - map.destination.y) >= 280) {
        fakeFinishes.push({
          id: `fake_${now}_${ci}`,
          x: spot.x,
          y: spot.y,
          r: 36,
          angle: spot.angle,
        });
      }
    }
    evt.fakeFinishes = fakeFinishes;
  } else if (type === 'road_block') {
    const clusters = collectDriverClusters(activeDrivers);
    const roadBlocks: RoadBlockBarrier[] = [];
    for (let ci = 0; ci < clusters.length; ci++) {
      const d = clusters[ci];
      const spot = findRoadAheadSpot(map, d.x, d.y, d.angle, 145);
      if (Math.hypot(spot.x - map.destination.x, spot.y - map.destination.y) >= 110) {
        roadBlocks.push({
          id: `rb_${now}_${ci}`,
          x: spot.x,
          y: spot.y,
          angle: spot.angle,
          halfWidth: 34,
        });
      }
    }
    evt.roadBlocks = roadBlocks;
  } else if (type === 'swap_positions' && activeDrivers.length >= 2) {
    const sorted = [...activeDrivers].sort(
      (p1, p2) =>
        Math.hypot(p1.x - map.destination.x, p1.y - map.destination.y) -
        Math.hypot(p2.x - map.destination.x, p2.y - map.destination.y)
    );
    const idxA = Math.random() < 0.6 ? 0 : Math.floor(Math.random() * sorted.length);
    const remaining = sorted.filter((_, idx) => idx !== idxA);
    const a = sorted[idxA];
    const b = remaining[Math.floor(Math.random() * remaining.length)];

    const aPose = { x: a.x, y: a.y, angle: a.angle, speed: a.speed };
    const bPose = { x: b.x, y: b.y, angle: b.angle, speed: b.speed };

    a.x = bPose.x;
    a.y = bPose.y;
    a.angle = bPose.angle;
    a.speed = bPose.speed;

    b.x = aPose.x;
    b.y = aPose.y;
    b.angle = aPose.angle;
    b.speed = aPose.speed;

    if (room.gameMode === 'team') {
      for (const mate of room.players.values()) {
        if (mate.role === 'navigator') {
          if (mate.team === a.team) {
            mate.x = a.x;
            mate.y = a.y;
            mate.angle = a.angle;
            mate.speed = a.speed;
          } else if (mate.team === b.team) {
            mate.x = b.x;
            mate.y = b.y;
            mate.angle = b.angle;
            mate.speed = b.speed;
          }
        }
      }
    }

    evt.description = `${a.name} ↔ ${b.name} traded positions!`;
    evt.swapData = {
      aId: a.id,
      aName: a.name,
      bId: b.id,
      bName: b.name,
      targets: {
        [a.id]: bPose,
        [b.id]: aPose,
      },
    };
  }

  return evt;
}

export function stepEngineRoomTick(room: EngineRoom, now: number, cb: EngineCallbacks) {
  if (room.phase === 'PREVIEW' && room.previewEndsAt !== null && now >= room.previewEndsAt) {
    room.phase = 'RACING';
    room.raceStartedAt = now;
    room.roundEndsAt = null;
    room.nextEventAt = scheduleNextEventAt(now, true);
    cb.onPhaseChanged?.(room);
    cb.broadcastRoomState(room);
    return;
  }

  if (room.phase === 'RACING') {
    if (room.roundEndsAt !== null && now >= room.roundEndsAt) {
      finalizeRaceResults(room, now, cb);
      return;
    }

    // Start short 10s countdown only once an active driver reaches <= 100m from the finish line
    if (room.map && room.roundEndsAt === null) {
      const anyNearFinish = Array.from(room.players.values()).some(
        (p) =>
          p.connected &&
          p.finishedAt === null &&
          (p.role ?? 'driver') !== 'navigator' &&
          Math.hypot(p.x - room.map!.destination.x, p.y - room.map!.destination.y) <= FINISH_APPROACH_RADIUS_M
      );
      if (anyNearFinish) {
        room.roundEndsAt = now + FINISH_APPROACH_COUNTDOWN_MS;
        cb.broadcastRoomState(room);
      }
    }

    const activeDrivers = Array.from(room.players.values()).filter(
      (p) => p.connected && p.finishedAt === null && (room.gameMode !== 'team' || (p.role ?? 'driver') === 'driver')
    );

    if (room.activeEvent && now >= room.activeEvent.endsAt) {
      room.activeEvent = null;
      room.nextEventAt = scheduleNextEventAt(now, false);
      cb.broadcastMessage(room, { type: 'race:event', event: null, serverNow: now });
    } else if (
      !room.activeEvent &&
      room.nextEventAt !== null &&
      now >= room.nextEventAt &&
      room.finishCounter === 0
    ) {
      const type = pickRandomEventType(room.lastEventType, activeDrivers.length);
      room.lastEventType = type;
      room.nextEventAt = null;
      room.activeEvent = buildTriggeredEvent(room, type, now, activeDrivers);
      cb.broadcastMessage(room, {
        type: 'race:event',
        event: room.activeEvent,
        serverNow: now,
      });
    }

    // Advance Ghost Car if active (no road boundaries, races toward destination while weaving)
    let ghostPose: { x: number; y: number; angle: number } | null = null;
    if (room.activeEvent?.type === 'ghost_car' && room.activeEvent.ghostCar && room.map) {
      const g = room.activeEvent.ghostCar;
      const toDest = Math.atan2(room.map.destination.y - g.y, room.map.destination.x - g.x);
      const weave = Math.sin(now * 0.0024) * 0.45;
      const targetAng = toDest + weave;
      let diff = targetAng - g.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      g.angle += diff * 0.14;
      const gSpeed = 114;
      g.x = Math.max(24, Math.min(room.map.width - 24, g.x + Math.cos(g.angle) * gSpeed * 0.05));
      g.y = Math.max(24, Math.min(room.map.height - 24, g.y + Math.sin(g.angle) * gSpeed * 0.05));
      ghostPose = {
        x: Math.round(g.x * 10) / 10,
        y: Math.round(g.y * 10) / 10,
        angle: Math.round(g.angle * 1000) / 1000,
      };
    }

    const positions = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      angle: Math.round(p.angle * 1000) / 1000,
      speed: Math.round(p.speed),
      honkUntil: p.honkUntil,
    }));
    cb.broadcastMessage(room, {
      type: 'race:positions',
      serverNow: now,
      players: positions,
      ghostCar: ghostPose,
    });
  }
}

export function applyEngineClientMessage(
  room: EngineRoom,
  player: EnginePlayer,
  msg: ClientMessage,
  cb: EngineCallbacks
) {
  switch (msg.type) {
    case 'room:leave': {
      removePlayerFromEngineRoom(room, player.id, cb);
      break;
    }
    case 'lobby:ready': {
      if (room.phase !== 'LOBBY') return;
      player.ready = Boolean(msg.ready);
      cb.broadcastRoomState(room);
      break;
    }
    case 'lobby:color': {
      if (room.phase !== 'LOBBY') return;
      player.colorId = msg.colorId;
      cb.broadcastRoomState(room);
      break;
    }
    case 'lobby:car': {
      if (room.phase !== 'LOBBY') return;
      player.carType = sanitizeCarType(msg.carType);
      cb.broadcastRoomState(room);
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
      cb.onPhaseChanged?.(room);
      cb.broadcastRoomState(room);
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
      cb.broadcastRoomState(room);
      break;
    }
    case 'lobby:role': {
      if (room.phase !== 'LOBBY' || room.gameMode !== 'team') return;
      const desired: PlayerRole = msg.role === 'navigator' ? 'navigator' : 'driver';
      if (desired === 'driver') {
        for (const p of room.players.values()) {
          if (p.id !== player.id && p.team === player.team && p.role === 'driver') {
            p.role = 'navigator';
          }
        }
      }
      player.role = desired;
      cb.broadcastRoomState(room);
      break;
    }
    case 'lobby:start': {
      if (room.phase !== 'LOBBY') return;
      startNewRound(room, cb);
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
      cb.broadcastMessage(room, {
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
      if (!emote || emote.length > 8) return;
      player.lastBubbleSentAt = now;
      const until = now + 3000;
      player.bubbleKind = 'emote';
      player.bubbleText = emote;
      player.bubbleUntil = until;
      cb.broadcastMessage(room, {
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
      const message = String(msg.message || '').trim().replace(/\s+/g, ' ').slice(0, 36);
      if (!message) return;
      player.lastBubbleSentAt = now;
      const until = now + 3800;
      player.bubbleKind = 'chat';
      player.bubbleText = message;
      player.bubbleUntil = until;
      cb.broadcastMessage(room, {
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
        cb.broadcastRoomState(room);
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
          room.roundEndsAt = now + FINISH_APPROACH_COUNTDOWN_MS;
        }
        cb.broadcastMessage(room, {
          type: 'race:player_finished',
          playerId: player.id,
          name: room.gameMode === 'team' ? `Group ${player.team} (${player.name})` : player.name,
          rank: player.rank,
          finishTimeMs: player.finishTimeMs,
        });
        cb.broadcastRoomState(room);
        checkRaceCompletion(room, cb);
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
        if (mate.team === team && mate.connected) {
          cb.sendToPlayer(mate.id, callout);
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
      cb.onPhaseChanged?.(room);
      cb.broadcastRoomState(room);
      break;
    }
  }
}
