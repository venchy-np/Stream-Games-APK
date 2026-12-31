import React from 'react';
import { Check, ChevronDown, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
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
  connectedChannels: YouTubeChannelInfo[];
  connectedChannelIdsWithSession: string[];
  isNative: boolean;
  hasAccessToken: boolean;
  authLoading: boolean;
  onUpdateSettings: (next: AppSettings) => void;
  onConnectYouTube: () => void;
  onConnectYouTubeBrowser?: () => void;
  onSwitchChannel: (channelId: string) => void;
  onRemoveChannel: (channelId: string) => void;
  onDisconnectYouTube: () => void;
  onOpenGameStudio: () => void;
}

export function SettingsView({
  settings,
  selectedGame,
  authUser,
  channel,
  connectedChannels,
  connectedChannelIdsWithSession,
  isNative,
  hasAccessToken,
  authLoading,
  onUpdateSettings,
  onConnectYouTube,
  onConnectYouTubeBrowser,
  onSwitchChannel,
  onRemoveChannel,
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
          Manage your connected YouTube channels, default vertical streaming profile, hidden
          execution options, and automatic recovery rules.
        </p>
      </div>

      {/* Connected YouTube Channels */}
      <section className="space-y-4 rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-medium text-white">Connected YouTube Channels</h2>
            <p className="mt-1 text-xs text-zinc-400">
              Add multiple Google accounts or Brand channels and choose which channel to stream.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onConnectYouTube}
              disabled={authLoading}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#fafafa] px-3.5 text-xs font-semibold text-[#09090b] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{connectedChannels.length > 0 ? 'Add Channel' : 'Connect YouTube'}</span>
            </button>
            {(connectedChannels.length > 0 || authUser) && (
              <button
                type="button"
                onClick={onDisconnectYouTube}
                className="h-9 cursor-pointer rounded-lg border border-zinc-700 px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
              >
                Disconnect All
              </button>
            )}
          </div>
        </div>

        {connectedChannels.length > 0 ? (
          <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-zinc-950/60">
            {connectedChannels.map((ch) => {
              const isActive = channel?.id === ch.id;
              const hasSession = connectedChannelIdsWithSession.includes(ch.id);
              return (
                <div
                  key={ch.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {ch.thumbnailUrl ? (
                      <img
                        src={ch.thumbnailUrl}
                        alt=""
                        className="h-8 w-8 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-300">
                        {ch.title.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-zinc-100">{ch.title}</p>
                      <p className="truncate text-xs text-zinc-400">
                        <span
                          className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                            hasSession ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                        />
                        {ch.handle ? `${ch.handle} · ` : ''}
                        {hasSession ? ch.accountEmail || 'Active session' : 'Reconnect needed'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {isActive ? (
                      <span className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-medium text-white">
                        <Check className="h-3.5 w-3.5" />
                        <span>Active</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSwitchChannel(ch.id)}
                        className="h-8 cursor-pointer rounded-md border border-zinc-700 px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900"
                      >
                        Use Channel
                      </button>
                    )}
                    {isActive && !hasSession && (
                      <GoogleSignInButton
                        onClick={onConnectYouTube}
                        loading={authLoading}
                        label="Reconnect"
                        size="sm"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveChannel(ch.id)}
                      title={`Remove ${ch.title}`}
                      aria-label={`Remove ${ch.title}`}
                      className="cursor-pointer rounded-md border border-zinc-800 p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : authUser && !hasAccessToken ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 px-4 py-3">
            <p className="text-xs text-zinc-400">
              Signed in as {authUser.email}. Re-authorize to refresh your YouTube session.
            </p>
            <GoogleSignInButton
              onClick={onConnectYouTube}
              loading={authLoading}
              label="Reconnect"
              size="sm"
            />
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            No channels connected yet. Click Connect YouTube to authorize one or more channels.
          </p>
        )}

        {isNative && onConnectYouTubeBrowser && (
          <button
            type="button"
            onClick={onConnectYouTubeBrowser}
            disabled={authLoading}
            className="cursor-pointer text-xs font-medium text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline disabled:opacity-50"
          >
            Add another Google account via Browser (PKCE)
          </button>
        )}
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
