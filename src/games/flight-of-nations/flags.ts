/**
 * Local SVG flag cache backed by ./flags/<code>.svg (bundled from flag-icons).
 * Eagerly preloads ALL 75 flags at startup and rasterizes each SVG ONCE onto a crisp
 * offscreen 56x40 bitmap canvas so newly added planes NEVER show blank flags.
 */
export class FlagImageCache {
  private images = new Map<string, HTMLImageElement>();
  private bitmaps = new Map<string, HTMLCanvasElement>();

  getFlagUrl(code: string): string {
    return `./flags/${code.toLowerCase()}.svg`;
  }

  isReady(code: string): boolean {
    const key = code.toLowerCase();
    if (this.bitmaps.has(key)) return true;
    return this.getBitmap(code) !== null;
  }

  preload(codes: string[]): void {
    for (const code of codes) {
      this.getBitmap(code);
    }
  }

  private rasterizeImage(key: string, img: HTMLImageElement): HTMLCanvasElement | null {
    if (!img.complete || img.naturalWidth === 0) return null;
    const bw = 56;
    const bh = 40;
    const r = 5;
    const c = document.createElement('canvas');
    c.width = bw;
    c.height = bh;
    const bctx = c.getContext('2d');
    if (!bctx) return null;

    bctx.beginPath();
    bctx.roundRect(0.5, 0.5, bw - 1, bh - 1, r);
    bctx.clip();
    bctx.drawImage(img, 0, 0, bw, bh);

    bctx.strokeStyle = 'rgba(18, 12, 28, 0.65)';
    bctx.lineWidth = 2;
    bctx.beginPath();
    bctx.roundRect(1, 1, bw - 2, bh - 2, r);
    bctx.stroke();

    this.bitmaps.set(key, c);
    return c;
  }

  private getBitmap(code: string): HTMLCanvasElement | null {
    const key = code.toLowerCase();
    const cached = this.bitmaps.get(key);
    if (cached) return cached;

    let img = this.images.get(key);
    if (!img) {
      if (typeof Image === 'undefined') return null;
      img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (!this.bitmaps.has(key)) {
          this.rasterizeImage(key, img!);
        }
      };
      img.src = this.getFlagUrl(key);
      this.images.set(key, img);
    }

    return this.rasterizeImage(key, img);
  }

  drawFlag(
    ctx: CanvasRenderingContext2D,
    code: string,
    x: number,
    y: number,
    w: number,
    h: number,
    radius = 2,
    fallbackColor?: string,
    fallbackStripe?: string,
  ): boolean {
    const bmp = this.getBitmap(code);
    if (!bmp) {
      // Crisp colored pennant fallback only during sub-second initial decode (never blank white!)
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      ctx.clip();
      ctx.fillStyle = fallbackColor ?? '#3b82f6';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = fallbackStripe ?? '#facc15';
      ctx.fillRect(x, y + h * 0.36, w, h * 0.28);
      ctx.restore();
      return false;
    }

    ctx.drawImage(bmp, x, y, w, h);
    return true;
  }
}

export function getFlagSrc(code: string): string {
  return `./flags/${code.toLowerCase()}.svg`;
}
