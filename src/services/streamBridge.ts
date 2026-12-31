import { Capacitor, registerPlugin, PluginListenerHandle } from '@capacitor/core';
import {
  LiveStreamMetrics,
  NativeCapabilities,
  RecoveryEvent,
} from '../games/types';

export interface StartNativeStreamOptions {
  gameId: string;
  gameUrl: string;
  rtmpUrl: string;
  title: string;
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  audioSampleRate: number;
  audioBitrateKbps: number;
  muteLocalSpeakers: boolean;
  keepGameHidden: boolean;
  autoReconnect: boolean;
  autoRecoverGame: boolean;
  sleepTimerSeconds?: number;
}

export interface NativeStreamEnginePlugin {
  getCapabilities(): Promise<NativeCapabilities>;
  getStatus(): Promise<LiveStreamMetrics>;
  startStream(options: StartNativeStreamOptions): Promise<{ started: boolean; error?: string }>;
  stopStream(): Promise<{ stopped: boolean }>;
  updateStreamConfig(options: { bitrateKbps?: number; fps?: number; sleepTimerSeconds?: number }): Promise<{ updated: boolean }>;
  sendChatCommand(options: { command: string; username: string; avatarUrl?: string }): Promise<{ sent: boolean }>;
  sendChatMessage?(options: {
    id: string;
    authorId: string;
    authorName: string;
    text: string;
    timestampMs: number;
  }): Promise<{ sent: boolean }>;
  authorizeYouTube(): Promise<{ ok: boolean; accessToken?: string; error?: string; errorCode?: string; apkSha1?: string }>;
  authorizeYouTubeBrowser?(): Promise<{ ok: boolean; accessToken?: string; error?: string; errorCode?: string; apkSha1?: string }>;
  requestBatteryOptimizationExemption(): Promise<{ requested: boolean; alreadyIgnored: boolean }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  addListener(
    eventName: 'statusChange',
    listenerFunc: (data: LiveStreamMetrics) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'recoveryEvent',
    listenerFunc: (data: Omit<RecoveryEvent, 'id'>) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'streamError',
    listenerFunc: (data: { message: string; recoverable: boolean }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeStreamEngine = registerPlugin<NativeStreamEnginePlugin>('StreamEngine');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export const WEB_CAPABILITIES: NativeCapabilities = {
  platform: 'web',
  isNative: false,
  androidSdk: 0,
  supportsVirtualDisplay: false,
  supportsHardwareEncoder: false,
  supportsSilentAudioBridge: false,
  supportsBackgroundService: false,
  batteryOptimizationIgnored: false,
  notificationPermissionGranted: false,
  videoEncoders: [],
  audioEncoders: [],
};

export const INITIAL_METRICS: LiveStreamMetrics = {
  status: 'offline',
  activeGameId: null,
  uptimeSeconds: 0,
  width: 1080,
  height: 1920,
  fps: 30,
  bitrateKbps: 4500,
  networkState: 'unknown',
  droppedFrames: 0,
  reconnectCount: 0,
  gameCrashRecoveries: 0,
  audioMutedLocally: true,
  virtualDisplayActive: false,
  screenOffActive: false,
  lastError: null,
};

export async function getStreamCapabilities(): Promise<NativeCapabilities> {
  if (!isNativeAndroid()) {
    return { ...WEB_CAPABILITIES };
  }
  try {
    return await NativeStreamEngine.getCapabilities();
  } catch (err) {
    console.warn('StreamEngine.getCapabilities unavailable:', err);
    return { ...WEB_CAPABILITIES, platform: 'android', isNative: true };
  }
}

export async function getNativeStreamStatus(): Promise<LiveStreamMetrics> {
  if (!isNativeAndroid()) {
    return { ...INITIAL_METRICS };
  }
  try {
    return await NativeStreamEngine.getStatus();
  } catch {
    return { ...INITIAL_METRICS };
  }
}

export async function startNativeStream(
  options: StartNativeStreamOptions,
): Promise<{ started: boolean; error?: string }> {
  if (!isNativeAndroid()) {
    return {
      started: false,
      error:
        'Hidden VirtualDisplay rendering and hardware RTMP streaming require the Android APK build.',
    };
  }
  return NativeStreamEngine.startStream(options);
}

export async function stopNativeStream(): Promise<{ stopped: boolean }> {
  if (!isNativeAndroid()) {
    return { stopped: true };
  }
  return NativeStreamEngine.stopStream();
}

export async function updateNativeStreamConfig(options: {
  bitrateKbps?: number;
  fps?: number;
  sleepTimerSeconds?: number;
}): Promise<{ updated: boolean }> {
  if (!isNativeAndroid()) {
    return { updated: false };
  }
  return NativeStreamEngine.updateStreamConfig(options);
}

export async function sendNativeChatCommand(
  command: string,
  username: string,
  avatarUrl?: string,
): Promise<{ sent: boolean }> {
  if (!isNativeAndroid()) {
    return { sent: false };
  }
  try {
    return await NativeStreamEngine.sendChatCommand({ command, username, avatarUrl });
  } catch {
    return { sent: false };
  }
}

export async function sendNativeChatMessage(message: {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  timestampMs: number;
}): Promise<{ sent: boolean }> {
  if (!isNativeAndroid() || !NativeStreamEngine.sendChatMessage) {
    return { sent: false };
  }
  try {
    return await NativeStreamEngine.sendChatMessage(message);
  } catch {
    return { sent: false };
  }
}

export async function authorizeYouTubeNative(): Promise<{
  ok: boolean;
  accessToken?: string;
  error?: string;
  errorCode?: string;
  apkSha1?: string;
}> {
  if (!isNativeAndroid()) {
    return { ok: false, errorCode: 'not_android', error: 'Native Google auth is Android-only.' };
  }
  try {
    return await NativeStreamEngine.authorizeYouTube();
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'bridge_error',
      error: err instanceof Error ? err.message : 'Native Google authorization failed.',
    };
  }
}

export async function authorizeYouTubeViaBrowser(): Promise<{
  ok: boolean;
  accessToken?: string;
  error?: string;
  errorCode?: string;
  apkSha1?: string;
}> {
  if (!isNativeAndroid()) {
    return { ok: false, errorCode: 'not_android', error: 'Browser PKCE fallback is Android-only.' };
  }
  if (!NativeStreamEngine.authorizeYouTubeBrowser) {
    return {
      ok: false,
      errorCode: 'unavailable',
      error: 'Browser authorization method is unavailable in this build.',
    };
  }
  try {
    return await NativeStreamEngine.authorizeYouTubeBrowser();
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'bridge_error',
      error: err instanceof Error ? err.message : 'Browser Google authorization failed.',
    };
  }
}

export async function requestBatteryExemption(): Promise<{
  requested: boolean;
  alreadyIgnored: boolean;
}> {
  if (!isNativeAndroid()) {
    return { requested: false, alreadyIgnored: false };
  }
  return NativeStreamEngine.requestBatteryOptimizationExemption();
}

export async function requestNotifications(): Promise<{ granted: boolean }> {
  if (!isNativeAndroid()) {
    return { granted: false };
  }
  return NativeStreamEngine.requestNotificationPermission();
}

export async function subscribeNativeEvents(handlers: {
  onStatus?: (metrics: LiveStreamMetrics) => void;
  onRecovery?: (event: Omit<RecoveryEvent, 'id'>) => void;
  onError?: (error: { message: string; recoverable: boolean }) => void;
}): Promise<() => void> {
  if (!isNativeAndroid()) {
    return () => {};
  }
  const handles: PluginListenerHandle[] = [];
  if (handlers.onStatus) {
    handles.push(await NativeStreamEngine.addListener('statusChange', handlers.onStatus));
  }
  if (handlers.onRecovery) {
    handles.push(await NativeStreamEngine.addListener('recoveryEvent', handlers.onRecovery));
  }
  if (handlers.onError) {
    handles.push(await NativeStreamEngine.addListener('streamError', handlers.onError));
  }
  return () => {
    for (const handle of handles) {
      void handle.remove();
    }
  };
}
