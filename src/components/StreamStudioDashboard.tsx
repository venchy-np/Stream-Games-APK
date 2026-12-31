import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FolderArchive,
  KeyRound,
  MessageSquare,
  Music,
  Play,
  Radio,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
  Upload,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BGM_URL, resolveAssetUrl } from '../game/audio';
import { ALL_REDEEM_KINDS, REDEEM_META } from '../game/redeems';
import { HudSnapshot, RedeemKind } from '../game/types';
import {
  extractChannelId,
  extractVideoId,
  getCachedAccessToken,
  signInWithGoogle,
  signOutGoogle,
} from '../services/youtube';
import {
  ChatLogEntry,
  DEFAULT_LIVE_STUDIO_CONFIG,
  LiveStudioConfig,
} from '../types/studio';

interface StreamStudioDashboardProps {
  hud: HudSnapshot;
  config: LiveStudioConfig;
  chatState: 'idle' | 'resolving' | 'polling' | 'error';
  chatStatusText: string;
  chatLogs: ChatLogEntry[];
  authUser: { displayName?: string | null; email?: string | null } | null;
  customBgmUrl: string | null;
  onClose: () => void;
  onStartCleanStream: () => void;
  onUpdateConfig: (updated: LiveStudioConfig) => void;
  onConnectChat: (cfg?: LiveStudioConfig) => Promise<void>;
  onDisconnectChat: () => void;
  onAuthUserChange: (user: { displayName?: string | null; email?: string | null } | null) => void;
  onCustomBgmChange: (url: string | null, name: string) => void;
  onTriggerRedeem: (kind: RedeemKind, username: string, avatarUrl?: string) => void;
  onSimulateTest: (kind: RedeemKind, username: string) => void;
}

const EVENT_TOGGLE_META: Array<{
  kind: RedeemKind;
  key: keyof LiveStudioConfig;
  desc: string;
  tag?: string;
}> = [
  { kind: 'tnt', key: 'tntEnabled', desc: 'Drops a TNT block ahead with knockback blast.' },
  { kind: 'meteor', key: 'meteorEnabled', desc: 'Streaks a meteor from the sky onto the path ahead.' },
  { kind: 'speedboost', key: 'speedBoostEnabled', desc: 'Faster movement and jump arcs for 8 seconds.' },
  { kind: 'hoverboard', key: 'hoverBoardEnabled', desc: 'Smooth neon hoverboard glide for 10 seconds.' },
  { kind: 'drone', key: 'droneAttackEnabled', desc: 'Drone swoops in, locks on, and fires a shockwave.' },
  { kind: 'jumpboost', key: 'jumpBoostEnabled', desc: 'Higher arcs that skip 1-2 platforms ahead.' },
  {
    kind: 'shield',
    key: 'shieldEnabled',
    desc: 'Blocks and deflects explosions. Can be triggered during any event.',
    tag: 'Anytime',
  },
  {
    kind: 'fly',
    key: 'flyEnabled',
    desc: 'Iron Man flight for 5 seconds, then lands smoothly on a platform.',
  },
];

export function StreamStudioDashboard({
  hud,
  config,
  chatState,
  chatStatusText,
  chatLogs,
  authUser,
  customBgmUrl,
  onClose,
  onStartCleanStream,
  onUpdateConfig,
  onConnectChat,
  onDisconnectChat,
  onAuthUserChange,
  onCustomBgmChange,
  onSimulateTest,
}: StreamStudioDashboardProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'events' | 'backup'>('chat');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showOauthToken, setShowOauthToken] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<'info' | 'success' | 'error'>('info');
  const [authLoading, setAuthLoading] = useState(false);
  const [testUsername, setTestUsername] = useState('SkyRunnerYT');
  const [bgmPreviewing, setBgmPreviewing] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, [onClose]);

  useEffect(() => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    const enabled = config.audioEnabled !== false;
    const vol = Math.max(0, Math.min(1, Number(config.gameVolume ?? 80) / 100));
    audio.muted = !enabled;
    audio.volume = enabled ? vol : 0;
  }, [config.audioEnabled, config.gameVolume]);

  const extractedVideo = config.videoId ? extractVideoId(config.videoId) : '';
  const extractedChannel = config.channelId ? extractChannelId(config.channelId) : '';
  const hasChatTarget = Boolean(
    config.videoId.trim() ||
      config.channelId.trim() ||
      config.liveChatId.trim() ||
      config.oauthAccessToken.trim() ||
      getCachedAccessToken(),
  );
  const hasChatAuth = Boolean(
    config.youtubeApiKey.trim() ||
      config.oauthAccessToken.trim() ||
      getCachedAccessToken(),
  );
  const chatReady = chatState === 'polling' || (hasChatTarget && hasChatAuth);

  const isEventEnabled = (kind: RedeemKind, cfg: LiveStudioConfig): boolean => {
    const entry = EVENT_TOGGLE_META.find((e) => e.kind === kind);
    if (!entry) return true;
    const val = cfg[entry.key];
    return val === undefined ? true : Boolean(val);
  };

  const enabledCount = EVENT_TOGGLE_META.filter((item) => isEventEnabled(item.kind, config)).length;

  const stopBgmPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setBgmPreviewing(false);
  };

  const handleToggleBgmPreview = () => {
    if (bgmPreviewing) {
      stopBgmPreview();
      return;
    }
    const src = customBgmUrl || resolveAssetUrl(BGM_URL);
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.loop = true;
    }
    const audio = previewAudioRef.current;
    if (audio.src !== src) {
      audio.src = src;
    }
    const enabled = config.audioEnabled !== false;
    const vol = Math.max(0, Math.min(1, Number(config.gameVolume ?? 80) / 100));
    audio.muted = !enabled;
    audio.volume = enabled ? vol : 0;
    audio
      .play()
      .then(() => setBgmPreviewing(true))
      .catch(() => {
        setStatusKind('info');
        setStatusMessage('Audio preview blocked by browser or unsupported audio codec.');
      });
  };

  const handleSelectBgm = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopBgmPreview();
    const objectUrl = URL.createObjectURL(file);
    onCustomBgmChange(objectUrl, file.name);
    setStatusKind('success');
    setStatusMessage(`Background music updated to ${file.name}.`);
    e.target.value = '';
  };

  const handleResetBgmDefault = () => {
    stopBgmPreview();
    onCustomBgmChange(null, '');
    setStatusKind('info');
    setStatusMessage('Reset to default background music.');
  };

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setStatusKind('info');
    setStatusMessage('Opening Google Sign-In...');
    try {
      const res = await signInWithGoogle();
      if (res.ok && res.user) {
        onAuthUserChange({ displayName: res.user.displayName, email: res.user.email });
        setStatusKind('success');
        setStatusMessage(`Signed in as ${res.user.displayName || res.user.email}`);
      } else {
        setStatusKind('error');
        setStatusMessage(
          res.error || 'Google Sign-In blocked in embedded view. Use a YouTube Data API v3 Key instead.',
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In error';
      setStatusKind('error');
      setStatusMessage(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogle();
    onAuthUserChange(null);
    onUpdateConfig({ ...config, oauthAccessToken: '' });
    setStatusKind('info');
    setStatusMessage('Cleared OAuth session.');
  };

  const handleToggleChat = async () => {
    if (chatState === 'polling' || chatState === 'resolving') {
      onDisconnectChat();
      return;
    }
    await onConnectChat(config);
  };

  const handleConnectAndPlay = async () => {
    if (hasChatAuth && hasChatTarget && chatState !== 'polling') {
      await onConnectChat(config);
    }
    onStartCleanStream();
  };

  const handleSimulate = (kind: RedeemKind) => {
    const user = testUsername.trim() || 'Viewer';
    if (!isEventEnabled(kind, config)) {
      setStatusKind('error');
      setStatusMessage(`${REDEEM_META[kind].label} is disabled in Events & Audio.`);
      return;
    }
    onSimulateTest(kind, user);
  };

  const handleBackup = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(config, null, 2));
    const anchor = document.createElement('a');
    anchor.setAttribute('href', dataStr);
    anchor.setAttribute('download', 'sky_obby_live_config.json');
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setStatusKind('success');
    setStatusMessage('Backup downloaded as sky_obby_live_config.json.');
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}'));
        const merged = { ...DEFAULT_LIVE_STUDIO_CONFIG, ...parsed };
        onUpdateConfig(merged);
        setStatusKind('success');
        setStatusMessage('Settings restored from JSON backup.');
      } catch {
        setStatusKind('error');
        setStatusMessage('Invalid JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#0b1120]/96 text-slate-100 select-none"
      role="dialog"
      aria-modal="true"
      aria-label="YouTube Live Chat & Game Studio"
    >
      {/* Top Studio Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-900/95 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Radio className="h-4.5 w-4.5" />
          </div>
          <div>
            <h1 className="font-display text-base font-bold leading-tight text-white">
              YouTube Live Chat Studio
            </h1>
            <p className="text-[11px] text-slate-400">
              Reads live chat in background while you stream with any screen-capture app
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold tracking-wide ${
              chatState === 'polling'
                ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                : chatState === 'error'
                  ? 'border-rose-500/40 bg-rose-950/60 text-rose-300'
                  : 'border-slate-800 bg-slate-950/80 text-slate-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                chatState === 'polling'
                  ? 'bg-emerald-400 animate-pulse'
                  : chatState === 'resolving'
                    ? 'bg-sky-400 animate-pulse'
                    : chatState === 'error'
                      ? 'bg-rose-400'
                      : 'bg-slate-600'
              }`}
            />
            <span className="font-mono">
              {chatState === 'polling'
                ? 'CHAT LIVE'
                : chatState === 'resolving'
                  ? 'CONNECTING'
                  : chatState === 'error'
                    ? 'CHAT ERROR'
                    : 'CHAT IDLE'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleConnectAndPlay}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-500"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Start &amp; Play</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live Chat Studio"
            title="Show Game & Controls"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-700/70 bg-slate-800 text-slate-300 transition-colors hover:bg-slate-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Navigation Tabs + Readiness Strip */}
      <div className="border-b border-slate-800/80 bg-slate-900/60 px-4 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="flex flex-wrap items-center gap-1 text-[11px] font-semibold sm:text-xs">
            {[
              { id: 'chat', label: 'YouTube Chat', icon: MessageSquare },
              { id: 'events', label: `Events & Audio (${enabledCount})`, icon: Sparkles },
              { id: 'backup', label: 'Backup', icon: FolderArchive },
            ].map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors sm:px-3 ${
                    selected
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-400 hover:bg-slate-800/90 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 transition-colors ${
                chatState === 'polling'
                  ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                  : chatReady
                    ? 'border-sky-700/60 bg-sky-950/40 text-sky-300'
                    : 'border-amber-700/60 bg-amber-950/40 text-amber-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  chatState === 'polling'
                    ? 'bg-emerald-400'
                    : chatReady
                      ? 'bg-sky-400'
                      : 'bg-amber-400'
                }`}
              />
              <span>
                {chatState === 'polling'
                  ? 'Reader Active'
                  : chatReady
                    ? 'API Ready'
                    : 'Setup YouTube API'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-4">
          {statusMessage && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                statusKind === 'success'
                  ? 'border-emerald-800/70 bg-emerald-950/50 text-emerald-200'
                  : statusKind === 'error'
                    ? 'border-rose-800/70 bg-rose-950/50 text-rose-200'
                    : 'border-sky-800/70 bg-sky-950/50 text-sky-200'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {statusKind === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle
                    className={`h-4 w-4 shrink-0 ${statusKind === 'error' ? 'text-rose-400' : 'text-sky-400'}`}
                  />
                )}
                <span className="truncate">{statusMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                aria-label="Dismiss notification"
                className="cursor-pointer rounded p-0.5 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* TAB 1: YouTube Live Chat Reader */}
          {activeTab === 'chat' && (
            <>
              <div className="rounded-xl border border-sky-800/50 bg-sky-950/30 px-4 py-2.5 text-xs text-sky-200">
                Go live with your streaming app (Prism Live, Streamlabs, Turnip, or YouTube), then tap <strong>Start &amp; Play</strong> for clean stream output layout only. Double-tap the <strong>Stage</strong> badge (or press <strong>Esc</strong>) anytime to return here.
              </div>

              {/* Section A: Live Chat Target */}
              <section className="space-y-4 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display flex items-center gap-2 text-sm font-bold text-white">
                      <MessageSquare className="h-4 w-4 text-sky-400" />
                      YouTube Live Stream Target
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Paste your <strong>Video URL/ID</strong>, <strong>@handle / Channel ID</strong>, or direct <strong>Live Chat ID</strong>.
                    </p>
                  </div>
                  <div className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[10px] font-semibold text-slate-300 sm:flex">
                    <Shield className="h-3 w-3 shrink-0 text-emerald-400" />
                    <span>Saved locally only</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-video-id" className="text-xs font-semibold text-slate-200">
                      Live Video URL or ID <span className="font-normal text-emerald-400">(Fastest)</span>
                    </label>
                    <input
                      id="cfg-video-id"
                      type="text"
                      value={config.videoId}
                      onChange={(e) => onUpdateConfig({ ...config, videoId: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      placeholder="https://youtube.com/live/..."
                    />
                    {config.videoId && extractedVideo && extractedVideo !== config.videoId.trim() && (
                      <p className="text-[10px] text-emerald-400">Detected Video ID: {extractedVideo}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-channel-id" className="text-xs font-semibold text-slate-200">
                      YouTube @Handle or Channel ID <span className="font-normal text-slate-500">(optional)</span>
                    </label>
                    <input
                      id="cfg-channel-id"
                      type="text"
                      value={config.channelId}
                      onChange={(e) => onUpdateConfig({ ...config, channelId: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      placeholder="@yourhandle or UCxxxxxxxxxxxxxxxx"
                    />
                    {config.channelId && extractedChannel && extractedChannel !== config.channelId.trim() && (
                      <p className="text-[10px] text-emerald-400">Detected: {extractedChannel}</p>
                    )}
                  </div>

                  <div className="space-y-1.5 md:col-span-2">
                    <label htmlFor="cfg-chat-id" className="text-xs font-semibold text-slate-200">
                      Direct Live Chat ID <span className="font-normal text-slate-500">(optional override)</span>
                    </label>
                    <input
                      id="cfg-chat-id"
                      type="text"
                      value={config.liveChatId}
                      onChange={(e) => onUpdateConfig({ ...config, liveChatId: e.target.value })}
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      placeholder="Cg0KC..."
                    />
                  </div>
                </div>
              </section>

              {/* Section B: YouTube Data API v3 Key & Optional OAuth */}
              <section className="space-y-4 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-display flex items-center gap-2 text-sm font-bold text-white">
                      <KeyRound className="h-4 w-4 text-emerald-400" />
                      YouTube Live Chat Reader API
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Use your <strong>YouTube Data API v3 Key</strong> (recommended for Android APK &amp; mobile streaming) or Google Sign-In.
                    </p>
                  </div>

                  {authUser ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-lg border border-emerald-700/60 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                        {authUser.displayName || authUser.email || 'Google Connected'}
                      </span>
                      <button
                        type="button"
                        onClick={handleGoogleSignOut}
                        className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        Sign Out
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={authLoading}
                      className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100 disabled:opacity-60"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {authLoading ? 'Signing in...' : 'Google Sign-In'}
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-api-key" className="text-xs font-semibold text-slate-200">
                      YouTube Data API v3 Key <span className="font-normal text-emerald-400">(Recommended)</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="cfg-api-key"
                        type={showApiKey ? 'text' : 'password'}
                        value={config.youtubeApiKey}
                        onChange={(e) => onUpdateConfig({ ...config, youtubeApiKey: e.target.value })}
                        className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                        placeholder="AIzaSy..."
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((v) => !v)}
                        className="w-16 shrink-0 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        {showApiKey ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="cfg-oauth-token" className="text-xs font-semibold text-slate-200">
                      OAuth Access Token <span className="font-normal text-slate-500">(optional, if not using API key)</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="cfg-oauth-token"
                        type={showOauthToken ? 'text' : 'password'}
                        value={config.oauthAccessToken}
                        onChange={(e) => onUpdateConfig({ ...config, oauthAccessToken: e.target.value })}
                        className="flex-1 min-w-0 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                        placeholder="ya29...."
                      />
                      <button
                        type="button"
                        onClick={() => setShowOauthToken((v) => !v)}
                        className="w-16 shrink-0 cursor-pointer rounded-xl border border-slate-700/80 bg-slate-800 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        {showOauthToken ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-3 border-t border-slate-800/80 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-2 text-xs text-slate-300">
                    <Activity
                      className={`h-4 w-4 shrink-0 ${
                        chatState === 'polling'
                          ? 'text-emerald-400'
                          : chatState === 'error'
                            ? 'text-rose-400'
                            : 'text-slate-500'
                      }`}
                    />
                    <span className="truncate">{chatStatusText}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleChat}
                    className={`shrink-0 cursor-pointer rounded-xl px-4 py-2 text-xs font-bold text-white transition-colors ${
                      chatState === 'polling' || chatState === 'resolving'
                        ? 'bg-rose-600 hover:bg-rose-500'
                        : 'bg-blue-600 hover:bg-blue-500'
                    }`}
                  >
                    {chatState === 'polling' || chatState === 'resolving' ? 'Disconnect Chat' : 'Connect Chat'}
                  </button>
                </div>
              </section>

              {/* Test Chat Commands & Live Feed */}
              <section className="space-y-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-white">Test Chat Commands</h3>
                    <p className="text-[11px] text-slate-400">
                      One exclusive event runs at a time; <span className="font-semibold text-violet-300">!shield</span> works anytime.
                    </p>
                  </div>
                  <span className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[11px]">
                    <strong className={hud.exclusiveEventLocked ? 'text-amber-400' : 'text-emerald-400'}>
                      {hud.exclusiveEventLocked
                        ? `LOCKED ${Math.max(0.1, Math.max(hud.eventCooldownRemaining, hud.activeEventRemaining)).toFixed(1)}s`
                        : 'READY'}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={testUsername}
                    onChange={(e) => setTestUsername(e.target.value)}
                    placeholder="Viewer username"
                    aria-label="Test viewer username"
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs font-semibold text-white focus:border-blue-500 focus:outline-none sm:w-44"
                  />
                  <div className="flex flex-1 flex-wrap gap-1.5">
                    {ALL_REDEEM_KINDS.map((kind) => {
                      const meta = REDEEM_META[kind];
                      const isLocked = kind !== 'shield' && hud.exclusiveEventLocked;
                      return (
                        <button
                          key={kind}
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleSimulate(kind)}
                          className="cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                          style={{
                            borderColor: `${meta.accentColor}66`,
                            backgroundColor: `${meta.accentColor}20`,
                            color: meta.accentColor,
                          }}
                        >
                          {meta.command}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {chatLogs.length > 0 && (
                  <div className="max-h-36 space-y-1.5 overflow-y-auto border-t border-slate-800/80 pt-3">
                    {chatLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 font-mono text-[10px] text-slate-500">{log.timestamp}</span>
                          <span className="shrink-0 font-bold text-white">@{log.username}</span>
                          <span className="truncate text-slate-300">{log.message}</span>
                        </div>
                        {log.command && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ color: REDEEM_META[log.command].accentColor }}
                          >
                            {REDEEM_META[log.command].label}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* TAB 2: Events & Audio */}
          {activeTab === 'events' && (
            <>
              <section className="space-y-5 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="cfg-cooldown" className="text-xs font-semibold text-slate-200">
                      Cooldown Between Events (seconds)
                    </label>
                    <input
                      id="cfg-cooldown"
                      type="number"
                      min={0.5}
                      max={30}
                      step={0.5}
                      value={config.eventCooldownSeconds}
                      onChange={(e) =>
                        onUpdateConfig({ ...config, eventCooldownSeconds: Number(e.target.value) })
                      }
                      className="w-full rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-700/80 bg-slate-950/90 px-3.5 py-2.5">
                    <div>
                      <p className="text-xs font-bold text-white">Show Commands Overlay</p>
                      <p className="text-[11px] text-slate-400">Display !tnt, !fly, etc. on screen for viewers.</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.showCommandsOverlay}
                      onChange={(e) =>
                        onUpdateConfig({ ...config, showCommandsOverlay: e.target.checked })
                      }
                      className="h-4 w-4 shrink-0 cursor-pointer accent-blue-600"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {EVENT_TOGGLE_META.map((item) => {
                    const meta = REDEEM_META[item.kind];
                    const enabled = isEventEnabled(item.kind, config);
                    return (
                      <label
                        key={item.kind}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                          enabled
                            ? 'border-slate-700/90 bg-slate-950/90'
                            : 'border-slate-800/70 bg-slate-950/40 opacity-65'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                            <span className="font-mono" style={{ color: meta.accentColor }}>
                              {meta.command}
                            </span>
                            <span>{meta.label}</span>
                            {item.tag && (
                              <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-violet-300">
                                {item.tag}
                              </span>
                            )}
                          </p>
                          <p className="mt-1 text-[11px] leading-snug text-slate-400">{item.desc}</p>
                        </div>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) =>
                            onUpdateConfig({ ...config, [item.key]: e.target.checked })
                          }
                          className="h-4 w-4 shrink-0 cursor-pointer accent-blue-600"
                        />
                      </label>
                    );
                  })}
                </div>
              </section>

              {/* Sound & Background Music */}
              <section className="space-y-4 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display flex items-center gap-2 text-sm font-bold text-white">
                      {config.audioEnabled && config.gameVolume > 0 ? (
                        <Volume2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <VolumeX className="h-4 w-4 text-slate-400" />
                      )}
                      Game Sound &amp; Background Music
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Plays in-game music and ASMR sound effects directly through device audio.
                    </p>
                  </div>

                  <button
                    type="button"
                    aria-pressed={config.audioEnabled}
                    onClick={() =>
                      onUpdateConfig({
                        ...config,
                        audioEnabled: !config.audioEnabled,
                      })
                    }
                    className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                      config.audioEnabled
                        ? 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {config.audioEnabled ? (
                      <>
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Sound On</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="h-3.5 w-3.5" />
                        <span>Muted</span>
                      </>
                    )}
                  </button>
                </div>

                <div className={`space-y-1.5 transition-opacity ${!config.audioEnabled ? 'opacity-50' : ''}`}>
                  <div className="flex items-center justify-between">
                    <label htmlFor="cfg-volume-slider" className="text-xs font-semibold text-slate-200">
                      Game Volume
                    </label>
                    <span className="rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-300 tabular-nums">
                      {!config.audioEnabled ? '0%' : `${config.gameVolume}%`}
                    </span>
                  </div>
                  <input
                    id="cfg-volume-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={config.gameVolume}
                    disabled={!config.audioEnabled}
                    onChange={(e) =>
                      onUpdateConfig({ ...config, gameVolume: Number(e.target.value) })
                    }
                    className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-blue-500 disabled:cursor-not-allowed"
                  />
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600/20 text-sky-400">
                      <Music className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-slate-400">Background Music (.mp3)</p>
                      <p className="truncate font-mono text-xs text-white">
                        {config.customBgmName.trim()
                          ? config.customBgmName
                          : 'Default: Mood_Boosting_Music.mp3'}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleBgmPreview}
                      className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        bgmPreviewing
                          ? 'border-rose-700/70 bg-rose-950/60 text-rose-300 hover:bg-rose-900/60'
                          : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {bgmPreviewing ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Play className="h-3 w-3 fill-current" />
                      )}
                      {bgmPreviewing ? 'Stop' : 'Preview'}
                    </button>

                    <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-500">
                      <Upload className="h-3 w-3" />
                      <span>Choose .mp3</span>
                      <input
                        type="file"
                        accept=".mp3,audio/mpeg,audio/*"
                        onChange={handleSelectBgm}
                        className="hidden"
                      />
                    </label>

                    {config.customBgmName.trim() && (
                      <button
                        type="button"
                        onClick={handleResetBgmDefault}
                        className="flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                        title="Restore default background music"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Default
                      </button>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}

          {/* TAB 3: Backup & Restore */}
          {activeTab === 'backup' && (
            <section className="space-y-5 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5">
              <div>
                <h2 className="font-display text-sm font-bold text-white">Backup &amp; Restore</h2>
                <p className="text-[11px] text-slate-400">
                  All changes auto-save locally on your device. Export a JSON copy anytime before updating the APK.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <div>
                    <p className="text-xs font-bold text-white">Export Backup</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Save your YouTube chat settings, audio, and event rules as a JSON file.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleBackup}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-500"
                  >
                    <Download className="h-4 w-4" />
                    Export JSON
                  </button>
                </div>

                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <div>
                    <p className="text-xs font-bold text-white">Restore Backup</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Load settings back from a saved JSON file.
                    </p>
                  </div>
                  <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700">
                    <Upload className="h-4 w-4" />
                    <span>Import JSON</span>
                    <input type="file" accept=".json" onChange={handleRestoreFile} className="hidden" />
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-4">
                <span className="text-xs text-slate-400">
                  Reset all configuration fields back to defaults:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateConfig({ ...DEFAULT_LIVE_STUDIO_CONFIG });
                    onCustomBgmChange(null, '');
                    setStatusKind('info');
                    setStatusMessage('Settings reset to defaults.');
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-900/60 bg-rose-950/40 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-900/60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Defaults
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
