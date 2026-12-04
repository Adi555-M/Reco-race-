import { useCallback, useEffect, useRef, useState } from 'react';
import { LogOut, Maximize2, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import {
  drawCheckpointMarker,
  drawDestinationOverlay,
  drawPreviewStartMarkers,
  PREVIEW_SCALE,
} from '../game/mapRenderer.ts';
import type { BiomeType, GameMap, RoomSnapshot } from '../shared/types.ts';

interface MapPreviewScreenProps {
  room: RoomSnapshot;
  playerId: string;
  map: GameMap;
  offscreenMap: HTMLCanvasElement;
  clockOffsetMs: number;
  onLeaveRoom: () => void;
}

const BIOME_LABELS: Record<BiomeType, string> = {
  green_valley: 'Green Valley',
  small_city: 'Small City',
  desert_town: 'Desert Town',
};

const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

export function MapPreviewScreen({
  room,
  playerId,
  map,
  offscreenMap,
  clockOffsetMs,
  onLeaveRoom,
}: MapPreviewScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastBeepRef = useRef<number>(11);
  const [secondsLeft, setSecondsLeft] = useState(10);
  const [rotateLandscape, setRotateLandscape] = useState(false);

  // Interactive Zoom & Pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const lastDragRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapAtRef = useRef(0);

  const me = room.players.find((p) => p.id === playerId);

  const clampPan = useCallback((nextZoom: number, nextX: number, nextY: number) => {
    const stage = stageRef.current;
    if (!stage || nextZoom <= 1.01) return { x: 0, y: 0 };
    const maxOffsetX = (stage.clientWidth * (nextZoom - 1)) / 2 + 40;
    const maxOffsetY = (stage.clientHeight * (nextZoom - 1)) / 2 + 40;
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
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const checkOrientation = () => {
      const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
      setRotateLandscape(isTouch && window.innerHeight > window.innerWidth);
    };
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    return () => window.removeEventListener('resize', checkOrientation);
  }, []);

  useEffect(() => {
    let rafId = 0;

    const previewPlayers =
      room.gameMode === 'team'
        ? room.players.filter((p) => (p.role ?? 'driver') !== 'navigator')
        : room.players;

    const renderFrame = () => {
      const serverNow = Date.now() + clockOffsetMs;
      const msLeft = Math.max(0, (room.previewEndsAt ?? serverNow) - serverNow);
      const sec = Math.max(1, Math.ceil(msLeft / 1000));
      setSecondsLeft(sec);

      if (sec < lastBeepRef.current && sec >= 1 && sec <= 10) {
        lastBeepRef.current = sec;
        soundEngine.playCountdown(sec);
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

          const pulsePhase = performance.now() / 180;
          if (map.checkpoint) {
            drawCheckpointMarker(
              ctx,
              map.checkpoint.x,
              map.checkpoint.y,
              map.checkpoint.r * 1.4,
              false,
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
          drawPreviewStartMarkers(ctx, previewPlayers);
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [clockOffsetMs, map, offscreenMap, room.gameMode, room.players, room.previewEndsAt]);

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
      lastDragRef.current = null;
    } else if (pointersRef.current.size === 1) {
      const now = performance.now();
      if (now - lastTapAtRef.current < 280) {
        applyZoom(zoomRef.current > 1.3 ? 1 : 2.2);
        lastTapAtRef.current = 0;
      } else {
        lastTapAtRef.current = now;
      }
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
      applyZoom(pinchStartRef.current.zoom * scaleFactor);
    } else if (pointersRef.current.size === 1 && lastDragRef.current && zoomRef.current > 1.01) {
      const dx = e.clientX - lastDragRef.current.x;
      const dy = e.clientY - lastDragRef.current.y;
      lastDragRef.current = { x: e.clientX, y: e.clientY };
      const mappedDx = rotateLandscape ? dy : dx;
      const mappedDy = rotateLandscape ? -dx : dy;
      const clamped = clampPan(zoomRef.current, panRef.current.x + mappedDx, panRef.current.y + mappedDy);
      panRef.current = clamped;
      setPan(clamped);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const [rem] = Array.from(pointersRef.current.values());
      lastDragRef.current = { x: rem.x, y: rem.y };
    } else {
      lastDragRef.current = null;
    }
  };

  return (
    <div
      className={
        rotateLandscape
          ? 'fixed top-1/2 left-1/2 w-[100dvh] h-[100dvw] -translate-x-1/2 -translate-y-1/2 rotate-90 bg-slate-950 text-white flex flex-col overflow-hidden'
          : 'h-dvh w-full bg-slate-950 text-white flex flex-col overflow-hidden'
      }
    >
      <header className="px-4 py-2 flex items-center justify-between gap-4 bg-slate-900 border-b border-slate-800 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-xs font-semibold text-amber-400">
              Round {room.roundNumber} · {BIOME_LABELS[map.biome]}
            </p>
            {room.gameMode === 'team' && me && (
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-extrabold ${
                  me.role === 'navigator' ? 'bg-indigo-600 text-white' : 'bg-emerald-600 text-white'
                }`}
              >
                Group {me.team ?? 'A'} · {me.role === 'navigator' ? 'Map Navigator' : 'Driver'}
              </span>
            )}
          </div>
          <h1 className="font-display text-sm sm:text-lg font-bold text-white truncate">
            Memorize roads, banks, hotels, clubs &amp; restaurants
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onLeaveRoom();
            }}
            className="h-10 px-3 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white border border-slate-700 font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Leave</span>
          </button>
          <div className="w-12 h-10 rounded-lg bg-rose-600 flex items-center justify-center font-display text-2xl font-extrabold tabular-nums">
            {secondsLeft}
          </div>
        </div>
      </header>

      {/* Prominent Zoom Instruction Note for Map Session */}
      <div className="px-3 py-1.5 bg-amber-500/15 border-b border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center justify-center gap-2 shrink-0 text-center">
        <Search className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span>
          <strong>Note:</strong> Zoom in on the map (pinch, scroll, double-tap, or use + / -) to recognize roads, landmarks, hints &amp; speed stations!
        </span>
      </div>

      <main className="flex-1 flex items-center justify-center p-2 min-h-0">
        <div
          ref={stageRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative w-full h-full flex items-center justify-center overflow-hidden touch-none rounded-lg border-2 border-slate-700 bg-slate-900 select-none"
        >
          <div
            className="w-full h-full flex items-center justify-center transition-transform duration-75 ease-out origin-center"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              cursor: zoom > 1.01 ? 'grab' : 'zoom-in',
            }}
          >
            <canvas
              ref={canvasRef}
              width={offscreenMap.width}
              height={offscreenMap.height}
              className="max-w-full max-h-full w-auto h-auto object-contain"
            />
          </div>

          {/* Interactive Map Zoom Controls */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5 bg-slate-950/90 border border-slate-700 rounded-xl p-1.5 shadow-lg"
          >
            <button
              type="button"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => {
                soundEngine.playClick();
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

      <footer className="px-3 py-1.5 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-center gap-3 sm:gap-5 text-[11px] text-slate-300 shrink-0">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-rose-600 inline-block" />
          <span>Finish</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-orange-600 inline-block" />
          <span>Restaurant</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-blue-900 inline-block" />
          <span>Bank</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-red-700 inline-block" />
          <span>Hotel</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-violet-700 inline-block" />
          <span>Club</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-sky-600 inline-block" />
          <span>Shop</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-500 inline-block" />
          <span>Hint (3)</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-lime-400 inline-block" />
          <span>Speed Station (5)</span>
        </span>
        {map.checkpoint && (
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
            <span>Checkpoint</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm bg-green-400 inline-block" />
          <span>Park</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
          <span>Dead End</span>
        </span>
      </footer>
    </div>
  );
}
