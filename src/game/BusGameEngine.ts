import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createBusModel, type BusVisualRig } from './busModel';
import { getRouteById } from './routes';
import { BusSoundEngine } from './soundEngine';
import { createMountainWorld, type MountainWorld, type RoadQueryResult } from './terrain';
import type {
  CameraMode,
  GamePhase,
  HudTelemetry,
  RouteDefinition,
  RouteId,
  RouteSummary,
  TouchControlState,
} from './types';

// Pre-allocated math helpers at module scope (zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _dummy = new THREE.Object3D();

interface Particle {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

export interface EngineCallbacks {
  onTelemetry: (telemetry: HudTelemetry) => void;
  onPhaseChange: (phase: GamePhase, summary?: RouteSummary) => void;
  onMutedChange: (muted: boolean) => void;
}

const BEST_SCORE_STORAGE_KEY = 'crestline_express_best_v1';

function readBestScores(): Record<string, number> {
  try {
    const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

function saveBestScore(routeId: RouteId, score: number): { isNewBest: boolean; bestScore: number } {
  const scores = readBestScores();
  const prev = scores[routeId] ?? 0;
  if (score > prev) {
    scores[routeId] = score;
    try {
      localStorage.setItem(BEST_SCORE_STORAGE_KEY, JSON.stringify(scores));
    } catch {
      // Ignore storage quota errors
    }
    return { isNewBest: true, bestScore: score };
  }
  return { isNewBest: false, bestScore: prev };
}

export class BusGameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;

  private sound = new BusSoundEngine();
  private bus: BusVisualRig;
  private world: MountainWorld | null = null;
  private currentRoute: RouteDefinition;

  // Pooled exhaust & gravel dust particles
  private particleMesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private particleSpawnTimer = 0;

  // Game loop state
  private frameId = 0;
  private destroyed = false;
  private contextLost = false;
  private lastTimestamp = 0;
  private clockElapsed = 0;
  private telemetryAccum = 0;

  // Game phase & shift metrics
  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'chase';
  private elapsedShiftSec = 0;
  private comfort = 100;
  private hull = 100;
  private passengersOnboard = 4; // Initial depot riders
  private passengersDelivered = 0;
  private headlightsOn = false;
  private doorsOpen = false;
  private doorAnim = 0; // 0 closed .. 1 open
  private activeBoardingStopIdx = -1;
  private boardingTimer = 0;
  private readonly boardingDuration = 2.6;
  private hazardWarning = '';
  private hazardWarningTimer = 0;

  // Vehicle physics state
  private busPos = new THREE.Vector3();
  private busYaw = 0;
  private busSpeed = 0; // m/s (positive forward)
  private steerAngle = 0; // radians
  private wheelSpin = 0;
  private terrainPitch = 0;
  private terrainRoll = 0;
  private suspPitch = 0;
  private suspPitchVel = 0;
  private suspRoll = 0;
  private suspRollVel = 0;
  private engineRpm = 0.2;
  private currentGear = 'N';
  private offRoad = false;
  private wasBrakingHard = false;
  private impactCooldown = 0;
  private hitstopTimer = 0;
  private cameraShake = 0;

  // Smooth camera state
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private titleOrbitAngle = 0.65;

  // Reusable road query struct
  private roadQuery: RoadQueryResult = {
    sampleIndex: 0,
    t: 0,
    distAlongRoad: 0,
    signedLateral: 0,
    absLateral: 0,
    roadY: 0,
    grade: 0,
    curvature: 0,
    closestPoint: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0),
  };

  // Input state (held keys separated from edge actions)
  private heldKeys = new Set<string>();
  private touchState: TouchControlState = { throttle: false, brake: false, left: false, right: false };

  constructor(container: HTMLElement, initialRouteId: RouteId, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentRoute = getRouteById(initialRouteId);

    // 1. Software WebGL detection from GPU renderer string (Three.js skill directive)
    this.isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer configuration
    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // 3. Scene & Studio RoomEnvironment reflections
    const scene = new THREE.Scene();
    this.scene = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = this.envRT.texture;
    pmrem.dispose();

    // 4. Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.2, 1900);

    // 5. Warm/Cool Alpine 3-Point Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0x9ec5e8, 0x4b533b, 0.85);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe4b8, 2.0);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 190;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    this.rimLight.position.set(-60, 45, 70);
    scene.add(this.rimLight);

    // 6. Composite 3D Coach Model
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.bus = createBusModel(maxAniso, this.isSoftwareGl);
    scene.add(this.bus.root);

    // 7. Pooled Exhaust & Gravel Dust Particle InstancedMesh
    const pCount = 48;
    const pGeo = new THREE.DodecahedronGeometry(0.28, 0);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xd6cfc2,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.52,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, pCount);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < pCount; i++) {
      this.particles.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      _dummy.position.set(0, -500, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.particleMesh);

    // 8. Build Initial Route World
    this.loadRoute(initialRouteId);

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      renderer.compile(scene, this.camera);
    }

    // 9. Attach Listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
    renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    // Start loop
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  public loadRoute(routeId: RouteId): void {
    this.currentRoute = getRouteById(routeId);

    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
      this.world = null;
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.world = createMountainWorld(this.currentRoute, maxAniso, this.isSoftwareGl);
    this.scene.add(this.world.group);

    // Update sky/fog/sun lighting to match the alpine route atmosphere
    this.scene.background = new THREE.Color(this.currentRoute.fogHex);
    this.scene.fog = new THREE.FogExp2(this.currentRoute.fogHex, this.currentRoute.fogDensity);
    this.sunLight.color.setHex(this.currentRoute.sunColorHex);

    this.resetBusToStart();
    this.emitTelemetry();
  }

  public startRoute(): void {
    this.sound.unlock();
    this.resetBusToStart();
    this.phase = 'playing';
    this.callbacks.onPhaseChange('playing');
    this.emitTelemetry();
  }

  public restartRoute(): void {
    this.sound.unlock();
    this.loadRoute(this.currentRoute.id);
    this.phase = 'playing';
    this.callbacks.onPhaseChange('playing');
    this.emitTelemetry();
  }

  public returnToTitle(): void {
    this.sound.setHorn(false);
    this.loadRoute(this.currentRoute.id);
    this.phase = 'title';
    this.callbacks.onPhaseChange('title');
    this.emitTelemetry();
  }

  public setPaused(paused: boolean): void {
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    this.phase = paused ? 'paused' : 'playing';
    if (paused) {
      this.heldKeys.clear();
      this.sound.setHorn(false);
    }
    this.callbacks.onPhaseChange(this.phase);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'cockpit', 'hood'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.emitTelemetry();
  }

  public toggleHeadlights(): void {
    this.headlightsOn = !this.headlightsOn;
    this.bus.headlightLeft.intensity = this.headlightsOn ? 95 : 0;
    this.bus.headlightRight.intensity = this.headlightsOn ? 95 : 0;
    this.bus.headlightMat.emissiveIntensity = this.headlightsOn ? 3.2 : 1.4;
    this.emitTelemetry();
  }

  public toggleDoors(): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    if (Math.abs(this.busSpeed) > 1.2) {
      this.showWarning('Slow to a stop before opening doors', 2.0);
      return;
    }
    this.doorsOpen = !this.doorsOpen;
    this.sound.playDoorChime(this.doorsOpen);
    if (!this.doorsOpen) {
      this.activeBoardingStopIdx = -1;
      this.boardingTimer = 0;
    }
    this.emitTelemetry();
  }

  public toggleMute(): void {
    this.sound.unlock();
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    this.callbacks.onMutedChange(next);
  }

  public triggerHorn(active: boolean): void {
    if (this.phase !== 'playing') return;
    this.sound.unlock();
    this.sound.setHorn(active);
  }

  public recoverToRoad(): void {
    if (!this.world || this.phase !== 'playing') return;
    const q = this.world.queryRoad(this.busPos.x, this.busPos.z, this.roadQuery);
    this.busPos.set(q.closestPoint.x, q.roadY, q.closestPoint.z);
    this.busYaw = Math.atan2(-q.tangent.x, -q.tangent.z);
    this.busSpeed = 0;
    this.steerAngle = 0;
    this.suspPitch = 0;
    this.suspRoll = 0;
    this.comfort = Math.max(0, this.comfort - 5);
    this.showWarning('Coach recovered to road center (-5% comfort)', 2.4);
    this.updateBusTransform(0.016);
    this.emitTelemetry();
  }

  public setTouchControl(key: keyof TouchControlState, active: boolean): void {
    this.sound.unlock();
    this.touchState[key] = active;
  }

  private resetBusToStart(): void {
    if (!this.world) return;
    const startSample = this.world.samples[3];
    this.busPos.copy(startSample.pos);
    // Offset slightly into right travel lane
    this.busPos.x += startSample.right.x * 1.9;
    this.busPos.z += startSample.right.z * 1.9;
    this.busPos.y = this.world.terrainHeightAt(this.busPos.x, this.busPos.z);

    // Bus model faces -Z in local space; align -Z with road tangent
    this.busYaw = Math.atan2(-startSample.tangent.x, -startSample.tangent.z);
    this.busSpeed = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.suspPitch = 0;
    this.suspPitchVel = 0;
    this.suspRoll = 0;
    this.suspRollVel = 0;
    this.engineRpm = 0.2;
    this.currentGear = '1';
    this.elapsedShiftSec = 0;
    this.comfort = 100;
    this.hull = 100;
    this.passengersOnboard = 4;
    this.passengersDelivered = 0;
    this.doorsOpen = false;
    this.doorAnim = 0;
    this.activeBoardingStopIdx = -1;
    this.boardingTimer = 0;
    this.hazardWarning = '';
    this.hazardWarningTimer = 0;
    this.hitstopTimer = 0;
    this.cameraShake = 0;

    // Reset all stops & passengers
    for (const st of this.world.stops) {
      st.completed = false;
      for (const pm of st.passengerMeshes) {
        pm.visible = true;
      }
    }

    this.updateBusTransform(0.016);

    // Snap camera smoothly behind bus right on reset
    const sinY = Math.sin(this.busYaw);
    const cosY = Math.cos(this.busYaw);
    this.camPos.set(this.busPos.x + sinY * 14, this.busPos.y + 6.5, this.busPos.z + cosY * 14);
    this.camLook.set(this.busPos.x - sinY * 6, this.busPos.y + 2.2, this.busPos.z - cosY * 6);
  }

  private showWarning(msg: string, duration = 2.2): void {
    this.hazardWarning = msg;
    this.hazardWarningTimer = duration;
  }

  private scheduleNextFrame(): void {
    if (this.destroyed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.destroyed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (!this.contextLost) {
      this.clockElapsed += dt;

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else if (this.phase === 'playing') {
        this.stepSimulation(dt);
      } else if (this.phase === 'title') {
        this.stepTitleCamera(dt);
        this.sound.updateEngine(0.16, 0, 0, false, false);
      } else {
        this.sound.updateEngine(0.16, 0, 0, false, false);
      }

      if (this.world) {
        this.world.update(this.clockElapsed, this.busPos);
      }

      this.updateSunFollow();
      this.updateParticles(dt);
      this.renderer.render(this.scene, this.camera);

      this.telemetryAccum += dt;
      if (this.telemetryAccum >= 0.065) {
        this.telemetryAccum = 0;
        this.emitTelemetry();
      }
    }

    this.scheduleNextFrame();
  }

  private stepTitleCamera(dt: number): void {
    this.titleOrbitAngle += dt * 0.16;
    const radius = 13.8;
    const cx = this.busPos.x + Math.sin(this.titleOrbitAngle) * radius;
    const cz = this.busPos.z + Math.cos(this.titleOrbitAngle) * radius;
    const cy = this.busPos.y + 4.3 + Math.sin(this.titleOrbitAngle * 0.7) * 0.85;

    this.camera.position.set(cx, cy, cz);
    // Offset look target slightly left so the bus frames cleanly on the right-center opposite the title lockup
    this.camera.lookAt(this.busPos.x - 1.2, this.busPos.y + 1.85, this.busPos.z - 1.5);
    if (this.camera.fov !== 48) {
      this.camera.fov = 48;
      this.camera.updateProjectionMatrix();
    }
  }

  private stepSimulation(dt: number): void {
    if (!this.world) return;

    this.elapsedShiftSec += dt;
    if (this.impactCooldown > 0) this.impactCooldown -= dt;
    if (this.hazardWarningTimer > 0) {
      this.hazardWarningTimer -= dt;
      if (this.hazardWarningTimer <= 0) this.hazardWarning = '';
    }

    // Time limit check
    if (this.elapsedShiftSec >= this.currentRoute.timeLimitSec) {
      this.finishRoute(false, 'Shift schedule expired before reaching the summit.');
      return;
    }

    // Gather continuous inputs
    let throttleInput = (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') || this.touchState.throttle) ? 1 : 0;
    const reverseBrakeInput = (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') || this.touchState.brake) ? 1 : 0;
    const handbrake = this.heldKeys.has('Space');
    const steerLeft = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') || this.touchState.left;
    const steerRight = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') || this.touchState.right;
    const hornActive = this.heldKeys.has('KeyH');
    this.sound.setHorn(hornActive);

    // Door interlock: auto-close if boarding is finished & driver hits throttle; block drive while boarding
    if (this.doorsOpen) {
      if (this.activeBoardingStopIdx >= 0) {
        throttleInput = 0;
      } else if (throttleInput > 0) {
        this.doorsOpen = false;
        this.sound.playDoorChime(false);
      }
    }

    // Steering response with speed-sensitive authority for smooth mountain switchbacks
    const speedAbs = Math.abs(this.busSpeed);
    const maxSteer = THREE.MathUtils.lerp(0.56, 0.28, Math.min(1, speedAbs / 20));
    const steerTarget = (steerLeft ? 1 : 0) * maxSteer - (steerRight ? 1 : 0) * maxSteer;
    const steerLambda = steerTarget === 0 ? 7.5 : 5.8;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, steerTarget, steerLambda, dt);

    // Compute longitudinal slope gravity force along bus heading
    // terrainPitch > 0 means nose pitched UP (climbing uphill)
    const slopeGravity = -9.81 * Math.sin(this.terrainPitch) * 0.92;

    // Engine & Brake Forces (calibrated for weighty, satisfying mountain coach feel)
    let driveAccel = 0;
    let brakeDecel = 0;

    if (this.doorsOpen) {
      brakeDecel = 14;
    } else if (handbrake) {
      brakeDecel = 13.5;
    } else if (reverseBrakeInput > 0) {
      if (this.busSpeed > 0.6) {
        brakeDecel = 11.2;
      } else {
        // Reverse gear
        driveAccel = -3.8;
      }
    } else if (throttleInput > 0) {
      // Strong low-gear diesel hill torque tapering smoothly toward top speed (~68 km/h = 18.9 m/s)
      const topSpeed = 19.2;
      const speedFactor = Math.max(0, 1 - Math.max(0, this.busSpeed) / topSpeed);
      const lowGearBoost = this.busSpeed < 7 ? 1.32 : 1.0;
      driveAccel = (5.4 * lowGearBoost) * (0.28 + 0.72 * speedFactor);
    }

    // Rolling resistance, aerodynamic drag, and off-road gravel drag
    const dragCoeff = this.offRoad ? 0.042 : 0.011;
    const rollingDrag = this.offRoad ? 1.85 : 0.32;
    const netDrag = -Math.sign(this.busSpeed) * (rollingDrag + dragCoeff * this.busSpeed * this.busSpeed);

    // Apply acceleration + slope gravity
    const prevSpeed = this.busSpeed;
    this.busSpeed += (driveAccel + slopeGravity + (speedAbs > 0.05 ? netDrag : 0)) * dt;

    // Apply service/handbrake decel without flipping velocity sign
    if (brakeDecel > 0) {
      if (Math.abs(this.busSpeed) <= brakeDecel * dt) {
        if (Math.abs(prevSpeed) > 2.2) {
          this.sound.playAirBrakeHiss();
        }
        this.busSpeed = 0;
      } else {
        this.busSpeed -= Math.sign(this.busSpeed) * brakeDecel * dt;
      }
    }

    // Gentle hill-hold anti-creep when nearly stopped on a hill with no throttle
    if (throttleInput === 0 && reverseBrakeInput === 0 && Math.abs(this.busSpeed) < 0.25 && brakeDecel > 0) {
      this.busSpeed = 0;
    }

    // Clamp max reverse & extreme downhill overspeed
    this.busSpeed = THREE.MathUtils.clamp(this.busSpeed, -6.5, 25.5);

    // Harsh braking comfort check
    const accelMeasured = (this.busSpeed - prevSpeed) / dt;
    const brakingNow = brakeDecel > 0 && prevSpeed > 1.5;
    if (brakingNow && accelMeasured < -9.2 && speedAbs > 9) {
      this.comfort = Math.max(0, this.comfort - dt * 5.5);
    }
    if (brakingNow && !this.wasBrakingHard && speedAbs > 10) {
      this.wasBrakingHard = true;
    } else if (!brakingNow) {
      this.wasBrakingHard = false;
    }

    // Bicycle model yaw integration (wheelbase = 5.37m)
    const wheelbase = 5.37;
    if (Math.abs(this.busSpeed) > 0.04) {
      const yawRate = (this.busSpeed / wheelbase) * Math.tan(this.steerAngle);
      this.busYaw += yawRate * dt;

      // Lateral G comfort check on fast hairpins
      const lateralG = Math.abs(this.busSpeed * yawRate) / 9.81;
      if (lateralG > 0.48) {
        this.comfort = Math.max(0, this.comfort - (lateralG - 0.48) * dt * 16);
      }
    }

    // Move bus along forward (-Z local)
    const fwdX = -Math.sin(this.busYaw);
    const fwdZ = -Math.cos(this.busYaw);
    this.busPos.x += fwdX * this.busSpeed * dt;
    this.busPos.z += fwdZ * this.busSpeed * dt;
    this.wheelSpin += (this.busSpeed * dt) / 0.54;

    // Query road alignment, off-road status & guardrail collisions
    const q = this.world.queryRoad(this.busPos.x, this.busPos.z, this.roadQuery);

    // Check if near a right-side bus stop pull-off pocket (widens allowed lateral right margin)
    let nearStopPocket = false;
    for (let i = 0; i < this.world.stops.length; i++) {
      if (Math.abs(q.distAlongRoad - this.world.stops[i].distAlongRoad) < 22) {
        nearStopPocket = true;
        break;
      }
    }

    const maxLeftLateral = this.world.guardrailLateral - 1.35;
    const maxRightLateral = nearStopPocket ? 7.6 : this.world.guardrailLateral - 1.35;

    this.offRoad =
      q.signedLateral < -(this.world.roadHalfWidth - 0.55) ||
      (!nearStopPocket && q.signedLateral > this.world.roadHalfWidth - 0.55) ||
      (nearStopPocket && q.signedLateral > 7.1);

    if (this.offRoad && speedAbs > 4) {
      this.comfort = Math.max(0, this.comfort - dt * 2.4);
    }

    // Solid guardrail collision & deflection
    let hitWall = false;
    let clampedLateral = q.signedLateral;
    if (q.signedLateral < -maxLeftLateral) {
      clampedLateral = -maxLeftLateral;
      hitWall = true;
    } else if (q.signedLateral > maxRightLateral) {
      clampedLateral = maxRightLateral;
      hitWall = true;
    }

    if (hitWall) {
      this.busPos.x = q.closestPoint.x + q.right.x * clampedLateral;
      this.busPos.z = q.closestPoint.z + q.right.z * clampedLateral;

      const impactSpeed = Math.abs(this.busSpeed);
      this.busSpeed *= 0.62;
      // Gently align bus yaw slightly back toward road tangent
      const roadYaw = Math.atan2(-q.tangent.x, -q.tangent.z);
      let diff = roadYaw - this.busYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.busYaw += diff * 0.22;

      if (this.impactCooldown <= 0 && impactSpeed > 2.2) {
        this.impactCooldown = 0.45;
        const severity = Math.min(1, impactSpeed / 16);
        this.hull = Math.max(0, this.hull - (4 + severity * 14));
        this.comfort = Math.max(0, this.comfort - (5 + severity * 14));
        this.cameraShake = Math.min(0.65, 0.18 + severity * 0.45);
        if (severity > 0.45) {
          this.hitstopTimer = 0.045; // crisp 45ms impact hitstop
        }
        this.sound.playImpact(severity);
        this.showWarning('Guardrail scrape! Mind the cliff edge', 2.0);

        if (this.hull <= 0) {
          this.finishRoute(false, 'Coach hull integrity dropped to zero after guardrail impacts.');
          return;
        }
      }
    }

    // End-of-road boundary clamp at Valley Depot start & Summit end
    if (q.sampleIndex <= 1 && this.busSpeed < 0) {
      this.busSpeed = 0;
    }
    if (q.sampleIndex >= this.world.samples.length - 2 && this.busSpeed > 0) {
      this.busSpeed = 0;
    }

    // 6-speed automatic mountain transmission + RPM calculation
    const speedKmh = Math.abs(this.busSpeed) * 3.6;
    if (this.busSpeed < -0.2) {
      this.currentGear = 'R';
      this.engineRpm = THREE.MathUtils.clamp(0.22 + (speedKmh / 24) * 0.72, 0.2, 0.96);
    } else if (speedKmh < 0.5 && throttleInput === 0) {
      this.currentGear = 'N';
      this.engineRpm = THREE.MathUtils.damp(this.engineRpm, 0.18, 6, dt);
    } else {
      const gearBounds = [0, 14, 26, 38, 50, 62, 85];
      let g = 1;
      for (let i = 1; i <= 6; i++) {
        if (speedKmh >= gearBounds[i - 1]) g = i;
      }
      // Downshift 1 gear when climbing steep grades under load
      if (q.grade > 0.08 && g > 1 && throttleInput > 0) {
        g = Math.max(1, g - 1);
      }
      this.currentGear = String(g);
      const low = gearBounds[g - 1];
      const high = gearBounds[g];
      const gearProgress = THREE.MathUtils.clamp((speedKmh - low) / Math.max(8, high - low), 0, 1);
      const targetRpm = 0.28 + gearProgress * 0.62 + (throttleInput > 0 ? 0.08 : 0);
      this.engineRpm = THREE.MathUtils.damp(this.engineRpm, Math.min(0.98, targetRpm), 8, dt);
    }

    // Suspension pitch & roll spring physics
    const targetSuspPitch = THREE.MathUtils.clamp(-accelMeasured * 0.0085, -0.055, 0.055);
    const targetSuspRoll = THREE.MathUtils.clamp(this.steerAngle * this.busSpeed * 0.011, -0.085, 0.085);
    this.suspPitchVel += ((targetSuspPitch - this.suspPitch) * 32 - this.suspPitchVel * 6.5) * dt;
    this.suspPitch += this.suspPitchVel * dt;
    this.suspRollVel += ((targetSuspRoll - this.suspRoll) * 28 - this.suspRollVel * 6.0) * dt;
    this.suspRoll += this.suspRollVel * dt;

    // Update 3D bus transform grounded on 4-corner hilly terrain
    this.updateBusTransform(dt);

    // Update brake lights & bi-fold passenger door animation
    this.bus.brakeLightMat.emissiveIntensity = (brakeDecel > 0 || this.doorsOpen) ? 2.6 : 0.45;
    this.doorAnim = THREE.MathUtils.damp(this.doorAnim, this.doorsOpen ? 1 : 0, 7.5, dt);
    this.bus.doorLeafFront.position.z = -3.52 - this.doorAnim * 0.42;
    this.bus.doorLeafFront.position.x = 1.28 + this.doorAnim * 0.12;
    this.bus.doorLeafRear.position.z = -3.02 + this.doorAnim * 0.42;
    this.bus.doorLeafRear.position.x = 1.28 + this.doorAnim * 0.12;
    this.bus.doorStepLight.intensity = this.doorAnim * 3.8;

    // Update sound engine
    this.sound.updateEngine(this.engineRpm, throttleInput, speedKmh, this.offRoad, true);

    // Spawn exhaust smoke on steep uphill throttle & dust when off-road
    this.particleSpawnTimer += dt;
    const climbingHard = throttleInput > 0 && (q.grade > 0.05 || speedAbs < 5);
    if ((climbingHard || (this.offRoad && speedAbs > 3)) && this.particleSpawnTimer > 0.09) {
      this.particleSpawnTimer = 0;
      this.bus.exhaustOrigin.getWorldPosition(_v1);
      this.spawnParticle(
        _v1,
        (Math.random() - 0.5) * 0.6,
        0.6 + Math.random() * 0.6,
        (Math.random() - 0.5) * 0.6,
        this.offRoad ? 0.55 : 0.35,
      );
    }

    // Bus Stop Boarding Logic
    this.stepBusStops(dt);

    // Steep grade / hairpin helpful advisory
    if (this.hazardWarningTimer <= 0) {
      if (q.grade < -0.09 && speedKmh > 48) {
        this.hazardWarning = 'Steep descent — feather brakes for curve';
      } else if (Math.abs(q.curvature) > 0.011 && speedKmh > 42) {
        this.hazardWarning = 'Sharp mountain hairpin ahead';
      } else {
        this.hazardWarning = '';
      }
    }

    // Smooth camera update
    this.updateCamera(dt, speedKmh);
  }

  private stepBusStops(dt: number): void {
    if (!this.world) return;

    const speedKmh = Math.abs(this.busSpeed) * 3.6;
    let inBayIdx = -1;

    for (let i = 0; i < this.world.stops.length; i++) {
      const st = this.world.stops[i];
      if (st.completed) continue;
      const dist = Math.hypot(this.busPos.x - st.bayCenter.x, this.busPos.z - st.bayCenter.z);
      if (dist < 8.2) {
        inBayIdx = i;
        break;
      }
    }

    if (inBayIdx >= 0 && this.doorsOpen && speedKmh < 3.5) {
      const st = this.world.stops[inBayIdx];
      this.activeBoardingStopIdx = inBayIdx;
      this.boardingTimer += dt;

      // Visually hide passengers progressively as they board the bus
      const progress = Math.min(1, this.boardingTimer / this.boardingDuration);
      const boardedVis = Math.floor(progress * st.passengerMeshes.length);
      for (let p = 0; p < st.passengerMeshes.length; p++) {
        st.passengerMeshes[p].visible = p >= boardedVis;
      }

      if (this.boardingTimer >= this.boardingDuration) {
        st.completed = true;
        for (const pm of st.passengerMeshes) pm.visible = false;

        const alighted = Math.min(this.passengersOnboard, st.alightingCount);
        this.passengersOnboard = Math.max(0, this.passengersOnboard - alighted) + st.waitingCount;
        this.passengersDelivered += alighted + st.waitingCount;
        this.comfort = Math.min(100, this.comfort + 5);

        this.activeBoardingStopIdx = -1;
        this.boardingTimer = 0;
        this.sound.playBoardingComplete();

        // Check if this is the final summit stop
        const isFinalStop = inBayIdx === this.world.stops.length - 1;
        if (isFinalStop) {
          this.passengersDelivered += this.passengersOnboard;
          this.passengersOnboard = 0;
          this.finishRoute(true);
        } else {
          this.showWarning(`Departing ${st.name} — Press W to close doors & continue`, 3.0);
        }
      }
    } else if (this.activeBoardingStopIdx >= 0 && (!this.doorsOpen || inBayIdx < 0)) {
      this.activeBoardingStopIdx = -1;
      this.boardingTimer = 0;
    }
  }

  private finishRoute(victory: boolean, reason?: string): void {
    this.sound.setHorn(false);
    this.heldKeys.clear();
    const completedStops = this.world ? this.world.stops.filter((s) => s.completed).length : 0;
    const totalStops = this.world ? this.world.stops.length : 0;

    const timeBonus = Math.max(0, Math.round((this.currentRoute.timeLimitSec - this.elapsedShiftSec) * 8));
    const score = Math.round(
      completedStops * 600 +
      this.passengersDelivered * 45 +
      this.comfort * 14 +
      this.hull * 10 +
      (victory ? timeBonus : 0),
    );

    let grade: 'S' | 'A' | 'B' | 'C' = 'C';
    if (victory && completedStops === totalStops && this.comfort >= 85 && this.hull >= 85) {
      grade = 'S';
    } else if (victory && this.comfort >= 70 && this.hull >= 70) {
      grade = 'A';
    } else if (victory) {
      grade = 'B';
    }

    const best = victory ? saveBestScore(this.currentRoute.id, score) : { isNewBest: false, bestScore: readBestScores()[this.currentRoute.id] ?? 0 };

    const summary: RouteSummary = {
      routeId: this.currentRoute.id,
      routeName: this.currentRoute.name,
      elapsedSec: this.elapsedShiftSec,
      timeLimitSec: this.currentRoute.timeLimitSec,
      passengersDelivered: this.passengersDelivered,
      comfort: Math.round(this.comfort),
      hull: Math.round(this.hull),
      completedStops,
      totalStops,
      score,
      grade,
      isNewBest: best.isNewBest,
      bestScore: best.bestScore,
      reason,
    };

    this.phase = victory ? 'victory' : 'gameover';
    this.callbacks.onPhaseChange(this.phase, summary);
    this.emitTelemetry();
  }

  private updateBusTransform(dt: number): void {
    if (!this.world) return;

    const sinY = Math.sin(this.busYaw);
    const cosY = Math.cos(this.busYaw);
    // Forward vector is (-sinY, -cosY), Right vector is (cosY, -sinY)
    const fwdX = -sinY;
    const fwdZ = -cosY;
    const rgtX = cosY;
    const rgtZ = -sinY;

    // Sample terrain height at 4 wheel contact patches
    const halfLen = 2.75;
    const halfWid = 1.1;
    const hFL = this.world.terrainHeightAt(this.busPos.x + fwdX * halfLen - rgtX * halfWid, this.busPos.z + fwdZ * halfLen - rgtZ * halfWid);
    const hFR = this.world.terrainHeightAt(this.busPos.x + fwdX * halfLen + rgtX * halfWid, this.busPos.z + fwdZ * halfLen + rgtZ * halfWid);
    const hRL = this.world.terrainHeightAt(this.busPos.x - fwdX * halfLen - rgtX * halfWid, this.busPos.z - fwdZ * halfLen - rgtZ * halfWid);
    const hRR = this.world.terrainHeightAt(this.busPos.x - fwdX * halfLen + rgtX * halfWid, this.busPos.z - fwdZ * halfLen + rgtZ * halfWid);

    const avgY = (hFL + hFR + hRL + hRR) * 0.25;
    const frontAvg = (hFL + hFR) * 0.5;
    const rearAvg = (hRL + hRR) * 0.5;
    const leftAvg = (hFL + hRL) * 0.5;
    const rightAvg = (hFR + hRR) * 0.5;

    const targetPitch = Math.atan2(frontAvg - rearAvg, halfLen * 2);
    const targetRoll = Math.atan2(leftAvg - rightAvg, halfWid * 2);

    this.busPos.y = avgY + 0.04;
    this.terrainPitch = THREE.MathUtils.damp(this.terrainPitch, targetPitch, 14, dt);
    this.terrainRoll = THREE.MathUtils.damp(this.terrainRoll, targetRoll, 14, dt);

    // Apply grounded transform to root
    this.bus.root.position.copy(this.busPos);
    _euler.set(this.terrainPitch, this.busYaw, this.terrainRoll, 'YXZ');
    this.bus.root.quaternion.setFromEuler(_euler);

    // Apply spring suspension tilt to upper bodyGroup
    this.bus.bodyGroup.rotation.x = this.suspPitch;
    this.bus.bodyGroup.rotation.z = this.suspRoll;

    // Steer front wheels & spin all 4 wheels + cockpit steering wheel
    this.bus.frontLeftPivot.rotation.y = this.steerAngle;
    this.bus.frontRightPivot.rotation.y = this.steerAngle;
    this.bus.steeringWheel.rotation.z = this.steerAngle * 3.4;

    for (let i = 0; i < this.bus.wheelMeshes.length; i++) {
      this.bus.wheelMeshes[i].rotation.x = -this.wheelSpin;
    }
  }

  private updateCamera(dt: number, speedKmh: number): void {
    // Decay camera shake
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 7.5, dt);
    const shakeX = (Math.random() - 0.5) * this.cameraShake;
    const shakeY = (Math.random() - 0.5) * this.cameraShake * 0.7;

    if (this.cameraMode === 'cockpit') {
      this.bus.cockpitAnchor.getWorldPosition(_camTargetPos);
      const sinY = Math.sin(this.busYaw);
      const cosY = Math.cos(this.busYaw);
      _camTargetLook.set(
        _camTargetPos.x - sinY * 26,
        _camTargetPos.y + Math.sin(this.terrainPitch) * 24 - 1.1,
        _camTargetPos.z - cosY * 26,
      );
      this.camera.position.set(_camTargetPos.x + shakeX * 0.25, _camTargetPos.y + shakeY * 0.25, _camTargetPos.z);
      this.camera.lookAt(_camTargetLook);
      const targetFov = 64;
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    if (this.cameraMode === 'hood') {
      this.bus.hoodAnchor.getWorldPosition(_camTargetPos);
      const sinY = Math.sin(this.busYaw);
      const cosY = Math.cos(this.busYaw);
      _camTargetLook.set(
        _camTargetPos.x - sinY * 32,
        _camTargetPos.y + Math.sin(this.terrainPitch) * 28 - 1.2,
        _camTargetPos.z - cosY * 32,
      );
      this.camera.position.set(_camTargetPos.x + shakeX * 0.25, _camTargetPos.y + shakeY * 0.25, _camTargetPos.z);
      this.camera.lookAt(_camTargetLook);
      const targetFov = 60 + Math.min(6, speedKmh * 0.08);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    // Default smooth third-person chase camera with hill crest look-ahead
    const sinY = Math.sin(this.busYaw);
    const cosY = Math.cos(this.busYaw);
    const backDist = 13.6 + Math.min(2.2, speedKmh * 0.03);
    const camHeight = 5.4 - Math.sin(this.terrainPitch) * 3.8;

    _camTargetPos.set(
      this.busPos.x + sinY * backDist,
      this.busPos.y + Math.max(3.6, camHeight),
      this.busPos.z + cosY * backDist,
    );

    // Keep chase camera cleanly above hills behind the bus
    if (this.world) {
      const groundUnderCam = this.world.terrainHeightAt(_camTargetPos.x, _camTargetPos.z);
      if (_camTargetPos.y < groundUnderCam + 2.4) {
        _camTargetPos.y = groundUnderCam + 2.4;
      }
    }

    _camTargetLook.set(
      this.busPos.x - sinY * 11,
      this.busPos.y + 2.2 + Math.sin(this.terrainPitch) * 7.5,
      this.busPos.z - cosY * 11,
    );

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _camTargetPos.x, 6.2, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _camTargetPos.y, 5.5, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _camTargetPos.z, 6.2, dt);

    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _camTargetLook.x, 8.0, dt);
    this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _camTargetLook.y, 8.0, dt);
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _camTargetLook.z, 8.0, dt);

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);

    const targetFov = 54 + Math.min(9, speedKmh * 0.12);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 5, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  private updateSunFollow(): void {
    const elevRad = THREE.MathUtils.degToRad(this.currentRoute.sunElevation);
    const azimRad = THREE.MathUtils.degToRad(this.currentRoute.sunAzimuth);
    const dist = 92;
    const ox = Math.cos(elevRad) * Math.sin(azimRad) * dist;
    const oy = Math.sin(elevRad) * dist;
    const oz = Math.cos(elevRad) * Math.cos(azimRad) * dist;

    this.sunLight.position.set(this.busPos.x + ox, this.busPos.y + oy, this.busPos.z + oz);
    this.sunLight.target.position.copy(this.busPos);
  }

  private spawnParticle(origin: THREE.Vector3, vx: number, vy: number, vz: number, scale: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.age = 0;
        p.life = 0.65 + Math.random() * 0.45;
        p.pos.copy(origin);
        p.vel.set(vx, vy, vz);
        p.scale = scale;
        return;
      }
    }
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -500, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      const t = p.age / p.life;
      const s = p.scale * (0.5 + t * 1.9) * (1 - t * 0.65);
      _dummy.position.copy(p.pos);
      _dummy.rotation.set(t * 2, t * 1.5, 0);
      _dummy.scale.setScalar(Math.max(0.01, s));
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private emitTelemetry(): void {
    if (!this.world) return;
    const q = this.world.queryRoad(this.busPos.x, this.busPos.z, this.roadQuery);
    const speedKmh = Math.round(Math.abs(this.busSpeed) * 3.6);

    // Find next uncompleted stop
    let nextStop = this.world.stops.find((s) => !s.completed);
    if (!nextStop) nextStop = this.world.stops[this.world.stops.length - 1];

    const distToNext = nextStop
      ? Math.max(0, Math.round(Math.hypot(this.busPos.x - nextStop.bayCenter.x, this.busPos.z - nextStop.bayCenter.z)))
      : 0;

    let inStopBay = false;
    let boardingMessage = '';
    for (let i = 0; i < this.world.stops.length; i++) {
      const st = this.world.stops[i];
      if (st.completed) continue;
      const d = Math.hypot(this.busPos.x - st.bayCenter.x, this.busPos.z - st.bayCenter.z);
      if (d < 8.2) {
        inStopBay = true;
        if (this.activeBoardingStopIdx === i) {
          boardingMessage = `Boarding passengers at ${st.name}`;
        } else if (speedKmh >= 4) {
          boardingMessage = `${st.name} — Brake to a stop in bay`;
        } else {
          boardingMessage = `${st.name} — Press E to open doors`;
        }
        break;
      }
    }

    const completedStops = this.world.stops.filter((s) => s.completed).length;

    const telemetry: HudTelemetry = {
      speedKmh,
      rpmRatio: this.engineRpm,
      gear: this.currentGear,
      gradePercent: Math.round(Math.tan(this.terrainPitch) * 100),
      pitchDeg: Math.round(THREE.MathUtils.radToDeg(this.terrainPitch)),
      rollDeg: Math.round(THREE.MathUtils.radToDeg(this.terrainRoll)),
      elevationM: Math.round(this.busPos.y * 4.2 + 420), // Alpine altitude in meters ASL
      routeProgress: q.t,
      elapsedSec: this.elapsedShiftSec,
      timeLimitSec: this.currentRoute.timeLimitSec,
      comfort: Math.round(this.comfort),
      hull: Math.round(this.hull),
      passengersOnboard: this.passengersOnboard,
      passengersDelivered: this.passengersDelivered,
      doorsOpen: this.doorsOpen,
      headlightsOn: this.headlightsOn,
      handbrakeOn: this.heldKeys.has('Space'),
      offRoad: this.offRoad,
      cameraMode: this.cameraMode,
      nextStopName: nextStop ? nextStop.name : 'Summit',
      nextStopDistanceM: distToNext,
      inStopBay,
      boardingProgress: this.activeBoardingStopIdx >= 0 ? Math.min(1, this.boardingTimer / this.boardingDuration) : 0,
      boardingMessage,
      hazardWarning: this.hazardWarning,
      stops: this.world.stops.map((s) => ({
        id: s.id,
        name: s.name,
        t: s.t,
        completed: s.completed,
        waitingCount: s.waitingCount,
      })),
      completedStops,
      totalStops: this.world.stops.length,
      routeName: this.currentRoute.name,
    };

    this.callbacks.onTelemetry(telemetry);
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }

    if (e.repeat) return;

    if (this.phase === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        this.startRoute();
      }
      return;
    }

    if (e.code === 'Escape') {
      if (this.phase === 'playing') this.setPaused(true);
      else if (this.phase === 'paused') this.setPaused(false);
      return;
    }

    if (this.phase !== 'playing') return;

    this.sound.unlock();
    this.heldKeys.add(e.code);

    if (e.code === 'KeyE') {
      this.toggleDoors();
    } else if (e.code === 'KeyC') {
      this.cycleCamera();
    } else if (e.code === 'KeyL') {
      this.toggleHeadlights();
    } else if (e.code === 'KeyR') {
      this.recoverToRoad();
    } else if (e.code === 'KeyM') {
      this.toggleMute();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.heldKeys.clear();
    this.touchState = { throttle: false, brake: false, left: false, right: false };
    this.sound.setHorn(false);
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.handleBlur();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
  };

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.sound.dispose();
    this.bus.dispose();
    this.world?.dispose();
    this.envRT?.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

// Keep unused pre-allocated vector refs cleanly referenced if needed
void _v2;
void _v3;
