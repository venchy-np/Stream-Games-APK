import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourse, getPlatformBySeq } from './course';
import { createInitialPlayerState } from './physics';
import {
  EVENT_COOLDOWN_SECONDS,
  FLY_DURATION_SECONDS,
  REDEEM_META,
  canTriggerRedeem,
  computeDropTargetAhead,
  computeTntDropTarget,
  hasActiveExclusiveEvent,
  isEventCooldownReady,
  parseLiveChatCommand,
} from './redeems';

test('parseLiveChatCommand recognizes supported live chat redeem commands including !fly and ignores regular chat', () => {
  assert.equal(parseLiveChatCommand('!tnt'), 'tnt');
  assert.equal(parseLiveChatCommand('  !TNT drop now  '), 'tnt');
  assert.equal(parseLiveChatCommand('!meteor'), 'meteor');
  assert.equal(parseLiveChatCommand('!speed'), 'speedboost');
  assert.equal(parseLiveChatCommand('!speedboost'), 'speedboost');
  assert.equal(parseLiveChatCommand('!boost'), 'speedboost');
  assert.equal(parseLiveChatCommand('!hoverboard'), 'hoverboard');
  assert.equal(parseLiveChatCommand('!hover'), 'hoverboard');
  assert.equal(parseLiveChatCommand('!drone'), 'drone');
  assert.equal(parseLiveChatCommand('!droneattack'), 'drone');
  assert.equal(parseLiveChatCommand('!jumpboost'), 'jumpboost');
  assert.equal(parseLiveChatCommand('!jump'), 'jumpboost');
  assert.equal(parseLiveChatCommand('!superjump'), 'jumpboost');
  assert.equal(parseLiveChatCommand('!shield'), 'shield');
  assert.equal(parseLiveChatCommand('!bubble'), 'shield');
  assert.equal(parseLiveChatCommand('!protect'), 'shield');
  assert.equal(parseLiveChatCommand('!fly'), 'fly');
  assert.equal(parseLiveChatCommand('!ironman'), 'fly');
  assert.equal(parseLiveChatCommand('!flight'), 'fly');
  assert.equal(parseLiveChatCommand('!lowgrav'), null);
  assert.equal(parseLiveChatCommand('hello chat!'), null);
  assert.equal(parseLiveChatCommand('tnt'), null);
  assert.equal(parseLiveChatCommand(''), null);
});

test('REDEEM_META provides crisp labels and accent colors for every command kind', () => {
  assert.equal(REDEEM_META.tnt.label, 'TNT');
  assert.equal(REDEEM_META.meteor.label, 'METEOR');
  assert.equal(REDEEM_META.speedboost.label, 'SPEED BOOST');
  assert.equal(REDEEM_META.hoverboard.label, 'HOVERBOARD');
  assert.equal(REDEEM_META.drone.label, 'DRONE ATTACK');
  assert.equal(REDEEM_META.jumpboost.label, 'JUMP BOOST');
  assert.equal(REDEEM_META.shield.label, 'SHIELD BUBBLE');
  assert.equal(REDEEM_META.fly.label, 'IRON FLY');
  assert.equal(FLY_DURATION_SECONDS, 5.0);
});

test('event cooldown is calibrated to 3 seconds and only one non-shield event runs at a time while shield runs anytime', () => {
  assert.equal(EVENT_COOLDOWN_SECONDS, 3.0);
  assert.equal(isEventCooldownReady(0), true);
  assert.equal(isEventCooldownReady(2.5), false);
  assert.equal(isEventCooldownReady(0.0001), true);

  assert.equal(
    hasActiveExclusiveEvent({
      speedBoostTimer: 0,
      hoverBoardTimer: 0,
      jumpBoostTimer: 0,
      flyTimer: 0,
      activeHazardCount: 0,
      activeDroneCount: 0,
    }),
    false,
  );
  assert.equal(
    hasActiveExclusiveEvent({
      speedBoostTimer: 0,
      hoverBoardTimer: 0,
      jumpBoostTimer: 0,
      flyTimer: 3.2,
      activeHazardCount: 0,
      activeDroneCount: 0,
    }),
    true,
  );
  assert.equal(
    hasActiveExclusiveEvent({
      speedBoostTimer: 0,
      hoverBoardTimer: 0,
      jumpBoostTimer: 0,
      flyTimer: 0,
      activeHazardCount: 1,
      activeDroneCount: 0,
    }),
    true,
  );

  // When an exclusive event is active or cooling down, non-shield events are blocked, while shield stays allowed
  assert.equal(canTriggerRedeem('tnt', { cooldownRemaining: 0, hasActiveExclusiveEvent: true }), false);
  assert.equal(canTriggerRedeem('fly', { cooldownRemaining: 2.0, hasActiveExclusiveEvent: false }), false);
  assert.equal(canTriggerRedeem('shield', { cooldownRemaining: 2.8, hasActiveExclusiveEvent: true }), true);
  assert.equal(canTriggerRedeem('fly', { cooldownRemaining: 0, hasActiveExclusiveEvent: false }), true);
});

test('computeDropTargetAhead places obstacles ahead on the upcoming platform', () => {
  const course = buildCourse(4242);
  const player = createInitialPlayerState(course);
  const nextPlat = getPlatformBySeq(course, 1)!;

  const groundedDrop = computeDropTargetAhead(player, course);
  assert.equal(groundedDrop.x, nextPlat.position.x);
  assert.equal(groundedDrop.z, nextPlat.position.z);
  assert.ok(Math.hypot(groundedDrop.x - player.x, groundedDrop.z - player.z) > 2);

  const afterNext = getPlatformBySeq(course, 2)!;
  player.jumpArc = {
    startX: player.x,
    startY: player.y,
    startZ: player.z,
    targetX: nextPlat.position.x,
    targetY: nextPlat.position.y + nextPlat.size.y * 0.5,
    targetZ: nextPlat.position.z,
    targetPlatformIndex: 1,
    elapsed: 0.1,
    duration: 0.5,
    peakHeight: 2,
    trick: 'stride',
    isBounce: false,
    platformsSkipped: 1,
  };

  const airDrop = computeTntDropTarget(player, course);
  assert.equal(airDrop.x, afterNext.position.x);
  assert.equal(airDrop.z, afterNext.position.z);
});
