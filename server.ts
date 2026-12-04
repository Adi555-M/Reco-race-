import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  addPlayerToEngineRoom,
  applyEngineClientMessage,
  assignHostIfNeeded,
  checkRaceCompletion,
  createEngineRoom,
  makePlayerId,
  makeRoomCode,
  MAX_PLAYERS_PER_ROOM,
  removePlayerFromEngineRoom,
  serializeRoom,
  stepEngineRoomTick,
  type EngineCallbacks,
  type EnginePlayer,
  type EngineRoom,
} from './src/shared/roomEngine.ts';
import type { ClientMessage, GameMode, ServerMessage } from './src/shared/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

interface WsPlayer extends EnginePlayer {
  ws: WebSocket | null;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

interface WsRoom extends EngineRoom {
  players: Map<string, WsPlayer>;
}

const rooms = new Map<string, WsRoom>();
const socketMeta = new Map<WebSocket, { playerId: string; roomCode: string }>();

function send(ws: WebSocket | null, msg: ServerMessage) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoomState(room: EngineRoom) {
  const payload = JSON.stringify({ type: 'room:state', room: serializeRoom(room) } satisfies ServerMessage);
  for (const p of (room as WsRoom).players.values()) {
    if (p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(payload);
    }
  }
}

function broadcastMessage(room: EngineRoom, msg: ServerMessage) {
  const payload = JSON.stringify(msg);
  for (const p of (room as WsRoom).players.values()) {
    if (p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(payload);
    }
  }
}

function makeRoomCallbacks(room: WsRoom): EngineCallbacks {
  return {
    sendToPlayer: (targetId, msg) => {
      const target = room.players.get(targetId);
      if (target) send(target.ws, msg);
    },
    broadcastRoomState: (r) => broadcastRoomState(r),
    broadcastMessage: (r, msg) => broadcastMessage(r, msg),
    onPlayerRemoved: (_r, playerId) => {
      const p = room.players.get(playerId);
      if (p?.disconnectTimer) clearTimeout(p.disconnectTimer);
    },
    onRoomEmpty: (r) => {
      rooms.delete(r.code);
    },
  };
}

function createRoomWithPlayer(
  ws: WebSocket,
  name: string,
  colorId: string,
  carType: ClientMessage extends never ? never : Parameters<typeof createEngineRoom>[0]['carType'],
  isPublic: boolean,
  gameMode: GameMode = 'ffa'
) {
  const code = makeRoomCode((c) => rooms.has(c));
  const playerId = makePlayerId();
  const { room, host } = createEngineRoom({
    code,
    hostId: playerId,
    name,
    colorId,
    carType,
    isPublic,
    gameMode,
  });
  const wsRoom = room as WsRoom;
  (host as WsPlayer).ws = ws;
  rooms.set(code, wsRoom);
  socketMeta.set(ws, { playerId, roomCode: code });
  send(ws, { type: 'session:welcome', playerId, room: serializeRoom(wsRoom) });
}

function joinExistingRoom(
  ws: WebSocket,
  room: WsRoom,
  name: string,
  colorId: string,
  carType: Parameters<typeof addPlayerToEngineRoom>[1]['carType']
) {
  const playerId = makePlayerId();
  const result = addPlayerToEngineRoom(room, {
    playerId,
    name,
    colorId,
    carType,
  });
  if (!result.ok) {
    send(ws, { type: 'room:error', message: result.error });
    return;
  }
  (result.player as WsPlayer).ws = ws;
  socketMeta.set(ws, { playerId, roomCode: room.code });
  send(ws, { type: 'session:welcome', playerId, room: serializeRoom(room) });
  broadcastRoomState(room);
}

// 20 Hz Server Tick Loop
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    stepEngineRoomTick(room, now, makeRoomCallbacks(room));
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
        let openRoom: WsRoom | undefined;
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

      if (msg.type === 'room:leave') {
        socketMeta.delete(ws);
      }

      applyEngineClientMessage(room, player, msg, makeRoomCallbacks(room));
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
      const cb = makeRoomCallbacks(room);
      assignHostIfNeeded(room);
      broadcastRoomState(room);
      checkRaceCompletion(room, cb);

      player.disconnectTimer = setTimeout(() => {
        const currentRoom = rooms.get(meta.roomCode);
        const currentPlayer = currentRoom?.players.get(meta.playerId);
        if (currentRoom && currentPlayer && !currentPlayer.connected) {
          removePlayerFromEngineRoom(currentRoom, meta.playerId, makeRoomCallbacks(currentRoom));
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
