import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bomb,
  EyeOff,
  Maximize2,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FallingPickaxeEngine } from '../engine';
import { createInitialOreCounts } from '../rules';
import {
  ALL_PICKAXE_TIERS,
  PICKAXE_LABELS,
  type PickaxeHudStats,
  type SpeedMode,
} from '../types';

interface GameScreenProps {
  onBack?: () => void;
  outputOnly?: boolean;
  nativeAudioCapture?: boolean;
  forceMuted?: boolean;
}

const INITIAL_STATS: PickaxeHudStats = {
  depthY: 0,
  pickaxeTier: 'iron_pickaxe',
  damage: 6,
  isEnlarged: false,
  enlargeRemainingSec: 0,
  speedMode: 'Normal',
  speedRemainingSec: 0,
  activeTnts: 0,
  autoEvents: true,
  muted: false,
  volume: 0.8,
  ores: createInitialOreCounts(),
  blocksBroken: 0,
  lastEventLabel: null,
};

const SPEED_OPTIONS: SpeedMode[] = ['Slow', 'Normal', 'Fast'];

export function GameScreen({
  onBack,
  outputOnly = false,
  nativeAudioCapture = false,
  forceMuted = false,
}: GameScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FallingPickaxeEngine | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const [stats, setStats] = useState<PickaxeHudStats>(INITIAL_STATS);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [cleanFeed, setCleanFeed] = useState(outputOnly);
  const drawerOpenRef = useRef(false);

  useEffect(() => {
    drawerOpenRef.current = drawerOpen;
  }, [drawerOpen]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new FallingPickaxeEngine(canvas, {
      onStats: (next) => setStats(next),
    });
    engineRef.current = engine;

    if (nativeAudioCapture) {
      engine.setSilentCaptureMode(true);
      engine.setMuted(false);
    } else if (forceMuted) {
      engine.setMuted(true);
    } else {
      engine.setMuted(false);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      if (key === 'escape') {
        if (drawerOpenRef.current) {
          e.preventDefault();
          setDrawerOpen(false);
        } else if (!outputOnly && onBackRef.current) {
          e.preventDefault();
          onBackRef.current();
        }
      } else if (key === 't') {
        e.preventDefault();
        engine.spawnTnt();
      } else if (key === 'm' && e.shiftKey) {
        e.preventDefault();
        engine.spawnMegaTnt();
      } else if (key === 'm' && !outputOnly) {
        e.preventDefault();
        engine.toggleMute();
      } else if (key === 'b') {
        e.preventDefault();
        engine.triggerEnlarge();
      } else if (key === 'p') {
        e.preventDefault();
        engine.cyclePickaxeTier();
      } else if (key === 'c' && !outputOnly) {
        e.preventDefault();
        setDrawerOpen(false);
        setCleanFeed((v) => !v);
      }
    };

    // Listen for live YouTube chat messages forwarded from BroadcastView or Android VirtualGameRenderer
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: unknown;
        authorName?: unknown;
        username?: unknown;
        text?: unknown;
        kind?: unknown;
      } | null;
      if (!data) return;
      if (data.type === 'STREAM_LIVE_CHAT') {
        const text = typeof data.text === 'string' ? data.text : '';
        const author = typeof data.authorName === 'string' ? data.authorName : undefined;
        engine.applyChatCommand(text, author);
      } else if (data.type === 'STREAM_LIVE_COMMAND') {
        const kind = typeof data.kind === 'string' ? data.kind : '';
        const user = typeof data.username === 'string' ? data.username : undefined;
        if (kind === 'tnt') engine.spawnTnt(user);
        else if (kind === 'speedboost') engine.setSpeedMode('Fast', user);
        else if (kind === 'jumpboost') engine.triggerEnlarge(user);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('message', onMessage);
      engine.dispose();
      engineRef.current = null;
    };
  }, [outputOnly, nativeAudioCapture, forceMuted]);

  const hideChrome = outputOnly || cleanFeed;

  return (
    <main className="relative flex h-dvh w-screen items-center justify-center overflow-hidden bg-[#09090b] select-none">
      {/* Vertical 9:16 Live Stream Stage */}
      <div
        className={
          outputOnly
            ? 'relative h-full w-full overflow-hidden bg-[#09090b]'
            : 'relative h-full w-full overflow-hidden bg-[#09090b] sm:h-dvh sm:w-auto sm:aspect-[9/16] sm:border-x sm:border-zinc-800'
        }
        style={{ maxWidth: '100vw', maxHeight: '100dvh' }}
      >
        <canvas
          ref={canvasRef}
          data-testid="pickaxe-canvas"
          aria-label="Falling Pickaxe vertical mine shaft gameplay"
          className="pointer-events-none block h-full w-full"
        />
      </div>

      {/* Back to platform button */}
      {!hideChrome && onBack && (
        <button
          type="button"
          onClick={onBack}
          className="fixed left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111113]/95 px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900 sm:left-5 sm:top-5"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>
      )}

      {/* Minimal Floating Controls */}
      {!hideChrome && (
        <div
          aria-label="Game controls"
          className="pointer-events-none fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-20 flex flex-col items-end gap-2 sm:right-5 sm:top-5"
        >
          <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111113]/95 p-1">
            <button
              type="button"
              tabIndex={-1}
              onClick={() => engineRef.current?.spawnTnt()}
              aria-label="Drop TNT"
              title="Drop TNT (T)"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-zinc-200 transition-colors hover:bg-zinc-800"
            >
              <Bomb className="h-4 w-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => engineRef.current?.toggleMute()}
              aria-label={stats.muted ? 'Unmute audio' : 'Mute audio'}
              title={stats.muted ? 'Unmute (M)' : 'Mute (M)'}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-zinc-200 transition-colors hover:bg-zinc-800"
            >
              {stats.muted ? (
                <VolumeX className="h-4 w-4 text-zinc-400" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setDrawerOpen((v) => !v)}
              aria-label={drawerOpen ? 'Close settings' : 'Open settings'}
              aria-expanded={drawerOpen}
              title="Game controls"
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors ${
                drawerOpen ? 'bg-zinc-800 text-white' : 'text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              {drawerOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <SlidersHorizontal className="h-4 w-4" />
              )}
            </button>
          </div>

          {drawerOpen && (
            <div className="pointer-events-auto w-[256px] rounded-xl border border-zinc-800 bg-[#111113] p-4">
              <div className="flex flex-col gap-4">
                {/* Actions */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.spawnTnt()}
                    className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-900"
                  >
                    <Bomb className="h-3.5 w-3.5" />
                    TNT
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.spawnMegaTnt()}
                    className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#fafafa] px-2.5 text-xs font-semibold text-[#09090b] transition-opacity hover:opacity-90"
                  >
                    Mega TNT
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.triggerEnlarge()}
                    className="col-span-2 inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    {stats.isEnlarged
                      ? `Big Pickaxe (${stats.enlargeRemainingSec}s)`
                      : 'Big Pickaxe (3×)'}
                  </button>
                </div>

                {/* Speed Mode */}
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-medium tracking-[0.06em] text-zinc-400">
                    Speed
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
                    {SPEED_OPTIONS.map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => engineRef.current?.setSpeedMode(mode)}
                        className={`cursor-pointer rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          stats.speedMode === mode
                            ? 'bg-zinc-800 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pickaxe Tier */}
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-medium tracking-[0.06em] text-zinc-400">
                    Pickaxe Tier
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {ALL_PICKAXE_TIERS.map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => engineRef.current?.setPickaxeTier(tier)}
                        className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          stats.pickaxeTier === tier
                            ? 'border-zinc-500 bg-zinc-800 text-white'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {PICKAXE_LABELS[tier]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Volume */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="pickaxe-audio-volume"
                      className="font-medium tracking-[0.06em] text-zinc-400"
                    >
                      Sound level
                    </label>
                    <span className="font-mono-num text-zinc-200">
                      {stats.muted ? 'Muted' : `${Math.round(stats.volume * 100)}%`}
                    </span>
                  </div>
                  <input
                    id="pickaxe-audio-volume"
                    type="range"
                    min="0"
                    max="100"
                    value={stats.muted ? 0 : Math.round(stats.volume * 100)}
                    onChange={(e) => engineRef.current?.setVolume(Number(e.target.value) / 100)}
                    className="studio-slider"
                  />
                </div>

                {/* Auto events + stats */}
                <div className="border-t border-zinc-800 pt-3">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Auto Events</span>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.setAutoEvents(!stats.autoEvents)}
                      className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        stats.autoEvents
                          ? 'border-zinc-500 bg-zinc-800 text-white'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                      }`}
                    >
                      {stats.autoEvents ? 'On' : 'Off'}
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-zinc-400">
                    <span>Depth</span>
                    <span className="font-mono-num text-zinc-100">Y: {stats.depthY}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-zinc-400">
                    <span>Blocks Broken</span>
                    <span className="font-mono-num text-zinc-100">{stats.blocksBroken}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 border-t border-zinc-800 pt-3">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.resetWorld()}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Mine
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setCleanFeed(true);
                    }}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-900"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    Hide Controls (C)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Subtle reveal button in manual clean feed mode */}
      {!outputOnly && cleanFeed && (
        <button
          type="button"
          onClick={() => setCleanFeed(false)}
          aria-label="Show controls"
          title="Show controls (C)"
          className="fixed right-2 top-[max(0.5rem,env(safe-area-inset-top))] z-30 h-10 w-10 cursor-pointer rounded-md opacity-0 transition-opacity hover:opacity-60 focus-visible:opacity-90"
        >
          <SlidersHorizontal className="mx-auto h-4 w-4 text-zinc-200" />
        </button>
      )}
    </main>
  );
}
