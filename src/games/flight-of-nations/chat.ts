import { COUNTRIES } from './countries';
import { buildYouTubeChatUrl, isQuotaExceededError } from './rules';
import type { ChatMessage, QuotaNotice, TopNationEntry } from './types';

export interface ChatFeedCallbacks {
  onMessages: (messages: ChatMessage[]) => void;
  onQuotaNotice: (notice: QuotaNotice | null) => void;
}

export interface ChatFeedController {
  start: () => void;
  stop: () => void;
  retry: () => void;
  updateTop5: (top5: TopNationEntry[]) => void;
}

const FILLER_MESSAGES = [
  'lol',
  'go go go!',
  'who wins?',
  'no way',
  'it is so close',
  'incredible flight!',
  'gg',
  'nice plane',
  'boom!',
  'what a race',
  'zoom zoom',
  'lets go!!',
  'in the lead!',
  'rip',
];

function scrambleCase(text: string): string {
  const mode = Math.random();
  if (mode < 0.3) return text.toUpperCase();
  if (mode < 0.6) return text.toLowerCase();
  return text
    .split('')
    .map((ch) => (Math.random() < 0.5 ? ch.toUpperCase() : ch.toLowerCase()))
    .join('');
}

function maybeDotted(text: string): string {
  const r = Math.random();
  if (r < 0.14 && !text.includes(' ')) {
    return text.split('').join('.');
  }
  if (r < 0.24) {
    return `${text}!!!`;
  }
  if (r < 0.32) {
    return `go ${text} go`;
  }
  return text;
}

export class MockChatFeed implements ChatFeedController {
  private timerId: number | null = null;
  private msgSeq = 1;
  private top5Codes: string[] = [];
  private running = false;
  private callbacks: ChatFeedCallbacks;

  constructor(callbacks: ChatFeedCallbacks) {
    this.callbacks = callbacks;
  }

  updateTop5(top5: TopNationEntry[]): void {
    this.top5Codes = top5.map((t) => t.code);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.callbacks.onQuotaNotice(null);
    this.scheduleNext(180);
  }

  retry(): void {
    this.start();
  }

  stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    this.timerId = window.setTimeout(() => {
      if (!this.running) return;
      this.emitBurst();
      this.scheduleNext(260 + Math.random() * 520);
    }, delayMs);
  }

  private pickWeightedCountryText(): string {
    // 38% chance to favor a current Top 5 country if any exist
    if (this.top5Codes.length > 0 && Math.random() < 0.38) {
      const code = this.top5Codes[Math.floor(Math.random() * this.top5Codes.length)];
      const found = COUNTRIES.find((c) => c.code === code);
      if (found) {
        const pool = [found.name, ...found.aliases];
        return maybeDotted(scrambleCase(pool[Math.floor(Math.random() * pool.length)]));
      }
    }
    const country = COUNTRIES[Math.floor(Math.random() * COUNTRIES.length)];
    const pool = [country.name, ...country.aliases];
    return maybeDotted(scrambleCase(pool[Math.floor(Math.random() * pool.length)]));
  }

  private emitBurst(): void {
    const now = Date.now();
    const messages: ChatMessage[] = [];
    const viewerNum = 1 + Math.floor(Math.random() * 140);
    const authorId = `mock_viewer_${viewerNum}`;
    const authorName = `Viewer${viewerNum}`;

    const roll = Math.random();
    if (roll < 0.30) {
      // Filler chat message
      messages.push({
        id: `mock_${this.msgSeq++}`,
        authorId,
        authorName,
        text: FILLER_MESSAGES[Math.floor(Math.random() * FILLER_MESSAGES.length)],
        timestampMs: now,
      });
    } else if (roll < 0.48) {
      // Spam burst from the same viewer (tests 1-vote-per-viewer rule)
      const firstText = this.pickWeightedCountryText();
      messages.push({
        id: `mock_${this.msgSeq++}`,
        authorId,
        authorName,
        text: `${firstText} ${firstText}`,
        timestampMs: now,
      });
      const spamCount = 1 + Math.floor(Math.random() * 2);
      for (let i = 0; i < spamCount; i++) {
        messages.push({
          id: `mock_${this.msgSeq++}`,
          authorId,
          authorName,
          text: Math.random() < 0.5 ? firstText : this.pickWeightedCountryText(),
          timestampMs: now + (i + 1) * 40,
        });
      }
    } else {
      // Single country vote message
      messages.push({
        id: `mock_${this.msgSeq++}`,
        authorId,
        authorName,
        text: this.pickWeightedCountryText(),
        timestampMs: now,
      });
    }

    this.callbacks.onMessages(messages);
  }
}

interface YouTubeApiResponse {
  nextPageToken?: string;
  pollingIntervalMillis?: number;
  items?: Array<{
    id?: string;
    snippet?: {
      displayMessage?: string;
      publishedAt?: string;
      textMessageDetails?: { messageText?: string };
    };
    authorDetails?: {
      channelId?: string;
      displayName?: string;
    };
  }>;
  error?: {
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

export class YouTubeChatFeed implements ChatFeedController {
  private apiKeys: string[];
  private activeKeyIndex = 0;
  private exhaustedKeys = new Set<number>();
  private liveChatId: string;
  private callbacks: ChatFeedCallbacks;
  private timerId: number | null = null;
  private abortController: AbortController | null = null;
  private nextPageToken: string | undefined;
  private running = false;
  private paused = false;

  constructor(apiKeys: string | string[], liveChatId: string, callbacks: ChatFeedCallbacks) {
    const rawList = Array.isArray(apiKeys) ? apiKeys : apiKeys.split(/[\r\n,;]+/);
    const seen = new Set<string>();
    this.apiKeys = [];
    for (const item of rawList) {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        this.apiKeys.push(trimmed);
      }
    }
    this.liveChatId = liveChatId;
    this.callbacks = callbacks;
  }

  getActiveKeyInfo(): { index: number; total: number } {
    return { index: this.activeKeyIndex, total: this.apiKeys.length };
  }

  updateTop5(_top5: TopNationEntry[]): void {
    // Live YouTube feed is driven strictly by real chat.
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.callbacks.onQuotaNotice(null);
    this.poll();
  }

  retry(): void {
    this.stop();
    this.exhaustedKeys.clear();
    this.activeKeyIndex = 0;
    this.running = true;
    this.paused = false;
    this.callbacks.onQuotaNotice(null);
    this.poll();
  }

  stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  private scheduleNext(intervalMs: number): void {
    if (!this.running || this.paused) return;
    const safeMs = Math.max(1500, Math.min(intervalMs, 60_000));
    this.timerId = window.setTimeout(() => this.poll(), safeMs);
  }

  private tryFailoverKey(): boolean {
    if (this.apiKeys.length <= 1) return false;
    this.exhaustedKeys.add(this.activeKeyIndex);
    for (let step = 1; step < this.apiKeys.length; step++) {
      const nextIdx = (this.activeKeyIndex + step) % this.apiKeys.length;
      if (!this.exhaustedKeys.has(nextIdx)) {
        this.activeKeyIndex = nextIdx;
        return true;
      }
    }
    return false;
  }

  private async poll(): Promise<void> {
    if (!this.running || this.paused) return;
    const currentKey = this.apiKeys[this.activeKeyIndex];
    if (!currentKey) {
      this.paused = true;
      this.callbacks.onQuotaNotice({
        reason: 'error',
        message: 'Chat paused: No YouTube API key entered',
      });
      return;
    }

    const url = buildYouTubeChatUrl(this.liveChatId, currentKey, this.nextPageToken);
    this.abortController = new AbortController();

    try {
      const response = await fetch(url, { signal: this.abortController.signal });
      const data = (await response.json().catch(() => null)) as YouTubeApiResponse | null;

      if (!this.running) return;

      if (!response.ok) {
        const isQuotaOrKeyFailure =
          isQuotaExceededError(response.status, data) ||
          response.status === 403 ||
          response.status === 400;

        if (isQuotaOrKeyFailure && this.tryFailoverKey()) {
          // Immediately retry with the next available API key in rotation
          this.timerId = window.setTimeout(() => this.poll(), 250);
          return;
        }

        if (isQuotaExceededError(response.status, data)) {
          this.paused = true;
          this.callbacks.onQuotaNotice({
            reason: 'quota',
            message:
              this.apiKeys.length > 1
                ? `Chat paused: All ${this.apiKeys.length} YouTube API keys hit quota`
                : 'Chat paused: YouTube quota reached',
          });
          return;
        }
        const detail = data?.error?.message?.slice(0, 90) || `HTTP ${response.status}`;
        this.paused = true;
        this.callbacks.onQuotaNotice({
          reason: 'error',
          message: `Chat paused: ${detail}`,
        });
        return;
      }

      if (data?.nextPageToken) {
        this.nextPageToken = data.nextPageToken;
      }

      const messages: ChatMessage[] = [];
      for (const item of data?.items ?? []) {
        const id = item.id;
        const authorId = item.authorDetails?.channelId;
        const text =
          item.snippet?.displayMessage ??
          item.snippet?.textMessageDetails?.messageText ??
          '';
        if (!id || !authorId || !text) continue;
        const publishedAt = item.snippet?.publishedAt
          ? Date.parse(item.snippet.publishedAt)
          : Date.now();
        messages.push({
          id,
          authorId,
          authorName: item.authorDetails?.displayName ?? 'Viewer',
          text,
          timestampMs: Number.isFinite(publishedAt) ? publishedAt : Date.now(),
        });
      }

      if (messages.length > 0) {
        this.callbacks.onMessages(messages);
      }

      const nextInterval = data?.pollingIntervalMillis ?? 4000;
      this.scheduleNext(nextInterval);
    } catch (err) {
      if (!this.running) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.paused = true;
      this.callbacks.onQuotaNotice({
        reason: 'error',
        message: 'Chat paused: Could not reach YouTube chat',
      });
    }
  }
}

export class BridgeChatFeed implements ChatFeedController {
  private callbacks: ChatFeedCallbacks;
  private running = false;

  constructor(callbacks: ChatFeedCallbacks) {
    this.callbacks = callbacks;
  }

  updateTop5(_top5: TopNationEntry[]): void {
    // Driven strictly by forwarded live YouTube chat messages.
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.callbacks.onQuotaNotice(null);
  }

  retry(): void {
    this.callbacks.onQuotaNotice(null);
  }

  stop(): void {
    this.running = false;
  }

  pushMessages(messages: ChatMessage[]): void {
    if (!this.running || messages.length === 0) return;
    this.callbacks.onMessages(messages);
  }
}

