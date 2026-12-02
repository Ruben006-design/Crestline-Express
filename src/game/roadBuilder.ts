import * as THREE from 'three';
import { COACH_DEFAULT_SPEC, type VehicleSpec } from './vehiclePhysics';

export type RoadSurfaceType = 'asphalt' | 'gravel' | 'wet' | 'uneven';
export type RoadStructureType = 'none' | 'bridge' | 'tunnel' | 'retaining-wall';
export type RoadSignType =
  | 'hairpin-right'
  | 'hairpin-left'
  | 'sharp-right'
  | 'sharp-left'
  | 'speed-25'
  | 'speed-35'
  | 'speed-50'
  | 'steep-down'
  | 'steep-up'
  | 'falling-rocks'
  | 'narrow-road'
  | 'slippery-road';

export type HazardKind =
  | 'gravel'
  | 'wet'
  | 'uneven'
  | 'debris'
  | 'rockfall'
  | 'fog-corner'
  | 'escape-ramp';

export interface RoadSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  t: number;
  dist: number;
  grade: number;
  curvature: number;
  halfWidth: number;
  bankAngle: number; // radians; positive lowers right edge, raises left edge
  surface: RoadSurfaceType;
  structure: RoadStructureType;
  /** Side of road with steep cliff drop (-1 left, +1 right, 0 natural) */
  cliffDropSide: -1 | 0 | 1;
  /** Depth of engineered cliff drop in meters */
  cliffDropDepth: number;
  /** Side of road with steep mountain rock wall (-1 left, +1 right, 0 natural) */
  rockWallSide: -1 | 0 | 1;
  /** Height of inner rock wall in meters (creates blind corners) */
  rockWallHeight: number;
  /** Whether an emergency gravel escape ramp branches off the right side here */
  escapeRamp: boolean;
}

export interface RoadSignPlacement {
  type: RoadSignType;
  sampleIndex: number;
  side: -1 | 1; // +1 right shoulder (default), -1 left shoulder
  lateralOffset: number;
}

export interface RoadHazardZone {
  id: string;
  kind: HazardKind;
  startDist: number;
  endDist: number;
  centerSampleIndex: number;
  /** Lateral lane offset for small rock debris (-1..+1 fraction of halfWidth) */
  lateralFraction?: number;
}

export interface BuiltRoadData {
  samples: RoadSample[];
  totalLength: number;
  signs: RoadSignPlacement[];
  hazards: RoadHazardZone[];
}

export type RoadSegmentSpec =
  | {
      type: 'straight';
      length: number;
      grade: number; // e.g. 0.08 = +8% uphill, -0.10 = -10% downhill
      halfWidth?: number;
      surface?: RoadSurfaceType;
      structure?: RoadStructureType;
      cliffDropSide?: -1 | 0 | 1;
      cliffDropDepth?: number;
      rockWallSide?: -1 | 0 | 1;
      rockWallHeight?: number;
      hazard?: HazardKind;
      escapeRamp?: boolean;
    }
  | {
      type: 'curve';
      /** Turn radius in meters (minimum ~14.5m for coach) */
      radius: number;
      /** Signed angle in degrees: positive = RIGHT turn, negative = LEFT turn */
      angleDeg: number;
      grade: number;
      halfWidth?: number;
      surface?: RoadSurfaceType;
      structure?: RoadStructureType;
      cliffDropSide?: -1 | 0 | 1;
      cliffDropDepth?: number;
      rockWallSide?: -1 | 0 | 1;
      rockWallHeight?: number;
      hazard?: HazardKind;
    }
  | {
      /**
       * Signature deceptive mountain road pattern:
       * Long sweeping lead-in curve in one direction that suddenly transitions
       * into a tight opposite-direction U-shaped hairpin.
       */
      type: 'deceptive-hairpin';
      /** Direction of the long lead-in sweep; the U-hairpin turns the OPPOSITE way */
      leadDirection: 'left' | 'right';
      leadRadius?: number;
      leadAngleDeg?: number;
      transitionLength?: number;
      hairpinRadius?: number;
      hairpinAngleDeg?: number;
      exitLength?: number;
      grade: number;
      halfWidth?: number;
      surface?: RoadSurfaceType;
      blind?: boolean;
      cliffDropDepth?: number;
      hazard?: HazardKind;
    }
  | {
      type: 's-bend';
      firstDirection: 'left' | 'right';
      radius1?: number;
      angle1Deg?: number;
      radius2?: number;
      angle2Deg?: number;
      midStraight?: number;
      grade: number;
      halfWidth?: number;
      surface?: RoadSurfaceType;
      cliffDropSide?: -1 | 0 | 1;
      hazard?: HazardKind;
    }
  | {
      /** Consecutive climbing or descending mountain switchbacks (3+ U-hairpins) */
      type: 'switchback-stack';
      count: number;
      firstDirection: 'left' | 'right';
      hairpinRadius?: number;
      straightLength?: number;
      grade: number;
      halfWidth?: number;
      surface?: RoadSurfaceType;
      blind?: boolean;
      cliffDropDepth?: number;
      hazard?: HazardKind;
    };

interface PrimitiveSegment {
  length: number;
  /** Signed curvature kappa = 1/R (rad/m). Positive = RIGHT turn, Negative = LEFT turn */
  targetCurvature: number;
  targetGrade: number;
  targetHalfWidth: number;
  surface: RoadSurfaceType;
  structure: RoadStructureType;
  cliffDropSide: -1 | 0 | 1;
  cliffDropDepth: number;
  rockWallSide: -1 | 0 | 1;
  rockWallHeight: number;
  hazard?: HazardKind;
  escapeRamp: boolean;
  isHairpinApex: boolean;
}

const DEFAULT_HALF_WIDTH = 4.65;
const SAMPLE_STEP_M = 2.5;
const UP = new THREE.Vector3(0, 1, 0);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function expandSegments(specs: RoadSegmentSpec[]): PrimitiveSegment[] {
  const out: PrimitiveSegment[] = [];

  for (const seg of specs) {
    if (seg.type === 'straight') {
      out.push({
        length: Math.max(8, seg.length),
        targetCurvature: 0,
        targetGrade: clamp(seg.grade, -0.155, 0.155),
        targetHalfWidth: seg.halfWidth ?? DEFAULT_HALF_WIDTH,
        surface: seg.surface ?? 'asphalt',
        structure: seg.structure ?? 'none',
        cliffDropSide: seg.cliffDropSide ?? 0,
        cliffDropDepth: seg.cliffDropDepth ?? 0,
        rockWallSide: seg.rockWallSide ?? 0,
        rockWallHeight: seg.rockWallHeight ?? 0,
        hazard: seg.hazard,
        escapeRamp: Boolean(seg.escapeRamp),
        isHairpinApex: false,
      });
    } else if (seg.type === 'curve') {
      const radius = Math.max(14.5, seg.radius);
      const angleRad = THREE.MathUtils.degToRad(seg.angleDeg);
      const sign = angleRad >= 0 ? 1 : -1;
      const arcLen = Math.max(10, Math.abs(angleRad) * radius);
      const isHairpin = Math.abs(seg.angleDeg) >= 135 && radius <= 22;
      const baseHalf = seg.halfWidth ?? DEFAULT_HALF_WIDTH;
      // Widen tight hairpins automatically so coach rear-wheel cut-in has realistic clearance
      const widenedHalf = isHairpin ? Math.max(baseHalf, 5.85) : baseHalf;

      out.push({
        length: arcLen,
        targetCurvature: sign / radius,
        targetGrade: clamp(seg.grade, -0.155, 0.155),
        targetHalfWidth: widenedHalf,
        surface: seg.surface ?? 'asphalt',
        structure: seg.structure ?? 'none',
        cliffDropSide: seg.cliffDropSide ?? (isHairpin ? (-sign as -1 | 1) : 0),
        cliffDropDepth: seg.cliffDropDepth ?? (isHairpin ? 24 : 0),
        rockWallSide: seg.rockWallSide ?? (isHairpin ? (sign as -1 | 1) : 0),
        rockWallHeight: seg.rockWallHeight ?? (isHairpin ? 16 : 0),
        hazard: seg.hazard,
        escapeRamp: false,
        isHairpinApex: isHairpin,
      });
    } else if (seg.type === 'deceptive-hairpin') {
      // Lead-in sweeping curve (e.g. long gentle left) -> brief inflection -> sudden tight opposite U-hairpin!
      const leadSign = seg.leadDirection === 'right' ? 1 : -1;
      const hairpinSign = -leadSign as -1 | 1;
      const leadRadius = Math.max(36, seg.leadRadius ?? 54);
      const leadAngleDeg = seg.leadAngleDeg ?? 78;
      const transLen = Math.max(14, seg.transitionLength ?? 20);
      const hpRadius = Math.max(15.0, seg.hairpinRadius ?? 17.5);
      const hpAngleDeg = seg.hairpinAngleDeg ?? 172;
      const exitLen = Math.max(24, seg.exitLength ?? 36);
      const baseHalf = seg.halfWidth ?? DEFAULT_HALF_WIDTH;
      const clampedGrade = clamp(seg.grade, -0.145, 0.145);

      // 1) Long sweeping lead-in curve (lulls driver into expecting continuation)
      out.push({
        length: THREE.MathUtils.degToRad(leadAngleDeg) * leadRadius,
        targetCurvature: leadSign / leadRadius,
        targetGrade: clampedGrade * 0.85,
        targetHalfWidth: baseHalf,
        surface: seg.surface ?? 'asphalt',
        structure: 'none',
        cliffDropSide: -leadSign as -1 | 1,
        cliffDropDepth: 14,
        rockWallSide: leadSign as -1 | 1,
        rockWallHeight: seg.blind ? 18 : 10,
        escapeRamp: false,
        isHairpinApex: false,
      });

      // 2) Short braking/inflection transition straight
      out.push({
        length: transLen,
        targetCurvature: 0,
        targetGrade: clampedGrade * 0.75,
        targetHalfWidth: Math.max(baseHalf, 5.1),
        surface: seg.surface ?? 'asphalt',
        structure: 'none',
        cliffDropSide: -hairpinSign as -1 | 1,
        cliffDropDepth: seg.cliffDropDepth ?? 22,
        rockWallSide: hairpinSign as -1 | 1,
        rockWallHeight: seg.blind ? 24 : 15,
        escapeRamp: false,
        isHairpinApex: false,
      });

      // 3) Tight opposite-direction U-shaped hairpin with realistic turning apron
      out.push({
        length: THREE.MathUtils.degToRad(hpAngleDeg) * hpRadius,
        targetCurvature: hairpinSign / hpRadius,
        // Slightly flatten inner apex grade like real alpine hairpins so heavy coaches don't stall
        targetGrade: clampedGrade * 0.72,
        targetHalfWidth: Math.max(baseHalf + 1.15, 5.95),
        surface: seg.surface ?? 'asphalt',
        structure: 'retaining-wall',
        cliffDropSide: -hairpinSign as -1 | 1,
        cliffDropDepth: seg.cliffDropDepth ?? 28,
        rockWallSide: hairpinSign as -1 | 1,
        rockWallHeight: seg.blind ? 28 : 18,
        hazard: seg.hazard,
        escapeRamp: false,
        isHairpinApex: true,
      });

      // 4) Exit recovery straightaway
      out.push({
        length: exitLen,
        targetCurvature: 0,
        targetGrade: clampedGrade,
        targetHalfWidth: baseHalf,
        surface: seg.surface ?? 'asphalt',
        structure: 'none',
        cliffDropSide: -hairpinSign as -1 | 1,
        cliffDropDepth: 18,
        rockWallSide: hairpinSign as -1 | 1,
        rockWallHeight: 12,
        escapeRamp: false,
        isHairpinApex: false,
      });
    } else if (seg.type === 's-bend') {
      const s1 = seg.firstDirection === 'right' ? 1 : -1;
      const s2 = -s1 as -1 | 1;
      const r1 = Math.max(20, seg.radius1 ?? 28);
      const r2 = Math.max(20, seg.radius2 ?? 26);
      const a1 = seg.angle1Deg ?? 68;
      const a2 = seg.angle2Deg ?? 72;
      const mid = Math.max(12, seg.midStraight ?? 18);
      const baseHalf = seg.halfWidth ?? DEFAULT_HALF_WIDTH;
      const clampedGrade = clamp(seg.grade, -0.145, 0.145);

      out.push({
        length: THREE.MathUtils.degToRad(a1) * r1,
        targetCurvature: s1 / r1,
        targetGrade: clampedGrade,
        targetHalfWidth: baseHalf,
        surface: seg.surface ?? 'asphalt',
        structure: 'none',
        cliffDropSide: seg.cliffDropSide ?? (-s1 as -1 | 1),
        cliffDropDepth: 16,
        rockWallSide: s1 as -1 | 1,
        rockWallHeight: 12,
        hazard: seg.hazard,
        escapeRamp: false,
        isHairpinApex: false,
      });
      out.push({
        length: mid,
        targetCurvature: 0,
        targetGrade: clampedGrade,
        targetHalfWidth: baseHalf,
        surface: seg.surface ?? 'asphalt',
        structure: 'none',
        cliffDropSide: seg.cliffDropSide ?? 0,
        cliffDropDepth: 12,
        rockWallSide: 0,
        rockWallHeight: 0,
        escapeRamp: false,
        isHairpinApex: false,
      });
      out.push({
        length: THREE.MathUtils.degToRad(a2) * r2,
        targetCurvature: s2 / r2,
        targetGrade: clampedGrade,
        targetHalfWidth: baseHalf,
        surface: seg.surface ?? 'asphalt',
        structure: 'none',
        cliffDropSide: seg.cliffDropSide ?? (-s2 as -1 | 1),
        cliffDropDepth: 16,
        rockWallSide: s2 as -1 | 1,
        rockWallHeight: 12,
        escapeRamp: false,
        isHairpinApex: false,
      });
    } else if (seg.type === 'switchback-stack') {
      const count = Math.max(2, seg.count);
      const hpRadius = Math.max(15.5, seg.hairpinRadius ?? 18.0);
      const legLen = Math.max(48, seg.straightLength ?? 64);
      const baseHalf = seg.halfWidth ?? DEFAULT_HALF_WIDTH;
      const clampedGrade = clamp(seg.grade, -0.145, 0.145);
      let dir: -1 | 1 = seg.firstDirection === 'right' ? 1 : -1;

      for (let i = 0; i < count; i++) {
        // Leg connecting switchbacks
        out.push({
          length: legLen,
          targetCurvature: 0,
          targetGrade: clampedGrade,
          targetHalfWidth: baseHalf,
          surface: seg.surface ?? 'asphalt',
          structure: i % 2 === 1 ? 'retaining-wall' : 'none',
          cliffDropSide: -dir as -1 | 1,
          cliffDropDepth: seg.cliffDropDepth ?? 26,
          rockWallSide: dir as -1 | 1,
          rockWallHeight: seg.blind ? 24 : 15,
          hazard: i === 1 ? seg.hazard : undefined,
          escapeRamp: false,
          isHairpinApex: false,
        });

        // Tight 172° U-shaped hairpin turn with widened turning apron
        out.push({
          length: THREE.MathUtils.degToRad(172) * hpRadius,
          targetCurvature: dir / hpRadius,
          targetGrade: clampedGrade * 0.68,
          targetHalfWidth: Math.max(baseHalf + 1.25, 6.0),
          surface: seg.surface ?? 'asphalt',
          structure: 'retaining-wall',
          cliffDropSide: -dir as -1 | 1,
          cliffDropDepth: (seg.cliffDropDepth ?? 26) + 6,
          rockWallSide: dir as -1 | 1,
          rockWallHeight: seg.blind ? 28 : 18,
          hazard: seg.blind && i === count - 1 ? 'fog-corner' : undefined,
          escapeRamp: false,
          isHairpinApex: true,
        });

        dir = (-dir) as -1 | 1;
      }

      // Final exit leg out of the switchback stack
      out.push({
        length: Math.max(44, legLen * 0.8),
        targetCurvature: 0,
        targetGrade: clampedGrade * 0.85,
        targetHalfWidth: baseHalf,
        surface: seg.surface ?? 'asphalt',
        structure: 'none',
        cliffDropSide: -dir as -1 | 1,
        cliffDropDepth: 18,
        rockWallSide: dir as -1 | 1,
        rockWallHeight: 12,
        escapeRamp: false,
        isHairpinApex: false,
      });
    }
  }

  return out;
}

/**
 * Generates a physically continuous, clothoid-smoothed 3D mountain highway from parametric segments,
 * complete with variable width, banking/camber, rock walls, cliff drops, hazards, and traffic signage.
 */
export function buildParametricRoad(
  segments: RoadSegmentSpec[],
  startY = 8,
  startHeadingRad = 0, // 0 = along -Z
): BuiltRoadData {
  const primitives = expandSegments(segments);

  // Build dense raw profile arrays first so we can apply clothoid-like smoothing across transitions
  interface RawStep {
    curv: number;
    grade: number;
    halfWidth: number;
    surface: RoadSurfaceType;
    structure: RoadStructureType;
    cliffDropSide: -1 | 0 | 1;
    cliffDropDepth: number;
    rockWallSide: -1 | 0 | 1;
    rockWallHeight: number;
    hazard?: HazardKind;
    escapeRamp: boolean;
    isHairpinApex: boolean;
  }

  const rawSteps: RawStep[] = [];
  for (const p of primitives) {
    const steps = Math.max(2, Math.round(p.length / SAMPLE_STEP_M));
    for (let k = 0; k < steps; k++) {
      rawSteps.push({
        curv: p.targetCurvature,
        grade: p.targetGrade,
        halfWidth: p.targetHalfWidth,
        surface: p.surface,
        structure: p.structure,
        cliffDropSide: p.cliffDropSide,
        cliffDropDepth: p.cliffDropDepth,
        rockWallSide: p.rockWallSide,
        rockWallHeight: p.rockWallHeight,
        hazard: p.hazard,
        escapeRamp: p.escapeRamp,
        isHairpinApex: p.isHairpinApex,
      });
    }
  }

  const n = rawSteps.length;
  // Smooth curvature, grade, and halfWidth with symmetric moving-average clothoid window
  const smoothCurv = new Float64Array(n);
  const smoothGrade = new Float64Array(n);
  const smoothHalfW = new Float64Array(n);

  const smoothPass = (src: Float64Array, dst: Float64Array, halfWin: number) => {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let wSum = 0;
      const j0 = Math.max(0, i - halfWin);
      const j1 = Math.min(n - 1, i + halfWin);
      for (let j = j0; j <= j1; j++) {
        const w = halfWin + 1 - Math.abs(j - i);
        sum += src[j] * w;
        wSum += w;
      }
      dst[i] = sum / wSum;
    }
  };

  const tmpCurv = new Float64Array(n);
  const tmpGrade = new Float64Array(n);
  const tmpHalfW = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    tmpCurv[i] = rawSteps[i].curv;
    tmpGrade[i] = rawSteps[i].grade;
    tmpHalfW[i] = rawSteps[i].halfWidth;
  }

  // Clothoid curvature transition (~10m entry/exit ramp), smooth vertical crest/sag curves (~20m)
  smoothPass(tmpCurv, smoothCurv, 3);
  smoothPass(tmpGrade, smoothGrade, 7);
  smoothPass(tmpHalfW, smoothHalfW, 5);

  // Integrate heading, x, y, z along the road arc length
  const samples: RoadSample[] = [];
  let x = 0;
  let y = startY;
  let z = 0;
  let heading = startHeadingRad; // 0 = -Z, +heading turns RIGHT (+X)
  let dist = 0;

  for (let i = 0; i < n; i++) {
    const curv = smoothCurv[i];
    const grade = clamp(smoothGrade[i], -0.158, 0.158);
    const halfWidth = clamp(smoothHalfW[i], 3.7, 6.4);

    // Forward tangent in world space: (+sin(heading), grade, -cos(heading))
    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);
    const tangent = new THREE.Vector3(sinH, grade, -cosH).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, UP).normalize();

    // Realistic inward road banking (superelevation) up to ~5.2 deg on tight curves
    // Positive curvature = RIGHT turn -> lower right edge, raise left edge => positive bankAngle
    const bankAngle = clamp(curv * 1.45, -0.09, 0.09);

    const raw = rawSteps[i];
    samples.push({
      pos: new THREE.Vector3(x, y, z),
      tangent,
      right,
      t: i / Math.max(1, n - 1),
      dist,
      grade,
      curvature: curv,
      halfWidth,
      bankAngle,
      surface: raw.surface,
      structure: raw.structure,
      cliffDropSide: raw.cliffDropSide,
      cliffDropDepth: raw.cliffDropDepth,
      rockWallSide: raw.rockWallSide,
      rockWallHeight: raw.rockWallHeight,
      escapeRamp: raw.escapeRamp,
    });

    // Advance by SAMPLE_STEP_M along horizontal projection
    const horizStep = SAMPLE_STEP_M / Math.hypot(1, grade);
    x += sinH * horizStep;
    z -= cosH * horizStep;
    y += grade * horizStep;
    heading += curv * horizStep;
    dist += SAMPLE_STEP_M;
  }

  const totalLength = samples.length > 0 ? samples[samples.length - 1].dist : 0;

  // Build contiguous Hazard Zones from tagged segments
  const hazards: RoadHazardZone[] = [];
  let activeHazard: HazardKind | null = null;
  let hazardStartIdx = 0;

  const flushHazard = (endIdx: number) => {
    if (!activeHazard) return;
    const centerIdx = Math.floor((hazardStartIdx + endIdx) * 0.5);
    hazards.push({
      id: `hz-${hazards.length}-${activeHazard}`,
      kind: activeHazard,
      startDist: samples[hazardStartIdx].dist,
      endDist: samples[endIdx].dist,
      centerSampleIndex: centerIdx,
      lateralFraction: activeHazard === 'debris' ? ((hazards.length % 2 === 0 ? 0.36 : -0.34)) : undefined,
    });
    activeHazard = null;
  };

  for (let i = 0; i < n; i++) {
    const h = rawSteps[i].hazard ?? (rawSteps[i].escapeRamp ? 'escape-ramp' : null);
    if (h !== activeHazard) {
      flushHazard(Math.max(0, i - 1));
      if (h) {
        activeHazard = h;
        hazardStartIdx = i;
      }
    }
  }
  flushHazard(n - 1);

  // Auto-generate Reaction-Timed Road Signage (placed 28–45m BEFORE curves, hairpins, steep grades & hazards)
  const signs: RoadSignPlacement[] = [];
  let lastCurveSignDist = -999;
  let lastGradeSignDist = -999;
  let lastNarrowSignDist = -999;

  for (let i = 16; i < n - 12; i++) {
    const s = samples[i];
    const absCurv = Math.abs(s.curvature);

    // 1) Hairpin & Sharp Curve advance warning signs (placed ~38m early)
    if (absCurv > 0.036 && s.dist - lastCurveSignDist > 68) {
      const warnIdx = Math.max(4, i - 15); // 37.5m early reaction buffer
      const isRight = s.curvature > 0;
      signs.push({
        type: isRight ? 'hairpin-right' : 'hairpin-left',
        sampleIndex: warnIdx,
        side: 1,
        lateralOffset: samples[warnIdx].halfWidth + 1.25,
      });
      // Pair tight hairpin with 25 km/h advisory speed plate 15m further ahead
      const speedIdx = Math.max(4, i - 9);
      signs.push({
        type: 'speed-25',
        sampleIndex: speedIdx,
        side: 1,
        lateralOffset: samples[speedIdx].halfWidth + 1.25,
      });
      lastCurveSignDist = s.dist;
    } else if (absCurv > 0.022 && absCurv <= 0.036 && s.dist - lastCurveSignDist > 75) {
      const warnIdx = Math.max(4, i - 13);
      const isRight = s.curvature > 0;
      signs.push({
        type: isRight ? 'sharp-right' : 'sharp-left',
        sampleIndex: warnIdx,
        side: 1,
        lateralOffset: samples[warnIdx].halfWidth + 1.2,
      });
      lastCurveSignDist = s.dist;
    }

    // 2) Steep Grade warning signs
    if (Math.abs(s.grade) >= 0.1 && s.dist - lastGradeSignDist > 150) {
      const warnIdx = Math.max(4, i - 12);
      signs.push({
        type: s.grade < 0 ? 'steep-down' : 'steep-up',
        sampleIndex: warnIdx,
        side: 1,
        lateralOffset: samples[warnIdx].halfWidth + 1.2,
      });
      lastGradeSignDist = s.dist;
    }

    // 3) Narrow Mountain Road signs
    if (s.halfWidth <= 4.05 && s.dist - lastNarrowSignDist > 140) {
      const warnIdx = Math.max(4, i - 11);
      signs.push({
        type: 'narrow-road',
        sampleIndex: warnIdx,
        side: 1,
        lateralOffset: samples[warnIdx].halfWidth + 1.2,
      });
      lastNarrowSignDist = s.dist;
    }
  }

  // 4) Hazard-specific signs (Falling Rocks, Slippery Road, Speed 35)
  for (const hz of hazards) {
    const startIdx = Math.max(4, Math.floor(hz.startDist / SAMPLE_STEP_M) - 12);
    if (hz.kind === 'rockfall' || hz.kind === 'debris') {
      signs.push({
        type: 'falling-rocks',
        sampleIndex: startIdx,
        side: 1,
        lateralOffset: samples[startIdx].halfWidth + 1.25,
      });
    } else if (hz.kind === 'wet' || hz.kind === 'gravel') {
      signs.push({
        type: 'slippery-road',
        sampleIndex: startIdx,
        side: 1,
        lateralOffset: samples[startIdx].halfWidth + 1.25,
      });
    }
  }

  return {
    samples,
    totalLength,
    signs,
    hazards,
  };
}

export interface RoadValidationReport {
  valid: boolean;
  errors: string[];
  sampleCount: number;
  totalLengthM: number;
  minRoadWidthM: number;
  maxCurvature: number;
  minTurnRadiusM: number;
  maxGradePercent: number;
  minNonAdjacentSeparationM: number;
  hairpinCount: number;
  signCount: number;
  hazardCount: number;
}

/**
 * Automated mathematical geometry & coach-clearance validator for generated mountain roads.
 */
export function validateRoadGeometry(
  road: BuiltRoadData,
  spec: VehicleSpec = COACH_DEFAULT_SPEC,
): RoadValidationReport {
  const errors: string[] = [];
  const { samples, signs, hazards, totalLength } = road;

  let minWidth = Infinity;
  let maxCurv = 0;
  let maxGrade = 0;
  let minNonAdjSep = Infinity;
  let hairpinCount = 0;
  let inHairpin = false;

  // Minimum physical rear-axle turn radius at low-speed steering lock (0.58 rad)
  const coachMinTurnRadius = spec.wheelbaseM / Math.tan(0.58);

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const fullW = s.halfWidth * 2;
    if (fullW < minWidth) minWidth = fullW;
    const absC = Math.abs(s.curvature);
    if (absC > maxCurv) maxCurv = absC;
    const absG = Math.abs(s.grade);
    if (absG > maxGrade) maxGrade = absG;

    if (absC > 0.036 && !inHairpin) {
      inHairpin = true;
      hairpinCount++;
    } else if (absC < 0.015) {
      inHairpin = false;
    }

    // Check continuity with previous sample
    if (i > 0) {
      const prev = samples[i - 1];
      const stepDist = prev.pos.distanceTo(s.pos);
      if (stepDist > 4.2 || stepDist < 0.8) {
        errors.push(`Discontinuous step distance ${stepDist.toFixed(2)}m at sample ${i}`);
      }
      const dy = Math.abs(s.pos.y - prev.pos.y);
      if (dy > 0.65) {
        errors.push(`Sudden elevation jump ${dy.toFixed(2)}m at sample ${i}`);
      }
    }

    // Check swept-path coach clearance around tight curves
    if (absC > 0.035) {
      const rCenter = 1 / absC;
      // Outer corner swept radius if coach rear axle tracks centerline
      const rOuter = Math.hypot(rCenter + 1.26, spec.wheelbaseM + 1.78);
      const rInner = rCenter - 1.26;
      const requiredSweptWidth = rOuter - rInner;
      if (fullW < requiredSweptWidth + 2.2) {
        errors.push(
          `Hairpin at sample ${i} too narrow (${fullW.toFixed(1)}m) for coach swept path (${requiredSweptWidth.toFixed(1)}m)`,
        );
      }
    }
  }

  // Check self-intersection / overlapping switchback clearance (skip adjacent samples within 24 steps = 60m)
  for (let i = 0; i < samples.length; i += 2) {
    const a = samples[i].pos;
    for (let j = i + 26; j < samples.length; j += 2) {
      const b = samples[j].pos;
      const horizDist = Math.hypot(a.x - b.x, a.z - b.z);
      if (horizDist < minNonAdjSep) {
        minNonAdjSep = horizDist;
      }
      if (horizDist < 17.0) {
        errors.push(
          `Road overlap / self-intersection risk: samples ${i} and ${j} only ${horizDist.toFixed(1)}m apart`,
        );
      }
    }
  }

  const minTurnRadiusM = maxCurv > 1e-5 ? 1 / maxCurv : Infinity;

  if (minWidth < 7.2) {
    errors.push(`Minimum road width ${minWidth.toFixed(2)}m is below 7.2m safety floor`);
  }
  if (minTurnRadiusM < coachMinTurnRadius * 1.45) {
    errors.push(
      `Minimum turn radius ${minTurnRadiusM.toFixed(1)}m is too tight for coach min radius ${coachMinTurnRadius.toFixed(1)}m`,
    );
  }
  if (maxGrade > 0.165) {
    errors.push(`Maximum grade ${(maxGrade * 100).toFixed(1)}% exceeds 16.5% coach limit`);
  }

  // Validate sign placement indices
  for (const sign of signs) {
    if (sign.sampleIndex < 0 || sign.sampleIndex >= samples.length) {
      errors.push(`Sign ${sign.type} has out-of-range sampleIndex ${sign.sampleIndex}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    sampleCount: samples.length,
    totalLengthM: Math.round(totalLength),
    minRoadWidthM: Number(minWidth.toFixed(2)),
    maxCurvature: Number(maxCurv.toFixed(4)),
    minTurnRadiusM: Number((minTurnRadiusM === Infinity ? 999 : minTurnRadiusM).toFixed(1)),
    maxGradePercent: Number((maxGrade * 100).toFixed(1)),
    minNonAdjacentSeparationM: Number(
      (minNonAdjSep === Infinity ? 999 : minNonAdjSep).toFixed(1),
    ),
    hairpinCount,
    signCount: signs.length,
    hazardCount: hazards.length,
  };
}
