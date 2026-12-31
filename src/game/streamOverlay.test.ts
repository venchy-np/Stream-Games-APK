import assert from 'node:assert/strict';
import test from 'node:test';
import { computeCoverCrop, groupCommandRows } from './streamOverlay';

test('groupCommandRows matches the balanced 4-row layout when all commands are enabled', () => {
  const rows = groupCommandRows(null);
  assert.deepEqual(rows, [
    ['tnt', 'meteor', 'speedboost'],
    ['hoverboard', 'drone'],
    ['jumpboost', 'shield'],
    ['fly'],
  ]);
});

test('groupCommandRows filters out disabled commands and drops empty rows', () => {
  const rows = groupCommandRows(['tnt', 'speedboost', 'shield']);
  assert.deepEqual(rows, [
    ['tnt', 'speedboost'],
    ['shield'],
  ]);
});

test('computeCoverCrop center-crops landscape canvas cleanly for 9:16 portrait stream', () => {
  const crop = computeCoverCrop(1280, 720, 720, 1280);
  assert.equal(crop.sy, 0);
  assert.equal(crop.sh, 720);
  assert.ok(Math.abs(crop.sw - 405) < 0.01);
  assert.ok(Math.abs(crop.sx - (1280 - 405) / 2) < 0.01);
});

test('computeCoverCrop keeps full frame when source and destination share aspect ratio', () => {
  const crop = computeCoverCrop(1280, 720, 1920, 1080);
  assert.equal(crop.sx, 0);
  assert.equal(crop.sy, 0);
  assert.equal(crop.sw, 1280);
  assert.equal(crop.sh, 720);
});

test('computeCoverCrop center-crops landscape canvas cleanly for 1:1 square stream', () => {
  const crop = computeCoverCrop(1280, 720, 720, 720);
  assert.equal(crop.sy, 0);
  assert.equal(crop.sh, 720);
  assert.equal(crop.sw, 720);
  assert.equal(crop.sx, 280);
});
