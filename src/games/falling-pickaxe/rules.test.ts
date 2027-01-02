import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK_MAX_HP,
  BLOCK_WEIGHTS,
  addOreReward,
  clampPickaxeX,
  computeDestroyStage,
  computeExplosionDamage,
  createInitialOreCounts,
  generateNoiseRanges,
  getBlockForNoise,
  isSoftBlock,
  parseFallingPickaxeCommand,
  pickaxeDamageForTier,
  totalOresCollected,
  worldYToDepth,
} from './rules';
import { BLOCK_SIZE, LEFT_WALL_X, RIGHT_WALL_X } from './types';

test('noise ranges span [-1, 1] and select stone fallback cleanly', () => {
  const ranges = generateNoiseRanges(BLOCK_WEIGHTS);
  assert.ok(ranges.length >= 10);
  assert.equal(ranges[0].min, -1);
  assert.ok(Math.abs(ranges[ranges.length - 1].max - 1) < 1e-9);
  assert.equal(getBlockForNoise(-0.99, ranges), 'stone');
  assert.equal(getBlockForNoise(1.5, ranges), 'stone');
});

test('pickaxe tiers map to exact damage values from Falling Pickaxe', () => {
  assert.equal(pickaxeDamageForTier('wooden_pickaxe'), 2);
  assert.equal(pickaxeDamageForTier('stone_pickaxe'), 4);
  assert.equal(pickaxeDamageForTier('iron_pickaxe'), 6);
  assert.equal(pickaxeDamageForTier('golden_pickaxe'), 8);
  assert.equal(pickaxeDamageForTier('diamond_pickaxe'), 10);
  assert.equal(pickaxeDamageForTier('netherite_pickaxe'), 12);
});

test('block HP and destroy stages scale accurately from 0 to 9', () => {
  assert.equal(BLOCK_MAX_HP.obsidian, 100);
  assert.equal(BLOCK_MAX_HP.stone, 10);
  assert.equal(BLOCK_MAX_HP.grass_block, 1);
  assert.equal(computeDestroyStage(10, 10), -1);
  assert.equal(computeDestroyStage(9, 10), 0);
  assert.equal(computeDestroyStage(5, 10), 4);
  assert.equal(computeDestroyStage(0, 10), 9);
  assert.equal(isSoftBlock('grass_block'), true);
  assert.equal(isSoftBlock('dirt'), true);
  assert.equal(isSoftBlock('stone'), false);
});

test('explosion damage falls off linearly with radius and scales for MegaTNT', () => {
  const r = 3 * BLOCK_SIZE;
  assert.equal(computeExplosionDamage(0, r, 1), 100);
  assert.equal(computeExplosionDamage(r * 0.5, r, 1), 50);
  assert.equal(computeExplosionDamage(r, r, 1), 0);
  assert.equal(computeExplosionDamage(r + 10, r, 1), 0);
  assert.equal(computeExplosionDamage(0, r * 2, 2), 200);
});

test('ore rewards increment deterministically for all ore block types', () => {
  const ores = createInitialOreCounts();
  addOreReward(ores, 'coal_ore');
  addOreReward(ores, 'iron_ore');
  addOreReward(ores, 'copper_ore');
  addOreReward(ores, 'gold_ore');
  addOreReward(ores, 'diamond_ore');
  addOreReward(ores, 'emerald_ore');
  addOreReward(ores, 'redstone_ore', () => 0);
  addOreReward(ores, 'lapis_ore', () => 0.99);
  assert.equal(ores.coal, 1);
  assert.equal(ores.iron_ingot, 1);
  assert.equal(ores.copper_ingot, 1);
  assert.equal(ores.gold_ingot, 1);
  assert.equal(ores.diamond, 1);
  assert.equal(ores.emerald, 1);
  assert.equal(ores.redstone, 4);
  assert.equal(ores.lapis_lazuli, 8);
  assert.equal(totalOresCollected(ores), 18);
});

test('chat command parser supports plain and bang-prefixed commands', () => {
  assert.deepEqual(parseFallingPickaxeCommand('tnt'), { kind: 'tnt' });
  assert.deepEqual(parseFallingPickaxeCommand('!TNT please'), { kind: 'tnt' });
  assert.deepEqual(parseFallingPickaxeCommand('!megatnt'), { kind: 'megatnt' });
  assert.deepEqual(parseFallingPickaxeCommand('fast'), { kind: 'fast' });
  assert.deepEqual(parseFallingPickaxeCommand('!slow'), { kind: 'slow' });
  assert.deepEqual(parseFallingPickaxeCommand('big'), { kind: 'big' });
  assert.deepEqual(parseFallingPickaxeCommand('wood'), {
    kind: 'pickaxe',
    tier: 'wooden_pickaxe',
  });
  assert.deepEqual(parseFallingPickaxeCommand('!diamond'), {
    kind: 'pickaxe',
    tier: 'diamond_pickaxe',
  });
  assert.deepEqual(parseFallingPickaxeCommand('netherite'), {
    kind: 'pickaxe',
    tier: 'netherite_pickaxe',
  });
  assert.equal(parseFallingPickaxeCommand('hello chat'), null);
});

test('pickaxe X clamp and depth indicator stay bounded inside bedrock shaft', () => {
  assert.equal(clampPickaxeX(0, 48), LEFT_WALL_X + 48);
  assert.equal(clampPickaxeX(2000, 48), RIGHT_WALL_X - 48);
  assert.equal(clampPickaxeX(540, 48), 540);
  assert.equal(worldYToDepth(0), 0);
  assert.equal(worldYToDepth(BLOCK_SIZE * 5), -5);
});
