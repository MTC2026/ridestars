import * as THREE from 'three';
import { BUS_STOPS, groundHeightAt } from './worldData';
import { createHumanFigure, PlayerCharacter } from './character';

export interface WaitingPassenger {
  id: string;
  stopId: string;
  destStopId: string;
  figure: PlayerCharacter;
  state: 'waiting' | 'boarding' | 'onboard';
  seatIdx: number;
  fare: number;
}

const PASSENGER_COLORS = [
  0x2563eb, 0xdc2626, 0x16a34a, 0xd97706, 0x7c3aed, 0x0891b2, 0xe11d48, 0x4f46e5,
];

export class PassengerSystem {
  public readonly worldGroup = new THREE.Group();
  public readonly onboardGroup = new THREE.Group();
  public readonly waiting: WaitingPassenger[] = [];
  public onBoardCount = 0;
  public readonly maxPassengers = 24;
  private seatOccupied: boolean[] = new Array(24).fill(false);
  private onboardMeshes: THREE.Group[] = [];
  private currentDestStopId = 'kochi_north';

  constructor(private readonly seatAnchors: THREE.Vector3[]) {
    this.spawnInitialWaiting();
  }

  private spawnInitialWaiting(): void {
    let idx = 0;
    for (const stop of BUS_STOPS) {
      const count = 2 + (idx % 3); // 2 to 4 passengers waiting at each stop
      for (let i = 0; i < count; i++) {
        const destStop = BUS_STOPS[(idx + 1 + i) % BUS_STOPS.length];
        const shirt = PASSENGER_COLORS[(idx * 3 + i) % PASSENGER_COLORS.length];
        const pants = i % 2 === 0 ? 0x1e293b : 0x374151;
        const fig = createHumanFigure(shirt, pants, i % 2 === 0 ? 0xa36f4a : 0x8e5d3c);
        const sideSpread = (i - (count - 1) / 2) * 1.15;
        const px = stop.x + Math.cos(stop.rotY) * sideSpread + Math.sin(stop.rotY) * 0.4;
        const pz = stop.z - Math.sin(stop.rotY) * sideSpread + Math.cos(stop.rotY) * 0.4;
        fig.root.position.set(px, groundHeightAt(px, pz), pz);
        fig.root.rotation.y = stop.rotY + Math.PI;
        this.worldGroup.add(fig.root);

        this.waiting.push({
          id: `pax_${stop.id}_${i}`,
          stopId: stop.id,
          destStopId: destStop.id === stop.id ? BUS_STOPS[0].id : destStop.id,
          figure: fig,
          state: 'waiting',
          seatIdx: -1,
          fare: stop.fareBase + Math.floor(Math.random() * 20),
        });
      }
      idx++;
    }
  }

  public getCurrentDestinationName(): string {
    const s = BUS_STOPS.find((st) => st.id === this.currentDestStopId);
    return s ? s.name : 'Free Roam';
  }

  public getNearestStop(x: number, z: number): { id: string; name: string; dist: number } {
    let best = BUS_STOPS[0];
    let bestD = Infinity;
    for (const s of BUS_STOPS) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return { id: best.id, name: best.name, dist: bestD };
  }

  public update(
    dt: number,
    bus: {
      x: number;
      z: number;
      yaw: number;
      speedKmh: number;
      doorsOpen: boolean;
      doorWorldPos: THREE.Vector3;
    }
  ): {
    fareEarned: number;
    boarded: number;
    alighted: number;
    stopName?: string;
  } {
    let fareEarned = 0;
    let boarded = 0;
    let alighted = 0;
    let stopName: string | undefined;

    const nearest = this.getNearestStop(bus.x, bus.z);
    const stoppedAtStop = nearest.dist < 13.5 && Math.abs(bus.speedKmh) < 4.5 && bus.doorsOpen;

    // 1. Alight passengers whose destination is this stop
    if (stoppedAtStop) {
      const departing = this.waiting.filter(
        (p) => p.state === 'onboard' && p.destStopId === nearest.id
      );
      if (departing.length > 0) {
        departing.forEach((p) => {
          p.state = 'waiting';
          p.stopId = nearest.id;
          const nextDest = BUS_STOPS[(BUS_STOPS.findIndex((s) => s.id === nearest.id) + 2) % BUS_STOPS.length];
          p.destStopId = nextDest.id;
          if (p.seatIdx >= 0) this.seatOccupied[p.seatIdx] = false;
          p.seatIdx = -1;
          this.onBoardCount = Math.max(0, this.onBoardCount - 1);
          fareEarned += p.fare;
          alighted++;

          // Place back gently near stop
          const st = BUS_STOPS.find((s) => s.id === nearest.id)!;
          p.figure.root.position.set(st.x + (Math.random() - 0.5) * 3, groundHeightAt(st.x, st.z), st.z + (Math.random() - 0.5) * 2);
          p.figure.root.visible = true;
          this.worldGroup.add(p.figure.root);
        });
        this.syncOnboardMeshes();
        stopName = nearest.name;
      }

      // 2. Walk waiting passengers at this stop toward the open bus door and board!
      for (const p of this.waiting) {
        if (p.stopId !== nearest.id) continue;
        if (p.state === 'waiting' && this.onBoardCount < this.maxPassengers) {
          p.state = 'boarding';
        }
        if (p.state === 'boarding') {
          const tx = bus.doorWorldPos.x;
          const tz = bus.doorWorldPos.z;
          const dx = tx - p.figure.root.position.x;
          const dz = tz - p.figure.root.position.z;
          const d = Math.hypot(dx, dz);
          if (d < 1.15) {
            // Boarded!
            p.state = 'onboard';
            const seatIdx = this.seatOccupied.findIndex((occ) => !occ);
            p.seatIdx = seatIdx >= 0 ? seatIdx : 0;
            this.seatOccupied[p.seatIdx] = true;
            this.onBoardCount = Math.min(this.maxPassengers, this.onBoardCount + 1);
            this.currentDestStopId = p.destStopId;
            p.figure.root.visible = false;
            this.worldGroup.remove(p.figure.root);
            boarded++;
            fareEarned += Math.round(p.fare * 0.4); // Ticket issued on boarding!
            stopName = nearest.name;
            this.syncOnboardMeshes();
          } else {
            const step = 2.4 * dt;
            p.figure.root.position.x += (dx / d) * step;
            p.figure.root.position.z += (dz / d) * step;
            p.figure.root.rotation.y = Math.atan2(-dx, -dz);
            p.figure.animate(2.4, false, dt);
          }
        }
      }
    }

    return { fareEarned, boarded, alighted, stopName };
  }

  private syncOnboardMeshes(): void {
    while (this.onboardGroup.children.length > 0) {
      this.onboardGroup.remove(this.onboardGroup.children[0]);
    }
    this.onboardMeshes.length = 0;

    const count = Math.min(this.onBoardCount, this.seatAnchors.length);
    for (let i = 0; i < count; i++) {
      const anchor = this.seatAnchors[i];
      const pax = new THREE.Group();
      pax.position.copy(anchor);
      const col = PASSENGER_COLORS[i % PASSENGER_COLORS.length];
      const torso = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.48, 0.24),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 })
      );
      torso.position.y = 0.28;
      pax.add(torso);
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0x9a6a47, roughness: 0.75 })
      );
      head.position.y = 0.64;
      pax.add(head);
      this.onboardGroup.add(pax);
      this.onboardMeshes.push(pax);
    }
  }
}
