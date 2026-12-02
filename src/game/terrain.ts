import * as THREE from 'three';
import {
  buildParametricRoad,
  type BuiltRoadData,
  type RoadHazardZone,
  type RoadSample,
  type RoadSignPlacement,
  type RoadSignType,
  type RoadStructureType,
  type RoadSurfaceType,
} from './roadBuilder';
import type { RouteDefinition, StopState } from './types';
import {
  createChevronSignTexture,
  createEscapeRampTexture,
  createRoadAsphaltTexture,
  createRoadSignTexture,
  createSkyDomeTexture,
  createStopBayTexture,
  createStopSignTexture,
} from './textures';

export type { RoadSample, RoadSurfaceType, RoadStructureType, RoadSignType, RoadHazardZone };

export interface RoadQueryResult {
  sampleIndex: number;
  t: number;
  distAlongRoad: number;
  signedLateral: number;
  absLateral: number;
  roadY: number;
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
  closestPoint: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
}

export interface StopWorldEntity {
  id: string;
  name: string;
  t: number;
  distAlongRoad: number;
  bayCenter: THREE.Vector3;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  waitingCount: number;
  alightingCount: number;
  completed: boolean;
  status: StopState;
  passengerMeshes: THREE.Group[];
  beaconRing: THREE.Mesh;
}

export interface DebrisObstacle {
  id: string;
  pos: THREE.Vector3;
  radius: number;
  distAlongRoad: number;
  active: boolean;
}

export interface RockfallBoulderState {
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotSpeed: THREE.Vector3;
  radius: number;
  delaySec: number;
  ageSec: number;
  landed: boolean;
  bounced: boolean;
}

export interface RockfallZoneState {
  id: string;
  triggerDist: number;
  triggered: boolean;
  alertTimer: number;
  boulders: RockfallBoulderState[];
}

export interface MountainWorld {
  group: THREE.Group;
  samples: RoadSample[];
  totalLength: number;
  signs: RoadSignPlacement[];
  hazards: RoadHazardZone[];
  stops: StopWorldEntity[];
  debrisObstacles: DebrisObstacle[];
  rockfallZones: RockfallZoneState[];
  roadHalfWidth: number;
  guardrailLateral: number;
  queryRoad: (x: number, z: number, out?: RoadQueryResult) => RoadQueryResult;
  terrainHeightAt: (x: number, z: number) => number;
  resetDynamicHazards: () => void;
  update: (timeSec: number, dt: number, busPos: THREE.Vector3, busDistAlongRoad: number) => string | null;
  dispose: () => void;
}

const UP = new THREE.Vector3(0, 1, 0);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Deterministic rolling alpine mountain heightfield */
function rawMountainHeight(x: number, z: number, seed: number): number {
  const sx = seed * 0.17;
  const sz = seed * 0.29;
  const h1 = Math.sin(x * 0.0062 + sx) * Math.cos(z * 0.0056 + sz) * 36;
  const h2 = Math.sin(x * 0.0125 - z * 0.0108 + sx * 1.4) * 19;
  const h3 = Math.cos(x * 0.023 + z * 0.021 + sz * 0.8) * 7.8;
  const h4 = Math.sin(x * 0.05 + z * 0.046) * 2.5;
  const macroRise = Math.max(0, -z * 0.045);
  const flankRise = Math.pow(Math.abs(x) / 260, 1.65) * 32;
  return 10 + h1 + h2 + h3 + h4 + macroRise + flankRise;
}

/** Soft radial mist sprite texture for foggy blind hairpin pockets */
function createMistSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(226, 236, 248, 0.52)');
  grad.addColorStop(0.55, 'rgba(216, 228, 242, 0.22)');
  grad.addColorStop(1, 'rgba(210, 225, 240, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPassengerFigure(
  jacketColor: number,
  pantsColor: number,
  sharedGeos: {
    head: THREE.BufferGeometry;
    torso: THREE.BufferGeometry;
    leg: THREE.BufferGeometry;
    arm: THREE.BufferGeometry;
  },
  skinMat: THREE.Material,
  disposables: { dispose: () => void }[],
): THREE.Group {
  const g = new THREE.Group();
  const jacketMat = new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.78, metalness: 0.05 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.85, metalness: 0.02 });
  disposables.push(jacketMat, pantsMat);

  const leftLeg = new THREE.Mesh(sharedGeos.leg, pantsMat);
  leftLeg.position.set(-0.1, 0.4, 0);
  g.add(leftLeg);

  const rightLeg = new THREE.Mesh(sharedGeos.leg, pantsMat);
  rightLeg.position.set(0.1, 0.4, 0);
  g.add(rightLeg);

  const torso = new THREE.Mesh(sharedGeos.torso, jacketMat);
  torso.position.set(0, 1.06, 0);
  g.add(torso);

  const leftArm = new THREE.Mesh(sharedGeos.arm, jacketMat);
  leftArm.position.set(-0.27, 1.05, 0);
  g.add(leftArm);

  const rightArm = new THREE.Mesh(sharedGeos.arm, jacketMat);
  rightArm.position.set(0.27, 1.05, 0);
  g.add(rightArm);

  const head = new THREE.Mesh(sharedGeos.head, skinMat);
  head.position.set(0, 1.54, 0);
  g.add(head);

  g.userData.rightArm = rightArm;
  return g;
}

/** Composite 5-part alpine timber chalet for roadside mountain settlements */
function createAlpineChalet(
  timberMat: THREE.Material,
  plasterMat: THREE.Material,
  roofMat: THREE.Material,
  windowMat: THREE.Material,
  stoneMat: THREE.Material,
  sharedGeos: {
    base: THREE.BufferGeometry;
    upper: THREE.BufferGeometry;
    roof: THREE.BufferGeometry;
    window: THREE.BufferGeometry;
    chimney: THREE.BufferGeometry;
  },
  isSoftwareGl: boolean,
): THREE.Group {
  const chalet = new THREE.Group();

  const foundation = new THREE.Mesh(sharedGeos.base, stoneMat);
  foundation.position.y = 0.85;
  foundation.receiveShadow = true;
  chalet.add(foundation);

  const upper = new THREE.Mesh(sharedGeos.upper, timberMat);
  upper.position.y = 3.0;
  upper.castShadow = !isSoftwareGl;
  upper.receiveShadow = true;
  chalet.add(upper);

  const gable = new THREE.Mesh(sharedGeos.roof, roofMat);
  gable.position.y = 5.35;
  gable.rotation.y = Math.PI / 4;
  gable.castShadow = !isSoftwareGl;
  chalet.add(gable);

  // Front and side warm lit windows
  for (const wx of [-1.4, 1.4]) {
    const winFront = new THREE.Mesh(sharedGeos.window, windowMat);
    winFront.position.set(wx, 3.05, 2.52);
    chalet.add(winFront);
    const winBack = new THREE.Mesh(sharedGeos.window, plasterMat);
    winBack.position.set(wx, 3.05, -2.52);
    chalet.add(winBack);
  }

  const chimney = new THREE.Mesh(sharedGeos.chimney, stoneMat);
  chimney.position.set(1.6, 5.9, -0.8);
  chalet.add(chimney);

  return chalet;
}

export function createMountainWorld(
  route: RouteDefinition,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): MountainWorld {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    return t;
  };

  const nominalRoadHalfWidth = 4.7;
  const nominalGuardrailLateral = 5.25;

  // 1. Build Parametric Procedural Mountain Road (Hairpins, S-Bends, Switchbacks, Bridges, Tunnels)
  const builtRoad: BuiltRoadData = buildParametricRoad(route.segments, route.startY, 0);
  const { samples, totalLength, signs, hazards } = builtRoad;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < samples.length; i++) {
    const p = samples[i].pos;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  // Precompute smooth interior blend factors for bridges and tunnels so mountain terrain
  // seamlessly transitions into gorges under bridges and peaks over tunnel bores
  const bridgeBlend = new Float32Array(samples.length);
  const tunnelBlend = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].structure === 'bridge') {
      // Distance to nearest non-bridge sample (in indices)
      let dStart = 0;
      while (i - dStart >= 0 && samples[i - dStart].structure === 'bridge') dStart++;
      let dEnd = 0;
      while (i + dEnd < samples.length && samples[i + dEnd].structure === 'bridge') dEnd++;
      const edgeDist = Math.min(dStart - 1, dEnd - 1);
      bridgeBlend[i] = smoothstep(0, 4, edgeDist);
    }
    if (samples[i].structure === 'tunnel') {
      let dStart = 0;
      while (i - dStart >= 0 && samples[i - dStart].structure === 'tunnel') dStart++;
      let dEnd = 0;
      while (i + dEnd < samples.length && samples[i + dEnd].structure === 'tunnel') dEnd++;
      const edgeDist = Math.min(dStart - 1, dEnd - 1);
      tunnelBlend[i] = smoothstep(0, 3, edgeDist);
    }
  }

  // 2. Spatial Hash Grid (40m cells with integer keys) for O(1) Nearest-Road Query
  const cellSize = 40;
  const spatialGrid = new Map<number, number[]>();
  const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

  for (let i = 0; i < samples.length; i++) {
    const cx = Math.floor(samples[i].pos.x / cellSize);
    const cz = Math.floor(samples[i].pos.z / cellSize);
    const key = cellKey(cx, cz);
    let arr = spatialGrid.get(key);
    if (!arr) {
      arr = [];
      spatialGrid.set(key, arr);
    }
    arr.push(i);
  }

  const queryRoadInternal = (
    x: number,
    z: number,
    out: RoadQueryResult,
    skipFarFallback: boolean,
  ): RoadQueryResult => {
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);

    let bestIdx = -1;
    let bestDistSq = Infinity;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = spatialGrid.get(cellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const idx = list[k];
          const p = samples[idx].pos;
          const ddx = x - p.x;
          const ddz = z - p.z;
          const dSq = ddx * ddx + ddz * ddz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = idx;
          }
        }
      }
    }

    if (bestIdx === -1) {
      if (skipFarFallback) {
        out.sampleIndex = -1;
        out.absLateral = 999;
        out.signedLateral = 999;
        out.halfWidth = nominalRoadHalfWidth;
        out.bankAngle = 0;
        out.surface = 'asphalt';
        out.structure = 'none';
        out.cliffDropSide = 0;
        out.cliffDropDepth = 0;
        out.rockWallSide = 0;
        out.rockWallHeight = 0;
        out.escapeRamp = false;
        return out;
      }
      for (let i = 0; i < samples.length; i += 3) {
        const p = samples[i].pos;
        const ddx = x - p.x;
        const ddz = z - p.z;
        const dSq = ddx * ddx + ddz * ddz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const i0 = Math.max(0, bestIdx - 1);
    const i1 = Math.min(samples.length - 1, bestIdx + 1);
    const base = samples[bestIdx];

    let refinedT = base.t;
    let refinedDist = base.dist;
    let refinedY = base.pos.y;
    let refinedGrade = base.grade;
    let refinedCurv = base.curvature;
    let refinedHalfW = base.halfWidth;
    let refinedBank = base.bankAngle;
    let cpX = base.pos.x;
    let cpZ = base.pos.z;
    let tanX = base.tangent.x;
    let tanY = base.tangent.y;
    let tanZ = base.tangent.z;
    let rgtX = base.right.x;
    let rgtZ = base.right.z;

    let minSegDistSq = Infinity;
    for (let s = i0; s < i1; s++) {
      const a = samples[s];
      const b = samples[s + 1];
      const abx = b.pos.x - a.pos.x;
      const abz = b.pos.z - a.pos.z;
      const abLenSq = abx * abx + abz * abz || 1;
      const proj = Math.max(0, Math.min(1, ((x - a.pos.x) * abx + (z - a.pos.z) * abz) / abLenSq));
      const px = a.pos.x + abx * proj;
      const pz = a.pos.z + abz * proj;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq < minSegDistSq) {
        minSegDistSq = dSq;
        cpX = px;
        cpZ = pz;
        refinedY = a.pos.y + (b.pos.y - a.pos.y) * proj;
        refinedT = a.t + (b.t - a.t) * proj;
        refinedDist = a.dist + (b.dist - a.dist) * proj;
        refinedGrade = a.grade + (b.grade - a.grade) * proj;
        refinedCurv = a.curvature + (b.curvature - a.curvature) * proj;
        refinedHalfW = a.halfWidth + (b.halfWidth - a.halfWidth) * proj;
        refinedBank = a.bankAngle + (b.bankAngle - a.bankAngle) * proj;
        tanX = a.tangent.x + (b.tangent.x - a.tangent.x) * proj;
        tanY = a.tangent.y + (b.tangent.y - a.tangent.y) * proj;
        tanZ = a.tangent.z + (b.tangent.z - a.tangent.z) * proj;
        rgtX = a.right.x + (b.right.x - a.right.x) * proj;
        rgtZ = a.right.z + (b.right.z - a.right.z) * proj;
      }
    }

    const rLen = Math.hypot(rgtX, rgtZ) || 1;
    rgtX /= rLen;
    rgtZ /= rLen;

    const tLen = Math.hypot(tanX, tanY, tanZ) || 1;
    tanX /= tLen;
    tanY /= tLen;
    tanZ /= tLen;

    const dx = x - cpX;
    const dz = z - cpZ;
    const signedLateral = dx * rgtX + dz * rgtZ;
    const absLateral = Math.hypot(dx, dz);

    out.sampleIndex = bestIdx;
    out.t = refinedT;
    out.distAlongRoad = refinedDist;
    out.signedLateral = signedLateral;
    out.absLateral = absLateral;
    out.roadY = refinedY;
    out.grade = refinedGrade;
    out.curvature = refinedCurv;
    out.halfWidth = refinedHalfW;
    out.bankAngle = refinedBank;
    out.surface = base.surface;
    out.structure = base.structure;
    out.cliffDropSide = base.cliffDropSide;
    out.cliffDropDepth = base.cliffDropDepth;
    out.rockWallSide = base.rockWallSide;
    out.rockWallHeight = base.rockWallHeight;
    out.escapeRamp = base.escapeRamp;
    out.closestPoint.set(cpX, refinedY, cpZ);
    out.tangent.set(tanX, tanY, tanZ);
    out.right.set(rgtX, 0, rgtZ);
    return out;
  };

  const makeEmptyQuery = (): RoadQueryResult => ({
    sampleIndex: 0,
    t: 0,
    distAlongRoad: 0,
    signedLateral: 0,
    absLateral: 999,
    roadY: 0,
    grade: 0,
    curvature: 0,
    halfWidth: nominalRoadHalfWidth,
    bankAngle: 0,
    surface: 'asphalt',
    structure: 'none',
    cliffDropSide: 0,
    cliffDropDepth: 0,
    rockWallSide: 0,
    rockWallHeight: 0,
    escapeRamp: false,
    closestPoint: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0),
  });

  const queryRoad = (x: number, z: number, out?: RoadQueryResult): RoadQueryResult => {
    const res = out ?? makeEmptyQuery();
    return queryRoadInternal(x, z, res, false);
  };

  const stopZones = route.stops.map((s) => ({
    dist: s.t * totalLength,
  }));

  const _tempQuery = makeEmptyQuery();

  const getStopExtraRightWidth = (distAlongRoad: number, signedLateral: number): number => {
    if (signedLateral <= 0) return 0;
    let extra = 0;
    for (let i = 0; i < stopZones.length; i++) {
      const dAlong = Math.abs(distAlongRoad - stopZones[i].dist);
      if (dAlong < 24) {
        const factor = 1 - smoothstep(13, 24, dAlong);
        extra = Math.max(extra, factor * 6.8);
      }
    }
    return extra;
  };

  /**
   * Computes the roadbed elevation including cross-slope superelevation banking
   * and subtle micro-undulation on uneven alpine pavement stretches.
   */
  const roadBankedElevation = (q: RoadQueryResult): number => {
    const clampedLat = clamp(q.signedLateral, -q.halfWidth, q.halfWidth);
    let y = q.roadY - Math.sin(q.bankAngle) * clampedLat;
    if (q.surface === 'uneven') {
      y += Math.sin(q.distAlongRoad * 0.55) * 0.032 + Math.cos(q.signedLateral * 1.1 + q.distAlongRoad * 0.3) * 0.018;
    }
    return y;
  };

  /**
   * Height function used for the sculpted mountain TERRAIN MESH:
   * - Carves deep gorges under bridges
   * - Raises tall mountain ridges over rock-cut tunnels
   * - Sculpts steep outer cliff drop-offs and blind inner rock walls around hairpins
   */
  const sculptTerrainMeshHeight = (x: number, z: number, q: RoadQueryResult): number => {
    const natural = rawMountainHeight(x, z, route.seed);
    if (q.absLateral > 42 || q.sampleIndex < 0) {
      return natural;
    }

    const bBlend = bridgeBlend[q.sampleIndex] ?? 0;
    const tBlend = tunnelBlend[q.sampleIndex] ?? 0;

    // 1. Gorge cut beneath bridge deck
    if (bBlend > 0.001) {
      const gorgeY = q.roadY - 22.0 * bBlend;
      const gorgeLatFade = smoothstep(4, 34, q.absLateral);
      const shapedGorge = gorgeY * (1 - gorgeLatFade) + natural * gorgeLatFade;
      if (bBlend >= 0.99) return shapedGorge;
      const roadEdgeY = roadBankedElevation(q);
      return roadEdgeY * (1 - bBlend) + shapedGorge * bBlend;
    }

    // 2. Mountain peak rising solidly over rock-cut tunnels
    if (tBlend > 0.001) {
      const ridgeTop = q.roadY + 23.0 * tBlend + Math.sin(x * 0.05 + z * 0.04) * 3.2;
      const ridgeFade = smoothstep(10, 38, q.absLateral);
      const ridgeH = Math.max(natural, ridgeTop) * (1 - ridgeFade) + natural * ridgeFade;
      if (tBlend >= 0.99) return ridgeH;
      const roadEdgeY = roadBankedElevation(q);
      return roadEdgeY * (1 - tBlend) + ridgeH * tBlend;
    }

    const extraRight =
      getStopExtraRightWidth(q.distAlongRoad, q.signedLateral) +
      (q.escapeRamp && q.signedLateral > 0 ? 6.5 : 0);
    const shoulderHalf = q.halfWidth + 0.85 + extraRight;
    const roadYAtLat = roadBankedElevation(q);

    if (q.absLateral <= shoulderHalf) {
      return roadYAtLat;
    }

    // Check engineered steep cliff drop-off or blind inner rock wall outside shoulder
    let targetOuter = natural;
    const distPastShoulder = q.absLateral - shoulderHalf;

    if (q.cliffDropSide !== 0 && q.signedLateral * q.cliffDropSide > 0) {
      const dropProfile = smoothstep(0, 14, distPastShoulder);
      const dropTarget = roadYAtLat - q.cliffDropDepth * dropProfile;
      const dropWeight = 1 - smoothstep(18, 36, distPastShoulder);
      targetOuter = dropTarget * dropWeight + natural * (1 - dropWeight);
    } else if (q.rockWallSide !== 0 && q.signedLateral * q.rockWallSide > 0) {
      const wallRise = smoothstep(0, 8.5, distPastShoulder);
      const wallTarget = roadYAtLat + q.rockWallHeight * wallRise + Math.sin(x * 0.14 + z * 0.12) * 1.4;
      const wallWeight = 1 - smoothstep(18, 36, distPastShoulder);
      targetOuter = wallTarget * wallWeight + natural * (1 - wallWeight);
    }

    const blend = smoothstep(shoulderHalf, shoulderHalf + 24, q.absLateral);
    // For engineered rock walls/cliffs, blend immediately outside shoulder so walls hug hairpins tightly
    if (
      (q.rockWallSide !== 0 && q.signedLateral * q.rockWallSide > 0) ||
      (q.cliffDropSide !== 0 && q.signedLateral * q.cliffDropSide > 0)
    ) {
      const tightBlend = smoothstep(shoulderHalf, shoulderHalf + 4.5, q.absLateral);
      return roadYAtLat * (1 - tightBlend) + targetOuter * tightBlend;
    }

    return roadYAtLat * (1 - blend) + targetOuter * blend;
  };

  /**
   * Drivable ground height used by the bus's 4-wheel contact & chase camera collision check.
   * On bridges and inside tunnels, returns the exact banked road deck elevation instead of the
   * gorge floor below or the mountain ridge overhead!
   */
  const terrainHeightAt = (x: number, z: number): number => {
    const q = queryRoadInternal(x, z, _tempQuery, true);
    if (q.sampleIndex >= 0) {
      const extraRight =
        getStopExtraRightWidth(q.distAlongRoad, q.signedLateral) +
        (q.escapeRamp && q.signedLateral > 0 ? 6.5 : 0);
      const drivableLimit = q.halfWidth + 1.4 + extraRight;
      if (q.absLateral <= drivableLimit) {
        return roadBankedElevation(q);
      }
      if (q.structure === 'bridge' || q.structure === 'tunnel') {
        if (q.absLateral <= q.halfWidth + 3.2) {
          return roadBankedElevation(q);
        }
      }
    }
    return sculptTerrainMeshHeight(x, z, q);
  };

  // 3. Procedural Gradient Sky Dome
  const skyTex = trackTex(createSkyDomeTexture(route.skyTopHex, route.skyHorizonHex));
  const skyMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  const skyDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1650, 24, 16)), skyMat);
  skyDome.position.set((minX + maxX) * 0.5, 45, (minZ + maxZ) * 0.5);
  group.add(skyDome);

  // 4. Sculpted Hilly Terrain Heightfield Mesh (Single-Pass Spatial Hash Lookup)
  const pad = 260;
  const terrMinX = minX - pad;
  const terrMaxX = maxX + pad;
  const terrMinZ = minZ - pad;
  const terrMaxZ = maxZ + pad;
  const terrWidth = terrMaxX - terrMinX;
  const terrDepth = terrMaxZ - terrMinZ;

  // Higher resolution mesh for crisp cliff drop-offs, gorges, and blind hairpin rock walls
  const segX = 180;
  const segZ = 220;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(terrWidth, terrDepth, segX, segZ));
  terrainGeo.rotateX(-Math.PI / 2);

  const centerX = (terrMinX + terrMaxX) * 0.5;
  const centerZ = (terrMinZ + terrMaxZ) * 0.5;
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;

  const vertexRoadDist = new Float32Array(posAttr.count);
  const vertexRoadHalfW = new Float32Array(posAttr.count);

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + centerX;
    const wz = posAttr.getZ(i) + centerZ;
    const q = queryRoadInternal(wx, wz, _tempQuery, true);
    const wy = sculptTerrainMeshHeight(wx, wz, q);
    vertexRoadDist[i] = q.absLateral;
    vertexRoadHalfW[i] = q.halfWidth;

    const isElevatedOrSubsurface =
      q.sampleIndex >= 0 && ((bridgeBlend[q.sampleIndex] ?? 0) > 0.05 || (tunnelBlend[q.sampleIndex] ?? 0) > 0.05);
    const roadSink =
      !isElevatedOrSubsurface && q.absLateral < q.halfWidth + 2.0
        ? 0.14 * (1 - smoothstep(q.halfWidth - 0.2, q.halfWidth + 2.0, q.absLateral))
        : 0;
    posAttr.setXYZ(i, wx, wy - roadSink, wz);
  }
  terrainGeo.computeVertexNormals();

  const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cMeadow = new THREE.Color(0x4c6e3b);
  const cForest = new THREE.Color(0x2f4d2d);
  const cRock = new THREE.Color(0x6b665e);
  const cSnow = new THREE.Color(0xe9eef4);
  const cGravel = new THREE.Color(0x6e6456);
  const cTemp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i);
    const wy = posAttr.getY(i);
    const wz = posAttr.getZ(i);
    const ny = normAttr.getY(i);
    const absLat = vertexRoadDist[i];
    const hw = vertexRoadHalfW[i];

    const elevMix = smoothstep(14, 82, wy);
    cTemp.copy(cMeadow).lerp(cForest, elevMix);

    const patch = Math.sin(wx * 0.045) * Math.cos(wz * 0.045) * 0.06;
    cTemp.offsetHSL(0, 0, patch);

    const steepness = 1 - smoothstep(0.62, 0.87, ny);
    cTemp.lerp(cRock, steepness * 0.94);

    const snowBlend =
      smoothstep(route.snowLine - 8, route.snowLine + 16, wy) * smoothstep(0.55, 0.82, ny);
    cTemp.lerp(cSnow, snowBlend * 0.9);

    if (absLat < hw + 5.8) {
      const shoulderBlend = 1 - smoothstep(hw - 0.1, hw + 5.4, absLat);
      cTemp.lerp(cGravel, shoulderBlend * 0.85);
    }

    colors[i * 3] = cTemp.r;
    colors[i * 3 + 1] = cTemp.g;
    colors[i * 3 + 2] = cTemp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: false,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 5. Variable-Width, Banked Continuous Mountain Road Ribbon with Surface Tinting
  const { map: asphaltMap, roughnessMap: asphaltRoughMap } = createRoadAsphaltTexture(maxAnisotropy);
  trackTex(asphaltMap);
  trackTex(asphaltRoughMap);

  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadColors: number[] = [];
  const roadIndices: number[] = [];

  const surfaceTint = (surface: RoadSurfaceType): [number, number, number] => {
    switch (surface) {
      case 'wet':
        return [0.64, 0.70, 0.78];
      case 'gravel':
        return [1.12, 1.01, 0.84];
      case 'uneven':
        return [0.85, 0.82, 0.76];
      default:
        return [0.96, 0.96, 0.97];
    }
  };

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const hw = s.halfWidth;
    const bankDy = Math.sin(s.bankAngle) * hw;
    const unevenBump = s.surface === 'uneven' ? Math.sin(s.dist * 0.55) * 0.032 : 0;

    const leftX = s.pos.x - s.right.x * hw;
    const leftZ = s.pos.z - s.right.z * hw;
    const rightX = s.pos.x + s.right.x * hw;
    const rightZ = s.pos.z + s.right.z * hw;
    const leftY = s.pos.y + bankDy + unevenBump + 0.04;
    const rightY = s.pos.y - bankDy + unevenBump + 0.04;

    roadVerts.push(leftX, leftY, leftZ, rightX, rightY, rightZ);
    const vCoord = s.dist / 14;
    roadUvs.push(0, vCoord, 1, vCoord);

    const [cr, cg, cb] = surfaceTint(s.surface);
    roadColors.push(cr, cg, cb, cr, cg, cb);

    if (i < samples.length - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      roadIndices.push(a, b, c, b, d, c);
    }
  }

  const roadGeo = trackGeo(new THREE.BufferGeometry());
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(roadColors, 3));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      roughnessMap: asphaltRoughMap,
      vertexColors: true,
      roughness: 0.85,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Shared Structural Materials
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8e9296, roughness: 0.84, metalness: 0.06 }),
  );
  const stoneWallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x625d56, roughness: 0.92, metalness: 0.04 }),
  );
  const tunnelLiningMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x383a3e,
      roughness: 0.94,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );
  const tunnelLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe0a3,
      emissive: 0xffa73b,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
  );
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc2cbd4, roughness: 0.36, metalness: 0.72 }),
  );
  const postMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.55, metalness: 0.55 }),
  );

  // 6. Mountain Bridges (Deck Slab, Side Parapets, Grounded Concrete Piers)
  const buildBridgeSpan = (startIdx: number, endIdx: number): void => {
    const deckVerts: number[] = [];
    const deckIdx: number[] = [];
    const parapetVerts: number[] = [];
    const parapetIdx: number[] = [];
    const pierGeo = trackGeo(new THREE.BoxGeometry(1.5, 28, 1.5));

    const spanCount = endIdx - startIdx + 1;
    for (let k = 0; k < spanCount; k++) {
      const i = startIdx + k;
      const s = samples[i];
      const hw = s.halfWidth + 0.65;
      const lx = s.pos.x - s.right.x * hw;
      const lz = s.pos.z - s.right.z * hw;
      const rx = s.pos.x + s.right.x * hw;
      const rz = s.pos.z + s.right.z * hw;
      const yTop = s.pos.y - 0.03;
      const yBot = s.pos.y - 1.15;

      // 4 verts per slice: topL, topR, botL, botR
      const b = k * 4;
      deckVerts.push(lx, yTop, lz, rx, yTop, rz, lx, yBot, lz, rx, yBot, rz);
      if (k < spanCount - 1) {
        const n = b + 4;
        // Left face
        deckIdx.push(b, b + 2, n, b + 2, n + 2, n);
        // Right face
        deckIdx.push(b + 1, n + 1, b + 3, b + 3, n + 1, n + 3);
        // Underside
        deckIdx.push(b + 2, b + 3, n + 2, b + 3, n + 3, n + 2);
      }

      // Parapet curbs on left & right edges
      for (const side of [-1, 1]) {
        const innerLat = (s.halfWidth + 0.22) * side;
        const outerLat = (s.halfWidth + 0.68) * side;
        const ix = s.pos.x + s.right.x * innerLat;
        const iz = s.pos.z + s.right.z * innerLat;
        const ox = s.pos.x + s.right.x * outerLat;
        const oz = s.pos.z + s.right.z * outerLat;
        const pb = parapetVerts.length / 3;
        parapetVerts.push(
          ix, s.pos.y, iz,
          ix, s.pos.y + 1.05, iz,
          ox, s.pos.y + 1.05, oz,
          ox, s.pos.y, oz,
        );
        if (k > 0) {
          const prev = pb - 8;
          // Inner wall, top cap, outer wall (double-sided safe winding)
          parapetIdx.push(prev, prev + 1, pb, prev + 1, pb + 1, pb);
          parapetIdx.push(prev, pb, prev + 1, prev + 1, pb, pb + 1);
          parapetIdx.push(prev + 1, prev + 2, pb + 1, prev + 2, pb + 2, pb + 1);
          parapetIdx.push(prev + 1, pb + 1, prev + 2, prev + 2, pb + 1, pb + 2);
          parapetIdx.push(prev + 2, prev + 3, pb + 2, prev + 3, pb + 3, pb + 2);
          parapetIdx.push(prev + 2, pb + 2, prev + 3, prev + 3, pb + 2, pb + 3);
        }
      }

      // Twin grounded concrete support piers every 7 samples (~17.5m) inside bridge span
      if (k > 2 && k < spanCount - 2 && k % 7 === 0) {
        const headingY = Math.atan2(s.tangent.x, s.tangent.z);
        for (const side of [-1, 1]) {
          const pier = new THREE.Mesh(pierGeo, concreteMat);
          const pLat = (s.halfWidth - 0.6) * side;
          pier.position.set(
            s.pos.x + s.right.x * pLat,
            s.pos.y - 14.8,
            s.pos.z + s.right.z * pLat,
          );
          pier.rotation.y = headingY;
          pier.receiveShadow = true;
          group.add(pier);
        }
      }
    }

    const deckGeo = trackGeo(new THREE.BufferGeometry());
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckVerts, 3));
    deckGeo.setIndex(deckIdx);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(deckGeo, concreteMat);
    deckMesh.receiveShadow = true;
    group.add(deckMesh);

    const paraGeo = trackGeo(new THREE.BufferGeometry());
    paraGeo.setAttribute('position', new THREE.Float32BufferAttribute(parapetVerts, 3));
    paraGeo.setIndex(parapetIdx);
    paraGeo.computeVertexNormals();
    const paraMesh = new THREE.Mesh(paraGeo, concreteMat);
    paraMesh.castShadow = !isSoftwareGl;
    paraMesh.receiveShadow = true;
    group.add(paraMesh);
  };

  // 7. Rock-Cut Mountain Tunnels (Arched Bore Lining, Stone Portals, Warm Sodium Lights)
  const buildTunnelSpan = (startIdx: number, endIdx: number): void => {
    const ringPts = 11; // Semicircular arch profile from left base to right base
    const tunnelVerts: number[] = [];
    const tunnelIdx: number[] = [];
    const spanCount = endIdx - startIdx + 1;
    const lightGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.14, 2.2));

    for (let k = 0; k < spanCount; k++) {
      const i = startIdx + k;
      const s = samples[i];
      const hw = s.halfWidth + 0.85;
      const wallH = 3.2;
      const archH = 3.5;

      for (let r = 0; r < ringPts; r++) {
        const u = r / (ringPts - 1); // 0 = left base .. 1 = right base
        let lat: number;
        let height: number;
        if (r === 0) {
          lat = -hw;
          height = -0.2;
        } else if (r === ringPts - 1) {
          lat = hw;
          height = -0.2;
        } else {
          const ang = Math.PI * (1 - (r - 1) / (ringPts - 3)); // PI (left) -> 0 (right)
          lat = Math.cos(ang) * hw;
          height = wallH + Math.sin(ang) * archH;
        }
        tunnelVerts.push(
          s.pos.x + s.right.x * lat,
          s.pos.y + height,
          s.pos.z + s.right.z * lat,
        );
      }

      if (k < spanCount - 1) {
        const rowA = k * ringPts;
        const rowB = (k + 1) * ringPts;
        for (let r = 0; r < ringPts - 1; r++) {
          const a = rowA + r;
          const b = rowA + r + 1;
          const c = rowB + r;
          const d = rowB + r + 1;
          tunnelIdx.push(a, c, b, b, c, d);
        }
      }

      // Warm overhead sodium lamps every 6 samples (~15m)
      if (k > 1 && k < spanCount - 1 && k % 6 === 0) {
        const lamp = new THREE.Mesh(lightGeo, tunnelLightMat);
        lamp.position.set(s.pos.x, s.pos.y + wallH + archH - 0.18, s.pos.z);
        lamp.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
        group.add(lamp);
      }
    }

    const tunGeo = trackGeo(new THREE.BufferGeometry());
    tunGeo.setAttribute('position', new THREE.Float32BufferAttribute(tunnelVerts, 3));
    tunGeo.setIndex(tunnelIdx);
    tunGeo.computeVertexNormals();
    const tunMesh = new THREE.Mesh(tunGeo, tunnelLiningMat);
    group.add(tunMesh);

    // Stone entrance & exit portals
    for (const portalIdx of [startIdx, endIdx]) {
      const s = samples[portalIdx];
      const hw = s.halfWidth + 0.85;
      const portalGroup = new THREE.Group();
      portalGroup.position.copy(s.pos);
      portalGroup.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

      const pillarGeo = trackGeo(new THREE.BoxGeometry(2.4, 7.8, 1.8));
      const leftPillar = new THREE.Mesh(pillarGeo, stoneWallMat);
      leftPillar.position.set(-hw - 0.8, 3.8, 0);
      portalGroup.add(leftPillar);

      const rightPillar = new THREE.Mesh(pillarGeo, stoneWallMat);
      rightPillar.position.set(hw + 0.8, 3.8, 0);
      portalGroup.add(rightPillar);

      const lintelGeo = trackGeo(new THREE.BoxGeometry(hw * 2 + 4.4, 2.6, 2.0));
      const lintel = new THREE.Mesh(lintelGeo, stoneWallMat);
      lintel.position.set(0, 7.6, 0);
      portalGroup.add(lintel);

      group.add(portalGroup);
    }
  };

  // Detect contiguous bridge and tunnel spans and build them
  {
    let i = 0;
    while (i < samples.length) {
      const st = samples[i].structure;
      if (st === 'bridge' || st === 'tunnel') {
        let j = i;
        while (j + 1 < samples.length && samples[j + 1].structure === st) j++;
        if (j - i >= 3) {
          if (st === 'bridge') buildBridgeSpan(i, j);
          else buildTunnelSpan(i, j);
        }
        i = j + 1;
      } else {
        i++;
      }
    }
  }

  // 8. Heavy Stone Retaining Walls on Cliffside Hairpins & Retaining Sections
  {
    const retVerts: number[] = [];
    const retIdx: number[] = [];
    for (const side of [-1, 1] as const) {
      let prevBase = -1;
      for (let i = 2; i < samples.length - 2; i++) {
        const s = samples[i];
        const needWall =
          s.structure === 'retaining-wall' &&
          (s.cliffDropSide === side || (s.cliffDropSide === 0 && ((s.curvature > 0 && side === -1) || (s.curvature < 0 && side === 1))));
        if (!needWall) {
          prevBase = -1;
          continue;
        }
        const latTop = (s.halfWidth + 0.55) * side;
        const latBot = (s.halfWidth + 2.4) * side;
        const tx = s.pos.x + s.right.x * latTop;
        const tz = s.pos.z + s.right.z * latTop;
        const bx = s.pos.x + s.right.x * latBot;
        const bz = s.pos.z + s.right.z * latBot;
        const yTop = s.pos.y - Math.sin(s.bankAngle) * (s.halfWidth * side) + 0.1;
        const yBot = yTop - 13.5;

        const base = retVerts.length / 3;
        retVerts.push(tx, yTop, tz, bx, yBot, bz);
        if (prevBase >= 0) {
          retIdx.push(prevBase, prevBase + 1, base, prevBase + 1, base + 1, base);
          retIdx.push(prevBase, base, prevBase + 1, prevBase + 1, base, base + 1);
        }
        prevBase = base;
      }
    }
    if (retVerts.length > 0) {
      const retGeo = trackGeo(new THREE.BufferGeometry());
      retGeo.setAttribute('position', new THREE.Float32BufferAttribute(retVerts, 3));
      retGeo.setIndex(retIdx);
      retGeo.computeVertexNormals();
      const retMesh = new THREE.Mesh(retGeo, stoneWallMat);
      retMesh.receiveShadow = true;
      group.add(retMesh);
    }
  }

  // 9. Emergency Gravel Escape Ramps on Steep Mountain Descents
  {
    const escapeTex = trackTex(createEscapeRampTexture(maxAnisotropy));
    const escapeMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: escapeTex,
        roughness: 0.94,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const bermMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65, metalness: 0.05 }),
    );

    let i = 0;
    while (i < samples.length) {
      if (samples[i].escapeRamp) {
        let j = i;
        while (j + 1 < samples.length && samples[j + 1].escapeRamp) j++;
        if (j - i >= 3) {
          const rampVerts: number[] = [];
          const rampUvs: number[] = [];
          const rampIdx: number[] = [];
          const span = j - i + 1;
          for (let k = 0; k < span; k++) {
            const s = samples[i + k];
            const innerLat = s.halfWidth + 0.05;
            const outerLat = s.halfWidth + 5.75;
            const ix = s.pos.x + s.right.x * innerLat;
            const iz = s.pos.z + s.right.z * innerLat;
            const ox = s.pos.x + s.right.x * outerLat;
            const oz = s.pos.z + s.right.z * outerLat;
            const yBase = s.pos.y - Math.sin(s.bankAngle) * s.halfWidth + 0.06;
            rampVerts.push(ix, yBase, iz, ox, yBase + 0.14, oz);
            const v = k / Math.max(1, span - 1);
            rampUvs.push(0, v, 1, v);
            if (k < span - 1) {
              const a = k * 2;
              rampIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
          }
          const rampGeo = trackGeo(new THREE.BufferGeometry());
          rampGeo.setAttribute('position', new THREE.Float32BufferAttribute(rampVerts, 3));
          rampGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rampUvs, 2));
          rampGeo.setIndex(rampIdx);
          rampGeo.computeVertexNormals();
          const rampMesh = new THREE.Mesh(rampGeo, escapeMat);
          rampMesh.receiveShadow = true;
          group.add(rampMesh);

          // Red-and-white safety gravel arrester berm at the far end of the escape ramp
          const endS = samples[j];
          const berm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 1.35, 1.4)), bermMat);
          const bermLat = endS.halfWidth + 2.95;
          berm.position.set(
            endS.pos.x + endS.right.x * bermLat,
            endS.pos.y + 0.65,
            endS.pos.z + endS.right.z * bermLat,
          );
          berm.rotation.y = Math.atan2(endS.tangent.x, endS.tangent.z);
          group.add(berm);
        }
        i = j + 1;
      } else {
        i++;
      }
    }
  }

  // 10. Variable-Width Mountain Cliffside Guardrails + Reflective Roadside Delineator Posts
  const isInsideStopPocket = (dist: number, side: number): boolean => {
    if (side < 0) return false;
    for (let i = 0; i < stopZones.length; i++) {
      if (Math.abs(dist - stopZones[i].dist) < 22) return true;
    }
    return false;
  };

  const postMatrices: THREE.Matrix4[] = [];
  const delineatorMatrices: THREE.Matrix4[] = [];
  const railVerts: number[] = [];
  const railIndices: number[] = [];
  const dummy = new THREE.Object3D();

  for (const side of [-1, 1] as const) {
    let prevActive = false;
    let prevBaseIndex = -1;

    for (let i = 2; i < samples.length - 2; i++) {
      const s = samples[i];
      const inStop = isInsideStopPocket(s.dist, side);
      const inEscape = side > 0 && s.escapeRamp;
      const inBridgeOrTunnel = s.structure === 'bridge' || s.structure === 'tunnel';

      const guardLat = s.halfWidth + 0.52;
      const px = s.pos.x + s.right.x * (guardLat * side);
      const pz = s.pos.z + s.right.z * (guardLat * side);
      const edgeY = s.pos.y - Math.sin(s.bankAngle) * (s.halfWidth * side);

      const outerX = s.pos.x + s.right.x * ((guardLat + 9.5) * side);
      const outerZ = s.pos.z + s.right.z * ((guardLat + 9.5) * side);
      const drop = edgeY - sculptTerrainMeshHeight(outerX, outerZ, queryRoadInternal(outerX, outerZ, _tempQuery, true));
      const isOuterCurveEdge = (s.curvature > 0 && side < 0) || (s.curvature < 0 && side > 0);
      const needGuard =
        !inStop &&
        !inEscape &&
        !inBridgeOrTunnel &&
        (s.cliffDropSide === side ||
          drop > 0.55 ||
          (isOuterCurveEdge && Math.abs(s.curvature) > 0.008) ||
          s.halfWidth <= 4.15 ||
          Math.abs(s.curvature) > 0.018);

      if (!needGuard) {
        prevActive = false;
        continue;
      }

      const baseIdx = railVerts.length / 3;
      const yBottom = edgeY + 0.44;
      const yTop = edgeY + 0.78;
      railVerts.push(px, yBottom, pz, px, yTop, pz);

      if (prevActive && prevBaseIndex >= 0) {
        const a = prevBaseIndex;
        const b = prevBaseIndex + 1;
        const c = baseIdx;
        const d = baseIdx + 1;
        railIndices.push(a, c, b, b, c, d);
        railIndices.push(a, b, c, b, d, c);
      }

      if (i % 2 === 0) {
        dummy.position.set(px, edgeY + 0.42, pz);
        dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());
      }

      // Reflective alpine roadside delineator marker every 5 samples (~12.5m)
      if (i % 5 === 0) {
        dummy.position.set(
          s.pos.x + s.right.x * ((guardLat + 0.14) * side),
          edgeY + 0.62,
          s.pos.z + s.right.z * ((guardLat + 0.14) * side),
        );
        dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        delineatorMatrices.push(dummy.matrix.clone());
      }

      prevActive = true;
      prevBaseIndex = baseIdx;
    }
  }

  if (railVerts.length > 0) {
    const railGeo = trackGeo(new THREE.BufferGeometry());
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railVerts, 3));
    railGeo.setIndex(railIndices);
    railGeo.computeVertexNormals();
    group.add(new THREE.Mesh(railGeo, railMat));
  }

  if (postMatrices.length > 0) {
    const postGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.92, 0.14));
    const postInst = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
    for (let i = 0; i < postMatrices.length; i++) {
      postInst.setMatrixAt(i, postMatrices[i]);
    }
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    group.add(postInst);
  }

  if (delineatorMatrices.length > 0) {
    const delinPostGeo = trackGeo(new THREE.BoxGeometry(0.12, 1.15, 0.08));
    const delinPostMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45, metalness: 0.08 }),
    );
    const delinCapGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.22, 0.1));
    delinCapGeo.translate(0, 0.36, 0);
    const delinCapMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.9,
        roughness: 0.25,
      }),
    );

    const delinPostInst = new THREE.InstancedMesh(delinPostGeo, delinPostMat, delineatorMatrices.length);
    const delinCapInst = new THREE.InstancedMesh(delinCapGeo, delinCapMat, delineatorMatrices.length);
    for (let i = 0; i < delineatorMatrices.length; i++) {
      delinPostInst.setMatrixAt(i, delineatorMatrices[i]);
      delinCapInst.setMatrixAt(i, delineatorMatrices[i]);
    }
    delinPostInst.instanceMatrix.needsUpdate = true;
    delinCapInst.instanceMatrix.needsUpdate = true;
    delinPostInst.computeBoundingSphere();
    delinCapInst.computeBoundingSphere();
    group.add(delinPostInst, delinCapInst);
  }

  // 11. Curve Chevron Warning Signs on Sharp Switchbacks & Hairpins
  const chevronTex = trackTex(createChevronSignTexture(maxAnisotropy));
  const chevronMat = trackMat(new THREE.MeshStandardMaterial({ map: chevronTex, roughness: 0.4, metalness: 0.1 }));
  const chevronPostGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 6));
  const chevronBoardGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.92, 0.06));

  for (let i = 6; i < samples.length - 6; i += 4) {
    const s = samples[i];
    if (s.structure === 'tunnel' || s.structure === 'bridge') continue;
    if (Math.abs(s.curvature) > 0.020) {
      const outerSide = s.curvature > 0 ? -1 : 1;
      if (isInsideStopPocket(s.dist, outerSide)) continue;
      const lat = s.halfWidth + 1.05;
      const sx = s.pos.x + s.right.x * lat * outerSide;
      const sz = s.pos.z + s.right.z * lat * outerSide;
      const sy = s.pos.y - Math.sin(s.bankAngle) * (s.halfWidth * outerSide);

      const signGroup = new THREE.Group();
      signGroup.position.set(sx, sy, sz);
      // Face oncoming driver (-tangent): local +Z points along -tangent
      signGroup.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);

      const pMesh = new THREE.Mesh(chevronPostGeo, postMat);
      pMesh.position.y = 1.0;
      signGroup.add(pMesh);

      const bMesh = new THREE.Mesh(chevronBoardGeo, chevronMat);
      bMesh.position.y = 1.92;
      if (outerSide > 0) {
        bMesh.scale.x = -1;
      }
      signGroup.add(bMesh);
      group.add(signGroup);
    }
  }

  // 12. Phase 2 Advance Mountain Road Signs (Hairpins, Speed Advisories, Steep Grades, Narrow/Slippery/Falling Rocks)
  const signMaterialCache = new Map<RoadSignType, THREE.MeshStandardMaterial>();
  const getSignMat = (type: RoadSignType): THREE.MeshStandardMaterial => {
    let mat = signMaterialCache.get(type);
    if (!mat) {
      const tex = trackTex(createRoadSignTexture(type, maxAnisotropy));
      mat = trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.36, metalness: 0.1 }));
      signMaterialCache.set(type, mat);
    }
    return mat;
  };

  const roadSignPoleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 2.8, 6));
  const roadSignPlateGeo = trackGeo(new THREE.BoxGeometry(1.18, 1.18, 0.07));

  for (const sign of signs) {
    const s = samples[sign.sampleIndex];
    if (!s || s.structure === 'tunnel') continue;
    if (isInsideStopPocket(s.dist, sign.side)) continue;

    const lat = Math.max(s.halfWidth + 1.05, sign.lateralOffset) * sign.side;
    const sx = s.pos.x + s.right.x * lat;
    const sz = s.pos.z + s.right.z * lat;
    const sy = s.pos.y - Math.sin(s.bankAngle) * (s.halfWidth * sign.side);

    const signGroup = new THREE.Group();
    signGroup.position.set(sx, sy, sz);
    // Local +Z faces oncoming traffic (-tangent), +X points to oncoming driver's right
    signGroup.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);

    const pole = new THREE.Mesh(roadSignPoleGeo, postMat);
    pole.position.y = 1.4;
    signGroup.add(pole);

    const plate = new THREE.Mesh(roadSignPlateGeo, getSignMat(sign.type));
    plate.position.y = 2.65;
    signGroup.add(plate);

    group.add(signGroup);
  }

  // 13. Scenic Mountain Bus Stops & Roadside Alpine Settlements
  const stopBayTex = trackTex(createStopBayTexture(maxAnisotropy));
  const stopBayMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: stopBayTex,
      roughness: 0.84,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  const timberMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.84, metalness: 0.03 }));
  const plasterMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd8cfc2, roughness: 0.88, metalness: 0.02 }));
  const roofSlateMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2a3441, roughness: 0.65, metalness: 0.25 }));
  const shelterGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.72, metalness: 0.02 }));
  const lanternMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: 0xffb84d,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );

  const personGeos = {
    head: trackGeo(new THREE.SphereGeometry(0.16, 10, 8)),
    torso: trackGeo(new THREE.BoxGeometry(0.38, 0.54, 0.22)),
    leg: trackGeo(new THREE.BoxGeometry(0.14, 0.78, 0.16)),
    arm: trackGeo(new THREE.BoxGeometry(0.12, 0.48, 0.14)),
  };

  const chaletGeos = {
    base: trackGeo(new THREE.BoxGeometry(6.8, 2.0, 5.2)),
    upper: trackGeo(new THREE.BoxGeometry(6.4, 2.5, 4.9)),
    roof: trackGeo(new THREE.ConeGeometry(5.2, 2.5, 4)),
    window: trackGeo(new THREE.BoxGeometry(1.1, 1.0, 0.12)),
    chimney: trackGeo(new THREE.BoxGeometry(0.75, 1.9, 0.75)),
  };

  const jacketPalette = [0xc2410c, 0x1d4ed8, 0x15803d, 0x7c2d12, 0xb45309, 0x334155];
  const pantsPalette = [0x1e293b, 0x374151, 0x44403c];
  const rand = seededRandom(route.seed + 77);

  const stops: StopWorldEntity[] = [];

  route.stops.forEach((stopDef, idx) => {
    const sampleIdx = Math.min(samples.length - 2, Math.max(2, Math.round(stopDef.t * (samples.length - 1))));
    const s = samples[sampleIdx];
    const headingY = Math.atan2(s.tangent.x, s.tangent.z);
    const bayLat = s.halfWidth + 0.65;

    const bayCenter = new THREE.Vector3(
      s.pos.x + s.right.x * bayLat,
      s.pos.y + 0.06,
      s.pos.z + s.right.z * bayLat,
    );

    const bayMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.4, 15.5)), stopBayMat);
    bayMesh.position.copy(bayCenter);
    bayMesh.rotation.order = 'YXZ';
    bayMesh.rotation.y = headingY;
    bayMesh.rotation.x = -Math.PI / 2;
    bayMesh.receiveShadow = true;
    group.add(bayMesh);

    const beaconMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      }),
    );
    const beaconRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(1.1, 1.45, 24)), beaconMat);
    beaconRing.position.set(bayCenter.x, bayCenter.y + 0.12, bayCenter.z);
    beaconRing.rotation.x = -Math.PI / 2;
    group.add(beaconRing);

    const shelterGroup = new THREE.Group();
    const shelterLat = bayLat + 3.7;
    shelterGroup.position.set(
      s.pos.x + s.right.x * shelterLat,
      s.pos.y,
      s.pos.z + s.right.z * shelterLat,
    );
    shelterGroup.rotation.y = headingY;

    const plat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.22, 6.2)), postMat);
    plat.position.y = 0.11;
    plat.receiveShadow = true;
    shelterGroup.add(plat);

    const sPostGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.75, 0.18));
    for (const px of [-0.95, 0.95]) {
      for (const pz of [-2.4, 2.4]) {
        const post = new THREE.Mesh(sPostGeo, timberMat);
        post.position.set(px, 1.48, pz);
        post.castShadow = !isSoftwareGl;
        shelterGroup.add(post);
      }
    }

    const sRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.9, 0.22, 6.4)), roofSlateMat);
    sRoof.position.set(-0.08, 2.95, 0);
    sRoof.rotation.z = 0.18;
    sRoof.castShadow = !isSoftwareGl;
    shelterGroup.add(sRoof);

    const backGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 2.0, 4.6)), shelterGlassMat);
    backGlass.position.set(-0.92, 1.42, 0);
    shelterGroup.add(backGlass);

    const bench = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.12, 3.6)), timberMat);
    bench.position.set(-0.52, 0.65, 0);
    shelterGroup.add(bench);

    const lantern = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.72)), lanternMat);
    lantern.position.set(0.22, 2.74, 0);
    shelterGroup.add(lantern);

    const signTex = trackTex(createStopSignTexture(stopDef.name, idx, maxAnisotropy));
    const signFaceMat = trackMat(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42, metalness: 0.08 }));
    const signPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 3.8, 8)), postMat);
    signPole.position.set(1.15, 1.9, -3.5);
    shelterGroup.add(signPole);

    const signBoard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 1.1, 0.1)), signFaceMat);
    signBoard.position.set(0.7, 3.5, -3.5);
    signBoard.rotation.y = Math.PI + 0.12;
    shelterGroup.add(signBoard);

    group.add(shelterGroup);

    // Optional mountain alpine village settlement behind/beside scenic stops
    if (stopDef.hasSettlement) {
      const chaletOffsets: [number, number, number][] = [
        [18, -14, 0.1],
        [21, 8, -0.18],
        [-16, -6, Math.PI + 0.15],
      ];
      for (const [latOff, alongOff, yawOff] of chaletOffsets) {
        const cx = s.pos.x + s.right.x * latOff + s.tangent.x * alongOff;
        const cz = s.pos.z + s.right.z * latOff + s.tangent.z * alongOff;
        const cq = queryRoadInternal(cx, cz, _tempQuery, true);
        if (cq.absLateral < cq.halfWidth + 8.5) continue;
        const cy = sculptTerrainMeshHeight(cx, cz, cq);
        const chalet = createAlpineChalet(
          timberMat,
          plasterMat,
          roofSlateMat,
          lanternMat,
          stoneWallMat,
          chaletGeos,
          isSoftwareGl,
        );
        chalet.position.set(cx, cy - 0.5, cz);
        chalet.rotation.y = headingY + yawOff;
        const sc = 0.9 + rand() * 0.25;
        chalet.scale.setScalar(sc);
        group.add(chalet);
      }
    }

    const passengerMeshes: THREE.Group[] = [];
    const visCount = Math.min(5, stopDef.waitingCount);
    for (let p = 0; p < visCount; p++) {
      const fig = createPassengerFigure(
        jacketPalette[Math.floor(rand() * jacketPalette.length)],
        pantsPalette[Math.floor(rand() * pantsPalette.length)],
        personGeos,
        skinMat,
        disposables,
      );
      const offsetAlong = (p - (visCount - 1) * 0.5) * 0.95;
      const offsetLat = bayLat + 2.45 + (rand() - 0.5) * 0.45;
      const wx = s.pos.x + s.right.x * offsetLat + s.tangent.x * offsetAlong;
      const wz = s.pos.z + s.right.z * offsetLat + s.tangent.z * offsetAlong;
      fig.position.set(wx, s.pos.y + 0.15, wz);
      fig.rotation.y = Math.atan2(-s.right.x, -s.right.z);
      fig.userData.phase = rand() * Math.PI * 2;
      group.add(fig);
      passengerMeshes.push(fig);
    }

    stops.push({
      id: stopDef.id,
      name: stopDef.name,
      t: stopDef.t,
      distAlongRoad: s.dist,
      bayCenter,
      forward: s.tangent.clone(),
      right: s.right.clone(),
      waitingCount: stopDef.waitingCount,
      alightingCount: stopDef.alightingCount,
      completed: false,
      status: 'upcoming',
      passengerMeshes,
      beaconRing,
    });
  });

  // 14. Environmental Hazards: Dodgeable Rock Debris, Signaled Dynamic Rockfalls, Foggy Blind Corner Mist
  const debrisObstacles: DebrisObstacle[] = [];
  const rockfallZones: RockfallZoneState[] = [];
  const mistSprites: { sprite: THREE.Sprite; basePos: THREE.Vector3; phase: number }[] = [];

  const hazardRockGeo = trackGeo(new THREE.DodecahedronGeometry(0.75, 0));
  const hazardRockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c574f, roughness: 0.92, metalness: 0.04, flatShading: true }),
  );
  const mistTex = trackTex(createMistSpriteTexture());
  const mistMat = trackMat(
    new THREE.SpriteMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  );

  for (const hz of hazards) {
    const s = samples[clamp(hz.centerSampleIndex, 2, samples.length - 3)];
    if (!s) continue;

    if (hz.kind === 'debris') {
      // Cluster of small dodgeable boulders occupying outer portion of one lane (leaving >= 4.8m clear)
      const latFrac = hz.lateralFraction ?? 0.58;
      const centerLat = latFrac * s.halfWidth;
      const cx = s.pos.x + s.right.x * centerLat;
      const cz = s.pos.z + s.right.z * centerLat;
      const cy = s.pos.y - Math.sin(s.bankAngle) * centerLat;

      const offsets: [number, number, number][] = [
        [0, 0, 0.95],
        [0.65, 0.85, 0.62],
        [-0.55, -0.75, 0.58],
      ];
      for (const [ox, oz, sc] of offsets) {
        const rock = new THREE.Mesh(hazardRockGeo, hazardRockMat);
        rock.position.set(
          cx + s.right.x * ox + s.tangent.x * oz,
          cy + sc * 0.42,
          cz + s.right.z * ox + s.tangent.z * oz,
        );
        rock.scale.set(sc * 1.15, sc * 0.8, sc);
        rock.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        rock.castShadow = !isSoftwareGl;
        rock.receiveShadow = true;
        group.add(rock);
      }

      debrisObstacles.push({
        id: hz.id,
        pos: new THREE.Vector3(cx, cy + 0.5, cz),
        radius: 1.05,
        distAlongRoad: s.dist,
        active: true,
      });
    } else if (hz.kind === 'rockfall') {
      // Dynamic signaled rockfall: 3 boulders perched on inner rock wall that tumble onto shoulder as bus approaches
      const wallSide: -1 | 1 = s.rockWallSide !== 0 ? s.rockWallSide : -1;
      const boulders: RockfallBoulderState[] = [];

      for (let b = 0; b < 3; b++) {
        const sampleIdx = clamp(hz.centerSampleIndex + (b - 1) * 3, 4, samples.length - 4);
        const bs = samples[sampleIdx];
        const startLat = (bs.halfWidth + 7.5 + b * 1.2) * wallSide;
        const targetLat = (bs.halfWidth - 1.15 - b * 0.25) * wallSide;

        const startPos = new THREE.Vector3(
          bs.pos.x + bs.right.x * startLat,
          bs.pos.y + 13.5 + b * 2.5,
          bs.pos.z + bs.right.z * startLat,
        );
        const targetY = bs.pos.y - Math.sin(bs.bankAngle) * targetLat + 0.55;
        const targetPos = new THREE.Vector3(
          bs.pos.x + bs.right.x * targetLat,
          targetY,
          bs.pos.z + bs.right.z * targetLat,
        );

        const radius = 0.72 + b * 0.12;
        const mesh = new THREE.Mesh(hazardRockGeo, hazardRockMat);
        mesh.scale.set(radius * 1.35, radius * 1.05, radius * 1.25);
        mesh.position.copy(startPos);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = true;
        group.add(mesh);

        boulders.push({
          mesh,
          startPos,
          targetPos,
          pos: startPos.clone(),
          vel: new THREE.Vector3(),
          rotSpeed: new THREE.Vector3(2.2 + b, 1.8, 2.5 - b * 0.4),
          radius: radius * 0.95,
          delaySec: b * 0.35,
          ageSec: 0,
          landed: false,
          bounced: false,
        });
      }

      rockfallZones.push({
        id: hz.id,
        triggerDist: s.dist,
        triggered: false,
        alertTimer: 0,
        boulders,
      });
    } else if (hz.kind === 'fog-corner') {
      // Layered translucent alpine valley mist hovering across blind hairpin apexes
      const count = 6;
      for (let m = 0; m < count; m++) {
        const sIdx = clamp(hz.centerSampleIndex + (m - 2) * 3, 2, samples.length - 3);
        const ms = samples[sIdx];
        const sprite = new THREE.Sprite(mistMat);
        const lat = (m % 2 === 0 ? -1 : 1) * (ms.halfWidth * 0.45);
        const basePos = new THREE.Vector3(
          ms.pos.x + ms.right.x * lat,
          ms.pos.y + 3.4 + (m % 3) * 1.1,
          ms.pos.z + ms.right.z * lat,
        );
        sprite.position.copy(basePos);
        sprite.scale.set(16 + (m % 3) * 4, 8.5 + (m % 2) * 2.5, 1);
        group.add(sprite);
        mistSprites.push({ sprite, basePos, phase: m * 1.2 });
      }
    }
  }

  // 15. Summit Finish Archway at Final Stop
  const lastSample = samples[samples.length - 4];
  const archGroup = new THREE.Group();
  archGroup.position.copy(lastSample.pos);
  archGroup.rotation.y = Math.atan2(lastSample.tangent.x, lastSample.tangent.z);
  const archSpan = lastSample.halfWidth + 1.1;
  const archPillarGeo = trackGeo(new THREE.BoxGeometry(0.65, 6.2, 0.65));
  const leftPillar = new THREE.Mesh(archPillarGeo, timberMat);
  leftPillar.position.set(-archSpan, 3.1, 0);
  archGroup.add(leftPillar);
  const rightPillar = new THREE.Mesh(archPillarGeo, timberMat);
  rightPillar.position.set(archSpan, 3.1, 0);
  archGroup.add(rightPillar);
  const crossBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(archSpan * 2 + 1.1, 0.85, 0.85)), timberMat);
  crossBeam.position.set(0, 6.1, 0);
  archGroup.add(crossBeam);
  group.add(archGroup);

  // 16. Instanced Multi-Part Alpine Pine Trees (Trunk + 2-Tier Conical Foliage)
  const treeCount = 720;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 2.6, 6));
  trunkGeo.translate(0, 1.3, 0);
  const lowerCanopyGeo = trackGeo(new THREE.ConeGeometry(2.25, 5.2, 7));
  lowerCanopyGeo.translate(0, 4.4, 0);
  const upperCanopyGeo = trackGeo(new THREE.ConeGeometry(1.55, 4.4, 7));
  upperCanopyGeo.translate(0, 7.2, 0);

  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.92, metalness: 0.02 }));
  const pineMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02 }));

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const lowerInst = new THREE.InstancedMesh(lowerCanopyGeo, pineMat, treeCount);
  const upperInst = new THREE.InstancedMesh(upperCanopyGeo, pineMat, treeCount);

  if (!isSoftwareGl) {
    lowerInst.castShadow = true;
    upperInst.castShadow = true;
  }
  lowerInst.receiveShadow = true;
  upperInst.receiveShadow = true;

  const treeRng = seededRandom(route.seed + 303);
  const basePineColor = new THREE.Color();
  let placedTrees = 0;

  for (let attempt = 0; attempt < treeCount * 4 && placedTrees < treeCount; attempt++) {
    let tx: number;
    let tz: number;
    if (attempt % 4 !== 0) {
      const s = samples[Math.floor(treeRng() * samples.length)];
      const side = treeRng() < 0.5 ? -1 : 1;
      const lat = s.halfWidth + 8.5 + Math.pow(treeRng(), 0.72) * 105;
      tx = s.pos.x + s.right.x * lat * side + (treeRng() - 0.5) * 14;
      tz = s.pos.z + s.right.z * lat * side + (treeRng() - 0.5) * 14;
    } else {
      tx = terrMinX + 40 + treeRng() * (terrWidth - 80);
      tz = terrMinZ + 40 + treeRng() * (terrDepth - 80);
    }

    const q = queryRoadInternal(tx, tz, _tempQuery, true);
    if (q.absLateral < q.halfWidth + 7.2) continue;
    if (q.escapeRamp && q.signedLateral > 0 && q.absLateral < q.halfWidth + 13) continue;

    let tooCloseToStop = false;
    for (let st = 0; st < stops.length; st++) {
      const dx = tx - stops[st].bayCenter.x;
      const dz = tz - stops[st].bayCenter.z;
      if (dx * dx + dz * dz < 16 * 16) {
        tooCloseToStop = true;
        break;
      }
    }
    if (tooCloseToStop) continue;

    const ty = sculptTerrainMeshHeight(tx, tz, q);
    if (ty > route.snowLine + 12) continue;

    const scale = 0.85 + treeRng() * 0.35;
    dummy.position.set(tx, ty - 0.15, tz);
    dummy.rotation.set((treeRng() - 0.5) * 0.06, treeRng() * Math.PI * 2, (treeRng() - 0.5) * 0.06);
    dummy.scale.set(scale, scale * (0.92 + treeRng() * 0.25), scale);
    dummy.updateMatrix();

    trunkInst.setMatrixAt(placedTrees, dummy.matrix);
    lowerInst.setMatrixAt(placedTrees, dummy.matrix);
    upperInst.setMatrixAt(placedTrees, dummy.matrix);

    basePineColor.setHSL(0.32 + (treeRng() - 0.5) * 0.06, 0.36 + treeRng() * 0.12, 0.18 + treeRng() * 0.1);
    lowerInst.setColorAt(placedTrees, basePineColor);
    basePineColor.offsetHSL(0, 0.02, 0.03);
    upperInst.setColorAt(placedTrees, basePineColor);

    placedTrees++;
  }

  trunkInst.count = placedTrees;
  lowerInst.count = placedTrees;
  upperInst.count = placedTrees;
  trunkInst.instanceMatrix.needsUpdate = true;
  lowerInst.instanceMatrix.needsUpdate = true;
  upperInst.instanceMatrix.needsUpdate = true;
  if (lowerInst.instanceColor) lowerInst.instanceColor.needsUpdate = true;
  if (upperInst.instanceColor) upperInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  lowerInst.computeBoundingSphere();
  upperInst.computeBoundingSphere();
  group.add(trunkInst, lowerInst, upperInst);

  // 17. Instanced Alpine Granite Boulders along Cliff Edges & Ridges
  const rockCount = 260;
  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.35, 0));
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    }),
  );
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rockInst.receiveShadow = true;

  const rockColor = new THREE.Color();
  let placedRocks = 0;
  for (let attempt = 0; attempt < rockCount * 3 && placedRocks < rockCount; attempt++) {
    const s = samples[Math.floor(treeRng() * samples.length)];
    const side = treeRng() < 0.5 ? -1 : 1;
    const lat = s.halfWidth + 5.5 + treeRng() * 52;
    const rx = s.pos.x + s.right.x * lat * side;
    const rz = s.pos.z + s.right.z * lat * side;
    const q = queryRoadInternal(rx, rz, _tempQuery, true);
    if (q.absLateral < q.halfWidth + 5.2) continue;
    if (q.escapeRamp && q.signedLateral > 0 && q.absLateral < q.halfWidth + 11.5) continue;

    const ry = sculptTerrainMeshHeight(rx, rz, q);
    const sx = 0.7 + treeRng() * 1.9;
    const sy = 0.55 + treeRng() * 1.2;
    const sz = 0.7 + treeRng() * 1.8;

    dummy.position.set(rx, ry + sy * 0.25, rz);
    dummy.rotation.set(treeRng() * Math.PI, treeRng() * Math.PI, treeRng() * Math.PI);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(placedRocks, dummy.matrix);

    const v = 0.36 + treeRng() * 0.16;
    rockColor.setRGB(v * 1.04, v * 1.0, v * 0.95);
    rockInst.setColorAt(placedRocks, rockColor);
    placedRocks++;
  }
  rockInst.count = placedRocks;
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  const resetDynamicHazards = (): void => {
    for (const rz of rockfallZones) {
      rz.triggered = false;
      rz.alertTimer = 0;
      for (const b of rz.boulders) {
        b.pos.copy(b.startPos);
        b.vel.set(0, 0, 0);
        b.ageSec = 0;
        b.landed = false;
        b.bounced = false;
        b.mesh.position.copy(b.startPos);
      }
    }
  };

  // Per-frame passenger animation, stop beacons, drifting corner mist, and dynamic signaled rockfall physics
  const update = (
    timeSec: number,
    dt: number,
    busPos: THREE.Vector3,
    busDistAlongRoad: number,
  ): string | null => {
    for (let i = 0; i < stops.length; i++) {
      const st = stops[i];
      const isUpcoming = st.status === 'upcoming';
      st.beaconRing.visible = isUpcoming;
      if (isUpcoming) {
        const pulse = 1 + Math.sin(timeSec * 3.2) * 0.08;
        st.beaconRing.scale.set(pulse, pulse, 1);
      }

      const distToBus = st.bayCenter.distanceTo(busPos);
      const busApproaching = isUpcoming && distToBus < 55;
      for (let p = 0; p < st.passengerMeshes.length; p++) {
        const pm = st.passengerMeshes[p];
        if (!pm.visible) continue;
        const arm = pm.userData.rightArm as THREE.Mesh | undefined;
        const phase = (pm.userData.phase as number) || 0;
        if (arm) {
          arm.rotation.z = busApproaching ? 2.4 + Math.sin(timeSec * 8 + phase) * 0.35 : 0;
        }
      }
    }

    // Gentle alpine mist drift at foggy blind corners
    for (let i = 0; i < mistSprites.length; i++) {
      const m = mistSprites[i];
      m.sprite.position.x = m.basePos.x + Math.sin(timeSec * 0.45 + m.phase) * 2.2;
      m.sprite.position.y = m.basePos.y + Math.cos(timeSec * 0.35 + m.phase) * 0.45;
    }

    // Signaled dynamic rockfall events when coach approaches within 38..85m
    let rockfallAlert: string | null = null;
    for (let i = 0; i < rockfallZones.length; i++) {
      const rz = rockfallZones[i];
      const distAhead = rz.triggerDist - busDistAlongRoad;
      if (!rz.triggered && distAhead > 25 && distAhead < 82) {
        rz.triggered = true;
        rz.alertTimer = 4.2;
        for (const b of rz.boulders) {
          const flightSec = 1.45;
          b.vel.set(
            (b.targetPos.x - b.startPos.x) / flightSec,
            -1.5,
            (b.targetPos.z - b.startPos.z) / flightSec,
          );
        }
      }

      if (rz.triggered) {
        if (rz.alertTimer > 0) {
          rz.alertTimer -= dt;
          rockfallAlert = 'Rockfall ahead! Slow down & steer clear of debris';
        }
        for (const b of rz.boulders) {
          if (b.landed) continue;
          b.ageSec += dt;
          if (b.ageSec < b.delaySec) continue;

          b.vel.y -= 13.5 * dt;
          b.pos.addScaledVector(b.vel, dt);
          b.mesh.rotation.x += b.rotSpeed.x * dt;
          b.mesh.rotation.y += b.rotSpeed.y * dt;
          b.mesh.rotation.z += b.rotSpeed.z * dt;

          if (b.pos.y <= b.targetPos.y) {
            b.pos.y = b.targetPos.y;
            if (!b.bounced) {
              b.bounced = true;
              b.vel.y = Math.abs(b.vel.y) * 0.32;
              b.vel.x *= 0.38;
              b.vel.z *= 0.38;
            } else {
              b.landed = true;
              b.vel.set(0, 0, 0);
            }
          }
          b.mesh.position.copy(b.pos);
        }
      }
    }

    return rockfallAlert;
  };

  return {
    group,
    samples,
    totalLength,
    signs,
    hazards,
    stops,
    debrisObstacles,
    rockfallZones,
    roadHalfWidth: nominalRoadHalfWidth,
    guardrailLateral: nominalGuardrailLateral,
    queryRoad,
    terrainHeightAt,
    resetDynamicHazards,
    update,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
