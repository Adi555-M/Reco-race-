import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpCircle,
  Car,
  CloudFog,
  Construction,
  Crosshair,
  Flag,
  Ghost,
  LogOut,
  Maximize2,
  MessageSquare,
  RotateCcw,
  Send,
  Shuffle,
  Volume2,
  VolumeX,
  Waves,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import {
  drawCheckpointMarker,
  drawDestinationOverlay,
  drawIllustratedMapCar,
  drawMapBubble,
  PREVIEW_SCALE,
} from '../game/mapRenderer.ts';
import type { LiveBubble, LivePosition, RaceToast } from '../hooks/useGameSocket.ts';
import {
  ALLOWED_EMOTES,
  ALLOWED_QUICK_MESSAGES,
  CAR_COLORS,
  type ActiveRaceEvent,
  type BubbleKind,
  type GameMap,
  type RaceEventType,
  type RoomSnapshot,
} from '../shared/types.ts';

interface NavigatorScreenProps {
  room: RoomSnapshot;
  playerId: string;
  map: GameMap;
  offscreenMap: HTMLCanvasElement;
  clockOffsetMs: number;
  remotePositionsRef: React.MutableRefObject<Map<string, LivePosition>>;
  bubblesRef: React.MutableRefObject<Map<string, LiveBubble>>;
  ghostPosRef?: React.MutableRefObject<{ x: number; y: number; angle: number } | null>;
  activeEvent: ActiveRaceEvent | null;
  toasts: RaceToast[];
  soundEnabled: boolean;
  onToggleSound: (val: boolean) => void;
  onSendNavCallout: (label: string, targetX?: number, targetY?: number) => void;
  onSendEmote: (emote: string) => void;
  onSendQuickChat: (message: string) => void;
  onLeaveRoom: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

function formatDist(px: number): string {
  if (px >= 1000) return `${(px / 1000).toFixed(2)} km`;
  return `${Math.round(px)} m`;
}

export function NavigatorScreen({
  room,
  playerId,
  map,
  offscreenMap,
  clockOffsetMs,
  remotePositionsRef,
  bubblesRef,
  ghostPosRef,
  activeEvent,
  toasts,
  soundEnabled,
  onToggleSound,
  onSendNavCallout,
  onSendEmote,
  onSendQuickChat,
  onLeaveRoom,
}: NavigatorScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const me = useMemo(() => room.players.find((p) => p.id === playerId) ?? room.players[0], [playerId, room.players]);
  const myTeam = me?.team ?? 'A';
  const myDriver = useMemo(
    () =>
      room.players.find((p) => (p.team ?? 'A') === myTeam && (p.role ?? 'driver') === 'driver') ??
      room.players.find((p) => (p.team ?? 'A') === myTeam && p.id !== playerId) ??
      null,
    [myTeam, playerId, room.players]
  );

  const [elapsedMs, setElapsedMs] = useState(0);
  const [driverKmh, setDriverKmh] = useState(0);
  const [driverDistPx, setDriverDistPx] = useState(0);
  const [finishCountdownSecs, setFinishCountdownSecs] = useState<number | null>(null);
  const [sentBadge, setSentBadge] = useState<string | null>(null);
  const [rotateLandscape, setRotateLandscape] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [customChatText, setCustomChatText] = useState('');
  const [liveEventBanner, setLiveEventBanner] = useState<{
    type: RaceEventType;
    label: string;
    secsLeft: number;
  } | null>(null);
  const activeEventRef = useRef<ActiveRaceEvent | null>(activeEvent);
  activeEventRef.current = activeEvent;
  const roundEndsAtRef = useRef(room.roundEndsAt);
  roundEndsAtRef.current = room.roundEndsAt;
  const teamFinishedRef = useRef(Boolean(myDriver?.finishedAt));
  teamFinishedRef.current = Boolean(myDriver?.finishedAt);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [followCar, setFollowCar] = useState(false);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const followCarRef = useRef(false);
  followCarRef.current = followCar;

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const lastDragRef = useRef<{ x: number; y: number } | null>(null);
  const waypointPingRef = useRef<{ x: number; y: number; expiresAt: number } | null>(null);

  const playersRef = useRef(room.players);
  playersRef.current = room.players;

  useEffect(() => {
    const checkOrientation = () => {
      const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
      setRotateLandscape(isTouch && window.innerHeight > window.innerWidth);
    };
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    return () => window.removeEventListener('resize', checkOrientation);
  }, []);

  const clampPan = useCallback((nextZoom: number, nextX: number, nextY: number) => {
    const stage = stageRef.current;
    if (!stage || nextZoom <= 1.01) return { x: 0, y: 0 };
    const maxOffsetX = (stage.clientWidth * (nextZoom - 1)) / 2 + 60;
    const maxOffsetY = (stage.clientHeight * (nextZoom - 1)) / 2 + 60;
    return {
      x: Math.max(-maxOffsetX, Math.min(maxOffsetX, nextX)),
      y: Math.max(-maxOffsetY, Math.min(maxOffsetY, nextY)),
    };
  }, []);

  const applyZoom = useCallback(
    (targetZoom: number) => {
      const clampedZ = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(targetZoom * 100) / 100));
      zoomRef.current = clampedZ;
      const nextPan = clampPan(clampedZ, panRef.current.x, panRef.current.y);
      panRef.current = nextPan;
      setZoom(clampedZ);
      setPan(nextPan);
    },
    [clampPan]
  );

  const resetView = useCallback(() => {
    setFollowCar(false);
    followCarRef.current = false;
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const triggerCallout = useCallback(
    (label: string, targetX?: number, targetY?: number) => {
      soundEngine.unlock();
      soundEngine.playClick();
      onSendNavCallout(label, targetX, targetY);
      setSentBadge(label);
      setTimeout(() => {
        setSentBadge((cur) => (cur === label ? null : cur));
      }, 1800);
    },
    [onSendNavCallout]
  );

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastHudSync = 0;
    const smoothed = new Map<string, { x: number; y: number; angle: number; speed: number }>();

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const drivers = playersRef.current.filter((p) => (p.role ?? 'driver') !== 'navigator');

      for (const p of drivers) {
        const target = remotePositionsRef.current.get(p.id) ?? {
          x: p.x,
          y: p.y,
          angle: p.angle,
          speed: p.speed,
          honkUntil: p.honkUntil,
        };
        const cur = smoothed.get(p.id);
        if (!cur) {
          smoothed.set(p.id, { x: target.x, y: target.y, angle: target.angle, speed: target.speed });
        } else {
          const lerp = Math.min(1, dt * 14);
          cur.x += (target.x - cur.x) * lerp;
          cur.y += (target.y - cur.y) * lerp;
          let diff = target.angle - cur.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          cur.angle += diff * lerp;
          cur.speed = target.speed;
        }
      }

      if (now - lastHudSync >= 90) {
        lastHudSync = now;
        const sNow = Date.now() + clockOffsetMs;
        setElapsedMs(Math.max(0, sNow - (room.raceStartedAt ?? sNow)));
        if (!teamFinishedRef.current && roundEndsAtRef.current !== null) {
          setFinishCountdownSecs(Math.max(0, Math.ceil((roundEndsAtRef.current - sNow) / 1000)));
        } else {
          setFinishCountdownSecs(null);
        }
        const evtCand = activeEventRef.current;
        if (evtCand && sNow < evtCand.endsAt) {
          setLiveEventBanner({
            type: evtCand.type,
            label: evtCand.label,
            secsLeft: Math.max(0.1, (evtCand.endsAt - sNow) / 1000),
          });
        } else {
          setLiveEventBanner(null);
        }
        if (myDriver) {
          const pos = smoothed.get(myDriver.id) ?? {
            x: myDriver.x,
            y: myDriver.y,
            angle: myDriver.angle,
            speed: myDriver.speed,
          };
          setDriverKmh(Math.round(Math.abs(pos.speed) * 1.32));
          setDriverDistPx(Math.hypot(pos.x - map.destination.x, pos.y - map.destination.y));
        }
      }

      if (followCarRef.current && myDriver && canvasRef.current && stageRef.current) {
        const pos = smoothed.get(myDriver.id);
        const stage = stageRef.current;
        const c = canvasRef.current;
        if (pos && c.clientWidth > 0 && c.clientHeight > 0) {
          const normX = pos.x / map.width - 0.5;
          const normY = pos.y / map.height - 0.5;
          const z = Math.max(1.8, zoomRef.current);
          if (zoomRef.current < 1.8) {
            zoomRef.current = z;
            setZoom(z);
          }
          const rawPanX = -normX * c.clientWidth * z;
          const rawPanY = -normY * c.clientHeight * z;
          const clamped = clampPan(z, rawPanX, rawPanY);
          panRef.current = clamped;
          setPan(clamped);
          void stage;
        }
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(offscreenMap, 0, 0);

          ctx.save();
          ctx.scale(PREVIEW_SCALE, PREVIEW_SCALE);
          const pulsePhase = now / 180;

          if (map.checkpoint) {
            const cpHit = Boolean(myDriver?.checkpointHit);
            drawCheckpointMarker(
              ctx,
              map.checkpoint.x,
              map.checkpoint.y,
              map.checkpoint.r * 1.4,
              cpHit,
              pulsePhase
            );
          }

          drawDestinationOverlay(
            ctx,
            map.destination.x,
            map.destination.y,
            map.destination.r * 1.4,
            pulsePhase,
            true
          );

          // Draw live directional cones + illustrated cars for Group A & Group B
          for (const d of drivers) {
            const pos = smoothed.get(d.id) ?? { x: d.x, y: d.y, angle: d.angle, speed: d.speed };
            const isMine = (d.team ?? 'A') === myTeam;
            const palette = CAR_COLORS.find((c) => c.id === d.colorId) ?? CAR_COLORS[0];

            // Sightline & headlight cone for Navigator awareness
            ctx.save();
            ctx.translate(pos.x, pos.y);
            ctx.rotate(pos.angle);
            ctx.fillStyle = isMine ? 'rgba(56, 189, 248, 0.25)' : 'rgba(244, 63, 94, 0.16)';
            ctx.beginPath();
            ctx.moveTo(20, 0);
            ctx.arc(20, 0, isMine ? 220 : 150, -0.35, 0.35);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            if (isMine) {
              ctx.save();
              ctx.strokeStyle = '#38BDF8';
              ctx.lineWidth = 6;
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, 76 + Math.sin(pulsePhase * 1.4) * 8, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }

            const fakePlayer = { ...d, x: pos.x, y: pos.y, angle: pos.angle };
            const label = isMine
              ? `★ ${d.name} (GRP ${d.team ?? 'A'})`
              : `${d.name} (GRP ${d.team ?? 'B'})`;
            drawIllustratedMapCar(ctx, fakePlayer, pos.x, pos.y, label);

            // Render active emote or quick-chat bubble (driver's own or their teammate navigator's)
            const wallNow = Date.now();
            let activeBubble: { kind: BubbleKind; text: string } | null = null;
            const directB = bubblesRef.current.get(d.id);
            if (directB && directB.until > wallNow) {
              activeBubble = { kind: directB.kind, text: directB.text };
            } else {
              let latestUntil = 0;
              for (const pl of playersRef.current) {
                if ((pl.team ?? 'A') === (d.team ?? 'A') && pl.role === 'navigator') {
                  const navB = bubblesRef.current.get(pl.id);
                  if (navB && navB.until > wallNow && navB.until > latestUntil) {
                    latestUntil = navB.until;
                    activeBubble = { kind: navB.kind, text: navB.text };
                  }
                }
              }
            }
            if (activeBubble) {
              drawMapBubble(ctx, pos.x, pos.y, activeBubble.text, activeBubble.kind);
            }
            void palette;
          }

          // Active race event overlays on Navigator map (Fake Finishes, Road Blocks, Surge Traffic, Ghost Car)
          const sNowDraw = Date.now() + clockOffsetMs;
          const evtLive = activeEventRef.current;
          const curEvt = evtLive && sNowDraw < evtLive.endsAt ? evtLive : null;
          if (curEvt?.type === 'fake_finish' && curEvt.fakeFinishes) {
            for (const ff of curEvt.fakeFinishes) {
              drawDestinationOverlay(ctx, ff.x, ff.y, ff.r * 1.2, pulsePhase, false);
            }
          }
          if (curEvt?.type === 'road_block' && curEvt.roadBlocks) {
            for (const rb of curEvt.roadBlocks) {
              const px = -Math.sin(rb.angle);
              const py = Math.cos(rb.angle);
              ctx.save();
              ctx.strokeStyle = '#EA580C';
              ctx.lineWidth = 18;
              ctx.beginPath();
              ctx.moveTo(rb.x - px * rb.halfWidth, rb.y - py * rb.halfWidth);
              ctx.lineTo(rb.x + px * rb.halfWidth, rb.y + py * rb.halfWidth);
              ctx.stroke();
              ctx.strokeStyle = '#FACC15';
              ctx.lineWidth = 7;
              ctx.stroke();
              ctx.restore();
            }
          }
          if (curEvt?.type === 'traffic_surge' && curEvt.surgeCars) {
            const surgeElapsed = Math.max(0, (sNowDraw - curEvt.startedAt) / 1000);
            for (const sc of curEvt.surgeCars) {
              const sx = Math.max(20, Math.min(map.width - 20, sc.x + Math.cos(sc.angle) * sc.speed * surgeElapsed));
              const sy = Math.max(20, Math.min(map.height - 20, sc.y + Math.sin(sc.angle) * sc.speed * surgeElapsed));
              drawIllustratedMapCar(
                ctx,
                {
                  id: sc.id,
                  name: 'AI',
                  colorId: sc.colorId,
                  carType: 'sport',
                  isHost: false,
                  ready: true,
                  connected: true,
                  x: sx,
                  y: sy,
                  angle: sc.angle,
                  speed: sc.speed,
                  checkpointHit: false,
                  finishedAt: null,
                  finishTimeMs: null,
                  rank: null,
                  honkUntil: 0,
                },
                sx,
                sy,
                'AI'
              );
            }
          }
          if (curEvt?.type === 'ghost_car' && curEvt.ghostCar) {
            const gp = ghostPosRef?.current ?? {
              x: curEvt.ghostCar.x,
              y: curEvt.ghostCar.y,
              angle: curEvt.ghostCar.angle,
            };
            drawIllustratedMapCar(
              ctx,
              {
                id: `ghost_${curEvt.id}`,
                name: curEvt.ghostCar.name,
                colorId: curEvt.ghostCar.colorId,
                carType: curEvt.ghostCar.carType,
                isHost: false,
                ready: true,
                connected: true,
                x: gp.x,
                y: gp.y,
                angle: gp.angle,
                speed: 114,
                checkpointHit: false,
                finishedAt: null,
                finishTimeMs: null,
                rank: null,
                honkUntil: 0,
              },
              gp.x,
              gp.y,
              curEvt.ghostCar.name
            );
          }

          // Navigator Waypoint Ping ripple
          if (waypointPingRef.current) {
            if (now >= waypointPingRef.current.expiresAt) {
              waypointPingRef.current = null;
            } else {
              const wp = waypointPingRef.current;
              const ring = 45 + Math.sin(now / 110) * 14;
              ctx.save();
              ctx.strokeStyle = '#FACC15';
              ctx.lineWidth = 7;
              ctx.beginPath();
              ctx.arc(wp.x, wp.y, ring, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = '#FACC15';
              ctx.beginPath();
              ctx.arc(wp.x, wp.y, 16, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [bubblesRef, clampPan, clockOffsetMs, ghostPosRef, map, myDriver, myTeam, offscreenMap, remotePositionsRef, room.raceStartedAt]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    applyZoom(zoomRef.current + delta);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { dist: Math.max(10, dist), zoom: zoomRef.current };
      dragStartRef.current = null;
      lastDragRef.current = null;
    } else if (pointersRef.current.size === 1) {
      dragStartRef.current = { x: e.clientX, y: e.clientY, moved: false };
      lastDragRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scaleFactor = dist / pinchStartRef.current.dist;
      setFollowCar(false);
      applyZoom(pinchStartRef.current.zoom * scaleFactor);
    } else if (pointersRef.current.size === 1 && lastDragRef.current) {
      if (dragStartRef.current) {
        const totalMove = Math.hypot(e.clientX - dragStartRef.current.x, e.clientY - dragStartRef.current.y);
        if (totalMove > 8) dragStartRef.current.moved = true;
      }
      if (zoomRef.current > 1.01) {
        const dx = e.clientX - lastDragRef.current.x;
        const dy = e.clientY - lastDragRef.current.y;
        lastDragRef.current = { x: e.clientX, y: e.clientY };
        setFollowCar(false);
        const mappedDx = rotateLandscape ? dy : dx;
        const mappedDy = rotateLandscape ? -dx : dy;
        const clamped = clampPan(zoomRef.current, panRef.current.x + mappedDx, panRef.current.y + mappedDy);
        panRef.current = clamped;
        setPan(clamped);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasTap =
      pointersRef.current.size === 1 &&
      dragStartRef.current &&
      !dragStartRef.current.moved &&
      canvasRef.current;

    if (wasTap && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
      const mapX = Math.max(0, Math.min(map.width, relX * map.width));
      const mapY = Math.max(0, Math.min(map.height, relY * map.height));
      waypointPingRef.current = { x: mapX, y: mapY, expiresAt: performance.now() + 3600 };
      triggerCallout('HEAD TO PING', Math.round(mapX), Math.round(mapY));
    }

    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    dragStartRef.current = null;
    lastDragRef.current = null;
  };

  const finishedDriversCount = room.players.filter(
    (p) => (p.role ?? 'driver') !== 'navigator' && p.finishedAt !== null
  ).length;
  const totalDriversCount = room.players.filter((p) => (p.role ?? 'driver') !== 'navigator').length;

  return (
    <div
      className={
        rotateLandscape
          ? 'fixed top-1/2 left-1/2 w-[100dvh] h-[100dvw] -translate-x-1/2 -translate-y-1/2 rotate-90 bg-slate-950 text-white flex flex-col overflow-hidden select-none'
          : 'h-dvh w-full bg-slate-950 text-white flex flex-col overflow-hidden select-none'
      }
    >
      <header className="px-3 sm:px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`px-2.5 py-1 rounded-md text-xs font-extrabold shrink-0 ${
              myTeam === 'A' ? 'bg-sky-600 text-white' : 'bg-rose-600 text-white'
            }`}
          >
            Group {myTeam} Map
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-white truncate">
              Guiding: {myDriver ? myDriver.name : 'Teammate'}
            </p>
            <p className="text-[11px] text-slate-400 font-mono tabular-nums">
              {driverKmh} km/h · {formatDist(driverDistPx)} to Finish · {(elapsedMs / 1000).toFixed(1)}s · Done {finishedDriversCount}/{totalDriversCount}
              {finishCountdownSecs !== null ? ` · Ends ${finishCountdownSecs}s` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setFollowCar((prev) => !prev);
            }}
            className={`h-9 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
              followCar
                ? 'bg-sky-500 border-sky-300 text-slate-950'
                : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{followCar ? 'Following' : 'Follow Car'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleSound(!soundEnabled)}
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 flex items-center justify-center cursor-pointer"
            aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onLeaveRoom();
            }}
            className="h-9 px-2.5 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white border border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </header>

      <main className="relative flex-1 flex items-center justify-center p-2 min-h-0">
        <div
          ref={stageRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative w-full h-full flex items-center justify-center overflow-hidden touch-none rounded-lg border-2 border-slate-700 bg-slate-900"
        >
          <div
            className="w-full h-full flex items-center justify-center transition-transform duration-75 ease-out origin-center"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              cursor: zoom > 1.01 ? 'grab' : 'crosshair',
            }}
          >
            <canvas
              ref={canvasRef}
              width={offscreenMap.width}
              height={offscreenMap.height}
              className="max-w-full max-h-full w-auto h-auto object-contain"
            />
          </div>

          {/* Note, Active Race Event & Sent Feedback */}
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 pointer-events-none flex flex-col items-center gap-1.5">
            {liveEventBanner && (
              <div className="bg-amber-950/95 border border-amber-400 text-amber-100 px-3 py-1 rounded-lg text-xs font-extrabold inline-flex items-center gap-2 shadow-lg">
                {liveEventBanner.type === 'fog' ? (
                  <CloudFog className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'low_grip' ? (
                  <Waves className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'speed_boost' ? (
                  <Zap className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'ghost_car' ? (
                  <Ghost className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'traffic_surge' ? (
                  <Car className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'fake_finish' ? (
                  <Flag className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'road_block' ? (
                  <Construction className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'swap_positions' ? (
                  <Shuffle className="w-3.5 h-3.5" />
                ) : liveEventBanner.type === 'bouncy_cars' ? (
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                ) : (
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                )}
                <span>{liveEventBanner.label}</span>
                <span className="font-mono tabular-nums text-amber-300">
                  {liveEventBanner.secsLeft.toFixed(1)}s
                </span>
              </div>
            )}
            <div className="bg-slate-950/85 border border-slate-700 px-3 py-1 rounded-lg text-[11px] font-semibold text-slate-200 whitespace-nowrap">
              Tap anywhere on map to ping waypoint · Zoom to inspect turns
            </div>
            {sentBadge && (
              <div className="bg-indigo-600 text-white px-3 py-1 rounded-md text-xs font-extrabold shadow-lg">
                Sent to {myDriver?.name ?? 'Driver'}: {sentBadge}
              </div>
            )}
          </div>

          {/* Navigator Emote + Quick & Custom Chat Controls */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-3 left-3 z-10 flex flex-col items-start gap-1.5"
          >
            {chatOpen && (
              <div className="bg-slate-950/95 border border-slate-700 rounded-xl p-1.5 shadow-xl flex flex-col gap-1 min-w-[196px]">
                {ALLOWED_QUICK_MESSAGES.map((msg) => (
                  <button
                    key={msg}
                    type="button"
                    onClick={() => {
                      soundEngine.playBubble();
                      onSendQuickChat(msg);
                      setChatOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-sky-600 text-white text-xs font-bold cursor-pointer"
                  >
                    {msg}
                  </button>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = customChatText.trim().slice(0, 36);
                    if (!cleaned) return;
                    soundEngine.playBubble();
                    onSendQuickChat(cleaned);
                    setCustomChatText('');
                    setChatOpen(false);
                  }}
                  className="flex items-center gap-1 pt-1 mt-0.5 border-t border-slate-800"
                >
                  <input
                    type="text"
                    maxLength={36}
                    value={customChatText}
                    onChange={(e) => setCustomChatText(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    onKeyUp={(e) => e.stopPropagation()}
                    placeholder="Type message..."
                    className="w-full min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    disabled={!customChatText.trim()}
                    aria-label="Send message"
                    className="w-8 h-8 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            )}
            <div className="flex items-center gap-1 bg-slate-950/90 border border-slate-700 rounded-xl p-1 shadow-lg">
              {ALLOWED_EMOTES.map((emote) => (
                <button
                  key={emote}
                  type="button"
                  onClick={() => {
                    soundEngine.playBubble();
                    onSendEmote(emote);
                  }}
                  className="w-8 h-8 rounded-lg hover:bg-slate-800 active:scale-90 flex items-center justify-center text-base cursor-pointer"
                  title={`Send ${emote}`}
                >
                  {emote}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setChatOpen((prev) => !prev);
                }}
                className={`h-8 px-2 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                  chatOpen ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                }`}
              >
                {chatOpen ? <X className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5 text-sky-400" />}
              </button>
            </div>
          </div>

          {toasts.length > 0 && (
            <div className="absolute top-12 right-3 flex flex-col gap-1 pointer-events-none">
              {toasts.map((t) => (
                <div
                  key={t.id}
                  className="bg-slate-900/90 text-white text-xs font-semibold px-3 py-1.5 rounded-md border border-slate-700"
                >
                  {t.text}
                </div>
              ))}
            </div>
          )}

          {/* Zoom Controls */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5 bg-slate-950/90 border border-slate-700 rounded-xl p-1.5 shadow-lg"
          >
            <button
              type="button"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => {
                soundEngine.playClick();
                setFollowCar(false);
                applyZoom(zoomRef.current - 0.5);
              }}
              aria-label="Zoom out"
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center text-white cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="font-mono text-xs font-bold text-slate-200 px-1.5 tabular-nums min-w-[3.2rem] text-center">
              {zoom.toFixed(1)}x
            </span>
            <button
              type="button"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => {
                soundEngine.playClick();
                applyZoom(zoomRef.current + 0.5);
              }}
              aria-label="Zoom in"
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center text-white cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {zoom > 1.01 && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  resetView();
                }}
                aria-label="Reset zoom"
                className="h-8 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </main>

      {/* One-Tap Navigator Direction Callout Bar */}
      <footer className="px-3 py-2 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => triggerCallout('TURN LEFT')}
          className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Left</span>
        </button>
        <button
          type="button"
          onClick={() => triggerCallout('GO STRAIGHT')}
          className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 active:scale-95 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
          <span>Straight</span>
        </button>
        <button
          type="button"
          onClick={() => triggerCallout('TURN RIGHT')}
          className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>Right</span>
        </button>
        <button
          type="button"
          onClick={() => triggerCallout('U-TURN')}
          className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>U-Turn</span>
        </button>
        <button
          type="button"
          onClick={() => triggerCallout('USE BOOST!')}
          className="px-3.5 py-2 rounded-lg bg-lime-500 hover:bg-lime-400 active:scale-95 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Zap className="w-4 h-4 fill-slate-950" />
          <span>Boost!</span>
        </button>
      </footer>
    </div>
  );
}
