import { FallingPickaxeAudio } from './audio';
import { loadFallingPickaxeAssets, type FallingPickaxeAssets } from './assets';
import {
  BLOCK_MAX_HP,
  DEFAULT_NOISE_RANGES,
  addOreReward,
  clampPickaxeX,
  computeDestroyStage,
  computeExplosionDamage,
  createInitialOreCounts,
  formatShortOwnerName,
  getBlockForNoise,
  isSoftBlock,
  parseFallingPickaxeCommand,
  pickaxeDamageForTier,
  worldYToDepth,
} from './rules';
import {
  ALL_ORE_KEYS,
  ALL_PICKAXE_TIERS,
  BLOCK_SIZE,
  CHUNK_HEIGHT,
  CHUNK_WIDTH,
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  LEFT_WALL_X,
  PICKAXE_LABELS,
  RIGHT_WALL_X,
  TERMINAL_VELOCITY_Y,
  type BlockName,
  type FallingPickaxeCommand,
  type OreCounts,
  type PickaxeHudStats,
  type PickaxeTier,
  type SpeedMode,
} from './types';

interface SimBlock {
  name: BlockName;
  x: number; // world center x
  y: number; // world center y
  hp: number;
  maxHp: number;
  destroyed: boolean;
  firstHitMs: number | null;
  lastHealMs: number;
  lastHitMs: number;
}

interface SimTnt {
  id: number;
  mega: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  spawnMs: number;
  fuseMs: number;
  ownerName: string | null;
  detonated: boolean;
}

interface ExplosionParticle {
  x: number;
  y: number;
  rotation: number;
  elapsedMs: number;
  frame: number;
  scale: number;
}

interface DebrisParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface FallingPickaxeEngineOptions {
  onStats?: (stats: PickaxeHudStats) => void;
}

const GRAVITY = 1480;
const HEAL_DELAY_MS = 5000;
const HEAL_INTERVAL_MS = 5000;
const ENLARGE_DURATION_MS = 5000;
const SPEED_DURATION_MS = 5000;

const BLOCK_DEBRIS_COLORS: Partial<Record<BlockName, string>> = {
  grass_block: '#5c8c3a',
  dirt: '#7c5336',
  stone: '#7d7d7d',
  andesite: '#848685',
  diorite: '#c4c4c4',
  granite: '#9a6b56',
  cobblestone: '#6c6c6c',
  mossy_cobblestone: '#5d6c53',
  coal_ore: '#3a3a3a',
  iron_ore: '#b59177',
  copper_ore: '#c4714c',
  gold_ore: '#e6c64c',
  redstone_ore: '#cc2929',
  lapis_ore: '#3458b8',
  diamond_ore: '#4cd9d9',
  emerald_ore: '#35c961',
  obsidian: '#2b1e3b',
};

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * High-energy 60Hz Canvas 2D port of Falling Pickaxe by Vycdev
 * (https://github.com/vycdev/falling-pickaxe).
 */
export class FallingPickaxeEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bufferCanvas: HTMLCanvasElement;
  private bufferCtx: CanvasRenderingContext2D;
  private audio: FallingPickaxeAudio;
  private assets: FallingPickaxeAssets;
  private onStats?: (stats: PickaxeHudStats) => void;

  private rafId: number | null = null;
  private disposed = false;
  private lastFrameMs = 0;
  private simTimeMs = 0;
  private accumulatorSec = 0;
  private lastStatsPushMs = 0;

  // World state
  private chunks = new Map<number, Array<Array<SimBlock | null>>>();
  private ores: OreCounts = createInitialOreCounts();
  private blocksBroken = 0;

  // Pickaxe rigid body state
  private px = INTERNAL_WIDTH * 0.5;
  private py = 460;
  private pvx = 180;
  private pvy = 0;
  private pAngle = 0;
  private pOmega = 1.6;
  private pickaxeTier: PickaxeTier = 'iron_pickaxe';
  private damage = pickaxeDamageForTier('iron_pickaxe');
  private isEnlarged = false;
  private enlargeEndMs = 0;

  // Speed modifier state
  private speedMode: SpeedMode = 'Normal';
  private speedEndMs = 0;

  // Camera state
  private camX = 0;
  private camY = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;

  // Entities
  private tnts: SimTnt[] = [];
  private nextTntId = 1;
  private explosions: ExplosionParticle[] = [];
  private debris: DebrisParticle[] = [];

  // Autonomous stream event timers (matching default.config.json)
  private autoEvents = true;
  private nextAutoTntMs = 8000;
  private nextAutoSpeedMs = 15000;
  private nextAutoBigMs = 20000;
  private nextAutoPickaxeMs = 18000;
  private lastEventLabel: string | null = null;
  private lastEventClearMs = 0;

  constructor(canvas: HTMLCanvasElement, options: FallingPickaxeEngineOptions = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;

    // Render onto crisp 1080×1920 logical buffer matching Falling Pickaxe internals
    this.bufferCanvas = document.createElement('canvas');
    this.bufferCanvas.width = INTERNAL_WIDTH;
    this.bufferCanvas.height = INTERNAL_HEIGHT;
    const bCtx = this.bufferCanvas.getContext('2d');
    if (!bCtx) throw new Error('Offscreen Canvas 2D context unavailable');
    this.bufferCtx = bCtx;
    this.bufferCtx.imageSmoothingEnabled = false;

    this.onStats = options.onStats;
    this.audio = new FallingPickaxeAudio();
    this.assets = loadFallingPickaxeAssets();

    this.resetWorld();
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    this.lastFrameMs = performance.now();
    this.pushStats(true);
    this.rafId = requestAnimationFrame(this.loop);
  }

  private handleResize = (): void => {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  };

  setSilentCaptureMode(enabled: boolean): void {
    this.audio.setSilentCaptureMode(enabled);
  }

  unlockAudio(): void {
    this.audio.unlock();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    this.pushStats(true);
  }

  toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.getMuted());
    this.pushStats(true);
  }

  setVolume(volume: number): void {
    this.audio.unlock();
    this.audio.setVolume(volume);
    if (volume > 0 && this.audio.getMuted()) {
      this.audio.setMuted(false);
    }
    this.pushStats(true);
  }

  setAutoEvents(enabled: boolean): void {
    this.autoEvents = enabled;
    if (enabled) {
      this.scheduleInitialAutoTimers();
    }
    this.pushStats(true);
  }

  private scheduleInitialAutoTimers(): void {
    this.nextAutoTntMs = this.simTimeMs + randomRange(6000, 14000);
    this.nextAutoSpeedMs = this.simTimeMs + randomRange(10000, 22000);
    this.nextAutoBigMs = this.simTimeMs + randomRange(12000, 26000);
    this.nextAutoPickaxeMs = this.simTimeMs + randomRange(10000, 22000);
  }

  resetWorld(): void {
    this.chunks.clear();
    this.ores = createInitialOreCounts();
    this.blocksBroken = 0;
    this.tnts = [];
    this.explosions = [];
    this.debris = [];

    this.px = INTERNAL_WIDTH * 0.5;
    this.py = 460;
    this.pvx = (Math.random() > 0.5 ? 1 : -1) * randomRange(160, 260);
    this.pvy = 0;
    this.pAngle = 0;
    this.pOmega = (Math.random() > 0.5 ? 1 : -1) * randomRange(1.8, 3.0);
    this.pickaxeTier = 'iron_pickaxe';
    this.damage = pickaxeDamageForTier('iron_pickaxe');
    this.isEnlarged = false;
    this.enlargeEndMs = 0;
    this.speedMode = 'Normal';
    this.speedEndMs = 0;
    this.camX = 0;
    this.camY = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.lastEventLabel = null;
    this.lastEventClearMs = 0;

    // Pre-generate first 2 chunks so first frame is immediately rich
    this.ensureChunk(0);
    this.ensureChunk(1);
    this.scheduleInitialAutoTimers();
    this.pushStats(true);
  }

  private setBanner(label: string): void {
    this.lastEventLabel = label;
    this.lastEventClearMs = this.simTimeMs + 3200;
  }

  applyChatCommand(rawText: string, ownerName?: string): boolean {
    const cmd = parseFallingPickaxeCommand(rawText);
    if (!cmd) return false;
    this.executeCommand(cmd, ownerName);
    return true;
  }

  executeCommand(cmd: FallingPickaxeCommand, ownerName?: string): void {
    const cleanOwner = formatShortOwnerName(ownerName);
    switch (cmd.kind) {
      case 'tnt':
        this.spawnTnt(cleanOwner ?? undefined);
        break;
      case 'megatnt':
        this.spawnMegaTnt(cleanOwner ?? 'New Subscriber');
        break;
      case 'fast':
        this.setSpeedMode('Fast', cleanOwner ?? undefined);
        break;
      case 'slow':
        this.setSpeedMode('Slow', cleanOwner ?? undefined);
        break;
      case 'big':
        this.triggerEnlarge(cleanOwner ?? undefined);
        break;
      case 'pickaxe':
        this.setPickaxeTier(cmd.tier, cleanOwner ?? undefined);
        break;
    }
  }

  spawnTnt(ownerName?: string): void {
    this.audio.unlock();
    this.audio.playTntFuse();
    const x = clampPickaxeX(this.px + randomRange(-36, 36), BLOCK_SIZE * 0.55);
    this.tnts.push({
      id: this.nextTntId++,
      mega: false,
      x,
      y: this.py - 110,
      vx: randomRange(-75, 75),
      vy: -80,
      angle: randomRange(-0.2, 0.2),
      omega: randomRange(-1.4, 1.4),
      spawnMs: this.simTimeMs,
      fuseMs: 4000,
      ownerName: formatShortOwnerName(ownerName),
      detonated: false,
    });
    this.setBanner(ownerName ? `TNT · ${ownerName}` : 'TNT Dropped');
    this.nextAutoTntMs = this.simTimeMs + randomRange(8000, 22000);
    this.pushStats(true);
  }

  spawnMegaTnt(ownerName?: string): void {
    this.audio.unlock();
    this.audio.playTntFuse();
    const x = clampPickaxeX(this.px, BLOCK_SIZE * 1.05);
    this.tnts.push({
      id: this.nextTntId++,
      mega: true,
      x,
      y: this.py - 140,
      vx: randomRange(-30, 30),
      vy: -60,
      angle: 0,
      omega: randomRange(-0.6, 0.6),
      spawnMs: this.simTimeMs,
      fuseMs: 4000,
      ownerName: formatShortOwnerName(ownerName) ?? 'Mega TNT',
      detonated: false,
    });
    this.setBanner(ownerName ? `MEGA TNT · ${ownerName}` : 'MEGA TNT Dropped');
    this.pushStats(true);
  }

  setPickaxeTier(tier: PickaxeTier, ownerName?: string): void {
    this.pickaxeTier = tier;
    this.damage = pickaxeDamageForTier(tier);
    const label = PICKAXE_LABELS[tier];
    this.setBanner(ownerName ? `${label} Pickaxe · ${ownerName}` : `${label} Pickaxe`);
    this.nextAutoPickaxeMs = this.simTimeMs + randomRange(10000, 26000);
    this.pushStats(true);
  }

  cyclePickaxeTier(): void {
    const idx = ALL_PICKAXE_TIERS.indexOf(this.pickaxeTier);
    const next = ALL_PICKAXE_TIERS[(idx + 1) % ALL_PICKAXE_TIERS.length];
    this.setPickaxeTier(next);
  }

  triggerEnlarge(ownerName?: string): void {
    if (this.isEnlarged) {
      this.enlargeEndMs += ENLARGE_DURATION_MS;
    } else {
      this.isEnlarged = true;
      this.enlargeEndMs = this.simTimeMs + ENLARGE_DURATION_MS;
    }
    this.setBanner(ownerName ? `BIG Pickaxe · ${ownerName}` : 'BIG Pickaxe (3×)');
    this.nextAutoBigMs = this.simTimeMs + randomRange(12000, 28000);
    this.pushStats(true);
  }

  setSpeedMode(mode: SpeedMode, ownerName?: string): void {
    this.speedMode = mode;
    if (mode === 'Normal') {
      this.speedEndMs = 0;
      this.setBanner('Speed: Normal');
    } else {
      this.speedEndMs = this.simTimeMs + SPEED_DURATION_MS;
      this.setBanner(ownerName ? `${mode} Speed · ${ownerName}` : `Speed: ${mode}`);
      this.nextAutoSpeedMs = this.simTimeMs + randomRange(10000, 24000);
    }
    this.pushStats(true);
  }

  private ensureChunk(chunkY: number): Array<Array<SimBlock | null>> {
    const existing = this.chunks.get(chunkY);
    if (existing) return existing;

    const rows: Array<Array<SimBlock | null>> = [];
    for (let y = 0; y < CHUNK_HEIGHT; y++) {
      const row: Array<SimBlock | null> = [];
      for (let x = 0; x < CHUNK_WIDTH; x++) {
        const worldX = x * BLOCK_SIZE + BLOCK_SIZE * 0.5;
        const worldY = (chunkY * CHUNK_HEIGHT + y) * BLOCK_SIZE + BLOCK_SIZE * 0.5;

        let name: BlockName | null = null;
        if (chunkY <= 0) {
          if (x === 0 || x === CHUNK_WIDTH - 1 || y === 0) {
            name = 'bedrock';
          } else if (y === CHUNK_HEIGHT - 2) {
            name = 'grass_block';
          } else if (y === CHUNK_HEIGHT - 1) {
            name = 'dirt';
          }
        } else {
          if (x === 0 || x === CHUNK_WIDTH - 1) {
            name = 'bedrock';
          } else {
            name = getBlockForNoise(Math.random() * 2 - 1, DEFAULT_NOISE_RANGES);
          }
        }

        if (name) {
          const maxHp = BLOCK_MAX_HP[name];
          row.push({
            name,
            x: worldX,
            y: worldY,
            hp: maxHp,
            maxHp,
            destroyed: false,
            firstHitMs: null,
            lastHealMs: 0,
            lastHitMs: -1000,
          });
        } else {
          row.push(null);
        }
      }
      rows.push(row);
    }

    this.chunks.set(chunkY, rows);
    return rows;
  }

  private getBlockAtCell(gx: number, gy: number): SimBlock | null {
    if (gx < 0 || gx >= CHUNK_WIDTH || gy < 0) return null;
    const chunkY = Math.floor(gy / CHUNK_HEIGHT);
    const localY = gy - chunkY * CHUNK_HEIGHT;
    const chunk = this.chunks.get(chunkY);
    if (!chunk) return null;
    const row = chunk[localY];
    if (!row) return null;
    const b = row[gx];
    return b && !b.destroyed ? b : null;
  }

  private cleanOldChunks(minVisibleChunkY: number): void {
    const pruneBefore = minVisibleChunkY - 2;
    for (const chunkY of this.chunks.keys()) {
      if (chunkY < pruneBefore) {
        this.chunks.delete(chunkY);
      }
    }
  }

  private addCameraShake(frames: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, frames);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  private spawnBlockDebris(block: SimBlock, count = 6): void {
    const color = BLOCK_DEBRIS_COLORS[block.name] ?? '#808080';
    for (let i = 0; i < count; i++) {
      if (this.debris.length > 220) break;
      this.debris.push({
        x: block.x + randomRange(-BLOCK_SIZE * 0.35, BLOCK_SIZE * 0.35),
        y: block.y + randomRange(-BLOCK_SIZE * 0.35, BLOCK_SIZE * 0.35),
        vx: randomRange(-240, 240),
        vy: randomRange(-360, -80),
        size: randomRange(10, 22),
        color,
        life: 0,
        maxLife: randomRange(0.35, 0.7),
      });
    }
  }

  private damageBlock(block: SimBlock, amount: number, fromExplosion = false): void {
    if (block.destroyed || block.name === 'bedrock') return;
    if (block.firstHitMs === null) {
      block.firstHitMs = this.simTimeMs;
      block.lastHealMs = this.simTimeMs;
    }
    block.hp -= amount;
    if (!fromExplosion) {
      block.lastHitMs = this.simTimeMs;
      this.audio.playBlockHit(isSoftBlock(block.name));
    }

    if (block.hp <= 0) {
      block.destroyed = true;
      this.blocksBroken += 1;
      addOreReward(this.ores, block.name);
      this.spawnBlockDebris(block, fromExplosion ? 5 : 8);
    }
  }

  private detonateTnt(tnt: SimTnt): void {
    tnt.detonated = true;
    const scale = tnt.mega ? 2 : 1;
    const radius = 3 * BLOCK_SIZE * scale;
    const radiusSq = radius * radius;
    const particleCount = tnt.mega ? 40 : 20;

    const minChunkY = Math.max(0, Math.floor((tnt.y - radius) / (CHUNK_HEIGHT * BLOCK_SIZE)));
    const maxChunkY = Math.floor((tnt.y + radius) / (CHUNK_HEIGHT * BLOCK_SIZE));

    for (let cy = minChunkY; cy <= maxChunkY; cy++) {
      const chunk = this.ensureChunk(cy);
      for (let ry = 0; ry < CHUNK_HEIGHT; ry++) {
        for (let rx = 0; rx < CHUNK_WIDTH; rx++) {
          const b = chunk[ry][rx];
          if (!b || b.destroyed || b.name === 'bedrock') continue;
          const dx = b.x - tnt.x;
          const dy = b.y - tnt.y;
          const distSq = dx * dx + dy * dy;
          if (distSq <= radiusSq) {
            const dist = Math.sqrt(distSq);
            const dmg = computeExplosionDamage(dist, radius, scale);
            if (dmg > 0) {
              this.damageBlock(b, dmg, true);
            }
          }
        }
      }
    }

    // Spawn explosion sprite burst
    for (let i = 0; i < particleCount; i++) {
      const spread = tnt.mega ? 260 : 185;
      this.explosions.push({
        x: tnt.x + randomRange(-spread, spread),
        y: tnt.y + randomRange(-spread, spread),
        rotation: randomRange(0, Math.PI * 2),
        elapsedMs: -i * 6,
        frame: 0,
        scale: tnt.mega ? randomRange(1.1, 1.7) : randomRange(0.85, 1.25),
      });
    }

    // Knock the pickaxe dynamically from the blast!
    const pdx = this.px - tnt.x;
    const pdy = this.py - tnt.y;
    const pDist = Math.hypot(pdx, pdy) || 1;
    if (pDist < radius * 1.45) {
      const push = (1 - pDist / (radius * 1.45)) * (tnt.mega ? 720 : 480);
      this.pvx += (pdx / pDist) * push;
      this.pvy += (pdy / pDist) * push - 220;
      this.pOmega += randomRange(-6, 6);
    }

    this.audio.playExplosion(tnt.mega);
    this.addCameraShake(tnt.mega ? 22 : 12, tnt.mega ? 34 : 16);
    this.pushStats(true);
  }

  private getPickaxeRadius(): number {
    return this.isEnlarged ? BLOCK_SIZE * 1.15 : BLOCK_SIZE * 0.42;
  }

  private stepSimulation(dtSec: number): void {
    const dtMs = dtSec * 1000;
    this.simTimeMs += dtMs;

    // Clear status banner
    if (this.lastEventLabel && this.simTimeMs >= this.lastEventClearMs) {
      this.lastEventLabel = null;
    }

    // Timers for enlarge & speed modifiers
    if (this.isEnlarged && this.simTimeMs >= this.enlargeEndMs) {
      this.isEnlarged = false;
      this.enlargeEndMs = 0;
    }
    if (this.speedMode !== 'Normal' && this.simTimeMs >= this.speedEndMs) {
      this.speedMode = 'Normal';
      this.speedEndMs = 0;
    }

    // Autonomous events matching default.config.json
    if (this.autoEvents) {
      if (this.simTimeMs >= this.nextAutoTntMs && this.tnts.length < 3) {
        this.spawnTnt();
      }
      if (this.simTimeMs >= this.nextAutoSpeedMs) {
        this.setSpeedMode(Math.random() > 0.5 ? 'Fast' : 'Slow');
      }
      if (this.simTimeMs >= this.nextAutoBigMs && !this.isEnlarged) {
        this.triggerEnlarge();
      }
      if (this.simTimeMs >= this.nextAutoPickaxeMs) {
        const tier = ALL_PICKAXE_TIERS[Math.floor(Math.random() * ALL_PICKAXE_TIERS.length)];
        this.setPickaxeTier(tier);
      }
    }

    // Time multiplier for Fast / Slow modes
    const timeMult =
      this.speedMode === 'Fast' ? 1.85 : this.speedMode === 'Slow' ? 0.48 : 1.0;
    const stepDt = dtSec * timeMult;

    // Ensure visible chunks exist ahead of the pickaxe
    const camChunkY = Math.max(0, Math.floor(this.camY / (CHUNK_HEIGHT * BLOCK_SIZE)));
    const endChunkY = Math.floor((this.camY + INTERNAL_HEIGHT) / (CHUNK_HEIGHT * BLOCK_SIZE)) + 2;
    for (let cy = camChunkY; cy <= endChunkY; cy++) {
      this.ensureChunk(cy);
    }

    // Pickaxe motion integration
    this.pvy = Math.min(TERMINAL_VELOCITY_Y, this.pvy + GRAVITY * stepDt);
    this.pvx = Math.max(-720, Math.min(720, this.pvx * (1 - 0.12 * stepDt)));
    this.px += this.pvx * stepDt;
    this.py += this.pvy * stepDt;
    this.pAngle += this.pOmega * stepDt;
    this.pOmega = Math.max(-11, Math.min(11, this.pOmega * (1 - 0.08 * stepDt)));

    // Keep pickaxe inside bedrock shaft walls
    const pr = this.getPickaxeRadius();
    if (this.px - pr < LEFT_WALL_X) {
      this.px = LEFT_WALL_X + pr;
      this.pvx = Math.abs(this.pvx) * 0.72 + 40;
      this.pOmega += randomRange(0.8, 1.8);
    } else if (this.px + pr > RIGHT_WALL_X) {
      this.px = RIGHT_WALL_X - pr;
      this.pvx = -Math.abs(this.pvx) * 0.72 - 40;
      this.pOmega -= randomRange(0.8, 1.8);
    }

    // Keep pickaxe below ceiling bedrock
    if (this.py - pr < BLOCK_SIZE) {
      this.py = BLOCK_SIZE + pr;
      this.pvy = Math.abs(this.pvy) * 0.55;
    }

    // Pickaxe vs block collisions
    const minGx = Math.max(1, Math.floor((this.px - pr) / BLOCK_SIZE));
    const maxGx = Math.min(CHUNK_WIDTH - 2, Math.floor((this.px + pr) / BLOCK_SIZE));
    const minGy = Math.max(1, Math.floor((this.py - pr) / BLOCK_SIZE));
    const maxGy = Math.floor((this.py + pr) / BLOCK_SIZE);

    let collided = false;
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const block = this.getBlockAtCell(gx, gy);
        if (!block) continue;

        const half = BLOCK_SIZE * 0.5;
        const closestX = Math.max(block.x - half, Math.min(this.px, block.x + half));
        const closestY = Math.max(block.y - half, Math.min(this.py, block.y + half));
        const dx = this.px - closestX;
        const dy = this.py - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < pr * pr) {
          collided = true;
          const dist = Math.sqrt(distSq);
          let nx = 0;
          let ny = -1;
          let overlap = pr - dist;

          if (dist > 0.001) {
            nx = dx / dist;
            ny = dy / dist;
          } else {
            const penX = half - Math.abs(this.px - block.x);
            const penY = half - Math.abs(this.py - block.y);
            if (penX < penY) {
              nx = this.px < block.x ? -1 : 1;
              ny = 0;
              overlap = penX + pr;
            } else {
              nx = 0;
              ny = this.py < block.y ? -1 : 1;
              overlap = penY + pr;
            }
          }

          this.px += nx * overlap;
          this.py += ny * overlap;

          const vn = this.pvx * nx + this.pvy * ny;
          if (vn < 0) {
            const restitution = 0.66;
            this.pvx -= (1 + restitution) * vn * nx;
            this.pvy -= (1 + restitution) * vn * ny;
            // Subtle lively scatter so pickaxe keeps digging across the shaft
            if (ny < -0.5) {
              this.pvx += randomRange(-115, 115);
              this.pvy = Math.min(this.pvy, -randomRange(210, 340));
            }
            this.pOmega += (nx * 1.4 - ny * 0.8) * (Math.random() > 0.5 ? 1 : -1) * randomRange(1.2, 2.8);
          }

          // Deal pickaxe damage (throttled per-block slightly for crisp chunking)
          if (this.simTimeMs - block.lastHitMs >= 75) {
            const hitDmg = this.isEnlarged ? this.damage * 1.4 : this.damage;
            this.damageBlock(block, hitDmg, false);
            this.pAngle += Math.random() > 0.5 ? 0.03 : -0.03;
          }
        }
      }
    }

    // Re-clamp X after block pushes
    this.px = clampPickaxeX(this.px, pr);

    // Prevent rare stall on completely flat ground
    if (collided && Math.hypot(this.pvx, this.pvy) < 95) {
      this.pvx += (Math.random() > 0.5 ? 1 : -1) * 180;
      this.pvy = -310;
    }

    // Update TNT entities
    for (let i = this.tnts.length - 1; i >= 0; i--) {
      const tnt = this.tnts[i];
      if (tnt.detonated) {
        this.tnts.splice(i, 1);
        continue;
      }

      tnt.vy = Math.min(TERMINAL_VELOCITY_Y, tnt.vy + GRAVITY * stepDt);
      tnt.x += tnt.vx * stepDt;
      tnt.y += tnt.vy * stepDt;
      tnt.angle += tnt.omega * stepDt;

      const tr = (tnt.mega ? 2 : 1) * BLOCK_SIZE * 0.48;
      if (tnt.x - tr < LEFT_WALL_X) {
        tnt.x = LEFT_WALL_X + tr;
        tnt.vx = Math.abs(tnt.vx) * 0.6;
      } else if (tnt.x + tr > RIGHT_WALL_X) {
        tnt.x = RIGHT_WALL_X - tr;
        tnt.vx = -Math.abs(tnt.vx) * 0.6;
      }

      // Simple block bounce for TNT
      const tGxMin = Math.max(1, Math.floor((tnt.x - tr) / BLOCK_SIZE));
      const tGxMax = Math.min(CHUNK_WIDTH - 2, Math.floor((tnt.x + tr) / BLOCK_SIZE));
      const tGyMin = Math.max(1, Math.floor((tnt.y - tr) / BLOCK_SIZE));
      const tGyMax = Math.floor((tnt.y + tr) / BLOCK_SIZE);
      for (let gy = tGyMin; gy <= tGyMax; gy++) {
        for (let gx = tGxMin; gx <= tGxMax; gx++) {
          const block = this.getBlockAtCell(gx, gy);
          if (!block) continue;
          const half = BLOCK_SIZE * 0.5;
          const cx = Math.max(block.x - half, Math.min(tnt.x, block.x + half));
          const cy = Math.max(block.y - half, Math.min(tnt.y, block.y + half));
          const dx = tnt.x - cx;
          const dy = tnt.y - cy;
          const dSq = dx * dx + dy * dy;
          if (dSq < tr * tr) {
            const d = Math.sqrt(dSq) || 0.001;
            const nx = dx / d;
            const ny = dy / d;
            tnt.x += nx * (tr - d);
            tnt.y += ny * (tr - d);
            const vn = tnt.vx * nx + tnt.vy * ny;
            if (vn < 0) {
              tnt.vx -= 1.3 * vn * nx;
              tnt.vy -= 1.3 * vn * ny;
              tnt.vx *= 0.85;
              tnt.omega += randomRange(-0.5, 0.5);
            }
          }
        }
      }

      if (this.simTimeMs - tnt.spawnMs >= tnt.fuseMs) {
        this.detonateTnt(tnt);
        this.tnts.splice(i, 1);
      }
    }

    // Update block healing (5s after first hit, heal 20% every 5s)
    for (let cy = camChunkY; cy <= endChunkY; cy++) {
      const chunk = this.chunks.get(cy);
      if (!chunk) continue;
      for (let ry = 0; ry < CHUNK_HEIGHT; ry++) {
        for (let rx = 0; rx < CHUNK_WIDTH; rx++) {
          const b = chunk[ry][rx];
          if (!b || b.destroyed || b.hp >= b.maxHp || b.firstHitMs === null) continue;
          if (
            this.simTimeMs - b.firstHitMs >= HEAL_DELAY_MS &&
            this.simTimeMs - b.lastHealMs >= HEAL_INTERVAL_MS
          ) {
            b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.2);
            b.lastHealMs = this.simTimeMs;
          }
        }
      }
    }

    // Explosion sprite animation
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.elapsedMs += dtMs;
      if (ex.elapsedMs >= 0) {
        ex.frame = Math.floor(ex.elapsedMs / 34);
        if (ex.frame >= 16) {
          this.explosions.splice(i, 1);
        }
      }
    }

    // Block debris particles
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const p = this.debris[i];
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        this.debris.splice(i, 1);
        continue;
      }
      p.vy += 1200 * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }

    // Smooth vertical camera tracking with damped screen shake
    const desiredCamY = Math.max(0, this.py - INTERNAL_HEIGHT * 0.44);
    this.camY += (desiredCamY - this.camY) * 0.1;

    if (this.shakeTimer > 0) {
      const damping = this.shakeTimer / (this.shakeTimer + 1);
      this.camY += randomRange(-this.shakeIntensity, this.shakeIntensity) * damping;
      this.camX = randomRange(-this.shakeIntensity, this.shakeIntensity) * damping * 0.5;
      this.shakeTimer -= 1;
    } else {
      this.camX += (0 - this.camX) * 0.14;
    }

    this.cleanOldChunks(Math.max(0, Math.floor(this.camY / (CHUNK_HEIGHT * BLOCK_SIZE))));
  }

  private render(): void {
    const bctx = this.bufferCtx;
    bctx.imageSmoothingEnabled = false;

    // 1. Background image (or deep slate sky fallback)
    if (this.assets.background) {
      bctx.drawImage(this.assets.background, 0, 0, INTERNAL_WIDTH, INTERNAL_HEIGHT);
    } else {
      bctx.fillStyle = '#18202c';
      bctx.fillRect(0, 0, INTERNAL_WIDTH, INTERNAL_HEIGHT);
    }

    const ox = Math.round(this.camX);
    const oy = Math.round(this.camY);

    // 2. Visible blocks + crack overlays
    const startChunkY = Math.max(0, Math.floor(oy / (CHUNK_HEIGHT * BLOCK_SIZE)));
    const endChunkY = Math.floor((oy + INTERNAL_HEIGHT) / (CHUNK_HEIGHT * BLOCK_SIZE)) + 1;

    for (let cy = startChunkY; cy <= endChunkY; cy++) {
      const chunk = this.chunks.get(cy);
      if (!chunk) continue;
      for (let ry = 0; ry < CHUNK_HEIGHT; ry++) {
        for (let rx = 0; rx < CHUNK_WIDTH; rx++) {
          const b = chunk[ry][rx];
          if (!b || b.destroyed) continue;
          const drawX = Math.round(b.x - BLOCK_SIZE * 0.5 - ox);
          const drawY = Math.round(b.y - BLOCK_SIZE * 0.5 - oy);
          if (drawY > INTERNAL_HEIGHT || drawY + BLOCK_SIZE < 0) continue;

          const tex = this.assets.blocks[b.name];
          if (tex) {
            bctx.drawImage(tex, drawX, drawY, BLOCK_SIZE, BLOCK_SIZE);
          } else {
            bctx.fillStyle = BLOCK_DEBRIS_COLORS[b.name] ?? '#666';
            bctx.fillRect(drawX, drawY, BLOCK_SIZE, BLOCK_SIZE);
          }

          if (b.hp < b.maxHp) {
            const stage = computeDestroyStage(b.hp, b.maxHp);
            const crack = stage >= 0 ? this.assets.destroyStages[stage] : null;
            if (crack) {
              bctx.drawImage(crack, drawX, drawY, BLOCK_SIZE, BLOCK_SIZE);
            }
          }
        }
      }
    }

    // 3. Block chip debris
    for (const p of this.debris) {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      bctx.globalAlpha = alpha;
      bctx.fillStyle = p.color;
      bctx.fillRect(p.x - ox - p.size * 0.5, p.y - oy - p.size * 0.5, p.size, p.size);
    }
    bctx.globalAlpha = 1;

    // 4. Falling pickaxe
    const pickSize = this.isEnlarged ? BLOCK_SIZE * 3 : BLOCK_SIZE;
    const pickTex = this.assets.pickaxes[this.pickaxeTier];
    bctx.save();
    bctx.translate(this.px - ox, this.py - oy);
    bctx.rotate(this.pAngle);
    if (pickTex) {
      bctx.drawImage(pickTex, -pickSize * 0.5, -pickSize * 0.5, pickSize, pickSize);
    } else {
      bctx.fillStyle = '#d4d4d8';
      bctx.fillRect(-pickSize * 0.4, -pickSize * 0.4, pickSize * 0.8, pickSize * 0.8);
    }
    bctx.restore();

    // 5. TNT & MegaTNT with blinking white pulse and owner name
    const blinkPhase = (Math.sin(((this.simTimeMs % 500) / 500) * Math.PI * 2) + 1) * 0.5;
    const blinkAlpha = blinkPhase * 0.72;
    for (const tnt of this.tnts) {
      const size = tnt.mega ? BLOCK_SIZE * 2 : BLOCK_SIZE;
      const tex = this.assets.blocks[tnt.mega ? 'mega_tnt' : 'tnt'];
      const sx = tnt.x - ox;
      const sy = tnt.y - oy;

      bctx.save();
      bctx.translate(sx, sy);
      bctx.rotate(tnt.angle);
      if (tex) {
        bctx.drawImage(tex, -size * 0.5, -size * 0.5, size, size);
      } else {
        bctx.fillStyle = '#dc2626';
        bctx.fillRect(-size * 0.5, -size * 0.5, size, size);
      }
      bctx.fillStyle = `rgba(255,255,255,${blinkAlpha.toFixed(3)})`;
      bctx.fillRect(-size * 0.5, -size * 0.5, size, size);
      bctx.restore();

      if (tnt.ownerName) {
        bctx.font = 'bold 42px "Inter", system-ui, sans-serif';
        bctx.textAlign = 'center';
        bctx.textBaseline = 'middle';
        bctx.lineWidth = 6;
        bctx.strokeStyle = 'rgba(0,0,0,0.92)';
        bctx.fillStyle = '#ffffff';
        const labelY = sy - size * 0.5 - 32;
        bctx.strokeText(tnt.ownerName, sx, labelY);
        bctx.fillText(tnt.ownerName, sx, labelY);
      }
    }

    // 6. Explosion particles
    for (const ex of this.explosions) {
      if (ex.elapsedMs < 0) continue;
      const frame = this.assets.explosionFrames[ex.frame];
      if (!frame) continue;
      const size = 180 * ex.scale;
      bctx.save();
      bctx.translate(ex.x - ox, ex.y - oy);
      bctx.rotate(ex.rotation);
      bctx.drawImage(frame, -size * 0.5, -size * 0.5, size, size);
      bctx.restore();
    }

    // 7. Authentic top-left HUD matching Falling Pickaxe hud.py
    this.renderHud(bctx);

    // 8. Blit logical 1080×1920 buffer to display canvas (preserving crisp aspect)
    const dctx = this.ctx;
    const dw = this.canvas.width;
    const dh = this.canvas.height;
    dctx.imageSmoothingEnabled = false;
    dctx.clearRect(0, 0, dw, dh);
    dctx.drawImage(this.bufferCanvas, 0, 0, dw, dh);
  }

  private renderHud(ctx: CanvasRenderingContext2D): void {
    const startX = 32;
    let y = 32;
    const iconSize = 62;
    const spacing = 14;

    ctx.font = 'bold 52px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#ffffff';

    for (const ore of ALL_ORE_KEYS) {
      const icon = this.assets.items[ore];
      if (icon) {
        ctx.drawImage(icon, startX, y, iconSize, iconSize);
      }
      const val = String(this.ores[ore]);
      const tx = startX + iconSize + spacing;
      const ty = y + iconSize * 0.5 + 2;
      ctx.strokeText(val, tx, ty);
      ctx.fillText(val, tx, ty);
      y += iconSize + spacing;
    }

    const depthY = worldYToDepth(this.py);
    const depthLabel = `Y: ${depthY}`;
    ctx.strokeText(depthLabel, startX + 8, y + 26);
    ctx.fillText(depthLabel, startX + 8, y + 26);

    const speedLabel = this.speedMode;
    ctx.fillStyle =
      this.speedMode === 'Fast'
        ? '#facc15'
        : this.speedMode === 'Slow'
          ? '#60a5fa'
          : '#ffffff';
    ctx.strokeText(speedLabel, startX + 8, y + 86);
    ctx.fillText(speedLabel, startX + 8, y + 86);

    // Clean viewer commands list directly below the stats counter
    const cmdX = startX;
    const cmdY = y + 132;
    const cmdW = 248;
    const cmdPadX = 20;
    const cmdHeaderH = 48;
    const cmdRowH = 38;
    const commands = [
      'tnt',
      'megatnt',
      'fast',
      'slow',
      'big',
      'wood',
      'stone',
      'iron',
      'gold',
      'diamond',
      'netherite',
    ];
    const cmdH = cmdHeaderH + commands.length * cmdRowH + 22;

    ctx.save();
    ctx.fillStyle = 'rgba(9, 9, 11, 0.72)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cmdX, cmdY, cmdW, cmdH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '700 22px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText('COMMANDS', cmdX + cmdPadX, cmdY + 28);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cmdX + cmdPadX, cmdY + cmdHeaderH);
    ctx.lineTo(cmdX + cmdW - cmdPadX, cmdY + cmdHeaderH);
    ctx.stroke();

    ctx.font = '600 27px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#f4f4f5';
    commands.forEach((cmd, idx) => {
      ctx.fillText(cmd, cmdX + cmdPadX, cmdY + cmdHeaderH + 28 + idx * cmdRowH);
    });
    ctx.restore();

    // Subtle right-top pickaxe badge / active event text
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px "Inter", system-ui, sans-serif';
    const pickText = `${PICKAXE_LABELS[this.pickaxeTier]}${this.isEnlarged ? ' ×3' : ''}`;
    ctx.strokeText(pickText, INTERNAL_WIDTH - 36, 62);
    ctx.fillText(pickText, INTERNAL_WIDTH - 36, 62);

    if (this.lastEventLabel) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 44px "Inter", system-ui, sans-serif';
      ctx.lineWidth = 8;
      ctx.fillStyle = '#fef08a';
      ctx.strokeText(this.lastEventLabel, INTERNAL_WIDTH * 0.5, INTERNAL_HEIGHT - 120);
      ctx.fillText(this.lastEventLabel, INTERNAL_WIDTH * 0.5, INTERNAL_HEIGHT - 120);
    }
  }

  private pushStats(force = false): void {
    if (!this.onStats) return;
    const now = performance.now();
    if (!force && now - this.lastStatsPushMs < 180) return;
    this.lastStatsPushMs = now;
    this.onStats({
      depthY: worldYToDepth(this.py),
      pickaxeTier: this.pickaxeTier,
      damage: this.isEnlarged ? Math.round(this.damage * 1.4) : this.damage,
      isEnlarged: this.isEnlarged,
      enlargeRemainingSec: this.isEnlarged
        ? Math.max(0, Math.ceil((this.enlargeEndMs - this.simTimeMs) / 1000))
        : 0,
      speedMode: this.speedMode,
      speedRemainingSec:
        this.speedMode !== 'Normal'
          ? Math.max(0, Math.ceil((this.speedEndMs - this.simTimeMs) / 1000))
          : 0,
      activeTnts: this.tnts.length,
      autoEvents: this.autoEvents,
      muted: this.audio.getMuted(),
      volume: this.audio.getVolume(),
      ores: { ...this.ores },
      blocksBroken: this.blocksBroken,
      lastEventLabel: this.lastEventLabel,
    });
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    const frameDt = Math.min(0.05, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    const fixedStep = 1 / 60;
    this.accumulatorSec += frameDt;
    let steps = 0;
    while (this.accumulatorSec >= fixedStep && steps < 4) {
      this.stepSimulation(fixedStep);
      this.accumulatorSec -= fixedStep;
      steps += 1;
    }

    this.render();
    this.pushStats(false);
    this.rafId = requestAnimationFrame(this.loop);
  };

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    this.audio.dispose();
  }
}
