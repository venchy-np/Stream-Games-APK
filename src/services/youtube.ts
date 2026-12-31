import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as fbSignOut,
  User,
} from 'firebase/auth';
import firebaseConfigJson from '../../firebase-applet-config.json';
import { ALL_REDEEM_KINDS, REDEEM_META, parseLiveChatCommand } from '../game/redeems';
import { RedeemKind } from '../game/types';
import {
  ActiveBroadcastInfo,
  BroadcastPrivacy,
  YouTubeChannelInfo,
} from '../games/types';
import {
  authorizeYouTubeNative,
  authorizeYouTubeViaBrowser,
  isNativeAndroid,
} from './streamBridge';

// Load provisioned Firebase configuration from firebase-applet-config.json
const firebaseConfig: Record<string, string> = {
  projectId: firebaseConfigJson.projectId,
  appId: firebaseConfigJson.appId,
  apiKey: firebaseConfigJson.apiKey,
  authDomain: firebaseConfigJson.authDomain,
  storageBucket: firebaseConfigJson.storageBucket,
  messagingSenderId: firebaseConfigJson.messagingSenderId,
  ...(firebaseConfigJson.oAuthClientId ? { oAuthClientId: firebaseConfigJson.oAuthClientId } : {}),
};

export const YOUTUBE_LIVE_SCOPE = 'https://www.googleapis.com/auth/youtube';

const ALL_COMMANDS_LABEL = ALL_REDEEM_KINDS.map((k) => REDEEM_META[k].command).join(', ');

// Keep OAuth access tokens strictly in memory (never in localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let isSigningIn = false;

export function getFirebaseConfig() {
  return firebaseConfig;
}

/**
 * Extracts a YouTube Video ID from either a raw ID or a full watch/live/youtu.be/shorts URL.
 */
export function extractVideoId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : trimmed;
    }
    const vParam = url.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
    const parts = url.pathname.split('/').filter(Boolean);
    const liveIdx = parts.findIndex((p) => p === 'live' || p === 'shorts' || p === 'embed');
    if (liveIdx >= 0 && parts[liveIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[liveIdx + 1])) {
      return parts[liveIdx + 1];
    }
  } catch {
    // Not a URL — return raw input
  }
  return trimmed;
}

/**
 * Extracts a YouTube Channel ID (UC...) or @handle from raw input or a YouTube URL.
 */
export function extractChannelId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) return trimmed;
  if (/^@[a-zA-Z0-9._-]+$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split('/').filter(Boolean);
    const idx = parts.findIndex((p) => p === 'channel');
    if (idx >= 0 && parts[idx + 1]) return parts[idx + 1];
    const handlePart = parts.find((p) => p.startsWith('@'));
    if (handlePart) return handlePart;
  } catch {
    // Not a URL — return raw input
  }
  return trimmed;
}

export function initFirebaseAuth() {
  if (typeof window === 'undefined') return null;
  try {
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    return getAuth(app);
  } catch (err) {
    console.warn('Firebase initialization notice:', err);
    return null;
  }
}

export function subscribeAuthState(
  onSignedIn: (user: User, token: string | null) => void,
  onSignedOut: () => void,
): () => void {
  const auth = initFirebaseAuth();
  if (!auth) {
    onSignedOut();
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (!isSigningIn) {
        onSignedIn(user, inMemoryAccessToken);
      }
    } else {
      inMemoryAccessToken = null;
      onSignedOut();
    }
  });
}

export interface AuthUserSummary {
  displayName?: string | null;
  email?: string | null;
}

export interface GoogleAuthResult {
  ok: boolean;
  user: AuthUserSummary | null;
  accessToken: string | null;
  error?: string;
  errorCode?: string;
}

export function formatGoogleAuthError(err: unknown): { code: string; message: string } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string'
        ? err.message
        : String(err || '');
  const lower = `${code} ${raw}`.toLowerCase();

  if (lower.includes('access_denied') || lower.includes('access-denied') || lower.includes('verification')) {
    return {
      code: 'access_denied',
      message: `Google blocked this account (403: access_denied). Project "${firebaseConfig.projectId}" is unverified in Testing mode. If it is a Starter tier project without OAuth Audience access, upgrade it in Google Cloud Console or use your own Google Cloud/Firebase project with YouTube Data API v3 enabled and your Gmail added under Test users.`,
    };
  }
  if (lower.includes('popup-blocked')) {
    return {
      code: 'popup_blocked',
      message: 'Sign-in pop-up was blocked by the browser. Allow pop-ups for this site and click Connect YouTube again.',
    };
  }
  if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
    return {
      code: 'popup_closed',
      message: 'Google sign-in window was closed before completing authorization.',
    };
  }
  if (lower.includes('unauthorized-domain')) {
    return {
      code: 'unauthorized_domain',
      message: `This domain is not authorized for Google sign-in in Firebase project "${firebaseConfig.projectId}". Add this domain under Firebase Auth → Settings → Authorized domains.`,
    };
  }
  if (lower.includes('operation-not-allowed')) {
    return {
      code: 'provider_disabled',
      message: `Google Sign-In is not enabled in Firebase project "${firebaseConfig.projectId}". Enable the Google provider in Firebase Authentication.`,
    };
  }
  if (lower.includes('unregistered_on_api_console') || lower.includes('unregistered_app')) {
    return {
      code: 'unregistered_app',
      message:
        'Google Play Services rejected this app registration (UNREGISTERED_ON_API_CONSOLE). Use Sign in via Browser (PKCE) to connect your YouTube account directly.',
    };
  }
  if (lower.includes('developer_error')) {
    return {
      code: 'developer_error',
      message: `Android signing fingerprint (SHA-1) is not registered for com.venchy.ytlivestudio in Firebase project "${firebaseConfig.projectId}". Add the SHA-1 from GitHub Actions build summary to Firebase Console → Project Settings → Your apps.`,
    };
  }
  return {
    code: code || 'unknown',
    message: raw || 'Google sign-in canceled or failed.',
  };
}

async function fetchGoogleUserInfo(accessToken: string): Promise<AuthUserSummary> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return {};
    const data = await res.json();
    return {
      displayName: typeof data?.name === 'string' ? data.name : null,
      email: typeof data?.email === 'string' ? data.email : null,
    };
  } catch {
    return {};
  }
}

export async function signInWithGoogle(): Promise<GoogleAuthResult> {
  // On Capacitor Android APK, WebView popups are blocked by Google (disallowed_useragent).
  // Use native Google Identity AuthorizationClient instead.
  if (isNativeAndroid()) {
    const nativeRes = await authorizeYouTubeNative();
    if (!nativeRes.ok || !nativeRes.accessToken) {
      return {
        ok: false,
        user: null,
        accessToken: null,
        error: nativeRes.error || 'Google authorization failed on Android.',
        errorCode: nativeRes.errorCode || 'android_auth_error',
      };
    }
    inMemoryAccessToken = nativeRes.accessToken;
    const profile = await fetchGoogleUserInfo(nativeRes.accessToken);
    return {
      ok: true,
      user: {
        displayName: profile.displayName || 'YouTube Account',
        email: profile.email || null,
      },
      accessToken: nativeRes.accessToken,
    };
  }

  const auth = initFirebaseAuth();
  if (!auth) {
    return {
      ok: false,
      user: null,
      accessToken: null,
      error: 'Google authentication is not available.',
      errorCode: 'unavailable',
    };
  }

  const provider = new GoogleAuthProvider();
  provider.addScope(YOUTUBE_LIVE_SCOPE);
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;
    inMemoryAccessToken = accessToken;

    if (!accessToken) {
      return {
        ok: false,
        user: result.user,
        accessToken: null,
        errorCode: 'missing_token',
        error: 'Signed in, but YouTube permission token was not returned. Please try again and allow YouTube access.',
      };
    }

    return {
      ok: true,
      user: result.user,
      accessToken,
    };
  } catch (err: unknown) {
    const formatted = formatGoogleAuthError(err);
    return {
      ok: false,
      user: null,
      accessToken: null,
      error: formatted.message,
      errorCode: formatted.code,
    };
  } finally {
    isSigningIn = false;
  }
}

export async function signInWithGoogleBrowser(): Promise<GoogleAuthResult> {
  if (!isNativeAndroid()) {
    return signInWithGoogle();
  }
  const browserRes = await authorizeYouTubeViaBrowser();
  if (!browserRes.ok || !browserRes.accessToken) {
    return {
      ok: false,
      user: null,
      accessToken: null,
      error: browserRes.error || 'Browser Google authorization failed.',
      errorCode: browserRes.errorCode || 'browser_auth_error',
    };
  }
  inMemoryAccessToken = browserRes.accessToken;
  const profile = await fetchGoogleUserInfo(browserRes.accessToken);
  return {
    ok: true,
    user: {
      displayName: profile.displayName || 'YouTube Account',
      email: profile.email || null,
    },
    accessToken: browserRes.accessToken,
  };
}

export async function signOutGoogle(): Promise<void> {
  inMemoryAccessToken = null;
  const auth = initFirebaseAuth();
  if (auth) {
    await fbSignOut(auth);
  }
}

export function getCachedAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

/**
 * Fetches the authenticated user's primary YouTube channel metadata.
 */
export async function fetchMyYouTubeChannel(accessToken: string): Promise<YouTubeChannelInfo | null> {
  const url = new URL('https://www.googleapis.com/youtube/v3/channels');
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('mine', 'true');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message || `Failed to load YouTube channel (${res.status}).`);
  }
  const data = await res.json();
  const item = data?.items?.[0];
  if (!item) return null;
  return {
    id: String(item.id || ''),
    title: String(item.snippet?.title || 'YouTube Channel'),
    handle: typeof item.snippet?.customUrl === 'string' ? item.snippet.customUrl : undefined,
    thumbnailUrl: item.snippet?.thumbnails?.default?.url,
  };
}

export function buildRtmpPublishUrl(ingestionAddress: string, streamName: string): string {
  const cleanAddr = ingestionAddress.trim().replace(/\/+$/, '');
  const cleanKey = streamName.trim().replace(/^\/+/, '');
  return `${cleanAddr}/${cleanKey}`;
}

export function mapResolutionToYouTube(height: number): '1080p' | '720p' {
  return height >= 1600 || height === 1080 ? '1080p' : '720p';
}

export interface CreateBroadcastParams {
  title: string;
  description: string;
  privacyStatus: BroadcastPrivacy;
  resolutionHeight: number;
  fps: number;
}

/**
 * Automatically creates a YouTube Live broadcast, creates an RTMP/RTMPS live stream,
 * binds them together, and returns the live ingestion endpoint and auto-detected chat ID.
 * Requires no manual API key, stream key, RTMP URL, or chat ID.
 */
export async function createAndBindLiveBroadcast(
  accessToken: string,
  params: CreateBroadcastParams,
): Promise<ActiveBroadcastInfo> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  // 1. Create the broadcast
  const scheduledStartTime = new Date(Date.now() + 5000).toISOString();
  const broadcastRes = await fetch(
    'https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        snippet: {
          title: params.title.trim().slice(0, 100) || 'Stream Live Games',
          description: params.description.trim().slice(0, 4000),
          scheduledStartTime,
        },
        status: {
          privacyStatus: params.privacyStatus,
          selfDeclaredMadeForKids: false,
        },
        contentDetails: {
          enableAutoStart: true,
          enableAutoStop: false,
          enableDvr: true,
          recordFromStart: true,
          latencyPreference: 'low',
        },
      }),
    },
  );

  if (!broadcastRes.ok) {
    const err = await broadcastRes.json().catch(() => ({}));
    throw new Error(
      err?.error?.message ||
        `Could not create YouTube broadcast (${broadcastRes.status}). Make sure live streaming is enabled on your channel.`,
    );
  }
  const broadcast = await broadcastRes.json();
  const broadcastId = String(broadcast.id || '');
  const liveChatId =
    typeof broadcast?.snippet?.liveChatId === 'string' ? broadcast.snippet.liveChatId : null;

  // 2. Create the RTMP/RTMPS ingestion stream automatically
  const ytResolution = mapResolutionToYouTube(params.resolutionHeight);
  const frameRate = params.fps >= 50 ? '60fps' : '30fps';
  const streamRes = await fetch(
    'https://www.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn,contentDetails',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        snippet: {
          title: `${params.title.trim().slice(0, 60) || 'Stream'} Feed`,
        },
        cdn: {
          frameRate,
          ingestionType: 'rtmp',
          resolution: ytResolution,
        },
        contentDetails: {
          isReusable: false,
        },
      }),
    },
  );

  if (!streamRes.ok) {
    const err = await streamRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Could not create YouTube stream key (${streamRes.status}).`);
  }
  const stream = await streamRes.json();
  const streamId = String(stream.id || '');
  const ingestionInfo = stream?.cdn?.ingestionInfo ?? {};
  const ingestionAddress = String(ingestionInfo.ingestionAddress || '');
  const backupAddress = String(ingestionInfo.rtmpsIngestionAddress || '');
  const streamName = String(ingestionInfo.streamName || '');

  if (!ingestionAddress || !streamName) {
    throw new Error('YouTube did not return an RTMP ingestion address for this account.');
  }

  // 3. Bind stream to broadcast
  const bindUrl = new URL('https://www.googleapis.com/youtube/v3/liveBroadcasts/bind');
  bindUrl.searchParams.set('id', broadcastId);
  bindUrl.searchParams.set('part', 'id,contentDetails');
  bindUrl.searchParams.set('streamId', streamId);

  const bindRes = await fetch(bindUrl.toString(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!bindRes.ok) {
    const err = await bindRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Could not bind YouTube stream (${bindRes.status}).`);
  }

  return {
    broadcastId,
    streamId,
    title: params.title.trim() || 'Stream Live Games',
    privacyStatus: params.privacyStatus,
    watchUrl: `https://www.youtube.com/watch?v=${broadcastId}`,
    liveChatId,
    rtmpUrl: buildRtmpPublishUrl(ingestionAddress, streamName),
    rtmpsUrl: backupAddress
      ? buildRtmpPublishUrl(backupAddress, streamName)
      : buildRtmpPublishUrl(ingestionAddress, streamName),
    ingestionState: 'pending',
  };
}

export async function transitionBroadcast(
  accessToken: string,
  broadcastId: string,
  status: 'testing' | 'live' | 'complete',
): Promise<void> {
  const url = new URL('https://www.googleapis.com/youtube/v3/liveBroadcasts/transition');
  url.searchParams.set('broadcastStatus', status);
  url.searchParams.set('id', broadcastId);
  url.searchParams.set('part', 'id,status');

  const res = await fetch(url.toString(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Could not transition broadcast to ${status} (${res.status}).`);
  }
}

export function mapYouTubeStreamStatus(streamStatus: unknown): 'pending' | 'active' | 'inactive' {
  const normalized = typeof streamStatus === 'string' ? streamStatus.toLowerCase() : '';
  if (normalized === 'active') return 'active';
  if (normalized === 'inactive' || normalized === 'error') return 'inactive';
  return 'pending';
}

export async function getStreamIngestionStatus(
  accessToken: string,
  streamId: string,
): Promise<{ state: 'pending' | 'active' | 'inactive'; rawStatus: string }> {
  if (!streamId.trim()) {
    return { state: 'pending', rawStatus: 'unknown' };
  }
  const url = new URL('https://www.googleapis.com/youtube/v3/liveStreams');
  url.searchParams.set('part', 'status');
  url.searchParams.set('id', streamId.trim());
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    return { state: 'pending', rawStatus: `http_${res.status}` };
  }
  const data = await res.json().catch(() => ({}));
  const rawStatus = String(data?.items?.[0]?.status?.streamStatus || 'ready');
  return {
    state: mapYouTubeStreamStatus(rawStatus),
    rawStatus,
  };
}

export interface YouTubeBroadcastSummary {
  broadcastId: string;
  title: string;
  privacyStatus: BroadcastPrivacy;
  lifeCycleStatus: string;
  liveChatId: string | null;
  watchUrl: string;
  boundStreamId: string | null;
}

const BROADCAST_PRIORITY: Record<string, number> = {
  live: 0,
  liveStarting: 1,
  testing: 2,
  testStarting: 3,
  ready: 4,
  created: 5,
};

export function pickBestBroadcast(
  broadcasts: YouTubeBroadcastSummary[],
): YouTubeBroadcastSummary | null {
  const active = broadcasts.filter((b) => b.lifeCycleStatus in BROADCAST_PRIORITY);
  if (active.length === 0) return null;
  return [...active].sort(
    (a, b) =>
      (BROADCAST_PRIORITY[a.lifeCycleStatus] ?? 99) -
      (BROADCAST_PRIORITY[b.lifeCycleStatus] ?? 99),
  )[0];
}

/**
 * Lists the signed-in user's YouTube Live broadcasts (active, testing, ready, created)
 * so the user can attach live chat reading or manage an existing stream without manual IDs.
 */
export async function listMyBroadcasts(
  accessToken: string,
): Promise<YouTubeBroadcastSummary[]> {
  const url = new URL('https://www.googleapis.com/youtube/v3/liveBroadcasts');
  url.searchParams.set('part', 'snippet,status,contentDetails');
  url.searchParams.set('mine', 'true');
  url.searchParams.set('broadcastType', 'all');
  url.searchParams.set('maxResults', '15');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err?.error?.message || `Could not load YouTube broadcasts (${res.status}).`,
    );
  }
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .map((item: any): YouTubeBroadcastSummary => {
      const id = String(item?.id || '');
      const rawPrivacy = String(item?.status?.privacyStatus || 'unlisted');
      const privacyStatus: BroadcastPrivacy =
        rawPrivacy === 'public' || rawPrivacy === 'private' ? rawPrivacy : 'unlisted';
      return {
        broadcastId: id,
        title: String(item?.snippet?.title || 'Untitled Broadcast'),
        privacyStatus,
        lifeCycleStatus: String(item?.status?.lifeCycleStatus || 'created'),
        liveChatId:
          typeof item?.snippet?.liveChatId === 'string' && item.snippet.liveChatId.trim()
            ? item.snippet.liveChatId.trim()
            : null,
        watchUrl: `https://www.youtube.com/watch?v=${id}`,
        boundStreamId:
          typeof item?.contentDetails?.boundStreamId === 'string'
            ? item.contentDetails.boundStreamId
            : null,
      };
    })
    .filter((b: YouTubeBroadcastSummary) => Boolean(b.broadcastId));
}

export interface YouTubeChatPollerOptions {
  apiKey?: string;
  channelId?: string;
  videoId?: string;
  liveChatId?: string;
  accessToken?: string;
  onCommand: (command: RedeemKind, username: string, message: string, avatarUrl?: string) => void;
  onMessage?: (
    username: string,
    message: string,
    avatarUrl: string | undefined,
    command: RedeemKind | null,
  ) => void;
  onStatusChange?: (status: {
    state: 'idle' | 'resolving' | 'polling' | 'error';
    message: string;
    activeChatId?: string;
  }) => void;
}

export class YouTubeChatPoller {
  private options: YouTubeChatPollerOptions;
  private isRunning = false;
  private pollTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private activeChatId: string | null = null;
  private nextPageToken: string | null = null;
  private processedMessageIds = new Set<string>();
  private startTimeMs = Date.now();
  private startupPollRetries = 0;
  private hasSuccessfulPoll = false;

  constructor(options: YouTubeChatPollerOptions) {
    this.options = { ...options };
  }

  public updateConfig(newOptions: Partial<YouTubeChatPollerOptions>) {
    this.options = { ...this.options, ...newOptions };
  }

  public getStatus() {
    return {
      isRunning: this.isRunning,
      activeChatId: this.activeChatId,
    };
  }

  public async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    this.startTimeMs = Date.now() - 15000;
    this.startupPollRetries = 0;
    this.hasSuccessfulPoll = false;

    this.options.onStatusChange?.({
      state: 'resolving',
      message: 'Detecting YouTube live chat...',
    });

    try {
      const maxResolveAttempts = 8;
      for (let attempt = 1; attempt <= maxResolveAttempts; attempt++) {
        if (!this.isRunning) return;
        try {
          this.activeChatId = await this.resolveLiveChatId();
          if (this.activeChatId) break;
        } catch (err: unknown) {
          const status = (err as { status?: number })?.status;
          const msg = err instanceof Error ? err.message : '';
          const transient =
            attempt < maxResolveAttempts &&
            (status === 404 ||
              msg.includes('does not have an active live chat yet') ||
              msg.includes('No active or upcoming YouTube broadcast'));
          if (!transient) throw err;
        }
        if (attempt < maxResolveAttempts && this.isRunning) {
          this.options.onStatusChange?.({
            state: 'resolving',
            message: `Waiting for YouTube live chat to activate (${attempt}/${maxResolveAttempts})...`,
          });
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      }

      if (!this.isRunning) return;

      if (!this.activeChatId) {
        throw new Error(
          'Could not find active live chat. Ensure the broadcast is Public or Unlisted and has live chat enabled.',
        );
      }

      this.options.onStatusChange?.({
        state: 'polling',
        message: `Connected. Listening for ${ALL_COMMANDS_LABEL}`,
        activeChatId: this.activeChatId,
      });

      this.scheduleNextPoll(150);
    } catch (err: unknown) {
      if (!this.isRunning) return;
      this.isRunning = false;
      const msg = err instanceof Error ? err.message : 'Failed to connect to YouTube Live Chat.';
      this.options.onStatusChange?.({
        state: 'error',
        message: msg,
      });
    }
  }

  public stop(): void {
    this.isRunning = false;
    if (this.pollTimeoutId) {
      clearTimeout(this.pollTimeoutId);
      this.pollTimeoutId = null;
    }
    this.activeChatId = null;
    this.nextPageToken = null;
    this.startupPollRetries = 0;
    this.hasSuccessfulPoll = false;
    this.options.onStatusChange?.({
      state: 'idle',
      message: 'Live chat stopped.',
    });
  }

  public simulateMessage(message: string, username = 'Viewer'): boolean {
    const kind = parseLiveChatCommand(message);
    this.options.onMessage?.(username, message, undefined, kind);
    if (!kind) return false;
    this.options.onCommand(kind, username, message);
    return true;
  }

  private async fetchYouTubeJson(url: URL): Promise<any> {
    const { apiKey, accessToken } = this.options;
    const trimmedKey = apiKey?.trim();
    const attempt = async (useBearer: boolean) => {
      const reqUrl = new URL(url.toString());
      const headers: Record<string, string> = {};
      if (useBearer && accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
      } else if (trimmedKey) {
        reqUrl.searchParams.set('key', trimmedKey);
      }
      return fetch(reqUrl.toString(), { headers });
    };

    let res = await attempt(Boolean(accessToken));
    if (res.status === 401 && accessToken && trimmedKey) {
      res = await attempt(false);
    }

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const msg = errJson?.error?.message || `YouTube API error (${res.status}).`;
      const error = new Error(msg) as Error & { status?: number };
      error.status = res.status;
      throw error;
    }
    return res.json();
  }

  private async resolveLiveChatId(): Promise<string | null> {
    const { liveChatId, videoId, channelId, apiKey, accessToken } = this.options;

    if (liveChatId && liveChatId.trim()) {
      return liveChatId.trim();
    }

    if (!apiKey?.trim() && !accessToken) {
      throw new Error('Connect your YouTube account first.');
    }

    if (videoId && videoId.trim()) {
      const vId = extractVideoId(videoId);
      const url = new URL('https://www.googleapis.com/youtube/v3/videos');
      url.searchParams.set('part', 'liveStreamingDetails');
      url.searchParams.set('id', vId);

      const data = await this.fetchYouTubeJson(url);
      const chat = data.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
      if (chat) return chat;
      throw new Error(`Broadcast "${vId}" does not have an active live chat yet.`);
    }

    if (channelId && channelId.trim()) {
      let cId = extractChannelId(channelId);
      if (cId.startsWith('@')) {
        const handleUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        handleUrl.searchParams.set('part', 'id');
        handleUrl.searchParams.set('forHandle', cId.replace(/^@/, ''));
        const handleData = await this.fetchYouTubeJson(handleUrl);
        const resolvedId = handleData.items?.[0]?.id;
        if (!resolvedId) {
          throw new Error(`Could not find YouTube channel for handle "${cId}".`);
        }
        cId = resolvedId;
      }

      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('channelId', cId);
      searchUrl.searchParams.set('eventType', 'live');
      searchUrl.searchParams.set('type', 'video');

      const searchData = await this.fetchYouTubeJson(searchUrl);
      const activeVideoId = searchData.items?.[0]?.id?.videoId;
      if (!activeVideoId) {
        throw new Error(`No active broadcast found for channel "${cId}".`);
      }

      return this.fetchChatIdForVideo(activeVideoId);
    }

    if (accessToken) {
      const broadcasts = await listMyBroadcasts(accessToken);
      const best = pickBestBroadcast(broadcasts.filter((b) => Boolean(b.liveChatId)));
      if (best?.liveChatId) {
        return best.liveChatId;
      }
      throw new Error('No active or upcoming YouTube broadcast with live chat found on this account.');
    }

    throw new Error('Connect your YouTube account to detect live chat automatically.');
  }

  private async fetchChatIdForVideo(videoId: string): Promise<string | null> {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'liveStreamingDetails');
    url.searchParams.set('id', videoId);
    const data = await this.fetchYouTubeJson(url);
    return data.items?.[0]?.liveStreamingDetails?.activeLiveChatId || null;
  }

  private scheduleNextPoll(delayMs: number): void {
    if (!this.isRunning) return;
    this.pollTimeoutId = setTimeout(() => {
      void this.pollMessages();
    }, delayMs);
  }

  private async pollMessages(): Promise<void> {
    if (!this.isRunning || !this.activeChatId) return;

    const url = new URL('https://www.googleapis.com/youtube/v3/liveChat/messages');
    url.searchParams.set('liveChatId', this.activeChatId);
    url.searchParams.set('part', 'snippet,authorDetails');
    if (this.nextPageToken) {
      url.searchParams.set('pageToken', this.nextPageToken);
    }

    try {
      const data = await this.fetchYouTubeJson(url);
      this.nextPageToken = data.nextPageToken || this.nextPageToken;
      const pollingInterval = Math.max(2500, Number(data.pollingIntervalMillis) || 3500);

      const items = Array.isArray(data.items) ? data.items : [];
      for (const item of items) {
        const id = item.id;
        if (!id || this.processedMessageIds.has(id)) continue;
        this.processedMessageIds.add(id);

        if (this.processedMessageIds.size > 1000) {
          const first = this.processedMessageIds.values().next().value;
          if (first) this.processedMessageIds.delete(first);
        }

        const publishedAt = item.snippet?.publishedAt
          ? new Date(item.snippet.publishedAt).getTime()
          : Date.now();
        if (publishedAt < this.startTimeMs) continue;

        const text =
          item.snippet?.displayMessage ||
          item.snippet?.textMessageDetails?.messageText ||
          '';
        const author =
          item.authorDetails?.displayName ||
          item.authorDetails?.channelId ||
          'viewer';
        const avatarUrl =
          typeof item.authorDetails?.profileImageUrl === 'string'
            ? item.authorDetails.profileImageUrl
            : undefined;

        const kind = parseLiveChatCommand(text);
        if (text.trim()) {
          this.options.onMessage?.(author, text, avatarUrl, kind);
        }
        if (kind) {
          this.options.onCommand(kind, author, text, avatarUrl);
        }
      }

      this.hasSuccessfulPoll = true;
      this.startupPollRetries = 0;
      this.scheduleNextPoll(pollingInterval);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if ((status === 403 || status === 404) && !this.hasSuccessfulPoll && this.startupPollRetries < 6) {
        this.startupPollRetries += 1;
        this.options.onStatusChange?.({
          state: 'resolving',
          message: `Waiting for YouTube chat room (${this.startupPollRetries}/6)...`,
          activeChatId: this.activeChatId || undefined,
        });
        this.scheduleNextPoll(3000);
        return;
      }
      if (status === 401 || status === 403 || status === 404) {
        this.isRunning = false;
        const message = err instanceof Error ? err.message : 'Live chat stopped.';
        this.options.onStatusChange?.({
          state: 'error',
          message:
            status === 404
              ? 'Live chat ended or became unavailable.'
              : `${message} Reconnect YouTube to resume.`,
          activeChatId: this.activeChatId,
        });
        return;
      }
      this.scheduleNextPoll(4500);
    }
  }
}
