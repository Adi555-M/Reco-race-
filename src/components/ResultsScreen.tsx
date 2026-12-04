import { useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Award,
  Camera,
  Crown,
  Flag,
  MapPin,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import {
  drawDestinationOverlay,
  drawResultsPositionsOverlay,
  PREVIEW_SCALE,
} from '../game/mapRenderer.ts';
import type {
  GameMap,
  PlayerInfo,
  RoomSnapshot,
} from '../shared/types.ts';
import { CarIcon } from './CarIcon.tsx';

interface ResultsScreenProps {
  room: RoomSnapshot;
  playerId: string;
  map: GameMap | null;
  offscreenMap: HTMLCanvasElement | null;
  onPlayAgain: () => void;
  onLeaveRoom: () => void;
}

function formatFinishDist(distPx: number): string {
  if (distPx >= 1000) return `${(distPx / 1000).toFixed(2)} km`;
  return `${Math.round(distPx)} m`;
}

function formatGapMs(gapMs: number): string {
  if (gapMs < 1000) return `+${(gapMs / 1000).toFixed(3)}s (${Math.round(gapMs)}ms)`;
  return `+${(gapMs / 1000).toFixed(2)}s`;
}

export function ResultsScreen({
  room,
  playerId,
  map,
  offscreenMap,
  onPlayAgain,
  onLeaveRoom,
}: ResultsScreenProps) {
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const me = room.players.find((p) => p.id === playerId);
  const isHost = Boolean(me?.isHost);
  const isTeamMode = room.gameMode === 'team';

  const summary = room.resultsSummary ?? null;
  const closest = summary?.closestFinish ?? null;
  const isPhotoFinish = Boolean(summary?.photoFinish && closest);
  const showThousandths = Boolean(closest && closest.gapMs < 2000);

  useEffect(() => {
    if (isPhotoFinish) {
      soundEngine.playPhotoFinish();
    }
  }, [isPhotoFinish]);

  const ranked = useMemo(() => {
    const dest = map?.destination;
    const withDist = room.players.map((p) => {
      const rawDist =
        p.finishedAt !== null || !dest
          ? 0
          : Math.hypot(p.x - dest.x, p.y - dest.y);
      return { player: p, distToFinishPx: rawDist };
    });

    withDist.sort((a, b) => {
      if (a.player.rank !== null && b.player.rank !== null) return a.player.rank - b.player.rank;
      if (a.player.rank !== null) return -1;
      if (b.player.rank !== null) return 1;
      if (a.distToFinishPx !== b.distToFinishPx) return a.distToFinishPx - b.distToFinishPx;
      return a.player.name.localeCompare(b.player.name);
    });

    return withDist.map((entry, idx) => ({
      player: entry.player,
      placement: entry.player.rank ?? idx + 1,
      distToFinishPx: entry.distToFinishPx,
    }));
  }, [map?.destination, room.players]);

  const mapRanked = useMemo(() => {
    if (!isTeamMode) return ranked;
    const seenTeams = new Set<string>();
    return ranked.filter((item) => {
      if ((item.player.role ?? 'driver') === 'navigator') return false;
      const t = item.player.team ?? 'A';
      if (seenTeams.has(t)) return false;
      seenTeams.add(t);
      return true;
    });
  }, [isTeamMode, ranked]);

  const startToFinishPx = useMemo(() => {
    if (!map || map.startSlots.length === 0) return 3000;
    return Math.max(
      1,
      Math.hypot(map.destination.x - map.startSlots[0].x, map.destination.y - map.startSlots[0].y)
    );
  }, [map]);

  useEffect(() => {
    const canvas = mapCanvasRef.current;
    if (!canvas || !map || !offscreenMap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(offscreenMap, 0, 0);

    ctx.save();
    ctx.scale(PREVIEW_SCALE, PREVIEW_SCALE);
    drawDestinationOverlay(ctx, map.destination.x, map.destination.y, map.destination.r * 1.4, 0, true);
    drawResultsPositionsOverlay(ctx, mapRanked, map.destination);
    ctx.restore();
  }, [map, mapRanked, offscreenMap]);

  const winner = ranked[0]?.player.rank === 1 ? ranked[0].player : null;
  const winningTeamMembers =
    winner && isTeamMode
      ? room.players
          .filter((p) => (p.team ?? 'A') === (winner.team ?? 'A'))
          .map((p) => p.name)
          .join(' & ')
      : '';

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col">
      <header className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between border-b border-slate-200">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onLeaveRoom();
          }}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200/60 rounded-lg transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Leave</span>
        </button>

        <span className="font-display text-lg font-extrabold text-slate-900">
          Round {room.roundNumber} Results
        </span>

        <span className="font-mono text-xs font-bold text-slate-500">
          Room {room.code}
        </span>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Winner Celebration Hero with Crown + Funny Title */}
        <section className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-amber-500/40 shadow-lg">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-md">
              <Crown className="w-8 h-8 stroke-[2.25]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 text-xs font-extrabold uppercase tracking-wider">
                  <Sparkles className="w-3 h-3" />
                  <span>{summary?.winnerTitle ?? 'The Road King!'}</span>
                </span>
                {isTeamMode && (
                  <span className="text-xs font-semibold text-slate-400">Winning Group</span>
                )}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold mt-1">
                {winner
                  ? isTeamMode
                    ? `Group ${winner.team ?? 'A'} Wins! (${winningTeamMembers})`
                    : `${winner.name} Wins!`
                  : 'Round Complete'}
              </h1>
              {winner?.finishTimeMs !== null && winner?.finishTimeMs !== undefined && (
                <p className="text-sm text-slate-300 font-mono tabular-nums mt-0.5">
                  Winning Time: {(winner.finishTimeMs / 1000).toFixed(showThousandths ? 3 : 2)}s
                </p>
              )}
            </div>
          </div>

          {winner && (
            <div className="bg-slate-800 px-4 py-3 rounded-xl self-start sm:self-center border border-amber-400/30 flex flex-col items-center gap-1">
              <CarIcon colorId={winner.colorId} carType={winner.carType} className="w-16 h-9" />
              <span className="text-[10px] font-extrabold text-amber-300 uppercase tracking-widest">
                Champion
              </span>
            </div>
          )}
        </section>

        {/* Special PHOTO FINISH Announcement */}
        {isPhotoFinish && closest && (
          <section className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                <Camera className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-slate-950 text-amber-300 font-display text-xs font-extrabold tracking-widest uppercase">
                    PHOTO FINISH!
                  </span>
                  <span className="text-xs font-bold text-amber-900">
                    {closest.involvesWinner
                      ? `${closest.firstName} edged out ${closest.secondName} at the line!`
                      : `Razor-thin battle between ${closest.firstName} and ${closest.secondName}!`}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-mono tabular-nums text-slate-900">
                  <span className="font-extrabold">
                    {closest.involvesWinner ? '👑 ' : ''}
                    {closest.firstName}: {(closest.firstTimeMs / 1000).toFixed(3)}s
                  </span>
                  <span className="text-slate-600 font-bold">
                    {closest.secondName}: {(closest.secondTimeMs / 1000).toFixed(3)}s
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-slate-900 text-amber-300 px-3.5 py-2 rounded-xl font-mono text-sm font-extrabold tabular-nums self-start sm:self-center shrink-0">
              Gap {formatGapMs(closest.gapMs)}
            </div>
          </section>
        )}

        {map && offscreenMap && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-rose-600" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Final Positions &amp; Distance to Finish
                </h2>
              </div>
              <span className="text-xs text-slate-500">Full city reveal</span>
            </div>
            <div className="p-3 bg-slate-900 flex items-center justify-center">
              <canvas
                ref={mapCanvasRef}
                width={offscreenMap.width}
                height={offscreenMap.height}
                className="max-w-full max-h-[340px] w-auto h-auto rounded-lg border border-slate-700 object-contain"
              />
            </div>
          </section>
        )}

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-slate-900">
              {isTeamMode ? 'Group & Player Positioning' : 'Player Standings'}
            </h2>
            {closest && !isPhotoFinish ? (
              <span className="text-xs font-semibold text-amber-700 bg-amber-100 px-2.5 py-0.5 rounded-md font-mono tabular-nums">
                Closest finish: {closest.firstName} vs {closest.secondName} ({formatGapMs(closest.gapMs)})
              </span>
            ) : (
              <span className="text-xs text-slate-500">Ranked by finish &amp; proximity</span>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {ranked.map(({ player: p, placement, distToFinishPx }: { player: PlayerInfo; placement: number; distToFinishPx: number }) => {
              const isMe = p.id === playerId;
              const isWinnerRow = placement === 1 && p.finishedAt !== null;
              const finished = p.finishTimeMs !== null;
              const inClosestPair = Boolean(
                closest && (p.id === closest.firstId || p.id === closest.secondId)
              );
              const progressPct = finished
                ? 100
                : Math.max(4, Math.min(96, Math.round((1 - distToFinishPx / startToFinishPx) * 100)));

              return (
                <div
                  key={p.id}
                  className={`px-5 py-3.5 flex items-center justify-between gap-4 ${
                    isWinnerRow
                      ? 'bg-amber-50/70'
                      : inClosestPair && isPhotoFinish
                      ? 'bg-sky-50/60'
                      : isMe
                      ? 'bg-slate-50'
                      : 'bg-white'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <span
                      className={`font-mono text-sm font-bold w-8 tabular-nums inline-flex items-center gap-1 ${
                        isWinnerRow ? 'text-amber-600' : 'text-slate-500'
                      }`}
                    >
                      {isWinnerRow && <Crown className="w-4 h-4 shrink-0 text-amber-500" />}
                      <span>#{placement}</span>
                    </span>
                    <CarIcon colorId={p.colorId} carType={p.carType} className="w-10 h-6 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {p.name} {isMe ? '(You)' : ''}
                        </p>
                        {isWinnerRow && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase">
                            Winner
                          </span>
                        )}
                        {inClosestPair && closest && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 text-[10px] font-bold font-mono tabular-nums">
                            {isPhotoFinish ? 'Photo Finish' : 'Closest Finish'}
                            {p.id === closest.secondId ? ` ${formatGapMs(closest.gapMs)}` : ''}
                          </span>
                        )}
                        {isTeamMode && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                              (p.team ?? 'A') === 'A'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            Group {p.team ?? 'A'} · {p.role === 'navigator' ? 'Map' : 'Driver'}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-2 max-w-[200px]">
                        <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${finished ? 'bg-emerald-500' : 'bg-rose-500'}`}
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                          {finished ? '100%' : `${progressPct}%`}
                        </span>
                      </div>
                      {p.checkpointHit && (
                        <p className="text-xs text-amber-600 font-semibold inline-flex items-center gap-1 mt-0.5">
                          <Award className="w-3 h-3" />
                          <span>Checkpoint Bonus</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {finished ? (
                      <div>
                        <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                          {(p.finishTimeMs! / 1000).toFixed(showThousandths ? 3 : 2)}s
                        </span>
                        <p className="text-[11px] font-semibold text-emerald-600 inline-flex items-center justify-end gap-1 w-full">
                          <Flag className="w-3 h-3" />
                          <span>Finished</span>
                        </p>
                      </div>
                    ) : (
                      <div>
                        <span className="font-mono text-sm font-bold text-rose-600 tabular-nums">
                          {formatFinishDist(distToFinishPx)} away
                        </span>
                        <p className="text-[11px] font-semibold text-slate-400">
                          from finish line
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="flex flex-col sm:flex-row items-center justify-end gap-3">
          {isHost ? (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onPlayAgain();
              }}
              className="w-full sm:w-auto px-6 py-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-display font-bold text-base inline-flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Play Again</span>
            </button>
          ) : (
            <p className="text-sm font-medium text-slate-600">
              Waiting for host to start the next round...
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
