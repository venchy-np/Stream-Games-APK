export interface Country {
  code: string;
  name: string;
  flag: string;
  aliases: string[];
  color: string;
  stripeColor: string;
}

export function isoToFlag(code: string): string {
  const upper = code.toUpperCase();
  if (upper.length !== 2) return '';
  return String.fromCodePoint(
    127397 + upper.charCodeAt(0),
    127397 + upper.charCodeAt(1),
  );
}

interface RawCountry {
  code: string;
  name: string;
  aliases?: string[];
  color: string;
  stripe: string;
}

const RAW_COUNTRIES: RawCountry[] = [
  { code: 'US', name: 'USA', aliases: ['us', 'usa', 'america', 'united states', 'united states of america', 'murica'], color: '#2563eb', stripe: '#ef4444' },
  { code: 'GB', name: 'UK', aliases: ['uk', 'gb', 'britain', 'great britain', 'united kingdom', 'england', 'scotland', 'wales'], color: '#1d4ed8', stripe: '#dc2626' },
  { code: 'CA', name: 'Canada', aliases: ['can', 'ca'], color: '#dc2626', stripe: '#ffffff' },
  { code: 'MX', name: 'Mexico', aliases: ['mex', 'mexico', 'mejico'], color: '#16a34a', stripe: '#dc2626' },
  { code: 'BR', name: 'Brazil', aliases: ['bra', 'br', 'brasil'], color: '#16a34a', stripe: '#facc15' },
  { code: 'AR', name: 'Argentina', aliases: ['arg', 'argentina'], color: '#38bdf8', stripe: '#ffffff' },
  { code: 'CL', name: 'Chile', aliases: ['chi', 'chile'], color: '#dc2626', stripe: '#1d4ed8' },
  { code: 'CO', name: 'Colombia', aliases: ['col', 'colombia', 'columbia'], color: '#facc15', stripe: '#1d4ed8' },
  { code: 'PE', name: 'Peru', aliases: ['per', 'peru'], color: '#ef4444', stripe: '#ffffff' },
  { code: 'UY', name: 'Uruguay', aliases: ['uru', 'uruguay'], color: '#0ea5e9', stripe: '#facc15' },
  { code: 'EC', name: 'Ecuador', aliases: ['ecu', 'ecuador'], color: '#eab308', stripe: '#2563eb' },
  { code: 'VE', name: 'Venezuela', aliases: ['ven', 'venezuela'], color: '#f59e0b', stripe: '#dc2626' },
  { code: 'CU', name: 'Cuba', aliases: ['cub', 'cuba'], color: '#2563eb', stripe: '#ef4444' },
  { code: 'JM', name: 'Jamaica', aliases: ['jam', 'jamaica'], color: '#15803d', stripe: '#facc15' },
  { code: 'CR', name: 'Costa Rica', aliases: ['crc', 'costarica'], color: '#1d4ed8', stripe: '#ef4444' },
  { code: 'PA', name: 'Panama', aliases: ['pan', 'panama'], color: '#e11d48', stripe: '#2563eb' },

  { code: 'FR', name: 'France', aliases: ['fra', 'fr', 'french'], color: '#2563eb', stripe: '#ef4444' },
  { code: 'DE', name: 'Germany', aliases: ['ger', 'deu', 'deutschland'], color: '#1f2937', stripe: '#facc15' },
  { code: 'IT', name: 'Italy', aliases: ['ita', 'italia'], color: '#16a34a', stripe: '#ef4444' },
  { code: 'ES', name: 'Spain', aliases: ['esp', 'espana'], color: '#dc2626', stripe: '#facc15' },
  { code: 'PT', name: 'Portugal', aliases: ['por', 'prt', 'portugal'], color: '#15803d', stripe: '#dc2626' },
  { code: 'NL', name: 'Netherlands', aliases: ['ned', 'nld', 'holland', 'dutch'], color: '#f97316', stripe: '#ffffff' },
  { code: 'BE', name: 'Belgium', aliases: ['bel', 'belgium'], color: '#facc15', stripe: '#111827' },
  { code: 'CH', name: 'Switzerland', aliases: ['sui', 'che', 'swiss'], color: '#dc2626', stripe: '#ffffff' },
  { code: 'AT', name: 'Austria', aliases: ['aut', 'austria'], color: '#e11d48', stripe: '#ffffff' },
  { code: 'SE', name: 'Sweden', aliases: ['swe', 'sweden', 'sverige'], color: '#0284c7', stripe: '#facc15' },
  { code: 'NO', name: 'Norway', aliases: ['nor', 'norway', 'norge'], color: '#dc2626', stripe: '#1e3a8a' },
  { code: 'DK', name: 'Denmark', aliases: ['den', 'dnk', 'danmark'], color: '#ef4444', stripe: '#ffffff' },
  { code: 'FI', name: 'Finland', aliases: ['fin', 'finland', 'suomi'], color: '#ffffff', stripe: '#1d4ed8' },
  { code: 'IE', name: 'Ireland', aliases: ['irl', 'eire', 'ireland'], color: '#16a34a', stripe: '#f97316' },
  { code: 'PL', name: 'Poland', aliases: ['pol', 'polska'], color: '#ffffff', stripe: '#dc2626' },
  { code: 'CZ', name: 'Czechia', aliases: ['cze', 'czech', 'czech republic'], color: '#1d4ed8', stripe: '#dc2626' },
  { code: 'HU', name: 'Hungary', aliases: ['hun', 'hungary', 'magyar'], color: '#dc2626', stripe: '#16a34a' },
  { code: 'RO', name: 'Romania', aliases: ['rou', 'romania'], color: '#2563eb', stripe: '#facc15' },
  { code: 'GR', name: 'Greece', aliases: ['gre', 'grc', 'hellas'], color: '#0284c7', stripe: '#ffffff' },
  { code: 'UA', name: 'Ukraine', aliases: ['ua', 'ukr', 'ukraine'], color: '#2563eb', stripe: '#facc15' },
  { code: 'HR', name: 'Croatia', aliases: ['cro', 'hrv', 'hrvatska'], color: '#ef4444', stripe: '#2563eb' },
  { code: 'RS', name: 'Serbia', aliases: ['srb', 'serbia'], color: '#b91c1c', stripe: '#1d4ed8' },
  { code: 'TR', name: 'Turkey', aliases: ['tur', 'tr', 'turkiye'], color: '#e11d48', stripe: '#ffffff' },
  { code: 'IS', name: 'Iceland', aliases: ['isl', 'iceland'], color: '#0284c7', stripe: '#ef4444' },
  { code: 'BG', name: 'Bulgaria', aliases: ['bul', 'bgr', 'bulgaria'], color: '#16a34a', stripe: '#ef4444' },

  { code: 'JP', name: 'Japan', aliases: ['jp', 'jpn', 'nippon'], color: '#ffffff', stripe: '#e11d48' },
  { code: 'KR', name: 'South Korea', aliases: ['kr', 'kor', 'korea', 'rok', 'south korea'], color: '#2563eb', stripe: '#ef4444' },
  { code: 'CN', name: 'China', aliases: ['cn', 'chn', 'prc'], color: '#dc2626', stripe: '#facc15' },
  { code: 'IN', name: 'India', aliases: ['ind', 'bharat'], color: '#f97316', stripe: '#16a34a' },
  { code: 'PK', name: 'Pakistan', aliases: ['pk', 'pak', 'pakistan'], color: '#15803d', stripe: '#ffffff' },
  { code: 'BD', name: 'Bangladesh', aliases: ['bd', 'ban', 'bgd', 'bangladesh'], color: '#047857', stripe: '#ef4444' },
  { code: 'NP', name: 'Nepal', aliases: ['np', 'npl', 'nepal'], color: '#dc2626', stripe: '#1d4ed8' },
  { code: 'LK', name: 'Sri Lanka', aliases: ['lk', 'lka', 'srilanka', 'ceylon'], color: '#b45309', stripe: '#eab308' },
  { code: 'TH', name: 'Thailand', aliases: ['th', 'tha', 'siam'], color: '#1d4ed8', stripe: '#ef4444' },
  { code: 'VN', name: 'Vietnam', aliases: ['vn', 'vie', 'vnm', 'viet nam'], color: '#dc2626', stripe: '#facc15' },
  { code: 'PH', name: 'Philippines', aliases: ['ph', 'phi', 'phl', 'pinoy'], color: '#2563eb', stripe: '#facc15' },
  { code: 'ID', name: 'Indonesia', aliases: ['ina', 'idn', 'indo'], color: '#dc2626', stripe: '#ffffff' },
  { code: 'MY', name: 'Malaysia', aliases: ['my', 'mas', 'mys', 'malaysia'], color: '#1d4ed8', stripe: '#facc15' },
  { code: 'SG', name: 'Singapore', aliases: ['sg', 'sgp', 'sgpore'], color: '#ef4444', stripe: '#ffffff' },
  { code: 'TW', name: 'Taiwan', aliases: ['tw', 'twn', 'taiwan'], color: '#1d4ed8', stripe: '#ef4444' },
  { code: 'KZ', name: 'Kazakhstan', aliases: ['kz', 'kaz', 'kazakh'], color: '#06b6d4', stripe: '#facc15' },
  { code: 'UZ', name: 'Uzbekistan', aliases: ['uz', 'uzb', 'uzbek'], color: '#0284c7', stripe: '#16a34a' },
  { code: 'MN', name: 'Mongolia', aliases: ['mn', 'mng', 'mongolia'], color: '#dc2626', stripe: '#2563eb' },

  { code: 'AE', name: 'UAE', aliases: ['uae', 'ae', 'emirates', 'united arab emirates', 'dubai'], color: '#15803d', stripe: '#ef4444' },
  { code: 'SA', name: 'Saudi Arabia', aliases: ['ksa', 'saudi', 'saudi arabia'], color: '#15803d', stripe: '#ffffff' },
  { code: 'QA', name: 'Qatar', aliases: ['qa', 'qat', 'qatar'], color: '#881337', stripe: '#ffffff' },
  { code: 'EG', name: 'Egypt', aliases: ['eg', 'egy', 'egypt'], color: '#b91c1c', stripe: '#facc15' },
  { code: 'IL', name: 'Israel', aliases: ['isr', 'israel'], color: '#2563eb', stripe: '#ffffff' },
  { code: 'JO', name: 'Jordan', aliases: ['jor', 'jordan'], color: '#15803d', stripe: '#ef4444' },
  { code: 'IR', name: 'Iran', aliases: ['iri', 'irn', 'iran', 'persia'], color: '#16a34a', stripe: '#dc2626' },

  { code: 'ZA', name: 'South Africa', aliases: ['za', 'rsa', 'zaf', 'south africa', 'mzansi'], color: '#15803d', stripe: '#facc15' },
  { code: 'NG', name: 'Nigeria', aliases: ['ng', 'nga', 'nigeria', 'naija'], color: '#16a34a', stripe: '#ffffff' },
  { code: 'KE', name: 'Kenya', aliases: ['ke', 'ken', 'kenya'], color: '#111827', stripe: '#dc2626' },
  { code: 'MA', name: 'Morocco', aliases: ['ma', 'mar', 'morocco'], color: '#dc2626', stripe: '#15803d' },
  { code: 'GH', name: 'Ghana', aliases: ['gh', 'gha', 'ghana'], color: '#facc15', stripe: '#dc2626' },
  { code: 'ET', name: 'Ethiopia', aliases: ['eth', 'ethiopia'], color: '#16a34a', stripe: '#facc15' },
  { code: 'TZ', name: 'Tanzania', aliases: ['tz', 'tza', 'tanzania'], color: '#0284c7', stripe: '#facc15' },

  { code: 'AU', name: 'Australia', aliases: ['au', 'aus', 'aussie', 'oz'], color: '#eab308', stripe: '#15803d' },
  { code: 'NZ', name: 'New Zealand', aliases: ['nz', 'nzl', 'kiwi', 'new zealand'], color: '#111827', stripe: '#ffffff' },
];

export const COUNTRIES: Country[] = RAW_COUNTRIES.map((raw) => ({
  code: raw.code,
  name: raw.name,
  flag: isoToFlag(raw.code),
  aliases: raw.aliases ?? [],
  color: raw.color,
  stripeColor: raw.stripe,
}));

export const COUNTRY_BY_CODE: Map<string, Country> = new Map(
  COUNTRIES.map((c) => [c.code, c]),
);
