import * as THREE from 'three';
import { CHURAM_SAMPLES, getSignalState, RING_COORD, roadSurfaceHeightAt } from './worldData';

export type TrafficVehicleType =
  | 'ksrtc'
  | 'private_bus'
  | 'car'
  | 'auto'
  | 'motorcycle'
  | 'scooter'
  | 'truck'
  | 'jeep'
  | 'school_bus'
  | 'van'
  | 'ambulance';

export interface TrafficVehicle {
  id: string;
  type: TrafficVehicleType;
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  brakeMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  sirenRed?: THREE.MeshStandardMaterial;
  sirenBlue?: THREE.MeshStandardMaterial;
  // Lane geometry: strictly Indian LEFT-HAND traffic
  laneId: string;
  axis: 'ns' | 'ew' | 'churam';
  dir: 1 | -1; // +1 = +Z/+X or climbing Churam; -1 = -Z/-X or descending Churam
  laneCoord: number; // x if ns, z if ew, lateral offset if churam
  progress: number; // z if ns, x if ew, sample float index if churam
  minCoord: number;
  maxCoord: number;
  speed: number;
  maxSpeed: number;
  length: number;
  width: number;
  yaw: number;
  braking: boolean;
  stoppedAtRed: boolean;
  x: number;
  z: number;
  hitCooldown: number;
}

// ---------- SHARED MODULE-LEVEL GEOMETRY & MATERIAL CACHES (Huge mobile FPS boost) ----------
let sharedTireMat: THREE.MeshStandardMaterial | null = null;
let sharedGlassMat: THREE.MeshStandardMaterial | null = null;
let sharedMatCache: Map<number, THREE.MeshStandardMaterial> | null = null;
let sharedWheelGeoCache: Map<string, THREE.CylinderGeometry> | null = null;
let sharedHlGeoCache: Map<string, THREE.BoxGeometry> | null = null;

function getSharedTireMat(): THREE.MeshStandardMaterial {
  if (!sharedTireMat) {
    sharedTireMat = new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.9 });
  }
  return sharedTireMat;
}

function getSharedGlassMat(): THREE.MeshStandardMaterial {
  if (!sharedGlassMat) {
    sharedGlassMat = new THREE.MeshStandardMaterial({
      color: 0x1f3649,
      roughness: 0.14,
      metalness: 0.55,
    });
  }
  return sharedGlassMat;
}

function getSharedColorMat(hex: number, roughness = 0.45, metalness = 0.2): THREE.MeshStandardMaterial {
  if (!sharedMatCache) sharedMatCache = new Map();
  const key = hex * 100 + Math.round(roughness * 10);
  let m = sharedMatCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
    sharedMatCache.set(key, m);
  }
  return m;
}

function getSharedWheelGeo(r: number, w: number): THREE.CylinderGeometry {
  if (!sharedWheelGeoCache) sharedWheelGeoCache = new Map();
  const key = `${r.toFixed(2)}_${w.toFixed(2)}`;
  let g = sharedWheelGeoCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(r, r, w, 8);
    g.rotateZ(Math.PI / 2);
    sharedWheelGeoCache.set(key, g);
  }
  return g;
}

function getSharedHlGeo(width: number): THREE.BoxGeometry {
  if (!sharedHlGeoCache) sharedHlGeoCache = new Map();
  const bw = Math.min(0.32, width * 0.18);
  const key = bw.toFixed(2);
  let g = sharedHlGeoCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(bw, 0.14, 0.06);
    sharedHlGeoCache.set(key, g);
  }
  return g;
}

const CAR_PALETTE = [0xe2e8f0, 0x334155, 0x991b1b, 0x0f766e, 0x1e40af, 0xd97706];

// Precompute Churam cumulative lengths & tangents for smooth vehicle motion
const CHURAM_TANGENTS: Array<{ tx: number; tz: number; nx: number; nz: number }> = CHURAM_SAMPLES.map(
  (cur, i) => {
    const prev = CHURAM_SAMPLES[Math.max(0, i - 1)];
    const next = CHURAM_SAMPLES[Math.min(CHURAM_SAMPLES.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    // Right-hand perpendicular vector in XZ plane (for LHT offset)
    return { tx, tz, nx: -tz, nz: tx };
  }
);

const CHURAM_AVG_SEG_LEN = (() => {
  let sum = 0;
  for (let i = 0; i < CHURAM_SAMPLES.length - 1; i++) {
    sum += Math.hypot(
      CHURAM_SAMPLES[i + 1].x - CHURAM_SAMPLES[i].x,
      CHURAM_SAMPLES[i + 1].z - CHURAM_SAMPLES[i].z
    );
  }
  return sum / Math.max(1, CHURAM_SAMPLES.length - 1);
})();

function sampleChuramPose(
  sampleFloat: number,
  lateralOffset: number,
  dir: 1 | -1
): { x: number; y: number; z: number; yaw: number; pitch: number } {
  const maxIdx = CHURAM_SAMPLES.length - 1;
  const clamped = Math.max(0, Math.min(maxIdx - 0.001, sampleFloat));
  const i0 = Math.floor(clamped);
  const f = clamped - i0;
  const a = CHURAM_SAMPLES[i0];
  const b = CHURAM_SAMPLES[i0 + 1];
  const ta = CHURAM_TANGENTS[i0];
  const tb = CHURAM_TANGENTS[i0 + 1];

  const tx = ta.tx + (tb.tx - ta.tx) * f;
  const tz = ta.tz + (tb.tz - ta.tz) * f;
  const tLen = Math.hypot(tx, tz) || 1;
  const ntx = tx / tLen;
  const ntz = tz / tLen;
  const nx = -ntz;
  const nz = ntx;

  const cx = a.x + (b.x - a.x) * f;
  const cy = a.y + (b.y - a.y) * f;
  const cz = a.z + (b.z - a.z) * f;

  // Vehicle faces local -Z, so yaw = atan2(-fwdX, -fwdZ)
  const fwdX = ntx * dir;
  const fwdZ = ntz * dir;
  const yaw = Math.atan2(-fwdX, -fwdZ);
  const segHoriz = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const pitch = Math.atan2((b.y - a.y) * dir, segHoriz);

  return {
    x: cx + nx * lateralOffset,
    y: cy,
    z: cz + nz * lateralOffset,
    yaw,
    pitch,
  };
}

function buildTrafficMesh(
  type: TrafficVehicleType,
  seed: number
): {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  brakeMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  length: number;
  width: number;
  sirenRed?: THREE.MeshStandardMaterial;
  sirenBlue?: THREE.MeshStandardMaterial;
} {
  const g = new THREE.Group();
  const wheels: THREE.Mesh[] = [];
  const tireMat = getSharedTireMat();
  const glassMat = getSharedGlassMat();
  // Lightweight per-type shared brake/headlight materials except ambulance sirens
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.25,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff5d6,
    emissiveIntensity: 0.35,
  });
  let sirenRed: THREE.MeshStandardMaterial | undefined;
  let sirenBlue: THREE.MeshStandardMaterial | undefined;

  const addWheel = (x: number, y: number, z: number, r: number, w: number) => {
    const wheel = new THREE.Mesh(getSharedWheelGeo(r, w), tireMat);
    wheel.position.set(x, y, z);
    g.add(wheel);
    wheels.push(wheel);
  };

  let length = 4.4;
  let width = 1.9;

  // Vehicle faces local -Z! (castShadow disabled on traffic for ultra-smooth Android FPS)
  if (type === 'ksrtc' || type === 'private_bus' || type === 'school_bus') {
    length = 9.2;
    width = 2.45;
    const bodyColor = type === 'ksrtc' ? 0xc82026 : type === 'school_bus' ? 0xeab308 : 0x1d4ed8;
    const stripeColor = type === 'ksrtc' ? 0xf5efe2 : type === 'school_bus' ? 0x111827 : 0xf59e0b;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 2.55, 9.0),
      getSharedColorMat(bodyColor, 0.4, 0.2)
    );
    body.position.y = 1.78;
    g.add(body);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(2.38, 0.55, 9.02),
      getSharedColorMat(stripeColor, 0.45, 0.1)
    );
    band.position.y = 1.35;
    g.add(band);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.95, 0.08), glassMat);
    ws.position.set(0, 2.35, -4.51);
    g.add(ws);
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.78, 7.6), glassMat);
    winBand.position.set(0, 2.32, 0.1);
    g.add(winBand);
    addWheel(-1.12, 0.48, -2.7, 0.48, 0.28);
    addWheel(1.12, 0.48, -2.7, 0.48, 0.28);
    addWheel(-1.12, 0.48, 2.5, 0.48, 0.28);
    addWheel(1.12, 0.48, 2.5, 0.48, 0.28);
  } else if (type === 'auto') {
    length = 2.75;
    width = 1.35;
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.72, 2.5),
      getSharedColorMat(0x181c20, 0.55, 0.1)
    );
    base.position.y = 0.62;
    g.add(base);
    const hood = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 0.85, 1.95),
      getSharedColorMat(0xfacc15, 0.45, 0.1)
    );
    hood.position.set(0, 1.38, 0.15);
    g.add(hood);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.55, 0.06), glassMat);
    ws.position.set(0, 1.38, -0.92);
    g.add(ws);
    addWheel(0, 0.26, -0.95, 0.26, 0.14);
    addWheel(-0.56, 0.26, 0.78, 0.26, 0.14);
    addWheel(0.56, 0.26, 0.78, 0.26, 0.14);
  } else if (type === 'motorcycle' || type === 'scooter') {
    length = 2.0;
    width = 0.8;
    const c = type === 'scooter' ? 0x0ea5e9 : 0xdc2626;
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.65, 1.65),
      getSharedColorMat(c, 0.4, 0.3)
    );
    frame.position.y = 0.68;
    g.add(frame);
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.62, 0.32),
      getSharedColorMat(0x334155, 0.8, 0.0)
    );
    torso.position.set(0, 1.25, 0.12);
    g.add(torso);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 8, 8),
      getSharedColorMat(type === 'scooter' ? 0xf8fafc : 0x111827, 0.25, 0.1)
    );
    helmet.position.set(0, 1.68, 0.08);
    g.add(helmet);
    addWheel(0, 0.3, -0.68, 0.3, 0.1);
    addWheel(0, 0.3, 0.68, 0.3, 0.1);
  } else if (type === 'truck') {
    length = 7.4;
    width = 2.38;
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(2.25, 2.2, 2.2),
      getSharedColorMat(0xca8a04, 0.5, 0.1)
    );
    cab.position.set(0, 1.62, -2.45);
    g.add(cab);
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 2.65, 4.9),
      getSharedColorMat(0x475569, 0.72, 0.05)
    );
    cargo.position.set(0, 1.98, 1.1);
    g.add(cargo);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.76, 0.08), glassMat);
    ws.position.set(0, 2.02, -3.57);
    g.add(ws);
    addWheel(-1.05, 0.46, -2.3, 0.46, 0.26);
    addWheel(1.05, 0.46, -2.3, 0.46, 0.26);
    addWheel(-1.05, 0.46, 2.1, 0.46, 0.26);
    addWheel(1.05, 0.46, 2.1, 0.46, 0.26);
  } else if (type === 'ambulance' || type === 'van') {
    length = 5.1;
    width = 2.0;
    const col = type === 'ambulance' ? 0xf8fafc : 0xe2e8f0;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.92, 1.88, 4.85),
      getSharedColorMat(col, 0.38, 0.1)
    );
    body.position.y = 1.32;
    g.add(body);
    if (type === 'ambulance') {
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(1.96, 0.22, 4.9),
        getSharedColorMat(0xdc2626, 0.4, 0.1)
      );
      cross.position.y = 1.18;
      g.add(cross);
      sirenRed = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 1.5,
      });
      sirenBlue = new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x3b82f6,
        emissiveIntensity: 0.2,
      });
      const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.24), sirenRed);
      l1.position.set(-0.36, 2.34, -1.6);
      g.add(l1);
      const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.24), sirenBlue);
      l2.position.set(0.36, 2.34, -1.6);
      g.add(l2);
    }
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.68, 0.08), glassMat);
    ws.position.set(0, 1.66, -2.44);
    g.add(ws);
    addWheel(-0.92, 0.38, -1.45, 0.38, 0.22);
    addWheel(0.92, 0.38, -1.45, 0.38, 0.22);
    addWheel(-0.92, 0.38, 1.45, 0.38, 0.22);
    addWheel(0.92, 0.38, 1.45, 0.38, 0.22);
  } else {
    length = type === 'jeep' ? 4.35 : 4.3;
    width = 1.85;
    const col = type === 'jeep' ? 0x1f2937 : CAR_PALETTE[seed % CAR_PALETTE.length];
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.78, 0.68, 4.15),
      getSharedColorMat(col, 0.34, 0.38)
    );
    body.position.y = 0.68;
    g.add(body);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.62, type === 'jeep' ? 0.78 : 0.62, type === 'jeep' ? 2.6 : 2.15),
      getSharedColorMat(col, 0.34, 0.35)
    );
    cabin.position.set(0, type === 'jeep' ? 1.38 : 1.3, type === 'jeep' ? 0.35 : 0.15);
    g.add(cabin);
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.5, 0.08), glassMat);
    ws.position.set(0, 1.3, type === 'jeep' ? -0.96 : -0.94);
    g.add(ws);
    addWheel(-0.86, 0.34, -1.28, 0.34, 0.2);
    addWheel(0.86, 0.34, -1.28, 0.34, 0.2);
    addWheel(-0.86, 0.34, 1.28, 0.34, 0.2);
    addWheel(0.86, 0.34, 1.28, 0.34, 0.2);
  }

  // Headlights (front = -Z) and Brake lights (rear = +Z)
  const hlGeo = getSharedHlGeo(width);
  const hlL = new THREE.Mesh(hlGeo, headMat);
  hlL.position.set(-width * 0.32, 0.85, -length / 2 + 0.06);
  g.add(hlL);
  if (type !== 'motorcycle' && type !== 'scooter') {
    const hlR = new THREE.Mesh(hlGeo, headMat);
    hlR.position.set(width * 0.32, 0.85, -length / 2 + 0.06);
    g.add(hlR);
  }

  const blL = new THREE.Mesh(hlGeo, brakeMat);
  blL.position.set(-width * 0.32, 0.9, length / 2 - 0.06);
  g.add(blL);
  if (type !== 'motorcycle' && type !== 'scooter') {
    const blR = new THREE.Mesh(hlGeo, brakeMat);
    blR.position.set(width * 0.32, 0.9, length / 2 - 0.06);
    g.add(blR);
  }

  return { group: g, wheels, brakeMat, headMat, length, width, sirenRed, sirenBlue };
}

export class TrafficSystem {
  public readonly group = new THREE.Group();
  public readonly vehicles: TrafficVehicle[] = [];
  private density = 1.0;

  // Authentic Indian LEFT-HAND lanes
  private readonly laneDefs: Array<{
    laneId: string;
    axis: 'ns' | 'ew';
    dir: 1 | -1;
    laneCoord: number;
    minCoord: number;
    maxCoord: number;
    baseCount: number;
  }> = [
    { laneId: 'nh_n_outer', axis: 'ns', dir: -1, laneCoord: -5.4, minCoord: -225, maxCoord: 345, baseCount: 3 },
    { laneId: 'nh_n_inner', axis: 'ns', dir: -1, laneCoord: -2.4, minCoord: -225, maxCoord: 345, baseCount: 2 },
    { laneId: 'nh_s_outer', axis: 'ns', dir: 1, laneCoord: 5.4, minCoord: -225, maxCoord: 345, baseCount: 3 },
    { laneId: 'nh_s_inner', axis: 'ns', dir: 1, laneCoord: 2.4, minCoord: -225, maxCoord: 345, baseCount: 2 },
    { laneId: 'ew_east', axis: 'ew', dir: 1, laneCoord: -3.0, minCoord: -180, maxCoord: 290, baseCount: 3 },
    { laneId: 'ew_west', axis: 'ew', dir: -1, laneCoord: 3.0, minCoord: -180, maxCoord: 290, baseCount: 3 },
    { laneId: 'ring_n_e', axis: 'ew', dir: 1, laneCoord: -RING_COORD - 3.0, minCoord: -175, maxCoord: 290, baseCount: 3 },
    { laneId: 'ring_s_w', axis: 'ew', dir: -1, laneCoord: RING_COORD + 3.0, minCoord: -175, maxCoord: 300, baseCount: 2 },
    { laneId: 'ring_e_s', axis: 'ns', dir: 1, laneCoord: RING_COORD + 3.0, minCoord: -175, maxCoord: 175, baseCount: 2 },
    { laneId: 'ring_w_n', axis: 'ns', dir: -1, laneCoord: -RING_COORD - 3.0, minCoord: -175, maxCoord: 175, baseCount: 2 },
  ];

  private readonly typePool: TrafficVehicleType[] = [
    'ksrtc',
    'private_bus',
    'car',
    'car',
    'auto',
    'auto',
    'motorcycle',
    'scooter',
    'truck',
    'jeep',
    'school_bus',
    'van',
    'ambulance',
  ];

  private readonly churamConvoyPool: TrafficVehicleType[] = [
    'ksrtc',
    'private_bus',
    'jeep',
    'car',
    'ksrtc',
    'auto',
    'ambulance',
    'van',
    'private_bus',
    'jeep',
    'car',
    'ksrtc',
    'auto',
    'jeep',
  ];

  constructor() {
    this.rebuild(1.0);
  }

  public rebuild(density: number): void {
    this.density = Math.max(0.2, Math.min(1.6, density));
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.vehicles.length = 0;

    let idx = 0;
    for (const lane of this.laneDefs) {
      const count = Math.max(1, Math.round(lane.baseCount * this.density));
      const span = lane.maxCoord - lane.minCoord;
      for (let i = 0; i < count; i++) {
        const type = this.typePool[(idx * 3 + i) % this.typePool.length];
        const built = buildTrafficMesh(type, idx);
        const startProg = lane.minCoord + ((i + 0.3) / count) * span;
        const sx = lane.axis === 'ns' ? lane.laneCoord : startProg;
        const sz = lane.axis === 'ns' ? startProg : lane.laneCoord;
        if (Math.hypot(sx - -3.8, sz - 56) < 36) continue;

        const maxSpd =
          type === 'motorcycle' || type === 'car' || type === 'ambulance'
            ? 14.5 + (idx % 3) * 0.9
            : type === 'auto' || type === 'scooter'
            ? 9.5 + (idx % 3) * 0.7
            : 11.2 + (idx % 3) * 0.7;

        const yaw =
          lane.axis === 'ns'
            ? lane.dir === -1
              ? 0
              : Math.PI
            : lane.dir === 1
            ? -Math.PI / 2
            : Math.PI / 2;

        const v: TrafficVehicle = {
          id: `tv_${idx++}`,
          type,
          mesh: built.group,
          wheels: built.wheels,
          brakeMat: built.brakeMat,
          headMat: built.headMat,
          sirenRed: built.sirenRed,
          sirenBlue: built.sirenBlue,
          laneId: lane.laneId,
          axis: lane.axis,
          dir: lane.dir,
          laneCoord: lane.laneCoord,
          progress: startProg,
          minCoord: lane.minCoord,
          maxCoord: lane.maxCoord,
          speed: maxSpd * 0.75,
          maxSpeed: maxSpd,
          length: built.length,
          width: built.width,
          yaw,
          braking: false,
          stoppedAtRed: false,
          x: sx,
          z: sz,
          hitCooldown: 0,
        };
        v.mesh.position.set(sx, roadSurfaceHeightAt(sx, sz), sz);
        v.mesh.rotation.y = yaw;
        this.group.add(v.mesh);
        this.vehicles.push(v);
      }
    }

    // ---------- DEDICATED HUGE SABARIMALA CHURAM PILGRIM CONVOY ----------
    const maxSampleIdx = CHURAM_SAMPLES.length - 1;
    const churamPerDir = Math.max(4, Math.round(7 * Math.min(1.25, this.density)));
    for (const dir of [1, -1] as const) {
      // Indian LEFT-HAND side relative to travel tangent:
      // climbing (dir = +1): left of tangent is -nx => lateralOffset = -2.85
      // descending (dir = -1): left of reversed tangent is +nx => lateralOffset = +2.85
      const latOffset = dir === 1 ? -2.85 : 2.85;
      for (let i = 0; i < churamPerDir; i++) {
        const type = this.churamConvoyPool[(i + (dir === -1 ? 5 : 0)) % this.churamConvoyPool.length];
        const built = buildTrafficMesh(type, idx);
        const startSample = 4 + ((i + 0.35) / churamPerDir) * (maxSampleIdx - 8);
        const pose = sampleChuramPose(startSample, latOffset, dir);
        const maxSpd =
          type === 'ksrtc' || type === 'private_bus'
            ? 6.6 + (i % 2) * 1.1
            : type === 'ambulance'
            ? 9.2
            : 7.4 + (i % 3) * 0.9;

        const v: TrafficVehicle = {
          id: `churam_${idx++}`,
          type,
          mesh: built.group,
          wheels: built.wheels,
          brakeMat: built.brakeMat,
          headMat: built.headMat,
          sirenRed: built.sirenRed,
          sirenBlue: built.sirenBlue,
          laneId: dir === 1 ? 'churam_up' : 'churam_down',
          axis: 'churam',
          dir,
          laneCoord: latOffset,
          progress: startSample,
          minCoord: 2,
          maxCoord: maxSampleIdx - 2,
          speed: maxSpd * 0.8,
          maxSpeed: maxSpd,
          length: built.length,
          width: built.width,
          yaw: pose.yaw,
          braking: false,
          stoppedAtRed: false,
          x: pose.x,
          z: pose.z,
          hitCooldown: 0,
        };
        v.mesh.position.set(pose.x, pose.y, pose.z);
        v.mesh.rotation.order = 'YXZ';
        v.mesh.rotation.set(pose.pitch, pose.yaw, 0);
        this.group.add(v.mesh);
        this.vehicles.push(v);
      }
    }
  }

  public getDensity(): number {
    return this.density;
  }

  public update(
    dt: number,
    timeSec: number,
    busState: { x: number; z: number; yaw: number; speedMs: number; halfX: number; halfZ: number },
    nightMode: boolean
  ): {
    collision: { vehicle: TrafficVehicle; playerResponsible: boolean; reason: string; impactSpeed: number } | null;
  } {
    let collisionReport: {
      vehicle: TrafficVehicle;
      playerResponsible: boolean;
      reason: string;
      impactSpeed: number;
    } | null = null;

    const sigNS = getSignalState(timeSec, 'ns');
    const sigEW = getSignalState(timeSec, 'ew');
    const flash = Math.floor(timeSec * 6) % 2 === 0;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.hitCooldown > 0) v.hitCooldown -= dt;

      let targetSpeed = v.maxSpeed;
      v.braking = false;
      v.stoppedAtRed = false;

      if (v.axis === 'churam') {
        // Follow spacing on same Churam direction
        for (let j = 0; j < this.vehicles.length; j++) {
          if (i === j) continue;
          const o = this.vehicles[j];
          if (o.axis !== 'churam' || o.dir !== v.dir) continue;
          const sampleGap = (o.progress - v.progress) * v.dir;
          if (sampleGap > 0 && sampleGap < 12) {
            const distGap = sampleGap * CHURAM_AVG_SEG_LEN - (o.length + v.length) * 0.5;
            if (distGap < 4.5) {
              targetSpeed = 0;
              v.braking = true;
            } else if (distGap < 14) {
              targetSpeed = Math.min(targetSpeed, o.speed * 0.88);
              v.braking = true;
            }
          }
        }

        // Yield to player bus if ahead on Churam
        const dxBus = busState.x - v.x;
        const dzBus = busState.z - v.z;
        const dBusSq = dxBus * dxBus + dzBus * dzBus;
        if (dBusSq < 480) {
          const fwdX = -Math.sin(v.yaw);
          const fwdZ = -Math.cos(v.yaw);
          const along = dxBus * fwdX + dzBus * fwdZ;
          const lateral = Math.abs(-dxBus * fwdZ + dzBus * fwdX);
          const clearance = (v.length + busState.halfZ * 2) * 0.5;
          if (lateral < v.width * 0.5 + busState.halfX + 0.6 && along > 0 && along < clearance + 12) {
            if (along < clearance + 3.5) {
              targetSpeed = 0;
              v.braking = true;
            } else {
              targetSpeed = Math.min(targetSpeed, Math.max(0, (along - clearance) * 0.65));
              v.braking = true;
            }
          }
        }

        if (v.speed < targetSpeed) v.speed = Math.min(targetSpeed, v.speed + 4.0 * dt);
        else v.speed = Math.max(targetSpeed, v.speed - 9.0 * dt);

        v.progress += (v.speed * v.dir * dt) / CHURAM_AVG_SEG_LEN;
        if (v.dir === 1 && v.progress > v.maxCoord) v.progress = v.minCoord;
        else if (v.dir === -1 && v.progress < v.minCoord) v.progress = v.maxCoord;

        const pose = sampleChuramPose(v.progress, v.laneCoord, v.dir);
        v.x = pose.x;
        v.z = pose.z;
        v.yaw = pose.yaw;
        v.mesh.position.set(pose.x, pose.y, pose.z);
        v.mesh.rotation.set(pose.pitch, pose.yaw, 0);
      } else {
        // 1. Check Kochi Junction (x=0, z=0) traffic light
        const isCentralLane = v.laneId.startsWith('nh_') || v.laneId.startsWith('ew_');
        if (isCentralLane) {
          const sig = v.axis === 'ns' ? sigNS : sigEW;
          const stopLine =
            v.axis === 'ns' ? (v.dir === -1 ? 11.4 : -11.4) : v.dir === 1 ? -12.2 : 12.2;
          const distToStop = (stopLine - v.progress) * v.dir;
          if (distToStop > 0 && distToStop < 22) {
            if (sig === 'red' || sig === 'amber') {
              if (distToStop < v.length * 0.5 + 3.2) {
                targetSpeed = 0;
                v.stoppedAtRed = true;
                v.braking = true;
              } else {
                targetSpeed = Math.min(targetSpeed, Math.max(0, (distToStop - v.length * 0.5) * 0.75));
                v.braking = true;
              }
            } else {
              targetSpeed = Math.min(targetSpeed, v.maxSpeed * 0.75);
            }
          }
        }

        // 2. Maintain safe following distance behind other AI vehicles in same lane
        for (let j = 0; j < this.vehicles.length; j++) {
          if (i === j) continue;
          const o = this.vehicles[j];
          if (o.axis !== v.axis || o.dir !== v.dir || Math.abs(o.laneCoord - v.laneCoord) > 2.2) {
            continue;
          }
          const gap = (o.progress - v.progress) * v.dir - (o.length + v.length) * 0.5;
          if (gap > -1.0 && gap < 14) {
            if (gap < 4.5) {
              targetSpeed = 0;
              v.braking = true;
            } else {
              targetSpeed = Math.min(targetSpeed, o.speed * 0.9);
              v.braking = targetSpeed < v.speed - 0.5;
            }
          }
        }

        // 3. Yield to player bus if ahead
        const dxBus = busState.x - v.x;
        const dzBus = busState.z - v.z;
        if (dxBus * dxBus + dzBus * dzBus < 520) {
          const fwdX = v.axis === 'ew' ? v.dir : 0;
          const fwdZ = v.axis === 'ns' ? v.dir : 0;
          const along = dxBus * fwdX + dzBus * fwdZ;
          const lateral = Math.abs(v.axis === 'ns' ? dxBus : dzBus);
          const clearance = (v.length + busState.halfZ * 2) * 0.5;
          if (lateral < v.width * 0.5 + busState.halfX + 0.45 && along > 0 && along < clearance + 13) {
            if (along < clearance + 3.2) {
              targetSpeed = 0;
              v.braking = true;
            } else {
              targetSpeed = Math.min(targetSpeed, Math.max(0, (along - clearance) * 0.9));
              v.braking = true;
            }
          }
        }

        if (v.speed < targetSpeed) v.speed = Math.min(targetSpeed, v.speed + 5.8 * dt);
        else v.speed = Math.max(targetSpeed, v.speed - 11.5 * dt);

        v.progress += v.speed * v.dir * dt;
        if (v.dir === 1 && v.progress > v.maxCoord) v.progress = v.minCoord;
        else if (v.dir === -1 && v.progress < v.minCoord) v.progress = v.maxCoord;

        v.x = v.axis === 'ns' ? v.laneCoord : v.progress;
        v.z = v.axis === 'ns' ? v.progress : v.laneCoord;
        v.mesh.position.set(v.x, roadSurfaceHeightAt(v.x, v.z), v.z);
      }

      // Spin wheels
      const wSpin = v.speed * dt * 2.2;
      for (let w = 0; w < v.wheels.length; w++) {
        v.wheels[w].rotation.x -= wSpin;
      }

      // Lights & sirens
      v.brakeMat.emissiveIntensity = v.braking ? 3.0 : 0.25;
      v.headMat.emissiveIntensity = nightMode ? 2.4 : 0.35;
      if (v.sirenRed && v.sirenBlue) {
        v.sirenRed.emissiveIntensity = flash ? 3.2 : 0.15;
        v.sirenBlue.emissiveIntensity = flash ? 0.15 : 3.2;
      }

      // Bus vs Traffic Vehicle Collision & FAIR RESPONSIBILITY SYSTEM
      const distX = Math.abs(busState.x - v.x);
      const distZ = Math.abs(busState.z - v.z);
      const maxHitR = v.length * 0.5 + busState.halfZ + 1.0;
      if (distX > maxHitR || distZ > maxHitR || v.hitCooldown > 0) continue;

      const hitRadius = (Math.max(v.width, v.length * 0.65) + busState.halfX + busState.halfZ * 0.55) * 0.58;
      if (Math.hypot(distX, distZ) < hitRadius) {
        v.hitCooldown = 2.2;
        const busAbsSpeed = Math.abs(busState.speedMs);
        const busFwdX = -Math.sin(busState.yaw);
        const busFwdZ = -Math.cos(busState.yaw);
        const toTrafficX = v.x - busState.x;
        const toTrafficZ = v.z - busState.z;
        const normLen = Math.hypot(toTrafficX, toTrafficZ) || 1;
        const busApproachDot = (busFwdX * toTrafficX + busFwdZ * toTrafficZ) / normLen;
        const busMovingToward =
          busAbsSpeed > 1.3 && busApproachDot * Math.sign(busState.speedMs || 1) > 0.25;

        const aiSpeed = v.speed;
        const playerStationary = busAbsSpeed < 0.9;
        const playerResponsible =
          !playerStationary && (busMovingToward || busAbsSpeed > aiSpeed + 2.2);

        const reason = playerResponsible
          ? `Collision with ${v.type.replace('_', ' ')} (at fault)`
          : `${v.type.replace('_', ' ')} hit your bus — no fine issued`;

        collisionReport = {
          vehicle: v,
          playerResponsible,
          reason,
          impactSpeed: Math.max(busAbsSpeed, aiSpeed),
        };
        v.speed = 0;
        v.braking = true;
      }
    }

    return { collision: collisionReport };
  }

  public dispose(): void {
    this.vehicles.forEach((v) => {
      v.brakeMat.dispose();
      v.headMat.dispose();
      v.sirenRed?.dispose();
      v.sirenBlue?.dispose();
    });
  }
}
