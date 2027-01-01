export type GrainKind = 'rice' | 'lentil';

export type GameMode = 'playing' | 'paused';

export type SortingPace = 'calm' | 'natural' | 'brisk';

export type FrameMode = 'vertical' | 'fill';

export type GrainZone = 'mixed' | 'leftBank' | 'rightBank' | 'active';

export interface Grain {
  id: number;
  kind: GrainKind;
  /** Center X in logical world coordinates (0..540) */
  x: number;
  /** Center Y in logical world coordinates (0..960) */
  y: number;
  vx: number;
  vy: number;
  /** Rotation angle in radians (used mainly for rice capsules) */
  angle: number;
  angularVel: number;
  /** Effective collision radius (lentil radius, or rice minor half-width) */
  radius: number;
  /** Half-length along main axis (0 for lentils, ~10-12 for rice) */
  halfLen: number;
  /** Relative mass */
  mass: number;
  /** Visual height offset (0 = resting flat on slate, >0 = slightly lifted/layered in pile) */
  layer: number;
  /** Pre-selected sprite atlas variant index */
  variant: number;
  /** Visual seed for micro shadow & tint */
  seed: number;
  /** Sleep accumulator for crisp zero-jitter resting piles */
  sleepTimer: number;
  /** Logical classification of where the grain lives */
  zone: GrainZone;
  /** Whether the grain is currently marked as a falling refill grain */
  falling: boolean;
  /** Elevation while pouring (0 on slate, up to 1.0 when dropping from above) */
  z: number;
  vz: number;
  /** Whether this grain is gently pinned/held in a chopstick pinch */
  pinnedByChoreo: boolean;
  /** Brief flash/highlight or cooldown for collision audio */
  soundCooldown: number;
}

export interface Chopstick {
  side: 'left' | 'right';
  /** Tip position in world coordinates */
  tipX: number;
  tipY: number;
  /** Off-screen butt anchor in world coordinates (subtle human wrist pivot) */
  buttX: number;
  buttY: number;
  /** Previous frame tip coordinates for kinematic velocity */
  prevTipX: number;
  prevTipY: number;
  /** Tip velocity in px/s */
  vx: number;
  vy: number;
  /** Butt velocity in px/s for critically damped wrist follow */
  buttVx: number;
  buttVy: number;
  /** Lift height off slate: 0 = pressing/sliding on slate, 1 = lifted above grains */
  lift: number;
  /** Lift vertical velocity for smooth touchdown/liftoff easing */
  liftVel: number;
  /** Target states driven by choreography */
  targetTipX: number;
  targetTipY: number;
  targetButtX: number;
  targetButtY: number;
  targetLift: number;
  /** Taper geometry */
  tipRadius: number;
  buttRadius: number;
  /** Wood angle cached for renderer */
  angle: number;
  /** Length cached for renderer */
  length: number;
  /** Number of grains actively touching this stick this frame */
  contactCount: number;
  /** Kinetic energy of grains being swept by this stick */
  pushEnergy: number;
  /** Whether stick just landed on the slate (triggers soft wood-slate tap) */
  justLanded: boolean;
}

export interface PhysicsEvent {
  type: 'grain_hit' | 'chopstick_grain' | 'slate_tap' | 'wood_click' | 'pour_land';
  x: number;
  y: number;
  intensity: number;
  kind?: GrainKind;
}

export interface DustParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  life: number;
  maxLife: number;
  kind: GrainKind;
}

export interface ChoreoDebugState {
  phase:
    | 'idle'
    | 'approach'
    | 'lower'
    | 'pinch'
    | 'sweep'
    | 'release'
    | 'retract'
    | 'rake_in'
    | 'rake_drag'
    | 'rake_squeeze'
    | 'rake_sweep'
    | 'tap_settle'
    | 'scatter_retract'
    | 'scatter_pour'
    | 'scatter_settle';
  targetKind: GrainKind | null;
  targetGrainIds: number[];
  sweepCount: number;
  refillCount: number;
}

export interface SimStats {
  mode: GameMode;
  pace: SortingPace;
  muted: boolean;
  volume: number;
  frameMode: FrameMode;
  cleanFeed: boolean;
  lentilsSorted: number;
  riceSorted: number;
  mixedRemaining: number;
  initialMixed: number;
  cycleCount: number;
  isRefilling: boolean;
  /** Normalized 0..1 progress of current cycle */
  cycleProgress: number;
  activeMotion: string;
}

export const WORLD_W = 540;
export const WORLD_H = 960;

/** Reference bank zones matching the attached studio photograph */
export const LEFT_BANK = {
  /** Edge X curve center for sorted orange red lentils */
  topY: 410,
  bottomY: 960,
  maxWidth: 112,
  dropX: 46,
  dropY: 640,
} as const;

export const RIGHT_BANK = {
  /** Edge X curve center for sorted ivory basmati rice */
  topY: 410,
  bottomY: 960,
  maxWidth: 116,
  dropX: 494,
  dropY: 640,
} as const;

export const ARCH_GEOMETRY = {
  centerX: WORLD_W / 2,
  /** Inner arch curve apex near top-center */
  innerApexY: 192,
  /** How far down the arch dips at left & right edges */
  edgeDipY: 138,
  /** Minimum thickness of the dense background crescent */
  baseThickness: 175,
  /** Inner elliptical radius defining the central slate clearing */
  rx: 255,
  ry: 175,
  cy: 315,
} as const;

export const PACE_MULTIPLIER: Record<SortingPace, number> = {
  calm: 0.72,
  natural: 1.0,
  brisk: 1.42,
};

export const REST_POSE = {
  leftTipX: 214,
  leftTipY: 292,
  leftButtX: 76,
  leftButtY: 992,
  rightTipX: 332,
  rightTipY: 276,
  rightButtX: 472,
  rightButtY: 992,
} as const;
