import * as THREE from 'three';
import { createAvatarFaceTexture } from './textures';
import { FlyState, JumpArc, LadderClimbState } from './types';

export interface AvatarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  dispose: () => void;
}

export interface AvatarAnimInput {
  speedXZ: number;
  vy: number;
  grounded: boolean;
  jumpArc: JumpArc | null;
  ladderClimb: LadderClimbState | null;
  flyState?: FlyState | null;
  time: number;
  dt: number;
  squashScaleY: number;
  tumbleTimer?: number;
  deathTimer?: number;
  deathDuration?: number;
  respawnFlashTimer?: number;
  speedBoostActive?: boolean;
  hoverBoardActive?: boolean;
}

/**
 * Builds a polished composite Roblox-style blocky avatar matching the reference image.
 */
export function createAvatarRig(maxAnisotropy: number): AvatarRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const clothBlack = track(
    new THREE.MeshStandardMaterial({
      color: 0x0d0f14,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );
  const clothTrim = track(
    new THREE.MeshStandardMaterial({
      color: 0x181c24,
      roughness: 0.78,
      metalness: 0.04,
    }),
  );
  const skinMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xebb999,
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  const faceTex = track(createAvatarFaceTexture(maxAnisotropy));
  const faceMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: faceTex,
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  const hairDark = track(
    new THREE.MeshStandardMaterial({
      color: 0x15100c,
      roughness: 0.82,
      metalness: 0.02,
    }),
  );
  const hairMid = track(
    new THREE.MeshStandardMaterial({
      color: 0x261c15,
      roughness: 0.78,
      metalness: 0.03,
    }),
  );
  const shoeWhite = track(
    new THREE.MeshStandardMaterial({
      color: 0xf6f8fc,
      roughness: 0.42,
      metalness: 0.04,
    }),
  );
  const shoeSole = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd2de,
      roughness: 0.68,
      metalness: 0.02,
    }),
  );

  // Legs: Y = 0.0 to 0.76
  const legGeo = track(new THREE.BoxGeometry(0.39, 0.54, 0.40));
  const shoeUpperGeo = track(new THREE.BoxGeometry(0.41, 0.16, 0.46));
  const shoeSoleGeo = track(new THREE.BoxGeometry(0.42, 0.075, 0.47));
  const shoeCollarGeo = track(new THREE.BoxGeometry(0.42, 0.05, 0.43));
  const shoeTreadGeo = track(new THREE.BoxGeometry(0.34, 0.015, 0.36));

  function buildLeg(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.21, 0.76, 0);

    const pant = new THREE.Mesh(legGeo, clothBlack);
    pant.position.set(0, -0.27, 0);
    pant.castShadow = true;
    pant.receiveShadow = true;
    pivot.add(pant);

    const collar = new THREE.Mesh(shoeCollarGeo, clothTrim);
    collar.position.set(0, -0.54, 0);
    pivot.add(collar);

    const upper = new THREE.Mesh(shoeUpperGeo, shoeWhite);
    upper.position.set(0, -0.62, -0.03);
    upper.castShadow = true;
    pivot.add(upper);

    const sole = new THREE.Mesh(shoeSoleGeo, shoeSole);
    sole.position.set(0, -0.722, -0.03);
    sole.castShadow = true;
    pivot.add(sole);

    const tread = new THREE.Mesh(shoeTreadGeo, shoeWhite);
    tread.position.set(0, -0.758, -0.02);
    pivot.add(tread);

    return pivot;
  }

  const leftLegPivot = buildLeg(-1);
  const rightLegPivot = buildLeg(1);
  bodyPivot.add(leftLegPivot, rightLegPivot);

  // Torso: Y = 0.76 to 1.52
  const torsoGeo = track(new THREE.BoxGeometry(0.84, 0.76, 0.44));
  const torso = new THREE.Mesh(torsoGeo, clothBlack);
  torso.position.set(0, 1.14, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  const hemGeo = track(new THREE.BoxGeometry(0.86, 0.08, 0.46));
  const hem = new THREE.Mesh(hemGeo, clothTrim);
  hem.position.set(0, 0.80, 0);
  bodyPivot.add(hem);

  const neckGeo = track(new THREE.CylinderGeometry(0.14, 0.16, 0.12, 12));
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 1.55, 0);
  bodyPivot.add(neck);

  // Arms: pivoted at shoulder Y = 1.44
  const sleeveGeo = track(new THREE.BoxGeometry(0.36, 0.48, 0.38));
  const cuffGeo = track(new THREE.BoxGeometry(0.37, 0.055, 0.39));
  const handGeo = track(new THREE.BoxGeometry(0.34, 0.23, 0.34));

  function buildArm(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.61, 1.44, 0);

    const sleeve = new THREE.Mesh(sleeveGeo, clothBlack);
    sleeve.position.set(0, -0.21, 0);
    sleeve.castShadow = true;
    sleeve.receiveShadow = true;
    pivot.add(sleeve);

    const cuff = new THREE.Mesh(cuffGeo, clothTrim);
    cuff.position.set(0, -0.45, 0);
    pivot.add(cuff);

    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.set(0, -0.57, 0);
    hand.castShadow = true;
    pivot.add(hand);

    return pivot;
  }

  const leftArmPivot = buildArm(-1);
  const rightArmPivot = buildArm(1);
  bodyPivot.add(leftArmPivot, rightArmPivot);

  // Head group: centered around Y = 1.80 (faces -Z forward!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0);
  bodyPivot.add(headGroup);

  const headGeo = track(new THREE.BoxGeometry(0.56, 0.54, 0.56));
  const headMaterials = [skinMat, skinMat, skinMat, skinMat, skinMat, faceMat];
  const head = new THREE.Mesh(headGeo, headMaterials);
  head.position.set(0, 0.27, 0);
  head.castShadow = true;
  head.receiveShadow = true;
  headGroup.add(head);

  const hairBaseGeo = track(new THREE.BoxGeometry(0.62, 0.26, 0.62));
  const hairBase = new THREE.Mesh(hairBaseGeo, hairDark);
  hairBase.position.set(0, 0.45, 0.02);
  hairBase.castShadow = true;
  headGroup.add(hairBase);

  const hairBackGeo = track(new THREE.BoxGeometry(0.60, 0.34, 0.22));
  const hairBack = new THREE.Mesh(hairBackGeo, hairDark);
  hairBack.position.set(0, 0.28, 0.23);
  hairBack.castShadow = true;
  headGroup.add(hairBack);

  const tuftSpecs: Array<{
    pos: [number, number, number];
    size: [number, number, number];
    rot: [number, number, number];
    mid?: boolean;
  }> = [
    { pos: [0, 0.59, 0.02], size: [0.34, 0.16, 0.36], rot: [0.12, 0.3, -0.06], mid: true },
    { pos: [-0.18, 0.56, -0.08], size: [0.24, 0.15, 0.26], rot: [-0.18, -0.25, 0.25] },
    { pos: [0.19, 0.56, -0.04], size: [0.24, 0.15, 0.28], rot: [-0.15, 0.35, -0.28], mid: true },
    { pos: [0.06, 0.58, 0.20], size: [0.26, 0.18, 0.22], rot: [0.38, 0.18, -0.1] },
    { pos: [-0.15, 0.52, 0.22], size: [0.24, 0.20, 0.20], rot: [0.42, -0.32, 0.18], mid: true },
    { pos: [0.18, 0.36, 0.29], size: [0.20, 0.26, 0.18], rot: [0.28, 0.22, -0.26] },
    { pos: [-0.16, 0.34, 0.30], size: [0.22, 0.24, 0.18], rot: [0.25, -0.18, 0.28], mid: true },
    { pos: [0.02, 0.24, 0.31], size: [0.22, 0.22, 0.16], rot: [0.34, 0.08, 0.1] },
    { pos: [0.24, 0.26, 0.16], size: [0.18, 0.24, 0.22], rot: [0.14, 0.3, -0.28], mid: true },
    { pos: [-0.25, 0.27, 0.14], size: [0.18, 0.24, 0.22], rot: [0.12, -0.32, 0.3] },
    { pos: [-0.14, 0.45, -0.27], size: [0.22, 0.16, 0.14], rot: [-0.28, -0.2, 0.24], mid: true },
    { pos: [0.14, 0.44, -0.27], size: [0.20, 0.18, 0.14], rot: [-0.3, 0.22, -0.22] },
    { pos: [0.29, 0.38, -0.04], size: [0.14, 0.22, 0.30], rot: [0.06, 0.12, -0.18] },
    { pos: [-0.29, 0.38, -0.04], size: [0.14, 0.22, 0.30], rot: [0.06, -0.12, 0.18], mid: true },
  ];

  tuftSpecs.forEach((spec) => {
    const geo = track(new THREE.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]));
    const tuft = new THREE.Mesh(geo, spec.mid ? hairMid : hairDark);
    tuft.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    tuft.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
    tuft.castShadow = true;
    headGroup.add(tuft);
  });

  return {
    root,
    bodyPivot,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

export function updateAvatarAnimation(
  rig: AvatarRig,
  input: AvatarAnimInput,
): void {
  const {
    vy,
    grounded,
    jumpArc,
    ladderClimb,
    flyState = null,
    time,
    dt,
    squashScaleY,
    tumbleTimer = 0,
    deathTimer = 0,
    deathDuration = 0.72,
    respawnFlashTimer = 0,
    speedBoostActive = false,
    hoverBoardActive = false,
  } = input;

  const k = 1 - Math.exp(-19 * dt);

  let targetLeftLegX = 0;
  let targetRightLegX = 0;
  let targetLeftArmX = 0;
  let targetRightArmX = 0;
  let targetLeftArmZ = -0.09;
  let targetRightArmZ = 0.09;
  let targetBodyPitch = 0;
  let targetBodySpinY = 0;
  let targetBodyRollZ = 0;
  let targetBodyBob = 0;
  let targetHeadPitch = 0;
  let targetHeadYaw = 0;
  let immediateRot = false;
  let uniformScale = 1.0;

  if (deathTimer > 0) {
    // Dramatic readable death sequence: startled freeze-spin, wild flailing limbs, pop shrink at end
    const progress = 1 - Math.max(0, deathTimer) / Math.max(0.1, deathDuration);
    immediateRot = true;
    targetBodyPitch = -0.45 - progress * Math.PI * 1.85;
    targetBodySpinY = progress * Math.PI * 3.4;
    targetBodyRollZ = Math.sin(progress * Math.PI * 5) * 0.65;
    targetLeftArmX = -2.1 + Math.sin(time * 24) * 0.65;
    targetRightArmX = -2.1 - Math.sin(time * 24) * 0.65;
    targetLeftArmZ = -1.15;
    targetRightArmZ = 1.15;
    targetLeftLegX = 0.65 + Math.sin(time * 20) * 0.5;
    targetRightLegX = -0.65 - Math.sin(time * 20) * 0.5;
    targetHeadPitch = -0.35;
    // Shrink smoothly in the final 30% so player poofs out cleanly
    if (progress > 0.7) {
      const shrinkT = (progress - 0.7) / 0.3;
      uniformScale = Math.max(0.05, 1 - shrinkT * shrinkT);
    }
  } else if (ladderClimb) {
    // Smooth two-handed alternating ladder climb animation!
    if (ladderClimb.phase === 'climb') {
      const climbCycle = time * 12.5;
      const wave = Math.sin(climbCycle);
      const lift = Math.abs(Math.cos(climbCycle));
      // Opposite arms reach high & pull down onto rungs
      targetLeftArmX = -2.15 + wave * 0.65;
      targetRightArmX = -2.15 - wave * 0.65;
      targetLeftArmZ = -0.14;
      targetRightArmZ = 0.14;
      // Alternating knee lift stepping rung-by-rung
      targetLeftLegX = Math.max(0, -wave) * -0.95 + 0.12;
      targetRightLegX = Math.max(0, wave) * -0.95 + 0.12;
      targetBodyPitch = -0.12;
      targetBodyRollZ = wave * 0.06;
      targetBodyBob = lift * 0.06;
      targetHeadPitch = -0.28; // Looking up toward the top deck
    } else {
      // Smooth vault over the top lip onto the deck!
      const vu = Math.min(1, (ladderClimb.elapsed / ladderClimb.duration - 0.78) / 0.22);
      const bell = Math.sin(vu * Math.PI);
      targetBodyPitch = -0.48 * bell;
      targetLeftArmX = 0.85 * bell;
      targetRightArmX = 0.85 * bell;
      targetLeftArmZ = -0.35;
      targetRightArmZ = 0.35;
      targetLeftLegX = -0.75 * bell;
      targetRightLegX = 0.55 * bell;
      targetHeadPitch = 0.12;
    }
  } else if (flyState) {
    // Classic Iron Man flight: blast-off -> head-first horizontal jet cruise -> upright landing flare
    const p = Math.min(1, flyState.elapsed / Math.max(0.1, flyState.duration));
    if (p < 0.09) {
      const lu = p / 0.09;
      targetBodyPitch = -0.25 - lu * 0.92;
      targetHeadPitch = 0.25 + lu * 0.62;
      targetLeftArmX = 0.42 * lu;
      targetRightArmX = 0.42 * lu;
      targetLeftArmZ = -0.36;
      targetRightArmZ = 0.36;
      targetLeftLegX = 0.12;
      targetRightLegX = 0.24;
      targetBodyBob = 0.18;
    } else if (p < 0.82) {
      targetBodyPitch = -1.17;
      targetBodyRollZ = flyState.bankAngle;
      targetHeadPitch = 0.86;
      targetLeftArmX = 0.44;
      targetRightArmX = 0.44;
      targetLeftArmZ = -0.34;
      targetRightArmZ = 0.34;
      targetLeftLegX = 0.12 + Math.sin(time * 9) * 0.04;
      targetRightLegX = 0.22 - Math.sin(time * 9) * 0.04;
      targetBodyBob = 0.18 + Math.sin(time * 8.5) * 0.05;
    } else {
      const du = (p - 0.82) / 0.18;
      const smoothD = du * du * (3 - 2 * du);
      targetBodyPitch = -1.17 + smoothD * 0.92;
      targetBodyRollZ = flyState.bankAngle * (1 - smoothD);
      targetHeadPitch = 0.86 * (1 - smoothD);
      targetLeftArmX = 0.44 - smoothD * 0.95;
      targetRightArmX = 0.44 - smoothD * 0.95;
      targetLeftArmZ = -0.34 - smoothD * 0.42;
      targetRightArmZ = 0.34 + smoothD * 0.42;
      targetLeftLegX = 0.12 - smoothD * 0.62;
      targetRightLegX = 0.22 + smoothD * 0.08;
      targetBodyBob = 0.18 * (1 - smoothD);
    }
  } else if (hoverBoardActive && !tumbleTimer) {
    // Authentic sideways surfer/skater stance firmly planted on the glowing hoverboard!
    const bob = Math.sin(time * 7.5);
    const carve = jumpArc
      ? Math.sin(Math.min(1, jumpArc.elapsed / jumpArc.duration) * Math.PI)
      : 0;
    targetBodySpinY = 0.48; // Sideways boarder stance
    targetBodyRollZ = Math.sin(time * 3.8) * 0.08 + carve * 0.12;
    targetBodyPitch = jumpArc
      ? -0.22 * (1 - Math.min(1, jumpArc.elapsed / jumpArc.duration) * 1.8)
      : -0.12;
    targetBodyBob = 0.16 + bob * 0.025; // Raised cleanly to stand on hoverboard deck!
    targetLeftLegX = -0.24;
    targetRightLegX = 0.28;
    // Arms gracefully extended out for carving balance
    targetLeftArmZ = -0.95 + bob * 0.06;
    targetRightArmZ = 0.92 - bob * 0.06;
    targetLeftArmX = 0.22 + carve * 0.25;
    targetRightArmX = -0.26 - carve * 0.2;
    targetHeadYaw = -0.42; // Looking straight ahead down the course!
    targetHeadPitch = -0.05;
  } else if (jumpArc) {
    const u = Math.min(1, jumpArc.elapsed / jumpArc.duration);
    const spinEase = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) * 0.5;
    immediateRot = true;

    if (jumpArc.trick === 'superleap') {
      // Heroic JumpBoost soaring pose: fist pumped skyward, trailing leg swept back!
      const bell = Math.sin(u * Math.PI);
      targetBodyPitch = -0.24 * bell;
      targetBodySpinY = u < 0.9 ? Math.sin(u * Math.PI) * 0.22 : 0;
      targetBodyRollZ = 0.08 * bell;
      targetRightArmX = -2.45 * bell;
      targetLeftArmX = 0.95 * bell;
      targetRightArmZ = 0.28;
      targetLeftArmZ = -0.42;
      targetLeftLegX = -1.05 * bell; // Front knee tucked high
      targetRightLegX = 0.72 * bell;
      targetHeadPitch = -0.18 * bell;
    } else if (jumpArc.trick === 'frontflip') {
      targetBodyPitch = -Math.PI * 2 * spinEase;
      const tuck = Math.sin(u * Math.PI);
      targetLeftLegX = -1.22 * tuck;
      targetRightLegX = -1.08 * tuck;
      targetLeftArmX = 1.15 * tuck;
      targetRightArmX = 1.15 * tuck;
      targetLeftArmZ = -0.22;
      targetRightArmZ = 0.22;
      targetBodyBob = 0.25 * tuck;
    } else if (jumpArc.trick === 'spin360') {
      targetBodySpinY = Math.PI * 2 * spinEase;
      const flare = Math.sin(u * Math.PI);
      targetBodyPitch = -0.2 * flare;
      targetLeftLegX = 0.68 * flare;
      targetRightLegX = -0.92 * flare;
      targetLeftArmX = 0.35 * flare;
      targetRightArmX = -0.35 * flare;
      targetLeftArmZ = -0.78 * flare - 0.12;
      targetRightArmZ = 0.78 * flare + 0.12;
    } else if (jumpArc.trick === 'corkscrew') {
      targetBodyPitch = -Math.PI * 2 * spinEase;
      targetBodySpinY = Math.PI * 2 * spinEase;
      targetBodyRollZ = Math.sin(u * Math.PI) * 0.3;
      targetLeftLegX = -0.95 * Math.sin(u * Math.PI);
      targetRightLegX = 0.65 * Math.sin(u * Math.PI);
      targetLeftArmZ = -0.88;
      targetRightArmZ = 0.88;
      targetLeftArmX = 0.55;
      targetRightArmX = -0.45;
      targetBodyBob = 0.22 * Math.sin(u * Math.PI);
    } else {
      // Smooth athletic parkour stride leap
      const arcBell = Math.sin(u * Math.PI);
      targetRightLegX = -0.92 * arcBell + (1 - arcBell) * 0.1;
      targetLeftLegX = 1.02 * arcBell;
      targetLeftArmX = 0.88 * arcBell;
      targetRightArmX = -1.08 * arcBell;
      targetLeftArmZ = -0.38;
      targetRightArmZ = 0.32;
      targetBodyPitch = -0.26 * arcBell;
      targetBodyRollZ = 0.1 * arcBell;
    }
  } else if (tumbleTimer > 0) {
    // Blasted by TNT / Meteor / Drone: dramatic mid-air ragdoll tumble!
    immediateRot = true;
    targetBodyPitch = time * 11.2;
    targetBodySpinY = time * 8.0;
    targetBodyRollZ = Math.sin(time * 9.5) * 1.05;
    targetLeftArmX = -1.8 + Math.sin(time * 16) * 0.6;
    targetRightArmX = -1.6 - Math.sin(time * 16) * 0.6;
    targetLeftArmZ = -1.05;
    targetRightArmZ = 1.05;
    targetLeftLegX = Math.sin(time * 14) * 0.9;
    targetRightLegX = -Math.sin(time * 14) * 0.9;
  } else if (!grounded) {
    // Expressive freefall pose if missing a tile
    targetRightLegX = 0.35;
    targetLeftLegX = -0.45;
    targetLeftArmX = -0.65 + Math.sin(time * 16) * 0.25;
    targetRightArmX = -0.65 - Math.sin(time * 16) * 0.25;
    targetLeftArmZ = -0.85;
    targetRightArmZ = 0.85;
    targetBodyPitch = Math.max(-0.42, vy * 0.015);
  } else {
    // Smooth energized idle/ready bounce between auto-jumps (sprint lean during speedboost!)
    const freq = speedBoostActive ? 11.5 : 4.2;
    const cycle = Math.sin(time * freq);
    targetBodyBob = Math.abs(cycle) * (speedBoostActive ? 0.055 : 0.032);
    targetBodyPitch = speedBoostActive ? -0.24 : -0.05;
    targetLeftArmZ = -0.14 - Math.abs(cycle) * 0.03;
    targetRightArmZ = 0.14 + Math.abs(cycle) * 0.03;
    const swing = speedBoostActive ? 0.42 : 0.12;
    targetLeftArmX = cycle * swing;
    targetRightArmX = -cycle * swing;
    targetLeftLegX = -cycle * (swing * 0.85);
    targetRightLegX = cycle * (swing * 0.85);
  }

  rig.leftLegPivot.rotation.x += (targetLeftLegX - rig.leftLegPivot.rotation.x) * k;
  rig.rightLegPivot.rotation.x += (targetRightLegX - rig.rightLegPivot.rotation.x) * k;
  rig.leftArmPivot.rotation.x += (targetLeftArmX - rig.leftArmPivot.rotation.x) * k;
  rig.rightArmPivot.rotation.x += (targetRightArmX - rig.rightArmPivot.rotation.x) * k;
  rig.leftArmPivot.rotation.z += (targetLeftArmZ - rig.leftArmPivot.rotation.z) * k;
  rig.rightArmPivot.rotation.z += (targetRightArmZ - rig.rightArmPivot.rotation.z) * k;
  rig.headGroup.rotation.x += (targetHeadPitch - rig.headGroup.rotation.x) * k;
  rig.headGroup.rotation.y += (targetHeadYaw - rig.headGroup.rotation.y) * k;

  if (immediateRot) {
    rig.bodyPivot.rotation.x = targetBodyPitch;
    rig.bodyPivot.rotation.y = targetBodySpinY;
    rig.bodyPivot.rotation.z = targetBodyRollZ;
    rig.bodyPivot.position.y = targetBodyBob;
  } else {
    rig.bodyPivot.rotation.x += (targetBodyPitch - rig.bodyPivot.rotation.x) * k;
    rig.bodyPivot.rotation.y += (targetBodySpinY - rig.bodyPivot.rotation.y) * k;
    rig.bodyPivot.rotation.z += (targetBodyRollZ - rig.bodyPivot.rotation.z) * k;
    rig.bodyPivot.position.y += (targetBodyBob - rig.bodyPivot.position.y) * k;
  }

  if (respawnFlashTimer > 0) {
    const rt = 1 - Math.min(1, respawnFlashTimer / 0.55);
    const bounce = 0.45 + 0.55 * (1 - Math.pow(1 - rt, 3));
    uniformScale *= bounce;
  }

  const invSqrt = 1 / Math.sqrt(Math.max(0.45, squashScaleY));
  rig.bodyPivot.scale.set(invSqrt * uniformScale, squashScaleY * uniformScale, invSqrt * uniformScale);
}
