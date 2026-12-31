import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertCircle, ExternalLink, Gamepad2, Radio, Settings, X } from 'lucide-react';
import { BroadcastView } from './components/platform/BroadcastView';
import { DiagnosticsView } from './components/platform/DiagnosticsView';
import { GameLibraryView } from './components/platform/GameLibraryView';
import { GoogleSignInButton } from './components/platform/GoogleSignInButton';
import { SettingsView } from './components/platform/SettingsView';
import { SkyObbyPlayer } from './components/SkyObbyPlayer';
import {
  getDefaultGame,
  getGameById,
  getRegisteredGames,
  selectOptimalStreamProfile,
} from './games/registry';
import {
  ActiveBroadcastInfo,
  AppSettings,
  BroadcastPrivacy,
  DEFAULT_APP_SETTINGS,
  GameManifest,
  LiveStreamMetrics,
  NativeCapabilities,
  RecoveryEvent,
  YouTubeChannelInfo,
} from './games/types';
import {
  INITIAL_METRICS,
  WEB_CAPABILITIES,
  getNativeStreamStatus,
  getStreamCapabilities,
  requestBatteryExemption,
  requestNotifications,
  sendNativeChatCommand,
  startNativeStream,
  stopNativeStream,
  subscribeNativeEvents,
} from './services/streamBridge';
import {
  GoogleAuthResult,
  YouTubeBroadcastSummary,
  YouTubeChatPoller,
  createAndBindLiveBroadcast,
  extractVideoId,
  fetchMyYouTubeChannel,
  getCachedAccessToken,
  getFirebaseConfig,
  getStreamIngestionStatus,
  listMyBroadcasts,
  signInWithGoogle,
  signInWithGoogleBrowser,
  signOutGoogle,
  subscribeAuthState,
  transitionBroadcast,
} from './services/youtube';
import { ChatLogEntry } from './types/studio';

type NavTab = 'library' | 'broadcast' | 'diagnostics' | 'settings';

const SETTINGS_STORAGE_KEY = 'stream_live_games_settings_v1';
const SELECTED_GAME_KEY = 'stream_live_games_selected_v1';

function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) return { ...DEFAULT_APP_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_APP_SETTINGS };
}

function saveSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const urlMode = searchParams?.get('mode');
  const isCleanOutput = urlMode === 'output';

  // Preserve standalone 3D game & clean VirtualDisplay output routes
  if (isCleanOutput) {
    return <SkyObbyPlayer outputOnly />;
  }

  return <StreamLiveGamesShell startInGame={urlMode === 'game'} />;
}

function StreamLiveGamesShell({ startInGame }: { startInGame: boolean }) {
  const [activeTab, setActiveTab] = useState<NavTab>('library');
  const [inGameStudio, setInGameStudio] = useState(startInGame);

  const [games] = useState<GameManifest[]>(() => getRegisteredGames());
  const [selectedGameId, setSelectedGameId] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(SELECTED_GAME_KEY);
      if (saved) return saved;
    } catch {
      // ignore
    }
    return getDefaultGame().id;
  });

  const selectedGame = useMemo(
    () => getGameById(selectedGameId, games) ?? getDefaultGame(games),
    [selectedGameId, games],
  );

  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [broadcastTitle, setBroadcastTitle] = useState(selectedGame.defaultBroadcastTitle);
  const [capabilities, setCapabilities] = useState<NativeCapabilities>(WEB_CAPABILITIES);
  const [metrics, setMetrics] = useState<LiveStreamMetrics>(INITIAL_METRICS);
  const [recoveryEvents, setRecoveryEvents] = useState<RecoveryEvent[]>([]);

  const [authUser, setAuthUser] = useState<{ displayName?: string | null; email?: string | null } | null>(null);
  const [hasAccessToken, setHasAccessToken] = useState(false);
  const [channel, setChannel] = useState<YouTubeChannelInfo | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);

  const [activeBroadcast, setActiveBroadcast] = useState<ActiveBroadcastInfo | null>(null);
  const [availableBroadcasts, setAvailableBroadcasts] = useState<YouTubeBroadcastSummary[]>([]);
  const [broadcastsLoading, setBroadcastsLoading] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);

  const [chatState, setChatState] = useState<'idle' | 'resolving' | 'polling' | 'error'>('idle');
  const [chatStatusText, setChatStatusText] = useState('Not connected');
  const [chatLogs, setChatLogs] = useState<ChatLogEntry[]>([]);

  const pollerRef = useRef<YouTubeChatPoller | null>(null);
  const lastChatTargetRef = useRef<{ liveChatId?: string | null; videoId?: string | null }>({});
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const webTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const webStartedAtRef = useRef<number>(0);
  const projectId = useMemo(() => getFirebaseConfig().projectId || '', []);

  const resolvedProfile = useMemo(
    () =>
      selectOptimalStreamProfile({
        preset: settings.qualityPreset,
        baseProfile: selectedGame.profile,
        networkState: metrics.networkState,
      }),
    [settings.qualityPreset, selectedGame.profile, metrics.networkState],
  );

  const appendRecovery = useCallback(
    (entry: Omit<RecoveryEvent, 'id' | 'timestamp'>) => {
      setRecoveryEvents((prev) => [
        {
          id: `${Date.now()}-${Math.random()}`,
          timestamp: new Date().toLocaleTimeString([], { hour12: false }),
          ...entry,
        },
        ...prev.slice(0, 49),
      ]);
    },
    [],
  );

  // Sync broadcast title when switching games while offline
  useEffect(() => {
    if (metrics.status === 'offline') {
      setBroadcastTitle(selectedGame.defaultBroadcastTitle);
    }
  }, [selectedGame.id, selectedGame.defaultBroadcastTitle, metrics.status]);

  // Monitor auth state (never stores OAuth tokens in localStorage/sessionStorage)
  useEffect(() => {
    return subscribeAuthState(
      (user, token) => {
        setAuthUser({ displayName: user.displayName, email: user.email });
        setHasAccessToken(Boolean(token));
        if (token) {
          void fetchMyYouTubeChannel(token)
            .then((info) => {
              if (info) setChannel(info);
            })
            .catch(() => {
              // ignore silent refresh errors
            });
        }
      },
      () => {
        if (capabilities.isNative && getCachedAccessToken()) return;
        setAuthUser(null);
        setHasAccessToken(false);
        setChannel(null);
      },
    );
  }, [capabilities.isNative]);

  // Load real native Android capabilities & subscribe to foreground service telemetry
  useEffect(() => {
    let cleanup: (() => void) | undefined;

    void getStreamCapabilities().then((caps) => setCapabilities(caps));
    void getNativeStreamStatus().then((status) => {
      if (status.status !== 'offline') {
        setMetrics(status);
      }
    });

    void subscribeNativeEvents({
      onStatus: (next) => setMetrics(next),
      onRecovery: (event) => {
        setRecoveryEvents((prev) => [
          {
            id: `${Date.now()}-${Math.random()}`,
            ...event,
          },
          ...prev.slice(0, 49),
        ]);
      },
      onError: (err) => setStreamError(err.message),
    }).then((unsub) => {
      cleanup = unsub;
    });

    return () => {
      cleanup?.();
      pollerRef.current?.stop();
      if (webTimerRef.current) {
        clearInterval(webTimerRef.current);
        webTimerRef.current = null;
      }
    };
  }, []);

  const handleSelectGame = useCallback((id: string) => {
    setSelectedGameId(id);
    try {
      window.localStorage.setItem(SELECTED_GAME_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  const handleUpdateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const refreshBroadcasts = useCallback(async (tokenOverride?: string) => {
    const token = tokenOverride || getCachedAccessToken();
    if (!token) return;
    setBroadcastsLoading(true);
    try {
      const items = await listMyBroadcasts(token);
      setAvailableBroadcasts(
        items.filter((b) => b.lifeCycleStatus !== 'complete' && b.lifeCycleStatus !== 'revoked'),
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not check YouTube broadcasts.';
      setStreamError(msg);
    } finally {
      setBroadcastsLoading(false);
    }
  }, []);

  const applyAuthResult = useCallback(
    async (res: GoogleAuthResult) => {
      if (res.ok && res.user && res.accessToken) {
        setAuthUser({ displayName: res.user.displayName, email: res.user.email });
        setHasAccessToken(true);
        try {
          const info = await fetchMyYouTubeChannel(res.accessToken);
          setChannel(info);
          if (!info) {
            setAuthError(
              'Google account connected, but no YouTube channel was found on this account.',
            );
          }
        } catch (err: unknown) {
          const msg =
            err instanceof Error
              ? err.message
              : 'YouTube Data API v3 request failed. Ensure YouTube Data API v3 is enabled.';
          setAuthError(msg);
        }
        void refreshBroadcasts(res.accessToken);
        appendRecovery({
          severity: 'info',
          source: 'youtube',
          message: `Connected YouTube account (${res.user.email || res.user.displayName}).`,
        });
      } else {
        setAuthError(res.error || 'Could not connect YouTube account.');
        setAuthErrorCode(res.errorCode || null);
      }
    },
    [appendRecovery, refreshBroadcasts],
  );

  const handleConnectYouTube = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    setStreamError(null);
    try {
      const res = await signInWithGoogle();
      await applyAuthResult(res);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
      setAuthErrorCode(null);
    } finally {
      setAuthLoading(false);
    }
  }, [applyAuthResult]);

  const handleConnectYouTubeBrowser = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    setStreamError(null);
    try {
      const res = await signInWithGoogleBrowser();
      await applyAuthResult(res);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Browser sign-in failed.');
      setAuthErrorCode(null);
    } finally {
      setAuthLoading(false);
    }
  }, [applyAuthResult]);

  const handleDisconnectYouTube = useCallback(async () => {
    pollerRef.current?.stop();
    await signOutGoogle();
    setAuthUser(null);
    setHasAccessToken(false);
    setChannel(null);
    setActiveBroadcast(null);
    setAvailableBroadcasts([]);
    setAuthError(null);
    setAuthErrorCode(null);
    setChatState('idle');
    setChatStatusText('Not connected');
  }, []);

  const startChatListener = useCallback(
    (
      accessToken: string,
      target?: { liveChatId?: string | null; videoId?: string | null },
    ) => {
      pollerRef.current?.stop();
      lastChatTargetRef.current = {
        liveChatId: target?.liveChatId || null,
        videoId: target?.videoId || null,
      };
      const poller = new YouTubeChatPoller({
        accessToken,
        liveChatId: target?.liveChatId || undefined,
        videoId: target?.videoId || undefined,
        onMessage: (username, message, _avatarUrl, command) => {
          setChatLogs((prev) => [
            {
              id: `${Date.now()}-${Math.random()}`,
              timestamp: new Date().toLocaleTimeString([], { hour12: false }),
              username,
              command,
              message,
            },
            ...prev.slice(0, 79),
          ]);
        },
        onCommand: (command, username, _message, avatarUrl) => {
          const frameWin = previewIframeRef.current?.contentWindow;
          if (frameWin) {
            frameWin.postMessage(
              { type: 'STREAM_LIVE_COMMAND', kind: command, username, avatarUrl },
              window.location.origin,
            );
          }
          if (capabilities.isNative) {
            void sendNativeChatCommand(command, username, avatarUrl);
          }
        },
        onStatusChange: (status) => {
          setChatState(status.state);
          setChatStatusText(status.message);
        },
      });
      pollerRef.current = poller;
      void poller.start();
    },
    [capabilities.isNative],
  );

  const handleAttachBroadcast = useCallback(
    (broadcast: YouTubeBroadcastSummary) => {
      const token = getCachedAccessToken();
      if (!token) {
        setAuthError('Connect your YouTube account to read live chat.');
        return;
      }
      setStreamError(null);
      setActiveBroadcast({
        broadcastId: broadcast.broadcastId,
        streamId: broadcast.boundStreamId || '',
        title: broadcast.title,
        privacyStatus: broadcast.privacyStatus,
        watchUrl: broadcast.watchUrl,
        liveChatId: broadcast.liveChatId,
        rtmpUrl: '',
        rtmpsUrl: '',
        ingestionState: broadcast.lifeCycleStatus === 'live' ? 'active' : 'pending',
      });
      startChatListener(token, {
        liveChatId: broadcast.liveChatId,
        videoId: broadcast.liveChatId ? null : broadcast.broadcastId,
      });
      appendRecovery({
        severity: 'info',
        source: 'youtube',
        message: `Connected live chat reader to "${broadcast.title}".`,
      });
    },
    [appendRecovery, startChatListener],
  );

  const handleRetryChat = useCallback(() => {
    const token = getCachedAccessToken();
    if (!token) {
      setAuthError('Connect your YouTube account to resume live chat.');
      return;
    }
    startChatListener(token, lastChatTargetRef.current);
  }, [startChatListener]);

  const handleConnectChatByUrl = useCallback(
    (videoUrl: string) => {
      const token = getCachedAccessToken();
      if (!token) {
        setAuthError('Connect your YouTube account to read live chat.');
        return;
      }
      const videoId = extractVideoId(videoUrl);
      if (!videoId) return;
      setStreamError(null);
      startChatListener(token, { videoId });
    },
    [startChatListener],
  );

  const handleStartStream = useCallback(async () => {
    setStreamError(null);
    const token = getCachedAccessToken();
    if (!token) {
      setStreamError('Connect your YouTube account before starting a broadcast.');
      return;
    }

    setIsStarting(true);
    setMetrics((prev) => ({
      ...prev,
      status: 'initializing',
      activeGameId: selectedGame.id,
      width: resolvedProfile.width,
      height: resolvedProfile.height,
      fps: resolvedProfile.fps,
      bitrateKbps: resolvedProfile.bitrateKbps,
      audioMutedLocally: settings.muteLocalSpeakers,
      lastError: null,
    }));

    try {
      // 1. Automatically create broadcast + RTMP stream + bind (zero manual keys)
      const broadcast = await createAndBindLiveBroadcast(token, {
        title: broadcastTitle.trim() || selectedGame.defaultBroadcastTitle,
        description: `Streamed with Stream Live Games — ${selectedGame.name}`,
        privacyStatus: settings.privacyStatus,
        resolutionHeight: resolvedProfile.height,
        fps: resolvedProfile.fps,
      });
      setActiveBroadcast(broadcast);
      appendRecovery({
        severity: 'info',
        source: 'youtube',
        message: `Created broadcast "${broadcast.title}" (${broadcast.privacyStatus}).`,
      });

      // 2. Automatically start live chat detection
      startChatListener(token, {
        liveChatId: broadcast.liveChatId,
        videoId: broadcast.liveChatId ? null : broadcast.broadcastId,
      });

      // 3. Launch native Android hidden VirtualDisplay + MediaCodec + RTMP service when available
      if (capabilities.isNative) {
        const gameUrl = selectedGame.entryUrl.startsWith('http')
          ? selectedGame.entryUrl
          : `https://localhost/${selectedGame.entryUrl.replace(/^\.\//, '')}`;

        const nativeRes = await startNativeStream({
          gameId: selectedGame.id,
          gameUrl,
          rtmpUrl: broadcast.rtmpsUrl || broadcast.rtmpUrl,
          title: broadcast.title,
          width: resolvedProfile.width,
          height: resolvedProfile.height,
          fps: resolvedProfile.fps,
          bitrateKbps: resolvedProfile.bitrateKbps,
          audioSampleRate: resolvedProfile.audioSampleRate,
          audioBitrateKbps: resolvedProfile.audioBitrateKbps,
          muteLocalSpeakers: settings.muteLocalSpeakers,
          keepGameHidden: settings.keepGameHidden,
          autoReconnect: settings.autoReconnect,
          autoRecoverGame: settings.autoRecoverGame,
        });

        if (!nativeRes.started) {
          throw new Error(nativeRes.error || 'Native Android streaming service failed to start.');
        }

        appendRecovery({
          severity: 'info',
          source: 'service',
          message: 'Hidden VirtualDisplay foreground service started.',
        });
      } else {
        // Web mode: broadcast + chat are live via YouTube API; clearly inform user RTMP push needs Android APK
        webStartedAtRef.current = Date.now();
        if (webTimerRef.current) clearInterval(webTimerRef.current);
        webTimerRef.current = setInterval(() => {
          const elapsed = Math.floor((Date.now() - webStartedAtRef.current) / 1000);
          setMetrics((prev) => ({
            ...prev,
            uptimeSeconds: elapsed,
            networkState: navigator.onLine ? 'connected' : 'offline',
          }));
        }, 1000);

        setMetrics((prev) => ({
          ...prev,
          status: 'live',
          activeGameId: selectedGame.id,
          uptimeSeconds: 0,
          width: resolvedProfile.width,
          height: resolvedProfile.height,
          fps: resolvedProfile.fps,
          bitrateKbps: resolvedProfile.bitrateKbps,
          networkState: navigator.onLine ? 'connected' : 'offline',
          virtualDisplayActive: false,
          audioMutedLocally: settings.muteLocalSpeakers,
          lastError: null,
        }));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to start broadcast.';
      setStreamError(msg);
      setMetrics((prev) => ({ ...prev, status: 'error', lastError: msg }));
      appendRecovery({
        severity: 'error',
        source: 'youtube',
        message: msg,
      });
    } finally {
      setIsStarting(false);
    }
  }, [
    selectedGame,
    resolvedProfile,
    broadcastTitle,
    settings,
    capabilities.isNative,
    appendRecovery,
    startChatListener,
  ]);

  const handleStopStream = useCallback(async () => {
    setMetrics((prev) => ({ ...prev, status: 'stopping' }));
    if (webTimerRef.current) {
      clearInterval(webTimerRef.current);
      webTimerRef.current = null;
    }
    pollerRef.current?.stop();
    setChatState('idle');
    setChatStatusText('Not connected');

    if (capabilities.isNative) {
      await stopNativeStream();
    }

    const token = getCachedAccessToken();
    if (token && activeBroadcast?.broadcastId) {
      try {
        await transitionBroadcast(token, activeBroadcast.broadcastId, 'complete');
        appendRecovery({
          severity: 'info',
          source: 'youtube',
          message: 'Ended YouTube Live broadcast cleanly.',
        });
      } catch {
        // Broadcast may still be in 'created' state if no RTMP video frames arrived
      }
    }

    setActiveBroadcast(null);
    setMetrics({
      ...INITIAL_METRICS,
      width: resolvedProfile.width,
      height: resolvedProfile.height,
      fps: resolvedProfile.fps,
      bitrateKbps: resolvedProfile.bitrateKbps,
    });
  }, [capabilities.isNative, activeBroadcast, resolvedProfile, appendRecovery]);

  const handleRequestBattery = useCallback(async () => {
    const res = await requestBatteryExemption();
    if (res.alreadyIgnored || res.requested) {
      const caps = await getStreamCapabilities();
      setCapabilities(caps);
    }
  }, []);

  const handleRequestNotifications = useCallback(async () => {
    const res = await requestNotifications();
    setCapabilities((prev) => ({ ...prev, notificationPermissionGranted: res.granted }));
  }, []);

  // Poll YouTube ingestion status while live until YouTube confirms active feed
  useEffect(() => {
    const streamId = activeBroadcast?.streamId;
    const active =
      metrics.status === 'live' ||
      metrics.status === 'connecting' ||
      metrics.status === 'initializing';
    if (!capabilities.isNative || !active || !streamId || activeBroadcast?.ingestionState === 'active') {
      return;
    }
    const token = getCachedAccessToken();
    if (!token) return;

    let cancelled = false;
    const check = async () => {
      try {
        const res = await getStreamIngestionStatus(token, streamId);
        if (cancelled) return;
        if (res.state !== activeBroadcast.ingestionState) {
          setActiveBroadcast((prev) =>
            prev && prev.streamId === streamId ? { ...prev, ingestionState: res.state } : prev,
          );
          if (res.state === 'active') {
            appendRecovery({
              severity: 'info',
              source: 'youtube',
              message: 'YouTube confirmed active RTMP video & audio ingestion.',
            });
          }
        }
      } catch {
        // ignore transient polling failure
      }
    };
    const interval = setInterval(() => void check(), 5000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [
    capabilities.isNative,
    metrics.status,
    activeBroadcast?.streamId,
    activeBroadcast?.ingestionState,
    appendRecovery,
  ]);

  if (inGameStudio) {
    return <SkyObbyPlayer onBackToPlatform={() => setInGameStudio(false)} />;
  }

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Gamepad2 }> = [
    { id: 'library', label: 'Library', icon: Gamepad2 },
    { id: 'broadcast', label: 'Broadcast', icon: Radio },
    { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const isLive = metrics.status === 'live' || metrics.status === 'reconnecting' || metrics.status === 'degraded';

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#09090b] text-[#fafafa]">
      {/* Clean 3-Zone Top Bar (Desktop & Tablet) */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-[#09090b]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="cursor-pointer text-sm font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Stream Live Games
          </button>

          {/* Zone 2: Clean single-line text nav links (hidden on mobile where bottom bar lives) */}
          <nav className="hidden items-center gap-6 md:flex" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`cursor-pointer text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {item.label}
                  {item.id === 'broadcast' && isLive ? ' (LIVE)' : ''}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary account action */}
          <div className="flex shrink-0 items-center">
            {authUser && hasAccessToken ? (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-zinc-800 bg-[#111113] px-3 text-xs font-medium text-zinc-200 whitespace-nowrap shrink-0 transition-colors hover:border-zinc-700 hover:text-white"
              >
                <span className="max-w-[140px] truncate">
                  {channel?.title || authUser.displayName || authUser.email}
                </span>
              </button>
            ) : (
              <GoogleSignInButton
                onClick={handleConnectYouTube}
                loading={authLoading}
                label="Connect YouTube"
                size="sm"
              />
            )}
          </div>
        </div>
      </header>

      {/* Surface auth errors on Library, Diagnostics, and Settings too */}
      {authError && activeTab !== 'broadcast' && (
        <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6">
          <div
            role="alert"
            className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-xs text-red-200"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div className="space-y-2">
                <p className="leading-relaxed">{authError}</p>
                <div className="flex flex-wrap items-center gap-2.5">
                  {capabilities.isNative &&
                    (authErrorCode === 'unregistered_app' ||
                      authErrorCode === 'developer_error' ||
                      authErrorCode === 'oauth_consent_error' ||
                      authErrorCode === 'popup_closed') && (
                      <button
                        type="button"
                        onClick={handleConnectYouTubeBrowser}
                        disabled={authLoading}
                        className="cursor-pointer rounded-md bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:opacity-90 disabled:opacity-50"
                      >
                        Sign in via Browser (PKCE)
                      </button>
                    )}
                  {(authErrorCode === 'access_denied' || authError.toLowerCase().includes('testing mode')) &&
                    projectId && (
                      <a
                        href={`https://console.cloud.google.com/auth/audience?project=${encodeURIComponent(projectId)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-white underline underline-offset-2"
                      >
                        <span>Add Test User in Google Cloud Console</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setAuthError(null);
                setAuthErrorCode(null);
              }}
              aria-label="Dismiss error"
              className="cursor-pointer rounded p-0.5 text-red-300 hover:bg-red-950/50 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-8 pb-24 sm:px-6 md:pb-12">
        {activeTab === 'library' && (
          <GameLibraryView
            games={games}
            selectedGameId={selectedGame.id}
            activeStreamingGameId={isLive ? metrics.activeGameId : null}
            onSelectGame={handleSelectGame}
            onStartWithGame={(id) => {
              handleSelectGame(id);
              setActiveTab('broadcast');
            }}
            onOpenGameStudio={() => setInGameStudio(true)}
          />
        )}

        {activeTab === 'broadcast' && (
          <BroadcastView
            projectId={projectId}
            selectedGame={selectedGame}
            resolvedProfile={resolvedProfile}
            settings={settings}
            capabilities={capabilities}
            metrics={metrics}
            authUser={authUser}
            channel={channel}
            hasAccessToken={hasAccessToken}
            authLoading={authLoading}
            authError={authError}
            authErrorCode={authErrorCode}
            activeBroadcast={activeBroadcast}
            availableBroadcasts={availableBroadcasts}
            broadcastsLoading={broadcastsLoading}
            broadcastTitle={broadcastTitle}
            onBroadcastTitleChange={setBroadcastTitle}
            onPrivacyChange={(privacy: BroadcastPrivacy) =>
              handleUpdateSettings({ ...settings, privacyStatus: privacy })
            }
            chatState={chatState}
            chatStatusText={chatStatusText}
            chatLogs={chatLogs}
            streamError={streamError}
            isStarting={isStarting}
            previewIframeRef={previewIframeRef}
            onConnectYouTube={handleConnectYouTube}
            onConnectYouTubeBrowser={handleConnectYouTubeBrowser}
            onStartStream={handleStartStream}
            onStopStream={handleStopStream}
            onRefreshBroadcasts={() => void refreshBroadcasts()}
            onAttachBroadcast={handleAttachBroadcast}
            onRetryChat={handleRetryChat}
            onConnectChatByUrl={handleConnectChatByUrl}
            onOpenGameLibrary={() => setActiveTab('library')}
            onOpenGameStudio={() => setInGameStudio(true)}
          />
        )}

        {activeTab === 'diagnostics' && (
          <DiagnosticsView
            capabilities={capabilities}
            recoveryEvents={recoveryEvents}
            onRequestBatteryExemption={handleRequestBattery}
            onRequestNotifications={handleRequestNotifications}
            onClearLog={() => setRecoveryEvents([])}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            selectedGame={selectedGame}
            authUser={authUser}
            channel={channel}
            hasAccessToken={hasAccessToken}
            authLoading={authLoading}
            onUpdateSettings={handleUpdateSettings}
            onConnectYouTube={handleConnectYouTube}
            onDisconnectYouTube={handleDisconnectYouTube}
            onOpenGameStudio={() => setInGameStudio(true)}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics, <= 15% Viewport Cap) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-30 grid h-16 grid-cols-4 border-t border-zinc-800/90 bg-[#09090b]/95 backdrop-blur-sm md:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex min-h-[44px] cursor-pointer flex-col items-center justify-center gap-1 transition-colors ${
                active ? 'text-white' : 'text-zinc-500'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              <span className="text-[11px] font-medium whitespace-nowrap">
                {item.id === 'broadcast' && isLive ? 'Live' : item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
