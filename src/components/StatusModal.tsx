import { useState } from 'react';
import { Play, Radio, RotateCcw } from 'lucide-react';
import { ALL_REDEEM_KINDS, REDEEM_META } from '../game/redeems';
import { HudSnapshot, RedeemKind } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onTriggerRedeem: (kind: RedeemKind, username: string) => void;
  onOpenConfig: () => void;
}

export function StatusModal({
  hud,
  onResume,
  onRestart,
  onTriggerRedeem,
  onOpenConfig,
}: StatusModalProps) {
  const [username, setUsername] = useState('SkyRunnerYT');

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[rgba(14,42,88,0.44)] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
    >
      <div className="w-full max-w-[390px] rounded-3xl border-2 border-white bg-[rgba(255,255,255,0.96)] p-6 text-center text-[#13284d] shadow-[0_24px_60px_rgba(12,38,84,0.34)]">
        <h2 className="font-display text-3xl font-bold text-[#13284d]">Paused</h2>
        <p className="mt-1 text-sm font-medium text-[#526d99]">
          Stage {hud.stage} · {hud.stageName}
        </p>

        <div className="mt-4 rounded-2xl border border-[#dce8fa] bg-[#f3f7ff] p-3 text-left">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-wider text-[#4b6796] uppercase">
              Test Live Commands
            </span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Viewer name"
              aria-label="Test viewer username"
              className="w-28 rounded-lg border border-[#c8d9f2] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#13284d] focus:border-[#2072ff] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {ALL_REDEEM_KINDS.map((kind) => {
              const meta = REDEEM_META[kind];
              const isLocked = kind !== 'shield' && hud.exclusiveEventLocked;
              return (
                <button
                  key={kind}
                  type="button"
                  disabled={isLocked}
                  onClick={() => onTriggerRedeem(kind, username.trim() || 'Viewer')}
                  className="cursor-pointer rounded-xl border bg-white px-2 py-2 text-center shadow-xs transition-colors hover:brightness-95 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 sm:px-1.5"
                  style={{ borderColor: `${meta.accentColor}55`, color: meta.accentColor }}
                >
                  <span className="font-mono-num block truncate text-[11px] font-bold sm:text-[10px]">
                    {meta.command}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-b-4 border-[#1451bd] bg-[#2072ff] py-3 text-lg font-bold text-white transition-colors hover:bg-[#317dff] active:translate-y-0.5"
          >
            <Play className="h-5 w-5 fill-current" />
            Resume
          </button>

          <button
            type="button"
            onClick={onOpenConfig}
            className="font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#f0f4f9] py-2.5 text-base font-bold text-[#1d4ed8] transition-colors hover:bg-[#e2eaf5]"
          >
            <Radio className="h-4 w-4" />
            Live Chat &amp; Settings
          </button>

          <button
            type="button"
            onClick={onRestart}
            className="font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#e9f1fc] py-2.5 text-base font-bold text-[#19386b] transition-colors hover:bg-[#dae7fa]"
          >
            <RotateCcw className="h-4 w-4" />
            Restart Course
          </button>
        </div>
      </div>
    </div>
  );
}
