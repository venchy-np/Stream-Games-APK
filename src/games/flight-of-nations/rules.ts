import { COUNTRIES, COUNTRY_BY_CODE, type Country } from './countries';
import { matchCountry } from './matcher';
import type { ChatMessage, ChatWindowMode, TopNationEntry } from './types';

export const MIN_PLANES = 20;
export const MAX_PLANES = COUNTRIES.length;
export const VOTE_DURATION_SEC = 10;
export const JOIN_DURATION_SEC = 3;
export const POINTS_DURATION_SEC = 3;
export const END_DURATION_SEC = 5;
export const MAX_RACE_DURATION_SEC = 90;
export const STALE_GAME_THRESHOLD = 4;
export const VOTE_BOOST_PER_VOTE = 0.07;
export const VOTE_BOOST_MAX_VOTES = 10;
export const TOP5_BONUS = 0.05;
export const SCORE_PER_VOTE = 1;
export const SCORE_WIN_BONUS = 5;
export const MAX_OVERTAKE_CLIPS = 3;
export const OVERTAKE_COOLDOWN_SEC = 9;
export const OVERTAKE_BEFORE_SEC = 0.7;
export const OVERTAKE_AFTER_SEC = 0.7;
export const OVERTAKE_SLOWMO_RATE = 0.4;
export const LAST_30_WINDOW_MS = 30_000;
export const MAX_USED_MESSAGE_IDS = 50_000;

export function pickInitialCountries(
  count = MIN_PLANES,
  rng: () => number = Math.random,
): string[] {
  const pool = COUNTRIES.map((c) => c.code);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(Math.max(count, MIN_PLANES), pool.length));
}

export function isMessageInChatWindow(
  msgTimestampMs: number,
  windowMode: ChatWindowMode,
  voteStartMs: number,
  nowMs: number,
): boolean {
  if (windowMode === 'vote10') {
    return msgTimestampMs >= voteStartMs && msgTimestampMs <= nowMs + 2000;
  }
  return msgTimestampMs >= nowMs - LAST_30_WINDOW_MS && msgTimestampMs <= nowMs + 2000;
}

export interface VoteResult {
  accepted: boolean;
  country?: Country;
  isNewPlane?: boolean;
  reason?: 'already_used' | 'outside_window' | 'no_match' | 'viewer_already_voted';
}

export interface VoteTrackerState {
  usedMessageIds: Set<string>;
  votedViewerIds: Set<string>;
  roundVotes: Map<string, number>;
  lastVotedGame: Map<string, number>;
  activeRoster: Set<string>;
  pendingJoinCodes: Set<string>;
  totalVotesThisRound: number;
}

export function createVoteTracker(initialRoster: string[]): VoteTrackerState {
  return {
    usedMessageIds: new Set(),
    votedViewerIds: new Set(),
    roundVotes: new Map(),
    lastVotedGame: new Map(),
    activeRoster: new Set(initialRoster),
    pendingJoinCodes: new Set(),
    totalVotesThisRound: 0,
  };
}

export function markMessageUsed(usedSet: Set<string>, id: string): void {
  if (usedSet.size >= MAX_USED_MESSAGE_IDS) {
    const first = usedSet.values().next().value;
    if (first !== undefined) usedSet.delete(first);
  }
  usedSet.add(id);
}

/**
 * Processes a single chat message against all voting invariants:
 * - A message can be used by at most one game.
 * - Message timestamp must fall inside the selected chat window.
 * - Matches at most one country (case/space/punctuation-insensitive).
 * - One vote per viewer (authorId) per game.
 */
export function processVoteMessage(
  state: VoteTrackerState,
  msg: ChatMessage,
  options: {
    windowMode: ChatWindowMode;
    voteStartMs: number;
    nowMs: number;
    gameNumber: number;
  },
): VoteResult {
  if (state.usedMessageIds.has(msg.id)) {
    return { accepted: false, reason: 'already_used' };
  }

  if (!isMessageInChatWindow(msg.timestampMs, options.windowMode, options.voteStartMs, options.nowMs)) {
    return { accepted: false, reason: 'outside_window' };
  }

  if (state.votedViewerIds.has(msg.authorId)) {
    // Still mark as used so a later game never re-counts this spam message.
    markMessageUsed(state.usedMessageIds, msg.id);
    return { accepted: false, reason: 'viewer_already_voted' };
  }

  const country = matchCountry(msg.text);
  if (!country) {
    return { accepted: false, reason: 'no_match' };
  }

  markMessageUsed(state.usedMessageIds, msg.id);
  state.votedViewerIds.add(msg.authorId);

  const prevVotes = state.roundVotes.get(country.code) ?? 0;
  state.roundVotes.set(country.code, prevVotes + 1);
  state.lastVotedGame.set(country.code, options.gameNumber);
  state.totalVotesThisRound += 1;

  let isNewPlane = false;
  if (!state.activeRoster.has(country.code) && !state.pendingJoinCodes.has(country.code)) {
    state.pendingJoinCodes.add(country.code);
    isNewPlane = true;
  }

  return { accepted: true, country, isNewPlane };
}

export function resetForNextRound(state: VoteTrackerState): void {
  state.votedViewerIds.clear();
  state.roundVotes.clear();
  state.pendingJoinCodes.clear();
  state.totalVotesThisRound = 0;
}

/**
 * Computes multiplicative boost factor for a country:
 * +7% per unique vote (capped at 10 votes), plus +5% bonus if in current Top 5.
 */
export function computeBoostMultiplier(votes: number, isTop5: boolean): number {
  const cappedVotes = Math.min(Math.max(0, votes), VOTE_BOOST_MAX_VOTES);
  let mult = 1 + cappedVotes * VOTE_BOOST_PER_VOTE;
  if (isTop5) {
    mult += TOP5_BONUS;
  }
  return mult;
}

export function computeCrashTime(
  baseCrashSec: number,
  votes: number,
  isTop5: boolean,
): number {
  const boost = computeBoostMultiplier(votes, isTop5);
  return Math.min(MAX_RACE_DURATION_SEC, Math.max(4, baseCrashSec * boost));
}

/**
 * Generates a genuinely unpredictable base crash timer across [4.5s, 42s]
 * so either the race leader or trailing planes can randomly explode at any stage.
 */
export function pickRandomBaseCrashSec(rng: () => number = Math.random): number {
  const r = rng();
  // Mix early surprise failures with mid/late endurance runs
  if (r < 0.22) {
    return 4.5 + (r / 0.22) * 7.5; // 4.5s .. 12s
  }
  if (r < 0.72) {
    return 12 + ((r - 0.22) / 0.5) * 16; // 12s .. 28s
  }
  return 28 + ((r - 0.72) / 0.28) * 16; // 28s .. 44s
}

export function computeTop5(
  scores: Map<string, number>,
  wins: Map<string, number>,
  roundVotes: Map<string, number>,
  roster: Iterable<string>,
): TopNationEntry[] {
  const candidateCodes = new Set<string>(roster);
  for (const code of scores.keys()) {
    candidateCodes.add(code);
  }
  const entries: TopNationEntry[] = [];
  for (const code of candidateCodes) {
    const country = COUNTRY_BY_CODE.get(code);
    if (!country) continue;
    entries.push({
      code,
      name: country.name,
      flag: country.flag,
      score: scores.get(code) ?? 0,
      wins: wins.get(code) ?? 0,
      votesThisRound: roundVotes.get(code) ?? 0,
      color: country.color,
    });
  }
  entries.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.votesThisRound !== a.votesThisRound) return b.votesThisRound - a.votesThisRound;
    return a.name.localeCompare(b.name);
  });
  return entries.slice(0, 5);
}

/**
 * Adds +1 point per unique vote received when voting locks, so Top 5 shows
 * real scores during the very first race.
 */
export function applyVoteScores(
  scores: Map<string, number>,
  roundVotes: Map<string, number>,
): void {
  for (const [code, votes] of roundVotes.entries()) {
    if (votes > 0) {
      scores.set(code, (scores.get(code) ?? 0) + votes * SCORE_PER_VOTE);
    }
  }
}

/**
 * Adds the +5 winner bonus and win count at the end of a race.
 */
export function applyWinnerBonus(
  scores: Map<string, number>,
  wins: Map<string, number>,
  winnerCode: string | null,
): void {
  if (winnerCode) {
    scores.set(winnerCode, (scores.get(winnerCode) ?? 0) + SCORE_WIN_BONUS);
    wins.set(winnerCode, (wins.get(winnerCode) ?? 0) + 1);
  }
}

/**
 * Applies full round scoring: +1 per unique vote received, +5 to the winner.
 */
export function applyRoundScores(
  scores: Map<string, number>,
  wins: Map<string, number>,
  roundVotes: Map<string, number>,
  winnerCode: string | null,
): void {
  applyVoteScores(scores, roundVotes);
  applyWinnerBonus(scores, wins, winnerCode);
}

/**
 * Removes countries not voted for in the last 4 games (currentGame - lastVoted >= 4),
 * while strictly maintaining at least MIN_PLANES (20) countries.
 */
export function pruneStaleCountries(
  roster: string[],
  lastVotedGame: Map<string, number>,
  scores: Map<string, number>,
  currentGame: number,
  minCount = MIN_PLANES,
): { kept: string[]; removed: string[] } {
  const fresh: string[] = [];
  const stale: string[] = [];

  for (const code of roster) {
    const last = lastVotedGame.get(code) ?? 0;
    if (currentGame - last >= STALE_GAME_THRESHOLD) {
      stale.push(code);
    } else {
      fresh.push(code);
    }
  }

  if (fresh.length >= minCount) {
    return { kept: fresh, removed: stale };
  }

  // Keep enough stale countries (prefer most recently voted, then higher score) to stay at minCount.
  const staleSorted = [...stale].sort((a, b) => {
    const lastDiff = (lastVotedGame.get(b) ?? 0) - (lastVotedGame.get(a) ?? 0);
    if (lastDiff !== 0) return lastDiff;
    return (scores.get(b) ?? 0) - (scores.get(a) ?? 0);
  });

  const needed = Math.min(minCount - fresh.length, staleSorted.length);
  const rescued = staleSorted.slice(0, needed);
  const removed = staleSorted.slice(needed);

  return { kept: [...fresh, ...rescued], removed };
}

export function makePairKey(codeA: string, codeB: string): string {
  return codeA < codeB ? `${codeA}:${codeB}` : `${codeB}:${codeA}`;
}

export interface OvertakeEvent {
  overtakerCode: string;
  overtakenCode: string;
  pairKey: string;
  rank: number; // 1 = 1st, 2 = 2nd, 3 = 3rd
}

/**
 * Detects overtakes strictly involving 1st, 2nd, or 3rd place battles,
 * capped at MAX_OVERTAKE_CLIPS (3) and subject to an 8-second pair cooldown.
 */
export function detectOvertakes(
  prevX: Map<string, number>,
  currPlanes: Array<{ code: string; x: number; crashed: boolean }>,
  pairCooldowns: Map<string, number>,
  raceTime: number,
  activeClipCount: number,
): OvertakeEvent[] {
  if (activeClipCount >= MAX_OVERTAKE_CLIPS) return [];

  const flying = currPlanes.filter((p) => !p.crashed);
  if (flying.length < 2) return [];

  // Rank flying planes descending by current X (0 => 1st, 1 => 2nd, 2 => 3rd)
  const currSorted = [...flying].sort((a, b) => b.x - a.x);
  const currRank = new Map<string, number>();
  currSorted.forEach((p, idx) => currRank.set(p.code, idx));

  // Rank flying planes descending by previous X
  const prevSorted = [...flying].sort(
    (a, b) => (prevX.get(b.code) ?? b.x) - (prevX.get(a.code) ?? a.x),
  );
  const prevRank = new Map<string, number>();
  prevSorted.forEach((p, idx) => prevRank.set(p.code, idx));

  const candidates: OvertakeEvent[] = [];

  // Check overtakes involving 1st, 2nd, or 3rd place (currRank <= 2 or prevRank <= 2)
  for (let i = 0; i < currSorted.length; i++) {
    const a = currSorted[i];
    const rankA = i;
    const prevA = prevX.get(a.code);
    if (prevA === undefined) continue;

    for (let j = i + 1; j < currSorted.length; j++) {
      const b = currSorted[j];
      const prevRankB = prevRank.get(b.code) ?? 999;
      // Only trigger POV for battles involving 1st, 2nd, or 3rd place
      if (rankA > 2 && prevRankB > 2) continue;

      const prevB = prevX.get(b.code);
      if (prevB === undefined) continue;

      if (prevA <= prevB && a.x > b.x) {
        const pairKey = makePairKey(a.code, b.code);
        const lastTime = pairCooldowns.get(pairKey);
        if (lastTime !== undefined && raceTime - lastTime < OVERTAKE_COOLDOWN_SEC) {
          continue;
        }
        candidates.push({
          overtakerCode: a.code,
          overtakenCode: b.code,
          pairKey,
          rank: Math.min(rankA, prevRankB) + 1,
        });
      }
    }
  }

  // Prioritize 1st place battles first, then 2nd, then 3rd
  candidates.sort((c1, c2) => c1.rank - c2.rank);

  const availableSlots = MAX_OVERTAKE_CLIPS - activeClipCount;
  const accepted = candidates.slice(0, availableSlots);
  for (const ev of accepted) {
    pairCooldowns.set(ev.pairKey, raceTime);
  }
  return accepted;
}

export function isQuotaExceededError(status: number, body: unknown): boolean {
  if (status === 429) return true;
  if (!body || typeof body !== 'object') return false;
  const err = (body as { error?: { errors?: Array<{ reason?: string }>; message?: string } }).error;
  if (!err) return false;
  const reasons = err.errors?.map((e) => e.reason ?? '') ?? [];
  if (
    reasons.some((r) =>
      r === 'quotaExceeded' ||
      r === 'dailyLimitExceeded' ||
      r === 'rateLimitExceeded' ||
      r === 'userRateLimitExceeded',
    )
  ) {
    return true;
  }
  const msg = (err.message ?? '').toLowerCase();
  return msg.includes('quota');
}

export function buildYouTubeChatUrl(
  liveChatId: string,
  apiKey: string,
  pageToken?: string,
): string {
  const params = new URLSearchParams({
    liveChatId: liveChatId.trim(),
    part: 'snippet,authorDetails',
    key: apiKey.trim(),
    maxResults: '200',
  });
  if (pageToken) {
    params.set('pageToken', pageToken);
  }
  return `https://www.googleapis.com/youtube/v3/liveChat/messages?${params.toString()}`;
}

export const ALL_PLANES_AUDIO_WINDOW_SEC = 10;

export function shouldPlayPlaneSound(
  raceTimeSec: number,
  planeCode: string,
  focusedPlaneCode: string | null,
  windowSec = ALL_PLANES_AUDIO_WINDOW_SEC,
): boolean {
  if (raceTimeSec <= windowSec) return true;
  if (!focusedPlaneCode) return false;
  return planeCode === focusedPlaneCode;
}

/**
 * Parses a multi-API key field supporting newlines, commas, or semicolons,
 * trimming whitespace and removing empties/duplicates while preserving order.
 */
export function parseApiKeys(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[\r\n,;]+/)) {
    const key = part.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

export interface MapTheme {
  id: 'sunset' | 'alpine' | 'canyon' | 'twilight';
  name: string;
  skyTint: string;
  skyTintAlpha: number;
  midTint: string;
  midTintAlpha: number;
  grassTint: string;
  grassTintAlpha: number;
  grassTop: string;
  grassMid: string;
  grassBot: string;
  runwayTint: string;
  runwayTintAlpha: number;
  vergeDark: string;
  vergeLight: string;
  bladeDark: string;
  bladeLight: string;
}

export const MAP_THEMES: MapTheme[] = [
  {
    id: 'sunset',
    name: 'Sunset Valley',
    skyTint: 'transparent',
    skyTintAlpha: 0,
    midTint: 'transparent',
    midTintAlpha: 0,
    grassTint: 'transparent',
    grassTintAlpha: 0,
    grassTop: '#c0d658',
    grassMid: '#9ec44c',
    grassBot: '#4f8236',
    runwayTint: 'transparent',
    runwayTintAlpha: 0,
    vergeDark: '#4f732e',
    vergeLight: '#7fa83b',
    bladeDark: '#6f9c35',
    bladeLight: '#9bc44a',
  },
  {
    id: 'alpine',
    name: 'Alpine Dawn',
    skyTint: '#2dd4bf',
    skyTintAlpha: 0.24,
    midTint: '#0f766e',
    midTintAlpha: 0.22,
    grassTint: '#10b981',
    grassTintAlpha: 0.2,
    grassTop: '#8fd182',
    grassMid: '#58b173',
    grassBot: '#296b4d',
    runwayTint: '#334155',
    runwayTintAlpha: 0.16,
    vergeDark: '#265c42',
    vergeLight: '#4f9966',
    bladeDark: '#3f8a57',
    bladeLight: '#74c283',
  },
  {
    id: 'canyon',
    name: 'Amber Canyon',
    skyTint: '#f97316',
    skyTintAlpha: 0.26,
    midTint: '#b45309',
    midTintAlpha: 0.28,
    grassTint: '#eab308',
    grassTintAlpha: 0.26,
    grassTop: '#dfbe5a',
    grassMid: '#c49b3d',
    grassBot: '#7d5b28',
    runwayTint: '#78350f',
    runwayTintAlpha: 0.14,
    vergeDark: '#6d5024',
    vergeLight: '#a98438',
    bladeDark: '#926f2b',
    bladeLight: '#cfa948',
  },
  {
    id: 'twilight',
    name: 'Twilight Meadow',
    skyTint: '#4f46e5',
    skyTintAlpha: 0.34,
    midTint: '#312e81',
    midTintAlpha: 0.3,
    grassTint: '#0ea5e9',
    grassTintAlpha: 0.26,
    grassTop: '#64a38f',
    grassMid: '#3d7d73',
    grassBot: '#1d444d',
    runwayTint: '#1e1b4b',
    runwayTintAlpha: 0.22,
    vergeDark: '#1c3e45',
    vergeLight: '#366f69',
    bladeDark: '#2c5f5a',
    bladeLight: '#539988',
  },
];

export function getMapTheme(gameNumber: number): MapTheme {
  const idx = ((Math.max(1, Math.floor(gameNumber)) - 1) % MAP_THEMES.length + MAP_THEMES.length) % MAP_THEMES.length;
  return MAP_THEMES[idx];
}

export function getCountriesAddedVoKey(count: number): string {
  const safe = Math.max(1, Math.floor(count));
  return safe > 10 ? 'added_10_plus' : `added_${safe}`;
}


