import assert from 'node:assert/strict';
import { CoachPhysicsModel } from '../src/game/vehiclePhysics';

const DT = 1 / 120;

function runSteps(
  model: CoachPhysicsModel,
  seconds: number,
  input: Parameters<CoachPhysicsModel['step']>[1],
) {
  const steps = Math.round(seconds / DT);
  let last = model.step(DT, input);
  for (let i = 1; i < steps; i++) {
    last = model.step(DT, input);
  }
  return last;
}

// 1. Flat-road progressive acceleration reaches governed 80 km/h (fixing 55 km/h bug)
{
  const coach = new CoachPhysicsModel();
  coach.reset(4);

  const after10s = runSteps(coach, 10, {
    throttle: 1,
    brake: 0,
    handbrakeHeld: false,
    steerInput: 0,
    terrainPitchRad: 0,
    terrainRollRad: 0,
    offRoad: false,
    doorsOpen: false,
    passengersOnboard: 4,
  });
  assert(
    after10s.speedKmh > 35 && after10s.speedKmh < 75,
    `Coach should accelerate progressively like a heavy bus (got ${after10s.speedKmh.toFixed(1)} km/h at 10s)`,
  );

  const after35s = runSteps(coach, 25, {
    throttle: 1,
    brake: 0,
    handbrakeHeld: false,
    steerInput: 0,
    terrainPitchRad: 0,
    terrainRollRad: 0,
    offRoad: false,
    doorsOpen: false,
    passengersOnboard: 4,
  });
  assert(
    after35s.speedKmh >= 78.5 && after35s.speedKmh <= 81.0,
    `Coach must reach ~80 km/h on flat paved road (got ${after35s.speedKmh.toFixed(2)} km/h in gear ${coach.getGearLabel()})`,
  );
  assert.equal(coach.getGearLabel(), '6', 'Coach should shift up to 6th gear at highway speed');
  console.log(`PASS [1] Flat acceleration: 10s=${after10s.speedKmh.toFixed(1)} km/h, 35s=${after35s.speedKmh.toFixed(1)} km/h (Gear ${coach.getGearLabel()}, ${Math.round(coach.engineRpm)} RPM)`);
}

// 2. Steep 12% uphill climb downshifts & maintains steady climb speed
{
  const coach = new CoachPhysicsModel();
  coach.reset(12);
  const grade12Rad = Math.atan(0.12);

  const climb = runSteps(coach, 20, {
    throttle: 1,
    brake: 0,
    handbrakeHeld: false,
    steerInput: 0,
    terrainPitchRad: grade12Rad,
    terrainRollRad: 0,
    offRoad: false,
    doorsOpen: false,
    passengersOnboard: 12,
  });
  assert(
    climb.speedKmh >= 24 && climb.speedKmh <= 55,
    `Coach should steadily climb a 12% grade (got ${climb.speedKmh.toFixed(1)} km/h)`,
  );
  console.log(`PASS [2] 12% uphill climb: ${climb.speedKmh.toFixed(1)} km/h (Gear ${coach.getGearLabel()}, Mass ${coach.totalMassKg} kg)`);
}

// 3. Passenger load measurably affects heavy acceleration
{
  const light = new CoachPhysicsModel();
  light.reset(0);
  const heavy = new CoachPhysicsModel();
  heavy.reset(32);

  const resLight = runSteps(light, 12, {
    throttle: 1,
    brake: 0,
    handbrakeHeld: false,
    steerInput: 0,
    terrainPitchRad: Math.atan(0.08),
    terrainRollRad: 0,
    offRoad: false,
    doorsOpen: false,
    passengersOnboard: 0,
  });
  const resHeavy = runSteps(heavy, 12, {
    throttle: 1,
    brake: 0,
    handbrakeHeld: false,
    steerInput: 0,
    terrainPitchRad: Math.atan(0.08),
    terrainRollRad: 0,
    offRoad: false,
    doorsOpen: false,
    passengersOnboard: 32,
  });
  assert(
    resLight.speedKmh > resHeavy.speedKmh + 2.0,
    `Loaded bus should climb slower than empty bus (empty=${resLight.speedKmh.toFixed(1)}, loaded=${resHeavy.speedKmh.toFixed(1)})`,
  );
  console.log(`PASS [3] Passenger weight impact on 8% hill: empty=${resLight.speedKmh.toFixed(1)} km/h vs 32 pax=${resHeavy.speedKmh.toFixed(1)} km/h`);
}

// 4. Downhill thermal brake fade vs Stage-2 Retarder control
{
  const brakeOnly = new CoachPhysicsModel();
  brakeOnly.reset(16);
  brakeOnly.speedMs = 19.5; // 70 km/h entering descent
  brakeOnly.currentGear = 5;

  const gradeDown = -Math.atan(0.11);
  // Riding service brakes steadily to hold descent speed heats drums into the fade zone
  runSteps(brakeOnly, 18, {
    throttle: 0,
    brake: 0.28,
    handbrakeHeld: false,
    steerInput: 0,
    terrainPitchRad: gradeDown,
    terrainRollRad: 0,
    offRoad: false,
    doorsOpen: false,
    passengersOnboard: 16,
  });
  assert(
    brakeOnly.brakeTempC > 300 && brakeOnly.brakeFade > 0,
    `Prolonged downhill service braking must heat brake drums into fade zone (got ${brakeOnly.brakeTempC.toFixed(1)}°C, fade=${(brakeOnly.brakeFade * 100).toFixed(0)}%)`,
  );

  const withRetarder = new CoachPhysicsModel();
  withRetarder.reset(16);
  withRetarder.speedMs = 19.5;
  withRetarder.currentGear = 4;
  withRetarder.cycleRetarder(); // Stage 1
  withRetarder.cycleRetarder(); // Stage 2

  const retOut = runSteps(withRetarder, 18, {
    throttle: 0,
    brake: 0,
    handbrakeHeld: false,
    steerInput: 0,
    terrainPitchRad: gradeDown,
    terrainRollRad: 0,
    offRoad: false,
    doorsOpen: false,
    passengersOnboard: 16,
  });
  assert(
    withRetarder.brakeTempC < 60 && retOut.speedKmh < 55,
    `Stage 2 Retarder should control descent without overheating service brakes (temp=${withRetarder.brakeTempC.toFixed(1)}°C, speed=${retOut.speedKmh.toFixed(1)} km/h)`,
  );
  console.log(`PASS [4] Downhill braking: service-only temp=${brakeOnly.brakeTempC.toFixed(0)}°C vs Stage-2 Retarder temp=${withRetarder.brakeTempC.toFixed(0)}°C @ ${retOut.speedKmh.toFixed(1)} km/h`);
}

// 5. Manual sequential transmission shift up/down works cleanly
{
  const coach = new CoachPhysicsModel();
  coach.reset(4);
  coach.toggleTransmissionMode();
  assert.equal(coach.transmissionMode, 'manual');
  assert.equal(coach.getGearLabel(), '1');
  coach.shiftUp();
  assert.equal(coach.getGearLabel(), '2');
  coach.shiftDown();
  assert.equal(coach.getGearLabel(), '1');
  coach.shiftDown();
  assert.equal(coach.getGearLabel(), 'N');
  coach.shiftDown();
  assert.equal(coach.getGearLabel(), 'R');
  console.log('PASS [5] Manual sequential gearbox shifts cleanly across R-N-1-6');
}

console.log('All Phase 0 & Phase 1 physics regression checks passed!');
