import { MostActiveUser } from './types';

interface UserEntry {
  key: string;
  username: string;
  count: number;
  avatarUrl?: string;
  firstSeenOrder: number;
}

/**
 * Strips leading '@' symbols and trims whitespace for display.
 */
export function normalizeDisplayUsername(raw: string): string {
  const cleaned = raw.trim().replace(/^@+/, '').trim();
  return cleaned || 'Viewer';
}

/**
 * Case-insensitive identity key so "@SkyRunner" and "skyrunner" merge cleanly.
 */
export function normalizeUsernameKey(raw: string): string {
  return normalizeDisplayUsername(raw).toLowerCase();
}

/**
 * Tracks how many live-chat commands each user has typed and reports
 * the user with the highest count as the "Most Active" viewer.
 */
export class ActiveUserTracker {
  private entries = new Map<string, UserEntry>();
  private orderCounter = 0;
  private cachedLeader: MostActiveUser | null = null;

  public recordCommand(rawUsername: string, avatarUrl?: string): MostActiveUser {
    const display = normalizeDisplayUsername(rawUsername);
    const key = display.toLowerCase();
    const cleanAvatar = avatarUrl && avatarUrl.trim().startsWith('http') ? avatarUrl.trim() : undefined;

    let entry = this.entries.get(key);
    if (!entry) {
      this.orderCounter += 1;
      entry = {
        key,
        username: display,
        count: 0,
        avatarUrl: cleanAvatar,
        firstSeenOrder: this.orderCounter,
      };
      this.entries.set(key, entry);
    } else {
      // Preserve latest non-empty casing and avatar URL if available
      if (display !== 'Viewer') {
        entry.username = display;
      }
      if (cleanAvatar) {
        entry.avatarUrl = cleanAvatar;
      }
    }

    entry.count += 1;

    // Recompute leader deterministically (ties keep the user who reached the count earlier)
    let best: UserEntry | null = null;
    for (const candidate of this.entries.values()) {
      if (!best) {
        best = candidate;
      } else if (candidate.count > best.count) {
        best = candidate;
      } else if (candidate.count === best.count && candidate.firstSeenOrder < best.firstSeenOrder) {
        best = candidate;
      }
    }

    this.cachedLeader = best
      ? {
          username: best.username,
          count: best.count,
          ...(best.avatarUrl ? { avatarUrl: best.avatarUrl } : {}),
        }
      : null;

    return this.cachedLeader!;
  }

  public getMostActive(): MostActiveUser | null {
    return this.cachedLeader ? { ...this.cachedLeader } : null;
  }

  public getUserCount(rawUsername: string): number {
    return this.entries.get(normalizeUsernameKey(rawUsername))?.count ?? 0;
  }

  public getTotalCommands(): number {
    let total = 0;
    for (const entry of this.entries.values()) {
      total += entry.count;
    }
    return total;
  }

  public reset(): void {
    this.entries.clear();
    this.orderCounter = 0;
    this.cachedLeader = null;
  }
}
