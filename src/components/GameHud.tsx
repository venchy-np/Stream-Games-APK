import { memo, useRef } from 'react';
import { HudSnapshot, RedeemKind } from '../game/types';
import { MostActiveCard } from './MostActiveCard';
import { StreamCommandsList } from './StreamCommandsList';

interface GameHudProps {
  hud: HudSnapshot;
  showCommandsList?: boolean;
  enabledCommands?: RedeemKind[];
  onDoubleTapStage?: () => void;
}

export const GameHud = memo(function GameHud({
  hud,
  showCommandsList = true,
  enabledCommands,
  onDoubleTapStage,
}: GameHudProps) {
  const lastStageTapRef = useRef(0);

  const handleStagePointerUp = () => {
    if (!onDoubleTapStage) return;
    const now = performance.now();
    if (now - lastStageTapRef.current < 450) {
      lastStageTapRef.current = 0;
      onDoubleTapStage();
      return;
    }
    lastStageTapRef.current = now;
  };

  const activeBuffs: Array<{ id: string; label: string; secs: number; color: string }> = [];
  if (hud.speedBoostRemaining > 0) {
    activeBuffs.push({ id: 'speed', label: 'SPEED', secs: hud.speedBoostRemaining, color: '#06b6d4' });
  }
  if (hud.hoverBoardRemaining > 0) {
    activeBuffs.push({ id: 'hover', label: 'HOVERBOARD', secs: hud.hoverBoardRemaining, color: '#0284c7' });
  }
  if (hud.jumpBoostRemaining > 0) {
    activeBuffs.push({ id: 'jump', label: 'JUMP BOOST', secs: hud.jumpBoostRemaining, color: '#16a34a' });
  }
  if (hud.shieldRemaining > 0) {
    activeBuffs.push({ id: 'shield', label: 'SHIELD', secs: hud.shieldRemaining, color: '#7c3aed' });
  }
  if (hud.flyRemaining > 0) {
    activeBuffs.push({ id: 'fly', label: 'FLY', secs: hud.flyRemaining, color: '#f59e0b' });
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-between px-2 py-3 sm:px-4">
      {/* Middle perimeter row: clean stream output — Stage/Commands on middle-left, Most Active on middle-right */}
      <div className="flex w-full -translate-y-10 items-center justify-between gap-2 sm:-translate-y-6 sm:gap-3">
        {/* Middle-Left: Stage card + clustered chat commands list + active buff timers */}
        <div
          data-testid="hud-middle-left"
          className="flex flex-col items-start gap-1.5 sm:gap-2"
        >
          <div
            onPointerUp={handleStagePointerUp}
            className={`flex min-w-[132px] max-w-[144px] flex-col gap-1 rounded-xl border border-white/80 bg-[rgba(255,255,255,0.92)] px-2.5 py-1 text-[#13284d] shadow-[0_4px_14px_rgba(18,52,112,0.14)] select-none sm:min-w-[164px] sm:max-w-[196px] sm:px-3 sm:py-1.5 ${
              onDoubleTapStage ? 'pointer-events-auto' : ''
            }`}
            aria-label={`Stage ${hud.stage}: ${hud.stageName}`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <span className="text-[10px] font-bold tracking-wider text-[#4d6a99] uppercase">
                  Stage
                </span>
                <span
                  className="font-display font-mono-num text-base leading-none font-bold text-[#13284d]"
                  data-testid="hud-stage"
                >
                  {hud.stage}
                </span>
              </div>
              <span className="truncate text-[10px] font-semibold text-[#476391]">
                {hud.stageName}
              </span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#dce8fa]">
              <div
                className="h-full rounded-full bg-[#2072ff] transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(6, hud.stageProgress)}%` }}
              />
            </div>
          </div>

          {showCommandsList && <StreamCommandsList enabledKinds={enabledCommands} />}

          {activeBuffs.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {activeBuffs.map((buff) => (
                <div
                  key={buff.id}
                  className="flex items-center gap-1 rounded-lg border border-white/80 bg-[rgba(255,255,255,0.92)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#13284d] shadow-xs"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: buff.color }}
                  />
                  <span>{buff.label}</span>
                  <span className="font-mono-num text-[#4d6a99]">{buff.secs.toFixed(1)}s</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Middle-Right: Most Active viewer card (based on total commands typed) */}
        <div data-testid="hud-middle-right" className="flex shrink-0 flex-col items-end">
          <MostActiveCard user={hud.mostActiveUser} />
        </div>
      </div>

      {/* Transient checkpoint notification banner positioned cleanly at top-center */}
      {hud.checkpointToast && (
        <div
          key={hud.checkpointToast.id}
          className="animate-toast fixed top-3 left-1/2 z-20 flex max-w-[78vw] -translate-x-1/2 flex-col items-center rounded-2xl border-2 border-white bg-[#25c95d] px-4 py-1.5 text-center text-white shadow-[0_10px_28px_rgba(16,66,42,0.28)] sm:top-4 sm:max-w-none sm:px-5 sm:py-2"
          role="status"
          aria-live="polite"
        >
          <span className="text-[9px] font-bold tracking-widest uppercase opacity-90 sm:text-[10px]">
            Checkpoint Reached
          </span>
          <span className="font-display truncate text-xs font-bold leading-tight sm:text-base">
            Stage {hud.checkpointToast.stage}: {hud.checkpointToast.name}
          </span>
        </div>
      )}
    </div>
  );
});
