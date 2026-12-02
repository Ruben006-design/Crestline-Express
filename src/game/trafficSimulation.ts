import type { RoadStructureType, RoadSurfaceType } from './roadBuilder';
import type {
  TrafficDensity,
  TrafficEncounterState,
  TrafficVehicleType,
} from './types';

/**
 * Pure TypeScript AI Traffic Simulation (Stage 1: Core Navigation, Speed Planning & Safe Following).
 * Zero DOM and zero Three.js dependencies — designed for deterministic 120 Hz fixed-timestep execution.
 */

export interface TrafficVec3 {
  x: number;
  y: number;
  z: number;
}

/** Structural subset of RoadSample from roadBuilder.ts (compatible with THREE.Vector3 without importing Three.js) */
export interface TrafficRoadSample {
  pos: TrafficVec3;
  tangent: TrafficVec3;
  right: TrafficVec3;
  t: number;
  dist: number;
  grade: number;
  curvature: number;
  halfWidth: number;
  bankAngle: number;
  surface: RoadSurfaceType;
  structure: RoadStructureType;
  cliffDropSide: -1 | 0 | 1;
  cliffDropDepth: number;
  rockWallSide: -1 | 0 | 1;
  rockWallHeight: number;
  escapeRamp: boolean;
}

export interface TrafficRoadInput {
  samples: readonly TrafficRoadSample[];
  totalLength: number;
  seed: number;
}

export interface TrafficPlayerSnapshot {
  distAlongRoad: number;
  signedLateral: number;
  speedMs: number;
  lengthM: number;
  widthM: number;
  /** True when the player coach is pulled off into a roadside bus stop bay */
  inStopBay?: boolean;
  /** True when player is actively sounding the horn (used in Stage 2) */
  hornActive?: boolean;
}

export interface TrafficVehicleSpec {
  type: TrafficVehicleType;
  lengthM: number;
  widthM: number;
  heightM: number;
  wheelbaseM: number;
  frontOverhangM: number;
  rearOverhangM: number;
  wheelRadiusM: number;
  /** Nominal flat-highway target cruise speed (km/h) */
  cruiseSpeedKmh: number;
  /** Absolute maximum vehicle speed (km/h) */
  maxSpeedKmh: number;
  /** Max forward acceleration on flat asphalt (m/s^2) */
  maxAccelMs2: number;
  /** Comfortable service deceleration (m/s^2) */
  comfortDecelMs2: number;
  /** Emergency braking deceleration on dry asphalt (m/s^2) */
  maxBrakeDecelMs2: number;
  /** Comfort lateral acceleration limit in curves (m/s^2) */
  maxLateralAccelMs2: number;
  /** Fraction of cruise speed lost per 10% uphill grade (0..1) */
  uphillSpeedLossAt10Pct: number;
  /** Conservative downhill speed cap on steep (-10%+) grades (km/h) */
  steepDownhillCapKmh: number;
  /** Grip confidence multiplier on wet pavement (0..1) */
  wetSpeedFactor: number;
  /** Grip confidence multiplier on loose gravel (0..1) */
  gravelSpeedFactor: number;
  /** Minimum standstill bumper-to-bumper gap (m) */
  minFollowGapM: number;
  /** Desired time headway behind a leader (s) */
  timeHeadwaySec: number;
  /** Relative spawn probability weight */
  spawnWeight: number;
  /** Curated alpine body paint palette (hex ints for Stage 3 visuals) */
  paintPalette: readonly number[];
}

export const TRAFFIC_VEHICLE_SPECS: Readonly<Record<TrafficVehicleType, TrafficVehicleSpec>> = {
  car: {
    type: 'car',
    lengthM: 4.4,
    widthM: 1.82,
    heightM: 1.45,
    wheelbaseM: 2.68,
    frontOverhangM: 0.84,
    rearOverhangM: 0.88,
    wheelRadiusM: 0.34,
    cruiseSpeedKmh: 66,
    maxSpeedKmh: 76,
    maxAccelMs2: 2.5,
    comfortDecelMs2: 3.4,
    maxBrakeDecelMs2: 7.4,
    maxLateralAccelMs2: 3.0,
    uphillSpeedLossAt10Pct: 0.16,
    steepDownhillCapKmh: 54,
    wetSpeedFactor: 0.82,
    gravelSpeedFactor: 0.72,
    minFollowGapM: 5.5,
    timeHeadwaySec: 1.65,
    spawnWeight: 0.42,
    paintPalette: [0x2b4c7e, 0x991b1b, 0xd1d5db, 0x1f4d3a, 0x334155, 0xe5e7eb],
  },
  suv: {
    type: 'suv',
    lengthM: 4.85,
    widthM: 1.98,
    heightM: 1.78,
    wheelbaseM: 2.92,
    frontOverhangM: 0.92,
    rearOverhangM: 1.01,
    wheelRadiusM: 0.4,
    cruiseSpeedKmh: 62,
    maxSpeedKmh: 72,
    maxAccelMs2: 2.15,
    comfortDecelMs2: 3.1,
    maxBrakeDecelMs2: 6.9,
    maxLateralAccelMs2: 2.65,
    uphillSpeedLossAt10Pct: 0.18,
    steepDownhillCapKmh: 50,
    wetSpeedFactor: 0.86,
    gravelSpeedFactor: 0.82,
    minFollowGapM: 6.2,
    timeHeadwaySec: 1.75,
    spawnWeight: 0.28,
    paintPalette: [0x365314, 0x1e3a5f, 0x78350f, 0x475569, 0xd6d3d1],
  },
  bus: {
    type: 'bus',
    lengthM: 9.0,
    widthM: 2.48,
    heightM: 3.15,
    wheelbaseM: 5.2,
    frontOverhangM: 1.75,
    rearOverhangM: 2.05,
    wheelRadiusM: 0.52,
    cruiseSpeedKmh: 56,
    maxSpeedKmh: 64,
    maxAccelMs2: 1.25,
    comfortDecelMs2: 2.45,
    maxBrakeDecelMs2: 5.6,
    maxLateralAccelMs2: 1.95,
    uphillSpeedLossAt10Pct: 0.36,
    steepDownhillCapKmh: 40,
    wetSpeedFactor: 0.78,
    gravelSpeedFactor: 0.7,
    minFollowGapM: 8.5,
    timeHeadwaySec: 2.1,
    spawnWeight: 0.14,
    // Distinct cobalt/forest mountain transit liveries (never player saffron)
    paintPalette: [0x1d4ed8, 0x155e75, 0x166534],
  },
  truck: {
    type: 'truck',
    lengthM: 8.6,
    widthM: 2.5,
    heightM: 3.35,
    wheelbaseM: 4.95,
    frontOverhangM: 1.45,
    rearOverhangM: 2.2,
    wheelRadiusM: 0.54,
    cruiseSpeedKmh: 50,
    maxSpeedKmh: 58,
    maxAccelMs2: 0.95,
    comfortDecelMs2: 2.2,
    maxBrakeDecelMs2: 5.1,
    maxLateralAccelMs2: 1.75,
    uphillSpeedLossAt10Pct: 0.46,
    steepDownhillCapKmh: 34,
    wetSpeedFactor: 0.76,
    gravelSpeedFactor: 0.7,
    minFollowGapM: 9.5,
    timeHeadwaySec: 2.25,
    spawnWeight: 0.16,
    paintPalette: [0x7c2d12, 0x374151, 0x1e40af, 0x57534e],
  },
};

export interface TrafficDensityLimits {
  min: number;
  max: number;
  target: number;
}

export const TRAFFIC_DENSITY_CONFIG: Readonly<Record<TrafficDensity, TrafficDensityLimits>> = {
  off: { min: 0, max: 0, target: 0 },
  light: { min: 6, max: 8, target: 7 },
  medium: { min: 12, max: 15, target: 14 },
  heavy: { min: 18, max: 22, target: 20 },
};

export const DEFAULT_TRAFFIC_DENSITY: TrafficDensity = 'medium';

export interface InterpolatedRoadPoint {
  sampleIndex: number;
  dist: number;
  t: number;
  x: number;
  y: number;
  z: number;
  tanX: number;
  tanY: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
  grade: number;
  curvature: number;
  halfWidth: number;
  bankAngle: number;
  surface: RoadSurfaceType;
  structure: RoadStructureType;
  cliffDropSide: -1 | 0 | 1;
  rockWallSide: -1 | 0 | 1;
  escapeRamp: boolean;
}

export interface TrafficVehicleState {
  id: number;
  type: TrafficVehicleType;
  spec: TrafficVehicleSpec;
  paintHex: number;
  /** +1 = ascending/same direction as player (+tangent); -1 = oncoming (-tangent) */
  direction: 1 | -1;
  /** Arc-length position along parametric road centerline (m) */
  dist: number;
  /** Signed lateral offset from road centerline (+ = road.right, - = road.left) */
  lateral: number;
  /** Target lateral offset before damping (m) */
  targetLateral: number;
  /** Slight deterministic per-driver lane bias (-0.10..+0.10 m) */
  laneBiasM: number;
  /** Deterministic per-driver speed personality multiplier (0.93..1.07) */
  speedFactor: number;
  /** Current forward speed along travel direction (m/s, >= 0) */
  speedMs: number;
  /** Planned desired speed before car-following (m/s) */
  desiredSpeedMs: number;
  /** Most recent longitudinal acceleration (m/s^2) */
  accelMs2: number;
  /** True when service brakes are actively applied or holding stopped */
  braking: boolean;
  /** Current world-space position (grounded on banked road deck) */
  x: number;
  y: number;
  z: number;
  /** World heading yaw in radians (local -Z forward convention) */
  yaw: number;
  /** Road pitch along travel direction (radians) */
  pitch: number;
  /** Road superelevation roll along travel direction (radians) */
  roll: number;
  /** Approximate front-wheel steering angle (radians) for visual realism */
  steerAngleRad: number;
  /** Cumulative wheel rotation angle (radians) */
  wheelSpinRad: number;
  /** Road encounter state (Stage 2 expands yielding & passing-bay arbitration) */
  encounterState: TrafficEncounterState;
  /** Current road sample index for O(1) lookups */
  sampleIndex: number;
  /** Current road half-width under vehicle (m) */
  roadHalfWidth: number;
}

const FIXED_DT = 1 / 120;
const SPAWN_END_MARGIN_M = 28;
const MIN_PLAYER_SPAWN_CLEARANCE_M = 65;
const MIN_SAME_LANE_SPAWN_GAP_M = 48;
const ACTIVE_WINDOW_BEHIND_M = 175;
const ACTIVE_WINDOW_AHEAD_M = 440;
const MAX_LOOKAHEAD_M = 95;
const EDGE_SAFETY_MARGIN_M = 0.32;
const CENTERLINE_MARGIN_M = 0.28;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Deterministic Mulberry32 PRNG — guarantees reproducible spawns and AI behavior */
function createSeededRng(seed: number): () => number {
  let state = (seed | 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Surface grip factor matching BusGameEngine road surface physics */
export function getRoadSurfaceGrip(surface: RoadSurfaceType): number {
  switch (surface) {
    case 'gravel':
      return 0.66;
    case 'wet':
      return 0.74;
    case 'uneven':
      return 0.88;
    default:
      return 1.0;
  }
}

/**
 * Computes exact swept path width of a vehicle around a curve of given curvature (1/R),
 * accounting for wheelbase, front overhang, and chassis width.
 */
export function computeVehicleSweptWidth(spec: TrafficVehicleSpec, absCurvature: number): number {
  if (absCurvature < 1e-4) return spec.widthM;
  const rCenter = 1 / absCurvature;
  const halfW = spec.widthM * 0.5;
  const rInner = Math.max(0.5, rCenter - halfW);
  const rOuter = Math.hypot(rCenter + halfW, spec.wheelbaseM + spec.frontOverhangM);
  return Math.max(spec.widthM, rOuter - rInner);
}

/**
 * Computes the exact road deck elevation at a signed lateral offset including superelevation banking.
 * Mirrors terrain.ts roadBankedElevation so vehicles stay firmly planted on banked curves & bridges.
 */
export function computeBankedDeckY(
  roadY: number,
  bankAngle: number,
  halfWidth: number,
  signedLateral: number,
): number {
  const clampedLat = clamp(signedLateral, -halfWidth, halfWidth);
  return roadY - Math.sin(bankAngle) * clampedLat;
}

/**
 * O(1) parametric road interpolation by arc-length distance along RoadSample[].
 * Writes into a reusable output object to avoid per-frame allocations.
 */
export function interpolateRoadAtDist(
  samples: readonly TrafficRoadSample[],
  totalLength: number,
  sampleStepM: number,
  dist: number,
  out: InterpolatedRoadPoint,
): InterpolatedRoadPoint {
  const n = samples.length;
  const clampedDist = clamp(dist, 0, totalLength);

  // Estimate index in O(1) using uniform step size, then refine locally
  let idx = clamp(Math.floor(clampedDist / sampleStepM), 0, n - 2);
  while (idx < n - 2 && samples[idx + 1].dist < clampedDist) idx++;
  while (idx > 0 && samples[idx].dist > clampedDist) idx--;

  const a = samples[idx];
  const b = samples[idx + 1];
  const span = b.dist - a.dist;
  const alpha = span > 1e-6 ? clamp((clampedDist - a.dist) / span, 0, 1) : 0;

  let tanX = a.tangent.x + (b.tangent.x - a.tangent.x) * alpha;
  let tanY = a.tangent.y + (b.tangent.y - a.tangent.y) * alpha;
  let tanZ = a.tangent.z + (b.tangent.z - a.tangent.z) * alpha;
  const tLen = Math.hypot(tanX, tanY, tanZ) || 1;
  tanX /= tLen;
  tanY /= tLen;
  tanZ /= tLen;

  let rightX = a.right.x + (b.right.x - a.right.x) * alpha;
  let rightZ = a.right.z + (b.right.z - a.right.z) * alpha;
  const rLen = Math.hypot(rightX, rightZ) || 1;
  rightX /= rLen;
  rightZ /= rLen;

  const nearest = alpha < 0.5 ? a : b;

  out.sampleIndex = alpha < 0.5 ? idx : idx + 1;
  out.dist = clampedDist;
  out.t = a.t + (b.t - a.t) * alpha;
  out.x = a.pos.x + (b.pos.x - a.pos.x) * alpha;
  out.y = a.pos.y + (b.pos.y - a.pos.y) * alpha;
  out.z = a.pos.z + (b.pos.z - a.pos.z) * alpha;
  out.tanX = tanX;
  out.tanY = tanY;
  out.tanZ = tanZ;
  out.rightX = rightX;
  out.rightZ = rightZ;
  out.grade = a.grade + (b.grade - a.grade) * alpha;
  out.curvature = a.curvature + (b.curvature - a.curvature) * alpha;
  out.halfWidth = a.halfWidth + (b.halfWidth - a.halfWidth) * alpha;
  out.bankAngle = a.bankAngle + (b.bankAngle - a.bankAngle) * alpha;
  out.surface = nearest.surface;
  out.structure = nearest.structure;
  out.cliffDropSide = nearest.cliffDropSide;
  out.rockWallSide = nearest.rockWallSide;
  out.escapeRamp = nearest.escapeRamp;
  return out;
}

const ORDERED_VEHICLE_TYPES: readonly TrafficVehicleType[] = ['car', 'suv', 'bus', 'truck'];

function createScratchRoadPoint(): InterpolatedRoadPoint {
  return {
    sampleIndex: 0,
    dist: 0,
    t: 0,
    x: 0,
    y: 0,
    z: 0,
    tanX: 0,
    tanY: 0,
    tanZ: -1,
    rightX: 1,
    rightZ: 0,
    grade: 0,
    curvature: 0,
    halfWidth: 4.7,
    bankAngle: 0,
    surface: 'asphalt',
    structure: 'none',
    cliffDropSide: 0,
    rockWallSide: 0,
    escapeRamp: false,
  };
}

export class TrafficSimulation {
  private readonly samples: readonly TrafficRoadSample[];
  private readonly totalLength: number;
  private readonly sampleStepM: number;
  private readonly baseSeed: number;

  private density: TrafficDensity;
  private rng: () => number;
  private nextVehicleId = 1;
  private vehicles: TrafficVehicleState[] = [];
  private simTimeSec = 0;

  // Reusable scratch structs (zero per-frame heap allocations)
  private readonly scratchPoint: InterpolatedRoadPoint = createScratchRoadPoint();
  private readonly scratchLookaheadPoint: InterpolatedRoadPoint = createScratchRoadPoint();

  constructor(road: TrafficRoadInput, density: TrafficDensity = DEFAULT_TRAFFIC_DENSITY) {
    if (road.samples.length < 4) {
      throw new Error('TrafficSimulation requires a road with at least 4 samples.');
    }
    this.samples = road.samples;
    this.totalLength = road.totalLength;
    const step = road.samples[1].dist - road.samples[0].dist;
    this.sampleStepM = step > 0.1 ? step : 2.5;
    this.baseSeed = road.seed;
    this.density = density;
    this.rng = createSeededRng(this.computeSeed(density));
    this.reset(0);
  }

  private computeSeed(density: TrafficDensity): number {
    const densitySalt =
      density === 'off' ? 11 : density === 'light' ? 23 : density === 'medium' ? 37 : 53;
    return ((this.baseSeed * 2654435761) ^ (densitySalt * 97531)) >>> 0;
  }

  public getDensity(): TrafficDensity {
    return this.density;
  }

  public getVehicles(): readonly TrafficVehicleState[] {
    return this.vehicles;
  }

  public getActiveCount(): number {
    return this.vehicles.length;
  }

  public getSimTimeSec(): number {
    return this.simTimeSec;
  }

  /** Resets traffic deterministically for a fresh route start around initialPlayerDist */
  public reset(initialPlayerDist = 0): void {
    this.vehicles = [];
    this.nextVehicleId = 1;
    this.simTimeSec = 0;
    this.rng = createSeededRng(this.computeSeed(this.density));
    this.populateInitialTraffic(initialPlayerDist);
  }

  /**
   * Adjusts active traffic density live without resetting the road or disturbing nearby vehicles.
   */
  public setDensity(nextDensity: TrafficDensity, currentPlayerDist = 0): void {
    if (this.density === nextDensity) return;
    this.density = nextDensity;
    const cfg = TRAFFIC_DENSITY_CONFIG[nextDensity];

    if (cfg.target === 0) {
      this.vehicles = [];
      return;
    }

    // If trimming down, remove vehicles furthest from the player first
    if (this.vehicles.length > cfg.max) {
      this.vehicles.sort(
        (a, b) =>
          Math.abs(a.dist - currentPlayerDist) - Math.abs(b.dist - currentPlayerDist),
      );
      this.vehicles.length = cfg.target;
    } else if (this.vehicles.length < cfg.min) {
      this.topUpTraffic(currentPlayerDist, cfg.target);
    }
  }

  /**
   * Deterministic fixed-step update. Supports direct 120 Hz calls (dt = 1/120) or larger frame dt
   * by subdividing cleanly into deterministic fixed increments.
   */
  public step(dt: number, player?: TrafficPlayerSnapshot): void {
    if (dt <= 0) return;
    if (this.density === 'off') return;

    let remaining = Math.min(dt, 0.1);
    while (remaining > 1e-6) {
      const subDt = remaining > FIXED_DT * 1.25 ? FIXED_DT : remaining;
      this.stepFixed(subDt, player);
      remaining -= subDt;
    }
  }

  /** Spawns a deterministic, well-spaced vehicle for testing or targeted scenarios */
  public spawnVehicleAt(
    type: TrafficVehicleType,
    dist: number,
    direction: 1 | -1,
    initialSpeedMs?: number,
  ): TrafficVehicleState {
    const spec = TRAFFIC_VEHICLE_SPECS[type];
    const clampedDist = clamp(dist, SPAWN_END_MARGIN_M, this.totalLength - SPAWN_END_MARGIN_M);
    const pt = interpolateRoadAtDist(
      this.samples,
      this.totalLength,
      this.sampleStepM,
      clampedDist,
      this.scratchPoint,
    );

    const laneBiasM = (this.rng() - 0.5) * 0.2;
    const speedFactor = 0.93 + this.rng() * 0.14;
    const paintHex = spec.paintPalette[Math.floor(this.rng() * spec.paintPalette.length)];
    const targetLat = this.computeLaneLateral(pt.halfWidth, spec.widthM, direction, laneBiasM);

    const v: TrafficVehicleState = {
      id: this.nextVehicleId++,
      type,
      spec,
      paintHex,
      direction,
      dist: clampedDist,
      lateral: targetLat,
      targetLateral: targetLat,
      laneBiasM,
      speedFactor,
      speedMs: 0,
      desiredSpeedMs: 0,
      accelMs2: 0,
      braking: false,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
      steerAngleRad: 0,
      wheelSpinRad: 0,
      encounterState: 'SAFE_PASSING',
      sampleIndex: pt.sampleIndex,
      roadHalfWidth: pt.halfWidth,
    };

    const planned = this.computePlannedSpeedMs(v);
    v.desiredSpeedMs = planned;
    v.speedMs = initialSpeedMs !== undefined ? clamp(initialSpeedMs, 0, spec.maxSpeedKmh / 3.6) : planned;
    this.syncVehicleWorldPose(v, pt);
    this.vehicles.push(v);
    return v;
  }

  private stepFixed(dt: number, player?: TrafficPlayerSnapshot): void {
    this.simTimeSec += dt;
    const playerDist = player ? player.distAlongRoad : this.totalLength * 0.5;

    // 1. Maintain active vehicle population & recycle vehicles leaving road ends or active window
    this.maintainTrafficPool(playerDist);

    // 2. Plan target speeds & IDM safe following accelerations for all active vehicles
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const pt = interpolateRoadAtDist(
        this.samples,
        this.totalLength,
        this.sampleStepM,
        v.dist,
        this.scratchPoint,
      );

      v.roadHalfWidth = pt.halfWidth;
      v.sampleIndex = pt.sampleIndex;

      // Lane center strictly bounded within physical road width and vehicle dimensions
      v.targetLateral = this.computeLaneLateral(pt.halfWidth, v.spec.widthM, v.direction, v.laneBiasM);

      // Speed planner: curvature, grade, surface grip, narrow road, tunnel/bridge awareness
      v.desiredSpeedMs = this.computePlannedSpeedMs(v);

      // Safe following distance (Modified IDM) against closest same-direction vehicle ahead
      const grip = getRoadSurfaceGrip(pt.surface);
      const accel = this.computeFollowingAcceleration(v, pt.grade, grip, player);
      v.accelMs2 = accel;
      v.braking = accel < -0.65 || (v.speedMs < 0.45 && accel <= 0.15);
    }

    // 3. Integrate 1D road-space kinematics, damped lateral tracking, and grounded 3D pose
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const maxSpdMs = v.spec.maxSpeedKmh / 3.6;
      v.speedMs = clamp(v.speedMs + v.accelMs2 * dt, 0, maxSpdMs);
      v.dist += v.direction * v.speedMs * dt;
      v.wheelSpinRad += (v.speedMs / v.spec.wheelRadiusM) * dt;

      const pt = interpolateRoadAtDist(
        this.samples,
        this.totalLength,
        this.sampleStepM,
        v.dist,
        this.scratchPoint,
      );

      // Smoothly damp lateral position toward lane target and hard-clamp inside physical road edges
      const latBlend = 1 - Math.exp(-4.2 * dt);
      v.lateral += (v.targetLateral - v.lateral) * latBlend;
      const maxSafeLat = Math.max(0.4, pt.halfWidth - v.spec.widthM * 0.5 - EDGE_SAFETY_MARGIN_M);
      v.lateral = clamp(v.lateral, -maxSafeLat, maxSafeLat);

      this.syncVehicleWorldPose(v, pt);
    }
  }

  /**
   * Computes a physically safe lane center offset for a vehicle of width `widthM`
   * on a road with half-width `halfWidth`, keeping clear of both centerline and road edge.
   */
  public computeLaneLateral(
    halfWidth: number,
    widthM: number,
    direction: 1 | -1,
    laneBiasM = 0,
  ): number {
    const halfVehW = widthM * 0.5;
    const minFromCenter = halfVehW + CENTERLINE_MARGIN_M;
    const maxFromCenter = Math.max(minFromCenter, halfWidth - halfVehW - EDGE_SAFETY_MARGIN_M);
    const idealCenter = halfWidth * 0.5;
    const clampedMag = clamp(idealCenter + laneBiasM, minFromCenter, maxFromCenter);
    // Double-check absolute outer edge safety even on tightest shelves
    const hardOuterMax = Math.max(0.4, halfWidth - halfVehW - EDGE_SAFETY_MARGIN_M);
    return direction * Math.min(clampedMag, hardOuterMax);
  }

  /**
   * Evaluates upcoming road curvature, grade, surface grip, narrow sections, and blind walls
   * up to MAX_LOOKAHEAD_M ahead, computing a physically achievable speed that brakes in time.
   */
  private computePlannedSpeedMs(v: TrafficVehicleState): number {
    const spec = v.spec;
    const baseCruiseMs = (spec.cruiseSpeedKmh / 3.6) * v.speedFactor;
    let limitMs = baseCruiseMs;

    const currentPt = interpolateRoadAtDist(
      this.samples,
      this.totalLength,
      this.sampleStepM,
      v.dist,
      this.scratchPoint,
    );
    const currentGrip = getRoadSurfaceGrip(currentPt.surface);
    // Plan entry braking conservatively at 68% of comfort decel so vehicles reach apex speed early & smoothly
    const planBrake = spec.comfortDecelMs2 * 0.68 * clamp(currentGrip + 0.1, 0.55, 1.0);

    // Evaluate current road point plus lookahead checkpoints along direction of travel
    const stepM = 5.0;
    const numSteps = Math.floor(MAX_LOOKAHEAD_M / stepM);
    const localPoint = this.scratchLookaheadPoint;

    for (let k = 0; k <= numSteps; k++) {
      const aheadM = k * stepM;
      const probeDist = v.dist + v.direction * aheadM;
      if (probeDist < 0 || probeDist > this.totalLength) break;

      const pt = interpolateRoadAtDist(
        this.samples,
        this.totalLength,
        this.sampleStepM,
        probeDist,
        localPoint,
      );

      const grip = getRoadSurfaceGrip(pt.surface);
      let pointLimitMs = baseCruiseMs;

      // 1. Surface speed reduction (wet, gravel, uneven)
      if (pt.surface === 'wet') {
        pointLimitMs = Math.min(pointLimitMs, baseCruiseMs * spec.wetSpeedFactor);
      } else if (pt.surface === 'gravel') {
        pointLimitMs = Math.min(pointLimitMs, baseCruiseMs * spec.gravelSpeedFactor);
      } else if (pt.surface === 'uneven') {
        pointLimitMs = Math.min(pointLimitMs, baseCruiseMs * 0.86);
      }

      // 2. Grade speed limit (authentic uphill heavy-vehicle slowdown + cautious steep descent)
      const dirGrade = pt.grade * v.direction;
      if (dirGrade > 0.015) {
        const gradeRatio = clamp(dirGrade / 0.1, 0, 1.6);
        const uphillFactor = clamp(1 - spec.uphillSpeedLossAt10Pct * gradeRatio, 0.36, 1.0);
        pointLimitMs = Math.min(pointLimitMs, baseCruiseMs * uphillFactor);
      } else if (dirGrade < -0.055) {
        const steepness = clamp((-dirGrade - 0.055) / 0.065, 0, 1);
        const capMs = (spec.steepDownhillCapKmh / 3.6) * (1.18 - 0.18 * steepness);
        pointLimitMs = Math.min(pointLimitMs, capMs);
      }

      // 3. Curvature speed limit (tight hairpins & sweeping curves)
      const absCurv = Math.abs(pt.curvature);
      if (absCurv > 0.0025) {
        const safeLatAccel = spec.maxLateralAccelMs2 * clamp(grip, 0.58, 1.0);
        let curvSpeedMs = Math.sqrt(safeLatAccel / absCurv);
        // Extra caution on blind rock-wall hairpins so drivers enter under full control
        if (absCurv > 0.032 && pt.rockWallSide !== 0) {
          curvSpeedMs *= 0.86;
        }
        pointLimitMs = Math.min(pointLimitMs, Math.max(4.4, curvSpeedMs));
      }

      // 4. Narrow mountain shelf & tunnel caution
      if (pt.halfWidth <= 4.1) {
        const narrowCapMs = spec.widthM > 2.2 ? 34 / 3.6 : 44 / 3.6;
        pointLimitMs = Math.min(pointLimitMs, narrowCapMs);
      } else if (pt.structure === 'tunnel') {
        pointLimitMs = Math.min(pointLimitMs, 50 / 3.6);
      }

      // 5. Kinematic braking envelope: v_now <= sqrt(v_ahead^2 + 2 * a_plan * aheadM)
      const entryLimitMs =
        aheadM <= 0.1
          ? pointLimitMs
          : Math.sqrt(pointLimitMs * pointLimitMs + 2 * planBrake * aheadM);

      if (entryLimitMs < limitMs) {
        limitMs = entryLimitMs;
      }
    }

    return clamp(limitMs, 3.8, spec.maxSpeedKmh / 3.6);
  }

  /**
   * Intelligent Driver Model (IDM) longitudinal acceleration with grade/grip scaling
   * and emergency stopping safeguard so AI never rear-ends slower or stopped vehicles.
   */
  private computeFollowingAcceleration(
    v: TrafficVehicleState,
    roadGrade: number,
    surfaceGrip: number,
    player?: TrafficPlayerSnapshot,
  ): number {
    const spec = v.spec;
    const vDes = Math.max(0.5, v.desiredSpeedMs);

    // Uphill grades physically trim available free-road acceleration (especially for heavy vehicles)
    const dirGrade = roadGrade * v.direction;
    const gradeAccelFactor = dirGrade > 0 ? clamp(1 - dirGrade * (spec.widthM > 2.2 ? 3.5 : 2.0), 0.35, 1) : 1;
    const aMax = spec.maxAccelMs2 * gradeAccelFactor;
    const bComf = spec.comfortDecelMs2 * clamp(surfaceGrip + 0.1, 0.55, 1.0);
    const bMax = spec.maxBrakeDecelMs2 * clamp(surfaceGrip, 0.52, 1.0);

    // Free-road acceleration term
    let idmAccel: number;
    if (v.speedMs <= vDes) {
      const ratio = v.speedMs / vDes;
      idmAccel = aMax * (1 - ratio * ratio * ratio * ratio);
    } else {
      // Firm, smooth service braking whenever speed exceeds planned road limit (hairpin, descent, surface)
      const over = v.speedMs - vDes;
      idmAccel = -clamp(0.65 + over * 2.4, 0.65, bComf * 1.45);
    }

    // Find nearest leader in the same travel lane (both other AI vehicles and player coach)
    let nearestGap = Infinity;
    let leadSpeed = 0;

    for (let j = 0; j < this.vehicles.length; j++) {
      const other = this.vehicles[j];
      if (other.id === v.id || other.direction !== v.direction) continue;
      const forwardDist = (other.dist - v.dist) * v.direction;
      if (forwardDist <= 0 || forwardDist > 130) continue;

      const netGap = forwardDist - (v.spec.lengthM * 0.5 + other.spec.lengthM * 0.5);
      if (netGap < nearestGap) {
        nearestGap = netGap;
        leadSpeed = other.speedMs;
      }
    }

    // Consider player coach as a same-lane leader when vehicle is ascending (+1) and player is on the lane
    if (player && v.direction === 1 && !player.inStopBay) {
      const sameLaneLateral = Math.abs(player.signedLateral - v.lateral) < (v.spec.widthM + player.widthM) * 0.55;
      if (sameLaneLateral) {
        const forwardDist = player.distAlongRoad - v.dist;
        if (forwardDist > 0 && forwardDist < 130) {
          const netGap = forwardDist - (v.spec.lengthM * 0.5 + player.lengthM * 0.5);
          if (netGap < nearestGap) {
            nearestGap = netGap;
            leadSpeed = Math.max(0, player.speedMs);
          }
        }
      }
    }

    if (nearestGap < 120) {
      // Increase desired gap on low-grip surfaces & downhill slopes
      const gripGapMult = 1 / clamp(surfaceGrip, 0.58, 1.0);
      const downhillGapMult = dirGrade < -0.05 ? 1.25 : 1.0;
      const s0 = spec.minFollowGapM * gripGapMult;
      const T = spec.timeHeadwaySec * gripGapMult * downhillGapMult;
      const dv = v.speedMs - leadSpeed;

      const sStar =
        s0 +
        Math.max(
          0,
          v.speedMs * T + (v.speedMs * dv) / (2 * Math.sqrt(Math.max(0.2, aMax * bComf))),
        );
      const safeGap = Math.max(0.25, nearestGap);
      const interaction = (sStar / safeGap) * (sStar / safeGap);
      const followAccel = aMax * (1 - Math.pow(v.speedMs / vDes, 4) - interaction);
      idmAccel = Math.min(idmAccel, followAccel);

      // Hard safety brake floor if closing fast inside minimum safety cushion
      if (nearestGap < s0 * 0.92 && v.speedMs > leadSpeed) {
        const requiredDecel = (v.speedMs * v.speedMs - leadSpeed * leadSpeed) / Math.max(0.8, 2 * (nearestGap - 1.2));
        idmAccel = Math.min(idmAccel, -Math.max(bComf, requiredDecel));
      }
      if (nearestGap < 2.2 && leadSpeed < 0.5) {
        idmAccel = -bMax;
      }
    }

    return clamp(idmAccel, -bMax, aMax);
  }

  private syncVehicleWorldPose(v: TrafficVehicleState, pt: InterpolatedRoadPoint): void {
    const fwdX = pt.tanX * v.direction;
    const fwdZ = pt.tanZ * v.direction;

    v.x = pt.x + pt.rightX * v.lateral;
    v.z = pt.z + pt.rightZ * v.lateral;
    v.y = computeBankedDeckY(pt.y, pt.bankAngle, pt.halfWidth, v.lateral);

    // Bus/vehicle local forward is -Z -> yaw = atan2(-fwdX, -fwdZ)
    v.yaw = Math.atan2(-fwdX, -fwdZ);
    v.pitch = Math.atan(pt.grade * v.direction);
    v.roll = pt.bankAngle * v.direction;

    // Approximate Ackermann front wheel steer angle from road curvature + lateral lane tracking
    const latError = v.targetLateral - v.lateral;
    const curveSteer = Math.atan(v.spec.wheelbaseM * (-pt.curvature * v.direction));
    const latSteer = clamp(-latError * v.direction * 0.16, -0.18, 0.18);
    v.steerAngleRad = clamp(curveSteer + latSteer, -0.52, 0.52);
  }

  private pickVehicleType(): TrafficVehicleType {
    const r = this.rng();
    let acc = 0;
    for (let i = 0; i < ORDERED_VEHICLE_TYPES.length; i++) {
      const t = ORDERED_VEHICLE_TYPES[i];
      acc += TRAFFIC_VEHICLE_SPECS[t].spawnWeight;
      if (r <= acc) return t;
    }
    return 'car';
  }

  private populateInitialTraffic(playerDist: number): void {
    const target = TRAFFIC_DENSITY_CONFIG[this.density].target;
    if (target <= 0) return;

    // Seed balanced mix of oncoming (-1) and same-direction (+1) vehicles across the route
    const usableStart = SPAWN_END_MARGIN_M;
    const usableEnd = this.totalLength - SPAWN_END_MARGIN_M;
    const usableSpan = usableEnd - usableStart;
    if (usableSpan < 100) return;

    const maxAttempts = target * 14;
    let attempts = 0;

    while (this.vehicles.length < target && attempts < maxAttempts) {
      attempts++;
      const direction: 1 | -1 = this.vehicles.length % 2 === 0 ? -1 : 1;
      // Spread initial traffic across the full route with mild jitter
      const slotFrac = (this.vehicles.length + 0.5) / target;
      const jitter = (this.rng() - 0.5) * (0.9 / target);
      const candidateDist = clamp(
        usableStart + (slotFrac + jitter) * usableSpan,
        usableStart,
        usableEnd,
      );

      if (!this.isSpawnSlotValid(candidateDist, direction, playerDist, true)) {
        // Fallback random probe across road
        const altDist = usableStart + this.rng() * usableSpan;
        if (!this.isSpawnSlotValid(altDist, direction, playerDist, true)) continue;
        this.spawnVehicleAt(this.pickVehicleType(), altDist, direction);
      } else {
        this.spawnVehicleAt(this.pickVehicleType(), candidateDist, direction);
      }
    }
  }

  private topUpTraffic(playerDist: number, targetCount: number): void {
    const usableStart = SPAWN_END_MARGIN_M;
    const usableEnd = this.totalLength - SPAWN_END_MARGIN_M;
    const maxAttempts = targetCount * 12;
    let attempts = 0;

    while (this.vehicles.length < targetCount && attempts < maxAttempts) {
      attempts++;
      const direction: 1 | -1 = this.rng() < 0.55 ? -1 : 1;
      const candidateDist = this.pickRecycleDist(direction, playerDist, usableStart, usableEnd);
      if (candidateDist === null) continue;
      if (!this.isSpawnSlotValid(candidateDist, direction, playerDist, false)) continue;
      this.spawnVehicleAt(this.pickVehicleType(), candidateDist, direction);
    }
  }

  private maintainTrafficPool(playerDist: number): void {
    const cfg = TRAFFIC_DENSITY_CONFIG[this.density];
    if (cfg.target <= 0) {
      if (this.vehicles.length > 0) this.vehicles = [];
      return;
    }

    const usableStart = SPAWN_END_MARGIN_M;
    const usableEnd = this.totalLength - SPAWN_END_MARGIN_M;

    // Recycle vehicles that reached road ends or drifted far outside active window
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      const outOfRoad =
        (v.direction === 1 && v.dist >= this.totalLength - 14) ||
        (v.direction === -1 && v.dist <= 14);
      const farBehind = v.dist < playerDist - ACTIVE_WINDOW_BEHIND_M && v.direction === -1;
      const farAhead = v.dist > playerDist + ACTIVE_WINDOW_AHEAD_M + 140;
      const veryFarBehind = v.dist < playerDist - (ACTIVE_WINDOW_BEHIND_M + 140);

      if (outOfRoad || farBehind || farAhead || veryFarBehind) {
        this.vehicles.splice(i, 1);
      }
    }

    // Refill up to density target
    if (this.vehicles.length < cfg.target) {
      const maxAttempts = 18;
      for (let a = 0; a < maxAttempts && this.vehicles.length < cfg.target; a++) {
        // Maintain roughly 55% oncoming, 45% same-direction traffic
        let oncomingCount = 0;
        for (let i = 0; i < this.vehicles.length; i++) {
          if (this.vehicles[i].direction === -1) oncomingCount++;
        }
        const direction: 1 | -1 =
          oncomingCount / Math.max(1, this.vehicles.length) < 0.54 ? -1 : 1;

        const candidateDist = this.pickRecycleDist(direction, playerDist, usableStart, usableEnd);
        if (candidateDist === null) continue;
        if (!this.isSpawnSlotValid(candidateDist, direction, playerDist, false)) continue;
        this.spawnVehicleAt(this.pickVehicleType(), candidateDist, direction);
      }
    }
  }

  private pickRecycleDist(
    direction: 1 | -1,
    playerDist: number,
    usableStart: number,
    usableEnd: number,
  ): number | null {
    // Prefer spawning oncoming traffic ahead of the player and same-direction traffic either ahead or slightly behind
    if (direction === -1) {
      const winLo = Math.max(usableStart, playerDist + 115);
      const winHi = Math.min(usableEnd, playerDist + ACTIVE_WINDOW_AHEAD_M);
      if (winHi - winLo > 25) {
        return winLo + this.rng() * (winHi - winLo);
      }
    } else {
      const spawnAhead = this.rng() < 0.65;
      if (spawnAhead) {
        const winLo = Math.max(usableStart, playerDist + 105);
        const winHi = Math.min(usableEnd, playerDist + ACTIVE_WINDOW_AHEAD_M * 0.85);
        if (winHi - winLo > 25) {
          return winLo + this.rng() * (winHi - winLo);
        }
      } else {
        const winLo = Math.max(usableStart, playerDist - ACTIVE_WINDOW_BEHIND_M * 0.9);
        const winHi = Math.min(usableEnd, playerDist - 85);
        if (winHi - winLo > 25) {
          return winLo + this.rng() * (winHi - winLo);
        }
      }
    }

    // Broad fallback anywhere along usable road away from player
    if (usableEnd - usableStart < 60) return null;
    return usableStart + this.rng() * (usableEnd - usableStart);
  }

  private isSpawnSlotValid(
    candidateDist: number,
    direction: 1 | -1,
    playerDist: number,
    initialPass: boolean,
  ): boolean {
    const playerMinGap = initialPass ? MIN_PLAYER_SPAWN_CLEARANCE_M : 92;
    if (Math.abs(candidateDist - playerDist) < playerMinGap) return false;

    const pt = interpolateRoadAtDist(
      this.samples,
      this.totalLength,
      this.sampleStepM,
      candidateDist,
      this.scratchPoint,
    );

    // Avoid spawning directly inside tight hairpin apexes or tunnels
    if (Math.abs(pt.curvature) > 0.032) return false;
    if (pt.structure === 'tunnel') return false;

    // Ensure safe headway from all existing same-lane vehicles
    for (let i = 0; i < this.vehicles.length; i++) {
      const other = this.vehicles[i];
      if (other.direction === direction) {
        if (Math.abs(other.dist - candidateDist) < MIN_SAME_LANE_SPAWN_GAP_M) {
          return false;
        }
      } else if (Math.abs(other.dist - candidateDist) < 16) {
        // Avoid spawning immediately side-by-side with an opposing vehicle on narrow stretches
        if (pt.halfWidth < 4.2) return false;
      }
    }

    return true;
  }
}
