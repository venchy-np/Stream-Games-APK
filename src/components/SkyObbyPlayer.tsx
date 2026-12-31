import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, SlidersHorizontal } from 'lucide-react';
import { GameHud } from './GameHud';
import { PreviewRedeemDock } from './PreviewRedeemDock';
import { RedeemSplash } from './RedeemSplash';
import { StatusModal } from './StatusModal';
import { StreamStudioDashboard } from './StreamStudioDashboard';
import { ObbyEngine } from '../game/ObbyEngine';
import { ALL_REDEEM_KINDS, REDEEM_META } from '../game/redeems';
import { HudSnapshot, RedeemKind } from '../game/types';
import {
  YouTubeChatPoller,
  getCachedAccessToken,
  initFirebaseAuth,
} from '../services/youtube';
import {
  ChatLogEntry,
  DEFAULT_LIVE_STUDIO_CONFIG,
  LiveStudioConfig,
} from '../types/studio';

const LOCAL_STORAGE_CONFIG_KEY = 'sky_obby_live_config_v3';

const INITIAL_HUD: HudSnapshot = {
  phase: 'playing',
  stage: 1,
  stageName: 'Crimson Start',
  stageProgress: 0,
  jumps: 0,
  bestJumps: 0,
  elapsedSeconds: 0,
  falls: 0,
  muted: false,
  checkpointToast: null,
  activeRedeemToast: null,
  mostActiveUser: null,
  speedBoostRemaining: 0,
  hoverBoardRemaining: 0,
  jumpBoostRemaining: 0,
  shieldRemaining: 0,
  flyRemaining: 0,
  eventCooldownRemaining: 0,
  activeEventRemaining: 0,
  exclusiveEventLocked: false,
};

function getEnabledCommandsFromConfig(cfg: LiveStudioConfig): RedeemKind[] {
  return ALL_REDEEM_KINDS.filter((kind) => {
    if (kind === 'tnt') return cfg.tntEnabled !== false;
    if (kind === 'meteor') return cfg.meteorEnabled !== false;
    if (kind === 'speedboost') return cfg.speedBoostEnabled !== false;
    if (kind === 'hoverboard') return cfg.hoverBoardEnabled !== false;
    if (kind === 'drone') return cfg.droneAttackEnabled !== false;
    if (kind === 'jumpboost') return cfg.jumpBoostEnabled !== false;
    if (kind === 'shield') return cfg.shieldEnabled !== false;
    if (kind === 'fly') return cfg.flyEnabled !== false;
    return true;
  });
}

function isCommandEnabled(kind: RedeemKind, cfg: LiveStudioConfig): boolean {
  if (kind === 'tnt') return cfg.tntEnabled !== false;
  if (kind === 'meteor') return cfg.meteorEnabled !== false;
  if (kind === 'speedboost') return cfg.speedBoostEnabled !== false;
  if (kind === 'hoverboard') return cfg.hoverBoardEnabled !== false;
  if (kind === 'drone') return cfg.droneAttackEnabled !== false;
  if (kind === 'jumpboost') return cfg.jumpBoostEnabled !== false;
  if (kind === 'shield') return cfg.shieldEnabled !== false;
  if (kind === 'fly') return cfg.flyEnabled !== false;
  return true;
}

function loadSavedConfig(): LiveStudioConfig {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_CONFIG_KEY);
    if (raw) {
      return { ...DEFAULT_LIVE_STUDIO_CONFIG, ...JSON.parse(raw) };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_LIVE_STUDIO_CONFIG };
}

interface SkyObbyPlayerProps {
  outputOnly?: boolean;
  onBackToPlatform?: () => void;
}

export function SkyObbyPlayer({ outputOnly = false, onBackToPlatform }: SkyObbyPlayerProps) {
  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const nativeAudioCapture =
    searchParams?.get('audioCapture') === 'native' ||
    (typeof window !== 'undefined' &&
      Boolean((window as unknown as { __STREAM_SILENT_CAPTURE__?: boolean }).__STREAM_SILENT_CAPTURE__));
  const forceMuted = searchParams?.get('muted') === '1';

  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ObbyEngine | null>(null);
  const pollerRef = useRef<YouTubeChatPoller | null>(null);
  const customBgmUrlRef = useRef<string | null>(null);

  const [config, setConfig] = useState<LiveStudioConfig>(loadSavedConfig);
  const configRef = useRef<LiveStudioConfig>(config);
  configRef.current = config;

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const phaseRef = useRef(hud.phase);
  phaseRef.current = hud.phase;
  const [studioOverlayOpen, setStudioOverlayOpen] = useState(false);
  const [cleanStreamOutput, setCleanStreamOutput] = useState(false);
  const [dockHidden, setDockHidden] = useState(false);
  const [customBgmUrl, setCustomBgmUrl] = useState<string | null>(null);

  const [authUser, setAuthUser] = useState<{ displayName?: string | null; email?: string | null } | null>(null);
  const [chatState, setChatState] = useState<'idle' | 'resolving' | 'polling' | 'error'>('idle');
  const [chatStatusText, setChatStatusText] = useState('Not connected');
  const [chatLogs, setChatLogs] = useState<ChatLogEntry[]>([]);

  const enabledCommands = getEnabledCommandsFromConfig(config);

  useEffect(() => {
    const auth = initFirebaseAuth();
    if (auth?.currentUser) {
      setAuthUser({
        displayName: auth.currentUser.displayName,
        email: auth.currentUser.email,
      });
    }
    return () => {
      pollerRef.current?.stop();
      pollerRef.current = null;
      if (customBgmUrlRef.current) {
        URL.revokeObjectURL(customBgmUrlRef.current);
        customBgmUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new ObbyEngine(container, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const initialCfg = configRef.current;
    if (nativeAudioCapture) {
      engine.setSilentCaptureMode(true);
      engine.setMuted(false);
    } else if (forceMuted) {
      engine.setMuted(true);
    } else {
      engine.setMuted(!initialCfg.audioEnabled);
    }
    engine.setKeepRunningInBackground(outputOnly || nativeAudioCapture);
    engine.setVolume(initialCfg.gameVolume);
    engine.setEventCooldownDuration(initialCfg.eventCooldownSeconds);
    engine.startGame();

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [outputOnly, nativeAudioCapture, forceMuted]);

  const handleTriggerRedeem = useCallback(
    (kind: RedeemKind, username: string, avatarUrl?: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (phaseRef.current === 'paused') {
        engine.resumeGame();
      }
      engine.triggerRedeem(kind, username, avatarUrl);
    },
    [],
  );

  // Allow the parent Broadcast dashboard iframe host to forward verified YouTube Live Chat commands
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: unknown;
        kind?: unknown;
        username?: unknown;
        avatarUrl?: unknown;
      } | null;
      if (!data || data.type !== 'STREAM_LIVE_COMMAND') return;
      if (typeof data.kind !== 'string' || !ALL_REDEEM_KINDS.includes(data.kind as RedeemKind)) {
        return;
      }
      const kind = data.kind as RedeemKind;
      if (!isCommandEnabled(kind, configRef.current)) return;
      const username =
        typeof data.username === 'string' && data.username.trim()
          ? data.username.trim().slice(0, 60)
          : 'Viewer';
      const avatarUrl =
        typeof data.avatarUrl === 'string' && data.avatarUrl.startsWith('https://')
          ? data.avatarUrl
          : undefined;
      handleTriggerRedeem(kind, username, avatarUrl);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [handleTriggerRedeem]);

  const handleUpdateConfig = useCallback((updated: LiveStudioConfig) => {
    setConfig(updated);
    configRef.current = updated;
    try {
      localStorage.setItem(LOCAL_STORAGE_CONFIG_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }
    const engine = engineRef.current;
    if (engine) {
      engine.setEventCooldownDuration(updated.eventCooldownSeconds);
      if (!forceMuted && !nativeAudioCapture) {
        engine.setMuted(!updated.audioEnabled);
      }
      engine.setVolume(updated.gameVolume);
    }
  }, [forceMuted, nativeAudioCapture]);

  const handleCustomBgmChange = useCallback(
    (url: string | null, name: string) => {
      if (customBgmUrlRef.current && customBgmUrlRef.current !== url) {
        URL.revokeObjectURL(customBgmUrlRef.current);
      }
      customBgmUrlRef.current = url;
      setCustomBgmUrl(url);
      engineRef.current?.setCustomBgmUrl(url);
      handleUpdateConfig({
        ...configRef.current,
        customBgmName: name,
        audioEnabled: url ? true : configRef.current.audioEnabled,
      });
    },
    [handleUpdateConfig],
  );

  const handleConnectChat = useCallback(async (overrideCfg?: LiveStudioConfig) => {
    const cfg = overrideCfg ?? configRef.current;
    pollerRef.current?.stop();

    const token = cfg.oauthAccessToken.trim() || getCachedAccessToken() || undefined;
    const poller = new YouTubeChatPoller({
      apiKey: cfg.youtubeApiKey.trim() || undefined,
      channelId: cfg.channelId.trim() || undefined,
      videoId: cfg.videoId.trim() || undefined,
      liveChatId: cfg.liveChatId.trim() || undefined,
      accessToken: token,
      onMessage: (username, messageText, _avatarUrl, kind) => {
        setChatLogs((prev) => [
          {
            id: `${Date.now()}-${Math.random()}`,
            timestamp: new Date().toLocaleTimeString(),
            username,
            command: kind && isCommandEnabled(kind, configRef.current) ? kind : null,
            message: messageText,
          },
          ...prev.slice(0, 50),
        ]);
      },
      onCommand: (kind, username, _messageText, avatarUrl) => {
        if (!isCommandEnabled(kind, configRef.current)) {
          return;
        }
        const engine = engineRef.current;
        if (engine) {
          engine.triggerRedeem(kind, username, avatarUrl);
        }
      },
      onStatusChange: (status) => {
        setChatState(status.state);
        setChatStatusText(status.message);
      },
    });

    pollerRef.current = poller;
    await poller.start();
  }, []);

  const handleDisconnectChat = useCallback(() => {
    pollerRef.current?.stop();
    setChatState('idle');
    setChatStatusText('Disconnected');
  }, []);

  const handleSimulateTest = useCallback((kind: RedeemKind, username: string) => {
    setChatLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random()}`,
        timestamp: new Date().toLocaleTimeString(),
        username,
        command: kind,
        message: REDEEM_META[kind].command,
      },
      ...prev.slice(0, 50),
    ]);
    const engine = engineRef.current;
    if (engine) {
      engine.triggerRedeem(kind, username);
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const nextMuted = engine.toggleMute();
    handleUpdateConfig({
      ...configRef.current,
      audioEnabled: !nextMuted,
    });
  }, [handleUpdateConfig]);

  if (outputOnly) {
    return (
      <main className="game-viewport-lock relative h-[100dvh] w-screen overflow-hidden bg-[#6ab5ff]">
        <div
          ref={mountRef}
          data-testid="game-canvas-container"
          className="h-full w-full"
          aria-label="Sky Obby clean stream output"
        />
        <GameHud
          hud={hud}
          showCommandsList={config.showCommandsOverlay}
          enabledCommands={enabledCommands}
        />
        <RedeemSplash toast={hud.activeRedeemToast} />
      </main>
    );
  }

  return (
    <main className="game-viewport-lock relative h-[100dvh] w-screen overflow-hidden bg-[#6ab5ff]">
      <div
        ref={mountRef}
        data-testid="game-canvas-container"
        className="h-full w-full"
        aria-label="3D Sky Obby live game"
      />

      {onBackToPlatform && !studioOverlayOpen && (
        <button
          type="button"
          onClick={onBackToPlatform}
          aria-label="Back to Stream Live Games"
          className="fixed top-3 right-3 z-30 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-[#09090b]/85 px-3 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-[#09090b]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Studio</span>
        </button>
      )}

      {hud.phase === 'playing' && !studioOverlayOpen && (
        <>
          <GameHud
            hud={hud}
            showCommandsList={config.showCommandsOverlay}
            enabledCommands={enabledCommands}
            onDoubleTapStage={() => setStudioOverlayOpen(true)}
          />
          {!cleanStreamOutput &&
            (!dockHidden ? (
              <PreviewRedeemDock
                exclusiveLocked={hud.exclusiveEventLocked}
                lockRemaining={Math.max(hud.eventCooldownRemaining, hud.activeEventRemaining)}
                muted={hud.muted}
                chatState={chatState}
                onTriggerRedeem={handleTriggerRedeem}
                onToggleMute={handleToggleMute}
                onRestart={() => engineRef.current?.restartGame()}
                onPause={() => engineRef.current?.pauseGame()}
                onOpenStudio={() => setStudioOverlayOpen(true)}
                onHideDock={() => setDockHidden(true)}
              />
            ) : (
              <button
                type="button"
                onClick={() => setDockHidden(false)}
                aria-label="Show streamer controls"
                title="Show Streamer Controls"
                className="fixed right-3 bottom-3 z-20 flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-white/25 bg-[rgba(15,23,42,0.55)] px-2.5 text-[11px] font-bold text-white/80 opacity-35 transition-opacity hover:opacity-100"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Controls</span>
              </button>
            ))}
          <RedeemSplash toast={hud.activeRedeemToast} />
        </>
      )}

      {(hud.phase === 'paused' || hud.phase === 'gameover') && !studioOverlayOpen && (
        <StatusModal
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onTriggerRedeem={handleTriggerRedeem}
          onOpenConfig={() => setStudioOverlayOpen(true)}
        />
      )}

      {studioOverlayOpen && (
        <>
          <StreamStudioDashboard
            hud={hud}
            config={config}
            chatState={chatState}
            chatStatusText={chatStatusText}
            chatLogs={chatLogs}
            authUser={authUser}
            customBgmUrl={customBgmUrl}
            onClose={() => {
              setCleanStreamOutput(false);
              setDockHidden(false);
              setStudioOverlayOpen(false);
            }}
            onStartCleanStream={() => {
              setCleanStreamOutput(true);
              setDockHidden(true);
              setStudioOverlayOpen(false);
              if (phaseRef.current === 'paused') {
                engineRef.current?.resumeGame();
              }
            }}
            onUpdateConfig={handleUpdateConfig}
            onConnectChat={handleConnectChat}
            onDisconnectChat={handleDisconnectChat}
            onAuthUserChange={setAuthUser}
            onCustomBgmChange={handleCustomBgmChange}
            onTriggerRedeem={handleTriggerRedeem}
            onSimulateTest={handleSimulateTest}
          />
          <RedeemSplash toast={hud.activeRedeemToast} />
        </>
      )}
    </main>
  );
}
