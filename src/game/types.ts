import type { RoadSegmentSpec, RoadSurfaceType } from './roadBuilder';

export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type CameraMode = 'chase' | 'cockpit' | 'hood';

export type RouteId = 'pine-ridge' | 'eagle-switchback' | 'glacier-crest';

export type StopState = 'upcoming' | 'completed' | 'missed';

export type DriveMode = 'D' | 'N' | 'R';

export type TransmissionMode = 'auto' | 'manual';

export type TrafficDensity = 'off' | 'light' | 'medium' | 'heavy';

export type TrafficVehicleType = 'car' | 'suv' | 'bus' | 'truck';

export type TrafficEncounterState =
  | 'SAFE_PASSING'
  | 'CONTROLLED_YIELDING'
  | 'PASSING_BAY_REQUIRED';

export interface BusStopDef {
  id: string;
  name: string;
  /** Normalized progress along the route spline (0..1) */
  t: number;
  /** Number of passengers waiting to board */
  waitingCount: number;
  /** Number of onboard passengers alighting here */
  alightingCount: number;
  /** Optional small alpine settlement buildings beside this stop */
  hasSettlement?: boolean;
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
  startY: number;
  /** Parametric mountain highway segments (straights, curves, deceptive hairpins, switchbacks) */
  segments: RoadSegmentSpec[];
  stops: BusStopDef[];
  /** Seed for deterministic hills, trees, and boulders */
  seed: number;
  /** Elevation where alpine snow peaks appear */
  snowLine: number;
}

export interface StopStatus {
  id: string;
  name: string;
  t: number;
  completed: boolean;
  status: StopState;
  waitingCount: number;
}

export interface HudTelemetry {
  speedKmh: number;
  rpmRatio: number; // 0..1
  engineRpm: number; // 650..2250
  gear: string; // 'R' | 'N' | '1'..'6'
  driveMode: DriveMode;
  transmissionMode: TransmissionMode;
  retarderLevel: 0 | 1 | 2;
  brakeTempC: number;
  brakeFade: number; // 0..1 (0 = no fade, 1 = severe fade)
  engineTempC: number;
  fuelPercent: number; // 0..100
  massKg: number;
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
  passengerCapacity: number;
  passengersDelivered: number;
  doorsOpen: boolean;
  headlightsOn: boolean;
  handbrakeOn: boolean;
  parkingBrakeLatched: boolean;
  offRoad: boolean;
  roadSurface: RoadSurfaceType;
  speedAdvisoryKmh: number | null;
  cameraMode: CameraMode;
  nextStopName: string;
  nextStopDistanceM: number;
  inStopBay: boolean;
  boardingProgress: number; // 0..1 when actively boarding
  boardingMessage: string;
  hazardWarning: string;
  stops: StopStatus[];
  completedStops: number;
  missedStops: number;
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
  missedStops: number;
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
