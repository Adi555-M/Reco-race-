import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpCircle,
  Camera,
  Car,
  CloudFog,
  Compass,
  Construction,
  Flag,
  Flame,
  Ghost,
  LogOut,
  Megaphone,
  MessageSquare,
  OctagonAlert,
  RotateCcw,
  Send,
  Shuffle,
  Timer,
  Volume2,
  VolumeX,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine.ts';
import {
  buildSceneGeometry,
  renderPerspectiveScene,
  renderSkyView,
  type RemoteCarView,
} from '../game/perspectiveRenderer.ts';
import type { LiveBubble, LivePosition, NavCalloutBanner, RaceToast } from '../hooks/useGameSocket.ts';
import { MAX_ROAD_SPEED, stepCarPhysics } from '../shared/physics.ts';
import { createCityTrafficSystem, stepCityTrafficSystem } from '../shared/trafficAI.ts';
import {
  ALLOWED_EMOTES,
  ALLOWED_QUICK_MESSAGES,
  type ActiveRaceEvent,
  type BubbleKind,
  type CameraMode,
  type CarInputState,
  type GameMap,
  type RaceEventType,
  type RoomSnapshot,
} from '../shared/types.ts';
import type { TouchControlMode } from './HomeScreen.tsx';

interface RacingScreenProps {
  room: RoomSnapshot;
  playerId: string;
  map: GameMap;
  clockOffsetMs: number;
  remotePositionsRef: React.MutableRefObject<Map<string, LivePosition>>;
  bubblesRef: React.MutableRefObject<Map<string, LiveBubble>>;
  ghostPosRef?: React.MutableRefObject<{ x: number; y: number; angle: number } | null>;
  activeEvent: ActiveRaceEvent | null;
  toasts: RaceToast[];
  navCallout?: NavCalloutBanner | null;
  onClearNavCallout?: () => void;
  soundEnabled: boolean;
  touchMode: TouchControlMode;
  onToggleSound: (val: boolean) => void;
  onSendUpdate: (x: number, y: number, angle: number, speed: number) => void;
  onSendHonk: () => void;
  onSendEmote: (emote: string) => void;
  onSendQuickChat: (message: string) => void;
  onSendCheckpoint: () => void;
  onSendFinish: () => void;
  onLeaveRoom: () => void;
}

export function RacingScreen({
  room,
  playerId,
  map,
  clockOffsetMs,
  remotePositionsRef,
  bubblesRef,
  ghostPosRef,
  activeEvent,
  toasts,
  navCallout,
  onClearNavCallout,
  soundEnabled,
  touchMode,
  onToggleSound,
  onSendUpdate,
  onSendHonk,
  onSendEmote,
  onSendQuickChat,
  onSendCheckpoint,
  onSendFinish,
  onLeaveRoom,
}: RacingScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const skyCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const keyInputRef = useRef<CarInputState>({
    left: false,
    right: false,
    accelerate: false,
    brake: false,
  });
  const btnInputRef = useRef<CarInputState>({
    left: false,
    right: false,
    accelerate: false,
    brake: false,
  });

  const meInit = useMemo(
    () => room.players.find((p) => p.id === playerId) ?? room.players[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playerId]
  );

  const sceneGeom = useMemo(() => buildSceneGeometry(map), [map]);

  const carStateRef = useRef({
    x: meInit?.x ?? map.startSlots[0].x,
    y: meInit?.y ?? map.startSlots[0].y,
    angle: meInit?.angle ?? map.startSlots[0].angle,
    moveAngle: meInit?.angle ?? map.startSlots[0].angle,
    speed: 0,
  });

  const localHonkUntilRef = useRef(0);
  const checkpointSentRef = useRef(false);
  const finishSentRef = useRef(false);
  const lastCollisionSoundRef = useRef(0);
  const activeEventRef = useRef<ActiveRaceEvent | null>(activeEvent);
  activeEventRef.current = activeEvent;
  const gameModeRef = useRef(room.gameMode ?? 'ffa');
  gameModeRef.current = room.gameMode ?? 'ffa';

  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const cameraModeRef = useRef<CameraMode>('chase');
  cameraModeRef.current = cameraMode;

  const [elapsedMs, setElapsedMs] = useState(0);
  const [speedReadout, setSpeedReadout] = useState({ kmh: 0, gear: 'N', ratio: 0 });
  const [checkpointHit, setCheckpointHit] = useState(false);
  const [hintBanner, setHintBanner] = useState<{
    directionLabel: string;
    relDeg: number;
    distKm: string;
  } | null>(null);
  const [liveEventBanner, setLiveEventBanner] = useState<{
    type: RaceEventType;
    label: string;
    description: string;
    secsLeft: number;
  } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [customChatText, setCustomChatText] = useState('');
  const [trapBannerText, setTrapBannerText] = useState<string | null>(null);
  const [spinSecondsLeft, setSpinSecondsLeft] = useState<number | null>(null);
  const [finishCountdownSecs, setFinishCountdownSecs] = useState<number | null>(null);
  const [bottleCount, setBottleCount] = useState(0);
  const [totalCollectedBottles, setTotalCollectedBottles] = useState(0);
  const [boostSecondsLeft, setBoostSecondsLeft] = useState<number | null>(null);
  const triggeredHintsRef = useRef<Set<string>>(new Set());
  const triggeredFakeFinishesRef = useRef<Set<string>>(new Set());
  const appliedSwapIdsRef = useRef<Set<string>>(new Set());
  const bounceStateRef = useRef({ z: 0, vz: 0, cooldown: 0, spinLeft: 0 });
  const roundEndsAtRef = useRef(room.roundEndsAt);
  roundEndsAtRef.current = room.roundEndsAt;
  const lastCountdownBeepRef = useRef<number | null>(null);
  const activeHintRef = useRef<{ targetAngle: number; expiresAt: number } | null>(null);
  const bottleCountRef = useRef(0);
  const totalCollectedBottlesRef = useRef(0);
  const collectedBoostersRef = useRef<Set<string>>(new Set());
  const boostUntilRef = useRef<number>(0);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [rotateLandscape, setRotateLandscape] = useState(false);
  const [activeTapSide, setActiveTapSide] = useState<'left' | 'right' | null>(null);
  const [gasLocked, setGasLocked] = useState(false);
  const [brakeLocked, setBrakeLocked] = useState(false);
  const steerPointersRef = useRef<Map<number, { side: 'left' | 'right'; anchorX: number; dragged: boolean }>>(new Map());
  const rotateLandscapeRef = useRef(false);
  rotateLandscapeRef.current = rotateLandscape;

  const meCurrent = room.players.find((p) => p.id === playerId);
  const hasFinished = Boolean(meCurrent?.finishedAt);
  const activeRacers =
    room.gameMode === 'team'
      ? room.players.filter((p) => (p.role ?? 'driver') !== 'navigator')
      : room.players;
  const finishedCount = activeRacers.filter((p) => p.finishedAt !== null).length;
  const totalRacersCount = activeRacers.length;

  const [navPingRelDeg, setNavPingRelDeg] = useState<number | null>(null);
  const navCalloutRef = useRef<NavCalloutBanner | null>(navCallout ?? null);
  navCalloutRef.current = navCallout ?? null;
  const onClearNavCalloutRef = useRef(onClearNavCallout);
  onClearNavCalloutRef.current = onClearNavCallout;

  useEffect(() => {
    soundEngine.playGo();
    const updateViewport = () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
      setIsTouchDevice(coarse);
      setRotateLandscape(coarse && window.innerHeight > window.innerWidth);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      soundEngine.stopEngine();
    };
  }, []);

  const showButtons = touchMode === 'always' || (touchMode === 'auto' && isTouchDevice);

  const triggerHonk = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playHorn();
    localHonkUntilRef.current = Date.now() + 900;
    onSendHonk();
  }, [onSendHonk]);

  const toggleCamera = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playClick();
    setCameraMode((prev) => (prev === 'chase' ? 'cockpit' : prev === 'cockpit' ? 'hood' : 'chase'));
  }, []);

  const playersRef = useRef(room.players);
  playersRef.current = room.players;
  const hasFinishedRef = useRef(hasFinished);
  hasFinishedRef.current = hasFinished;

  const activateBottleBoost = useCallback(() => {
    soundEngine.unlock();
    if (hasFinishedRef.current) return;
    const now = performance.now();
    if (bottleCountRef.current <= 0 || now < boostUntilRef.current) return;
    bottleCountRef.current -= 1;
    setBottleCount(bottleCountRef.current);
    boostUntilRef.current = now + 10_000;
    setBoostSecondsLeft(10.0);
    soundEngine.playBoost();
  }, []);

  const handleQuickEmote = useCallback(
    (emote: string) => {
      soundEngine.unlock();
      soundEngine.playBubble();
      onSendEmote(emote);
    },
    [onSendEmote]
  );

  const handleQuickMessage = useCallback(
    (msg: string) => {
      const cleaned = msg.trim().slice(0, 36);
      if (!cleaned) return;
      soundEngine.unlock();
      soundEngine.playBubble();
      onSendQuickChat(cleaned);
      setCustomChatText('');
      setChatOpen(false);
    },
    [onSendQuickChat]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;
      if (e.repeat) return;
      switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
          keyInputRef.current.left = true;
          break;
        case 'ArrowRight':
        case 'KeyD':
          keyInputRef.current.right = true;
          break;
        case 'ArrowUp':
        case 'KeyW':
          keyInputRef.current.accelerate = true;
          btnInputRef.current.brake = false;
          setBrakeLocked(false);
          break;
        case 'ArrowDown':
        case 'KeyS':
          keyInputRef.current.brake = true;
          btnInputRef.current.accelerate = false;
          setGasLocked(false);
          break;
        case 'KeyC':
        case 'KeyV':
          toggleCamera();
          break;
        case 'KeyB':
        case 'KeyE':
        case 'ShiftLeft':
        case 'ShiftRight':
          activateBottleBoost();
          break;
        case 'Space':
        case 'KeyH':
          e.preventDefault();
          triggerHonk();
          break;
        case 'Digit1':
          handleQuickEmote(ALLOWED_EMOTES[0]);
          break;
        case 'Digit2':
          handleQuickEmote(ALLOWED_EMOTES[1]);
          break;
        case 'Digit3':
          handleQuickEmote(ALLOWED_EMOTES[2]);
          break;
        case 'Digit4':
          handleQuickEmote(ALLOWED_EMOTES[3]);
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'ArrowLeft':
        case 'KeyA':
          keyInputRef.current.left = false;
          break;
        case 'ArrowRight':
        case 'KeyD':
          keyInputRef.current.right = false;
          break;
        case 'ArrowUp':
        case 'KeyW':
          keyInputRef.current.accelerate = false;
          break;
        case 'ArrowDown':
        case 'KeyS':
          keyInputRef.current.brake = false;
          break;
      }
    };

    const onBlur = () => {
      keyInputRef.current = { left: false, right: false, accelerate: false, brake: false };
      btnInputRef.current = { left: false, right: false, accelerate: false, brake: false };
      steerPointersRef.current.clear();
      setActiveTapSide(null);
      setGasLocked(false);
      setBrakeLocked(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [activateBottleBoost, handleQuickEmote, toggleCamera, triggerHonk]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastNetSend = 0;
    let lastHudUpdate = 0;

    const smoothedRemote = new Map<string, { x: number; y: number; angle: number }>();
    let smoothedGhost: { x: number; y: number; angle: number } | null = null;
    let prevCollided = false;
    const trafficSystem = createCityTrafficSystem(map, 9);
    let currentBankAngle = 0;

    const showTrapNotice = (text: string) => {
      setTrapBannerText(text);
      setTimeout(() => {
        setTrapBannerText((cur) => (cur === text ? null : cur));
      }, 3400);
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const activeInput: CarInputState = {
        left: keyInputRef.current.left || btnInputRef.current.left,
        right: keyInputRef.current.right || btnInputRef.current.right,
        accelerate: keyInputRef.current.accelerate || btnInputRef.current.accelerate,
        brake: keyInputRef.current.brake || btnInputRef.current.brake,
      };

      const wallNow = Date.now();
      const sNow = wallNow + clockOffsetMs;
      const evtCandidate = activeEventRef.current;
      const curEvt = evtCandidate && sNow < evtCandidate.endsAt ? evtCandidate : null;

      // Apply authoritative Position Swap immediately when triggered
      if (curEvt?.type === 'swap_positions' && curEvt.swapData && !appliedSwapIdsRef.current.has(curEvt.id)) {
        appliedSwapIdsRef.current.add(curEvt.id);
        smoothedRemote.delete(curEvt.swapData.aId);
        smoothedRemote.delete(curEvt.swapData.bId);
        const myTarget = curEvt.swapData.targets[playerId];
        if (myTarget) {
          carStateRef.current = {
            x: myTarget.x,
            y: myTarget.y,
            angle: myTarget.angle,
            moveAngle: myTarget.angle,
            speed: myTarget.speed,
          };
          bounceStateRef.current = { z: 0, vz: 0, cooldown: 0, spinLeft: 0 };
        }
        soundEngine.playSwap();
        showTrapNotice(`SWAPPED! ${curEvt.swapData.aName} ↔ ${curEvt.swapData.bName}`);
      }

      const remoteCarPositions: Array<{ x: number; y: number }> = [];
      for (const p of playersRef.current) {
        if (p.id === playerId) continue;
        if (p.role === 'navigator') continue;
        const rp = remotePositionsRef.current.get(p.id);
        if (rp) remoteCarPositions.push({ x: rp.x, y: rp.y });
      }

      const baseTraffic = stepCityTrafficSystem(
        trafficSystem,
        dt,
        carStateRef.current,
        remoteCarPositions
      );

      // Add Traffic Surge AI cars for the active 6s surge window
      const allTrafficCars = [...baseTraffic];
      if (curEvt?.type === 'traffic_surge' && curEvt.surgeCars) {
        const surgeElapsed = Math.max(0, (sNow - curEvt.startedAt) / 1000);
        for (const sc of curEvt.surgeCars) {
          const sx = Math.max(20, Math.min(map.width - 20, sc.x + Math.cos(sc.angle) * sc.speed * surgeElapsed));
          const sy = Math.max(20, Math.min(map.height - 20, sc.y + Math.sin(sc.angle) * sc.speed * surgeElapsed));
          allTrafficCars.push({
            id: sc.id,
            x: sx,
            y: sy,
            angle: sc.angle,
            colorId: sc.colorId,
            isBraking: false,
          });
        }
      }

      // Notice: Ghost car is deliberately NOT pushed into otherCars (no boundary / pass-through)
      const otherCars: Array<{ x: number; y: number }> = [...remoteCarPositions];
      for (const tc of allTrafficCars) {
        otherCars.push({ x: tc.x, y: tc.y });
      }

      if (map.boosters && map.boosters.length > 0 && totalCollectedBottlesRef.current < 3) {
        for (const b of map.boosters) {
          if (collectedBoostersRef.current.has(b.id)) continue;
          const dBoost = Math.hypot(carStateRef.current.x - b.x, carStateRef.current.y - b.y);
          if (dBoost <= b.r + 18) {
            collectedBoostersRef.current.add(b.id);
            totalCollectedBottlesRef.current += 1;
            bottleCountRef.current += 1;
            setBottleCount(bottleCountRef.current);
            setTotalCollectedBottles(totalCollectedBottlesRef.current);
            soundEngine.playCheckpoint();
            break;
          }
        }
      }

      // Bouncy Cars vertical physics: high jump to spot Finish from air, then 2s circular spin on landing
      const bs = bounceStateRef.current;
      bs.cooldown = Math.max(0, bs.cooldown - dt);
      if (bs.spinLeft > 0) {
        bs.spinLeft = Math.max(0, bs.spinLeft - dt);
      }
      if (bs.z > 0 || bs.vz > 0) {
        bs.vz -= 215 * dt;
        bs.z += bs.vz * dt;
        if (bs.z <= 0) {
          bs.z = 0;
          bs.vz = 0;
          bs.spinLeft = 2.0;
          bs.cooldown = 2.6;
          soundEngine.playCollision(0.75);
        }
      } else if (curEvt?.type === 'bouncy_cars' && bs.cooldown <= 0 && bs.spinLeft <= 0 && !hasFinishedRef.current) {
        const isTurning = activeInput.left || activeInput.right;
        if ((isTurning && Math.abs(carStateRef.current.speed) > 48) || prevCollided) {
          bs.vz = 215;
          bs.z = 2;
          soundEngine.playBounce();
        }
      }

      const activeRoadBlocks = curEvt?.type === 'road_block' ? curEvt.roadBlocks ?? [] : [];
      const activeFakeFinishes = curEvt?.type === 'fake_finish' ? curEvt.fakeFinishes ?? [] : [];
      const boostActive = now < boostUntilRef.current;

      const stepped = stepCarPhysics(
        carStateRef.current,
        activeInput,
        dt,
        map,
        otherCars,
        boostActive,
        {
          speedBoost: curEvt?.type === 'speed_boost',
          lowGrip: curEvt?.type === 'low_grip',
          reverseControls: curEvt?.type === 'reverse_controls',
          noBoundary: curEvt?.type === 'fog' || curEvt?.type === 'low_grip',
          spinOut: bs.spinLeft > 0,
          airborne: bs.z > 2,
          roadBlocks: activeRoadBlocks,
        }
      );
      prevCollided = stepped.collided;
      carStateRef.current = {
        x: stepped.x,
        y: stepped.y,
        angle: stepped.angle,
        moveAngle: stepped.moveAngle,
        speed: stepped.speed,
      };

      if (stepped.collided && stepped.impactSpeed > 65 && now - lastCollisionSoundRef.current > 240) {
        lastCollisionSoundRef.current = now;
        soundEngine.playCollision(Math.min(1, stepped.impactSpeed / 250));
      }

      soundEngine.updateEngine(stepped.speed / MAX_ROAD_SPEED, !hasFinishedRef.current);

      if (map.checkpoint && !checkpointSentRef.current) {
        const dCp = Math.hypot(stepped.x - map.checkpoint.x, stepped.y - map.checkpoint.y);
        if (dCp <= map.checkpoint.r + 14) {
          checkpointSentRef.current = true;
          setCheckpointHit(true);
          soundEngine.playCheckpoint();
          onSendCheckpoint();
        }
      }

      // Check Fake Finish Line traps
      if (activeFakeFinishes.length > 0) {
        for (const ff of activeFakeFinishes) {
          if (triggeredFakeFinishesRef.current.has(ff.id)) continue;
          if (Math.hypot(stepped.x - ff.x, stepped.y - ff.y) <= ff.r + 14) {
            triggeredFakeFinishesRef.current.add(ff.id);
            soundEngine.playWrongWay();
            showTrapNotice('FAKE FINISH! The real finish line is further ahead!');
            break;
          }
        }
      }

      if (map.hints && map.hints.length > 0) {
        for (const h of map.hints) {
          if (triggeredHintsRef.current.has(h.id)) continue;
          const dHint = Math.hypot(stepped.x - h.x, stepped.y - h.y);
          if (dHint <= h.r + 16) {
            triggeredHintsRef.current.add(h.id);
            activeHintRef.current = { targetAngle: h.targetAngle, expiresAt: now + 4800 };
            soundEngine.playCheckpoint();
            break;
          }
        }
      }

      if (!finishSentRef.current) {
        const dDest = Math.hypot(stepped.x - map.destination.x, stepped.y - map.destination.y);
        if (dDest <= map.destination.r + 12) {
          finishSentRef.current = true;
          setFinishCountdownSecs(null);
          soundEngine.playVictory();
          onSendFinish();
        }
      }

      if (now - lastNetSend >= 50) {
        lastNetSend = now;
        onSendUpdate(stepped.x, stepped.y, stepped.angle, stepped.speed);
      }

      if (now - lastHudUpdate >= 70) {
        lastHudUpdate = now;
        setElapsedMs(Math.max(0, sNow - (room.raceStartedAt ?? sNow)));
        const kmhVal = Math.round(Math.abs(stepped.speed) * 1.32);
        const ratio = Math.min(1, Math.abs(stepped.speed) / MAX_ROAD_SPEED);
        let gear = 'N';
        if (stepped.speed < -6) gear = 'R';
        else if (kmhVal > 150) gear = 'G5';
        else if (kmhVal > 110) gear = 'G4';
        else if (kmhVal > 72) gear = 'G3';
        else if (kmhVal > 34) gear = 'G2';
        else if (kmhVal > 2) gear = 'G1';
        setSpeedReadout({ kmh: kmhVal, gear, ratio });

        setBoostSecondsLeft(
          now < boostUntilRef.current ? Math.max(0.1, (boostUntilRef.current - now) / 1000) : null
        );
        setSpinSecondsLeft(bs.spinLeft > 0 ? Math.max(0.1, bs.spinLeft) : null);

        // >500m Finish Countdown — active until player reaches finish line
        if (!hasFinishedRef.current && roundEndsAtRef.current !== null) {
          const remSecs = Math.max(0, Math.ceil((roundEndsAtRef.current - sNow) / 1000));
          setFinishCountdownSecs(remSecs);
          if (remSecs > 0 && remSecs <= 5 && lastCountdownBeepRef.current !== remSecs) {
            lastCountdownBeepRef.current = remSecs;
            soundEngine.playCountdown(remSecs);
          }
        } else {
          setFinishCountdownSecs(null);
        }

        if (curEvt) {
          setLiveEventBanner({
            type: curEvt.type,
            label: curEvt.label,
            description: curEvt.description,
            secsLeft: Math.max(0.1, (curEvt.endsAt - sNow) / 1000),
          });
        } else {
          setLiveEventBanner(null);
        }

        if (activeHintRef.current) {
          if (now >= activeHintRef.current.expiresAt) {
            activeHintRef.current = null;
            setHintBanner(null);
          } else {
            let rel = activeHintRef.current.targetAngle - stepped.angle;
            while (rel > Math.PI) rel -= Math.PI * 2;
            while (rel < -Math.PI) rel += Math.PI * 2;
            const relDeg = (rel * 180) / Math.PI;
            let directionLabel = 'GO STRAIGHT';
            if (Math.abs(relDeg) >= 135) directionLabel = 'TURN AROUND';
            else if (relDeg >= 28) directionLabel = 'TURN RIGHT';
            else if (relDeg <= -28) directionLabel = 'TURN LEFT';
            const distKm = (
              Math.hypot(map.destination.x - stepped.x, map.destination.y - stepped.y) / 1000
            ).toFixed(1);
            setHintBanner({ directionLabel, relDeg, distKm });
          }
        }
        if (navCalloutRef.current) {
          if (now >= navCalloutRef.current.expiresAt) {
            navCalloutRef.current = null;
            setNavPingRelDeg(null);
            onClearNavCalloutRef.current?.();
          } else if (
            navCalloutRef.current.targetX !== undefined &&
            navCalloutRef.current.targetY !== undefined
          ) {
            const targetAngle = Math.atan2(
              navCalloutRef.current.targetY - stepped.y,
              navCalloutRef.current.targetX - stepped.x
            );
            let rel = targetAngle - stepped.angle;
            while (rel > Math.PI) rel -= Math.PI * 2;
            while (rel < -Math.PI) rel += Math.PI * 2;
            setNavPingRelDeg((rel * 180) / Math.PI);
          } else {
            setNavPingRelDeg(null);
          }
        } else {
          setNavPingRelDeg(null);
        }
      }

      const resolveBubble = (carPlayerId: string, team?: string): { kind: BubbleKind; text: string } | null => {
        const direct = bubblesRef.current.get(carPlayerId);
        if (direct && direct.until > wallNow) {
          return { kind: direct.kind, text: direct.text };
        }
        if (gameModeRef.current === 'team' && team) {
          let latestUntil = 0;
          let picked: { kind: BubbleKind; text: string } | null = null;
          for (const pl of playersRef.current) {
            if ((pl.team ?? 'A') === team && pl.role === 'navigator') {
              const b = bubblesRef.current.get(pl.id);
              if (b && b.until > wallNow && b.until > latestUntil) {
                latestUntil = b.until;
                picked = { kind: b.kind, text: b.text };
              }
            }
          }
          if (picked) return picked;
        }
        return null;
      };

      const remoteCars: RemoteCarView[] = [];
      for (const p of playersRef.current) {
        if (p.id === playerId) continue;
        if (p.role === 'navigator') continue;
        const target = remotePositionsRef.current.get(p.id);
        if (!target) continue;

        let sm = smoothedRemote.get(p.id);
        if (!sm) {
          sm = { x: target.x, y: target.y, angle: target.angle };
          smoothedRemote.set(p.id, sm);
        } else {
          const lerp = Math.min(1, dt * 14);
          sm.x += (target.x - sm.x) * lerp;
          sm.y += (target.y - sm.y) * lerp;
          let diff = target.angle - sm.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          sm.angle += diff * lerp;
        }

        remoteCars.push({
          id: p.id,
          name: p.name,
          colorId: p.colorId,
          carType: p.carType ?? 'sport',
          x: sm.x,
          y: sm.y,
          angle: sm.angle,
          honkUntil: target.honkUntil,
          bubble: resolveBubble(p.id, p.team),
        });
      }

      // Ghost Car visual car (distinct color + subtle typo friend name, zero collision boundary)
      if (curEvt?.type === 'ghost_car' && curEvt.ghostCar) {
        const gp = ghostPosRef?.current ?? {
          x: curEvt.ghostCar.x,
          y: curEvt.ghostCar.y,
          angle: curEvt.ghostCar.angle,
        };
        if (!smoothedGhost) {
          smoothedGhost = { x: gp.x, y: gp.y, angle: gp.angle };
        } else {
          const lerp = Math.min(1, dt * 12);
          smoothedGhost.x += (gp.x - smoothedGhost.x) * lerp;
          smoothedGhost.y += (gp.y - smoothedGhost.y) * lerp;
          let gDiff = gp.angle - smoothedGhost.angle;
          while (gDiff > Math.PI) gDiff -= Math.PI * 2;
          while (gDiff < -Math.PI) gDiff += Math.PI * 2;
          smoothedGhost.angle += gDiff * lerp;
        }
        remoteCars.push({
          id: `ghost_${curEvt.id}`,
          name: curEvt.ghostCar.name,
          colorId: curEvt.ghostCar.colorId,
          carType: curEvt.ghostCar.carType,
          x: smoothedGhost.x,
          y: smoothedGhost.y,
          angle: smoothedGhost.angle,
          honkUntil: 0,
          bubble: null,
        });
      } else {
        smoothedGhost = null;
      }

      const localPlayerObj = playersRef.current.find((p) => p.id === playerId);
      const localBubble = resolveBubble(playerId, localPlayerObj?.team);

      const canvas = canvasRef.current;
      if (canvas) {
        // Use offsetWidth/offsetHeight so CSS 90deg rotation gives exact landscape canvas dimensions!
        const cssW = canvas.offsetWidth || 1;
        const cssH = canvas.offsetHeight || 1;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const targetW = Math.max(1, Math.floor(cssW * dpr));
        const targetH = Math.max(1, Math.floor(cssH * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const rawSteer = (activeInput.right ? 1 : 0) - (activeInput.left ? 1 : 0);
          const steerDir = bs.spinLeft > 0 ? 1 : curEvt?.type === 'reverse_controls' ? -rawSteer : rawSteer;
          const targetBank = Math.max(-0.018, Math.min(0.018, steerDir * 0.016));
          currentBankAngle += (targetBank - currentBankAngle) * (1 - Math.exp(-8 * dt));
          renderPerspectiveScene({
            ctx,
            width: cssW,
            height: cssH,
            map,
            geom: sceneGeom,
            car: stepped,
            carZ: bs.z,
            carColorId: meInit?.colorId ?? 'crimson',
            carType: meInit?.carType ?? 'sport',
            carName: meInit?.name ?? 'You',
            steerDir,
            bankAngle: currentBankAngle,
            isBraking: activeInput.brake,
            isHonking: localHonkUntilRef.current > wallNow,
            cameraMode: cameraModeRef.current,
            remoteCars,
            trafficCars: allTrafficCars,
            checkpointCollected: checkpointSentRef.current,
            triggeredHintIds: triggeredHintsRef.current,
            collectedBoosterIds: collectedBoostersRef.current,
            boostActive,
            localBubble,
            activeEventType: curEvt?.type ?? null,
            fakeFinishes: activeFakeFinishes,
            triggeredFakeFinishIds: triggeredFakeFinishesRef.current,
            roadBlocks: activeRoadBlocks,
          });
        }
      }

      const skyCanvas = skyCanvasRef.current;
      if (skyCanvas) {
        const skyW = skyCanvas.offsetWidth || 104;
        const skyH = skyCanvas.offsetHeight || 86;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const tW = Math.max(1, Math.floor(skyW * dpr));
        const tH = Math.max(1, Math.floor(skyH * dpr));
        if (skyCanvas.width !== tW || skyCanvas.height !== tH) {
          skyCanvas.width = tW;
          skyCanvas.height = tH;
        }
        const skyCtx = skyCanvas.getContext('2d');
        if (skyCtx) {
          skyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderSkyView({
            ctx: skyCtx,
            width: skyW,
            height: skyH,
            map,
            car: stepped,
            carColorId: meInit?.colorId ?? 'crimson',
            remoteCars,
            trafficCars: allTrafficCars,
            triggeredHintIds: triggeredHintsRef.current,
            collectedBoosterIds: collectedBoostersRef.current,
            fakeFinishes: activeFakeFinishes,
            roadBlocks: activeRoadBlocks,
          });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    bubblesRef,
    clockOffsetMs,
    ghostPosRef,
    map,
    meInit?.carType,
    meInit?.colorId,
    meInit?.name,
    onSendCheckpoint,
    onSendFinish,
    onSendUpdate,
    playerId,
    remotePositionsRef,
    room.raceStartedAt,
    sceneGeom,
  ]);

  const toggleBrake = () => {
    soundEngine.unlock();
    soundEngine.playClick();
    const next = !btnInputRef.current.brake;
    if (next) {
      btnInputRef.current.accelerate = false;
      setGasLocked(false);
    }
    btnInputRef.current.brake = next;
    setBrakeLocked(next);
  };

  const toggleGas = () => {
    soundEngine.unlock();
    soundEngine.playClick();
    const next = !btnInputRef.current.accelerate;
    if (next) {
      btnInputRef.current.brake = false;
      setBrakeLocked(false);
    }
    btnInputRef.current.accelerate = next;
    setGasLocked(next);
  };

  const syncSteerFromPointers = () => {
    let left = false;
    let right = false;
    for (const entry of steerPointersRef.current.values()) {
      if (entry.side === 'left') left = true;
      else right = true;
    }
    btnInputRef.current.left = left;
    btnInputRef.current.right = right;
    setActiveTapSide(left && !right ? 'left' : right && !left ? 'right' : null);
  };

  const getVisualCoord = (e: React.PointerEvent<HTMLDivElement>): { x: number; width: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rotateLandscapeRef.current) {
      return { x: e.clientY - rect.top, width: Math.max(1, rect.height) };
    }
    return { x: e.clientX - rect.left, width: Math.max(1, rect.width) };
  };

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    soundEngine.unlock();
    const { x, width } = getVisualCoord(e);
    const side: 'left' | 'right' = x / width < 0.5 ? 'left' : 'right';
    steerPointersRef.current.set(e.pointerId, { side, anchorX: x, dragged: false });
    syncSteerFromPointers();
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const entry = steerPointersRef.current.get(e.pointerId);
    if (!entry) return;
    const { x, width } = getVisualCoord(e);
    const dx = x - entry.anchorX;
    if (Math.abs(dx) >= 10) {
      entry.dragged = true;
      entry.side = dx < 0 ? 'left' : 'right';
      if (Math.abs(dx) > 22) {
        entry.anchorX = dx > 0 ? x - 10 : x + 10;
      }
    } else if (!entry.dragged) {
      entry.side = x / width < 0.5 ? 'left' : 'right';
    }
    syncSteerFromPointers();
  };

  const handleSurfacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!steerPointersRef.current.has(e.pointerId)) return;
    steerPointersRef.current.delete(e.pointerId);
    syncSteerFromPointers();
  };

  return (
    <div
      onPointerDown={handleSurfacePointerDown}
      onPointerMove={handleSurfacePointerMove}
      onPointerUp={handleSurfacePointerUp}
      onPointerCancel={handleSurfacePointerUp}
      className={
        rotateLandscape
          ? 'fixed top-1/2 left-1/2 w-[100dvh] h-[100dvw] -translate-x-1/2 -translate-y-1/2 rotate-90 bg-slate-950 overflow-hidden select-none touch-none'
          : 'relative h-dvh w-full bg-slate-950 overflow-hidden select-none touch-none'
      }
    >
      <canvas ref={canvasRef} className="block w-full h-full" />

      {/* Extra full-road blurry fog veil when Dense Fog is active */}
      {liveEventBanner?.type === 'fog' && !hasFinished && (
        <div className="absolute inset-0 pointer-events-none backdrop-blur-[2px] bg-slate-200/15" />
      )}

      {/* Subtle tap-steer feedback indicators */}
      {activeTapSide === 'left' && (
        <div className="absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-sky-400/25 to-transparent pointer-events-none" />
      )}
      {activeTapSide === 'right' && (
        <div className="absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-sky-400/25 to-transparent pointer-events-none" />
      )}

      {/* Top HUD: Square Speedometer (Top-Left) + Time/Rank + Chase/Cockpit/Honk/Sound */}
      <header className="absolute top-0 inset-x-0 p-3 sm:p-4 flex items-start justify-between gap-2 pointer-events-none">
        <div className="flex items-start gap-2.5 pointer-events-none">
          {/* Square Speedometer in Top-Left */}
          <div
            className={`w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-slate-900/90 text-white border p-2 flex flex-col justify-between shrink-0 shadow-md transition-colors ${
              boostSecondsLeft !== null ? 'border-lime-400 ring-2 ring-lime-400/40' : 'border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={`text-[10px] font-bold ${boostSecondsLeft !== null ? 'text-lime-400' : 'text-slate-400'}`}>
                {boostSecondsLeft !== null ? 'BOOST' : 'SPEED'}
              </span>
              <span
                className={`font-mono text-[11px] font-extrabold px-1.5 py-0.5 rounded ${
                  speedReadout.gear === 'R'
                    ? 'bg-amber-500 text-slate-950'
                    : boostSecondsLeft !== null
                    ? 'bg-lime-400 text-slate-950'
                    : 'bg-slate-800 text-sky-400'
                }`}
              >
                {speedReadout.gear}
              </span>
            </div>

            <div className="text-center">
              <p className={`font-mono text-2xl sm:text-3xl font-extrabold tabular-nums leading-none ${boostSecondsLeft !== null ? 'text-lime-300' : ''}`}>
                {speedReadout.kmh}
              </p>
              <p className="text-[10px] text-slate-400 font-semibold mt-0.5">km/h</p>
            </div>

            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  speedReadout.gear === 'R'
                    ? 'bg-amber-400'
                    : boostSecondsLeft !== null
                    ? 'bg-lime-400'
                    : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.round(speedReadout.ratio * 100)}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-3 bg-slate-900/90 text-white px-3 py-2 rounded-lg border border-slate-700/80">
            <div>
              <p className="text-[10px] text-slate-400 font-semibold leading-none">Time</p>
              <p className="font-mono text-sm sm:text-base font-bold tabular-nums leading-tight">
                {(elapsedMs / 1000).toFixed(1)}s
              </p>
            </div>
            {finishCountdownSecs !== null && !hasFinished && (
              <div className="pl-2.5 border-l border-slate-700">
                <p className="text-[10px] text-slate-400 font-semibold leading-none flex items-center gap-1">
                  <Timer className="w-3 h-3 text-amber-400" />
                  <span>Countdown</span>
                </p>
                <p
                  className={`font-mono text-xs sm:text-sm font-extrabold tabular-nums leading-tight ${
                    finishCountdownSecs <= 10 ? 'text-rose-400 animate-pulse' : 'text-amber-300'
                  }`}
                >
                  {finishCountdownSecs}s
                </p>
              </div>
            )}
            {map.checkpoint && (
              <div className="pl-2.5 border-l border-slate-700">
                <p className="text-[10px] text-slate-400 font-semibold leading-none">CP</p>
                <p className={`text-xs font-bold leading-tight ${checkpointHit ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {checkpointHit ? 'OK' : '0/1'}
                </p>
              </div>
            )}
            <div className="pl-2.5 border-l border-slate-700">
              <p className="text-[10px] text-slate-400 font-semibold leading-none">Done</p>
              <p className="font-mono text-xs sm:text-sm font-bold tabular-nums leading-tight">
                {finishedCount}/{totalRacersCount}
              </p>
            </div>
            <div className="pl-2.5 border-l border-slate-700">
              <p className="text-[10px] text-slate-400 font-semibold leading-none">Bottles</p>
              <p className="font-mono text-xs sm:text-sm font-bold tabular-nums leading-tight text-lime-400">
                {bottleCount} ({totalCollectedBottles}/3)
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleCamera}
              className="h-10 px-3 rounded-lg bg-slate-900/90 hover:bg-slate-800 active:scale-95 text-white border border-slate-700/80 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Switch Camera (C / V)"
            >
              <Camera className="w-4 h-4 text-sky-400" />
              <span>{cameraMode === 'chase' ? 'Chase' : cameraMode === 'cockpit' ? 'Cockpit' : 'Hood'}</span>
            </button>

            <button
              type="button"
              onClick={triggerHonk}
              className="h-10 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Honk Horn (Space or H)"
            >
              <Megaphone className="w-4 h-4" />
              <span className="hidden sm:inline">Honk</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleSound(!soundEnabled)}
              className="w-10 h-10 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-white border border-slate-700/80 flex items-center justify-center cursor-pointer"
              aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                soundEngine.stopEngine();
                onLeaveRoom();
              }}
              className="h-10 px-3 rounded-lg bg-slate-900/90 hover:bg-rose-600 active:scale-95 text-slate-200 hover:text-white border border-slate-700/80 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              title="Leave Race"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          </div>

          {/* Local SKY VIEW Overhead Mini-Cam (immediate neighborhood only, no full map) */}
          <div className="pointer-events-none flex items-stretch rounded-xl overflow-hidden border-2 border-slate-900/90 shadow-lg bg-slate-900/90">
            <canvas ref={skyCanvasRef} className="w-24 h-20 sm:w-28 sm:h-22 block" />
            <div className="bg-slate-950/90 px-1 flex items-center justify-center border-l border-slate-700/80">
              <span
                className="text-[9px] font-extrabold tracking-widest text-slate-200 uppercase select-none"
                style={{ writingMode: 'vertical-rl' }}
              >
                SKY VIEW
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Top-center callouts: Random Race Event, Trap/Spin Alert, 10s Bottle Boost, Navigator Callout & Road Hint */}
      {(liveEventBanner || trapBannerText || spinSecondsLeft !== null || boostSecondsLeft !== null || hintBanner || navCallout) && !hasFinished && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none z-10">
          {liveEventBanner && (
            <div
              className={`px-3.5 py-1.5 rounded-xl border-2 shadow-lg flex items-center gap-2.5 ${
                liveEventBanner.type === 'fog'
                  ? 'bg-slate-900/95 border-slate-300 text-slate-100'
                  : liveEventBanner.type === 'low_grip'
                  ? 'bg-cyan-950/95 border-cyan-400 text-cyan-50'
                  : liveEventBanner.type === 'speed_boost'
                  ? 'bg-sky-950/95 border-sky-400 text-sky-50'
                  : liveEventBanner.type === 'ghost_car'
                  ? 'bg-purple-950/95 border-purple-400 text-purple-50'
                  : liveEventBanner.type === 'traffic_surge' || liveEventBanner.type === 'road_block'
                  ? 'bg-orange-950/95 border-orange-400 text-orange-50'
                  : liveEventBanner.type === 'fake_finish'
                  ? 'bg-rose-950/95 border-rose-400 text-rose-50'
                  : liveEventBanner.type === 'swap_positions'
                  ? 'bg-fuchsia-950/95 border-fuchsia-400 text-fuchsia-50'
                  : liveEventBanner.type === 'bouncy_cars'
                  ? 'bg-lime-950/95 border-lime-400 text-lime-50'
                  : 'bg-amber-950/95 border-amber-400 text-amber-50'
              }`}
            >
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  liveEventBanner.type === 'fog'
                    ? 'bg-slate-200 text-slate-900'
                    : liveEventBanner.type === 'low_grip'
                    ? 'bg-cyan-400 text-slate-950'
                    : liveEventBanner.type === 'speed_boost'
                    ? 'bg-sky-400 text-slate-950'
                    : liveEventBanner.type === 'ghost_car'
                    ? 'bg-purple-400 text-slate-950'
                    : liveEventBanner.type === 'traffic_surge' || liveEventBanner.type === 'road_block'
                    ? 'bg-orange-400 text-slate-950'
                    : liveEventBanner.type === 'fake_finish'
                    ? 'bg-rose-400 text-slate-950'
                    : liveEventBanner.type === 'swap_positions'
                    ? 'bg-fuchsia-400 text-slate-950'
                    : liveEventBanner.type === 'bouncy_cars'
                    ? 'bg-lime-400 text-slate-950'
                    : 'bg-amber-400 text-slate-950'
                }`}
              >
                {liveEventBanner.type === 'fog' ? (
                  <CloudFog className="w-4 h-4" />
                ) : liveEventBanner.type === 'low_grip' ? (
                  <Waves className="w-4 h-4" />
                ) : liveEventBanner.type === 'speed_boost' ? (
                  <Zap className="w-4 h-4 fill-slate-950" />
                ) : liveEventBanner.type === 'ghost_car' ? (
                  <Ghost className="w-4 h-4" />
                ) : liveEventBanner.type === 'traffic_surge' ? (
                  <Car className="w-4 h-4" />
                ) : liveEventBanner.type === 'fake_finish' ? (
                  <Flag className="w-4 h-4" />
                ) : liveEventBanner.type === 'road_block' ? (
                  <Construction className="w-4 h-4" />
                ) : liveEventBanner.type === 'swap_positions' ? (
                  <Shuffle className="w-4 h-4" />
                ) : liveEventBanner.type === 'bouncy_cars' ? (
                  <ArrowUpCircle className="w-4 h-4" />
                ) : (
                  <ArrowLeftRight className="w-4 h-4" />
                )}
              </div>
              <div className="leading-tight">
                <p className="font-display text-xs font-extrabold uppercase tracking-wider">
                  {liveEventBanner.label}
                </p>
                <p className="text-[11px] opacity-85 whitespace-nowrap">
                  {liveEventBanner.description}
                </p>
              </div>
              <span className="font-mono text-xs font-extrabold tabular-nums px-1.5 py-0.5 rounded bg-black/35">
                {liveEventBanner.secsLeft.toFixed(1)}s
              </span>
            </div>
          )}

          {trapBannerText && (
            <div className="bg-rose-950/95 border-2 border-rose-400 text-white px-4 py-1.5 rounded-xl shadow-xl flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              <span className="text-xs font-extrabold tracking-wide">{trapBannerText}</span>
            </div>
          )}

          {spinSecondsLeft !== null && (
            <div className="bg-amber-950/95 border-2 border-amber-400 text-amber-100 px-3.5 py-1 rounded-lg shadow-lg flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-amber-300 animate-spin" />
              <span className="font-mono text-xs font-extrabold uppercase">
                Spinout · {spinSecondsLeft.toFixed(1)}s
              </span>
            </div>
          )}

          {navCallout && (
            <div className="bg-indigo-950/95 border-2 border-indigo-400 text-white px-4 py-2 rounded-xl shadow-xl flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-indigo-500 flex items-center justify-center shrink-0 shadow-inner">
                {navPingRelDeg !== null ? (
                  <ArrowUp
                    className="w-5 h-5 text-white stroke-[2.75]"
                    style={{ transform: `rotate(${navPingRelDeg}deg)` }}
                  />
                ) : navCallout.label.includes('LEFT') ? (
                  <ArrowLeft className="w-5 h-5 text-white stroke-[2.75]" />
                ) : navCallout.label.includes('RIGHT') ? (
                  <ArrowRight className="w-5 h-5 text-white stroke-[2.75]" />
                ) : navCallout.label.includes('U-TURN') ? (
                  <RotateCcw className="w-5 h-5 text-white stroke-[2.75]" />
                ) : navCallout.label.includes('BOOST') ? (
                  <Zap className="w-5 h-5 text-lime-300 fill-lime-300" />
                ) : (
                  <ArrowUp className="w-5 h-5 text-white stroke-[2.75]" />
                )}
              </div>
              <div>
                <p className="text-[10px] font-extrabold tracking-wider text-indigo-300 uppercase">
                  Navigator · {navCallout.fromName}
                </p>
                <p className="font-display text-sm sm:text-base font-extrabold leading-tight">
                  {navCallout.label}
                </p>
              </div>
            </div>
          )}

          {boostSecondsLeft !== null && (
            <div className="bg-emerald-950/95 border-2 border-lime-400 text-white px-4 py-1.5 rounded-xl shadow-xl flex items-center gap-3 min-w-[205px]">
              <div className="w-7 h-7 rounded-full bg-lime-400 text-slate-950 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4 fill-slate-950" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[10px] font-extrabold tracking-wider text-lime-300 uppercase">
                    Speed Boost
                  </span>
                  <span className="font-mono text-xs font-extrabold text-lime-300 tabular-nums">
                    {boostSecondsLeft.toFixed(1)}s
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                  <div
                    className="h-full bg-lime-400 transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.max(0, (boostSecondsLeft / 10) * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {hintBanner && (
            <div className="bg-cyan-950/95 border-2 border-cyan-400 text-white px-4 py-2 rounded-xl shadow-xl flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-cyan-500 flex items-center justify-center shrink-0 shadow-inner">
                <ArrowUp
                  className="w-5 h-5 text-slate-950 stroke-[2.75]"
                  style={{ transform: `rotate(${hintBanner.relDeg}deg)` }}
                />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-cyan-300" />
                  <span className="text-[10px] font-extrabold tracking-wider text-cyan-300 uppercase">
                    Route Hint · {hintBanner.distKm} km to Finish
                  </span>
                </div>
                <p className="font-display text-sm sm:text-base font-extrabold leading-tight">
                  {hintBanner.directionLabel}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Live Emote Strip + Quick Messages & Custom Type Box (left edge, below speedometer) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => e.stopPropagation()}
        className="absolute top-26 sm:top-32 left-3 sm:left-4 z-10 pointer-events-auto flex flex-col items-start gap-1.5"
      >
        <div className="flex items-center gap-1 bg-slate-900/90 border border-slate-700/80 rounded-xl p-1 shadow-lg">
          {ALLOWED_EMOTES.map((emote) => (
            <button
              key={emote}
              type="button"
              onClick={() => handleQuickEmote(emote)}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg hover:bg-slate-800 active:scale-90 flex items-center justify-center text-base sm:text-lg cursor-pointer transition"
              title={`Send ${emote}`}
              aria-label={`Send emote ${emote}`}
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
            aria-expanded={chatOpen}
            aria-label="Toggle quick messages and chat"
            className={`h-8 sm:h-9 px-2.5 rounded-lg font-bold text-xs inline-flex items-center gap-1 cursor-pointer transition ${
              chatOpen
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            {chatOpen ? <X className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5 text-sky-400" />}
            <span className="hidden sm:inline">Chat</span>
          </button>
        </div>

        {chatOpen && (
          <div className="bg-slate-900/95 border border-slate-700 rounded-xl p-1.5 shadow-xl flex flex-col gap-1 min-w-[200px]">
            {ALLOWED_QUICK_MESSAGES.map((msg) => (
              <button
                key={msg}
                type="button"
                onClick={() => handleQuickMessage(msg)}
                className="w-full text-left px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-sky-600 active:scale-[0.98] text-white text-xs font-bold cursor-pointer transition whitespace-nowrap"
              >
                {msg}
              </button>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleQuickMessage(customChatText);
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
                className="w-full min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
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
      </div>

      {hasFinished && meCurrent?.rank && (
        <div className="absolute top-20 inset-x-0 flex justify-center px-4 pointer-events-none">
          <div className="bg-emerald-600 text-white px-5 py-2 rounded-lg font-display font-bold text-sm shadow-md">
            Finished #{meCurrent.rank} in {((meCurrent.finishTimeMs ?? 0) / 1000).toFixed(2)}s — Waiting for racers...
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="absolute top-40 right-4 flex flex-col gap-1.5 pointer-events-none">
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

      {/* Collectible Speed Bottle button (appears on screen once collected; max 3 per game, 10s boost each) */}
      {(bottleCount > 0 || boostSecondsLeft !== null) && !hasFinished && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          className="absolute bottom-4 left-5 z-10 pointer-events-auto"
        >
          <button
            type="button"
            disabled={bottleCount <= 0 || boostSecondsLeft !== null}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              activateBottleBoost();
            }}
            onClick={(e) => {
              e.stopPropagation();
              activateBottleBoost();
            }}
            aria-label="Use Speed Boost Bottle (10 seconds)"
            className={`h-16 sm:h-18 px-3.5 rounded-2xl border-3 flex items-center gap-2.5 touch-none select-none shadow-xl transition-all ${
              boostSecondsLeft !== null
                ? 'bg-emerald-950/95 border-lime-400 text-lime-300 cursor-default'
                : 'bg-lime-500 hover:bg-lime-400 active:scale-95 border-white text-slate-950 ring-4 ring-lime-400/35 cursor-pointer'
            }`}
          >
            {/* Illustrated Energy Bottle SVG */}
            <svg viewBox="0 0 28 40" className="w-7 h-10 shrink-0" aria-hidden="true">
              <rect x="9" y="1" width="10" height="5" rx="1.5" fill="#E2E8F0" stroke="#0F172A" strokeWidth="1.5" />
              <path
                d="M9 6 L19 6 L22 12 L22 35 Q22 38 19 38 L9 38 Q6 38 6 35 L6 12 Z"
                fill={boostSecondsLeft !== null ? '#10B981' : '#0F172A'}
                stroke="#FFFFFF"
                strokeWidth="1.8"
              />
              <rect x="7" y="16" width="14" height="14" rx="2" fill="#84CC16" />
              <path d="M15 18 L11 23 H14 L13 28 L17 22.5 H14 Z" fill="#FACC15" />
            </svg>

            <div className="text-left">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-xs sm:text-sm font-extrabold uppercase tracking-wide leading-none">
                  {boostSecondsLeft !== null ? `${boostSecondsLeft.toFixed(1)}s` : 'BOOST 10s'}
                </span>
                <span
                  className={`font-mono text-xs font-extrabold px-1.5 py-0.5 rounded-md tabular-nums ${
                    boostSecondsLeft !== null
                      ? 'bg-lime-400/20 text-lime-300'
                      : 'bg-slate-950 text-lime-300'
                  }`}
                >
                  ×{bottleCount}
                </span>
              </div>
              <div className="flex items-center gap-1 mt-1.5">
                {[0, 1, 2].map((idx) => (
                  <span
                    key={idx}
                    className={`w-3.5 h-1.5 rounded-full ${
                      idx < bottleCount
                        ? boostSecondsLeft !== null
                          ? 'bg-lime-400'
                          : 'bg-slate-950'
                        : boostSecondsLeft !== null
                        ? 'bg-slate-700'
                        : 'bg-slate-950/25'
                    }`}
                  />
                ))}
                {!showButtons && bottleCount > 0 && boostSecondsLeft === null && (
                  <span className="text-[10px] font-bold ml-1 opacity-80">[B / Shift]</span>
                )}
              </div>
            </div>
          </button>
        </div>
      )}

      {!showButtons && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-slate-900/80 text-slate-200 text-xs px-3.5 py-1.5 rounded-md pointer-events-none whitespace-nowrap">
          WASD / Arrows or Tap/Swipe Left-Right · B/Shift: Bottle Boost · C/V: Cam · Space: Honk
        </div>
      )}

      {/* Tap Left / Right side of screen to steer + Brake & Gas circular pedals */}
      {showButtons && (
        <div className="absolute bottom-4 inset-x-5 flex items-end justify-between pointer-events-none">
          <div className={bottleCount > 0 || boostSecondsLeft !== null ? 'hidden sm:block ml-48' : ''}>
            <div className="bg-slate-900/65 text-slate-200 text-[11px] font-semibold px-3 py-1.5 rounded-lg border border-slate-700/70 pointer-events-none">
              Tap Left / Right side to steer
            </div>
          </div>

          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
            className="flex items-end gap-3.5 pointer-events-auto ml-auto"
          >
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleBrake();
              }}
              aria-label="Toggle Brake or Reverse"
              aria-pressed={brakeLocked}
              className={`w-16 h-16 sm:w-18 sm:h-18 rounded-full text-white border-3 flex flex-col items-center justify-center gap-0.5 touch-none select-none shadow-lg transition-all cursor-pointer ${
                brakeLocked
                  ? 'bg-rose-600/95 border-rose-200 ring-4 ring-rose-400/45 scale-105'
                  : 'bg-slate-900/85 border-slate-400 active:bg-rose-700'
              }`}
            >
              <OctagonAlert className={`w-5 h-5 ${brakeLocked ? 'text-white' : 'text-rose-300'}`} />
              <span className="text-[9px] font-extrabold tracking-wide">
                {brakeLocked ? 'BRAKE ON' : 'BRAKE'}
              </span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleGas();
              }}
              aria-label="Toggle Gas Cruise"
              aria-pressed={gasLocked}
              className={`w-20 h-20 rounded-full text-white border-4 flex flex-col items-center justify-center gap-0.5 touch-none select-none shadow-lg transition-all cursor-pointer ${
                gasLocked
                  ? 'bg-emerald-600/95 border-emerald-200 ring-4 ring-emerald-400/45 scale-105'
                  : 'bg-slate-900/90 border-emerald-400 active:bg-emerald-700'
              }`}
            >
              <Flame className={`w-6 h-6 ${gasLocked ? 'text-white' : 'text-emerald-300'}`} />
              <span className="text-[10px] font-extrabold tracking-wide">
                {gasLocked ? 'GAS ON' : 'GAS'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
