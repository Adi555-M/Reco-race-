import { useState } from 'react';
import { Car, Flag, Play, Plus, Settings, Users, Volume2, VolumeX, X } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import { CAR_COLORS, CAR_MODELS } from '../shared/types.ts';
import type { CarType, GameMode } from '../shared/types.ts';
import { CarIcon } from './CarIcon.tsx';

export type TouchControlMode = 'auto' | 'always' | 'off';

interface HomeScreenProps {
  initialName: string;
  initialColorId: string;
  initialCarType: CarType;
  initialRoomCode: string;
  soundEnabled: boolean;
  touchMode: TouchControlMode;
  connected: boolean;
  error: string | null;
  onSaveProfile: (name: string, colorId: string, carType: CarType) => void;
  onToggleSound: (val: boolean) => void;
  onChangeTouchMode: (mode: TouchControlMode) => void;
  onQuickPlay: (name: string, colorId: string, carType: CarType, gameMode?: GameMode) => void;
  onCreateRoom: (name: string, colorId: string, carType: CarType, gameMode?: GameMode) => void;
  onJoinRoom: (code: string, name: string, colorId: string, carType: CarType) => void;
  onClearError: () => void;
}

export function HomeScreen({
  initialName,
  initialColorId,
  initialCarType,
  initialRoomCode,
  soundEnabled,
  touchMode,
  connected,
  error,
  onSaveProfile,
  onToggleSound,
  onChangeTouchMode,
  onQuickPlay,
  onCreateRoom,
  onJoinRoom,
  onClearError,
}: HomeScreenProps) {
  const [name, setName] = useState(initialName);
  const [colorId, setColorId] = useState(initialColorId);
  const [carType, setCarType] = useState<CarType>(initialCarType);
  const [selectedMode, setSelectedMode] = useState<GameMode>('ffa');
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [showJoinInput, setShowJoinInput] = useState(Boolean(initialRoomCode));
  const [showSettings, setShowSettings] = useState(false);

  const handleNameChange = (val: string) => {
    setName(val);
    onSaveProfile(val, colorId, carType);
  };

  const handleColorSelect = (id: string) => {
    soundEngine.unlock();
    soundEngine.playClick();
    setColorId(id);
    onSaveProfile(name, id, carType);
  };

  const handleCarSelect = (type: CarType) => {
    soundEngine.unlock();
    soundEngine.playClick();
    setCarType(type);
    onSaveProfile(name, colorId, type);
  };

  const driverName = name.trim() || 'Racer';

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-200">
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
            <Flag className="w-4 h-4 text-rose-500" />
          </div>
          <span className="font-display text-xl font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
            RECO RACE
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playClick();
            setShowSettings(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 active:scale-95 transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings className="w-4 h-4" />
          <span>Settings</span>
        </button>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-sm font-semibold text-rose-600 tracking-wide">
              Solo &amp; 2-Group (A&amp;B vs C&amp;D) Open-World Memory Racing
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.08] text-balance">
              Memorize the streets. Drive blind to win.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-lg">
              Study a brand-new random map for 10 seconds—zoom in to spot streets, 3 road hints, and 5 speed stations—or team up in 2v2 where 1 Navigator reads the live map while their Driver races!
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-2 border-t border-slate-200">
            <div>
              <p className="font-display text-lg font-bold text-slate-900 tabular-nums">10s Zoom</p>
              <p className="text-xs text-slate-500 mt-0.5">Full map preview</p>
            </div>
            <div>
              <p className="font-display text-lg font-bold text-slate-900">2 Groups</p>
              <p className="text-xs text-slate-500 mt-0.5">Driver + Map Navigator</p>
            </div>
            <div>
              <p className="font-display text-lg font-bold text-slate-900 tabular-nums">3 Hints</p>
              <p className="text-xs text-slate-500 mt-0.5">Random spots each round</p>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-sm space-y-5">
          {error && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
              <span>{error}</span>
              <button
                type="button"
                onClick={onClearError}
                className="text-rose-600 hover:text-rose-900 p-1 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="driver-name" className="block text-sm font-semibold text-slate-800">
              Driver Name
            </label>
            <div className="flex items-center gap-3">
              <input
                id="driver-name"
                type="text"
                maxLength={16}
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Enter your name"
                className="flex-1 px-3.5 py-2.5 text-base font-medium bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
              />
              <div className="px-3 py-2 bg-slate-100 rounded-lg flex items-center justify-center shrink-0">
                <CarIcon colorId={colorId} carType={carType} className="w-11 h-7" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-semibold text-slate-800">Select Car</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CAR_MODELS.map((m) => {
                const selected = m.id === carType;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleCarSelect(m.id)}
                    className={`p-2.5 rounded-lg border-2 flex flex-col items-center gap-1.5 transition cursor-pointer ${
                      selected
                        ? 'border-slate-900 bg-slate-100 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <CarIcon colorId={colorId} carType={m.id} className="w-12 h-7" />
                    <span className="text-xs font-bold whitespace-nowrap">{m.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-semibold text-slate-800">Car Color</span>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {CAR_COLORS.map((c) => {
                const selected = c.id === colorId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleColorSelect(c.id)}
                    title={c.name}
                    aria-label={c.name}
                    className={`h-10 rounded-lg flex items-center justify-center border-2 transition cursor-pointer ${
                      selected ? 'border-slate-900 scale-105' : 'border-transparent hover:border-slate-300'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  >
                    {selected && <span className="w-2.5 h-2.5 rounded-full bg-white" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-200">
            {/* First 3-Button Set: Solo Play with Friend, 2 vs 2 Team Play, and Play */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playClick();
                    setSelectedMode('ffa');
                  }}
                  aria-pressed={selectedMode === 'ffa'}
                  className={`py-3 px-3 rounded-lg border-2 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition whitespace-nowrap cursor-pointer ${
                    selectedMode === 'ffa'
                      ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                      : 'border-slate-200 bg-slate-50 hover:border-slate-300 text-slate-700'
                  }`}
                >
                  <Car className="w-4 h-4 shrink-0" />
                  <span>Solo Play with Friend</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playClick();
                    setSelectedMode('team');
                  }}
                  aria-pressed={selectedMode === 'team'}
                  className={`py-3 px-3 rounded-lg border-2 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition whitespace-nowrap cursor-pointer ${
                    selectedMode === 'team'
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                      : 'border-slate-200 bg-slate-50 hover:border-slate-300 text-slate-700'
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>2 vs 2 Team Play</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playClick();
                  onQuickPlay(driverName, colorId, carType, selectedMode);
                }}
                className="w-full py-3.5 px-5 rounded-lg bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white font-display font-bold text-base flex items-center justify-center gap-2 transition whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Play</span>
              </button>
            </div>

            {/* Separating Line */}
            <div className="border-t border-slate-200" />

            {/* Second 2-Button Set: Create Room & Join Room */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playClick();
                  onCreateRoom(driverName, colorId, carType, selectedMode);
                }}
                className="py-3 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Room</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playClick();
                  setShowJoinInput((prev) => !prev);
                }}
                className="py-3 px-4 rounded-lg bg-white hover:bg-slate-100 active:scale-[0.99] text-slate-900 border border-slate-300 font-semibold text-sm flex items-center justify-center gap-2 transition whitespace-nowrap cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>Join Room</span>
              </button>
            </div>

            {showJoinInput && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!joinCode.trim()) return;
                  soundEngine.unlock();
                  soundEngine.playClick();
                  onJoinRoom(joinCode, driverName, colorId, carType);
                }}
                className="flex gap-2 pt-1"
              >
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Room Code (e.g. K7M2P)"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                <button
                  type="submit"
                  disabled={!joinCode.trim()}
                  className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-bold text-sm whitespace-nowrap cursor-pointer"
                >
                  Join
                </button>
              </form>
            )}
          </div>

          {!connected && (
            <p className="text-xs text-slate-500 text-center">Connecting to multiplayer server...</p>
          )}
        </section>
      </main>

      {showSettings && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-5 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-slate-900">Settings</h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                aria-label="Close settings"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between py-3 border-y border-slate-200">
              <div className="flex items-center gap-3">
                {soundEnabled ? <Volume2 className="w-5 h-5 text-slate-800" /> : <VolumeX className="w-5 h-5 text-slate-400" />}
                <div>
                  <p className="text-sm font-semibold text-slate-900">Sound Effects</p>
                  <p className="text-xs text-slate-500">Engine, countdown, horn, and bumps</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !soundEnabled;
                  onToggleSound(next);
                  if (next) {
                    soundEngine.unlock();
                    soundEngine.playClick();
                  }
                }}
                className={`px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                  soundEnabled ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {soundEnabled ? 'On' : 'Off'}
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold text-slate-900">On-Screen Driving Buttons</p>
              <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-lg">
                {(['auto', 'always', 'off'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      onChangeTouchMode(m);
                    }}
                    className={`py-2 text-xs font-semibold rounded-md capitalize transition cursor-pointer ${
                      touchMode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                Tap or swipe left/right to steer. Tap Gas or Brake once to toggle on, and tap again to toggle off (or use WASD / Arrow keys and C / V on desktop).
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="w-full py-2.5 rounded-lg bg-slate-900 text-white font-semibold text-sm hover:bg-slate-800 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
