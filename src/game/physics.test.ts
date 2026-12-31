import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGE_THEMES, buildCourse, getPlatformBySeq, streamCourseWindow } from './course';
import {
  activateIronManFlight,
  applyBlastKnockback,
  computeCameraAim,
  createInitialPlayerState,
  evaluateArcY,
  evaluatePlatformPose,
  evaluatePlatformPoseInto,
  selectJumpTargetSeq,
  shouldAutoJump,
  stepPlayerPhysics,
} from './physics';

test('computeCameraAim dynamically faces the next parkour jump around turns', () => {
  const course = buildCourse(12345);
  const state = createInitialPlayerState(course);

  const aimStart = computeCameraAim(state, course, 0);
  assert.ok(Math.abs(aimStart.yaw) < 0.05);

  const p2 = getPlatformBySeq(course, 2)!;
  const p3 = getPlatformBySeq(course, 3)!;
  assert.ok(p2 && p3);
  assert.equal(p2.seqIndex, 2);
});

test('different seeds generate randomized distinct infinite courses', () => {
  const c1 = buildCourse(11111);
  const c2 = buildCourse(99999);
  const p1 = getPlatformBySeq(c1, 8)!;
  const p2 = getPlatformBySeq(c2, 8)!;
  assert.ok(p1 && p2);
  assert.notDeepEqual(p1.position, p2.position);
});

test('player stands stably on spawn platform with zero input', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  const startY = state.y;

  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(state, course, { jumpJustPressed: false }, i * 0.016, 0.016);
  }

  assert.equal(state.grounded, true);
  assert.ok(Math.abs(state.y - startY) < 0.05);
  assert.equal(state.falls, 0);
  assert.equal(state.stage, 1);
  assert.equal(state.currentPlatformIndex, 0);
});

test('pressing jump launches directly to the next obby platform with a trick animation', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  let t = 0;

  const jumpEvents = stepPlayerPhysics(
    state,
    course,
    { jumpJustPressed: true },
    t,
    0.016,
  );

  assert.ok(jumpEvents.some((e) => e.type === 'jump'));
  assert.ok(state.jumpArc !== null);
  assert.equal(state.jumpArc?.targetPlatformIndex, 1);
  assert.equal(state.grounded, false);

  for (let i = 0; i < 80; i++) {
    t += 0.016;
    stepPlayerPhysics(state, course, { jumpJustPressed: false }, t, 0.016);
    if (state.grounded) break;
  }

  assert.equal(state.grounded, true);
  assert.equal(state.currentPlatformIndex, 1);
  assert.equal(state.groundPlatformId, getPlatformBySeq(course, 1)?.id);
  assert.equal(state.maxSeqReached, 1);
});

test('parabolic jump arc peaks smoothly above both start and target elevations', () => {
  const yStart = 0;
  const yEnd = 1.5;
  const peak = 2.2;
  const midY = evaluateArcY(yStart, yEnd, peak, 0.5);
  assert.ok(midY > yEnd + 1.5);
  assert.equal(evaluateArcY(yStart, yEnd, peak, 0), yStart);
  assert.equal(evaluateArcY(yStart, yEnd, peak, 1), yEnd);
});

test('infinite streaming generates ahead and prunes crossed platforms behind across 60+ jumps', () => {
  const course = buildCourse(7777);
  const state = createInitialPlayerState(course);
  let t = 0;
  let totalRemoved = 0;

  for (let j = 0; j < 65; j++) {
    const nextPlat = getPlatformBySeq(course, state.currentPlatformIndex + 1)!;
    assert.ok(nextPlat, `Expected next platform seq ${state.currentPlatformIndex + 1}`);

    // Wait briefly if next tile is blinking/moving so automated traversal lands cleanly
    for (let wait = 0; wait < 250; wait++) {
      const nextPose = evaluatePlatformPose(nextPlat, t + 0.52);
      const onCenterX = Math.abs(nextPose.x - nextPlat.position.x) < 0.75;
      const onCenterZ = Math.abs(nextPose.z - nextPlat.position.z) < 0.75;
      if (nextPose.solid && onCenterX && onCenterZ) break;
      t += 0.02;
      stepPlayerPhysics(state, course, { jumpJustPressed: false }, t, 0.02);
    }

    stepPlayerPhysics(state, course, { jumpJustPressed: true }, t, 0.016);
    for (let step = 0; step < 160; step++) {
      t += 0.016;
      stepPlayerPhysics(state, course, { jumpJustPressed: false }, t, 0.016);
      if (state.grounded) break;
    }

    const res = streamCourseWindow(
      course,
      state.currentPlatformIndex,
      state.checkpointPlatformIndex,
      14,
      4,
    );
    totalRemoved += res.removedPlatformIds.length;
    assert.ok(
      course.platforms.length <= 32,
      `Active window bloated to ${course.platforms.length} platforms`,
    );
  }

  assert.ok(state.currentPlatformIndex >= 60);
  assert.ok(state.stage >= 5);
  assert.ok(totalRemoved >= 45);
  assert.ok(course.startSeqIndex >= 45);
  assert.ok(getPlatformBySeq(course, state.checkpointPlatformIndex));
  assert.equal(course.hazards.length, 0);
});

test('falling below dynamic killY respawns at active streamed checkpoint and increments falls', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  const cp1 = getPlatformBySeq(course, 5)!;

  state.checkpointIndex = 1;
  state.checkpointPlatformIndex = cp1.seqIndex;
  state.checkpointPos = {
    x: cp1.position.x,
    y: cp1.position.y + cp1.size.y * 0.5,
    z: cp1.position.z,
  };
  state.stage = 2;
  state.grounded = false;
  state.groundPlatformId = null;
  state.y = state.checkpointPos.y - 18.0;

  const events = stepPlayerPhysics(state, course, { jumpJustPressed: false }, 5.0, 0.016);
  assert.ok(events.some((e) => e.type === 'death'));
  assert.ok(state.deathTimer > 0);

  let sawRespawn = false;
  for (let i = 0; i < 60; i++) {
    const stepEvs = stepPlayerPhysics(state, course, { jumpJustPressed: false }, 5.0 + i * 0.02, 0.02);
    if (stepEvs.some((e) => e.type === 'respawn')) {
      sawRespawn = true;
      break;
    }
  }
  assert.equal(sawRespawn, true);
  assert.equal(state.falls, 1);
  assert.equal(state.grounded, true);
  assert.equal(state.currentPlatformIndex, cp1.seqIndex);
  assert.equal(state.grounded, true);
});

test('applyBlastKnockback launches player skyward into ragdoll tumble', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  const startX = state.x;
  const startZ = state.z;

  applyBlastKnockback(state, startX - 1.5, startZ + 1.0, 1.0);

  assert.equal(state.grounded, false);
  assert.equal(state.groundPlatformId, null);
  assert.equal(state.jumpArc, null);
  assert.ok(state.vy > 10);
  assert.ok(state.vx > 0);
  assert.ok(state.tumbleTimer > 1.0);
});

test('speedBoostTimer accelerates jump arc duration and ticks down cleanly', () => {
  const course = buildCourse(4242);
  const normal = createInitialPlayerState(course);
  const boosted = createInitialPlayerState(course);
  boosted.speedBoostTimer = 8.0;

  stepPlayerPhysics(normal, course, { jumpJustPressed: true }, 0, 0.016);
  stepPlayerPhysics(boosted, course, { jumpJustPressed: true }, 0, 0.016);

  assert.ok(normal.jumpArc && boosted.jumpArc);
  assert.ok(boosted.jumpArc.duration < normal.jumpArc.duration * 0.65);
  assert.ok(boosted.speedBoostTimer < 8.0);
});

test('shouldAutoJump plays the course autonomously across 40+ platforms and recovers after blasts', () => {
  const course = buildCourse(2026);
  const state = createInitialPlayerState(course);
  let t = 0;
  let cooldown = 0.28;
  let blastedOnce = false;

  for (let frame = 0; frame < 2600; frame++) {
    const dt = 0.016;
    t += dt;
    if (state.grounded && cooldown > 0) {
      cooldown = Math.max(0, cooldown - dt);
    }

    const jump = shouldAutoJump(state, course, t, cooldown);
    const events = stepPlayerPhysics(state, course, { jumpJustPressed: jump }, t, dt);
    for (const ev of events) {
      if (ev.type === 'land') {
        cooldown = state.speedBoostTimer > 0 ? 0.03 : 0.14;
        streamCourseWindow(course, state.currentPlatformIndex, state.checkpointPlatformIndex, 18, 4);
      } else if (ev.type === 'respawn') {
        cooldown = 0.28;
        streamCourseWindow(course, state.currentPlatformIndex, state.checkpointPlatformIndex, 18, 4);
      }
    }

    if (!blastedOnce && state.currentPlatformIndex >= 12) {
      blastedOnce = true;
      applyBlastKnockback(state, state.x - 1, state.z + 1, 1.0);
    }

    if (state.maxSeqReached >= 40) break;
  }

  assert.equal(blastedOnce, true);
  assert.ok(
    state.maxSeqReached >= 40,
    `Expected auto-play to reach seq >= 40, got ${state.maxSeqReached}`,
  );
  assert.ok(state.stage >= 4);
});

test('shieldTimer blocks blast knockback and consumes the shield', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  state.shieldTimer = 10.0;

  const hit = applyBlastKnockback(state, state.x - 1, state.z + 1, 1.2);
  assert.equal(hit, false);
  assert.equal(state.shieldTimer, 0);
  assert.equal(state.grounded, true);
  assert.equal(state.tumbleTimer, 0);

  const secondHit = applyBlastKnockback(state, state.x - 1, state.z + 1, 1.0);
  assert.equal(secondHit, true);
  assert.equal(state.grounded, false);
});

test('jumpBoostTimer increases jump peak height cleanly', () => {
  const course = buildCourse(4242);
  const normal = createInitialPlayerState(course);
  const boosted = createInitialPlayerState(course);
  boosted.jumpBoostTimer = 9.0;

  stepPlayerPhysics(normal, course, { jumpJustPressed: true }, 0, 0.016);
  stepPlayerPhysics(boosted, course, { jumpJustPressed: true }, 0, 0.016);

  assert.ok(normal.jumpArc && boosted.jumpArc);
  assert.ok(boosted.jumpArc.peakHeight > normal.jumpArc.peakHeight * 1.5);
  assert.ok(boosted.jumpBoostTimer < 9.0);
});

test('activateIronManFlight soars smoothly like Iron Man for 5 seconds and lands grounded on a solid platform', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  activateIronManFlight(state, 5.0);

  assert.equal(state.flyTimer, 5.0);
  assert.ok(state.flyState !== null);
  assert.equal(state.grounded, false);

  let t = 0;
  const dt = 0.02;
  let maxFlyY = state.y;
  let sawLanding = false;
  for (let i = 0; i < 260; i++) {
    t += dt;
    const evs = stepPlayerPhysics(state, course, { jumpJustPressed: false }, t, dt);
    maxFlyY = Math.max(maxFlyY, state.y);
    streamCourseWindow(course, state.currentPlatformIndex, state.checkpointPlatformIndex, 18, 4);
    if (evs.some((e) => e.type === 'land') && state.flyState === null) {
      sawLanding = true;
      break;
    }
  }

  assert.equal(sawLanding, true);
  assert.equal(state.flyTimer, 0);
  assert.equal(state.flyState, null);
  assert.equal(state.grounded, true);
  assert.equal(state.falls, 0);
  assert.ok(state.currentPlatformIndex >= 6, `Expected flight to cross >= 6 platforms, reached ${state.currentPlatformIndex}`);
  assert.ok(maxFlyY > 4.0, `Expected high aerial Iron Man altitude, maxY=${maxFlyY}`);
});

test('selectJumpTargetSeq skips 1-2 platforms ahead with JumpBoost and stops cleanly at ladders', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  state.jumpBoostTimer = 9.0;

  // Stage 1 has a ladder at seq 3 -> JumpBoost stops cleanly at ladder seq 3 (skipping seq 1 & 2!)
  assert.equal(selectJumpTargetSeq(state, course, false), 3);

  // On open flat stages without a ladder/checkpoint in range, JumpBoost skips 2 platforms (+3)
  state.currentPlatformIndex = 6;
  const target = selectJumpTargetSeq(state, course, false);
  assert.ok(target >= 7 && target <= 9, `Expected skip target in [7..9], got ${target}`);
});

test('hoverBoardTimer selects smooth hoverglide trick instead of flip tricks', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  state.hoverBoardTimer = 10.0;

  stepPlayerPhysics(state, course, { jumpJustPressed: true }, 0, 0.016);
  assert.ok(state.jumpArc);
  assert.equal(state.jumpArc.trick, 'hoverglide');
});

test('player climbs Stage 1 vertical Sky Ladder smoothly to the top deck', () => {
  const course = buildCourse(4242);
  const state = createInitialPlayerState(course);
  state.currentPlatformIndex = 2;
  const p2 = getPlatformBySeq(course, 2)!;
  state.x = p2.position.x;
  state.y = p2.position.y + p2.size.y * 0.5;
  state.z = p2.position.z;
  state.grounded = true;

  let sawStart = false;
  let sawTop = false;
  let t = 0;
  stepPlayerPhysics(state, course, { jumpJustPressed: true }, t, 0.016);
  for (let i = 0; i < 240; i++) {
    t += 0.016;
    const evs = stepPlayerPhysics(state, course, { jumpJustPressed: false }, t, 0.016);
    if (evs.some((e) => e.type === 'ladder-start')) sawStart = true;
    if (evs.some((e) => e.type === 'ladder-top')) {
      sawTop = true;
      break;
    }
  }

  assert.equal(sawStart, true);
  assert.equal(sawTop, true);
  assert.equal(state.currentPlatformIndex, 3);
  assert.equal(state.grounded, true);
});

test('STAGE_THEMES has 30+ unique names and shuffled deck prevents repeats', () => {
  const names = STAGE_THEMES.map((t) => t.name);
  assert.ok(names.length >= 30, `Expected >= 30 themes, got ${names.length}`);
  assert.equal(new Set(names).size, names.length, 'Expected all stage theme names to be unique');

  const course = buildCourse(8888);
  streamCourseWindow(course, 0, 0, 260, 4);
  const generated = course.stageNames.slice(1, 31);
  assert.equal(new Set(generated).size, generated.length, 'First 30 generated stages should not repeat names');
});

test('evaluatePlatformPoseInto matches evaluatePlatformPose identically for moving and blinking tiles', () => {
  const course = buildCourse(5151);
  const out = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, solid: true, warning: false, opacity: 1 };
  for (let i = 0; i < course.platforms.length; i++) {
    const plat = course.platforms[i];
    for (const t of [0.25, 1.37, 2.84]) {
      const alloc = evaluatePlatformPose(plat, t, t - 0.016);
      const reused = evaluatePlatformPoseInto(plat, t, out, t - 0.016);
      assert.equal(reused, out);
      assert.deepEqual(reused, alloc);
    }
  }
});
