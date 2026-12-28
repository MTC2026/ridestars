import * as THREE from 'three';
import { ColliderBox, ShopDefinition } from './types';
import { createSignTexture, ProceduralTexturePack } from './textures';
import {
  BUS_STOPS,
  CHURAM_HALF_WIDTH,
  CHURAM_SAMPLES,
  groundHeightAt,
  isInAirportZone,
  isInHighAltitudeSnowZone,
  isInSabarimalaApron,
  queryChuramRoad,
  RING_COORD,
  RIVER_CENTER_X,
  RIVER_HALF_WIDTH,
  SHOPS,
  TRAFFIC_LIGHTS,
} from './worldData';

export interface TrafficLightVisual {
  id: string;
  axis: 'ns' | 'ew';
  redMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
  greenMat: THREE.MeshStandardMaterial;
}

export interface WorldRefs {
  group: THREE.Group;
  colliders: ColliderBox[];
  trafficLightVisuals: TrafficLightVisual[];
  streetLampBulbs: THREE.MeshStandardMaterial[];
  roadMaterials: THREE.MeshStandardMaterial[];
  waterMesh: THREE.Mesh;
  waterUniforms: { uTime: { value: number } };
  waterfallMesh: THREE.Mesh;
  snowZoneCapMat: THREE.MeshStandardMaterial;
  shopBeaconMeshes: THREE.Mesh[];
  dispose: () => void;
}

export function buildKeralaWorld(
  textures: ProceduralTexturePack,
  isSoftwareGl: boolean
): WorldRefs {
  const group = new THREE.Group();
  const colliders: ColliderBox[] = [];
  const trafficLightVisuals: TrafficLightVisual[] = [];
  const streetLampBulbs: THREE.MeshStandardMaterial[] = [];
  const roadMaterials: THREE.MeshStandardMaterial[] = [];
  const shopBeaconMeshes: THREE.Mesh[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  // ---------- 1. EXTENDED KERALA TERRAIN (1360m × 1360m, No floating island void!) ----------
  const terrainSize = 1360;
  const terrainSeg = isSoftwareGl ? 84 : 132;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSeg, terrainSeg);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    // Rich Kerala biome vertex tinting
    const inRiver = Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 4;
    const isSnowPeak = isInHighAltitudeSnowZone(x, z) && y > 13.5;
    const isPaddy = x > 32 && x < 84 && z > 42 && z < 160;
    if (isSnowPeak) {
      tmpColor.setHex(0xe8eff5); // Crisp snow strictly on high Munnar peaks
    } else if (inRiver && y < 0.25) {
      tmpColor.setHex(0x8e7957); // Sandy riverbank
    } else if (isPaddy) {
      tmpColor.setHex(0x74a93b); // Bright emerald paddy field
    } else if (y > 8) {
      tmpColor.setHex(0x3a5f32); // Deep Western Ghats forest slopes
    } else {
      const n = Math.sin(x * 0.04) * Math.cos(z * 0.04);
      tmpColor.setHex(n > 0.2 ? 0x4b7733 : 0x3f692b);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.grass,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);
  disposables.push(terrainGeo, terrainMat);

  // Subtle snow overlay dome strictly on Munnar peak (toggled/strengthened during snow weather)
  const snowCapGeo = new THREE.ConeGeometry(92, 22, 24);
  const snowZoneCapMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.85,
    metalness: 0.02,
    transparent: true,
    opacity: 0.42,
  });
  const snowCap = new THREE.Mesh(snowCapGeo, snowZoneCapMat);
  snowCap.position.set(-235, 21.5, -235);
  group.add(snowCap);
  disposables.push(snowCapGeo, snowZoneCapMat);

  // ---------- 2. ANIMATED KERALA BACKWATER RIVER ----------
  const waterUniforms = { uTime: { value: 0 } };
  const waterGeo = new THREE.PlaneGeometry(RIVER_HALF_WIDTH * 2 + 8, terrainSize, 16, 48);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x165e69,
    roughness: 0.14,
    metalness: 0.18,
    clearcoat: 0.85,
    transparent: true,
    opacity: 0.9,
  });
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader =
      `uniform float uTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += sin(transformed.z * 0.18 + uTime * 1.9) * 0.11 + cos(transformed.x * 0.25 + uTime * 1.4) * 0.07;`
      );
  };
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(RIVER_CENTER_X, -0.55, 0);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);
  disposables.push(waterGeo, waterMat);

  // Scenic mountain waterfall cascading down the Munnar cliff
  const wfGeo = new THREE.PlaneGeometry(8, 22);
  const wfMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.22,
    roughness: 0.15,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  const waterfallMesh = new THREE.Mesh(wfGeo, wfMat);
  waterfallMesh.position.set(-165, 11, -198);
  waterfallMesh.rotation.y = Math.PI * 0.22;
  group.add(waterfallMesh);
  disposables.push(wfGeo, wfMat);

  // ---------- 3. INTERCONNECTED ROAD NETWORK (LEFT-HAND INDIAN MARKINGS) ----------
  const makeRoadMat = (tex: THREE.CanvasTexture, repX: number, repY: number) => {
    const cloned = tex.clone();
    cloned.needsUpdate = true;
    cloned.wrapS = THREE.RepeatWrapping;
    cloned.wrapT = THREE.RepeatWrapping;
    cloned.repeat.set(repX, repY);
    const mat = new THREE.MeshStandardMaterial({
      map: cloned,
      roughnessMap: textures.roadRoughness,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    roadMaterials.push(mat);
    disposables.push(cloned, mat);
    return mat;
  };

  // Main 4-lane NH Highway (x = 0, extended south to z = 365 for Medical College & Pala Village)
  const nhGeo = new THREE.PlaneGeometry(16, 600);
  nhGeo.rotateX(-Math.PI / 2);
  const nhMesh = new THREE.Mesh(nhGeo, makeRoadMat(textures.roadHighway, 1, 32));
  nhMesh.position.set(0, 0.05, 65);
  nhMesh.receiveShadow = true;
  group.add(nhMesh);
  disposables.push(nhGeo);

  // Helper to build road strip with bridge arch deformation over river
  const addEastWestRoad = (zCenter: number, xStart: number, xEnd: number, width: number) => {
    const len = xEnd - xStart;
    const segs = 64;
    const rGeo = new THREE.PlaneGeometry(len, width, segs, 1);
    rGeo.rotateX(-Math.PI / 2);
    const p = rGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const wx = p.getX(i) + (xStart + xEnd) / 2;
      const dRiver = Math.abs(wx - RIVER_CENTER_X);
      let hy = 0.055;
      if (dRiver < RIVER_HALF_WIDTH + 10) {
        const t = Math.max(0, 1 - dRiver / (RIVER_HALF_WIDTH + 10));
        hy = Math.sin(t * Math.PI * 0.5) * 3.0 + 0.06;
      }
      p.setY(i, hy);
    }
    rGeo.computeVertexNormals();
    const rTex = textures.roadMain.clone();
    rTex.needsUpdate = true;
    rTex.rotation = Math.PI / 2;
    rTex.repeat.set(1, len / 18);
    const rMat = new THREE.MeshStandardMaterial({
      map: rTex,
      roughnessMap: textures.roadRoughness,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    roadMaterials.push(rMat);
    const mesh = new THREE.Mesh(rGeo, rMat);
    mesh.position.set((xStart + xEnd) / 2, 0, zCenter);
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(rGeo, rTex, rMat);

    // Concrete Bridge parapet walls & piers over the river
    const railMat = new THREE.MeshStandardMaterial({ color: 0xbfc5cb, roughness: 0.78 });
    const bridgeLen = (RIVER_HALF_WIDTH + 10) * 2;
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen, 1.05, 0.5), railMat);
      wall.position.set(RIVER_CENTER_X, 2.55, zCenter + side * (width / 2 + 0.35));
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);
      colliders.push({
        id: `bridge_rail_${zCenter}_${side}`,
        kind: 'rail',
        x: RIVER_CENTER_X,
        z: zCenter + side * (width / 2 + 0.35),
        halfX: bridgeLen / 2,
        halfZ: 0.4,
        height: 2,
      });
    }
    // Bridge support piers inside water
    for (const px of [RIVER_CENTER_X - 10, RIVER_CENTER_X + 10]) {
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 6.2, 12), railMat);
      pier.position.set(px, -0.5, zCenter);
      group.add(pier);
    }
    disposables.push(railMat);
  };

  addEastWestRoad(0, -220, 320, 12); // Town Avenue (extended East to Kumarakom village link)
  addEastWestRoad(-RING_COORD, -RING_COORD - 6, 300, 12); // North Ring + Airport Expressway
  addEastWestRoad(RING_COORD, -RING_COORD - 6, 320, 12); // South Ring + East Village Link

  // West Idukki Spice Village Spur (z = 115, x: -292..-178)
  const idukkiRoadTex = textures.roadMain.clone();
  idukkiRoadTex.needsUpdate = true;
  idukkiRoadTex.rotation = Math.PI / 2;
  idukkiRoadTex.repeat.set(1, 6);
  const idukkiRoadMat = new THREE.MeshStandardMaterial({
    map: idukkiRoadTex,
    roughnessMap: textures.roadRoughness,
    roughness: 0.88,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  roadMaterials.push(idukkiRoadMat);
  const idukkiSpurGeo = new THREE.PlaneGeometry(114, 12);
  idukkiSpurGeo.rotateX(-Math.PI / 2);
  const idukkiSpurMesh = new THREE.Mesh(idukkiSpurGeo, idukkiRoadMat);
  idukkiSpurMesh.position.set(-235, 0.055, 115);
  idukkiSpurMesh.receiveShadow = true;
  group.add(idukkiSpurMesh);
  disposables.push(idukkiSpurGeo, idukkiRoadTex, idukkiRoadMat);

  // North-South Ring East, West & Kumarakom Village Link
  const addNSRoad = (xCenter: number, zLen: number, zCenter = 0) => {
    const geo = new THREE.PlaneGeometry(12, zLen);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, makeRoadMat(textures.roadMain, 1, zLen / 18));
    mesh.position.set(xCenter, 0.05, zCenter);
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(geo);
  };
  addNSRoad(RING_COORD, RING_COORD * 2 + 12);
  addNSRoad(-RING_COORD, RING_COORD * 2 + 12);
  addNSRoad(310, 192, 90); // Kumarakom Backwater Village Road

  // ---------- 3B. SABARIMALA CHURAM (WINDING MOUNTAIN SLOPE GHAT ROAD) ----------
  const churamPositions: number[] = [];
  const churamUvs: number[] = [];
  const churamIndices: number[] = [];
  let accLen = 0;

  for (let i = 0; i < CHURAM_SAMPLES.length; i++) {
    const cur = CHURAM_SAMPLES[i];
    const prev = CHURAM_SAMPLES[Math.max(0, i - 1)];
    const next = CHURAM_SAMPLES[Math.min(CHURAM_SAMPLES.length - 1, i + 1)];
    if (i > 0) {
      accLen += Math.hypot(cur.x - prev.x, cur.z - prev.z);
    }
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    // Perpendicular right vector in XZ plane
    const rx = -tz;
    const rz = tx;
    churamPositions.push(
      cur.x - rx * CHURAM_HALF_WIDTH, cur.y + 0.09, cur.z - rz * CHURAM_HALF_WIDTH,
      cur.x + rx * CHURAM_HALF_WIDTH, cur.y + 0.09, cur.z + rz * CHURAM_HALF_WIDTH
    );
    churamUvs.push(0, accLen / 16, 1, accLen / 16);
    if (i < CHURAM_SAMPLES.length - 1) {
      const b = i * 2;
      churamIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const churamGeo = new THREE.BufferGeometry();
  churamGeo.setAttribute('position', new THREE.Float32BufferAttribute(churamPositions, 3));
  churamGeo.setAttribute('uv', new THREE.Float32BufferAttribute(churamUvs, 2));
  churamGeo.setIndex(churamIndices);
  churamGeo.computeVertexNormals();
  const churamMat = makeRoadMat(textures.roadMain, 1, 1);
  const churamMesh = new THREE.Mesh(churamGeo, churamMat);
  churamMesh.receiveShadow = true;
  group.add(churamMesh);
  disposables.push(churamGeo);

  // Authentic yellow-and-black Kerala Churam crash barrier blocks along outer hairpin bends
  const ghatPostGeo = new THREE.BoxGeometry(0.45, 0.85, 1.3);
  const ghatPostMatY = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.65 });
  const ghatPostMatB = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.72 });
  for (let i = 3; i < CHURAM_SAMPLES.length - 2; i += 3) {
    const cur = CHURAM_SAMPLES[i];
    const next = CHURAM_SAMPLES[i + 1];
    const tx = next.x - cur.x;
    const tz = next.z - cur.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / tLen;
    const nz = tx / tLen;
    const rotY = Math.atan2(tx, tz);
    for (const side of [-1, 1]) {
      const px = cur.x + nx * side * (CHURAM_HALF_WIDTH + 0.55);
      const pz = cur.z + nz * side * (CHURAM_HALF_WIDTH + 0.55);
      const post = new THREE.Mesh(ghatPostGeo, i % 6 === 0 ? ghatPostMatY : ghatPostMatB);
      post.position.set(px, cur.y + 0.45, pz);
      post.rotation.y = rotY;
      post.castShadow = !isSoftwareGl;
      group.add(post);
    }
  }
  disposables.push(ghatPostGeo, ghatPostMatY, ghatPostMatB);

  // Churam Entry Warning Signboards (Pamba Foothills)
  const addChuramSign = (x: number, z: number, title: string, sub: string, rotY: number) => {
    const gy = groundHeightAt(x, z);
    const sg = new THREE.Group();
    sg.position.set(x, gy, z);
    sg.rotation.y = rotY;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x374151, metalness: 0.5, roughness: 0.6 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 4.4, 8), poleMat);
    pole.position.y = 2.2;
    sg.add(pole);
    const sTex = createSignTexture(title, sub, '#eab308', '#111827', '#b91c1c');
    const board = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.9, 0.18), new THREE.MeshStandardMaterial({ map: sTex }));
    board.position.y = 4.4;
    sg.add(board);
    group.add(sg);
    disposables.push(sTex, poleMat);
  };
  addChuramSign(-194, 174, 'SABARIMALA CHURAM', 'GHAT ROAD · USE LOW GEAR', Math.PI * 0.35);
  addChuramSign(-278, 218, 'HAIRPIN BEND 1', 'SOUND HORN · STEEP SLOPE', Math.PI * 0.7);
  addChuramSign(-216, 282, 'HAIRPIN BEND 2', 'CHURAM HILL CLIMB', -Math.PI * 0.3);

  // Sabarimala Hilltop Terminal Apron (y = 24m)
  const sabApronGeo = new THREE.PlaneGeometry(63, 60);
  sabApronGeo.rotateX(-Math.PI / 2);
  const sabApronMat = new THREE.MeshStandardMaterial({
    map: textures.concrete,
    roughness: 0.86,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sabApron = new THREE.Mesh(sabApronGeo, sabApronMat);
  sabApron.position.set(-386.5, 24.06, 372);
  sabApron.receiveShadow = true;
  group.add(sabApron);
  disposables.push(sabApronGeo, sabApronMat);

  // Sabarimala Temple Welcome Arch Gateway & Sannidhanam Pilgrim Pavilion
  const sabGroup = new THREE.Group();
  sabGroup.position.set(-388, 24, 392);
  const sabGoldMat = new THREE.MeshStandardMaterial({ color: 0xd9a026, roughness: 0.32, metalness: 0.65 });
  const sabWallMat = new THREE.MeshStandardMaterial({ color: 0xf4ead8, roughness: 0.76 });
  const sabRoofMat = new THREE.MeshStandardMaterial({ map: textures.roofTile, color: 0xb0482a, roughness: 0.82 });
  const sabWoodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.75 });
  const pavilionBase = new THREE.Mesh(new THREE.BoxGeometry(22, 1.2, 14), sabWallMat);
  pavilionBase.position.y = 0.6;
  sabGroup.add(pavilionBase);
  const pavilionBody = new THREE.Mesh(new THREE.BoxGeometry(18, 4.8, 10), sabWoodMat);
  pavilionBody.position.y = 3.6;
  pavilionBody.castShadow = true;
  sabGroup.add(pavilionBody);
  const sabRoof1 = new THREE.Mesh(new THREE.ConeGeometry(14.5, 3.8, 4), sabRoofMat);
  sabRoof1.rotation.y = Math.PI / 4;
  sabRoof1.scale.set(1.12, 1, 0.85);
  sabRoof1.position.y = 7.6;
  sabRoof1.castShadow = true;
  sabGroup.add(sabRoof1);
  const sabRoof2 = new THREE.Mesh(new THREE.ConeGeometry(8.2, 2.8, 4), sabGoldMat);
  sabRoof2.rotation.y = Math.PI / 4;
  sabRoof2.position.y = 10.6;
  sabGroup.add(sabRoof2);
  const sabArchTex = createSignTexture('SABARIMALA SANNIDHANAM', 'SWAMI SHARANAM · CHURAM TOP', '#7c2d12', '#fef3c7', '#fbbf24');
  const sabSign = new THREE.Mesh(new THREE.BoxGeometry(12, 2.0, 0.3), new THREE.MeshStandardMaterial({ map: sabArchTex }));
  sabSign.position.set(0, 6.2, -5.6);
  sabGroup.add(sabSign);
  group.add(sabGroup);
  colliders.push({
    id: 'sabarimala_temple',
    kind: 'building',
    x: -388,
    z: 392,
    halfX: 11,
    halfZ: 7,
    height: 11,
    label: 'Sabarimala Temple Pavilion',
  });
  disposables.push(sabGoldMat, sabWallMat, sabRoofMat, sabWoodMat, sabArchTex);

  // ---------- 3C. COCHIN INTERNATIONAL AIRPORT (COK) COMPLEX ----------
  const airportApronGeo = new THREE.PlaneGeometry(192, 152);
  airportApronGeo.rotateX(-Math.PI / 2);
  const airportApronMat = new THREE.MeshStandardMaterial({
    color: 0x3b424b,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const airportApron = new THREE.Mesh(airportApronGeo, airportApronMat);
  airportApron.position.set(374, 0.04, -195);
  airportApron.receiveShadow = true;
  group.add(airportApron);

  // Airport Asphalt Runway (176m × 22m) with threshold markings & centerline
  const runwayGeo = new THREE.PlaneGeometry(176, 22);
  runwayGeo.rotateX(-Math.PI / 2);
  const runwayMat = new THREE.MeshStandardMaterial({ color: 0x20252c, roughness: 0.86 });
  const runway = new THREE.Mesh(runwayGeo, runwayMat);
  runway.position.set(374, 0.06, -248);
  runway.receiveShadow = true;
  group.add(runway);
  const rMarkMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  for (let mx = 296; mx <= 452; mx += 16) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(8, 0.65).rotateX(-Math.PI / 2), rMarkMat);
    dash.position.set(mx, 0.075, -248);
    group.add(dash);
  }
  for (let zOff = -8; zOff <= 8; zOff += 3.2) {
    const barL = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.4).rotateX(-Math.PI / 2), rMarkMat);
    barL.position.set(292, 0.075, -248 + zOff);
    group.add(barL);
    const barR = barL.clone();
    barR.position.x = 456;
    group.add(barR);
  }
  // Runway glowing edge lights
  const rLightMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfbbf24,
    emissiveIntensity: 1.8,
  });
  for (let lx = 290; lx <= 458; lx += 18) {
    for (const s of [-11.5, 11.5]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 6), rLightMat);
      lamp.position.set(lx, 0.28, -248 + s);
      group.add(lamp);
    }
  }

  // Traditional Kerala-style Cochin Airport Terminal (stepped Mangalore tiled roofs!)
  const airTermGroup = new THREE.Group();
  airTermGroup.position.set(355, 0, -198);
  const atGlassMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.14, metalness: 0.65 });
  const atWallMat = new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.65 });
  const atRoofMat = new THREE.MeshStandardMaterial({ map: textures.roofTile, color: 0x9c3d22, roughness: 0.78 });
  const atBody = new THREE.Mesh(new THREE.BoxGeometry(58, 9.5, 18), atGlassMat);
  atBody.position.y = 4.75;
  atBody.castShadow = true;
  airTermGroup.add(atBody);
  const atFascia = new THREE.Mesh(new THREE.BoxGeometry(62, 1.4, 21), atWallMat);
  atFascia.position.y = 9.8;
  airTermGroup.add(atFascia);
  for (const rx of [-18, 0, 18]) {
    const tRoof = new THREE.Mesh(new THREE.ConeGeometry(13.5, 5.2, 4), atRoofMat);
    tRoof.rotation.y = Math.PI / 4;
    tRoof.scale.set(1.05, 1, 0.9);
    tRoof.position.set(rx, 13.0, 0);
    tRoof.castShadow = true;
    airTermGroup.add(tRoof);
  }
  const atSignTex = createSignTexture('COCHIN INTL AIRPORT', 'COK · ARRIVALS & DEPARTURES', '#0f4c81', '#ffffff', '#facc15');
  const atSign = new THREE.Mesh(new THREE.BoxGeometry(18, 2.2, 0.35), new THREE.MeshStandardMaterial({ map: atSignTex }));
  atSign.position.set(0, 11.2, 10.7);
  airTermGroup.add(atSign);
  group.add(airTermGroup);
  colliders.push({
    id: 'cochin_airport_terminal',
    kind: 'building',
    x: 355,
    z: -198,
    halfX: 30,
    halfZ: 10,
    height: 15,
    label: 'Cochin Intl Airport Terminal',
  });

  // ATC Control Tower
  const atcGroup = new THREE.Group();
  atcGroup.position.set(428, 0, -210);
  const atcShaft = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.8, 24, 10), atWallMat);
  atcShaft.position.y = 12;
  atcShaft.castShadow = true;
  atcGroup.add(atcShaft);
  const atcCab = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 4.0, 4.6, 10), atGlassMat);
  atcCab.position.y = 26;
  atcGroup.add(atcCab);
  const atcCap = new THREE.Mesh(new THREE.ConeGeometry(6.2, 2.4, 10), atRoofMat);
  atcCap.position.y = 29.5;
  atcGroup.add(atcCap);
  group.add(atcGroup);
  colliders.push({ id: 'atc_tower', kind: 'building', x: 428, z: -210, halfX: 4.5, halfZ: 4.5, height: 30 });

  // Parked Commercial Passenger Airplane near terminal apron
  const planeGroup = new THREE.Group();
  planeGroup.position.set(395, 3.2, -230);
  planeGroup.rotation.y = Math.PI * 0.14;
  const pWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.3 });
  const pAccent = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.3, metalness: 0.4 });
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 26, 12), pWhite);
  fuselage.rotation.z = Math.PI / 2;
  fuselage.castShadow = true;
  planeGroup.add(fuselage);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(1.9, 12, 10), pWhite);
  nose.scale.set(1.6, 1, 1);
  nose.position.x = 13;
  planeGroup.add(nose);
  const wings = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.35, 26), pWhite);
  wings.position.set(1.5, -0.4, 0);
  planeGroup.add(wings);
  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(5.0, 5.4, 0.35), pAccent);
  tailFin.position.set(-11.2, 3.0, 0);
  planeGroup.add(tailFin);
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 10), pAccent);
  hTail.position.set(-11.5, 0.4, 0);
  planeGroup.add(hTail);
  for (const ez of [-5.2, 5.2]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 3.2, 10), pAccent);
    eng.rotation.z = Math.PI / 2;
    eng.position.set(2.4, -1.1, ez);
    planeGroup.add(eng);
  }
  group.add(planeGroup);
  disposables.push(airportApronGeo, airportApronMat, runwayGeo, runwayMat, rMarkMat, rLightMat, atGlassMat, atWallMat, atRoofMat, atSignTex, pWhite, pAccent);

  // Kochi Bus Terminal Paved Apron
  const termGeo = new THREE.PlaneGeometry(54, 34);
  termGeo.rotateX(-Math.PI / 2);
  const termMat = new THREE.MeshStandardMaterial({
    map: textures.concrete,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const termApron = new THREE.Mesh(termGeo, termMat);
  termApron.position.set(-37, 0.04, 50);
  termApron.receiveShadow = true;
  group.add(termApron);
  disposables.push(termGeo, termMat);

  // Sidewalks flanking Kochi Main Road
  const swMat = new THREE.MeshStandardMaterial({ map: textures.sidewalk, roughness: 0.86 });
  for (const side of [-1, 1]) {
    for (const segZ of [-44, 44]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 70), swMat);
      sw.position.set(side * 9.8, 0.08, segZ);
      sw.receiveShadow = true;
      group.add(sw);
    }
  }
  disposables.push(swMat);

  // Kochi Junction Asphalt Box & Zebra Crossings
  const jBox = new THREE.Mesh(
    new THREE.PlaneGeometry(16.8, 12.8),
    new THREE.MeshStandardMaterial({ color: 0x33383e, roughness: 0.86 })
  );
  jBox.rotation.x = -Math.PI / 2;
  jBox.position.set(0, 0.068, 0);
  jBox.receiveShadow = true;
  group.add(jBox);

  const zebraMat = new THREE.MeshBasicMaterial({
    map: textures.zebra,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const zN = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 2.8), zebraMat);
  zN.rotation.x = -Math.PI / 2;
  zN.position.set(0, 0.075, -8.2);
  group.add(zN);
  const zS = zN.clone();
  zS.position.z = 8.2;
  group.add(zS);
  const zW = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 2.6), zebraMat);
  zW.rotation.x = -Math.PI / 2;
  zW.rotation.z = Math.PI / 2;
  zW.position.set(-9.6, 0.075, 0);
  group.add(zW);
  const zE = zW.clone();
  zE.position.x = 9.6;
  group.add(zE);

  // Thrissur Roundabout island (x = 180, z = 0)
  const islandGroup = new THREE.Group();
  islandGroup.position.set(RING_COORD, 0, 0);
  const curb = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.6, 0.45, 28),
    new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.8 })
  );
  curb.position.y = 0.22;
  islandGroup.add(curb);
  const grassDisk = new THREE.Mesh(
    new THREE.CylinderGeometry(6.6, 6.6, 0.5, 28),
    new THREE.MeshStandardMaterial({ color: 0x3b7a2c, roughness: 0.9 })
  );
  grassDisk.position.y = 0.26;
  islandGroup.add(grassDisk);
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.8, 3.8, 12),
    new THREE.MeshStandardMaterial({ color: 0xd9a036, roughness: 0.35, metalness: 0.72 })
  );
  pedestal.position.y = 2.1;
  pedestal.castShadow = true;
  islandGroup.add(pedestal);
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xf59e0b, emissiveIntensity: 0.5 })
  );
  orb.position.y = 4.55;
  islandGroup.add(orb);
  group.add(islandGroup);
  colliders.push({ id: 'roundabout', kind: 'building', x: RING_COORD, z: 0, halfX: 5.5, halfZ: 5.5, radius: 7.1, height: 5 });

  // ---------- 4. TRAFFIC LIGHTS (Kochi Junction) ----------
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.5, metalness: 0.7 });
  for (const tl of TRAFFIC_LIGHTS) {
    const tGroup = new THREE.Group();
    tGroup.position.set(tl.posX, 0, tl.posZ);
    tGroup.rotation.y = tl.facingAngle;

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.4, 8), poleMat);
    post.position.y = 2.7;
    post.castShadow = true;
    tGroup.add(post);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 2.2), poleMat);
    arm.position.set(0, 5.2, 0.9);
    tGroup.add(arm);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.48, 0.42), poleMat);
    housing.position.set(0, 4.45, 1.6);
    tGroup.add(housing);

    const redMat = new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 0 });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0 });
    const greenMat = new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x22c55e, emissiveIntensity: 0 });

    const lensGeo = new THREE.CircleGeometry(0.17, 14);
    const lR = new THREE.Mesh(lensGeo, redMat);
    lR.position.set(0, 4.86, 1.82);
    tGroup.add(lR);
    const lA = new THREE.Mesh(lensGeo, amberMat);
    lA.position.set(0, 4.45, 1.82);
    tGroup.add(lA);
    const lG = new THREE.Mesh(lensGeo, greenMat);
    lG.position.set(0, 4.04, 1.82);
    tGroup.add(lG);

    group.add(tGroup);
    trafficLightVisuals.push({ id: tl.id, axis: tl.axis, redMat, amberMat, greenMat });
    colliders.push({ id: tl.id, kind: 'pole', x: tl.posX, z: tl.posZ, halfX: 0.35, halfZ: 0.35, radius: 0.35, height: 5.5 });
  }

  // ---------- 5. INDIAN TRAFFIC SIGNS & HIGHWAY GANTRY ----------
  const addSign = (x: number, z: number, rotY: number, title: string, sub: string, bg: string, fg: string) => {
    const sg = new THREE.Group();
    sg.position.set(x, groundHeightAt(x, z), z);
    sg.rotation.y = rotY;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.2, 8), poleMat);
    post.position.y = 1.6;
    sg.add(post);
    const tex = createSignTexture(title, sub, bg, fg, '#ffffff');
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.72, 0.08),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 })
    );
    board.position.y = 3.1;
    sg.add(board);
    group.add(sg);
    disposables.push(tex);
  };
  addSign(-9.5, 36, 0, 'KEEP LEFT', 'INDIAN LHT ROAD', '#1d4ed8', '#ffffff');
  addSign(-9.5, 22, 0, 'SPEED 50', 'TOWN LIMIT', '#b91c1c', '#ffffff');
  addSign(9.5, -24, Math.PI, 'KEEP LEFT', 'KOCHI JUNCTION', '#1d4ed8', '#ffffff');
  addSign(-32, -7.8, Math.PI / 2, '← MUNNAR', 'HILL STATION', '#166534', '#ffffff');
  addSign(32, -7.8, -Math.PI / 2, 'ALAPPUZHA →', 'BACKWATERS', '#166534', '#ffffff');

  // Highway overhead green gantry arch at z = -42
  const gantry = new THREE.Group();
  gantry.position.set(0, 0, -42);
  const gPoleL = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 7.2, 10), poleMat);
  gPoleL.position.set(-8.8, 3.6, 0);
  gantry.add(gPoleL);
  const gPoleR = gPoleL.clone();
  gPoleR.position.x = 8.8;
  gantry.add(gPoleR);
  const gTex = createSignTexture('NH 66  KOCHI · THRISSUR · WAYANAD', 'LEFT-HAND TRAFFIC — STAY IN LEFT LANE', '#14532d', '#f8fafc', '#f59e0b');
  const gBoard = new THREE.Mesh(
    new THREE.BoxGeometry(16.8, 1.8, 0.3),
    new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.4 })
  );
  gBoard.position.set(0, 6.4, 0);
  gBoard.castShadow = true;
  gantry.add(gBoard);
  group.add(gantry);
  disposables.push(gTex);

  // ---------- 6. STREETLIGHTS ----------
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: 0xffc864,
    emissiveIntensity: 0.08,
  });
  streetLampBulbs.push(lampBulbMat);
  const addStreetLamp = (x: number, z: number, sideX: number) => {
    const lg = new THREE.Group();
    lg.position.set(x, 0, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6.6, 8), poleMat);
    pole.position.y = 3.3;
    lg.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.1), poleMat);
    arm.position.set(sideX * 0.72, 6.5, 0);
    lg.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.28), lampBulbMat);
    head.position.set(sideX * 1.38, 6.42, 0);
    lg.add(head);
    group.add(lg);
  };
  for (let z = -150; z <= 150; z += 34) {
    if (Math.abs(z) < 15) continue;
    addStreetLamp(-9.1, z, 1);
    addStreetLamp(9.1, z, -1);
  }

  // ---------- 7. BUS TERMINAL SHELTER & BUS STOPS ----------
  const buildBusStopShelter = (stop: (typeof BUS_STOPS)[number]) => {
    const sg = new THREE.Group();
    const gy = groundHeightAt(stop.x, stop.z);
    sg.position.set(stop.x, gy, stop.z);
    sg.rotation.y = stop.rotY;

    const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.4, metalness: 0.65 });
    const roofMat = new THREE.MeshStandardMaterial({ map: textures.roofTile, roughness: 0.75 });
    const benchMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.8 });

    // Back wall
    const back = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.5, 0.16), new THREE.MeshStandardMaterial({ color: 0xe5e0d5, roughness: 0.85 }));
    back.position.set(0, 1.25, -1.2);
    back.castShadow = true;
    sg.add(back);

    // Side posts
    for (const px of [-2.6, 2.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.9, 8), metalMat);
      post.position.set(px, 1.45, 0.85);
      sg.add(post);
    }

    // Sloped tiled roof
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.18, 3.0), roofMat);
    roof.position.set(0, 2.86, -0.15);
    roof.rotation.x = 0.14;
    roof.castShadow = true;
    sg.add(roof);

    // Wooden waiting bench
    const bench = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 0.58), benchMat);
    bench.position.set(0, 0.5, -0.7);
    sg.add(bench);

    // Stop Signboard
    const sTex = createSignTexture(stop.name.toUpperCase(), `BUS STOP · ${stop.code}`, '#1e3a8a', '#ffffff', '#f59e0b');
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.72, 0.1),
      new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.4 })
    );
    board.position.set(0, 2.38, 0.92);
    sg.add(board);
    disposables.push(sTex);

    group.add(sg);
    // Solid collider shifted behind kerb slightly so player bus can pull cleanly next to it
    const cx = stop.x - Math.sin(stop.rotY) * 1.1;
    const cz = stop.z - Math.cos(stop.rotY) * 1.1;
    colliders.push({
      id: `shelter_${stop.id}`,
      kind: 'shelter',
      x: cx,
      z: cz,
      halfX: 2.8,
      halfZ: 1.0,
      rotY: stop.rotY,
      height: 3.1,
      label: stop.name,
    });
  };
  BUS_STOPS.forEach(buildBusStopShelter);

  // Kochi Terminal main canopy bay
  const termRoof = new THREE.Mesh(
    new THREE.BoxGeometry(28, 0.45, 11),
    new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.5, metalness: 0.3 })
  );
  termRoof.position.set(-40, 5.4, 52);
  termRoof.castShadow = true;
  group.add(termRoof);
  for (const px of [-52, -40, -28]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 5.4, 10), poleMat);
    col.position.set(px, 2.7, 52);
    col.castShadow = true;
    group.add(col);
    colliders.push({ id: `term_col_${px}`, kind: 'pole', x: px, z: 52, halfX: 0.5, halfZ: 0.5, radius: 0.5, height: 5.4 });
  }
  const termSignTex = createSignTexture('KOCHI BUS TERMINAL', 'KSRTC & PRIVATE BAYS', '#0f172a', '#f5b700', '#c82026');
  const termSign = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 1.4, 0.25),
    new THREE.MeshStandardMaterial({ map: termSignTex })
  );
  termSign.position.set(-40, 6.2, 46.5);
  group.add(termSign);
  disposables.push(termSignTex);

  // ---------- 8. PETROL STATION FUEL CANOPY (Bharat Fuels) ----------
  const fuelCanopy = new THREE.Group();
  fuelCanopy.position.set(17.5, 0, 34);
  const fRoof = new THREE.Mesh(
    new THREE.BoxGeometry(11.5, 0.55, 14),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
  );
  fRoof.position.y = 5.2;
  fRoof.castShadow = true;
  fuelCanopy.add(fRoof);
  const fBand = new THREE.Mesh(
    new THREE.BoxGeometry(11.7, 0.72, 14.2),
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35 })
  );
  fBand.position.y = 5.42;
  fuelCanopy.add(fBand);
  for (const fx of [-4.2, 4.2]) {
    for (const fz of [-4.8, 4.8]) {
      const fCol = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 5.2, 10), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 }));
      fCol.position.set(fx, 2.6, fz);
      fuelCanopy.add(fCol);
    }
  }
  // Fuel pump islands (walk around & drive next to)
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.4, metalness: 0.3 });
  for (const fz of [-3.0, 3.0]) {
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.85, 0.55), pumpMat);
    pump.position.set(0, 0.92, fz);
    pump.castShadow = true;
    fuelCanopy.add(pump);
    colliders.push({ id: `pump_${fz}`, kind: 'pump', x: 17.5, z: 34 + fz, halfX: 0.65, halfZ: 0.5, height: 2 });
  }
  group.add(fuelCanopy);

  // ---------- 9. 7 FULLY ENTERABLE SHOPS WITH FURNISHED INTERIORS ----------
  const buildEnterableShop = (shop: ShopDefinition) => {
    const sg = new THREE.Group();
    const gy = groundHeightAt(shop.x, shop.z);
    sg.position.set(shop.x, gy, shop.z);
    sg.rotation.y = shop.rotY;

    const w = shop.width;
    const d = shop.depth;
    const h = shop.height;
    const t = 0.28; // wall thickness
    const doorW = 2.6;
    const doorH = 2.6;

    const wallMat = new THREE.MeshStandardMaterial({ color: shop.wallColor, roughness: 0.85 });
    const accentMat = new THREE.MeshStandardMaterial({ color: shop.accentColor, roughness: 0.55 });
    const floorMat = new THREE.MeshStandardMaterial({ map: textures.shopFloor, roughness: 0.72 });
    const roofMat = new THREE.MeshStandardMaterial({ map: textures.roofTile, roughness: 0.78 });
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.78 });

    // Floor slab
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), floorMat);
    floor.position.y = 0.07;
    floor.receiveShadow = true;
    sg.add(floor);

    // Back wall (-Z local)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), wallMat);
    backWall.position.set(0, h / 2, -d / 2 + t / 2);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    sg.add(backWall);

    // Left & Right walls
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(t, h, d), wallMat);
    sideL.position.set(-w / 2 + t / 2, h / 2, 0);
    sideL.castShadow = true;
    sideL.receiveShadow = true;
    sg.add(sideL);

    const sideR = new THREE.Mesh(new THREE.BoxGeometry(t, h, d), wallMat);
    sideR.position.set(w / 2 - t / 2, h / 2, 0);
    sideR.castShadow = true;
    sideR.receiveShadow = true;
    sg.add(sideR);

    // Front wall (+Z local) SPLIT for wide open walk-in doorway!
    const sideSegW = (w - doorW) / 2;
    const fWallL = new THREE.Mesh(new THREE.BoxGeometry(sideSegW, h, t), wallMat);
    fWallL.position.set(-doorW / 2 - sideSegW / 2, h / 2, d / 2 - t / 2);
    fWallL.castShadow = true;
    sg.add(fWallL);

    const fWallR = new THREE.Mesh(new THREE.BoxGeometry(sideSegW, h, t), wallMat);
    fWallR.position.set(doorW / 2 + sideSegW / 2, h / 2, d / 2 - t / 2);
    fWallR.castShadow = true;
    sg.add(fWallR);

    const fHeader = new THREE.Mesh(new THREE.BoxGeometry(doorW, h - doorH, t), wallMat);
    fHeader.position.set(0, doorH + (h - doorH) / 2, d / 2 - t / 2);
    sg.add(fHeader);

    // Front storefront glass display windows
    const winGlass = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(1.2, sideSegW - 1.0), 1.6, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x9ec5d6, roughness: 0.1, transparent: true, opacity: 0.45 })
    );
    winGlass.position.set(-doorW / 2 - sideSegW / 2, 1.8, d / 2 - 0.02);
    sg.add(winGlass);
    const winGlassR = winGlass.clone();
    winGlassR.position.x = doorW / 2 + sideSegW / 2;
    sg.add(winGlassR);

    // Roof + Kerala overhang awning
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1.1, 0.34, d + 1.4), roofMat);
    roof.position.set(0, h + 0.15, 0.2);
    roof.castShadow = true;
    sg.add(roof);

    // Shop signboard above doorway
    const signTex = createSignTexture(shop.name.toUpperCase(), shop.malayalamSubtitle, shop.accentColor, '#ffffff', '#f5b700');
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.82, 1.0, 0.18),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4 })
    );
    sign.position.set(0, h - 0.35, d / 2 + 0.25);
    sg.add(sign);
    disposables.push(signTex);

    // Interior warm ceiling light fixture
    const lamp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.1, 12),
      new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffdd94, emissiveIntensity: 0.9 })
    );
    lamp.position.set(0, h - 0.12, 0);
    sg.add(lamp);

    // Interior Counter
    const counter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 1.05, 0.88), woodMat);
    counter.position.set(0, 0.56, -d / 2 + 2.2);
    counter.castShadow = true;
    sg.add(counter);

    // Product shelves along back wall
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 2.2, 0.55), accentMat);
    shelf.position.set(0, 1.25, -d / 2 + 0.65);
    sg.add(shelf);

    // Colored product boxes/jars on shelves
    const itemColors = [0xf59e0b, 0xef4444, 0x10b981, 0x3b82f6, 0xeab308];
    for (let i = 0; i < 6; i++) {
      const jar = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.42, 0.3),
        new THREE.MeshStandardMaterial({ color: itemColors[i % itemColors.length], roughness: 0.5 })
      );
      jar.position.set(-w * 0.28 + i * (w * 0.11), 1.32, -d / 2 + 2.2);
      sg.add(jar);
    }

    // Interior tables & stools/chairs (for tea shop, bakery, restaurant)
    if (shop.category === 'tea_shop' || shop.category === 'bakery' || shop.category === 'restaurant') {
      for (const tx of [-w * 0.28, w * 0.28]) {
        const tbl = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.9), woodMat);
        tbl.position.set(tx, 0.78, 1.1);
        sg.add(tbl);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.78, 8), poleMat);
        leg.position.set(tx, 0.39, 1.1);
        sg.add(leg);
        for (const sz of [-0.68, 0.68]) {
          const stool = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.46, 0.45), accentMat);
          stool.position.set(tx, 0.23, 1.1 + sz);
          sg.add(stool);
        }
      }
    }

    // Subtle floating interaction diamond beacon near doorway (so players notice enterable shops!)
    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.2,
        roughness: 0.2,
      })
    );
    beacon.position.set(0, 1.55, d / 2 + 1.2);
    sg.add(beacon);
    shopBeaconMeshes.push(beacon);

    group.add(sg);

    // Solid perimeter wall colliders — leaving the front doorway OPEN so the player can walk INSIDE!
    const cos = Math.cos(shop.rotY);
    const sin = Math.sin(shop.rotY);
    const addLocalCollider = (idSuffix: string, lx: number, lz: number, hx: number, hz: number) => {
      const wx = shop.x + lx * cos + lz * sin;
      const wz = shop.z - lx * sin + lz * cos;
      colliders.push({
        id: `shop_${shop.id}_${idSuffix}`,
        kind: 'building',
        x: wx,
        z: wz,
        halfX: hx,
        halfZ: hz,
        rotY: -shop.rotY,
        height: h,
        label: shop.name,
      });
    };

    // Back wall
    addLocalCollider('back', 0, -d / 2 + t / 2, w / 2, t / 2 + 0.15);
    // Left wall
    addLocalCollider('left', -w / 2 + t / 2, 0, t / 2 + 0.15, d / 2);
    // Right wall
    addLocalCollider('right', w / 2 - t / 2, 0, t / 2 + 0.15, d / 2);
    // Front split walls (leaves doorway width open!)
    addLocalCollider('fl', -doorW / 2 - sideSegW / 2, d / 2 - t / 2, sideSegW / 2, t / 2 + 0.15);
    addLocalCollider('fr', doorW / 2 + sideSegW / 2, d / 2 - t / 2, sideSegW / 2, t / 2 + 0.15);
    // Interior counter collider
    addLocalCollider('counter', 0, -d / 2 + 2.2, w * 0.28, 0.5);
  };
  SHOPS.forEach(buildEnterableShop);

  // ---------- 10. TRADITIONAL KERALA HOUSES, APARTMENTS, HOSPITAL & SCHOOL ----------
  const wallTexPool = [textures.wallCream, textures.wallOchre, textures.wallTeal, textures.wallBrick];
  const addKeralaHouse = (x: number, z: number, rotY: number, scale = 1, colorIdx = 0) => {
    const gy = groundHeightAt(x, z);
    const hg = new THREE.Group();
    hg.position.set(x, gy, z);
    hg.rotation.y = rotY;
    hg.scale.setScalar(scale);

    const wMat = new THREE.MeshStandardMaterial({ map: wallTexPool[colorIdx % wallTexPool.length], roughness: 0.88 });
    const rMat = new THREE.MeshStandardMaterial({ map: textures.roofTile, roughness: 0.78 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf5f0e6, roughness: 0.8 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.25, metalness: 0.35 });
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.8 });

    // Raised plinth / verandah base
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.5, 8.2), trimMat);
    plinth.position.y = 0.25;
    plinth.receiveShadow = true;
    hg.add(plinth);

    // Main house body
    const body = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.6, 6.2), wMat);
    body.position.set(0, 2.3, -0.5);
    body.castShadow = true;
    body.receiveShadow = true;
    hg.add(body);

    // Front verandah pillared sit-out
    for (const px of [-3.6, -1.3, 1.3, 3.6]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.2, 8), trimMat);
      col.position.set(px, 2.0, 3.4);
      hg.add(col);
    }

    // Wooden door & windows
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.2, 0.12), woodMat);
    door.position.set(0, 1.6, 2.64);
    hg.add(door);
    for (const wx of [-2.6, 2.6]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 0.1), winMat);
      win.position.set(wx, 2.2, 2.64);
      hg.add(win);
    }

    // Authentic sloped Kerala Mangalore-tiled pyramid roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.9, 4), rMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.06, 1, 0.92);
    roof.position.set(0, 5.4, 0.05);
    roof.castShadow = true;
    hg.add(roof);

    // Compound perimeter wall segments
    const cWallMat = new THREE.MeshStandardMaterial({ color: 0xd8d1c2, roughness: 0.9 });
    const cwBack = new THREE.Mesh(new THREE.BoxGeometry(12.2, 1.1, 0.28), cWallMat);
    cwBack.position.set(0, 0.55, -5.2);
    hg.add(cwBack);

    group.add(hg);
    colliders.push({
      id: `house_${x}_${z}`,
      kind: 'building',
      x,
      z,
      halfX: 4.8 * scale,
      halfZ: 4.1 * scale,
      rotY: -rotY,
      height: 5.5 * scale,
    });
  };

  // Scatter charming Kerala village & town houses along roads (clear of roadbeds!)
  const houseSpots: Array<[number, number, number, number, number]> = [
    // Existing town corridor houses
    [-26, 76, Math.PI / 2, 1.0, 0],
    [24, 72, -Math.PI / 2, 1.05, 1],
    [24, 102, -Math.PI / 2, 0.95, 2],
    [-24, 108, Math.PI / 2, 1.1, 3],
    [24, 134, -Math.PI / 2, 1.0, 0],
    [-24, 140, Math.PI / 2, 0.92, 1],
    [-28, -78, Math.PI / 2, 1.0, 2],
    [26, -78, -Math.PI / 2, 1.05, 0],
    [26, -116, -Math.PI / 2, 0.95, 3],
    [-28, -118, Math.PI / 2, 1.08, 1],
    [-76, -24, 0, 1.0, 0],
    [-112, 24, Math.PI, 1.05, 1],
    [-142, -26, 0, 0.95, 2],
    [54, 24, Math.PI, 1.0, 3],
    [76, 24, Math.PI, 0.95, 0],
    [146, -26, 0, 1.05, 2],
    [146, 26, Math.PI, 1.0, 1],
    [-76, 152, Math.PI, 1.1, 0],
    [60, -152, 0, 1.0, 3],
    // Pala Local Village (South NH 66)
    [-26, 304, Math.PI / 2, 1.05, 0],
    [24, 308, -Math.PI / 2, 0.98, 2],
    [-26, 336, Math.PI / 2, 1.0, 1],
    [24, 342, -Math.PI / 2, 1.08, 3],
    [-44, 322, 0, 0.95, 2],
    // Idukki Spice Village (West Spur)
    [-228, 96, 0, 1.0, 1],
    [-258, 96, 0, 1.06, 0],
    [-282, 102, Math.PI / 2, 0.95, 3],
    [-238, 136, Math.PI, 1.04, 2],
    [-272, 136, Math.PI, 1.0, 0],
    // Kumarakom Backwater Village (East)
    [286, 48, Math.PI / 2, 1.02, 0],
    [332, 56, -Math.PI / 2, 1.0, 1],
    [286, 98, Math.PI / 2, 1.08, 2],
    [332, 118, -Math.PI / 2, 0.96, 3],
    [288, 154, Math.PI / 2, 1.0, 1],
  ];
  houseSpots.forEach(([x, z, r, s, c]) => addKeralaHouse(x, z, r, s, c));

  // Modern multi-story Apartments, Hospital & School landmarks
  const addCivicBuilding = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    color: number,
    title: string,
    sub: string,
    accent: string
  ) => {
    const bg = new THREE.Group();
    const gy = groundHeightAt(x, z);
    bg.position.set(x, gy, z);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color, roughness: 0.72 })
    );
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    bg.add(body);

    // Repeating recessed windows + balcony ledges
    const winMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.16, metalness: 0.5 });
    const floors = Math.floor(h / 3.4);
    for (let f = 1; f <= floors; f++) {
      const fy = f * 3.1 - 1.1;
      for (let wx = -w / 2 + 2.2; wx <= w / 2 - 2.2; wx += 3.2) {
        const winF = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 0.14), winMat);
        winF.position.set(wx, fy, d / 2 + 0.04);
        bg.add(winF);
        const winB = winF.clone();
        winB.position.z = -d / 2 - 0.04;
        bg.add(winB);
      }
      const ledge = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.35, 0.18, d + 0.35),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 })
      );
      ledge.position.y = fy - 1.0;
      bg.add(ledge);
    }

    const sTex = createSignTexture(title, sub, accent, '#ffffff', '#f5b700');
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(w * 0.8, 10), 1.4, 0.25),
      new THREE.MeshStandardMaterial({ map: sTex })
    );
    sign.position.set(0, h + 0.8, d / 2 - 0.3);
    bg.add(sign);
    disposables.push(sTex);

    group.add(bg);
    colliders.push({
      id: `civic_${title}`,
      kind: 'building',
      x,
      z,
      halfX: w / 2 + 0.2,
      halfZ: d / 2 + 0.2,
      height: h,
      label: title,
    });
  };

  addCivicBuilding(38, -62, 18, 12, 13.5, 0xe8edf2, 'MALABAR HOSPITAL', '24HR EMERGENCY CARE', '#b91c1c');
  addCivicBuilding(-48, -62, 20, 12, 10.2, 0xe6dac3, 'ST. MARYS COLLEGE', 'KOCHI CAMPUS', '#1e40af');
  addCivicBuilding(52, 62, 15, 13, 16.5, 0xd8dfe6, 'BACKWATER HEIGHTS', 'APARTMENTS', '#0f766e');
  addCivicBuilding(-145, -155, 16, 11, 7.6, 0xede6d9, 'MUNNAR TEA RESORT', 'HIGH RANGE VIEW', '#166534');
  // New Regional Hospitals
  addCivicBuilding(34, 256, 24, 15, 14.5, 0xf1f5f9, 'MEDICAL COLLEGE HOSPITAL', 'KOTTAYAM · 24HR EMERGENCY', '#dc2626');
  addCivicBuilding(254, -148, 22, 14, 11.5, 0xf1f5f9, 'AIRPORT CARE HOSPITAL', 'COK EXPRESSWAY CLINIC', '#dc2626');

  // Red Cross Emblems on Regional Hospitals
  const redCrossMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const addRedCross = (x: number, y: number, z: number, rotY = 0) => {
    const cg = new THREE.Group();
    cg.position.set(x, y, z);
    cg.rotation.y = rotY;
    cg.add(new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.85, 0.25), redCrossMat));
    cg.add(new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.8, 0.25), redCrossMat));
    group.add(cg);
  };
  addRedCross(38, 12.2, -55.8);
  addRedCross(21.8, 12.5, 256, Math.PI / 2);
  addRedCross(254, 9.5, -155.3);
  disposables.push(redCrossMat);

  // ---------- 11. INSTANCED COCONUT PALMS, RUBBER TREES & ROCKS ----------
  const seedRand = (seed: number) => {
    const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  const palmPositions: Array<{ x: number; z: number; y: number; s: number; rot: number }> = [];
  const treePositions: Array<{ x: number; z: number; y: number; s: number; rot: number }> = [];
  const rockPositions: Array<{ x: number; z: number; y: number; s: number; rot: number }> = [];

  const isClearOfRoadsAndTown = (x: number, z: number): boolean => {
    if (Math.abs(x) < 18 && z > -250 && z < 385) return false; // NH 66 + Pala Village
    if (Math.abs(z) < 16 && x > -240 && x < 330) return false; // Town Ave East
    if (Math.abs(z + RING_COORD) < 15 && x > -RING_COORD - 16 && x < 310) return false; // North Ring + Airport Hwy
    if (Math.abs(z - RING_COORD) < 15 && x > -RING_COORD - 16 && x < 330) return false; // South Ring
    if (Math.abs(Math.abs(x) - RING_COORD) < 14 && Math.abs(z) < RING_COORD + 16) return false;
    if (Math.abs(x - 310) < 15 && z > -12 && z < 195) return false; // Kumarakom link
    if (Math.abs(z - 115) < 14 && x > -305 && x < -172) return false; // Idukki village spur
    if (queryChuramRoad(x, z).dist < CHURAM_HALF_WIDTH + 6.5) return false; // Sabarimala Churam
    if (isInSabarimalaApron(x, z)) return false;
    if (isInAirportZone(x, z)) return false;
    if (x > 16 && x < 54 && z > 238 && z < 274) return false; // Medical College Hospital
    if (x > 238 && x < 272 && z > -164 && z < -132) return false; // Airport Care Hospital
    if (x > -72 && x < -4 && z > 24 && z < 74) return false; // terminal
    if (Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 3) return false;
    if (Math.abs(x) < 62 && Math.abs(z) < 62) return false; // dense town core
    if (x > 32 && x < 84 && z > 42 && z < 160) return false; // open green paddy fields!
    return true;
  };

  for (let i = 0; i < 920; i++) {
    const x = (seedRand(i * 3.1) - 0.5) * 1020;
    const z = (seedRand(i * 5.7 + 9) - 0.5) * 1020;
    if (!isClearOfRoadsAndTown(x, z)) continue;
    const y = groundHeightAt(x, z);
    const s = 0.82 + seedRand(i * 2.3) * 0.45;
    const rot = seedRand(i * 7.1) * Math.PI * 2;
    if ((isInHighAltitudeSnowZone(x, z) && y > 10) || (x < -210 && z > 190)) {
      treePositions.push({ x, z, y, s: s * 1.1, rot });
    } else if (i % 3 !== 0) {
      palmPositions.push({ x, z, y, s, rot });
    } else {
      treePositions.push({ x, z, y, s, rot });
    }
  }
  for (let i = 0; i < 140; i++) {
    const x = (seedRand(i * 11.3 + 42) - 0.5) * 980;
    const z = (seedRand(i * 9.7 + 19) - 0.5) * 980;
    if (!isClearOfRoadsAndTown(x, z)) continue;
    rockPositions.push({
      x,
      z,
      y: groundHeightAt(x, z),
      s: 0.7 + seedRand(i * 4.4) * 1.6,
      rot: seedRand(i * 6.2) * Math.PI * 2,
    });
  }

  // Instanced Coconut Palm Trunks & Frond Crowns
  const palmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 8.6, 7);
  palmTrunkGeo.translate(0, 4.3, 0);
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5c3c, roughness: 0.92 });
  const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palmPositions.length);
  palmTrunkInst.castShadow = !isSoftwareGl;

  // Star-burst layered frond crown geometry
  const frondGeo = new THREE.ConeGeometry(3.4, 2.2, 7);
  frondGeo.scale(1.15, 0.65, 1.15);
  frondGeo.translate(0, 8.4, 0);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x2f6d24, roughness: 0.84 });
  const palmCrownInst = new THREE.InstancedMesh(frondGeo, frondMat, palmPositions.length);
  palmCrownInst.castShadow = !isSoftwareGl;

  const dummy = new THREE.Object3D();
  const cInst = new THREE.Color();
  palmPositions.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0.06, p.rot, 0.08);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    palmTrunkInst.setMatrixAt(i, dummy.matrix);
    palmCrownInst.setMatrixAt(i, dummy.matrix);

    cInst.setHSL(0.28 + (seedRand(i * 1.9) - 0.5) * 0.05, 0.55, 0.32 + seedRand(i) * 0.09);
    palmCrownInst.setColorAt(i, cInst);

    // Add solid trunk colliders only near playable road zones to stay ultra fast
    if (Math.abs(p.x) < 470 && Math.abs(p.z) < 470) {
      colliders.push({
        id: `palm_${i}`,
        kind: 'tree',
        x: p.x,
        z: p.z,
        halfX: 0.42,
        halfZ: 0.42,
        radius: 0.45,
        height: 8 * p.s,
      });
    }
  });
  palmTrunkInst.instanceMatrix.needsUpdate = true;
  palmCrownInst.instanceMatrix.needsUpdate = true;
  if (palmCrownInst.instanceColor) palmCrownInst.instanceColor.needsUpdate = true;
  palmTrunkInst.computeBoundingSphere();
  palmCrownInst.computeBoundingSphere();
  group.add(palmTrunkInst, palmCrownInst);
  disposables.push(palmTrunkGeo, palmTrunkMat, frondGeo, frondMat);

  // Instanced Rubber / Forest Trees
  const tTrunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 4.4, 7);
  tTrunkGeo.translate(0, 2.2, 0);
  const tTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4230, roughness: 0.94 });
  const tTrunkInst = new THREE.InstancedMesh(tTrunkGeo, tTrunkMat, treePositions.length);

  const tCrownGeo = new THREE.DodecahedronGeometry(3.1, 0);
  tCrownGeo.scale(1, 0.85, 1);
  tCrownGeo.translate(0, 5.6, 0);
  const tCrownMat = new THREE.MeshStandardMaterial({ color: 0x2a5a26, roughness: 0.88 });
  const tCrownInst = new THREE.InstancedMesh(tCrownGeo, tCrownMat, treePositions.length);

  treePositions.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    tTrunkInst.setMatrixAt(i, dummy.matrix);
    tCrownInst.setMatrixAt(i, dummy.matrix);

    const snowDust = isInHighAltitudeSnowZone(p.x, p.z) && p.y > 12;
    if (snowDust) {
      cInst.setHex(0xdce6ee);
    } else {
      cInst.setHSL(0.3 + (seedRand(i * 3.3) - 0.5) * 0.06, 0.48, 0.25 + seedRand(i * 2.1) * 0.08);
    }
    tCrownInst.setColorAt(i, cInst);

    if (Math.abs(p.x) < 470 && Math.abs(p.z) < 470) {
      colliders.push({
        id: `tree_${i}`,
        kind: 'tree',
        x: p.x,
        z: p.z,
        halfX: 0.55,
        halfZ: 0.55,
        radius: 0.55,
        height: 6 * p.s,
      });
    }
  });
  tTrunkInst.instanceMatrix.needsUpdate = true;
  tCrownInst.instanceMatrix.needsUpdate = true;
  if (tCrownInst.instanceColor) tCrownInst.instanceColor.needsUpdate = true;
  tTrunkInst.computeBoundingSphere();
  tCrownInst.computeBoundingSphere();
  group.add(tTrunkInst, tCrownInst);
  disposables.push(tTrunkGeo, tTrunkMat, tCrownGeo, tCrownMat);

  // Instanced Rocks
  const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.92 });
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
  rockPositions.forEach((p, i) => {
    dummy.position.set(p.x, p.y + 0.3 * p.s, p.z);
    dummy.rotation.set(p.rot * 0.3, p.rot, p.rot * 0.2);
    dummy.scale.set(p.s * 1.2, p.s * 0.72, p.s);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
    if (Math.abs(p.x) < 470 && Math.abs(p.z) < 470) {
      colliders.push({
        id: `rock_${i}`,
        kind: 'rock',
        x: p.x,
        z: p.z,
        halfX: 0.85 * p.s,
        halfZ: 0.85 * p.s,
        radius: 0.9 * p.s,
        height: 1.4 * p.s,
      });
    }
  });
  rockInst.instanceMatrix.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);
  disposables.push(rockGeo, rockMat);

  // ---------- 12. KERALA GARAGE SHOWROOM BAY (Used softly when viewing garage) ----------
  const addGarageBackWall = new THREE.Group();
  addGarageBackWall.position.set(-46, 0, 62);
  group.add(addGarageBackWall);

  return {
    group,
    colliders,
    trafficLightVisuals,
    streetLampBulbs,
    roadMaterials,
    waterMesh,
    waterUniforms,
    waterfallMesh,
    snowZoneCapMat,
    shopBeaconMeshes,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      trafficLightVisuals.forEach((tl) => {
        tl.redMat.dispose();
        tl.amberMat.dispose();
        tl.greenMat.dispose();
      });
      lampBulbMat.dispose();
      zebraMat.dispose();
    },
  };
}
