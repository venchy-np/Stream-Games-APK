export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type PlatformKind =
  | 'static'
  | 'checkpoint'
  | 'moving'
  | 'blink'
  | 'bounce'
  | 'ladder'
  | 'finish';

export type PropKind =
  | 'window-tower'
  | 'monument-arch'
  | 'side-pillar'
  | 'cloud-beacon';

export type JumpTrick =
  | 'stride'
  | 'frontflip'
  | 'spin360'
  | 'corkscrew'
  | 'hoverglide'
  | 'superleap';

export type RedeemKind =
  | 'tnt'
  | 'meteor'
  | 'speedboost'
  | 'hoverboard'
  | 'drone'
  | 'jumpboost'
  | 'shield'
  | 'fly';

export interface RedeemToast {
  id: number;
  kind: RedeemKind;
  username: string;
  label: string;
}

export interface MostActiveUser {
  username: string;
  count: number;
  avatarUrl?: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MovingSpec {
  axis: 'x' | 'y' | 'z';
  amplitude: number;
  speed: number;
  phase: number;
}

export interface BlinkSpec {
  period: number; // full cycle duration in seconds
  phase: number; // offset in seconds
  solidRatio: number; // fraction of cycle where tile is solid (warning happens near end)
}

export interface LadderSpec {
  bottomY: number;
  topY: number;
  /** World-space bottom point where avatar grabs the ladder */
  footX: number;
  footZ: number;
  /** World-space point on top deck where avatar vaults onto the platform */
  exitX: number;
  exitZ: number;
  /** Facing yaw while climbing (avatar faces into the ladder wall) */
  facingYaw: number;
  width: number;
  rungCount: number;
}

export interface LadderClimbState {
  platformId: string;
  targetPlatformIndex: number;
  startX: number;
  startY: number;
  startZ: number;
  topY: number;
  exitX: number;
  exitZ: number;
  facingYaw: number;
  elapsed: number;
  duration: number;
  /** 0..0.78 climbing vertically, 0.78..1.0 smooth vault onto top deck */
  phase: 'climb' | 'vault';
}

export interface FlyState {
  elapsed: number;
  duration: number;
  cruiseAltOffset: number;
  bankAngle: number;
  landingSeq: number | null;
  landingStartX: number;
  landingStartY: number;
  landingStartZ: number;
  landingTargetX: number;
  landingTargetY: number;
  landingTargetZ: number;
}

export interface SpinnerHazard {
  id: string;
  pivot: Vec3;
  length: number;
  thickness: number;
  heightOffset: number;
  speed: number;
  phase: number;
  color: number;
}

export interface PlatformDef {
  id: string;
  seqIndex: number; // Monotonically increasing global platform index (0, 1, 2, ...)
  stage: number; // 1-indexed stage
  stageName?: string;
  kind: PlatformKind;
  position: Vec3; // center of box at t=0
  size: Vec3; // width (x), thickness (y), depth (z)
  color: number;
  accentColor?: number;
  moving?: MovingSpec;
  blink?: BlinkSpec;
  ladder?: LadderSpec;
  bounceVelocity?: number;
  checkpointIndex?: number; // 0 = spawn, 1..N = checkpoints
  portalYaw?: number; // radians, rotation around Y for checkpoint gate
  hasBackTier?: boolean;
  label?: string;
}

export interface PropDef {
  id: string;
  seqAnchor: number; // Global platform seqIndex this prop belongs near (for pruning)
  kind: PropKind;
  position: Vec3; // bottom center
  size: Vec3;
  color: number;
  yaw?: number;
}

export interface StreamGeneratorState {
  nextSeqIndex: number;
  nextStage: number;
  nextCheckpointIndex: number;
  cursorX: number;
  cursorY: number;
  cursorZ: number;
  headingYaw: number; // radians, 0 = -Z, +PI/2 = -X
  rngSeed: number;
  themeDeck: number[]; // Shuffled indices into STAGE_THEMES so names don't repeat
}

export interface CourseDef {
  platforms: PlatformDef[];
  hazards: SpinnerHazard[];
  props: PropDef[];
  startSeqIndex: number; // seqIndex of platforms[0]
  infinite: boolean;
  stageNames: string[]; // Recent / indexed stage names
  generator: StreamGeneratorState;
  killY: number;
}

export interface JumpArc {
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetPlatformIndex: number; // Global seqIndex
  elapsed: number;
  duration: number;
  peakHeight: number;
  trick: JumpTrick;
  isBounce: boolean;
  platformsSkipped: number;
}

export interface PlayerState {
  x: number;
  y: number; // feet Y position
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number; // facing direction in radians (0 = -Z)
  grounded: boolean;
  groundPlatformId: string | null;
  currentPlatformIndex: number; // Global seqIndex
  jumpArc: JumpArc | null;
  ladderClimb: LadderClimbState | null;
  flyState: FlyState | null;
  jumpCount: number;
  jumpBufferTimer: number;
  checkpointIndex: number;
  checkpointPlatformIndex: number; // Global seqIndex
  checkpointPos: Vec3;
  checkpointYaw: number;
  stage: number;
  stageName: string;
  stageStartSeq: number;
  stageEndSeq: number;
  falls: number;
  maxSeqReached: number;
  maxProgress: number; // 0..100 within current stage
  elapsedTime: number;
  finished: boolean;
  distanceTraveled: number;
  lastLandingSpeed: number;
  lastEvent: PhysicsEvent | null;
  hitInvulnTimer: number;
  speedBoostTimer: number;
  hoverBoardTimer: number;
  jumpBoostTimer: number;
  shieldTimer: number;
  flyTimer: number;
  tumbleTimer: number;
  deathTimer: number;
  deathDuration: number;
  deathCause: 'fall' | 'blast' | null;
  respawnFlashTimer: number;
}

export type PhysicsEventType =
  | 'jump'
  | 'land'
  | 'bounce'
  | 'ladder-start'
  | 'ladder-top'
  | 'checkpoint'
  | 'death'
  | 'respawn'
  | 'finish';

export interface PhysicsEvent {
  type: PhysicsEventType;
  stage?: number;
  label?: string;
  intensity?: number;
  trick?: JumpTrick;
  cause?: 'fall' | 'blast';
  platformsSkipped?: number;
  platformId?: string;
  x: number;
  y: number;
  z: number;
}

export interface InputState {
  jumpJustPressed: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  stage: number;
  stageName: string;
  stageProgress: number; // 0..100 progress toward next checkpoint
  jumps: number;
  bestJumps: number;
  elapsedSeconds: number;
  falls: number;
  muted: boolean;
  checkpointToast: { id: number; stage: number; name: string } | null;
  activeRedeemToast: RedeemToast | null;
  mostActiveUser: MostActiveUser | null;
  speedBoostRemaining: number;
  hoverBoardRemaining: number;
  jumpBoostRemaining: number;
  shieldRemaining: number;
  flyRemaining: number;
  activeEventRemaining: number;
  eventCooldownRemaining: number;
  exclusiveEventLocked: boolean;
}

export const PHYSICS = {
  PLAYER_HALF_W: 0.42,
  PLAYER_HALF_D: 0.42,
  PLAYER_HEIGHT: 2.05,
  GRAVITY: 34,
  MAX_FALL_SPEED: 38,
  JUMP_BUFFER_TIME: 0.16,
  MAX_DT: 0.05,
  TURN_RATE: 15,
} as const;
