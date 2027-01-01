import {
  ARCH_GEOMETRY,
  type Chopstick,
  type Grain,
  type GrainKind,
  LEFT_BANK,
  type PhysicsEvent,
  REST_POSE,
  RIGHT_BANK,
  WORLD_H,
  WORLD_W,
} from './types';

/** Deterministic PRNG (Mulberry32) so tests and initial framing stay crisp and repeatable */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distance from a point to the inner edge of the top mixed crescent arch */
export function archInnerYAtX(x: number): number {
  const nx = Math.max(-1, Math.min(1, (x - ARCH_GEOMETRY.centerX) / (WORLD_W * 0.56)));
  // Smooth arch shape: highest in the center, dipping low along left & right edges
  return ARCH_GEOMETRY.innerApexY + Math.pow(Math.abs(nx), 1.85) * ARCH_GEOMETRY.edgeDipY;
}

/** Returns the inner X edge of the left lentil bank at a given Y */
export function leftBankInnerX(y: number, fullness = 1): number {
  if (y < LEFT_BANK.topY) return -20;
  const t = Math.max(0, Math.min(1, (y - LEFT_BANK.topY) / (LEFT_BANK.bottomY - LEFT_BANK.topY)));
  // Soft rounded heap emerging from left border
  const bell = Math.sin(Math.min(1, t * 1.15) * (Math.PI / 2));
  const swell = Math.sin(t * Math.PI) * 0.16;
  const baseWidth = LEFT_BANK.maxWidth * (0.62 + 0.38 * Math.min(1.35, Math.max(0.45, fullness)));
  return (bell + swell) * baseWidth * 0.92;
}

/** Returns the inner X edge of the right rice bank at a given Y */
export function rightBankInnerX(y: number, fullness = 1): number {
  if (y < RIGHT_BANK.topY) return WORLD_W + 20;
  const t = Math.max(0, Math.min(1, (y - RIGHT_BANK.topY) / (RIGHT_BANK.bottomY - RIGHT_BANK.topY)));
  const bell = Math.sin(Math.min(1, t * 1.15) * (Math.PI / 2));
  const swell = Math.sin(t * Math.PI) * 0.16;
  const baseWidth = RIGHT_BANK.maxWidth * (0.62 + 0.38 * Math.min(1.35, Math.max(0.45, fullness)));
  return WORLD_W - (bell + swell) * baseWidth * 0.92;
}

export function classifyGrainZone(grain: Grain): 'leftBank' | 'rightBank' | 'mixed' | 'active' {
  if (grain.y >= LEFT_BANK.topY - 20 && grain.x <= leftBankInnerX(grain.y, 1.24) + 32) {
    return 'leftBank';
  }
  if (grain.y >= RIGHT_BANK.topY - 20 && grain.x >= rightBankInnerX(grain.y, 1.24) - 32) {
    return 'rightBank';
  }
  if (grain.y <= archInnerYAtX(grain.x) + 12) {
    return 'mixed';
  }
  return 'active';
}

export function makeGrain(
  id: number,
  kind: GrainKind,
  x: number,
  y: number,
  rng: () => number,
  options?: Partial<Grain>
): Grain {
  if (kind === 'rice') {
    const halfLen = 11.2 + rng() * 2.5;
    const radius = 2.8 + rng() * 0.48;
    return {
      id,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      angle: rng() * Math.PI * 2,
      angularVel: 0,
      radius,
      halfLen,
      mass: 0.72 + rng() * 0.18,
      layer: options?.layer ?? 0,
      variant: Math.floor(rng() * 10),
      seed: rng(),
      sleepTimer: 0,
      zone: options?.zone ?? 'mixed',
      falling: options?.falling ?? false,
      z: options?.z ?? 0,
      vz: options?.vz ?? 0,
      pinnedByChoreo: false,
      soundCooldown: 0,
    };
  }
  // Red lentil (masoor dal) — rounded slightly domed disc
  const radius = 6.9 + rng() * 1.15;
  return {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: rng() * Math.PI * 2,
    angularVel: 0,
    radius,
    halfLen: 0,
    mass: 1.05 + rng() * 0.25,
    layer: options?.layer ?? 0,
    variant: Math.floor(rng() * 10),
    seed: rng(),
    sleepTimer: 0,
    zone: options?.zone ?? 'mixed',
    falling: options?.falling ?? false,
    z: options?.z ?? 0,
    vz: options?.vz ?? 0,
    pinnedByChoreo: false,
    soundCooldown: 0,
  };
}

export function createInitialChopsticks(): [Chopstick, Chopstick] {
  const left: Chopstick = {
    side: 'left',
    tipX: REST_POSE.leftTipX,
    tipY: REST_POSE.leftTipY,
    buttX: REST_POSE.leftButtX,
    buttY: REST_POSE.leftButtY,
    prevTipX: REST_POSE.leftTipX,
    prevTipY: REST_POSE.leftTipY,
    vx: 0,
    vy: 0,
    buttVx: 0,
    buttVy: 0,
    lift: 0.18,
    liftVel: 0,
    targetTipX: REST_POSE.leftTipX,
    targetTipY: REST_POSE.leftTipY,
    targetButtX: REST_POSE.leftButtX,
    targetButtY: REST_POSE.leftButtY,
    targetLift: 0.18,
    tipRadius: 2.35,
    buttRadius: 15.8,
    angle: Math.atan2(REST_POSE.leftButtY - REST_POSE.leftTipY, REST_POSE.leftButtX - REST_POSE.leftTipX),
    length: Math.hypot(REST_POSE.leftButtX - REST_POSE.leftTipX, REST_POSE.leftButtY - REST_POSE.leftTipY),
    contactCount: 0,
    pushEnergy: 0,
    justLanded: false,
  };
  const right: Chopstick = {
    side: 'right',
    tipX: REST_POSE.rightTipX,
    tipY: REST_POSE.rightTipY,
    buttX: REST_POSE.rightButtX,
    buttY: REST_POSE.rightButtY,
    prevTipX: REST_POSE.rightTipX,
    prevTipY: REST_POSE.rightTipY,
    vx: 0,
    vy: 0,
    buttVx: 0,
    buttVy: 0,
    lift: 0.18,
    liftVel: 0,
    targetTipX: REST_POSE.rightTipX,
    targetTipY: REST_POSE.rightTipY,
    targetButtX: REST_POSE.rightButtX,
    targetButtY: REST_POSE.rightButtY,
    targetLift: 0.18,
    tipRadius: 2.35,
    buttRadius: 15.8,
    angle: Math.atan2(REST_POSE.rightButtY - REST_POSE.rightTipY, REST_POSE.rightButtX - REST_POSE.rightTipX),
    length: Math.hypot(REST_POSE.rightButtX - REST_POSE.rightTipX, REST_POSE.rightButtY - REST_POSE.rightTipY),
    contactCount: 0,
    pushEnergy: 0,
    justLanded: false,
  };
  return [left, right];
}

export interface GrainFieldInit {
  grains: Grain[];
  nextId: number;
  initialMixedCount: number;
}

/**
 * Generates the initial top mixed crescent pile (layered rice + lentils),
 * scattered loose rim grains just inside the arch, a gathered starter strand
 * of ivory rice between the resting chopsticks, and the two side sorted banks.
 */
export function createGrainField(seed = 20270101): GrainFieldInit {
  const rng = createSeededRng(seed);
  const grains: Grain[] = [];
  let nextId = 1;

  // 1. Dense top crescent mixed pile — 100% real sortable grains (zero fake static underlay!)
  const targetArchCount = 760;
  for (let i = 0; i < targetArchCount; i++) {
    const x = 6 + rng() * (WORLD_W - 12);
    const innerY = archInnerYAtX(x);
    const depthFrac = Math.pow(rng(), 0.78);
    const y = Math.max(7, innerY - depthFrac * (innerY - 7) + (rng() - 0.5) * 9);

    // Organic color clustering so pockets feel naturally varied
    const patch = Math.sin(x * 0.045 + y * 0.03) * 0.19 + Math.cos(x * 0.025 - y * 0.045) * 0.13;
    const isLentil = rng() < 0.37 + patch;
    const kind: GrainKind = isLentil ? 'lentil' : 'rice';
    const layer = depthFrac > 0.38 ? 1 : 0;

    const g = makeGrain(nextId++, kind, x, y, rng, { zone: 'mixed', layer });
    if (kind === 'rice') {
      const archSlope = ((x - ARCH_GEOMETRY.centerX) / (WORLD_W * 0.5)) * 0.48;
      g.angle = archSlope + (rng() - 0.5) * 2.1;
    }
    grains.push(g);
  }

  // 2. Loose scattered border grains right along the inner rim
  const looseCount = 28;
  for (let i = 0; i < looseCount; i++) {
    const x = 68 + rng() * (WORLD_W - 136);
    const innerY = archInnerYAtX(x);
    const y = innerY + 8 + Math.pow(rng(), 1.32) * 72;
    const kind: GrainKind = rng() < 0.48 ? 'lentil' : 'rice';
    const g = makeGrain(nextId++, kind, x, y, rng, { zone: 'active', layer: 0 });
    grains.push(g);
  }

  // 3. Signature gathered rice strand neatly poised between the resting chopsticks
  const starterClusterCount = 22;
  for (let i = 0; i < starterClusterCount; i++) {
    const t = i / starterClusterCount;
    const cx = 270 + Math.sin(t * Math.PI * 2.2) * 13 + (rng() - 0.5) * 14;
    const cy = 316 + t * 112 + (rng() - 0.5) * 14;
    const g = makeGrain(nextId++, 'rice', cx, cy, rng, { zone: 'active', layer: 0 });
    g.angle = 0.58 + (rng() - 0.5) * 0.78;
    grains.push(g);
  }

  const initialMixedCount = grains.length;

  // 4. Left sorted orange red lentil bank (tightly packed starter strip that grows inward as sorted)
  const leftBankCount = 88;
  for (let i = 0; i < leftBankCount; i++) {
    const y = LEFT_BANK.topY + 24 + rng() * (LEFT_BANK.bottomY - LEFT_BANK.topY - 34);
    const edgeX = Math.min(54, leftBankInnerX(y, 0.58));
    const x = 5 + Math.pow(rng(), 0.8) * Math.max(14, edgeX - 6);
    const layer = i % 2 === 0 && x < edgeX * 0.78 ? 1 : 0;
    const g = makeGrain(nextId++, 'lentil', x, y, rng, { zone: 'leftBank', layer });
    grains.push(g);
  }

  // 5. Right sorted ivory basmati rice bank (tightly packed starter strip that grows inward as sorted)
  const rightBankCount = 104;
  for (let i = 0; i < rightBankCount; i++) {
    const y = RIGHT_BANK.topY + 24 + rng() * (RIGHT_BANK.bottomY - RIGHT_BANK.topY - 34);
    const edgeX = Math.max(WORLD_W - 58, rightBankInnerX(y, 0.58));
    const x = WORLD_W - 5 - Math.pow(rng(), 0.8) * Math.max(14, WORLD_W - edgeX - 6);
    const layer = i % 2 === 0 && x > WORLD_W - (WORLD_W - edgeX) * 0.78 ? 1 : 0;
    const g = makeGrain(nextId++, 'rice', x, y, rng, { zone: 'rightBank', layer });
    g.angle = Math.PI * 0.52 + (rng() - 0.5) * 0.9;
    grains.push(g);
  }

  // Quick gentle settle pass so grains never spawn awkwardly stacked on the same pixel
  relaxInitialPile(grains, 4);

  return { grains, nextId, initialMixedCount };
}

/** Fast spatial-hash relaxation pass to eliminate initial heavy overlaps */
export function relaxInitialPile(grains: Grain[], iterations: number): void {
  const cellSize = 30;
  for (let iter = 0; iter < iterations; iter++) {
    const grid = new Map<number, number[]>();
    for (let i = 0; i < grains.length; i++) {
      const g = grains[i];
      const cx = Math.floor(g.x / cellSize);
      const cy = Math.floor(g.y / cellSize);
      const key = (cx + 100) * 1000 + (cy + 100);
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(i);
    }

    for (let i = 0; i < grains.length; i++) {
      const a = grains[i];
      const cx = Math.floor(a.x / cellSize);
      const cy = Math.floor(a.y / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = grid.get((cx + ox + 100) * 1000 + (cy + oy + 100));
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const j = bucket[k];
            if (j <= i) continue;
            const b = grains[j];
            // Only collide grains in the same vertical visual layer to keep dense pile natural
            if (a.layer !== b.layer) continue;

            const minDist = effectiveRadius(a) + effectiveRadius(b) - (a.kind === 'rice' && b.kind === 'rice' ? 1.8 : 0.4);
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dSq = dx * dx + dy * dy;
            if (dSq > 0.0001 && dSq < minDist * minDist) {
              const dist = Math.sqrt(dSq);
              const overlap = (minDist - dist) * 0.42;
              const nx = dx / dist;
              const ny = dy / dist;
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              b.x += nx * overlap;
              b.y += ny * overlap;
            }
          }
        }
      }
    }
  }
}

/** Smoothly effective collision radius used in spatial grid pairing */
export function effectiveRadius(g: Grain): number {
  return g.kind === 'rice' ? g.radius + g.halfLen * 0.56 : g.radius;
}

/** Closest point on segment AB to point P, returns t in [0..1] and closest coordinates */
export function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { cx: number; cy: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    return { cx: ax, cy: ay, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return {
    cx: ax + abx * t,
    cy: ay + aby * t,
    t,
  };
}

/** Exact tapered chopstick radius at normalized position t (0 = tip, 1 = butt) */
export function chopstickRadiusAtT(stick: Chopstick, t: number): number {
  return stick.tipRadius + (stick.buttRadius - stick.tipRadius) * t;
}

/**
 * Resolves physical collision between a grain and a tapered wooden chopstick.
 * Uses segment projection + kinematic velocity transfer so sweeping/pushing
 * feels remarkably silky and responsive.
 */
export function resolveChopstickGrainCollision(
  stick: Chopstick,
  grain: Grain,
  events: PhysicsEvent[],
  dt: number
): boolean {
  // If chopstick is lifted above the grain layer, skip contact cleanly
  if (stick.lift > 0.45 || grain.z > 0.35) return false;

  const { cx, cy, t } = closestPointOnSegment(
    grain.x,
    grain.y,
    stick.tipX,
    stick.tipY,
    stick.buttX,
    stick.buttY
  );
  // Only the front working taper (t <= 0.22) sits low enough on the slate to contact grains;
  // the upper shaft rises cleanly toward the human hand above the side banks.
  if (t > 0.22) return false;

  const stickRad = chopstickRadiusAtT(stick, t);
  const grainRad = grain.kind === 'rice' ? grain.radius + grain.halfLen * 0.34 : grain.radius;
  const minDist = stickRad + grainRad;

  const dx = grain.x - cx;
  const dy = grain.y - cy;
  const dSq = dx * dx + dy * dy;
  if (dSq >= minDist * minDist || dSq < 1e-6) return false;

  const dist = Math.sqrt(dSq);
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;

  // Push grain gently out of chopstick taper (scaled smoothly by how close stick is to slate)
  const contactWeight = Math.min(1, (0.45 - stick.lift) / 0.25);
  const pushFactor = (grain.layer > 0 ? 0.38 : 0.85) * contactWeight;
  grain.x += nx * overlap * pushFactor;
  grain.y += ny * overlap * pushFactor;

  // Estimate stick velocity at contact point t
  const stickVelX = stick.vx * (1 - t * 0.72);
  const stickVelY = stick.vy * (1 - t * 0.72);

  // Velocity along contact normal
  const relVx = grain.vx - stickVelX;
  const relVy = grain.vy - stickVelY;
  const vn = relVx * nx + relVy * ny;

  if (vn < 0) {
    const restitution = grain.kind === 'lentil' ? 0.16 : 0.1;
    const impulse = -(1 + restitution) * vn * contactWeight;
    grain.vx += nx * impulse * 0.92;
    grain.vy += ny * impulse * 0.92;

    // Gentle tangential sliding drag from satin wood
    const tx = -ny;
    const ty = nx;
    const vt = relVx * tx + relVy * ty;
    grain.vx -= tx * vt * 0.22;
    grain.vy -= ty * vt * 0.22;

    // Realistic rotational torque on rice grains when grazed off-center
    if (grain.kind === 'rice') {
      const stickDirX = Math.cos(stick.angle);
      const stickDirY = Math.sin(stick.angle);
      const grainDirX = Math.cos(grain.angle);
      const grainDirY = Math.sin(grain.angle);
      const cross = grainDirX * stickDirY - grainDirY * stickDirX;
      grain.angularVel += cross * Math.min(6, Math.abs(impulse) * 0.06 + overlap * 0.45) * dt * 22;
      // Gently align rice parallel along the smooth wooden shaft
      grain.angularVel += (ny * grainDirX - nx * grainDirY) * 0.12;
    }

    const impactSpeed = Math.abs(vn);
    stick.contactCount++;
    stick.pushEnergy += Math.min(1.5, impactSpeed / 140 + Math.hypot(stickVelX, stickVelY) / 220);

    if (impactSpeed > 24 && grain.soundCooldown <= 0) {
      grain.soundCooldown = 0.055;
      events.push({
        type: 'chopstick_grain',
        x: grain.x,
        y: grain.y,
        intensity: Math.min(1, impactSpeed / 185),
        kind: grain.kind,
      });
    }
  } else {
    // Even resting touch adds subtle friction audio during slow sweeping
    const stickSpeed = Math.hypot(stickVelX, stickVelY);
    if (stickSpeed > 12) {
      stick.contactCount++;
      stick.pushEnergy += Math.min(1, stickSpeed / 260);
    }
  }

  grain.sleepTimer = 0;
  return true;
}

/**
 * Resolves grain-to-grain elastic/damped impulse collision.
 * Keeps rice/lentil clusters physically cohesive yet responsive.
 */
export function resolveGrainGrainCollision(
  a: Grain,
  b: Grain,
  events: PhysicsEvent[]
): boolean {
  // Don't collide upper background layer directly against flat slate layer unless pouring
  if (!a.falling && !b.falling && Math.abs(a.layer - b.layer) > 0) return false;
  if (Math.abs(a.z - b.z) > 0.28) return false;

  const dx = b.x - a.x;
  const dy = b.y - a.y;

  // Approximate capsule-capsule distance smoothly using directional effective radii
  let radA = a.radius;
  let radB = b.radius;
  if (a.kind === 'rice' || b.kind === 'rice') {
    const rawDistSq = dx * dx + dy * dy;
    if (rawDistSq > 900) return false;
    const invLen = rawDistSq > 1e-6 ? 1 / Math.sqrt(rawDistSq) : 0;
    const ux = dx * invLen;
    const uy = dy * invLen;
    if (a.kind === 'rice') {
      const align = Math.abs(ux * Math.cos(a.angle) + uy * Math.sin(a.angle));
      radA = a.radius + a.halfLen * align * 0.72;
    }
    if (b.kind === 'rice') {
      const align = Math.abs(ux * Math.cos(b.angle) + uy * Math.sin(b.angle));
      radB = b.radius + b.halfLen * align * 0.72;
    }
  }

  const minDist = radA + radB;
  const dSq = dx * dx + dy * dy;
  if (dSq >= minDist * minDist || dSq < 1e-6) return false;

  const dist = Math.sqrt(dSq);
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;

  const invMassA = 1 / a.mass;
  const invMassB = 1 / b.mass;
  const invMassSum = invMassA + invMassB;

  // Positional correction
  const slop = 0.22;
  const corr = Math.max(0, overlap - slop) * 0.54;
  a.x -= nx * corr * (invMassA / invMassSum);
  a.y -= ny * corr * (invMassA / invMassSum);
  b.x += nx * corr * (invMassB / invMassSum);
  b.y += ny * corr * (invMassB / invMassSum);

  // Relative velocity along normal
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const velAlongNormal = rvx * nx + rvy * ny;
  if (velAlongNormal > 0) return true;

  // Restitution: dry red lentils bounce subtly crisper than matte starch rice
  const e = a.kind === 'lentil' && b.kind === 'lentil' ? 0.24 : 0.16;
  const j = (-(1 + e) * velAlongNormal) / invMassSum;

  a.vx -= nx * j * invMassA;
  a.vy -= ny * j * invMassA;
  b.vx += nx * j * invMassB;
  b.vy += ny * j * invMassB;

  // Tangential dry grain friction
  const tx = -ny;
  const ty = nx;
  const vt = rvx * tx + rvy * ty;
  const jt = -vt * 0.22 / invMassSum;
  a.vx -= tx * jt * invMassA;
  a.vy -= ty * jt * invMassA;
  b.vx += tx * jt * invMassB;
  b.vy += ty * jt * invMassB;

  // Gentle rotational kick when bumping rice grains
  const speed = Math.abs(velAlongNormal);
  if (speed > 8) {
    if (a.kind === 'rice') a.angularVel += (tx * Math.cos(a.angle) + ty * Math.sin(a.angle)) * speed * 0.012;
    if (b.kind === 'rice') b.angularVel -= (tx * Math.cos(b.angle) + ty * Math.sin(b.angle)) * speed * 0.012;
  }

  // Wake sleeping neighbors gently only if real impact occurred
  if (speed > 10) {
    a.sleepTimer = 0;
    b.sleepTimer = 0;
  }

  // Trigger crisp dry grain click sound
  if (speed > 24 && a.soundCooldown <= 0 && b.soundCooldown <= 0) {
    const intensity = Math.min(1, (speed - 20) / 145);
    a.soundCooldown = 0.065;
    b.soundCooldown = 0.065;
    events.push({
      type: 'grain_hit',
      x: (a.x + b.x) * 0.5,
      y: (a.y + b.y) * 0.5,
      intensity,
      kind: a.kind === 'lentil' || b.kind === 'lentil' ? 'lentil' : 'rice',
    });
  }
  return true;
}

/** Keeps grains inside the studio slate frame with soft wall cushion */
export function clampGrainToTable(g: Grain): void {
  const padX = g.zone === 'leftBank' || g.zone === 'rightBank' ? 4 : 8;
  const maxX = g.zone === 'rightBank' ? WORLD_W - 4 : WORLD_W - 8;
  const minY = g.falling ? -60 : 6;
  const maxY = WORLD_H - 8;

  if (g.x < padX) {
    g.x = padX;
    g.vx = Math.abs(g.vx) * 0.25;
  } else if (g.x > maxX) {
    g.x = maxX;
    g.vx = -Math.abs(g.vx) * 0.25;
  }

  if (g.y < minY) {
    g.y = minY;
    g.vy = Math.abs(g.vy) * 0.2;
  } else if (g.y > maxY) {
    g.y = maxY;
    g.vy = -Math.abs(g.vy) * 0.25;
  }
}

export interface PhysicsStepResult {
  events: PhysicsEvent[];
  kineticEnergy: number;
  movingGrainCount: number;
  lentilBankCount: number;
  riceBankCount: number;
  mixedRemaining: number;
}

// Re-usable spatial grid map to eliminate per-frame allocations in 60Hz loop
const GRID_CELL_SIZE = 26;
const _spatialGrid = new Map<number, number[]>();
const _bucketPool: number[][] = [];

/**
 * Full 60Hz granular physics step using a pooled spatial hash grid.
 * Zero per-frame array/object garbage churn.
 */
export function stepPhysics(
  grains: Grain[],
  chopsticks: [Chopstick, Chopstick],
  dt: number
): PhysicsStepResult {
  const events: PhysicsEvent[] = [];

  // Reset chopstick contact telemetry
  for (let s = 0; s < 2; s++) {
    const stick = chopsticks[s];
    stick.contactCount = 0;
    stick.pushEnergy = 0;
  }

  // Build spatial grid with pooled buckets
  let usedBuckets = 0;
  _spatialGrid.clear();

  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.soundCooldown > 0) g.soundCooldown -= dt;

    // Update falling refill grains (vertical Z drop onto the slate!)
    if (g.falling) {
      g.vz -= 2.8 * dt;
      g.z += g.vz * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.angle += g.angularVel * dt;
      if (g.z <= 0) {
        g.z = 0;
        if (Math.abs(g.vz) > 0.36) {
          // Tiny tactile bounce off the matte slate stone
          g.vz = -g.vz * 0.28;
          g.vx *= 0.72;
          g.vy *= 0.72;
          g.vx += (Math.sin(g.id * 17.3) * 0.5) * 45;
          g.vy += (Math.cos(g.id * 11.7) * 0.5) * 45;
          if (g.soundCooldown <= 0) {
            g.soundCooldown = 0.08;
            events.push({
              type: 'pour_land',
              x: g.x,
              y: g.y,
              intensity: Math.min(1, Math.abs(g.vz) * 1.1),
              kind: g.kind,
            });
          }
        } else {
          g.falling = false;
          g.vz = 0;
        }
      }
    } else if (!g.pinnedByChoreo) {
      // Flat slate integration with realistic Coulomb + viscous friction
      const speedSq = g.vx * g.vx + g.vy * g.vy;
      if (speedSq > 0.16 || Math.abs(g.angularVel) > 0.03) {
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.angle += g.angularVel * dt;

        // Matte slate friction damps smoothly so swept grains glide and settle without ice-skating
        const drag = Math.exp(-(g.kind === 'lentil' ? 6.8 : 7.6) * dt);
        g.vx *= drag;
        g.vy *= drag;
        g.angularVel *= Math.exp(-8.5 * dt);

        // Coulomb dry static snap-to-rest threshold
        const speed = Math.sqrt(speedSq);
        if (speed < 4.5) {
          g.vx *= 0.65;
          g.vy *= 0.65;
        }
        g.sleepTimer = 0;
      } else {
        g.vx = 0;
        g.vy = 0;
        g.angularVel = 0;
        g.sleepTimer += dt;
      }
    }

    // Clamp inside studio frame
    clampGrainToTable(g);

    // Insert into spatial grid
    const cx = Math.floor(g.x / GRID_CELL_SIZE);
    const cy = Math.floor(g.y / GRID_CELL_SIZE);
    const key = (cx + 128) * 512 + (cy + 128);
    let bucket = _spatialGrid.get(key);
    if (!bucket) {
      bucket = _bucketPool[usedBuckets] ?? (_bucketPool[usedBuckets] = []);
      bucket.length = 0;
      usedBuckets++;
      _spatialGrid.set(key, bucket);
    }
    bucket.push(i);
  }

  // Chopstick collisions first (authoritative kinematic pushers)
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.pinnedByChoreo || g.falling) continue;
    resolveChopstickGrainCollision(chopsticks[0], g, events, dt);
    resolveChopstickGrainCollision(chopsticks[1], g, events, dt);
  }

  // Grain-to-grain collisions via 3x3 spatial hash neighborhood
  for (let i = 0; i < grains.length; i++) {
    const a = grains[i];
    // Skip checking two sleeping grains against each other for huge 60fps headroom
    const aSleeping = a.sleepTimer > 0.25 && !a.falling;
    const cx = Math.floor(a.x / GRID_CELL_SIZE);
    const cy = Math.floor(a.y / GRID_CELL_SIZE);

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const bucket = _spatialGrid.get((cx + ox + 128) * 512 + (cy + oy + 128));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const j = bucket[k];
          if (j <= i) continue;
          const b = grains[j];
          if (aSleeping && b.sleepTimer > 0.25 && !b.falling) continue;
          resolveGrainGrainCollision(a, b, events);
        }
      }
    }
  }

  // Tally energy & live zone counts
  let kineticEnergy = 0;
  let movingGrainCount = 0;
  let lentilBankCount = 0;
  let riceBankCount = 0;
  let mixedRemaining = 0;

  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    const sp = Math.hypot(g.vx, g.vy);
    if (sp > 6 || g.falling) {
      kineticEnergy += sp * g.mass + (g.falling ? 55 : 0);
      movingGrainCount++;
    }
    const z = classifyGrainZone(g);
    g.zone = z;
    if (z === 'leftBank' && g.kind === 'lentil') {
      lentilBankCount++;
    } else if (z === 'rightBank' && g.kind === 'rice') {
      riceBankCount++;
    } else if (!g.falling) {
      mixedRemaining++;
    }
  }

  return {
    events,
    kineticEnergy,
    movingGrainCount,
    lentilBankCount,
    riceBankCount,
    mixedRemaining,
  };
}

/** Analytical critically damped spring step (C1 velocity-continuous, zero overshoot) */
function stepCriticallyDamped(
  value: number,
  velocity: number,
  target: number,
  omega: number,
  dt: number
): [number, number] {
  const diff = value - target;
  const e = Math.exp(-omega * dt);
  const newVel = (velocity - omega * (velocity + omega * diff) * dt) * e;
  const newVal = target + (diff + (velocity + omega * diff) * dt) * e;
  return [newVal, newVel];
}

/**
 * Critically damped 2nd-order spring kinematics for chopstick tip, wrist butt, and lift.
 * Produces fluid, weighty human-hand motion without sudden acceleration pops.
 */
export function stepChopstickKinematics(stick: Chopstick, dt: number, stiffness = 14): void {
  const wasLifted = stick.lift > 0.25;
  stick.prevTipX = stick.tipX;
  stick.prevTipY = stick.tipY;

  const tipOmega = Math.max(12, stiffness * 1.65);
  const wristOmega = tipOmega * 0.82; // Slight organic wrist follow behind the fingertips
  const liftOmega = tipOmega * 1.15;

  const [nx, nvx] = stepCriticallyDamped(stick.tipX, stick.vx, stick.targetTipX, tipOmega, dt);
  const [ny, nvy] = stepCriticallyDamped(stick.tipY, stick.vy, stick.targetTipY, tipOmega, dt);
  const [nbx, nbvx] = stepCriticallyDamped(stick.buttX, stick.buttVx, stick.targetButtX, wristOmega, dt);
  const [nby, nbvy] = stepCriticallyDamped(stick.buttY, stick.buttVy, stick.targetButtY, wristOmega, dt);
  const [nl, nlv] = stepCriticallyDamped(stick.lift, stick.liftVel, stick.targetLift, liftOmega, dt);

  stick.tipX = nx;
  stick.tipY = ny;
  stick.vx = nvx;
  stick.vy = nvy;
  stick.buttX = nbx;
  stick.buttY = nby;
  stick.buttVx = nbvx;
  stick.buttVy = nbvy;
  stick.lift = Math.max(0, Math.min(1.2, nl));
  stick.liftVel = nlv;

  stick.angle = Math.atan2(stick.buttY - stick.tipY, stick.buttX - stick.tipX);
  stick.length = Math.hypot(stick.buttX - stick.tipX, stick.buttY - stick.tipY);
  stick.justLanded = wasLifted && stick.lift <= 0.25;
}
