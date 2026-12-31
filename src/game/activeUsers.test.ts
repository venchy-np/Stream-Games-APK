import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ActiveUserTracker,
  normalizeDisplayUsername,
  normalizeUsernameKey,
} from './activeUsers';

test('normalizeDisplayUsername strips leading @ symbols and whitespace', () => {
  assert.equal(normalizeDisplayUsername('  @@SkyRunnerYT  '), 'SkyRunnerYT');
  assert.equal(normalizeDisplayUsername(''), 'Viewer');
  assert.equal(normalizeUsernameKey('@Alice'), 'alice');
});

test('ActiveUserTracker promotes the user with the highest command count', () => {
  const tracker = new ActiveUserTracker();
  assert.equal(tracker.getMostActive(), null);

  tracker.recordCommand('Alice');
  assert.deepEqual(tracker.getMostActive(), { username: 'Alice', count: 1 });

  tracker.recordCommand('Bob');
  // Tie stays with Alice who was already leading
  assert.deepEqual(tracker.getMostActive(), { username: 'Alice', count: 1 });

  tracker.recordCommand('Bob');
  // Bob overtakes Alice with 2 commands
  assert.deepEqual(tracker.getMostActive(), { username: 'Bob', count: 2 });

  // Case-insensitive and leading @ merge cleanly
  tracker.recordCommand('@alice');
  tracker.recordCommand('ALICE');
  assert.deepEqual(tracker.getMostActive(), { username: 'ALICE', count: 3 });
  assert.equal(tracker.getUserCount('bob'), 2);
  assert.equal(tracker.getTotalCommands(), 5);
});

test('ActiveUserTracker stores safe http avatarUrl and ignores invalid strings', () => {
  const tracker = new ActiveUserTracker();
  tracker.recordCommand('Nova', 'https://yt3.ggpht.com/avatar.png');
  assert.equal(tracker.getMostActive()?.avatarUrl, 'https://yt3.ggpht.com/avatar.png');

  tracker.recordCommand('Nova', 'javascript:alert(1)');
  assert.equal(tracker.getMostActive()?.avatarUrl, 'https://yt3.ggpht.com/avatar.png');
});

test('ActiveUserTracker resets cleanly', () => {
  const tracker = new ActiveUserTracker();
  tracker.recordCommand('Gamer1');
  tracker.recordCommand('Gamer1');
  tracker.reset();
  assert.equal(tracker.getMostActive(), null);
  assert.equal(tracker.getTotalCommands(), 0);
});
