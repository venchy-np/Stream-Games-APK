import { useEffect, useState } from 'react';
import { MostActiveUser } from '../game/types';

interface MostActiveCardProps {
  user: MostActiveUser | null;
}

function RobloxCoolAvatar() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="h-full w-full"
    >
      {/* Subtle dark circular studio backdrop */}
      <rect width="36" height="36" fill="#181f2c" />
      {/* Shoulders / dark hoodie */}
      <path d="M7 36c0-6 4.5-9.5 11-9.5S29 30 29 36H7Z" fill="#0f172a" />
      <path d="M11 36c0-4 3-7 7-7s7 3 7 7H11Z" fill="#1e293b" />
      {/* Neck */}
      <rect x="15" y="23.5" width="6" height="4.5" rx="1.5" fill="#d8b99f" />
      {/* Blocky rounded Roblox-style head */}
      <rect x="10.5" y="9" width="15" height="15.5" rx="4.5" fill="#e5c8b0" />
      {/* Hair cap & front tufts */}
      <path
        d="M9.5 15.5c0-5 3.6-8.2 8.5-8.2s8.5 3.2 8.5 8.2c0 .6-.2 1.2-.5 1.5l-1.5-2.8c-1.8-1.4-4-2-6.5-2s-4.7.6-6.5 2L10 17c-.3-.3-.5-.9-.5-1.5Z"
        fill="#1e2430"
      />
      <path d="M12 8.5c2-1.8 4.4-2.5 6.8-2.2 1.6.2 3.1.9 4.2 2l-2.5 1.2c-2-.9-4.5-1-6.5 0L12 8.5Z" fill="#2c3445" />
      {/* Cool purple-tinted sunglasses */}
      <rect x="11.2" y="14.2" width="6.2" height="4.3" rx="1.2" fill="#1f1638" stroke="#0f172a" strokeWidth="1" />
      <rect x="18.6" y="14.2" width="6.2" height="4.3" rx="1.2" fill="#1f1638" stroke="#0f172a" strokeWidth="1" />
      <rect x="17" y="15.3" width="2" height="1.2" fill="#0f172a" />
      <line x1="12.4" y1="15.3" x2="14.2" y2="17.3" stroke="#a78bfa" strokeWidth="1" strokeLinecap="round" opacity="0.85" />
      <line x1="19.8" y1="15.3" x2="21.6" y2="17.3" stroke="#a78bfa" strokeWidth="1" strokeLinecap="round" opacity="0.85" />
      {/* Friendly confident smile */}
      <path d="M15.2 20.8c1.6 1.2 4 1.2 5.6 0" stroke="#5b3b2c" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

function FlameBadgeIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_1px_3px_rgba(255,122,24,0.65)]"
    >
      <path
        d="M12.5 2.5c.8 3.2-.5 5.4-2.1 7-.4-1.2-.6-2.3-.5-3.4-2.6 2-4.4 5.2-4.4 8.3a6.5 6.5 0 0 0 13 0c0-3.8-2.3-7.3-6-11.9Z"
        fill="#ff6a13"
      />
      <path
        d="M12.4 10.6c.4 1.6-.4 2.8-1.2 3.6a2.4 2.4 0 0 1-.4-1.5c-1.2 1-1.9 2.4-1.9 3.8a3.1 3.1 0 0 0 6.2 0c0-2-1.1-3.9-2.7-5.9Z"
        fill="#ffd34d"
      />
    </svg>
  );
}

/**
 * Clean top-right pill card showcasing the viewer who has typed the most commands.
 */
export function MostActiveCard({ user }: MostActiveCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [user?.avatarUrl]);

  if (!user) return null;

  const formattedUser = user.username.startsWith('@') ? user.username : `@${user.username}`;
  const showRealAvatar = Boolean(user.avatarUrl) && !imgFailed;

  return (
    <div
      key={user.username.toLowerCase()}
      data-testid="most-active-card"
      aria-label={`Most active user: ${formattedUser} with ${user.count} commands`}
      className="animate-active-pop flex max-w-[144px] items-center gap-1.5 rounded-full border border-white/15 bg-[rgba(24,33,48,0.92)] py-1 pr-2.5 pl-1 text-white shadow-[0_8px_22px_rgba(12,24,48,0.32)] sm:max-w-[196px] sm:gap-2.5 sm:py-1.5 sm:pr-4 sm:pl-1.5"
    >
      <div className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-white/15 bg-[#181f2c] sm:h-9 sm:w-9">
        {showRealAvatar ? (
          <img
            src={user.avatarUrl}
            alt={formattedUser}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <RobloxCoolAvatar />
        )}
      </div>

      <div className="flex min-w-0 flex-col leading-tight">
        <div className="flex items-center gap-1 whitespace-nowrap">
          <FlameBadgeIcon />
          <span className="text-[9.5px] font-semibold tracking-tight text-white/80 sm:text-[10.5px]">
            Most Active:
          </span>
        </div>
        <span
          className="truncate text-[11px] font-bold tracking-tight text-white sm:text-[13px]"
          data-testid="most-active-username"
        >
          {formattedUser}
        </span>
      </div>
    </div>
  );
}
