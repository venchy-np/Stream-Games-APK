import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_GAMES,
  FALLING_PICKAXE_MANIFEST,
  FLIGHT_OF_NATIONS_MANIFEST,
  GRAIN_SORT_MANIFEST,
  SKY_OBBY_MANIFEST,
  computeBackoffDelayMs,
  computeSleepRemainingSeconds,
  formatDurationHms,
  formatSleepTimerLabel,
  isSleepTimerExpired,
  isValidGameEntryUrl,
  normalizeSleepTimerMinutes,
  parseCommandsText,
  sanitizeGameId,
  selectOptimalStreamProfile,
  validateNewGameInput,
} from './registry';

test('built-in Sky Obby Parkour manifest targets 9:16 1080x1920 30fps without watermark', () => {
  assert.equal(SKY_OBBY_MANIFEST.id, 'sky-obby-parkour');
  assert.equal(SKY_OBBY_MANIFEST.profile.aspectRatio, '9:16');
  assert.equal(SKY_OBBY_MANIFEST.profile.width, 1080);
  assert.equal(SKY_OBBY_MANIFEST.profile.height, 1920);
  assert.equal(SKY_OBBY_MANIFEST.profile.fps, 30);
  assert.equal(SKY_OBBY_MANIFEST.profile.watermark, false);
  assert.equal(SKY_OBBY_MANIFEST.commands.length, 8);
});

test('built-in Flight of Nations manifest is registered with 9:16 1080x1920 30fps and no watermark', () => {
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.id, 'flight-of-nations');
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.engineType, 'builtin-flight-of-nations');
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.profile.aspectRatio, '9:16');
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.profile.width, 1080);
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.profile.height, 1920);
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.profile.fps, 30);
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.profile.watermark, false);
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.supportsSilentAudioBridge, true);
  assert.equal(FLIGHT_OF_NATIONS_MANIFEST.supportsHeadlessOutput, true);
  assert.ok(BUILTIN_GAMES.some((g) => g.id === 'flight-of-nations'));
  assert.ok(BUILTIN_GAMES.some((g) => g.id === 'sky-obby-parkour'));
});

test('built-in Grain Sort manifest is registered with 9:16 1080x1920 30fps and no watermark', () => {
  assert.equal(GRAIN_SORT_MANIFEST.id, 'grain-sort');
  assert.equal(GRAIN_SORT_MANIFEST.engineType, 'builtin-grain-sort');
  assert.equal(GRAIN_SORT_MANIFEST.profile.aspectRatio, '9:16');
  assert.equal(GRAIN_SORT_MANIFEST.profile.width, 1080);
  assert.equal(GRAIN_SORT_MANIFEST.profile.height, 1920);
  assert.equal(GRAIN_SORT_MANIFEST.profile.fps, 30);
  assert.equal(GRAIN_SORT_MANIFEST.profile.watermark, false);
  assert.equal(GRAIN_SORT_MANIFEST.supportsSilentAudioBridge, true);
  assert.equal(GRAIN_SORT_MANIFEST.supportsHeadlessOutput, true);
  assert.ok(BUILTIN_GAMES.some((g) => g.id === 'grain-sort'));
});

test('built-in Falling Pickaxe manifest is registered with 9:16 1080x1920 30fps and commands', () => {
  assert.equal(FALLING_PICKAXE_MANIFEST.id, 'falling-pickaxe');
  assert.equal(FALLING_PICKAXE_MANIFEST.engineType, 'builtin-falling-pickaxe');
  assert.equal(FALLING_PICKAXE_MANIFEST.profile.aspectRatio, '9:16');
  assert.equal(FALLING_PICKAXE_MANIFEST.profile.width, 1080);
  assert.equal(FALLING_PICKAXE_MANIFEST.profile.height, 1920);
  assert.equal(FALLING_PICKAXE_MANIFEST.profile.fps, 30);
  assert.equal(FALLING_PICKAXE_MANIFEST.profile.watermark, false);
  assert.equal(FALLING_PICKAXE_MANIFEST.supportsSilentAudioBridge, true);
  assert.equal(FALLING_PICKAXE_MANIFEST.supportsHeadlessOutput, true);
  assert.ok(FALLING_PICKAXE_MANIFEST.commands.length >= 10);
  assert.ok(BUILTIN_GAMES.some((g) => g.id === 'falling-pickaxe'));
});

test('validateNewGameInput accepts valid modular game and rejects duplicates or invalid URLs', () => {
  const ok = validateNewGameInput(
    {
      id: '',
      name: 'Tower Climber Live',
      shortDescription: 'Climb forever with chat traps.',
      category: 'Interactive 3D',
      entryUrl: 'https://example.com/tower-climber',
      bitrateKbps: 5000,
      commandsText: '!boost - Jump boost\n!drop - Drop boulder',
    },
    ['sky-obby-parkour'],
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.manifest.id, 'tower-climber-live');
    assert.equal(ok.manifest.profile.bitrateKbps, 5000);
    assert.equal(ok.manifest.commands.length, 2);
    assert.equal(ok.manifest.isBuiltIn, false);
  }

  const dup = validateNewGameInput(
    {
      id: 'sky-obby-parkour',
      name: 'Duplicate',
      shortDescription: '',
      category: '3D',
      entryUrl: './game',
    },
    ['sky-obby-parkour'],
  );
  assert.equal(dup.ok, false);

  const badUrl = validateNewGameInput(
    {
      id: 'bad-url',
      name: 'Bad URL',
      shortDescription: '',
      category: '3D',
      entryUrl: 'javascript:alert(1)',
    },
    [],
  );
  assert.equal(badUrl.ok, false);
});

test('selectOptimalStreamProfile adapts resolution and bitrate for network congestion and thermals', () => {
  const normal = selectOptimalStreamProfile({
    preset: 'auto',
    baseProfile: SKY_OBBY_MANIFEST.profile,
    networkState: 'connected',
  });
  assert.equal(normal.width, 1080);
  assert.equal(normal.height, 1920);
  assert.equal(normal.fps, 30);

  const congested = selectOptimalStreamProfile({
    preset: 'auto',
    baseProfile: SKY_OBBY_MANIFEST.profile,
    networkState: 'congested',
  });
  assert.equal(congested.width, 720);
  assert.equal(congested.height, 1280);
  assert.ok(congested.bitrateKbps < normal.bitrateKbps);

  const thermal = selectOptimalStreamProfile({
    preset: 'auto',
    baseProfile: SKY_OBBY_MANIFEST.profile,
    networkState: 'connected',
    thermalThrottled: true,
  });
  assert.equal(thermal.width, 720);
  assert.equal(thermal.height, 1280);
});

test('helpers sanitize IDs, parse commands, format duration, and cap backoff delay', () => {
  assert.equal(sanitizeGameId('  My Cool Game! #2 '), 'my-cool-game-2');
  assert.equal(isValidGameEntryUrl('./?mode=output'), true);
  assert.equal(isValidGameEntryUrl('https://games.example.com/live'), true);
  assert.equal(isValidGameEntryUrl('data:text/html,hi'), false);
  assert.deepEqual(parseCommandsText('!fire - Meteor drop\nboost - Speed'), [
    { command: '!fire', label: 'Meteor drop', description: 'Meteor drop' },
    { command: '!boost', label: 'Speed', description: 'Speed' },
  ]);
  assert.equal(formatDurationHms(3665), '01:01:05');
  assert.equal(computeBackoffDelayMs(1), 2000);
  assert.equal(computeBackoffDelayMs(3), 8000);
  assert.equal(computeBackoffDelayMs(10), 30000);
});

test('sleep timer helpers normalize minutes, format labels, compute countdown, and detect expiry', () => {
  assert.equal(normalizeSleepTimerMinutes(0), 0);
  assert.equal(normalizeSleepTimerMinutes(-5), 0);
  assert.equal(normalizeSleepTimerMinutes(45.4), 45);
  assert.equal(normalizeSleepTimerMinutes(999), 480);

  assert.equal(formatSleepTimerLabel(0), 'Off');
  assert.equal(formatSleepTimerLabel(15), '15m');
  assert.equal(formatSleepTimerLabel(60), '1h');
  assert.equal(formatSleepTimerLabel(90), '1h 30m');

  assert.equal(computeSleepRemainingSeconds(0, 120), null);
  assert.equal(computeSleepRemainingSeconds(900, 120), 780);
  assert.equal(computeSleepRemainingSeconds(900, 950), 0);

  assert.equal(isSleepTimerExpired(0, 99999), false);
  assert.equal(isSleepTimerExpired(900, 899), false);
  assert.equal(isSleepTimerExpired(900, 900), true);
});
