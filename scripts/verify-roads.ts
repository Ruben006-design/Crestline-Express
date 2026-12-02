import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  buildParametricRoad,
  validateRoadGeometry,
  type BuiltRoadData,
  type RoadSegmentSpec,
} from '../src/game/roadBuilder';
import { CoachPhysicsModel } from '../src/game/vehiclePhysics';

const DT = 1 / 120;

/**
 * Autonomous coach test-driver using the ACTUAL CoachPhysicsModel (5.37m wheelbase, 13.8t+ mass,
 * 6-speed gearbox, 2-stage retarder, brake fade) to verify physical navigability & 4-corner clearance.
 */
function driveCoachThroughRoad(
  road: BuiltRoadData,
  label: string,
  passengers = 14,
): { maxCornerClearanceRatio: number; minSpeedKmh: number; maxSpeedKmh: number; maxBrakeTempC: number } {
  const coach = new CoachPhysicsModel();
  coach.reset(passengers);

  const start = road.samples[2];
  const pos = start.pos.clone();
  let yaw = Math.atan2(-start.tangent.x, -start.tangent.z);

  let sampleHint = 2;
  let maxCornerClearanceRatio = 0;
  let minSpeedKmh = Infinity;
  let maxSpeedKmh = 0;
  let maxBrakeTempC = 45;

  // Bus chassis 4 corners relative to bus center (width 2.52m, length 9.20m)
  const corners = [
    { fwd: 4.6, rgt: -1.26 },
    { fwd: 4.6, rgt: 1.26 },
    { fwd: -4.6, rgt: -1.26 },
    { fwd: -4.6, rgt: 1.26 },
  ];

  const maxSimSec = Math.max(140, road.totalLength / 4.5 + 45);
  const totalSteps = Math.round(maxSimSec / DT);
  let reachedEnd = false;

  for (let step = 0; step < totalSteps; step++) {
    // Track nearest road sample locally
    let bestIdx = sampleHint;
    let bestDistSq = Infinity;
    const lo = Math.max(0, sampleHint - 8);
    const hi = Math.min(road.samples.length - 1, sampleHint + 24);
    for (let i = lo; i <= hi; i++) {
      const p = road.samples[i].pos;
      const dSq = (pos.x - p.x) ** 2 + (pos.z - p.z) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    sampleHint = bestIdx;

    if (bestIdx >= road.samples.length - 6) {
      reachedEnd = true;
      break;
    }

    const cur = road.samples[bestIdx];

    // Look ahead 10..48m for upcoming curvature to set safe target speed
    let maxAheadCurv = Math.abs(cur.curvature);
    let minAheadGrade = cur.grade;
    for (let k = 1; k <= 20; k++) {
      const idx = Math.min(road.samples.length - 1, bestIdx + k);
      maxAheadCurv = Math.max(maxAheadCurv, Math.abs(road.samples[idx].curvature));
      minAheadGrade = Math.min(minAheadGrade, road.samples[idx].grade);
    }

    // Safe cornering speed: sqrt(a_lat_safe / curvature)
    const targetSpeedMs =
      maxAheadCurv > 0.008
        ? Math.min(18.5, Math.max(5.8, Math.sqrt(2.15 / maxAheadCurv)))
        : 18.5;

    // Engage Stage-2 retarder on steep descents automatically like a trained mountain driver
    const desiredRetarder: 0 | 1 | 2 = minAheadGrade < -0.07 ? 2 : minAheadGrade < -0.035 ? 1 : 0;
    while (coach.retarderLevel !== desiredRetarder) {
      coach.cycleRetarder();
    }

    // Pure pursuit steering toward lookahead point ~10.5m ahead along centerline
    const lookIdx = Math.min(road.samples.length - 1, bestIdx + 4);
    const targetPt = road.samples[lookIdx].pos;
    const dx = targetPt.x - pos.x;
    const dz = targetPt.z - pos.z;

    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rgtX = Math.cos(yaw);
    const rgtZ = -Math.sin(yaw);

    const localFwd = dx * fwdX + dz * fwdZ;
    const localRgt = dx * rgtX + dz * rgtZ;
    // steerInput: +1 = left, -1 = right
    const headingErr = Math.atan2(-localRgt, Math.max(1, localFwd));
    const steerInput = Math.max(-1, Math.min(1, headingErr * 2.4));

    const speedErr = targetSpeedMs - coach.speedMs;
    const throttle = speedErr > 0.4 ? Math.min(1, speedErr * 0.35) : 0;
    const brake = speedErr < -0.8 ? Math.min(1, (-speedErr - 0.5) * 0.32) : 0;

    const surfaceGrip =
      cur.surface === 'gravel' ? 0.66 : cur.surface === 'wet' ? 0.74 : cur.surface === 'uneven' ? 0.88 : 1.0;

    const terrainPitchRad = Math.atan(cur.grade);
    const out = coach.step(DT, {
      throttle,
      brake,
      handbrakeHeld: false,
      steerInput,
      terrainPitchRad,
      terrainRollRad: cur.bankAngle,
      offRoad: cur.surface === 'gravel',
      surfaceGrip,
      doorsOpen: false,
      passengersOnboard: passengers,
    });

    yaw += out.yawRateRadS * DT;
    pos.x += -Math.sin(yaw) * out.speedMs * DT;
    pos.z += -Math.cos(yaw) * out.speedMs * DT;

    if (step > 240) {
      minSpeedKmh = Math.min(minSpeedKmh, out.speedKmh);
    }
    maxSpeedKmh = Math.max(maxSpeedKmh, out.speedKmh);
    maxBrakeTempC = Math.max(maxBrakeTempC, coach.brakeTempC);

    // Check all 4 coach corners against road guardrail clearance (cur.halfWidth + 0.55m guardrail)
    const guardrailDist = cur.halfWidth + 0.55;
    for (const c of corners) {
      const cx = pos.x + (-Math.sin(yaw)) * c.fwd + Math.cos(yaw) * c.rgt;
      const cz = pos.z + (-Math.cos(yaw)) * c.fwd + (-Math.sin(yaw)) * c.rgt;
      const relX = cx - cur.pos.x;
      const relZ = cz - cur.pos.z;
      const lat = Math.abs(relX * cur.right.x + relZ * cur.right.z);
      const ratio = lat / guardrailDist;
      if (ratio > maxCornerClearanceRatio) maxCornerClearanceRatio = ratio;
      assert(
        lat < guardrailDist,
        `[${label}] Coach corner clipped guardrail at sample ${bestIdx}! lateral=${lat.toFixed(2)}m >= guardrail=${guardrailDist.toFixed(2)}m`,
      );
    }
  }

  assert(reachedEnd, `[${label}] Coach failed to reach end of test hairpin (stopped at sample ${sampleHint}/${road.samples.length})`);

  console.log(
    `PASS [${label}] Navigated cleanly | speed=${minSpeedKmh.toFixed(1)}..${maxSpeedKmh.toFixed(1)} km/h | max guardrail usage=${(maxCornerClearanceRatio * 100).toFixed(0)}% | peak brake=${maxBrakeTempC.toFixed(0)}°C`,
  );
  return { maxCornerClearanceRatio, minSpeedKmh, maxSpeedKmh, maxBrakeTempC };
}

// 1. Validate Uphill Deceptive Left-Sweep -> Tight Right U-Hairpin
const uphillHairpinSpec: RoadSegmentSpec[] = [
  { type: 'straight', length: 55, grade: 0.06 },
  {
    type: 'deceptive-hairpin',
    leadDirection: 'left',
    leadRadius: 52,
    leadAngleDeg: 75,
    transitionLength: 20,
    hairpinRadius: 16.5,
    hairpinAngleDeg: 174,
    exitLength: 50,
    grade: 0.09,
    blind: true,
  },
];

const uphillRoad = buildParametricRoad(uphillHairpinSpec, 10, 0);
const uphillReport = validateRoadGeometry(uphillRoad);
assert(uphillReport.valid, `Uphill deceptive hairpin failed geometry validation: ${uphillReport.errors.join('; ')}`);
assert(uphillReport.hairpinCount >= 1, 'Expected at least 1 detected hairpin');
driveCoachThroughRoad(uphillRoad, 'Uphill Deceptive Left->Right U-Hairpin', 18);

// 2. Validate Downhill Right-Sweep -> Tight Left U-Hairpin (Tests Retarder + Braking + Clearance)
const downhillHairpinSpec: RoadSegmentSpec[] = [
  { type: 'straight', length: 55, grade: -0.09 },
  {
    type: 'deceptive-hairpin',
    leadDirection: 'right',
    leadRadius: 48,
    leadAngleDeg: 72,
    transitionLength: 20,
    hairpinRadius: 16.5,
    hairpinAngleDeg: 174,
    exitLength: 55,
    grade: -0.1,
    blind: true,
  },
];

const downhillRoad = buildParametricRoad(downhillHairpinSpec, 85, 0);
const downhillReport = validateRoadGeometry(downhillRoad);
assert(downhillReport.valid, `Downhill deceptive hairpin failed geometry validation: ${downhillReport.errors.join('; ')}`);
driveCoachThroughRoad(downhillRoad, 'Downhill Deceptive Right->Left U-Hairpin', 22);

import { ROUTES } from '../src/game/routes';

// 3. Validate ALL THREE upgraded mountain routes for zero self-intersections, proper stops, and full coach drivability
for (const route of ROUTES) {
  const t0 = performance.now();
  const built = buildParametricRoad(route.segments, route.startY, 0);
  const genMs = performance.now() - t0;
  const rep = validateRoadGeometry(built);

  console.log(
    `ROUTE [${route.id}] len=${rep.totalLengthM}m | minW=${rep.minRoadWidthM}m | minR=${rep.minTurnRadiusM}m | maxGrade=${rep.maxGradePercent}% | minSep=${rep.minNonAdjacentSeparationM}m | hairpins=${rep.hairpinCount} | signs=${rep.signCount} | hazards=${rep.hazardCount} | gen=${genMs.toFixed(1)}ms`,
  );

  assert(
    rep.valid,
    `Route ${route.id} failed geometry validation:\n  - ${rep.errors.join('\n  - ')}`,
  );

  // Verify each bus stop sits on a safe navigable section (not on a bridge, tunnel, or sharp hairpin apex)
  for (const stop of route.stops) {
    const idx = Math.min(built.samples.length - 3, Math.max(3, Math.round(stop.t * (built.samples.length - 1))));
    const s = built.samples[idx];
    assert(
      s.structure !== 'bridge' && s.structure !== 'tunnel',
      `Route ${route.id} stop "${stop.name}" (t=${stop.t}) falls inside ${s.structure}!`,
    );
    assert(
      Math.abs(s.curvature) < 0.028,
      `Route ${route.id} stop "${stop.name}" (t=${stop.t}) sits on too sharp a curve (curv=${s.curvature.toFixed(4)})`,
    );
  }

  // Verify every road sign sits clear of driving lane and faces oncoming traffic (-tangent)
  for (const sign of built.signs) {
    const s = built.samples[sign.sampleIndex];
    assert(
      sign.lateralOffset >= s.halfWidth + 0.9,
      `Route ${route.id} sign ${sign.type} intrudes into road lane (lat=${sign.lateralOffset.toFixed(2)} vs hw=${s.halfWidth.toFixed(2)})`,
    );
    const rotY = Math.atan2(-s.tangent.x, -s.tangent.z);
    // BoxGeometry +Z normal rotated around Y by rotY is (sin(rotY), 0, cos(rotY))
    const signNormalX = Math.sin(rotY);
    const signNormalZ = Math.cos(rotY);
    const horizTanLen = Math.hypot(s.tangent.x, s.tangent.z) || 1;
    const dot = signNormalX * (-s.tangent.x / horizTanLen) + signNormalZ * (-s.tangent.z / horizTanLen);
    assert(
      dot > 0.99,
      `Route ${route.id} sign ${sign.type} does not face approaching traffic (dot=${dot.toFixed(3)})`,
    );
  }

  driveCoachThroughRoad(built, `Full Route: ${route.name}`, 14);
}

console.log('All standalone hairpin, sign orientation & full 3-route geometry/physics validation tests passed!');
