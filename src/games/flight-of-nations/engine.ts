import { SoundEngine } from './audio';
import { BridgeChatFeed, MockChatFeed, YouTubeChatFeed, type ChatFeedController } from './chat';
import { COUNTRY_BY_CODE } from './countries';
import {
  preloadAllFlags,
  renderGameCanvas,
  type ActiveCrashEffect,
  type ActivePlaneRenderData,
  type CameraState,
  type Particle,
} from './renderer';
import {
  applyVoteScores,
  applyWinnerBonus,
  computeBoostMultiplier,
  computeCrashTime,
  computeTop5,
  createVoteTracker,
  detectOvertakes,
  END_DURATION_SEC,
  getCountriesAddedVoKey,
  getMapTheme,
  JOIN_DURATION_SEC,
  MAX_OVERTAKE_CLIPS,
  MAX_RACE_DURATION_SEC,
  MIN_PLANES,
  OVERTAKE_AFTER_SEC,
  OVERTAKE_BEFORE_SEC,
  OVERTAKE_SLOWMO_RATE,
  pickInitialCountries,
  pickRandomBaseCrashSec,
  POINTS_DURATION_SEC,
  processVoteMessage,
  pruneStaleCountries,
  resetForNextRound,
  shouldPlayPlaneSound,
  VOTE_DURATION_SEC,
  type VoteTrackerState,
} from './rules';
import type {
  AddedCountryInfo,
  Announcement,
  ChatMessage,
  ChatSource,
  GamePhase,
  GameSettings,
  HudSnapshot,
  LastWinnerInfo,
  OvertakeClip,
  PlaneSnapshot,
  PointAwardEntry,
  QuotaNotice,
  RaceFrameSnapshot,
  RaceRankingEntry,
  RosterOverlayInfo,
} from './types';

interface PlaneActor {
  code: string;
  name: string;
  flag: string;
  color: string;
  stripeColor: string;
  lane: number; // smoothly animated 0..1
  targetLane: number; // target 0..1
  x: number;
  y: number;
  startX: number;
  targetLineupX: number;
  lineupDelay: number;
  pitch: number;
  baseSpeed: number;
  currentSpeed: number;
  targetCruiseSpeed: number;
  wobblePhase: number;
  wobbleFreq: number;
  surgePhase: number;
  surgeFreq: number;
  burstTimer: number;
  burstOffset: number;
  styleBias: number; // unpredictable speed profile (rocket, steady, late-charger)
  crashTime: number;
  crashed: boolean;
  crashElapsedSec: number;
  crashDistance: number | null;
  settled: boolean;
  vy: number;
  propPhase: number;
  voteFlash: number;
  joinHighlight: number;
  smokeIntensity: number;
  opacity: number;
  isJoining: boolean;
  isRemoving: boolean;
  joinProgress: number;
}

const PARTICLE_POOL_SIZE = 22; // strictly capped ~20 particles active at once
const ANNOUNCEMENT_DURATION_MS = 2500;
const SNAPSHOT_SAMPLE_INTERVAL = 0.04; // 25Hz rolling buffer
const MAX_SNAPSHOT_HISTORY_SEC = 7.0;

export class FlightOfNationsEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private settings: GameSettings;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private sound = new SoundEngine();

  private rafId: number | null = null;
  private bgTimerId: number | null = null;
  private keepRunningInBackground = false;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private running = false;

  // Game loop state
  private phase: GamePhase = 'vote';
  private phaseTimerSec = VOTE_DURATION_SEC;
  private gameNumber = 1;
  private voteStartWallMs = Date.now();
  private raceTimeSec = 0;
  private lastHudPushMs = 0;
  private gridBlend = 1;
  private effectivePlaneCount = MIN_PLANES;

  // Persistent session state (in memory only)
  private scores: Map<string, number> = new Map();
  private wins: Map<string, number> = new Map();
  private lastWinner: LastWinnerInfo | null = null;
  private pendingLastWinner: LastWinnerInfo | null = null;
  private winnerShowcase: LastWinnerInfo | null = null;
  private rankings: RaceRankingEntry[] = [];
  private rosterOverlay: RosterOverlayInfo | null = null;
  private pendingRemovedCodes: string[] = [];
  private removalTriggeredThisEnd = false;
  private addedCountries: AddedCountryInfo[] = [];
  private pointsAwards: PointAwardEntry[] = [];
  private lastCountdownSpoken: number | null = null;
  private renderPlanesBuffer: ActivePlaneRenderData[] = [];
  private voteState: VoteTrackerState;
  private chatFeed: ChatFeedController | null = null;
  private activeChatSource: ChatSource;
  private quotaNotice: QuotaNotice | null = null;
  private recentBufferedMessages: ChatMessage[] = [];

  // Entities & effects
  private planes: PlaneActor[] = [];
  private crashEffects: ActiveCrashEffect[] = [];
  private particles: Particle[] = [];
  private particleCursor = 0;
  private prevPlaneX: Map<string, number> = new Map();

  // Camera
  private camera: CameraState = { centerX: -70, zoom: 1.0, shakeX: 0, shakeY: 0 };
  private raceMaxCameraX = -9999;
  private leaderRefocusTimerSec = 0;

  // Overtake split screen replay buffer
  private raceSnapshots: RaceFrameSnapshot[] = [];
  private snapshotAccumSec = 0;
  private activeClips: OvertakeClip[] = [];
  private pairCooldowns: Map<string, number> = new Map();
  private lastClipSpawnRaceTime = -10;
  private nextClipId = 1;

  // FIFO announcement queue (one line at a time, 2.5s each)
  private announcement: Announcement | null = null;
  private announcementQueue: Array<{ text: string; kind: Announcement['kind']; color?: string }> = [];
  private nextAnnouncementId = 1;
  private winnerCodeThisRound: string | null = null;
  private focusedPlaneCode: string | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    settings: GameSettings,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.settings = { ...settings };
    this.activeChatSource = settings.chatSource;
    this.onHudUpdate = onHudUpdate;

    const urlPlanes =
      typeof window !== 'undefined'
        ? parseInt(new URLSearchParams(window.location.search).get('planes') || '', 10)
        : NaN;
    const requestedCount =
      Number.isFinite(urlPlanes) && urlPlanes >= MIN_PLANES && urlPlanes <= 75
        ? urlPlanes
        : MIN_PLANES;
    const initialCodes = pickInitialCountries(requestedCount);
    this.voteState = createVoteTracker(initialCodes);
    this.effectivePlaneCount = initialCodes.length;

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        lane: 0.5,
        vx: 0,
        vy: 0,
        size: 3,
        alpha: 0,
        life: 0,
        maxLife: 1,
        color: '#ffffff',
        kind: 'smoke',
        rotation: 0,
        vRot: 0,
      });
    }

    this.buildLineupPlanes(initialCodes, false);
    preloadAllFlags();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    preloadAllFlags();
    this.sound.unlock();
    this.startVotePhase();
    this.startChatFeed(this.activeChatSource);
    this.lastFrameMs = performance.now();
    this.pushHud(true);
    this.loop(this.lastFrameMs);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.bgTimerId !== null) {
      window.clearTimeout(this.bgTimerId);
      this.bgTimerId = null;
    }
    if (this.chatFeed) {
      this.chatFeed.stop();
      this.chatFeed = null;
    }
    this.sound.dispose();
  }

  setSilentCaptureMode(enabled: boolean): void {
    this.sound.setSilentCaptureMode(enabled);
  }

  setMuted(muted: boolean): void {
    this.sound.setMuted(muted);
  }

  setKeepRunningInBackground(enabled: boolean): void {
    this.keepRunningInBackground = enabled;
  }

  pushExternalMessages(messages: ChatMessage[]): void {
    if (!this.running || messages.length === 0) return;
    if (this.chatFeed instanceof BridgeChatFeed) {
      this.chatFeed.pushMessages(messages);
    } else {
      this.handleIncomingMessages(messages);
    }
  }

  switchToMock(): void {
    this.activeChatSource = 'mock';
    this.quotaNotice = null;
    if (this.chatFeed) {
      this.chatFeed.stop();
    }
    this.startChatFeed('mock');
    this.showAnnouncement('Switched to Mock Chat', 'join', '#38bdf8', 2800);
    this.pushHud(true);
  }

  retryYouTube(): void {
    this.quotaNotice = null;
    this.chatFeed?.retry();
    this.pushHud(true);
  }

  getHudSnapshot(): HudSnapshot {
    const phaseLabel =
      this.phase === 'vote'
        ? 'VOTE'
        : this.phase === 'join'
          ? 'ADDED'
          : this.phase === 'points'
            ? 'POINTS'
            : this.phase === 'race'
              ? 'RACE'
              : 'END';
    const visiblePlaneCount = this.planes.filter((p) => !p.isRemoving).length;
    const activePlaneCount = this.planes.filter((p) => !p.crashed && !p.isRemoving).length;
    const mapTheme = getMapTheme(this.gameNumber);
    return {
      phase: this.phase,
      phaseLabel,
      timerSeconds:
        this.phase === 'race'
          ? Math.max(0, Math.floor(this.raceTimeSec))
          : Math.max(0, Math.ceil(this.phaseTimerSec)),
      votesThisRound: this.voteState.totalVotesThisRound,
      planeCount: visiblePlaneCount,
      activePlaneCount,
      gameNumber: this.gameNumber,
      mapThemeName: mapTheme.name,
      addedCountries: this.addedCountries,
      pointsAwards: this.pointsAwards,
      top5: computeTop5(this.scores, this.wins, this.voteState.roundVotes, this.voteState.activeRoster),
      lastWinner: this.lastWinner,
      winnerShowcase: this.winnerShowcase,
      rankings: this.rankings,
      rosterOverlay: null,
      announcement:
        this.announcement && performance.now() < this.announcement.expiresAtMs
          ? this.announcement
          : null,
      quotaNotice: this.quotaNotice,
      activeClipCount: this.activeClips.length,
      chatSource: this.activeChatSource,
      muted: this.sound.isMuted(),
    };
  }

  private startChatFeed(source: ChatSource): void {
    const callbacks = {
      onMessages: (msgs: ChatMessage[]) => this.handleIncomingMessages(msgs),
      onQuotaNotice: (notice: QuotaNotice | null) => {
        this.quotaNotice = notice;
        this.pushHud(true);
      },
    };
    this.chatFeed =
      source === 'youtube'
        ? new YouTubeChatFeed(this.settings.apiKey, this.settings.liveChatId, callbacks)
        : source === 'bridge'
          ? new BridgeChatFeed(callbacks)
          : new MockChatFeed(callbacks);

    this.chatFeed.updateTop5(
      computeTop5(this.scores, this.wins, this.voteState.roundVotes, this.voteState.activeRoster),
    );
    this.chatFeed.start();
  }

  private handleIncomingMessages(messages: ChatMessage[]): void {
    const nowMs = Date.now();
    for (const msg of messages) {
      this.recentBufferedMessages.push(msg);
    }
    const cutoff = nowMs - 35_000;
    while (this.recentBufferedMessages.length > 0 && this.recentBufferedMessages[0].timestampMs < cutoff) {
      this.recentBufferedMessages.shift();
    }

    if (this.phase === 'vote') {
      this.processMessagesForVote(messages, nowMs);
    }
  }

  private processMessagesForVote(messages: ChatMessage[], nowMs: number): void {
    let anyAccepted = false;
    for (const msg of messages) {
      const result = processVoteMessage(this.voteState, msg, {
        windowMode: this.settings.chatWindow,
        voteStartMs: this.voteStartWallMs,
        nowMs,
        gameNumber: this.gameNumber,
      });
      if (result.accepted && result.country) {
        anyAccepted = true;
        const plane = this.planes.find((p) => p.code === result.country?.code);
        if (plane) {
          plane.voteFlash = 1.0;
        }
        this.sound.playVote();
      }
    }
    if (anyAccepted) {
      this.pushHud(true);
    }
  }

  private showAnnouncement(
    text: string,
    kind: Announcement['kind'],
    color?: string,
    durationMs = ANNOUNCEMENT_DURATION_MS,
  ): void {
    const now = performance.now();
    if (this.announcement && now < this.announcement.expiresAtMs) {
      // Queue subsequent announcements so only ONE line is ever shown at a time
      if (this.announcementQueue.length < 8) {
        this.announcementQueue.push({ text, kind, color });
      }
      return;
    }
    this.announcement = {
      id: this.nextAnnouncementId++,
      text,
      kind,
      color,
      expiresAtMs: now + durationMs,
    };
    this.pushHud(true);
  }

  private pumpAnnouncementQueue(): void {
    const now = performance.now();
    if (this.announcement && now < this.announcement.expiresAtMs) return;
    if (this.announcementQueue.length > 0) {
      const next = this.announcementQueue.shift()!;
      this.announcement = {
        id: this.nextAnnouncementId++,
        text: next.text,
        kind: next.kind,
        color: next.color,
        expiresAtMs: now + ANNOUNCEMENT_DURATION_MS,
      };
      this.pushHud(true);
    } else if (this.announcement) {
      this.announcement = null;
      this.pushHud(true);
    }
  }

  private reassignTargetLanes(): void {
    const active = this.planes.filter((p) => !p.isRemoving);
    const total = active.length;
    active.forEach((p, idx) => {
      p.targetLane = total <= 1 ? 0.5 : 0.04 + (idx / (total - 1)) * 0.92;
    });
  }

  private buildLineupPlanes(codes: string[], joiningOnly: boolean): void {
    if (!joiningOnly) {
      this.planes = [];
      codes.forEach((code, idx) => {
        const actor = this.createPlaneActor(code, idx, codes.length, false);
        if (actor) this.planes.push(actor);
      });
    } else {
      const existingCount = this.planes.length;
      const totalCount = existingCount + codes.length;
      // Smoothly animate existing planes to new individual lane targets rather than snapping
      this.planes.forEach((p, idx) => {
        p.targetLane = totalCount <= 1 ? 0.5 : 0.04 + (idx / (totalCount - 1)) * 0.92;
      });
      codes.forEach((code, i) => {
        const actor = this.createPlaneActor(code, existingCount + i, totalCount, true);
        if (actor) this.planes.push(actor);
      });
    }
  }

  private createPlaneActor(
    code: string,
    idx: number,
    totalCount: number,
    isJoining: boolean,
  ): PlaneActor | null {
    const country = COUNTRY_BY_CODE.get(code);
    if (!country) return null;
    const targetLane = totalCount <= 1 ? 0.5 : 0.04 + (idx / (totalCount - 1)) * 0.92;
    // Slight even/odd nose stagger keeps every plane & flag crisp in its individual lane
    const targetLineupX = -24 - (idx % 2) * 9;
    return {
      code: country.code,
      name: country.name,
      flag: country.flag,
      color: country.color,
      stripeColor: country.stripeColor,
      lane: targetLane,
      targetLane,
      x: isJoining ? -200 : -92,
      y: isJoining ? 46 : 0,
      startX: -92,
      targetLineupX,
      lineupDelay: isJoining ? 0 : idx * 0.06,
      pitch: 0,
      baseSpeed: 88,
      currentSpeed: 0,
      targetCruiseSpeed: 88,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleFreq: 1.15 + Math.random() * 1.15,
      surgePhase: Math.random() * Math.PI * 2,
      surgeFreq: 0.35 + Math.random() * 0.65,
      burstTimer: 0.8 + Math.random() * 4.5,
      burstOffset: 0,
      styleBias: (Math.random() - 0.5) * 44,
      crashTime: 25,
      crashed: false,
      crashElapsedSec: 0,
      crashDistance: null,
      settled: false,
      vy: 0,
      propPhase: Math.random() * Math.PI * 2,
      voteFlash: 0,
      joinHighlight: isJoining ? 1 : 0,
      smokeIntensity: 0,
      opacity: 1,
      isJoining,
      isRemoving: false,
      joinProgress: 0,
    };
  }

  private startVotePhase(): void {
    this.phase = 'vote';
    this.phaseTimerSec = VOTE_DURATION_SEC;
    this.voteStartWallMs = Date.now();
    this.raceTimeSec = 0;
    this.gridBlend = 1;
    if (this.pendingLastWinner) {
      this.lastWinner = this.pendingLastWinner;
      this.pendingLastWinner = null;
    }
    this.winnerCodeThisRound = null;
    this.focusedPlaneCode = null;
    this.winnerShowcase = null;
    this.rankings = [];
    this.rosterOverlay = null;
    this.pendingRemovedCodes = [];
    this.removalTriggeredThisEnd = false;
    this.addedCountries = [];
    this.pointsAwards = [];
    this.lastCountdownSpoken = null;
    this.activeClips = [];
    this.crashEffects = [];
    this.announcement = null;
    this.announcementQueue = [];
    this.raceSnapshots = [];
    this.pairCooldowns.clear();
    this.prevPlaneX.clear();

    // Rotate low-volume royalty-free BGM loop in sync with cycling map themes
    this.sound.setBgmTrack(this.gameNumber);

    const roster = Array.from(this.voteState.activeRoster);
    this.buildLineupPlanes(roster, false);

    for (const p of this.particles) {
      p.active = false;
    }

    if (this.settings.chatWindow === 'last30' && this.recentBufferedMessages.length > 0) {
      this.processMessagesForVote(this.recentBufferedMessages, this.voteStartWallMs);
    }

    this.chatFeed?.updateTop5(
      computeTop5(this.scores, this.wins, this.voteState.roundVotes, this.voteState.activeRoster),
    );
    this.pushHud(true);
  }

  private onVoteLocked(): void {
    // Add each vote's points immediately when votes lock so TOP 5 reflects real numbers during Race 1
    applyVoteScores(this.scores, this.voteState.roundVotes);
    this.chatFeed?.updateTop5(
      computeTop5(this.scores, this.wins, this.voteState.roundVotes, this.voteState.activeRoster),
    );

    // Capture awards list for the 3-second Points Added animation
    const awards: PointAwardEntry[] = [];
    for (const [code, added] of this.voteState.roundVotes.entries()) {
      if (added <= 0) continue;
      const country = COUNTRY_BY_CODE.get(code);
      if (!country) continue;
      awards.push({
        code,
        name: country.name,
        addedPoints: added,
        newScore: this.scores.get(code) ?? added,
      });
    }
    awards.sort((a, b) => b.addedPoints - a.addedPoints || b.newScore - a.newScore);
    this.pointsAwards = awards;

    const joiningCodes = Array.from(this.voteState.pendingJoinCodes);
    this.addedCountries = joiningCodes
      .map((code) => {
        const c = COUNTRY_BY_CODE.get(code);
        return c ? { code: c.code, name: c.name } : null;
      })
      .filter((x): x is AddedCountryInfo => x !== null);

    this.lastCountdownSpoken = null;

    if (joiningCodes.length > 0) {
      this.startJoinPhase(joiningCodes);
    } else if (this.pointsAwards.length > 0) {
      this.startPointsPhase();
    } else {
      this.startRacePhase();
    }
  }

  private startJoinPhase(joiningCodes: string[]): void {
    this.phase = 'join';
    this.phaseTimerSec = JOIN_DURATION_SEC;
    this.rosterOverlay = null;

    for (const code of joiningCodes) {
      this.voteState.activeRoster.add(code);
    }
    this.voteState.pendingJoinCodes.clear();
    this.buildLineupPlanes(joiningCodes, true);
    this.sound.playJoin();
    this.sound.playCountriesAddedVo(getCountriesAddedVoKey(joiningCodes.length));
    this.pushHud(true);
  }

  private startPointsPhase(): void {
    this.phase = 'points';
    this.phaseTimerSec = POINTS_DURATION_SEC;
    this.lastCountdownSpoken = null;
    // Flash voted planes brightly during the 3-second points award animation
    for (const award of this.pointsAwards) {
      const plane = this.planes.find((p) => p.code === award.code);
      if (plane) plane.voteFlash = 1.0;
    }
    this.sound.playPointsAward();
    this.pushHud(true);
  }

  private maybePlayCountdownBeep(timerSec: number): void {
    const secsLeft = Math.ceil(timerSec);
    if (secsLeft >= 1 && secsLeft <= 3 && secsLeft !== this.lastCountdownSpoken) {
      this.lastCountdownSpoken = secsLeft;
      this.sound.playCountdownVo(String(secsLeft) as '3' | '2' | '1');
    }
  }

  private startRacePhase(): void {
    this.phase = 'race';
    this.raceTimeSec = 0;
    this.rosterOverlay = null;
    this.addedCountries = [];
    this.pointsAwards = [];
    this.rankings = [];
    this.raceMaxCameraX = -9999;
    this.leaderRefocusTimerSec = 0;
    this.snapshotAccumSec = 0;
    this.raceSnapshots = [];
    this.activeClips = [];
    this.pairCooldowns.clear();
    this.lastClipSpawnRaceTime = -10;
    this.focusedPlaneCode = null;
    this.prevPlaneX.clear();

    const top5Codes = new Set(
      computeTop5(this.scores, this.wins, this.voteState.roundVotes, this.voteState.activeRoster)
        .filter((e) => e.score > 0)
        .map((e) => e.code),
    );

    for (const plane of this.planes) {
      const votes = this.voteState.roundVotes.get(plane.code) ?? 0;
      const isTop5 = top5Codes.has(plane.code);
      const boost = computeBoostMultiplier(votes, isTop5);

      // Wide unpredictable speed variation so racers separate clearly right after takeoff
      // and rocket breakaways can happen anywhere in the pack (and still crash or get caught!)
      const speedBoost = 1 + (boost - 1) * 0.36;
      const wildcardRoll = Math.random();
      const wildcardMult =
        wildcardRoll > 0.86
          ? 1.24 + Math.random() * 0.14 // breakaway rocket
          : wildcardRoll < 0.12
            ? 0.72 + Math.random() * 0.1 // sluggish starter (can surge later!)
            : 0.82 + Math.random() * 0.34;
      plane.baseSpeed = 92;
      plane.targetCruiseSpeed = plane.baseSpeed * wildcardMult * speedBoost;
      plane.burstTimer = 0.6 + Math.random() * 3.8;
      plane.burstOffset = 0;
      plane.styleBias = (Math.random() - 0.5) * 48;
      plane.currentSpeed = 0;
      plane.x = 0;
      plane.y = 0;
      plane.vy = 0;
      plane.pitch = 0;
      plane.crashed = false;
      plane.crashElapsedSec = 0;
      plane.crashDistance = null;
      plane.settled = false;
      plane.smokeIntensity = 0;
      plane.joinHighlight = 0;
      plane.isJoining = false;
      plane.isRemoving = false;
      plane.opacity = 1;
      plane.lane = plane.targetLane;

      // Completely random base crash timers across [4.5s, 44s] so rocket leaders can explode anytime
      const baseCrash = pickRandomBaseCrashSec();
      plane.crashTime = computeCrashTime(baseCrash, votes, isTop5);
      this.prevPlaneX.set(plane.code, plane.x);
    }

    this.captureRaceSnapshot();
    this.sound.playTakeoff();
    this.sound.playCountdownVo('go');
    this.announcement = null;
    this.pushHud(true);
  }

  private startEndPhase(): void {
    this.phase = 'end';
    this.phaseTimerSec = END_DURATION_SEC;
    this.removalTriggeredThisEnd = false;

    const sortedByDist = [...this.planes].sort((a, b) => b.x - a.x);
    const bestPlane = sortedByDist[0] ?? null;
    this.rankings = sortedByDist.map((p, idx) => ({
      rank: idx + 1,
      code: p.code,
      name: p.name,
      flag: p.flag,
      color: p.color,
      distance: Math.round(p.x),
      crashed: p.crashed,
      isWinner: idx === 0,
    }));

    if (bestPlane) {
      this.winnerCodeThisRound = bestPlane.code;
      const info: LastWinnerInfo = {
        code: bestPlane.code,
        name: bestPlane.name,
        flag: bestPlane.flag,
        distance: Math.round(bestPlane.x),
        color: bestPlane.color,
        gameNumber: this.gameNumber,
      };
      // Defer Last winner banner update until after the 5s winner reveal ends
      this.pendingLastWinner = info;
      this.winnerShowcase = info;
      this.announcement = null;
      this.spawnCornerCelebrationBurst();
      this.sound.playWinner();
      this.sound.playWinnerVo(bestPlane.code);
    }

    // Only apply winner bonus here; vote points were already added at vote lock
    applyWinnerBonus(this.scores, this.wins, this.winnerCodeThisRound);

    const { kept, removed } = pruneStaleCountries(
      Array.from(this.voteState.activeRoster),
      this.voteState.lastVotedGame,
      this.scores,
      this.gameNumber,
      MIN_PLANES,
    );
    this.voteState.activeRoster = new Set(kept);
    this.pendingRemovedCodes = removed;

    this.pushHud(true);
  }

  private triggerRemovalTransition(): void {
    if (this.removalTriggeredThisEnd || this.pendingRemovedCodes.length === 0) return;
    this.removalTriggeredThisEnd = true;

    const removeSet = new Set(this.pendingRemovedCodes);
    for (const p of this.planes) {
      if (removeSet.has(p.code)) {
        p.isRemoving = true;
      }
    }
    this.reassignTargetLanes();
    this.rosterOverlay = null;
    this.pushHud(true);
  }

  private spawnParticle(cfg: Omit<Particle, 'active' | 'life'>): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
    p.active = true;
    p.x = cfg.x;
    p.y = cfg.y;
    p.lane = cfg.lane;
    p.vx = cfg.vx;
    p.vy = cfg.vy;
    p.size = cfg.size;
    p.alpha = cfg.alpha;
    p.life = 0;
    p.maxLife = cfg.maxLife;
    p.color = cfg.color;
    p.kind = cfg.kind;
    p.rotation = cfg.rotation;
    p.vRot = cfg.vRot;
  }

  private spawnExplosion(x: number, y: number, lane: number, color = '#dc2626'): void {
    // Play crisp 4-frame cached explosion VFX sprite sheet (~1.0s)
    this.crashEffects.push({
      x,
      y,
      lane,
      elapsed: 0,
      duration: 1.0,
      scale: 1.08,
    });
    // Cap flying debris pieces lightly so total active particles stays ~20
    for (let i = 0; i < 4; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 44 + Math.random() * 88;
      this.spawnParticle({
        x,
        y,
        lane,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd + 32,
        size: 4.5 + Math.random() * 3.5,
        alpha: 1,
        maxLife: 0.85 + Math.random() * 0.25,
        color: i % 2 === 0 ? color : '#d9d0cb',
        kind: 'shard',
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 14,
      });
    }
  }

  /**
   * Fires celebration confetti upward and inward from both bottom corners
   * within the strict ~20-particle budget.
   */
  private spawnCornerCelebrationBurst(countPerCorner = 10): void {
    const palette = ['#facc15', '#ef4444', '#38bdf8', '#22c55e', '#f97316', '#ffffff'];
    for (let corner = 0; corner < 2; corner++) {
      const isLeft = corner === 0;
      for (let i = 0; i < countPerCorner; i++) {
        const speed = 0.55 + Math.random() * 0.85;
        const angle = isLeft
          ? -Math.PI * (0.22 + Math.random() * 0.24)
          : -Math.PI * (0.54 + Math.random() * 0.24);
        this.spawnParticle({
          x: isLeft ? 0.04 : 0.96,
          y: 0.92,
          lane: 0.5,
          vx: Math.cos(angle) * speed * 0.72,
          vy: Math.sin(angle) * speed,
          size: 5 + Math.random() * 4,
          alpha: 1,
          maxLife: 2.0 + Math.random() * 1.1,
          color: palette[(i + corner * 2) % palette.length],
          kind: 'screenConfetti',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 12,
        });
      }
    }
  }

  private captureRaceSnapshot(): void {
    const map = new Map<string, PlaneSnapshot>();
    for (const p of this.planes) {
      map.set(p.code, {
        code: p.code,
        x: p.x,
        y: p.y,
        lane: p.lane,
        pitch: p.pitch,
        speed: p.currentSpeed,
        crashed: p.crashed,
        crashTime: p.crashTime,
        propPhase: p.propPhase,
        color: p.color,
        stripeColor: p.stripeColor,
        flag: p.flag,
        name: p.name,
      });
    }
    this.raceSnapshots.push({ raceTime: this.raceTimeSec, planes: map });
    const minKeep = this.raceTimeSec - MAX_SNAPSHOT_HISTORY_SEC;
    while (this.raceSnapshots.length > 0 && this.raceSnapshots[0].raceTime < minKeep) {
      this.raceSnapshots.shift();
    }
  }

  private sampleFrameAt = (raceTime: number): RaceFrameSnapshot | null => {
    if (this.raceSnapshots.length === 0) return null;
    if (raceTime <= this.raceSnapshots[0].raceTime) return this.raceSnapshots[0];
    const last = this.raceSnapshots[this.raceSnapshots.length - 1];
    if (raceTime >= last.raceTime) return last;

    let lo = 0;
    let hi = this.raceSnapshots.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.raceSnapshots[mid].raceTime <= raceTime) lo = mid;
      else hi = mid;
    }
    const a = this.raceSnapshots[lo];
    const b = this.raceSnapshots[hi];
    const span = Math.max(0.0001, b.raceTime - a.raceTime);
    const t = Math.max(0, Math.min(1, (raceTime - a.raceTime) / span));

    const planes = new Map<string, PlaneSnapshot>();
    for (const [code, pa] of a.planes.entries()) {
      const pb = b.planes.get(code);
      if (!pb) {
        planes.set(code, pa);
        continue;
      }
      planes.set(code, {
        ...pa,
        x: pa.x + (pb.x - pa.x) * t,
        y: pa.y + (pb.y - pa.y) * t,
        lane: pa.lane + (pb.lane - pa.lane) * t,
        pitch: pa.pitch + (pb.pitch - pa.pitch) * t,
        propPhase: pa.propPhase + (pb.propPhase - pa.propPhase) * t,
        crashed: pb.crashed && t > 0.5 ? true : pa.crashed,
      });
    }
    return { raceTime, planes };
  };

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      const progress = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'screenConfetti') {
        p.vy += 0.92 * dt; // gravity downward in screen Y (0 top -> 1 bottom)
        p.vx *= 0.985;
        p.rotation += p.vRot * dt;
        p.alpha = 1 - progress * progress;
      } else if (p.kind === 'confetti') {
        p.vy -= 110 * dt;
        p.vx *= 0.985;
        p.rotation += p.vRot * dt;
        p.alpha = 1 - progress * progress;
      } else if (p.kind === 'shard') {
        p.vy -= 175 * dt;
        p.vx *= 0.99;
        p.rotation += p.vRot * dt;
        p.alpha = 1 - progress * 0.85;
      } else if (p.kind === 'darkSmoke') {
        p.size += 16 * dt;
        p.alpha = (1 - progress) * 0.78;
      } else if (p.kind === 'smoke') {
        p.size += 12 * dt;
        p.alpha = (1 - progress) * 0.55;
      } else if (p.kind === 'fire') {
        p.vy -= 26 * dt;
        p.alpha = 1 - progress;
      }
    }
  }

  private updateSimulation(dt: number): void {
    this.elapsedSec += dt;

    const activeCount = this.planes.filter((p) => !p.isRemoving).length;
    this.effectivePlaneCount += (activeCount - this.effectivePlaneCount) * (1 - Math.exp(-3.4 * dt));

    const laneLerp = 1 - Math.exp(-4.2 * dt);
    for (const p of this.planes) {
      p.propPhase += dt * (p.crashed ? 0 : 28 + p.currentSpeed * 0.25);
      p.voteFlash = Math.max(0, p.voteFlash - dt * 2.2);
      if (this.phase === 'join' && p.isJoining) {
        p.joinHighlight = 0.78 + Math.sin(this.elapsedSec * 11) * 0.22;
      } else {
        p.joinHighlight = Math.max(0, p.joinHighlight - dt * 1.4);
      }
      p.lane += (p.targetLane - p.lane) * laneLerp;
      if (p.isRemoving) {
        p.opacity = Math.max(0, p.opacity - dt * 1.6);
        p.x -= dt * 65;
      } else {
        // Never allow active planes to go invisible
        p.opacity = 1;
      }
    }

    if (this.phase === 'vote') {
      this.gridBlend = 1;
      this.phaseTimerSec -= dt;
      const voteElapsed = VOTE_DURATION_SEC - this.phaseTimerSec;
      for (const p of this.planes) {
        if (voteElapsed >= p.lineupDelay) {
          const diff = p.targetLineupX - p.x;
          p.x += diff * Math.min(1, dt * 3.6);
          p.currentSpeed = Math.max(0, diff * 1.2);
        }
        p.y = Math.max(0, p.y - dt * 25);
        p.pitch = 0;
      }
      if (this.phaseTimerSec <= 3 && this.voteState.pendingJoinCodes.size === 0 && this.voteState.roundVotes.size === 0) {
        this.maybePlayCountdownBeep(this.phaseTimerSec);
      }
      if (this.phaseTimerSec <= 0) {
        this.onVoteLocked();
      }
    } else if (this.phase === 'join') {
      this.gridBlend = 1;
      this.phaseTimerSec -= dt;
      for (const p of this.planes) {
        if (p.isJoining) {
          p.joinProgress = Math.min(1, p.joinProgress + dt / (JOIN_DURATION_SEC * 0.85));
          const ease = 1 - Math.pow(1 - p.joinProgress, 3);
          p.x = -210 + (p.targetLineupX + 210) * ease;
          p.y = (1 - ease) * 48;
          p.pitch = (1 - ease) * 0.14;
        } else {
          p.x += (p.targetLineupX - p.x) * Math.min(1, dt * 5);
        }
      }
      if (this.pointsAwards.length === 0 && this.phaseTimerSec <= 3) {
        this.maybePlayCountdownBeep(this.phaseTimerSec);
      }
      if (this.phaseTimerSec <= 0) {
        if (this.pointsAwards.length > 0) {
          this.startPointsPhase();
        } else {
          this.startRacePhase();
        }
      }
    } else if (this.phase === 'points') {
      this.gridBlend = 1;
      this.phaseTimerSec -= dt;
      this.maybePlayCountdownBeep(this.phaseTimerSec);
      for (const p of this.planes) {
        p.x += (p.targetLineupX - p.x) * Math.min(1, dt * 5);
        if ((this.voteState.roundVotes.get(p.code) ?? 0) > 0) {
          p.voteFlash = Math.max(p.voteFlash, 0.35 + 0.35 * Math.sin(this.elapsedSec * 9));
        }
      }
      if (this.phaseTimerSec <= 0) {
        this.startRacePhase();
      }
    } else if (this.phase === 'race') {
      this.raceTimeSec += dt;
      // Smoothly transition horizon & perspective from tarmac grid to aerial flight over 2.2s
      this.gridBlend = Math.max(0, 1 - this.raceTimeSec / 2.2);

      for (const p of this.planes) {
        this.prevPlaneX.set(p.code, p.x);
      }

      // Compute current leader (focused plane) X and pack spread for competitive slipstreaming & audio gating
      let leaderX = 0;
      let focusedPlane: PlaneActor | null = null;
      for (const p of this.planes) {
        if (!p.crashed && (!focusedPlane || p.x > leaderX)) {
          leaderX = p.x;
          focusedPlane = p;
        }
      }
      this.focusedPlaneCode = focusedPlane?.code ?? null;

      let aliveCount = 0;
      for (const p of this.planes) {
        if (!p.crashed) {
          aliveCount++;
          const ramp = Math.min(1, this.raceTimeSec / 1.8);
          // Unpredictable speed surges and breakaways while preventing harsh stalls that look like flying backward
          p.burstTimer -= dt;
          if (p.burstTimer <= 0) {
            p.burstTimer = 1.6 + Math.random() * 3.8;
            const roll = Math.random();
            if (roll > 0.72) {
              p.burstOffset = 22 + Math.random() * 36; // turbo breakaway!
            } else if (roll < 0.26) {
              p.burstOffset = -(5 + Math.random() * 9); // gentle dip without reversing visually
            } else {
              p.burstOffset = (Math.random() - 0.5) * 14;
            }
          }

          const wobble =
            Math.sin(this.raceTimeSec * p.wobbleFreq + p.wobblePhase) * 16 +
            Math.sin(this.raceTimeSec * p.surgeFreq + p.surgePhase) * 14 +
            p.burstOffset;

          // Gentle late-race catch-up wave only for far-back planes (never bunches everyone together)
          const gapBehind = Math.max(0, leaderX - p.x);
          const lateWave =
            this.raceTimeSec > 6 && gapBehind > 90
              ? Math.min(20, (gapBehind - 90) * 0.08)
              : 0;
          const desiredSpeed = Math.max(76, p.targetCruiseSpeed + wobble + lateWave + p.styleBias * Math.sin(this.raceTimeSec * 0.25 + p.surgePhase));
          p.currentSpeed = desiredSpeed * (0.32 + 0.68 * ramp);
          p.x += p.currentSpeed * dt;

          // Gentle climb inside meadow lane bounds so planes never float up onto the cliff/sky
          const climbFactor = Math.min(1, Math.max(0, (p.x - 16) / 130));
          const baseAlt = (10 + (1 - p.lane) * 14) * climbFactor;
          const targetAlt = baseAlt + Math.sin(this.raceTimeSec * 1.4 + p.wobblePhase) * 6 * climbFactor;
          p.y += (targetAlt - p.y) * Math.min(1, dt * 2.2);
          p.pitch = Math.max(-0.18, Math.min(0.2, (targetAlt - p.y) * 0.01 - 0.025 * climbFactor));

          // Engine sputter telegraph 0.75s before explosion
          const timeLeft = p.crashTime - this.raceTimeSec;
          if (timeLeft <= 0.75 && timeLeft > 0) {
            p.smokeIntensity = 1 - timeLeft / 0.75;
            if (Math.random() < dt * 22) {
              this.spawnParticle({
                x: p.x - 10,
                y: p.y,
                lane: p.lane,
                vx: -12,
                vy: 10 + Math.random() * 14,
                size: 4.5 + p.smokeIntensity * 5,
                alpha: 0.72,
                maxLife: 0.65,
                color: '#3f3638',
                kind: 'darkSmoke',
                rotation: 0,
                vRot: 0,
              });
            }
          }

          if (this.raceTimeSec >= p.crashTime || this.raceTimeSec >= MAX_RACE_DURATION_SEC) {
            const wasFocusedLeader = p.code === this.focusedPlaneCode;
            const crashX = p.x;
            p.crashed = true;
            p.crashElapsedSec = 0;
            p.crashDistance = Math.round(p.x);
            p.vy = 0;
            this.spawnExplosion(p.x, p.y, p.lane, p.color);
            if (shouldPlayPlaneSound(this.raceTimeSec, p.code, this.focusedPlaneCode)) {
              this.sound.playCrash();
            }
            if (wasFocusedLeader) {
              // Immediately hand camera focus to the nearest surviving plane (never wait on empty sky!)
              let nearest: PlaneActor | null = null;
              let bestDist = Infinity;
              for (const cand of this.planes) {
                if (cand.crashed) continue;
                const d = Math.abs(crashX - cand.x);
                if (d < bestDist || (d === bestDist && (!nearest || cand.x > nearest.x))) {
                  bestDist = d;
                  nearest = cand;
                }
              }
              if (nearest) {
                this.focusedPlaneCode = nearest.code;
                this.raceMaxCameraX = -9999;
                this.leaderRefocusTimerSec = 1.25;
              }
            }
            this.pushHud(true);
          }
        } else {
          p.crashElapsedSec += dt;
        }
      }

      if (this.leaderRefocusTimerSec > 0) {
        this.leaderRefocusTimerSec = Math.max(0, this.leaderRefocusTimerSec - dt);
      }

      // Keep focused plane on a surviving plane (prefer focusedPlaneCode during quick refocus)
      let activeFocused = this.focusedPlaneCode
        ? this.planes.find((p) => !p.crashed && p.code === this.focusedPlaneCode) ?? null
        : null;
      if (!activeFocused) {
        for (const p of this.planes) {
          if (!p.crashed && (!activeFocused || p.x > activeFocused.x)) {
            activeFocused = p;
          }
        }
        this.focusedPlaneCode = activeFocused?.code ?? null;
      }
      this.sound.updateRaceEngineAudio(true, this.raceTimeSec, activeFocused?.currentSpeed ?? 95);

      this.snapshotAccumSec += dt;
      if (this.snapshotAccumSec >= SNAPSHOT_SAMPLE_INTERVAL) {
        this.snapshotAccumSec = 0;
        this.captureRaceSnapshot();
      }

      // Top-3-only overtake detection (after 4.2s takeoff & leader closeup settle, spaced >= 1.8s apart)
      if (
        this.raceTimeSec > 4.2 &&
        this.raceTimeSec - this.lastClipSpawnRaceTime >= 1.8 &&
        this.activeClips.length < MAX_OVERTAKE_CLIPS
      ) {
        const events = detectOvertakes(
          this.prevPlaneX,
          this.planes,
          this.pairCooldowns,
          this.raceTimeSec,
          this.activeClips.length,
        );
        if (events.length > 0) {
          this.lastClipSpawnRaceTime = this.raceTimeSec;
        }
        for (const ev of events) {
          if (this.activeClips.length >= MAX_OVERTAKE_CLIPS) break;
          const a = COUNTRY_BY_CODE.get(ev.overtakerCode);
          const b = COUNTRY_BY_CODE.get(ev.overtakenCode);
          if (!a || !b) continue;
          const startRaceTime = Math.max(0, this.raceTimeSec - OVERTAKE_BEFORE_SEC);
          const endRaceTime = this.raceTimeSec + OVERTAKE_AFTER_SEC;
          this.activeClips.push({
            id: this.nextClipId++,
            pairKey: ev.pairKey,
            overtakerCode: a.code,
            overtakenCode: b.code,
            overtakerName: a.name,
            overtakenName: b.name,
            overtakerFlag: a.flag,
            overtakenFlag: b.flag,
            passRaceTime: this.raceTimeSec,
            startRaceTime,
            endRaceTime,
            playheadRaceTime: startRaceTime,
            startedAtRealMs: this.lastFrameMs,
            opacity: 0.25,
          });
          this.showAnnouncement(
            `${a.name} overtakes ${b.name}`,
            'overtake',
            a.color,
            2200,
          );
          if (
            shouldPlayPlaneSound(this.raceTimeSec, ev.overtakerCode, this.focusedPlaneCode) ||
            shouldPlayPlaneSound(this.raceTimeSec, ev.overtakenCode, this.focusedPlaneCode)
          ) {
            this.sound.playOvertake();
          }
        }
      }

      if (aliveCount === 0) {
        this.captureRaceSnapshot();
        this.startEndPhase();
      }
    } else if (this.phase === 'end') {
      this.sound.updateRaceEngineAudio(false, 0, 0);
      this.phaseTimerSec -= dt;
      // Continuous corner confetti bursts from bottom-left and bottom-right
      if (this.phaseTimerSec > 1.8 && Math.random() < dt * 1.4) {
        this.spawnCornerCelebrationBurst(6);
      }
      // In the final 1.7s of End phase, smoothly contract lanes if stale nations are pruned
      if (this.phaseTimerSec <= 1.7 && this.pendingRemovedCodes.length > 0 && !this.removalTriggeredThisEnd) {
        this.triggerRemovalTransition();
      }
      if (this.phaseTimerSec <= 0) {
        this.gameNumber += 1;
        resetForNextRound(this.voteState);
        this.startVotePhase();
      }
    }

    if (this.phase !== 'race') {
      this.sound.updateRaceEngineAudio(false, 0, 0);
    }

    // Advance cached 4-frame crash VFX animations and prune completed ones
    if (this.crashEffects.length > 0) {
      this.crashEffects = this.crashEffects.filter((fx) => {
        fx.elapsed += dt;
        return fx.elapsed < fx.duration;
      });
    }

    // Advance queued FIFO announcements (one line at a time, 2.5s each)
    this.pumpAnnouncementQueue();

    // Advance slow-motion split-screen clips at 0.4x speed with smooth fade-in / fade-out
    if (this.activeClips.length > 0) {
      const nowMs = this.lastFrameMs;
      const fadeRealSec = 0.28;
      const fadeSimSec = fadeRealSec * OVERTAKE_SLOWMO_RATE;
      const remaining: OvertakeClip[] = [];
      for (const clip of this.activeClips) {
        const maxAvailable =
          this.raceSnapshots.length > 0
            ? this.raceSnapshots[this.raceSnapshots.length - 1].raceTime
            : clip.endRaceTime;
        const effectiveEnd = Math.min(clip.endRaceTime, this.phase === 'end' ? maxAvailable : clip.endRaceTime);
        clip.playheadRaceTime += dt * OVERTAKE_SLOWMO_RATE;
        const ageSec = Math.max(0, (nowMs - clip.startedAtRealMs) / 1000);
        const fadeIn = Math.min(1, 0.22 + (ageSec / fadeRealSec) * 0.78);
        const remSim = effectiveEnd - clip.playheadRaceTime;
        const fadeOut = Math.min(1, Math.max(0, remSim / Math.max(0.001, fadeSimSec)));
        clip.opacity = Math.min(fadeIn, fadeOut);
        if (clip.playheadRaceTime <= effectiveEnd && (this.phase !== 'end' || clip.playheadRaceTime < maxAvailable - 0.04)) {
          remaining.push(clip);
        }
      }
      if (remaining.length !== this.activeClips.length) {
        this.activeClips = remaining;
        this.pushHud(true);
      }
    }

    this.updateParticles(dt);
    this.updateCamera(dt);
  }

  private updateCamera(dt: number): void {
    const viewW = this.canvas.width / (window.devicePixelRatio || 1);
    const isRefocusing = this.leaderRefocusTimerSec > 0;
    const lerp = 1 - Math.exp(-(isRefocusing ? 6.8 : 3.4) * dt);
    const zoomLerp = 1 - Math.exp(-(this.raceTimeSec >= 15 ? 1.9 : 1.25) * dt);
    const countZoomScale = Math.max(0.62, Math.min(1.0, Math.sqrt(20 / Math.max(20, this.effectivePlaneCount))));

    let targetCenterX = -40;
    let targetZoom = Math.max(0.75, viewW / 320);

    if (this.phase === 'vote' || this.phase === 'join' || this.phase === 'points') {
      targetZoom = Math.max(0.64, Math.min(1.48, (viewW / 320) * countZoomScale));
      targetCenterX = -(viewW / (2 * targetZoom)) * 0.52;
    } else if (this.phase === 'race') {
      const flying = this.planes.filter((p) => !p.crashed);
      const sorted = [...(flying.length > 0 ? flying : this.planes)].sort((a, b) => b.x - a.x);
      const leader =
        (this.focusedPlaneCode ? flying.find((p) => p.code === this.focusedPlaneCode) : null) ??
        sorted[0];
      const second = sorted.find((p) => p.code !== leader?.code);

      if (this.raceTimeSec <= 4.0) {
        // First 4 seconds: zoom out so ALL flying planes are clearly visible across the runway & meadow
        let minX = Infinity;
        let maxX = -Infinity;
        for (const p of sorted) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
        }
        const rawSpan = maxX - minX + 120;
        const span = Math.max(200, Math.min(520, rawSpan));
        targetCenterX = maxX > 40 ? Math.max((minX + maxX) * 0.5, maxX - span * 0.44) : (minX + maxX) * 0.5;
        targetZoom = Math.max(0.56, Math.min(1.06, (viewW / span) * Math.max(0.84, countZoomScale)));
      } else if (leader) {
        // Zoom in heroically after 15 seconds while keeping nose + trailing towed flag comfortably centered!
        const lateRamp = Math.max(0, Math.min(1, (this.raceTimeSec - 15.0) / 1.8));
        const baseCloseup = Math.max(1.22, Math.min(1.68, viewW / 245));
        const lateCloseup = Math.max(1.55, Math.min(2.15, viewW / 195));
        const closeupZoom = baseCloseup + (lateCloseup - baseCloseup) * lateRamp;

        const gap = second ? Math.max(0, leader.x - second.x) : 999;
        const duelThreshold = lateRamp > 0.3 ? 48 : 66;
        if (gap < duelThreshold && second && !isRefocusing) {
          const w = 1 - gap / duelThreshold;
          const duelSpan = Math.max(120, gap * 1.8 + 98);
          const duelZoom = Math.max(1.08, Math.min(closeupZoom * 0.94, viewW / duelSpan));
          targetZoom = closeupZoom + (duelZoom - closeupZoom) * w;
          const midX = (leader.x + second.x) * 0.5;
          const soloX = leader.x - (viewW / targetZoom) * 0.03;
          targetCenterX = soloX + (midX - soloX) * w;
        } else {
          targetZoom = closeupZoom;
          // Center closely on the leader plane (slight 3% shift keeps towed flag & nose both inside viewport!)
          targetCenterX = leader.x - (viewW / targetZoom) * 0.03;
        }
      }

      // Prevent jitter backward while flying normally, EXCEPT immediately after a leader crashes
      if (!isRefocusing && this.raceMaxCameraX > -9000) {
        targetCenterX = Math.max(this.raceMaxCameraX, targetCenterX);
      }
      // Hard safety clamp so the focused leader NEVER drifts past right edge of viewport
      if (leader) {
        const minSafeCenterX = leader.x - (viewW / Math.max(0.8, this.camera.zoom)) * 0.22;
        if (targetCenterX < minSafeCenterX) {
          targetCenterX = minSafeCenterX;
        }
      }
    } else if (this.phase === 'end') {
      const winner = this.planes.find((p) => p.code === this.winnerCodeThisRound);
      if (winner) {
        targetCenterX = winner.x - (viewW / Math.max(1.1, this.camera.zoom)) * 0.03;
        targetZoom = Math.max(1.38, Math.min(2.1, viewW / 215)) * (this.removalTriggeredThisEnd ? countZoomScale : 1);
      }
    }

    this.camera.centerX += (targetCenterX - this.camera.centerX) * lerp;
    if (this.phase === 'race') {
      if (isRefocusing) {
        this.raceMaxCameraX = this.camera.centerX;
      } else {
        this.raceMaxCameraX = Math.max(this.raceMaxCameraX, this.camera.centerX);
      }
    }
    this.camera.zoom += (targetZoom - this.camera.zoom) * zoomLerp;

    // Zero backward/sideways shake on crashes so flight stays silky smooth
    this.camera.shakeX = 0;
    this.camera.shakeY = 0;
  }

  private render(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = this.canvas.clientWidth || 360;
    const cssH = this.canvas.clientHeight || 640;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const top5Codes = new Set(
      computeTop5(this.scores, this.wins, this.voteState.roundVotes, this.voteState.activeRoster)
        .filter((e) => e.score > 0)
        .map((e) => e.code),
    );
    let leaderCode: string | null = null;
    let maxX = -Infinity;
    for (const p of this.planes) {
      if (!p.crashed && p.x > maxX) {
        maxX = p.x;
        leaderCode = p.code;
      }
    }

    // Reuse pre-allocated renderPlanesBuffer to avoid GC spikes during 60fps flight
    this.renderPlanesBuffer.length = this.planes.length;
    for (let i = 0; i < this.planes.length; i++) {
      const p = this.planes[i];
      const existing = this.renderPlanesBuffer[i];
      if (existing) {
        existing.code = p.code;
        existing.name = p.name;
        existing.flag = p.flag;
        existing.color = p.color;
        existing.stripeColor = p.stripeColor;
        existing.lane = p.lane;
        existing.laneNumber = i + 1;
        existing.x = p.x;
        existing.y = p.y;
        existing.pitch = p.pitch;
        existing.speed = p.currentSpeed;
        existing.propPhase = p.propPhase;
        existing.crashed = p.crashed;
        existing.crashElapsedSec = p.crashElapsedSec;
        existing.smokeIntensity = p.smokeIntensity;
        existing.voteFlash = p.voteFlash;
        existing.joinHighlight = p.joinHighlight;
        existing.opacity = p.opacity;
        existing.votes = this.voteState.roundVotes.get(p.code) ?? 0;
        existing.isTop5 = top5Codes.has(p.code);
        existing.isWinner = this.phase === 'end' && p.code === this.winnerCodeThisRound;
        existing.isLeader = this.phase === 'race' && p.code === leaderCode;
      } else {
        this.renderPlanesBuffer[i] = {
          code: p.code,
          name: p.name,
          flag: p.flag,
          color: p.color,
          stripeColor: p.stripeColor,
          lane: p.lane,
          laneNumber: i + 1,
          x: p.x,
          y: p.y,
          pitch: p.pitch,
          speed: p.currentSpeed,
          propPhase: p.propPhase,
          crashed: p.crashed,
          crashElapsedSec: p.crashElapsedSec,
          smokeIntensity: p.smokeIntensity,
          voteFlash: p.voteFlash,
          joinHighlight: p.joinHighlight,
          opacity: p.opacity,
          votes: this.voteState.roundVotes.get(p.code) ?? 0,
          isTop5: top5Codes.has(p.code),
          isWinner: this.phase === 'end' && p.code === this.winnerCodeThisRound,
          isLeader: this.phase === 'race' && p.code === leaderCode,
        };
      }
    }

    renderGameCanvas(this.ctx, {
      width: cssW,
      height: cssH,
      timeSec: this.elapsedSec,
      phase: this.phase,
      raceTimeSec: this.raceTimeSec,
      gridBlend: this.gridBlend,
      effectivePlaneCount: this.effectivePlaneCount,
      mapTheme: getMapTheme(this.gameNumber),
      camera: this.camera,
      planes: this.renderPlanesBuffer,
      crashEffects: this.crashEffects,
      particles: this.particles,
      clips: this.activeClips,
      sampleFrameAt: this.sampleFrameAt,
    });
  }

  private pushHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudPushMs < 140) return;
    this.lastHudPushMs = now;
    this.onHudUpdate(this.getHudSnapshot());
  }

  private loop = (nowMs: number): void => {
    if (!this.running) return;
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    this.updateSimulation(dt);
    this.render();
    this.pushHud(false);

    if (this.keepRunningInBackground && typeof document !== 'undefined' && document.hidden) {
      this.bgTimerId = window.setTimeout(() => {
        this.bgTimerId = null;
        this.loop(performance.now());
      }, 33);
    } else {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };
}
