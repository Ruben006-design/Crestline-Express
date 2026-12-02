import type { DriveMode, TransmissionMode } from './types';

export interface VehicleSpec {
  curbMassKg: number;
  passengerWeightKg: number;
  passengerCapacity: number;
  wheelRadiusM: number;
  wheelbaseM: number;
  frontalAreaM2: number;
  dragCoefficient: number;
  rollingResistanceAsphalt: number;
  rollingResistanceGravel: number;
  finalDriveRatio: number;
  /** Forward gear ratios for gears 1..6 */
  gearRatios: [number, number, number, number, number, number];
  reverseRatio: number;
  drivetrainEfficiency: number;
  idleRpm: number;
  maxRpm: number;
  governedSpeedKmh: number;
  maxServiceBrakeForceN: number;
  parkingBrakeForceN: number;
  retarderForceN: [number, number, number]; // stages 0, 1, 2
  fuelTankLiters: number;
}

export const COACH_DEFAULT_SPEC: VehicleSpec = {
  curbMassKg: 13_800,
  passengerWeightKg: 85,
  passengerCapacity: 32,
  wheelRadiusM: 0.54,
  wheelbaseM: 5.37,
  frontalAreaM2: 7.6,
  dragCoefficient: 0.64,
  rollingResistanceAsphalt: 0.0085,
  rollingResistanceGravel: 0.045,
  finalDriveRatio: 3.9,
  // Calibrated 6-speed heavy mountain coach gearbox:
  // Gear 1: massive hill-start torque up 18% grades; shifts 5->6 around 72 km/h; cruises 80 km/h @ ~1,470 RPM
  gearRatios: [5.8, 3.75, 2.55, 1.82, 1.32, 0.96],
  reverseRatio: 5.2,
  drivetrainEfficiency: 0.88,
  idleRpm: 650,
  maxRpm: 2250,
  governedSpeedKmh: 80,
  maxServiceBrakeForceN: 68_000,
  parkingBrakeForceN: 42_000,
  retarderForceN: [0, 14_500, 29_000],
  fuelTankLiters: 260,
};

export interface PhysicsStepInput {
  throttle: number; // 0..1
  brake: number; // 0..1 (service brake / reverse trigger)
  handbrakeHeld: boolean; // momentary Space air brake
  steerInput: number; // -1 (right) .. +1 (left)
  terrainPitchRad: number; // > 0 climbing uphill, < 0 descending
  terrainRollRad: number;
  offRoad: boolean;
  surfaceGrip?: number; // 0.3..1.0 (for weather/gravel integration)
  doorsOpen: boolean;
  passengersOnboard: number;
}

export interface PhysicsStepOutput {
  speedMs: number;
  speedKmh: number;
  yawRateRadS: number;
  accelMs2: number;
  lateralG: number;
  longitudinalG: number;
  brakingHard: boolean;
  airBrakeHissTriggered: boolean;
  gearChanged: boolean;
  retarderActiveRatio: number; // 0..1 for audio synth
  brakeFade: number; // 0..1
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * 11-Liter Inline-6 Turbo-Diesel Torque Curve (Nm vs RPM).
 * Peak torque ~1,980 Nm between 1,100 and 1,550 RPM; smooth governor taper above 2,050 RPM.
 */
export function evaluateDieselTorqueNm(rpm: number): number {
  if (rpm <= 650) return 1180;
  if (rpm <= 1100) {
    const t = (rpm - 650) / 450;
    return 1180 + t * (1980 - 1180);
  }
  if (rpm <= 1550) {
    return 1980;
  }
  if (rpm <= 2000) {
    const t = (rpm - 1550) / 450;
    return 1980 - t * (1980 - 1580);
  }
  if (rpm <= 2250) {
    const t = (rpm - 2000) / 250;
    return 1580 * (1 - t);
  }
  return 0;
}

export class CoachPhysicsModel {
  public readonly spec: VehicleSpec;

  // Longitudinal & steering kinematics
  public speedMs = 0;
  public steerAngleRad = 0;
  public wheelSpinRad = 0;

  // Drivetrain state
  public transmissionMode: TransmissionMode = 'auto';
  public driveMode: DriveMode = 'D';
  public currentGear = 1; // 1..6 when driveMode === 'D'
  public engineRpm = 650;
  public engineLoad = 0; // 0..1
  public shiftCutTimer = 0;
  public shiftCooldown = 0;

  // Braking & thermal state
  public retarderLevel: 0 | 1 | 2 = 0;
  public parkingBrakeLatched = false;
  public brakeTempC = 45;
  public brakeFade = 0; // 0..1
  public engineTempC = 82;
  public fuelLiters: number;

  // Suspension spring-damper state (pitch, roll, heave)
  public suspPitch = 0;
  public suspPitchVel = 0;
  public suspRoll = 0;
  public suspRollVel = 0;
  public suspHeave = 0;
  public suspHeaveVel = 0;

  // Derived load metrics
  public totalMassKg: number;
  private reverseHoldTimer = 0;
  private wasBrakingAboveThreshold = false;

  constructor(spec: VehicleSpec = COACH_DEFAULT_SPEC) {
    this.spec = spec;
    this.fuelLiters = spec.fuelTankLiters;
    this.totalMassKg = spec.curbMassKg;
  }

  public reset(initialPassengers = 4): void {
    this.speedMs = 0;
    this.steerAngleRad = 0;
    this.wheelSpinRad = 0;
    this.driveMode = 'D';
    this.currentGear = 1;
    this.engineRpm = this.spec.idleRpm;
    this.engineLoad = 0;
    this.shiftCutTimer = 0;
    this.shiftCooldown = 0;
    this.retarderLevel = 0;
    this.parkingBrakeLatched = false;
    this.brakeTempC = 45;
    this.brakeFade = 0;
    this.engineTempC = 82;
    this.fuelLiters = this.spec.fuelTankLiters;
    this.suspPitch = 0;
    this.suspPitchVel = 0;
    this.suspRoll = 0;
    this.suspRollVel = 0;
    this.suspHeave = 0;
    this.suspHeaveVel = 0;
    this.reverseHoldTimer = 0;
    this.wasBrakingAboveThreshold = false;
    this.totalMassKg = this.spec.curbMassKg + initialPassengers * this.spec.passengerWeightKg;
  }

  public toggleTransmissionMode(): TransmissionMode {
    this.transmissionMode = this.transmissionMode === 'auto' ? 'manual' : 'auto';
    return this.transmissionMode;
  }

  public cycleRetarder(): 0 | 1 | 2 {
    this.retarderLevel = ((this.retarderLevel + 1) % 3) as 0 | 1 | 2;
    return this.retarderLevel;
  }

  public toggleParkingBrake(): boolean {
    this.parkingBrakeLatched = !this.parkingBrakeLatched;
    return this.parkingBrakeLatched;
  }

  public shiftUp(): boolean {
    if (this.transmissionMode !== 'manual') return false;
    if (this.driveMode === 'R') {
      this.driveMode = 'N';
      this.shiftCutTimer = 0.16;
      return true;
    }
    if (this.driveMode === 'N') {
      this.driveMode = 'D';
      this.currentGear = 1;
      this.shiftCutTimer = 0.16;
      return true;
    }
    if (this.currentGear < 6) {
      this.currentGear += 1;
      this.shiftCutTimer = 0.18;
      return true;
    }
    return false;
  }

  public shiftDown(): boolean {
    if (this.transmissionMode !== 'manual') return false;
    if (this.driveMode === 'D') {
      if (this.currentGear > 1) {
        this.currentGear -= 1;
        this.shiftCutTimer = 0.18;
        return true;
      }
      if (Math.abs(this.speedMs) < 1.5) {
        this.driveMode = 'N';
        this.shiftCutTimer = 0.15;
        return true;
      }
      return false;
    }
    if (this.driveMode === 'N' && Math.abs(this.speedMs) < 1.5) {
      this.driveMode = 'R';
      this.shiftCutTimer = 0.16;
      return true;
    }
    return false;
  }

  public getGearLabel(): string {
    if (this.driveMode === 'R') return 'R';
    if (this.driveMode === 'N') return 'N';
    return String(this.currentGear);
  }

  public getRpmRatio(): number {
    return clamp(
      (this.engineRpm - this.spec.idleRpm) / (this.spec.maxRpm - this.spec.idleRpm),
      0.06,
      1,
    );
  }

  public getFuelPercent(): number {
    return clamp((this.fuelLiters / this.spec.fuelTankLiters) * 100, 0, 100);
  }

  public step(dt: number, input: PhysicsStepInput): PhysicsStepOutput {
    const spec = this.spec;
    const prevSpeed = this.speedMs;
    let gearChanged = false;

    this.totalMassKg = spec.curbMassKg + Math.max(0, input.passengersOnboard) * spec.passengerWeightKg;
    const mass = this.totalMassKg;
    const g = 9.81;

    // Effective tire grip (surface friction * off-road factor)
    const baseGrip = input.surfaceGrip ?? 1.0;
    const tireGrip = clamp(baseGrip * (input.offRoad ? 0.64 : 1.0), 0.35, 1.05);

    // Release latched parking brake automatically if driver gives deliberate throttle with doors closed
    if (this.parkingBrakeLatched && input.throttle > 0.35 && !input.doorsOpen && this.driveMode !== 'N') {
      this.parkingBrakeLatched = false;
    }

    // Automatic D/R switching when holding brake/reverse at standstill (in auto mode)
    let throttleCmd = input.doorsOpen ? 0 : clamp(input.throttle, 0, 1);
    let serviceBrakeCmd = clamp(input.brake, 0, 1);

    if (this.transmissionMode === 'auto') {
      if (this.driveMode === 'R') {
        if (throttleCmd > 0.05 && this.speedMs >= -0.4) {
          this.driveMode = 'D';
          this.currentGear = 1;
          this.reverseHoldTimer = 0;
          gearChanged = true;
        } else if (serviceBrakeCmd > 0.05) {
          // Holding S while in Reverse drives backwards smoothly
          throttleCmd = serviceBrakeCmd;
          serviceBrakeCmd = 0;
        }
      } else {
        // In D or N
        if (serviceBrakeCmd > 0.1 && this.speedMs <= 0.25 && this.speedMs >= -0.25) {
          this.reverseHoldTimer += dt;
          if (this.reverseHoldTimer > 0.28 && !input.doorsOpen) {
            this.driveMode = 'R';
            throttleCmd = serviceBrakeCmd;
            serviceBrakeCmd = 0;
            gearChanged = true;
          }
        } else {
          this.reverseHoldTimer = 0;
          if (throttleCmd > 0.05 && this.driveMode === 'N') {
            this.driveMode = 'D';
            this.currentGear = 1;
          }
        }
      }
    } else {
      // Manual mode: brake pedal always brakes; throttle always accelerates in active gear (including R)
      this.reverseHoldTimer = 0;
    }

    // Timers
    if (this.shiftCutTimer > 0) this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    // Current gear ratio
    const activeGearRatio =
      this.driveMode === 'D'
        ? spec.gearRatios[this.currentGear - 1]
        : this.driveMode === 'R'
          ? spec.reverseRatio
          : 0;
    const totalRatio = activeGearRatio * spec.finalDriveRatio;

    // Wheel RPM & coupled engine RPM
    const wheelRpm = (Math.abs(this.speedMs) / (2 * Math.PI * spec.wheelRadiusM)) * 60;
    const coupledRpm = totalRatio > 0 ? wheelRpm * totalRatio : spec.idleRpm;

    // Clutch slip at low launch speed (below ~8 km/h in 1st or R)
    const launchSlip =
      totalRatio > 0 && Math.abs(this.speedMs) < 2.6
        ? clamp(1 - Math.abs(this.speedMs) / 2.6, 0, 1)
        : 0;
    const targetRpm =
      this.driveMode === 'N'
        ? spec.idleRpm + throttleCmd * 1150
        : Math.max(spec.idleRpm + throttleCmd * 520 * launchSlip, coupledRpm);

    this.engineRpm = damp(this.engineRpm, clamp(targetRpm, spec.idleRpm, spec.maxRpm + 80), 11, dt);

    // Automatic 6-speed mountain transmission shift scheduler
    if (this.transmissionMode === 'auto' && this.driveMode === 'D' && this.shiftCooldown <= 0) {
      const uphillGrade = Math.sin(input.terrainPitchRad);
      // Shift later under heavy throttle or steep uphill climb to stay in peak diesel torque
      const upshiftRpm =
        1580 + throttleCmd * 260 + clamp(uphillGrade * 1100, 0, 180);
      const downshiftRpm =
        1000 + throttleCmd * 220 + clamp(uphillGrade * 1350, 0, 240);

      // Compute what RPM would be in the next gear before shifting so we don't lug or hunt
      if (this.currentGear < 6 && this.engineRpm > upshiftRpm) {
        const nextRatio = spec.gearRatios[this.currentGear] * spec.finalDriveRatio;
        const projectedNextRpm = wheelRpm * nextRatio;
        if (projectedNextRpm > 1060) {
          this.currentGear += 1;
          this.shiftCutTimer = 0.2;
          this.shiftCooldown = 0.72;
          gearChanged = true;
        }
      } else if (this.currentGear > 1 && coupledRpm < downshiftRpm) {
        const prevRatio = spec.gearRatios[this.currentGear - 2] * spec.finalDriveRatio;
        const projectedPrevRpm = wheelRpm * prevRatio;
        if (projectedPrevRpm < spec.maxRpm - 140) {
          this.currentGear -= 1;
          this.shiftCutTimer = 0.16;
          this.shiftCooldown = 0.55;
          gearChanged = true;
        }
      }
    }

    // Road speed governor (smoothly governs flat-road drive power at 80 km/h)
    const speedKmhForward = this.speedMs * 3.6;
    let governorFactor = 1.0;
    if (this.driveMode === 'D' && speedKmhForward > spec.governedSpeedKmh - 2.0) {
      governorFactor = clamp((spec.governedSpeedKmh + 0.6 - speedKmhForward) / 2.6, 0, 1);
    } else if (this.driveMode === 'R' && -speedKmhForward > 17) {
      governorFactor = clamp((18.5 + speedKmhForward) / 1.5, 0, 1);
    }

    // Fuel availability
    const hasFuel = this.fuelLiters > 0.01;
    const effectiveThrottle =
      hasFuel && this.shiftCutTimer <= 0 ? throttleCmd * governorFactor : 0;

    // Engine Tractive Force at wheels
    let tractiveForceN = 0;
    let engineBrakingForceN = 0;
    const maxTireForceN = mass * g * tireGrip * 0.72;

    if (totalRatio > 0) {
      if (effectiveThrottle > 0.01) {
        const torqueNm = evaluateDieselTorqueNm(this.engineRpm) * effectiveThrottle;
        const rawWheelForce = (torqueNm * totalRatio * spec.drivetrainEfficiency) / spec.wheelRadiusM;
        const dir = this.driveMode === 'R' ? -1 : 1;
        tractiveForceN = dir * Math.min(rawWheelForce, maxTireForceN);
      } else if (Math.abs(this.speedMs) > 0.8) {
        // Diesel compression engine braking when off-throttle (stronger in lower gears!)
        const compressionTorqueNm = 160 + Math.max(0, (this.engineRpm - spec.idleRpm) / 1500) * 380;
        engineBrakingForceN =
          (compressionTorqueNm * totalRatio * 0.82) / spec.wheelRadiusM;
      }
    }

    // 2-Stage Exhaust Brake / Hydraulic Retarder (works only when moving forward & off throttle)
    let retarderForceN = 0;
    let retarderActiveRatio = 0;
    if (
      this.retarderLevel > 0 &&
      this.speedMs > 1.8 &&
      effectiveThrottle < 0.08 &&
      this.driveMode === 'D'
    ) {
      const speedRamp = clamp((this.speedMs - 1.8) / 5.5, 0, 1);
      retarderForceN = spec.retarderForceN[this.retarderLevel] * speedRamp;
      retarderActiveRatio = (this.retarderLevel / 2) * speedRamp;
    }

    // Brake Drum Thermal Model & Brake Fade
    this.brakeFade = clamp((this.brakeTempC - 295) / 235, 0, 0.58);
    const brakeEfficiency = 1 - this.brakeFade;

    const parkingActive = this.parkingBrakeLatched || input.handbrakeHeld || input.doorsOpen;
    let serviceBrakeForceN = 0;
    if (serviceBrakeCmd > 0.01) {
      serviceBrakeForceN =
        spec.maxServiceBrakeForceN * serviceBrakeCmd * brakeEfficiency * clamp(tireGrip / 0.85, 0.55, 1.0);
    }
    const parkingForceN = parkingActive ? spec.parkingBrakeForceN * clamp(tireGrip, 0.5, 1.0) : 0;

    // Dissipated thermal energy heats service brake drums; airflow cools them
    const brakingPowerKw = (serviceBrakeForceN * Math.abs(this.speedMs)) / 1000;
    const heatGainPerSec = brakingPowerKw * 0.088;
    const airflowCooling = (0.018 + Math.abs(this.speedMs) * 0.0024) * (this.brakeTempC - 45);
    this.brakeTempC = clamp(this.brakeTempC + (heatGainPerSec - airflowCooling) * dt, 45, 560);

    // Engine load, fuel consumption & coolant temperature
    this.engineLoad = clamp(effectiveThrottle * (0.45 + 0.55 * (this.engineRpm / spec.maxRpm)), 0, 1);
    const fuelRateLPerSec = (0.0012 + this.engineLoad * 0.0135) * (hasFuel ? 1 : 0);
    this.fuelLiters = Math.max(0, this.fuelLiters - fuelRateLPerSec * dt);

    const uphillLoadHeat = Math.max(0, Math.sin(input.terrainPitchRad)) * this.engineLoad * 18;
    const targetEngineTemp = 82 + this.engineLoad * 11 + uphillLoadHeat;
    this.engineTempC = damp(this.engineTempC, clamp(targetEngineTemp, 78, 114), 0.16, dt);

    // Gravity along road slope + Aerodynamic Drag + Rolling Resistance
    const gravityForceN = -mass * g * Math.sin(input.terrainPitchRad);
    const aeroDragN =
      0.5 * 1.225 * spec.dragCoefficient * spec.frontalAreaM2 * this.speedMs * Math.abs(this.speedMs);
    const crr = input.offRoad ? spec.rollingResistanceGravel : spec.rollingResistanceAsphalt;
    const rollingForceN = mass * g * Math.cos(input.terrainPitchRad) * crr;

    // Combine driving & passive forces
    const passiveResistN =
      Math.abs(this.speedMs) > 0.04
        ? Math.sign(this.speedMs) * (rollingForceN + Math.abs(aeroDragN))
        : 0;
    const activeBrakeTotalN = Math.min(
      serviceBrakeForceN + parkingForceN + engineBrakingForceN + retarderForceN,
      maxTireForceN * 1.15,
    );

    const netDriveForceN = tractiveForceN + gravityForceN - passiveResistN;
    this.speedMs += (netDriveForceN / mass) * dt;

    // Apply opposing braking force cleanly without flipping velocity sign
    let airBrakeHissTriggered = false;
    const brakingHard = (serviceBrakeCmd > 0.55 || input.handbrakeHeld) && Math.abs(prevSpeed) > 6.5;

    if (activeBrakeTotalN > 0) {
      const brakeDeltaV = (activeBrakeTotalN / mass) * dt;
      if (Math.abs(this.speedMs) <= brakeDeltaV) {
        if (Math.abs(prevSpeed) > 1.8 && (serviceBrakeCmd > 0.1 || parkingActive)) {
          airBrakeHissTriggered = true;
        }
        this.speedMs = 0;
      } else {
        this.speedMs -= Math.sign(this.speedMs) * brakeDeltaV;
      }
    }

    // Hill-hold anti-creep when parking brake / doors / service brake held at standstill
    if (
      Math.abs(this.speedMs) < 0.18 &&
      effectiveThrottle < 0.05 &&
      (parkingActive || serviceBrakeCmd > 0.1)
    ) {
      this.speedMs = 0;
    }

    // Hard physical sanity clamp (downhill overspeed possible above 80 km/h if driver ignores brakes!)
    this.speedMs = clamp(this.speedMs, -7.0, 29.5);

    // Track air-brake release hiss when coming off heavy braking
    if (!brakingHard && this.wasBrakingAboveThreshold && Math.abs(this.speedMs) < 4.5) {
      airBrakeHissTriggered = true;
    }
    this.wasBrakingAboveThreshold = brakingHard;

    // Speed-sensitive heavy coach steering (tight low-speed lock for hairpins, composed at 80 km/h)
    const speedAbs = Math.abs(this.speedMs);
    const maxSteer =
      0.58 - clamp(speedAbs / 22.22, 0, 1) * 0.34; // 0.58 rad (~33 deg) low speed -> 0.24 rad (~14 deg) at 80 km/h
    const steerTarget = clamp(input.steerInput, -1, 1) * maxSteer;
    const steerLambda = Math.abs(steerTarget) < 0.01 ? 7.2 : 5.2;
    this.steerAngleRad = damp(this.steerAngleRad, steerTarget, steerLambda, dt);

    // Bicycle model yaw rate with tire-grip understeer limiting
    let yawRateRadS = 0;
    let lateralG = 0;
    if (speedAbs > 0.04) {
      const idealYawRate = (this.speedMs / spec.wheelbaseM) * Math.tan(this.steerAngleRad);
      const maxLateralAccel = g * tireGrip * 0.62;
      const maxYawRate = maxLateralAccel / Math.max(2.5, speedAbs);
      yawRateRadS = clamp(idealYawRate, -maxYawRate, maxYawRate);
      lateralG = Math.abs(this.speedMs * yawRateRadS) / g;
    }

    // Wheel rotation
    this.wheelSpinRad += (this.speedMs * dt) / spec.wheelRadiusM;

    // Weight-transfer spring-damper suspension (scaled by total coach mass)
    const accelMs2 = (this.speedMs - prevSpeed) / dt;
    const longitudinalG = accelMs2 / g;
    const massRatio = mass / spec.curbMassKg;

    const targetSuspPitch = clamp(-longitudinalG * 0.058 * massRatio, -0.065, 0.065);
    const targetSuspRoll = clamp(
      (this.speedMs * yawRateRadS) * 0.0145 * massRatio,
      -0.092,
      0.092,
    );
    const roadBumpTarget = input.offRoad
      ? Math.sin(this.wheelSpinRad * 2.9) * Math.min(0.055, speedAbs * 0.006)
      : 0;

    this.suspPitchVel += ((targetSuspPitch - this.suspPitch) * 26 - this.suspPitchVel * 5.8) * dt;
    this.suspPitch += this.suspPitchVel * dt;

    this.suspRollVel += ((targetSuspRoll - this.suspRoll) * 24 - this.suspRollVel * 5.4) * dt;
    this.suspRoll += this.suspRollVel * dt;

    this.suspHeaveVel += ((roadBumpTarget - this.suspHeave) * 42 - this.suspHeaveVel * 7.5) * dt;
    this.suspHeave += this.suspHeaveVel * dt;

    return {
      speedMs: this.speedMs,
      speedKmh: Math.abs(this.speedMs) * 3.6,
      yawRateRadS,
      accelMs2,
      lateralG,
      longitudinalG,
      brakingHard,
      airBrakeHissTriggered,
      gearChanged,
      retarderActiveRatio,
      brakeFade: this.brakeFade,
    };
  }
}
