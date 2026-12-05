import mqtt, { type MqttClient } from 'mqtt';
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
} from '../shared/roomEngine.ts';
import type {
  ClientMessage,
  GameMode,
  RaceEventType,
  RoomSnapshot,
  ServerMessage,
} from '../shared/types.ts';

const TOPIC_PREFIX = 'reco-race/v2';
const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

interface PublicBeacon {
  code: string;
  gameMode: GameMode;
  hostId: string;
  playersCount: number;
  phase: string;
  updatedAt: number;
}

type RelayInboundMsg = ClientMessage | { type: 'relay:heartbeat' };

interface RelayInboundEnvelope {
  from: string;
  msg: RelayInboundMsg;
}

interface HostHandoffPayload {
  newHostId: string;
  snapshot: RoomSnapshot;
  meta: {
    finishCounter: number;
    lastEventType: RaceEventType | null;
    nextEventAt: number | null;
  };
}

interface RelayOutboundEnvelope {
  hostId: string;
  target?: string;
  ping?: boolean;
  serverNow?: number;
  handoff?: HostHandoffPayload;
  msg?: ServerMessage;
}

export interface CloudRelayHandlers {
  onConnectionChange: (connected: boolean) => void;
  onServerMessage: (msg: ServerMessage) => void;
}

export class CloudRelayClient {
  private readonly myId: string;
  private readonly handlers: CloudRelayHandlers;

  private client: MqttClient | null = null;
  private brokerIndex = 0;
  private hasJoinedEver = false;
  private destroyed = false;
  private connected = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private currentCode: string | null = null;
  private isHost = false;
  private hostRoom: EngineRoom | null = null;
  private guestLastSeen = new Map<string, number>();

  private lastSnapshot: RoomSnapshot | null = null;
  private lastHostSeenAt = 0;
  private lastServerOffsetMs = 0;

  private hostTickTimer: ReturnType<typeof setInterval> | null = null;
  private hostPingTimer: ReturnType<typeof setInterval> | null = null;
  private guestLoopTimer: ReturnType<typeof setInterval> | null = null;
  private beaconRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private quickPlayTimer: ReturnType<typeof setTimeout> | null = null;
  private joinTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

  private pendingJoinResolve: ((ok: boolean) => void) | null = null;
  private publicCollector: Map<string, PublicBeacon> | null = null;
  private publicFilterMode: GameMode | null = null;

  private readonly boundBeforeUnload = () => {
    this.handleAbruptUnload();
  };

  constructor(handlers: CloudRelayHandlers) {
    this.myId = makePlayerId();
    this.handlers = handlers;
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.boundBeforeUnload);
    }
  }

  connect() {
    if (this.destroyed) return;
    if (this.client && this.connected) return;
    this.cleanupClientOnly();

    const url = RELAY_BROKERS[this.brokerIndex % RELAY_BROKERS.length];
    const client = mqtt.connect(url, {
      clientId: `reco_${this.myId}_${Math.random().toString(36).slice(2, 6)}`,
      clean: true,
      connectTimeout: 4500,
      reconnectPeriod: 0,
      keepalive: 25,
    });
    this.client = client;

    let opened = false;
    const connectGuard = setTimeout(() => {
      if (!opened && !this.destroyed && this.client === client) {
        client.end(true);
        this.scheduleReconnect(!this.hasJoinedEver);
      }
    }, 4800);

    client.on('connect', () => {
      if (this.destroyed || this.client !== client) return;
      opened = true;
      clearTimeout(connectGuard);
      this.connected = true;
      const resumeCode = this.currentCode;
      const resumeAsHost = this.isHost && Boolean(this.hostRoom);
      this.handlers.onConnectionChange(true);

      if (resumeCode && this.currentCode === resumeCode) {
        const outTopic = this.outTopic(resumeCode);
        client.subscribe(outTopic, { qos: 0 });
        if (resumeAsHost) {
          client.subscribe(this.inTopic(resumeCode), { qos: 0 });
        } else {
          this.publishIn(resumeCode, {
            type: 'room:rejoin',
            code: resumeCode,
            playerId: this.myId,
          });
        }
      }
    });

    client.on('message', (topic, payload) => {
      if (this.destroyed || this.client !== client) return;
      const text = payload.toString();
      if (!text) return;

      if (this.publicCollector && topic.startsWith(`${TOPIC_PREFIX}/public/`)) {
        try {
          const beacon = JSON.parse(text) as PublicBeacon;
          if (
            beacon &&
            beacon.code &&
            beacon.hostId !== this.myId &&
            beacon.gameMode === this.publicFilterMode &&
            beacon.phase === 'LOBBY' &&
            beacon.playersCount < MAX_PLAYERS_PER_ROOM &&
            Date.now() - beacon.updatedAt < 25_000
          ) {
            this.publicCollector.set(beacon.code, beacon);
          }
        } catch {
          // Ignore malformed beacon
        }
        return;
      }

      if (this.currentCode && topic === this.inTopic(this.currentCode) && this.isHost && this.hostRoom) {
        try {
          const env = JSON.parse(text) as RelayInboundEnvelope;
          if (env && env.from && env.msg) {
            this.handleHostInbound(env.from, env.msg);
          }
        } catch {
          // Ignore malformed inbound
        }
        return;
      }

      if (this.currentCode && topic === this.outTopic(this.currentCode)) {
        try {
          const env = JSON.parse(text) as RelayOutboundEnvelope;
          if (!env || env.hostId === this.myId) return;
          if (env.target && env.target !== this.myId) return;

          this.lastHostSeenAt = Date.now();
          if (typeof env.serverNow === 'number') {
            this.lastServerOffsetMs = env.serverNow - Date.now();
          }

          if (env.handoff) {
            if (env.handoff.newHostId === this.myId) {
              this.promoteSelfFromSnapshot(env.handoff.snapshot, env.handoff.meta);
            }
            return;
          }

          if (env.ping || !env.msg) return;

          if (env.msg.type === 'session:welcome') {
            this.hasJoinedEver = true;
            this.lastSnapshot = env.msg.room;
            this.lastServerOffsetMs = env.msg.room.serverNow - Date.now();
            this.resolvePendingJoin(true);
          } else if (env.msg.type === 'room:state') {
            this.lastSnapshot = env.msg.room;
            this.lastServerOffsetMs = env.msg.room.serverNow - Date.now();
          } else if (env.msg.type === 'room:error') {
            this.resolvePendingJoin(false);
          }

          this.handlers.onServerMessage(env.msg);
        } catch {
          // Ignore malformed outbound
        }
      }
    });

    client.on('error', () => {
      if (!opened) {
        clearTimeout(connectGuard);
        client.end(true);
        this.scheduleReconnect(!this.hasJoinedEver);
      }
    });

    client.on('close', () => {
      clearTimeout(connectGuard);
      if (this.destroyed || this.client !== client) return;
      const wasConnected = this.connected;
      this.connected = false;
      if (wasConnected) {
        this.handlers.onConnectionChange(false);
      }
      this.scheduleReconnect(!this.hasJoinedEver && !opened);
    });
  }

  private scheduleReconnect(rotateBroker: boolean) {
    if (this.destroyed || this.reconnectTimer) return;
    if (rotateBroker) {
      this.brokerIndex = (this.brokerIndex + 1) % RELAY_BROKERS.length;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 1000);
  }

  private cleanupClientOnly() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.client) {
      this.client.removeAllListeners();
      try {
        this.client.end(true);
      } catch {
        // Ignore
      }
      this.client = null;
    }
  }

  destroy() {
    this.destroyed = true;
    this.handleAbruptUnload();
    this.clearRoomState();
    this.cleanupClientOnly();
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.boundBeforeUnload);
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  sendMessage(msg: ClientMessage) {
    if (msg.type === 'room:leave') {
      this.leaveRoomCleanly();
      return;
    }

    if (!this.connected || !this.client) {
      this.connect();
      return;
    }

    if (msg.type === 'room:create') {
      const mode: GameMode = msg.gameMode === 'team' ? 'team' : 'ffa';
      this.createRoomAsHost(msg.name, msg.colorId, msg.carType, Boolean(msg.isPublic), mode);
      return;
    }

    if (msg.type === 'room:quick_play') {
      const mode: GameMode = msg.gameMode === 'team' ? 'team' : 'ffa';
      void this.handleQuickPlay(msg.name, msg.colorId, msg.carType, mode);
      return;
    }

    if (msg.type === 'room:join') {
      const code = String(msg.code || '').trim().toUpperCase();
      void this.joinRoomByCode(code, msg.name, msg.colorId, msg.carType).then((ok) => {
        if (!ok && this.currentCode === code && !this.lastSnapshot) {
          this.leaveRoomLocal();
          this.handlers.onServerMessage({
            type: 'room:error',
            message: `Room "${code}" not found.`,
          });
        }
      });
      return;
    }

    if (msg.type === 'room:rejoin') {
      if (this.currentCode && !this.isHost) {
        this.publishIn(this.currentCode, msg);
      }
      return;
    }

    if (!this.currentCode) return;

    if (this.isHost && this.hostRoom) {
      const me = this.hostRoom.players.get(this.myId);
      if (me) {
        applyEngineClientMessage(this.hostRoom, me, msg, this.makeHostCallbacks());
      }
    } else {
      this.publishIn(this.currentCode, msg);
    }
  }

  private inTopic(code: string) {
    return `${TOPIC_PREFIX}/room/${code}/in`;
  }

  private outTopic(code: string) {
    return `${TOPIC_PREFIX}/room/${code}/out`;
  }

  private publicTopic(mode: GameMode, code: string) {
    return `${TOPIC_PREFIX}/public/${mode}/${code}`;
  }

  private publishIn(code: string, msg: RelayInboundMsg) {
    if (!this.client || !this.connected) return;
    const env: RelayInboundEnvelope = { from: this.myId, msg };
    this.client.publish(this.inTopic(code), JSON.stringify(env), { qos: 0 });
  }

  private publishOut(code: string, env: RelayOutboundEnvelope) {
    if (!this.client || !this.connected) return;
    this.client.publish(this.outTopic(code), JSON.stringify(env), { qos: 0 });
  }

  private makeHostCallbacks(): EngineCallbacks {
    return {
      sendToPlayer: (targetId, msg) => {
        if (targetId === this.myId) {
          this.handlers.onServerMessage(msg);
        } else if (this.currentCode) {
          this.publishOut(this.currentCode, { hostId: this.myId, target: targetId, msg });
        }
      },
      broadcastRoomState: (room) => {
        const snapshot = serializeRoom(room);
        this.lastSnapshot = snapshot;
        const msg: ServerMessage = { type: 'room:state', room: snapshot };
        this.handlers.onServerMessage(msg);
        if (this.currentCode) {
          this.publishOut(this.currentCode, { hostId: this.myId, msg });
        }
      },
      broadcastMessage: (_room, msg) => {
        this.handlers.onServerMessage(msg);
        if (this.currentCode) {
          this.publishOut(this.currentCode, { hostId: this.myId, msg });
        }
      },
      onPlayerRemoved: (_room, playerId) => {
        this.guestLastSeen.delete(playerId);
        this.syncPublicBeacon();
      },
      onRoomEmpty: () => {
        this.clearPublicBeacon();
      },
      onPhaseChanged: () => {
        this.syncPublicBeacon();
      },
    };
  }

  private createRoomAsHost(
    name: string,
    colorId: string,
    carType: ClientMessage extends never ? never : Parameters<typeof createEngineRoom>[0]['carType'],
    isPublic: boolean,
    gameMode: GameMode
  ) {
    this.leaveRoomLocal();
    const code = makeRoomCode();
    const { room } = createEngineRoom({
      code,
      hostId: this.myId,
      name,
      colorId,
      carType,
      isPublic,
      gameMode,
    });

    this.currentCode = code;
    this.isHost = true;
    this.hostRoom = room;
    this.hasJoinedEver = true;
    this.guestLastSeen.clear();

    const snapshot = serializeRoom(room);
    this.lastSnapshot = snapshot;

    this.client?.subscribe([this.inTopic(code), this.outTopic(code)], { qos: 0 });
    this.startHostLoops();
    this.syncPublicBeacon();

    this.handlers.onServerMessage({
      type: 'session:welcome',
      playerId: this.myId,
      room: snapshot,
    });
  }

  private async handleQuickPlay(
    name: string,
    colorId: string,
    carType: Parameters<typeof createEngineRoom>[0]['carType'],
    gameMode: GameMode
  ) {
    this.leaveRoomLocal();
    if (!this.client || !this.connected) return;

    const collector = new Map<string, PublicBeacon>();
    this.publicCollector = collector;
    this.publicFilterMode = gameMode;

    const wildcardTopic = `${TOPIC_PREFIX}/public/${gameMode}/+`;
    await new Promise<void>((resolve) => {
      this.client?.subscribe(wildcardTopic, { qos: 0 }, () => {
        this.quickPlayTimer = setTimeout(resolve, 850);
      });
    });

    this.client?.unsubscribe(wildcardTopic);
    this.publicCollector = null;
    this.publicFilterMode = null;

    if (this.destroyed || this.currentCode) return;

    const candidates = Array.from(collector.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 3);

    for (const cand of candidates) {
      const joined = await this.joinRoomByCode(cand.code, name, colorId, carType, 1800);
      if (joined) return;
      if (this.lastSnapshot) return;
      // Clear stale ghost beacon if host didn't respond
      this.client?.publish(this.publicTopic(gameMode, cand.code), '', { qos: 0, retain: true });
      this.leaveRoomLocal();
    }

    if (!this.destroyed && !this.currentCode) {
      this.createRoomAsHost(name, colorId, carType, true, gameMode);
    }
  }

  private joinRoomByCode(
    code: string,
    name: string,
    colorId: string,
    carType: Parameters<typeof addPlayerToEngineRoom>[1]['carType'],
    timeoutMs = 3500
  ): Promise<boolean> {
    this.leaveRoomLocal();
    if (!code || !this.client || !this.connected) {
      return Promise.resolve(false);
    }

    this.currentCode = code;
    this.isHost = false;
    this.lastSnapshot = null;
    this.lastHostSeenAt = Date.now();
    this.startGuestLoop();

    return new Promise<boolean>((resolve) => {
      this.pendingJoinResolve = resolve;
      this.joinTimeoutTimer = setTimeout(() => {
        this.resolvePendingJoin(false);
      }, timeoutMs);

      this.client?.subscribe(this.outTopic(code), { qos: 0 }, (err) => {
        if (err) {
          this.resolvePendingJoin(false);
          return;
        }
        this.publishIn(code, {
          type: 'room:join',
          code,
          name,
          colorId,
          carType,
        });
      });
    });
  }

  private resolvePendingJoin(ok: boolean) {
    if (this.joinTimeoutTimer) {
      clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
    if (this.pendingJoinResolve) {
      const fn = this.pendingJoinResolve;
      this.pendingJoinResolve = null;
      fn(ok);
    }
  }

  private handleHostInbound(fromId: string, msg: RelayInboundMsg) {
    const room = this.hostRoom;
    if (!room) return;
    this.guestLastSeen.set(fromId, Date.now());

    if (msg.type === 'relay:heartbeat') {
      const existing = room.players.get(fromId);
      if (existing && !existing.connected) {
        existing.connected = true;
        this.makeHostCallbacks().broadcastRoomState(room);
      }
      return;
    }

    if (msg.type === 'room:join') {
      const result = addPlayerToEngineRoom(room, {
        playerId: fromId,
        name: msg.name,
        colorId: msg.colorId,
        carType: msg.carType,
      });
      if (!result.ok) {
        if (this.currentCode) {
          this.publishOut(this.currentCode, {
            hostId: this.myId,
            target: fromId,
            msg: { type: 'room:error', message: result.error },
          });
        }
        return;
      }
      const snapshot = serializeRoom(room);
      this.lastSnapshot = snapshot;
      if (this.currentCode) {
        this.publishOut(this.currentCode, {
          hostId: this.myId,
          target: fromId,
          msg: { type: 'session:welcome', playerId: fromId, room: snapshot },
        });
        this.publishOut(this.currentCode, {
          hostId: this.myId,
          msg: { type: 'room:state', room: snapshot },
        });
      }
      this.handlers.onServerMessage({ type: 'room:state', room: snapshot });
      this.syncPublicBeacon();
      return;
    }

    if (msg.type === 'room:rejoin') {
      const existing = room.players.get(msg.playerId);
      if (!existing) {
        if (this.currentCode) {
          this.publishOut(this.currentCode, {
            hostId: this.myId,
            target: fromId,
            msg: { type: 'room:error', message: 'Session expired.' },
          });
        }
        return;
      }
      existing.connected = true;
      const snapshot = serializeRoom(room);
      if (this.currentCode) {
        this.publishOut(this.currentCode, {
          hostId: this.myId,
          target: fromId,
          msg: { type: 'session:welcome', playerId: existing.id, room: snapshot },
        });
        this.publishOut(this.currentCode, {
          hostId: this.myId,
          msg: { type: 'room:state', room: snapshot },
        });
      }
      this.handlers.onServerMessage({ type: 'room:state', room: snapshot });
      return;
    }

    const player = room.players.get(fromId);
    if (!player) return;
    applyEngineClientMessage(room, player, msg, this.makeHostCallbacks());
  }

  private startHostLoops() {
    this.stopLoops();
    this.hostTickTimer = setInterval(() => {
      if (!this.isHost || !this.hostRoom) return;
      stepEngineRoomTick(this.hostRoom, Date.now(), this.makeHostCallbacks());
    }, 50);

    this.hostPingTimer = setInterval(() => {
      if (!this.isHost || !this.hostRoom || !this.currentCode) return;
      const now = Date.now();
      if (this.hostRoom.phase !== 'RACING') {
        this.publishOut(this.currentCode, {
          hostId: this.myId,
          ping: true,
          serverNow: now,
        });
      }

      // Check stale guests
      const cb = this.makeHostCallbacks();
      for (const p of Array.from(this.hostRoom.players.values())) {
        if (p.id === this.myId) continue;
        const last = this.guestLastSeen.get(p.id) ?? now;
        const age = now - last;
        if (age > 20_000) {
          removePlayerFromEngineRoom(this.hostRoom, p.id, cb);
        } else if (age > 12_000 && p.connected) {
          p.connected = false;
          assignHostIfNeeded(this.hostRoom);
          checkRaceCompletion(this.hostRoom, cb);
          cb.broadcastRoomState(this.hostRoom);
        }
      }
    }, 2000);

    this.beaconRefreshTimer = setInterval(() => {
      this.syncPublicBeacon();
    }, 8000);
  }

  private startGuestLoop() {
    this.stopLoops();
    this.guestLoopTimer = setInterval(() => {
      if (this.isHost || !this.currentCode) return;
      this.publishIn(this.currentCode, { type: 'relay:heartbeat' });

      const snap = this.lastSnapshot;
      if (snap && Date.now() - this.lastHostSeenAt > 7500) {
        const candidates = snap.players
          .filter((p) => p.connected && !p.isHost)
          .sort((a, b) => a.id.localeCompare(b.id));
        if (candidates[0]?.id === this.myId) {
          const updatedPlayers = snap.players.map((p) =>
            p.isHost ? { ...p, isHost: false, connected: false } : p
          );
          const nextSnap: RoomSnapshot = { ...snap, players: updatedPlayers };
          this.promoteSelfFromSnapshot(nextSnap, {
            finishCounter: updatedPlayers.filter((p) => p.rank !== null).length,
            lastEventType: nextSnap.activeEvent?.type ?? null,
            nextEventAt: null,
          });
        }
      }
    }, 2500);
  }

  private promoteSelfFromSnapshot(
    snap: RoomSnapshot,
    meta: HostHandoffPayload['meta']
  ) {
    const offset = this.lastServerOffsetMs;
    const toLocalTime = (ts: number | null | undefined) =>
      typeof ts === 'number' ? ts - offset : null;

    const playersMap = new Map<string, EnginePlayer>();
    for (const p of snap.players) {
      playersMap.set(p.id, {
        ...p,
        isHost: p.id === this.myId,
        honkUntil: p.honkUntil ? p.honkUntil - offset : 0,
        bubbleUntil: p.bubbleUntil ? p.bubbleUntil - offset : 0,
        finishedAt: toLocalTime(p.finishedAt),
      });
    }

    const activeEvent = snap.activeEvent
      ? {
          ...snap.activeEvent,
          startedAt: snap.activeEvent.startedAt - offset,
          endsAt: snap.activeEvent.endsAt - offset,
        }
      : null;

    const room: EngineRoom = {
      code: snap.code,
      isPublic: snap.isPublic,
      gameMode: snap.gameMode ?? 'ffa',
      phase: snap.phase,
      players: playersMap,
      map: snap.map,
      previewEndsAt: toLocalTime(snap.previewEndsAt),
      raceStartedAt: toLocalTime(snap.raceStartedAt),
      roundEndsAt: toLocalTime(snap.roundEndsAt),
      roundNumber: snap.roundNumber,
      finishCounter: meta.finishCounter,
      activeEvent,
      nextEventAt: meta.nextEventAt ? meta.nextEventAt - offset : snap.phase === 'RACING' && !activeEvent ? Date.now() + 18_000 : null,
      lastEventType: meta.lastEventType,
      resultsSummary: snap.resultsSummary ?? null,
    };

    const now = Date.now();
    this.guestLastSeen.clear();
    for (const p of room.players.values()) {
      if (p.id !== this.myId) this.guestLastSeen.set(p.id, now);
    }

    this.isHost = true;
    this.hostRoom = room;
    this.currentCode = snap.code;
    this.client?.subscribe(this.inTopic(snap.code), { qos: 0 });
    this.startHostLoops();
    this.syncPublicBeacon();
    this.makeHostCallbacks().broadcastRoomState(room);
  }

  private syncPublicBeacon() {
    if (!this.isHost || !this.hostRoom || !this.client || !this.connected) return;
    const r = this.hostRoom;
    if (!r.isPublic) return;
    const topic = this.publicTopic(r.gameMode, r.code);
    if (r.phase === 'LOBBY' && r.players.size < MAX_PLAYERS_PER_ROOM) {
      const beacon: PublicBeacon = {
        code: r.code,
        gameMode: r.gameMode,
        hostId: this.myId,
        playersCount: r.players.size,
        phase: r.phase,
        updatedAt: Date.now(),
      };
      this.client.publish(topic, JSON.stringify(beacon), { qos: 0, retain: true });
    } else {
      this.client.publish(topic, '', { qos: 0, retain: true });
    }
  }

  private clearPublicBeacon() {
    if (!this.hostRoom || !this.hostRoom.isPublic || !this.client || !this.connected) return;
    this.client.publish(this.publicTopic(this.hostRoom.gameMode, this.hostRoom.code), '', {
      qos: 0,
      retain: true,
    });
  }

  private handoffHostBeforeLeaving() {
    if (!this.isHost || !this.hostRoom || !this.currentCode) return;
    const room = this.hostRoom;
    room.players.delete(this.myId);
    if (room.players.size === 0) {
      this.clearPublicBeacon();
      return;
    }
    assignHostIfNeeded(room);
    const nextHost = Array.from(room.players.values()).find((p) => p.isHost) ?? Array.from(room.players.values())[0];
    if (nextHost && this.connected) {
      this.publishOut(this.currentCode, {
        hostId: this.myId,
        handoff: {
          newHostId: nextHost.id,
          snapshot: serializeRoom(room),
          meta: {
            finishCounter: room.finishCounter,
            lastEventType: room.lastEventType,
            nextEventAt: room.nextEventAt,
          },
        },
      });
    }
  }

  private handleAbruptUnload() {
    if (!this.currentCode) return;
    if (this.isHost) {
      this.handoffHostBeforeLeaving();
    } else {
      this.publishIn(this.currentCode, { type: 'room:leave' });
    }
  }

  private leaveRoomCleanly() {
    if (this.currentCode) {
      if (this.isHost) {
        this.handoffHostBeforeLeaving();
      } else {
        this.publishIn(this.currentCode, { type: 'room:leave' });
      }
    }
    this.leaveRoomLocal();
  }

  private leaveRoomLocal() {
    const code = this.currentCode;
    if (code && this.client && this.connected) {
      this.client.unsubscribe([this.inTopic(code), this.outTopic(code)]);
    }
    this.clearRoomState();
  }

  private clearRoomState() {
    this.stopLoops();
    this.resolvePendingJoin(false);
    if (this.quickPlayTimer) {
      clearTimeout(this.quickPlayTimer);
      this.quickPlayTimer = null;
    }
    if (this.publicFilterMode && this.client && this.connected) {
      this.client.unsubscribe(`${TOPIC_PREFIX}/public/${this.publicFilterMode}/+`);
    }
    this.publicCollector = null;
    this.publicFilterMode = null;
    this.currentCode = null;
    this.isHost = false;
    this.hostRoom = null;
    this.lastSnapshot = null;
    this.guestLastSeen.clear();
  }

  private stopLoops() {
    if (this.hostTickTimer) {
      clearInterval(this.hostTickTimer);
      this.hostTickTimer = null;
    }
    if (this.hostPingTimer) {
      clearInterval(this.hostPingTimer);
      this.hostPingTimer = null;
    }
    if (this.guestLoopTimer) {
      clearInterval(this.guestLoopTimer);
      this.guestLoopTimer = null;
    }
    if (this.beaconRefreshTimer) {
      clearInterval(this.beaconRefreshTimer);
      this.beaconRefreshTimer = null;
    }
  }
}
