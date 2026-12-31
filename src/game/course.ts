import {
  CourseDef,
  PlatformDef,
  PropDef,
  StreamGeneratorState,
} from './types';

// Palette calibrated to vibrant, glossy ASMR sky-obby colors
export const OB_COLORS = {
  red: 0xea1c2c,
  coral: 0xff4d6d,
  blue: 0x0e5eff,
  blueBright: 0x1d75ff,
  sky: 0x38bdf8,
  purple: 0x8024ff,
  lavender: 0xa78bfa,
  magenta: 0xc926b8,
  pink: 0xf472b6,
  cyan: 0x06a6c9,
  green: 0x19b54f,
  mint: 0x10b981,
  yellow: 0xf5bd0e,
  lemon: 0xfacc15,
  orange: 0xf2670c,
  peach: 0xfb923c,
  grayDeck: 0x737f92,
  grayTower: 0x7d899d,
  grayDark: 0x5c6678,
  white: 0xf3f6fc,
  gold: 0xf5ab14,
  bounceLime: 0x1ed85d,
  teal: 0x14b8a6,
  indigo: 0x4f46e5,
  rose: 0xe11d48,
} as const;

export interface StageTheme {
  name: string;
  colors: number[];
}

/**
 * 36 distinct themed Sky Obby stage names drawn from a shuffled deck
 * so names stay fresh and never repeat back-to-back.
 */
export const STAGE_THEMES: ReadonlyArray<StageTheme> = [
  { name: 'Azure Curve', colors: [OB_COLORS.blue, OB_COLORS.blueBright, OB_COLORS.sky] },
  { name: 'Rainbow Ribbon', colors: [OB_COLORS.red, OB_COLORS.orange, OB_COLORS.yellow, OB_COLORS.green, OB_COLORS.cyan, OB_COLORS.blue, OB_COLORS.purple] },
  { name: 'Mint Breeze', colors: [OB_COLORS.mint, OB_COLORS.cyan, OB_COLORS.sky, OB_COLORS.green] },
  { name: 'Pastel Pulse', colors: [OB_COLORS.pink, OB_COLORS.lavender, OB_COLORS.peach, OB_COLORS.lemon] },
  { name: 'Sunset Bounce', colors: [OB_COLORS.coral, OB_COLORS.orange, OB_COLORS.gold, OB_COLORS.magenta] },
  { name: 'Berry Cascade', colors: [OB_COLORS.purple, OB_COLORS.magenta, OB_COLORS.cyan, OB_COLORS.blueBright] },
  { name: 'Cloud Meadow', colors: [OB_COLORS.green, OB_COLORS.mint, OB_COLORS.lemon, OB_COLORS.sky] },
  { name: 'Candy Steps', colors: [OB_COLORS.coral, OB_COLORS.peach, OB_COLORS.lavender, OB_COLORS.sky] },
  { name: 'Solaris Spire', colors: [OB_COLORS.gold, OB_COLORS.orange, OB_COLORS.lemon, OB_COLORS.coral] },
  { name: 'Crystal Peak', colors: [OB_COLORS.sky, OB_COLORS.cyan, OB_COLORS.white, OB_COLORS.blueBright] },
  { name: 'Neon Drift', colors: [OB_COLORS.magenta, OB_COLORS.cyan, OB_COLORS.indigo, OB_COLORS.pink] },
  { name: 'Coral Reefway', colors: [OB_COLORS.coral, OB_COLORS.teal, OB_COLORS.peach, OB_COLORS.sky] },
  { name: 'Starlight Steps', colors: [OB_COLORS.indigo, OB_COLORS.lavender, OB_COLORS.lemon, OB_COLORS.sky] },
  { name: 'Velvet Horizon', colors: [OB_COLORS.purple, OB_COLORS.rose, OB_COLORS.magenta, OB_COLORS.peach] },
  { name: 'Frostbite Arch', colors: [OB_COLORS.cyan, OB_COLORS.sky, OB_COLORS.blue, OB_COLORS.lavender] },
  { name: 'Mango Skyline', colors: [OB_COLORS.orange, OB_COLORS.gold, OB_COLORS.peach, OB_COLORS.yellow] },
  { name: 'Prism Walkway', colors: [OB_COLORS.red, OB_COLORS.pink, OB_COLORS.sky, OB_COLORS.mint, OB_COLORS.yellow] },
  { name: 'Thunder Climb', colors: [OB_COLORS.indigo, OB_COLORS.blue, OB_COLORS.yellow, OB_COLORS.cyan] },
  { name: 'Cotton Candy Way', colors: [OB_COLORS.pink, OB_COLORS.sky, OB_COLORS.lavender, OB_COLORS.white] },
  { name: 'Emerald Ascent', colors: [OB_COLORS.green, OB_COLORS.mint, OB_COLORS.teal, OB_COLORS.bounceLime] },
  { name: 'Sapphire Bridge', colors: [OB_COLORS.blue, OB_COLORS.indigo, OB_COLORS.sky, OB_COLORS.cyan] },
  { name: 'Aurora Run', colors: [OB_COLORS.mint, OB_COLORS.teal, OB_COLORS.lavender, OB_COLORS.cyan] },
  { name: 'Peach Paradise', colors: [OB_COLORS.peach, OB_COLORS.coral, OB_COLORS.pink, OB_COLORS.lemon] },
  { name: 'Lemon Twist', colors: [OB_COLORS.lemon, OB_COLORS.yellow, OB_COLORS.bounceLime, OB_COLORS.sky] },
  { name: 'Cobalt Canyon', colors: [OB_COLORS.blueBright, OB_COLORS.indigo, OB_COLORS.cyan, OB_COLORS.teal] },
  { name: 'Bubblegum Blvd', colors: [OB_COLORS.pink, OB_COLORS.magenta, OB_COLORS.coral, OB_COLORS.sky] },
  { name: 'Cosmic Stairs', colors: [OB_COLORS.indigo, OB_COLORS.purple, OB_COLORS.magenta, OB_COLORS.cyan] },
  { name: 'Lavender Leap', colors: [OB_COLORS.lavender, OB_COLORS.purple, OB_COLORS.pink, OB_COLORS.sky] },
  { name: 'Citrus Circuit', colors: [OB_COLORS.orange, OB_COLORS.lemon, OB_COLORS.green, OB_COLORS.peach] },
  { name: 'Turbo Terrace', colors: [OB_COLORS.cyan, OB_COLORS.blueBright, OB_COLORS.bounceLime, OB_COLORS.gold] },
  { name: 'Skyline Citadel', colors: [OB_COLORS.sky, OB_COLORS.grayTower, OB_COLORS.blueBright, OB_COLORS.gold] },
  { name: 'Glacier Glide', colors: [OB_COLORS.sky, OB_COLORS.cyan, OB_COLORS.teal, OB_COLORS.white] },
  { name: 'Ruby Ridge', colors: [OB_COLORS.red, OB_COLORS.rose, OB_COLORS.coral, OB_COLORS.orange] },
  { name: 'Honeycomb Rise', colors: [OB_COLORS.gold, OB_COLORS.yellow, OB_COLORS.orange, OB_COLORS.peach] },
  { name: 'Tropic Canopy', colors: [OB_COLORS.green, OB_COLORS.mint, OB_COLORS.gold, OB_COLORS.coral] },
  { name: 'Horizon Vault', colors: [OB_COLORS.blue, OB_COLORS.sky, OB_COLORS.purple, OB_COLORS.magenta] },
];

function nextRand(gen: StreamGeneratorState): number {
  gen.rngSeed = (gen.rngSeed * 16807) % 2147483647;
  if (gen.rngSeed <= 0) gen.rngSeed += 2147483646;
  return (gen.rngSeed - 1) / 2147483646;
}

function randRange(gen: StreamGeneratorState, min: number, max: number): number {
  return min + nextRand(gen) * (max - min);
}

function randInt(gen: StreamGeneratorState, min: number, maxInclusive: number): number {
  return Math.floor(randRange(gen, min, maxInclusive + 0.999));
}

function drawNextTheme(gen: StreamGeneratorState): StageTheme {
  if (!gen.themeDeck || gen.themeDeck.length === 0) {
    // Refill and Fisher-Yates shuffle every stage theme index
    const deck = STAGE_THEMES.map((_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = randInt(gen, 0, i);
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    gen.themeDeck = deck;
  }
  const idx = gen.themeDeck.pop() ?? 0;
  return STAGE_THEMES[idx];
}

export function getPlatformBySeq(
  course: CourseDef,
  seqIndex: number,
): PlatformDef | undefined {
  const idx = seqIndex - course.startSeqIndex;
  if (idx < 0 || idx >= course.platforms.length) return undefined;
  return course.platforms[idx];
}

function advanceCursor(
  gen: StreamGeneratorState,
  dist: number,
  dy: number,
  turnDelta = 0,
): void {
  gen.headingYaw += turnDelta;
  // Clamp heading gently to [-1.35, +1.35] so course weaves playfully forward in sky space
  if (gen.headingYaw > 1.35) gen.headingYaw = 1.35;
  if (gen.headingYaw < -1.35) gen.headingYaw = -1.35;

  const fx = -Math.sin(gen.headingYaw);
  const fz = -Math.cos(gen.headingYaw);
  gen.cursorX += fx * dist;
  gen.cursorZ += fz * dist;
  gen.cursorY += dy;
}

function appendRandomStageSegment(
  course: CourseDef,
  addedPlatforms: PlatformDef[],
  addedProps: PropDef[],
): void {
  const gen = course.generator;
  const stageNum = gen.nextStage;
  const theme = drawNextTheme(gen);
  const stageName = theme.name;
  course.stageNames[stageNum - 1] = stageName;

  // Choose stage turn bias (left sweep, right sweep, or gentle S-weave)
  const sweepDir = nextRand(gen) < 0.5 ? -1 : 1;
  const isSCurve = nextRand(gen) < 0.42;
  const stepCount = randInt(gen, 7, 10);

  // Pick varied obstacle slots inside this stage
  const bounceSlot = stageNum >= 2 && nextRand(gen) < 0.65 ? randInt(gen, 1, stepCount - 3) : -1;
  const ladderSlot =
    stageNum >= 2 && nextRand(gen) < 0.58
      ? randInt(gen, 2, stepCount - 2)
      : -1;
  const blinkSlot =
    stageNum >= 2 && nextRand(gen) < 0.65
      ? randInt(gen, 1, Math.max(1, stepCount - 3))
      : -1;
  const movingSlot = stageNum >= 2 && nextRand(gen) < 0.7 ? randInt(gen, 2, stepCount - 2) : -1;
  const towerSlot = stageNum >= 2 && nextRand(gen) < 0.35 ? randInt(gen, 2, stepCount - 2) : -1;

  for (let i = 0; i < stepCount; i++) {
    const seq = gen.nextSeqIndex++;
    const localTurn = isSCurve
      ? Math.sin((i / stepCount) * Math.PI * 2) * 0.16 * sweepDir
      : sweepDir * randRange(gen, 0.04, 0.15);

    const prevWasBounce = i > 0 && i - 1 === bounceSlot;
    const prevWasLadder = i > 0 && i - 1 === ladderSlot;
    const isLadder = i === ladderSlot && !prevWasBounce && !prevWasLadder;

    const dist = isLadder
      ? randRange(gen, 5.2, 5.9)
      : prevWasBounce
        ? randRange(gen, 7.6, 8.8)
        : randRange(gen, 5.8, 7.2);
    const dy = isLadder
      ? randRange(gen, 4.4, 5.6)
      : prevWasBounce
        ? randRange(gen, 3.0, 3.8)
        : randRange(gen, -0.32, 0.62);

    const prevCursorY = gen.cursorY;
    advanceCursor(gen, dist, dy, isLadder ? 0 : localTurn);

    const color = theme.colors[i % theme.colors.length];

    // Special 0: Climbable Vertical Sky Ladder!
    if (isLadder) {
      const platH = Math.max(4.6, dy + 0.78);
      const platSize = { x: 4.6, y: platH, z: 4.6 };
      const topY = gen.cursorY + 0.39; // Align top deck with climbing height
      const centerY = topY - platH * 0.5;
      const bottomY = prevCursorY + 0.37;

      const fx = -Math.sin(gen.headingYaw);
      const fz = -Math.cos(gen.headingYaw);
      // Ladder mounts flush against the approaching front face of the tall platform
      const frontDist = platSize.z * 0.5;
      const footX = gen.cursorX - fx * (frontDist + 0.34);
      const footZ = gen.cursorZ - fz * (frontDist + 0.34);
      const rungCount = Math.max(6, Math.round((topY - bottomY) / 0.58));

      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'ladder',
        position: { x: gen.cursorX, y: centerY, z: gen.cursorZ },
        size: platSize,
        color,
        accentColor: OB_COLORS.gold,
        ladder: {
          bottomY,
          topY,
          footX,
          footZ,
          exitX: gen.cursorX,
          exitZ: gen.cursorZ,
          facingYaw: gen.headingYaw,
          width: 1.05,
          rungCount,
        },
      };
      // Keep cursorY aligned with top surface minus half standard tile thickness
      gen.cursorY = topY - 0.37;
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }

    // Special 1: Lime corkscrew bounce pad
    if (i === bounceSlot) {
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'bounce',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 3.8, y: 0.75, z: 3.8 },
        color: OB_COLORS.bounceLime,
        bounceVelocity: 18.8,
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }

    // Special 2: Synchronized forward-wave blinking tiles (2 consecutive tiles)
    if (i === blinkSlot && !prevWasBounce && i + 1 < stepCount && i + 1 !== ladderSlot) {
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'blink',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 4.0, y: 0.72, z: 4.0 },
        color: OB_COLORS.orange,
        blink: { period: 4.2, phase: 0.0, solidRatio: 0.72 },
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }
    if (i === blinkSlot + 1 && blinkSlot >= 0 && blinkSlot + 1 !== ladderSlot) {
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'blink',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 4.0, y: 0.72, z: 4.0 },
        color: OB_COLORS.yellow,
        blink: { period: 4.2, phase: 3.4, solidRatio: 0.72 },
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }

    // Special 3: Moving glider or vertical elevator
    if (i === movingSlot && !prevWasBounce) {
      const axisPick = nextRand(gen);
      const axis: 'x' | 'y' | 'z' =
        axisPick < 0.34
          ? 'y'
          : Math.abs(Math.sin(gen.headingYaw)) > 0.6
            ? 'z'
            : 'x';
      const def: PlatformDef = {
        id: `inf-p-${seq}`,
        seqIndex: seq,
        stage: stageNum,
        stageName,
        kind: 'moving',
        position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
        size: { x: 4.5, y: 0.76, z: 4.5 },
        color: axis === 'y' ? OB_COLORS.gold : OB_COLORS.mint,
        moving: {
          axis,
          amplitude: axis === 'y' ? randRange(gen, 1.3, 1.7) : randRange(gen, 2.5, 3.2),
          speed: randRange(gen, 1.1, 1.4),
          phase: randRange(gen, 0, Math.PI * 2),
        },
      };
      course.platforms.push(def);
      addedPlatforms.push(def);
      continue;
    }

    // Standard tactile ASMR platform (wider landing pad right after bounce!)
    const sizeW = prevWasBounce ? 5.1 : randRange(gen, 3.3, 4.4);
    const sizeD = prevWasBounce ? 5.1 : randRange(gen, 3.2, 4.3);
    const isTowerFloor = i === towerSlot && !prevWasBounce;

    const def: PlatformDef = {
      id: `inf-p-${seq}`,
      seqIndex: seq,
      stage: stageNum,
      stageName,
      kind: 'static',
      position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
      size: {
        x: isTowerFloor ? 6.0 : sizeW,
        y: isTowerFloor ? 0.9 : 0.74,
        z: isTowerFloor ? 5.6 : sizeD,
      },
      color: isTowerFloor ? OB_COLORS.grayDeck : color,
    };
    course.platforms.push(def);
    addedPlatforms.push(def);

    if (isTowerFloor) {
      const platTopY = gen.cursorY + 0.45;
      const towerProp: PropDef = {
        id: `inf-tower-${seq}`,
        seqAnchor: seq,
        kind: 'window-tower',
        position: { x: gen.cursorX, y: platTopY - 19.65, z: gen.cursorZ },
        size: { x: 5.2, y: 27.5, z: 6.2 },
        color: OB_COLORS.grayTower,
        yaw: gen.headingYaw,
      };
      course.props.push(towerProp);
      addedProps.push(towerProp);
    }
  }

  // Stage-ending Checkpoint Monument
  const cpSeq = gen.nextSeqIndex++;
  const cpIdx = gen.nextCheckpointIndex++;
  advanceCursor(gen, 7.4, -0.1, 0);

  const nextThemeHint = STAGE_THEMES[gen.themeDeck[gen.themeDeck.length - 1] ?? 0]?.name ?? 'Sky Horizon';
  const cpDef: PlatformDef = {
    id: `cp-${cpIdx}`,
    seqIndex: cpSeq,
    stage: stageNum + 1,
    stageName: nextThemeHint,
    kind: 'checkpoint',
    checkpointIndex: cpIdx,
    position: { x: gen.cursorX, y: gen.cursorY, z: gen.cursorZ },
    size: { x: 8.8, y: 2.0, z: 8.2 },
    color: OB_COLORS.grayDeck,
    portalYaw: gen.headingYaw,
    hasBackTier: true,
    label: stageName,
  };
  course.platforms.push(cpDef);
  addedPlatforms.push(cpDef);

  gen.nextStage += 1;
}

export interface StreamUpdateResult {
  addedPlatforms: PlatformDef[];
  addedProps: PropDef[];
  removedPlatformIds: string[];
  removedPropIds: string[];
}

export function streamCourseWindow(
  course: CourseDef,
  currentSeq: number,
  checkpointSeq: number,
  aheadCount = 14,
  behindKeep = 4,
): StreamUpdateResult {
  const addedPlatforms: PlatformDef[] = [];
  const addedProps: PropDef[] = [];
  const removedPlatformIds: string[] = [];
  const removedPropIds: string[] = [];

  if (!course.infinite) {
    return { addedPlatforms, addedProps, removedPlatformIds, removedPropIds };
  }

  while (course.generator.nextSeqIndex - 1 - currentSeq < aheadCount) {
    appendRandomStageSegment(course, addedPlatforms, addedProps);
  }

  const safeTailSeq = Math.max(0, Math.min(checkpointSeq, currentSeq - behindKeep));
  if (safeTailSeq > course.startSeqIndex) {
    let removeCount = 0;
    while (
      removeCount < course.platforms.length - 1 &&
      course.platforms[removeCount].seqIndex < safeTailSeq
    ) {
      removedPlatformIds.push(course.platforms[removeCount].id);
      removeCount++;
    }
    if (removeCount > 0) {
      course.platforms.splice(0, removeCount);
      course.startSeqIndex = course.platforms[0].seqIndex;
    }

    for (let i = course.props.length - 1; i >= 0; i--) {
      if (course.props[i].seqAnchor < safeTailSeq) {
        removedPropIds.push(course.props[i].id);
        course.props.splice(i, 1);
      }
    }
  }

  return { addedPlatforms, addedProps, removedPlatformIds, removedPropIds };
}

export function buildCourse(seed?: number): CourseDef {
  const initialSeed =
    seed !== undefined
      ? Math.max(1, Math.floor(seed) % 2147483646)
      : Math.floor(Math.random() * 2000000000) + 1000;

  const platforms: PlatformDef[] = [
    {
      id: 's1-start',
      seqIndex: 0,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'checkpoint',
      checkpointIndex: 0,
      position: { x: 0, y: -0.45, z: 0 },
      size: { x: 6.4, y: 0.9, z: 6.8 },
      color: OB_COLORS.red,
      portalYaw: 0,
      label: 'Crimson Start',
    },
    {
      id: 's1-r1',
      seqIndex: 1,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'static',
      position: { x: 0, y: 0.0, z: -7.0 },
      size: { x: 5.0, y: 0.82, z: 4.2 },
      color: OB_COLORS.red,
    },
    {
      id: 's1-r2',
      seqIndex: 2,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'static',
      position: { x: 0, y: 0.45, z: -13.2 },
      size: { x: 5.0, y: 0.82, z: 4.2 },
      color: OB_COLORS.red,
    },
    // Early visible Sky Ladder right in Stage 1 so players immediately experience ladders!
    {
      id: 's1-ladder',
      seqIndex: 3,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'ladder',
      position: { x: 0, y: 3.15, z: -18.8 },
      size: { x: 5.0, y: 5.2, z: 4.4 },
      color: OB_COLORS.coral,
      accentColor: OB_COLORS.gold,
      ladder: {
        bottomY: 0.86,
        topY: 5.75,
        footX: 0,
        footZ: -16.26,
        exitX: 0,
        exitZ: -18.8,
        facingYaw: 0,
        width: 1.08,
        rungCount: 8,
      },
    },
    {
      id: 's1-r4',
      seqIndex: 4,
      stage: 1,
      stageName: 'Crimson Start',
      kind: 'static',
      position: { x: 0, y: 5.85, z: -25.4 },
      size: { x: 5.0, y: 0.82, z: 4.2 },
      color: OB_COLORS.red,
    },
    {
      id: 'cp-1',
      seqIndex: 5,
      stage: 2,
      stageName: 'Azure Curve',
      kind: 'checkpoint',
      checkpointIndex: 1,
      position: { x: 0, y: 5.5, z: -33.2 },
      size: { x: 9.6, y: 2.2, z: 8.2 },
      color: OB_COLORS.grayDeck,
      portalYaw: 0,
      hasBackTier: true,
      label: 'Crimson Start',
    },
  ];

  const course: CourseDef = {
    platforms,
    hazards: [],
    props: [],
    startSeqIndex: 0,
    infinite: true,
    stageNames: ['Crimson Start'],
    generator: {
      nextSeqIndex: 6,
      nextStage: 2,
      nextCheckpointIndex: 2,
      cursorX: 0,
      cursorY: 5.85,
      cursorZ: -33.2,
      headingYaw: 0,
      rngSeed: initialSeed,
      themeDeck: [],
    },
    killY: -16.5,
  };

  streamCourseWindow(course, 0, 0, 18, 4);

  return course;
}
