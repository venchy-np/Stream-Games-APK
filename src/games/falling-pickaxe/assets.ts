import {
  ALL_ORE_KEYS,
  ALL_PICKAXE_TIERS,
  type BlockName,
  type OreItemKey,
  type PickaxeTier,
} from './types';

const BASE = './assets/falling-pickaxe';

const ALL_BLOCKS: ReadonlyArray<BlockName> = [
  'bedrock',
  'grass_block',
  'dirt',
  'stone',
  'andesite',
  'diorite',
  'granite',
  'cobblestone',
  'mossy_cobblestone',
  'coal_ore',
  'iron_ore',
  'copper_ore',
  'gold_ore',
  'redstone_ore',
  'lapis_ore',
  'diamond_ore',
  'emerald_ore',
  'obsidian',
  'tnt',
  'mega_tnt',
];

export interface FallingPickaxeAssets {
  background: HTMLImageElement | null;
  blocks: Partial<Record<BlockName, HTMLImageElement>>;
  items: Partial<Record<OreItemKey, HTMLImageElement>>;
  pickaxes: Partial<Record<PickaxeTier, HTMLImageElement>>;
  destroyStages: Array<HTMLImageElement | null>;
  explosionFrames: Array<HTMLImageElement | null>;
  loadedCount: number;
  totalCount: number;
}

function loadImg(src: string, onDone: (img: HTMLImageElement | null) => void): void {
  if (typeof Image === 'undefined') {
    onDone(null);
    return;
  }
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => onDone(img);
  img.onerror = () => onDone(null);
  img.src = src;
}

export function loadFallingPickaxeAssets(onReady?: () => void): FallingPickaxeAssets {
  const assets: FallingPickaxeAssets = {
    background: null,
    blocks: {},
    items: {},
    pickaxes: {},
    destroyStages: new Array(10).fill(null),
    explosionFrames: new Array(16).fill(null),
    loadedCount: 0,
    totalCount: 1 + ALL_BLOCKS.length + ALL_ORE_KEYS.length + ALL_PICKAXE_TIERS.length + 10 + 16,
  };

  const bump = () => {
    assets.loadedCount += 1;
    if (assets.loadedCount >= assets.totalCount && onReady) {
      onReady();
    }
  };

  loadImg(`${BASE}/background.jpg`, (img) => {
    assets.background = img;
    bump();
  });

  for (const name of ALL_BLOCKS) {
    loadImg(`${BASE}/block/${name}.png`, (img) => {
      if (img) assets.blocks[name] = img;
      bump();
    });
  }

  for (const key of ALL_ORE_KEYS) {
    loadImg(`${BASE}/item/${key}.png`, (img) => {
      if (img) assets.items[key] = img;
      bump();
    });
  }

  for (const tier of ALL_PICKAXE_TIERS) {
    loadImg(`${BASE}/pickaxe/${tier}.png`, (img) => {
      if (img) assets.pickaxes[tier] = img;
      bump();
    });
  }

  for (let i = 0; i < 10; i++) {
    loadImg(`${BASE}/destroy_stage/destroy_stage_${i}.png`, (img) => {
      assets.destroyStages[i] = img;
      bump();
    });
  }

  for (let i = 0; i < 16; i++) {
    loadImg(`${BASE}/particle/explosion_${i}.png`, (img) => {
      assets.explosionFrames[i] = img;
      bump();
    });
  }

  return assets;
}
