import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BusCustomization, BusModConfig } from './types';
import {
  createBusSideLiveryTexture,
  createDashboardTexture,
  createDestinationBoardTexture,
  createNumberPlateTexture,
  ProceduralTexturePack,
} from './textures';

export interface BusRig {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  defaultBody: THREE.Group;
  modBodyContainer: THREE.Group;
  wheels: THREE.Group[]; // [FL, FR, RL, RR, R2L, R2R]
  frontWheelPivots: THREE.Group[]; // [FL, FR] steering pivots
  steeringWheel: THREE.Group;
  speedNeedle: THREE.Mesh;
  rpmNeedle: THREE.Mesh;
  leftDoor: THREE.Group;
  rightDoor: THREE.Group;
  wiperLeft: THREE.Group;
  wiperRight: THREE.Group;
  headlightLeftMat: THREE.MeshStandardMaterial;
  headlightRightMat: THREE.MeshStandardMaterial;
  headlightSpotLeft: THREE.SpotLight;
  headlightSpotRight: THREE.SpotLight;
  headlightBeamGroup: THREE.Group;
  brakeLightMat: THREE.MeshStandardMaterial;
  indicatorLeftMat: THREE.MeshStandardMaterial;
  indicatorRightMat: THREE.MeshStandardMaterial;
  interiorLight: THREE.PointLight;
  cabinLightMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  roofRackGroup: THREE.Group;
  bullBarGroup: THREE.Group;
  garlandGroup: THREE.Group;
  acUnitGroup: THREE.Group;
  seatAnchors: THREE.Vector3[];
  doorWorldOffset: THREE.Vector3;
  driverEyeOffset: THREE.Vector3;
  chaseOffset: THREE.Vector3;
  colliderHalfX: number;
  colliderHalfZ: number;
  applyLivery: (custom: BusCustomization) => void;
  setModModel: (modGroup: THREE.Group | null, config: BusModConfig | null) => void;
  setHeadlights: (mode: 'off' | 'low' | 'high') => void;
  updateVisuals: (params: {
    wheelSpinRad: number;
    steerAngleRad: number;
    speedKmh: number;
    rpm: number;
    braking: boolean;
    doorProgress: number; // 0 closed .. 1 open
    wiperPhase: number;
    indicator: 'off' | 'left' | 'right' | 'hazard';
    blinkOn: boolean;
    pitchRad: number;
    rollRad: number;
    interiorLit: boolean;
  }) => void;
  dispose: () => void;
}

function buildWheelMesh(
  radius: number,
  width: number,
  style: BusCustomization['wheelStyle']
): THREE.Group {
  const wg = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1c1f24,
    roughness: 0.88,
    metalness: 0.05,
  });
  const rimColor =
    style === 'dark_sport'
      ? 0x262b33
      : style === 'heavy_chrome'
      ? 0xdce3ea
      : style === 'alloy'
      ? 0xcbd5e1
      : 0x8b95a2;
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    roughness: style === 'heavy_chrome' ? 0.14 : style === 'alloy' ? 0.25 : 0.45,
    metalness: style === 'standard' ? 0.55 : 0.88,
  });

  // Main tire cylinder oriented along X axis
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 24),
    tireMat
  );
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  wg.add(tire);

  // Sidewall tread rings
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.025, 18),
    rimMat
  );
  rim.rotation.z = Math.PI / 2;
  wg.add(rim);

  // Hub cap & lug nuts
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.22, radius * 0.26, width + 0.07, 12),
    rimMat
  );
  hub.rotation.z = Math.PI / 2;
  wg.add(hub);

  // Spokes so rotation is vividly visible
  const spokeMat = new THREE.MeshStandardMaterial({
    color: style === 'dark_sport' ? 0x11151b : 0x334155,
    roughness: 0.4,
    metalness: 0.7,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.07, radius * 0.42), spokeMat);
    spoke.position.set(0, Math.cos(a) * radius * 0.34, Math.sin(a) * radius * 0.34);
    spoke.rotation.x = -a;
    wg.add(spoke);
  }
  return wg;
}

export function createKeralaBusRig(
  textures: ProceduralTexturePack,
  initialCustom: BusCustomization,
  isSoftwareGl: boolean
): BusRig {
  const root = new THREE.Group();
  root.name = 'busRoot';

  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const defaultBody = new THREE.Group();
  bodyTilt.add(defaultBody);

  const modBodyContainer = new THREE.Group();
  modBodyContainer.visible = false;
  bodyTilt.add(modBodyContainer);

  // Contact shadow grounding plane
  const contactGeo = new THREE.PlaneGeometry(3.8, 12.6);
  const contactMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(contactGeo, contactMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  // Shared bus materials
  let sideLiveryTex = createBusSideLiveryTexture(initialCustom);
  let plateTex = createNumberPlateTexture(initialCustom.numberPlate);
  let destTex = createDestinationBoardTexture(initialCustom.routeLabel);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: initialCustom.primaryColor,
    roughness: 0.28,
    metalness: 0.3,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.45,
  });

  const sidePanelMat = new THREE.MeshPhysicalMaterial({
    map: sideLiveryTex,
    roughness: 0.3,
    metalness: 0.22,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.38,
  });

  const secondaryMat = new THREE.MeshStandardMaterial({
    color: initialCustom.secondaryColor,
    roughness: 0.38,
    metalness: 0.18,
    envMapIntensity: 1.2,
  });

  const trimDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1b2026,
    roughness: 0.68,
    metalness: 0.25,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ecf2,
    roughness: 0.1,
    metalness: 0.96,
    envMapIntensity: 1.85,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x89a9be,
    roughness: 0.05,
    metalness: 0.08,
    transparent: true,
    opacity: isSoftwareGl ? 0.32 : 0.4,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.65,
    depthWrite: false,
  });

  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x4b3b30,
    roughness: 0.78,
    metalness: 0.05,
  });

  const seatFabricMat = new THREE.MeshStandardMaterial({
    color: 0x7c2d2e,
    roughness: 0.85,
    metalness: 0.02,
  });

  // Dimensions: Length 10.6m (-5.3 front to +5.3 rear), Width 2.55m (-1.275 to +1.275), Height ~3.35m
  // Notice front of bus faces -Z!
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.34, 10.3), trimDarkMat);
  chassis.position.set(0, 0.66, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  defaultBody.add(chassis);

  // Interior floor
  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 10.2), interiorMat);
  floorMesh.position.set(0, 0.88, 0);
  floorMesh.receiveShadow = true;
  defaultBody.add(floorMesh);

  // Left side lower skirt (driver is on RIGHT side in India! Wait: RHD steering wheel!)
  // YES! Indian buses are RIGHT-HAND DRIVE (RHD):
  // Facing -Z (forward), RIGHT is +X, LEFT is -X.
  // Passenger boarding doors are on the LEFT side (-X, curbside)!
  const rightSideLower = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.08, 10.2), sidePanelMat);
  rightSideLower.position.set(1.24, 1.44, 0);
  rightSideLower.castShadow = true;
  defaultBody.add(rightSideLower);

  // Left side lower skirt split for front & rear pneumatic doors
  const leftRearSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.08, 1.4), sidePanelMat);
  leftRearSkirt.position.set(-1.24, 1.44, 4.4);
  leftRearSkirt.castShadow = true;
  defaultBody.add(leftRearSkirt);

  const leftMidSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.08, 5.7), sidePanelMat);
  leftMidSkirt.position.set(-1.24, 1.44, -0.3);
  leftMidSkirt.castShadow = true;
  defaultBody.add(leftMidSkirt);

  const leftFrontNoseSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.08, 0.72), sidePanelMat);
  leftFrontNoseSkirt.position.set(-1.24, 1.44, -4.74);
  leftFrontNoseSkirt.castShadow = true;
  defaultBody.add(leftFrontNoseSkirt);

  // Sculpted front face (curved aerodynamic Kerala bus nose using bevelled ExtrudeGeometry)
  const frontShape = new THREE.Shape();
  frontShape.moveTo(-1.26, 0.75);
  frontShape.lineTo(1.26, 0.75);
  frontShape.lineTo(1.26, 2.05);
  frontShape.quadraticCurveTo(1.24, 3.08, 0.9, 3.16);
  frontShape.lineTo(-0.9, 3.16);
  frontShape.quadraticCurveTo(-1.24, 3.08, -1.26, 2.05);
  frontShape.closePath();

  const frontNose = new THREE.Mesh(
    new THREE.ExtrudeGeometry(frontShape, {
      depth: 0.45,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.06,
      bevelSegments: 4,
    }),
    paintMat
  );
  // Punch lower bumper/apron forward; windshield sits above
  frontNose.position.set(0, 0, -5.28);
  frontNose.scale.set(1, 0.42, 1);
  frontNose.position.y = 0.56;
  frontNose.castShadow = true;
  defaultBody.add(frontNose);

  // Upper front forehead cap above windshield
  const frontBrow = new THREE.Mesh(
    new THREE.BoxGeometry(2.54, 0.46, 0.62),
    paintMat
  );
  frontBrow.position.set(0, 3.02, -4.96);
  frontBrow.castShadow = true;
  defaultBody.add(frontBrow);

  // Front A-pillars
  const pillarGeo = new THREE.BoxGeometry(0.14, 1.38, 0.2);
  const aPillarL = new THREE.Mesh(pillarGeo, trimDarkMat);
  aPillarL.position.set(-1.22, 2.26, -5.06);
  aPillarL.rotation.x = 0.12;
  defaultBody.add(aPillarL);
  const aPillarR = new THREE.Mesh(pillarGeo, trimDarkMat);
  aPillarR.position.set(1.22, 2.26, -5.06);
  aPillarR.rotation.x = 0.12;
  defaultBody.add(aPillarR);
  const aPillarC = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.32, 0.08), trimDarkMat);
  aPillarC.position.set(0, 2.26, -5.12);
  aPillarC.rotation.x = 0.12;
  defaultBody.add(aPillarC);

  // Wrap-around front windshield
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.38, 1.24, 0.06), glassMat);
  windshield.position.set(0, 2.26, -5.14);
  windshield.rotation.x = 0.12;
  windshield.renderOrder = 4;
  defaultBody.add(windshield);

  // Rear solid panel with window frame
  const rearLower = new THREE.Mesh(new THREE.BoxGeometry(2.56, 1.38, 0.24), paintMat);
  rearLower.position.set(0, 1.44, 5.14);
  rearLower.castShadow = true;
  defaultBody.add(rearLower);

  const rearUpper = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.5, 0.24), paintMat);
  rearUpper.position.set(0, 2.98, 5.14);
  rearUpper.castShadow = true;
  defaultBody.add(rearUpper);

  const rearPillarL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.0, 0.22), paintMat);
  rearPillarL.position.set(-1.19, 2.38, 5.14);
  defaultBody.add(rearPillarL);
  const rearPillarR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.0, 0.22), paintMat);
  rearPillarR.position.set(1.19, 2.38, 5.14);
  defaultBody.add(rearPillarR);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.94, 0.05), glassMat);
  rearGlass.position.set(0, 2.38, 5.16);
  rearGlass.renderOrder = 4;
  defaultBody.add(rearGlass);

  // Side window mullions & glass panes along both sides
  for (let i = 0; i < 6; i++) {
    const zPos = -3.85 + i * 1.5;
    // Right side mullions
    const mR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.04, 0.14), trimDarkMat);
    mR.position.set(1.24, 2.42, zPos + 0.72);
    defaultBody.add(mR);
    // Left side mullions
    const mL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.04, 0.14), trimDarkMat);
    mL.position.set(-1.24, 2.42, zPos + 0.72);
    defaultBody.add(mL);
  }

  const sideGlassR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.98, 9.6), glassMat);
  sideGlassR.position.set(1.23, 2.42, 0.1);
  sideGlassR.renderOrder = 3;
  defaultBody.add(sideGlassR);

  const sideGlassL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.98, 6.2), glassMat);
  sideGlassL.position.set(-1.23, 2.42, -0.3);
  sideGlassL.renderOrder = 3;
  defaultBody.add(sideGlassL);

  // Sculpted Roof crown
  const roofMain = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.24, 10.55), secondaryMat);
  roofMain.position.set(0, 3.16, 0.02);
  roofMain.castShadow = true;
  roofMain.receiveShadow = true;
  defaultBody.add(roofMain);

  const roofCrown = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.1, 10.1), paintMat);
  roofCrown.position.set(0, 3.3, 0.05);
  defaultBody.add(roofCrown);

  // Front & rear heavy bumpers
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.34, 0.36), trimDarkMat);
  frontBumper.position.set(0, 0.72, -5.36);
  frontBumper.castShadow = true;
  defaultBody.add(frontBumper);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.32, 0.28), trimDarkMat);
  rearBumper.position.set(0, 0.72, 5.26);
  rearBumper.castShadow = true;
  defaultBody.add(rearBumper);

  // Decorative bull bar / guard (optional customization)
  const bullBarGroup = new THREE.Group();
  const bbL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.56, 10), chromeMat);
  bbL.position.set(-0.62, 0.88, -5.56);
  bullBarGroup.add(bbL);
  const bbR = bbL.clone();
  bbR.position.x = 0.62;
  bullBarGroup.add(bbR);
  const bbTop = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 10), chromeMat);
  bbTop.rotation.z = Math.PI / 2;
  bbTop.position.set(0, 1.12, -5.56);
  bullBarGroup.add(bbTop);
  const bbMid = bbTop.clone();
  bbMid.position.y = 0.86;
  bullBarGroup.add(bbMid);
  defaultBody.add(bullBarGroup);

  // Roof luggage rack (optional customization)
  const roofRackGroup = new THREE.Group();
  const railGeo = new THREE.CylinderGeometry(0.03, 0.03, 6.2, 8);
  const rRailL = new THREE.Mesh(railGeo, chromeMat);
  rRailL.rotation.x = Math.PI / 2;
  rRailL.position.set(-0.98, 3.52, 0.7);
  roofRackGroup.add(rRailL);
  const rRailR = rRailL.clone();
  rRailR.position.x = 0.98;
  roofRackGroup.add(rRailR);
  for (let i = 0; i < 6; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.98, 8), trimDarkMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 3.44, -2.0 + i * 1.1);
    roofRackGroup.add(bar);
  }
  defaultBody.add(roofRackGroup);

  // Roof AC pod
  const acUnitGroup = new THREE.Group();
  const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.28, 2.3), secondaryMat);
  acPod.position.set(0, 3.46, -2.85);
  acPod.castShadow = true;
  acUnitGroup.add(acPod);
  const acVent = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.48), trimDarkMat);
  acVent.position.set(0, 3.61, -2.85);
  acUnitGroup.add(acVent);
  defaultBody.add(acUnitGroup);

  // Festive Kerala marigold/jasmine front garland decoration
  const garlandGroup = new THREE.Group();
  const flowerOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.7 });
  const flowerYellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.7 });
  for (let i = 0; i < 11; i++) {
    const t = (i / 10) * 2 - 1;
    const bead = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 8, 8),
      i % 2 === 0 ? flowerOrange : flowerYellow
    );
    bead.position.set(t * 1.05, 1.66 - (1 - t * t) * 0.14, -5.36);
    garlandGroup.add(bead);
  }
  defaultBody.add(garlandGroup);

  // Destination LED Board
  const destMat = new THREE.MeshBasicMaterial({ map: destTex });
  const destBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 0.3), destMat);
  destBoard.position.set(0, 3.0, -5.285);
  destBoard.rotation.y = Math.PI; // face -Z forward
  defaultBody.add(destBoard);

  // Kerala Number Plates (Front & Rear)
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });
  const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.18), plateMat);
  frontPlate.position.set(0, 0.72, -5.55);
  frontPlate.rotation.y = Math.PI;
  defaultBody.add(frontPlate);
  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.18), plateMat);
  rearPlate.position.set(0, 0.72, 5.41);
  defaultBody.add(rearPlate);

  // Side Mirrors on chrome arms
  const mirrorHousingMat = trimDarkMat;
  const makeMirror = (side: -1 | 1) => {
    const mg = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 8), chromeMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(side * 0.2, 0.15, 0);
    mg.add(arm);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.46, 0.1), mirrorHousingMat);
    body.position.set(side * 0.42, 0.02, 0.02);
    mg.add(body);
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.13, 0.4),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.05, metalness: 0.95 })
    );
    glass.position.set(side * 0.42, 0.02, 0.075);
    mg.add(glass);
    mg.position.set(side * 1.24, 2.38, -5.05);
    return mg;
  };
  defaultBody.add(makeMirror(-1));
  defaultBody.add(makeMirror(1));

  // Dual LED Headlights
  const headlightLeftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff5d6,
    emissiveIntensity: 0.1,
    roughness: 0.1,
  });
  const headlightRightMat = headlightLeftMat.clone();
  const hlGeo = new THREE.BoxGeometry(0.38, 0.19, 0.08);
  const hlL = new THREE.Mesh(hlGeo, headlightLeftMat);
  hlL.position.set(-0.9, 1.04, -5.36);
  defaultBody.add(hlL);
  const hlR = new THREE.Mesh(hlGeo, headlightRightMat);
  hlR.position.set(0.9, 1.04, -5.36);
  defaultBody.add(hlR);

  // Soft gradient volumetric headlight beams for rain/night
  const headlightBeamGroup = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff0b8,
    alphaMap: textures.volumetricCone,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const beamGeo = new THREE.ConeGeometry(3.8, 22, 18, 1, true);
  beamGeo.rotateX(Math.PI / 2);
  beamGeo.translate(0, 0, -11);
  const beamL = new THREE.Mesh(beamGeo, beamMat);
  beamL.position.set(-0.9, 1.04, -5.4);
  headlightBeamGroup.add(beamL);
  const beamR = new THREE.Mesh(beamGeo, beamMat);
  beamR.position.set(0.9, 1.04, -5.4);
  headlightBeamGroup.add(beamR);
  headlightBeamGroup.visible = false;
  bodyTilt.add(headlightBeamGroup);

  // Real SpotLights (disabled in software GL cost check handled cleanly by intensity)
  const headlightSpotLeft = new THREE.SpotLight(0xfff1c6, 0, 48, 0.48, 0.55, 1.4);
  headlightSpotLeft.position.set(-0.9, 1.08, -5.35);
  headlightSpotLeft.target.position.set(-0.9, 0.1, -24);
  bodyTilt.add(headlightSpotLeft, headlightSpotLeft.target);

  const headlightSpotRight = new THREE.SpotLight(0xfff1c6, 0, 48, 0.48, 0.55, 1.4);
  headlightSpotRight.position.set(0.9, 1.08, -5.35);
  headlightSpotRight.target.position.set(0.9, 0.1, -24);
  bodyTilt.add(headlightSpotRight, headlightSpotRight.target);

  // Rear Brake Lights
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.2,
    roughness: 0.2,
  });
  const tailGeo = new THREE.BoxGeometry(0.38, 0.18, 0.08);
  const tlL = new THREE.Mesh(tailGeo, brakeLightMat);
  tlL.position.set(-0.94, 1.15, 5.28);
  defaultBody.add(tlL);
  const tlR = new THREE.Mesh(tailGeo, brakeLightMat);
  tlR.position.set(0.94, 1.15, 5.28);
  defaultBody.add(tlR);

  // Amber Indicators (front & rear)
  const indicatorLeftMat = new THREE.MeshStandardMaterial({
    color: 0x9a5b00,
    emissive: 0xffa500,
    emissiveIntensity: 0,
    roughness: 0.25,
  });
  const indicatorRightMat = indicatorLeftMat.clone();
  const indGeo = new THREE.BoxGeometry(0.18, 0.14, 0.09);
  const indFL = new THREE.Mesh(indGeo, indicatorLeftMat);
  indFL.position.set(-1.14, 1.16, -5.34);
  defaultBody.add(indFL);
  const indRL = new THREE.Mesh(indGeo, indicatorLeftMat);
  indRL.position.set(-1.14, 1.38, 5.28);
  defaultBody.add(indRL);
  const indFR = new THREE.Mesh(indGeo, indicatorRightMat);
  indFR.position.set(1.14, 1.16, -5.34);
  defaultBody.add(indFR);
  const indRR = new THREE.Mesh(indGeo, indicatorRightMat);
  indRR.position.set(1.14, 1.38, 5.28);
  defaultBody.add(indRR);

  // Exhaust pipe
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 10), trimDarkMat);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0.86, 0.56, 5.12);
  defaultBody.add(exhaust);

  // Animated Pneumatic Doors (LEFT side = curb side for India left-hand traffic!)
  const makeDoor = (zPos: number) => {
    const dg = new THREE.Group();
    dg.position.set(-1.24, 1.88, zPos);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.98, 1.05), secondaryMat);
    panel.castShadow = true;
    dg.add(panel);
    const windowCut = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.88, 0.72), glassMat);
    windowCut.position.y = 0.42;
    dg.add(windowCut);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.24, 0.06), chromeMat);
    handle.position.set(-0.02, -0.08, 0.34);
    dg.add(handle);
    return dg;
  };
  const leftDoor = makeDoor(-3.82); // Front boarding door
  const rightDoor = makeDoor(3.15); // Rear exit door
  defaultBody.add(leftDoor, rightDoor);

  // Animated Windshield Wipers
  const makeWiper = (xPos: number) => {
    const wg = new THREE.Group();
    wg.position.set(xPos, 1.66, -5.24);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.84, 0.04), trimDarkMat);
    blade.position.y = 0.42;
    wg.add(blade);
    return wg;
  };
  const wiperLeft = makeWiper(-0.62);
  const wiperRight = makeWiper(0.38);
  defaultBody.add(wiperLeft, wiperRight);

  // ---------- INTERIOR CABIN (Driver RHD + Dashboard + Seats + Handrails) ----------
  const dashMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.72, metalness: 0.1 });
  const dashConsole = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.56, 0.62), dashMat);
  dashConsole.position.set(0, 1.54, -4.68);
  defaultBody.add(dashConsole);

  // Dashboard instrument gauge face (facing driver looking toward -Z, so face points +Z)
  const gaugeTex = createDashboardTexture();
  const gaugePanel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.76, 0.24),
    new THREE.MeshBasicMaterial({ map: gaugeTex })
  );
  gaugePanel.position.set(0.64, 1.68, -4.36);
  defaultBody.add(gaugePanel);

  // Animated Speedometer & RPM needles
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  const speedNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.075, 0.008), needleMat);
  speedNeedle.position.set(0.435, 1.668, -4.35);
  defaultBody.add(speedNeedle);

  const rpmNeedle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.075, 0.008), needleMat);
  rpmNeedle.position.set(0.78, 1.668, -4.35);
  defaultBody.add(rpmNeedle);

  // Steering wheel (Indian RHD -> RIGHT side x = +0.64!)
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.64, 1.72, -4.08);
  steeringWheel.rotation.x = 0.55;
  const swCol = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.42, 10), trimDarkMat);
  swCol.position.z = -0.14;
  swCol.rotation.x = Math.PI / 2;
  steeringWheel.add(swCol);
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.026, 10, 24), trimDarkMat);
  steeringWheel.add(swRim);
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.03), trimDarkMat);
  steeringWheel.add(swSpoke);
  const swCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 12), chromeMat);
  swCenter.rotation.x = Math.PI / 2;
  steeringWheel.add(swCenter);
  defaultBody.add(steeringWheel);

  // Driver Seat (RHD)
  const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.54), seatFabricMat);
  driverSeat.position.set(0.64, 1.24, -3.55);
  defaultBody.add(driverSeat);
  const driverBack = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.72, 0.14), seatFabricMat);
  driverBack.position.set(0.64, 1.62, -3.32);
  defaultBody.add(driverBack);

  // Passenger seat rows & anchors
  const seatAnchors: THREE.Vector3[] = [];
  for (let row = 0; row < 6; row++) {
    const zRow = -2.2 + row * 1.15;
    // Left bench (2 seats)
    const sL = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.18, 0.48), seatFabricMat);
    sL.position.set(-0.74, 1.22, zRow);
    defaultBody.add(sL);
    const bL = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.62, 0.12), seatFabricMat);
    bL.position.set(-0.74, 1.56, zRow + 0.2);
    defaultBody.add(bL);
    seatAnchors.push(new THREE.Vector3(-0.74, 1.32, zRow));

    // Right bench (2 seats)
    const sR = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.18, 0.48), seatFabricMat);
    sR.position.set(0.74, 1.22, zRow);
    defaultBody.add(sR);
    const bR = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.62, 0.12), seatFabricMat);
    bR.position.set(0.74, 1.56, zRow + 0.2);
    defaultBody.add(bR);
    seatAnchors.push(new THREE.Vector3(0.74, 1.32, zRow));
  }

  // Overhead chrome handrails
  const railMat = chromeMat;
  for (const side of [-0.46, 0.46]) {
    const hRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 7.6, 8), railMat);
    hRail.rotation.x = Math.PI / 2;
    hRail.position.set(side, 2.74, 0.6);
    defaultBody.add(hRail);
    for (let z = -2.4; z <= 3.6; z += 2.0) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.9, 8), railMat);
      pole.position.set(side, 1.84, z);
      defaultBody.add(pole);
    }
  }

  // Warm interior cabin light strip
  const cabinLightMat = new THREE.MeshStandardMaterial({
    color: 0xfff5db,
    emissive: 0xffe49e,
    emissiveIntensity: 0.1,
    roughness: 0.4,
  });
  const cabinStrip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 7.4), cabinLightMat);
  cabinStrip.position.set(0, 2.98, 0.4);
  defaultBody.add(cabinStrip);

  const interiorLight = new THREE.PointLight(0xffe19c, 0, 10, 2);
  interiorLight.position.set(0, 2.75, 0.0);
  bodyTilt.add(interiorLight);

  // ---------- WHEELS (6-Wheel heavy chassis: steerable front, dual rear axles) ----------
  const wheelRadius = 0.52;
  const wheelWidth = 0.32;
  const wheelCoords: Array<{ x: number; y: number; z: number; steer: boolean }> = [
    { x: -1.16, y: wheelRadius, z: -3.02, steer: true }, // FL
    { x: 1.16, y: wheelRadius, z: -3.02, steer: true },  // FR
    { x: -1.16, y: wheelRadius, z: 1.72, steer: false }, // R1L
    { x: 1.16, y: wheelRadius, z: 1.72, steer: false },  // R1R
    { x: -1.16, y: wheelRadius, z: 3.12, steer: false }, // R2L
    { x: 1.16, y: wheelRadius, z: 3.12, steer: false },  // R2R
  ];

  const wheels: THREE.Group[] = [];
  const frontWheelPivots: THREE.Group[] = [];
  const rebuildWheels = (style: BusCustomization['wheelStyle'], coords = wheelCoords, r = wheelRadius) => {
    // Clear existing wheel pivots
    frontWheelPivots.forEach((p) => root.remove(p));
    wheels.forEach((w) => {
      if (w.parent === root) root.remove(w);
    });
    wheels.length = 0;
    frontWheelPivots.length = 0;

    coords.forEach((wc) => {
      const wMesh = buildWheelMesh(r, wheelWidth, style);
      if (wc.steer) {
        const pivot = new THREE.Group();
        pivot.position.set(wc.x, wc.y, wc.z);
        pivot.add(wMesh);
        root.add(pivot);
        frontWheelPivots.push(pivot);
        wheels.push(wMesh);
      } else {
        wMesh.position.set(wc.x, wc.y, wc.z);
        root.add(wMesh);
        wheels.push(wMesh);
      }
    });
  };
  rebuildWheels(initialCustom.wheelStyle);

  // Dynamic rig offsets (overridden when custom mod is active!)
  const doorWorldOffset = new THREE.Vector3(-2.3, 0, -3.6);
  const driverEyeOffset = new THREE.Vector3(0.64, 2.26, -3.55);
  const chaseOffset = new THREE.Vector3(0, 4.9, 13.5);
  let activeWheelStyle: BusCustomization['wheelStyle'] = initialCustom.wheelStyle;
  let activeCustomWheelCoords = wheelCoords;
  let activeWheelRadius = wheelRadius;
  let isModActive = false;
  let headlightMode: 'off' | 'low' | 'high' = 'low';

  const applyLivery = (custom: BusCustomization) => {
    paintMat.color.set(custom.primaryColor);
    secondaryMat.color.set(custom.secondaryColor);

    const newSideTex = createBusSideLiveryTexture(custom);
    sidePanelMat.map = newSideTex;
    sidePanelMat.needsUpdate = true;
    sideLiveryTex.dispose();
    sideLiveryTex = newSideTex;

    const newPlateTex = createNumberPlateTexture(custom.numberPlate);
    plateMat.map = newPlateTex;
    plateMat.needsUpdate = true;
    plateTex.dispose();
    plateTex = newPlateTex;

    const newDestTex = createDestinationBoardTexture(custom.routeLabel);
    destMat.map = newDestTex;
    destMat.needsUpdate = true;
    destTex.dispose();
    destTex = newDestTex;

    // Interior themes
    if (custom.interiorTheme === 'modern_slate') {
      interiorMat.color.set(0x334155);
      seatFabricMat.color.set(0x1e3a5f);
    } else if (custom.interiorTheme === 'royal_maroon') {
      interiorMat.color.set(0x452727);
      seatFabricMat.color.set(0x6b1d2b);
    } else {
      interiorMat.color.set(0x523c2a);
      seatFabricMat.color.set(0x7c2d2e);
    }

    roofRackGroup.visible = custom.roofRack;
    bullBarGroup.visible = custom.frontBullBar;
    garlandGroup.visible = custom.bannerGarland;
    acUnitGroup.visible = custom.acUnit;

    if (custom.wheelStyle !== activeWheelStyle) {
      activeWheelStyle = custom.wheelStyle;
      rebuildWheels(activeWheelStyle, activeCustomWheelCoords, activeWheelRadius);
    }
  };

  applyLivery(initialCustom);

  const rig: BusRig = {
    root,
    bodyTilt,
    defaultBody,
    modBodyContainer,
    wheels,
    frontWheelPivots,
    steeringWheel,
    speedNeedle,
    rpmNeedle,
    leftDoor,
    rightDoor,
    wiperLeft,
    wiperRight,
    headlightLeftMat,
    headlightRightMat,
    headlightSpotLeft,
    headlightSpotRight,
    headlightBeamGroup,
    brakeLightMat,
    indicatorLeftMat,
    indicatorRightMat,
    interiorLight,
    cabinLightMat,
    glassMat,
    roofRackGroup,
    bullBarGroup,
    garlandGroup,
    acUnitGroup,
    seatAnchors,
    doorWorldOffset,
    driverEyeOffset,
    chaseOffset,
    colliderHalfX: 1.38,
    colliderHalfZ: 5.35,
    applyLivery,
    setModModel: (modGroup: THREE.Group | null, config: BusModConfig | null) => {
      // Clear previous mod meshes cleanly
      while (modBodyContainer.children.length > 0) {
        modBodyContainer.remove(modBodyContainer.children[0]);
      }

      if (!modGroup || !config) {
        isModActive = false;
        defaultBody.visible = true;
        modBodyContainer.visible = false;
        activeCustomWheelCoords = wheelCoords;
        activeWheelRadius = wheelRadius;
        rebuildWheels(activeWheelStyle, wheelCoords, wheelRadius);
        doorWorldOffset.set(-2.3, 0, -3.6);
        driverEyeOffset.set(0.64, 2.26, -3.55);
        chaseOffset.set(0, 4.9, 13.5);
        rig.colliderHalfX = 1.38;
        rig.colliderHalfZ = 5.35;
        return;
      }

      // IMPORTANT: Replace default bus body completely — never stack two bodies!
      isModActive = true;
      defaultBody.visible = false;
      modBodyContainer.visible = true;

      // Reset transform before measuring true model bounds
      modGroup.scale.setScalar(1);
      modGroup.position.set(0, 0, 0);
      modGroup.rotation.set(0, 0, 0);
      modGroup.updateMatrixWorld(true);

      const rawBox = computeTightMeshBox(modGroup);
      const rawSize = new THREE.Vector3();
      const rawCenter = new THREE.Vector3();
      rawBox.getSize(rawSize);
      rawBox.getCenter(rawCenter);

      // Compute auto-fit multiplier when model wasn't previously fitted
      const horizontalMax = Math.max(rawSize.x, rawSize.z, 0.001);
      const autoScale = 10.6 / horizontalMax;
      const shouldAutoFit = !config.autoFitted;
      const baseScale = shouldAutoFit ? autoScale : config.scale;
      // Standard glTF/GLB forward is +Z while RIDESTAR forward is -Z; default to 180° so front faces forward.
      const autoRotY = shouldAutoFit ? 180 : config.rotationYDeg;

      // Wrap inside a centered pivot so rotation & user vertical offset always stay grounded flush at y = 0
      const centeredInner = new THREE.Group();
      centeredInner.add(modGroup);
      // Shift inner model so its bottom-center sits cleanly at (0, 0, 0)
      modGroup.position.set(-rawCenter.x, -rawBox.min.y, -rawCenter.z);

      centeredInner.scale.setScalar(baseScale);
      centeredInner.rotation.y = THREE.MathUtils.degToRad(autoRotY);
      centeredInner.position.set(
        shouldAutoFit ? 0 : config.positionOffset.x,
        shouldAutoFit ? 0 : config.positionOffset.y,
        shouldAutoFit ? 0 : config.positionOffset.z
      );
      centeredInner.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      modBodyContainer.add(centeredInner);

      // Re-measure fitted bus bounds for accurate colliders & camera framing
      modBodyContainer.updateMatrixWorld(true);
      const fitBox = new THREE.Box3().setFromObject(centeredInner);
      const fitSize = new THREE.Vector3();
      fitBox.getSize(fitSize);

      // Only show default spinning chassis wheels if user explicitly enables them (most GLB buses already include wheels!)
      const showWheels = Boolean(config.showChassisWheels);
      if (showWheels) {
        activeWheelRadius = Math.max(0.25, config.wheelPositions.wheelRadius || 0.5);
        activeCustomWheelCoords = [
          { ...config.wheelPositions.frontLeft, steer: true },
          { ...config.wheelPositions.frontRight, steer: true },
          { ...config.wheelPositions.rearLeft, steer: false },
          { ...config.wheelPositions.rearRight, steer: false },
        ];
        rebuildWheels(activeWheelStyle, activeCustomWheelCoords, activeWheelRadius);
      } else {
        frontWheelPivots.forEach((p) => root.remove(p));
        wheels.forEach((w) => {
          if (w.parent === root) root.remove(w);
        });
        wheels.length = 0;
        frontWheelPivots.length = 0;
      }

      const halfW = THREE.MathUtils.clamp(fitSize.x * 0.5, 0.9, 2.2);
      const halfL = THREE.MathUtils.clamp(fitSize.z * 0.5, 2.5, 7.5);
      const height = THREE.MathUtils.clamp(fitSize.y, 2.2, 4.6);

      doorWorldOffset.set(
        shouldAutoFit ? -(halfW + 0.9) : config.doorPosition.x,
        0,
        shouldAutoFit ? -halfL * 0.55 : config.doorPosition.z
      );
      driverEyeOffset.set(
        shouldAutoFit ? halfW * 0.42 : config.driverPosition.x,
        shouldAutoFit ? height * 0.68 : config.driverPosition.y,
        shouldAutoFit ? -halfL * 0.65 : config.driverPosition.z
      );
      chaseOffset.set(0, Math.max(4.4, height * 1.45), Math.max(12.8, halfL * 2.55));
      rig.colliderHalfX = shouldAutoFit ? halfW : Math.max(0.9, config.colliderHalfSize.x);
      rig.colliderHalfZ = shouldAutoFit ? halfL : Math.max(2.0, config.colliderHalfSize.z);
    },
    setHeadlights: (mode) => {
      headlightMode = mode;
      if (mode === 'off') {
        headlightLeftMat.emissiveIntensity = 0.08;
        headlightRightMat.emissiveIntensity = 0.08;
        headlightSpotLeft.intensity = 0;
        headlightSpotRight.intensity = 0;
        headlightBeamGroup.visible = false;
      } else if (mode === 'low') {
        headlightLeftMat.emissiveIntensity = 2.4;
        headlightRightMat.emissiveIntensity = 2.4;
        headlightSpotLeft.intensity = isSoftwareGl ? 10 : 38;
        headlightSpotRight.intensity = isSoftwareGl ? 10 : 38;
        headlightSpotLeft.distance = 48;
        headlightSpotRight.distance = 48;
        beamMat.opacity = 0.16;
      } else {
        headlightLeftMat.emissiveIntensity = 3.8;
        headlightRightMat.emissiveIntensity = 3.8;
        headlightSpotLeft.intensity = isSoftwareGl ? 18 : 78;
        headlightSpotRight.intensity = isSoftwareGl ? 18 : 78;
        headlightSpotLeft.distance = 82;
        headlightSpotRight.distance = 82;
        beamMat.opacity = 0.28;
      }
    },
    updateVisuals: (p) => {
      // Wheel spin & steering pivots
      for (let i = 0; i < wheels.length; i++) {
        wheels[i].rotation.x = -p.wheelSpinRad;
      }
      for (let i = 0; i < frontWheelPivots.length; i++) {
        frontWheelPivots[i].rotation.y = p.steerAngleRad;
      }

      // Suspension pitch & roll
      bodyTilt.rotation.x = p.pitchRad;
      bodyTilt.rotation.z = p.rollRad;

      if (!isModActive) {
        // Steering wheel
        steeringWheel.rotation.z = p.steerAngleRad * 4.5;

        // Speedometer needle (0..120 km/h mapped to +2.3 .. -2.3 rad)
        const speedFrac = Math.min(1, Math.abs(p.speedKmh) / 120);
        speedNeedle.rotation.z = 2.35 - speedFrac * 4.7;
        rpmNeedle.rotation.z = 2.35 - Math.min(1, p.rpm) * 4.7;

        // Doors slide outward and slightly forward/back
        leftDoor.position.x = -1.24 - p.doorProgress * 0.24;
        leftDoor.position.z = -3.82 - p.doorProgress * 0.92;
        rightDoor.position.x = -1.24 - p.doorProgress * 0.24;
        rightDoor.position.z = 3.15 + p.doorProgress * 0.92;

        // Windshield wipers sweep
        wiperLeft.rotation.z = -0.35 + Math.sin(p.wiperPhase) * 0.72;
        wiperRight.rotation.z = -0.35 + Math.sin(p.wiperPhase) * 0.72;
      }

      // Lights & Indicators (HDR emissive values feed bloom crisply at night!)
      brakeLightMat.emissiveIntensity = p.braking ? 4.4 : p.interiorLit ? 1.15 : 0.28;
      const indL = p.blinkOn && (p.indicator === 'left' || p.indicator === 'hazard');
      const indR = p.blinkOn && (p.indicator === 'right' || p.indicator === 'hazard');
      indicatorLeftMat.emissiveIntensity = indL ? 3.8 : 0.0;
      indicatorRightMat.emissiveIntensity = indR ? 3.8 : 0.0;

      cabinLightMat.emissiveIntensity = p.interiorLit ? 2.1 : 0.1;
      interiorLight.intensity = p.interiorLit && !isSoftwareGl ? 4.2 : p.interiorLit ? 1.6 : 0;
      // Show volumetric headlight cone beams only when dark/rainy (never distracting floating cones in bright sun!)
      headlightBeamGroup.visible = !isModActive && headlightMode !== 'off' && p.interiorLit;
    },
    dispose: () => {
      sideLiveryTex.dispose();
      plateTex.dispose();
      destTex.dispose();
      gaugeTex.dispose();
      contactGeo.dispose();
      contactMat.dispose();
    },
  };

  return rig;
}

/**
 * Safely parses a GLB or GLTF ArrayBuffer into a Three.js Group without executing scripts.
 */
export function parseModArrayBuffer(
  buffer: ArrayBuffer,
  format: 'glb' | 'gltf'
): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    try {
      if (format === 'gltf') {
        const text = new TextDecoder('utf-8').decode(buffer);
        if (/<script|javascript:/i.test(text)) {
          reject(new Error('Unsafe script directive detected in GLTF file.'));
          return;
        }
        loader.parse(
          text,
          '',
          (gltf) => {
            const wrapper = new THREE.Group();
            wrapper.add(gltf.scene);
            resolve(wrapper);
          },
          (err) => reject(err)
        );
      } else {
        loader.parse(
          buffer,
          '',
          (gltf) => {
            const wrapper = new THREE.Group();
            wrapper.add(gltf.scene);
            resolve(wrapper);
          },
          (err) => reject(err)
        );
      }
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Computes a tight world-space bounding box from visible meshes only,
 * avoiding empty nodes, lights, or helper objects inflating dimensions.
 */
function computeTightMeshBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();
  let foundMesh = false;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.visible && mesh.geometry) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        meshBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        if (!foundMesh) {
          box.copy(meshBox);
          foundMesh = true;
        } else {
          box.union(meshBox);
        }
      }
    }
  });

  if (!foundMesh) {
    box.setFromObject(root);
  }
  return box;
}

/**
 * Measures an imported 3D bus model and computes realistic Kerala bus scale,
 * heading orientation, grounding offset, and collider half-extents.
 */
export function computeAutoFitModConfig(
  baseConfig: BusModConfig,
  modelGroup: THREE.Group
): BusModConfig {
  modelGroup.scale.setScalar(1);
  modelGroup.position.set(0, 0, 0);
  modelGroup.rotation.set(0, 0, 0);
  const cloneMeasure = computeTightMeshBox(modelGroup);
  const size = new THREE.Vector3();
  cloneMeasure.getSize(size);

  const longestHoriz = Math.max(size.x, size.z, 0.001);
  const scale = Number((10.6 / longestHoriz).toFixed(3));
  // Standard glTF/GLB forward is +Z while RIDESTAR drives along -Z -> flip 180° so front faces forward
  const rotY = 180;

  const fittedW = size.x * scale;
  const fittedL = size.z * scale;
  const fittedH = size.y * scale;
  const halfW = Number(THREE.MathUtils.clamp(Math.min(fittedW, fittedL) * 0.5, 0.9, 2.2).toFixed(2));
  const halfL = Number(THREE.MathUtils.clamp(Math.max(fittedW, fittedL) * 0.5, 2.5, 7.5).toFixed(2));

  return {
    ...baseConfig,
    scale,
    rotationYDeg: rotY,
    positionOffset: { x: 0, y: 0, z: 0 },
    colliderHalfSize: {
      x: halfW,
      y: Number(Math.max(1.1, fittedH * 0.5).toFixed(2)),
      z: halfL,
    },
    driverPosition: {
      x: Number((halfW * 0.45).toFixed(2)),
      y: Number(Math.max(1.6, fittedH * 0.68).toFixed(2)),
      z: Number((-halfL * 0.65).toFixed(2)),
    },
    doorPosition: {
      x: Number((-(halfW + 0.9)).toFixed(2)),
      y: 0,
      z: Number((-halfL * 0.55).toFixed(2)),
    },
    chaseCameraOffset: {
      x: 0,
      y: Number(Math.max(4.4, fittedH * 1.45).toFixed(2)),
      z: Number(Math.max(12.8, halfL * 2.55).toFixed(2)),
    },
    showChassisWheels: false,
    autoFitted: true,
    autoFitVersion: 3,
  };
}
