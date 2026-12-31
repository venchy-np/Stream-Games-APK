export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type PlatformKind =
  | 'static'
  | 'moving'
  | 'blink'
  | 'bounce'
  | 'ladder'
  | 'checkpoint'
  | 'finish';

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

export const PHYSICS = {
  MAX_DT: 0.05,
  GRAVITY: 32,
  MAX_FALL_SPEED: 28,
  JUMP_BUFFER_TIME: 0.14,
  TURN_RATE: 10,
  PLAYER_HEIGHT: 2.1,
  PLAYER_HALF_W: 0.5,
  PLAYER_HALF_D: 0.5,
} as const;

export interface MovingDef {
  axis: 'x' | 'y' | 'z';
  amplitude: number;
  speed: number;
  phase: number;
}

export interface BlinkDef {
  period: number;
  phase: number;
  solidRatio: number;
}

export interface LadderDef {
  bottomY: number;
  topY: number;
  footX: number;
  footZ: number;
  exitX: number;
  exitZ: number;
  facingYaw: number;
  width: number;
  rungCount: number;
}

export interface PlatformDef {
  id: string;
  seqIndex: number;
  stage: number;
  stageName?: string;
  kind: PlatformKind;
  position: Vec3;
  size: Vec3;
  color: number;
  accentColor?: number;
  moving?: MovingDef;
  blink?: BlinkDef;
  bounceVelocity?: number;
  ladder?: LadderDef;
  checkpointIndex?: number;
  portalYaw?: number;
  hasBackTier?: boolean;
  label?: string;
}

export interface SpinnerHazard {
  pivot: Vec3;
  heightOffset: number;
  thickness: number;
  length: number;
  phase: number;
  speed: number;
}

export interface PropDef {
  id: string;
  seqAnchor: number;
  kind: 'window-tower';
  position: Vec3;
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
  headingYaw: number;
  rngSeed: number;
  themeDeck: number[];
}

export interface CourseDef {
  platforms: PlatformDef[];
  hazards: SpinnerHazard[];
  props: PropDef[];
  startSeqIndex: number;
  infinite: boolean;
  stageNames: string[];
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
  targetPlatformIndex: number;
  elapsed: number;
  duration: number;
  peakHeight: number;
  trick: JumpTrick;
  isBounce: boolean;
  platformsSkipped: number;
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

export interface PhysicsEvent {
  type:
    | 'jump'
    | 'land'
    | 'bounce'
    | 'checkpoint'
    | 'respawn'
    | 'ladder-start'
    | 'ladder-top'
    | 'death';
  trick?: JumpTrick;
  platformsSkipped?: number;
  intensity?: number;
  stage?: number;
  label?: string;
  platformId?: string;
  cause?: 'fall' | 'blast';
  x: number;
  y: number;
  z: number;
}

export interface InputState {
  jumpJustPressed: boolean;
}

export interface MostActiveUser {
  username: string;
  count: number;
  avatarUrl?: string;
}

export interface CheckpointToast {
  id: number;
  stage: number;
  name: string;
}

export interface RedeemToast {
  id: number;
  kind: RedeemKind;
  username: string;
  label?: string;
  avatarUrl?: string;
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  groundPlatformId: string | null;
  currentPlatformIndex: number;
  jumpArc: JumpArc | null;
  ladderClimb: LadderClimbState | null;
  flyState: FlyState | null;
  jumpCount: number;
  jumpBufferTimer: number;
  checkpointIndex: number;
  checkpointPlatformIndex: number;
  checkpointPos: Vec3;
  checkpointYaw: number;
  stage: number;
  stageName: string;
  stageStartSeq: number;
  stageEndSeq: number;
  falls: number;
  maxSeqReached: number;
  maxProgress: number;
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

export interface HudSnapshot {
  phase: GamePhase;
  stage: number;
  stageName: string;
  stageProgress: number;
  jumps: number;
  bestJumps: number;
  elapsedSeconds: number;
  falls: number;
  muted: boolean;
  checkpointToast: CheckpointToast | null;
  activeRedeemToast: RedeemToast | null;
  mostActiveUser: MostActiveUser | null;
  speedBoostRemaining: number;
  hoverBoardRemaining: number;
  jumpBoostRemaining: number;
  shieldRemaining: number;
  flyRemaining: number;
  eventCooldownRemaining: number;
  activeEventRemaining: number;
  exclusiveEventLocked: boolean;
}
