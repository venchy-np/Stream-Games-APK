import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRIES, isoToFlag } from './countries';
import { matchCountry } from './matcher';
import {
  applyRoundScores,
  applyVoteScores,
  applyWinnerBonus,
  buildYouTubeChatUrl,
  computeBoostMultiplier,
  computeCrashTime,
  computeTop5,
  createVoteTracker,
  detectOvertakes,
  getCountriesAddedVoKey,
  getMapTheme,
  isQuotaExceededError,
  MAP_THEMES,
  MAX_OVERTAKE_CLIPS,
  MAX_RACE_DURATION_SEC,
  MIN_PLANES,
  parseApiKeys,
  pickInitialCountries,
  pickRandomBaseCrashSec,
  processVoteMessage,
  pruneStaleCountries,
  resetForNextRound,
  shouldPlayPlaneSound,
} from './rules';

test('countries catalog has ~70 nations with valid flags and colors', () => {
  assert.ok(COUNTRIES.length >= 65 && COUNTRIES.length <= 80, `Expected ~70 countries, got ${COUNTRIES.length}`);
  const codes = new Set<string>();
  for (const c of COUNTRIES) {
    assert.equal(c.code.length, 2);
    assert.ok(!codes.has(c.code), `Duplicate code: ${c.code}`);
    codes.add(c.code);
    assert.equal(c.flag, isoToFlag(c.code));
    assert.ok(c.color.startsWith('#'));
  }
});

test('matcher handles case, spaces, punctuation, and dotted spellings', () => {
  assert.equal(matchCountry('NePaL')?.code, 'NP');
  assert.equal(matchCountry('nepal')?.code, 'NP');
  assert.equal(matchCountry('N.e.p.a.l')?.code, 'NP');
  assert.equal(matchCountry('n e p a l')?.code, 'NP');
  assert.equal(matchCountry('u.s.a')?.code, 'US');
  assert.equal(matchCountry('U.S.A.')?.code, 'US');
  assert.equal(matchCountry('america')?.code, 'US');
  assert.equal(matchCountry('I love united states!!')?.code, 'US');
  assert.equal(matchCountry('go united arab emirates')?.code, 'AE');
  assert.equal(matchCountry('south korea wins')?.code, 'KR');
  assert.equal(matchCountry('BRAZIL!!!')?.code, 'BR');
});

test('matcher counts at most one country per message and ignores filler', () => {
  assert.equal(matchCountry('usa usa america U.S.A')?.code, 'US');
  assert.equal(matchCountry('lol'), null);
  assert.equal(matchCountry('go go go!'), null);
  assert.equal(matchCountry('no way it is in here'), null);
  assert.equal(matchCountry('gg nice plane'), null);
});

test('voting enforces 1 vote per viewer per game and allows voting next game', () => {
  const state = createVoteTracker(['US', 'JP', 'BR']);
  const now = 100_000;
  const opts = { windowMode: 'vote10' as const, voteStartMs: now - 2000, nowMs: now, gameNumber: 1 };

  const r1 = processVoteMessage(state, {
    id: 'm1', authorId: 'v1', authorName: 'A', text: 'usa usa america U.S.A', timestampMs: now - 500,
  }, opts);
  assert.equal(r1.accepted, true);
  assert.equal(r1.country?.code, 'US');
  assert.equal(state.roundVotes.get('US'), 1);

  // Same viewer tries again with a different country in the same game -> ignored
  const r2 = processVoteMessage(state, {
    id: 'm2', authorId: 'v1', authorName: 'A', text: 'japan', timestampMs: now - 200,
  }, opts);
  assert.equal(r2.accepted, false);
  assert.equal(r2.reason, 'viewer_already_voted');
  assert.equal(state.roundVotes.get('JP'), undefined);
  assert.equal(state.totalVotesThisRound, 1);

  // Move to game 2: same viewer CAN vote again, but old message IDs are permanently rejected
  resetForNextRound(state);
  const opts2 = { windowMode: 'last30' as const, voteStartMs: now + 20_000, nowMs: now + 20_000, gameNumber: 2 };

  const replayOld = processVoteMessage(state, {
    id: 'm1', authorId: 'v1', authorName: 'A', text: 'usa', timestampMs: now + 19_000,
  }, opts2);
  assert.equal(replayOld.accepted, false);
  assert.equal(replayOld.reason, 'already_used');

  const replaySpam = processVoteMessage(state, {
    id: 'm2', authorId: 'v1', authorName: 'A', text: 'japan', timestampMs: now + 19_500,
  }, opts2);
  assert.equal(replaySpam.accepted, false);
  assert.equal(replaySpam.reason, 'already_used');

  const freshVote = processVoteMessage(state, {
    id: 'm3', authorId: 'v1', authorName: 'A', text: 'nepal', timestampMs: now + 19_800,
  }, opts2);
  assert.equal(freshVote.accepted, true);
  assert.equal(freshVote.country?.code, 'NP');
  assert.equal(freshVote.isNewPlane, true);
});

test('chat window filters last30 vs vote10 correctly', () => {
  const state = createVoteTracker(['US', 'NP']);
  const voteStart = 100_000;
  const now = 105_000;

  const oldMsg = { id: 'old1', authorId: 'u1', authorName: 'U', text: 'nepal', timestampMs: voteStart - 15_000 };
  const tooOldMsg = { id: 'old2', authorId: 'u2', authorName: 'U', text: 'usa', timestampMs: now - 35_000 };

  assert.equal(
    processVoteMessage(state, oldMsg, { windowMode: 'vote10', voteStartMs: voteStart, nowMs: now, gameNumber: 1 }).reason,
    'outside_window',
  );
  assert.equal(
    processVoteMessage(state, oldMsg, { windowMode: 'last30', voteStartMs: voteStart, nowMs: now, gameNumber: 1 }).accepted,
    true,
  );
  assert.equal(
    processVoteMessage(state, tooOldMsg, { windowMode: 'last30', voteStartMs: voteStart, nowMs: now, gameNumber: 1 }).reason,
    'outside_window',
  );
});

test('boost caps at 10 votes, adds top 5 bonus, and caps crash time at 90s', () => {
  assert.equal(computeBoostMultiplier(0, false), 1);
  assert.ok(Math.abs(computeBoostMultiplier(1, false) - 1.07) < 1e-9);
  assert.ok(Math.abs(computeBoostMultiplier(10, false) - 1.70) < 1e-9);
  assert.ok(Math.abs(computeBoostMultiplier(25, false) - 1.70) < 1e-9);
  assert.ok(Math.abs(computeBoostMultiplier(10, true) - 1.75) < 1e-9);
  assert.equal(computeCrashTime(80, 10, true), MAX_RACE_DURATION_SEC);
});

test('scoring adds +1 per vote and +5 to winner and ranks top 5', () => {
  const scores = new Map<string, number>();
  const wins = new Map<string, number>();
  const roundVotes = new Map<string, number>([['NP', 4], ['US', 2], ['JP', 1]]);

  applyRoundScores(scores, wins, roundVotes, 'JP');
  assert.equal(scores.get('NP'), 4);
  assert.equal(scores.get('US'), 2);
  assert.equal(scores.get('JP'), 6);
  assert.equal(wins.get('JP'), 1);

  const top5 = computeTop5(scores, wins, roundVotes, ['NP', 'US', 'JP', 'BR', 'FR', 'DE']);
  assert.equal(top5.length, 5);
  assert.equal(top5[0].code, 'JP');
  assert.equal(top5[0].score, 6);
  assert.equal(top5[1].code, 'NP');
  assert.equal(top5[2].code, 'US');
});

test('vote-lock scoring applies before race end and winner bonus does not double-count', () => {
  const scores = new Map<string, number>();
  const wins = new Map<string, number>();
  const roundVotes = new Map<string, number>([['BR', 3], ['FR', 2]]);

  // On vote lock (start of Join): Top 5 already reflects real vote totals
  applyVoteScores(scores, roundVotes);
  assert.equal(scores.get('BR'), 3);
  assert.equal(scores.get('FR'), 2);
  assert.equal(wins.get('BR'), undefined);

  // At race end: only winner bonus (+5) is applied
  applyWinnerBonus(scores, wins, 'FR');
  assert.equal(scores.get('BR'), 3);
  assert.equal(scores.get('FR'), 7);
  assert.equal(wins.get('FR'), 1);
});

test('stale country removal drops idle nations after 4 games but never below 20', () => {
  const roster = pickInitialCountries(24);
  const lastVoted = new Map<string, number>();
  const scores = new Map<string, number>();

  // Mark 22 countries as recently voted in game 5, and 2 as never voted (game 0)
  roster.slice(0, 22).forEach((c) => lastVoted.set(c, 5));
  const res1 = pruneStaleCountries(roster, lastVoted, scores, 5, MIN_PLANES);
  assert.equal(res1.kept.length, 22);
  assert.equal(res1.removed.length, 2);

  // If ALL 22 are stale at game 10, still keep at least 20
  const res2 = pruneStaleCountries(res1.kept, lastVoted, scores, 10, MIN_PLANES);
  assert.equal(res2.kept.length, MIN_PLANES);
  assert.equal(res2.removed.length, 2);
});

test('overtake detection only triggers for 1st/2nd/3rd place, caps at 3, and enforces 8s cooldown', () => {
  // Pack of 8 planes: 1st/2nd/3rd swap positions AND 6th/7th swap positions
  const prevX = new Map<string, number>([
    ['P1', 100], ['P2', 99], ['P3', 98], ['P4', 96],
    ['P5', 70], ['P6', 60], ['P7', 58], ['P8', 40],
  ]);
  const curr = [
    { code: 'P4', x: 105, crashed: false }, // jumps to 1st (passes P1, P2, P3)
    { code: 'P2', x: 102, crashed: false }, // 2nd (passes P1)
    { code: 'P1', x: 100.5, crashed: false }, // drops to 3rd
    { code: 'P3', x: 99, crashed: false }, // drops to 4th
    { code: 'P5', x: 75, crashed: false },
    { code: 'P7', x: 64, crashed: false }, // 6th passes 7th -> NOT top 3, must NOT trigger!
    { code: 'P6', x: 61, crashed: false },
    { code: 'P8', x: 42, crashed: false },
  ];
  const cooldowns = new Map<string, number>();

  const first = detectOvertakes(prevX, curr, cooldowns, 5.0, 0);
  assert.equal(first.length, MAX_OVERTAKE_CLIPS);
  // Every triggered event must involve top-3 battles, never P7->P6 back-pack passes
  for (const ev of first) {
    assert.notEqual(ev.overtakerCode, 'P7');
    assert.ok(ev.rank >= 1 && ev.rank <= 3);
  }

  // Strictly back-pack pass (4th vs 5th, etc.) triggers 0 clips
  const backPackOnly = detectOvertakes(
    new Map([['A', 200], ['B', 190], ['C', 180], ['D', 100], ['E', 102]]),
    [
      { code: 'A', x: 210, crashed: false },
      { code: 'B', x: 200, crashed: false },
      { code: 'C', x: 190, crashed: false },
      { code: 'D', x: 108, crashed: false },
      { code: 'E', x: 103, crashed: false },
    ],
    new Map(),
    5.0,
    0,
  );
  assert.equal(backPackOnly.length, 0);

  // While 3 clips are active, ignore new triggers
  const blocked = detectOvertakes(prevX, curr, cooldowns, 6.0, MAX_OVERTAKE_CLIPS);
  assert.equal(blocked.length, 0);

  // Same pair within 8s is ignored even if slot is free
  const cooldownBlocked = detectOvertakes(
    new Map([['P4', 100], ['P1', 102]]),
    [{ code: 'P4', x: 106, crashed: false }, { code: 'P1', x: 103, crashed: false }],
    cooldowns,
    10.0,
    0,
  );
  assert.equal(cooldownBlocked.length, 0);

  // After 9s cooldown passes, same top-3 pair can trigger again
  const allowedAgain = detectOvertakes(
    new Map([['P4', 100], ['P1', 102]]),
    [{ code: 'P4', x: 106, crashed: false }, { code: 'P1', x: 103, crashed: false }],
    cooldowns,
    14.5,
    0,
  );
  assert.equal(allowedAgain.length, 1);
  assert.equal(allowedAgain[0].overtakerCode, 'P4');
});

test('random crash generator spans early-to-late race and respects 90s cap', () => {
  const samples = [0.05, 0.25, 0.6, 0.98].map((r) => pickRandomBaseCrashSec(() => r));
  assert.ok(samples[0] < 10);
  assert.ok(samples[3] > 35);
  for (const s of samples) {
    const t = computeCrashTime(s, 10, true);
    assert.ok(t >= 4 && t <= MAX_RACE_DURATION_SEC);
  }
});

test('YouTube quota detection and URL builder work cleanly', () => {
  assert.equal(
    isQuotaExceededError(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }),
    true,
  );
  assert.equal(isQuotaExceededError(429, {}), true);
  assert.equal(
    isQuotaExceededError(403, { error: { errors: [{ reason: 'forbidden' }], message: 'Invalid key' } }),
    false,
  );

  const url = buildYouTubeChatUrl('chat123', 'key456', 'tok789');
  assert.ok(url.includes('liveChatId=chat123'));
  assert.ok(url.includes('key=key456'));
  assert.ok(url.includes('pageToken=tok789'));
});

test('plane audio plays for all planes during first 10s then only focused plane', () => {
  assert.equal(shouldPlayPlaneSound(0, 'BR', 'US'), true);
  assert.equal(shouldPlayPlaneSound(9.9, 'NP', 'US'), true);
  assert.equal(shouldPlayPlaneSound(10, 'JP', null), true);

  assert.equal(shouldPlayPlaneSound(10.01, 'US', 'US'), true);
  assert.equal(shouldPlayPlaneSound(15, 'BR', 'US'), false);
  assert.equal(shouldPlayPlaneSound(15, 'US', null), false);
});

test('vote grid uses multi-column layout for 20 and 60 planes', async () => {
  const { computeVoteGridLayout } = await import('./renderer');
  const g20 = computeVoteGridLayout(20);
  assert.equal(g20.cols, 2);
  assert.equal(g20.rows, 10);
  const g60 = computeVoteGridLayout(60);
  assert.equal(g60.cols, 3);
  assert.equal(g60.rows, 20);
});

test('parseApiKeys splits newlines, commas, semicolons and deduplicates preserving order', () => {
  const keys = parseApiKeys('  AIzaKey1\nAIzaKey2, AIzaKey1;\n\nAIzaKey3  ');
  assert.deepEqual(keys, ['AIzaKey1', 'AIzaKey2', 'AIzaKey3']);
  assert.deepEqual(parseApiKeys('   \n , ; '), []);
});

test('getMapTheme cycles smoothly through all themes across games', () => {
  assert.equal(MAP_THEMES.length, 4);
  assert.equal(getMapTheme(1).id, 'sunset');
  assert.equal(getMapTheme(2).id, 'alpine');
  assert.equal(getMapTheme(3).id, 'canyon');
  assert.equal(getMapTheme(4).id, 'twilight');
  assert.equal(getMapTheme(5).id, 'sunset');
});

test('getCountriesAddedVoKey maps 1..10 and clamps 11+ to added_10_plus', () => {
  assert.equal(getCountriesAddedVoKey(0), 'added_1');
  assert.equal(getCountriesAddedVoKey(1), 'added_1');
  assert.equal(getCountriesAddedVoKey(7), 'added_7');
  assert.equal(getCountriesAddedVoKey(10), 'added_10');
  assert.equal(getCountriesAddedVoKey(11), 'added_10_plus');
  assert.equal(getCountriesAddedVoKey(25), 'added_10_plus');
});


