import {
  ALL_ORE_KEYS,
  BLOCK_SIZE,
  LEFT_WALL_X,
  RIGHT_WALL_X,
  type BlockName,
  type FallingPickaxeCommand,
  type NoiseRange,
  type OreCounts,
  type PickaxeTier,
} from './types';

export const BLOCK_MAX_HP: Record<BlockName, number> = {
  bedrock: 1_000_000_000,
  stone: 10,
  andesite: 10,
  diorite: 10,
  granite: 10,
  coal_ore: 15,
  iron_ore: 15,
  copper_ore: 15,
  gold_ore: 20,
  diamond_ore: 20,
  emerald_ore: 20,
  obsidian: 100,
  redstone_ore: 15,
  lapis_ore: 15,
  mossy_cobblestone: 12,
  cobblestone: 22,
  grass_block: 1,
  dirt: 1,
  tnt: 1,
  mega_tnt: 1,
};

export const BLOCK_WEIGHTS: Partial<Record<BlockName, number>> = {
  stone: 40,
  andesite: 30,
  diorite: 10,
  granite: 10,
  coal_ore: 10,
  iron_ore: 8,
  copper_ore: 8,
  gold_ore: 5,
  diamond_ore: 2,
  emerald_ore: 1,
  obsidian: 1,
  redstone_ore: 7,
  lapis_ore: 6,
  mossy_cobblestone: 4,
  cobblestone: 20,
};

export function pickaxeDamageForTier(tier: PickaxeTier): number {
  switch (tier) {
    case 'wooden_pickaxe':
      return 2;
    case 'stone_pickaxe':
      return 4;
    case 'iron_pickaxe':
      return 6;
    case 'golden_pickaxe':
      return 8;
    case 'diamond_pickaxe':
      return 10;
    case 'netherite_pickaxe':
      return 12;
  }
}

export function generateNoiseRanges(
  weights: Partial<Record<BlockName, number>> = BLOCK_WEIGHTS,
): NoiseRange[] {
  const entries = (Object.entries(weights) as Array<[BlockName, number]>).filter(
    ([, w]) => w > 0,
  );
  entries.sort((a, b) => b[1] - a[1]);
  const totalWeight = entries.reduce((sum, [, w]) => sum + w, 0);
  if (totalWeight <= 0) return [{ block: 'stone', min: -1, max: 1 }];

  let minNoise = -1.0;
  return entries.map(([block, weight]) => {
    const rangeSize = (weight / totalWeight) * 2.0;
    const maxNoise = minNoise + rangeSize;
    const entry: NoiseRange = { block, min: minNoise, max: maxNoise };
    minNoise = maxNoise;
    return entry;
  });
}

export const DEFAULT_NOISE_RANGES: NoiseRange[] = generateNoiseRanges(BLOCK_WEIGHTS);

export function getBlockForNoise(
  noiseValue: number,
  ranges: ReadonlyArray<NoiseRange> = DEFAULT_NOISE_RANGES,
): BlockName {
  for (const r of ranges) {
    if (noiseValue >= r.min && noiseValue < r.max) {
      return r.block;
    }
  }
  return 'stone';
}

export function computeDestroyStage(hp: number, maxHp: number): number {
  if (maxHp <= 0 || hp >= maxHp) return -1;
  if (hp <= 0) return 9;
  const stage = Math.floor((1 - hp / maxHp) * 9);
  return Math.max(0, Math.min(9, stage));
}

export function computeExplosionDamage(
  distance: number,
  explosionRadius: number,
  damageScale = 1,
): number {
  if (explosionRadius <= 0 || distance > explosionRadius) return 0;
  const factor = Math.max(0, 1 - distance / explosionRadius);
  return Math.floor(100 * damageScale * factor);
}

export function createInitialOreCounts(): OreCounts {
  return {
    coal: 0,
    iron_ingot: 0,
    copper_ingot: 0,
    gold_ingot: 0,
    redstone: 0,
    lapis_lazuli: 0,
    diamond: 0,
    emerald: 0,
  };
}

export function addOreReward(
  ores: OreCounts,
  blockName: BlockName,
  rng: () => number = Math.random,
): void {
  switch (blockName) {
    case 'coal_ore':
      ores.coal += 1;
      break;
    case 'iron_ore':
      ores.iron_ingot += 1;
      break;
    case 'copper_ore':
      ores.copper_ingot += 1;
      break;
    case 'gold_ore':
      ores.gold_ingot += 1;
      break;
    case 'diamond_ore':
      ores.diamond += 1;
      break;
    case 'emerald_ore':
      ores.emerald += 1;
      break;
    case 'redstone_ore':
      ores.redstone += 4 + Math.floor(rng() * 2); // 4..5
      break;
    case 'lapis_ore':
      ores.lapis_lazuli += 4 + Math.floor(rng() * 5); // 4..8
      break;
    default:
      break;
  }
}

export function totalOresCollected(ores: OreCounts): number {
  let sum = 0;
  for (const key of ALL_ORE_KEYS) {
    sum += ores[key];
  }
  return sum;
}

export function clampPickaxeX(x: number, halfExtent: number): number {
  const minX = LEFT_WALL_X + halfExtent;
  const maxX = RIGHT_WALL_X - halfExtent;
  if (minX >= maxX) return (LEFT_WALL_X + RIGHT_WALL_X) * 0.5;
  return Math.max(minX, Math.min(maxX, x));
}

export function worldYToDepth(worldY: number): number {
  const depth = -Math.floor(worldY / BLOCK_SIZE);
  return depth === 0 ? 0 : depth;
}

export function parseFallingPickaxeCommand(rawText: string): FallingPickaxeCommand | null {
  const cleaned = rawText.trim().toLowerCase().replace(/^!+/, '');
  if (!cleaned) return null;
  const token = cleaned.split(/\s+/)[0];
  switch (token) {
    case 'tnt':
      return { kind: 'tnt' };
    case 'megatnt':
    case 'mega_tnt':
    case 'mega':
      return { kind: 'megatnt' };
    case 'fast':
      return { kind: 'fast' };
    case 'slow':
      return { kind: 'slow' };
    case 'big':
      return { kind: 'big' };
    case 'wood':
    case 'wooden':
      return { kind: 'pickaxe', tier: 'wooden_pickaxe' };
    case 'stone':
      return { kind: 'pickaxe', tier: 'stone_pickaxe' };
    case 'iron':
      return { kind: 'pickaxe', tier: 'iron_pickaxe' };
    case 'gold':
    case 'golden':
      return { kind: 'pickaxe', tier: 'golden_pickaxe' };
    case 'diamond':
      return { kind: 'pickaxe', tier: 'diamond_pickaxe' };
    case 'netherite':
      return { kind: 'pickaxe', tier: 'netherite_pickaxe' };
    default:
      return null;
  }
}

export function isSoftBlock(name: BlockName): boolean {
  return name === 'grass_block' || name === 'dirt';
}

export function formatShortOwnerName(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 22);
}
