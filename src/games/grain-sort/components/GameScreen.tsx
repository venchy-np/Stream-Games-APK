import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, EyeOff, SlidersHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import { GrainSortingEngine } from '../engine';
import type { SimStats, SortingPace } from '../types';

interface GameScreenProps {
  onBack?: () => void;
  outputOnly?: boolean;
  nativeAudioCapture?: boolean;
  forceMuted?: boolean;
}

const INITIAL_STATS: SimStats = {
  mode: 'playing',
  pace: 'natural',
  muted: false,
  volume: 0.85,
  frameMode: 'vertical',
  cleanFeed: false,
  lentilsSorted: 0,
  riceSorted: 0,
  mixedRemaining: 810,
  initialMixed: 810,
  cycleCount: 1,
  isRefilling: false,
  cycleProgress: 0,
  activeMotion: 'Sorting',
};

const PACE_OPTIONS: { value: SortingPace; label: string }[] = [
  { value: 'calm', label: 'Calm' },
  { value: 'natural', label: 'Natural' },
  { value: 'brisk', label: 'Brisk' },
];

export function GameScreen({
  onBack,
  outputOnly = false,
  nativeAudioCapture = false,
  forceMuted = false,
}: GameScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GrainSortingEngine | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const [stats, setStats] = useState<SimStats>(INITIAL_STATS);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerOpenRef = useRef(false);

  useEffect(() => {
    drawerOpenRef.current = drawerOpen;
  }, [drawerOpen]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new GrainSortingEngine(canvas, {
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

    if (outputOnly) {
      engine.toggleCleanFeed();
    } else {
      const params = new URLSearchParams(window.location.search);
      if (params.get('clean') === '1') {
        engine.toggleCleanFeed();
      }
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
      } else if (key === 'm' && !outputOnly) {
        e.preventDefault();
        engine.toggleMute();
      } else if (key === 'c' && !outputOnly) {
        e.preventDefault();
        setDrawerOpen(false);
        engine.toggleCleanFeed();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engine.dispose();
      engineRef.current = null;
    };
  }, [outputOnly, nativeAudioCapture, forceMuted]);

  const handleMuteToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    engineRef.current?.toggleMute();
  };

  const handleCleanToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    setDrawerOpen(false);
    engineRef.current?.toggleCleanFeed();
  };

  const hideChrome = outputOnly || stats.cleanFeed;

  return (
    <main className="relative flex h-dvh w-screen items-center justify-center overflow-hidden bg-[#09090b] select-none">
      {/* Vertical 9:16 24/7 Live Stream Stage */}
      <div
        className={
          outputOnly
            ? 'relative h-full w-full overflow-hidden bg-[#161a1f]'
            : 'relative h-full w-full overflow-hidden bg-[#161a1f] sm:h-dvh sm:w-auto sm:aspect-[9/16] sm:border-x sm:border-zinc-800'
        }
        style={{ maxWidth: '100vw', maxHeight: '100dvh' }}
      >
        <canvas
          ref={canvasRef}
          data-testid="grain-canvas"
          aria-label="Overhead view of basmati rice and red lentils being sorted on matte slate with wooden chopsticks"
          className="pointer-events-none block h-full w-full"
        />
      </div>

      {/* Back to platform button in interactive preview mode */}
      {!hideChrome && onBack && (
        <button
          type="button"
          onClick={onBack}
          className="fixed left-3 top-3 z-20 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111113]/95 px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900 sm:left-5 sm:top-5"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>
      )}

      {/* Minimal Floating Broadcast Audio & Feed Controls (hidden in outputOnly or Clean Feed mode) */}
      {!hideChrome && (
        <div
          aria-label="Broadcast controls"
          className="pointer-events-none fixed right-3 top-3 z-20 flex flex-col items-end gap-2 sm:right-5 sm:top-5"
        >
          <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111113]/95 p-1">
            <button
              type="button"
              tabIndex={-1}
              onClick={handleMuteToggle}
              aria-label={stats.muted ? 'Unmute audio' : 'Mute audio'}
              title={stats.muted ? 'Unmute (M)' : 'Mute (M)'}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-zinc-200 transition-colors hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-zinc-400"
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
              onClick={(e) => {
                e.currentTarget.blur();
                setDrawerOpen((v) => !v);
              }}
              aria-label={drawerOpen ? 'Close settings' : 'Open settings'}
              aria-expanded={drawerOpen}
              title="Stream settings"
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-zinc-400 ${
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
            <div className="pointer-events-auto w-[236px] rounded-xl border border-zinc-800 bg-[#111113] p-4">
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-medium tracking-[0.06em] text-zinc-400">
                    Pace
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
                    {PACE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => engineRef.current?.setPace(opt.value)}
                        className={`cursor-pointer rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          stats.pace === opt.value
                            ? 'bg-zinc-800 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="grain-foley-volume"
                      className="font-medium tracking-[0.06em] text-zinc-400"
                    >
                      Foley level
                    </label>
                    <span className="font-mono-num text-zinc-200">
                      {stats.muted ? 'Muted' : `${Math.round(stats.volume * 100)}%`}
                    </span>
                  </div>
                  <input
                    id="grain-foley-volume"
                    type="range"
                    min="0"
                    max="100"
                    value={stats.muted ? 0 : Math.round(stats.volume * 100)}
                    onChange={(e) => engineRef.current?.setVolume(Number(e.target.value) / 100)}
                    className="studio-slider"
                  />
                </div>

                <div className="border-t border-zinc-800 pt-3">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Sorted</span>
                    <span className="font-mono-num text-zinc-100">
                      <span className="text-amber-400">{Math.round(stats.lentilsSorted)}</span>
                      {' · '}
                      <span>{Math.round(stats.riceSorted)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-zinc-400">
                    <span>Remaining</span>
                    <span className="font-mono-num text-zinc-100">
                      {Math.round(stats.mixedRemaining)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-zinc-400">
                    <span>Cycle</span>
                    <span className="font-mono-num text-zinc-100">
                      {Math.round(stats.cycleCount)} · {stats.activeMotion}
                    </span>
                  </div>
                </div>

                <div className="border-t border-zinc-800 pt-3">
                  <button
                    type="button"
                    onClick={handleCleanToggle}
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

      {/* Subtle top-right reveal icon when in manual Clean Feed mode (never shown in stream outputOnly) */}
      {!outputOnly && stats.cleanFeed && (
        <button
          type="button"
          onClick={handleCleanToggle}
          aria-label="Show controls"
          title="Show controls (C)"
          className="fixed right-2 top-2 z-30 h-10 w-10 cursor-pointer rounded-md opacity-0 transition-opacity hover:opacity-60 focus-visible:opacity-90"
        >
          <SlidersHorizontal className="mx-auto h-4 w-4 text-zinc-200" />
        </button>
      )}
    </main>
  );
}
