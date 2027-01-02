import { ALL_REDEEM_KINDS, REDEEM_META } from '../game/redeems';
import {
  GameCommandDef,
  GameManifest,
  GameStreamProfile,
  NewGameInput,
  QualityPreset,
} from './types';

export const CUSTOM_GAMES_STORAGE_KEY = 'stream_live_games_registry_v1';

export const DEFAULT_PORTRAIT_PROFILE: GameStreamProfile = {
  aspectRatio: '9:16',
  width: 1080,
  height: 1920,
  fps: 30,
  bitrateKbps: 4500,
  minBitrateKbps: 2200,
  maxBitrateKbps: 6500,
  audioSampleRate: 48000,
  audioBitrateKbps: 128,
  watermark: false,
};

const SKY_OBBY_COMMANDS: GameCommandDef[] = ALL_REDEEM_KINDS.map((kind) => {
  const meta = REDEEM_META[kind];
  const descriptions: Record<string, string> = {
    tnt: 'Drops a TNT block ahead with knockback blast',
    meteor: 'Calls a meteor strike onto the path',
    speedboost: 'Increases run speed and jump arc for 8 seconds',
    hoverboard: 'Glides smoothly on a hoverboard for 10 seconds',
    drone: 'Deploys an attack drone shockwave',
    jumpboost: 'Boosts jump height to skip platforms',
    shield: 'Blocks explosion knockback anytime',
    fly: 'Activates brief flight across obstacles',
  };
  return {
    command: meta.command,
    label: meta.label,
    description: descriptions[kind] ?? meta.label,
  };
});

export const SKY_OBBY_MANIFEST: GameManifest = {
  id: 'sky-obby-parkour',
  name: 'Sky Obby Parkour',
  shortDescription:
    'Endless 3D floating obstacle course driven by live viewer commands, checkpoints, and automated physics.',
  category: 'Interactive 3D',
  engineType: 'builtin-sky-obby',
  entryUrl: './?mode=output&game=sky-obby-parkour&audioCapture=native',
  coverImage: './assets/sky_obby_cover.jpg',
  isBuiltIn: true,
  defaultBroadcastTitle: 'Sky Obby Parkour Live — Control the Game with Chat',
  profile: { ...DEFAULT_PORTRAIT_PROFILE },
  commands: SKY_OBBY_COMMANDS,
  supportsSilentAudioBridge: true,
  supportsHeadlessOutput: true,
};

export const FLIGHT_OF_NATIONS_MANIFEST: GameManifest = {
  id: 'flight-of-nations',
  name: 'Flight of Nations',
  shortDescription:
    'Live YouTube chat plane race where viewers type country names to launch, vote, and boost their nation to victory.',
  category: 'Interactive 2D',
  engineType: 'builtin-flight-of-nations',
  entryUrl: './?mode=output&game=flight-of-nations&audioCapture=native',
  coverImage: './src/assets/images/bg_far_sunset_1798523409528.jpg',
  isBuiltIn: true,
  defaultBroadcastTitle: 'Flight of Nations Live — Type Your Country in Chat',
  profile: { ...DEFAULT_PORTRAIT_PROFILE },
  commands: [
    {
      command: '<country>',
      label: 'Vote / Boost',
      description: 'Type any country name in chat to add, vote, and boost its plane',
    },
  ],
  supportsSilentAudioBridge: true,
  supportsHeadlessOutput: true,
};

export const GRAIN_SORT_MANIFEST: GameManifest = {
  id: 'grain-sort',
  name: 'Grain Sort',
  shortDescription:
    '24/7 overhead ASMR stream where wooden chopsticks sort basmati rice and red lentils on matte slate with continuous synthesized foley.',
  category: 'ASMR 2D',
  engineType: 'builtin-grain-sort',
  entryUrl: './?mode=output&game=grain-sort&audioCapture=native',
  coverImage: './assets/grain_sort_cover.png',
  isBuiltIn: true,
  defaultBroadcastTitle: '24/7 Relaxing ASMR Grain Sorting — Rice & Red Lentils',
  profile: { ...DEFAULT_PORTRAIT_PROFILE },
  commands: [],
  supportsSilentAudioBridge: true,
  supportsHeadlessOutput: true,
};

export const FALLING_PICKAXE_MANIFEST: GameManifest = {
  id: 'falling-pickaxe',
  name: 'Falling Pickaxe',
  shortDescription:
    'Endless vertical mine shaft where a falling pickaxe smashes blocks, mines ores, and reacts live to viewer TNT, speed, size, and tier commands.',
  category: 'Interactive 2D',
  engineType: 'builtin-falling-pickaxe',
  entryUrl: './?mode=output&game=falling-pickaxe&audioCapture=native',
  coverImage: './assets/falling_pickaxe_cover.png',
  isBuiltIn: true,
  defaultBroadcastTitle: 'Falling Pickaxe Live — Type TNT, Big, Fast, or Pickaxe Tier',
  profile: { ...DEFAULT_PORTRAIT_PROFILE },
  commands: [
    { command: 'tnt', label: 'Drop TNT', description: 'Spawns an explosive TNT block' },
    { command: 'megatnt', label: 'Mega TNT', description: 'Spawns a 2× Mega TNT blast' },
    { command: 'fast', label: 'Fast Speed', description: 'Speeds up the mine for 5 seconds' },
    { command: 'slow', label: 'Slow Speed', description: 'Slows down the mine for 5 seconds' },
    { command: 'big', label: 'Big Pickaxe', description: 'Enlarges pickaxe 3× for 5 seconds' },
    { command: 'wood', label: 'Wood Tier', description: 'Switches to Wooden Pickaxe' },
    { command: 'stone', label: 'Stone Tier', description: 'Switches to Stone Pickaxe' },
    { command: 'iron', label: 'Iron Tier', description: 'Switches to Iron Pickaxe' },
    { command: 'gold', label: 'Gold Tier', description: 'Switches to Golden Pickaxe' },
    { command: 'diamond', label: 'Diamond Tier', description: 'Switches to Diamond Pickaxe' },
    { command: 'netherite', label: 'Netherite Tier', description: 'Switches to Netherite Pickaxe' },
  ],
  supportsSilentAudioBridge: true,
  supportsHeadlessOutput: true,
};

export const BUILTIN_GAMES: ReadonlyArray<GameManifest> = [
  SKY_OBBY_MANIFEST,
  FLIGHT_OF_NATIONS_MANIFEST,
  GRAIN_SORT_MANIFEST,
  FALLING_PICKAXE_MANIFEST,
];

export function sanitizeGameId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function isValidGameEntryUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('./') || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function parseCommandsText(raw?: string): GameCommandDef[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 24)
    .map((line) => {
      const [cmdPart, ...rest] = line.split(/[—\-:|]/);
      const command = (cmdPart || '').trim();
      const label = rest.join(' ').trim() || command.replace(/^!/, '');
      return {
        command: command.startsWith('!') ? command : `!${command}`,
        label: label || command,
        description: label || 'Custom chat command',
      };
    });
}

export function validateNewGameInput(
  input: NewGameInput,
  existingIds: ReadonlyArray<string>,
): { ok: true; manifest: GameManifest } | { ok: false; error: string } {
  const id = sanitizeGameId(input.id || input.name);
  if (!id || id.length < 2) {
    return { ok: false, error: 'Enter a valid game name or ID (at least 2 characters).' };
  }
  if (existingIds.includes(id)) {
    return { ok: false, error: `A game with ID "${id}" is already registered.` };
  }
  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: 'Game name is required.' };
  }
  const entryUrl = input.entryUrl.trim();
  if (!isValidGameEntryUrl(entryUrl)) {
    return {
      ok: false,
      error: 'Entry URL must be a relative path (./game/) or an http/https URL.',
    };
  }
  const fps = input.fps === 60 ? 60 : 30;
  const bitrateKbps = Math.max(
    1800,
    Math.min(9000, Math.round(Number(input.bitrateKbps) || DEFAULT_PORTRAIT_PROFILE.bitrateKbps)),
  );

  const manifest: GameManifest = {
    id,
    name,
    shortDescription:
      input.shortDescription.trim() || 'Registered modular web game using the shared streaming engine.',
    category: input.category.trim() || 'Interactive Game',
    engineType: 'web-url',
    entryUrl,
    isBuiltIn: false,
    defaultBroadcastTitle: input.defaultBroadcastTitle?.trim() || `${name} Live`,
    profile: {
      ...DEFAULT_PORTRAIT_PROFILE,
      fps,
      bitrateKbps,
      minBitrateKbps: Math.max(1500, Math.round(bitrateKbps * 0.5)),
      maxBitrateKbps: Math.min(9500, Math.round(bitrateKbps * 1.35)),
    },
    commands: parseCommandsText(input.commandsText),
    supportsSilentAudioBridge: true,
    supportsHeadlessOutput: true,
  };

  return { ok: true, manifest };
}

export function loadCustomGames(): GameManifest[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_GAMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GameManifest =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.entryUrl === 'string' &&
        isValidGameEntryUrl(item.entryUrl) &&
        !BUILTIN_GAMES.some((b) => b.id === item.id),
    );
  } catch {
    return [];
  }
}

export function saveCustomGames(games: ReadonlyArray<GameManifest>): void {
  if (typeof window === 'undefined') return;
  try {
    const customOnly = games.filter((g) => !g.isBuiltIn);
    window.localStorage.setItem(CUSTOM_GAMES_STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // ignore storage errors
  }
}

export function getRegisteredGames(): GameManifest[] {
  return [...BUILTIN_GAMES, ...loadCustomGames()];
}

export function getGameById(id: string | null | undefined, list?: ReadonlyArray<GameManifest>): GameManifest | null {
  if (!id) return null;
  const games = list ?? getRegisteredGames();
  return games.find((g) => g.id === id) ?? null;
}

export function getDefaultGame(list?: ReadonlyArray<GameManifest>): GameManifest {
  const games = list ?? getRegisteredGames();
  return games[0] ?? SKY_OBBY_MANIFEST;
}

export interface AdaptiveProfileInput {
  preset: QualityPreset;
  baseProfile: GameStreamProfile;
  networkState?: 'connected' | 'congested' | 'offline' | 'unknown';
  thermalThrottled?: boolean;
}

export interface ResolvedStreamProfile {
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  audioSampleRate: 44100 | 48000;
  audioBitrateKbps: 128 | 192;
  reason: string;
}

/**
 * Automatically selects optimal 9:16 portrait resolution, FPS, and bitrate
 * for YouTube Live based on preset, network health, and device thermal status.
 */
export function selectOptimalStreamProfile(input: AdaptiveProfileInput): ResolvedStreamProfile {
  const { preset, baseProfile, networkState = 'unknown', thermalThrottled = false } = input;

  if (preset === '720p30') {
    return {
      width: 720,
      height: 1280,
      fps: 30,
      bitrateKbps: Math.min(baseProfile.bitrateKbps, 3000),
      audioSampleRate: baseProfile.audioSampleRate,
      audioBitrateKbps: baseProfile.audioBitrateKbps,
      reason: 'Fixed 720p30 portrait profile',
    };
  }

  if (preset === '1080p30') {
    const bitrate =
      networkState === 'congested' || thermalThrottled
        ? Math.max(baseProfile.minBitrateKbps, 3200)
        : baseProfile.bitrateKbps;
    return {
      width: 1080,
      height: 1920,
      fps: 30,
      bitrateKbps: bitrate,
      audioSampleRate: baseProfile.audioSampleRate,
      audioBitrateKbps: baseProfile.audioBitrateKbps,
      reason:
        networkState === 'congested' || thermalThrottled
          ? '1080p30 with reduced bitrate for stability'
          : 'Target 1080p30 portrait profile',
    };
  }

  // Auto mode adapts resolution & bitrate conservatively under stress
  if (networkState === 'congested' || thermalThrottled) {
    return {
      width: 720,
      height: 1280,
      fps: 30,
      bitrateKbps: Math.max(2200, Math.round(baseProfile.bitrateKbps * 0.6)),
      audioSampleRate: baseProfile.audioSampleRate,
      audioBitrateKbps: baseProfile.audioBitrateKbps,
      reason: thermalThrottled
        ? 'Stepped down to 720p30 to relieve device heat'
        : 'Stepped down to 720p30 for congested network',
    };
  }

  return {
    width: 1080,
    height: 1920,
    fps: 30,
    bitrateKbps: baseProfile.bitrateKbps,
    audioSampleRate: baseProfile.audioSampleRate,
    audioBitrateKbps: baseProfile.audioBitrateKbps,
    reason: 'Auto-selected 1080×1920 at 30 fps (no watermark)',
  };
}

export function formatDurationHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export const SLEEP_TIMER_PRESETS = [0, 15, 30, 60, 120] as const;
export const MAX_SLEEP_TIMER_MINUTES = 480;

export function normalizeSleepTimerMinutes(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.max(1, Math.min(MAX_SLEEP_TIMER_MINUTES, Math.round(minutes)));
}

export function computeSleepRemainingSeconds(
  targetDurationSeconds: number | null | undefined,
  uptimeSeconds: number,
): number | null {
  if (!targetDurationSeconds || !Number.isFinite(targetDurationSeconds) || targetDurationSeconds <= 0) {
    return null;
  }
  const elapsed = Number.isFinite(uptimeSeconds) ? Math.max(0, uptimeSeconds) : 0;
  return Math.max(0, Math.ceil(targetDurationSeconds - elapsed));
}

export function isSleepTimerExpired(
  targetDurationSeconds: number | null | undefined,
  uptimeSeconds: number,
): boolean {
  if (!targetDurationSeconds || !Number.isFinite(targetDurationSeconds) || targetDurationSeconds <= 0) {
    return false;
  }
  return uptimeSeconds >= targetDurationSeconds;
}

export function formatSleepTimerLabel(minutes: number): string {
  const safe = normalizeSleepTimerMinutes(minutes);
  if (safe === 0) return 'Off';
  const hrs = Math.floor(safe / 60);
  const remMins = safe % 60;
  if (hrs > 0 && remMins === 0) return `${hrs}h`;
  if (hrs > 0) return `${hrs}h ${remMins}m`;
  return `${safe}m`;
}

export function computeBackoffDelayMs(attempt: number): number {
  const clamped = Math.max(1, Math.min(6, Math.floor(attempt)));
  return Math.min(30000, 1000 * Math.pow(2, clamped));
}
