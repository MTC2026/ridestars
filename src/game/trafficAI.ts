import * as THREE from 'three';
import { getSignalState, RING_COORD, roadSurfaceHeightAt } from './worldData';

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
  axis: 'ns' | 'ew';
  dir: 1 | -1; // +1 = +Z (south) or +X (east); -1 = -Z (north) or -X (west)
  laneCoord: number; // x if ns, z if ew
  progress: number; // z if ns, x if ew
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

function buildTrafficMesh(type: TrafficVehicleType): {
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
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1f3649, roughness: 0.14, metalness: 0.55 });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0xff1e1e, emissiveIntensity: 0.25 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff5d6, emissiveIntensity: 0.35 });
  let sirenRed: THREE.MeshStandardMaterial | undefined;
  let sirenBlue: THREE.MeshStandardMaterial | undefined;

  const addWheel = (x: number, y: number, z: number, r: number, w: number) => {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 12), tireMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, y, z);
    g.add(wheel);
    wheels.push(wheel);
  };

  let length = 4.4;
  let width = 1.9;

  // Vehicle faces local -Z!
  if (type === 'ksrtc' || type === 'private_bus' || type === 'school_bus') {
    length = 9.2;
    width = 2.45;
    const bodyColor = type === 'ksrtc' ? 0xc82026 : type === 'school_bus' ? 0xeab308 : 0x1d4ed8;
    const stripeColor = type === 'ksrtc' ? 0xf5efe2 : type === 'school_bus' ? 0x111827 : 0xf59e0b;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 2.55, 9.0),
      new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.4, metalness: 0.2 })
    );
    body.position.y = 1.78;
    body.castShadow = true;
    g.add(body);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(2.38, 0.55, 9.02),
      new THREE.MeshStandardMaterial({ color: stripeColor, roughness: 0.45 })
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
    // Iconic Kerala Yellow-Black/Green Auto-Rickshaw!
    length = 2.75;
    width = 1.35;
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.72, 2.5),
      new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.55 })
    );
    base.position.y = 0.62;
    base.castShadow = true;
    g.add(base);
    const hood = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 0.85, 1.95),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 })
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
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.3 })
    );
    frame.position.y = 0.68;
    g.add(frame);
    // Rider silhouette
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.62, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 })
    );
    torso.position.set(0, 1.25, 0.12);
    g.add(torso);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 10, 10),
      new THREE.MeshStandardMaterial({ color: type === 'scooter' ? 0xf8fafc : 0x111827, roughness: 0.25 })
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
      new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.5 })
    );
    cab.position.set(0, 1.62, -2.45);
    cab.castShadow = true;
    g.add(cab);
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 2.65, 4.9),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.72 })
    );
    cargo.position.set(0, 1.98, 1.1);
    cargo.castShadow = true;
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
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.38 })
    );
    body.position.y = 1.32;
    body.castShadow = true;
    g.add(body);
    if (type === 'ambulance') {
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(1.96, 0.22, 4.9),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 })
      );
      cross.position.y = 1.18;
      g.add(cross);
      sirenRed = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.5 });
      sirenBlue = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 0.2 });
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
    // Car / Jeep
    length = type === 'jeep' ? 4.35 : 4.3;
    width = 1.85;
    const palette = [0xe2e8f0, 0x334155, 0x991b1b, 0x0f766e, 0x1e40af, 0xd97706];
    const col = type === 'jeep' ? 0x1f2937 : palette[Math.floor(Math.random() * palette.length)];
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.78, 0.68, 4.15),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.34, metalness: 0.38 })
    );
    body.position.y = 0.68;
    body.castShadow = true;
    g.add(body);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.62, type === 'jeep' ? 0.78 : 0.62, type === 'jeep' ? 2.6 : 2.15),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.34, metalness: 0.35 })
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
  const hlGeo = new THREE.BoxGeometry(Math.min(0.32, width * 0.18), 0.14, 0.06);
  const hlL = new THREE.Mesh(hlGeo, headMat);
  hlL.position.set(-width * 0.32, 0.85, -length / 2 + 0.06);
  g.add(hlL);
  if (type !== 'motorcycle' && type !== 'scooter') {
    const hlR = hlL.clone();
    hlR.position.x = width * 0.32;
    g.add(hlR);
  }

  const blL = new THREE.Mesh(hlGeo, brakeMat);
  blL.position.set(-width * 0.32, 0.9, length / 2 - 0.06);
  g.add(blL);
  if (type !== 'motorcycle' && type !== 'scooter') {
    const blR = blL.clone();
    blR.position.x = width * 0.32;
    g.add(blR);
  }

  return { group: g, wheels, brakeMat, headMat, length, width, sirenRed, sirenBlue };
}

export class TrafficSystem {
  public readonly group = new THREE.Group();
  public readonly vehicles: TrafficVehicle[] = [];
  private density = 1.0;

  // Authentic Indian LEFT-HAND lanes:
  // NH Northbound (-Z): left is x < 0 (-5.4 outer, -2.5 inner)
  // NH Southbound (+Z): left is x > 0 (+5.4 outer, +2.5 inner)
  // Town EW Eastbound (+X): left is z < 0 (-3.0)
  // Town EW Westbound (-X): left is z > 0 (+3.0)
  // Outer Ring Roads follow LHT as well!
  private readonly laneDefs: Array<{
    laneId: string;
    axis: 'ns' | 'ew';
    dir: 1 | -1;
    laneCoord: number;
    minCoord: number;
    maxCoord: number;
    baseCount: number;
  }> = [
    { laneId: 'nh_n_outer', axis: 'ns', dir: -1, laneCoord: -5.4, minCoord: -220, maxCoord: 220, baseCount: 3 },
    { laneId: 'nh_n_inner', axis: 'ns', dir: -1, laneCoord: -2.4, minCoord: -220, maxCoord: 220, baseCount: 2 },
    { laneId: 'nh_s_outer', axis: 'ns', dir: 1, laneCoord: 5.4, minCoord: -220, maxCoord: 220, baseCount: 3 },
    { laneId: 'nh_s_inner', axis: 'ns', dir: 1, laneCoord: 2.4, minCoord: -220, maxCoord: 220, baseCount: 2 },
    { laneId: 'ew_east', axis: 'ew', dir: 1, laneCoord: -3.0, minCoord: -165, maxCoord: 165, baseCount: 3 },
    { laneId: 'ew_west', axis: 'ew', dir: -1, laneCoord: 3.0, minCoord: -165, maxCoord: 165, baseCount: 3 },
    { laneId: 'ring_n_e', axis: 'ew', dir: 1, laneCoord: -RING_COORD - 3.0, minCoord: -170, maxCoord: 170, baseCount: 2 },
    { laneId: 'ring_s_w', axis: 'ew', dir: -1, laneCoord: RING_COORD + 3.0, minCoord: -170, maxCoord: 170, baseCount: 2 },
    { laneId: 'ring_e_s', axis: 'ns', dir: 1, laneCoord: RING_COORD + 3.0, minCoord: -170, maxCoord: 170, baseCount: 2 },
    { laneId: 'ring_w_n', axis: 'ns', dir: -1, laneCoord: -RING_COORD - 3.0, minCoord: -170, maxCoord: 170, baseCount: 2 },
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
        const built = buildTrafficMesh(type);
        const startProg = lane.minCoord + ((i + 0.3) / count) * span;
        // Skip spawning near player starting point (-3.8, 56) or behind chase camera
        const sx = lane.axis === 'ns' ? lane.laneCoord : startProg;
        const sz = lane.axis === 'ns' ? startProg : lane.laneCoord;
        if (Math.hypot(sx - (-3.8), sz - 56) < 36) continue;

        const maxSpd =
          type === 'motorcycle' || type === 'car' || type === 'ambulance'
            ? 14.5 + Math.random() * 2.5
            : type === 'auto' || type === 'scooter'
            ? 9.5 + Math.random() * 2.0
            : 11.2 + Math.random() * 2.0;

        // Calculate yaw so local -Z faces travel direction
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

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.hitCooldown > 0) v.hitCooldown -= dt;

      let targetSpeed = v.maxSpeed;
      v.braking = false;
      v.stoppedAtRed = false;

      // 1. Check Kochi Junction (x=0, z=0) traffic light if vehicle is on central NH or Town Avenue
      const isCentralLane = v.laneId.startsWith('nh_') || v.laneId.startsWith('ew_');
      if (isCentralLane) {
        const sig = v.axis === 'ns' ? sigNS : sigEW;
        const stopLine = v.axis === 'ns' ? (v.dir === -1 ? 11.4 : -11.4) : v.dir === 1 ? -12.2 : 12.2;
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
            // Gently slow at intersections for authentic Kerala driving
            targetSpeed = Math.min(targetSpeed, v.maxSpeed * 0.75);
          }
        }
      }

      // 2. Maintain safe following distance behind other AI vehicles in same lane (never pass through!)
      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const o = this.vehicles[j];
        if (o.axis !== v.axis || Math.abs(o.laneCoord - v.laneCoord) > 2.2) continue;
        if (o.dir !== v.dir) continue;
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

      // 3. Yield to player bus if bus is ahead in this vehicle's lane
      const dxBus = busState.x - v.x;
      const dzBus = busState.z - v.z;
      const fwdX = v.axis === 'ew' ? v.dir : 0;
      const fwdZ = v.axis === 'ns' ? v.dir : 0;
      const along = dxBus * fwdX + dzBus * fwdZ;
      const lateral = Math.abs(v.axis === 'ns' ? dxBus : dzBus);
      const clearance = (v.length + busState.halfZ * 2) * 0.5;
      if (lateral < (v.width * 0.5 + busState.halfX + 0.45) && along > 0 && along < clearance + 13) {
        if (along < clearance + 3.2) {
          targetSpeed = 0;
          v.braking = true;
        } else {
          targetSpeed = Math.min(targetSpeed, Math.max(0, (along - clearance) * 0.9));
          v.braking = true;
        }
      }

      // 4. Accelerate / Brake smoothly
      if (v.speed < targetSpeed) {
        v.speed = Math.min(targetSpeed, v.speed + 5.8 * dt);
      } else {
        v.speed = Math.max(targetSpeed, v.speed - 11.5 * dt);
      }

      // 5. Move along lane & wrap smoothly
      v.progress += v.speed * v.dir * dt;
      if (v.dir === 1 && v.progress > v.maxCoord) {
        v.progress = v.minCoord;
      } else if (v.dir === -1 && v.progress < v.minCoord) {
        v.progress = v.maxCoord;
      }

      v.x = v.axis === 'ns' ? v.laneCoord : v.progress;
      v.z = v.axis === 'ns' ? v.progress : v.laneCoord;
      const surfY = roadSurfaceHeightAt(v.x, v.z);
      v.mesh.position.set(v.x, surfY, v.z);

      // Spin wheels
      const wSpin = v.speed * dt * 2.2;
      for (let w = 0; w < v.wheels.length; w++) {
        v.wheels[w].rotation.x -= wSpin;
      }

      // Lights & emergency ambulance sirens
      v.brakeMat.emissiveIntensity = v.braking ? 3.0 : 0.25;
      v.headMat.emissiveIntensity = nightMode ? 2.4 : 0.35;
      if (v.sirenRed && v.sirenBlue) {
        const flash = Math.floor(timeSec * 6) % 2 === 0;
        v.sirenRed.emissiveIntensity = flash ? 3.2 : 0.15;
        v.sirenBlue.emissiveIntensity = flash ? 0.15 : 3.2;
      }

      // 6. Bus vs Traffic Vehicle Collision & FAIR RESPONSIBILITY SYSTEM
      const distX = Math.abs(busState.x - v.x);
      const distZ = Math.abs(busState.z - v.z);
      const hitDistX = v.axis === 'ns' ? v.width * 0.5 + busState.halfX : v.length * 0.5 + busState.halfX;
      const hitDistZ = v.axis === 'ns' ? v.length * 0.5 + busState.halfZ : v.width * 0.5 + busState.halfZ;
      if (distX < hitDistX * 0.86 && distZ < hitDistZ * 0.86 && v.hitCooldown <= 0) {
        v.hitCooldown = 2.2;
        const busAbsSpeed = Math.abs(busState.speedMs);
        const busFwdX = -Math.sin(busState.yaw);
        const busFwdZ = -Math.cos(busState.yaw);
        // Dot product tells if player bus was driving INTO the vehicle vs vehicle hitting stopped bus
        const toTrafficX = v.x - busState.x;
        const toTrafficZ = v.z - busState.z;
        const normLen = Math.hypot(toTrafficX, toTrafficZ) || 1;
        const busApproachDot = (busFwdX * toTrafficX + busFwdZ * toTrafficZ) / normLen;
        const busMovingToward = busAbsSpeed > 1.3 && busApproachDot * Math.sign(busState.speedMs || 1) > 0.25;

        // Check if AI vehicle rear-ended or rammed a stationary/slow player bus
        const aiSpeed = v.speed;
        const playerStationary = busAbsSpeed < 0.9;
        const playerResponsible = !playerStationary && (busMovingToward || busAbsSpeed > aiSpeed + 2.2);

        const reason = playerResponsible
          ? `Collision with ${v.type.replace('_', ' ')} (at fault)`
          : `${v.type.replace('_', ' ')} hit your bus — no fine issued`;

        collisionReport = {
          vehicle: v,
          playerResponsible,
          reason,
          impactSpeed: Math.max(busAbsSpeed, aiSpeed),
        };
        // Stop AI vehicle briefly on impact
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
