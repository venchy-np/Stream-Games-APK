import { useEffect, useState } from 'react';
import { parseApiKeys } from '../rules';
import type { ChatWindowMode, GameSettings } from '../types';

interface SettingsScreenProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onPlayYouTube: () => void;
  onPlayDemo: () => void;
}

export function SettingsScreen({
  settings,
  onChange,
  onPlayYouTube,
  onPlayDemo,
}: SettingsScreenProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const parsedKeys = parseApiKeys(settings.apiKey);

  const updateField = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setValidationError(null);
    onChange({ ...settings, [key]: value });
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (parsedKeys.length === 0) {
      setValidationError('Enter at least one YouTube Data API key, or press Demo.');
      return;
    }
    if (!settings.liveChatId.trim()) {
      setValidationError('Enter a Live chat ID, or press Demo.');
      return;
    }
    setValidationError(null);
    onChange({ ...settings, chatSource: 'youtube' });
    onPlayYouTube();
  };

  const handleDemo = () => {
    setValidationError(null);
    onChange({ ...settings, chatSource: 'mock' });
    onPlayDemo();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (parsedKeys.length > 0 && settings.liveChatId.trim()) {
          handleSubmit();
        } else {
          handleDemo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <main className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-[#171228] flex items-center justify-center px-4 py-6 sm:py-10">
      {/* Golden-hour key-art backdrop */}
      <img
        src="./assets/aistudio/retro-blue-plane-with-blank-banner-flying-in-the-sky-air-vehicle-with-ribbon-for-advertising_5bddf770.webp"
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full object-cover object-center"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#1f1636]/75 via-[#1f1636]/45 to-[#171228]/80 lg:bg-gradient-to-r lg:from-[#171228]/88 lg:via-[#1f1636]/55 lg:to-transparent"
      />

      <div className="relative z-10 w-full max-w-[1040px] flex flex-col lg:flex-row items-center lg:items-center justify-between gap-8">
        {/* Left/Top Showcase Title Lockup over open sunset sky */}
        <section className="flex flex-col items-center lg:items-start text-center lg:text-left max-w-[440px] select-none">
          <svg
            viewBox="0 0 380 112"
            className="w-[300px] sm:w-[370px] h-auto drop-shadow-[0_6px_16px_rgba(16,10,28,0.65)]"
            role="img"
            aria-label="Flight of Nations"
          >
            <path
              d="M74 26 L154 26 L168 14 L190 6 L212 14 L226 26 L306 26 L284 36 L218 36 L190 45 L162 36 L96 36 Z"
              fill="#facc15"
              stroke="#231927"
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            <path
              d="M170 28 L186 24 L190 16 L194 24 L211 28 L195 31 L190 37 L185 31 Z"
              fill="#231927"
            />
            <text
              x="190"
              y="90"
              textAnchor="middle"
              fill="#fffaf0"
              stroke="#231927"
              strokeWidth="7"
              paintOrder="stroke fill"
              fontFamily="'Barlow Condensed', 'DM Sans', sans-serif"
              fontWeight="800"
              fontSize="48"
              letterSpacing="1.6"
            >
              FLIGHT OF NATIONS
            </text>
          </svg>
          <p className="mt-2 text-sm sm:text-base font-medium text-[#fffaf0]/95 hud-text-shadow max-w-[36ch]">
            Viewers type country names in live chat to launch, boost, and overtake in an endless 9:16 air race.
          </p>
          <p className="mt-3 text-xs font-medium text-[#fde6c4] hud-text-shadow">
            Press Demo for instant preview · Esc or bottom-left corner to exit
          </p>
        </section>

        {/* Crisp Aviation Broadcast Settings Card (Multi-API YouTube + Demo) */}
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-[430px] rounded-xl bg-[#fffaf0]/96 border-2 border-[#231927] shadow-[0_22px_50px_rgba(14,9,24,0.55)] p-5 sm:p-6 space-y-4 text-[#231927]"
        >
          <div className="flex items-center justify-between border-b border-[#e4d5c3] pb-2">
            <h2 className="font-display text-lg font-extrabold tracking-wide uppercase text-[#231927]">
              YouTube Live Setup
            </h2>
            {parsedKeys.length > 0 && (
              <span className="text-[11px] font-bold text-[#15803d] tabular-nums">
                {parsedKeys.length} API {parsedKeys.length === 1 ? 'key' : 'keys'} ready
              </span>
            )}
          </div>

          {/* Multi-API Keys textarea */}
          <div className="space-y-1">
            <label
              htmlFor="youtube-api-keys"
              className="block text-xs font-bold tracking-wide text-[#5a4654] uppercase"
            >
              YouTube Data API keys
            </label>
            <textarea
              id="youtube-api-keys"
              rows={3}
              value={settings.apiKey}
              onChange={(e) => updateField('apiKey', e.target.value)}
              placeholder={'AIzaSy... (Key 1)\nAIzaSy... (Key 2 backup)\nAIzaSy... (Key 3 backup)'}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-[#d6c3b2] bg-white px-3 py-2 text-xs font-mono leading-relaxed text-[#231927] placeholder:text-[#9c8890] focus:border-[#d97706] focus:outline-none focus:ring-2 focus:ring-[#f59e0b]/30 resize-y"
            />
            <p className="text-[11px] leading-snug text-[#695663]">
              Paste one key per line or comma-separated. Automatically rotates to the next key when quota runs out.
            </p>
          </div>

          {/* Live chat ID */}
          <div className="space-y-1">
            <label
              htmlFor="live-chat-id"
              className="block text-xs font-bold tracking-wide text-[#5a4654] uppercase"
            >
              Live chat ID
            </label>
            <input
              id="live-chat-id"
              type="text"
              value={settings.liveChatId}
              onChange={(e) => updateField('liveChatId', e.target.value)}
              placeholder="Cg0KC..."
              autoComplete="off"
              spellCheck={false}
              className="w-full min-h-[42px] rounded-lg border border-[#d6c3b2] bg-white px-3 py-2 text-sm text-[#231927] placeholder:text-[#9c8890] focus:border-[#d97706] focus:outline-none focus:ring-2 focus:ring-[#f59e0b]/30"
            />
            <p className="text-[11px] leading-snug text-[#695663]">
              Find it via YouTube Data API{' '}
              <span className="font-medium text-[#2c2135]">
                videos?part=liveStreamingDetails&amp;id=VIDEO_ID
              </span>{' '}
              under <span className="font-medium text-[#2c2135]">activeLiveChatId</span>.
            </p>
          </div>

          {/* Chat window selector */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-bold tracking-wide text-[#5a4654] uppercase">
              Chat window
            </legend>
            <div className="space-y-1.5">
              {(
                [
                  {
                    id: 'last30',
                    label: 'Last 30 seconds (uses more quota)',
                  },
                  {
                    id: 'vote10',
                    label: 'Vote window only (10 s, uses less quota)',
                  },
                ] as Array<{ id: ChatWindowMode; label: string }>
              ).map((opt) => {
                const selected = settings.chatWindow === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#d97706] bg-[#fff3d6] text-[#231927]'
                        : 'border-[#dfd0c0] bg-white text-[#524350] hover:border-[#c8b29f]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="chat-window"
                      value={opt.id}
                      checked={selected}
                      onChange={() => updateField('chatWindow', opt.id)}
                      className="h-4 w-4 accent-[#dc2626]"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {validationError && (
            <p
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-900"
            >
              {validationError}
            </p>
          )}

          {/* Side-by-side Live YouTube Play + Demo buttons */}
          <div className="grid grid-cols-[1.35fr_1fr] gap-2.5 pt-1">
            <button
              type="submit"
              data-start="true"
              className="min-h-[48px] rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.99] border-2 border-[#231927] text-[#fffaf0] font-display text-2xl font-bold tracking-wider uppercase shadow-[0_5px_0_#231927] transition cursor-pointer"
            >
              Play
            </button>
            <button
              type="button"
              data-demo="true"
              onClick={handleDemo}
              className="min-h-[48px] rounded-lg bg-[#2a2042] hover:bg-[#3a2d5c] active:scale-[0.99] border-2 border-[#231927] text-[#facc15] font-display text-2xl font-bold tracking-wider uppercase shadow-[0_5px_0_#231927] transition cursor-pointer"
            >
              Demo
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
