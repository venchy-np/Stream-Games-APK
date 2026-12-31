export interface LiveStudioConfig {
  // YouTube Live Chat Target
  channelId: string;
  videoId: string;
  liveChatId: string;
  // YouTube Live Chat Reader API credentials (saved strictly locally)
  youtubeApiKey: string;
  oauthAccessToken: string;
  // Audio & Background Music
  gameVolume: number;
  audioEnabled: boolean;
  customBgmName: string;
  // In-Game Event Rules
  eventCooldownSeconds: number;
  tntEnabled: boolean;
  meteorEnabled: boolean;
  speedBoostEnabled: boolean;
  droneAttackEnabled: boolean;
  hoverBoardEnabled: boolean;
  jumpBoostEnabled: boolean;
  shieldEnabled: boolean;
  flyEnabled: boolean;
  // Clean Stream Display
  showCommandsOverlay: boolean;
}

export const DEFAULT_LIVE_STUDIO_CONFIG: LiveStudioConfig = {
  channelId: '',
  videoId: '',
  liveChatId: '',
  youtubeApiKey: '',
  oauthAccessToken: '',
  gameVolume: 80,
  audioEnabled: true,
  customBgmName: '',
  eventCooldownSeconds: 3,
  tntEnabled: true,
  meteorEnabled: true,
  speedBoostEnabled: true,
  droneAttackEnabled: true,
  hoverBoardEnabled: true,
  jumpBoostEnabled: true,
  shieldEnabled: true,
  flyEnabled: true,
  showCommandsOverlay: true,
};

export interface ChatLogEntry {
  id: string;
  timestamp: string;
  username: string;
  command: import('../game/types').RedeemKind | null;
  message: string;
}
