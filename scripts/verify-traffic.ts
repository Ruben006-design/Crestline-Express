import assert from 'node:assert/strict';
import { buildParametricRoad, type RoadSegmentSpec } from '../src/game/roadBuilder';
import { ROUTES } from '../src/game/routes';
import {
  DEFAULT_TRAFFIC_DENSITY,
  TRAFFIC_DENSITY_CONFIG,
  TRAFFIC_VEHICLE_SPECS,
  TrafficSimulation,
  computeVehicleSweptWidth,
  type TrafficPlayerSnapshot,
} from '../src/game/trafficSimulation';
import type { TrafficDensity, TrafficVehicleType } from '../src/game/types';

const DT = 1 / 120;

// ---------------------------------------------------------------------------
// Test 1: Deterministic 120 Hz Simulation & Archetype Differentiation
// ---------------------------------------------------------------------------
{
  const route = ROUTES[0]; // Pine Ridge Pass
  const built = buildParametricRoad(route.segments, route.startY, 0);

  const simA = new TrafficSimulation(
    { samples: built.samples, totalLength: built.totalLength, seed: route.seed },
    DEFAULT_TRAFFIC_DENSITY,
  );
  const simB = new TrafficSimulation(
    { samples: built.samples, totalLength: built.totalLength, seed: route.seed },
    DEFAULT_TRAFFIC_DENSITY,
  );

  assert.equal(simA.getDensity(), 'medium', 'Default density must be medium');

  const player: TrafficPlayerSnapshot = {
    distAlongRoad: 40,
    signedLateral: 1.9,
    speedMs: 12,
    lengthM: 9.2,
    widthM: 2.52,
  };

  for (let s = 0; s < 120 * 15; s++) {
    player.distAlongRoad = Math.min(built.totalLength - 80, player.distAlongRoad + player.speedMs * DT);
    simA.step(DT, player);
    simB.step(DT, player);
  }

  const vA = simA.getVehicles();
  const vB = simB.getVehicles();
  assert.equal(vA.length, vB.length, 'Deterministic runs must have identical vehicle counts');
  for (let i = 0; i < vA.length; i++) {
    assert.equal(vA[i].id, vB[i].id, 'Deterministic vehicle IDs must match');
    assert.equal(vA[i].type, vB[i].type, 'Deterministic vehicle types must match');
    assert.equal(vA[i].dist, vB[i].dist, 'Deterministic vehicle dist must match bit-for-bit');
    assert.equal(vA[i].speedMs, vB[i].speedMs, 'Deterministic vehicle speed must match bit-for-bit');
    assert.equal(vA[i].lateral, vB[i].lateral, 'Deterministic vehicle lateral must match bit-for-bit');
  }

  // Verify distinct physical & performance archetypes exist for all 4 classes
  const types: TrafficVehicleType[] = ['car', 'suv', 'bus', 'truck'];
  for (const t of types) {
    assert(TRAFFIC_VEHICLE_SPECS[t].lengthM > 3 && TRAFFIC_VEHICLE_SPECS[t].widthM > 1.5);
  }
  assert(
    TRAFFIC_VEHICLE_SPECS.car.cruiseSpeedKmh > TRAFFIC_VEHICLE_SPECS.truck.cruiseSpeedKmh,
    'Cars should cruise faster than heavy trucks',
  );
  assert(
    TRAFFIC_VEHICLE_SPECS.truck.uphillSpeedLossAt10Pct > TRAFFIC_VEHICLE_SPECS.car.uphillSpeedLossAt10Pct,
    'Heavy trucks should suffer greater uphill speed loss than cars',
  );
  assert(
    computeVehicleSweptWidth(TRAFFIC_VEHICLE_SPECS.bus, 1 / 16.5) > TRAFFIC_VEHICLE_SPECS.bus.widthM + 1.0,
    'Swept width on tight hairpin must exceed static bus width',
  );

  console.log(`PASS [1] Deterministic 120 Hz replay & 4 archetypes verified (${vA.length} vehicles identical after 15s)`);
}

// ---------------------------------------------------------------------------
// Test 2: Traffic Density Presets (off=0, light=6..8, medium=12..15, heavy=18..22)
// ---------------------------------------------------------------------------
{
  const route = ROUTES[2]; // Glacier Crest Run (1,990m)
  const built = buildParametricRoad(route.segments, route.startY, 0);

  const expected: Record<TrafficDensity, [number, number]> = {
    off: [0, 0],
    light: [6, 8],
    medium: [12, 15],
    heavy: [18, 22],
  };

  for (const density of ['off', 'light', 'medium', 'heavy'] as TrafficDensity[]) {
    const sim = new TrafficSimulation(
      { samples: built.samples, totalLength: built.totalLength, seed: route.seed },
      density,
    );
    const count = sim.getActiveCount();
    const [lo, hi] = expected[density];
    assert(
      count >= lo && count <= hi,
      `Density "${density}" expected ${lo}..${hi} vehicles, got ${count}`,
    );

    if (density === 'heavy') {
      const seen = new Set(sim.getVehicles().map((v) => v.type));
      assert(seen.size >= 3, `Expected diverse vehicle mix at heavy density, saw [${[...seen].join(', ')}]`);
    }
  }

  // Test live density switching mid-run
  const liveSim = new TrafficSimulation(
    { samples: built.samples, totalLength: built.totalLength, seed: route.seed },
    'medium',
  );
  assert(liveSim.getActiveCount() >= 12 && liveSim.getActiveCount() <= 15);
  liveSim.setDensity('light', 200);
  assert(
    liveSim.getActiveCount() >= TRAFFIC_DENSITY_CONFIG.light.min &&
      liveSim.getActiveCount() <= TRAFFIC_DENSITY_CONFIG.light.max,
  );
  liveSim.setDensity('off', 200);
  assert.equal(liveSim.getActiveCount(), 0);

  console.log('PASS [2] Traffic density presets (off=0, light=6-8, medium=12-15, heavy=18-22) & live switching verified');
}

// ---------------------------------------------------------------------------
// Test 3: Curvature-Aware Speed Planning into Tight Blind U-Hairpin
// ---------------------------------------------------------------------------
{
  const hairpinSegments: RoadSegmentSpec[] = [
    { type: 'straight', length: 130, grade: 0.02, halfWidth: 4.8 },
    {
      type: 'deceptive-hairpin',
      leadDirection: 'left',
      leadRadius: 50,
      leadAngleDeg: 70,
      transitionLength: 20,
      hairpinRadius: 16.5,
      hairpinAngleDeg: 174,
      exitLength: 90,
      grade: 0.04,
      blind: true,
    },
  ];
  const built = buildParametricRoad(hairpinSegments, 20, 0);
  const sim = new TrafficSimulation(
    { samples: built.samples, totalLength: built.totalLength, seed: 77 },
    'off',
  );
  // Manually enable stepping on an isolated single-vehicle test by using density='light' after clearing?
  // Better: test with 'light' or spawn via isolated simulation check — note step() early-exits on 'off'.
  // So build a dedicated single-vehicle test by setting density='light' on a road or checking directly:
  const simHairpin = new TrafficSimulation(
    { samples: built.samples, totalLength: built.totalLength, seed: 77 },
    'light',
  );
  // Keep only our controlled test car starting on the straight at cruise speed
  (simHairpin as unknown as { vehicles: unknown[] }).vehicles = [];
  const car = simHairpin.spawnVehicleAt('car', 35, 1, 66 / 3.6);
  const entrySpeedKmh = car.speedMs * 3.6;

  let minApexSpeedKmh = Infinity;
  let maxApexLatG = 0;
  let brakedBeforeHairpin = false;

  for (let step = 0; step < 120 * 28; step++) {
    simHairpin.step(DT);
    // Keep only our tracked car (ignore any recycled additions)
    const tracked = simHairpin.getVehicles().find((v) => v.id === car.id);
    if (!tracked) break;

    const sample = built.samples[tracked.sampleIndex];
    const absCurv = Math.abs(sample.curvature);
    if (absCurv < 0.015 && tracked.braking && tracked.dist > 60 && tracked.dist < 220) {
      brakedBeforeHairpin = true;
    }
    if (absCurv > 0.038) {
      const spdKmh = tracked.speedMs * 3.6;
      if (spdKmh < minApexSpeedKmh) minApexSpeedKmh = spdKmh;
      const latAccel = tracked.speedMs * tracked.speedMs * absCurv;
      if (latAccel > maxApexLatG) maxApexLatG = latAccel;
    }
    if (tracked.dist > built.totalLength - 40) break;
  }

  assert(brakedBeforeHairpin, 'Car should brake proactively before entering the blind U-hairpin');
  assert(
    minApexSpeedKmh < entrySpeedKmh - 22,
    `Car must slow markedly for tight hairpin (entry=${entrySpeedKmh.toFixed(1)}, apex=${minApexSpeedKmh.toFixed(1)})`,
  );
  assert(
    maxApexLatG <= TRAFFIC_VEHICLE_SPECS.car.maxLateralAccelMs2 * 1.15,
    `Car lateral accel in hairpin (${maxApexLatG.toFixed(2)} m/s^2) exceeded safe limit`,
  );

  // Silence unused variable check
  assert(sim.getActiveCount() === 0);

  console.log(
    `PASS [3] Hairpin speed planning: entry=${entrySpeedKmh.toFixed(1)} km/h -> apex=${minApexSpeedKmh.toFixed(1)} km/h (max aLat=${maxApexLatG.toFixed(2)} m/s^2)`,
  );
}

// ---------------------------------------------------------------------------
// Test 4: Grade & Surface-Aware Speed Planning (Uphill Truck vs Car, Downhill Cap, Wet/Gravel)
// ---------------------------------------------------------------------------
{
  const hillSegments: RoadSegmentSpec[] = [
    { type: 'straight', length: 340, grade: 0.12, halfWidth: 4.8, surface: 'asphalt' },
  ];
  const hillRoad = buildParametricRoad(hillSegments, 10, 0);
  const simHill = new TrafficSimulation(
    { samples: hillRoad.samples, totalLength: hillRoad.totalLength, seed: 88 },
    'light',
  );
  (simHill as unknown as { vehicles: unknown[] }).vehicles = [];
  const upTruck = simHill.spawnVehicleAt('truck', 40, 1);
  const upCar = simHill.spawnVehicleAt('car', 140, 1);
  const downTruck = simHill.spawnVehicleAt('truck', 280, -1);

  for (let step = 0; step < 120 * 8; step++) {
    simHill.step(DT);
  }

  const upTruckKmh = upTruck.speedMs * 3.6;
  const upCarKmh = upCar.speedMs * 3.6;
  const downTruckKmh = downTruck.speedMs * 3.6;

  assert(
    upTruckKmh < upCarKmh - 14,
    `Uphill heavy truck (${upTruckKmh.toFixed(1)} km/h) must be much slower than uphill car (${upCarKmh.toFixed(1)} km/h)`,
  );
  assert(
    downTruckKmh <= TRAFFIC_VEHICLE_SPECS.truck.steepDownhillCapKmh * 1.08,
    `Downhill heavy truck (${downTruckKmh.toFixed(1)} km/h) must respect steep descent cap`,
  );

  // Wet & gravel slowdown vs dry asphalt
  const makeFlatSurfaceSpeed = (surface: 'asphalt' | 'wet' | 'gravel'): number => {
    const segs: RoadSegmentSpec[] = [
      { type: 'straight', length: 280, grade: 0, halfWidth: 4.8, surface },
    ];
    const road = buildParametricRoad(segs, 10, 0);
    const sim = new TrafficSimulation(
      { samples: road.samples, totalLength: road.totalLength, seed: 99 },
      'light',
    );
    (sim as unknown as { vehicles: unknown[] }).vehicles = [];
    const c = sim.spawnVehicleAt('car', 40, 1);
    for (let s = 0; s < 120 * 6; s++) sim.step(DT);
    return c.speedMs * 3.6;
  };

  const dryKmh = makeFlatSurfaceSpeed('asphalt');
  const wetKmh = makeFlatSurfaceSpeed('wet');
  const gravelKmh = makeFlatSurfaceSpeed('gravel');

  assert(wetKmh < dryKmh - 6, `Wet pavement (${wetKmh.toFixed(1)}) must slow vehicles vs dry (${dryKmh.toFixed(1)})`);
  assert(
    gravelKmh < wetKmh - 3,
    `Loose gravel (${gravelKmh.toFixed(1)}) must slow cars more than wet asphalt (${wetKmh.toFixed(1)})`,
  );

  console.log(
    `PASS [4] Grade & surface speed planning: +12% truck=${upTruckKmh.toFixed(1)} vs car=${upCarKmh.toFixed(1)} km/h | -12% truck=${downTruckKmh.toFixed(1)} km/h | dry=${dryKmh.toFixed(1)} wet=${wetKmh.toFixed(1)} gravel=${gravelKmh.toFixed(1)} km/h`,
  );
}

// ---------------------------------------------------------------------------
// Test 5: Safe Following Distance & IDM Braking Behind Stopped Player Coach (Dry & Wet)
// ---------------------------------------------------------------------------
{
  for (const surface of ['asphalt', 'wet'] as const) {
    const flatRoad = buildParametricRoad(
      [{ type: 'straight', length: 300, grade: -0.05, halfWidth: 4.8, surface }],
      40,
      0,
    );
    const sim = new TrafficSimulation(
      { samples: flatRoad.samples, totalLength: flatRoad.totalLength, seed: 123 },
      'light',
    );
    (sim as unknown as { vehicles: unknown[] }).vehicles = [];
    const follower = sim.spawnVehicleAt('car', 40, 1, 64 / 3.6);

    const stoppedPlayer: TrafficPlayerSnapshot = {
      distAlongRoad: 135,
      signedLateral: follower.lateral,
      speedMs: 0,
      lengthM: 9.2,
      widthM: 2.52,
      inStopBay: false,
    };

    let minBumperGap = Infinity;
    for (let s = 0; s < 120 * 14; s++) {
      sim.step(DT, stoppedPlayer);
      const gap =
        stoppedPlayer.distAlongRoad -
        follower.dist -
        (follower.spec.lengthM * 0.5 + stoppedPlayer.lengthM * 0.5);
      if (gap < minBumperGap) minBumperGap = gap;
    }

    assert(
      minBumperGap >= 2.5,
      `IDM follower on ${surface} got too close to stopped coach (min gap=${minBumperGap.toFixed(2)}m)`,
    );
    assert(
      follower.speedMs < 0.6,
      `IDM follower on ${surface} should come to a safe stop behind stopped coach (speed=${(follower.speedMs * 3.6).toFixed(1)} km/h)`,
    );
    assert(follower.braking, `IDM follower stopped on ${surface} must illuminate brake lights`);
  }

  console.log('PASS [5] Safe following (IDM) cleanly halts fast follower behind stopped coach on dry & wet -5% descent');
}

// ---------------------------------------------------------------------------
// Test 6: Full 3-Route Stress Navigation (Pine Ridge, Eagle's Switchback, Glacier Crest)
// ---------------------------------------------------------------------------
{
  for (const route of ROUTES) {
    const built = buildParametricRoad(route.segments, route.startY, 0);
    const sim = new TrafficSimulation(
      { samples: built.samples, totalLength: built.totalLength, seed: route.seed },
      'heavy',
    );

    const player: TrafficPlayerSnapshot = {
      distAlongRoad: 30,
      signedLateral: 1.9,
      speedMs: 11.5,
      lengthM: 9.2,
      widthM: 2.52,
    };

    let maxEdgeUsageRatio = 0;
    let minSameLaneGap = Infinity;
    let minActiveObserved = Infinity;
    let maxActiveObserved = 0;

    const totalSteps = 120 * 75; // 75 simulated seconds per route at 120 Hz
    const t0 = performance.now();

    for (let step = 0; step < totalSteps; step++) {
      // Advance virtual player along route & loop back if near summit
      player.distAlongRoad += player.speedMs * DT;
      if (player.distAlongRoad > built.totalLength - 90) {
        player.distAlongRoad = 30;
      }

      sim.step(DT, player);

      // Sample invariants every 12 physics steps (10 Hz)
      if (step % 12 === 0) {
        const vehicles = sim.getVehicles();
        if (vehicles.length < minActiveObserved) minActiveObserved = vehicles.length;
        if (vehicles.length > maxActiveObserved) maxActiveObserved = vehicles.length;

        for (let i = 0; i < vehicles.length; i++) {
          const v = vehicles[i];
          assert(
            Number.isFinite(v.x) &&
              Number.isFinite(v.y) &&
              Number.isFinite(v.z) &&
              Number.isFinite(v.speedMs) &&
              Number.isFinite(v.yaw),
            `[${route.id}] Non-finite state detected on vehicle #${v.id}`,
          );

          // Check outer road edge boundary: |lateral| + width/2 <= roadHalfWidth
          const outerEdge = Math.abs(v.lateral) + v.spec.widthM * 0.5;
          const usage = outerEdge / v.roadHalfWidth;
          if (usage > maxEdgeUsageRatio) maxEdgeUsageRatio = usage;
          assert(
            outerEdge <= v.roadHalfWidth + 0.05,
            `[${route.id}] Vehicle #${v.id} (${v.type}) crossed road edge! outer=${outerEdge.toFixed(2)}m > hw=${v.roadHalfWidth.toFixed(2)}m`,
          );

          // Check same-lane bumper-to-bumper overlap (zero rear-end collisions)
          for (let j = i + 1; j < vehicles.length; j++) {
            const o = vehicles[j];
            if (o.direction !== v.direction) continue;
            const centerDist = Math.abs(v.dist - o.dist);
            const bumperGap = centerDist - (v.spec.lengthM * 0.5 + o.spec.lengthM * 0.5);
            if (bumperGap < minSameLaneGap) minSameLaneGap = bumperGap;
            assert(
              bumperGap > 0.5,
              `[${route.id}] Same-lane overlap between #${v.id} (${v.type}) and #${o.id} (${o.type}): gap=${bumperGap.toFixed(2)}m`,
            );
          }
        }
      }
    }

    const elapsedMs = performance.now() - t0;
    const avgStepUs = (elapsedMs * 1000) / totalSteps;

    assert(
      maxActiveObserved <= TRAFFIC_DENSITY_CONFIG.heavy.max,
      `[${route.id}] Exceeded heavy vehicle ceiling (${maxActiveObserved})`,
    );

    console.log(
      `PASS [6:${route.id}] 75s @ 120Hz (heavy) | active=${minActiveObserved}..${maxActiveObserved} | maxEdge=${(maxEdgeUsageRatio * 100).toFixed(0)}% | minSameLaneGap=${minSameLaneGap.toFixed(1)}m | avgStep=${avgStepUs.toFixed(1)}µs`,
    );
  }
}

console.log('All Stage 1 AI traffic simulation tests passed!');
