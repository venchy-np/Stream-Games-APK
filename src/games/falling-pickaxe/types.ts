// Falling Pickaxe game adapted from Vycdev (https://github.com/vycdev/falling-pickaxe)
export const CHUNK_WIDTH = 9;
export const CHUNK_HEIGHT = 16;
export const INTERNAL_WIDTH = 1080;
export const INTERNAL_HEIGHT = 1920;
export const BLOCK_SIZE = Math.floor(INTERNAL_WIDTH / CHUNK_WIDTH); // 120
export const TARGET_FPS = 60;
export const LEFT_WALL_X = BLOCK_SIZE; // 120
export const RIGHT_WALL_X = BLOCK_SIZE * (CHUNK_WIDTH - 1); // 960
export const TERMINAL_VELOCITY_Y = 1000;

export type BlockName =
  | 'bedrock'
  | 'grass_block'
  | 'dirt'
  | 'stone'
  | 'andesite'
  | 'diorite'
  | 'granite'
  | 'cobblestone'
  | 'mossy_cobblestone'
  | 'coal_ore'
  | 'iron_ore'
  | 'copper_ore'
  | 'gold_ore'
  | 'redstone_ore'
  | 'lapis_ore'
  | 'diamond_ore'
  | 'emerald_ore'
  | 'obsidian'
  | 'tnt'
  | 'mega_tnt';

export type OreItemKey =
  | 'coal'
  | 'iron_ingot'
  | 'copper_ingot'
  | 'gold_ingot'
  | 'redstone'
  | 'lapis_lazuli'
  | 'diamond'
  | 'emerald';

export type PickaxeTier =
  | 'wooden_pickaxe'
  | 'stone_pickaxe'
  | 'iron_pickaxe'
  | 'golden_pickaxe'
  | 'diamond_pickaxe'
  | 'netherite_pickaxe';

export type SpeedMode = 'Normal' | 'Fast' | 'Slow';

export type FallingPickaxeCommand =
  | { kind: 'tnt' }
  | { kind: 'megatnt' }
  | { kind: 'fast' }
  | { kind: 'slow' }
  | { kind: 'big' }
  | { kind: 'pickaxe'; tier: PickaxeTier };

export type OreCounts = Record<OreItemKey, number>;

export interface NoiseRange {
  block: BlockName;
  min: number;
  max: number;
}

export interface PickaxeHudStats {
  depthY: number;
  pickaxeTier: PickaxeTier;
  damage: number;
  isEnlarged: boolean;
  enlargeRemainingSec: number;
  speedMode: SpeedMode;
  speedRemainingSec: number;
  activeTnts: number;
  autoEvents: boolean;
  muted: boolean;
  volume: number;
  ores: OreCounts;
  blocksBroken: number;
  lastEventLabel: string | null;
}

export const ALL_ORE_KEYS: ReadonlyArray<OreItemKey> = [
  'coal',
  'iron_ingot',
  'copper_ingot',
  'gold_ingot',
  'redstone',
  'lapis_lazuli',
  'diamond',
  'emerald',
];

export const ALL_PICKAXE_TIERS: ReadonlyArray<PickaxeTier> = [
  'wooden_pickaxe',
  'stone_pickaxe',
  'iron_pickaxe',
  'golden_pickaxe',
  'diamond_pickaxe',
  'netherite_pickaxe',
];

export const PICKAXE_LABELS: Record<PickaxeTier, string> = {
  wooden_pickaxe: 'Wood',
  stone_pickaxe: 'Stone',
  iron_pickaxe: 'Iron',
  golden_pickaxe: 'Gold',
  diamond_pickaxe: 'Diamond',
  netherite_pickaxe: 'Netherite',
};
