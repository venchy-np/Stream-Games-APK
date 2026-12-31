import { COUNTRIES, type Country } from './countries';

/** Strip accents, lowercase, and remove everything except ASCII letters and digits. */
export function normalizeCompact(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const ALIAS_MAP: Map<string, Country> = new Map();

function registerAlias(alias: string, country: Country): void {
  const key = normalizeCompact(alias);
  if (key.length === 0) return;
  if (!ALIAS_MAP.has(key)) {
    ALIAS_MAP.set(key, country);
  }
}

for (const country of COUNTRIES) {
  registerAlias(country.name, country);
  for (const alias of country.aliases) {
    registerAlias(alias, country);
  }
}

/**
 * Split a raw chat message into word tokens, collapsing punctuation that
 * appears inside letter-by-letter spellings like "N.e.p.a.l" or "U.S.A."
 * while preserving normal word boundaries between words.
 */
function tokenize(message: string): string[] {
  const normalized = message
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Split on whitespace first so "N.e.p.a.l" stays one chunk,
  // while "go!brazil" splits on non-dotted punctuation.
  const rawParts = normalized.split(/\s+/);
  const tokens: string[] = [];

  for (const part of rawParts) {
    if (!part) continue;
    // If part contains letters separated by single punctuation (e.g. n.e.p.a.l, u-s-a, u.s.a.),
    // collapse it into one token as well.
    const collapsed = part.replace(/[^a-z0-9]/g, '');
    if (collapsed && /^[a-z0-9]([._-]+[a-z0-9])+[._-]*$/.test(part)) {
      tokens.push(collapsed);
      continue;
    }
    // Otherwise split on punctuation (e.g. "usa,japan!" -> ["usa", "japan"]).
    const subParts = part.split(/[^a-z0-9]+/).filter(Boolean);
    for (const sub of subParts) {
      tokens.push(sub);
    }
  }

  return tokens;
}

/**
 * Matches at most one country from a chat message.
 * Checks phrases of up to 3 words first (longest match at earliest position),
 * then individual words, and finally handles spaced-out single-letter spellings
 * such as "N e p a l".
 */
export function matchCountry(message: string): Country | null {
  if (!message) return null;

  const tokens = tokenize(message);
  if (tokens.length === 0) return null;

  // 1. Scan left to right; at each starting word, prefer longer phrases (3 -> 2 -> 1 words).
  for (let i = 0; i < tokens.length; i++) {
    const maxLen = Math.min(3, tokens.length - i);
    for (let len = maxLen; len >= 1; len--) {
      let phrase = '';
      for (let k = 0; k < len; k++) {
        phrase += tokens[i + k];
      }
      const match = ALIAS_MAP.get(phrase);
      if (match) return match;
    }
  }

  // 2. Fallback for spaced-out single characters like "n e p a l" or "u s a".
  // Only consider runs of 3+ single-character tokens so normal words never fuse falsely.
  let runStart = -1;
  for (let i = 0; i <= tokens.length; i++) {
    const isSingle = i < tokens.length && tokens[i].length === 1;
    if (isSingle && runStart === -1) {
      runStart = i;
    } else if (!isSingle && runStart !== -1) {
      const runLen = i - runStart;
      if (runLen >= 3) {
        const joined = tokens.slice(runStart, i).join('');
        const match = ALIAS_MAP.get(joined);
        if (match) return match;
      }
      runStart = -1;
    }
  }

  // 3. Fallback for punctuation-stripped full short message (e.g. "N.e!p_a.l" or "U . S . A")
  const compact = normalizeCompact(message);
  if (compact.length >= 2 && compact.length <= 28) {
    const direct = ALIAS_MAP.get(compact);
    if (direct) return direct;
  }

  return null;
}

export function getAliasMapSize(): number {
  return ALIAS_MAP.size;
}
