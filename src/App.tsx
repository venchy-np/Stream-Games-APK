import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Layers, Radio, Settings as SettingsIcon } from 'lucide-react';
import { BroadcastView } from './components/platform/BroadcastView';
import { DiagnosticsView } from './components/platform/DiagnosticsView';
import { GameLibraryView } from './components/platform/GameLibraryView';
import { GoogleSignInButton } from './components/platform/GoogleSignInButton';
import { SettingsView } from './components/platform/SettingsView';
import { SkyObbyPlayer } from './components/SkyObbyPlayer';
import { GameScreen as FlightOfNationsScreen } from './games/flight-of-nations/components/GameScreen';
import { GameScreen as GrainSortScreen } from './games/grain-sort/components/GameScreen';
import { GameScreen as FallingPickaxeScreen } from './games/falling-pickaxe/components/GameScreen';
import type { GameSettings as FlightSettings } from './games/flight-of-nations/types';
import {
  BUILTIN_GAMES,
  computeSleepRemainingSeconds,
  formatSleepTimerLabel,
  getDefaultGame,
  getGameById,
  isSleepTimerExpired,
  normalizeSleepTimerMinutes,
  selectOptimalStreamProfile,
} from './games/registry';
import {
  ActiveBroadcastInfo,
  AppSettings,
  BroadcastPrivacy,
  DEFAULT_APP_SETTINGS,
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
  sendNativeChatMessage,
  startNativeStream,
  stopNativeStream,
  subscribeNativeEvents,
  updateNativeStreamConfig,
} from './services/streamBridge';
import {
  RawYouTubeChatMessage,
  YouTubeBroadcastSummary,
  YouTubeChatPoller,
  clearAllChannelTokens,
  clearChannelAccessToken,
  createAndBindLiveBroadcast,
  extractVideoId,
  fetchMyYouTubeChannels,
  getCachedAccessToken,
  getChannelAccessToken,
  getFirebaseConfig,
  getStreamIngestionStatus,
  initFirebaseAuth,
  listMyBroadcasts,
  mergeConnectedChannels,
  pickBestBroadcast,
  prepareThumbnailForUpload,
  removeConnectedChannel,
  setChannelAccessToken,
  setInMemoryAccessToken,
  signInWithGoogle,
  signInWithGoogleBrowser,
  signOutGoogle,
  subscribeAuthState,
  endLiveBroadcast,
  uploadBroadcastThumbnail,
} from './services/youtube';
import { ChatLogEntry } from './types/studio';

type PlatformTab = 'library' | 'broadcast' | 'diagnostics' | 'settings';

const SETTINGS_STORAGE_KEY = 'stream_live_games_settings_v1';
const SELECTED_GAME_STORAGE_KEY = 'stream_live_games_selected_id_v1';
const CHANNELS_STORAGE_KEY = 'stream_live_games_channels_v1';
const ACTIVE_CHANNEL_STORAGE_KEY = 'stream_live_games_active_channel_v1';

const FLIGHT_BRIDGE_SETTINGS: FlightSettings = {
  apiKey: '',
  liveChatId: '',
  chatSource: 'bridge',
  chatWindow: 'vote10',
};

const FLIGHT_PREVIEW_SETTINGS: FlightSettings = {
  apiKey: '',
  liveChatId: '',
  chatSource: 'mock',
  chatWindow: 'vote10',
};

function loadSavedSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_APP_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_APP_SETTINGS };
}

function loadSavedGameId(): string {
  try {
    const raw = window.localStorage.getItem(SELECTED_GAME_STORAGE_KEY);
    if (raw && getGameById(raw, BUILTIN_GAMES)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return getDefaultGame(BUILTIN_GAMES).id;
}

function loadSavedChannels(): YouTubeChannelInfo[] {
  try {
    const raw = window.localStorage.getItem(CHANNELS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((ch): ch is YouTubeChannelInfo => Boolean(ch && typeof ch.id === 'string' && ch.id.trim()))
      .map((ch) => ({
        id: String(ch.id),
        title: String(ch.title || 'YouTube Channel'),
        handle: typeof ch.handle === 'string' ? ch.handle : undefined,
        thumbnailUrl: typeof ch.thumbnailUrl === 'string' ? ch.thumbnailUrl : undefined,
        accountEmail: typeof ch.accountEmail === 'string' ? ch.accountEmail : null,
        addedAt: typeof ch.addedAt === 'number' ? ch.addedAt : undefined,
      }));
  } catch {
    return [];
  }
}

function loadSavedActiveChannelId(): string | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_CHANNEL_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function formatShortTime(ts = Date.now()): string {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function App() {
  const query = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        isOutputMode: false,
        gameParam: null as string | null,
        audioCaptureNative: false,
        forceMuted: false,
      };
    }
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    const gameParam = params.get('game');
    const audioCaptureNative =
      params.get('audioCapture') === 'native' ||
      Boolean(
        (window as unknown as { __STREAM_SILENT_CAPTURE__?: boolean })
          .__STREAM_SILENT_CAPTURE__,
      );
    const forceMuted = params.get('muted') === '1';
    return {
      isOutputMode: mode === 'output',
      gameParam,
      audioCaptureNative,
      forceMuted,
    };
  }, []);

  if (query.isOutputMode) {
    if (query.gameParam === 'flight-of-nations') {
      return (
        <FlightOfNationsScreen
          settings={FLIGHT_BRIDGE_SETTINGS}
          outputOnly
          nativeAudioCapture={query.audioCaptureNative}
          forceMuted={query.forceMuted}
        />
      );
    }
    if (query.gameParam === 'grain-sort') {
      return (
        <GrainSortScreen
          outputOnly
          nativeAudioCapture={query.audioCaptureNative}
          forceMuted={query.forceMuted}
        />
      );
    }
    if (query.gameParam === 'falling-pickaxe') {
      return (
        <FallingPickaxeScreen
          outputOnly
          nativeAudioCapture={query.audioCaptureNative}
          forceMuted={query.forceMuted}
        />
      );
    }
    return <SkyObbyPlayer outputOnly />;
  }

  return <StreamPlatformShell />;
}

function StreamPlatformShell() {
  const games = useMemo(() => [...BUILTIN_GAMES], []);
  const projectId = useMemo(() => getFirebaseConfig().projectId || '', []);

  const [activeTab, setActiveTab] = useState<PlatformTab>('broadcast');
  const [selectedGameId, setSelectedGameId] = useState<string>(() => loadSavedGameId());
  const [studioGameId, setStudioGameId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(() => loadSavedSettings());
  const [capabilities, setCapabilities] = useState<NativeCapabilities>(WEB_CAPABILITIES);
  const [metrics, setMetrics] = useState<LiveStreamMetrics>(INITIAL_METRICS);
  const [recoveryEvents, setRecoveryEvents] = useState<RecoveryEvent[]>([]);

  const [authUser, setAuthUser] = useState<{
    uid?: string;
    displayName?: string | null;
    email?: string | null;
  } | null>(null);
  const [connectedChannels, setConnectedChannels] = useState<YouTubeChannelInfo[]>(() =>
    loadSavedChannels(),
  );
  const [activeChannelId, setActiveChannelId] = useState<string | null>(() =>
    loadSavedActiveChannelId(),
  );
  const [channelTokenVersion, setChannelTokenVersion] = useState(0);
  const [accessToken, setAccessToken] = useState<string | null>(() => getCachedAccessToken());
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);

  const [broadcastTitle, setBroadcastTitle] = useState<string>('');
  const [activeBroadcast, setActiveBroadcast] = useState<ActiveBroadcastInfo | null>(null);
  const [availableBroadcasts, setAvailableBroadcasts] = useState<YouTubeBroadcastSummary[]>([]);
  const [broadcastsLoading, setBroadcastsLoading] = useState(false);

  const [thumbnailBlob, setThumbnailBlob] = useState<Blob | null>(null);
  const [thumbnailContentType, setThumbnailContentType] = useState<'image/jpeg' | 'image/png'>('image/jpeg');
  const [thumbnailFileName, setThumbnailFileName] = useState<string | null>(null);
  const [thumbnailPreviewUrl, setThumbnailPreviewUrl] = useState<string | null>(null);
  const [thumbnailCompressed, setThumbnailCompressed] = useState(false);
  const [thumbnailUploading, setThumbnailUploading] = useState(false);
  const [thumbnailStatus, setThumbnailStatus] = useState<string | null>(null);
  const [thumbnailError, setThumbnailError] = useState<string | null>(null);

  const [chatState, setChatState] = useState<'idle' | 'resolving' | 'polling' | 'error'>('idle');
  const [chatStatusText, setChatStatusText] = useState<string>('Idle');
  const [chatLogs, setChatLogs] = useState<ChatLogEntry[]>([]);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [sleepDeadlineSeconds, setSleepDeadlineSeconds] = useState<number | null>(() => {
    const initial = loadSavedSettings();
    return initial.sleepTimerMinutes > 0 ? initial.sleepTimerMinutes * 60 : null;
  });

  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const pollerRef = useRef<YouTubeChatPoller | null>(null);
  const webUptimeTimerRef = useRef<number | null>(null);
  const thumbnailPreviewRef = useRef<string | null>(null);
  const sleepTriggeredRef = useRef(false);
  const wasStreamingRef = useRef(false);
  const isStoppingRef = useRef(false);

  const channel = useMemo(() => {
    if (connectedChannels.length === 0) return null;
    if (activeChannelId) {
      const match = connectedChannels.find((c) => c.id === activeChannelId);
      if (match) return match;
    }
    return connectedChannels[0];
  }, [connectedChannels, activeChannelId]);

  const connectedChannelIdsWithSession = useMemo(() => {
    void channelTokenVersion;
    return connectedChannels
      .filter((c) => Boolean(getChannelAccessToken(c.id)))
      .map((c) => c.id);
  }, [connectedChannels, channelTokenVersion]);

  const selectedGame = useMemo(
    () => getGameById(selectedGameId, games) ?? getDefaultGame(games),
    [selectedGameId, games],
  );

  const resolvedProfile = useMemo(
    () =>
      selectOptimalStreamProfile({
        preset: settings.qualityPreset,
        baseProfile: selectedGame.profile,
        networkState: metrics.networkState,
      }),
    [settings.qualityPreset, selectedGame.profile, metrics.networkState],
  );

  const appendRecovery = useCallback((event: Omit<RecoveryEvent, 'id'>) => {
    setRecoveryEvents((prev) => [
      {
        ...event,
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      },
      ...prev.slice(0, 99),
    ]);
  }, []);

  const persistSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistChannels = useCallback((nextChannels: YouTubeChannelInfo[], nextActiveId: string | null) => {
    setConnectedChannels(nextChannels);
    setActiveChannelId(nextActiveId);
    try {
      window.localStorage.setItem(CHANNELS_STORAGE_KEY, JSON.stringify(nextChannels));
      if (nextActiveId) {
        window.localStorage.setItem(ACTIVE_CHANNEL_STORAGE_KEY, nextActiveId);
      } else {
        window.localStorage.removeItem(ACTIVE_CHANNEL_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSelectGame = useCallback(
    (id: string) => {
      const found = getGameById(id, games);
      if (!found) return;
      setSelectedGameId(found.id);
      setBroadcastTitle(found.defaultBroadcastTitle);
      try {
        window.localStorage.setItem(SELECTED_GAME_STORAGE_KEY, found.id);
      } catch {
        // ignore
      }
    },
    [games],
  );

  useEffect(() => {
    if (!broadcastTitle) {
      setBroadcastTitle(selectedGame.defaultBroadcastTitle);
    }
  }, [selectedGame.defaultBroadcastTitle, broadcastTitle]);

  // Initialize native capabilities and event listeners
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let active = true;

    void (async () => {
      const caps = await getStreamCapabilities();
      if (!active) return;
      setCapabilities(caps);
      if (caps.isNative) {
        const status = await getNativeStreamStatus();
        if (active) setMetrics(status);
        cleanup = await subscribeNativeEvents({
          onStatus: (next) => {
            if (!active) return;
            if (isStoppingRef.current && next.status !== 'offline') return;
            setMetrics(next);
          },
          onRecovery: (ev) => {
            if (active) appendRecovery(ev);
          },
          onError: (err) => {
            if (active) setStreamError(err.message);
          },
        });
      }
    })();

    return () => {
      active = false;
      cleanup?.();
    };
  }, [appendRecovery]);

  // Initialize Firebase Auth listener
  useEffect(() => {
    initFirebaseAuth();
    const unsub = subscribeAuthState(
      (user, token) => {
        setAuthUser(user);
        const resolved = token ?? getCachedAccessToken();
        if (resolved) {
          setAccessToken(resolved);
        }
      },
      () => {
        setAuthUser(null);
        setAccessToken(null);
      },
    );
    return () => unsub();
  }, []);

  const refreshBroadcasts = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? accessToken;
      if (!token) return;
      setBroadcastsLoading(true);
      try {
        const list = await listMyBroadcasts(token);
        setAvailableBroadcasts(list);
      } catch (err) {
        appendRecovery({
          timestamp: formatShortTime(),
          severity: 'warning',
          source: 'youtube',
          message: err instanceof Error ? err.message : 'Unable to list broadcasts.',
        });
      } finally {
        setBroadcastsLoading(false);
      }
    },
    [accessToken, appendRecovery],
  );

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    void fetchMyYouTubeChannels(accessToken)
      .then((list) => {
        if (cancelled || list.length === 0) return;
        for (const ch of list) {
          setChannelAccessToken(ch.id, accessToken);
        }
        setChannelTokenVersion((v) => v + 1);
        setConnectedChannels((prev) => {
          const merged = mergeConnectedChannels(prev, list, authUser?.email ?? null);
          try {
            window.localStorage.setItem(CHANNELS_STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // ignore
          }
          return merged;
        });
        setActiveChannelId((prevActive) => {
          if (prevActive && list.some((c) => c.id === prevActive)) return prevActive;
          if (prevActive) return prevActive;
          const nextId = list[0].id;
          try {
            window.localStorage.setItem(ACTIVE_CHANNEL_STORAGE_KEY, nextId);
          } catch {
            // ignore
          }
          return nextId;
        });
      })
      .catch(() => {
        // leave existing saved channel metadata intact
      });
    void refreshBroadcasts(accessToken);
    return () => {
      cancelled = true;
    };
  }, [accessToken, authUser?.email, refreshBroadcasts]);

  const stopChatPoller = useCallback(() => {
    if (pollerRef.current) {
      pollerRef.current.stop();
      pollerRef.current = null;
    }
    setChatState('idle');
    setChatStatusText('Idle');
  }, []);

  const startChatPoller = useCallback(
    (target: { liveChatId?: string; videoId?: string; token?: string }) => {
      const token = target.token ?? accessToken;
      if (!token) {
        setChatState('error');
        setChatStatusText('Connect YouTube first.');
        return;
      }
      stopChatPoller();
      const poller = new YouTubeChatPoller({
        accessToken: token,
        liveChatId: target.liveChatId,
        videoId: target.videoId,
        onStatusChange: (status) => {
          setChatState(status.state);
          setChatStatusText(status.message);
        },
        onMessage: (username, message, avatarUrl, command) => {
          setChatLogs((prev) => [
            {
              id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              timestamp: formatShortTime(),
              username,
              message,
              avatarUrl,
              command: command ?? null,
            },
            ...prev.slice(0, 79),
          ]);
        },
        onRawMessage: (raw: RawYouTubeChatMessage) => {
          previewIframeRef.current?.contentWindow?.postMessage(
            {
              type: 'STREAM_LIVE_CHAT',
              id: raw.id,
              authorId: raw.authorId,
              authorName: raw.authorName,
              text: raw.text,
              timestampMs: raw.timestampMs,
            },
            window.location.origin,
          );
          void sendNativeChatMessage(raw);
        },
        onCommand: (kind, username, _message, avatarUrl) => {
          previewIframeRef.current?.contentWindow?.postMessage(
            {
              type: 'STREAM_LIVE_COMMAND',
              kind,
              username,
              avatarUrl,
            },
            window.location.origin,
          );
          void sendNativeChatCommand(kind, username, avatarUrl);
        },
      });
      pollerRef.current = poller;
      void poller.start();
    },
    [accessToken, stopChatPoller],
  );

  useEffect(() => {
    return () => {
      pollerRef.current?.stop();
      if (webUptimeTimerRef.current !== null) {
        window.clearInterval(webUptimeTimerRef.current);
      }
      if (thumbnailPreviewRef.current) {
        URL.revokeObjectURL(thumbnailPreviewRef.current);
        thumbnailPreviewRef.current = null;
      }
    };
  }, []);

  // Poll YouTube ingestion status while native stream is live
  useEffect(() => {
    if (!capabilities.isNative || !activeBroadcast || !accessToken) return;
    if (metrics.status !== 'live' && metrics.status !== 'connecting') return;

    const timer = window.setInterval(() => {
      void getStreamIngestionStatus(accessToken, activeBroadcast.streamId).then((status) => {
        if (!status) return;
        setActiveBroadcast((prev) =>
          prev ? { ...prev, ingestionState: status.state } : prev,
        );
      });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [capabilities.isNative, activeBroadcast, accessToken, metrics.status]);

  const applyAuthResult = useCallback(
    async (
      result: Awaited<ReturnType<typeof signInWithGoogle>>,
      sourceLabel: string,
    ) => {
      if (!result.ok || !result.accessToken) {
        setAuthError(result.error || 'Google sign-in failed.');
        setAuthErrorCode(result.errorCode || null);
        appendRecovery({
          timestamp: formatShortTime(),
          severity: 'error',
          source: 'youtube',
          message: `${sourceLabel} failed: ${result.error || 'unknown error'}`,
        });
        return;
      }
      setAuthError(null);
      setAuthErrorCode(null);
      if (result.user) setAuthUser(result.user);

      try {
        const fetchedChannels = await fetchMyYouTubeChannels(result.accessToken);
        for (const ch of fetchedChannels) {
          setChannelAccessToken(ch.id, result.accessToken);
        }
        setChannelTokenVersion((v) => v + 1);
        const merged = mergeConnectedChannels(
          connectedChannels,
          fetchedChannels,
          result.user?.email ?? null,
        );
        const nextActive = fetchedChannels[0]?.id ?? activeChannelId;
        persistChannels(merged, nextActive ?? null);

        // Switch active broadcast list cleanly to the newly connected channel
        stopChatPoller();
        setAvailableBroadcasts([]);
        setActiveBroadcast(null);
        setAccessToken(result.accessToken);
        setInMemoryAccessToken(result.accessToken);
        void refreshBroadcasts(result.accessToken);

        appendRecovery({
          timestamp: formatShortTime(),
          severity: 'info',
          source: 'youtube',
          message:
            fetchedChannels.length > 1
              ? `Connected ${fetchedChannels.length} YouTube channels via ${sourceLabel}.`
              : `Connected ${fetchedChannels[0]?.title || 'YouTube'} via ${sourceLabel}.`,
        });
      } catch (err) {
        setAccessToken(result.accessToken);
        setInMemoryAccessToken(result.accessToken);
        void refreshBroadcasts(result.accessToken);
        appendRecovery({
          timestamp: formatShortTime(),
          severity: 'warning',
          source: 'youtube',
          message:
            err instanceof Error
              ? `Connected account, but failed to list channels: ${err.message}`
              : 'Connected account, but failed to load channels.',
        });
      }
    },
    [activeChannelId, appendRecovery, connectedChannels, persistChannels, refreshBroadcasts, stopChatPoller],
  );

  const handleConnectYouTube = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      const result = await signInWithGoogle();
      await applyAuthResult(result, 'Google Sign-In');
    } finally {
      setAuthLoading(false);
    }
  }, [applyAuthResult]);

  const handleConnectYouTubeBrowser = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthErrorCode(null);
    try {
      const result = await signInWithGoogleBrowser();
      await applyAuthResult(result, 'Browser PKCE');
    } finally {
      setAuthLoading(false);
    }
  }, [applyAuthResult]);

  const handleSwitchChannel = useCallback(
    (channelId: string) => {
      const target = connectedChannels.find((c) => c.id === channelId);
      if (!target) return;
      stopChatPoller();
      setActiveBroadcast(null);
      setAvailableBroadcasts([]);
      setAuthError(null);
      setAuthErrorCode(null);
      persistChannels(connectedChannels, target.id);
      const tokenForChannel = getChannelAccessToken(target.id);
      setInMemoryAccessToken(tokenForChannel);
      setAccessToken(tokenForChannel);
      if (tokenForChannel) {
        void refreshBroadcasts(tokenForChannel);
      }
      appendRecovery({
        timestamp: formatShortTime(),
        severity: 'info',
        source: 'youtube',
        message: tokenForChannel
          ? `Switched active channel to ${target.title}.`
          : `Switched to ${target.title}. Reconnect to refresh this session.`,
      });
    },
    [appendRecovery, connectedChannels, persistChannels, refreshBroadcasts, stopChatPoller],
  );

  const handleRemoveChannel = useCallback(
    (channelId: string) => {
      clearChannelAccessToken(channelId);
      setChannelTokenVersion((v) => v + 1);
      const remaining = removeConnectedChannel(connectedChannels, channelId);
      const nextActiveId =
        activeChannelId === channelId ? (remaining[0]?.id ?? null) : activeChannelId;
      persistChannels(remaining, nextActiveId);
      if (activeChannelId === channelId) {
        stopChatPoller();
        setActiveBroadcast(null);
        setAvailableBroadcasts([]);
        const nextToken = nextActiveId ? getChannelAccessToken(nextActiveId) : null;
        setInMemoryAccessToken(nextToken);
        setAccessToken(nextToken);
        if (nextToken) {
          void refreshBroadcasts(nextToken);
        }
      }
    },
    [activeChannelId, connectedChannels, persistChannels, refreshBroadcasts, stopChatPoller],
  );

  const handleDisconnectYouTube = useCallback(async () => {
    stopChatPoller();
    clearAllChannelTokens();
    setChannelTokenVersion((v) => v + 1);
    await signOutGoogle();
    setAccessToken(null);
    persistChannels([], null);
    setAuthUser(null);
    setAvailableBroadcasts([]);
    setActiveBroadcast(null);
    setAuthError(null);
    setAuthErrorCode(null);
  }, [persistChannels, stopChatPoller]);

  const handleSelectThumbnail = useCallback(async (file: File) => {
    setThumbnailError(null);
    setThumbnailStatus(null);
    try {
      const prepared = await prepareThumbnailForUpload(file);
      if (thumbnailPreviewRef.current) {
        URL.revokeObjectURL(thumbnailPreviewRef.current);
      }
      const nextUrl = URL.createObjectURL(prepared.blob);
      thumbnailPreviewRef.current = nextUrl;
      setThumbnailBlob(prepared.blob);
      setThumbnailContentType(prepared.contentType);
      setThumbnailFileName(file.name);
      setThumbnailPreviewUrl(nextUrl);
      setThumbnailCompressed(prepared.compressed);
      setThumbnailStatus(
        prepared.compressed
          ? 'Ready (resized to 1280×720 JPEG)'
          : 'Ready to upload with broadcast',
      );
    } catch (err) {
      setThumbnailError(err instanceof Error ? err.message : 'Unable to load image.');
    }
  }, []);

  const handleClearThumbnail = useCallback(() => {
    if (thumbnailPreviewRef.current) {
      URL.revokeObjectURL(thumbnailPreviewRef.current);
      thumbnailPreviewRef.current = null;
    }
    setThumbnailBlob(null);
    setThumbnailFileName(null);
    setThumbnailPreviewUrl(null);
    setThumbnailCompressed(false);
    setThumbnailStatus(null);
    setThumbnailError(null);
  }, []);

  const handleUploadThumbnailNow = useCallback(async () => {
    if (!accessToken) {
      setThumbnailError('Connect your YouTube channel first.');
      return;
    }
    if (!activeBroadcast?.broadcastId) {
      setThumbnailError('Start or attach a broadcast first to upload its thumbnail.');
      return;
    }
    if (!thumbnailBlob) {
      setThumbnailError('Select a thumbnail image first.');
      return;
    }
    setThumbnailUploading(true);
    setThumbnailError(null);
    setThumbnailStatus('Uploading thumbnail...');
    try {
      await uploadBroadcastThumbnail(
        accessToken,
        activeBroadcast.broadcastId,
        thumbnailBlob,
        thumbnailContentType,
      );
      setThumbnailStatus('Thumbnail uploaded to YouTube broadcast.');
      appendRecovery({
        timestamp: formatShortTime(),
        severity: 'info',
        source: 'youtube',
        message: `Uploaded custom thumbnail for "${activeBroadcast.title}".`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Thumbnail upload failed.';
      setThumbnailError(msg);
      setThumbnailStatus(null);
      appendRecovery({
        timestamp: formatShortTime(),
        severity: 'warning',
        source: 'youtube',
        message: `Thumbnail upload failed: ${msg}`,
      });
    } finally {
      setThumbnailUploading(false);
    }
  }, [accessToken, activeBroadcast, appendRecovery, thumbnailBlob, thumbnailContentType]);

  const handleStartStream = useCallback(async () => {
    if (!accessToken) {
      setAuthError('Connect your YouTube account before starting a stream.');
      return;
    }
    setStreamError(null);
    setIsStarting(true);
    try {
      const title = broadcastTitle.trim() || selectedGame.defaultBroadcastTitle;
      const created = await createAndBindLiveBroadcast(accessToken, {
        title,
        description: selectedGame.shortDescription,
        privacyStatus: settings.privacyStatus,
        resolutionHeight: resolvedProfile.height,
        resolutionWidth: resolvedProfile.width,
        fps: resolvedProfile.fps,
      });

      const broadcastInfo: ActiveBroadcastInfo = {
        ...created,
        title,
        privacyStatus: settings.privacyStatus,
      };
      setActiveBroadcast(broadcastInfo);
      appendRecovery({
        timestamp: formatShortTime(),
        severity: 'info',
        source: 'youtube',
        message: `Created YouTube broadcast "${title}".`,
      });

      if (thumbnailBlob) {
        setThumbnailUploading(true);
        setThumbnailError(null);
        setThumbnailStatus('Uploading thumbnail...');
        try {
          await uploadBroadcastThumbnail(
            accessToken,
            created.broadcastId,
            thumbnailBlob,
            thumbnailContentType,
          );
          setThumbnailStatus('Thumbnail uploaded to YouTube broadcast.');
          appendRecovery({
            timestamp: formatShortTime(),
            severity: 'info',
            source: 'youtube',
            message: `Uploaded custom thumbnail for "${title}".`,
          });
        } catch (thumbErr) {
          const thumbMsg =
            thumbErr instanceof Error ? thumbErr.message : 'Thumbnail upload failed.';
          setThumbnailError(thumbMsg);
          setThumbnailStatus(null);
          appendRecovery({
            timestamp: formatShortTime(),
            severity: 'warning',
            source: 'youtube',
            message: `Broadcast created, but thumbnail failed: ${thumbMsg}`,
          });
        } finally {
          setThumbnailUploading(false);
        }
      }

      if (created.liveChatId) {
        startChatPoller({ liveChatId: created.liveChatId, token: accessToken });
      } else {
        startChatPoller({ videoId: created.broadcastId, token: accessToken });
      }

      const configuredSleepSec =
        settings.sleepTimerMinutes > 0 ? normalizeSleepTimerMinutes(settings.sleepTimerMinutes) * 60 : 0;
      sleepTriggeredRef.current = false;
      setSleepDeadlineSeconds(configuredSleepSec > 0 ? configuredSleepSec : null);

      if (capabilities.isNative) {
        const gameUrl = `https://localhost/${selectedGame.entryUrl.replace(/^\.\//, '')}`;
        const startRes = await startNativeStream({
          gameId: selectedGame.id,
          gameUrl,
          rtmpUrl: created.rtmpUrl,
          title,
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
          sleepTimerSeconds: configuredSleepSec,
        });
        if (!startRes.started) {
          throw new Error(startRes.error || 'Failed to start Android streaming engine.');
        }
        setMetrics((prev) => ({
          ...prev,
          status: 'connecting',
          activeGameId: selectedGame.id,
          width: resolvedProfile.width,
          height: resolvedProfile.height,
          fps: resolvedProfile.fps,
          bitrateKbps: resolvedProfile.bitrateKbps,
          audioMutedLocally: settings.muteLocalSpeakers,
          lastError: null,
        }));
      } else {
        if (webUptimeTimerRef.current !== null) {
          window.clearInterval(webUptimeTimerRef.current);
        }
        const startedAt = Date.now();
        setMetrics({
          ...INITIAL_METRICS,
          status: 'live',
          activeGameId: selectedGame.id,
          width: resolvedProfile.width,
          height: resolvedProfile.height,
          fps: resolvedProfile.fps,
          bitrateKbps: resolvedProfile.bitrateKbps,
          networkState: 'connected',
          audioMutedLocally: settings.muteLocalSpeakers,
          uptimeSeconds: 0,
        });
        webUptimeTimerRef.current = window.setInterval(() => {
          setMetrics((prev) => ({
            ...prev,
            uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          }));
        }, 1000);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start broadcast.';
      setStreamError(msg);
      appendRecovery({
        timestamp: formatShortTime(),
        severity: 'error',
        source: 'service',
        message: msg,
      });
    } finally {
      setIsStarting(false);
    }
  }, [
    accessToken,
    appendRecovery,
    broadcastTitle,
    capabilities.isNative,
    resolvedProfile,
    selectedGame,
    settings,
    startChatPoller,
    thumbnailBlob,
    thumbnailContentType,
  ]);

  const handleStopStream = useCallback(
    async (reason?: 'manual' | 'sleep-timer') => {
      if (isStoppingRef.current) return;
      isStoppingRef.current = true;
      const isSleepStop = reason === 'sleep-timer';
      wasStreamingRef.current = false;
      stopChatPoller();
      if (webUptimeTimerRef.current !== null) {
        window.clearInterval(webUptimeTimerRef.current);
        webUptimeTimerRef.current = null;
      }

      setMetrics((prev) => ({
        ...prev,
        status: 'stopping',
      }));

      try {
        if (capabilities.isNative) {
          await stopNativeStream();
        }
        if (accessToken && activeBroadcast?.broadcastId) {
          try {
            await endLiveBroadcast(accessToken, activeBroadcast.broadcastId);
            setActiveBroadcast(null);
            void refreshBroadcasts(accessToken);
          } catch (err) {
            const msg =
              err instanceof Error
                ? err.message
                : 'Stream disconnected locally, but YouTube did not finish closing the broadcast.';
            setStreamError(msg);
            appendRecovery({
              timestamp: formatShortTime(),
              severity: 'warning',
              source: 'youtube',
              message: msg,
            });
          }
        } else {
          setActiveBroadcast(null);
        }
      } finally {
        setMetrics((prev) => ({
          ...INITIAL_METRICS,
          networkState: prev.networkState,
        }));
        sleepTriggeredRef.current = false;
        setSleepDeadlineSeconds(
          settings.sleepTimerMinutes > 0
            ? normalizeSleepTimerMinutes(settings.sleepTimerMinutes) * 60
            : null,
        );
        appendRecovery({
          timestamp: formatShortTime(),
          severity: 'info',
          source: 'service',
          message: isSleepStop
            ? `Sleep timer reached (${formatSleepTimerLabel(settings.sleepTimerMinutes)}). Stream stopped automatically to protect device.`
            : 'Stream stopped cleanly.',
        });
        isStoppingRef.current = false;
      }
    },
    [
      accessToken,
      activeBroadcast,
      appendRecovery,
      capabilities.isNative,
      refreshBroadcasts,
      settings.sleepTimerMinutes,
      stopChatPoller,
    ],
  );

  const handleSleepTimerChange = useCallback(
    (minutes: number) => {
      const safeMinutes = normalizeSleepTimerMinutes(minutes);
      persistSettings({ ...settings, sleepTimerMinutes: safeMinutes });
      const activeLive =
        metrics.status === 'live' ||
        metrics.status === 'initializing' ||
        metrics.status === 'connecting' ||
        metrics.status === 'reconnecting' ||
        metrics.status === 'degraded';
      const nextDeadlineSec =
        safeMinutes > 0
          ? (activeLive ? metrics.uptimeSeconds : 0) + safeMinutes * 60
          : null;
      sleepTriggeredRef.current = false;
      setSleepDeadlineSeconds(nextDeadlineSec);
      if (activeLive && capabilities.isNative) {
        void updateNativeStreamConfig({ sleepTimerSeconds: nextDeadlineSec ?? 0 });
      }
    },
    [capabilities.isNative, metrics.status, metrics.uptimeSeconds, persistSettings, settings],
  );

  // Enforce broadcast sleep timer automatically across both Web Preview & Android Native
  useEffect(() => {
    const active =
      metrics.status === 'live' ||
      metrics.status === 'connecting' ||
      metrics.status === 'reconnecting' ||
      metrics.status === 'degraded';
    if (active) {
      wasStreamingRef.current = true;
      if (
        sleepDeadlineSeconds &&
        !sleepTriggeredRef.current &&
        isSleepTimerExpired(sleepDeadlineSeconds, metrics.uptimeSeconds)
      ) {
        sleepTriggeredRef.current = true;
        void handleStopStream('sleep-timer');
      }
      return;
    }

    // If native foreground service stopped on its own (e.g. sleep timer reached while screen off or notification Stop),
    // finish closing the YouTube broadcast and chat poller once UI observes offline.
    if (wasStreamingRef.current && metrics.status === 'offline' && !isStoppingRef.current) {
      wasStreamingRef.current = false;
      stopChatPoller();
      if (accessToken && activeBroadcast?.broadcastId) {
        void endLiveBroadcast(accessToken, activeBroadcast.broadcastId)
          .then(() => {
            setActiveBroadcast(null);
            void refreshBroadcasts(accessToken);
          })
          .catch(() => {});
      } else {
        setActiveBroadcast(null);
      }
      setSleepDeadlineSeconds(
        settings.sleepTimerMinutes > 0 ? normalizeSleepTimerMinutes(settings.sleepTimerMinutes) * 60 : null,
      );
    }
  }, [
    accessToken,
    activeBroadcast,
    handleStopStream,
    metrics.status,
    metrics.uptimeSeconds,
    refreshBroadcasts,
    settings.sleepTimerMinutes,
    sleepDeadlineSeconds,
    stopChatPoller,
  ]);

  const handleAttachBroadcast = useCallback(
    (b: YouTubeBroadcastSummary) => {
      setActiveBroadcast({
        broadcastId: b.broadcastId,
        streamId: b.boundStreamId || '',
        title: b.title,
        privacyStatus:
          b.privacyStatus === 'public' || b.privacyStatus === 'private'
            ? b.privacyStatus
            : 'unlisted',
        watchUrl: `https://www.youtube.com/watch?v=${b.broadcastId}`,
        liveChatId: b.liveChatId,
        rtmpUrl: '',
        rtmpsUrl: '',
        ingestionState: b.lifeCycleStatus === 'live' ? 'active' : 'pending',
      });
      if (b.liveChatId) {
        startChatPoller({ liveChatId: b.liveChatId });
      } else {
        startChatPoller({ videoId: b.broadcastId });
      }
      setActiveTab('broadcast');
    },
    [startChatPoller],
  );

  const handleRetryChat = useCallback(() => {
    if (activeBroadcast?.liveChatId) {
      startChatPoller({ liveChatId: activeBroadcast.liveChatId });
      return;
    }
    if (activeBroadcast?.broadcastId) {
      startChatPoller({ videoId: activeBroadcast.broadcastId });
      return;
    }
    const best = pickBestBroadcast(availableBroadcasts.filter((b) => Boolean(b.liveChatId)));
    if (best?.liveChatId) {
      startChatPoller({ liveChatId: best.liveChatId });
    }
  }, [activeBroadcast, availableBroadcasts, startChatPoller]);

  const handleConnectChatByUrl = useCallback(
    (videoUrl: string) => {
      const videoId = extractVideoId(videoUrl);
      if (!videoId) {
        setChatState('error');
        setChatStatusText('Enter a valid YouTube video URL or 11-character video ID.');
        return;
      }
      startChatPoller({ videoId });
    },
    [startChatPoller],
  );

  const handleRequestBatteryExemption = useCallback(async () => {
    await requestBatteryExemption();
    const caps = await getStreamCapabilities();
    setCapabilities(caps);
  }, []);

  const handleRequestNotifications = useCallback(async () => {
    await requestNotifications();
    const caps = await getStreamCapabilities();
    setCapabilities(caps);
  }, []);

  if (studioGameId === 'sky-obby-parkour') {
    return <SkyObbyPlayer onBackToPlatform={() => setStudioGameId(null)} />;
  }

  if (studioGameId === 'flight-of-nations') {
    return (
      <FlightOfNationsScreen
        settings={FLIGHT_PREVIEW_SETTINGS}
        onBack={() => setStudioGameId(null)}
      />
    );
  }

  if (studioGameId === 'grain-sort') {
    return <GrainSortScreen onBack={() => setStudioGameId(null)} />;
  }

  if (studioGameId === 'falling-pickaxe') {
    return <FallingPickaxeScreen onBack={() => setStudioGameId(null)} />;
  }

  const navItems: Array<{ id: PlatformTab; label: string; icon: typeof Radio }> = [
    { id: 'library', label: 'Library', icon: Layers },
    { id: 'broadcast', label: 'Broadcast', icon: Radio },
    { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
  ];

  const hasAccessToken = Boolean(accessToken);

  return (
    <div className="flex min-h-dvh flex-col bg-[#09090b] text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#09090b]/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('broadcast')}
              className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-semibold tracking-tight text-white whitespace-nowrap"
            >
              <img
                src="./logo.png"
                alt=""
                className="h-7 w-7 shrink-0 rounded-md object-contain"
              />
              <span>Stream Live Games</span>
            </button>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {hasAccessToken ? (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3 text-xs font-medium text-zinc-200 whitespace-nowrap hover:bg-zinc-900"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span className="max-w-[140px] truncate">
                  {channel?.title || authUser?.displayName || 'YouTube Connected'}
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

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 pb-24 sm:px-6 md:pb-12">
        {activeTab === 'library' && (
          <GameLibraryView
            games={games}
            selectedGameId={selectedGame.id}
            activeStreamingGameId={metrics.activeGameId}
            onSelectGame={handleSelectGame}
            onStartWithGame={(id) => {
              handleSelectGame(id);
              setActiveTab('broadcast');
            }}
            onOpenGameStudio={(id) => {
              handleSelectGame(id);
              setStudioGameId(id);
            }}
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
            connectedChannels={connectedChannels}
            connectedChannelIdsWithSession={connectedChannelIdsWithSession}
            hasAccessToken={hasAccessToken}
            authLoading={authLoading}
            authError={authError}
            authErrorCode={authErrorCode}
            activeBroadcast={activeBroadcast}
            availableBroadcasts={availableBroadcasts}
            broadcastsLoading={broadcastsLoading}
            broadcastTitle={broadcastTitle}
            onBroadcastTitleChange={setBroadcastTitle}
            onPrivacyChange={(privacyStatus: BroadcastPrivacy) =>
              persistSettings({ ...settings, privacyStatus })
            }
            sleepTimerMinutes={settings.sleepTimerMinutes}
            sleepRemainingSeconds={computeSleepRemainingSeconds(sleepDeadlineSeconds, metrics.uptimeSeconds)}
            onSleepTimerChange={handleSleepTimerChange}
            thumbnailPreviewUrl={thumbnailPreviewUrl}
            thumbnailFileName={thumbnailFileName}
            thumbnailCompressed={thumbnailCompressed}
            thumbnailUploading={thumbnailUploading}
            thumbnailStatus={thumbnailStatus}
            thumbnailError={thumbnailError}
            onSelectThumbnail={(file) => void handleSelectThumbnail(file)}
            onClearThumbnail={handleClearThumbnail}
            onUploadThumbnailNow={() => void handleUploadThumbnailNow()}
            chatState={chatState}
            chatStatusText={chatStatusText}
            chatLogs={chatLogs}
            streamError={streamError}
            isStarting={isStarting}
            previewIframeRef={previewIframeRef}
            onConnectYouTube={handleConnectYouTube}
            onConnectYouTubeBrowser={handleConnectYouTubeBrowser}
            onSwitchChannel={handleSwitchChannel}
            onRemoveChannel={handleRemoveChannel}
            onStartStream={handleStartStream}
            onStopStream={() => void handleStopStream('manual')}
            onRefreshBroadcasts={() => void refreshBroadcasts()}
            onAttachBroadcast={handleAttachBroadcast}
            onRetryChat={handleRetryChat}
            onConnectChatByUrl={handleConnectChatByUrl}
            onOpenGameLibrary={() => setActiveTab('library')}
            onOpenGameStudio={() => setStudioGameId(selectedGame.id)}
          />
        )}

        {activeTab === 'diagnostics' && (
          <DiagnosticsView
            capabilities={capabilities}
            recoveryEvents={recoveryEvents}
            onRequestBatteryExemption={handleRequestBatteryExemption}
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
            connectedChannels={connectedChannels}
            connectedChannelIdsWithSession={connectedChannelIdsWithSession}
            isNative={capabilities.isNative}
            hasAccessToken={hasAccessToken}
            authLoading={authLoading}
            onUpdateSettings={persistSettings}
            onConnectYouTube={handleConnectYouTube}
            onConnectYouTubeBrowser={handleConnectYouTubeBrowser}
            onSwitchChannel={handleSwitchChannel}
            onRemoveChannel={handleRemoveChannel}
            onDisconnectYouTube={handleDisconnectYouTube}
            onOpenGameStudio={() => setStudioGameId(selectedGame.id)}
          />
        )}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        className="fixed right-0 bottom-0 left-0 z-30 flex h-[calc(4rem+env(safe-area-inset-bottom))] items-start justify-around border-t border-zinc-800 bg-[#09090b]/95 px-2 pt-1.5 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
        aria-label="Mobile navigation"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-1 cursor-pointer flex-col items-center justify-center gap-1 py-1.5 text-[11px] font-medium ${
                active ? 'text-white' : 'text-zinc-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;
