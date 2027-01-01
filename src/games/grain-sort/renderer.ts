import { createSeededRng } from './physics';
import type { Chopstick, DustParticle, Grain } from './types';
import { WORLD_H, WORLD_W } from './types';

interface SpriteEntry {
  canvas: HTMLCanvasElement;
  shadowCanvas: HTMLCanvasElement;
  drawW: number;
  drawH: number;
}

/**
 * High-performance photorealistic Canvas 2D studio renderer matching the
 * attached overhead macro photograph: matte charcoal slate table, 100% live
 * physics-driven basmati rice grains & domed coral-orange red lentils,
 * height-aware lacquered teak chopsticks, and soft natural upper-left
 * daylight shadows. Uses zero save/restore inside grain loops.
 */
export class GrainRenderer {
  private slateCanvas: HTMLCanvasElement;
  private sleepingCanvas: HTMLCanvasElement;
  private sleepingCtx: CanvasRenderingContext2D;
  private bakedSleeping = new Map<number, { qx: number; qy: number }>();
  private sleepBakeAccum = 0;
  private sleepCacheReady = false;
  private riceSprites: SpriteEntry[] = [];
  private lentilSprites: SpriteEntry[] = [];
  private dustPool: DustParticle[] = [];

  constructor() {
    this.slateCanvas = this.buildSlateBackdrop();
    this.buildGrainAtlases();

    const sScale = 1.5;
    this.sleepingCanvas = document.createElement('canvas');
    this.sleepingCanvas.width = Math.round(WORLD_W * sScale);
    this.sleepingCanvas.height = Math.round(WORLD_H * sScale);
    this.sleepingCtx = this.sleepingCanvas.getContext('2d')!;

    // Pre-allocate pooled starch dust motes (zero GC)
    for (let i = 0; i < 48; i++) {
      this.dustPool.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 1,
        alpha: 0,
        life: 0,
        maxLife: 1,
        kind: 'rice',
      });
    }
  }

  /** Pre-renders a rich tactile matte charcoal slate stone slab with baked vignette */
  private buildSlateBackdrop(): HTMLCanvasElement {
    const scale = 1.5;
    const c = document.createElement('canvas');
    c.width = Math.round(WORLD_W * scale);
    c.height = Math.round(WORLD_H * scale);
    const ctx = c.getContext('2d')!;
    ctx.scale(scale, scale);

    // Deep matte charcoal-blue slate gradient (soft diffused daylight from upper-left)
    const grad = ctx.createRadialGradient(
      WORLD_W * 0.34,
      WORLD_H * 0.36,
      40,
      WORLD_W * 0.5,
      WORLD_H * 0.52,
      WORLD_H * 0.68
    );
    grad.addColorStop(0, '#242a32');
    grad.addColorStop(0.45, '#1d2228');
    grad.addColorStop(0.84, '#161a1f');
    grad.addColorStop(1, '#101418');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Faint organic slate strata bands
    const rng = createSeededRng(7331);
    for (let i = 0; i < 16; i++) {
      const y = rng() * WORLD_H;
      const h = 42 + rng() * 96;
      const g = ctx.createLinearGradient(0, y, WORLD_W, y + h * 0.4);
      const bright = rng() > 0.5;
      g.addColorStop(0, bright ? 'rgba(255,255,255,0.011)' : 'rgba(0,0,0,0.028)');
      g.addColorStop(0.5, bright ? 'rgba(220,230,245,0.016)' : 'rgba(0,0,0,0.04)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        WORLD_W * 0.35,
        y + (rng() - 0.5) * 40,
        WORLD_W * 0.68,
        y + (rng() - 0.5) * 40,
        WORLD_W,
        y + (rng() - 0.5) * 24
      );
      ctx.bezierCurveTo(
        WORLD_W * 0.68,
        y + h + (rng() - 0.5) * 40,
        WORLD_W * 0.35,
        y + h + (rng() - 0.5) * 40,
        0,
        y + h + (rng() - 0.5) * 24
      );
      ctx.closePath();
      ctx.fill();
    }

    // Fine mineral stone micro-grain across the entire slate surface
    const imgData = ctx.getImageData(0, 0, c.width, c.height);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = (rng() - 0.5) * 10;
      data[i] = Math.max(0, Math.min(255, data[i] + n));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n + (n > 0 ? 0.5 : -0.3)));
    }
    ctx.putImageData(imgData, 0, 0);

    // Subtle crisp mineral dust flecks visible in macro overhead lighting
    for (let i = 0; i < 360; i++) {
      const x = rng() * WORLD_W;
      const y = rng() * WORLD_H;
      const r = 0.35 + rng() * 0.72;
      ctx.fillStyle =
        rng() > 0.35
          ? `rgba(215,222,232,${0.025 + rng() * 0.04})`
          : `rgba(10,12,15,${0.08 + rng() * 0.09})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Baked gentle studio lens vignette (zero per-frame gradient allocation!)
    const vig = ctx.createRadialGradient(
      WORLD_W * 0.5,
      WORLD_H * 0.48,
      WORLD_W * 0.44,
      WORLD_W * 0.5,
      WORLD_H * 0.5,
      WORLD_H * 0.66
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(6,8,11,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    return c;
  }

  /** Pre-renders crisp 2x DPI sprite atlases for plump basmati rice grains & red lentils */
  private buildGrainAtlases(): void {
    const rng = createSeededRng(42027);
    const scale = 2;

    // 10 distinct ivory basmati rice grains (rich macro fullness)
    for (let i = 0; i < 10; i++) {
      const drawW = 33;
      const drawH = 14;
      const c = document.createElement('canvas');
      c.width = Math.ceil(drawW * scale);
      c.height = Math.ceil(drawH * scale);
      const ctx = c.getContext('2d')!;
      ctx.scale(scale, scale);

      const bend = (rng() - 0.5) * 1.6;
      const halfL = 12.6 + rng() * 2.0;
      const halfW = 3.1 + rng() * 0.5;
      const cx = drawW / 2;
      const cy = drawH / 2;

      const hueShift = rng();
      const topCol = hueShift > 0.6 ? '#f8f2e1' : hueShift > 0.3 ? '#f1e9d2' : '#f2ebd9';
      const midCol = hueShift > 0.6 ? '#e8dcbe' : hueShift > 0.3 ? '#dfd2b1' : '#e1d7ba';
      const botCol = hueShift > 0.6 ? '#c8b891' : '#bda980';

      const traceRice = (g: CanvasRenderingContext2D) => {
        g.beginPath();
        g.moveTo(cx - halfL, cy + bend * 0.35);
        g.bezierCurveTo(
          cx - halfL * 0.52,
          cy - halfW * 1.06 + bend,
          cx + halfL * 0.52,
          cy - halfW * 1.02 - bend * 0.35,
          cx + halfL,
          cy + bend * 0.2
        );
        g.bezierCurveTo(
          cx + halfL * 0.52,
          cy + halfW * 1.06 + bend * 0.25,
          cx - halfL * 0.52,
          cy + halfW * 1.08 + bend * 0.55,
          cx - halfL,
          cy + bend * 0.35
        );
        g.closePath();
      };

      const grad = ctx.createLinearGradient(cx - 2, cy - halfW, cx + 2, cy + halfW);
      grad.addColorStop(0, topCol);
      grad.addColorStop(0.54, midCol);
      grad.addColorStop(1, botCol);
      traceRice(ctx);
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle translucent tip sheen
      const tipGrad = ctx.createLinearGradient(cx - halfL, cy, cx + halfL, cy);
      tipGrad.addColorStop(0, 'rgba(255,252,240,0.22)');
      tipGrad.addColorStop(0.24, 'rgba(255,255,255,0)');
      tipGrad.addColorStop(0.76, 'rgba(255,255,255,0)');
      tipGrad.addColorStop(1, 'rgba(255,252,240,0.26)');
      traceRice(ctx);
      ctx.fillStyle = tipGrad;
      ctx.fill();

      // Longitudinal starch ridge highlight
      ctx.strokeStyle = 'rgba(255,253,245,0.72)';
      ctx.lineWidth = 0.95;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - halfL * 0.65, cy - halfW * 0.24 + bend * 0.28);
      ctx.quadraticCurveTo(cx, cy - halfW * 0.42 + bend * 0.16, cx + halfL * 0.62, cy - halfW * 0.18);
      ctx.stroke();

      // Soft warm underside crease
      ctx.strokeStyle = 'rgba(116,96,62,0.28)';
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.moveTo(cx - halfL * 0.55, cy + halfW * 0.46 + bend * 0.28);
      ctx.quadraticCurveTo(cx, cy + halfW * 0.54 + bend * 0.18, cx + halfL * 0.5, cy + halfW * 0.34);
      ctx.stroke();

      const sc = document.createElement('canvas');
      sc.width = c.width;
      sc.height = c.height;
      const sctx = sc.getContext('2d')!;
      sctx.scale(scale, scale);
      traceRice(sctx);
      sctx.fillStyle = 'rgba(4,5,7,0.48)';
      sctx.fill();

      this.riceSprites.push({ canvas: c, shadowCanvas: sc, drawW, drawH });
    }

    // 10 distinct split red lentil (masoor dal) sprites
    for (let i = 0; i < 10; i++) {
      const drawW = 22;
      const drawH = 22;
      const c = document.createElement('canvas');
      c.width = Math.ceil(drawW * scale);
      c.height = Math.ceil(drawH * scale);
      const ctx = c.getContext('2d')!;
      ctx.scale(scale, scale);

      const cx = drawW / 2;
      const cy = drawH / 2;
      const rx = 7.4 + rng() * 0.9;
      const ry = 6.9 + rng() * 0.9;
      const rot = rng() * Math.PI;

      const traceLentil = (g: CanvasRenderingContext2D) => {
        g.save();
        g.translate(cx, cy);
        g.rotate(rot);
        g.beginPath();
        g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        g.restore();
      };

      const tone = rng();
      const hi = tone > 0.65 ? '#ff9d4f' : tone > 0.3 ? '#fc8c3b' : '#f57f2e';
      const mid = tone > 0.65 ? '#f27320' : tone > 0.3 ? '#e86617' : '#dd5911';
      const edge = tone > 0.65 ? '#b93e08' : '#a63306';

      const grad = ctx.createRadialGradient(
        cx - rx * 0.32,
        cy - ry * 0.32,
        0.5,
        cx + rx * 0.08,
        cy + ry * 0.1,
        rx * 1.15
      );
      grad.addColorStop(0, hi);
      grad.addColorStop(0.55, mid);
      grad.addColorStop(1, edge);

      traceLentil(ctx);
      ctx.fillStyle = grad;
      ctx.fill();

      traceLentil(ctx);
      ctx.strokeStyle = 'rgba(255,190,130,0.22)';
      ctx.lineWidth = 0.65;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,222,185,0.26)';
      ctx.beginPath();
      ctx.ellipse(cx - rx * 0.25, cy - ry * 0.26, rx * 0.35, ry * 0.24, -0.5, 0, Math.PI * 2);
      ctx.fill();

      for (let d = 0; d < 6; d++) {
        const a = rng() * Math.PI * 2;
        const dist = rng() * rx * 0.68;
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,205,155,0.16)' : 'rgba(130,38,4,0.18)';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, 0.55 + rng() * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }

      const sc = document.createElement('canvas');
      sc.width = c.width;
      sc.height = c.height;
      const sctx = sc.getContext('2d')!;
      sctx.scale(scale, scale);
      traceLentil(sctx);
      sctx.fillStyle = 'rgba(4,5,7,0.5)';
      sctx.fill();

      this.lentilSprites.push({ canvas: c, shadowCanvas: sc, drawW, drawH });
    }
  }

  public spawnPourDust(x: number, y: number, kind: 'rice' | 'lentil'): void {
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i];
      if (!p.active) {
        p.active = true;
        p.x = x + (Math.random() - 0.5) * 14;
        p.y = y + (Math.random() - 0.5) * 10;
        p.vx = (Math.random() - 0.5) * 28;
        p.vy = (Math.random() - 0.5) * 22;
        p.radius = 0.8 + Math.random() * 1.4;
        p.life = 0;
        p.maxLife = 0.45 + Math.random() * 0.45;
        p.alpha = 0.14 + Math.random() * 0.12;
        p.kind = kind;
        break;
      }
    }
  }

  private isDeepSleepCandidate(g: Grain): boolean {
    return !g.falling && !g.pinnedByChoreo && g.sleepTimer > 0.9;
  }

  private updateSleepingCache(grains: Grain[], dt: number): void {
    this.sleepBakeAccum += dt;
    let mustRebake = !this.sleepCacheReady;
    let bakedMatched = 0;
    let newCandidates = 0;

    if (!mustRebake) {
      for (let i = 0; i < grains.length; i++) {
        const g = grains[i];
        const cached = this.bakedSleeping.get(g.id);
        const eligible = this.isDeepSleepCandidate(g);
        if (cached !== undefined) {
          if (!eligible || ((g.x * 2) | 0) !== cached.qx || ((g.y * 2) | 0) !== cached.qy) {
            mustRebake = true;
            break;
          }
          bakedMatched++;
        } else if (eligible) {
          newCandidates++;
        }
      }
      if (!mustRebake && bakedMatched !== this.bakedSleeping.size) {
        mustRebake = true;
      }
    }

    const shouldBake =
      mustRebake || newCandidates >= 24 || (newCandidates > 0 && this.sleepBakeAccum >= 0.55);
    if (!shouldBake) return;

    this.sleepBakeAccum = 0;
    this.sleepCacheReady = true;
    this.bakedSleeping.clear();
    for (let i = 0; i < grains.length; i++) {
      const g = grains[i];
      if (this.isDeepSleepCandidate(g)) {
        this.bakedSleeping.set(g.id, { qx: (g.x * 2) | 0, qy: (g.y * 2) | 0 });
      }
    }

    const sScale = 1.5;
    const sctx = this.sleepingCtx;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, this.sleepingCanvas.width, this.sleepingCanvas.height);

    // Draw sleeping resting layer (layer 0) then elevated layer (layer 1)
    this.drawGrainSubset(sctx, grains, 0, false, true, sScale, sScale);
    this.drawGrainSubset(sctx, grains, 1, false, true, sScale, sScale);
  }

  public render(
    ctx: CanvasRenderingContext2D,
    grains: Grain[],
    chopsticks: [Chopstick, Chopstick],
    dt: number
  ): void {
    const sx = ctx.canvas.width / WORLD_W;
    const sy = ctx.canvas.height / WORLD_H;

    // 1. Matte charcoal slate slab backdrop (with baked lens vignette)
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.drawImage(this.slateCanvas, 0, 0, WORLD_W, WORLD_H);

    // 2. Cached sleeping grain pile (1 fast blit for all settled grains)
    this.updateSleepingCache(grains, dt);
    ctx.drawImage(this.sleepingCanvas, 0, 0, WORLD_W, WORLD_H);

    // 3. Live awake/moving/pinched & falling grains drawn dynamically every frame
    this.drawGrainSubset(ctx, grains, 0, false, false, sx, sy);
    this.drawGrainSubset(ctx, grains, 1, false, false, sx, sy);
    this.drawGrainSubset(ctx, grains, -1, true, false, sx, sy);

    // Reset world transform
    ctx.setTransform(sx, 0, 0, sy, 0, 0);

    // 5. Subtle pooled micro-dust motes during refill cascades
    this.updateAndDrawDust(ctx, dt);

    // 6. Realistic tapered lacquered wooden chopsticks with height-aware cast shadows
    this.drawChopstickShadow(ctx, chopsticks[0]);
    this.drawChopstickShadow(ctx, chopsticks[1]);
    this.drawChopstickBody(ctx, chopsticks[0]);
    this.drawChopstickBody(ctx, chopsticks[1]);
  }

  private drawGrainSubset(
    ctx: CanvasRenderingContext2D,
    grains: Grain[],
    layerFilter: number,
    onlyFalling: boolean,
    drawSleeping: boolean,
    sx: number,
    sy: number
  ): void {
    // Pass A: Soft contact shadows offset bottom-right (matching upper-left daylight)
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    for (let i = 0; i < grains.length; i++) {
      const g = grains[i];
      if (onlyFalling) {
        if (!g.falling) continue;
      } else {
        if (g.falling || g.layer !== layerFilter) continue;
        if (this.bakedSleeping.has(g.id) !== drawSleeping) continue;
      }

      const sprite = g.kind === 'rice' ? this.riceSprites[g.variant] : this.lentilSprites[g.variant];
      const shOffX = onlyFalling ? 2.5 + g.z * 9.5 : 1.4 + g.layer * 0.9;
      const shOffY = onlyFalling ? 3.2 + g.z * 11.5 : 1.8 + g.layer * 1.1;
      const scale = onlyFalling ? 1 + g.z * 0.24 : 1;
      const w = sprite.drawW * scale;
      const h = sprite.drawH * scale;

      if (g.kind === 'lentil' && !onlyFalling) {
        ctx.drawImage(sprite.shadowCanvas, g.x + shOffX - w * 0.5, g.y + shOffY - h * 0.5, w, h);
      } else {
        const cos = Math.cos(g.angle);
        const sin = Math.sin(g.angle);
        if (onlyFalling) ctx.globalAlpha = Math.max(0.25, 0.72 - g.z * 0.35);
        ctx.setTransform(sx * cos, sy * sin, -sx * sin, sy * cos, (g.x + shOffX) * sx, (g.y + shOffY) * sy);
        ctx.drawImage(sprite.shadowCanvas, -w * 0.5, -h * 0.5, w, h);
        if (onlyFalling) ctx.globalAlpha = 1;
        ctx.setTransform(sx, 0, 0, sy, 0, 0);
      }
    }

    // Pass B: Crisp detailed grain bodies
    for (let i = 0; i < grains.length; i++) {
      const g = grains[i];
      if (onlyFalling) {
        if (!g.falling) continue;
      } else {
        if (g.falling || g.layer !== layerFilter) continue;
        if (this.bakedSleeping.has(g.id) !== drawSleeping) continue;
      }

      const sprite = g.kind === 'rice' ? this.riceSprites[g.variant] : this.lentilSprites[g.variant];
      const scale = onlyFalling ? 1 + g.z * 0.3 : 1;
      const w = sprite.drawW * scale;
      const h = sprite.drawH * scale;

      if (g.kind === 'lentil' && !onlyFalling) {
        ctx.drawImage(sprite.canvas, g.x - w * 0.5, g.y - h * 0.5, w, h);
      } else {
        const cos = Math.cos(g.angle);
        const sin = Math.sin(g.angle);
        const gy = g.y - (onlyFalling ? g.z * 10 : 0);
        ctx.setTransform(sx * cos, sy * sin, -sx * sin, sy * cos, g.x * sx, gy * sy);
        ctx.drawImage(sprite.canvas, -w * 0.5, -h * 0.5, w, h);
        ctx.setTransform(sx, 0, 0, sy, 0, 0);
      }
    }
  }

  /** Fast multi-strip soft cast shadow that shifts & softens organically as chopstick lifts */
  private drawChopstickShadow(ctx: CanvasRenderingContext2D, stick: Chopstick): void {
    const offX = 4.5 + stick.lift * 16;
    const offY = 5.5 + stick.lift * 18;
    const spread = 1.0 + stick.lift * 0.65;
    const baseAlpha = Math.max(0.16, 0.44 - stick.lift * 0.2);

    ctx.save();
    ctx.translate(stick.tipX + offX, stick.tipY + offY);
    ctx.rotate(stick.angle);

    const layers = [
      { pad: 4.8 * spread, alpha: baseAlpha * 0.26 },
      { pad: 2.3 * spread, alpha: baseAlpha * 0.46 },
      { pad: 0.4, alpha: baseAlpha * 0.72 },
    ];
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      ctx.fillStyle = `rgba(3,5,7,${l.alpha})`;
      ctx.beginPath();
      ctx.moveTo(0, -(stick.tipRadius + l.pad));
      ctx.lineTo(stick.length + 24, -(stick.buttRadius + l.pad));
      ctx.lineTo(stick.length + 24, stick.buttRadius + l.pad);
      ctx.lineTo(0, stick.tipRadius + l.pad);
      ctx.arc(0, 0, stick.tipRadius + l.pad, Math.PI * 0.5, Math.PI * 1.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** Draws richly lacquered warm teak/walnut wooden chopsticks with longitudinal grain & glossy highlight */
  private drawChopstickBody(ctx: CanvasRenderingContext2D, stick: Chopstick): void {
    const len = stick.length + 30;
    const rTip = stick.tipRadius;
    const rButt = stick.buttRadius;

    ctx.save();
    ctx.translate(stick.tipX, stick.tipY);
    ctx.rotate(stick.angle);

    const traceStick = () => {
      ctx.beginPath();
      ctx.arc(0, 0, rTip, Math.PI * 0.5, Math.PI * 1.5);
      ctx.lineTo(len, -rButt);
      ctx.lineTo(len, rButt);
      ctx.closePath();
    };

    ctx.save();
    traceStick();
    ctx.clip();

    const woodGrad = ctx.createLinearGradient(0, -rButt, 0, rButt);
    woodGrad.addColorStop(0.0, '#6a2e0d');
    woodGrad.addColorStop(0.18, '#c86c22');
    woodGrad.addColorStop(0.32, '#e39445');
    woodGrad.addColorStop(0.45, '#b65b18');
    woodGrad.addColorStop(0.72, '#7d360d');
    woodGrad.addColorStop(1.0, '#3a1605');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(-rTip - 2, -rButt - 2, len + rTip + 4, rButt * 2 + 4);

    // Longitudinal organic teak wood grain striations converging with the taper
    const seedBase = stick.side === 'left' ? 11 : 47;
    for (let i = -9; i <= 9; i++) {
      const norm = i / 9.5;
      const yTip = norm * rTip * 0.92;
      const yButt = norm * rButt * 0.95;
      const wave = Math.sin(seedBase + i * 1.7) * 1.3;
      const dark = i % 2 === 0;
      ctx.strokeStyle = dark
        ? `rgba(42,14,2,${0.18 + Math.abs(Math.sin(i + seedBase)) * 0.16})`
        : `rgba(248,185,110,${0.09 + Math.abs(Math.cos(i * 1.3)) * 0.08})`;
      ctx.lineWidth = dark ? 1.15 : 0.75;
      ctx.beginPath();
      ctx.moveTo(0, yTip);
      ctx.bezierCurveTo(
        len * 0.34,
        yTip + (yButt - yTip) * 0.34 + wave,
        len * 0.68,
        yTip + (yButt - yTip) * 0.68 - wave * 0.8,
        len,
        yButt
      );
      ctx.stroke();
    }

    // Fine natural dark pore flecks characteristic of real teak/rosewood
    const rng = createSeededRng(stick.side === 'left' ? 8812 : 9941);
    for (let i = 0; i < 65; i++) {
      const x = 18 + rng() * (len - 24);
      const frac = x / len;
      const localR = rTip + (rButt - rTip) * frac;
      const y = (rng() * 2 - 1) * localR * 0.88;
      ctx.fillStyle = `rgba(30,9,1,${0.18 + rng() * 0.24})`;
      ctx.fillRect(x, y, 3 + rng() * 9, 0.75);
    }

    // Continuous varnish specular highlight ridge along lit side
    const glossGrad = ctx.createLinearGradient(0, -rButt * 0.52, 0, -rButt * 0.16);
    glossGrad.addColorStop(0, 'rgba(255,232,190,0)');
    glossGrad.addColorStop(0.5, 'rgba(255,236,200,0.46)');
    glossGrad.addColorStop(1, 'rgba(255,232,190,0)');
    ctx.fillStyle = glossGrad;
    ctx.beginPath();
    ctx.moveTo(4, -rTip * 0.58);
    ctx.lineTo(len, -rButt * 0.52);
    ctx.lineTo(len, -rButt * 0.22);
    ctx.lineTo(4, -rTip * 0.24);
    ctx.closePath();
    ctx.fill();

    // Subtle tip contact seasoning patina near rounded tip
    const tipGrad = ctx.createLinearGradient(0, 0, 56, 0);
    tipGrad.addColorStop(0, 'rgba(65,30,10,0.28)');
    tipGrad.addColorStop(0.35, 'rgba(210,145,75,0.08)');
    tipGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = tipGrad;
    ctx.fillRect(-rTip, -rButt, 60, rButt * 2);

    ctx.restore();

    traceStick();
    ctx.strokeStyle = 'rgba(28,11,3,0.4)';
    ctx.lineWidth = 0.65;
    ctx.stroke();

    ctx.restore();
  }

  private updateAndDrawDust(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = 0; i < this.dustPool.length; i++) {
      const p = this.dustPool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const t = p.life / p.maxLife;
      const a = p.alpha * (1 - t);
      ctx.fillStyle = p.kind === 'rice' ? `rgba(242,235,212,${a})` : `rgba(240,140,70,${a * 0.8})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
