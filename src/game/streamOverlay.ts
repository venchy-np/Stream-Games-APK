import { REDEEM_META } from './redeems';
import { HudSnapshot, RedeemKind } from './types';

/**
 * Balanced 4-row layout matching the stream overlay reference:
 * Row 1: !tnt  !meteor  !speed
 * Row 2: !hoverboard  !drone
 * Row 3: !jumpboost  !shield
 * Row 4: !fly
 */
export const COMMAND_LAYOUT_ROWS: ReadonlyArray<ReadonlyArray<RedeemKind>> = [
  ['tnt', 'meteor', 'speedboost'],
  ['hoverboard', 'drone'],
  ['jumpboost', 'shield'],
  ['fly'],
];

/**
 * Groups enabled redeem commands into the balanced stream-overlay rows,
 * skipping any empty row when commands are disabled in config.
 */
export function groupCommandRows(
  enabledKinds: ReadonlyArray<RedeemKind> | null | undefined,
): RedeemKind[][] {
  if (!enabledKinds) {
    return COMMAND_LAYOUT_ROWS.map((row) => [...row]);
  }
  const enabledSet = new Set(enabledKinds);
  return COMMAND_LAYOUT_ROWS.map((row) => row.filter((kind) => enabledSet.has(kind))).filter(
    (row) => row.length > 0,
  );
}

/**
 * Browser-safe dimension helper for computing stream aspect output dimensions.
 */
export function getStreamOutputDimensions(
  resolution: string,
  aspectRatio: '16:9' | '9:16' | '1:1' = '16:9',
): { width: number; height: number } {
  const [longStr, shortStr] = resolution.split('x');
  const longSide = Math.max(Number(longStr) || 1280, Number(shortStr) || 720);
  const shortSide = Math.min(Number(longStr) || 1280, Number(shortStr) || 720);
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

  if (aspectRatio === '9:16') {
    return { width: even(shortSide), height: even(longSide) };
  }
  if (aspectRatio === '1:1') {
    return { width: even(shortSide), height: even(shortSide) };
  }
  return { width: even(longSide), height: even(shortSide) };
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Computes a center-crop rectangle (object-fit: cover) so the 3D WebGL frame
 * fills 9:16, 16:9, or 1:1 stream outputs cleanly without stretching or black bars.
 */
export function computeCoverCrop(
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): CropRect {
  const safeSrcW = Math.max(1, srcWidth);
  const safeSrcH = Math.max(1, srcHeight);
  const safeDstW = Math.max(1, dstWidth);
  const safeDstH = Math.max(1, dstHeight);

  const srcAspect = safeSrcW / safeSrcH;
  const dstAspect = safeDstW / safeDstH;

  if (srcAspect > dstAspect) {
    const sw = safeSrcH * dstAspect;
    return {
      sx: (safeSrcW - sw) * 0.5,
      sy: 0,
      sw,
      sh: safeSrcH,
    };
  }

  const sh = safeSrcW / dstAspect;
  return {
    sx: 0,
    sy: (safeSrcH - sh) * 0.5,
    sw: safeSrcW,
    sh,
  };
}

const _chipBgCache = new Map<string, string>();

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(30, 41, 59, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Darken slightly so white command text stays crisp over bright sky backgrounds
  const dr = Math.round(r * 0.48 + 18);
  const dg = Math.round(g * 0.48 + 20);
  const db = Math.round(b * 0.48 + 26);
  return `rgba(${dr}, ${dg}, ${db}, ${alpha})`;
}

export function getCommandChipBackground(accentHex: string): string {
  let cached = _chipBgCache.get(accentHex);
  if (!cached) {
    cached = hexToRgba(accentHex, 0.88);
    _chipBgCache.set(accentHex, cached);
  }
  return cached;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// Offscreen caches so expensive shadowBlur, measureText, and groupCommandRows
// only run when visible overlay values actually change (instead of 30x/sec!)
interface StaticOverlayCache {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  maxRowW: number;
  commandsBottomY: number;
}

interface ActivePillCache {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  pillW: number;
  pillH: number;
  drawX: number;
  drawY: number;
  activeCardBottom: number;
}

let _staticCache: StaticOverlayCache | null = null;
let _activePillCache: ActivePillCache | null = null;

function createOffscreen(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

/**
 * Composites the live 3D game canvas and the clean stream-output overlay
 * (Stage card, clustered commands list, active buff timers, Checkpoint toast,
 * and @username redeem splash — with ZERO UI buttons).
 */
export function drawStreamFrameOverlay(
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  gameCanvas: HTMLCanvasElement,
  hud: HudSnapshot,
  enabledKinds: ReadonlyArray<RedeemKind>,
): void {
  const crop = computeCoverCrop(gameCanvas.width, gameCanvas.height, outW, outH);
  ctx.drawImage(gameCanvas, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);

  // Scale overlay proportionally for 480p / 720p / 1080p in 9:16, 16:9, and 1:1
  const s = Math.max(0.7, Math.min(1.85, Math.min(outW, outH) / 720));
  const pad = Math.round(18 * s);

  // 1 & 2. Top-Left Stage card + clustered command list (cached on offscreen layer)
  const cardW = Math.round(192 * s);
  const cardH = Math.round(52 * s);
  const enabledKey = enabledKinds.join(',');
  const stageProgClamped = Math.max(0.06, Math.min(1, hud.stageProgress / 100));
  const staticKey = `${outW}x${outH}|${hud.stage}|${hud.stageName}|${Math.round(stageProgClamped * 100)}|${enabledKey}`;

  let maxRowW = cardW;
  let curY = pad + cardH + Math.round(10 * s);

  if (typeof document !== 'undefined') {
    if (!_staticCache || _staticCache.key !== staticKey) {
      const chipH = Math.round(25 * s);
      const chipPadX = Math.round(10 * s);
      const chipGap = Math.round(6 * s);
      const rowGap = Math.round(6 * s);
      const rows = groupCommandRows(enabledKinds);

      // Size tiny offscreen buffer just large enough for top-left card + shadow + commands
      const bufW = Math.min(outW, Math.max(Math.round(360 * s), pad * 2 + cardW + Math.round(120 * s)));
      const bufH = Math.min(outH, pad + cardH + Math.round(24 * s) + rows.length * (chipH + rowGap) + Math.round(24 * s));

      let off = _staticCache;
      if (!off) {
        const created = createOffscreen(bufW, bufH);
        if (created) {
          off = { key: '', canvas: created.canvas, ctx: created.ctx, maxRowW: cardW, commandsBottomY: curY };
          _staticCache = off;
        }
      } else {
        if (off.canvas.width !== bufW || off.canvas.height !== bufH) {
          off.canvas.width = bufW;
          off.canvas.height = bufH;
        } else {
          off.ctx.clearRect(0, 0, bufW, bufH);
        }
      }

      if (off) {
        const oc = off.ctx;
        oc.save();
        oc.shadowColor = 'rgba(18, 52, 112, 0.18)';
        oc.shadowBlur = 14 * s;
        oc.shadowOffsetY = 4 * s;
        drawRoundedRect(oc, pad, pad, cardW, cardH, 12 * s);
        oc.fillStyle = 'rgba(255, 255, 255, 0.93)';
        oc.fill();
        oc.restore();

        drawRoundedRect(oc, pad, pad, cardW, cardH, 12 * s);
        oc.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        oc.lineWidth = Math.max(1, 1.5 * s);
        oc.stroke();

        oc.textBaseline = 'alphabetic';
        oc.textAlign = 'left';
        oc.fillStyle = '#4d6a99';
        oc.font = `700 ${Math.round(11 * s)}px system-ui, -apple-system, sans-serif`;
        oc.fillText('STAGE', pad + 12 * s, pad + 24 * s);

        oc.fillStyle = '#13284d';
        oc.font = `800 ${Math.round(19 * s)}px system-ui, -apple-system, sans-serif`;
        oc.fillText(String(hud.stage), pad + 56 * s, pad + 25 * s);

        oc.textAlign = 'right';
        oc.fillStyle = '#476391';
        oc.font = `600 ${Math.round(11 * s)}px system-ui, -apple-system, sans-serif`;
        const maxNameLen = 14;
        const stageName =
          hud.stageName.length > maxNameLen
            ? `${hud.stageName.slice(0, maxNameLen - 1)}…`
            : hud.stageName;
        oc.fillText(stageName, pad + cardW - 12 * s, pad + 24 * s);

        const barX = pad + 12 * s;
        const barY = pad + cardH - 15 * s;
        const barW = cardW - 24 * s;
        const barH = Math.round(6 * s);
        drawRoundedRect(oc, barX, barY, barW, barH, barH * 0.5);
        oc.fillStyle = '#dce8fa';
        oc.fill();

        drawRoundedRect(oc, barX, barY, barW * stageProgClamped, barH, barH * 0.5);
        oc.fillStyle = '#2072ff';
        oc.fill();

        let localY = pad + cardH + Math.round(10 * s);
        oc.font = `700 ${Math.round(11.5 * s)}px system-ui, -apple-system, sans-serif`;
        oc.textBaseline = 'middle';

        const rowWidths = rows.map((row) => {
          const widths = row.map(
            (kind) => Math.ceil(oc.measureText(REDEEM_META[kind].command).width) + chipPadX * 2,
          );
          const total = widths.reduce((sum, w) => sum + w, 0) + chipGap * Math.max(0, row.length - 1);
          return { widths, total };
        });
        const localMaxRowW = Math.max(cardW, ...rowWidths.map((r) => r.total));

        rows.forEach((row, rIdx) => {
          const { widths, total } = rowWidths[rIdx];
          let curX = pad + Math.round((localMaxRowW - total) * 0.5);

          row.forEach((kind, cIdx) => {
            const meta = REDEEM_META[kind];
            const w = widths[cIdx];

            drawRoundedRect(oc, curX, localY, w, chipH, Math.round(8 * s));
            oc.fillStyle = getCommandChipBackground(meta.accentColor);
            oc.fill();
            oc.strokeStyle = 'rgba(255, 255, 255, 0.24)';
            oc.lineWidth = Math.max(1, s);
            oc.stroke();

            oc.fillStyle = '#ffffff';
            oc.textAlign = 'center';
            oc.fillText(meta.command, curX + w * 0.5, localY + chipH * 0.5 + 0.5 * s);

            curX += w + chipGap;
          });

          localY += chipH + rowGap;
        });

        off.key = staticKey;
        off.maxRowW = localMaxRowW;
        off.commandsBottomY = localY;
      }
    }

    if (_staticCache) {
      ctx.drawImage(_staticCache.canvas, 0, 0);
      maxRowW = _staticCache.maxRowW;
      curY = _staticCache.commandsBottomY;
    }
  }

  // 3. Active buff timers below commands (if any)
  const buffs: Array<{ label: string; secs: number; color: string }> = [];
  if (hud.speedBoostRemaining > 0) buffs.push({ label: 'SPEED', secs: hud.speedBoostRemaining, color: '#06b6d4' });
  if (hud.hoverBoardRemaining > 0) buffs.push({ label: 'HOVERBOARD', secs: hud.hoverBoardRemaining, color: '#0284c7' });
  if (hud.jumpBoostRemaining > 0) buffs.push({ label: 'JUMP BOOST', secs: hud.jumpBoostRemaining, color: '#16a34a' });
  if (hud.shieldRemaining > 0) buffs.push({ label: 'SHIELD', secs: hud.shieldRemaining, color: '#7c3aed' });
  if (hud.flyRemaining > 0) buffs.push({ label: 'FLY', secs: hud.flyRemaining, color: '#f59e0b' });

  if (buffs.length > 0) {
    let bx = pad;
    let by = curY + Math.round(6 * s);
    const bh = Math.round(20 * s);
    ctx.font = `700 ${Math.round(10 * s)}px system-ui, -apple-system, sans-serif`;
    buffs.forEach((b) => {
      const text = `${b.label} ${b.secs.toFixed(1)}s`;
      const bw = Math.ceil(ctx.measureText(text).width) + Math.round(22 * s);
      if (bx + bw > outW - pad) {
        bx = pad;
        by += bh + Math.round(4 * s);
      }
      drawRoundedRect(ctx, bx, by, bw, bh, Math.round(7 * s));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(bx + Math.round(9 * s), by + bh * 0.5, Math.round(3.2 * s), 0, Math.PI * 2);
      ctx.fillStyle = b.color;
      ctx.fill();

      ctx.fillStyle = '#13284d';
      ctx.textAlign = 'left';
      ctx.fillText(text, bx + Math.round(16 * s), by + bh * 0.5 + 0.5 * s);
      bx += bw + Math.round(5 * s);
    });
  }

  // 3b. Top-Right Most Active user pill card (cached on tiny offscreen canvas)
  let activeCardBottom = pad;
  if (hud.mostActiveUser && typeof document !== 'undefined') {
    const activeName = hud.mostActiveUser.username.startsWith('@')
      ? hud.mostActiveUser.username
      : `@${hud.mostActiveUser.username}`;
    const pillKey = `${outW}x${outH}|${activeName}`;

    if (!_activePillCache || _activePillCache.key !== pillKey) {
      const labelLine = 'Most Active:';
      ctx.font = `700 ${Math.round(12 * s)}px system-ui, -apple-system, sans-serif`;
      const nameW = ctx.measureText(activeName).width;
      ctx.font = `600 ${Math.round(10 * s)}px system-ui, -apple-system, sans-serif`;
      const labelW = ctx.measureText(labelLine).width + Math.round(14 * s);

      const avatarD = Math.round(34 * s);
      const pillPad = Math.round(5 * s);
      const pillH = avatarD + pillPad * 2;
      const pillW = Math.min(
        Math.max(Math.round(140 * s), Math.max(nameW, labelW) + avatarD + Math.round(30 * s)),
        Math.round(210 * s),
      );
      const shadowPad = Math.ceil(22 * s);
      const bufW = pillW + shadowPad * 2;
      const bufH = pillH + shadowPad * 2;

      let off = _activePillCache;
      if (!off) {
        const created = createOffscreen(bufW, bufH);
        if (created) {
          off = {
            key: '',
            canvas: created.canvas,
            ctx: created.ctx,
            pillW,
            pillH,
            drawX: outW - pillW - pad - shadowPad,
            drawY: pad - shadowPad,
            activeCardBottom: pad + pillH,
          };
          _activePillCache = off;
        }
      } else {
        if (off.canvas.width !== bufW || off.canvas.height !== bufH) {
          off.canvas.width = bufW;
          off.canvas.height = bufH;
        } else {
          off.ctx.clearRect(0, 0, bufW, bufH);
        }
      }

      if (off) {
        const oc = off.ctx;
        const pillX = shadowPad;
        const pillY = shadowPad;

        oc.save();
        oc.shadowColor = 'rgba(12, 24, 48, 0.32)';
        oc.shadowBlur = 16 * s;
        oc.shadowOffsetY = 5 * s;
        drawRoundedRect(oc, pillX, pillY, pillW, pillH, pillH * 0.5);
        oc.fillStyle = 'rgba(24, 33, 48, 0.92)';
        oc.fill();
        oc.restore();

        drawRoundedRect(oc, pillX, pillY, pillW, pillH, pillH * 0.5);
        oc.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        oc.lineWidth = Math.max(1, 1.1 * s);
        oc.stroke();

        // Circular avatar badge
        const avX = pillX + pillPad + avatarD * 0.5;
        const avY = pillY + pillH * 0.5;
        const avR = avatarD * 0.5;
        oc.save();
        oc.beginPath();
        oc.arc(avX, avY, avR, 0, Math.PI * 2);
        oc.clip();
        oc.fillStyle = '#181f2c';
        oc.fillRect(avX - avR, avY - avR, avatarD, avatarD);
        // Blocky character silhouette + shades
        oc.fillStyle = '#0f172a';
        oc.beginPath();
        oc.arc(avX, avY + avR * 0.95, avR * 0.72, Math.PI, 0);
        oc.fill();
        oc.fillStyle = '#e5c8b0';
        drawRoundedRect(oc, avX - avR * 0.44, avY - avR * 0.48, avR * 0.88, avR * 0.92, avR * 0.25);
        oc.fill();
        oc.fillStyle = '#1e2430';
        drawRoundedRect(oc, avX - avR * 0.48, avY - avR * 0.58, avR * 0.96, avR * 0.42, avR * 0.22);
        oc.fill();
        oc.fillStyle = '#1f1638';
        oc.fillRect(avX - avR * 0.4, avY - avR * 0.16, avR * 0.34, avR * 0.24);
        oc.fillRect(avX + avR * 0.06, avY - avR * 0.16, avR * 0.34, avR * 0.24);
        oc.restore();

        oc.beginPath();
        oc.arc(avX, avY, avR, 0, Math.PI * 2);
        oc.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        oc.lineWidth = Math.max(1, s);
        oc.stroke();

        // Flame dot + "Most Active:" label
        const textX = pillX + pillPad + avatarD + Math.round(9 * s);
        const fx = textX + Math.round(4.5 * s);
        const fy = pillY + Math.round(15 * s);
        oc.beginPath();
        oc.arc(fx, fy, Math.round(4.2 * s), 0, Math.PI * 2);
        oc.fillStyle = '#ff6a13';
        oc.fill();
        oc.beginPath();
        oc.arc(fx, fy + Math.round(1 * s), Math.round(2.1 * s), 0, Math.PI * 2);
        oc.fillStyle = '#ffd34d';
        oc.fill();

        oc.textAlign = 'left';
        oc.textBaseline = 'middle';
        oc.fillStyle = 'rgba(255, 255, 255, 0.8)';
        oc.font = `600 ${Math.round(10 * s)}px system-ui, -apple-system, sans-serif`;
        oc.fillText(labelLine, textX + Math.round(13 * s), fy);

        const maxChars = 16;
        const clippedName =
          activeName.length > maxChars ? `${activeName.slice(0, maxChars - 1)}…` : activeName;
        oc.fillStyle = '#ffffff';
        oc.font = `700 ${Math.round(12 * s)}px system-ui, -apple-system, sans-serif`;
        oc.fillText(clippedName, textX, pillY + Math.round(29.5 * s));

        off.key = pillKey;
        off.pillW = pillW;
        off.pillH = pillH;
        off.drawX = outW - pillW - pad - shadowPad;
        off.drawY = pad - shadowPad;
        off.activeCardBottom = pad + pillH;
      }
    }

    if (_activePillCache) {
      ctx.drawImage(_activePillCache.canvas, _activePillCache.drawX, _activePillCache.drawY);
      activeCardBottom = _activePillCache.activeCardBottom;
    }
  }

  // 4. Checkpoint toast (positioned cleanly beside Stage/Commands and below Most Active on portrait)
  if (hud.checkpointToast) {
    const labelTop = 'CHECKPOINT REACHED';
    const labelMain = `Stage ${hud.checkpointToast.stage}: ${hud.checkpointToast.name}`;
    ctx.font = `800 ${Math.round(16 * s)}px system-ui, -apple-system, sans-serif`;
    const mainW = ctx.measureText(labelMain).width;
    const toastW = Math.min(outW - pad * 2, Math.max(Math.round(210 * s), mainW + Math.round(40 * s)));
    const toastH = Math.round(58 * s);
    const toastX =
      outW > outH
        ? Math.round((outW - toastW) * 0.5)
        : Math.max(pad + maxRowW + Math.round(12 * s), outW - toastW - pad);
    const toastY = outW > outH ? pad : hud.mostActiveUser ? activeCardBottom + Math.round(10 * s) : pad + Math.round(24 * s);

    ctx.save();
    ctx.shadowColor = 'rgba(16, 66, 42, 0.28)';
    ctx.shadowBlur = 18 * s;
    ctx.shadowOffsetY = 6 * s;
    drawRoundedRect(ctx, toastX, toastY, toastW, toastH, Math.round(14 * s));
    ctx.fillStyle = '#25c95d';
    ctx.fill();
    ctx.restore();

    drawRoundedRect(ctx, toastX, toastY, toastW, toastH, Math.round(14 * s));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, 2.2 * s);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.font = `700 ${Math.round(10 * s)}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(labelTop, toastX + toastW * 0.5, toastY + Math.round(18 * s));

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(16 * s)}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(labelMain, toastX + toastW * 0.5, toastY + Math.round(39 * s));
  }

  // 5. Compact @username Redeem Splash banner on right edge
  if (hud.activeRedeemToast) {
    const meta = REDEEM_META[hud.activeRedeemToast.kind];
    const user = hud.activeRedeemToast.username.startsWith('@')
      ? hud.activeRedeemToast.username
      : `@${hud.activeRedeemToast.username}`;
    const line2 = `redeemed ${meta.label}`;
    ctx.font = `700 ${Math.round(11 * s)}px system-ui, -apple-system, sans-serif`;
    const w1 = ctx.measureText(user).width;
    const w2 = ctx.measureText(line2).width;
    const splashW = Math.min(outW - pad * 2, Math.max(w1, w2) + Math.round(38 * s));
    const splashH = Math.round(42 * s);
    const splashX = outW - splashW - pad;
    const splashY = Math.round(outH * 0.26);

    ctx.save();
    ctx.shadowColor = 'rgba(12, 24, 48, 0.32)';
    ctx.shadowBlur = 14 * s;
    ctx.shadowOffsetY = 5 * s;
    drawRoundedRect(ctx, splashX, splashY, splashW, splashH, Math.round(11 * s));
    ctx.fillStyle = 'rgba(24, 33, 48, 0.92)';
    ctx.fill();
    ctx.restore();

    drawRoundedRect(ctx, splashX, splashY, splashW, splashH, Math.round(11 * s));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = Math.max(1, 1.1 * s);
    ctx.stroke();

    // Accent dot icon
    ctx.beginPath();
    ctx.arc(splashX + Math.round(15 * s), splashY + splashH * 0.5, Math.round(5.5 * s), 0, Math.PI * 2);
    ctx.fillStyle = meta.accentColor;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(11 * s)}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(user, splashX + Math.round(28 * s), splashY + Math.round(15 * s));

    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.font = `600 ${Math.round(10.5 * s)}px system-ui, -apple-system, sans-serif`;
    const prefix = 'redeemed ';
    ctx.fillText(prefix, splashX + Math.round(28 * s), splashY + Math.round(29 * s));
    const pw = ctx.measureText(prefix).width;
    ctx.fillStyle = meta.accentColor;
    ctx.font = `800 ${Math.round(10.5 * s)}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(meta.label, splashX + Math.round(28 * s) + pw, splashY + Math.round(29 * s));
  }
}
