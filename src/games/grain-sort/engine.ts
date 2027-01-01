import { AsmrAudioEngine } from './audio';
import {
  type ChoreoController,
  createChoreoController,
  stepChoreography,
} from './choreography';
import {
  createGrainField,
  createInitialChopsticks,
  stepChopstickKinematics,
  stepPhysics,
} from './physics';
import { GrainRenderer } from './renderer';
import type { Chopstick, FrameMode, GameMode, Grain, SimStats, SortingPace } from './types';
import { PACE_MULTIPLIER, WORLD_H, WORLD_W } from './types';

export interface EngineCallbacks {
  onStats: (stats: SimStats) => void;
}

/**
 * Isolated 60fps 24/7 auto-running simulation engine driving physics,
 * autonomous chopstick choreography, photorealistic canvas rendering,
 * and binaural ASMR Web Audio synthesis. Zero canvas interactivity.
 */
export class GrainSortingEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private renderer: GrainRenderer;
  private audio: AsmrAudioEngine;
  private resizeObserver: ResizeObserver;
  private callbacks: EngineCallbacks;

  private grains: Grain[] = [];
  private chopsticks: [Chopstick, Chopstick];
  private choreo: ChoreoController;
  private initialMixedCount = 1;

  private mode: GameMode = 'playing';
  private pace: SortingPace = 'natural';
  private muted = false;
  private volume = 0.85;
  private frameMode: FrameMode = 'vertical';
  private cleanFeed = false;

  private rafId: number | null = null;
  private lastTime = 0;
  private statsEmitAccum = 0;
  private lastMixed = 0;
  private lastRefilling = false;

  // Cached canvas projection
  private cssW = WORLD_W;
  private cssH = WORLD_H;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;
    this.callbacks = callbacks;

    this.renderer = new GrainRenderer();
    this.audio = new AsmrAudioEngine();

    const field = createGrainField(20270101);
    this.grains = field.grains;
    this.initialMixedCount = field.initialMixedCount;
    this.lastMixed = field.initialMixedCount;
    this.chopsticks = createInitialChopsticks();
    this.choreo = createChoreoController(900142);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    this.handleResize();

    this.bindAudioUnlock();
    this.syncBodyState();
    this.emitStats();

    // Render crisp initial frame immediately before starting loop
    this.renderer.render(this.ctx, this.grains, this.chopsticks, 0.016);
    this.startLoop();
  }

  private bindAudioUnlock(): void {
    const onFirstGesture = () => {
      this.audio.unlock();
    };

    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { once: true, passive: true });

    this.cleanupAudioListeners = () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }

  private cleanupAudioListeners: () => void = () => {};

  private handleResize(): void {
    const host = this.canvas.parentElement ?? this.canvas;
    const rect = host.getBoundingClientRect();
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = Math.max(100, Math.round(rect.width));
    const h = Math.max(100, Math.round(rect.height));
    this.cssW = w;
    this.cssH = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(
      this.canvas.width / WORLD_W,
      0,
      0,
      this.canvas.height / WORLD_H,
      0,
      0
    );
  }

  private startLoop(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.max(0.001, Math.min(0.05, rawDt));

      this.update(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    const paceMult = PACE_MULTIPLIER[this.pace];
    const choreoRes = stepChoreography(
      this.choreo,
      this.grains,
      this.chopsticks,
      dt,
      paceMult
    );

    const stickStiffness = this.pace === 'brisk' ? 17.5 : this.pace === 'calm' ? 11.5 : 14.2;
    stepChopstickKinematics(this.chopsticks[0], dt, stickStiffness);
    stepChopstickKinematics(this.chopsticks[1], dt, stickStiffness);

    let physRes;
    if (dt > 0.025) {
      const subDt = dt * 0.5;
      const sub1 = stepPhysics(this.grains, this.chopsticks, subDt);
      physRes = stepPhysics(this.grains, this.chopsticks, subDt);
      if (sub1.events.length > 0) {
        for (let i = 0; i < sub1.events.length; i++) {
          physRes.events.push(sub1.events[i]);
        }
      }
    } else {
      physRes = stepPhysics(this.grains, this.chopsticks, dt);
    }

    // Spawn subtle micro-dust during scatter landing cascades
    if (choreoRes.isRefilling && physRes.events.length > 0) {
      for (let i = 0; i < physRes.events.length; i++) {
        const ev = physRes.events[i];
        if (ev.type === 'pour_land' && Math.random() < 0.25) {
          this.renderer.spawnPourDust(ev.x, ev.y, ev.kind ?? 'rice');
        }
      }
    }

    const allEvents = choreoRes.newEvents.length > 0
      ? choreoRes.newEvents.concat(physRes.events)
      : physRes.events;
    this.audio.playEvents(allEvents, false);

    const stickEnergy = this.chopsticks[0].pushEnergy + this.chopsticks[1].pushEnergy;
    const activePanX = (this.chopsticks[0].tipX + this.chopsticks[1].tipX) * 0.5;
    this.audio.updateContinuousBeds(
      physRes.kineticEnergy,
      stickEnergy,
      activePanX,
      choreoRes.isRefilling,
      choreoRes.spawnedGrains,
      false
    );

    this.lastMixed = physRes.mixedRemaining;
    this.lastRefilling = choreoRes.isRefilling;

    // Re-ensure viewport transform stays exact every frame
    this.ctx.setTransform(
      this.canvas.width / WORLD_W,
      0,
      0,
      this.canvas.height / WORLD_H,
      0,
      0
    );

    this.renderer.render(this.ctx, this.grains, this.chopsticks, dt);

    // Throttle React HUD state sync to ~4Hz (decoupled from 60fps loop!)
    this.statsEmitAccum += dt;
    if (this.statsEmitAccum >= 0.25) {
      this.statsEmitAccum = 0;
      this.emitStats();
    }
  }

  private syncBodyState(): void {
    document.body.dataset.state = this.mode;
    document.body.dataset.refilling = this.lastRefilling ? 'true' : 'false';
  }

  private emitStats(): void {
    this.syncBodyState();
    const sorted = Math.max(0, this.initialMixedCount - this.lastMixed);
    this.callbacks.onStats({
      mode: this.mode,
      pace: this.pace,
      muted: this.muted,
      volume: this.volume,
      frameMode: this.frameMode,
      cleanFeed: this.cleanFeed,
      lentilsSorted: this.choreo.sortedLentilsTotal,
      riceSorted: this.choreo.sortedRiceTotal,
      mixedRemaining: this.lastMixed,
      initialMixed: this.initialMixedCount,
      cycleCount: this.choreo.cycleCount,
      isRefilling: this.lastRefilling,
      cycleProgress: Math.max(0, Math.min(1, sorted / Math.max(1, this.initialMixedCount))),
      activeMotion: this.choreo.activeLabel,
    });
  }

  public setSilentCaptureMode(enabled: boolean): void {
    this.audio.setSilentCaptureMode(enabled);
    if (enabled) {
      this.audio.unlock();
    }
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.setMuted(muted);
    this.emitStats();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.emitStats();
  }

  public setVolume(val: number): void {
    this.audio.unlock();
    this.volume = Math.max(0, Math.min(1, val));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
      this.audio.setMuted(false);
    }
    this.audio.setVolume(this.volume);
    this.emitStats();
  }

  public setPace(pace: SortingPace): void {
    this.pace = pace;
    this.emitStats();
  }

  public toggleCleanFeed(): void {
    this.cleanFeed = !this.cleanFeed;
    this.emitStats();
  }

  public getCssSize(): { w: number; h: number } {
    return { w: this.cssW, h: this.cssH };
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver.disconnect();
    this.cleanupAudioListeners();
    this.audio.dispose();
  }
}
