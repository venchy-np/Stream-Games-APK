import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { FlightOfNationsEngine } from '../engine';
import type { ChatMessage, GameSettings, HudSnapshot } from '../types';
import { FlagIcon } from './FlagIcon';

interface GameScreenProps {
  settings: GameSettings;
  onBack?: () => void;
  outputOnly?: boolean;
  nativeAudioCapture?: boolean;
  forceMuted?: boolean;
}

export function GameScreen({
  settings,
  onBack,
  outputOnly = false,
  nativeAudioCapture = false,
  forceMuted = false,
}: GameScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FlightOfNationsEngine | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'vote',
    phaseLabel: 'VOTE',
    timerSeconds: 10,
    votesThisRound: 0,
    planeCount: 20,
    activePlaneCount: 20,
    gameNumber: 1,
    mapThemeName: 'Sunset Valley',
    addedCountries: [],
    pointsAwards: [],
    top5: [],
    lastWinner: null,
    winnerShowcase: null,
    rankings: [],
    rosterOverlay: null,
    announcement: null,
    quotaNotice: null,
    activeClipCount: 0,
    chatSource: settings.chatSource,
    muted: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new FlightOfNationsEngine(canvas, settings, (snapshot) => {
      setHud(snapshot);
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
    engine.setKeepRunningInBackground(outputOnly || nativeAudioCapture);
    engine.start();

    return () => {
      engine.stop();
      engineRef.current = null;
    };
  }, [settings, outputOnly, nativeAudioCapture, forceMuted]);

  // Listen for live YouTube chat messages forwarded from BroadcastView or Android VirtualGameRenderer
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: unknown;
        id?: unknown;
        authorId?: unknown;
        authorName?: unknown;
        text?: unknown;
        timestampMs?: unknown;
      } | null;
      if (!data || data.type !== 'STREAM_LIVE_CHAT') return;
      const text = typeof data.text === 'string' ? data.text.trim() : '';
      if (!text) return;
      const authorName =
        typeof data.authorName === 'string' && data.authorName.trim()
          ? data.authorName.trim().slice(0, 60)
          : 'Viewer';
      const authorId =
        typeof data.authorId === 'string' && data.authorId.trim()
          ? data.authorId.trim()
          : authorName.toLowerCase();
      const id =
        typeof data.id === 'string' && data.id.trim()
          ? data.id.trim()
          : `bridge_${Date.now()}_${Math.random()}`;
      const timestampMs =
        typeof data.timestampMs === 'number' && Number.isFinite(data.timestampMs)
          ? data.timestampMs
          : Date.now();
      const msg: ChatMessage = { id, authorId, authorName, text, timestampMs };
      engineRef.current?.pushExternalMessages([msg]);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (outputOnly || !onBackRef.current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onBackRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [outputOnly]);

  const hasClips = hud.activeClipCount > 0 && hud.phase === 'race';

  return (
    <main
      className="fixed inset-0 h-dvh w-screen bg-[#171228] flex items-center justify-center overflow-hidden select-none"
      data-phase={hud.phase}
      data-round={hud.gameNumber}
      data-map={hud.mapThemeName}
      data-planes={hud.planeCount}
      data-active-planes={hud.activePlaneCount}
      data-votes={hud.votesThisRound}
      data-clips={hud.activeClipCount}
    >
      {/* Strict 9:16 portrait stage sized to fit viewport without overflow */}
      <div
        data-testid="game-stage"
        className={
          outputOnly
            ? 'relative h-full w-full bg-[#3268d6] overflow-hidden'
            : 'relative h-full max-w-full aspect-[9/16] bg-[#3268d6] overflow-hidden shadow-[0_0_60px_rgba(0,0,0,0.68)]'
        }
      >
        <canvas
          ref={canvasRef}
          data-testid="game-canvas"
          className="block h-full w-full"
        />

        {/* Minimal uncluttered HUD strictly kept inside top 14% clear zone & bottom <= 40px strip */}
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
          <div className="flex flex-col gap-1 px-2 pt-2">
            {/* Single top bar: TWO items only — timer + total active planes */}
            <header
              data-testid="top-bar"
              className="flex items-center justify-between rounded-md bg-[#18122b]/72 backdrop-blur-sm border border-[#facc15]/40 px-2.5 py-1 text-[#fffaf0] hud-text-shadow"
            >
              <span
                data-testid="phase-timer"
                className="font-display text-base font-extrabold tracking-wide tabular-nums text-[#facc15] leading-none whitespace-nowrap"
              >
                {hud.phaseLabel} {hud.timerSeconds}s
              </span>

              <span
                data-testid="active-plane-count"
                className="font-display text-base font-extrabold tabular-nums text-[#fffaf0] leading-none"
              >
                {hud.activePlaneCount}
              </span>
            </header>

            {/* Compact semi-transparent Top 5 strip: flag + name + score (NO ISO codes, stays above planes) */}
            {hud.top5.length > 0 && (
              <aside
                aria-label="Top 5 Nations"
                data-testid="top-5-box"
                className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 rounded-md bg-[#18122b]/58 backdrop-blur-sm px-2 py-1 text-[9.5px] text-[#fffaf0] hud-text-shadow"
              >
                {hud.top5.map((entry, idx) => (
                  <div
                    key={entry.code}
                    data-rank={idx + 1}
                    className="flex items-center gap-1 leading-tight whitespace-nowrap shrink-0"
                  >
                    <FlagIcon code={entry.code} alt={entry.name} className="h-2.5 w-3.5" />
                    <span className="max-w-[66px] truncate font-medium">{entry.name}</span>
                    <span className="font-display text-[10px] font-extrabold text-[#facc15] tabular-nums">
                      {entry.score}
                    </span>
                  </div>
                ))}
              </aside>
            )}
          </div>

          {/* Phase Overlays: Voting Time (10s), Added Countries (3s), Points Added (3s), Winner Reveal (5s) */}
          {hud.phase === 'vote' && (
            <div
              data-testid="voting-overlay"
              className="pointer-events-none mx-auto my-auto flex flex-col items-center rounded-xl bg-[#18122b]/72 border-2 border-[#facc15]/80 px-5 py-3 text-center shadow-[0_10px_32px_rgba(0,0,0,0.62)] backdrop-blur-sm hud-text-shadow"
            >
              <span className="font-sans text-[10px] font-bold tracking-[0.2em] text-sky-300 uppercase">
                {hud.mapThemeName}
              </span>
              <div className="mt-0.5 font-display text-3xl font-extrabold tracking-wider text-[#facc15] leading-none">
                VOTING TIME
              </div>
              <div className="mt-1 font-display text-4xl font-extrabold tabular-nums text-[#fffaf0] leading-none">
                {hud.timerSeconds}s
              </div>
              <p className="mt-1 font-sans text-[11px] font-medium text-[#f3e4d0]">
                Type a country name in chat to vote
              </p>
            </div>
          )}

          {hud.phase === 'join' && hud.addedCountries.length > 0 && (
            <div
              data-testid="added-countries-overlay"
              className="pointer-events-none mx-auto my-auto flex max-w-[90%] flex-col items-center rounded-xl bg-[#18122b]/82 border-2 border-sky-400/85 px-4 py-3 text-center shadow-[0_10px_32px_rgba(0,0,0,0.68)] backdrop-blur-sm hud-text-shadow"
            >
              <div className="font-display text-2xl font-extrabold tracking-wide text-sky-300 leading-none">
                {hud.addedCountries.length === 1
                  ? '1 Country Added!'
                  : `${hud.addedCountries.length} Countries Added!`}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 max-h-[210px] overflow-hidden">
                {hud.addedCountries.slice(0, 14).map((country) => (
                  <div
                    key={country.code}
                    className="flex items-center gap-1.5 rounded-md bg-white/12 border border-sky-300/45 px-2 py-1"
                  >
                    <FlagIcon code={country.code} alt={country.name} className="h-3.5 w-5" />
                    <span className="font-sans text-xs font-bold text-[#fffaf0] whitespace-nowrap">
                      {country.name}
                    </span>
                  </div>
                ))}
                {hud.addedCountries.length > 14 && (
                  <span className="font-sans text-xs font-bold text-sky-300">
                    +{hud.addedCountries.length - 14} more
                  </span>
                )}
              </div>
            </div>
          )}

          {hud.phase === 'points' && hud.pointsAwards.length > 0 && (
            <div
              data-testid="points-added-overlay"
              className="pointer-events-none mx-auto my-auto flex w-[86%] max-w-[320px] flex-col items-center rounded-xl bg-[#18122b]/84 border-2 border-[#facc15]/85 px-4 py-3 text-center shadow-[0_10px_32px_rgba(0,0,0,0.72)] backdrop-blur-sm hud-text-shadow"
            >
              <div className="font-display text-2xl font-extrabold tracking-wider text-[#facc15] leading-none">
                POINTS ADDED
              </div>
              <div className="mt-2.5 flex w-full flex-col gap-1.5">
                {hud.pointsAwards.slice(0, 8).map((award, idx) => (
                  <div
                    key={award.code}
                    style={{ animationDelay: `${idx * 70}ms` }}
                    className="animate-points-pop flex items-center justify-between rounded-md bg-white/10 border border-[#facc15]/35 px-2.5 py-1"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FlagIcon code={award.code} alt={award.name} className="h-3.5 w-5 shrink-0" />
                      <span className="truncate font-sans text-xs font-bold text-[#fffaf0]">
                        {award.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="animate-points-rise font-display text-base font-extrabold text-emerald-300 tabular-nums">
                        +{award.addedPoints}
                      </span>
                      <span className="font-display text-sm font-extrabold text-[#facc15] tabular-nums">
                        {award.newScore}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2 font-display text-xl font-extrabold tracking-wider text-[#fffaf0] tabular-nums">
                RACE IN {Math.max(1, hud.timerSeconds)}...
              </div>
            </div>
          )}

          {/* Centered End-of-race Winner Reveal (~5s): Flag, Country Name, "is the winner" */}
          {hud.phase === 'end' && hud.winnerShowcase && (
            <div
              data-testid="winner-showcase"
              className="pointer-events-none mx-auto my-auto flex flex-col items-center text-center hud-text-shadow px-4"
            >
              <FlagIcon
                code={hud.winnerShowcase.code}
                alt={hud.winnerShowcase.name}
                className="h-16 w-24 rounded-md shadow-[0_10px_28px_rgba(0,0,0,0.78)] ring-2 ring-[#facc15]"
              />
              <div className="mt-3 font-display text-4xl font-extrabold tracking-wide text-[#fffaf0] leading-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.95)]">
                {hud.winnerShowcase.name}
              </div>
              <div className="mt-1 font-display text-2xl font-extrabold tracking-wider text-[#facc15] lowercase drop-shadow-[0_3px_8px_rgba(0,0,0,0.95)]">
                is the winner
              </div>
            </div>
          )}

          {/* YouTube quota reached / chat paused alert */}
          {!outputOnly && hud.quotaNotice && (
            <div
              role="alert"
              data-testid="quota-banner"
              className="pointer-events-auto mx-3 rounded-lg border border-amber-300 bg-[#18122b]/95 px-3.5 py-3 text-[#fffaf0] shadow-xl hud-text-shadow"
            >
              <p className="font-display text-base font-bold tracking-wide text-amber-300">
                {hud.quotaNotice.message}
              </p>
              <p className="mt-0.5 text-[11px] text-[#f3e4d0]">
                Switch to mock mode to keep racing or wait and retry later.
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => engineRef.current?.switchToMock()}
                  className="rounded-md bg-[#facc15] px-3 py-1.5 text-xs font-bold text-[#241b29] hover:bg-amber-300 cursor-pointer"
                >
                  Switch to mock mode
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.retryYouTube()}
                  className="rounded-md border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-bold text-[#fffaf0] hover:bg-white/20 cursor-pointer"
                >
                  Wait &amp; retry
                </button>
              </div>
            </div>
          )}

          {/* Bottom strip: "Last winner", strictly max 40px tall */}
          <div
            data-testid="last-winner-banner"
            className="flex h-[38px] max-h-[40px] shrink-0 w-full items-center justify-center bg-[#18122b]/92 border-t-2 border-[#facc15] px-3 text-[#fffaf0] hud-text-shadow"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-[10px] font-bold tracking-widest text-[#facc15] uppercase shrink-0">
                Last winner
              </span>
              {hud.lastWinner ? (
                <span className="flex items-center gap-1.5 text-xs font-bold truncate">
                  <FlagIcon code={hud.lastWinner.code} alt={hud.lastWinner.name} className="h-3 w-4" />
                  <span className="truncate">{hud.lastWinner.name}</span>
                </span>
              ) : (
                <span className="text-[11px] font-medium text-[#dfd0e6]">—</span>
              )}
            </div>
          </div>
        </div>

        {/* Single-line queued announcement centered above bottom strip (2.5s each) */}
        {hud.announcement && (
          <div
            key={hud.announcement.id}
            data-testid="announcement"
            style={{
              bottom: hasClips ? 'calc(38% + 6px)' : '44px',
            }}
            className="animate-announce pointer-events-none absolute left-1/2 z-20 max-w-[90%] whitespace-nowrap rounded bg-[#18122b]/82 backdrop-blur-sm border border-[#facc15]/55 px-2.5 py-0.5 text-center font-sans text-[11px] font-bold tracking-wide text-[#fffaf0] shadow hud-text-shadow"
          >
            {hud.announcement.text}
          </div>
        )}

        {/* Clean back control only in interactive Studio preview (never rendered in stream output) */}
        {!outputOnly && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Stream Live Games"
            data-testid="back-to-studio-button"
            className="fixed top-3 right-3 z-30 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-[#09090b]/85 px-3 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-[#09090b]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Studio</span>
          </button>
        )}
      </div>
    </main>
  );
}
