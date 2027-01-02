export type StreamStatus =
  | 'offline'
  | 'initializing'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'degraded'
  | 'stopping'
  | 'error';

export type QualityPreset = 'auto' | '1080p30' | '720p30';

export type BroadcastPrivacy = 'public' | 'unlisted' | 'private';

export type GameEngineType =
  | 'builtin-sky-obby'
  | 'builtin-flight-of-nations'
  | 'builtin-grain-sort'
  | 'builtin-falling-pickaxe'
  | 'web-url';

export interface GameStreamProfile {
  aspectRatio: '9:16';
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  minBitrateKbps: number;
  maxBitrateKbps: number;
  audioSampleRate: 44100 | 48000;
  audioBitrateKbps: 128 | 192;
  watermark: false;
}

export interface GameCommandDef {
  command: string;
  label: string;
  description: string;
}

export interface GameManifest {
  id: string;
  name: string;
  shortDescription: string;
  category: string;
  engineType: GameEngineType;
  /** Relative query/route or external HTTPS game entry point loaded inside the hidden virtual renderer */
  entryUrl: string;
  coverImage?: string;
  isBuiltIn: boolean;
  defaultBroadcastTitle: string;
  profile: GameStreamProfile;
  commands: GameCommandDef[];
  supportsSilentAudioBridge: boolean;
  supportsHeadlessOutput: boolean;
}

export interface NewGameInput {
  id: string;
  name: string;
  shortDescription: string;
  category: string;
  entryUrl: string;
  defaultBroadcastTitle?: string;
  fps?: number;
  bitrateKbps?: number;
  commandsText?: string;
}

export interface NativeCapabilities {
  platform: 'android' | 'web';
  isNative: boolean;
  androidSdk: number;
  supportsVirtualDisplay: boolean;
  supportsHardwareEncoder: boolean;
  supportsSilentAudioBridge: boolean;
  supportsBackgroundService: boolean;
  batteryOptimizationIgnored: boolean;
  notificationPermissionGranted: boolean;
  videoEncoders: string[];
  audioEncoders: string[];
  apkSha1?: string;
}

export interface LiveStreamMetrics {
  status: StreamStatus;
  activeGameId: string | null;
  uptimeSeconds: number;
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  networkState: 'connected' | 'congested' | 'offline' | 'unknown';
  droppedFrames: number;
  reconnectCount: number;
  gameCrashRecoveries: number;
  audioMutedLocally: boolean;
  virtualDisplayActive: boolean;
  screenOffActive: boolean;
  lastError: string | null;
}

export interface RecoveryEvent {
  id: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'error';
  source: 'network' | 'encoder' | 'game' | 'youtube' | 'service';
  message: string;
}

export interface ActiveBroadcastInfo {
  broadcastId: string;
  streamId: string;
  title: string;
  privacyStatus: BroadcastPrivacy;
  watchUrl: string;
  liveChatId: string | null;
  rtmpUrl: string;
  rtmpsUrl: string;
  ingestionState: 'pending' | 'active' | 'inactive';
}

export interface YouTubeChannelInfo {
  id: string;
  title: string;
  handle?: string;
  thumbnailUrl?: string;
  accountEmail?: string | null;
  addedAt?: number;
}

export interface AppSettings {
  qualityPreset: QualityPreset;
  privacyStatus: BroadcastPrivacy;
  keepGameHidden: boolean;
  muteLocalSpeakers: boolean;
  autoReconnect: boolean;
  autoRecoverGame: boolean;
  adaptiveBitrate: boolean;
  batteryNoticeDismissed: boolean;
  sleepTimerMinutes: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  qualityPreset: 'auto',
  privacyStatus: 'unlisted',
  keepGameHidden: true,
  muteLocalSpeakers: true,
  autoReconnect: true,
  autoRecoverGame: true,
  adaptiveBitrate: true,
  batteryNoticeDismissed: false,
  sleepTimerMinutes: 0,
};
