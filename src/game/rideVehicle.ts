import * as THREE from 'three';

export interface RideVehicleRig {
  root: THREE.Group;
  wheels: THREE.Mesh[];
  setMode: (mode: 'taxi' | 'auto') => void;
  spinWheels: (deltaRad: number) => void;
  dispose: () => void;
}

/**
 * Builds both a classic Kerala Taxi Sedan (white + black + glowing TAXI sign)
 * and an iconic Kerala Auto-Rickshaw (yellow + black 3-wheeler) for live map rides.
 * Local forward is -Z!
 */
export function createRideVehicleRig(): RideVehicleRig {
  const root = new THREE.Group();
  root.visible = false;

  const taxiGroup = new THREE.Group();
  const autoGroup = new THREE.Group();
  const taxiWheels: THREE.Mesh[] = [];
  const autoWheels: THREE.Mesh[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const tireMat = track(new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.9 }));
  const rimMat = track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7, roughness: 0.25 }));
  const glassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      roughness: 0.12,
      metalness: 0.55,
      transparent: true,
      opacity: 0.78,
    })
  );
  const headMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff5d6, emissiveIntensity: 1.6 })
  );
  const brakeMat = track(
    new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 0.8 })
  );

  // ---------- 1. KERALA TAXI SEDAN (₹5) ----------
  const whiteMat = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.25 }));
  const blackMat = track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45 }));
  const yellowSignMat = track(
    new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 1.3 })
  );

  const tLower = new THREE.Mesh(track(new THREE.BoxGeometry(1.9, 0.72, 4.4)), whiteMat);
  tLower.position.y = 0.72;
  taxiGroup.add(tLower);
  const tStripe = new THREE.Mesh(track(new THREE.BoxGeometry(1.94, 0.18, 4.42)), yellowSignMat);
  tStripe.position.y = 0.68;
  taxiGroup.add(tStripe);
  const tCabin = new THREE.Mesh(track(new THREE.BoxGeometry(1.68, 0.68, 2.3)), whiteMat);
  tCabin.position.set(0, 1.38, 0.12);
  taxiGroup.add(tCabin);
  const tWindshield = new THREE.Mesh(track(new THREE.BoxGeometry(1.56, 0.54, 0.08)), glassMat);
  tWindshield.position.set(0, 1.36, -1.04);
  taxiGroup.add(tWindshield);
  const tRearWin = new THREE.Mesh(track(new THREE.BoxGeometry(1.54, 0.5, 0.08)), glassMat);
  tRearWin.position.set(0, 1.36, 1.28);
  taxiGroup.add(tRearWin);
  // Visible passenger silhouette inside cabin
  const paxHead = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.18, 8, 8)),
    track(new THREE.MeshStandardMaterial({ color: 0xc28b63, roughness: 0.7 }))
  );
  paxHead.position.set(-0.36, 1.34, 0.42);
  taxiGroup.add(paxHead);
  // Glowing roof TAXI dome
  const tSignBase = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.24, 0.34)), yellowSignMat);
  tSignBase.position.set(0, 1.84, -0.1);
  taxiGroup.add(tSignBase);
  const tBumpF = new THREE.Mesh(track(new THREE.BoxGeometry(1.94, 0.2, 0.18)), blackMat);
  tBumpF.position.set(0, 0.44, -2.22);
  taxiGroup.add(tBumpF);
  const tBumpR = tBumpF.clone();
  tBumpR.position.z = 2.22;
  taxiGroup.add(tBumpR);
  // Lights
  const hlGeo = track(new THREE.BoxGeometry(0.32, 0.15, 0.06));
  for (const sx of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(hlGeo, headMat);
    hl.position.set(sx, 0.78, -2.21);
    taxiGroup.add(hl);
    const bl = new THREE.Mesh(hlGeo, brakeMat);
    bl.position.set(sx, 0.82, 2.21);
    taxiGroup.add(bl);
  }
  // Wheels
  const tWheelGeo = track(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12));
  tWheelGeo.rotateZ(Math.PI / 2);
  const tRimGeo = track(new THREE.CylinderGeometry(0.2, 0.2, 0.24, 8));
  tRimGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [
    [-0.94, -1.36],
    [0.94, -1.36],
    [-0.94, 1.36],
    [0.94, 1.36],
  ]) {
    const w = new THREE.Mesh(tWheelGeo, tireMat);
    w.position.set(wx, 0.36, wz);
    const r = new THREE.Mesh(tRimGeo, rimMat);
    w.add(r);
    taxiGroup.add(w);
    taxiWheels.push(w);
  }

  // ---------- 2. KERALA AUTO-RICKSHAW (₹3) ----------
  const autoYellow = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 }));
  const aBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.36, 0.72, 2.65)), blackMat);
  aBase.position.y = 0.6;
  autoGroup.add(aBase);
  const aCanopy = new THREE.Mesh(track(new THREE.BoxGeometry(1.34, 0.92, 2.15)), autoYellow);
  aCanopy.position.set(0, 1.4, 0.16);
  autoGroup.add(aCanopy);
  const aRoof = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.12, 2.22)), blackMat);
  aRoof.position.set(0, 1.9, 0.16);
  autoGroup.add(aRoof);
  const aWs = new THREE.Mesh(track(new THREE.BoxGeometry(1.12, 0.56, 0.06)), glassMat);
  aWs.position.set(0, 1.38, -0.96);
  autoGroup.add(aWs);
  const aHl = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.16, 0.08)), headMat);
  aHl.position.set(0, 0.8, -1.33);
  autoGroup.add(aHl);
  for (const sx of [-0.46, 0.46]) {
    const aBl = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 0.14, 0.08)), brakeMat);
    aBl.position.set(sx, 0.74, 1.33);
    autoGroup.add(aBl);
  }
  const aWheelGeo = track(new THREE.CylinderGeometry(0.27, 0.27, 0.16, 10));
  aWheelGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [
    [0, -1.0],
    [-0.6, 0.82],
    [0.6, 0.82],
  ]) {
    const w = new THREE.Mesh(aWheelGeo, tireMat);
    w.position.set(wx, 0.27, wz);
    autoGroup.add(w);
    autoWheels.push(w);
  }

  root.add(taxiGroup, autoGroup);

  let activeMode: 'taxi' | 'auto' = 'taxi';
  autoGroup.visible = false;

  return {
    root,
    wheels: taxiWheels,
    setMode: (mode: 'taxi' | 'auto') => {
      activeMode = mode;
      taxiGroup.visible = mode === 'taxi';
      autoGroup.visible = mode === 'auto';
    },
    spinWheels: (deltaRad: number) => {
      const list = activeMode === 'taxi' ? taxiWheels : autoWheels;
      for (let i = 0; i < list.length; i++) {
        list[i].rotation.x -= deltaRad;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
