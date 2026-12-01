import * as THREE from 'three';
import type { RouteDefinition } from './types';
import {
  createChevronSignTexture,
  createRoadAsphaltTexture,
  createSkyDomeTexture,
  createStopBayTexture,
  createStopSignTexture,
} from './textures';

export interface RoadSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  t: number;
  dist: number;
  grade: number;
  curvature: number;
}

export interface RoadQueryResult {
  sampleIndex: number;
  t: number;
  distAlongRoad: number;
  signedLateral: number;
  absLateral: number;
  roadY: number;
  grade: number;
  curvature: number;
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
  passengerMeshes: THREE.Group[];
  beaconRing: THREE.Mesh;
}

export interface MountainWorld {
  group: THREE.Group;
  samples: RoadSample[];
  totalLength: number;
  stops: StopWorldEntity[];
  roadHalfWidth: number;
  guardrailLateral: number;
  queryRoad: (x: number, z: number, out?: RoadQueryResult) => RoadQueryResult;
  terrainHeightAt: (x: number, z: number) => number;
  update: (timeSec: number, busPos: THREE.Vector3) => void;
  dispose: () => void;
}

const UP = new THREE.Vector3(0, 1, 0);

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
  const h1 = Math.sin(x * 0.0065 + sx) * Math.cos(z * 0.0058 + sz) * 34;
  const h2 = Math.sin((x * 0.013 - z * 0.011) + sx * 1.4) * 18;
  const h3 = Math.cos((x * 0.024 + z * 0.022) + sz * 0.8) * 7.5;
  const h4 = Math.sin(x * 0.052 + z * 0.047) * 2.4;
  // Gentle alpine rise further along -Z so distant peaks soar majestically
  const macroRise = Math.max(0, -z * 0.068);
  // Side ridges rise on far left/right flanks to frame the mountain valley naturally
  const flankRise = Math.pow(Math.abs(x) / 220, 1.7) * 38;
  return 8 + h1 + h2 + h3 + h4 + macroRise + flankRise;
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

  const roadHalfWidth = 4.7;
  const shoulderWidth = 5.4;
  const guardrailLateral = 5.25;

  // 1. Build Smooth 3D Mountain Road Spline
  const controlPts = route.waypoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(controlPts, false, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  const sampleStep = 3.0;
  const sampleCount = Math.max(120, Math.ceil(totalLength / sampleStep));

  const samples: RoadSample[] = [];
  const rawPts = curve.getSpacedPoints(sampleCount);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < rawPts.length; i++) {
    const pos = rawPts[i];
    if (pos.x < minX) minX = pos.x;
    if (pos.x > maxX) maxX = pos.x;
    if (pos.z < minZ) minZ = pos.z;
    if (pos.z > maxZ) maxZ = pos.z;

    const prev = rawPts[Math.max(0, i - 1)];
    const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, UP).normalize();
    const horizLen = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
    const grade = (next.y - prev.y) / horizLen;

    samples.push({
      pos,
      tangent,
      right,
      t: i / (rawPts.length - 1),
      dist: (i / (rawPts.length - 1)) * totalLength,
      grade,
      curvature: 0,
    });
  }

  // Compute curvature for guardrails & chevron warning signs
  for (let i = 1; i < samples.length - 1; i++) {
    const tPrev = samples[i - 1].tangent;
    const tNext = samples[i + 1].tangent;
    const dHeading = Math.atan2(
      tPrev.x * tNext.z - tPrev.z * tNext.x,
      tPrev.x * tNext.x + tPrev.z * tNext.z,
    );
    samples[i].curvature = dHeading / (sampleStep * 2);
  }

  // 2. Spatial Hash Grid for Fast Nearest-Road Query
  const cellSize = 20;
  const spatialGrid = new Map<string, number[]>();
  const cellKey = (cx: number, cz: number) => `${cx},${cz}`;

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

  const queryRoad = (x: number, z: number, out?: RoadQueryResult): RoadQueryResult => {
    const res: RoadQueryResult = out ?? {
      sampleIndex: 0,
      t: 0,
      distAlongRoad: 0,
      signedLateral: 0,
      absLateral: 999,
      roadY: 0,
      grade: 0,
      curvature: 0,
      closestPoint: new THREE.Vector3(),
      tangent: new THREE.Vector3(0, 0, -1),
      right: new THREE.Vector3(1, 0, 0),
    };

    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);

    let bestIdx = -1;
    let bestDistSq = Infinity;

    // Search local 3x3 cells first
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

    // Fallback broader search if far off-road (used during outer terrain generation)
    if (bestIdx === -1) {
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

    // Refine interpolation along adjacent segment [bestIdx-1 .. bestIdx+1]
    const i0 = Math.max(0, bestIdx - 1);
    const i1 = Math.min(samples.length - 1, bestIdx + 1);

    let refinedT = samples[bestIdx].t;
    let refinedDist = samples[bestIdx].dist;
    let refinedY = samples[bestIdx].pos.y;
    let refinedGrade = samples[bestIdx].grade;
    let refinedCurv = samples[bestIdx].curvature;
    let cpX = samples[bestIdx].pos.x;
    let cpZ = samples[bestIdx].pos.z;
    let tanX = samples[bestIdx].tangent.x;
    let tanY = samples[bestIdx].tangent.y;
    let tanZ = samples[bestIdx].tangent.z;
    let rgtX = samples[bestIdx].right.x;
    let rgtZ = samples[bestIdx].right.z;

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

    res.sampleIndex = bestIdx;
    res.t = refinedT;
    res.distAlongRoad = refinedDist;
    res.signedLateral = signedLateral;
    res.absLateral = absLateral;
    res.roadY = refinedY;
    res.grade = refinedGrade;
    res.curvature = refinedCurv;
    res.closestPoint.set(cpX, refinedY, cpZ);
    res.tangent.set(tanX, tanY, tanZ);
    res.right.set(rgtX, 0, rgtZ);
    return res;
  };

  // Precompute stop distances along road so terrain flattens nicely for pull-off bays
  const stopZones = route.stops.map((s) => ({
    dist: s.t * totalLength,
  }));

  const _tempQuery: RoadQueryResult = {
    sampleIndex: 0,
    t: 0,
    distAlongRoad: 0,
    signedLateral: 0,
    absLateral: 0,
    roadY: 0,
    grade: 0,
    curvature: 0,
    closestPoint: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
  };

  const terrainHeightAt = (x: number, z: number): number => {
    const q = queryRoad(x, z, _tempQuery);
    const natural = rawMountainHeight(x, z, route.seed);

    // Check if near a right-side bus stop pull-off pocket
    let extraRightWidth = 0;
    if (q.signedLateral > 0) {
      for (let i = 0; i < stopZones.length; i++) {
        const dAlong = Math.abs(q.distAlongRoad - stopZones[i].dist);
        if (dAlong < 24) {
          const factor = 1 - smoothstep(13, 24, dAlong);
          extraRightWidth = Math.max(extraRightWidth, factor * 6.5);
        }
      }
    }

    const flatHalf = shoulderWidth + extraRightWidth;
    if (q.absLateral <= flatHalf) {
      return q.roadY;
    }

    const blend = smoothstep(flatHalf, flatHalf + 26, q.absLateral);
    // Keep embankment slightly lower than road shoulder right at edge to avoid clipping
    const targetNatural = natural;
    return q.roadY * (1 - blend) + targetNatural * blend;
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
  const skyDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1450, 24, 16)), skyMat);
  skyDome.position.set((minX + maxX) * 0.5, 40, (minZ + maxZ) * 0.5);
  group.add(skyDome);

  // 4. Sculpted Hilly Terrain Heightfield Mesh (extends 260m beyond route bounds)
  const pad = 250;
  const terrMinX = minX - pad;
  const terrMaxX = maxX + pad;
  const terrMinZ = minZ - pad;
  const terrMaxZ = maxZ + pad;
  const terrWidth = terrMaxX - terrMinX;
  const terrDepth = terrMaxZ - terrMinZ;

  const segX = 160;
  const segZ = 210;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(terrWidth, terrDepth, segX, segZ));
  terrainGeo.rotateX(-Math.PI / 2);

  const centerX = (terrMinX + terrMaxX) * 0.5;
  const centerZ = (terrMinZ + terrMaxZ) * 0.5;
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + centerX;
    const wz = posAttr.getZ(i) + centerZ;
    const wy = terrainHeightAt(wx, wz);
    // Sink terrain slightly beneath the road surface so asphalt ribbon sits cleanly proud
    const q = queryRoad(wx, wz, _tempQuery);
    const roadSink = q.absLateral < shoulderWidth + 1.5 ? 0.14 * (1 - smoothstep(roadHalfWidth, shoulderWidth + 1.5, q.absLateral)) : 0;
    posAttr.setXYZ(i, wx, wy - roadSink, wz);
  }
  terrainGeo.computeVertexNormals();

  // Compute rich biome vertex colors (meadow, pine forest, rocky cliff, snow peaks, gravel shoulder)
  const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cMeadow = new THREE.Color(0x4c6e3b);
  const cForest = new THREE.Color(0x2f4d2d);
  const cRock = new THREE.Color(0x6d6860);
  const cSnow = new THREE.Color(0xe9eef4);
  const cGravel = new THREE.Color(0x6e6456);
  const cTemp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i);
    const wy = posAttr.getY(i);
    const wz = posAttr.getZ(i);
    const ny = normAttr.getY(i);

    const q = queryRoad(wx, wz, _tempQuery);

    // Base meadow-to-forest elevation gradient
    const elevMix = smoothstep(12, 72, wy);
    cTemp.copy(cMeadow).lerp(cForest, elevMix);

    // Subtle organic noise modulation
    const patch = (Math.sin(wx * 0.045) * Math.cos(wz * 0.045)) * 0.06;
    cTemp.offsetHSL(0, 0, patch);

    // Steep cliff rock faces
    const steepness = 1 - smoothstep(0.62, 0.86, ny);
    cTemp.lerp(cRock, steepness * 0.92);

    // Snowline peaks
    const snowBlend = smoothstep(route.snowLine - 8, route.snowLine + 14, wy) * smoothstep(0.55, 0.82, ny);
    cTemp.lerp(cSnow, snowBlend * 0.9);

    // Gravel embankment right alongside the road
    const shoulderBlend = 1 - smoothstep(roadHalfWidth, shoulderWidth + 5.5, q.absLateral);
    cTemp.lerp(cGravel, shoulderBlend * 0.85);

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

  // 5. Continuous Winding Asphalt Road Ribbon Mesh
  const { map: asphaltMap, roughnessMap: asphaltRoughMap } = createRoadAsphaltTexture(maxAnisotropy);
  trackTex(asphaltMap);
  trackTex(asphaltRoughMap);

  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const leftX = s.pos.x - s.right.x * roadHalfWidth;
    const leftZ = s.pos.z - s.right.z * roadHalfWidth;
    const rightX = s.pos.x + s.right.x * roadHalfWidth;
    const rightZ = s.pos.z + s.right.z * roadHalfWidth;
    const y = s.pos.y + 0.04;

    roadVerts.push(leftX, y, leftZ, rightX, y, rightZ);
    const vCoord = s.dist / 14;
    roadUvs.push(0, vCoord, 1, vCoord);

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
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      roughnessMap: asphaltRoughMap,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 6. Mountain Cliffside Guardrails (Steel Posts + Continuous Metal Beam Ribbons)
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2cbd4,
      roughness: 0.36,
      metalness: 0.72,
    }),
  );
  const postMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c646d,
      roughness: 0.55,
      metalness: 0.55,
    }),
  );

  const isInsideStopPocket = (dist: number, side: number): boolean => {
    if (side < 0) return false;
    for (let i = 0; i < stopZones.length; i++) {
      if (Math.abs(dist - stopZones[i].dist) < 22) return true;
    }
    return false;
  };

  // Collect post transforms and rail segments for both sides
  const postMatrices: THREE.Matrix4[] = [];
  const railVerts: number[] = [];
  const railIndices: number[] = [];
  const dummy = new THREE.Object3D();

  for (const side of [-1, 1]) {
    let prevActive = false;
    let prevBaseIndex = -1;

    for (let i = 2; i < samples.length - 2; i++) {
      const s = samples[i];
      const inStop = isInsideStopPocket(s.dist, side);
      const px = s.pos.x + s.right.x * (guardrailLateral * side);
      const pz = s.pos.z + s.right.z * (guardrailLateral * side);

      // Check if terrain outside this shoulder drops or curve is sharp — always guard drop-offs & bends
      const outerX = s.pos.x + s.right.x * ((guardrailLateral + 9) * side);
      const outerZ = s.pos.z + s.right.z * ((guardrailLateral + 9) * side);
      const drop = s.pos.y - terrainHeightAt(outerX, outerZ);
      const needGuard = !inStop && (drop > 0.3 || Math.abs(s.curvature) > 0.0025 || i % 1 === 0);

      if (!needGuard) {
        prevActive = false;
        continue;
      }

      // Add W-beam ribbon vertices (two heights: 0.48m and 0.78m)
      const baseIdx = railVerts.length / 3;
      const yBottom = s.pos.y + 0.44;
      const yTop = s.pos.y + 0.78;
      railVerts.push(px, yBottom, pz, px, yTop, pz);

      if (prevActive && prevBaseIndex >= 0) {
        const a = prevBaseIndex;
        const b = prevBaseIndex + 1;
        const c = baseIdx;
        const d = baseIdx + 1;
        // Double-sided ribbon via winding on both sides
        railIndices.push(a, c, b, b, c, d);
        railIndices.push(a, b, c, b, d, c);
      }

      if (i % 2 === 0) {
        dummy.position.set(px, s.pos.y + 0.42, pz);
        dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());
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
    const railMesh = new THREE.Mesh(railGeo, railMat);
    group.add(railMesh);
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

  // 7. Curve Chevron Warning Signs on Sharp Switchbacks
  const chevronTex = trackTex(createChevronSignTexture(maxAnisotropy));
  const chevronMat = trackMat(new THREE.MeshStandardMaterial({ map: chevronTex, roughness: 0.4, metalness: 0.1 }));
  const chevronPostGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 6));
  const chevronBoardGeo = trackGeo(new THREE.BoxGeometry(0.85, 0.85, 0.06));

  for (let i = 6; i < samples.length - 6; i += 6) {
    const s = samples[i];
    if (Math.abs(s.curvature) > 0.0085) {
      // Place sign on outside of the curve
      const outerSide = s.curvature > 0 ? -1 : 1;
      if (isInsideStopPocket(s.dist, outerSide)) continue;
      const sx = s.pos.x + s.right.x * (guardrailLateral + 0.95) * outerSide;
      const sz = s.pos.z + s.right.z * (guardrailLateral + 0.95) * outerSide;
      const sy = terrainHeightAt(sx, sz);

      const signGroup = new THREE.Group();
      signGroup.position.set(sx, sy, sz);
      // Face oncoming driver (-tangent)
      signGroup.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);

      const pMesh = new THREE.Mesh(chevronPostGeo, postMat);
      pMesh.position.y = 1.0;
      signGroup.add(pMesh);

      const bMesh = new THREE.Mesh(chevronBoardGeo, chevronMat);
      bMesh.position.y = 1.85;
      if (outerSide > 0) {
        bMesh.scale.x = -1;
      }
      signGroup.add(bMesh);
      group.add(signGroup);
    }
  }

  // 8. Scenic Mountain Bus Stops (Pull-Off Bays, Timber Shelters, Route Signs, Waiting Passengers)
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

  const jacketPalette = [0xc2410c, 0x1d4ed8, 0x15803d, 0x7c2d12, 0xb45309, 0x334155];
  const pantsPalette = [0x1e293b, 0x374151, 0x44403c];
  const rand = seededRandom(route.seed + 77);

  const stops: StopWorldEntity[] = [];

  route.stops.forEach((stopDef, idx) => {
    const sampleIdx = Math.min(samples.length - 2, Math.max(2, Math.round(stopDef.t * (samples.length - 1))));
    const s = samples[sampleIdx];
    const headingY = Math.atan2(s.tangent.x, s.tangent.z);

    // Bay center sits on right-side paved shoulder pocket (+5.6m lateral)
    const bayCenter = new THREE.Vector3(
      s.pos.x + s.right.x * 5.3,
      s.pos.y + 0.06,
      s.pos.z + s.right.z * 5.3,
    );

    // Painted Bus Stop Bay Pad
    const bayMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.4, 15.5)), stopBayMat);
    bayMesh.position.copy(bayCenter);
    bayMesh.rotation.order = 'YXZ';
    bayMesh.rotation.y = headingY;
    bayMesh.rotation.x = -Math.PI / 2;
    bayMesh.receiveShadow = true;
    group.add(bayMesh);

    // Subtle glowing amber perimeter marker ring for clear visibility from afar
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

    // Timber Alpine Bus Shelter just to the right of the bay (+9.1m lateral)
    const shelterGroup = new THREE.Group();
    const shelterPos = new THREE.Vector3(
      s.pos.x + s.right.x * 9.0,
      s.pos.y,
      s.pos.z + s.right.z * 9.0,
    );
    shelterGroup.position.copy(shelterPos);
    shelterGroup.rotation.y = headingY;

    // Concrete platform base
    const plat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.22, 6.2)), postMat);
    plat.position.y = 0.11;
    plat.receiveShadow = true;
    shelterGroup.add(plat);

    // 4 Timber posts
    const sPostGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.75, 0.18));
    for (const px of [-0.95, 0.95]) {
      for (const pz of [-2.4, 2.4]) {
        const post = new THREE.Mesh(sPostGeo, timberMat);
        post.position.set(px, 1.48, pz);
        post.castShadow = !isSoftwareGl;
        shelterGroup.add(post);
      }
    }

    // Slanted Alpine Slate Roof
    const sRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.9, 0.22, 6.4)), roofSlateMat);
    sRoof.position.set(0.08, 2.95, 0);
    sRoof.rotation.z = -0.18;
    sRoof.castShadow = !isSoftwareGl;
    shelterGroup.add(sRoof);

    // Back glass windbreak & wooden bench
    const backGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 2.0, 4.6)), shelterGlassMat);
    backGlass.position.set(0.92, 1.42, 0);
    shelterGroup.add(backGlass);

    const bench = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.12, 3.6)), timberMat);
    bench.position.set(0.52, 0.65, 0);
    shelterGroup.add(bench);

    // Warm overhead shelter lantern
    const lantern = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.72)), lanternMat);
    lantern.position.set(-0.2, 2.74, 0);
    shelterGroup.add(lantern);

    // Tall Roadside Bus Stop Signpost with procedural stop name
    const signTex = trackTex(createStopSignTexture(stopDef.name, idx, maxAnisotropy));
    const signFaceMat = trackMat(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42, metalness: 0.08 }));
    const signPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 3.8, 8)), postMat);
    signPole.position.set(-1.1, 1.9, -3.5);
    shelterGroup.add(signPole);

    const signBoard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 1.1, 0.1)), signFaceMat);
    signBoard.position.set(-0.6, 3.5, -3.5);
    signBoard.rotation.y = -Math.PI / 2;
    shelterGroup.add(signBoard);

    group.add(shelterGroup);

    // Composite Waiting Passengers standing at the shelter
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
      const offsetLat = 7.75 + (rand() - 0.5) * 0.5;
      const wx = s.pos.x + s.right.x * offsetLat + s.tangent.x * offsetAlong;
      const wz = s.pos.z + s.right.z * offsetLat + s.tangent.z * offsetAlong;
      fig.position.set(wx, s.pos.y + 0.15, wz);
      // Face the road (-right)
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
      passengerMeshes,
      beaconRing,
    });
  });

  // 9. Summit Finish Archway at Final Stop
  const lastSample = samples[samples.length - 4];
  const archGroup = new THREE.Group();
  archGroup.position.copy(lastSample.pos);
  archGroup.rotation.y = Math.atan2(lastSample.tangent.x, lastSample.tangent.z);
  const archPillarGeo = trackGeo(new THREE.BoxGeometry(0.65, 6.2, 0.65));
  const leftPillar = new THREE.Mesh(archPillarGeo, timberMat);
  leftPillar.position.set(-5.6, 3.1, 0);
  archGroup.add(leftPillar);
  const rightPillar = new THREE.Mesh(archPillarGeo, timberMat);
  rightPillar.position.set(5.6, 3.1, 0);
  archGroup.add(rightPillar);
  const crossBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 0.85, 0.85)), timberMat);
  crossBeam.position.set(0, 6.1, 0);
  archGroup.add(crossBeam);
  group.add(archGroup);

  // 10. Instanced Multi-Part Alpine Pine Trees (Trunk + 2-Tier Conical Foliage with Color/Scale Variation)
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
    // Cluster 75% of trees near the scenic corridor, 25% across distant hillsides
    let tx: number;
    let tz: number;
    if (attempt % 4 !== 0) {
      const s = samples[Math.floor(treeRng() * samples.length)];
      const side = treeRng() < 0.5 ? -1 : 1;
      const lat = 12 + Math.pow(treeRng(), 0.72) * 105;
      tx = s.pos.x + s.right.x * lat * side + (treeRng() - 0.5) * 14;
      tz = s.pos.z + s.right.z * lat * side + (treeRng() - 0.5) * 14;
    } else {
      tx = terrMinX + 40 + treeRng() * (terrWidth - 80);
      tz = terrMinZ + 40 + treeRng() * (terrDepth - 80);
    }

    const q = queryRoad(tx, tz, _tempQuery);
    if (q.absLateral < 11.2) continue;

    // Keep bus stop shelters clear
    let tooCloseToStop = false;
    for (let st = 0; st < stops.length; st++) {
      const dx = tx - stops[st].bayCenter.x;
      const dz = tz - stops[st].bayCenter.z;
      if (dx * dx + dz * dz < 14 * 14) {
        tooCloseToStop = true;
        break;
      }
    }
    if (tooCloseToStop) continue;

    const ty = terrainHeightAt(tx, tz);
    // Avoid placing pines deep above snowline
    if (ty > route.snowLine + 12) continue;

    const scale = 0.85 + treeRng() * 0.35; // +-15% variation
    dummy.position.set(tx, ty - 0.15, tz);
    dummy.rotation.set((treeRng() - 0.5) * 0.06, treeRng() * Math.PI * 2, (treeRng() - 0.5) * 0.06);
    dummy.scale.set(scale, scale * (0.92 + treeRng() * 0.25), scale);
    dummy.updateMatrix();

    trunkInst.setMatrixAt(placedTrees, dummy.matrix);
    lowerInst.setMatrixAt(placedTrees, dummy.matrix);
    upperInst.setMatrixAt(placedTrees, dummy.matrix);

    // Subtle alpine spruce-to-pine hue/lightness tint variation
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

  // 11. Instanced Alpine Granite Boulders along Cliff Edges & Ridges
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
    const lat = 9.5 + treeRng() * 55;
    const rx = s.pos.x + s.right.x * lat * side;
    const rz = s.pos.z + s.right.z * lat * side;
    const q = queryRoad(rx, rz, _tempQuery);
    if (q.absLateral < 9.2) continue;

    const ry = terrainHeightAt(rx, rz);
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

  // Per-frame subtle passenger idle/wave & stop beacon update
  const update = (timeSec: number, busPos: THREE.Vector3): void => {
    for (let i = 0; i < stops.length; i++) {
      const st = stops[i];
      st.beaconRing.visible = !st.completed;
      if (!st.completed) {
        const pulse = 1 + Math.sin(timeSec * 3.2) * 0.08;
        st.beaconRing.scale.set(pulse, pulse, 1);
      }

      const distToBus = st.bayCenter.distanceTo(busPos);
      const busApproaching = !st.completed && distToBus < 55;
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
  };

  return {
    group,
    samples,
    totalLength,
    stops,
    roadHalfWidth,
    guardrailLateral,
    queryRoad,
    terrainHeightAt,
    update,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
