import * as THREE from 'three';
import { ColliderBox, ShopDefinition } from './types';
import { createSignTexture, ProceduralTexturePack } from './textures';
import {
  BUS_STOPS,
  CHURAM_ACCIDENT_POS,
  CHURAM_HALF_WIDTH,
  CHURAM_SAMPLES,
  groundHeightAt,
  isInAirportZone,
  isInHighAltitudeSnowZone,
  isInSabarimalaApron,
  isOnDirtRoad,
  queryChuramRoad,
  RING_COORD,
  RIVER_CENTER_X,
  RIVER_HALF_WIDTH,
  SHOPS,
  TOLL_GATE_POS,
  TRAFFIC_LIGHTS,
} from './worldData';

export interface TrafficLightVisual {
  id: string;
  axis: 'ns' | 'ew';
  redMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
  greenMat: THREE.MeshStandardMaterial;
}

export interface AnimatedCrowdAgent {
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
  radius: number;
}

export interface WorldRefs {
  group: THREE.Group;
  colliders: ColliderBox[];
  trafficLightVisuals: TrafficLightVisual[];
  streetLampBulbs: THREE.MeshStandardMaterial[];
  volumetricLampMats: THREE.MeshBasicMaterial[];
  nightWindowMats: THREE.MeshStandardMaterial[];
  catEyeMats: THREE.MeshStandardMaterial[];
  concertBeamMats: THREE.MeshBasicMaterial[];
  roadMaterials: THREE.MeshStandardMaterial[];
  waterMesh: THREE.Mesh;
  waterUniforms: { uTime: { value: number } };
  waterNormalMap: THREE.CanvasTexture;
  waterfallMesh: THREE.Mesh;
  snowZoneCapMat: THREE.MeshStandardMaterial;
  shopBeaconMeshes: THREE.Mesh[];
  tollBarrierPivot: THREE.Group;
  flyingPlane: THREE.Group;
  concertSpotlights: THREE.Mesh[];
  concertCrowdInst: THREE.InstancedMesh;
  concertCrowdData: AnimatedCrowdAgent[];
  schoolKidsInst: THREE.InstancedMesh;
  schoolKidsData: AnimatedCrowdAgent[];
  accidentBeaconRed: THREE.MeshStandardMaterial;
  accidentBeaconBlue: THREE.MeshStandardMaterial;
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
  const volumetricLampMats: THREE.MeshBasicMaterial[] = [];
  const nightWindowMats: THREE.MeshStandardMaterial[] = [];
  const catEyeMats: THREE.MeshStandardMaterial[] = [];
  const concertBeamMats: THREE.MeshBasicMaterial[] = [];
  const roadMaterials: THREE.MeshStandardMaterial[] = [];
  const shopBeaconMeshes: THREE.Mesh[] = [];
  const concertSpotlights: THREE.Mesh[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // ---------- 1. EXTENDED KERALA TERRAIN (1480m × 1480m, mobile-friendly mesh density) ----------
  const terrainSize = 1480;
  const terrainSeg = isSoftwareGl ? 76 : 112;
  const terrainGeo = track(new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSeg, terrainSeg));
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const inRiver = Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 4;
    const isSnowPeak = isInHighAltitudeSnowZone(x, z) && y > 13.5;
    const isPaddy = x > 32 && x < 84 && z > 42 && z < 160;
    if (isSnowPeak) {
      tmpColor.setHex(0xe8eff5);
    } else if (inRiver && y < 0.25) {
      tmpColor.setHex(0x8e7957);
    } else if (isPaddy) {
      tmpColor.setHex(0x74a93b);
    } else if (y > 8) {
      tmpColor.setHex(0x3a5f32);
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

  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.grass,
      normalMap: textures.grassNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  // Subtle snow overlay dome on Munnar peak
  const snowCapGeo = track(new THREE.ConeGeometry(92, 22, 18));
  const snowZoneCapMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.85,
      metalness: 0.02,
      transparent: true,
      opacity: 0.42,
    })
  );
  const snowCap = new THREE.Mesh(snowCapGeo, snowZoneCapMat);
  snowCap.position.set(-235, 21.5, -235);
  group.add(snowCap);

  // ---------- 2. ANIMATED KERALA BACKWATER RIVER (MeshStandardMaterial for ultra-smooth FPS!) ----------
  const waterUniforms = { uTime: { value: 0 } };
  const waterGeo = track(new THREE.PlaneGeometry(RIVER_HALF_WIDTH * 2 + 8, terrainSize, 10, 32));
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0f5663,
      normalMap: textures.waterNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.08,
      metalness: 0.56,
      envMapIntensity: 1.75,
      transparent: true,
      opacity: 0.92,
    })
  );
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

  // Scenic mountain waterfall cascading down Munnar cliff
  const wfGeo = track(new THREE.PlaneGeometry(8, 22));
  const wfMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.22,
      roughness: 0.15,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    })
  );
  const waterfallMesh = new THREE.Mesh(wfGeo, wfMat);
  waterfallMesh.position.set(-165, 11, -198);
  waterfallMesh.rotation.y = Math.PI * 0.22;
  group.add(waterfallMesh);

  // ---------- 3. INTERCONNECTED ROAD NETWORK (LEFT-HAND INDIAN MARKINGS) ----------
  const makeRoadMat = (tex: THREE.CanvasTexture, repX: number, repY: number) => {
    const cloned = track(tex.clone());
    cloned.needsUpdate = true;
    cloned.wrapS = THREE.RepeatWrapping;
    cloned.wrapT = THREE.RepeatWrapping;
    cloned.repeat.set(repX, repY);
    const mat = track(
      new THREE.MeshStandardMaterial({
        map: cloned,
        normalMap: textures.roadNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: textures.roadRoughness,
        roughness: 0.88,
        metalness: 0.08,
        envMapIntensity: 1.25,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    roadMaterials.push(mat);
    return mat;
  };

  // Shared non-tarred red laterite mud/gravel road material with chunky normal map
  const dirtMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.dirtAlbedo,
      normalMap: textures.dirtNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 0.95,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const dirtEdgeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x734124,
      normalMap: textures.dirtNormal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.98,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );

  // Main 4-lane NH Highway (x = 0, z = -235..365)
  const nhGeo = track(new THREE.PlaneGeometry(16, 600));
  nhGeo.rotateX(-Math.PI / 2);
  const nhMesh = new THREE.Mesh(nhGeo, makeRoadMat(textures.roadHighway, 1, 32));
  nhMesh.position.set(0, 0.05, 65);
  nhMesh.receiveShadow = true;
  group.add(nhMesh);

  const railMat = track(new THREE.MeshStandardMaterial({ color: 0xbfc5cb, roughness: 0.78 }));

  // Helper to build road strip with bridge arch deformation over river
  const addEastWestRoad = (
    zCenter: number,
    xStart: number,
    xEnd: number,
    width: number,
    isDirt = false
  ) => {
    const len = xEnd - xStart;
    const segs = 48;
    const rGeo = track(new THREE.PlaneGeometry(len, width, segs, 1));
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

    let mat: THREE.MeshStandardMaterial;
    if (isDirt) {
      mat = dirtMat;
    } else {
      const rTex = track(textures.roadMain.clone());
      rTex.needsUpdate = true;
      rTex.rotation = Math.PI / 2;
      rTex.repeat.set(1, len / 18);
      mat = track(
        new THREE.MeshStandardMaterial({
          map: rTex,
          normalMap: textures.roadNormal,
          normalScale: new THREE.Vector2(0.65, 0.65),
          roughnessMap: textures.roadRoughness,
          roughness: 0.88,
          metalness: 0.08,
          envMapIntensity: 1.25,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
      );
      roadMaterials.push(mat);
    }
    const mesh = new THREE.Mesh(rGeo, mat);
    mesh.position.set((xStart + xEnd) / 2, 0, zCenter);
    mesh.receiveShadow = true;
    group.add(mesh);

    // Bridge parapet walls & piers if crossing river
    if (xStart < RIVER_CENTER_X && xEnd > RIVER_CENTER_X) {
      const bridgeLen = (RIVER_HALF_WIDTH + 10) * 2;
      const bMat = isDirt ? dirtEdgeMat : railMat;
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen, 1.05, 0.5), bMat);
        wall.position.set(RIVER_CENTER_X, 2.55, zCenter + side * (width / 2 + 0.35));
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
      for (const px of [RIVER_CENTER_X - 10, RIVER_CENTER_X + 10]) {
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 6.2, 8), railMat);
        pier.position.set(px, -0.5, zCenter);
        group.add(pier);
      }
    }
  };

  addEastWestRoad(0, -220, 320, 12); // Town Avenue
  addEastWestRoad(-RING_COORD, -RING_COORD - 6, 300, 12); // North Ring + Airport Expressway
  addEastWestRoad(RING_COORD, -RING_COORD - 6, 320, 12); // South Ring

  // West Idukki Spice Village Spur (paved)
  addEastWestRoad(115, -295, -178, 12);

  // North-South paved roads
  const addNSRoad = (xCenter: number, zLen: number, zCenter = 0, isDirt = false) => {
    const geo = track(new THREE.PlaneGeometry(12, zLen));
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, isDirt ? dirtMat : makeRoadMat(textures.roadMain, 1, zLen / 18));
    mesh.position.set(xCenter, 0.05, zCenter);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  addNSRoad(RING_COORD, RING_COORD * 2 + 12);
  addNSRoad(-RING_COORD, RING_COORD * 2 + 12);
  addNSRoad(310, 192, 90);

  // ---------- 3A. NON-TARRED (MUD / LATERITE) ADVENTURE ROADS ----------
  // 1. Idukki Forest Dirt Trail (x = -292, z: -180..118 & north link z = -180, x: -296..-178)
  addNSRoad(-292, 302, -31, true);
  addEastWestRoad(-180, -296, -178, 11.5, true);
  // 2. Backwater Stadium / Pala Mud Loop (z = 310, x: 0..314 with river bridge & east link)
  addEastWestRoad(310, -4, 316, 11.5, true);
  addNSRoad(310, 140, 246, true);

  // Mud road wooden wheel ruts marker rails along Idukki forest trail
  const rutGeo = track(new THREE.BoxGeometry(0.35, 0.05, 290));
  for (const off of [-2.0, 2.0]) {
    const r = new THREE.Mesh(rutGeo, dirtEdgeMat);
    r.position.set(-292 + off, 0.06, -31);
    group.add(r);
  }

  // ---------- 3B. MOUNTAIN TUNNELS (Kuthiran Highway Tunnel & Periyar Forest Tunnel) ----------
  const tunnelConcMat = track(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.9 }));
  const tunnelDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.92 }));
  const tunnelHillMat = track(new THREE.MeshStandardMaterial({ color: 0x385e2f, roughness: 0.95 }));
  const tunnelLampMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
    })
  );
  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.5, metalness: 0.7 }));

  const addTunnel = (
    cx: number,
    cz: number,
    length: number,
    axis: 'ew' | 'ns',
    title: string,
    sub: string
  ) => {
    const tg = new THREE.Group();
    tg.position.set(cx, 0, cz);
    if (axis === 'ew') tg.rotation.y = Math.PI / 2;

    const spanW = 13.8; // wide clear opening for bus & traffic!
    const wallH = 6.2;
    // Left & right thick concrete walls
    for (const sx of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1.4, wallH, length), tunnelConcMat);
      wall.position.set(sx * (spanW / 2 + 0.7), wallH / 2, 0);
      wall.receiveShadow = true;
      tg.add(wall);
    }
    // Arched concrete roof slab
    const roof = new THREE.Mesh(new THREE.BoxGeometry(spanW + 3.2, 1.4, length + 0.4), tunnelConcMat);
    roof.position.set(0, wallH + 0.7, 0);
    tg.add(roof);
    // Dark inner ceiling strip
    const inner = new THREE.Mesh(new THREE.BoxGeometry(spanW, 0.25, length - 0.2), tunnelDarkMat);
    inner.position.set(0, wallH - 0.05, 0);
    tg.add(inner);
    // Green forested mountain mound sitting on top of tunnel
    const hill = new THREE.Mesh(
      new THREE.CylinderGeometry(spanW * 0.62, spanW * 1.15, length * 0.92, 12),
      tunnelHillMat
    );
    hill.rotation.x = Math.PI / 2;
    hill.scale.set(1.25, 1, 0.65);
    hill.position.set(0, wallH + 3.2, 0);
    tg.add(hill);
    // Glowing warm amber interior ceiling lights
    const lampCount = Math.max(3, Math.floor(length / 7));
    const lampGeo = track(new THREE.BoxGeometry(1.6, 0.14, 0.7));
    for (let i = 0; i < lampCount; i++) {
      const lz = -length / 2 + 3.5 + (i * (length - 7)) / Math.max(1, lampCount - 1);
      const l = new THREE.Mesh(lampGeo, tunnelLampMat);
      l.position.set(0, wallH - 0.18, lz);
      tg.add(l);
    }
    // Portal signboards on both ends
    const sTex = track(createSignTexture(title, sub, '#eab308', '#111827', '#1f2937'));
    const sMat = track(new THREE.MeshStandardMaterial({ map: sTex }));
    for (const end of [-1, 1]) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(spanW + 1.8, 1.5, 0.25), sMat);
      board.position.set(0, wallH + 0.9, end * (length / 2 + 0.25));
      tg.add(board);
    }
    group.add(tg);

    // Side wall colliders ONLY (road opening is 100% drive-through!)
    for (const sx of [-1, 1]) {
      const off = sx * (spanW / 2 + 0.7);
      const wx = axis === 'ns' ? cx + off : cx;
      const wz = axis === 'ns' ? cz : cz + off;
      colliders.push({
        id: `tunnel_${title}_${sx}`,
        kind: 'building',
        x: wx,
        z: wz,
        halfX: axis === 'ns' ? 0.75 : length / 2,
        halfZ: axis === 'ns' ? length / 2 : 0.75,
        height: wallH,
      });
    }
  };

  addTunnel(232, -180, 30, 'ew', 'KUTHIRAN TUNNEL', 'HIGHWAY · SWITCH ON HEADLIGHTS');
  addTunnel(-292, -31, 32, 'ns', 'PERIYAR GHAT TUNNEL', 'FOREST MUD TRAIL · HORN OK');

  // ---------- 3C. SABARIMALA CHURAM (WINDING MOUNTAIN SLOPE GHAT ROAD) ----------
  const churamPositions: number[] = [];
  const churamUvs: number[] = [];
  const churamIndices: number[] = [];
  let accLen = 0;

  for (let i = 0; i < CHURAM_SAMPLES.length; i++) {
    const cur = CHURAM_SAMPLES[i];
    const prev = CHURAM_SAMPLES[Math.max(0, i - 1)];
    const next = CHURAM_SAMPLES[Math.min(CHURAM_SAMPLES.length - 1, i + 1)];
    if (i > 0) accLen += Math.hypot(cur.x - prev.x, cur.z - prev.z);
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    const rx = -tz;
    const rz = tx;
    churamPositions.push(
      cur.x - rx * CHURAM_HALF_WIDTH,
      cur.y + 0.09,
      cur.z - rz * CHURAM_HALF_WIDTH,
      cur.x + rx * CHURAM_HALF_WIDTH,
      cur.y + 0.09,
      cur.z + rz * CHURAM_HALF_WIDTH
    );
    churamUvs.push(0, accLen / 16, 1, accLen / 16);
    if (i < CHURAM_SAMPLES.length - 1) {
      const b = i * 2;
      churamIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const churamGeo = track(new THREE.BufferGeometry());
  churamGeo.setAttribute('position', new THREE.Float32BufferAttribute(churamPositions, 3));
  churamGeo.setAttribute('uv', new THREE.Float32BufferAttribute(churamUvs, 2));
  churamGeo.setIndex(churamIndices);
  churamGeo.computeVertexNormals();
  const churamMesh = new THREE.Mesh(churamGeo, makeRoadMat(textures.roadMain, 1, 1));
  churamMesh.receiveShadow = true;
  group.add(churamMesh);

  // Instanced yellow/black Churam crash barrier blocks (huge draw-call reduction!)
  const ghatPostGeo = track(new THREE.BoxGeometry(0.45, 0.85, 1.3));
  const ghatPostMatY = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.65 }));
  const ghatPostMatB = track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.72 }));
  const yMatrices: THREE.Matrix4[] = [];
  const bMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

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
      dummy.position.set(
        cur.x + nx * side * (CHURAM_HALF_WIDTH + 0.55),
        cur.y + 0.45,
        cur.z + nz * side * (CHURAM_HALF_WIDTH + 0.55)
      );
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (i % 6 === 0) yMatrices.push(dummy.matrix.clone());
      else bMatrices.push(dummy.matrix.clone());
    }
  }
  const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[]) => {
    const inst = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
    return inst;
  };
  makeInst(ghatPostGeo, ghatPostMatY, yMatrices);
  makeInst(ghatPostGeo, ghatPostMatB, bMatrices);

  // Churam warning signboards
  const addChuramSign = (x: number, z: number, title: string, sub: string, rotY: number) => {
    const gy = groundHeightAt(x, z);
    const sg = new THREE.Group();
    sg.position.set(x, gy, z);
    sg.rotation.y = rotY;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 4.4, 8), poleMat);
    pole.position.y = 2.2;
    sg.add(pole);
    const sTex = track(createSignTexture(title, sub, '#eab308', '#111827', '#b91c1c'));
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 1.9, 0.18),
      track(new THREE.MeshStandardMaterial({ map: sTex }))
    );
    board.position.y = 4.4;
    sg.add(board);
    group.add(sg);
  };
  addChuramSign(-194, 174, 'SABARIMALA CHURAM', 'GHAT ROAD · HEAVY TRAFFIC', Math.PI * 0.35);
  addChuramSign(-278, 218, 'HAIRPIN BEND 1', 'ACCIDENT ZONE · SLOW DOWN', Math.PI * 0.7);
  addChuramSign(-216, 282, 'HAIRPIN BEND 2', 'CHURAM HILL CLIMB', -Math.PI * 0.3);

  // ---------- 3D. SABARIMALA PAMBA TOLL PLAZA (Animated lifting boom barrier!) ----------
  const tollGroup = new THREE.Group();
  tollGroup.position.set(TOLL_GATE_POS.x, 0, TOLL_GATE_POS.z);
  // Road runs EW along z=180, so toll gantry spans along Z across the road
  const tollRoofMat = track(new THREE.MeshStandardMaterial({ color: 0x0f4c81, roughness: 0.45 }));
  const tollWallMat = track(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 }));
  const tollRoof = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.2, 19.5), tollRoofMat);
  tollRoof.position.y = 6.2;
  tollGroup.add(tollRoof);
  const tollSignTex = track(
    createSignTexture('SABARIMALA TOLL PLAZA', 'AUTO FASTAG · FEE ₹50', '#facc15', '#111827', '#0f4c81')
  );
  const tollSignMat = track(new THREE.MeshStandardMaterial({ map: tollSignTex }));
  for (const sx of [-1, 1]) {
    const tSign = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.6, 15.5), tollSignMat);
    tSign.position.set(sx * 4.35, 6.2, 0);
    tollGroup.add(tSign);
  }
  // Outer booths (wide 12m center lane stays completely open for bus!)
  for (const sz of [-7.8, 7.8]) {
    const booth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.0, 2.2), tollWallMat);
    booth.position.set(0, 1.5, sz);
    tollGroup.add(booth);
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 6.2, 8), poleMat);
    pil.position.set(0, 3.1, sz);
    tollGroup.add(pil);
    colliders.push({
      id: `toll_booth_${sz}`,
      kind: 'building',
      x: TOLL_GATE_POS.x,
      z: TOLL_GATE_POS.z + sz,
      halfX: 1.6,
      halfZ: 1.1,
      height: 6,
    });
  }
  // Animated boom barrier arm pivoting smoothly upwards when player approaches
  const tollBarrierPivot = new THREE.Group();
  tollBarrierPivot.position.set(0, 1.2, -6.5);
  const armMat = track(
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d, emissiveIntensity: 0.3 })
  );
  const barrierArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 12.8), armMat);
  barrierArm.position.set(0, 0, 6.4);
  tollBarrierPivot.add(barrierArm);
  tollGroup.add(tollBarrierPivot);
  group.add(tollGroup);

  // ---------- 3E. CHURAM ROAD ACCIDENT SCENE (Outer shoulder of Hairpin 1) ----------
  const accY = groundHeightAt(CHURAM_ACCIDENT_POS.x, CHURAM_ACCIDENT_POS.z);
  const accGroup = new THREE.Group();
  accGroup.position.set(CHURAM_ACCIDENT_POS.x, accY, CHURAM_ACCIDENT_POS.z);
  // Tilted crashed goods lorry safely off road center
  const lorryMat = track(new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.6 }));
  const cargoMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 }));
  const lorryCab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.2, 2.4), lorryMat);
  lorryCab.position.set(-1.5, 1.1, 0);
  lorryCab.rotation.set(0.18, 0.55, -0.32);
  accGroup.add(lorryCab);
  const lorryBed = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.5, 4.6), cargoMat);
  lorryBed.position.set(-0.2, 1.3, 3.0);
  lorryBed.rotation.set(0.08, 0.45, -0.25);
  accGroup.add(lorryBed);
  // Damaged car beside lorry
  const crCar = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 1.25, 3.8),
    track(new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.5 }))
  );
  crCar.position.set(2.4, 0.65, -1.6);
  crCar.rotation.set(-0.08, -0.65, 0.14);
  accGroup.add(crCar);
  // Flashing ambulance responder on shoulder
  const ambBody = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 2.0, 4.6),
    track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }))
  );
  ambBody.position.set(3.2, 1.0, 3.8);
  ambBody.rotation.y = 0.25;
  accGroup.add(ambBody);
  const accidentBeaconRed = track(
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 3.0 })
  );
  const accidentBeaconBlue = track(
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 0.2 })
  );
  const bR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.35), accidentBeaconRed);
  bR.position.set(2.75, 2.15, 2.5);
  accGroup.add(bR);
  const bB = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.35), accidentBeaconBlue);
  bB.position.set(3.55, 2.15, 2.5);
  accGroup.add(bB);
  group.add(accGroup);

  // Instanced bright orange hazard cones flanking accident
  const coneGeo = track(new THREE.ConeGeometry(0.28, 0.72, 6));
  const coneMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.45 })
  );
  const coneMats: THREE.Matrix4[] = [];
  for (let c = 0; c < 8; c++) {
    dummy.position.set(
      CHURAM_ACCIDENT_POS.x + Math.cos(c * 0.78) * 5.2,
      accY + 0.36,
      CHURAM_ACCIDENT_POS.z + Math.sin(c * 0.78) * 5.8
    );
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    coneMats.push(dummy.matrix.clone());
  }
  makeInst(coneGeo, coneMat, coneMats);

  // Sabarimala Hilltop Terminal Apron (y = 24m)
  const sabApronGeo = track(new THREE.PlaneGeometry(63, 60));
  sabApronGeo.rotateX(-Math.PI / 2);
  const sabApronMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.concrete,
      roughness: 0.86,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const sabApron = new THREE.Mesh(sabApronGeo, sabApronMat);
  sabApron.position.set(-386.5, 24.06, 372);
  sabApron.receiveShadow = true;
  group.add(sabApron);

  // Sabarimala Temple Pavilion
  const sabGroup = new THREE.Group();
  sabGroup.position.set(-388, 24, 392);
  const sabGoldMat = track(new THREE.MeshStandardMaterial({ color: 0xd9a026, roughness: 0.32, metalness: 0.65 }));
  const sabWallMat = track(new THREE.MeshStandardMaterial({ color: 0xf4ead8, roughness: 0.76 }));
  const sabRoofMat = track(new THREE.MeshStandardMaterial({ map: textures.roofTile, color: 0xb0482a, roughness: 0.82 }));
  const sabWoodMat = track(new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.75 }));
  const pavilionBase = new THREE.Mesh(new THREE.BoxGeometry(22, 1.2, 14), sabWallMat);
  pavilionBase.position.y = 0.6;
  sabGroup.add(pavilionBase);
  const pavilionBody = new THREE.Mesh(new THREE.BoxGeometry(18, 4.8, 10), sabWoodMat);
  pavilionBody.position.y = 3.6;
  pavilionBody.castShadow = !isSoftwareGl;
  sabGroup.add(pavilionBody);
  const sabRoof1 = new THREE.Mesh(new THREE.ConeGeometry(14.5, 3.8, 4), sabRoofMat);
  sabRoof1.rotation.y = Math.PI / 4;
  sabRoof1.scale.set(1.12, 1, 0.85);
  sabRoof1.position.y = 7.6;
  sabGroup.add(sabRoof1);
  const sabRoof2 = new THREE.Mesh(new THREE.ConeGeometry(8.2, 2.8, 4), sabGoldMat);
  sabRoof2.rotation.y = Math.PI / 4;
  sabRoof2.position.y = 10.6;
  sabGroup.add(sabRoof2);
  const sabArchTex = track(
    createSignTexture('SABARIMALA SANNIDHANAM', 'SWAMI SHARANAM · CHURAM TOP', '#7c2d12', '#fef3c7', '#fbbf24')
  );
  const sabSign = new THREE.Mesh(
    new THREE.BoxGeometry(12, 2.0, 0.3),
    track(new THREE.MeshStandardMaterial({ map: sabArchTex }))
  );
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

  // ---------- 3F. HUGE COCHIN INTERNATIONAL AIRPORT (COK) ----------
  const airportApronGeo = track(new THREE.PlaneGeometry(232, 198));
  airportApronGeo.rotateX(-Math.PI / 2);
  const airportApronMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b424b,
      roughness: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const airportApron = new THREE.Mesh(airportApronGeo, airportApronMat);
  airportApron.position.set(396, 0.04, -220);
  airportApron.receiveShadow = true;
  group.add(airportApron);

  // Long 210m Main Runway (z = -282) + Parallel Taxiway (z = -246)
  const runwayGeo = track(new THREE.PlaneGeometry(210, 24));
  runwayGeo.rotateX(-Math.PI / 2);
  const runwayMat = track(new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.86 }));
  const runway = new THREE.Mesh(runwayGeo, runwayMat);
  runway.position.set(396, 0.06, -282);
  runway.receiveShadow = true;
  group.add(runway);
  const taxiGeo = track(new THREE.PlaneGeometry(188, 12));
  taxiGeo.rotateX(-Math.PI / 2);
  const taxiway = new THREE.Mesh(taxiGeo, runwayMat);
  taxiway.position.set(396, 0.055, -246);
  group.add(taxiway);

  // Instanced runway centerline dashes & threshold bars (1 draw call!)
  const rMarkMat = track(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const dashGeo = track(new THREE.PlaneGeometry(9, 0.7).rotateX(-Math.PI / 2));
  const dashMatrices: THREE.Matrix4[] = [];
  for (let mx = 304; mx <= 488; mx += 16) {
    dummy.position.set(mx, 0.075, -282);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    dashMatrices.push(dummy.matrix.clone());
  }
  for (let zOff = -9; zOff <= 9; zOff += 3.6) {
    for (const rx of [298, 494]) {
      dummy.position.set(rx, 0.075, -282 + zOff);
      dummy.scale.set(0.85, 1, 1.9);
      dummy.updateMatrix();
      dashMatrices.push(dummy.matrix.clone());
    }
  }
  makeInst(dashGeo, rMarkMat, dashMatrices);

  // Instanced runway glowing edge lights (1 draw call!)
  const rLightMat = track(
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfbbf24, emissiveIntensity: 1.8 })
  );
  const rLightGeo = track(new THREE.SphereGeometry(0.3, 6, 6));
  const rLightMats: THREE.Matrix4[] = [];
  for (let lx = 294; lx <= 498; lx += 18) {
    for (const s of [-12.5, 12.5]) {
      dummy.position.set(lx, 0.3, -282 + s);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rLightMats.push(dummy.matrix.clone());
    }
  }
  makeInst(rLightGeo, rLightMat, rLightMats);

  // Massive Kerala-style Terminal (84m wide, 5 stepped Mangalore roofs + 3 jet bridges!)
  const airTermGroup = new THREE.Group();
  airTermGroup.position.set(368, 0, -186);
  const atGlassMat = track(new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.14, metalness: 0.65 }));
  const atWallMat = track(new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.65 }));
  const atRoofMat = track(new THREE.MeshStandardMaterial({ map: textures.roofTile, color: 0x9c3d22, roughness: 0.78 }));
  const atBody = new THREE.Mesh(new THREE.BoxGeometry(84, 11.5, 22), atGlassMat);
  atBody.position.y = 5.75;
  airTermGroup.add(atBody);
  const atFascia = new THREE.Mesh(new THREE.BoxGeometry(88, 1.6, 25), atWallMat);
  atFascia.position.y = 11.8;
  airTermGroup.add(atFascia);
  for (const rx of [-30, -15, 0, 15, 30]) {
    const tRoof = new THREE.Mesh(new THREE.ConeGeometry(12.2, 5.4, 4), atRoofMat);
    tRoof.rotation.y = Math.PI / 4;
    tRoof.scale.set(1.05, 1, 1.0);
    tRoof.position.set(rx, 15.1, 0);
    airTermGroup.add(tRoof);
  }
  // 3 Jet bridges connecting terminal to parked jets
  for (const jx of [-24, 0, 24]) {
    const jb = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.0, 18), atWallMat);
    jb.position.set(jx, 4.2, -19.5);
    airTermGroup.add(jb);
  }
  const atSignTex = track(
    createSignTexture('COCHIN INTL AIRPORT', 'COK · INTERNATIONAL TERMINAL', '#0f4c81', '#ffffff', '#facc15')
  );
  const atSign = new THREE.Mesh(
    new THREE.BoxGeometry(24, 2.6, 0.38),
    track(new THREE.MeshStandardMaterial({ map: atSignTex }))
  );
  atSign.position.set(0, 12.6, 12.8);
  airTermGroup.add(atSign);
  group.add(airTermGroup);
  colliders.push({
    id: 'cochin_airport_terminal',
    kind: 'building',
    x: 368,
    z: -186,
    halfX: 43,
    halfZ: 12,
    height: 18,
    label: 'Cochin Intl Airport Terminal',
  });

  // Cargo Hangar
  const hangar = new THREE.Mesh(new THREE.BoxGeometry(32, 13, 24), atWallMat);
  hangar.position.set(468, 6.5, -180);
  group.add(hangar);
  const hRoof = new THREE.Mesh(
    new THREE.CylinderGeometry(12.5, 12.5, 32.6, 10, 1, false, 0, Math.PI),
    atRoofMat
  );
  hRoof.rotation.z = Math.PI / 2;
  hRoof.position.set(468, 13, -180);
  group.add(hRoof);
  colliders.push({ id: 'airport_hangar', kind: 'building', x: 468, z: -180, halfX: 16.5, halfZ: 12.5, height: 18 });

  // Tall ATC Control Tower
  const atcGroup = new THREE.Group();
  atcGroup.position.set(445, 0, -222);
  const atcShaft = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 4.2, 30, 10), atWallMat);
  atcShaft.position.y = 15;
  atcGroup.add(atcShaft);
  const atcCab = new THREE.Mesh(new THREE.CylinderGeometry(6.6, 4.4, 5.0, 10), atGlassMat);
  atcCab.position.y = 32;
  atcGroup.add(atcCab);
  const atcCap = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.8, 10), atRoofMat);
  atcCap.position.y = 35.8;
  atcGroup.add(atcCap);
  group.add(atcGroup);
  colliders.push({ id: 'atc_tower', kind: 'building', x: 445, z: -222, halfX: 5, halfZ: 5, height: 36 });

  // Reusable Airplane Builder (used for 3 parked jets + 1 live flying airliner!)
  const pWhite = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.3 }));
  const buildAirliner = (accentHex: number): THREE.Group => {
    const pg = new THREE.Group();
    const pAccent = track(new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.3, metalness: 0.4 }));
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 26, 10), pWhite);
    fuselage.rotation.z = Math.PI / 2;
    pg.add(fuselage);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.9, 10, 8), pWhite);
    nose.scale.set(1.6, 1, 1);
    nose.position.x = 13;
    pg.add(nose);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.35, 28), pWhite);
    wings.position.set(1.5, -0.4, 0);
    pg.add(wings);
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(5.0, 5.4, 0.35), pAccent);
    tailFin.position.set(-11.2, 3.0, 0);
    pg.add(tailFin);
    const hTail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 10), pAccent);
    hTail.position.set(-11.5, 0.4, 0);
    pg.add(hTail);
    for (const ez of [-5.2, 5.2]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 3.2, 8), pAccent);
      eng.rotation.z = Math.PI / 2;
      eng.position.set(2.4, -1.1, ez);
      pg.add(eng);
    }
    return pg;
  };
  const jet1 = buildAirliner(0x0ea5e9);
  jet1.position.set(342, 3.2, -222);
  jet1.rotation.y = Math.PI * 0.5;
  group.add(jet1);
  const jet2 = buildAirliner(0xea580c);
  jet2.position.set(368, 3.2, -222);
  jet2.rotation.y = Math.PI * 0.5;
  group.add(jet2);
  const jet3 = buildAirliner(0x16a34a);
  jet3.position.set(394, 3.2, -222);
  jet3.rotation.y = Math.PI * 0.5;
  group.add(jet3);
  const flyingPlane = buildAirliner(0xdc2626);
  flyingPlane.position.set(380, 58, -280);
  group.add(flyingPlane);

  // ---------- 3G. JAMA MASJID (MOSQUE) & ST. THOMAS CHURCH ----------
  // Jama Masjid at (62, -96)
  const mosqueGroup = new THREE.Group();
  mosqueGroup.position.set(62, 0, -96);
  const mqWhite = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 }));
  const mqGreen = track(new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.42, metalness: 0.2 }));
  const mqGold = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28, metalness: 0.7 }));
  const mqBase = new THREE.Mesh(new THREE.BoxGeometry(20, 7.5, 16), mqWhite);
  mqBase.position.y = 3.75;
  mosqueGroup.add(mqBase);
  const mqTrim = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.8, 16.6), mqGreen);
  mqTrim.position.y = 7.7;
  mosqueGroup.add(mqTrim);
  const mqDome = new THREE.Mesh(new THREE.SphereGeometry(5.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mqGreen);
  mqDome.position.y = 7.8;
  mosqueGroup.add(mqDome);
  const mqFinial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 2.8, 6), mqGold);
  mqFinial.position.y = 14.5;
  mosqueGroup.add(mqFinial);
  const mqCrescent = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.16, 6, 12, Math.PI * 1.4), mqGold);
  mqCrescent.position.y = 16.2;
  mqCrescent.rotation.z = Math.PI * 0.75;
  mosqueGroup.add(mqCrescent);
  // Twin minarets
  for (const mx of [-10.2, 10.2]) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 18.5, 10), mqWhite);
    shaft.position.set(mx, 9.25, 7.2);
    mosqueGroup.add(shaft);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.35, 10, 8), mqGreen);
    cap.position.set(mx, 19.0, 7.2);
    mosqueGroup.add(cap);
  }
  const mqSignTex = track(createSignTexture('JAMA MASJID', 'KOCHI GRAND MOSQUE', '#065f46', '#ffffff', '#facc15'));
  const mqSign = new THREE.Mesh(
    new THREE.BoxGeometry(9.5, 1.4, 0.24),
    track(new THREE.MeshStandardMaterial({ map: mqSignTex }))
  );
  mqSign.position.set(0, 6.2, 8.2);
  mosqueGroup.add(mqSign);
  group.add(mosqueGroup);
  colliders.push({
    id: 'jama_masjid',
    kind: 'building',
    x: 62,
    z: -96,
    halfX: 11,
    halfZ: 9,
    height: 19,
    label: 'Jama Masjid',
  });

  // St. Thomas Church at (-62, 118)
  const churchGroup = new THREE.Group();
  churchGroup.position.set(-62, 0, 118);
  const chWhite = mqWhite;
  const chRoof = track(new THREE.MeshStandardMaterial({ map: textures.roofTile, color: 0xb93822, roughness: 0.78 }));
  const chNave = new THREE.Mesh(new THREE.BoxGeometry(16, 8.2, 22), chWhite);
  chNave.position.y = 4.1;
  churchGroup.add(chNave);
  const chPitched = new THREE.Mesh(new THREE.ConeGeometry(13.5, 4.5, 4), chRoof);
  chPitched.rotation.y = Math.PI / 4;
  chPitched.scale.set(0.88, 1, 1.25);
  chPitched.position.y = 10.4;
  churchGroup.add(chPitched);
  // Central steeple with gold cross
  const chTower = new THREE.Mesh(new THREE.BoxGeometry(4.8, 17, 4.8), chWhite);
  chTower.position.set(0, 8.5, 10.8);
  churchGroup.add(chTower);
  const chSpire = new THREE.Mesh(new THREE.ConeGeometry(3.5, 6.5, 4), chRoof);
  chSpire.rotation.y = Math.PI / 4;
  chSpire.position.set(0, 20.2, 10.8);
  churchGroup.add(chSpire);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.0, 0.28), mqGold);
  crossV.position.set(0, 24.8, 10.8);
  churchGroup.add(crossV);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.28, 0.28), mqGold);
  crossH.position.set(0, 25.3, 10.8);
  churchGroup.add(crossH);
  const chSignTex = track(
    createSignTexture('ST. THOMAS CHURCH', 'SYRO-MALABAR PARISH · KOCHI', '#1e3a8a', '#ffffff', '#facc15')
  );
  const chSign = new THREE.Mesh(
    new THREE.BoxGeometry(9.8, 1.4, 0.24),
    track(new THREE.MeshStandardMaterial({ map: chSignTex }))
  );
  chSign.position.set(0, 6.2, 13.4);
  churchGroup.add(chSign);
  group.add(churchGroup);
  colliders.push({
    id: 'st_thomas_church',
    kind: 'building',
    x: -62,
    z: 118,
    halfX: 9,
    halfZ: 12,
    height: 22,
    label: 'St. Thomas Church',
  });

  // ---------- 3H. KALOOR INTERNATIONAL STADIUM WITH LIVE PUBLIC CONCERT ----------
  const stadX = 196;
  const stadZ = 262;
  const stadGroup = new THREE.Group();
  stadGroup.position.set(stadX, 0, stadZ);
  // Green pitch turf
  const pitch = new THREE.Mesh(
    new THREE.CircleGeometry(36, 28).rotateX(-Math.PI / 2),
    track(new THREE.MeshStandardMaterial({ color: 0x2d7a36, roughness: 0.9 }))
  );
  pitch.position.y = 0.08;
  stadGroup.add(pitch);
  // Outer circular seating bowl wall (with open south-west entrance gap vibe)
  const bowlMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, side: THREE.DoubleSide }));
  const bowlOuter = new THREE.Mesh(new THREE.CylinderGeometry(49, 44, 14, 24, 1, true), bowlMat);
  bowlOuter.position.y = 7.0;
  stadGroup.add(bowlOuter);
  const bowlRim = new THREE.Mesh(
    new THREE.TorusGeometry(48.5, 1.8, 8, 28),
    track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 }))
  );
  bowlRim.rotation.x = Math.PI / 2;
  bowlRim.position.y = 14.0;
  stadGroup.add(bowlRim);
  // 4 Floodlight masts
  const floodMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8dc, emissiveIntensity: 2.0 })
  );
  for (const a of [0.65, 2.5, 3.8, 5.65]) {
    const fx = Math.cos(a) * 48;
    const fz = Math.sin(a) * 48;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 30, 8), poleMat);
    mast.position.set(fx, 15, fz);
    stadGroup.add(mast);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.8, 0.8), floodMat);
    panel.position.set(fx, 30, fz);
    panel.lookAt(stadX, 0, stadZ);
    stadGroup.add(panel);
  }
  // Center Concert Stage + LED Screen + Glowing Trusses
  const stageDeck = new THREE.Mesh(
    new THREE.BoxGeometry(20, 2.2, 12),
    track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 }))
  );
  stageDeck.position.set(0, 1.1, -14);
  stadGroup.add(stageDeck);
  const ledTex = track(
    createSignTexture('KERALA LIVE FEST 2026', 'PUBLIC CONCERT · KALOOR STADIUM', '#be123c', '#fef08a', '#38bdf8')
  );
  const ledScreen = new THREE.Mesh(
    new THREE.BoxGeometry(19, 8.2, 0.6),
    track(
      new THREE.MeshStandardMaterial({
        map: ledTex,
        emissive: 0xc026d3,
        emissiveMap: ledTex,
        emissiveIntensity: 1.35,
        roughness: 0.25,
      })
    )
  );
  ledScreen.position.set(0, 6.4, -19.2);
  stadGroup.add(ledScreen);
  // Sweeping additive volumetric concert spotlight beams
  const beamGeo = track(new THREE.ConeGeometry(6.6, 30, 14, 1, true));
  beamGeo.translate(0, -15, 0);
  const beamColors = [0xec4899, 0x38bdf8, 0xfacc15];
  for (let b = 0; b < 3; b++) {
    const beamMat = track(
      new THREE.MeshBasicMaterial({
        color: beamColors[b],
        alphaMap: textures.volumetricCone,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    concertBeamMats.push(beamMat);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set((b - 1) * 7.5, 11.5, -15);
    stadGroup.add(beam);
    concertSpotlights.push(beam);
  }
  group.add(stadGroup);

  // Outer stadium wall collider ring approximation (keeps bus outside bowl, road beside entrance open)
  colliders.push({
    id: 'kaloor_stadium',
    kind: 'building',
    x: stadX,
    z: stadZ,
    halfX: 38,
    halfZ: 38,
    radius: 44,
    height: 15,
    label: 'Kaloor International Stadium',
  });

  // Instanced cheering public concert crowd (200 animated silhouettes in 1 draw call!)
  const crowdGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 1.55, 6));
  crowdGeo.translate(0, 0.78, 0);
  const crowdMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
  const concertCrowdData: AnimatedCrowdAgent[] = [];
  for (let i = 0; i < 200; i++) {
    const angle = (i / 200) * Math.PI * 2 + (i % 5) * 0.14;
    const rad = 6 + (i % 10) * 2.4;
    concertCrowdData.push({
      baseX: stadX + Math.cos(angle) * rad * 0.9,
      baseY: 0.1,
      baseZ: stadZ + 4 + Math.sin(angle) * rad * 0.72,
      phase: i * 0.73,
      speed: 5.5 + (i % 4) * 1.1,
      radius: 0.22,
    });
  }
  const concertCrowdInst = new THREE.InstancedMesh(crowdGeo, crowdMat, concertCrowdData.length);
  const cColor = new THREE.Color();
  const shirtHues = [0xef4444, 0x3b82f6, 0xfacc15, 0xec4899, 0x10b981, 0xf97316, 0xa855f7];
  concertCrowdData.forEach((ag, i) => {
    dummy.position.set(ag.baseX, ag.baseY, ag.baseZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    concertCrowdInst.setMatrixAt(i, dummy.matrix);
    cColor.setHex(shirtHues[i % shirtHues.length]);
    concertCrowdInst.setColorAt(i, cColor);
  });
  concertCrowdInst.instanceMatrix.needsUpdate = true;
  if (concertCrowdInst.instanceColor) concertCrowdInst.instanceColor.needsUpdate = true;
  concertCrowdInst.computeBoundingSphere();
  group.add(concertCrowdInst);

  // ---------- 3I. KOCHI BUS TERMINAL APRON, SIDEWALKS, JUNCTION & ROUNDABOUT ----------
  const termGeo = track(new THREE.PlaneGeometry(54, 34));
  termGeo.rotateX(-Math.PI / 2);
  const termMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.concrete,
      normalMap: textures.wallNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const termApron = new THREE.Mesh(termGeo, termMat);
  termApron.position.set(-37, 0.04, 50);
  termApron.receiveShadow = true;
  group.add(termApron);

  const swMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.sidewalk,
      normalMap: textures.sidewalkNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.84,
    })
  );
  for (const side of [-1, 1]) {
    for (const segZ of [-44, 44]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 70), swMat);
      sw.position.set(side * 9.8, 0.08, segZ);
      sw.receiveShadow = true;
      group.add(sw);
    }
  }

  const jBox = new THREE.Mesh(
    track(new THREE.PlaneGeometry(16.8, 12.8)),
    track(new THREE.MeshStandardMaterial({ color: 0x33383e, roughness: 0.86 }))
  );
  jBox.rotation.x = -Math.PI / 2;
  jBox.position.set(0, 0.068, 0);
  jBox.receiveShadow = true;
  group.add(jBox);

  const zebraMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.zebra,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const zN = new THREE.Mesh(track(new THREE.PlaneGeometry(14.5, 2.8)), zebraMat);
  zN.rotation.x = -Math.PI / 2;
  zN.position.set(0, 0.075, -8.2);
  group.add(zN);
  const zS = zN.clone();
  zS.position.z = 8.2;
  group.add(zS);
  const zW = new THREE.Mesh(track(new THREE.PlaneGeometry(11.2, 2.6)), zebraMat);
  zW.rotation.x = -Math.PI / 2;
  zW.rotation.z = Math.PI / 2;
  zW.position.set(-9.6, 0.075, 0);
  group.add(zW);
  const zE = zW.clone();
  zE.position.x = 9.6;
  group.add(zE);

  // Thrissur Roundabout
  const islandGroup = new THREE.Group();
  islandGroup.position.set(RING_COORD, 0, 0);
  const curb = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.6, 0.45, 20),
    new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.8 })
  );
  curb.position.y = 0.22;
  islandGroup.add(curb);
  const grassDisk = new THREE.Mesh(
    new THREE.CylinderGeometry(6.6, 6.6, 0.5, 20),
    new THREE.MeshStandardMaterial({ color: 0x3b7a2c, roughness: 0.9 })
  );
  grassDisk.position.y = 0.26;
  islandGroup.add(grassDisk);
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.8, 3.8, 10),
    new THREE.MeshStandardMaterial({ color: 0xd9a036, roughness: 0.35, metalness: 0.72 })
  );
  pedestal.position.y = 2.1;
  islandGroup.add(pedestal);
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xf59e0b, emissiveIntensity: 0.5 })
  );
  orb.position.y = 4.55;
  islandGroup.add(orb);
  group.add(islandGroup);
  colliders.push({
    id: 'roundabout',
    kind: 'building',
    x: RING_COORD,
    z: 0,
    halfX: 5.5,
    halfZ: 5.5,
    radius: 7.1,
    height: 5,
  });

  // ---------- 4. TRAFFIC LIGHTS ----------
  for (const tl of TRAFFIC_LIGHTS) {
    const tGroup = new THREE.Group();
    tGroup.position.set(tl.posX, 0, tl.posZ);
    tGroup.rotation.y = tl.facingAngle;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.4, 8), poleMat);
    post.position.y = 2.7;
    tGroup.add(post);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 2.2), poleMat);
    arm.position.set(0, 5.2, 0.9);
    tGroup.add(arm);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.48, 0.42), poleMat);
    housing.position.set(0, 4.45, 1.6);
    tGroup.add(housing);
    const redMat = track(new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 0 }));
    const amberMat = track(new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0 }));
    const greenMat = track(new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x22c55e, emissiveIntensity: 0 }));
    const lensGeo = track(new THREE.CircleGeometry(0.17, 10));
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
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.2, 6), poleMat);
    post.position.y = 1.6;
    sg.add(post);
    const tex = track(createSignTexture(title, sub, bg, fg, '#ffffff'));
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.78, 0.08),
      track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }))
    );
    board.position.y = 3.1;
    sg.add(board);
    group.add(sg);
  };
  addSign(-9.5, 36, 0, 'KEEP LEFT', 'INDIAN LHT ROAD', '#1d4ed8', '#ffffff');
  addSign(-9.5, 22, 0, 'SPEED 50', 'TOWN LIMIT', '#b91c1c', '#ffffff');
  addSign(9.5, -24, Math.PI, 'KEEP LEFT', 'KOCHI JUNCTION', '#1d4ed8', '#ffffff');
  addSign(-32, -7.8, Math.PI / 2, '← MUNNAR', 'HILL STATION', '#166534', '#ffffff');
  addSign(32, -7.8, -Math.PI / 2, 'ALAPPUZHA →', 'BACKWATERS', '#166534', '#ffffff');
  addSign(-10.5, -48, 0, 'SCHOOL ZONE', 'CHILDREN PLAYING · SLOW', '#eab308', '#111827');
  addSign(9.5, 298, Math.PI, 'MUD TRAIL →', 'KALOOR STADIUM CONCERT', '#92400e', '#fef3c7');
  addSign(-190, 118, Math.PI / 2, '← DIRT TRAIL', 'PERIYAR TUNNEL', '#92400e', '#fef3c7');

  // Overhead gantry arch at z = -42
  const gantry = new THREE.Group();
  gantry.position.set(0, 0, -42);
  const gPoleL = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 7.2, 8), poleMat);
  gPoleL.position.set(-8.8, 3.6, 0);
  gantry.add(gPoleL);
  const gPoleR = gPoleL.clone();
  gPoleR.position.x = 8.8;
  gantry.add(gPoleR);
  const gTex = track(
    createSignTexture(
      'NH 66  KOCHI · AIRPORT · SABARIMALA',
      'LEFT-HAND TRAFFIC — STAY IN LEFT LANE',
      '#14532d',
      '#f8fafc',
      '#f59e0b'
    )
  );
  const gBoard = new THREE.Mesh(
    new THREE.BoxGeometry(16.8, 1.8, 0.3),
    track(new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.4 }))
  );
  gBoard.position.set(0, 6.4, 0);
  gantry.add(gBoard);
  group.add(gantry);

  // ---------- 6. INSTANCED STREETLIGHTS, VOLUMETRIC CONES & SOLAR ROAD CAT-EYES ----------
  const lampBulbMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffc864,
      emissiveIntensity: 0.08,
      roughness: 0.15,
    })
  );
  streetLampBulbs.push(lampBulbMat);

  const lampConeMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffdca0,
      alphaMap: textures.volumetricCone,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  volumetricLampMats.push(lampConeMat);

  const lampPoolMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.lightPool,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  volumetricLampMats.push(lampPoolMat);

  interface LampSpot { x: number; z: number; y: number; rotY: number; }
  const lampSpots: LampSpot[] = [];

  // NH 66 main highway lamps (extended north & south)
  for (let z = -220; z <= 340; z += 40) {
    if (Math.abs(z) < 18) continue;
    lampSpots.push({ x: -9.1, z, y: groundHeightAt(-9.1, z), rotY: 0 });
    lampSpots.push({ x: 9.1, z, y: groundHeightAt(9.1, z), rotY: Math.PI });
  }
  // East-West Kochi avenue lamps
  for (let x = -160; x <= 280; x += 44) {
    if (Math.abs(x) < 18 || Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 12) continue;
    lampSpots.push({ x, z: -7.6, y: groundHeightAt(x, -7.6), rotY: -Math.PI / 2 });
    lampSpots.push({ x, z: 7.6, y: groundHeightAt(x, 7.6), rotY: Math.PI / 2 });
  }
  // Airport Expressway north ring lamps
  for (let x = -140; x <= 290; x += 50) {
    if (Math.abs(x) < 16 || Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 12) continue;
    if (x > 210 && x < 254) continue; // skip inside Kuthiran tunnel
    lampSpots.push({ x, z: -187.4, y: groundHeightAt(x, -187.4), rotY: -Math.PI / 2 });
  }
  // Sabarimala Pamba approach lamps
  for (let x = -160; x <= -20; x += 46) {
    lampSpots.push({ x, z: 172.6, y: groundHeightAt(x, 172.6), rotY: -Math.PI / 2 });
  }

  const lampPoleGeo = track(new THREE.CylinderGeometry(0.08, 0.13, 6.6, 6));
  const lampArmGeo = track(new THREE.BoxGeometry(1.6, 0.08, 0.11));
  const lampHeadGeo = track(new THREE.BoxGeometry(0.62, 0.14, 0.3));
  const lampConeGeo = track(new THREE.ConeGeometry(4.2, 6.4, 10, 1, true));
  lampConeGeo.translate(0, -3.2, 0);
  const lampPoolGeo = track(new THREE.PlaneGeometry(9.6, 9.6));
  lampPoolGeo.rotateX(-Math.PI / 2);

  const lPoleInst = new THREE.InstancedMesh(lampPoleGeo, poleMat, lampSpots.length);
  const lArmInst = new THREE.InstancedMesh(lampArmGeo, poleMat, lampSpots.length);
  const lHeadInst = new THREE.InstancedMesh(lampHeadGeo, lampBulbMat, lampSpots.length);
  const lConeInst = new THREE.InstancedMesh(lampConeGeo, lampConeMat, lampSpots.length);
  const lPoolInst = new THREE.InstancedMesh(lampPoolGeo, lampPoolMat, lampSpots.length);
  const lDummy = new THREE.Object3D();

  lampSpots.forEach((sp, i) => {
    const dirX = Math.cos(sp.rotY);
    const dirZ = -Math.sin(sp.rotY);

    lDummy.position.set(sp.x, sp.y + 3.3, sp.z);
    lDummy.rotation.set(0, sp.rotY, 0);
    lDummy.scale.set(1, 1, 1);
    lDummy.updateMatrix();
    lPoleInst.setMatrixAt(i, lDummy.matrix);

    lDummy.position.set(sp.x + dirX * 0.72, sp.y + 6.5, sp.z + dirZ * 0.72);
    lDummy.updateMatrix();
    lArmInst.setMatrixAt(i, lDummy.matrix);

    const hx = sp.x + dirX * 1.38;
    const hz = sp.z + dirZ * 1.38;
    lDummy.position.set(hx, sp.y + 6.42, hz);
    lDummy.updateMatrix();
    lHeadInst.setMatrixAt(i, lDummy.matrix);

    lDummy.position.set(hx, sp.y + 6.38, hz);
    lDummy.rotation.set(0, 0, 0);
    lDummy.updateMatrix();
    lConeInst.setMatrixAt(i, lDummy.matrix);

    lDummy.position.set(hx + dirX * 0.6, sp.y + 0.09, hz + dirZ * 0.6);
    lDummy.updateMatrix();
    lPoolInst.setMatrixAt(i, lDummy.matrix);
  });
  [lPoleInst, lArmInst, lHeadInst, lConeInst, lPoolInst].forEach((im) => {
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  });

  // Instanced emissive solar road cat-eyes along NH 66 median & shoulders (blooms beautifully at night!)
  const catEyeAmberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.2,
      roughness: 0.2,
      metalness: 0.4,
    })
  );
  const catEyeWhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0xbae6fd,
      emissiveIntensity: 0.16,
      roughness: 0.2,
      metalness: 0.4,
    })
  );
  catEyeMats.push(catEyeAmberMat, catEyeWhiteMat);
  const catEyeGeo = track(new THREE.BoxGeometry(0.18, 0.055, 0.22));
  const amberMatrices: THREE.Matrix4[] = [];
  const whiteMatrices: THREE.Matrix4[] = [];
  for (let z = -225; z <= 355; z += 12) {
    if (Math.abs(z) < 12) continue;
    lDummy.rotation.set(0, 0, 0);
    lDummy.scale.set(1, 1, 1);
    lDummy.position.set(0, 0.08, z);
    lDummy.updateMatrix();
    amberMatrices.push(lDummy.matrix.clone());
    for (const sx of [-7.85, 7.85]) {
      lDummy.position.set(sx, 0.08, z);
      lDummy.updateMatrix();
      whiteMatrices.push(lDummy.matrix.clone());
    }
  }
  makeInst(catEyeGeo, catEyeAmberMat, amberMatrices);
  makeInst(catEyeGeo, catEyeWhiteMat, whiteMatrices);

  // ---------- 7. BUS TERMINAL SHELTER & BUS STOPS ----------
  const buildBusStopShelter = (stop: (typeof BUS_STOPS)[number]) => {
    const sg = new THREE.Group();
    const gy = groundHeightAt(stop.x, stop.z);
    sg.position.set(stop.x, gy, stop.z);
    sg.rotation.y = stop.rotY;
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.4, metalness: 0.65 });
    const roofMat = new THREE.MeshStandardMaterial({
      map: textures.roofTile,
      normalMap: textures.roofTileNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.75,
    });
    const benchMat = new THREE.MeshStandardMaterial({
      map: textures.wood,
      normalMap: textures.woodNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.8,
    });
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 2.5, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xe5e0d5, roughness: 0.85 })
    );
    back.position.set(0, 1.25, -1.2);
    sg.add(back);
    for (const px of [-2.6, 2.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.9, 6), metalMat);
      post.position.set(px, 1.45, 0.85);
      sg.add(post);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.18, 3.0), roofMat);
    roof.position.set(0, 2.86, -0.15);
    roof.rotation.x = 0.14;
    sg.add(roof);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 0.58), benchMat);
    bench.position.set(0, 0.5, -0.7);
    sg.add(bench);
    const sTex = track(createSignTexture(stop.name.toUpperCase(), `BUS STOP · ${stop.code}`, '#1e3a8a', '#ffffff', '#f59e0b'));
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.72, 0.1),
      track(new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.4 }))
    );
    board.position.set(0, 2.38, 0.92);
    sg.add(board);
    group.add(sg);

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

  // Kochi Terminal Canopy
  const termRoof = new THREE.Mesh(
    new THREE.BoxGeometry(28, 0.45, 11),
    new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.5, metalness: 0.3 })
  );
  termRoof.position.set(-40, 5.4, 52);
  group.add(termRoof);
  for (const px of [-52, -40, -28]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 5.4, 8), poleMat);
    col.position.set(px, 2.7, 52);
    group.add(col);
    colliders.push({ id: `term_col_${px}`, kind: 'pole', x: px, z: 52, halfX: 0.5, halfZ: 0.5, radius: 0.5, height: 5.4 });
  }
  const termSignTex = track(createSignTexture('KOCHI BUS TERMINAL', 'KSRTC & PRIVATE BAYS', '#0f172a', '#f5b700', '#c82026'));
  const termSign = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, 1.4, 0.25),
    track(new THREE.MeshStandardMaterial({ map: termSignTex }))
  );
  termSign.position.set(-40, 6.2, 46.5);
  group.add(termSign);

  // ---------- 8. DRIVE-IN PETROL STATIONS (Wide open bays — BUS DRIVES RIGHT INSIDE!) ----------
  const addDriveInPetrolStation = (
    id: string,
    cx: number,
    cz: number,
    label: string,
    sub: string
  ) => {
    const apron = new THREE.Mesh(
      track(new THREE.PlaneGeometry(24, 24).rotateX(-Math.PI / 2)),
      termMat
    );
    apron.position.set(cx, 0.055, cz);
    apron.receiveShadow = true;
    group.add(apron);

    const canopy = new THREE.Group();
    canopy.position.set(cx, 0, cz);
    const fRoof = new THREE.Mesh(
      new THREE.BoxGeometry(13.5, 0.65, 19),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
    );
    fRoof.position.y = 5.8; // High clearance for tall Kerala tourist buses!
    canopy.add(fRoof);
    const fBand = new THREE.Mesh(
      new THREE.BoxGeometry(13.8, 0.85, 19.3),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35 })
    );
    fBand.position.y = 6.0;
    canopy.add(fBand);
    const signTex = track(createSignTexture(label, sub, '#d97706', '#ffffff', '#111827'));
    const fSign = new THREE.Mesh(
      new THREE.BoxGeometry(11, 1.15, 0.25),
      track(new THREE.MeshStandardMaterial({ map: signTex }))
    );
    fSign.position.set(0, 6.0, -9.8);
    canopy.add(fSign);
    const fSign2 = fSign.clone();
    fSign2.position.z = 9.8;
    canopy.add(fSign2);

    // Corner columns ONLY — center lane is 10m wide and 100% unobstructed!
    const colMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 });
    for (const fx of [-5.8, 5.8]) {
      for (const fz of [-8.2, 8.2]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 5.8, 8), colMat);
        col.position.set(fx, 2.9, fz);
        canopy.add(col);
        colliders.push({
          id: `${id}_col_${fx}_${fz}`,
          kind: 'pole',
          x: cx + fx,
          z: cz + fz,
          halfX: 0.35,
          halfZ: 0.35,
          radius: 0.35,
          height: 5.8,
        });
      }
    }
    // Side pump dispensers tucked beside outer columns (out of bus lane!)
    const pumpMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.4, metalness: 0.3 });
    for (const fz of [-3.2, 3.2]) {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 0.55), pumpMat);
      pump.position.set(5.4, 0.92, fz);
      canopy.add(pump);
    }
    group.add(canopy);
  };

  addDriveInPetrolStation('kochi_fuel', 22, 34, 'BHARAT FUELS', 'DRIVE-IN BUS DIESEL');
  addDriveInPetrolStation('pamba_fuel', -124, 194, 'PAMBA HIGHWAY FUELS', 'CHURAM ENTRY · DRIVE-IN');

  // ---------- 9. 7 FULLY ENTERABLE SHOPS ----------
  const buildEnterableShop = (shop: ShopDefinition) => {
    const sg = new THREE.Group();
    const gy = groundHeightAt(shop.x, shop.z);
    sg.position.set(shop.x, gy, shop.z);
    sg.rotation.y = shop.rotY;
    const w = shop.width;
    const d = shop.depth;
    const h = shop.height;
    const t = 0.28;
    const doorW = 2.6;
    const doorH = 2.6;
    const wallMat = new THREE.MeshStandardMaterial({ color: shop.wallColor, roughness: 0.85 });
    const accentMat = new THREE.MeshStandardMaterial({ color: shop.accentColor, roughness: 0.55 });
    const floorMat = new THREE.MeshStandardMaterial({ map: textures.shopFloor, roughness: 0.72 });
    const roofMat = new THREE.MeshStandardMaterial({ map: textures.roofTile, roughness: 0.78 });
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.78 });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), floorMat);
    floor.position.y = 0.07;
    floor.receiveShadow = true;
    sg.add(floor);
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), wallMat);
    backWall.position.set(0, h / 2, -d / 2 + t / 2);
    sg.add(backWall);
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(t, h, d), wallMat);
    sideL.position.set(-w / 2 + t / 2, h / 2, 0);
    sg.add(sideL);
    const sideR = new THREE.Mesh(new THREE.BoxGeometry(t, h, d), wallMat);
    sideR.position.set(w / 2 - t / 2, h / 2, 0);
    sg.add(sideR);
    const sideSegW = (w - doorW) / 2;
    const fWallL = new THREE.Mesh(new THREE.BoxGeometry(sideSegW, h, t), wallMat);
    fWallL.position.set(-doorW / 2 - sideSegW / 2, h / 2, d / 2 - t / 2);
    sg.add(fWallL);
    const fWallR = new THREE.Mesh(new THREE.BoxGeometry(sideSegW, h, t), wallMat);
    fWallR.position.set(doorW / 2 + sideSegW / 2, h / 2, d / 2 - t / 2);
    sg.add(fWallR);
    const fHeader = new THREE.Mesh(new THREE.BoxGeometry(doorW, h - doorH, t), wallMat);
    fHeader.position.set(0, doorH + (h - doorH) / 2, d / 2 - t / 2);
    sg.add(fHeader);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1.1, 0.34, d + 1.4), roofMat);
    roof.position.set(0, h + 0.15, 0.2);
    sg.add(roof);
    const signTex = track(createSignTexture(shop.name.toUpperCase(), shop.malayalamSubtitle, shop.accentColor, '#ffffff', '#f5b700'));
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.82, 1.0, 0.18),
      track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4 }))
    );
    sign.position.set(0, h - 0.35, d / 2 + 0.25);
    sg.add(sign);
    const lamp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.1, 10),
      new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffdd94, emissiveIntensity: 0.9 })
    );
    lamp.position.set(0, h - 0.12, 0);
    sg.add(lamp);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 1.05, 0.88), woodMat);
    counter.position.set(0, 0.56, -d / 2 + 2.2);
    sg.add(counter);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 2.2, 0.55), accentMat);
    shelf.position.set(0, 1.25, -d / 2 + 0.65);
    sg.add(shelf);
    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.2, roughness: 0.2 })
    );
    beacon.position.set(0, 1.55, d / 2 + 1.2);
    sg.add(beacon);
    shopBeaconMeshes.push(beacon);
    group.add(sg);

    const cos = Math.cos(shop.rotY);
    const sin = Math.sin(shop.rotY);
    const addLocalCollider = (idSuffix: string, lx: number, lz: number, hx: number, hz: number) => {
      colliders.push({
        id: `shop_${shop.id}_${idSuffix}`,
        kind: 'building',
        x: shop.x + lx * cos + lz * sin,
        z: shop.z - lx * sin + lz * cos,
        halfX: hx,
        halfZ: hz,
        rotY: -shop.rotY,
        height: h,
        label: shop.name,
      });
    };
    addLocalCollider('back', 0, -d / 2 + t / 2, w / 2, t / 2 + 0.15);
    addLocalCollider('left', -w / 2 + t / 2, 0, t / 2 + 0.15, d / 2);
    addLocalCollider('right', w / 2 - t / 2, 0, t / 2 + 0.15, d / 2);
    addLocalCollider('fl', -doorW / 2 - sideSegW / 2, d / 2 - t / 2, sideSegW / 2, t / 2 + 0.15);
    addLocalCollider('fr', doorW / 2 + sideSegW / 2, d / 2 - t / 2, sideSegW / 2, t / 2 + 0.15);
    addLocalCollider('counter', 0, -d / 2 + 2.2, w * 0.28, 0.5);
  };
  SHOPS.forEach(buildEnterableShop);

  // ---------- 10. TRADITIONAL KERALA HOUSES, HOSPITALS & SCHOOL WITH PLAYING CHILDREN ----------
  const wallTexPool = [textures.wallCream, textures.wallOchre, textures.wallTeal, textures.wallBrick];
  const sharedHouseRoofMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.roofTile,
      normalMap: textures.roofTileNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.76,
    })
  );
  const sharedTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf5f0e6,
      normalMap: textures.wallNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.8,
    })
  );
  const sharedWinMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2c3e50,
      emissive: 0xffc970,
      emissiveIntensity: 0.0,
      roughness: 0.14,
      metalness: 0.55,
      envMapIntensity: 1.4,
    })
  );
  nightWindowMats.push(sharedWinMat);
  const sharedWoodMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.wood,
      normalMap: textures.woodNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.78,
    })
  );
  const sharedHouseWallMats = wallTexPool.map((t) =>
    track(
      new THREE.MeshStandardMaterial({
        map: t,
        normalMap: textures.wallNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.88,
      })
    )
  );

  const addKeralaHouse = (x: number, z: number, rotY: number, scale = 1, colorIdx = 0) => {
    const gy = groundHeightAt(x, z);
    const hg = new THREE.Group();
    hg.position.set(x, gy, z);
    hg.rotation.y = rotY;
    hg.scale.setScalar(scale);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.5, 8.2), sharedTrimMat);
    plinth.position.y = 0.25;
    hg.add(plinth);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(8.6, 3.6, 6.2),
      sharedHouseWallMats[colorIdx % sharedHouseWallMats.length]
    );
    body.position.set(0, 2.3, -0.5);
    hg.add(body);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.2, 0.12), sharedWoodMat);
    door.position.set(0, 1.6, 2.64);
    hg.add(door);
    for (const wx of [-2.6, 2.6]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 0.1), sharedWinMat);
      win.position.set(wx, 2.2, 2.64);
      hg.add(win);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.9, 4), sharedHouseRoofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.06, 1, 0.92);
    roof.position.set(0, 5.4, 0.05);
    hg.add(roof);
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

  const houseSpots: Array<[number, number, number, number, number]> = [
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
    [-26, 304, Math.PI / 2, 1.05, 0],
    [24, 308, -Math.PI / 2, 0.98, 2],
    [-26, 336, Math.PI / 2, 1.0, 1],
    [24, 342, -Math.PI / 2, 1.08, 3],
    [-44, 322, 0, 0.95, 2],
    [-228, 96, 0, 1.0, 1],
    [-258, 96, 0, 1.06, 0],
    [-282, 102, Math.PI / 2, 0.95, 3],
    [-238, 136, Math.PI, 1.04, 2],
    [-272, 136, Math.PI, 1.0, 0],
    [286, 48, Math.PI / 2, 1.02, 0],
    [332, 56, -Math.PI / 2, 1.0, 1],
    [286, 98, Math.PI / 2, 1.08, 2],
    [332, 118, -Math.PI / 2, 0.96, 3],
    [288, 154, Math.PI / 2, 1.0, 1],
  ];
  houseSpots.forEach(([x, z, r, s, c]) => addKeralaHouse(x, z, r, s, c));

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
    body.receiveShadow = true;
    bg.add(body);
    const winMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.16, metalness: 0.5 });
    const floors = Math.floor(h / 3.4);
    for (let f = 1; f <= floors; f++) {
      const fy = f * 3.1 - 1.1;
      for (let wx = -w / 2 + 2.2; wx <= w / 2 - 2.2; wx += 3.8) {
        const winF = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 0.14), winMat);
        winF.position.set(wx, fy, d / 2 + 0.04);
        bg.add(winF);
      }
      const ledge = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.35, 0.18, d + 0.35),
        sharedTrimMat
      );
      ledge.position.y = fy - 1.0;
      bg.add(ledge);
    }
    const sTex = track(createSignTexture(title, sub, accent, '#ffffff', '#f5b700'));
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(w * 0.8, 10), 1.4, 0.25),
      track(new THREE.MeshStandardMaterial({ map: sTex }))
    );
    sign.position.set(0, h + 0.8, d / 2 - 0.3);
    bg.add(sign);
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
  addCivicBuilding(-48, -62, 20, 12, 10.2, 0xe6dac3, 'ST. MARYS SCHOOL', 'KOCHI CAMPUS & PLAYGROUND', '#1e40af');
  addCivicBuilding(52, 62, 15, 13, 16.5, 0xd8dfe6, 'BACKWATER HEIGHTS', 'APARTMENTS', '#0f766e');
  addCivicBuilding(-145, -155, 16, 11, 7.6, 0xede6d9, 'MUNNAR TEA RESORT', 'HIGH RANGE VIEW', '#166534');
  addCivicBuilding(34, 256, 24, 15, 14.5, 0xf1f5f9, 'MEDICAL COLLEGE HOSPITAL', 'KOTTAYAM · 24HR EMERGENCY', '#dc2626');
  addCivicBuilding(254, -148, 22, 14, 11.5, 0xf1f5f9, 'AIRPORT CARE HOSPITAL', 'COK EXPRESSWAY CLINIC', '#dc2626');

  // Red Cross Emblems
  const redCrossMat = track(new THREE.MeshBasicMaterial({ color: 0xef4444 }));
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

  // Animated School Children playing in St. Mary's School courtyard (-48, -48)
  const kidGeo = track(new THREE.CylinderGeometry(0.22, 0.28, 1.18, 6));
  kidGeo.translate(0, 0.59, 0);
  const kidMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
  const schoolKidsData: AnimatedCrowdAgent[] = [];
  for (let i = 0; i < 18; i++) {
    schoolKidsData.push({
      baseX: -56 + (i % 6) * 3.2,
      baseY: 0,
      baseZ: -51 + Math.floor(i / 6) * 3.4,
      phase: i * 0.9,
      speed: 2.2 + (i % 3) * 0.9,
      radius: 1.4,
    });
  }
  const schoolKidsInst = new THREE.InstancedMesh(kidGeo, kidMat, schoolKidsData.length);
  schoolKidsData.forEach((ag, i) => {
    dummy.position.set(ag.baseX, ag.baseY, ag.baseZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    schoolKidsInst.setMatrixAt(i, dummy.matrix);
    // Crisp white & navy school uniform colors
    cColor.setHex(i % 2 === 0 ? 0xf8fafc : 0x1d4ed8);
    schoolKidsInst.setColorAt(i, cColor);
  });
  schoolKidsInst.instanceMatrix.needsUpdate = true;
  if (schoolKidsInst.instanceColor) schoolKidsInst.instanceColor.needsUpdate = true;
  schoolKidsInst.computeBoundingSphere();
  group.add(schoolKidsInst);

  // ---------- 11. INSTANCED COCONUT PALMS, RUBBER TREES & ROCKS ----------
  const seedRand = (seed: number) => {
    const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  const palmPositions: Array<{ x: number; z: number; y: number; s: number; rot: number }> = [];
  const treePositions: Array<{ x: number; z: number; y: number; s: number; rot: number }> = [];
  const rockPositions: Array<{ x: number; z: number; y: number; s: number; rot: number }> = [];

  const isClearOfRoadsAndTown = (x: number, z: number): boolean => {
    if (Math.abs(x) < 18 && z > -250 && z < 385) return false;
    if (Math.abs(z) < 16 && x > -240 && x < 330) return false;
    if (Math.abs(z + RING_COORD) < 15 && x > -RING_COORD - 16 && x < 310) return false;
    if (Math.abs(z - RING_COORD) < 15 && x > -RING_COORD - 16 && x < 330) return false;
    if (Math.abs(Math.abs(x) - RING_COORD) < 14 && Math.abs(z) < RING_COORD + 16) return false;
    if (Math.abs(x - 310) < 15 && z > -12 && z < 326) return false;
    if (Math.abs(z - 115) < 14 && x > -305 && x < -172) return false;
    if (isOnDirtRoad(x, z)) return false;
    if (Math.abs(x + 292) < 14 && z > -195 && z < 126) return false;
    if (Math.abs(z - 310) < 14 && x > -12 && x < 325) return false;
    if (queryChuramRoad(x, z).dist < CHURAM_HALF_WIDTH + 6.5) return false;
    if (isInSabarimalaApron(x, z)) return false;
    if (isInAirportZone(x, z)) return false;
    if (Math.hypot(x - stadX, z - stadZ) < 62) return false; // Kaloor Stadium
    if (Math.hypot(x - 62, z + 96) < 22) return false; // Jama Masjid
    if (Math.hypot(x + 62, z - 118) < 22) return false; // St. Thomas Church
    if (x > -145 && x < -102 && z > 176 && z < 214) return false; // Pamba Fuels
    if (x > 10 && x < 42 && z > 18 && z < 50) return false; // Bharat Fuels Kochi
    if (x > 16 && x < 54 && z > 238 && z < 274) return false;
    if (x > 238 && x < 272 && z > -164 && z < -132) return false;
    if (x > -72 && x < -4 && z > 24 && z < 74) return false;
    if (Math.abs(x - RIVER_CENTER_X) < RIVER_HALF_WIDTH + 3) return false;
    if (Math.abs(x) < 64 && Math.abs(z) < 64) return false;
    if (x > 32 && x < 84 && z > 42 && z < 160) return false;
    return true;
  };

  const sampleCount = isSoftwareGl ? 620 : 780;
  for (let i = 0; i < sampleCount; i++) {
    const x = (seedRand(i * 3.1) - 0.5) * 1060;
    const z = (seedRand(i * 5.7 + 9) - 0.5) * 1060;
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
  for (let i = 0; i < 110; i++) {
    const x = (seedRand(i * 11.3 + 42) - 0.5) * 1020;
    const z = (seedRand(i * 9.7 + 19) - 0.5) * 1020;
    if (!isClearOfRoadsAndTown(x, z)) continue;
    rockPositions.push({
      x,
      z,
      y: groundHeightAt(x, z),
      s: 0.7 + seedRand(i * 4.4) * 1.6,
      rot: seedRand(i * 6.2) * Math.PI * 2,
    });
  }

  const palmTrunkGeo = track(new THREE.CylinderGeometry(0.18, 0.34, 8.6, 6));
  palmTrunkGeo.translate(0, 4.3, 0);
  const palmTrunkMat = track(new THREE.MeshStandardMaterial({ color: 0x7c5c3c, roughness: 0.92 }));
  const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palmPositions.length);

  const frondGeo = track(new THREE.ConeGeometry(3.4, 2.2, 6));
  frondGeo.scale(1.15, 0.65, 1.15);
  frondGeo.translate(0, 8.4, 0);
  const frondMat = track(new THREE.MeshStandardMaterial({ color: 0x2f6d24, roughness: 0.84 }));
  const palmCrownInst = new THREE.InstancedMesh(frondGeo, frondMat, palmPositions.length);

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
    if (Math.abs(p.x) < 510 && Math.abs(p.z) < 510) {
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

  const tTrunkGeo = track(new THREE.CylinderGeometry(0.24, 0.38, 4.4, 6));
  tTrunkGeo.translate(0, 2.2, 0);
  const tTrunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4230, roughness: 0.94 }));
  const tTrunkInst = new THREE.InstancedMesh(tTrunkGeo, tTrunkMat, treePositions.length);
  const tCrownGeo = track(new THREE.DodecahedronGeometry(3.1, 0));
  tCrownGeo.scale(1, 0.85, 1);
  tCrownGeo.translate(0, 5.6, 0);
  const tCrownMat = track(new THREE.MeshStandardMaterial({ color: 0x2a5a26, roughness: 0.88 }));
  const tCrownInst = new THREE.InstancedMesh(tCrownGeo, tCrownMat, treePositions.length);

  treePositions.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    tTrunkInst.setMatrixAt(i, dummy.matrix);
    tCrownInst.setMatrixAt(i, dummy.matrix);
    if (isInHighAltitudeSnowZone(p.x, p.z) && p.y > 12) cInst.setHex(0xdce6ee);
    else cInst.setHSL(0.3 + (seedRand(i * 3.3) - 0.5) * 0.06, 0.48, 0.25 + seedRand(i * 2.1) * 0.08);
    tCrownInst.setColorAt(i, cInst);
    if (Math.abs(p.x) < 510 && Math.abs(p.z) < 510) {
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

  const rockGeo = track(new THREE.DodecahedronGeometry(1.1, 0));
  const rockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c828c,
      normalMap: textures.rockNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.9,
      metalness: 0.05,
    })
  );
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
  rockPositions.forEach((p, i) => {
    dummy.position.set(p.x, p.y + 0.3 * p.s, p.z);
    dummy.rotation.set(p.rot * 0.3, p.rot, p.rot * 0.2);
    dummy.scale.set(p.s * 1.2, p.s * 0.72, p.s);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
    const l = 0.34 + seedRand(i * 5.7) * 0.2;
    cInst.setHSL(0.07 + (seedRand(i * 2.9) - 0.5) * 0.04, 0.14, l);
    rockInst.setColorAt(i, cInst);
    if (Math.abs(p.x) < 510 && Math.abs(p.z) < 510) {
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
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  return {
    group,
    colliders,
    trafficLightVisuals,
    streetLampBulbs,
    volumetricLampMats,
    nightWindowMats,
    catEyeMats,
    concertBeamMats,
    roadMaterials,
    waterMesh,
    waterUniforms,
    waterNormalMap: textures.waterNormal,
    waterfallMesh,
    snowZoneCapMat,
    shopBeaconMeshes,
    tollBarrierPivot,
    flyingPlane,
    concertSpotlights,
    concertCrowdInst,
    concertCrowdData,
    schoolKidsInst,
    schoolKidsData,
    accidentBeaconRed,
    accidentBeaconBlue,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
