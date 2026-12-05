import { useEffect, useMemo, useState } from 'react';
import { soundEngine } from './audio/soundEngine.ts';
import { HomeScreen, type TouchControlMode } from './components/HomeScreen.tsx';
import { LobbyScreen } from './components/LobbyScreen.tsx';
import { MapPreviewScreen } from './components/MapPreviewScreen.tsx';
import { NavigatorScreen } from './components/NavigatorScreen.tsx';
import { RacingScreen } from './components/RacingScreen.tsx';
import { ResultsScreen } from './components/ResultsScreen.tsx';
import { renderMapToOffscreen } from './game/mapRenderer.ts';
import { useGameSocket } from './hooks/useGameSocket.ts';
import type { CarType } from './shared/types.ts';

function getStoredString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [driverName, setDriverName] = useState(() => getStoredString('blind_race_name', 'Driver'));
  const [colorId, setColorId] = useState(() => getStoredString('blind_race_color', 'crimson'));
  const [carType, setCarTypeState] = useState<CarType>(() => {
    const saved = getStoredString('blind_race_car_type', 'sport');
    return saved === 'open' || saved === 'muscle' || saved === 'buggy' ? saved : 'sport';
  });
  const [soundEnabled, setSoundEnabled] = useState(() => soundEngine.isEnabled());
  const [touchMode, setTouchMode] = useState<TouchControlMode>(() => {
    const saved = getStoredString('blind_race_touch', 'auto');
    return saved === 'always' || saved === 'off' ? saved : 'auto';
  });

  const initialRoomCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').trim().toUpperCase().slice(0, 6);
  }, []);

  const {
    connected,
    playerId,
    room,
    error,
    setError,
    clockOffsetMs,
    toasts,
    navCallout,
    activeEvent,
    clearNavCallout,
    remotePositionsRef,
    bubblesRef,
    ghostPosRef,
    createRoom,
    quickPlay,
    joinRoom,
    leaveRoom,
    setReady,
    setGameMode,
    setTeam,
    setRole,
    startGame,
    sendUpdate,
    sendHonk,
    sendEmote,
    sendQuickChat,
    sendCheckpoint,
    sendFinish,
    sendNavCallout,
    playAgain,
  } = useGameSocket();

  const offscreenMap = useMemo(() => {
    if (!room?.map) return null;
    return renderMapToOffscreen(room.map);
  }, [room?.map]);

  useEffect(() => {
    if (room?.phase !== 'RACING') {
      soundEngine.stopEngine();
    }
  }, [room?.phase]);

  const handleSaveProfile = (name: string, color: string, car: CarType) => {
    setDriverName(name);
    setColorId(color);
    setCarTypeState(car);
    try {
      localStorage.setItem('blind_race_name', name);
      localStorage.setItem('blind_race_color', color);
      localStorage.setItem('blind_race_car_type', car);
    } catch {
      // Ignore storage limits
    }
  };

  const handleToggleSound = (val: boolean) => {
    setSoundEnabled(val);
    soundEngine.setEnabled(val);
  };

  const handleChangeTouchMode = (mode: TouchControlMode) => {
    setTouchMode(mode);
    try {
      localStorage.setItem('blind_race_touch', mode);
    } catch {
      // Ignore
    }
  };

  if (!room || !playerId) {
    return (
      <HomeScreen
        initialName={driverName}
        initialColorId={colorId}
        initialCarType={carType}
        initialRoomCode={initialRoomCode}
        soundEnabled={soundEnabled}
        touchMode={touchMode}
        connected={connected}
        error={error}
        onSaveProfile={handleSaveProfile}
        onToggleSound={handleToggleSound}
        onChangeTouchMode={handleChangeTouchMode}
        onQuickPlay={quickPlay}
        onCreateRoom={(n, c, ct, gm) => createRoom(n, c, ct, false, gm)}
        onJoinRoom={joinRoom}
        onClearError={() => setError(null)}
      />
    );
  }

  if (room.phase === 'LOBBY') {
    return (
      <LobbyScreen
        room={room}
        playerId={playerId}
        error={error}
        onSetReady={setReady}
        onSetGameMode={setGameMode}
        onSetTeam={setTeam}
        onSetRole={setRole}
        onStartGame={startGame}
        onLeaveRoom={leaveRoom}
      />
    );
  }

  if (room.phase === 'PREVIEW' && room.map && offscreenMap) {
    return (
      <MapPreviewScreen
        room={room}
        playerId={playerId}
        map={room.map}
        offscreenMap={offscreenMap}
        clockOffsetMs={clockOffsetMs}
        onLeaveRoom={leaveRoom}
      />
    );
  }

  if (room.phase === 'RACING' && room.map) {
    const me = room.players.find((p) => p.id === playerId);
    if (room.gameMode === 'team' && me?.role === 'navigator' && offscreenMap) {
      return (
        <NavigatorScreen
          room={room}
          playerId={playerId}
          map={room.map}
          offscreenMap={offscreenMap}
          clockOffsetMs={clockOffsetMs}
          remotePositionsRef={remotePositionsRef}
          bubblesRef={bubblesRef}
          ghostPosRef={ghostPosRef}
          activeEvent={activeEvent}
          toasts={toasts}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          onSendNavCallout={sendNavCallout}
          onSendEmote={sendEmote}
          onSendQuickChat={sendQuickChat}
          onLeaveRoom={leaveRoom}
        />
      );
    }

    return (
      <RacingScreen
        room={room}
        playerId={playerId}
        map={room.map}
        clockOffsetMs={clockOffsetMs}
        remotePositionsRef={remotePositionsRef}
        bubblesRef={bubblesRef}
        ghostPosRef={ghostPosRef}
        activeEvent={activeEvent}
        toasts={toasts}
        navCallout={navCallout}
        onClearNavCallout={clearNavCallout}
        soundEnabled={soundEnabled}
        touchMode={touchMode}
        onToggleSound={handleToggleSound}
        onSendUpdate={sendUpdate}
        onSendHonk={sendHonk}
        onSendEmote={sendEmote}
        onSendQuickChat={sendQuickChat}
        onSendCheckpoint={sendCheckpoint}
        onSendFinish={sendFinish}
        onLeaveRoom={leaveRoom}
      />
    );
  }

  return (
    <ResultsScreen
      room={room}
      playerId={playerId}
      map={room.map}
      offscreenMap={offscreenMap}
      onPlayAgain={playAgain}
      onLeaveRoom={leaveRoom}
    />
  );
}
