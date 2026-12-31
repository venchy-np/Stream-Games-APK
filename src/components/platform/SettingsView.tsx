import React from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import {
  AppSettings,
  BroadcastPrivacy,
  GameManifest,
  QualityPreset,
  YouTubeChannelInfo,
} from '../../games/types';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SettingsViewProps {
  settings: AppSettings;
  selectedGame: GameManifest;
  authUser: { displayName?: string | null; email?: string | null } | null;
  channel: YouTubeChannelInfo | null;
  hasAccessToken: boolean;
  authLoading: boolean;
  onUpdateSettings: (next: AppSettings) => void;
  onConnectYouTube: () => void;
  onDisconnectYouTube: () => void;
  onOpenGameStudio: () => void;
}

export function SettingsView({
  settings,
  selectedGame,
  authUser,
  channel,
  hasAccessToken,
  authLoading,
  onUpdateSettings,
  onConnectYouTube,
  onDisconnectYouTube,
  onOpenGameStudio,
}: SettingsViewProps) {
  const toggleField = (
    key: 'keepGameHidden' | 'muteLocalSpeakers' | 'autoReconnect' | 'autoRecoverGame' | 'adaptiveBitrate',
  ) => {
    onUpdateSettings({
      ...settings,
      [key]: !settings[key],
    });
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Settings</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
          Manage your connected YouTube account, default vertical streaming profile, hidden
          execution options, and automatic recovery rules.
        </p>
      </div>

      {/* Account */}
      <section className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-[#111113] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-medium text-white">YouTube Account</h2>
          {authUser ? (
            <p className="mt-1 text-xs text-zinc-400">
              {channel?.title || authUser.displayName || authUser.email}
              {channel?.handle ? ` (${channel.handle})` : ''}
              {!hasAccessToken ? ' · Reconnect needed to create broadcasts' : ' · Connected via Google OAuth'}
            </p>
          ) : (
            <p className="mt-1 text-xs text-zinc-500">
              Sign in once with Google to manage YouTube Live broadcasts and chat automatically.
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {authUser ? (
            <>
              {!hasAccessToken && (
                <GoogleSignInButton
                  onClick={onConnectYouTube}
                  loading={authLoading}
                  label="Reconnect"
                  size="sm"
                />
              )}
              <button
                type="button"
                onClick={onDisconnectYouTube}
                className="h-9 cursor-pointer rounded-lg border border-zinc-700 px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
              >
                Disconnect
              </button>
            </>
          ) : (
            <GoogleSignInButton onClick={onConnectYouTube} loading={authLoading} size="sm" />
          )}
        </div>
      </section>

      {/* Streaming Profile */}
      <section className="space-y-5 rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <h2 className="text-sm font-medium text-white">Vertical Stream Profile</h2>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="quality-preset" className="block text-xs font-medium text-zinc-300">
              Resolution &amp; frame rate
            </label>
            <div className="relative">
              <select
                id="quality-preset"
                value={settings.qualityPreset}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    qualityPreset: e.target.value as QualityPreset,
                  })
                }
                className="w-full appearance-none rounded-lg border border-zinc-800 bg-zinc-950 py-2 pr-9 pl-3 text-sm text-white focus:border-zinc-500 focus:outline-none"
              >
                <option value="auto">Auto (1080×1920 @ 30 fps, adaptive)</option>
                <option value="1080p30">Fixed 1080×1920 @ 30 fps</option>
                <option value="720p30">Fixed 720×1280 @ 30 fps</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-zinc-400"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="default-privacy" className="block text-xs font-medium text-zinc-300">
              Default broadcast visibility
            </label>
            <div className="relative">
              <select
                id="default-privacy"
                value={settings.privacyStatus}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    privacyStatus: e.target.value as BroadcastPrivacy,
                  })
                }
                className="w-full appearance-none rounded-lg border border-zinc-800 bg-zinc-950 py-2 pr-9 pl-3 text-sm text-white focus:border-zinc-500 focus:outline-none"
              >
                <option value="unlisted">Unlisted (recommended for testing)</option>
                <option value="public">Public</option>
                <option value="private">Private</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-zinc-400"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Hidden Execution & Recovery */}
      <section className="overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
        <div className="border-b border-zinc-800 px-6 py-4">
          <h2 className="text-sm font-medium text-white">Hidden Execution &amp; Recovery</h2>
        </div>
        <div className="divide-y divide-zinc-800/80">
          {[
            {
              key: 'keepGameHidden' as const,
              title: 'Run game hidden on VirtualDisplay',
              desc: 'Keeps the game off your physical screen while rendering directly to the encoder.',
            },
            {
              key: 'muteLocalSpeakers' as const,
              title: 'Mute phone speakers during stream',
              desc: 'Routes audio through the silent PCM bridge directly to YouTube AAC encoding.',
            },
            {
              key: 'adaptiveBitrate' as const,
              title: 'Adaptive bitrate optimization',
              desc: 'Lowers quality automatically on congested networks or severe thermal load.',
            },
            {
              key: 'autoReconnect' as const,
              title: 'Automatic RTMP reconnection',
              desc: 'Retries with exponential backoff after temporary network drops.',
            },
            {
              key: 'autoRecoverGame' as const,
              title: 'Restart game on renderer crash',
              desc: 'Detects WebView renderer crashes and restarts the hidden game surface automatically.',
            },
          ].map((item) => {
            const checked = settings[item.key];
            return (
              <label
                key={item.key}
                className="flex cursor-pointer items-center justify-between gap-4 px-6 py-4"
              >
                <div>
                  <p className="text-sm font-medium text-zinc-100">{item.title}</p>
                  <p className="mt-0.5 text-xs text-zinc-400">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleField(item.key)}
                  className="h-4 w-4 shrink-0 cursor-pointer accent-white"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* Selected Game Config */}
      <section className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-[#111113] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-medium text-white">Game-Specific Settings</h2>
          <p className="mt-1 text-xs text-zinc-400">
            Configure {selectedGame.name} events, audio volume, custom background music, and JSON
            backup inside the game studio view.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenGameStudio}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 px-3.5 text-xs font-medium text-zinc-100 whitespace-nowrap transition-colors hover:bg-zinc-900"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Open {selectedGame.name}</span>
        </button>
      </section>
    </div>
  );
}
