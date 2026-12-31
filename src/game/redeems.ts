import { getPlatformBySeq } from './course';
import { CourseDef, PlayerState, RedeemKind } from './types';

export const EVENT_COOLDOWN_SECONDS = 3.0;
export const FLY_DURATION_SECONDS = 5.0;

export interface RedeemMetadata {
  kind: RedeemKind;
  command: string;
  label: string;
  accentColor: string;
}

export const REDEEM_META: Record<RedeemKind, RedeemMetadata> = {
  tnt: {
    kind: 'tnt',
    command: '!tnt',
    label: 'TNT',
    accentColor: '#ff3b30',
  },
  meteor: {
    kind: 'meteor',
    command: '!meteor',
    label: 'METEOR',
    accentColor: '#ff8a1f',
  },
  speedboost: {
    kind: 'speedboost',
    command: '!speed',
    label: 'SPEED BOOST',
    accentColor: '#22d3ee',
  },
  hoverboard: {
    kind: 'hoverboard',
    command: '!hoverboard',
    label: 'HOVERBOARD',
    accentColor: '#38bdf8',
  },
  drone: {
    kind: 'drone',
    command: '!drone',
    label: 'DRONE ATTACK',
    accentColor: '#f43f5e',
  },
  jumpboost: {
    kind: 'jumpboost',
    command: '!jumpboost',
    label: 'JUMP BOOST',
    accentColor: '#4ade80',
  },
  shield: {
    kind: 'shield',
    command: '!shield',
    label: 'SHIELD BUBBLE',
    accentColor: '#a78bfa',
  },
  fly: {
    kind: 'fly',
    command: '!fly',
    label: 'IRON FLY',
    accentColor: '#f59e0b',
  },
};

export const ALL_REDEEM_KINDS: RedeemKind[] = [
  'tnt',
  'meteor',
  'speedboost',
  'hoverboard',
  'drone',
  'jumpboost',
  'shield',
  'fly',
];

/**
 * Parses a YouTube Live Chat message into a supported redeem action.
 * Accepts leading/trailing whitespace and common aliases.
 */
export function parseLiveChatCommand(message: string): RedeemKind | null {
  const normalized = message.toLowerCase();
  const tokens = normalized.match(/![a-z0-9_-]+/g) || [];
  for (const token of tokens) {
    if (token === '!tnt') return 'tnt';
    if (token === '!meteor') return 'meteor';
    if (token === '!speed' || token === '!speedboost' || token === '!boost') {
      return 'speedboost';
    }
    if (token === '!hoverboard' || token === '!hover' || token === '!board') {
      return 'hoverboard';
    }
    if (token === '!drone' || token === '!droneattack') {
      return 'drone';
    }
    if (token === '!jumpboost' || token === '!jump' || token === '!superjump') {
      return 'jumpboost';
    }
    if (token === '!shield' || token === '!bubble' || token === '!protect') {
      return 'shield';
    }
    if (token === '!fly' || token === '!ironman' || token === '!flight' || token === '!soar') {
      return 'fly';
    }
  }
  return null;
}

/**
 * Checks whether an event trigger is allowed under the cooldown.
 */
export function isEventCooldownReady(remainingTimer: number): boolean {
  return remainingTimer <= 0.001;
}

export interface ExclusiveEventStatus {
  speedBoostTimer: number;
  hoverBoardTimer: number;
  jumpBoostTimer: number;
  flyTimer: number;
  activeHazardCount: number;
  activeDroneCount: number;
}

/**
 * Returns true if any non-shield event (buff or hazard) is currently executing.
 * Shield is intentionally excluded so it can be activated at any time.
 */
export function hasActiveExclusiveEvent(status: ExclusiveEventStatus): boolean {
  return (
    status.speedBoostTimer > 0.001 ||
    status.hoverBoardTimer > 0.001 ||
    status.jumpBoostTimer > 0.001 ||
    status.flyTimer > 0.001 ||
    status.activeHazardCount > 0 ||
    status.activeDroneCount > 0
  );
}

/**
 * Enforces "only one event can be triggered at a time, but shield can be turned anytime."
 */
export function canTriggerRedeem(
  kind: RedeemKind,
  opts: {
    cooldownRemaining: number;
    hasActiveExclusiveEvent: boolean;
  },
): boolean {
  if (kind === 'shield') return true;
  if (opts.hasActiveExclusiveEvent) return false;
  return isEventCooldownReady(opts.cooldownRemaining);
}

/**
 * Computes a world-space drop/strike position slightly in front of the player
 * along their upcoming auto-run path so obstacles land visibly ahead of them.
 */
export function computeDropTargetAhead(
  player: Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'currentPlatformIndex' | 'jumpArc'>,
  course: CourseDef,
  fallbackDistance = 4.8,
): { x: number; y: number; z: number } {
  const aheadSeq = player.jumpArc
    ? player.jumpArc.targetPlatformIndex + 1
    : player.currentPlatformIndex + 1;
  const aheadPlat =
    getPlatformBySeq(course, aheadSeq) ??
    getPlatformBySeq(course, player.currentPlatformIndex + 1);

  if (aheadPlat) {
    return {
      x: aheadPlat.position.x,
      y: aheadPlat.position.y + aheadPlat.size.y * 0.5,
      z: aheadPlat.position.z,
    };
  }

  return {
    x: player.x - Math.sin(player.yaw) * fallbackDistance,
    y: player.y,
    z: player.z - Math.cos(player.yaw) * fallbackDistance,
  };
}

export const computeTntDropTarget = computeDropTargetAhead;
