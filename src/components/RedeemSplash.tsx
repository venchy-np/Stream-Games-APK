import { memo } from 'react';
import { REDEEM_META } from '../game/redeems';
import { RedeemKind, RedeemToast } from '../game/types';

interface RedeemSplashProps {
  toast: RedeemToast | null;
}

function RedeemIcon({ kind }: { kind: RedeemKind }) {
  if (kind === 'tnt') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]"
      >
        {/* Isometric top cap */}
        <polygon points="16,3 28,9 16,15 4,9" fill="#991b1b" />
        <polygon points="16,4.5 25.5,9 16,13.5 6.5,9" fill="#dc2626" />
        <rect x="14.5" y="7.5" width="3" height="2.5" fill="#d1d5db" />
        {/* Left face */}
        <polygon points="4,9 16,15 16,29 4,23" fill="#b91c1c" />
        <polygon points="6,10 8,11 8,25 6,24" fill="#dc2626" />
        <polygon points="10,12 12,13 12,27 10,26" fill="#dc2626" />
        <polygon points="4,14 16,20 16,24.2 4,18.2" fill="#f3f4f6" />
        {/* Right face */}
        <polygon points="16,15 28,9 28,23 16,29" fill="#991b1b" />
        <polygon points="19,13.5 21,12.5 21,26.5 19,27.5" fill="#b91c1c" />
        <polygon points="23,11.5 25,10.5 25,24.5 23,25.5" fill="#b91c1c" />
        <polygon points="16,20 28,14 28,18.2 16,24.2" fill="#e5e7eb" />
        {/* Crisp tiny TNT letters on both isometric bands */}
        <path
          d="M5.6 15.8l2.8 1.4m-1.4-.7v2.4M9.4 17.7v2.5l1.8-1.6v2.5M12.2 19.1l2.6 1.3m-1.3-.6v2.4"
          stroke="#111827"
          strokeWidth="1.05"
          strokeLinecap="square"
        />
        <path
          d="M17.2 20.5l2.6-1.3m-1.3.7v2.3M21 18.6v2.4l1.8-3.3v2.4M24 17.1l2.6-1.3m-1.3.7v2.3"
          stroke="#111827"
          strokeWidth="1.05"
          strokeLinecap="square"
        />
      </svg>
    );
  }

  if (kind === 'meteor') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(255,106,0,0.45)]"
      >
        <path d="M12 10L26 3L22 15L29 8L21 20L10 17Z" fill="#ff7b00" />
        <path d="M14 12L25 5L19 16L13 15Z" fill="#fde047" />
        <polygon
          points="7,16 12,13 18,15 20,21 16,27 9,27 5,22"
          fill="#3b231d"
          stroke="#ff6a00"
          strokeWidth="1.6"
        />
        <path d="M9 18l4 2-2 4M14 17l3 4" stroke="#ff9500" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'hoverboard') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(56,189,248,0.5)]"
      >
        {/* Sleek angled hoverboard deck */}
        <polygon points="4,16 26,10 28,14 6,20" fill="#0284c7" stroke="#38bdf8" strokeWidth="1.2" />
        <polygon points="6,15 25,10 27,13 8,18" fill="#38bdf8" />
        {/* Glow neon energy strip */}
        <line x1="8" y1="15.5" x2="24" y2="11.5" stroke="#f0f9ff" strokeWidth="1.4" strokeLinecap="round" />
        {/* Plasma thruster rings beneath */}
        <ellipse cx="10" cy="22" rx="4" ry="1.5" fill="#06b6d4" />
        <ellipse cx="23" cy="18" rx="4" ry="1.5" fill="#06b6d4" />
        <circle cx="10" cy="25" r="1.5" fill="#67e8f9" />
        <circle cx="23" cy="21" r="1.5" fill="#67e8f9" />
      </svg>
    );
  }

  if (kind === 'drone') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(244,63,94,0.5)]"
      >
        {/* Central drone fuselage */}
        <ellipse cx="16" cy="16" rx="6" ry="3.5" fill="#1e293b" stroke="#f43f5e" strokeWidth="1.4" />
        {/* Glowing red scanner eye */}
        <circle cx="16" cy="16" r="2" fill="#ef4444" />
        {/* Rotors and arms */}
        <line x1="12" y1="14" x2="6" y2="9" stroke="#94a3b8" strokeWidth="1.5" />
        <line x1="20" y1="14" x2="26" y2="9" stroke="#94a3b8" strokeWidth="1.5" />
        <line x1="12" y1="18" x2="6" y2="23" stroke="#94a3b8" strokeWidth="1.5" />
        <line x1="20" y1="18" x2="26" y2="23" stroke="#94a3b8" strokeWidth="1.5" />
        {/* Spinning propeller blades */}
        <ellipse cx="6" cy="9" rx="4" ry="1" fill="#cbd5e1" />
        <ellipse cx="26" cy="9" rx="4" ry="1" fill="#cbd5e1" />
        <ellipse cx="6" cy="23" rx="4" ry="1" fill="#cbd5e1" />
        <ellipse cx="26" cy="23" rx="4" ry="1" fill="#cbd5e1" />
      </svg>
    );
  }

  if (kind === 'jumpboost') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(74,222,128,0.5)]"
      >
        <path d="M8 17L16 9L24 17" stroke="#4ade80" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M8 25L16 17L24 25" stroke="#bbf7d0" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="16" cy="5.5" r="2" fill="#facc15" />
      </svg>
    );
  }

  if (kind === 'shield') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(167,139,250,0.55)]"
      >
        <circle cx="16" cy="16" r="11" fill="#7c3aed" fillOpacity="0.35" stroke="#c4b5fd" strokeWidth="2.2" />
        <path d="M16 7.5L22.5 10.5V16C22.5 20 19.6 23.2 16 24.6C12.4 23.2 9.5 20 9.5 16V10.5L16 7.5Z" fill="#a78bfa" stroke="#f5f3ff" strokeWidth="1.2" />
        <path d="M11 11.5C12.2 10 13.8 9.2 15.6 9" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'fly') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(245,158,11,0.55)]"
      >
        {/* Glowing gold-amber jet thruster flames */}
        <path d="M6 25l6-9 4 4-10 5Z" fill="#fbbf24" />
        <path d="M4 21l6-5 2 2-8 3Z" fill="#38bdf8" />
        {/* Sleek Iron-Man style crimson/gold rocket gauntlet */}
        <polygon points="10,17 22,5 27,8 17,22" fill="#dc2626" stroke="#fbbf24" strokeWidth="1.4" strokeLinejoin="round" />
        {/* Arc-reactor cyan core */}
        <circle cx="19.5" cy="12.5" r="2.6" fill="#38bdf8" stroke="#fef08a" strokeWidth="1.2" />
      </svg>
    );
  }

  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_2px_6px_rgba(34,211,238,0.45)]"
    >
      <path d="M4 11h8M2 16h7M5 21h6" stroke="#67e8f9" strokeWidth="2" strokeLinecap="round" />
      <polygon
        points="19,4 11,17 17,17 14,28 25,14 18.5,14"
        fill="#22d3ee"
        stroke="#fef08a"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const RedeemSplash = memo(function RedeemSplash({ toast }: RedeemSplashProps) {
  if (!toast) return null;
  const meta = REDEEM_META[toast.kind];
  const formattedUser = toast.username.startsWith('@')
    ? toast.username
    : `@${toast.username}`;

  return (
    <div
      key={toast.id}
      data-testid="redeem-splash"
      role="status"
      aria-live="polite"
      className="animate-redeem pointer-events-none fixed top-[22%] right-2.5 z-20 sm:right-4"
    >
      <div className="relative flex origin-right scale-[0.82] items-center gap-2 rounded-xl border border-white/20 bg-[rgba(24,33,48,0.91)] px-3 py-1.5 shadow-[0_8px_22px_rgba(12,24,48,0.32)] sm:scale-[0.86]">
        {/* Crisp tiny comic pop ticks */}
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute -top-3.5 -left-3"
        >
          <path
            d="M17 3.5L18.5 9.5M7.5 6.5L12 11.5M3.5 15.5L9.5 16.5"
            stroke="#ffffff"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>

        <div className="flex h-7 w-7 shrink-0 items-center justify-center [&>svg]:h-7 [&>svg]:w-7">
          <RedeemIcon kind={toast.kind} />
        </div>

        <div className="flex flex-col text-left leading-tight">
          <span className="text-[12px] font-bold tracking-tight text-white">
            {formattedUser}
          </span>
          <span className="text-[11.5px] font-semibold text-white/95">
            redeemed
            <strong
              className="font-display ml-1 font-bold tracking-wide"
              style={{ color: meta.accentColor }}
            >
              {meta.label}
            </strong>
          </span>
        </div>
      </div>
    </div>
  );
});
