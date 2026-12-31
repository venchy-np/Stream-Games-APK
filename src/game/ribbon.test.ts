import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RibbonTrail, computeRibbonAlpha } from './ribbon';

test('computeRibbonAlpha fades smoothly from head to tail and over age', () => {
  const head = computeRibbonAlpha(0, 0, 0.42);
  const mid = computeRibbonAlpha(0.5, 0.1, 0.42);
  const tail = computeRibbonAlpha(1, 0.1, 0.42);
  const expired = computeRibbonAlpha(0.2, 0.45, 0.42);

  assert.ok(head > mid);
  assert.ok(mid > tail);
  assert.equal(tail, 0);
  assert.equal(expired, 0);
});

test('RibbonTrail builds active geometry strip as player moves and fades out on reset/expiry', () => {
  const trail = new RibbonTrail();
  const camPos = new THREE.Vector3(2, 5, 8);

  assert.equal(trail.mesh.visible, false);

  for (let i = 0; i < 6; i++) {
    trail.update({
      x: 0,
      y: 1 + Math.sin(i * 0.4),
      z: -i * 1.1,
      emitting: true,
      maxAge: 0.42,
      dt: 0.03,
      cameraPos: camPos,
    });
  }

  assert.equal(trail.mesh.visible, true);

  // Stop emitting and advance past maxAge so trail fades away cleanly
  trail.update({
    x: 0,
    y: 1,
    z: -5.5,
    emitting: false,
    maxAge: 0.42,
    dt: 0.5,
    cameraPos: camPos,
  });
  assert.equal(trail.mesh.visible, false);

  trail.dispose();
});

test('RibbonTrail ring buffer wraps cleanly past MAX_RIBBON_POINTS and guards against teleports', () => {
  const trail = new RibbonTrail();
  const camPos = new THREE.Vector3(2, 5, 8);

  // Push 55 samples (> MAX_RIBBON_POINTS = 32) without growing unbounded or throwing
  for (let i = 0; i < 55; i++) {
    trail.update({
      x: Math.sin(i * 0.2) * 0.5,
      y: 2 + Math.cos(i * 0.25) * 0.3,
      z: -i * 0.45,
      emitting: true,
      maxAge: 2.0,
      dt: 0.016,
      cameraPos: camPos,
    });
  }
  assert.equal(trail.mesh.visible, true);

  // Teleport jump > 6.5 units starts a fresh single-point trail (hidden until 2nd point)
  trail.update({
    x: 40,
    y: 20,
    z: -120,
    emitting: true,
    maxAge: 2.0,
    dt: 0.016,
    cameraPos: camPos,
  });
  assert.equal(trail.mesh.visible, false);

  trail.update({
    x: 40,
    y: 20,
    z: -120.8,
    emitting: true,
    maxAge: 2.0,
    dt: 0.016,
    cameraPos: camPos,
  });
  assert.equal(trail.mesh.visible, true);

  trail.dispose();
});

