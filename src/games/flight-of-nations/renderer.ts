import { GameAssetCache } from './assets';
import { COUNTRIES, COUNTRY_BY_CODE } from './countries';
import { FlagImageCache } from './flags';
import type { MapTheme } from './rules';
import { PlaneSpriteCache } from './sprites';
import type { OvertakeClip, PlaneSnapshot, RaceFrameSnapshot } from './types';

export interface ActivePlaneRenderData {
  code: string;
  name: string;
  flag: string;
  color: string;
  stripeColor: string;
  lane: number; // 0 (top) .. 1 (bottom), smoothly animated
  laneNumber: number; // 1..N
  x: number; // world meters
  y: number; // altitude above lane ground
  pitch: number; // radians
  speed: number;
  propPhase: number;
  crashed: boolean;
  crashElapsedSec: number; // time since crash (removed after 1.05s)
  smokeIntensity: number;
  voteFlash: number;
  joinHighlight: number; // 0..1 highlight glow when joining slot
  opacity: number; // 0..1 for smooth join/remove fade
  votes: number;
  isTop5: boolean;
  isWinner: boolean;
  isLeader: boolean;
}

export interface ActiveCrashEffect {
  x: number;
  y: number;
  lane: number;
  elapsed: number; // 0 .. 1.0s
  duration: number;
  scale: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  lane: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  kind: 'smoke' | 'darkSmoke' | 'fire' | 'spark' | 'shard' | 'confetti' | 'screenConfetti';
  rotation: number;
  vRot: number;
}

export interface CameraState {
  centerX: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
}

export interface RenderSceneInput {
  width: number;
  height: number;
  timeSec: number;
  phase: 'vote' | 'join' | 'points' | 'race' | 'end';
  raceTimeSec: number;
  gridBlend: number; // 1 in vote/join/points, smoothly eases to 0 during takeoff
  effectivePlaneCount: number;
  mapTheme: MapTheme;
  camera: CameraState;
  planes: ActivePlaneRenderData[];
  crashEffects: ActiveCrashEffect[];
  particles: Particle[];
  clips: OvertakeClip[];
  sampleFrameAt: (raceTime: number) => RaceFrameSnapshot | null;
}

const INK = '#211626';
const HUD_TOP_CLEAR_FRAC = 0.14; // Top bar + Top 5 box stay completely clear above lanes
const BANNER_HEIGHT_PX = 38; // strictly <= 40px as requested
const assetCache = new GameAssetCache();
const fallbackSprites = new PlaneSpriteCache();
const flagCache = new FlagImageCache();

// Reusable scratch buffers to eliminate hot-path per-frame allocations
const sortedPlaneBuffer: ActivePlaneRenderData[] = [];
const waveOffsetsBuffer: number[] = [0, 0, 0, 0, 0, 0, 0];
let allFlagsPreloaded = false;

export function preloadAllFlags(): void {
  if (allFlagsPreloaded || typeof Image === 'undefined') return;
  allFlagsPreloaded = true;
  flagCache.preload(COUNTRIES.map((c) => c.code));
}

/**
 * Helper to determine grid column count so Vote/Join fills both width and height cleanly.
 */
export function computeVoteGridLayout(count: number): { cols: number; rows: number } {
  if (count <= 24) return { cols: 2, rows: Math.max(1, Math.ceil(count / 2)) };
  if (count <= 60) return { cols: 3, rows: Math.max(1, Math.ceil(count / 3)) };
  return { cols: 4, rows: Math.max(1, Math.ceil(count / 4)) };
}

/**
 * Draws a seamlessly tiled horizontal canvas layer scrolling strictly zoom-independently.
 */
function blitSeamlessParallax(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  vx: number,
  vy: number,
  vw: number,
  targetH: number,
  scrollPx: number,
  anchorBottom = false,
): void {
  const aspect = layer.width / Math.max(1, layer.height);
  const drawW = targetH * aspect;
  if (drawW <= 2) return;

  const offset = ((scrollPx % drawW) + drawW) % drawW;
  const startX = vx - offset;
  const drawY = anchorBottom ? vy : vy;

  for (let x = startX; x < vx + vw + 2; x += drawW) {
    ctx.drawImage(layer, x, drawY, drawW + 1, targetH);
  }
}

/**
 * Draws the 3 pre-rendered offscreen parallax layers (far sunset, mid cliff/watchtower, near meadow grass).
 * Zero per-frame procedural shapes once assets finish decoding.
 */
function drawParallaxWorld(
  ctx: CanvasRenderingContext2D,
  vx: number,
  vy: number,
  vw: number,
  vh: number,
  cameraCenterX: number,
  horizonY: number,
  timeSec: number,
  mapTheme: MapTheme,
  includeMidLayer = true,
): void {
  const far = assetCache.getThemedLayer('far', mapTheme);
  const mid = assetCache.getThemedLayer('mid', mapTheme);
  const near = assetCache.getThemedLayer('near', mapTheme);

  if (!far || !near) {
    // Brief warm fallback gradient during the first few milliseconds before JPGs finish loading
    const sky = ctx.createLinearGradient(0, vy, 0, horizonY);
    sky.addColorStop(0, '#2f65d9');
    sky.addColorStop(0.58, '#a17eb8');
    sky.addColorStop(1, '#ffcf8f');
    ctx.fillStyle = sky;
    ctx.fillRect(vx, vy, vw, Math.max(0, horizonY - vy + 8));

    const grass = ctx.createLinearGradient(0, horizonY, 0, vy + vh);
    grass.addColorStop(0, mapTheme.grassTop);
    grass.addColorStop(1, mapTheme.grassBot);
    ctx.fillStyle = grass;
    ctx.fillRect(vx, horizonY, vw, Math.max(0, vy + vh - horizonY + 4));
    return;
  }

  // Layer 1 (Far): sunset sky, sunlit clouds, distant lavender mountains (zoom-independent slow drift)
  const farH = Math.max(120, horizonY - vy + 36);
  blitSeamlessParallax(ctx, far, vx, vy, vw, farH, cameraCenterX * 0.1 + timeSec * 4.5);

  // Layer 2 (Mid): sandstone cliff, watchtower, pines & rolling sunlit hills
  if (includeMidLayer && mid) {
    const midH = Math.min(vh * 0.48, farH * 1.24);
    const midTop = horizonY - midH * 0.62;
    blitSeamlessParallax(ctx, mid, vx, midTop, vw, midH, cameraCenterX * 0.26);
  }

  // Layer 3 (Near): rolling bright painted grass, bushes, mossy rocks & wildflowers.
  // Keep solid fallback backing safely BELOW the painted grass skyline so ZERO flat horizontal band ever cuts across the cliffs!
  const meadowTop = includeMidLayer ? horizonY - 12 : horizonY - 4;
  const meadowH = Math.max(120, vy + vh - meadowTop + 28);
  const opaqueFillTop = Math.min(vy + vh, meadowTop + meadowH * 0.28);
  const baseGrass = ctx.createLinearGradient(0, opaqueFillTop, 0, vy + vh + 8);
  baseGrass.addColorStop(0, mapTheme.grassMid);
  baseGrass.addColorStop(1, mapTheme.grassBot);
  ctx.fillStyle = baseGrass;
  ctx.fillRect(vx, opaqueFillTop, vw, Math.max(0, vy + vh - opaqueFillTop + 8));

  blitSeamlessParallax(ctx, near, vx, meadowTop, vw, meadowH, cameraCenterX * 0.68);
}

/**
 * Computes lane vertical bounds keeping the top clear for HUD bar + Top 5 strip.
 */
function getRaceLaneBounds(
  topY: number,
  mainHeight: number,
  fullHeight: number,
): { laneTopY: number; laneBottomY: number; bandH: number } {
  const horizonY = Math.max(fullHeight * HUD_TOP_CLEAR_FRAC + 10, mainHeight * 0.25);
  const laneTopY = topY + horizonY + 28;
  const laneBottomY = topY + mainHeight - 28;
  const bandH = Math.max(120, laneBottomY - laneTopY);
  return { laneTopY, laneBottomY, bandH };
}

function laneGeometry(
  lane: number,
  topY: number,
  mainHeight: number,
  fullHeight: number,
  planeCount: number,
): { groundY: number; scale: number } {
  const { laneTopY, bandH } = getRaceLaneBounds(topY, mainHeight, fullHeight);
  const t = Math.max(0, Math.min(1, lane));
  const groundY = laneTopY + t * bandH;
  const laneStep = bandH / Math.max(1, planeCount - 1);
  // Keep at least one plane-height between adjacent lane centers while still reading big & bold
  const countScale = Math.max(0.46, Math.min(1.0, Math.sqrt(20 / Math.max(20, planeCount))));
  const maxForSpacing = Math.max(0.28, Math.min(0.82, laneStep / 58));
  const baseScale = (0.56 + t * 0.22) * countScale;
  const scale = Math.min(baseScale, Math.max(0.32, maxForSpacing * 1.15));
  return { groundY, scale };
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fillStyle: string,
  strokeStyle = 'rgba(22, 14, 32, 0.92)',
  lineWidth = 2.6,
): void {
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fillStyle;
  ctx.fillText(text, x, y);
}

/**
 * Draws the trailing towed banner flag behind the plane matching the reference rig:
 * angled tail tow-boom -> horizontal connector -> V-bridle wires -> vertical spreader bar
 * -> gently waving country flag banner (drawn via vertical cloth strips for realistic ripple).
 */
function drawTowedBannerFlag(
  ctx: CanvasRenderingContext2D,
  code: string,
  drawW: number,
  drawH: number,
  scale: number,
  timeSec: number,
  waveSeed: number,
  fallbackColor?: string,
  fallbackStripe?: string,
): void {
  // Plane faces RIGHT so tow rig extends UP and BACK (LEFT) from the tail fuselage
  const boomBaseX = -drawW * 0.24;
  const boomBaseY = -drawH * 0.04;
  const pivotX = -drawW * 0.38;
  const pivotY = -drawH * 0.34;
  const strutEndX = -drawW * 0.49;
  const strutEndY = pivotY;

  const poleX = -drawW * 0.6;
  const bannerH = Math.max(12, drawH * 0.68);
  const bannerW = Math.max(20, bannerH * 1.5);
  const poleTopY = pivotY - bannerH * 0.46;
  const poleBotY = pivotY + bannerH * 0.54;

  const rigColor = '#334155';
  const lineW = Math.max(1.1, 2.4 * scale);

  // Heavy angled tow boom rising from upper tail fuselage
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = lineW + 1.4;
  ctx.beginPath();
  ctx.moveTo(boomBaseX, boomBaseY);
  ctx.lineTo(pivotX, pivotY);
  ctx.stroke();

  ctx.strokeStyle = rigColor;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.moveTo(boomBaseX, boomBaseY);
  ctx.lineTo(pivotX, pivotY);
  ctx.stroke();

  // Joint hub dot
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(pivotX, pivotY, Math.max(1.6, 2.8 * scale), 0, Math.PI * 2);
  ctx.fill();

  // Horizontal strut + V-bridle wires to vertical spreader pole
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(0.9, 1.5 * scale);
  ctx.beginPath();
  ctx.moveTo(pivotX, pivotY);
  ctx.lineTo(strutEndX, strutEndY);
  ctx.lineTo(poleX, poleTopY);
  ctx.moveTo(strutEndX, strutEndY);
  ctx.lineTo(poleX, poleBotY);
  ctx.stroke();

  // Vertical dark spreader pole
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = Math.max(1.2, 2.2 * scale);
  ctx.beginPath();
  ctx.moveTo(poleX, poleTopY - 1);
  ctx.lineTo(poleX, poleBotY + 1);
  ctx.stroke();

  // Waving country flag banner trailing LEFT of the vertical spreader bar
  const flagLeftX = poleX - bannerW;
  const strips = scale > 0.55 ? 6 : 3;
  const amp = Math.max(1.0, bannerH * 0.08);
  const flagTopY = poleTopY + (poleBotY - poleTopY - bannerH) * 0.5;
  const stripW = bannerW / strips;

  // Compute wave offsets into reusable scratch buffer (zero per-frame array allocation)
  const offsets = waveOffsetsBuffer;
  for (let i = 0; i <= strips; i++) {
    const tFromPole = (strips - i) / strips; // 0 at pole (right), 1 at free edge (left)
    offsets[i] = Math.sin(timeSec * 8.2 + waveSeed + tFromPole * 3.8) * amp * Math.pow(tFromPole, 0.9);
  }

  // First draw solid crisp silhouette backdrop with subtle swallowtail ribbon notch on trailing left edge
  const notchDepth = bannerW * 0.1;
  ctx.beginPath();
  ctx.moveTo(poleX, flagTopY + offsets[strips]);
  for (let i = strips - 1; i >= 0; i--) {
    ctx.lineTo(flagLeftX + i * stripW, flagTopY + offsets[i]);
  }
  ctx.lineTo(flagLeftX + notchDepth, flagTopY + bannerH * 0.5 + offsets[0]);
  for (let i = 0; i <= strips; i++) {
    ctx.lineTo(flagLeftX + i * stripW, flagTopY + bannerH + offsets[i]);
  }
  ctx.closePath();

  ctx.save();
  ctx.clip();

  // Paint crisp white cloth base so partial/alpha flags always pop brightly
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(flagLeftX - 2, flagTopY - amp - 2, bannerW + 4, bannerH + amp * 2 + 4);

  // Draw the country's real flag in softly offset vertical strips for realistic fabric ripple
  const drawStrip = (idx: number) => {
    const sx = flagLeftX + idx * stripW;
    const midOff = (offsets[idx] + offsets[idx + 1]) * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx - 0.6, flagTopY + Math.min(offsets[idx], offsets[idx + 1]) - 1, stripW + 1.2, bannerH + amp + 2);
    ctx.clip();
    flagCache.drawFlag(ctx, code, flagLeftX, flagTopY + midOff, bannerW, bannerH, 0, fallbackColor, fallbackStripe);
    // Subtle sunlit cloth fold sheen/shadow alternating across wave phase
    const slope = offsets[idx + 1] - offsets[idx];
    if (slope > 0.1) {
      ctx.fillStyle = `rgba(15, 23, 42, ${Math.min(0.18, slope * 0.055)})`;
      ctx.fillRect(sx - 0.5, flagTopY + midOff - 1, stripW + 1, bannerH + 2);
    } else if (slope < -0.1) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.22, -slope * 0.065)})`;
      ctx.fillRect(sx - 0.5, flagTopY + midOff - 1, stripW + 1, bannerH + 2);
    }
    ctx.restore();
  };

  for (let i = 0; i < strips; i++) {
    drawStrip(i);
  }
  ctx.restore();

  // Crisp dark comic outline around waving banner silhouette
  ctx.strokeStyle = 'rgba(22, 16, 32, 0.85)';
  ctx.lineWidth = Math.max(0.9, 1.45 * scale);
  ctx.beginPath();
  ctx.moveTo(poleX, flagTopY + offsets[strips]);
  for (let i = strips - 1; i >= 0; i--) {
    ctx.lineTo(flagLeftX + i * stripW, flagTopY + offsets[i]);
  }
  ctx.lineTo(flagLeftX + notchDepth, flagTopY + bannerH * 0.5 + offsets[0]);
  for (let i = 0; i <= strips; i++) {
    ctx.lineTo(flagLeftX + i * stripW, flagTopY + bannerH + offsets[i]);
  }
  ctx.closePath();
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws the single cached plane sprite (recolored per country, NO military insignia)
 * towing a waving country flag banner matching the attached tow-rig reference,
 * plus one of the 4 cached blurred propeller rotation frames, speed lines, and dust trail.
 */
function drawPlaneSprite(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  groundY: number,
  altitudePx: number,
  scale: number,
  plane: {
    code: string;
    name: string;
    color: string;
    stripeColor: string;
    pitch: number;
    propPhase: number;
    speed: number;
    crashed: boolean;
    joinHighlight?: number;
    voteFlash?: number;
    isLeader?: boolean;
    isWinner?: boolean;
    opacity?: number;
  },
  showSpeedLines: boolean,
  showTowedFlag = true,
  timeSec = 0,
): void {
  const alpha = plane.opacity !== undefined ? Math.max(0, Math.min(1, plane.opacity)) : 1;
  if (alpha <= 0.01 || plane.crashed) return;

  const country = COUNTRY_BY_CODE.get(plane.code);
  const planeY = groundY - altitudePx;
  const drawW = 98 * scale;
  const drawH = drawW / assetCache.planeMetrics.aspect;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Grounded contact shadow directly beneath plane fuselage (never detached far away)
  const altRatio = Math.max(0.38, 1 - altitudePx / 120);
  ctx.fillStyle = `rgba(22, 16, 30, ${0.24 * altRatio})`;
  ctx.beginPath();
  ctx.ellipse(screenX - 2 * scale, groundY + 2, drawW * 0.34 * altRatio, Math.max(2.5, drawH * 0.08 * altRatio), 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle dynamic speed lines & soft wheel/wingtip dust streaks behind moving planes
  if (showSpeedLines && plane.speed > 20) {
    ctx.save();
    ctx.translate(screenX, planeY);
    ctx.rotate(plane.pitch);

    const trailLen = Math.min(82 * scale, (22 + plane.speed * 0.3) * scale);
    const dustGrad = ctx.createLinearGradient(-drawW * 0.25, 0, -drawW * 0.35 - trailLen, 0);
    dustGrad.addColorStop(0, 'rgba(255, 250, 232, 0.36)');
    dustGrad.addColorStop(1, 'rgba(255, 250, 232, 0)');
    ctx.fillStyle = dustGrad;
    ctx.beginPath();
    ctx.moveTo(-drawW * 0.16, drawH * 0.18);
    ctx.lineTo(-drawW * 0.28 - trailLen, drawH * 0.08);
    ctx.lineTo(-drawW * 0.28 - trailLen, drawH * 0.28);
    ctx.lineTo(-drawW * 0.16, drawH * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(screenX, planeY);
  ctx.rotate(plane.pitch);

  // Draw waving towed country flag banner behind the plane before fuselage overlap
  if (showTowedFlag) {
    const seed = plane.code.charCodeAt(0) * 0.7 + (plane.code.charCodeAt(1) || 0) * 1.3;
    drawTowedBannerFlag(
      ctx,
      plane.code,
      drawW,
      drawH,
      scale,
      timeSec,
      seed,
      plane.color,
      plane.stripeColor,
    );
  }

  // Join highlight halo when a new plane flies in from left
  if (plane.joinHighlight && plane.joinHighlight > 0.04) {
    const r = drawW * (0.56 + (1 - plane.joinHighlight) * 0.24);
    ctx.strokeStyle = `rgba(56, 189, 248, ${plane.joinHighlight * 0.92})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Vote flash glow
  if (plane.voteFlash && plane.voteFlash > 0.02) {
    ctx.fillStyle = `rgba(250, 204, 21, ${plane.voteFlash * 0.65})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, drawW * 0.58, drawH * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const cachedSprite = country ? assetCache.getPlaneSprite(country, flagCache) : null;
  if (cachedSprite) {
    ctx.drawImage(cachedSprite, -drawW / 2, -drawH / 2, drawW, drawH);

    // 4-frame spinning blurred propeller disc positioned right on the nose spinner
    const frameIdx = Math.floor(Math.abs(plane.propPhase) * 1.4) % 4;
    const propFrame = assetCache.propFrames[frameIdx];
    const px = (assetCache.planeMetrics.spinnerX - 0.5) * drawW;
    const py = (assetCache.planeMetrics.spinnerY - 0.5) * drawH;
    const pw = drawW * 0.2;
    const ph = drawH * 0.72;
    ctx.drawImage(propFrame, px - pw / 2, py - ph / 2, pw, ph);
  } else if (country) {
    // Brief pre-decode fallback (zero roundels!)
    const fb = fallbackSprites.getSprite(country, false);
    ctx.drawImage(fb, -drawW / 2, -drawH / 2, drawW, drawH);
  }

  // Golden crown icon (pure icon, zero text) above the race winner plane
  if (plane.isWinner) {
    const cw = Math.max(14, drawW * 0.26);
    const ch = cw * 0.65;
    const cy = -drawH * 0.54;
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#713f12';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-cw * 0.5, cy);
    ctx.lineTo(-cw * 0.65, cy - ch * 0.85);
    ctx.lineTo(-cw * 0.2, cy - ch * 0.42);
    ctx.lineTo(0, cy - ch);
    ctx.lineTo(cw * 0.2, cy - ch * 0.42);
    ctx.lineTo(cw * 0.65, cy - ch * 0.85);
    ctx.lineTo(cw * 0.5, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
  ctx.restore();
}

/**
 * Draws the textured grey asphalt runway with yellow edge lines, black-and-white checkered
 * start strip, grounded red START gantry, and smooth grass overrun fading into the valley.
 */
let runwayEndScratch: HTMLCanvasElement | null = null;
let runwayEndScratchCtx: CanvasRenderingContext2D | null = null;

function drawRunway(
  ctx: CanvasRenderingContext2D,
  vx: number,
  vy: number,
  vw: number,
  mainHeight: number,
  fullHeight: number,
  cameraCenterX: number,
  zoom: number,
  horizonY: number,
  showStartGantry: boolean,
  mapTheme: MapTheme,
): void {
  const { laneTopY, laneBottomY } = getRaceLaneBounds(vy, mainHeight, fullHeight);
  const runwayWorldLeft = -560;
  const runwayWorldEnd = 225;
  const dirtFadeEnd = 365;

  const leftSx = vx + vw / 2 + (runwayWorldLeft - cameraCenterX) * zoom;
  const asphaltEndSx = vx + vw / 2 + (runwayWorldEnd - cameraCenterX) * zoom;
  const dirtEndSx = vx + vw / 2 + (dirtFadeEnd - cameraCenterX) * zoom;

  if (dirtEndSx < vx - 60 || leftSx > vx + vw + 60) return;

  const runwayTop = Math.max(horizonY + 12, laneTopY - 22);
  const runwayBottom = Math.min(vy + mainHeight - 6, laneBottomY + 14);
  const runwayH = Math.max(90, runwayBottom - runwayTop);

  ctx.save();

  const bodyCanvas = assetCache.getRunwayBodyCanvas(mapTheme);
  const endMask = assetCache.getRunwayEndCanvas(mapTheme);
  const fadeW = Math.max(92, 168 * zoom);
  const bodyEndSx = asphaltEndSx - fadeW * 0.28;
  const visibleLeft = Math.max(vx - 4, leftSx);
  const bodyRight = Math.min(vx + vw + 4, bodyEndSx);

  if (bodyCanvas && endMask) {
    const tileW = bodyCanvas.width;
    const worldTileScale = Math.max(0.45, Math.min(1.4, zoom * 0.58));
    const drawTileW = tileW * worldTileScale;
    const offset = ((cameraCenterX * zoom) % drawTileW + drawTileW) % drawTileW;
    // Shared exact world-aligned tile origin so body and dissolving tip match pixel-for-pixel!
    const tileOriginX = visibleLeft - offset - drawTileW;

    // 1. Tile seamlessly vertically-feathered tarmac body up to bodyEndSx
    if (bodyRight > visibleLeft) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(visibleLeft, runwayTop, bodyRight - visibleLeft, runwayH);
      ctx.clip();
      for (let x = tileOriginX; x < bodyRight + 2; x += drawTileW) {
        ctx.drawImage(bodyCanvas, x, runwayTop, drawTileW + 0.8, runwayH);
      }
      ctx.restore();
    }

    // 2. Mask the EXACT SAME world-aligned bodyCanvas pixels through the organic dissolve end mask!
    if (bodyEndSx + fadeW > vx - 4 && bodyEndSx < vx + vw + 4) {
      const sw = Math.max(8, Math.ceil(fadeW));
      const sh = Math.max(8, Math.ceil(runwayH));
      if (!runwayEndScratch || runwayEndScratch.width !== sw || runwayEndScratch.height !== sh) {
        runwayEndScratch = document.createElement('canvas');
        runwayEndScratch.width = sw;
        runwayEndScratch.height = sh;
        runwayEndScratchCtx = runwayEndScratch.getContext('2d');
      }
      const sctx = runwayEndScratchCtx;
      if (sctx && runwayEndScratch) {
        sctx.globalCompositeOperation = 'source-over';
        sctx.clearRect(0, 0, sw, sh);
        const relStart = tileOriginX - bodyEndSx;
        for (let rx = relStart; rx < sw + 2; rx += drawTileW) {
          if (rx + drawTileW < -2) continue;
          sctx.drawImage(bodyCanvas, rx, 0, drawTileW + 0.8, sh);
        }
        // Subtle weathered threshold bars aligned cleanly inside the fade zone
        sctx.fillStyle = 'rgba(255, 250, 236, 0.28)';
        const barCount = 5;
        const barStep = (sh - 34) / barCount;
        for (let i = 0; i < barCount; i++) {
          sctx.fillRect(Math.round(sw * 0.14), 22 + i * barStep, Math.max(8, 13 * zoom), Math.max(6, barStep * 0.42));
        }
        sctx.globalCompositeOperation = 'destination-in';
        sctx.drawImage(endMask, 0, 0, sw, sh);
        sctx.globalCompositeOperation = 'source-over';

        ctx.drawImage(runwayEndScratch, bodyEndSx - 0.5, runwayTop, fadeW, runwayH);
      }
    }
  } else {
    const fallbackRight = Math.min(vx + vw + 4, asphaltEndSx);
    if (fallbackRight > visibleLeft) {
      ctx.fillStyle = '#4f4858';
      ctx.fillRect(visibleLeft, runwayTop, fallbackRight - visibleLeft, runwayH);
    }
  }

  // Dashed white centerline strip along takeoff run (fades softly before dissolve end)
  const cy = runwayTop + runwayH * 0.5;
  const dashStart = Math.max(visibleLeft, vx + vw / 2 + (38 - cameraCenterX) * zoom);
  const dashEnd = Math.min(vx + vw + 4, bodyEndSx - 4 * zoom);
  if (dashEnd > dashStart) {
    ctx.strokeStyle = 'rgba(255, 250, 236, 0.52)';
    ctx.lineWidth = Math.max(2, 3 * zoom);
    ctx.setLineDash([Math.max(10, 18 * zoom), Math.max(8, 14 * zoom)]);
    ctx.beginPath();
    ctx.moveTo(dashStart, cy);
    ctx.lineTo(dashEnd, cy);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Black-and-white checkered start strip tucked strictly INSIDE the yellow edge lines + grounded red START gantry
  const startSx = vx + vw / 2 + (0 - cameraCenterX) * zoom;
  if (startSx > vx - 80 && startSx < vx + vw + 120) {
    const linePad = Math.max(8, runwayH * 0.032);
    const checkerW = Math.max(9, Math.min(15, vw * 0.028));
    const innerH = Math.max(10, runwayH - linePad * 2);
    const checkerRows = Math.ceil(innerH / checkerW);
    for (let r = 0; r < checkerRows; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#1b1624';
        const ry = runwayTop + linePad + r * checkerW;
        const rh = Math.min(checkerW, runwayBottom - linePad - ry);
        if (rh > 0) ctx.fillRect(startSx + c * checkerW, ry, checkerW, rh);
      }
    }

    if (showStartGantry) {
      const signW = Math.max(70, Math.min(98, vw * 0.2));
      const signH = 26;
      const signCx = startSx + checkerW;
      const signBottomY = runwayTop - 5;

      // Grounded twin gantry legs seated solidly on runway shoulder
      ctx.fillStyle = '#383044';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4;
      ctx.fillRect(signCx - signW * 0.34, signBottomY - 2, 6, 10);
      ctx.strokeRect(signCx - signW * 0.34, signBottomY - 2, 6, 10);
      ctx.fillRect(signCx + signW * 0.34 - 6, signBottomY - 2, 6, 10);
      ctx.strokeRect(signCx + signW * 0.34 - 6, signBottomY - 2, 6, 10);

      ctx.fillStyle = '#dc2626';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(signCx - signW / 2, signBottomY - signH, signW, signH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 14px "Barlow Condensed", "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawOutlinedText(ctx, 'START', signCx, signBottomY - signH / 2 + 0.5, '#ffffff', INK, 2);
    }
  }

  ctx.restore();
}

/**
 * Draws the Vote / Join multi-column lane grid filling both the width and height of the runway.
 * Each cell shows lane #, compact recolored plane sprite, and ONE small tag with flag + name + votes.
 * Joining planes fly in smoothly from the left edge with a cyan highlight ring.
 */
function drawVoteGridScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mainHeight: number,
  planes: ActivePlaneRenderData[],
  timeSec: number,
  isJoiningPhase: boolean,
  mapTheme: MapTheme,
): void {
  const hudClearY = height * HUD_TOP_CLEAR_FRAC + 10;
  const horizonY = Math.max(hudClearY - 4, mainHeight * 0.21);

  drawParallaxWorld(ctx, 0, 0, width, mainHeight, timeSec * 12, horizonY, timeSec, mapTheme, true);

  // Textured tarmac apron filling full Vote/Join grid width & height beneath horizon
  const gridTop = horizonY + 12;
  const gridBottom = mainHeight - 6;
  const gridH = Math.max(120, gridBottom - gridTop);
  const padX = 8;
  const gridW = width - padX * 2;

  ctx.save();
  const pattern = assetCache.getRunwayPattern(ctx);
  ctx.fillStyle = pattern ?? '#4f4858';
  ctx.fillRect(0, gridTop, width, gridH);
  const shade = ctx.createLinearGradient(0, gridTop, 0, gridBottom);
  shade.addColorStop(0, 'rgba(255, 224, 186, 0.08)');
  shade.addColorStop(1, 'rgba(18, 12, 28, 0.34)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, gridTop, width, gridH);

  // Yellow top & bottom runway edge stripes
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, gridTop, width, 3);
  ctx.fillRect(0, gridBottom - 3, width, 3);

  // Compact grounded red START gantry centered atop the grid
  const signW = 76;
  const signH = 21;
  const signCx = width / 2;
  ctx.fillStyle = '#383044';
  ctx.fillRect(signCx - signW * 0.32, gridTop - 10, 5, 11);
  ctx.fillRect(signCx + signW * 0.32 - 5, gridTop - 10, 5, 11);
  ctx.fillStyle = '#dc2626';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(signCx - signW / 2, gridTop - 27, signW, signH, 4);
  ctx.fill();
  ctx.stroke();
  ctx.font = '800 12px "Barlow Condensed", "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawOutlinedText(ctx, 'START', signCx, gridTop - 16.5, '#ffffff', INK, 1.8);

  const count = planes.length;
  const { cols, rows } = computeVoteGridLayout(count);
  const gapX = cols >= 3 ? 4 : 6;
  const gapY = rows >= 16 ? 2.5 : 4;
  const cellW = (gridW - gapX * (cols - 1)) / cols;
  const cellH = (gridH - 12 - gapY * (rows - 1)) / rows;

  const isDense = cols >= 3 || cellH < 34;

  // Render cells filling width & height cleanly in column-major or row-major order
  for (let i = 0; i < count; i++) {
    const p = planes[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = padX + col * (cellW + gapX);
    const cy = gridTop + 7 + row * (cellH + gapY);

    // Subtle checkered finish border accent on right edge of each column
    if (i < rows && cols === 2) {
      // Drawn once per row below via subtle divider
    }

    // Slot card tint + vote/join highlight
    if (p.joinHighlight > 0.04) {
      ctx.fillStyle = `rgba(56, 189, 248, ${0.28 * p.joinHighlight})`;
    } else if (p.voteFlash > 0.04) {
      ctx.fillStyle = `rgba(250, 204, 21, ${0.3 * p.voteFlash})`;
    } else {
      ctx.fillStyle = row % 2 === 0 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(18, 12, 28, 0.22)';
    }
    ctx.beginPath();
    ctx.roundRect(cx, cy, cellW, cellH, 4);
    ctx.fill();

    ctx.strokeStyle =
      p.joinHighlight > 0.05
        ? 'rgba(125, 211, 252, 0.85)'
        : p.votes > 0
          ? 'rgba(250, 204, 21, 0.72)'
          : 'rgba(255, 250, 240, 0.14)';
    ctx.lineWidth = p.joinHighlight > 0.05 || p.votes > 0 ? 1.2 : 0.8;
    ctx.stroke();

    // Small lane number on far left
    const numFont = isDense ? 8 : 9.5;
    ctx.font = `800 ${numFont}px "Barlow Condensed", "DM Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(String(p.laneNumber), cx + 3.5, cy + cellH / 2 + 0.5);

    // One compact tag: flag + country name + vote count
    const tagLeft = cx + (isDense ? 15 : 19);
    const fh = Math.max(7.5, Math.min(11, cellH * 0.42));
    const fw = fh * 1.4;
    flagCache.drawFlag(ctx, p.code, tagLeft, cy + cellH / 2 - fh / 2, fw, fh, 1.5, p.color, p.stripeColor);

    const voteText = `${p.votes}`;
    const nameFont = isDense ? Math.max(7.2, Math.min(9.2, cellH * 0.34)) : 10.5;
    ctx.font = `700 ${nameFont}px "DM Sans", sans-serif`;
    const planeReserve = isDense ? Math.min(34, cellW * 0.28) : Math.min(48, cellW * 0.27);
    const maxNameW = Math.max(22, cx + cellW - planeReserve - (tagLeft + fw + 4) - 18);

    const nameX = tagLeft + fw + 3.5;
    ctx.fillStyle = '#fffaf0';
    ctx.textAlign = 'left';
    ctx.fillText(p.name, nameX, cy + cellH / 2 + 0.5, maxNameW);

    // Compact vote count right next to name inside the same lane tag
    const voteX = cx + cellW - planeReserve - 4;
    ctx.font = `800 ${Math.max(8, nameFont)}px "Barlow Condensed", "DM Sans", sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillStyle = p.votes > 0 ? '#facc15' : 'rgba(226, 214, 236, 0.65)';
    ctx.fillText(voteText, voteX, cy + cellH / 2 + 0.5);

    // Compact recolored plane sprite parked on right side of cell (or flying in from left during Join!)
    const parkedSx = cx + cellW - planeReserve * 0.52;
    let planeSx = parkedSx;
    if (isJoiningPhase && p.joinHighlight > 0.05 && p.x < -30) {
      // Map joining plane world progress (-210 -> -24) smoothly across screen from left edge into slot
      const joinT = Math.max(0, Math.min(1, (p.x + 210) / 186));
      planeSx = -24 + (parkedSx + 24) * joinT;
    }
    const pScale = Math.max(0.22, Math.min(0.46, (cellH / 56) * (isDense ? 0.96 : 1.06)));
    drawPlaneSprite(
      ctx,
      planeSx,
      cy + cellH * 0.62,
      cellH * 0.08,
      pScale,
      {
        code: p.code,
        name: p.name,
        color: p.color,
        stripeColor: p.stripeColor,
        pitch: 0,
        propPhase: p.propPhase,
        speed: isJoiningPhase ? 60 : 0,
        crashed: false,
        joinHighlight: p.joinHighlight,
        voteFlash: p.voteFlash,
        opacity: p.opacity,
      },
      isJoiningPhase && planeSx < parkedSx - 6,
      false,
      timeSec,
    );
  }

  ctx.restore();
}

/**
 * Draws active 4-frame cached explosion sprite sheet animations (~1s each).
 */
function drawCrashEffects(
  ctx: CanvasRenderingContext2D,
  vx: number,
  vy: number,
  vw: number,
  mainHeight: number,
  fullHeight: number,
  cameraCenterX: number,
  zoom: number,
  crashEffects: ActiveCrashEffect[],
  planeCount: number,
): void {
  const frames = assetCache.crashFrames;
  for (const fx of crashEffects) {
    const t = Math.max(0, Math.min(1, fx.elapsed / fx.duration));
    const sx = vx + vw / 2 + (fx.x - cameraCenterX) * zoom;
    if (sx < vx - 120 || sx > vx + vw + 120) continue;
    const { groundY, scale } = laneGeometry(fx.lane, vy, mainHeight, fullHeight, planeCount);
    const sy = groundY - fx.y * Math.max(0.55, Math.min(1.0, zoom * 0.65));
    const size = Math.max(54, 118 * scale * fx.scale * (0.72 + t * 0.55));

    ctx.save();
    ctx.globalAlpha = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
    if (frames.length === 4) {
      const idx = Math.min(3, Math.floor(t * 4));
      ctx.drawImage(frames[idx], sx - size / 2, sy - size / 2, size, size);
    } else {
      ctx.fillStyle = t < 0.5 ? '#f97316' : '#57534e';
      ctx.beginPath();
      ctx.arc(sx, sy, size * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  vx: number,
  vy: number,
  vw: number,
  mainHeight: number,
  fullHeight: number,
  cameraCenterX: number,
  zoom: number,
  particles: Particle[],
  planeCount: number,
  screenSpaceOnly: boolean,
): void {
  for (const p of particles) {
    if (!p.active) continue;
    const isScreen = p.kind === 'screenConfetti';
    if (screenSpaceOnly !== isScreen) continue;

    let sx: number;
    let sy: number;
    let r: number;

    if (isScreen) {
      sx = p.x * vw;
      sy = p.y * fullHeight;
      r = p.size;
    } else {
      sx = vx + vw / 2 + (p.x - cameraCenterX) * zoom;
      if (sx < vx - 50 || sx > vx + vw + 50) continue;
      const { groundY, scale } = laneGeometry(p.lane, vy, mainHeight, fullHeight, planeCount);
      sy = groundY - p.y * scale;
      r = Math.max(2, p.size * scale * Math.max(0.6, Math.min(1.2, zoom)));
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
    if (p.kind === 'confetti' || p.kind === 'screenConfetti' || p.kind === 'shard') {
      ctx.translate(sx, sy);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.kind === 'shard') {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1;
        ctx.fillRect(-r, -r * 0.5, r * 2, r);
        ctx.strokeRect(-r, -r * 0.5, r * 2, r);
      } else {
        ctx.fillRect(-r, -r * 0.45, r * 2, r * 0.9);
      }
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * Lightweight split-screen slow-motion overtake panel:
 * Draws ONLY the cached parallax background and the two overtaking planes.
 * No footer text, no names — just one small "SLOW-MO" tag and a brief flash ring on pass.
 */
function drawOvertakePanel(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  pw: number,
  ph: number,
  clip: OvertakeClip,
  frame: RaceFrameSnapshot | null,
  timeSec: number,
  totalPanels: number,
  mapTheme: MapTheme,
): void {
  const panelAlpha = Math.max(0, Math.min(1, clip.opacity));
  if (panelAlpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = panelAlpha;
  ctx.beginPath();
  ctx.rect(px, py, pw, ph);
  ctx.clip();

  if (!frame) {
    ctx.fillStyle = '#1d1532';
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();
    return;
  }

  const a: PlaneSnapshot | undefined = frame.planes.get(clip.overtakerCode);
  const b: PlaneSnapshot | undefined = frame.planes.get(clip.overtakenCode);

  const focusX = a && b ? (a.x + b.x) * 0.5 : (a?.x ?? b?.x ?? 0);
  const gap = a && b ? Math.abs(a.x - b.x) : 24;
  const zoom = Math.max(1.15, Math.min(2.4, pw / Math.max(72, gap * 1.9 + 46)));

  const horizonY = py + ph * 0.34;
  // Draw ONLY cached far sky + near grass layers (skip mid-layer for peak mobile FPS!)
  drawParallaxWorld(ctx, px, py, pw, ph, focusX, horizonY, timeSec * 0.4, mapTheme, false);

  const list: Array<{ snap: PlaneSnapshot; splitLane: number }> = [];
  if (a && b) {
    const aHigher = a.lane <= b.lane;
    list.push({ snap: a, splitLane: aHigher ? 0.35 : 0.72 });
    list.push({ snap: b, splitLane: aHigher ? 0.72 : 0.35 });
  } else if (a) {
    list.push({ snap: a, splitLane: 0.52 });
  } else if (b) {
    list.push({ snap: b, splitLane: 0.52 });
  }
  list.sort((p1, p2) => p1.splitLane - p2.splitLane);

  const planeXs: number[] = [];
  const planeYs: number[] = [];
  const planeScale = totalPanels === 1 ? 1.18 : totalPanels === 2 ? 0.88 : 0.68;

  for (const item of list) {
    const p = item.snap;
    const sx = px + pw / 2 + (p.x - focusX) * zoom;
    const groundY = py + 24 + item.splitLane * (ph - 44);
    drawPlaneSprite(
      ctx,
      sx,
      groundY,
      10,
      planeScale,
      {
        code: p.code,
        name: p.name,
        color: p.color,
        stripeColor: p.stripeColor,
        pitch: p.pitch,
        propPhase: p.propPhase,
        speed: p.speed,
        crashed: p.crashed,
      },
      true,
      true,
      timeSec,
    );
    planeXs.push(sx);
    planeYs.push(groundY - 10);
  }

  // Brief expanding golden flash ring at the exact moment of the pass
  const dtPass = Math.abs(clip.playheadRaceTime - clip.passRaceTime);
  if (dtPass < 0.28 && planeXs.length > 0) {
    const tRing = 1 - dtPass / 0.28;
    const ringX = planeXs.reduce((acc, v) => acc + v, 0) / planeXs.length;
    const ringY = planeYs.reduce((acc, v) => acc + v, 0) / planeYs.length;
    const radius = 14 + (1 - tRing) * Math.min(pw, ph) * 0.42;
    ctx.strokeStyle = `rgba(250, 204, 21, ${tRing * 0.95})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(ringX, ringY, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 248, 196, ${tRing * 0.2})`;
    ctx.fill();
  }

  // Single small "SLOW-MO" tag only — NO names, NO footer text
  ctx.fillStyle = 'rgba(20, 14, 34, 0.78)';
  ctx.beginPath();
  ctx.roundRect(px + 6, py + 6, 48, 16, 3);
  ctx.fill();
  ctx.font = '800 8.5px "Barlow Condensed", "DM Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#facc15';
  ctx.fillText('SLOW-MO', px + 30, py + 14.5);

  ctx.restore();

  // Crisp gold panel frame
  ctx.save();
  ctx.globalAlpha = panelAlpha;
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2;
  ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
  ctx.restore();
}

export function renderGameCanvas(
  ctx: CanvasRenderingContext2D,
  scene: RenderSceneInput,
): void {
  const {
    width,
    height,
    timeSec,
    phase,
    gridBlend,
    effectivePlaneCount,
    mapTheme,
    camera,
    planes,
    crashEffects,
    particles,
    clips,
    sampleFrameAt,
  } = scene;

  // Kick off one-time offscreen image asset decoding + eager flag preload
  assetCache.ensureLoaded(flagCache);
  preloadAllFlags();

  const hasClips = clips.length > 0 && phase === 'race';
  const mainHeight = hasClips ? Math.round(height * 0.62) : height - BANNER_HEIGHT_PX;
  const clipAreaY = mainHeight;
  const clipAreaH = Math.max(0, height - mainHeight - BANNER_HEIGHT_PX);

  ctx.clearRect(0, 0, width, height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, mainHeight);
  ctx.clip();

  if (phase === 'vote' || phase === 'join' || phase === 'points' || gridBlend > 0.65) {
    drawVoteGridScene(ctx, width, height, mainHeight, planes, timeSec, phase === 'join', mapTheme);
  } else {
    const camX = camera.centerX + camera.shakeX;
    const camYOffset = camera.shakeY;
    const zoom = camera.zoom;
    const horizonY = Math.max(height * HUD_TOP_CLEAR_FRAC + 10, mainHeight * 0.25);

    drawParallaxWorld(ctx, 0, camYOffset, width, mainHeight, camX, horizonY, timeSec, mapTheme, true);

    drawRunway(
      ctx,
      0,
      camYOffset,
      width,
      mainHeight,
      height,
      camX,
      zoom,
      horizonY,
      true,
      mapTheme,
    );

    // Reuse scratch buffer to eliminate per-frame array allocation
    sortedPlaneBuffer.length = planes.length;
    for (let i = 0; i < planes.length; i++) {
      sortedPlaneBuffer[i] = planes[i];
    }
    sortedPlaneBuffer.sort((a, b) => a.lane - b.lane);
    const activeCount = Math.max(1, effectivePlaneCount);
    // Clamp max scale so zoomed hero plane + trailing towed flag always stay comfortably inside portrait frame
    const maxHeroScale = Math.max(1.05, (width * 0.5) / 98);

    for (let i = 0; i < sortedPlaneBuffer.length; i++) {
      const plane = sortedPlaneBuffer[i];
      if (plane.crashed) continue;
      const sx = width / 2 + (plane.x - camX) * zoom;
      if (sx < -220 || sx > width + 220) continue;

      const { groundY, scale } = laneGeometry(plane.lane, camYOffset, mainHeight, height, activeCount);
      const altScale = Math.max(0.55, Math.min(1.0, zoom * 0.58));
      // Grow planes heroically larger when zooming deeper (especially after 15s), clamped to stay in frame!
      const lateZoomBoost = zoom > 1.0 ? Math.min(1.9, 1 + (zoom - 1.0) * 0.55) : 1.0;
      const rawPlaneScale = scale * Math.max(0.76, Math.min(2.1, zoom * 0.72 * lateZoomBoost));
      const planeScale = Math.min(rawPlaneScale, maxHeroScale);
      drawPlaneSprite(ctx, sx, groundY, plane.y * altScale, planeScale, plane, true, true, timeSec);
    }

    drawCrashEffects(
      ctx,
      0,
      camYOffset,
      width,
      mainHeight,
      height,
      camX,
      zoom,
      crashEffects,
      activeCount,
    );

    drawParticles(
      ctx,
      0,
      camYOffset,
      width,
      mainHeight,
      height,
      camX,
      zoom,
      particles,
      activeCount,
      false,
    );
  }

  ctx.restore();

  // Bottom split-screen overtake panels (up to 3, cached bg + 2 planes only!)
  if (hasClips && clipAreaH > 20) {
    ctx.fillStyle = '#140f24';
    ctx.fillRect(0, clipAreaY, width, clipAreaH);

    const count = Math.min(3, clips.length);
    const panelW = width / count;
    for (let i = 0; i < count; i++) {
      const clip = clips[i];
      const frame = sampleFrameAt(clip.playheadRaceTime);
      drawOvertakePanel(ctx, i * panelW, clipAreaY, panelW, clipAreaH, clip, frame, timeSec, count, mapTheme);
    }

    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, clipAreaY - 1, width, 2);
  }

  // Screen-space corner celebration confetti (drawn over stage during End reveal)
  drawParticles(ctx, 0, 0, width, height, height, 0, 1, particles, Math.max(1, effectivePlaneCount), true);
}
