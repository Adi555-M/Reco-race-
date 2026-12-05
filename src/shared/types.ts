export type BiomeType = 'green_valley' | 'small_city' | 'desert_town';

export type RoomPhase = 'LOBBY' | 'PREVIEW' | 'RACING' | 'RESULTS';

export type CameraMode = 'chase' | 'cockpit' | 'hood';

export type CarType = 'sport' | 'open' | 'muscle' | 'buggy';

export type GameMode = 'ffa' | 'team';

export type TeamId = 'A' | 'B';

export type PlayerRole = 'driver' | 'navigator';

export interface CarModelOption {
  id: CarType;
  name: string;
  tagline: string;
}

export const CAR_MODELS: CarModelOption[] = [
  { id: 'sport', name: 'GT Coupe', tagline: 'Balanced aero' },
  { id: 'open', name: 'Open Car', tagline: 'Open-top roadster' },
  { id: 'muscle', name: 'Muscle V8', tagline: 'Wide street cruiser' },
  { id: 'buggy', name: 'Rally Buggy', tagline: 'Roll-cage sprint' },
];

export interface CarColorOption {
  id: string;
  name: string;
  hex: string;
  darkHex: string;
}

export const CAR_COLORS: CarColorOption[] = [
  { id: 'crimson', name: 'Crimson', hex: '#E11D48', darkHex: '#9F1239' },
  { id: 'cobalt', name: 'Cobalt', hex: '#2563EB', darkHex: '#1E40AF' },
  { id: 'amber', name: 'Amber', hex: '#F59E0B', darkHex: '#B45309' },
  { id: 'emerald', name: 'Emerald', hex: '#10B981', darkHex: '#047857' },
  { id: 'tangerine', name: 'Tangerine', hex: '#F97316', darkHex: '#C2410C' },
  { id: 'violet', name: 'Violet', hex: '#7C3AED', darkHex: '#5B21B6' },
  { id: 'teal', name: 'Teal', hex: '#0D9488', darkHex: '#115E59' },
  { id: 'slate', name: 'Graphite', hex: '#334155', darkHex: '#0F172A' },
];

export interface Point {
  x: number;
  y: number;
}

export interface RoadEdge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx?: number;
  cy?: number;
  width: number;
  isShortcut: boolean;
  isDeadEnd?: boolean;
}

export interface RiverData {
  orientation: 'vertical' | 'horizontal';
  pos: number;
  width: number;
  bridges: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    orientation: 'vertical' | 'horizontal';
  }>;
}

export type BuildingKind =
  | 'house'
  | 'city'
  | 'adobe'
  | 'restaurant'
  | 'shop'
  | 'gas'
  | 'bank'
  | 'hotel'
  | 'club'
  | 'parking';

export interface BuildingObstacle {
  x: number;
  y: number;
  w: number;
  h: number;
  height: number;
  color: string;
  roofColor: string;
  accentColor?: string;
  kind: BuildingKind;
  label?: string;
}

export interface TreeObstacle {
  x: number;
  y: number;
  r: number;
  height: number;
  kind: 'tree' | 'cactus' | 'rock' | 'barrier' | 'streetlight';
  angle?: number;
}

export interface TrafficCar {
  id: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  speed: number;
  phase: number;
  laneOffset: number;
  colorId: string;
}

export interface ParkArea {
  x: number;
  y: number;
  w: number;
  h: number;
  hasPond?: boolean;
}

export interface StartSlot {
  x: number;
  y: number;
  angle: number;
}

export interface RoadHint {
  id: string;
  x: number;
  y: number;
  targetAngle: number;
  r: number;
}

export interface CellRouteStep {
  nextC: number;
  nextR: number;
  steps: number;
}

export interface SpeedBooster {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface DistanceSign {
  id: string;
  x: number;
  y: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  ux: number;
  uy: number;
  distMeters: number;
}

export interface GameMap {
  seed: number;
  width: number;
  height: number;
  biome: BiomeType;
  roads: RoadEdge[];
  culDeSacs: Array<{ x: number; y: number; r: number }>;
  river: RiverData | null;
  parks: ParkArea[];
  buildings: BuildingObstacle[];
  trees: TreeObstacle[];
  trafficCars: TrafficCar[];
  hints?: RoadHint[];
  boosters?: SpeedBooster[];
  distanceSigns?: DistanceSign[];
  cellRoutes?: Record<string, CellRouteStep>;
  startSlots: StartSlot[];
  destination: { x: number; y: number; r: number };
  checkpoint: { x: number; y: number; r: number } | null;
}

export type RaceEventType =
  | 'fog'
  | 'low_grip'
  | 'speed_boost'
  | 'reverse_controls'
  | 'ghost_car'
  | 'traffic_surge'
  | 'fake_finish'
  | 'road_block'
  | 'swap_positions'
  | 'bouncy_cars';

export interface GhostCarInfo {
  name: string;
  colorId: string;
  carType: CarType;
  x: number;
  y: number;
  angle: number;
}

export interface SurgeTrafficCar {
  id: string;
  x: number;
  y: number;
  angle: number;
  speed: number;
  colorId: string;
}

export interface FakeFinishSpot {
  id: string;
  x: number;
  y: number;
  r: number;
  angle: number;
}

export interface RoadBlockBarrier {
  id: string;
  x: number;
  y: number;
  angle: number;
  halfWidth: number;
}

export interface SwapPositionsData {
  aId: string;
  aName: string;
  bId: string;
  bName: string;
  targets: Record<string, { x: number; y: number; angle: number; speed: number }>;
}

export interface ActiveRaceEvent {
  id: string;
  type: RaceEventType;
  label: string;
  description: string;
  startedAt: number;
  endsAt: number;
  ghostCar?: GhostCarInfo;
  surgeCars?: SurgeTrafficCar[];
  fakeFinishes?: FakeFinishSpot[];
  roadBlocks?: RoadBlockBarrier[];
  swapData?: SwapPositionsData;
}

export const ALLOWED_EMOTES = ['😂', '😎', '💀', '🔥'] as const;
export type QuickEmote = (typeof ALLOWED_EMOTES)[number];

export const ALLOWED_QUICK_MESSAGES = [
  'Bye bye! 👋',
  'Skill issue!',
  'Stay behind!',
  'Close to finish line!',
  'See the finish line!',
] as const;
export type QuickMessage = (typeof ALLOWED_QUICK_MESSAGES)[number];

export type BubbleKind = 'emote' | 'chat';

export interface ClosestFinishInfo {
  firstId: string;
  secondId: string;
  firstName: string;
  secondName: string;
  firstTimeMs: number;
  secondTimeMs: number;
  gapMs: number;
  involvesWinner: boolean;
  isPhotoFinish: boolean;
}

export interface RaceResultsSummary {
  winnerTitle: string;
  closestFinish: ClosestFinishInfo | null;
  photoFinish: boolean;
}

export interface PlayerInfo {
  id: string;
  name: string;
  colorId: string;
  carType?: CarType;
  team?: TeamId;
  role?: PlayerRole;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  x: number;
  y: number;
  angle: number;
  speed: number;
  checkpointHit: boolean;
  finishedAt: number | null;
  finishTimeMs: number | null;
  rank: number | null;
  honkUntil: number;
  bubbleText?: string;
  bubbleKind?: BubbleKind;
  bubbleUntil?: number;
}

export interface RoomSnapshot {
  code: string;
  isPublic: boolean;
  gameMode?: GameMode;
  phase: RoomPhase;
  players: PlayerInfo[];
  map: GameMap | null;
  previewEndsAt: number | null;
  raceStartedAt: number | null;
  roundEndsAt: number | null;
  serverNow: number;
  roundNumber: number;
  activeEvent?: ActiveRaceEvent | null;
  resultsSummary?: RaceResultsSummary | null;
}

export interface CarInputState {
  left: boolean;
  right: boolean;
  accelerate: boolean;
  brake: boolean;
}

export type ClientMessage =
  | { type: 'room:create'; name: string; colorId: string; carType?: CarType; isPublic?: boolean; gameMode?: GameMode }
  | { type: 'room:join'; code: string; name: string; colorId: string; carType?: CarType }
  | { type: 'room:quick_play'; name: string; colorId: string; carType?: CarType; gameMode?: GameMode }
  | { type: 'room:rejoin'; code: string; playerId: string }
  | { type: 'lobby:ready'; ready: boolean }
  | { type: 'lobby:color'; colorId: string }
  | { type: 'lobby:car'; carType: CarType }
  | { type: 'lobby:mode'; gameMode: GameMode }
  | { type: 'lobby:team'; team: TeamId }
  | { type: 'lobby:role'; role: PlayerRole }
  | { type: 'lobby:start' }
  | { type: 'race:update'; x: number; y: number; angle: number; speed: number }
  | { type: 'race:honk' }
  | { type: 'race:emote'; emote: string }
  | { type: 'race:chat'; message: string }
  | { type: 'race:checkpoint' }
  | { type: 'race:finish' }
  | { type: 'race:play_again' }
  | { type: 'nav:callout'; label: string; targetX?: number; targetY?: number }
  | { type: 'room:leave' };

export type ServerMessage =
  | { type: 'session:welcome'; playerId: string; room: RoomSnapshot }
  | { type: 'room:state'; room: RoomSnapshot }
  | {
      type: 'race:positions';
      serverNow: number;
      players: Array<{ id: string; x: number; y: number; angle: number; speed: number; honkUntil: number }>;
      ghostCar?: { x: number; y: number; angle: number } | null;
    }
  | { type: 'race:honk'; playerId: string; name: string; until: number }
  | {
      type: 'race:bubble';
      playerId: string;
      name: string;
      kind: BubbleKind;
      text: string;
      until: number;
    }
  | { type: 'race:event'; event: ActiveRaceEvent | null; serverNow: number }
  | { type: 'race:player_finished'; playerId: string; name: string; rank: number; finishTimeMs: number }
  | { type: 'nav:callout'; fromName: string; team: TeamId; label: string; targetX?: number; targetY?: number }
  | { type: 'room:error'; message: string };
