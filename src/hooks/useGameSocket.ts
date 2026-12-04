import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine.ts';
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

export function useGameSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const intentionalLeaveRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  const addToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const connectSocket = useCallback(() => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setError(null);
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
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data as string) as ServerMessage;
      } catch {
        return;
      }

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
        } else if (!msg.room.activeEvent) {
          lastEventIdRef.current = null;
        }

        if (msg.room.phase === 'PREVIEW' || msg.room.phase === 'LOBBY') {
          const nextMap = new Map<string, LivePosition>();
          for (const p of msg.room.players) {
            nextMap.set(p.id, { x: p.x, y: p.y, angle: p.angle, speed: p.speed, honkUntil: p.honkUntil });
          }
          remotePositionsRef.current = nextMap;
          if (msg.room.phase === 'LOBBY') {
            bubblesRef.current.clear();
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
    };

    ws.onclose = () => {
      setConnected(false);
      if (!intentionalLeaveRef.current && roomCodeRef.current && playerIdRef.current) {
        reconnectTimerRef.current = setTimeout(() => {
          connectSocket();
        }, 1200);
      }
    };
  }, [addToast]);

  useEffect(() => {
    connectSocket();
    return () => {
      intentionalLeaveRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connectSocket]);

  const sendMsg = useCallback(
    (msg: ClientMessage) => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        connectSocket();
        const check = setInterval(() => {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            clearInterval(check);
            wsRef.current.send(JSON.stringify(msg));
          }
        }, 80);
        setTimeout(() => clearInterval(check), 3000);
        return;
      }
      wsRef.current.send(JSON.stringify(msg));
    },
    [connectSocket]
  );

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
    sendMsg({ type: 'room:leave' });
    roomCodeRef.current = null;
    playerIdRef.current = null;
    setRoom(null);
    setPlayerId(null);
    setActiveEvent(null);
    bubblesRef.current.clear();
    setError(null);
    setTimeout(() => {
      intentionalLeaveRef.current = false;
    }, 300);
  }, [sendMsg]);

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
