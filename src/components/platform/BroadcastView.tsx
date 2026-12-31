import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ResolvedStreamProfile,
  SLEEP_TIMER_PRESETS,
  formatDurationHms,
  formatSleepTimerLabel,
} from '../../games/registry';
import {
  ActiveBroadcastInfo,
  AppSettings,
  BroadcastPrivacy,
  GameManifest,
  LiveStreamMetrics,
  NativeCapabilities,
  YouTubeChannelInfo,
} from '../../games/types';
import { YouTubeBroadcastSummary } from '../../services/youtube';
import { ChatLogEntry } from '../../types/studio';
import { GoogleSignInButton } from './GoogleSignInButton';

interface BroadcastViewProps {
  projectId: string;
  selectedGame: GameManifest;
  resolvedProfile: ResolvedStreamProfile;
  settings: AppSettings;
  capabilities: NativeCapabilities;
  metrics: LiveStreamMetrics;
  authUser: { displayName?: string | null; email?: string | null } | null;
  channel: YouTubeChannelInfo | null;
  connectedChannels: YouTubeChannelInfo[];
  connectedChannelIdsWithSession: string[];
  hasAccessToken: boolean;
  authLoading: boolean;
  authError: string | null;
  authErrorCode?: string | null;
  activeBroadcast: ActiveBroadcastInfo | null;
  availableBroadcasts: YouTubeBroadcastSummary[];
  broadcastsLoading: boolean;
  broadcastTitle: string;
  onBroadcastTitleChange: (title: string) => void;
  onPrivacyChange: (privacy: BroadcastPrivacy) => void;
  sleepTimerMinutes: number;
  sleepRemainingSeconds: number | null;
  onSleepTimerChange: (minutes: number) => void;
  thumbnailPreviewUrl: string | null;
  thumbnailFileName: string | null;
  thumbnailCompressed: boolean;
  thumbnailUploading: boolean;
  thumbnailStatus: string | null;
  thumbnailError: string | null;
  onSelectThumbnail: (file: File) => void;
  onClearThumbnail: () => void;
  onUploadThumbnailNow: () => void;
  chatState: 'idle' | 'resolving' | 'polling' | 'error';
  chatStatusText: string;
  chatLogs: ChatLogEntry[];
  streamError: string | null;
  isStarting: boolean;
  previewIframeRef: React.RefObject<HTMLIFrameElement | null>;
  onConnectYouTube: () => void;
  onConnectYouTubeBrowser?: () => void;
  onSwitchChannel: (channelId: string) => void;
  onRemoveChannel: (channelId: string) => void;
  onStartStream: () => void;
  onStopStream: () => void;
  onRefreshBroadcasts: () => void;
  onAttachBroadcast: (broadcast: YouTubeBroadcastSummary) => void;
  onRetryChat: () => void;
  onConnectChatByUrl: (videoUrl: string) => void;
  onOpenGameLibrary: () => void;
  onOpenGameStudio: () => void;
}

function AuthErrorHelp({
  projectId,
  authError,
  authErrorCode,
  isNative,
  apkSha1,
  authLoading,
  onConnectYouTubeBrowser,
}: {
  projectId: string;
  authError: string;
  authErrorCode?: string | null;
  isNative: boolean;
  apkSha1?: string;
  authLoading: boolean;
  onConnectYouTubeBrowser?: () => void;
}) {
  const isAccessDenied =
    authErrorCode === 'access_denied' ||
    authError.toLowerCase().includes('access_denied') ||
    authError.toLowerCase().includes('testing mode');

  const showBrowserFallback =
    isNative &&
    Boolean(onConnectYouTubeBrowser) &&
    (authErrorCode === 'unregistered_app' ||
      authErrorCode === 'developer_error' ||
      authErrorCode === 'oauth_consent_error' ||
      authErrorCode === 'popup_closed');

  return (
    <div
      role="alert"
      className="space-y-3 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3.5 text-xs text-red-200"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
        <span className="leading-relaxed">{authError}</span>
      </div>

      {showBrowserFallback && onConnectYouTubeBrowser && (
        <div className="ml-6 space-y-2.5 border-t border-red-900/40 pt-2.5 text-[11px] text-zinc-300">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onConnectYouTubeBrowser}
              disabled={authLoading}
              className="cursor-pointer rounded-md bg-white px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {authLoading ? 'Opening Browser...' : 'Sign in via Browser (Bypass Play Services)'}
            </button>
            {apkSha1 && (
              <span className="font-mono text-[10px] text-zinc-400">APK SHA-1: {apkSha1}</span>
            )}
          </div>
          <p className="leading-relaxed text-zinc-400">
            If Google asks for a custom URI scheme in your browser, open{' '}
            <span className="text-zinc-200">
              Google Auth Platform → Clients → Android client for com.venchy.ytlivestudio → Advanced settings
            </span>{' '}
            and check <span className="text-white">Enable custom URI scheme</span>.
          </p>
        </div>
      )}

      {isAccessDenied && projectId && (
        <div className="ml-6 space-y-2 border-t border-red-900/40 pt-2.5 text-[11px] text-zinc-300">
          <p className="text-zinc-200">How to fix this OAuth block:</p>
          <ol className="list-decimal space-y-1 pl-4 text-zinc-300">
            <li>
              If Google Cloud shows <span className="font-mono text-white">You need additional access</span>{' '}
              (<span className="font-mono text-white">Starter tier project</span>), click{' '}
              <span className="text-white">Upgrade</span> at the top of Cloud Console to unlock
              OAuth Audience settings on <span className="font-mono text-white">{projectId}</span>.
            </li>
            <li>
              Alternatively, create your own free Google Cloud + Firebase project under your Gmail
              account so you directly own the OAuth consent screen and Test users list.
            </li>
            <li>
              Once you have access, add your Gmail under <span className="text-white">Test users</span>{' '}
              and enable <span className="text-white">YouTube Data API v3</span>.
            </li>
          </ol>
          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={`https://console.cloud.google.com/auth/audience?project=${encodeURIComponent(projectId)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-medium text-white hover:bg-zinc-900"
            >
              <span>Auth Audience</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href="https://console.cloud.google.com/projectcreate"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-medium text-zinc-200 hover:bg-zinc-900"
            >
              <span>Create Free Project</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={`https://console.cloud.google.com/apis/library/youtube.googleapis.com?project=${encodeURIComponent(projectId)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-medium text-zinc-200 hover:bg-zinc-900"
            >
              <span>YouTube Data API v3</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      )}
      {authErrorCode === 'developer_error' && projectId && (
        <div className="ml-6 space-y-2 border-t border-red-900/40 pt-2.5 text-[11px] text-zinc-300">
          <p>
            Open Firebase Console → Project Settings → Your apps →{' '}
            <span className="font-mono text-white">com.venchy.ytlivestudio</span> and add the
            debug <span className="font-mono text-white">SHA-1</span> printed in the GitHub Actions
            build summary, then replace <span className="font-mono text-white">android/app/google-services.json</span>.
          </p>
          <a
            href={`https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/settings/general`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-medium text-white hover:bg-zinc-900"
          >
            <span>Open Firebase Project Settings</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}
    </div>
  );
}

export function BroadcastView({
  projectId,
  selectedGame,
  resolvedProfile,
  settings,
  capabilities,
  metrics,
  authUser,
  channel,
  connectedChannels,
  connectedChannelIdsWithSession,
  hasAccessToken,
  authLoading,
  authError,
  authErrorCode,
  activeBroadcast,
  availableBroadcasts,
  broadcastsLoading,
  broadcastTitle,
  onBroadcastTitleChange,
  onPrivacyChange,
  sleepTimerMinutes,
  sleepRemainingSeconds,
  onSleepTimerChange,
  thumbnailPreviewUrl,
  thumbnailFileName,
  thumbnailCompressed,
  thumbnailUploading,
  thumbnailStatus,
  thumbnailError,
  onSelectThumbnail,
  onClearThumbnail,
  onUploadThumbnailNow,
  chatState,
  chatStatusText,
  chatLogs,
  streamError,
  isStarting,
  previewIframeRef,
  onConnectYouTube,
  onConnectYouTubeBrowser,
  onSwitchChannel,
  onRemoveChannel,
  onStartStream,
  onStopStream,
  onRefreshBroadcasts,
  onAttachBroadcast,
  onRetryChat,
  onConnectChatByUrl,
  onOpenGameLibrary,
  onOpenGameStudio,
}: BroadcastViewProps) {
  const [confirmStopOpen, setConfirmStopOpen] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [showUrlChat, setShowUrlChat] = useState(false);
  const [manualVideoUrl, setManualVideoUrl] = useState('');
  const [customSleepInput, setCustomSleepInput] = useState(() =>
    sleepTimerMinutes > 0 && !SLEEP_TIMER_PRESETS.includes(sleepTimerMinutes as 0 | 15 | 30 | 60 | 120)
      ? String(sleepTimerMinutes)
      : '45',
  );
  const [customSleepOpen, setCustomSleepOpen] = useState(
    () =>
      sleepTimerMinutes > 0 &&
      !SLEEP_TIMER_PRESETS.includes(sleepTimerMinutes as 0 | 15 | 30 | 60 | 120),
  );
  const thumbnailInputRef = useRef<HTMLInputElement | null>(null);

  const isPresetSelected = (preset: number) => !customSleepOpen && sleepTimerMinutes === preset;
  const isCustomSelected =
    customSleepOpen ||
    (sleepTimerMinutes > 0 &&
      !SLEEP_TIMER_PRESETS.includes(sleepTimerMinutes as 0 | 15 | 30 | 60 | 120));

  const renderSleepTimerControl = (liveMode = false) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <Clock className="h-3.5 w-3.5 text-zinc-400" />
          <span>{liveMode ? 'Auto-Stop Sleep Timer' : 'Sleep Timer'}</span>
        </span>
        <span className="font-mono-num text-[11px] text-zinc-400">
          {liveMode && sleepRemainingSeconds !== null
            ? `Ends in ${formatDurationHms(sleepRemainingSeconds)}`
            : sleepTimerMinutes > 0
              ? `Auto-off after ${formatSleepTimerLabel(sleepTimerMinutes)}`
              : 'Off'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-1">
          {SLEEP_TIMER_PRESETS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              onClick={() => {
                setCustomSleepOpen(false);
                onSleepTimerChange(minutes);
              }}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                isPresetSelected(minutes)
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {formatSleepTimerLabel(minutes)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setCustomSleepOpen(true);
              const parsed = Math.max(1, Math.min(480, Math.round(Number(customSleepInput) || 45)));
              setCustomSleepInput(String(parsed));
              onSleepTimerChange(parsed);
            }}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              isCustomSelected
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Custom
          </button>
        </div>

        {isCustomSelected && (
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1">
            <label htmlFor={liveMode ? 'sleep-timer-custom-live' : 'sleep-timer-custom'} className="sr-only">
              Custom sleep timer minutes
            </label>
            <input
              id={liveMode ? 'sleep-timer-custom-live' : 'sleep-timer-custom'}
              type="number"
              min={1}
              max={480}
              inputMode="numeric"
              value={customSleepInput}
              onChange={(e) => {
                const raw = e.target.value;
                setCustomSleepInput(raw);
                const val = Number(raw);
                if (Number.isFinite(val) && val >= 1) {
                  onSleepTimerChange(Math.min(480, Math.round(val)));
                }
              }}
              className="font-mono-num w-14 bg-transparent py-0.5 text-xs text-white focus:outline-none"
            />
            <span className="text-[11px] text-zinc-500">min</span>
          </div>
        )}
      </div>

      <p className="text-[11px] text-zinc-500">
        {sleepTimerMinutes > 0
          ? 'Automatically ends the broadcast when the timer finishes to prevent device overheating.'
          : 'Set a duration to automatically stop the stream and protect your device from overheating.'}
      </p>
    </div>
  );

  const handleThumbnailInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectThumbnail(file);
    }
    e.target.value = '';
  };

  const renderThumbnailUploader = (compact = false) => (
    <div className={compact ? 'rounded-xl border border-zinc-800 bg-[#111113] p-5' : 'space-y-2'}>
      <input
        ref={thumbnailInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleThumbnailInputChange}
        className="hidden"
        aria-label="Upload livestream thumbnail"
      />
      <div className="flex items-center justify-between gap-2">
        <span className={compact ? 'text-sm font-medium text-white' : 'block text-xs font-medium text-zinc-300'}>
          Livestream Thumbnail
        </span>
        {thumbnailPreviewUrl && (
          <button
            type="button"
            onClick={onClearThumbnail}
            disabled={thumbnailUploading}
            className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
          >
            <X className="h-3 w-3" />
            <span>Remove</span>
          </button>
        )}
      </div>

      <div className={`flex flex-col gap-3 sm:flex-row sm:items-center ${compact ? 'mt-3' : ''}`}>
        {thumbnailPreviewUrl ? (
          <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 sm:w-40">
            <img
              src={thumbnailPreviewUrl}
              alt="Selected stream thumbnail preview"
              className="h-full w-full object-cover"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => thumbnailInputRef.current?.click()}
            className="flex aspect-video w-full shrink-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-950 px-3 text-center text-[11px] text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200 sm:w-40"
          >
            <ImagePlus className="h-4 w-4 text-zinc-400" />
            <span>Choose Image</span>
          </button>
        )}

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => thumbnailInputRef.current?.click()}
              disabled={thumbnailUploading}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{thumbnailPreviewUrl ? 'Change Thumbnail' : 'Upload Thumbnail'}</span>
            </button>
            {thumbnailPreviewUrl && activeBroadcast?.broadcastId && hasAccessToken && (
              <button
                type="button"
                onClick={onUploadThumbnailNow}
                disabled={thumbnailUploading}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#fafafa] px-3 text-xs font-semibold text-[#09090b] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>{thumbnailUploading ? 'Uploading...' : 'Apply to Broadcast'}</span>
              </button>
            )}
          </div>
          {thumbnailFileName && (
            <p className="truncate text-[11px] text-zinc-300">
              {thumbnailFileName}
              {thumbnailCompressed ? ' · resized 1280×720' : ''}
            </p>
          )}
          <p className="text-[11px] text-zinc-500">
            JPEG, PNG, or WebP · 16:9 recommended · auto-compressed under 2 MB.
            {!activeBroadcast ? ' Uploads automatically when you press Start Stream.' : ''}
          </p>
          {thumbnailStatus && (
            <p className="text-[11px] text-emerald-400">{thumbnailStatus}</p>
          )}
          {thumbnailError && (
            <p role="alert" className="text-[11px] text-red-300">
              {thumbnailError}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  const isStreamingOrBusy =
    metrics.status === 'live' ||
    metrics.status === 'initializing' ||
    metrics.status === 'connecting' ||
    metrics.status === 'reconnecting' ||
    metrics.status === 'degraded' ||
    metrics.status === 'stopping' ||
    isStarting;

  const statusLabel =
    metrics.status === 'live'
      ? capabilities.isNative
        ? 'LIVE'
        : 'BROADCAST READY'
      : metrics.status === 'reconnecting'
        ? 'RECONNECTING'
        : metrics.status === 'degraded'
          ? 'DEGRADED'
          : metrics.status === 'initializing' || metrics.status === 'connecting' || isStarting
            ? 'STARTING'
            : metrics.status === 'stopping'
              ? 'STOPPING'
              : metrics.status === 'error'
                ? 'ERROR'
                : 'OFFLINE';

  const statusColorClass =
    metrics.status === 'live'
      ? capabilities.isNative
        ? 'text-red-400'
        : 'text-zinc-200'
      : metrics.status === 'reconnecting' || metrics.status === 'degraded'
        ? 'text-amber-400'
        : metrics.status === 'error'
          ? 'text-red-400'
          : 'text-zinc-400';

  const renderLiveChatSection = () => (
    <section className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-medium text-white">YouTube Live Chat</h2>
          {chatLogs.length > 0 && (
            <span className="font-mono-num text-xs text-zinc-500">{chatLogs.length}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`text-xs ${
              chatState === 'error'
                ? 'text-amber-300'
                : chatState === 'polling'
                  ? 'text-zinc-300'
                  : 'text-zinc-400'
            }`}
          >
            {chatState === 'polling' ? 'Listening live' : chatStatusText}
          </span>
          {(chatState === 'error' || (hasAccessToken && activeBroadcast && chatState === 'idle')) && (
            <button
              type="button"
              onClick={onRetryChat}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-900"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Retry</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowUrlChat((prev) => !prev)}
            className="cursor-pointer text-[11px] font-medium text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
          >
            {showUrlChat ? 'Hide URL' : 'Use video URL'}
          </button>
        </div>
      </div>

      {showUrlChat && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualVideoUrl.trim()) return;
            onConnectChatByUrl(manualVideoUrl.trim());
          }}
          className="flex flex-col gap-2 border-b border-zinc-800/80 py-3 sm:flex-row"
        >
          <input
            type="text"
            value={manualVideoUrl}
            onChange={(e) => setManualVideoUrl(e.target.value)}
            placeholder="Paste YouTube Live URL or 11-character video ID"
            className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!hasAccessToken || !manualVideoUrl.trim()}
            className="cursor-pointer rounded-lg bg-[#fafafa] px-4 py-2 text-xs font-semibold text-[#09090b] whitespace-nowrap transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Read Chat
          </button>
        </form>
      )}

      {chatLogs.length === 0 ? (
        <p className="py-6 text-center text-xs text-zinc-500">
          {chatState === 'polling'
            ? 'Connected to live chat. Commands (!tnt, !meteor, !fly) and country names (Brazil, USA, Nepal, etc.) appear here automatically.'
            : 'No messages received yet. Start a broadcast, connect an active stream, or paste a live video URL to read chat.'}
        </p>
      ) : (
        <div className="max-h-[320px] divide-y divide-zinc-800/80 overflow-y-auto">
          {chatLogs.slice(0, 30).map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between gap-3 py-2.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="font-mono-num shrink-0 text-zinc-500">{entry.timestamp}</span>
                <span className="shrink-0 font-medium text-zinc-200">{entry.username}</span>
                <span className="truncate text-zinc-400">{entry.message}</span>
              </div>
              {entry.command && (
                <span className="shrink-0 font-mono text-[11px] font-medium text-white">
                  !{entry.command}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  if (isStreamingOrBusy) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 border-b border-zinc-800 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <span className={`font-mono text-xs font-semibold tracking-wider ${statusColorClass}`}>
                {statusLabel}
              </span>
              <span aria-hidden="true" className="text-zinc-700">
                ·
              </span>
              <span className="font-mono-num text-xs text-zinc-400">
                {formatDurationHms(metrics.uptimeSeconds)}
              </span>
              {sleepRemainingSeconds !== null && (
                <>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span className="font-mono-num text-xs text-zinc-200">
                    Auto-off {formatDurationHms(sleepRemainingSeconds)}
                  </span>
                </>
              )}
              {capabilities.isNative && activeBroadcast && (
                <>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span className="text-xs text-zinc-300">
                    {activeBroadcast.ingestionState === 'active'
                      ? 'YouTube Receiving Video'
                      : 'Connecting YouTube Ingest'}
                  </span>
                </>
              )}
              {!capabilities.isNative && (
                <>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span className="text-xs text-zinc-400">Web Preview Mode</span>
                </>
              )}
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-white">
              {selectedGame.name}
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              {activeBroadcast?.title || broadcastTitle || selectedGame.defaultBroadcastTitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowLivePreview((prev) => !prev)}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3.5 text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors hover:bg-zinc-900"
            >
              {showLivePreview ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>Hide Preview</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>Preview Frame</span>
                </>
              )}
            </button>

            {activeBroadcast?.watchUrl && (
              <>
                <a
                  href={activeBroadcast.watchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3.5 text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors hover:bg-zinc-900"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Watch Page</span>
                </a>
                <a
                  href={`https://studio.youtube.com/video/${encodeURIComponent(activeBroadcast.broadcastId)}/livestreaming`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3.5 text-xs font-medium text-zinc-200 whitespace-nowrap transition-colors hover:bg-zinc-900"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>YouTube Studio</span>
                </a>
              </>
            )}

            <button
              type="button"
              onClick={() => setConfirmStopOpen(true)}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#fafafa] px-4 text-xs font-semibold text-[#09090b] whitespace-nowrap transition-opacity hover:opacity-90"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop Stream</span>
            </button>
          </div>
        </div>

        {(streamError || metrics.lastError) && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-amber-900/60 bg-amber-950/20 px-4 py-3 text-xs text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{streamError || metrics.lastError}</span>
          </div>
        )}

        {/* Minimal Broadcast Metrics */}
        <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-zinc-800 bg-zinc-800 sm:grid-cols-4">
          <div className="bg-[#111113] p-5">
            <p className="text-xs text-zinc-400">Duration</p>
            <p className="font-mono-num mt-1.5 text-xl font-semibold text-white">
              {formatDurationHms(metrics.uptimeSeconds)}
            </p>
            {sleepRemainingSeconds !== null && (
              <p className="font-mono-num mt-0.5 text-xs text-zinc-400">
                Auto-off in {formatDurationHms(sleepRemainingSeconds)}
              </p>
            )}
          </div>
          <div className="bg-[#111113] p-5">
            <p className="text-xs text-zinc-400">Output Format</p>
            <p className="font-mono-num mt-1.5 text-xl font-semibold text-white">
              {metrics.width}×{metrics.height}
            </p>
            <p className="font-mono-num mt-0.5 text-xs text-zinc-500">
              {metrics.fps} fps · {metrics.bitrateKbps} kbps
            </p>
          </div>
          <div className="bg-[#111113] p-5">
            <p className="text-xs text-zinc-400">Network</p>
            <p className="mt-1.5 flex items-center gap-2 text-lg font-semibold text-white capitalize">
              {metrics.networkState === 'offline' ? (
                <WifiOff className="h-4 w-4 text-red-400" />
              ) : (
                <Wifi className="h-4 w-4 text-zinc-300" />
              )}
              <span>{metrics.networkState === 'unknown' ? 'Monitoring' : metrics.networkState}</span>
            </p>
            <p className="font-mono-num mt-0.5 text-xs text-zinc-500">
              {metrics.droppedFrames} dropped · {metrics.reconnectCount} reconnects
            </p>
          </div>
          <div className="bg-[#111113] p-5">
            <p className="text-xs text-zinc-400">Hidden Execution</p>
            <p className="mt-1.5 flex items-center gap-2 text-lg font-semibold text-white">
              <VolumeX className="h-4 w-4 text-zinc-300" />
              <span>{metrics.audioMutedLocally ? 'Silent' : 'Local On'}</span>
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              {capabilities.isNative
                ? metrics.virtualDisplayActive
                  ? 'VirtualDisplay active · screen-off ready'
                  : 'Preparing VirtualDisplay'
                : 'Android APK required for RTMP push'}
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
          {renderSleepTimerControl(true)}
        </section>

        {!capabilities.isNative && (
          <div className="rounded-xl border border-zinc-800 bg-[#111113] px-4 py-3 text-xs leading-relaxed text-zinc-400">
            Your YouTube broadcast is linked and live chat reading is active right here. Because web
            browsers cannot send raw RTMP/RTMPS video, open <span className="text-zinc-200">Preview Frame</span>{' '}
            to watch chat commands trigger the game live—or run the Android APK build for automatic
            hidden 9:16 video and silent audio streaming.
          </div>
        )}

        {/* Hidden by default — user can explicitly toggle preview frame */}
        {showLivePreview && (
          <section className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
            <div className="flex items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="text-sm font-medium text-white">Manual Preview Frame</h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Incoming YouTube Live Chat commands trigger directly inside this preview.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenGameStudio}
                className="cursor-pointer rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white"
              >
                Open Interactive View
              </button>
            </div>
            <div className="mx-auto aspect-[9/16] max-h-[460px] overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
              <iframe
                ref={previewIframeRef}
                title={`${selectedGame.name} live preview`}
                src={selectedGame.entryUrl.replace('audioCapture=native', 'muted=1')}
                className="h-full w-full border-0"
              />
            </div>
          </section>
        )}

        {activeBroadcast?.broadcastId && hasAccessToken && renderThumbnailUploader(true)}

        {renderLiveChatSection()}

        {/* Stop Confirmation Modal */}
        {confirmStopOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="stop-stream-title"
          >
            <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6">
              <h2 id="stop-stream-title" className="text-base font-semibold text-white">
                End Live Stream?
              </h2>
              <p className="mt-2 text-sm text-zinc-400">
                This will stop the hidden game renderer, close the broadcast connection, and end the
                active YouTube stream.
              </p>
              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmStopOpen(false)}
                  className="cursor-pointer rounded-lg border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900"
                >
                  Keep Streaming
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmStopOpen(false);
                    onStopStream();
                  }}
                  className="cursor-pointer rounded-lg bg-[#fafafa] px-4 py-2 text-xs font-semibold text-[#09090b] hover:opacity-90"
                >
                  Stop Stream
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs text-zinc-500">OFFLINE</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">Broadcast</h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Connect your YouTube account once, verify your game, and press Start Stream. No API
            keys, stream keys, or RTMP URLs required.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenGameLibrary}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center rounded-lg border border-zinc-800 px-3.5 text-xs font-medium text-zinc-300 whitespace-nowrap hover:bg-zinc-900 hover:text-white"
        >
          Change Game
        </button>
      </div>

      {!capabilities.isNative && (
        <div className="rounded-xl border border-zinc-800 bg-[#111113] px-4 py-3 text-xs leading-relaxed text-zinc-400">
          Running in web preview. Connecting YouTube, automatic broadcast creation, and live chat
          detection work directly here. Hidden <span className="text-zinc-200">VirtualDisplay</span>{' '}
          rendering, silent audio capture, <span className="text-zinc-200">MediaCodec</span> RTMP
          encoding, and screen-off streaming execute inside the Android APK build.
        </div>
      )}

      {authError && (
        <AuthErrorHelp
          projectId={projectId}
          authError={authError}
          authErrorCode={authErrorCode}
          isNative={capabilities.isNative}
          apkSha1={capabilities.apkSha1}
          authLoading={authLoading}
          onConnectYouTubeBrowser={onConnectYouTubeBrowser}
        />
      )}

      {streamError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-xs text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{streamError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Setup & Start Action */}
        <section className="space-y-6 rounded-xl border border-zinc-800 bg-[#111113] p-6 lg:col-span-7">
          <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-5">
            <div>
              <p className="text-xs text-zinc-500">Selected Game</p>
              <h2 className="mt-1 text-lg font-semibold text-white">{selectedGame.name}</h2>
              <p className="font-mono-num mt-1 text-xs text-zinc-400">
                {resolvedProfile.width}×{resolvedProfile.height}
                <span aria-hidden="true" className="mx-1.5 text-zinc-600">
                  ·
                </span>
                {resolvedProfile.fps} fps
                <span aria-hidden="true" className="mx-1.5 text-zinc-600">
                  ·
                </span>
                {resolvedProfile.bitrateKbps} kbps
                <span aria-hidden="true" className="mx-1.5 text-zinc-600">
                  ·
                </span>
                No watermark
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenGameStudio}
              className="shrink-0 cursor-pointer rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 whitespace-nowrap hover:bg-zinc-900 hover:text-white"
            >
              Preview Game
            </button>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="broadcast-title" className="block text-xs font-medium text-zinc-300">
                Broadcast Title
              </label>
              <input
                id="broadcast-title"
                type="text"
                value={broadcastTitle}
                onChange={(e) => onBroadcastTitleChange(e.target.value)}
                placeholder={selectedGame.defaultBroadcastTitle}
                maxLength={100}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-zinc-300">Visibility</span>
              <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-1">
                {(['public', 'unlisted', 'private'] as BroadcastPrivacy[]).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => onPrivacyChange(option)}
                    className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                      settings.privacyStatus === option
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-zinc-800/80 pt-4">
              {renderSleepTimerControl(false)}
            </div>

            <div className="border-t border-zinc-800/80 pt-4">
              {renderThumbnailUploader(false)}
            </div>
          </div>

          <div className="pt-2">
            {hasAccessToken ? (
              <button
                type="button"
                onClick={onStartStream}
                disabled={isStarting}
                className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg bg-[#fafafa] px-6 text-sm font-semibold text-[#09090b] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>{isStarting ? 'Starting Broadcast...' : 'START STREAM'}</span>
              </button>
            ) : (
              <div className="space-y-3">
                <GoogleSignInButton
                  onClick={onConnectYouTube}
                  loading={authLoading}
                  label="Connect YouTube to Go Live"
                  fullWidth
                />
                {capabilities.isNative && onConnectYouTubeBrowser && (
                  <button
                    type="button"
                    onClick={onConnectYouTubeBrowser}
                    disabled={authLoading}
                    className="w-full cursor-pointer text-center text-xs font-medium text-zinc-300 underline-offset-2 hover:text-white hover:underline disabled:opacity-50"
                  >
                    Or sign in via Browser (PKCE)
                  </button>
                )}
                <p className="text-center text-xs text-zinc-500">
                  Authorizes automatic live broadcast creation and chat reading with your Google account.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Right Summary Column */}
        <section className="space-y-5 rounded-xl border border-zinc-800 bg-[#111113] p-6 lg:col-span-5">
          <div className="space-y-3 border-b border-zinc-800 pb-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-white">YouTube Channels</h2>
              <button
                type="button"
                onClick={onConnectYouTube}
                disabled={authLoading}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-zinc-900 disabled:opacity-50"
              >
                <Plus className="h-3 w-3" />
                <span>{connectedChannels.length > 0 ? 'Add Channel' : 'Connect'}</span>
              </button>
            </div>

            {connectedChannels.length > 0 ? (
              <div className="space-y-2">
                {connectedChannels.map((ch) => {
                  const isActive = channel?.id === ch.id;
                  const hasSession = connectedChannelIdsWithSession.includes(ch.id);
                  return (
                    <div
                      key={ch.id}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors ${
                        isActive
                          ? 'border-zinc-600 bg-zinc-900'
                          : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSwitchChannel(ch.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                      >
                        {ch.thumbnailUrl ? (
                          <img
                            src={ch.thumbnailUrl}
                            alt=""
                            className="h-7 w-7 shrink-0 rounded-full object-cover"
                          />
                        ) : (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[11px] font-semibold text-zinc-300">
                            {ch.title.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-medium text-zinc-100">{ch.title}</p>
                            {isActive && (
                              <Check className="h-3 w-3 shrink-0 text-white" aria-label="Selected" />
                            )}
                          </div>
                          <p className="truncate text-[10px] text-zinc-400">
                            <span
                              className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                                hasSession ? 'bg-emerald-400' : 'bg-amber-400'
                              }`}
                            />
                            {hasSession
                              ? ch.handle || ch.accountEmail || 'Ready to stream'
                              : 'Reconnect needed'}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveChannel(ch.id)}
                        title={`Remove ${ch.title}`}
                        aria-label={`Remove ${ch.title}`}
                        className="cursor-pointer rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}

                {channel && !hasAccessToken && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <GoogleSignInButton
                      onClick={onConnectYouTube}
                      loading={authLoading}
                      label={`Reconnect ${channel.title}`}
                      size="sm"
                    />
                  </div>
                )}

                {capabilities.isNative && onConnectYouTubeBrowser && (
                  <button
                    type="button"
                    onClick={onConnectYouTubeBrowser}
                    disabled={authLoading}
                    className="cursor-pointer pt-1 text-[11px] font-medium text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline disabled:opacity-50"
                  >
                    Add another account via Browser (PKCE)
                  </button>
                )}
              </div>
            ) : authUser && !hasAccessToken ? (
              <div className="space-y-2.5">
                <p className="text-xs text-zinc-400">
                  Signed in as {authUser.email}. Re-authorize to refresh your YouTube session.
                </p>
                <GoogleSignInButton
                  onClick={onConnectYouTube}
                  loading={authLoading}
                  label="Reconnect YouTube"
                  size="sm"
                />
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Not connected. Sign in with Google to connect one or more YouTube channels and choose
                which one to stream.
              </p>
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-medium text-white">Automatic Stream Pipeline</h2>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Orientation</dt>
                <dd className="font-mono text-zinc-200">9:16 Vertical</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Resolution &amp; FPS</dt>
                <dd className="font-mono-num text-zinc-200">
                  {resolvedProfile.width}×{resolvedProfile.height} @ {resolvedProfile.fps} fps
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Bitrate Policy</dt>
                <dd className="font-mono-num text-zinc-200">
                  {settings.adaptiveBitrate ? 'Adaptive' : 'Fixed'} · {resolvedProfile.bitrateKbps} kbps
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Local Display</dt>
                <dd className="text-zinc-200">
                  {settings.keepGameHidden ? 'Hidden (VirtualDisplay)' : 'Visible'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Local Speakers</dt>
                <dd className="text-zinc-200">
                  {settings.muteLocalSpeakers ? 'Muted (silent PCM tap)' : 'Audible'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Recovery</dt>
                <dd className="text-zinc-200">
                  {settings.autoReconnect ? 'Auto-reconnect & crash restart' : 'Manual'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Sleep Timer</dt>
                <dd className="font-mono-num text-zinc-200">
                  {sleepTimerMinutes > 0
                    ? `Auto-off (${formatSleepTimerLabel(sleepTimerMinutes)})`
                    : 'Off'}
                </dd>
              </div>
            </dl>
            <p className="pt-1 text-[11px] text-zinc-500">{resolvedProfile.reason}</p>
          </div>
        </section>
      </div>

      {/* Existing Broadcasts & Direct Live Chat Reader */}
      {hasAccessToken && (
        <section className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
            <div>
              <h2 className="text-sm font-medium text-white">Existing YouTube Broadcasts</h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Attach live chat reading directly to an active or upcoming stream on your channel.
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshBroadcasts}
              disabled={broadcastsLoading}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-900 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${broadcastsLoading ? 'animate-spin' : ''}`} />
              <span>{broadcastsLoading ? 'Checking...' : 'Check Active Live'}</span>
            </button>
          </div>

          {availableBroadcasts.length === 0 ? (
            <p className="py-4 text-xs text-zinc-500">
              {broadcastsLoading
                ? 'Checking your YouTube channel for active or upcoming broadcasts...'
                : 'No active or upcoming broadcasts detected. Click START STREAM above to create one automatically.'}
            </p>
          ) : (
            <div className="divide-y divide-zinc-800/80">
              {availableBroadcasts.map((b) => (
                <div
                  key={b.broadcastId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-100">{b.title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-zinc-500 capitalize">
                      {b.lifeCycleStatus} · {b.privacyStatus}
                      {b.liveChatId ? ' · chat ready' : ' · no chat ID'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAttachBroadcast(b)}
                    className="cursor-pointer rounded-lg bg-[#fafafa] px-3.5 py-1.5 text-xs font-semibold text-[#09090b] hover:opacity-90"
                  >
                    Read Live Chat
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {hasAccessToken && renderLiveChatSection()}
    </div>
  );
}
