import * as THREE from 'three';
import { createContactShadowTexture, createMarqueeTexture } from './textures';

export interface BusVisualRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheelMeshes: THREE.Object3D[];
  doorLeafFront: THREE.Mesh;
  doorLeafRear: THREE.Mesh;
  doorStepLight: THREE.PointLight;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightLeft: THREE.SpotLight;
  headlightRight: THREE.SpotLight;
  steeringWheel: THREE.Group;
  cockpitAnchor: THREE.Object3D;
  hoodAnchor: THREE.Object3D;
  exhaustOrigin: THREE.Object3D;
  dispose: () => void;
}

export function createBusModel(maxAnisotropy: number, isSoftwareGl: boolean): BusVisualRig {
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

  const root = new THREE.Group();
  // Bottom-center pivot sits on ground y = 0; forward is -Z
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // --- PBR Material Palette (varied roughness & metalness >= 0.25 contrast) ---
  const saffronPaintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd97706,
      roughness: 0.24,
      metalness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    }),
  );

  const ivoryRoofMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4efe4,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
    }),
  );

  const slateSkirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.68,
      metalness: 0.15,
    }),
  );

  const rubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x17191d,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );

  const brushedAlumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd5dce6,
      roughness: 0.24,
      metalness: 0.88,
    }),
  );

  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x141920,
      roughness: 0.72,
      metalness: 0.22,
    }),
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x162432,
      roughness: 0.08,
      metalness: 0.2,
      transparent: true,
      opacity: 0.62,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      depthWrite: false,
    }),
  );

  const interiorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262e38,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );

  const seatFabricMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b3a2b,
      roughness: 0.9,
      metalness: 0.0,
    }),
  );

  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8e6,
      emissive: 0xfff1c4,
      emissiveIntensity: 1.6,
      roughness: 0.15,
      metalness: 0.1,
    }),
  );

  const brakeLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      emissive: 0xef4444,
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.1,
    }),
  );

  const amberMarkerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.1,
    }),
  );

  // Dimensions: Length = 9.2m (z from -4.6 front to +4.6 rear), Width = 2.55m, Height = 3.2m
  const width = 2.52;

  // 1. Primary Lower Chassis & Saffron Body Shell (ExtrudeGeometry side silhouette with beveled nose)
  const lowerShape = new THREE.Shape();
  lowerShape.moveTo(-4.45, 0.52);
  lowerShape.lineTo(4.45, 0.52);
  lowerShape.lineTo(4.52, 0.85);
  lowerShape.lineTo(4.52, 1.72);
  lowerShape.lineTo(-4.48, 1.72);
  lowerShape.lineTo(-4.58, 1.32);
  lowerShape.lineTo(-4.55, 0.68);
  lowerShape.closePath();

  const lowerGeo = trackGeo(
    new THREE.ExtrudeGeometry(lowerShape, {
      depth: width - 0.12,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    }),
  );
  // Rotate so X->Z (length along Z), extrusion depth along X
  lowerGeo.center();
  lowerGeo.rotateY(Math.PI / 2);
  const lowerBody = new THREE.Mesh(lowerGeo, saffronPaintMat);
  lowerBody.position.set(0, 1.14, 0);
  lowerBody.castShadow = !isSoftwareGl;
  lowerBody.receiveShadow = true;
  bodyGroup.add(lowerBody);

  // 2. Dark Slate Lower Luggage Skirt & Bumpers
  const skirtMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 0.04, 0.36, 8.92)), slateSkirtMat);
  skirtMesh.position.set(0, 0.64, 0.02);
  skirtMesh.castShadow = !isSoftwareGl;
  skirtMesh.receiveShadow = true;
  bodyGroup.add(skirtMesh);

  // Ivory Alpine Livery Racing Stripe along sides
  const stripeGeo = trackGeo(new THREE.BoxGeometry(width + 0.05, 0.18, 8.85));
  const stripeMesh = new THREE.Mesh(stripeGeo, ivoryRoofMat);
  stripeMesh.position.set(0, 1.48, 0.02);
  bodyGroup.add(stripeMesh);

  // 3. Upper Cabin Pillars & Sculpted Ivory Roof Canopy
  const roofGeo = trackGeo(new THREE.BoxGeometry(width - 0.04, 0.34, 8.75));
  const roofMesh = new THREE.Mesh(roofGeo, ivoryRoofMat);
  roofMesh.position.set(0, 2.98, 0.06);
  roofMesh.castShadow = !isSoftwareGl;
  roofMesh.receiveShadow = true;
  bodyGroup.add(roofMesh);

  // Rounded front forehead brow over windshield
  const browMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.08, 0.38, 0.52)), saffronPaintMat);
  browMesh.position.set(0, 2.92, -4.22);
  browMesh.rotation.x = 0.24;
  bodyGroup.add(browMesh);

  // Rear solid engine bulkhead
  const rearWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.06, 1.25, 0.32)), saffronPaintMat);
  rearWall.position.set(0, 2.28, 4.34);
  rearWall.castShadow = !isSoftwareGl;
  bodyGroup.add(rearWall);

  // Window Pillars (A, B, C, D, E pillars on both sides for authentic coach silhouette)
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.11, 1.22, 0.14));
  const pillarZPositions = [-4.32, -2.55, -0.85, 0.85, 2.55, 4.22];
  for (const pz of pillarZPositions) {
    for (const side of [-1, 1]) {
      // Skip right-side B-pillar slot where door sits slightly forward
      const p = new THREE.Mesh(pillarGeo, darkTrimMat);
      p.position.set(side * (width / 2 - 0.06), 2.3, pz);
      if (pz === -4.32) {
        p.rotation.x = -0.16;
      }
      bodyGroup.add(p);
    }
  }

  // 4. Panoramic Tinted Side Windows & Sloped Windshield
  const leftGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8.5, 1.08)), glassMat);
  leftGlass.position.set(-width / 2 - 0.005, 2.29, -0.02);
  leftGlass.rotation.y = -Math.PI / 2;
  leftGlass.renderOrder = 4;
  bodyGroup.add(leftGlass);

  // Right side glass behind the passenger door
  const rightGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(7.2, 1.08)), glassMat);
  rightGlass.position.set(width / 2 + 0.005, 2.29, 0.64);
  rightGlass.rotation.y = Math.PI / 2;
  rightGlass.renderOrder = 4;
  bodyGroup.add(rightGlass);

  // Front windshield
  const windshield = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(width - 0.16, 1.18)), glassMat);
  windshield.position.set(0, 2.28, -4.42);
  windshield.rotation.x = -0.15;
  windshield.rotation.y = Math.PI;
  windshield.renderOrder = 5;
  bodyGroup.add(windshield);

  // 5. Interior Cabin & Driver Cockpit (visible through glass & in Cockpit Camera!)
  const cabinFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.24, 0.12, 8.3)), interiorMat);
  cabinFloor.position.set(0, 1.12, 0.0);
  bodyGroup.add(cabinFloor);

  // Dashboard console
  const dash = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.28, 0.42, 0.65)), darkTrimMat);
  dash.position.set(0, 1.62, -4.02);
  bodyGroup.add(dash);

  // Instrument hood in front of driver (left side, x = -0.68)
  const gaugeHood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.16, 0.42)), slateSkirtMat);
  gaugeHood.position.set(-0.68, 1.88, -4.08);
  bodyGroup.add(gaugeHood);

  // Steering column + rotating steering wheel
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-0.68, 1.82, -3.66);
  steeringWheel.rotation.x = 0.55;
  const wheelRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.24, 0.026, 10, 24)), darkTrimMat);
  steeringWheel.add(wheelRim);
  const wheelHub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12)), brushedAlumMat);
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelHub);
  const spoke1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.44, 0.032, 0.024)), darkTrimMat);
  steeringWheel.add(spoke1);
  const spoke2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.22, 0.024)), darkTrimMat);
  spoke2.position.y = -0.11;
  steeringWheel.add(spoke2);
  bodyGroup.add(steeringWheel);

  // Passenger seat rows (visible through tinted windows)
  const seatGeo = trackGeo(new THREE.BoxGeometry(0.86, 0.72, 0.48));
  for (let row = 0; row < 5; row++) {
    const rz = -1.7 + row * 1.25;
    const leftSeat = new THREE.Mesh(seatGeo, seatFabricMat);
    leftSeat.position.set(-0.66, 1.56, rz);
    bodyGroup.add(leftSeat);
    const rightSeat = new THREE.Mesh(seatGeo, seatFabricMat);
    rightSeat.position.set(0.66, 1.56, rz);
    bodyGroup.add(rightSeat);
  }

  // 6. Roof HVAC Unit, Twin Luggage Rails & Clearance Marker Lights
  const hvacBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.55, 0.28, 2.35)), ivoryRoofMat);
  hvacBase.position.set(0, 3.26, 0.55);
  hvacBase.castShadow = !isSoftwareGl;
  bodyGroup.add(hvacBase);

  const hvacVent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.25, 0.08, 1.85)), slateSkirtMat);
  hvacVent.position.set(0, 3.41, 0.55);
  bodyGroup.add(hvacVent);

  // Brushed aluminum roof rails
  const railGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 6.2, 8));
  railGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, brushedAlumMat);
    rail.position.set(side * 1.08, 3.24, 0.65);
    bodyGroup.add(rail);
  }

  // Top amber clearance markers
  const markerGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.07, 0.08));
  for (const mx of [-0.95, 0, 0.95]) {
    const m = new THREE.Mesh(markerGeo, amberMarkerMat);
    m.position.set(mx, 3.12, -4.44);
    bodyGroup.add(m);
  }

  // 7. LED Route Marquee, Front Chrome Grille & Heavy Bumpers
  const marqueeTex = trackTex(createMarqueeTexture('42 CRESTLINE', maxAnisotropy));
  const marqueeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: marqueeTex,
      emissiveMap: marqueeTex,
      emissive: 0xffb020,
      emissiveIntensity: 1.15,
      roughness: 0.25,
    }),
  );
  const marquee = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.78, 0.3)), marqueeMat);
  marquee.position.set(0, 2.91, -4.49);
  marquee.rotation.y = Math.PI;
  marquee.rotation.x = -0.18;
  bodyGroup.add(marquee);

  // Front chrome grille slats
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.42, 0.06, 0.08)), brushedAlumMat);
    slat.position.set(0, 1.02 + i * 0.14, -4.6);
    bodyGroup.add(slat);
  }

  // Heavy front & rear bumpers
  const frontBumper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 0.1, 0.26, 0.28)), darkTrimMat);
  frontBumper.position.set(0, 0.62, -4.58);
  bodyGroup.add(frontBumper);

  const rearBumper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width + 0.1, 0.26, 0.24)), darkTrimMat);
  rearBumper.position.set(0, 0.62, 4.54);
  bodyGroup.add(rearBumper);

  // 8. Headlights, Taillights & Working Forward SpotLights
  const hlGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.16, 0.08));
  const hlLeftMesh = new THREE.Mesh(hlGeo, headlightMat);
  hlLeftMesh.position.set(-0.92, 0.96, -4.58);
  bodyGroup.add(hlLeftMesh);

  const hlRightMesh = new THREE.Mesh(hlGeo, headlightMat);
  hlRightMesh.position.set(0.92, 0.96, -4.58);
  bodyGroup.add(hlRightMesh);

  const tlGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.22, 0.08));
  const tlLeft = new THREE.Mesh(tlGeo, brakeLightMat);
  tlLeft.position.set(-0.92, 1.1, 4.55);
  bodyGroup.add(tlLeft);

  const tlRight = new THREE.Mesh(tlGeo, brakeLightMat);
  tlRight.position.set(0.92, 1.1, 4.55);
  bodyGroup.add(tlRight);

  // High third brake light bar
  const thirdBrake = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.86, 0.09, 0.07)), brakeLightMat);
  thirdBrake.position.set(0, 2.94, 4.52);
  bodyGroup.add(thirdBrake);

  // Forward SpotLights for dusk/tunnel/toggle
  const headlightLeft = new THREE.SpotLight(0xfff1cc, 0, 62, Math.PI / 5.5, 0.45, 1.3);
  headlightLeft.position.set(-0.9, 1.0, -4.65);
  const hlTargetLeft = new THREE.Object3D();
  hlTargetLeft.position.set(-1.1, 0.0, -28);
  bodyGroup.add(hlTargetLeft);
  headlightLeft.target = hlTargetLeft;
  bodyGroup.add(headlightLeft);

  const headlightRight = new THREE.SpotLight(0xfff1cc, 0, 62, Math.PI / 5.5, 0.45, 1.3);
  headlightRight.position.set(0.9, 1.0, -4.65);
  const hlTargetRight = new THREE.Object3D();
  hlTargetRight.position.set(1.1, 0.0, -28);
  bodyGroup.add(hlTargetRight);
  headlightRight.target = hlTargetRight;
  bodyGroup.add(headlightRight);

  // 9. Extended Touring-Coach Wing Mirrors
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.05, 0.05)), darkTrimMat);
    arm.position.set(side * (width / 2 + 0.14), 2.38, -4.25);
    bodyGroup.add(arm);

    const mirrorHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.44, 0.16)), darkTrimMat);
    mirrorHousing.position.set(side * (width / 2 + 0.28), 2.24, -4.28);
    bodyGroup.add(mirrorHousing);
  }

  // 10. Animated Right-Side Bi-Fold Passenger Door (z = -3.45 .. -2.55)
  const doorGeo = trackGeo(new THREE.BoxGeometry(0.09, 2.15, 0.48));
  const doorLeafFront = new THREE.Mesh(doorGeo, ivoryRoofMat);
  doorLeafFront.position.set(width / 2 + 0.02, 1.66, -3.52);
  bodyGroup.add(doorLeafFront);

  const doorLeafRear = new THREE.Mesh(doorGeo, ivoryRoofMat);
  doorLeafRear.position.set(width / 2 + 0.02, 1.66, -3.02);
  bodyGroup.add(doorLeafRear);

  const doorStepLight = new THREE.PointLight(0xffd27d, 0, 7, 1.8);
  doorStepLight.position.set(width / 2 + 0.35, 1.3, -3.26);
  bodyGroup.add(doorStepLight);

  // Rear exhaust pipe
  const exhaustPipe = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.45, 10)), brushedAlumMat);
  exhaustPipe.rotation.x = Math.PI / 2;
  exhaustPipe.position.set(-0.88, 0.48, 4.58);
  bodyGroup.add(exhaustPipe);

  const exhaustOrigin = new THREE.Object3D();
  exhaustOrigin.position.set(-0.88, 0.48, 4.86);
  bodyGroup.add(exhaustOrigin);

  // 11. Articulated Composite Wheels (Radius 0.54m, Front Steerable + Rear Dual Tires)
  const wheelMeshes: THREE.Object3D[] = [];
  const wheelRadius = 0.54;
  const tireGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.34, 20));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.58, wheelRadius * 0.58, 0.36, 16));
  rimGeo.rotateZ(Math.PI / 2);
  const lugGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.14, 0.14));

  const buildWheelAssembly = (isDual: boolean): THREE.Group => {
    const wg = new THREE.Group();
    const spinGroup = new THREE.Group();
    wg.add(spinGroup);

    const offsets = isDual ? [-0.19, 0.19] : [0];
    for (const ox of offsets) {
      const tire = new THREE.Mesh(tireGeo, rubberMat);
      tire.position.x = ox;
      tire.castShadow = !isSoftwareGl;
      spinGroup.add(tire);
    }

    const rim = new THREE.Mesh(rimGeo, brushedAlumMat);
    spinGroup.add(rim);

    // Hub bolt cross so spinning is clearly readable
    const lug = new THREE.Mesh(lugGeo, slateSkirtMat);
    spinGroup.add(lug);

    wheelMeshes.push(spinGroup);
    return wg;
  };

  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(-1.14, wheelRadius, -2.82);
  frontLeftPivot.add(buildWheelAssembly(false));
  root.add(frontLeftPivot);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(1.14, wheelRadius, -2.82);
  frontRightPivot.add(buildWheelAssembly(false));
  root.add(frontRightPivot);

  const rearLeft = buildWheelAssembly(true);
  rearLeft.position.set(-1.04, wheelRadius, 2.55);
  root.add(rearLeft);

  const rearRight = buildWheelAssembly(true);
  rearRight.position.set(1.04, wheelRadius, 2.55);
  root.add(rearRight);

  // 12. Grounded Soft Contact Shadow directly under chassis
  const contactShadowTex = trackTex(createContactShadowTexture());
  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const contactShadow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.4, 10.4)), contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.05, 0);
  root.add(contactShadow);

  // Camera anchors inside bodyGroup
  const cockpitAnchor = new THREE.Object3D();
  cockpitAnchor.position.set(-0.68, 2.34, -3.28);
  bodyGroup.add(cockpitAnchor);

  const hoodAnchor = new THREE.Object3D();
  hoodAnchor.position.set(0, 2.55, -4.45);
  bodyGroup.add(hoodAnchor);

  return {
    root,
    bodyGroup,
    frontLeftPivot,
    frontRightPivot,
    wheelMeshes,
    doorLeafFront,
    doorLeafRear,
    doorStepLight,
    brakeLightMat,
    headlightMat,
    headlightLeft,
    headlightRight,
    steeringWheel,
    cockpitAnchor,
    hoodAnchor,
    exhaustOrigin,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
