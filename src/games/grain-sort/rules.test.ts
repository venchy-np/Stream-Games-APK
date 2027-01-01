import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkAllSorted,
  createChoreoController,
  easeQuintic,
  planNextSortMove,
  stepChoreography,
} from './choreography';
import {
  archInnerYAtX,
  chopstickRadiusAtT,
  classifyGrainZone,
  createGrainField,
  createInitialChopsticks,
  leftBankInnerX,
  makeGrain,
  resolveChopstickGrainCollision,
  resolveGrainGrainCollision,
  rightBankInnerX,
  stepChopstickKinematics,
  stepPhysics,
} from './physics';
import type { PhysicsEvent } from './types';
import { WORLD_H, WORLD_W } from './types';

test('initial grain field creates realistic mixed crescent and both sorted side banks', () => {
  const { grains, initialMixedCount } = createGrainField(42);
  assert.ok(grains.length > 480, `Expected rich real grain pile (>480), got ${grains.length}`);
  assert.ok(initialMixedCount > 400, `Expected dense top crescent (>400), got ${initialMixedCount}`);

  const lentils = grains.filter((g) => g.kind === 'lentil');
  const rice = grains.filter((g) => g.kind === 'rice');
  assert.ok(lentils.length > 150, 'Should have generous orange red lentils');
  assert.ok(rice.length > 250, 'Should have generous ivory basmati rice');

  const leftBank = grains.filter((g) => classifyGrainZone(g) === 'leftBank');
  const rightBank = grains.filter((g) => classifyGrainZone(g) === 'rightBank');
  assert.ok(leftBank.length >= 35, 'Left lentil bank should be populated');
  assert.ok(rightBank.length >= 45, 'Right rice bank should be populated');
});

test('arch and bank geometry helpers stay cleanly inside world bounds', () => {
  const centerApex = archInnerYAtX(WORLD_W / 2);
  const edgeY = archInnerYAtX(0);
  assert.ok(edgeY > centerApex, 'Arch edges should dip lower than top-center apex');
  assert.ok(leftBankInnerX(700) > 20 && leftBankInnerX(700) < 130);
  assert.ok(rightBankInnerX(700) < WORLD_W - 20 && rightBankInnerX(700) > WORLD_W - 130);
});

test('chopstick taper widens smoothly from tip to butt', () => {
  const [left] = createInitialChopsticks();
  const rTip = chopstickRadiusAtT(left, 0);
  const rMid = chopstickRadiusAtT(left, 0.5);
  const rButt = chopstickRadiusAtT(left, 1);
  assert.ok(rTip < rMid && rMid < rButt, 'Chopstick must taper smoothly');
});

test('critically damped chopstick kinematics converges smoothly without overshoot', () => {
  const [stick] = createInitialChopsticks();
  stick.lift = 0;
  stick.targetTipX = 320;
  stick.targetTipY = 480;
  stick.targetLift = 0.6;

  let maxTipX = stick.tipX;
  for (let i = 0; i < 60; i++) {
    stepChopstickKinematics(stick, 1 / 60, 14);
    maxTipX = Math.max(maxTipX, stick.tipX);
  }
  assert.ok(Math.abs(stick.tipX - 320) < 0.5, 'Should converge cleanly to targetTipX');
  assert.ok(maxTipX <= 320.05, `Critically damped spring should not overshoot (max=${maxTipX})`);
});

test('easeQuintic satisfies smooth C2 boundary values', () => {
  assert.equal(easeQuintic(0), 0);
  assert.equal(easeQuintic(0.5), 0.5);
  assert.equal(easeQuintic(1), 1);
});

test('chopstick moving right pushes an overlapping lentil right and emits foley event', () => {
  const [left] = createInitialChopsticks();
  left.tipX = 200;
  left.tipY = 400;
  left.buttX = 200;
  left.buttY = 900;
  left.vx = 180;
  left.vy = 0;
  left.lift = 0;

  const lentil = makeGrain(1, 'lentil', 206, 420, () => 0.5, { zone: 'active' });
  const startX = lentil.x;
  const events: PhysicsEvent[] = [];

  const collided = resolveChopstickGrainCollision(left, lentil, events, 1 / 60);
  assert.equal(collided, true);
  assert.ok(lentil.x > startX, 'Lentil should be pushed right by chopstick');
  assert.ok(lentil.vx > 0, 'Lentil velocity should move right');
  assert.ok(events.length > 0, 'Strong impact should emit a chopstick_grain audio event');
});

test('two colliding grains separate cleanly and conserve bounded velocities', () => {
  const a = makeGrain(1, 'lentil', 250, 400, () => 0.5, { zone: 'active' });
  const b = makeGrain(2, 'lentil', 256, 400, () => 0.5, { zone: 'active' });
  a.vx = 120;
  b.vx = -120;
  const events: PhysicsEvent[] = [];

  const hit = resolveGrainGrainCollision(a, b, events);
  assert.equal(hit, true);
  assert.ok(b.x > a.x, 'Grains should push apart without swapping places');
  assert.ok(events.some((e) => e.type === 'grain_hit'), 'Collision should emit grain_hit sound event');
});

test('physics step keeps all grains inside table bounds and settles safely', () => {
  const { grains } = createGrainField(123);
  const chopsticks = createInitialChopsticks();
  let lastResult = stepPhysics(grains, chopsticks, 1 / 60);
  for (let i = 0; i < 30; i++) {
    lastResult = stepPhysics(grains, chopsticks, 1 / 60);
  }
  assert.ok(Number.isFinite(lastResult.kineticEnergy));
  for (const g of grains) {
    assert.ok(Number.isFinite(g.x) && Number.isFinite(g.y));
    assert.ok(g.y >= 4 && g.y <= WORLD_H + 5);
  }
});

test('planner rescues stray wrong-side grains from banks immediately', () => {
  const { grains } = createGrainField(77);
  const strayLentil = makeGrain(99999, 'lentil', WORLD_W - 35, 600, () => 0.5, {
    zone: 'rightBank',
    layer: 0,
  });
  grains.push(strayLentil);

  const ctrl = createChoreoController(88);
  const plan = planNextSortMove(grains, ctrl);
  assert.equal(plan.kind, 'pinch_sweep');
  assert.equal(plan.targetKind, 'lentil');
  assert.ok(plan.grainIds.includes(99999), 'Planner must rescue stray lentil from right rice bank');
  assert.ok(plan.destX < 140, 'Rescued lentil must route to left lentil bank');
});

test('planner sorts until all grains are banked, then triggers scatter-and-restart cycle', () => {
  const { grains } = createGrainField(77);
  const ctrl = createChoreoController(88);
  const plan = planNextSortMove(grains, ctrl);
  assert.ok(
    plan.kind === 'pinch_sweep' || plan.kind === 'rake_align' || plan.kind === 'tap_settle',
    `Expected active move plan, got ${plan.kind}`
  );
  assert.equal(checkAllSorted(grains), false);

  // Even a single grain near the very top edge (y=12) must remain reachable and NOT trigger scatter!
  const oneCornerGrain = makeGrain(88888, 'rice', 18, 12, () => 0.5, { zone: 'mixed' });
  const bankOnly = grains.filter((g) => g.zone === 'leftBank' || g.zone === 'rightBank');
  assert.equal(checkAllSorted([...bankOnly, oneCornerGrain]), false);
  const edgePlan = planNextSortMove([...bankOnly, oneCornerGrain], ctrl);
  assert.equal(edgePlan.kind, 'pinch_sweep');
  assert.ok(edgePlan.grainIds.includes(88888), 'Top-corner grain must still be picked and sorted');

  // Once 100% of grains are in their matching banks, planner triggers scatter!
  assert.equal(checkAllSorted(bankOnly), true);
  const scatterPlan = planNextSortMove(bankOnly, ctrl);
  assert.equal(scatterPlan.kind, 'scatter');
});

test('autonomous sorting completes a full scatter-and-restart cycle cleanly with zero NaN', () => {
  // Build a small field (~60 unsorted + starter banks) and verify it sorts 100%, scatters back, and increments cycleCount!
  const { grains } = createGrainField(55);
  const smallField = grains.filter(
    (g, idx) => g.zone === 'leftBank' || g.zone === 'rightBank' || (idx % 12 === 0)
  );
  const chopsticks = createInitialChopsticks();
  const ctrl = createChoreoController(66);

  let sawScatter = false;
  for (let i = 0; i < 6200; i++) {
    const dt = 1 / 60;
    const ch = stepChoreography(ctrl, smallField, chopsticks, dt, 1.42);
    stepChopstickKinematics(chopsticks[0], dt, 17.5);
    stepChopstickKinematics(chopsticks[1], dt, 17.5);
    stepPhysics(smallField, chopsticks, dt);
    if (ch.isRefilling) sawScatter = true;
    if (ctrl.cycleCount >= 2 && !ch.isRefilling) break;
  }

  assert.equal(sawScatter, true, 'Must enter automatic scatter phase once all grains are sorted');
  assert.ok(ctrl.cycleCount >= 2, `Should complete Cycle 1 and start Cycle 2 (cycleCount=${ctrl.cycleCount})`);
  assert.ok(
    smallField.some((g) => g.zone === 'mixed' || g.zone === 'active'),
    'Scattered grains must populate the top mixed arch again for the next sorting cycle'
  );
  assert.ok(Number.isFinite(chopsticks[0].tipX) && Number.isFinite(chopsticks[1].tipX));
});

test('human wood_clack tap_settle emits exact double wood_click and index stick leads slightly', () => {
  const { grains } = createGrainField(55);
  const chopsticks = createInitialChopsticks();
  const ctrl = createChoreoController(66);

  ctrl.state.phase = 'tap_settle';
  ctrl.phaseTimer = 0;
  ctrl.phaseDuration = 0.68;
  ctrl.currentPlan = {
    kind: 'tap_settle',
    targetKind: 'rice',
    anchorX: 270,
    anchorY: 360,
    destX: 270,
    destY: 360,
    grainIds: [],
    pinchGap: 12,
    tapVariant: 'wood_clack',
  };

  let woodClicks = 0;
  for (let i = 0; i < 45; i++) {
    const dt = 1 / 60;
    const ch = stepChoreography(ctrl, grains, chopsticks, dt, 1.0);
    stepChopstickKinematics(chopsticks[0], dt, 14.2);
    stepChopstickKinematics(chopsticks[1], dt, 14.2);
    woodClicks += ch.newEvents.filter((e) => e.type === 'wood_click').length;
  }

  assert.equal(woodClicks, 2, 'Wood grip-reset clack must fire cleanly twice');
  assert.ok(
    chopsticks[1].targetLift >= chopsticks[0].targetLift,
    'Right (index) chopstick should naturally lead lift slightly over thumb anchor'
  );
});
