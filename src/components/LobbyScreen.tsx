import { useState } from 'react';
import { ArrowLeft, Car, Check, Compass, Copy, Play, Share2, Users } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CAR_COLORS, CAR_MODELS } from '../shared/types.ts';
import type { GameMode, PlayerInfo, PlayerRole, RoomSnapshot, TeamId } from '../shared/types.ts';
import { CarIcon } from './CarIcon.tsx';

interface LobbyScreenProps {
  room: RoomSnapshot;
  playerId: string;
  error: string | null;
  onSetReady?: (ready: boolean) => void;
  onSetGameMode: (mode: GameMode) => void;
  onSetTeam: (team: TeamId) => void;
  onSetRole: (role: PlayerRole) => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
}

export function LobbyScreen({
  room,
  playerId,
  error,
  onSetGameMode,
  onSetTeam,
  onSetRole,
  onStartGame,
  onLeaveRoom,
}: LobbyScreenProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const me = room.players.find((p) => p.id === playerId);
  const isHost = Boolean(me?.isHost);
  const gameMode: GameMode = room.gameMode === 'team' ? 'team' : 'ffa';

  const teamAPlayers = room.players.filter((p) => (p.team ?? 'A') === 'A');
  const teamBPlayers = room.players.filter((p) => (p.team ?? 'A') === 'B');

  const copyCode = async () => {
    soundEngine.playClick();
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const copyInviteLink = async () => {
    soundEngine.playClick();
    const url = `${window.location.origin}/?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore
    }
  };

  const renderPlayerCard = (p: PlayerInfo, showRoleControls: boolean) => {
    const isMe = p.id === playerId;
    const colorObj = CAR_COLORS.find((c) => c.id === p.colorId) ?? CAR_COLORS[0];
    const modelObj = CAR_MODELS.find((m) => m.id === (p.carType ?? 'sport')) ?? CAR_MODELS[0];
    const role: PlayerRole = p.role === 'navigator' ? 'navigator' : 'driver';

    return (
      <div
        key={p.id}
        className={`flex flex-col gap-2.5 p-3.5 rounded-lg border ${
          isMe ? 'border-slate-900 bg-slate-50' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CarIcon colorId={p.colorId} carType={p.carType} className="w-11 h-7 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 truncate">
                {p.name} {isMe ? '(You)' : ''}
              </p>
              <p className="text-xs text-slate-500">
                {modelObj.name} · {colorObj.name}
                {p.isHost ? ' · Host' : ''}
                {!p.connected ? ' · Reconnecting' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {gameMode === 'team' && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                  role === 'navigator'
                    ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                }`}
              >
                {role === 'navigator' ? <Compass className="w-3 h-3" /> : <Car className="w-3 h-3" />}
                <span>{role === 'navigator' ? 'Map' : 'Driver'}</span>
              </span>
            )}

            <div className="flex items-center gap-1 text-xs font-semibold">
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <Check className="w-3.5 h-3.5" />
                <span>In Lobby</span>
              </span>
            </div>
          </div>
        </div>

        {showRoleControls && isMe && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
            <span className="text-[11px] font-semibold text-slate-600">Your Role:</span>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onSetRole('driver');
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                  role === 'driver'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Car className="w-3.5 h-3.5" />
                <span>Drive Car</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onSetRole('navigator');
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                  role === 'navigator'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>See Map</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col">
      <header className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-200">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onLeaveRoom();
          }}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200/60 rounded-lg transition whitespace-nowrap cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Leave</span>
        </button>

        <span className="font-display text-lg font-extrabold tracking-tight text-slate-900">
          {room.isPublic ? 'Public Lobby' : 'Private Lobby'}
        </span>

        <span className="text-sm font-semibold text-slate-600 tabular-nums whitespace-nowrap">
          {room.players.length}/8 Players
        </span>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {error && (
          <div className="px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
            {error}
          </div>
        )}

        <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-slate-500">Room Code</p>
            <p className="font-mono text-3xl sm:text-4xl font-bold tracking-widest text-slate-900 tabular-nums mt-0.5">
              {room.code}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={copyCode}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold transition whitespace-nowrap cursor-pointer"
            >
              {copiedCode ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition whitespace-nowrap cursor-pointer"
            >
              {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
              <span>{copiedLink ? 'Link Copied' : 'Invite Link'}</span>
            </button>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                {gameMode === 'team' ? 'Two Groups: A&B vs C&D' : 'Racers'}
              </h2>
              <p className="text-xs text-slate-500">
                {gameMode === 'team'
                  ? '1 person in each group sees the live map & guides; the other drives the car!'
                  : '2–8 players recommended · Press Play whenever everyone is in'}
              </p>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg self-start sm:self-auto">
              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  if (!isHost) return;
                  soundEngine.playClick();
                  onSetGameMode('ffa');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                  gameMode === 'ffa'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : isHost
                    ? 'text-slate-600 hover:text-slate-900 cursor-pointer'
                    : 'text-slate-400 cursor-default'
                }`}
              >
                <Car className="w-3.5 h-3.5" />
                <span>Solo Cars</span>
              </button>
              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  if (!isHost) return;
                  soundEngine.playClick();
                  onSetGameMode('team');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                  gameMode === 'team'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : isHost
                    ? 'text-slate-600 hover:text-slate-900 cursor-pointer'
                    : 'text-slate-400 cursor-default'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>2 Groups (A&B vs C&D)</span>
              </button>
            </div>
          </div>

          {gameMode === 'team' ? (
            <div className="space-y-3">
              <div className="px-3.5 py-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-medium flex items-center gap-2">
                <Compass className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  <strong>Team Mode:</strong> Pick <strong>Group A</strong> or <strong>Group B</strong>, then choose <strong>Drive Car</strong> (races in 3D view) or <strong>See Map</strong> (live full map + directional callouts).
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(['A', 'B'] as const).map((teamId) => {
                  const members = teamId === 'A' ? teamAPlayers : teamBPlayers;
                  const isMyTeam = (me?.team ?? 'A') === teamId;
                  const borderAccent = teamId === 'A' ? 'border-sky-300 bg-sky-50/40' : 'border-rose-300 bg-rose-50/40';
                  const badgeAccent = teamId === 'A' ? 'bg-sky-600 text-white' : 'bg-rose-600 text-white';

                  return (
                    <div key={teamId} className={`rounded-xl border-2 p-3.5 space-y-3 ${borderAccent}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-0.5 rounded-md text-xs font-extrabold ${badgeAccent}`}>
                            Group {teamId}
                          </span>
                          <span className="text-xs font-semibold text-slate-600">
                            {teamId === 'A' ? 'Pair A & B' : 'Pair C & D'} ({members.length})
                          </span>
                        </div>

                        {!isMyTeam && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.playClick();
                              onSetTeam(teamId);
                            }}
                            className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-900 hover:text-white border border-slate-300 text-xs font-bold text-slate-800 transition cursor-pointer"
                          >
                            Join Group {teamId}
                          </button>
                        )}
                      </div>

                      {members.length === 0 ? (
                        <div className="py-6 text-center rounded-lg border border-dashed border-slate-300 bg-white/70 text-xs text-slate-500">
                          No players in Group {teamId} yet
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {members.map((p) => renderPlayerCard(p, true))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {room.players.map((p) => renderPlayerCard(p, false))}
            </div>
          )}

          {me && (
            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-xs text-slate-600">
                <CarIcon colorId={me.colorId} carType={me.carType} className="w-9 h-5 shrink-0" />
                <span>
                  Selected:{' '}
                  <strong className="text-slate-900">
                    {(CAR_MODELS.find((m) => m.id === (me.carType ?? 'sport')) ?? CAR_MODELS[0]).name}
                  </strong>
                  {' · '}
                  {(CAR_COLORS.find((c) => c.id === me.colorId) ?? CAR_COLORS[0]).name}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playClick();
                  onStartGame();
                }}
                className="px-7 py-3 rounded-lg bg-rose-600 hover:bg-rose-700 active:scale-[0.98] text-white font-display font-bold text-base inline-flex items-center gap-2 transition whitespace-nowrap cursor-pointer ml-auto shadow-sm"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Play</span>
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
