import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CloudRelayClient } from '../net/cloudRelay.ts';
import type {
  ActiveRaceEvent,
  BubbleKind,
  CarType,
  ClientMessage,
  GameMode,
  PlayerRole,
  RoomSnapshot,
  ServerMessage,
  TeamId,
} from '../shared/types.ts';

export interface LivePosition {
  x: number;
  y: number;
  angle: number;
  speed: number;
  honkUntil: number;
}

export interface LiveBubble {
  playerId: string;
  name: string;
  kind: BubbleKind;
  text: string;
  until: number; // local Date.now() timestamp
}

export interface RaceToast {
  id: number;
  text: string;
}

export interface NavCalloutBanner {
  id: number;
  fromName: string;
  label: string;
  targetX?: number;
  targetY?: number;
  expiresAt: number;
}

async function hasSameOriginWsBackend(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return false;
    const data = (await res.json()) as { ok?: unknown };
    return Boolean(data && data.ok === true);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function useGameSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const relayRef = useRef<CloudRelayClient | null>(null);
  const transportModeRef = useRef<'probing' | 'ws' | 'relay'>('probing');
  const everOpenedWsRef = useRef(false);
  const unmountedRef = useRef(false);

  const playerIdRef = useRef<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const intentionalLeaveRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingQueueRef = useRef<ClientMessage[]>([]);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clockOffsetRef = useRef(0);
  const lastEventIdRef = useRef<string | null>(null);

  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [toasts, setToasts] = useState<RaceToast[]>([]);
  const [navCallout, setNavCallout] = useState<NavCalloutBanner | null>(null);
  const [activeEvent, setActiveEvent] = useState<ActiveRaceEvent | null>(null);

  // Mutable refs for 60fps Canvas loop without causing React re-renders at 20Hz
  const remotePositionsRef = useRef<Map<string, LivePosition>>(new Map());
  const bubblesRef = useRef<Map<string, LiveBubble>>(new Map());
  const ghostPosRef = useRef<{ x: number; y: number; angle: number } | null>(null);

  const addToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const handleServerMessage = useCallback(
    (msg: ServerMessage) => {
      if (msg.type === 'session:welcome') {
        const offset = msg.room.serverNow - Date.now();
        clockOffsetRef.current = offset;
        playerIdRef.current = msg.playerId;
        roomCodeRef.current = msg.room.code;
        setPlayerId(msg.playerId);
        setRoom(msg.room);
        setClockOffsetMs(offset);
        setActiveEvent(msg.room.activeEvent ?? null);
        lastEventIdRef.current = msg.room.activeEvent?.id ?? null;
        ghostPosRef.current = msg.room.activeEvent?.ghostCar
          ? {
              x: msg.room.activeEvent.ghostCar.x,
              y: msg.room.activeEvent.ghostCar.y,
              angle: msg.room.activeEvent.ghostCar.angle,
            }
          : null;
        setError(null);

        const nextMap = new Map<string, LivePosition>();
        const nextBubbles = new Map<string, LiveBubble>();
        for (const p of msg.room.players) {
          nextMap.set(p.id, { x: p.x, y: p.y, angle: p.angle, speed: p.speed, honkUntil: p.honkUntil });
          if (p.bubbleText && p.bubbleKind && p.bubbleUntil && p.bubbleUntil - offset > Date.now()) {
            nextBubbles.set(p.id, {
              playerId: p.id,
              name: p.name,
              kind: p.bubbleKind,
              text: p.bubbleText,
              until: p.bubbleUntil - offset,
            });
          }
        }
        remotePositionsRef.current = nextMap;
        bubblesRef.current = nextBubbles;
      } else if (msg.type === 'room:state') {
        const offset = msg.room.serverNow - Date.now();
        clockOffsetRef.current = offset;
        roomCodeRef.current = msg.room.code;
        setRoom(msg.room);
        setClockOffsetMs(offset);
        setActiveEvent(msg.room.activeEvent ?? null);
        if (msg.room.activeEvent?.id && msg.room.activeEvent.id !== lastEventIdRef.current) {
          lastEventIdRef.current = msg.room.activeEvent.id;
          soundEngine.playEventAlert(msg.room.activeEvent.type);
          if (msg.room.activeEvent.type === 'ghost_car' && msg.room.activeEvent.ghostCar) {
            ghostPosRef.current = {
              x: msg.room.activeEvent.ghostCar.x,
              y: msg.room.activeEvent.ghostCar.y,
              angle: msg.room.activeEvent.ghostCar.angle,
            };
          } else {
            ghostPosRef.current = null;
          }
        } else if (!msg.room.activeEvent) {
          lastEventIdRef.current = null;
          ghostPosRef.current = null;
        }

        if (msg.room.phase === 'PREVIEW' || msg.room.phase === 'LOBBY') {
          const nextMap = new Map<string, LivePosition>();
          for (const p of msg.room.players) {
            nextMap.set(p.id, { x: p.x, y: p.y, angle: p.angle, speed: p.speed, honkUntil: p.honkUntil });
          }
          remotePositionsRef.current = nextMap;
          if (msg.room.phase === 'LOBBY') {
            bubblesRef.current.clear();
            ghostPosRef.current = null;
          }
        }
      } else if (msg.type === 'race:positions') {
        for (const p of msg.players) {
          if (p.id === playerIdRef.current) continue;
          remotePositionsRef.current.set(p.id, {
            x: p.x,
            y: p.y,
            angle: p.angle,
            speed: p.speed,
            honkUntil: p.honkUntil,
          });
        }
        if (msg.ghostCar !== undefined) {
          ghostPosRef.current = msg.ghostCar ?? null;
        }
      } else if (msg.type === 'race:honk') {
        const cur = remotePositionsRef.current.get(msg.playerId);
        if (cur) {
          cur.honkUntil = msg.until;
        }
      } else if (msg.type === 'race:bubble') {
        const localUntil = msg.until - clockOffsetRef.current;
        bubblesRef.current.set(msg.playerId, {
          playerId: msg.playerId,
          name: msg.name,
          kind: msg.kind,
          text: msg.text,
          until: localUntil,
        });
        if (msg.playerId !== playerIdRef.current) {
          soundEngine.playBubble();
          addToast(`${msg.name}: ${msg.text}`);
        }
      } else if (msg.type === 'race:event') {
        clockOffsetRef.current = msg.serverNow - Date.now();
        setClockOffsetMs(clockOffsetRef.current);
        setActiveEvent(msg.event);
        if (msg.event?.type === 'ghost_car' && msg.event.ghostCar) {
          ghostPosRef.current = {
            x: msg.event.ghostCar.x,
            y: msg.event.ghostCar.y,
            angle: msg.event.ghostCar.angle,
          };
        } else {
          ghostPosRef.current = null;
        }
        if (msg.event && msg.event.id !== lastEventIdRef.current) {
          lastEventIdRef.current = msg.event.id;
          soundEngine.playEventAlert(msg.event.type);
        } else if (!msg.event) {
          lastEventIdRef.current = null;
        }
      } else if (msg.type === 'race:player_finished') {
        const secs = (msg.finishTimeMs / 1000).toFixed(2);
        addToast(`#${msg.rank} ${msg.name} finished in ${secs}s`);
      } else if (msg.type === 'nav:callout') {
        const id = Date.now() + Math.random();
        setNavCallout({
          id,
          fromName: msg.fromName,
          label: msg.label,
          targetX: msg.targetX,
          targetY: msg.targetY,
          expiresAt: performance.now() + 4500,
        });
      } else if (msg.type === 'room:error') {
        setError(msg.message);
      }
    },
    [addToast]
  );

  const flushPendingQueue = useCallback(() => {
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    const queue = pendingQueueRef.current;
    if (queue.length === 0) return;
    pendingQueueRef.current = [];

    if (transportModeRef.current === 'ws' && wsRef.current?.readyState === WebSocket.OPEN) {
      for (const m of queue) {
        wsRef.current.send(JSON.stringify(m));
      }
    } else if (transportModeRef.current === 'relay' && relayRef.current?.isConnected()) {
      for (const m of queue) {
        relayRef.current.sendMessage(m);
      }
    } else {
      pendingQueueRef.current = queue;
    }
  }, []);

  const startCloudRelay = useCallback(() => {
    if (unmountedRef.current || relayRef.current) return;
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    transportModeRef.current = 'relay';
    const relay = new CloudRelayClient({
      onConnectionChange: (isConn) => {
        if (unmountedRef.current) return;
        setConnected(isConn);
        if (isConn) {
          setError(null);
          flushPendingQueue();
        }
      },
      onServerMessage: (msg) => {
        if (unmountedRef.current) return;
        handleServerMessage(msg);
      },
    });
    relayRef.current = relay;
    relay.connect();
  }, [flushPendingQueue, handleServerMessage]);

  const connectWebSocket = useCallback(
    (wsUrl: string, allowRelayFallback: boolean) => {
      if (unmountedRef.current) return;
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      transportModeRef.current = 'ws';
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      let openedThisSocket = false;

      ws.onopen = () => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        openedThisSocket = true;
        everOpenedWsRef.current = true;
        setConnected(true);
        setError(null);
        flushPendingQueue();
        if (roomCodeRef.current && playerIdRef.current && !intentionalLeaveRef.current) {
          ws.send(
            JSON.stringify({
              type: 'room:rejoin',
              code: roomCodeRef.current,
              playerId: playerIdRef.current,
            } satisfies ClientMessage)
          );
        }
      };

      ws.onmessage = (event) => {
        if (unmountedRef.current) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return;
        }
        handleServerMessage(msg);
      };

      ws.onclose = () => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        setConnected(false);
        wsRef.current = null;

        // If same-origin WS failed before ever opening (e.g. reverse proxy without WS upgrade), switch to Cloud Relay
        if (!openedThisSocket && !everOpenedWsRef.current && allowRelayFallback) {
          startCloudRelay();
          return;
        }

        if (!intentionalLeaveRef.current) {
          reconnectTimerRef.current = setTimeout(() => {
            connectWebSocket(wsUrl, allowRelayFallback);
          }, 1400);
        }
      };
    },
    [flushPendingQueue, handleServerMessage, startCloudRelay]
  );

  useEffect(() => {
    unmountedRef.current = false;
    intentionalLeaveRef.current = false;

    const customWsUrl = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();

    (async () => {
      if (customWsUrl) {
        connectWebSocket(customWsUrl, false);
        return;
      }

      const hasLocalBackend = await hasSameOriginWsBackend();
      if (unmountedRef.current) return;

      if (hasLocalBackend) {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        connectWebSocket(`${proto}//${window.location.host}/ws`, true);
      } else {
        // Static/serverless deployment (e.g. Vercel): use Cloud Relay directly
        startCloudRelay();
      }
    })();

    return () => {
      unmountedRef.current = true;
      intentionalLeaveRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      relayRef.current?.destroy();
      relayRef.current = null;
    };
  }, [connectWebSocket, startCloudRelay]);

  const sendMsg = useCallback((msg: ClientMessage) => {
    if (transportModeRef.current === 'ws' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
      return;
    }
    if (transportModeRef.current === 'relay' && relayRef.current?.isConnected()) {
      relayRef.current.sendMessage(msg);
      return;
    }

    // Queue high-level lobby/room actions briefly while connecting; drop transient 20Hz position frames
    if (msg.type === 'race:update') return;
    pendingQueueRef.current = [...pendingQueueRef.current.slice(-4), msg];
    if (!pendingTimerRef.current) {
      pendingTimerRef.current = setTimeout(() => {
        pendingTimerRef.current = null;
        if (pendingQueueRef.current.length > 0) {
          pendingQueueRef.current = [];
          setError('Unable to reach multiplayer server. Please check your connection and try again.');
        }
      }, 6500);
    }
  }, []);

  const createRoom = useCallback(
    (name: string, colorId: string, carType: CarType = 'sport', isPublic = false, gameMode: GameMode = 'ffa') => {
      intentionalLeaveRef.current = false;
      setError(null);
      sendMsg({ type: 'room:create', name, colorId, carType, isPublic, gameMode });
    },
    [sendMsg]
  );

  const quickPlay = useCallback(
    (name: string, colorId: string, carType: CarType = 'sport', gameMode: GameMode = 'ffa') => {
      intentionalLeaveRef.current = false;
      setError(null);
      sendMsg({ type: 'room:quick_play', name, colorId, carType, gameMode });
    },
    [sendMsg]
  );

  const joinRoom = useCallback(
    (code: string, name: string, colorId: string, carType: CarType = 'sport') => {
      intentionalLeaveRef.current = false;
      setError(null);
      sendMsg({ type: 'room:join', code: code.trim().toUpperCase(), name, colorId, carType });
    },
    [sendMsg]
  );

  const leaveRoom = useCallback(() => {
    intentionalLeaveRef.current = true;
    pendingQueueRef.current = [];
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    if (transportModeRef.current === 'relay') {
      relayRef.current?.sendMessage({ type: 'room:leave' });
    } else if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:leave' } satisfies ClientMessage));
    }
    roomCodeRef.current = null;
    playerIdRef.current = null;
    setRoom(null);
    setPlayerId(null);
    setActiveEvent(null);
    bubblesRef.current.clear();
    ghostPosRef.current = null;
    setError(null);
    setTimeout(() => {
      intentionalLeaveRef.current = false;
    }, 300);
  }, []);

  return {
    connected,
    playerId,
    room,
    error,
    setError,
    clockOffsetMs,
    toasts,
    navCallout,
    activeEvent,
    clearNavCallout: () => setNavCallout(null),
    remotePositionsRef,
    bubblesRef,
    ghostPosRef,
    createRoom,
    quickPlay,
    joinRoom,
    leaveRoom,
    setReady: (ready: boolean) => sendMsg({ type: 'lobby:ready', ready }),
    setColor: (colorId: string) => sendMsg({ type: 'lobby:color', colorId }),
    setCarType: (carType: CarType) => sendMsg({ type: 'lobby:car', carType }),
    setGameMode: (gameMode: GameMode) => sendMsg({ type: 'lobby:mode', gameMode }),
    setTeam: (team: TeamId) => sendMsg({ type: 'lobby:team', team }),
    setRole: (role: PlayerRole) => sendMsg({ type: 'lobby:role', role }),
    startGame: () => sendMsg({ type: 'lobby:start' }),
    sendUpdate: (x: number, y: number, angle: number, speed: number) =>
      sendMsg({ type: 'race:update', x, y, angle, speed }),
    sendHonk: () => sendMsg({ type: 'race:honk' }),
    sendEmote: (emote: string) => sendMsg({ type: 'race:emote', emote }),
    sendQuickChat: (message: string) => sendMsg({ type: 'race:chat', message }),
    sendCheckpoint: () => sendMsg({ type: 'race:checkpoint' }),
    sendFinish: () => sendMsg({ type: 'race:finish' }),
    sendNavCallout: (label: string, targetX?: number, targetY?: number) =>
      sendMsg({ type: 'nav:callout', label, targetX, targetY }),
    playAgain: () => sendMsg({ type: 'race:play_again' }),
  };
}
