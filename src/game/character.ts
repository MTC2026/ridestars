import * as THREE from 'three';

export interface PlayerCharacter {
  root: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  walkCycle: number;
  animate: (speed: number, running: boolean, dt: number) => void;
}

/**
 * Builds an articulated Kerala bus driver / explorer human figure with animated limbs.
 */
export function createHumanFigure(
  shirtColor: number,
  pantsColor: number,
  skinColor = 0xa8754e
): PlayerCharacter {
  const root = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.72 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.85 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x161412, roughness: 0.9 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x201c1a, roughness: 0.65 });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.6, 0.24), shirtMat);
  torso.position.y = 1.18;
  torso.castShadow = true;
  root.add(torso);

  // Shirt collar & badge stripe (classic Kerala khaki/blue driver uniform accent)
  const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.04), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 }));
  pocket.position.set(0.1, 1.28, -0.13);
  root.add(pocket);

  // Head + hair
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 14), skinMat);
  head.position.y = 1.66;
  head.castShadow = true;
  root.add(head);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.178, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
  hair.position.set(0, 1.69, 0.02);
  root.add(hair);

  // Articulated Arms (pivoting at shoulder)
  const makeArm = (side: -1 | 1) => {
    const ag = new THREE.Group();
    ag.position.set(side * 0.28, 1.42, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.14), shirtMat);
    sleeve.position.y = -0.12;
    ag.add(sleeve);
    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.12), skinMat);
    forearm.position.y = -0.36;
    forearm.castShadow = true;
    ag.add(forearm);
    return ag;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  root.add(leftArm, rightArm);

  // Articulated Legs (pivoting at hip)
  const makeLeg = (side: -1 | 1) => {
    const lg = new THREE.Group();
    lg.position.set(side * 0.12, 0.88, 0);
    const limb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.76, 0.16), pantsMat);
    limb.position.y = -0.38;
    limb.castShadow = true;
    lg.add(limb);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.26), shoeMat);
    shoe.position.set(0, -0.8, -0.04);
    lg.add(shoe);
    return lg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  root.add(leftLeg, rightLeg);

  let walkCycle = 0;

  return {
    root,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    walkCycle,
    animate: (speed: number, running: boolean, dt: number) => {
      if (speed > 0.15) {
        walkCycle += dt * (running ? 11.5 : 7.2);
        const amp = running ? 0.82 : 0.48;
        const swing = Math.sin(walkCycle) * amp;
        leftLeg.rotation.x = swing;
        rightLeg.rotation.x = -swing;
        leftArm.rotation.x = -swing * 0.9;
        rightArm.rotation.x = swing * 0.9;
        torso.position.y = 1.18 + Math.abs(Math.sin(walkCycle)) * 0.04;
      } else {
        // Return gently to idle stand
        leftLeg.rotation.x *= 0.85;
        rightLeg.rotation.x *= 0.85;
        leftArm.rotation.x *= 0.85;
        rightArm.rotation.x *= 0.85;
        torso.position.y = 1.18;
      }
    },
  };
}
