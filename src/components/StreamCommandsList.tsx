import { REDEEM_META } from '../game/redeems';
import { getCommandChipBackground, groupCommandRows } from '../game/streamOverlay';
import { RedeemKind } from '../game/types';

interface StreamCommandsListProps {
  enabledKinds?: RedeemKind[];
}

/**
 * Clean, non-interactive command reference clustered under the Stage card
 * so livestream viewers immediately see every available chat command.
 */
export function StreamCommandsList({ enabledKinds }: StreamCommandsListProps) {
  const rows = groupCommandRows(enabledKinds);
  if (rows.length === 0) return null;

  return (
    <div
      data-testid="stream-commands-list"
      aria-label="Available live chat commands"
      className="flex w-fit flex-col items-center gap-1 pt-0.5 sm:gap-1.5"
    >
      {rows.map((row, rowIndex) => (
        <div key={rowIndex} className="flex items-center justify-center gap-1 sm:gap-1.5">
          {row.map((kind) => {
            const meta = REDEEM_META[kind];
            return (
              <span
                key={kind}
                className="rounded-md border border-white/25 px-1.5 py-0.5 text-[9.5px] leading-none font-bold tracking-tight whitespace-nowrap text-white shadow-[0_3px_10px_rgba(12,24,48,0.22)] sm:rounded-lg sm:px-2.5 sm:py-1 sm:text-[11px]"
                style={{
                  backgroundColor: getCommandChipBackground(meta.accentColor),
                }}
              >
                {meta.command}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
