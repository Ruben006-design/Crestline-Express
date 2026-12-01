export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type CameraMode = 'chase' | 'cockpit' | 'hood';

export type RouteId = 'pine-ridge' | 'eagle-switchback' | 'glacier-crest';

export interface BusStopDef {
  id: string;
  name: string;
  /** Normalized progress along the route spline (0..1) */
  t: number;
  /** Number of passengers waiting to board */
  waitingCount: number;
  /** Number of onboard passengers alighting here */
  alightingCount: number;
}

export interface RouteDefinition {
  id: RouteId;
  name: string;
  subtitle: string;
  difficulty: 'Scenic' | 'Alpine' | 'Summit';
  lengthLabel: string;
  maxGradeLabel: string;
  timeLimitSec: number;
  skyTopHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogDensity: number;
  sunColorHex: number;
  sunElevation: number;
  sunAzimuth: number;
  /** Control points [x, y, z] for the winding hilly road */
  waypoints: [number, number, number][];
  stops: BusStopDef[];
  /** Seed for deterministic hills, trees, and boulders */
  seed: number;
  /** Whether snow peaks appear at higher elevation */
  snowLine: number;
}

export interface StopStatus {
  id: string;
  name: string;
  t: number;
  completed: boolean;
  waitingCount: number;
}

export interface HudTelemetry {
  speedKmh: number;
  rpmRatio: number; // 0..1
  gear: string; // 'R' | 'N' | '1'..'6'
  gradePercent: number; // positive = uphill, negative = downhill
  pitchDeg: number; // visual bus tilt degrees
  rollDeg: number;
  elevationM: number;
  routeProgress: number; // 0..1
  elapsedSec: number;
  timeLimitSec: number;
  comfort: number; // 0..100
  hull: number; // 0..100
  passengersOnboard: number;
  passengersDelivered: number;
  doorsOpen: boolean;
  headlightsOn: boolean;
  handbrakeOn: boolean;
  offRoad: boolean;
  cameraMode: CameraMode;
  nextStopName: string;
  nextStopDistanceM: number;
  inStopBay: boolean;
  boardingProgress: number; // 0..1 when actively boarding
  boardingMessage: string;
  hazardWarning: string;
  stops: StopStatus[];
  completedStops: number;
  totalStops: number;
  routeName: string;
}

export interface RouteSummary {
  routeId: RouteId;
  routeName: string;
  elapsedSec: number;
  timeLimitSec: number;
  passengersDelivered: number;
  comfort: number;
  hull: number;
  completedStops: number;
  totalStops: number;
  score: number;
  grade: 'S' | 'A' | 'B' | 'C';
  isNewBest: boolean;
  bestScore: number;
  reason?: string;
}

export interface TouchControlState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
}
