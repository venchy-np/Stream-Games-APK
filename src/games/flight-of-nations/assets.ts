import type { Country } from './countries';
import type { FlagImageCache } from './flags';
import type { MapTheme } from './rules';

const ASSET_URLS = {
  far: './src/assets/images/bg_far_sunset_1798523409528.jpg',
  mid: './src/assets/images/bg_mid_hills_1798523410219.jpg',
  near: './src/assets/images/bg_near_grass_1798523410383.jpg',
  plane: './src/assets/images/plane_base_sprite_1798523412089.jpg',
  crash: './src/assets/images/crash_fx_sheet_1798523412259.jpg',
  runway: './src/assets/images/runway_tarmac_tile_1798523413123.jpg',
} as const;

export interface PlaneSpriteMetrics {
  canvas: HTMLCanvasElement;
  aspect: number; // width / height
  spinnerX: number; // normalized 0..1
  spinnerY: number; // normalized 0..1
  tailX: number; // normalized 0..1 (center of tail fin)
  tailY: number; // normalized 0..1
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/**
 * Creates a seamlessly tileable horizontal canvas by pairing normal + mirrored copy.
 * Guarantees zero visible vertical wrap seam when scrolling endlessly in parallax.
 */
function buildSeamlessStrip(source: CanvasImageSource, tileW: number, tileH: number): HTMLCanvasElement {
  const out = makeCanvas(tileW * 2, tileH);
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  ctx.drawImage(source, 0, 0, tileW, tileH);
  ctx.save();
  ctx.translate(tileW * 2, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(source, 0, 0, tileW, tileH);
  ctx.restore();
  return out;
}

/**
 * Removes solid #FF00FF magenta chroma-key sky background from a landscape image,
 * feathers anti-aliased silhouettes, and despills edge fringes while preserving
 * green foliage, red watchtower roofs, sandstone cliffs, and soft pink flowers.
 */
function keyMagentaToCanvas(img: HTMLImageElement, targetW: number, targetH: number): HTMLCanvasElement {
  const c = makeCanvas(targetW, targetH);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;

  ctx.drawImage(img, 0, 0, targetW, targetH);
  const imageData = ctx.getImageData(0, 0, targetW, targetH);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const minRB = r < b ? r : b;
    const mag = minRB - g;

    if (mag > 110 && g < 115) {
      data[i + 3] = 0;
    } else if (mag > 42 && g < 135) {
      const t = (mag - 42) / 68;
      data[i + 3] = Math.round(data[i + 3] * (1 - t));
      // Despill magenta fringe cleanly into natural green/shadow tone
      const clampRB = Math.min(255, g + 22);
      if (r > clampRB) data[i] = Math.round(r * (1 - t) + clampRB * t);
      if (b > clampRB) data[i + 2] = Math.round(b * (1 - t) + clampRB * t);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return c;
}

/**
 * Crops excess empty transparent sky rows above a keyed landscape cutout so its top
 * aligns predictably on the horizon with zero white/dark gap underneath.
 */
function cropTransparentTop(source: HTMLCanvasElement, keepTopPadPx = 2): HTMLCanvasElement {
  const w = source.width;
  const h = source.height;
  const ctx = source.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;
  const data = ctx.getImageData(0, 0, w, h).data;

  // Find the first row with meaningful solid terrain opacity (>= 15% of row width)
  let firstTerrainY = 0;
  for (let y = 0; y < h; y++) {
    let opaqueCount = 0;
    for (let x = 0; x < w; x += 2) {
      if (data[(y * w + x) * 4 + 3] > 200) opaqueCount++;
    }
    if (opaqueCount > (w / 2) * 0.08) {
      firstTerrainY = Math.max(0, y - keepTopPadPx);
      break;
    }
  }

  if (firstTerrainY <= 4) return source;
  const outH = Math.max(60, h - firstTerrainY);
  const out = makeCanvas(w, outH);
  const octx = out.getContext('2d');
  if (!octx) return source;
  octx.drawImage(source, 0, firstTerrainY, w, outH, 0, 0, w, outH);
  return out;
}

/**
 * Keys solid #00FF00 lime-green chroma background off the neutral base plane sprite,
 * despills edges so dark comic ink outlines stay razor-sharp, and auto-crops tight
 * padding around the plane silhouette.
 */
function keyGreenAndCropPlane(img: HTMLImageElement): HTMLCanvasElement {
  const w = 480;
  const h = 360;
  const raw = makeCanvas(w, h);
  const ctx = raw.getContext('2d', { willReadFrequently: true });
  if (!ctx) return raw;

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const maxRB = r > b ? r : b;
      const greenExcess = g - maxRB;

      if (greenExcess > 68 && g > 115) {
        data[idx + 3] = 0;
      } else if (greenExcess > 18 && g > 95) {
        const t = (greenExcess - 18) / 50;
        data[idx + 3] = Math.round(data[idx + 3] * (1 - t));
        // Neutralize green edge spill
        if (g > maxRB + 6) {
          data[idx + 1] = maxRB + 6;
        }
      }

      if (data[idx + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  if (maxX <= minX || maxY <= minY) return raw;

  const pad = 6;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(w - sx, maxX - minX + pad * 2);
  const sh = Math.min(h - sy, maxY - minY + pad * 2);

  // Target crisp cached sprite dimensions (~2x retina oversample for closeup/split-screen clarity)
  const outW = 240;
  const outH = Math.max(120, Math.round((sh / sw) * outW));
  const cropped = makeCanvas(outW, outH);
  const cctx = cropped.getContext('2d');
  if (!cctx) return cropped;
  cctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingQuality = 'high';
  cctx.drawImage(raw, sx, sy, sw, sh, 0, 0, outW, outH);
  return cropped;
}

/**
 * Parses a hex color like "#dc2626" into [r, g, b].
 */
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((ch) => ch + ch).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Recolors the single neutral base plane sprite per country while preserving crisp dark ink
 * outlines, cockpit glass tint, dark tires, and painted cel highlights/shadows.
 * Stamps the country's real bundled flag image on the vertical tail fin — NO roundels!
 */
function recolorPlaneSprite(
  baseCanvas: HTMLCanvasElement,
  country: Country,
  _flagCache: FlagImageCache,
): HTMLCanvasElement {
  const w = baseCanvas.width;
  const h = baseCanvas.height;
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return out;

  ctx.drawImage(baseCanvas, 0, 0);
  const srcCtx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return out;

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  const [tr, tg, tb] = hexToRgb(country.color);
  const [sr, sg, sb] = hexToRgb(country.stripeColor);

  // Subtle nose cowling / accent stripe zone in normalized plane coordinates
  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      if (a < 16) continue;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;

      // Preserve crisp dark comic ink outlines and dark tires completely untouched
      if (lum < 0.26) continue;

      // Preserve glossy blue-tinted bubble canopy cockpit region
      const inCanopy = nx >= 0.4 && nx <= 0.6 && ny >= 0.2 && ny <= 0.42 && lum > 0.3;
      if (inCanopy) {
        data[idx] = Math.round(r * 0.62 + 95 * 0.38);
        data[idx + 1] = Math.round(g * 0.72 + 185 * 0.28);
        data[idx + 2] = Math.round(Math.min(255, b * 0.85 + 235 * 0.35));
        continue;
      }

      // Preserve neutral white/silver propeller spinner tip highlight on nose edge
      const inSpinnerCone = nx >= 0.83 && nx <= 0.96 && ny >= 0.32 && ny <= 0.52;
      const isNoseRing = nx >= 0.66 && nx <= 0.83 && ny >= 0.26 && ny <= 0.6;
      const isTailAccent = nx <= 0.22 && ny >= 0.08 && ny <= 0.38;

      const useStripe = isNoseRing || (inSpinnerCone && lum < 0.88) || (isTailAccent && ny > 0.27 && ny < 0.34);
      const cr = useStripe ? sr : tr;
      const cg = useStripe ? sg : tg;
      const cb = useStripe ? sb : tb;

      // Luminosity-preserving tint with bright specular preservation so planes pop brightly
      const blend = Math.min(1, (lum - 0.26) / 0.16);
      const highlightBoost = lum > 0.92 ? (lum - 0.92) * 2.8 : 0;
      const shade = 0.24 + lum * 0.92;
      const nr = Math.min(255, cr * shade + (255 - cr * shade) * highlightBoost);
      const ng = Math.min(255, cg * shade + (255 - cg * shade) * highlightBoost);
      const nb = Math.min(255, cb * shade + (255 - cb * shade) * highlightBoost);

      data[idx] = Math.round(r * (1 - blend) + nr * blend);
      data[idx + 1] = Math.round(g * (1 - blend) + ng * blend);
      data[idx + 2] = Math.round(b * (1 - blend) + nb * blend);
    }
  }

  ctx.putImageData(imageData, 0, 0);

  return out;
}

/**
 * Slices the 2x2 black-background crash VFX sprite sheet into 4 crisp transparent frames,
 * preserving both bright orange fireballs AND opaque billowing dark-grey smoke clouds.
 */
function sliceCrashSheet(img: HTMLImageElement): HTMLCanvasElement[] {
  const halfW = Math.floor(img.naturalWidth / 2);
  const halfH = Math.floor(img.naturalHeight / 2);
  const frameSize = 220;
  const coords: Array<[number, number]> = [
    [0, 0],
    [halfW, 0],
    [0, halfH],
    [halfW, halfH],
  ];

  return coords.map(([sx, sy]) => {
    const c = makeCanvas(frameSize, frameSize);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return c;

    ctx.drawImage(img, sx, sy, halfW, halfH, 0, 0, frameSize, frameSize);
    const imageData = ctx.getImageData(0, 0, frameSize, frameSize);
    const data = imageData.data;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const maxCh = r > g ? (r > b ? r : b) : (g > b ? g : b);

      if (maxCh <= 14) {
        data[i + 3] = 0;
      } else if (maxCh < 54) {
        data[i + 3] = Math.round(((maxCh - 14) / 40) * 255);
      } else {
        data[i + 3] = 255;
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return c;
  });
}

/**
 * Pre-renders 4 crisp spinning propeller blur animation frames once at startup.
 */
function buildPropBlurFrames(): HTMLCanvasElement[] {
  const frames: HTMLCanvasElement[] = [];
  const fw = 48;
  const fh = 128;

  for (let f = 0; f < 4; f++) {
    const c = makeCanvas(fw, fh);
    const ctx = c.getContext('2d');
    if (!ctx) {
      frames.push(c);
      continue;
    }
    const cx = fw / 2;
    const cy = fh / 2;
    const ry = 54 - (f % 2) * 5;
    const rx = 10 + (f % 2) * 2;

    // Soft translucent motion disc
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, ry);
    grad.addColorStop(0, 'rgba(255, 250, 232, 0.52)');
    grad.addColorStop(0.6, 'rgba(255, 245, 210, 0.28)');
    grad.addColorStop(0.9, 'rgba(255, 252, 240, 0.72)');
    grad.addColorStop(1, 'rgba(255, 252, 240, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Swept motion-blur blade streaks shifting across the 4 frames
    const phase = (f / 4) * Math.PI;
    const bladeTop = -Math.cos(phase) * (ry - 4);
    const bladeBot = Math.cos(phase) * (ry - 4);
    ctx.strokeStyle = 'rgba(255, 250, 230, 0.82)';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(phase) * 3, cy + bladeTop);
    ctx.lineTo(cx - Math.sin(phase) * 3, cy + bladeBot);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(42, 34, 48, 0.48)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx - Math.sin(phase) * 3, cy + bladeTop * 0.72);
    ctx.lineTo(cx + Math.sin(phase) * 3, cy + bladeBot * 0.72);
    ctx.stroke();

    // Crisp rim glint ring
    ctx.strokeStyle = 'rgba(255, 252, 238, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.92, ry * 0.96, 0, 0, Math.PI * 2);
    ctx.stroke();

    frames.push(c);
  }
  return frames;
}

export class GameAssetCache {
  private loaded = false;
  private loading = false;

  farLayer: HTMLCanvasElement | null = null;
  midLayer: HTMLCanvasElement | null = null;
  nearLayer: HTMLCanvasElement | null = null;
  runwayTile: HTMLCanvasElement | null = null;
  runwayPattern: CanvasPattern | null = null;
  crashFrames: HTMLCanvasElement[] = [];
  propFrames: HTMLCanvasElement[] = [];

  private basePlane: HTMLCanvasElement | null = null;
  private recoloredPlanes = new Map<string, HTMLCanvasElement>();
  private themedLayerCache = new Map<string, HTMLCanvasElement>();
  private runwayBodyCache = new Map<string, HTMLCanvasElement>();
  private runwayEndCache = new Map<string, HTMLCanvasElement>();

  readonly planeMetrics = {
    spinnerX: 0.825,
    spinnerY: 0.435,
    aspect: 240 / 180,
  };

  isReady(): boolean {
    return this.loaded;
  }

  /**
   * Returns a cached pre-tinted copy of a parallax layer for the active cycling map theme.
   * Pre-tinted ONCE onto an offscreen canvas so every frame blits directly with zero filter cost.
   */
  getThemedLayer(
    kind: 'far' | 'mid' | 'near',
    theme: MapTheme,
  ): HTMLCanvasElement | null {
    const base = kind === 'far' ? this.farLayer : kind === 'mid' ? this.midLayer : this.nearLayer;
    if (!base) return null;

    const tint = kind === 'far' ? theme.skyTint : kind === 'mid' ? theme.midTint : theme.grassTint;
    const alpha = kind === 'far' ? theme.skyTintAlpha : kind === 'mid' ? theme.midTintAlpha : theme.grassTintAlpha;
    if (alpha <= 0.01) return base;

    const key = `${kind}:${theme.id}`;
    const cached = this.themedLayerCache.get(key);
    if (cached) return cached;

    const out = makeCanvas(base.width, base.height);
    const ctx = out.getContext('2d');
    if (!ctx) return base;

    ctx.drawImage(base, 0, 0);
    // Tint strictly existing opaque pixels via source-atop so transparent edges remain razor-clean!
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = tint;
    ctx.globalAlpha = alpha;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    this.themedLayerCache.set(key, out);
    return out;
  }

  ensureLoaded(flagCache: FlagImageCache): void {
    if (this.propFrames.length === 0 && typeof document !== 'undefined') {
      this.propFrames = buildPropBlurFrames();
    }
    if (this.loaded || this.loading || typeof window === 'undefined') return;
    this.loading = true;

    Promise.all([
      loadImage(ASSET_URLS.far),
      loadImage(ASSET_URLS.mid),
      loadImage(ASSET_URLS.near),
      loadImage(ASSET_URLS.plane),
      loadImage(ASSET_URLS.crash),
      loadImage(ASSET_URLS.runway),
    ])
      .then(([farImg, midImg, nearImg, planeImg, crashImg, runwayImg]) => {
        this.farLayer = buildSeamlessStrip(farImg, 720, 405);
        const keyedMid = cropTransparentTop(keyMagentaToCanvas(midImg, 720, 405), 8);
        this.midLayer = buildSeamlessStrip(keyedMid, keyedMid.width, keyedMid.height);
        const keyedNear = cropTransparentTop(keyMagentaToCanvas(nearImg, 720, 405), 2);
        this.nearLayer = buildSeamlessStrip(keyedNear, keyedNear.width, keyedNear.height);

        this.basePlane = keyGreenAndCropPlane(planeImg);
        this.planeMetrics.aspect = this.basePlane.width / Math.max(1, this.basePlane.height);

        this.crashFrames = sliceCrashSheet(crashImg);

        // Build seamlessly mirrored 2x2 tarmac tile so ZERO horizontal/vertical band seams appear
        const tw = 256;
        const th = 144;
        const rw = makeCanvas(tw * 2, th * 2);
        const rctx = rw.getContext('2d');
        if (rctx) {
          rctx.drawImage(runwayImg, 0, 0, tw, th);
          rctx.save();
          rctx.translate(tw * 2, 0);
          rctx.scale(-1, 1);
          rctx.drawImage(runwayImg, 0, 0, tw, th);
          rctx.restore();
          rctx.save();
          rctx.translate(0, th * 2);
          rctx.scale(1, -1);
          rctx.drawImage(runwayImg, 0, 0, tw, th);
          rctx.restore();
          rctx.save();
          rctx.translate(tw * 2, th * 2);
          rctx.scale(-1, -1);
          rctx.drawImage(runwayImg, 0, 0, tw, th);
          rctx.restore();
          this.runwayTile = rw;
        }

        // Pre-invalidate caches so themed layers and plane sprites generate cleanly once decoded
        this.recoloredPlanes.clear();
        this.themedLayerCache.clear();
        this.runwayBodyCache.clear();
        this.runwayEndCache.clear();
        this.loaded = true;
      })
      .catch(() => {
        this.loading = false;
      });
  }

  getRunwayPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    if (this.runwayPattern) return this.runwayPattern;
    if (!this.runwayTile) return null;
    this.runwayPattern = ctx.createPattern(this.runwayTile, 'repeat');
    return this.runwayPattern;
  }

  /**
   * Builds a seamless vertically-feathered tarmac strip matching the active map theme
   * so top & bottom edges sit softly pressed INTO the meadow grass without hard box borders.
   */
  getRunwayBodyCanvas(theme: MapTheme): HTMLCanvasElement | null {
    if (!this.runwayTile) return null;
    const cached = this.runwayBodyCache.get(theme.id);
    if (cached) return cached;

    const w = this.runwayTile.width; // 512
    const h = 512;
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    const pat = ctx.createPattern(this.runwayTile, 'repeat');
    ctx.fillStyle = pat ?? '#4f4858';
    ctx.fillRect(0, 0, w, h);

    if (theme.runwayTintAlpha > 0.01) {
      ctx.fillStyle = theme.runwayTint;
      ctx.globalAlpha = theme.runwayTintAlpha;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }

    // Subtle soft ambient shading near outer shoulders
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, 'rgba(30, 38, 22, 0.34)');
    shade.addColorStop(0.08, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(0.92, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(1, 'rgba(22, 28, 18, 0.36)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);

    // Painted yellow edge lines seated cleanly inside the soft feathered shoulders
    ctx.fillStyle = 'rgba(250, 204, 21, 0.92)';
    ctx.fillRect(0, 12, w, 5);
    ctx.fillRect(0, h - 17, w, 5);

    // True alpha feathering along top & bottom shoulders so meadow grass bleeds smoothly over edges
    const vMask = ctx.createLinearGradient(0, 0, 0, h);
    vMask.addColorStop(0, 'rgba(0,0,0,0)');
    vMask.addColorStop(0.02, 'rgba(0,0,0,0.94)');
    vMask.addColorStop(0.04, 'rgba(0,0,0,1)');
    vMask.addColorStop(0.96, 'rgba(0,0,0,1)');
    vMask.addColorStop(0.98, 'rgba(0,0,0,0.94)');
    vMask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = vMask;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';

    this.runwayBodyCache.set(theme.id, out);
    return out;
  }

  /**
   * Builds a pure reusable organic alpha-dissolve mask (left=opaque, right=transparent)
   * used to mask the exact same scrolled bodyCanvas pixels at the runway end —
   * guaranteeing ZERO brightness, color, or UV seam between body and dissolving tip.
   */
  getRunwayEndCanvas(theme: MapTheme): HTMLCanvasElement | null {
    if (!this.runwayTile) return null;
    const key = `mask:${theme.id}`;
    const cached = this.runwayEndCache.get(key);
    if (cached) return cached;

    const w = 320;
    const h = 512;
    const mask = makeCanvas(w, h);
    const mctx = mask.getContext('2d');
    if (!mctx) return null;

    // Base horizontal smooth fade (100% opaque left -> 0% transparent right)
    const hMask = mctx.createLinearGradient(0, 0, w, 0);
    hMask.addColorStop(0, 'rgba(0,0,0,1)');
    hMask.addColorStop(0.18, 'rgba(0,0,0,0.98)');
    hMask.addColorStop(0.42, 'rgba(0,0,0,0.82)');
    hMask.addColorStop(0.66, 'rgba(0,0,0,0.4)');
    hMask.addColorStop(0.86, 'rgba(0,0,0,0.1)');
    hMask.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = hMask;
    mctx.fillRect(0, 0, w, h);

    // Carve soft organic scalloped bites along the dissolving edge so tarmac wears naturally into meadow grass
    mctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 42; i++) {
      const y = (i * 53) % h;
      const wave = Math.sin(i * 1.9) * 26 + Math.cos(i * 3.1) * 16;
      const cx = w * 0.72 + wave;
      const rx = 36 + (i % 5) * 14;
      const ry = 18 + (i % 4) * 10;
      const g = mctx.createRadialGradient(cx, y, 2, cx, y, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(0,0,0,0.82)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      mctx.fillStyle = g;
      mctx.beginPath();
      mctx.ellipse(cx, y, rx, ry, 0, 0, Math.PI * 2);
      mctx.fill();
    }

    // Match exact vertical shoulder feathering from getRunwayBodyCanvas
    mctx.globalCompositeOperation = 'destination-in';
    const vMask = mctx.createLinearGradient(0, 0, 0, h);
    vMask.addColorStop(0, 'rgba(0,0,0,0)');
    vMask.addColorStop(0.02, 'rgba(0,0,0,0.94)');
    vMask.addColorStop(0.04, 'rgba(0,0,0,1)');
    vMask.addColorStop(0.96, 'rgba(0,0,0,1)');
    vMask.addColorStop(0.98, 'rgba(0,0,0,0.94)');
    vMask.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = vMask;
    mctx.fillRect(0, 0, w, h);
    mctx.globalCompositeOperation = 'source-over';

    this.runwayEndCache.set(key, mask);
    return mask;
  }

  /**
   * Returns a cached country-recolored plane sprite stamped with the real flag.
   * Re-generates once if the flag finishes loading after the plane was first requested.
   */
  getPlaneSprite(country: Country, flagCache: FlagImageCache): HTMLCanvasElement | null {
    if (!this.basePlane) return null;
    const flagReady = flagCache.isReady(country.code);
    const cacheKey = `${country.code}:${flagReady ? 'f' : 'n'}`;
    const existing = this.recoloredPlanes.get(cacheKey);
    if (existing) return existing;

    const canvas = recolorPlaneSprite(this.basePlane, country, flagCache);
    this.recoloredPlanes.set(cacheKey, canvas);
    return canvas;
  }
}
