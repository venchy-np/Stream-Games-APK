import {
  archInnerYAtX,
  createSeededRng,
  leftBankInnerX,
  rightBankInnerX,
} from './physics';
import {
  type ChoreoDebugState,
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

export interface SortMovePlan {
  kind: 'pinch_sweep' | 'rake_align' | 'tap_settle' | 'scatter';
  targetKind: GrainKind;
  anchorX: number;
  anchorY: number;
  destX: number;
  destY: number;
  grainIds: number[];
  /** Natural pinch width tailored to cluster footprint */
  pinchGap: number;
  /** True when carrying pinched grains above crowded opposite grains */
  liftCarry?: boolean;
  /** Subtle human idle-habit variant for tap_settle */
  tapVariant?: 'wood_clack' | 'slate_double';
}

export interface PhaseSnapshot {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  lLift: number;
  rLift: number;
}

export interface ScatterState {
  active: boolean;
  queue: number[];
  launched: number;
  timer: number;
}

export interface ChoreoController {
  state: ChoreoDebugState;
  phaseTimer: number;
  phaseDuration: number;
  currentPlan: SortMovePlan | null;
  phaseStart: PhaseSnapshot;
  /** Smooth relative carry offsets captured per grain id when pinched */
  carryOffsets: Map<number, { dx: number; dy: number; targetAngle: number }>;
  /** Last frame sweep position to compute exact grain carry velocity */
  prevSweepX: number;
  prevSweepY: number;
  scatter: ScatterState;
  lastSortedKind: GrainKind;
  consecutiveSameKind: number;
  breathPhase: number;
  rng: () => number;
  /** Live counters displayed in subtle optional panel */
  sortedLentilsTotal: number;
  sortedRiceTotal: number;
  cycleCount: number;
  /** Cached human-readable action string for optional studio info */
  activeLabel: string;
}

export function createChoreoController(seed = 900142): ChoreoController {
  return {
    state: {
      phase: 'idle',
      targetKind: null,
      targetGrainIds: [],
      sweepCount: 0,
      refillCount: 0,
    },
    phaseTimer: 0,
    phaseDuration: 0.25,
    currentPlan: null,
    phaseStart: {
      lx: REST_POSE.leftTipX,
      ly: REST_POSE.leftTipY,
      rx: REST_POSE.rightTipX,
      ry: REST_POSE.rightTipY,
      lLift: 0.22,
      rLift: 0.22,
    },
    carryOffsets: new Map(),
    prevSweepX: WORLD_W * 0.5,
    prevSweepY: WORLD_H * 0.4,
    scatter: {
      active: false,
      queue: [],
      launched: 0,
      timer: 0,
    },
    lastSortedKind: 'lentil',
    consecutiveSameKind: 0,
    breathPhase: 0,
    rng: createSeededRng(seed),
    sortedLentilsTotal: 0,
    sortedRiceTotal: 0,
    cycleCount: 1,
    activeLabel: 'Sorting',
  };
}

/**
 * Returns true when EVERY grain in the mixed arch & central slate has been
 * cleanly sorted into its matching bank (zero unsorted & zero wrong-bank strays).
 */
export function checkAllSorted(grains: Grain[]): boolean {
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.falling) return false;
    if (g.zone === 'mixed' || g.zone === 'active') return false;
    if (g.zone === 'leftBank' && g.kind === 'rice') return false;
    if (g.zone === 'rightBank' && g.kind === 'lentil') return false;
  }
  return true;
}

/** Minimum-jerk quintic smoothstep (continuous position, velocity, and acceleration) */
export function easeQuintic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/** Smooth asymmetric ease for natural pickup/sweep human pacing */
function easeHumanSweep(t: number): number {
  const q = easeQuintic(t);
  return q * 0.85 + Math.sin((Math.max(0, Math.min(1, t)) * Math.PI) / 2) * 0.15 * q;
}

/** Finds a clean, non-crowded destination pocket solidly inside the target bank */
function pickSmartBankPocket(
  grains: Grain[],
  kind: GrainKind,
  rng: () => number
): { destX: number; destY: number } {
  const isLentil = kind === 'lentil';
  let bestY = 620;
  let lowestDensity = 1e9;

  for (let s = 0; s < 8; s++) {
    const candY = LEFT_BANK.topY + 42 + rng() * (LEFT_BANK.bottomY - LEFT_BANK.topY - 115);
    const edgeX = isLentil ? leftBankInnerX(candY, 0.92) : rightBankInnerX(candY, 0.92);
    let nearby = 0;
    for (let i = 0; i < grains.length; i++) {
      const g = grains[i];
      if (Math.abs(g.y - candY) < 28 && Math.abs(g.x - edgeX) < 34) {
        nearby++;
      }
    }
    const score = nearby + Math.abs(candY - 650) * 0.015;
    if (score < lowestDensity) {
      lowestDensity = score;
      bestY = candY;
    }
  }

  const destX = isLentil
    ? Math.max(20, leftBankInnerX(bestY, 0.92) - 18 + rng() * 14)
    : Math.min(WORLD_W - 20, rightBankInnerX(bestY, 0.92) + 18 - rng() * 14);
  return { destX, destY: bestY };
}

/** Checks if pinching a candidate cluster would accidentally trap an opposite-kind grain inside the tips */
function hasOppositeContaminant(
  grains: Grain[],
  cx: number,
  cy: number,
  targetKind: GrainKind,
  pinchRadius: number
): boolean {
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.falling || g.kind === targetKind) continue;
    const d = Math.hypot(g.x - cx, g.y - cy);
    if (d < pinchRadius) return true;
  }
  return false;
}

/** Checks if an opposite-kind grain sits close to the sweep path (meaning we should lift slightly while carrying) */
function hasOppositeNearPath(
  grains: Grain[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  targetKind: GrainKind
): boolean {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1) return false;
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.falling || g.kind === targetKind || g.zone === 'leftBank' || g.zone === 'rightBank') continue;
    const t = Math.max(0.08, Math.min(0.92, ((g.x - ax) * vx + (g.y - ay) * vy) / lenSq));
    const px = ax + vx * t;
    const py = ay + vy * t;
    if ((g.x - px) * (g.x - px) + (g.y - py) * (g.y - py) < 24 * 24) {
      return true;
    }
  }
  return false;
}

function clampAnchorX(x: number): number {
  return Math.max(22, Math.min(WORLD_W - 22, x));
}

function clampAnchorY(y: number): number {
  return Math.max(18, Math.min(WORLD_H - 28, y));
}

/**
 * Skilled human-like sorting planner:
 * 1. Immediately rescues any stray misplaced grain inside either side bank.
 * 2. Triggers automatic scatter-and-restart only once 100% of grains are sorted.
 * 3. Reaches every grain in the top crescent & central slate (zero blind spots).
 * 4. Composes pure multi-grain clusters and parallel rice-combing ribbons, lifting
 *    cleanly over crowded terrain or sliding audibly across clear slate.
 */
export function planNextSortMove(
  grains: Grain[],
  ctrl: ChoreoController
): SortMovePlan {
  if (checkAllSorted(grains)) {
    return {
      kind: 'scatter',
      targetKind: 'rice',
      anchorX: WORLD_W * 0.5,
      anchorY: 120,
      destX: WORLD_W * 0.5,
      destY: 200,
      grainIds: [],
      pinchGap: 10,
    };
  }

  // 1. Stray Rescue Check: keep both sorted banks spotlessly pure!
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.falling) continue;
    const isMisplacedRice = g.zone === 'leftBank' && g.kind === 'rice';
    const isMisplacedLentil = g.zone === 'rightBank' && g.kind === 'lentil';
    if (isMisplacedRice || isMisplacedLentil) {
      const pocket = pickSmartBankPocket(grains, g.kind, ctrl.rng);
      const ax = clampAnchorX(g.x);
      const ay = clampAnchorY(g.y);
      return {
        kind: 'pinch_sweep',
        targetKind: g.kind,
        anchorX: ax,
        anchorY: ay,
        destX: pocket.destX,
        destY: pocket.destY,
        grainIds: [g.id],
        pinchGap: g.kind === 'lentil' ? 9.5 : 8.5,
        liftCarry: true,
      };
    }
  }

  // 2. Gather EVERY reachable unsorted grain (no top or side blind spots!)
  const candidates: Grain[] = [];
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.falling) continue;
    if (g.zone !== 'active' && g.zone !== 'mixed') continue;
    candidates.push(g);
  }

  if (candidates.length === 0) {
    return {
      kind: 'scatter',
      targetKind: 'rice',
      anchorX: WORLD_W * 0.5,
      anchorY: 120,
      destX: WORLD_W * 0.5,
      destY: 200,
      grainIds: [],
      pinchGap: 10,
    };
  }

  // Organic alternation between lentils & rice
  let preferredKind: GrainKind;
  if (ctrl.consecutiveSameKind >= 2) {
    preferredKind = ctrl.lastSortedKind === 'lentil' ? 'rice' : 'lentil';
  } else {
    preferredKind = ctrl.rng() < 0.5 ? 'lentil' : 'rice';
  }

  // 3. Skilled Parallel Rice Comb & Sweep when dense arch remains
  const doRake =
    candidates.length > 45 &&
    ctrl.state.sweepCount > 0 &&
    ctrl.state.sweepCount % 5 === 2 &&
    ctrl.rng() < 0.82;
  if (doRake) {
    let bestRx = 265;
    let bestRiceBalance = -999;
    for (let probe = 0; probe < 5; probe++) {
      const rx = 175 + ctrl.rng() * 190;
      const ry = archInnerYAtX(rx) - 10;
      let riceCount = 0;
      let lentilCount = 0;
      for (let i = 0; i < candidates.length; i++) {
        const g = candidates[i];
        if (Math.abs(g.x - rx) < 24 && g.y > ry - 20 && g.y < ry + 115) {
          if (g.kind === 'rice') riceCount++;
          else lentilCount++;
        }
      }
      const balance = riceCount - lentilCount * 1.3;
      if (balance > bestRiceBalance) {
        bestRiceBalance = balance;
        bestRx = rx;
      }
    }

    const ry = archInnerYAtX(bestRx) - 12;
    const destY = Math.min(430, ry + 128 + ctrl.rng() * 24);
    const pocket = pickSmartBankPocket(grains, 'rice', ctrl.rng);

    const rakeIds: number[] = [];
    for (let i = 0; i < candidates.length && rakeIds.length < 12; i++) {
      const g = candidates[i];
      if (g.kind === 'rice' && Math.abs(g.x - bestRx) < 26 && g.y > ry - 22 && g.y < destY + 14) {
        rakeIds.push(g.id);
      }
    }

    if (rakeIds.length >= 3) {
      return {
        kind: 'rake_align',
        targetKind: 'rice',
        anchorX: bestRx,
        anchorY: ry,
        destX: pocket.destX,
        destY,
        grainIds: rakeIds,
        pinchGap: 10.5,
      };
    }
  }

  // 4. Occasional human grip-reset tip clack or delicate slate tap for authentic ASMR texture
  if (
    candidates.length > 14 &&
    ctrl.state.sweepCount > 0 &&
    ctrl.state.sweepCount % 8 === 5 &&
    ctrl.rng() < 0.68
  ) {
    const tx = 205 + ctrl.rng() * 130;
    const ty = archInnerYAtX(tx) + 64 + ctrl.rng() * 76;
    const tapVariant: 'wood_clack' | 'slate_double' =
      ctrl.state.sweepCount % 2 === 0 ? 'wood_clack' : 'slate_double';
    return {
      kind: 'tap_settle',
      targetKind: preferredKind,
      anchorX: tx,
      anchorY: ty,
      destX: tx,
      destY: ty,
      grainIds: [],
      pinchGap: 12,
      tapVariant,
    };
  }

  // 5. Score candidates with purity & exposure awareness (lower rim & clean clusters first, then top corners)
  let bestScore = -1e9;
  let bestGrain = candidates[0];

  for (let i = 0; i < candidates.length; i++) {
    const g = candidates[i];
    const innerEdge = archInnerYAtX(g.x);
    const exposure = g.y - innerEdge;
    const kindBonus = g.kind === preferredKind ? 48 : 0;
    const activeBonus = g.zone === 'active' ? 74 : 0;
    const centerPenalty = Math.abs(g.x - WORLD_W * 0.5) * 0.1;
    const layerPenalty = g.layer * 24;

    let sameNeighbors = 0;
    let oppNearby = 0;
    for (let j = 0; j < candidates.length; j += 2) {
      const n = candidates[j];
      if (n.id === g.id) continue;
      const d = Math.hypot(n.x - g.x, n.y - g.y);
      if (d < 24) {
        if (n.kind === g.kind) sameNeighbors++;
        else oppNearby++;
      }
    }

    const purityScore = sameNeighbors * 12 - oppNearby * 20;
    const strayBonus =
      (g.kind === 'lentil' && g.x > WORLD_W * 0.54 ? 38 : 0) +
      (g.kind === 'rice' && g.x < WORLD_W * 0.46 ? 38 : 0);

    const score =
      exposure * 1.45 +
      kindBonus +
      activeBonus +
      purityScore +
      strayBonus -
      centerPenalty -
      layerPenalty +
      ctrl.rng() * 14;

    if (score > bestScore) {
      bestScore = score;
      bestGrain = g;
    }
  }

  // Gather pure multi-grain cluster around bestGrain (both layers welcome when pure!)
  const clusterRadius = bestGrain.kind === 'lentil' ? 34 : 40;
  const maxCluster = bestGrain.kind === 'lentil' ? 6 : 8;
  const clusterIds: number[] = [bestGrain.id];

  const nearbySame: { g: Grain; d: number }[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const g = candidates[i];
    if (g.id === bestGrain.id || g.kind !== bestGrain.kind) continue;
    const d = Math.hypot(g.x - bestGrain.x, g.y - bestGrain.y);
    if (d <= clusterRadius) {
      nearbySame.push({ g, d });
    }
  }
  nearbySame.sort((a, b) => a.d - b.d);

  for (let i = 0; i < nearbySame.length && clusterIds.length < maxCluster; i++) {
    const cand = nearbySame[i].g;
    const midX = (bestGrain.x + cand.x) * 0.5;
    const midY = (bestGrain.y + cand.y) * 0.5;
    if (!hasOppositeContaminant(grains, midX, midY, bestGrain.kind, 9.5)) {
      clusterIds.push(cand.id);
    }
  }

  const pocket = pickSmartBankPocket(grains, bestGrain.kind, ctrl.rng);
  const pinchGap =
    bestGrain.kind === 'lentil'
      ? Math.min(13.2, 8.6 + (clusterIds.length - 1) * 0.85)
      : Math.min(12.0, 7.8 + (clusterIds.length - 1) * 0.65);

  const ax = clampAnchorX(bestGrain.x);
  const ay = clampAnchorY(bestGrain.y);
  const liftCarry = hasOppositeNearPath(grains, ax, ay, pocket.destX, pocket.destY, bestGrain.kind);

  return {
    kind: 'pinch_sweep',
    targetKind: bestGrain.kind,
    anchorX: ax,
    anchorY: ay,
    destX: pocket.destX,
    destY: pocket.destY,
    grainIds: clusterIds,
    pinchGap,
    liftCarry,
  };
}

/** Computes realistic off-screen wrist butt anchor for a chopstick reaching target (tx, ty) */
function computeButtAnchor(
  side: 'left' | 'right',
  tipX: number,
  tipY: number,
  lift = 0
): { bx: number; by: number } {
  const baseRestX = side === 'left' ? REST_POSE.leftButtX : REST_POSE.rightButtX;
  const shift = (tipX - WORLD_W * 0.5) * 0.34;
  const spread = side === 'left' ? -16 : 16;
  // Index/middle finger stick (right) pivots subtly outward when lifted
  const indexPivot = side === 'right' ? lift * 7.5 : -lift * 2.5;
  const bx = Math.max(
    -18,
    Math.min(WORLD_W + 18, baseRestX + shift + (tipY > 520 ? spread : 0) + indexPivot)
  );
  const by = REST_POSE.leftButtY + Math.max(-42, (tipY - 340) * 0.22) - (side === 'right' ? lift * 5 : 0);
  return { bx, by };
}

function setStickTargets(
  left: Chopstick,
  right: Chopstick,
  lx: number,
  ly: number,
  rx: number,
  ry: number,
  lLift: number,
  rLift: number,
  breathPhase = 0,
  swayAmp = 0,
  fingerAsym = 1
): void {
  // Multi-harmonic living hand micro-motion (calmer when planted on slate, freer in air)
  const liftBlend = Math.min(1, (lLift + rLift) * 0.9 + 0.2);
  const amp = swayAmp * liftBlend;
  const swayX =
    amp > 0 ? (Math.sin(breathPhase * 1.15) * 0.62 + Math.sin(breathPhase * 2.41 + 0.9) * 0.38) * amp : 0;
  const swayY =
    amp > 0 ? (Math.cos(breathPhase * 0.88 + 0.3) * 0.64 + Math.sin(breathPhase * 1.97) * 0.36) * amp : 0;

  // Natural index-vs-thumb biomechanics: right (index) stick hovers a touch higher & wider when lifted
  const rLeadLift = rLift > 0.08 ? Math.min(1.15, rLift + 0.045 * fingerAsym) : rLift;
  const rOpenBias = rLift > 0.1 ? 1.4 * Math.min(1, rLift * 1.8) * fingerAsym : 0;
  const rYBias = rLift > 0.1 ? -1.6 * Math.min(1, rLift * 1.8) * fingerAsym : 0;

  const finalLx = lx + swayX * 0.88;
  const finalLy = ly + swayY * 0.88;
  const finalRx = rx + swayX * 1.05 + rOpenBias;
  const finalRy = ry + swayY * 1.02 + rYBias;

  left.targetTipX = finalLx;
  left.targetTipY = finalLy;
  right.targetTipX = finalRx;
  right.targetTipY = finalRy;
  const lb = computeButtAnchor('left', finalLx, finalLy, lLift);
  const rb = computeButtAnchor('right', finalRx, finalRy, rLeadLift);
  left.targetButtX = lb.bx;
  left.targetButtY = lb.by;
  right.targetButtX = rb.bx;
  right.targetButtY = rb.by;
  left.targetLift = lLift;
  right.targetLift = rLeadLift;
}

function beginPhase(
  ctrl: ChoreoController,
  left: Chopstick,
  right: Chopstick,
  nextPhase: ChoreoDebugState['phase'],
  duration: number
): void {
  ctrl.state.phase = nextPhase;
  ctrl.phaseTimer = 0;
  ctrl.phaseDuration = duration;
  ctrl.phaseStart = {
    lx: left.targetTipX,
    ly: left.targetTipY,
    rx: right.targetTipX,
    ry: right.targetTipY,
    lLift: left.targetLift,
    rLift: right.targetLift,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function unpinAll(grains: Grain[]): void {
  for (let i = 0; i < grains.length; i++) {
    grains[i].pinnedByChoreo = false;
  }
}

export interface ChoreoStepResult {
  newEvents: PhysicsEvent[];
  isRefilling: boolean;
  spawnedGrains: number;
}

/**
 * Advances the autonomous chopstick choreography state machine.
 * Uses continuous minimum-jerk quintic waypoints between every phase
 * for silky, organic human hand movement.
 */
export function stepChoreography(
  ctrl: ChoreoController,
  grains: Grain[],
  chopsticks: [Chopstick, Chopstick],
  dt: number,
  paceMult: number
): ChoreoStepResult {
  const newEvents: PhysicsEvent[] = [];
  const [left, right] = chopsticks;

  ctrl.breathPhase += dt;
  const effDt = dt * paceMult;
  ctrl.phaseTimer += effDt;
  let spawnedGrains = 0;

  // 24/7 Completion -> Scatter Grains Back Into Top Arch & Restart Sorting
  if (ctrl.state.phase === 'scatter_retract') {
    ctrl.activeLabel = 'All sorted';
    const q = easeQuintic(ctrl.phaseTimer / ctrl.phaseDuration);
    setStickTargets(
      left,
      right,
      lerp(ctrl.phaseStart.lx, 114, q),
      lerp(ctrl.phaseStart.ly, 718, q),
      lerp(ctrl.phaseStart.rx, WORLD_W - 114, q),
      lerp(ctrl.phaseStart.ry, 718, q),
      lerp(ctrl.phaseStart.lLift, 0.78, q),
      lerp(ctrl.phaseStart.rLift, 0.78, q),
      ctrl.breathPhase,
      1.6,
      0.8
    );

    if (ctrl.phaseTimer >= ctrl.phaseDuration) {
      ctrl.carryOffsets.clear();
      unpinAll(grains);
      prepareScatterQueue(ctrl, grains);
      beginPhase(ctrl, left, right, 'scatter_pour', 2.75);
    }
    return { newEvents, isRefilling: true, spawnedGrains };
  }

  if (ctrl.state.phase === 'scatter_pour') {
    ctrl.activeLabel = 'Scattering grains';
    ctrl.scatter.timer += dt;
    const progress = Math.min(1, ctrl.phaseTimer / ctrl.phaseDuration);
    const targetSoFar = Math.floor(easeQuintic(progress) * ctrl.scatter.queue.length);

    // Keep chopsticks calmly hovering at the sides while grains rain across the top arch
    setStickTargets(left, right, 114, 718, WORLD_W - 114, 718, 0.78, 0.82, ctrl.breathPhase, 1.5, 0.7);

    while (ctrl.scatter.launched < targetSoFar) {
      const id = ctrl.scatter.queue[ctrl.scatter.launched];
      ctrl.scatter.launched++;
      const g = findGrainById(grains, id);
      if (!g) continue;

      const tx = 10 + ctrl.rng() * (WORLD_W - 20);
      const inner = archInnerYAtX(tx);
      const isLooseRim = ctrl.rng() < 0.06;
      const ty = isLooseRim
        ? inner + 8 + ctrl.rng() * 58
        : Math.max(8, inner - Math.pow(ctrl.rng(), 0.72) * (inner - 8) + (ctrl.rng() - 0.5) * 10);

      g.pinnedByChoreo = false;
      g.falling = true;
      g.layer = isLooseRim ? 0 : ctrl.rng() < 0.42 ? 1 : 0;
      g.z = 0.65 + ctrl.rng() * 0.5;
      g.vz = 0.55 + ctrl.rng() * 0.65;
      const flightT = (g.vz + Math.sqrt(g.vz * g.vz + 2 * 2.8 * g.z)) / 2.8;
      g.vx = (tx - g.x) / flightT;
      g.vy = (ty - g.y) / flightT;
      g.angularVel = (ctrl.rng() - 0.5) * 6.5;
      g.zone = isLooseRim ? 'active' : 'mixed';
      g.sleepTimer = 0;
      spawnedGrains++;
    }

    if (progress >= 1) {
      beginPhase(ctrl, left, right, 'scatter_settle', 1.25);
    }
    return { newEvents, isRefilling: true, spawnedGrains };
  }

  if (ctrl.state.phase === 'scatter_settle') {
    ctrl.activeLabel = 'Settling';
    const q = easeQuintic(ctrl.phaseTimer / ctrl.phaseDuration);
    setStickTargets(
      left,
      right,
      lerp(ctrl.phaseStart.lx, REST_POSE.leftTipX, q),
      lerp(ctrl.phaseStart.ly, REST_POSE.leftTipY, q),
      lerp(ctrl.phaseStart.rx, REST_POSE.rightTipX, q),
      lerp(ctrl.phaseStart.ry, REST_POSE.rightTipY, q),
      lerp(ctrl.phaseStart.lLift, 0.25, q),
      lerp(ctrl.phaseStart.rLift, 0.25, q),
      ctrl.breathPhase,
      1.6,
      0.8
    );

    if (ctrl.phaseTimer >= ctrl.phaseDuration) {
      ctrl.scatter.active = false;
      ctrl.state.refillCount++;
      ctrl.cycleCount++;
      beginPhase(ctrl, left, right, 'idle', 0.22);
    }
    return { newEvents, isRefilling: true, spawnedGrains };
  }

  // Idle -> Gentle living hover while planning next skilled move
  if (ctrl.state.phase === 'idle') {
    setStickTargets(
      left,
      right,
      ctrl.phaseStart.lx,
      ctrl.phaseStart.ly,
      ctrl.phaseStart.rx,
      ctrl.phaseStart.ry,
      ctrl.phaseStart.lLift,
      ctrl.phaseStart.rLift,
      ctrl.breathPhase,
      1.6,
      0.8
    );
    if (ctrl.phaseTimer >= ctrl.phaseDuration) {
      const plan = planNextSortMove(grains, ctrl);
      ctrl.currentPlan = plan;
      ctrl.state.targetKind = plan.targetKind;
      ctrl.state.targetGrainIds = plan.grainIds;

      if (plan.kind === 'scatter') {
        beginPhase(ctrl, left, right, 'scatter_retract', 1.15);
      } else if (plan.kind === 'rake_align') {
        beginPhase(ctrl, left, right, 'rake_in', 0.54);
        ctrl.activeLabel = 'Combing rice';
      } else if (plan.kind === 'tap_settle') {
        const isWood = plan.tapVariant === 'wood_clack';
        beginPhase(ctrl, left, right, 'tap_settle', isWood ? 0.68 : 0.64);
        ctrl.activeLabel = isWood ? 'Adjusting grip' : 'Tapping slate';
      } else {
        const travel = Math.hypot(
          plan.anchorX - (left.tipX + right.tipX) * 0.5,
          plan.anchorY - (left.tipY + right.tipY) * 0.5
        );
        const dur = Math.max(0.36, Math.min(0.66, 0.24 + travel / 680));
        beginPhase(ctrl, left, right, 'approach', dur);
        ctrl.activeLabel = plan.targetKind === 'lentil' ? 'Sorting lentils' : 'Sorting rice';
      }
    }
    return { newEvents, isRefilling: false, spawnedGrains };
  }

  const plan = ctrl.currentPlan;
  if (!plan) {
    beginPhase(ctrl, left, right, 'idle', 0.2);
    return { newEvents, isRefilling: false, spawnedGrains };
  }

  const cluster = collectCluster(grains, plan.grainIds);
  const cx = clampAnchorX(cluster.length > 0 ? avgX(cluster) : plan.anchorX);
  const cy = clampAnchorY(cluster.length > 0 ? avgY(cluster) : plan.anchorY);
  const prevP = Math.max(0, (ctrl.phaseTimer - effDt) / ctrl.phaseDuration);
  const p = Math.min(1, ctrl.phaseTimer / ctrl.phaseDuration);
  const q = easeQuintic(p);

  switch (ctrl.state.phase) {
    case 'approach': {
      // Graceful curved hover-and-scan arc with a slight pre-drop poise at the end
      const openGap = plan.targetKind === 'lentil' ? 21.5 : 19.5;
      const scanArc = Math.sin(q * Math.PI);
      const wristSwingX = (cx > WORLD_W * 0.5 ? -9 : 9) * scanArc;
      const wristSwingY = -9 * scanArc;
      // Subtle human scan settle right before dipping down
      const scanPoise = easeQuintic(Math.min(1, p * 1.12));
      const lx = lerp(ctrl.phaseStart.lx, cx - openGap, scanPoise) + wristSwingX;
      const ly = lerp(ctrl.phaseStart.ly, cy - 3.5, scanPoise) + wristSwingY;
      const rx = lerp(ctrl.phaseStart.rx, cx + openGap, scanPoise) + wristSwingX;
      const ry = lerp(ctrl.phaseStart.ry, cy - 3.5, scanPoise) + wristSwingY;
      const lLift = lerp(ctrl.phaseStart.lLift, 0.48, q) + scanArc * 0.16;
      const rLift = lerp(ctrl.phaseStart.rLift, 0.53, q) + scanArc * 0.18;

      setStickTargets(left, right, lx, ly, rx, ry, lLift, rLift, ctrl.breathPhase, 1.85, 1.0);

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        beginPhase(ctrl, left, right, 'lower', 0.24);
      }
      break;
    }

    case 'lower': {
      // Thumb stick anchors a hair earlier while index stick touches down naturally
      const restGap = plan.targetKind === 'lentil' ? 18 : 16.5;
      const lDrop = easeQuintic(Math.min(1, p * 1.08));
      const rDrop = easeQuintic(p);
      setStickTargets(
        left,
        right,
        lerp(ctrl.phaseStart.lx, cx - restGap, q),
        lerp(ctrl.phaseStart.ly, cy, q),
        lerp(ctrl.phaseStart.rx, cx + restGap, q),
        lerp(ctrl.phaseStart.ry, cy, q),
        lerp(ctrl.phaseStart.lLift, 0.0, lDrop),
        lerp(ctrl.phaseStart.rLift, 0.0, rDrop),
        ctrl.breathPhase,
        0.55,
        0.35
      );

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        newEvents.push({
          type: 'slate_tap',
          x: cx,
          y: cy,
          intensity: 0.4 + ctrl.rng() * 0.2,
          kind: plan.targetKind,
        });
        beginPhase(ctrl, left, right, 'pinch', 0.23);
      }
      break;
    }

    case 'pinch': {
      // Smoothly close tips around the cluster and capture clean compact carry offsets
      setStickTargets(
        left,
        right,
        lerp(ctrl.phaseStart.lx, cx - plan.pinchGap, q),
        lerp(ctrl.phaseStart.ly, cy + 1.5, q),
        lerp(ctrl.phaseStart.rx, cx + plan.pinchGap, q),
        lerp(ctrl.phaseStart.ry, cy + 1.5, q),
        0.0,
        0.0,
        ctrl.breathPhase,
        0.4,
        0
      );

      // Gently nudge cluster slightly inward during the squeeze
      for (let i = 0; i < cluster.length; i++) {
        const g = cluster[i];
        g.x += (cx - g.x) * Math.min(1, effDt * 4.5);
        g.y += (cy - g.y) * Math.min(1, effDt * 4.5);
        g.sleepTimer = 0;
      }

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        newEvents.push({
          type: 'wood_click',
          x: cx,
          y: cy,
          intensity: 0.34 + ctrl.rng() * 0.2,
          kind: plan.targetKind,
        });

        captureCarryOffsets(ctrl, cluster, cx, cy, plan.targetKind);
        ctrl.prevSweepX = cx;
        ctrl.prevSweepY = cy;
        plan.anchorX = cx;
        plan.anchorY = cy;

        const dist = Math.hypot(plan.destX - cx, plan.destY - cy);
        const sweepDur = Math.max(0.58, Math.min(1.22, dist / 265));
        beginPhase(ctrl, left, right, 'sweep', sweepDur);
      }
      break;
    }

    case 'sweep': {
      // Graceful human Bezier arc: lifts slightly above mixed piles when carrying, or slides on clear slate
      const sp = easeHumanSweep(p);
      const isLentil = plan.targetKind === 'lentil';

      const midX = (plan.anchorX + plan.destX) * 0.5 + (isLentil ? -14 : 14);
      const midY = (plan.anchorY + plan.destY) * 0.5 + 30;
      const omt = 1 - sp;
      const curX = omt * omt * plan.anchorX + 2 * omt * sp * midX + sp * sp * plan.destX;
      const curY = omt * omt * plan.anchorY + 2 * omt * sp * midY + sp * sp * plan.destY;

      const sweepVx = dt > 1e-4 ? (curX - ctrl.prevSweepX) / dt : 0;
      const sweepVy = dt > 1e-4 ? (curY - ctrl.prevSweepY) / dt : 0;
      ctrl.prevSweepX = curX;
      ctrl.prevSweepY = curY;

      const bankLipLift = p > 0.72 ? easeQuintic((p - 0.72) / 0.28) * 0.18 : 0;
      const carryLift = Math.max(plan.liftCarry ? Math.sin(p * Math.PI) * 0.52 : 0.0, bankLipLift);
      const carryZ = carryLift * 0.72;

      setStickTargets(
        left,
        right,
        curX - plan.pinchGap,
        curY,
        curX + plan.pinchGap,
        curY,
        carryLift,
        carryLift,
        ctrl.breathPhase,
        plan.liftCarry ? 0.85 : 0.55,
        plan.liftCarry ? 0.25 : 0
      );

      // Carry pinned cluster smoothly using captured organic offsets (zero snapping!)
      for (let i = 0; i < cluster.length; i++) {
        const g = cluster[i];
        const off = ctrl.carryOffsets.get(g.id);
        const ox = off ? off.dx : 0;
        const oy = off ? off.dy : 0;
        const targetGx = curX + ox;
        const targetGy = curY + oy;
        g.x += (targetGx - g.x) * Math.min(1, effDt * 24);
        g.y += (targetGy - g.y) * Math.min(1, effDt * 24);
        g.z = carryZ;
        g.vx = sweepVx;
        g.vy = sweepVy;
        g.sleepTimer = 0;
        if (g.kind === 'rice' && off) {
          g.angle += shortestAngleDiff(g.angle, off.targetAngle) * Math.min(1, effDt * 6);
        }
      }

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        releaseClusterIntoBank(ctrl, cluster, isLentil, sweepVx, sweepVy);
        newEvents.push({
          type: 'grain_hit',
          x: curX,
          y: curY,
          intensity: 0.44,
          kind: plan.targetKind,
        });
        const doTuck = cluster.length >= 2 || ctrl.state.sweepCount % 2 === 0;
        beginPhase(ctrl, left, right, 'release', doTuck ? 0.34 : 0.24);
      }
      break;
    }

    case 'release': {
      // Part tips, perform a delicate bank-edge tuck on clusters, then index-led lift off
      const isLentil = plan.targetKind === 'lentil';
      const spread = isLentil ? 21 : 22;
      const bias = isLentil ? 10 : -10;
      const doTuck = cluster.length >= 2 || ctrl.state.sweepCount % 2 === 0;

      if (doTuck) {
        // Gentle inward bank tuck wave (0..0.48), then smooth lift & part (0.48..1.0)
        const tuckWave = p < 0.48 ? Math.sin((p / 0.48) * Math.PI) : 0;
        const tuckShift = (isLentil ? -5.2 : 5.2) * tuckWave;
        const liftProgress = p <= 0.44 ? 0 : easeQuintic((p - 0.44) / 0.56);
        const openProgress = easeQuintic(Math.min(1, p * 1.15));

        setStickTargets(
          left,
          right,
          lerp(ctrl.phaseStart.lx, plan.destX - spread + bias, openProgress) + tuckShift,
          lerp(ctrl.phaseStart.ly, plan.destY - 4, openProgress),
          lerp(ctrl.phaseStart.rx, plan.destX + spread + bias, openProgress) + tuckShift,
          lerp(ctrl.phaseStart.ry, plan.destY - 4, openProgress),
          lerp(ctrl.phaseStart.lLift, 0.52, liftProgress) + tuckWave * 0.05,
          lerp(ctrl.phaseStart.rLift, 0.58, liftProgress) + tuckWave * 0.08,
          ctrl.breathPhase,
          1.4,
          1.0
        );

        if (prevP < 0.34 && p >= 0.34) {
          newEvents.push({
            type: 'grain_hit',
            x: plan.destX + tuckShift,
            y: plan.destY,
            intensity: 0.28,
            kind: plan.targetKind,
          });
        }
      } else {
        setStickTargets(
          left,
          right,
          lerp(ctrl.phaseStart.lx, plan.destX - spread + bias, q),
          lerp(ctrl.phaseStart.ly, plan.destY - 4, q),
          lerp(ctrl.phaseStart.rx, plan.destX + spread + bias, q),
          lerp(ctrl.phaseStart.ry, plan.destY - 4, q),
          lerp(ctrl.phaseStart.lLift, 0.52, q),
          lerp(ctrl.phaseStart.rLift, 0.57, q),
          ctrl.breathPhase,
          1.5,
          1.0
        );
      }

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        ctrl.state.sweepCount++;
        if (ctrl.lastSortedKind === plan.targetKind) {
          ctrl.consecutiveSameKind++;
        } else {
          ctrl.lastSortedKind = plan.targetKind;
          ctrl.consecutiveSameKind = 1;
        }
        // Flow gracefully straight into the next pickup most of the time, with occasional poised center breathers
        if (ctrl.state.sweepCount % 6 === 0) {
          beginPhase(ctrl, left, right, 'retract', 0.34);
        } else {
          beginPhase(ctrl, left, right, 'idle', 0.06 + ctrl.rng() * 0.08);
        }
      }
      break;
    }

    case 'retract': {
      // Glide smoothly back toward poised mid-table stance with subtle living hand variation
      const restLx = REST_POSE.leftTipX + Math.sin(ctrl.state.sweepCount * 1.3) * 11;
      const restRx = REST_POSE.rightTipX + Math.cos(ctrl.state.sweepCount * 1.1) * 11;
      const archLift = Math.sin(q * Math.PI) * 0.08;
      setStickTargets(
        left,
        right,
        lerp(ctrl.phaseStart.lx, restLx, q),
        lerp(ctrl.phaseStart.ly, REST_POSE.leftTipY + 18, q),
        lerp(ctrl.phaseStart.rx, restRx, q),
        lerp(ctrl.phaseStart.ry, REST_POSE.rightTipY + 18, q),
        lerp(ctrl.phaseStart.lLift, 0.58, q) + archLift,
        lerp(ctrl.phaseStart.rLift, 0.64, q) + archLift * 1.15,
        ctrl.breathPhase,
        2.1,
        1.0
      );

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        beginPhase(ctrl, left, right, 'idle', 0.12 + ctrl.rng() * 0.14);
      }
      break;
    }

    // === SKILLED PARALLEL RICE COMB + ALIGN + SWEEP TO RIGHT BANK ===
    case 'rake_in': {
      const scanArc = Math.sin(q * Math.PI);
      setStickTargets(
        left,
        right,
        lerp(ctrl.phaseStart.lx, plan.anchorX - 24, q),
        lerp(ctrl.phaseStart.ly, plan.anchorY, q),
        lerp(ctrl.phaseStart.rx, plan.anchorX + 24, q),
        lerp(ctrl.phaseStart.ry, plan.anchorY, q),
        lerp(ctrl.phaseStart.lLift, 0.0, q) + scanArc * 0.14,
        lerp(ctrl.phaseStart.rLift, 0.0, q) + scanArc * 0.18,
        ctrl.breathPhase,
        1.1,
        0.7
      );

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        newEvents.push({
          type: 'slate_tap',
          x: plan.anchorX,
          y: plan.anchorY,
          intensity: 0.44,
          kind: 'rice',
        });
        beginPhase(ctrl, left, right, 'rake_drag', 0.96);
      }
      break;
    }

    case 'rake_drag': {
      const rp = easeQuintic(p);
      const curY = lerp(plan.anchorY, plan.destY, rp);
      // Gentle natural hand weave while combing rice downward
      const combSway = Math.sin(rp * Math.PI * 2.5) * 2.2;
      const gap = lerp(24, 15.5, rp);
      setStickTargets(
        left,
        right,
        plan.anchorX - gap + combSway * 0.5,
        curY,
        plan.anchorX + gap + combSway * 0.5,
        curY,
        0.0,
        0.0,
        ctrl.breathPhase,
        0.45,
        0
      );

      // Gently herd & align rice grains caught in the corridor; softly deflect stray lentils out
      for (let i = 0; i < grains.length; i++) {
        const g = grains[i];
        if (g.falling || g.zone === 'leftBank' || g.zone === 'rightBank') continue;
        if (Math.abs(g.x - plan.anchorX) < 23 && g.y >= curY - 42 && g.y <= curY + 26) {
          if (g.kind === 'rice') {
            g.vy = Math.max(g.vy, 92);
            // Gently draw toward ribbon center and align neatly along the vertical rake axis
            g.vx += (plan.anchorX - g.x) * 2.5 * effDt * 12;
            g.angle += shortestAngleDiff(g.angle, Math.PI * 0.44) * Math.min(1, effDt * 4.5);
            g.sleepTimer = 0;
          } else {
            // Skilled rejection: nudge any stray lentil lightly outside the left stick
            g.vx -= 68 * effDt * 12;
            g.sleepTimer = 0;
          }
        }
      }

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        // Re-collect pure rice grains sitting neatly in the raked pocket!
        const rakedRice: Grain[] = [];
        for (let i = 0; i < grains.length && rakedRice.length < 10; i++) {
          const g = grains[i];
          if (
            !g.falling &&
            g.kind === 'rice' &&
            Math.abs(g.x - plan.anchorX) < 20 &&
            Math.abs(g.y - plan.destY) < 42
          ) {
            rakedRice.push(g);
          }
        }
        if (rakedRice.length > 0) {
          plan.grainIds = rakedRice.map((g) => g.id);
        }
        beginPhase(ctrl, left, right, 'rake_squeeze', 0.34);
      }
      break;
    }

    case 'rake_squeeze': {
      const targetX = cluster.length > 0 ? avgX(cluster) : plan.anchorX;
      const targetY = cluster.length > 0 ? avgY(cluster) : plan.destY;
      setStickTargets(
        left,
        right,
        lerp(ctrl.phaseStart.lx, targetX - 9.5, q),
        lerp(ctrl.phaseStart.ly, targetY, q),
        lerp(ctrl.phaseStart.rx, targetX + 9.5, q),
        lerp(ctrl.phaseStart.ry, targetY, q),
        0.0,
        0.0,
        ctrl.breathPhase,
        0.35,
        0
      );

      for (let i = 0; i < cluster.length; i++) {
        const g = cluster[i];
        g.x += (targetX - g.x) * Math.min(1, effDt * 4);
        g.angle += shortestAngleDiff(g.angle, Math.PI * 0.48) * Math.min(1, effDt * 5);
        g.sleepTimer = 0;
      }

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        newEvents.push({
          type: 'wood_click',
          x: targetX,
          y: targetY,
          intensity: 0.38,
          kind: 'rice',
        });

        if (cluster.length > 0) {
          captureCarryOffsets(ctrl, cluster, targetX, targetY, 'rice');
          plan.anchorX = targetX;
          plan.anchorY = targetY;
          ctrl.prevSweepX = targetX;
          ctrl.prevSweepY = targetY;
          const pocket = pickSmartBankPocket(grains, 'rice', ctrl.rng);
          plan.destX = pocket.destX;
          plan.destY = pocket.destY;
          const dist = Math.hypot(plan.destX - targetX, plan.destY - targetY);
          beginPhase(ctrl, left, right, 'rake_sweep', Math.max(0.62, Math.min(1.15, dist / 260)));
        } else {
          beginPhase(ctrl, left, right, 'release', 0.25);
        }
      }
      break;
    }

    case 'rake_sweep': {
      // Deliver the neatly gathered rice ribbon cleanly into the right basmati bank!
      const sp = easeHumanSweep(p);
      const midX = (plan.anchorX + plan.destX) * 0.5 + 16;
      const midY = (plan.anchorY + plan.destY) * 0.5 + 28;
      const omt = 1 - sp;
      const curX = omt * omt * plan.anchorX + 2 * omt * sp * midX + sp * sp * plan.destX;
      const curY = omt * omt * plan.anchorY + 2 * omt * sp * midY + sp * sp * plan.destY;

      const sweepVx = dt > 1e-4 ? (curX - ctrl.prevSweepX) / dt : 0;
      const sweepVy = dt > 1e-4 ? (curY - ctrl.prevSweepY) / dt : 0;
      ctrl.prevSweepX = curX;
      ctrl.prevSweepY = curY;

      setStickTargets(left, right, curX - 9.5, curY, curX + 9.5, curY, 0.0, 0.0, ctrl.breathPhase, 0.55, 0);

      for (let i = 0; i < cluster.length; i++) {
        const g = cluster[i];
        const off = ctrl.carryOffsets.get(g.id);
        const targetGx = curX + (off ? off.dx : 0);
        const targetGy = curY + (off ? off.dy : 0);
        g.x += (targetGx - g.x) * Math.min(1, effDt * 22);
        g.y += (targetGy - g.y) * Math.min(1, effDt * 22);
        g.vx = sweepVx;
        g.vy = sweepVy;
        g.sleepTimer = 0;
        if (off) {
          g.angle += shortestAngleDiff(g.angle, off.targetAngle) * Math.min(1, effDt * 6);
        }
      }

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        releaseClusterIntoBank(ctrl, cluster, false, sweepVx, sweepVy);
        newEvents.push({
          type: 'grain_hit',
          x: curX,
          y: curY,
          intensity: 0.46,
          kind: 'rice',
        });
        beginPhase(ctrl, left, right, 'release', 0.25);
      }
      break;
    }

    case 'tap_settle': {
      const isWood = plan.tapVariant === 'wood_clack';
      if (isWood) {
        // Human grip-reset: hover calmly and softly clack wooden tips together twice
        const hoverPos = easeQuintic(Math.min(1, p * 2.2));
        const clackPulse =
          Math.exp(-Math.pow((p - 0.36) / 0.085, 2)) +
          Math.exp(-Math.pow((p - 0.72) / 0.085, 2));
        const halfGap = lerp(15.5, 2.35, Math.min(1, clackPulse));
        const cxMid = lerp((ctrl.phaseStart.lx + ctrl.phaseStart.rx) * 0.5, plan.anchorX, hoverPos);
        const cyMid = lerp((ctrl.phaseStart.ly + ctrl.phaseStart.ry) * 0.5, plan.anchorY, hoverPos);

        setStickTargets(
          left,
          right,
          cxMid - halfGap,
          cyMid + clackPulse * 2,
          cxMid + halfGap,
          cyMid - 2 + clackPulse * 2,
          lerp(ctrl.phaseStart.lLift, 0.45, hoverPos) - clackPulse * 0.05,
          lerp(ctrl.phaseStart.rLift, 0.47, hoverPos) - clackPulse * 0.05,
          ctrl.breathPhase,
          1.4,
          0.45
        );

        if (prevP < 0.36 && p >= 0.36) {
          newEvents.push({
            type: 'wood_click',
            x: cxMid,
            y: cyMid,
            intensity: 0.5,
            kind: 'rice',
          });
        }
        if (prevP < 0.72 && p >= 0.72) {
          newEvents.push({
            type: 'wood_click',
            x: cxMid,
            y: cyMid,
            intensity: 0.4,
            kind: 'rice',
          });
        }
      } else {
        // Crisp two-beat slate touch (index tip follows thumb tip by a soft beat)
        const moveIn = easeQuintic(Math.min(1, p * 1.65));
        const bounceL = Math.abs(Math.sin(p * Math.PI * 2));
        const bounceR = Math.abs(Math.sin(Math.max(0, p - 0.03) * Math.PI * 2));
        setStickTargets(
          left,
          right,
          lerp(ctrl.phaseStart.lx, plan.anchorX - 14.5, moveIn),
          lerp(ctrl.phaseStart.ly, plan.anchorY, moveIn),
          lerp(ctrl.phaseStart.rx, plan.anchorX + 14.5, moveIn),
          lerp(ctrl.phaseStart.ry, plan.anchorY - 4.5, moveIn),
          bounceL * 0.4,
          bounceR * 0.44,
          ctrl.breathPhase,
          0.9,
          0.7
        );

        if (prevP < 0.25 && p >= 0.25) {
          newEvents.push({
            type: 'slate_tap',
            x: plan.anchorX,
            y: plan.anchorY,
            intensity: 0.52,
            kind: 'rice',
          });
        }
        if (prevP < 0.75 && p >= 0.75) {
          newEvents.push({
            type: 'slate_tap',
            x: plan.anchorX,
            y: plan.anchorY,
            intensity: 0.42,
            kind: 'rice',
          });
        }
      }

      if (ctrl.phaseTimer >= ctrl.phaseDuration) {
        ctrl.state.sweepCount++;
        beginPhase(ctrl, left, right, 'retract', 0.36);
      }
      break;
    }
  }

  return { newEvents, isRefilling: false, spawnedGrains };
}

/** Captures smooth, non-snapping local carry offsets inside the chopstick pinch */
function captureCarryOffsets(
  ctrl: ChoreoController,
  cluster: Grain[],
  cx: number,
  cy: number,
  kind: GrainKind
): void {
  ctrl.carryOffsets.clear();
  for (let i = 0; i < cluster.length; i++) {
    const g = cluster[i];
    g.pinnedByChoreo = true;
    g.sleepTimer = 0;

    // Preserve natural cluster arrangement compressed gently to fit cleanly between tips
    const rawDx = g.x - cx;
    const rawDy = g.y - cy;
    const maxW = kind === 'lentil' ? 6.5 : 5.5;
    const maxH = kind === 'lentil' ? 14 : 20;
    const dx = Math.max(-maxW, Math.min(maxW, rawDx * 0.48));
    const dy = Math.max(-maxH, Math.min(maxH, rawDy * 0.55 + (i - (cluster.length - 1) * 0.5) * 3.5));

    ctrl.carryOffsets.set(g.id, {
      dx,
      dy,
      targetAngle: kind === 'rice' ? Math.PI * 0.48 + (ctrl.rng() - 0.5) * 0.35 : g.angle,
    });
  }
}

/** Releases grains smoothly into the target bank with realistic residual glide & natural heaping */
function releaseClusterIntoBank(
  ctrl: ChoreoController,
  cluster: Grain[],
  isLentil: boolean,
  sweepVx: number,
  sweepVy: number
): void {
  const nudgeDir = isLentil ? -1 : 1;
  for (let i = 0; i < cluster.length; i++) {
    const g = cluster[i];
    g.pinnedByChoreo = false;
    g.z = 0;
    g.layer = ctrl.rng() < 0.34 ? 1 : 0;
    g.vx = sweepVx * 0.2 + nudgeDir * (22 + ctrl.rng() * 18);
    g.vy = sweepVy * 0.18 + (ctrl.rng() - 0.3) * 16;
    g.sleepTimer = 0;
    if (isLentil) ctrl.sortedLentilsTotal++;
    else ctrl.sortedRiceTotal++;
  }
  ctrl.carryOffsets.clear();
}

/** Selects excess sorted bank grains to launch back into a freshly scattered top arch */
function prepareScatterQueue(ctrl: ChoreoController, grains: Grain[]): void {
  const leftBank: Grain[] = [];
  const rightBank: Grain[] = [];
  const others: Grain[] = [];

  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (g.zone === 'leftBank') leftBank.push(g);
    else if (g.zone === 'rightBank') rightBank.push(g);
    else others.push(g);
  }

  // Keep tidy starter outer rims (72 lentils left, 88 rice right) and scatter the rest
  leftBank.sort((a, b) => a.x - b.x);
  rightBank.sort((a, b) => b.x - a.x);

  const queue: number[] = [];
  for (let i = 72; i < leftBank.length; i++) queue.push(leftBank[i].id);
  for (let i = 88; i < rightBank.length; i++) queue.push(rightBank[i].id);
  for (let i = 0; i < others.length; i++) queue.push(others[i].id);

  // Shuffle deterministically so lentils and rice interleave naturally as they rain down
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(ctrl.rng() * (i + 1));
    const tmp = queue[i];
    queue[i] = queue[j];
    queue[j] = tmp;
  }

  ctrl.scatter = {
    active: true,
    queue,
    launched: 0,
    timer: 0,
  };
}

function findGrainById(grains: Grain[], id: number): Grain | undefined {
  for (let i = 0; i < grains.length; i++) {
    if (grains[i].id === id) return grains[i];
  }
  return undefined;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from) % Math.PI;
  if (diff > Math.PI * 0.5) diff -= Math.PI;
  if (diff < -Math.PI * 0.5) diff += Math.PI;
  return diff;
}

function collectCluster(grains: Grain[], ids: number[]): Grain[] {
  if (ids.length === 0) return [];
  const res: Grain[] = [];
  for (let i = 0; i < grains.length; i++) {
    const g = grains[i];
    if (ids.includes(g.id)) res.push(g);
  }
  return res;
}

function avgX(grains: Grain[]): number {
  let s = 0;
  for (let i = 0; i < grains.length; i++) s += grains[i].x;
  return s / grains.length;
}

function avgY(grains: Grain[]): number {
  let s = 0;
  for (let i = 0; i < grains.length; i++) s += grains[i].y;
  return s / grains.length;
}

export function getWorldBounds(): { width: number; height: number } {
  return { width: WORLD_W, height: WORLD_H };
}
