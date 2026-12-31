import { getPlatformBySeq } from './course';
import {
  CourseDef,
  InputState,
  JumpArc,
  JumpTrick,
  PHYSICS,
  PhysicsEvent,
  PlatformDef,
  PlayerState,
  SpinnerHazard,
  Vec3,
} from './types';

export interface PlatformPose {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  solid: boolean;
  warning: boolean;
  opacity: number;
}

const _poseScratch: PlatformPose = {
  x: 0,
  y: 0,
  z: 0,
  dx: 0,
  dy: 0,
  dz: 0,
  solid: true,
  warning: false,
  opacity: 1,
};

/**
 * Zero-allocation platform pose evaluator for hot loops and render ticks.
 */
export function evaluatePlatformPoseInto(
  p: PlatformDef,
  time: number,
  out: PlatformPose,
  prevTime?: number,
): PlatformPose {
  let x = p.position.x;
  let y = p.position.y;
  let z = p.position.z;
  let dx = 0;
  let dy = 0;
  let dz = 0;

  if (p.moving) {
    const { axis, amplitude, speed, phase } = p.moving;
    const offsetNow = Math.sin(time * speed + phase) * amplitude;
    const offsetPrev =
      prevTime !== undefined
        ? Math.sin(prevTime * speed + phase) * amplitude
        : offsetNow;
    const delta = offsetNow - offsetPrev;

    if (axis === 'x') {
      x += offsetNow;
      dx = delta;
    } else if (axis === 'y') {
      y += offsetNow;
      dy = delta;
    } else {
      z += offsetNow;
      dz = delta;
    }
  }

  let solid = true;
  let warning = false;
  let opacity = 1;

  if (p.blink) {
    const { period, phase, solidRatio } = p.blink;
    const cycle = (((time + phase) % period) + period) % period;
    const t = cycle / period;
    if (t < solidRatio) {
      solid = true;
      const warnStart = Math.max(0, solidRatio - 0.24);
      if (t >= warnStart) {
        warning = true;
        const pulse = Math.sin((t - warnStart) * 38) * 0.5 + 0.5;
        opacity = 0.55 + pulse * 0.45;
      }
    } else {
      solid = false;
      warning = false;
      opacity = 0.14;
    }
  }

  out.x = x;
  out.y = y;
  out.z = z;
  out.dx = dx;
  out.dy = dy;
  out.dz = dz;
  out.solid = solid;
  out.warning = warning;
  out.opacity = opacity;
  return out;
}

export function evaluatePlatformPose(
  p: PlatformDef,
  time: number,
  prevTime?: number,
): PlatformPose {
  return evaluatePlatformPoseInto(
    p,
    time,
    { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, solid: true, warning: false, opacity: 1 },
    prevTime,
  );
}

export function computeLookYaw(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  fallback = 0,
): number {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  if (Math.hypot(dx, dz) < 0.05) return fallback;
  return Math.atan2(-dx, -dz);
}

export interface CameraAim {
  yaw: number;
  pitch: number;
  aimX: number;
  aimY: number;
  aimZ: number;
}

export function computeCameraAim(
  player: PlayerState,
  course: CourseDef,
  fallbackYaw: number,
): CameraAim {
  let aimX = player.x - Math.sin(fallbackYaw) * 8;
  let aimY = player.y;
  let aimZ = player.z - Math.cos(fallbackYaw) * 8;

  if (player.ladderClimb) {
    const climb = player.ladderClimb;
    const fx = -Math.sin(climb.facingYaw);
    const fz = -Math.cos(climb.facingYaw);
    return {
      yaw: climb.facingYaw,
      pitch: 0.12,
      aimX: climb.exitX + fx * 1.5,
      aimY: climb.topY + 0.8,
      aimZ: climb.exitZ + fz * 1.5,
    };
  }

  if (player.flyState) {
    const fly = player.flyState;
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    if (fly.landingSeq !== null) {
      const yaw = computeLookYaw(player.x, player.z, fly.landingTargetX, fly.landingTargetZ, player.yaw);
      return {
        yaw,
        pitch: 0.24,
        aimX: fly.landingTargetX,
        aimY: fly.landingTargetY + 0.5,
        aimZ: fly.landingTargetZ,
      };
    }
    const nextPlat = getPlatformBySeq(course, player.currentPlatformIndex + 1);
    const targetX = nextPlat ? nextPlat.position.x : player.x + fx * 8;
    const targetY = nextPlat ? nextPlat.position.y + nextPlat.size.y * 0.5 : player.y;
    const targetZ = nextPlat ? nextPlat.position.z : player.z + fz * 8;
    const yaw = computeLookYaw(player.x, player.z, targetX, targetZ, fallbackYaw);
    return {
      yaw,
      pitch: 0.22,
      aimX: targetX,
      aimY: Math.max(player.y - 1.5, targetY + 1.0),
      aimZ: targetZ,
    };
  }

  if (player.jumpArc) {
    const arc = player.jumpArc;
    const u = Math.min(1, arc.elapsed / arc.duration);
    const afterPlat = getPlatformBySeq(course, arc.targetPlatformIndex + 1);

    const blendNext = afterPlat && u > 0.48 ? (u - 0.48) * 2 * 0.65 : 0;
    const nextX = afterPlat ? afterPlat.position.x : arc.targetX;
    const nextY = afterPlat
      ? afterPlat.position.y + afterPlat.size.y * 0.5
      : arc.targetY;
    const nextZ = afterPlat ? afterPlat.position.z : arc.targetZ;

    aimX = arc.targetX + (nextX - arc.targetX) * blendNext;
    aimY = arc.targetY + (nextY - arc.targetY) * blendNext;
    aimZ = arc.targetZ + (nextZ - arc.targetZ) * blendNext;
  } else {
    const nextPlat = getPlatformBySeq(course, player.currentPlatformIndex + 1);
    if (nextPlat) {
      aimX = nextPlat.position.x;
      aimY = nextPlat.position.y + nextPlat.size.y * 0.5;
      aimZ = nextPlat.position.z;
    }
  }

  const yaw = computeLookYaw(player.x, player.z, aimX, aimZ, fallbackYaw);
  const distXZ = Math.max(4, Math.hypot(aimX - player.x, aimZ - player.z));
  const slope = (aimY - player.y) / distXZ;
  const pitch = Math.max(0.12, Math.min(0.32, 0.24 - slope * 0.28));

  return { yaw, pitch, aimX, aimY, aimZ };
}

function findNextCheckpointSeq(course: CourseDef, fromSeq: number): number {
  const startIdx = Math.max(0, fromSeq - course.startSeqIndex);
  for (let i = startIdx; i < course.platforms.length; i++) {
    const p = course.platforms[i];
    if (p.seqIndex > fromSeq && p.kind === 'checkpoint') {
      return p.seqIndex;
    }
  }
  return fromSeq + 9;
}

export function createInitialPlayerState(course: CourseDef): PlayerState {
  const spawn = course.platforms[0];
  const next = course.platforms[1] ?? spawn;
  const spawnTop = spawn.position.y + spawn.size.y * 0.5;
  const startPos: Vec3 = {
    x: spawn.position.x,
    y: spawnTop,
    z: spawn.position.z + 1.0,
  };
  const initialYaw = computeLookYaw(
    startPos.x,
    startPos.z,
    next.position.x,
    next.position.z,
    spawn.portalYaw ?? 0,
  );
  const stageEndSeq = findNextCheckpointSeq(course, spawn.seqIndex);

  return {
    x: startPos.x,
    y: startPos.y,
    z: startPos.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: initialYaw,
    grounded: true,
    groundPlatformId: spawn.id,
    currentPlatformIndex: spawn.seqIndex,
    jumpArc: null,
    ladderClimb: null,
    flyState: null,
    jumpCount: 0,
    jumpBufferTimer: 0,
    checkpointIndex: 0,
    checkpointPlatformIndex: spawn.seqIndex,
    checkpointPos: { ...startPos },
    checkpointYaw: initialYaw,
    stage: 1,
    stageName: course.stageNames[0] ?? 'Crimson Start',
    stageStartSeq: spawn.seqIndex,
    stageEndSeq,
    falls: 0,
    maxSeqReached: spawn.seqIndex,
    maxProgress: 0,
    elapsedTime: 0,
    finished: false,
    distanceTraveled: 0,
    lastLandingSpeed: 0,
    lastEvent: null,
    hitInvulnTimer: 0,
    speedBoostTimer: 0,
    hoverBoardTimer: 0,
    jumpBoostTimer: 0,
    shieldTimer: 0,
    flyTimer: 0,
    tumbleTimer: 0,
    deathTimer: 0,
    deathDuration: 0.72,
    deathCause: null,
    respawnFlashTimer: 0,
  };
}

export function activateIronManFlight(state: PlayerState, duration = 5.0): void {
  state.jumpArc = null;
  state.ladderClimb = null;
  state.tumbleTimer = 0;
  state.grounded = false;
  state.groundPlatformId = null;
  state.flyTimer = duration;
  state.vy = 8.0;
  state.flyState = {
    elapsed: 0,
    duration,
    cruiseAltOffset: 4.4,
    bankAngle: 0,
    landingSeq: null,
    landingStartX: state.x,
    landingStartY: state.y,
    landingStartZ: state.z,
    landingTargetX: state.x,
    landingTargetY: state.y,
    landingTargetZ: state.z,
  };
}

export function respawnPlayer(state: PlayerState, course: CourseDef): PhysicsEvent {
  const cpPlat =
    getPlatformBySeq(course, state.checkpointPlatformIndex) ?? course.platforms[0];
  const nextPlat = getPlatformBySeq(course, cpPlat.seqIndex + 1) ?? cpPlat;
  const topY = cpPlat.position.y + cpPlat.size.y * 0.5;

  state.x = cpPlat.position.x;
  state.y = topY;
  state.z = cpPlat.position.z;
  state.vx = 0;
  state.vy = 0;
  state.vz = 0;
  state.yaw = computeLookYaw(
    state.x,
    state.z,
    nextPlat.position.x,
    nextPlat.position.z,
    state.checkpointYaw,
  );
  state.grounded = true;
  state.groundPlatformId = cpPlat.id;
  state.currentPlatformIndex = cpPlat.seqIndex;
  state.jumpArc = null;
  state.ladderClimb = null;
  state.flyState = null;
  state.jumpBufferTimer = 0;
  state.falls += 1;
  state.hitInvulnTimer = 0.75;
  state.speedBoostTimer = 0;
  state.hoverBoardTimer = 0;
  state.jumpBoostTimer = 0;
  state.shieldTimer = 0;
  state.flyTimer = 0;
  state.tumbleTimer = 0;
  state.deathTimer = 0;
  state.deathCause = null;
  state.respawnFlashTimer = 0.55;

  const ev: PhysicsEvent = {
    type: 'respawn',
    stage: state.stage,
    x: state.x,
    y: state.y,
    z: state.z,
  };
  state.lastEvent = ev;
  return ev;
}

export function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function checkSpinnerCollision(
  player: PlayerState,
  hazard: SpinnerHazard,
  time: number,
): boolean {
  const barY = hazard.pivot.y + hazard.heightOffset;
  const playerBottom = player.y;
  const playerTop = player.y + PHYSICS.PLAYER_HEIGHT;
  const halfT = hazard.thickness * 0.5;

  if (playerTop < barY - halfT || playerBottom > barY + halfT) {
    return false;
  }

  const angle = hazard.phase + time * hazard.speed;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const rx = player.x - hazard.pivot.x;
  const rz = player.z - hazard.pivot.z;

  const localX = rx * cos - rz * sin;
  const localZ = rx * sin + rz * cos;

  const halfLen = hazard.length * 0.5;
  const pad = PHYSICS.PLAYER_HALF_W * 0.68;
  return Math.abs(localX) <= halfLen + pad && Math.abs(localZ) <= halfT + pad;
}

export function computeStageProgress(
  player: PlayerState,
  _course: CourseDef,
): number {
  const span = Math.max(1, player.stageEndSeq - player.stageStartSeq);
  const done = Math.max(0, player.currentPlatformIndex - player.stageStartSeq);
  return Math.max(0, Math.min(100, Math.round((done / span) * 100)));
}

const TRICK_CYCLE: JumpTrick[] = ['stride', 'frontflip', 'spin360'];

export function estimateJumpDuration(
  fromX: number,
  fromY: number,
  fromZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  speedBoostActive: boolean,
  isBounce = false,
  skipCount = 0,
): number {
  const distXZ = Math.hypot(targetX - fromX, targetZ - fromZ);
  const dy = targetY - fromY;
  const baseDuration = isBounce
    ? Math.max(0.54, Math.min(0.76, 0.42 + distXZ * 0.028))
    : Math.max(
        0.38,
        Math.min(0.84, 0.32 + distXZ * 0.023 + Math.max(0, dy) * 0.026 + skipCount * 0.07),
      );
  return speedBoostActive ? baseDuration * 0.62 : baseDuration;
}

/**
 * Selects the next landing platform seqIndex.
 * With Jump Boost active, leaps dramatically higher and safely skips 1-2 platforms ahead
 * without overshooting checkpoints or vertical ladders!
 */
export function selectJumpTargetSeq(
  state: Pick<PlayerState, 'currentPlatformIndex' | 'jumpBoostTimer'>,
  course: CourseDef,
  isBounce = false,
): number {
  const next1 = state.currentPlatformIndex + 1;
  if (isBounce || state.jumpBoostTimer <= 0) {
    return next1;
  }

  // Try skipping 2 platforms (landing on +3), then 1 platform (+2), stopping cleanly at checkpoints/ladders
  let best = next1;
  for (let step = 1; step <= 3; step++) {
    const candSeq = state.currentPlatformIndex + step;
    const cand = getPlatformBySeq(course, candSeq);
    if (!cand) break;
    best = candSeq;
    // Never jump past a checkpoint gate or climbable ladder
    if (cand.kind === 'checkpoint' || cand.kind === 'ladder') {
      break;
    }
  }
  return best;
}

/**
 * Pure auto-play decision helper: returns true when the avatar is grounded
 * and the upcoming platform will be solid and aligned on landing.
 */
export function shouldAutoJump(
  state: PlayerState,
  course: CourseDef,
  time: number,
  cooldownRemaining: number,
): boolean {
  if (
    state.finished ||
    !state.grounded ||
    state.jumpArc !== null ||
    state.ladderClimb !== null ||
    state.flyState !== null ||
    state.flyTimer > 0 ||
    state.deathTimer > 0
  ) {
    return false;
  }
  if (cooldownRemaining > 0) return false;

  const targetSeq = selectJumpTargetSeq(state, course, false);
  const nextPlat = getPlatformBySeq(course, targetSeq);
  if (!nextPlat) return false;

  // Ladders are always ready to grab and climb!
  if (nextPlat.kind === 'ladder' && nextPlat.ladder) {
    return true;
  }

  const targetX = nextPlat.position.x;
  const targetZ = nextPlat.position.z;
  const targetY = nextPlat.position.y + nextPlat.size.y * 0.5;
  const skipCount = Math.max(0, targetSeq - state.currentPlatformIndex - 1);
  const estDuration = estimateJumpDuration(
    state.x,
    state.y,
    state.z,
    targetX,
    targetY,
    targetZ,
    state.speedBoostTimer > 0 || state.hoverBoardTimer > 0,
    false,
    skipCount,
  );

  const landingPose = evaluatePlatformPoseInto(nextPlat, time + estDuration, _poseScratch);
  if (!landingPose.solid) return false;

  if (nextPlat.kind === 'moving' && nextPlat.moving) {
    const halfX = nextPlat.size.x * 0.5 + PHYSICS.PLAYER_HALF_W * 0.4;
    const halfZ = nextPlat.size.z * 0.5 + PHYSICS.PLAYER_HALF_D * 0.4;
    const alignedX = Math.abs(landingPose.x - nextPlat.position.x) <= halfX * 0.68;
    const alignedZ = Math.abs(landingPose.z - nextPlat.position.z) <= halfZ * 0.68;
    if (!alignedX || !alignedZ) return false;
  }

  return true;
}

function buildNextJumpArc(
  state: PlayerState,
  course: CourseDef,
  time: number,
  isBounce: boolean,
): JumpArc | null {
  const targetSeq = selectJumpTargetSeq(state, course, isBounce);
  const targetPlat = getPlatformBySeq(course, targetSeq);
  if (!targetPlat) return null;

  const skipCount = Math.max(0, targetSeq - state.currentPlatformIndex - 1);
  const pose = evaluatePlatformPoseInto(targetPlat, time, _poseScratch);

  // If targeting a vertical Sky Ladder, hop neatly onto its bottom rung!
  let targetX: number;
  let targetY: number;
  let targetZ: number;
  if (targetPlat.kind === 'ladder' && targetPlat.ladder) {
    targetX = targetPlat.ladder.footX;
    targetY = targetPlat.ladder.bottomY;
    targetZ = targetPlat.ladder.footZ;
  } else {
    targetX =
      targetPlat.kind === 'moving' && targetPlat.moving?.axis === 'x'
        ? targetPlat.position.x
        : pose.x;
    targetZ =
      targetPlat.kind === 'moving' && targetPlat.moving?.axis === 'z'
        ? targetPlat.position.z
        : pose.z;
    targetY = pose.y + targetPlat.size.y * 0.5;
  }

  const distXZ = Math.hypot(targetX - state.x, targetZ - state.z);
  const dy = targetY - state.y;

  const isHover = state.hoverBoardTimer > 0 && !isBounce;
  const isJumpBoost = state.jumpBoostTimer > 0 && !isBounce;

  const duration = estimateJumpDuration(
    state.x,
    state.y,
    state.z,
    targetX,
    targetY,
    targetZ,
    state.speedBoostTimer > 0 || isHover,
    isBounce,
    skipCount,
  );

  const rawPeak = isBounce
    ? Math.max(4.4, Math.abs(dy) * 0.45 + 3.2)
    : isHover
      ? Math.max(0.95, Math.min(2.1, distXZ * 0.1 + Math.max(0, dy) * 0.18))
      : Math.max(1.8, distXZ * 0.22 + Math.max(0, dy) * 0.24);
  const jumpMult = isJumpBoost ? 2.25 : 1.0;
  const peakHeight = rawPeak * jumpMult;

  let trick: JumpTrick;
  if (isHover) {
    trick = 'hoverglide';
  } else if (isBounce) {
    trick = 'corkscrew';
  } else if (isJumpBoost) {
    trick = 'superleap';
  } else {
    trick = TRICK_CYCLE[state.jumpCount % TRICK_CYCLE.length];
  }

  return {
    startX: state.x,
    startY: state.y,
    startZ: state.z,
    targetX,
    targetY,
    targetZ,
    targetPlatformIndex: targetSeq,
    elapsed: 0,
    duration,
    peakHeight,
    trick,
    isBounce,
    platformsSkipped: skipCount,
  };
}

/**
 * Evaluates a smooth parabola between startY and targetY that peaks above both.
 */
export function evaluateArcY(
  startY: number,
  targetY: number,
  peakHeight: number,
  u: number,
): number {
  const linear = startY + (targetY - startY) * u;
  const apexY = Math.max(startY, targetY) + peakHeight;
  const midLinear = (startY + targetY) * 0.5;
  const arcOffset = Math.max(0.55, apexY - midLinear);
  return linear + 4 * arcOffset * u * (1 - u);
}

function finalizeCheckpoint(
  state: PlayerState,
  course: CourseDef,
  targetPlat: PlatformDef,
  targetSeq: number,
  landingTopY: number,
  events: PhysicsEvent[],
): void {
  if (
    targetPlat.kind === 'checkpoint' &&
    targetPlat.checkpointIndex !== undefined &&
    targetPlat.checkpointIndex > state.checkpointIndex
  ) {
    state.checkpointIndex = targetPlat.checkpointIndex;
    state.checkpointPlatformIndex = targetSeq;
    state.stage = targetPlat.stage;
    state.stageStartSeq = targetSeq;
    state.stageEndSeq = findNextCheckpointSeq(course, targetSeq);
    state.stageName =
      course.stageNames[targetPlat.stage - 1] ??
      targetPlat.stageName ??
      `Stage ${targetPlat.stage}`;
    state.checkpointPos = {
      x: targetPlat.position.x,
      y: landingTopY,
      z: targetPlat.position.z,
    };
    const following = getPlatformBySeq(course, targetSeq + 1) ?? targetPlat;
    state.checkpointYaw = computeLookYaw(
      targetPlat.position.x,
      targetPlat.position.z,
      following.position.x,
      following.position.z,
      state.yaw,
    );
    const cpEv: PhysicsEvent = {
      type: 'checkpoint',
      stage: targetPlat.stage,
      label: state.stageName,
      platformId: targetPlat.id,
      x: state.x,
      y: landingTopY + 2.0,
      z: state.z,
    };
    state.lastEvent = cpEv;
    events.push(cpEv);
  }
}

export function stepPlayerPhysics(
  state: PlayerState,
  course: CourseDef,
  input: InputState,
  time: number,
  rawDt: number,
): PhysicsEvent[] {
  const dt = Math.min(Math.max(rawDt, 0), PHYSICS.MAX_DT);
  const events: PhysicsEvent[] = [];
  state.lastEvent = null;

  if (state.finished || dt <= 0) {
    return events;
  }

  const prevTime = time - dt;
  state.elapsedTime += dt;
  if (state.hitInvulnTimer > 0) state.hitInvulnTimer = Math.max(0, state.hitInvulnTimer - dt);
  if (state.speedBoostTimer > 0) state.speedBoostTimer = Math.max(0, state.speedBoostTimer - dt);
  if (state.hoverBoardTimer > 0) state.hoverBoardTimer = Math.max(0, state.hoverBoardTimer - dt);
  if (state.jumpBoostTimer > 0) state.jumpBoostTimer = Math.max(0, state.jumpBoostTimer - dt);
  if (state.shieldTimer > 0) state.shieldTimer = Math.max(0, state.shieldTimer - dt);
  if (state.tumbleTimer > 0) state.tumbleTimer = Math.max(0, state.tumbleTimer - dt);
  if (state.respawnFlashTimer > 0) {
    state.respawnFlashTimer = Math.max(0, state.respawnFlashTimer - dt);
  }

  // Handle dramatic death animation countdown before smooth respawn
  if (state.deathTimer > 0) {
    state.deathTimer = Math.max(0, state.deathTimer - dt);
    state.vy -= PHYSICS.GRAVITY * 0.25 * dt;
    state.y += state.vy * dt * 0.28;
    state.x += state.vx * dt * 0.22;
    state.z += state.vz * dt * 0.22;
    if (state.deathTimer <= 0) {
      events.push(respawnPlayer(state, course));
    }
    return events;
  }

  // Iron Man 5-second flight -> supersonic cruise + smooth solid-platform landing
  if (state.flyTimer > 0 && !state.flyState) {
    activateIronManFlight(state, state.flyTimer);
  }

  if (state.flyState) {
    const fly = state.flyState;
    fly.elapsed += dt;
    state.flyTimer = Math.max(0, fly.duration - fly.elapsed);
    state.grounded = false;
    state.groundPlatformId = null;

    const landingWindow = Math.min(0.95, fly.duration * 0.28);
    const landingStartElapsed = fly.duration - landingWindow;
    const prevX = state.x;
    const prevY = state.y;
    const prevZ = state.z;

    if (fly.elapsed < landingStartElapsed) {
      // Cruise phase: follow upcoming platforms smoothly through the sky
      const aheadPlat =
        getPlatformBySeq(course, state.currentPlatformIndex + 1) ??
        course.platforms[course.platforms.length - 1];

      if (aheadPlat) {
        const wx =
          aheadPlat.kind === 'ladder' && aheadPlat.ladder
            ? aheadPlat.ladder.exitX
            : aheadPlat.position.x;
        const wz =
          aheadPlat.kind === 'ladder' && aheadPlat.ladder
            ? aheadPlat.ladder.exitZ
            : aheadPlat.position.z;
        const wyTop =
          aheadPlat.kind === 'ladder' && aheadPlat.ladder
            ? aheadPlat.ladder.topY
            : aheadPlat.position.y + aheadPlat.size.y * 0.5;

        const targetYaw = computeLookYaw(state.x, state.z, wx, wz, state.yaw);
        const yawDelta = shortestAngleDelta(state.yaw, targetYaw);
        state.yaw += yawDelta * (1 - Math.exp(-9.5 * dt));

        const targetBank = Math.max(-0.55, Math.min(0.55, -yawDelta * 0.85));
        fly.bankAngle += (targetBank - fly.bankAngle) * (1 - Math.exp(-10 * dt));

        const takeoffU = Math.min(1, fly.elapsed / 0.45);
        const speed = 9.5 + 9.0 * takeoffU;
        const dx = wx - state.x;
        const dz = wz - state.z;
        const distXZ = Math.hypot(dx, dz);
        const stepDist = speed * dt;

        if (distXZ > 0.05) {
          const dirX = dx / distXZ;
          const dirZ = dz / distXZ;
          const headX = -Math.sin(state.yaw);
          const headZ = -Math.cos(state.yaw);
          const moveX = headX * 0.65 + dirX * 0.35;
          const moveZ = headZ * 0.65 + dirZ * 0.35;
          const norm = Math.hypot(moveX, moveZ) || 1;
          state.x += (moveX / norm) * stepDist;
          state.z += (moveZ / norm) * stepDist;
        }

        const desiredY = wyTop + fly.cruiseAltOffset + Math.sin(fly.elapsed * 3.1) * 0.35;
        const altBlend = 1 - Math.exp((takeoffU < 1 ? -7.2 : -5.4) * dt);
        state.y += (desiredY - state.y) * altBlend;
        if (fly.elapsed > 0.18 && state.y < wyTop + 1.8) {
          state.y = wyTop + 1.8;
        }

        const newDistXZ = Math.hypot(wx - state.x, wz - state.z);
        if (newDistXZ < Math.max(2.1, stepDist * 1.4)) {
          state.currentPlatformIndex = aheadPlat.seqIndex;
          state.maxSeqReached = Math.max(state.maxSeqReached, aheadPlat.seqIndex);
          state.stage = Math.max(state.stage, aheadPlat.stage);
          state.stageName =
            course.stageNames[state.stage - 1] ?? aheadPlat.stageName ?? state.stageName;
          finalizeCheckpoint(state, course, aheadPlat, aheadPlat.seqIndex, wyTop, events);
        }
      }
    } else {
      // Landing descent phase: pick a guaranteed solid platform ahead and descend smoothly onto its deck
      if (fly.landingSeq === null) {
        let chosen: PlatformDef | undefined;
        for (let step = 1; step <= 4; step++) {
          const cand = getPlatformBySeq(course, state.currentPlatformIndex + step);
          if (!cand) break;
          if (!chosen) chosen = cand;
          if (!cand.blink && cand.kind !== 'bounce') {
            chosen = cand;
            break;
          }
        }
        if (!chosen) {
          chosen =
            getPlatformBySeq(course, state.currentPlatformIndex) ??
            course.platforms[course.platforms.length - 1];
        }

        fly.landingSeq = chosen.seqIndex;
        fly.landingStartX = state.x;
        fly.landingStartY = state.y;
        fly.landingStartZ = state.z;
        if (chosen.kind === 'ladder' && chosen.ladder) {
          fly.landingTargetX = chosen.ladder.exitX;
          fly.landingTargetY = chosen.ladder.topY;
          fly.landingTargetZ = chosen.ladder.exitZ;
        } else {
          const landPose = evaluatePlatformPoseInto(
            chosen,
            time + Math.max(0.05, fly.duration - fly.elapsed),
            _poseScratch,
          );
          fly.landingTargetX = chosen.moving?.axis === 'x' ? chosen.position.x : landPose.x;
          fly.landingTargetY = landPose.y + chosen.size.y * 0.5;
          fly.landingTargetZ = chosen.moving?.axis === 'z' ? chosen.position.z : landPose.z;
        }
      }

      const u = Math.min(1, (fly.elapsed - landingStartElapsed) / Math.max(0.05, landingWindow));
      const easeXZ = 1 - Math.pow(1 - u, 2.0);
      const easeY = u * u * (3 - 2 * u);
      state.x = fly.landingStartX + (fly.landingTargetX - fly.landingStartX) * easeXZ;
      state.z = fly.landingStartZ + (fly.landingTargetZ - fly.landingStartZ) * easeXZ;
      state.y = fly.landingStartY + (fly.landingTargetY - fly.landingStartY) * easeY;

      const targetYaw = computeLookYaw(
        state.x,
        state.z,
        fly.landingTargetX,
        fly.landingTargetZ,
        state.yaw,
      );
      state.yaw += shortestAngleDelta(state.yaw, targetYaw) * (1 - Math.exp(-10 * dt));
      fly.bankAngle += (0 - fly.bankAngle) * (1 - Math.exp(-12 * dt));
    }

    state.vx = (state.x - prevX) / Math.max(0.001, dt);
    state.vy = (state.y - prevY) / Math.max(0.001, dt);
    state.vz = (state.z - prevZ) / Math.max(0.001, dt);
    state.maxProgress = computeStageProgress(state, course);

    if (fly.elapsed >= fly.duration) {
      const landSeq = fly.landingSeq ?? state.currentPlatformIndex;
      const landPlat = getPlatformBySeq(course, landSeq);
      state.x = fly.landingTargetX;
      state.y = fly.landingTargetY;
      state.z = fly.landingTargetZ;
      state.vx = 0;
      state.vy = 0;
      state.vz = 0;
      state.grounded = true;
      state.groundPlatformId = landPlat ? landPlat.id : null;
      state.currentPlatformIndex = landSeq;
      state.maxSeqReached = Math.max(state.maxSeqReached, landSeq);
      if (landPlat) {
        state.stage = Math.max(state.stage, landPlat.stage);
        state.stageName =
          course.stageNames[state.stage - 1] ?? landPlat.stageName ?? state.stageName;
      }
      state.lastLandingSpeed = 14;
      state.flyState = null;
      state.flyTimer = 0;

      const landEv: PhysicsEvent = {
        type: 'land',
        intensity: 0.96,
        platformId: landPlat?.id,
        x: state.x,
        y: state.y,
        z: state.z,
      };
      state.lastEvent = landEv;
      events.push(landEv);

      if (landPlat) {
        finalizeCheckpoint(state, course, landPlat, landSeq, state.y, events);
      }
      state.maxProgress = computeStageProgress(state, course);
    }

    return events;
  }

  // Handle smooth ladder climbing & top-deck vault
  if (state.ladderClimb) {
    const climb = state.ladderClimb;
    climb.elapsed += dt;
    const u = Math.min(1, climb.elapsed / climb.duration);
    const climbSplit = 0.78;
    state.yaw = climb.facingYaw;
    state.grounded = false;

    if (u < climbSplit) {
      climb.phase = 'climb';
      const cu = u / climbSplit;
      // Smooth steady climb with gentle start/stop easing
      const ease = cu < 0.08 ? cu * cu / 0.08 : cu;
      state.x = climb.startX;
      state.z = climb.startZ;
      state.y = climb.startY + (climb.topY - climb.startY) * ease;
      state.vx = 0;
      state.vy = (climb.topY - climb.startY) / (climb.duration * climbSplit);
      state.vz = 0;
    } else {
      climb.phase = 'vault';
      const vu = (u - climbSplit) / (1 - climbSplit);
      const smoothV = vu * vu * (3 - 2 * vu);
      state.x = climb.startX + (climb.exitX - climb.startX) * smoothV;
      state.z = climb.startZ + (climb.exitZ - climb.startZ) * smoothV;
      // Smooth little hop arc onto the top surface
      state.y = climb.topY + Math.sin(vu * Math.PI) * 0.42;
      state.vx = (climb.exitX - climb.startX) / (climb.duration * (1 - climbSplit));
      state.vz = (climb.exitZ - climb.startZ) / (climb.duration * (1 - climbSplit));
      state.vy = Math.cos(vu * Math.PI) * 2.2;
    }

    if (u >= 1) {
      const targetPlat = getPlatformBySeq(course, climb.targetPlatformIndex);
      state.x = climb.exitX;
      state.y = climb.topY;
      state.z = climb.exitZ;
      state.vx = 0;
      state.vy = 0;
      state.vz = 0;
      state.grounded = true;
      state.groundPlatformId = climb.platformId;
      state.currentPlatformIndex = climb.targetPlatformIndex;
      state.maxSeqReached = Math.max(state.maxSeqReached, climb.targetPlatformIndex);
      if (targetPlat) {
        state.stage = Math.max(state.stage, targetPlat.stage);
        state.stageName =
          course.stageNames[state.stage - 1] ?? targetPlat.stageName ?? state.stageName;
      }
      state.ladderClimb = null;
      const topEv: PhysicsEvent = {
        type: 'ladder-top',
        platformId: climb.platformId,
        x: state.x,
        y: state.y,
        z: state.z,
      };
      state.lastEvent = topEv;
      events.push(topEv);
      state.maxProgress = computeStageProgress(state, course);
    }
    return events;
  }

  if (input.jumpJustPressed) {
    state.jumpBufferTimer = PHYSICS.JUMP_BUFFER_TIME;
  } else {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  // Carry player with grounded platform (and handle blinking platform vanishing)
  if (state.grounded && state.groundPlatformId) {
    const groundPlat = getPlatformBySeq(course, state.currentPlatformIndex);
    if (groundPlat) {
      const pose = evaluatePlatformPoseInto(groundPlat, time, _poseScratch, prevTime);
      if (pose.solid) {
        state.x += pose.dx;
        state.y += pose.dy;
        state.z += pose.dz;
      } else {
        state.grounded = false;
        state.groundPlatformId = null;
        state.vy = -1.5;
      }
    }
  }

  // Smoothly face toward next obby platform while grounded
  const nextPlat = getPlatformBySeq(course, state.currentPlatformIndex + 1);
  if (nextPlat && state.grounded) {
    const nextPose = evaluatePlatformPoseInto(nextPlat, time, _poseScratch);
    const targetYaw = computeLookYaw(state.x, state.z, nextPose.x, nextPose.z, state.yaw);
    const diff = shortestAngleDelta(state.yaw, targetYaw);
    state.yaw += diff * (1 - Math.exp(-PHYSICS.TURN_RATE * dt));
  }

  // Trigger jump to next obby when grounded & jump buffered
  if (state.grounded && state.jumpBufferTimer > 0) {
    const arc = buildNextJumpArc(state, course, time, false);
    if (arc) {
      state.jumpArc = arc;
      state.grounded = false;
      state.groundPlatformId = null;
      state.jumpBufferTimer = 0;
      state.jumpCount += 1;
      state.yaw = computeLookYaw(
        arc.startX,
        arc.startZ,
        arc.targetX,
        arc.targetZ,
        state.yaw,
      );
      const ev: PhysicsEvent = {
        type: 'jump',
        trick: arc.trick,
        platformsSkipped: arc.platformsSkipped,
        x: state.x,
        y: state.y,
        z: state.z,
      };
      state.lastEvent = ev;
      events.push(ev);
    }
  }

  const prevX = state.x;
  const prevY = state.y;
  const prevZ = state.z;

  if (state.jumpArc) {
    const arc = state.jumpArc;
    arc.elapsed += dt;
    const u = Math.min(1, arc.elapsed / arc.duration);

    state.x = arc.startX + (arc.targetX - arc.startX) * u;
    state.z = arc.startZ + (arc.targetZ - arc.startZ) * u;
    state.y = evaluateArcY(arc.startY, arc.targetY, arc.peakHeight, u);

    state.vx = (state.x - prevX) / dt;
    state.vy = (state.y - prevY) / dt;
    state.vz = (state.z - prevZ) / dt;

    if (u >= 1) {
      const targetPlat = getPlatformBySeq(course, arc.targetPlatformIndex);
      if (targetPlat) {
        state.jumpArc = null;

        // Grab vertical Sky Ladder cleanly upon reaching its base!
        if (targetPlat.kind === 'ladder' && targetPlat.ladder) {
          const lad = targetPlat.ladder;
          const speedMult =
            state.speedBoostTimer > 0 || state.hoverBoardTimer > 0 ? 0.68 : 1.0;
          const climbHeight = Math.max(2.5, lad.topY - lad.bottomY);
          const climbDuration = Math.max(0.75, Math.min(1.65, (climbHeight / 4.2) * speedMult));
          state.ladderClimb = {
            platformId: targetPlat.id,
            targetPlatformIndex: arc.targetPlatformIndex,
            startX: lad.footX,
            startY: lad.bottomY,
            startZ: lad.footZ,
            topY: lad.topY,
            exitX: lad.exitX,
            exitZ: lad.exitZ,
            facingYaw: lad.facingYaw,
            elapsed: 0,
            duration: climbDuration,
            phase: 'climb',
          };
          state.x = lad.footX;
          state.y = lad.bottomY;
          state.z = lad.footZ;
          state.yaw = lad.facingYaw;
          state.grounded = false;
          state.groundPlatformId = null;

          const startEv: PhysicsEvent = {
            type: 'ladder-start',
            platformId: targetPlat.id,
            x: lad.footX,
            y: lad.bottomY,
            z: lad.footZ,
          };
          state.lastEvent = startEv;
          events.push(startEv);
          return events;
        }

        const targetPose = evaluatePlatformPoseInto(targetPlat, time, _poseScratch);
        const halfX = targetPlat.size.x * 0.5 + PHYSICS.PLAYER_HALF_W * 0.45;
        const halfZ = targetPlat.size.z * 0.5 + PHYSICS.PLAYER_HALF_D * 0.45;
        const onPlatXZ =
          Math.abs(state.x - targetPose.x) <= halfX &&
          Math.abs(state.z - targetPose.z) <= halfZ;

        if (targetPose.solid && onPlatXZ) {
          const landingTopY = targetPose.y + targetPlat.size.y * 0.5;
          state.y = landingTopY;
          state.currentPlatformIndex = arc.targetPlatformIndex;
          state.maxSeqReached = Math.max(state.maxSeqReached, arc.targetPlatformIndex);
          state.stage = Math.max(state.stage, targetPlat.stage);
          state.stageName =
            course.stageNames[state.stage - 1] ?? targetPlat.stageName ?? state.stageName;

          if (targetPlat.kind === 'bounce') {
            const bounceArc = buildNextJumpArc(state, course, time, true);
            if (bounceArc) {
              state.jumpArc = bounceArc;
              state.grounded = false;
              state.groundPlatformId = null;
              state.jumpCount += 1;
              state.yaw = computeLookYaw(
                bounceArc.startX,
                bounceArc.startZ,
                bounceArc.targetX,
                bounceArc.targetZ,
                state.yaw,
              );
              const ev: PhysicsEvent = {
                type: 'bounce',
                intensity: 1,
                trick: bounceArc.trick,
                platformId: targetPlat.id,
                x: state.x,
                y: state.y,
                z: state.z,
              };
              state.lastEvent = ev;
              events.push(ev);
            }
          } else {
            state.vx = 0;
            state.vy = 0;
            state.vz = 0;
            state.grounded = true;
            state.groundPlatformId = targetPlat.id;
            state.lastLandingSpeed = arc.platformsSkipped > 0 ? 15 : 12;

            const landEv: PhysicsEvent = {
              type: 'land',
              intensity: arc.isBounce || arc.platformsSkipped > 0 ? 0.96 : 0.65,
              platformsSkipped: arc.platformsSkipped,
              platformId: targetPlat.id,
              x: state.x,
              y: state.y,
              z: state.z,
            };
            state.lastEvent = landEv;
            events.push(landEv);

            finalizeCheckpoint(
              state,
              course,
              targetPlat,
              arc.targetPlatformIndex,
              landingTopY,
              events,
            );
          }
        } else {
          // Missed vanished blinking tile or swung-away moving platform -> fall!
          state.grounded = false;
          state.groundPlatformId = null;
          state.vx *= 0.25;
          state.vz *= 0.25;
          state.vy = -4.0;
        }
      } else {
        state.jumpArc = null;
      }
    }
  } else if (!state.grounded) {
    const grav = PHYSICS.GRAVITY;
    state.vy = Math.max(-PHYSICS.MAX_FALL_SPEED, state.vy - grav * dt);
    state.x += state.vx * dt;
    state.y += state.vy * dt;
    state.z += state.vz * dt;
  }

  // Trigger dramatic in-frame death animation when blasted or falling below safe drop threshold!
  const deathY = state.checkpointPos.y - 7.5;
  if (state.y < deathY || (state.tumbleTimer > 0 && state.tumbleTimer <= 0.85 && !state.grounded && state.vy < -2)) {
    const cause: 'fall' | 'blast' = state.tumbleTimer > 0 ? 'blast' : 'fall';
    state.deathTimer = state.deathDuration;
    state.deathCause = cause;
    state.jumpArc = null;
    state.ladderClimb = null;
    const deathEv: PhysicsEvent = {
      type: 'death',
      cause,
      x: state.x,
      y: state.y,
      z: state.z,
    };
    state.lastEvent = deathEv;
    events.push(deathEv);
    return events;
  }

  state.maxProgress = computeStageProgress(state, course);

  return events;
}

/**
 * Blasts the player skyward and sideways into a tumble from a TNT, Meteor, or Drone explosion.
 */
export function applyBlastKnockback(
  state: PlayerState,
  blastX: number,
  blastZ: number,
  power = 1,
): boolean {
  if (state.shieldTimer > 0) {
    state.shieldTimer = 0;
    return false;
  }

  const dx = state.x - blastX;
  const dz = state.z - blastZ;
  const dist = Math.hypot(dx, dz);

  const dirX = dist > 0.12 ? dx / dist : Math.sin(state.yaw);
  const dirZ = dist > 0.12 ? dz / dist : Math.cos(state.yaw);

  state.jumpArc = null;
  state.ladderClimb = null;
  state.grounded = false;
  state.groundPlatformId = null;
  state.vx = dirX * 7.8 * power;
  state.vz = dirZ * 7.8 * power;
  state.vy = 13.8 * power;
  state.tumbleTimer = 1.65;
  return true;
}
