import { memo, useState } from 'react';
import { EyeOff, MessageSquare, Pause, Radio, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { ALL_REDEEM_KINDS, REDEEM_META } from '../game/redeems';
import { RedeemKind } from '../game/types';

interface PreviewRedeemDockProps {
  exclusiveLocked: boolean;
  lockRemaining: number;
  muted: boolean;
  chatState: 'idle' | 'resolving' | 'polling' | 'error';
  onTriggerRedeem: (kind: RedeemKind, username: string) => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onPause: () => void;
  onOpenStudio: () => void;
  onHideDock: () => void;
}

/**
 * Streamer control & event testing dock.
 * Can be hidden via "Clean" mode so external streaming apps capture only the pure game + HUD.
 */
export const PreviewRedeemDock = memo(function PreviewRedeemDock({
  exclusiveLocked,
  lockRemaining,
  muted,
  chatState,
  onTriggerRedeem,
  onToggleMute,
  onRestart,
  onPause,
  onOpenStudio,
  onHideDock,
}: PreviewRedeemDockProps) {
  const [username, setUsername] = useState('SkyRunnerYT');
  const onCooldown = exclusiveLocked;

  const chatDotClass =
    chatState === 'polling'
      ? 'bg-emerald-400 animate-pulse'
      : chatState === 'resolving'
        ? 'bg-sky-400 animate-pulse'
        : chatState === 'error'
          ? 'bg-rose-400'
          : 'bg-slate-400';

  const chatLabel =
    chatState === 'polling'
      ? 'Chat Live'
      : chatState === 'resolving'
        ? 'Connecting'
        : chatState === 'error'
          ? 'Chat Error'
          : 'Chat';

  return (
    <div
      className="pointer-events-auto fixed bottom-2 left-1/2 z-20 w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] -translate-x-1/2 rounded-2xl border border-white/40 bg-[rgba(15,23,42,0.92)] px-2.5 py-2 text-white shadow-[0_10px_30px_rgba(12,32,68,0.34)] sm:bottom-3 sm:w-fit sm:max-w-[calc(100%-1.5rem)] sm:px-3"
      aria-label="Live streamer controls and event triggers"
    >
      <div className="flex flex-col gap-1.5 lg:flex-row lg:items-center lg:gap-2">
        <div className="flex shrink-0 items-center justify-between gap-2 lg:justify-center">
          <div className="flex items-center gap-1.5">
            <label htmlFor="preview-username" className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
              User
            </label>
            <input
              id="preview-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Viewer name"
              className="w-24 rounded-lg border border-slate-700 bg-slate-900/90 px-2 py-0.5 text-[11px] font-semibold text-white focus:border-sky-400 focus:outline-none sm:w-28 sm:py-1 sm:text-xs"
            />
            <span
              className={`min-w-[48px] rounded-lg px-1.5 py-0.5 text-center font-mono text-[10px] font-bold sm:min-w-[54px] sm:px-2 sm:py-1 ${
                onCooldown
                  ? 'border border-amber-400/30 bg-amber-500/20 text-amber-300'
                  : 'border border-emerald-400/30 bg-emerald-500/20 text-emerald-300'
              }`}
            >
              {onCooldown ? `${Math.max(0.1, lockRemaining).toFixed(1)}s` : 'READY'}
            </span>
          </div>

          <div className="flex items-center gap-1 lg:hidden">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenStudio();
              }}
              aria-label="Open YouTube Live Chat Studio"
              title="YouTube Live Chat & Settings"
              className="flex h-6 cursor-pointer items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-1.5 text-[10px] font-bold text-emerald-300 transition-colors hover:bg-emerald-500/25"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${chatDotClass}`} />
              <span>{chatLabel}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onHideDock();
              }}
              aria-label="Hide streamer dock for clean capture"
              title="Clean Live View (Hide Dock)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <EyeOff className="h-3 w-3" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Unmute audio' : 'Mute audio'}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              {muted ? <VolumeX className="h-3 w-3 text-rose-400" /> : <Volume2 className="h-3 w-3" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              aria-label="Restart course"
              title="Restart (R)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              aria-label="Pause game"
              title="Pause (Esc)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <Pause className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-1.5 lg:flex-nowrap">
          {ALL_REDEEM_KINDS.map((kind) => {
            const meta = REDEEM_META[kind];
            const isLocked = kind !== 'shield' && exclusiveLocked;
            return (
              <button
                key={kind}
                type="button"
                disabled={isLocked}
                onClick={() => onTriggerRedeem(kind, username.trim() || 'Viewer')}
                className="shrink-0 cursor-pointer truncate rounded-lg border px-1 py-1 text-[10px] font-bold whitespace-nowrap transition-all hover:brightness-110 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 sm:px-2 sm:text-[11px]"
                style={{
                  borderColor: `${meta.accentColor}66`,
                  backgroundColor: `${meta.accentColor}28`,
                  color: '#ffffff',
                }}
                title={
                  kind === 'shield'
                    ? `Trigger ${meta.label} anytime (${meta.command})`
                    : `Trigger ${meta.label} (${meta.command})`
                }
              >
                {meta.command}
              </button>
            );
          })}
        </div>

        <div className="hidden shrink-0 items-center justify-center gap-1 border-l border-white/10 pl-2 lg:flex">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenStudio();
            }}
            aria-label="Open YouTube Live Chat Studio"
            title="YouTube Live Chat & Settings"
            className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 text-[11px] font-bold text-emerald-300 transition-colors hover:bg-emerald-500/25"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${chatDotClass}`} />
            {chatState === 'polling' ? <Radio className="h-3.5 w-3.5" /> : <MessageSquare className="h-3.5 w-3.5" />}
            <span>{chatLabel}</span>
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onHideDock();
            }}
            aria-label="Hide streamer dock for clean capture"
            title="Clean Live View (Hide Dock)"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="Restart course"
            title="Restart (R)"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game"
            title="Pause (Esc)"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <Pause className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
});
