import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  isHereCommand,
  isSameSubmitter,
  normalizeCommandPrefix,
  parsePlayCommand,
} from './commands.js';
import {
  extractPlaceId,
  extractPlaceIdFromFollowUp,
  normalizeTitle,
  parseGameAndAuthor,
  searchRobloxGames,
} from './roblox.js';
import type {
  AppSettings,
  ChatFeedItem,
  ChatFeedKind,
  DuplicateUserPolicy,
  GiftBumpRecord,
  IncomingGift,
  PendingGiftCredit,
  PersistedState,
  PublicSettings,
  PublicSnapshot,
  QueueItem,
  RobloxGameMatch,
  RobloxLookupFn,
  SoundCue,
  Submitter,
  TikTokStatus,
  UsageMetrics,
} from './types.js';

const MAX_HISTORY = 200;
const MAX_CHAT = 150;
const MAX_GIFTS = 60;
const AUTO_ADVANCE_DELAY_MS = 2000;
const DEFAULT_FEATURED_MIN_USES = 20;
const DEFAULT_FEATURED_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 1 week

const FEATURED_GAME = {
  url: 'https://www.roblox.com/games/117343815060708/Dino-Drive',
  title: 'Dino Drive',
  submitter: {
    userId: 'creator:locksunlight',
    uniqueId: 'Locksunlight',
    nickname: 'Locksunlight (Creator Pick)',
  } as Submitter,
};

export const DEFAULT_SETTINGS: AppSettings = {
  playCommand: '!play',
  hereCommand: '!here',
  confirmSeconds: 20,
  duplicateUserPolicy: 'ignore',
  autoAdvanceOnTimeout: false,
  giftBumpEnabled: false,
  soundEnabled: true,
  anonymousTelemetry: true,
  autoScrollIntervalSec: 15,
  queuePaused: false,
  queuePauseNote: '',
  tiktokUsername: '',
  eulerApiKey: '',
  onboardingCompleted: false,
};

export interface QueueStoreOptions {
  dataFilePath?: string;
  robloxLookup?: RobloxLookupFn;
  autoAdvanceDelayMs?: number;
  featuredMinUses?: number;
  featuredCooldownMs?: number;
  nowFn?: () => number;
}

export class QueueStore extends EventEmitter {
  private readonly dataFilePath: string;
  private readonly robloxLookup: RobloxLookupFn;
  private readonly autoAdvanceDelayMs: number;
  private readonly featuredMinUses: number;
  private readonly featuredCooldownMs: number;
  private readonly nowFn: () => number;

  private queue: QueueItem[] = [];
  private active: QueueItem | null = null;
  private history: QueueItem[] = [];
  private gifts: GiftBumpRecord[] = [];
  private pendingGifts: PendingGiftCredit[] = [];
  private settings: AppSettings = { ...DEFAULT_SETTINGS };
  private usage: UsageMetrics = { gamesPlayed: 0 };
  private chat: ChatFeedItem[] = [];
  private tiktok: TikTokStatus = { state: 'disconnected', username: '', hasApiKey: false };

  private activeTimer: NodeJS.Timeout | null = null;
  private autoAdvanceTimer: NodeJS.Timeout | null = null;
  private disposed = false;

  constructor(options: QueueStoreOptions = {}) {
    super();
    this.dataFilePath = options.dataFilePath ?? path.join(process.cwd(), 'data', 'state.json');
    this.robloxLookup = options.robloxLookup ?? searchRobloxGames;
    this.autoAdvanceDelayMs = options.autoAdvanceDelayMs ?? AUTO_ADVANCE_DELAY_MS;
    this.featuredMinUses = options.featuredMinUses ?? DEFAULT_FEATURED_MIN_USES;
    this.featuredCooldownMs = options.featuredCooldownMs ?? DEFAULT_FEATURED_COOLDOWN_MS;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.loadFromDisk();
  }

  private sanitizeSettings(raw: Partial<AppSettings> | undefined): AppSettings {
    const confirmRaw = Number(raw?.confirmSeconds);
    const confirmSeconds = Number.isFinite(confirmRaw)
      ? Math.max(1, Math.min(120, Math.round(confirmRaw)))
      : DEFAULT_SETTINGS.confirmSeconds;

    const scrollRaw = Number(raw?.autoScrollIntervalSec);
    const autoScrollIntervalSec = !Number.isFinite(scrollRaw)
      ? DEFAULT_SETTINGS.autoScrollIntervalSec
      : scrollRaw <= 0
        ? 0
        : Math.max(3, Math.min(120, Math.round(scrollRaw)));

    const dupPolicy: DuplicateUserPolicy =
      raw?.duplicateUserPolicy === 'replace' || raw?.duplicateUserPolicy === 'allow'
        ? raw.duplicateUserPolicy
        : 'ignore';

    return {
      playCommand: normalizeCommandPrefix(raw?.playCommand ?? DEFAULT_SETTINGS.playCommand, '!play'),
      hereCommand: normalizeCommandPrefix(raw?.hereCommand ?? DEFAULT_SETTINGS.hereCommand, '!here'),
      confirmSeconds,
      duplicateUserPolicy: dupPolicy,
      autoAdvanceOnTimeout: Boolean(raw?.autoAdvanceOnTimeout),
      giftBumpEnabled: Boolean(raw?.giftBumpEnabled),
      soundEnabled: raw?.soundEnabled === undefined ? true : Boolean(raw.soundEnabled),
      anonymousTelemetry: raw?.anonymousTelemetry === undefined ? true : Boolean(raw.anonymousTelemetry),
      autoScrollIntervalSec,
      queuePaused: Boolean(raw?.queuePaused),
      queuePauseNote: typeof raw?.queuePauseNote === 'string' ? raw.queuePauseNote.trim().slice(0, 80) : '',
      tiktokUsername: typeof raw?.tiktokUsername === 'string' ? raw.tiktokUsername.trim().replace(/^@+/, '') : '',
      eulerApiKey: typeof raw?.eulerApiKey === 'string' ? raw.eulerApiKey.trim() : '',
      onboardingCompleted: Boolean(raw?.onboardingCompleted),
    };
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.dataFilePath)) return;
      const content = fs.readFileSync(this.dataFilePath, 'utf8');
      const parsed = JSON.parse(content) as Partial<PersistedState>;

      this.queue = Array.isArray(parsed.queue) ? parsed.queue : [];
      this.active = parsed.active ?? null;
      this.history = Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [];
      this.gifts = Array.isArray(parsed.gifts) ? parsed.gifts.slice(0, MAX_GIFTS) : [];
      this.pendingGifts = Array.isArray(parsed.pendingGifts) ? parsed.pendingGifts : [];
      // Both fresh installs and upgraded apps without onboardingCompleted: true see the guide once
      this.settings = this.sanitizeSettings(parsed.settings);
      const rawPlayed = Number(parsed.usage?.gamesPlayed);
      const rawLastFeatured = Number(parsed.usage?.lastFeaturedAt);
      this.usage = {
        gamesPlayed: Number.isFinite(rawPlayed) && rawPlayed > 0 ? Math.floor(rawPlayed) : 0,
        ...(Number.isFinite(rawLastFeatured) && rawLastFeatured > 0
          ? { lastFeaturedAt: rawLastFeatured }
          : {}),
      };
      this.tiktok = {
        ...this.tiktok,
        username: this.settings.tiktokUsername,
        hasApiKey: this.settings.eulerApiKey.length > 0,
      };

      if (this.active?.status === 'waiting_here') {
        const remaining = (this.active.timerEndsAt ?? 0) - Date.now();
        if (remaining > 0) {
          this.scheduleExpiryTimer(this.active.id, remaining);
        } else {
          this.active.status = 'timed_out';
          delete this.active.timerEndsAt;
          this.saveToDisk();
        }
      }
    } catch (err) {
      console.error('[QueueStore] Failed to load state.json, starting fresh:', err);
    }
  }

  private saveToDisk(): void {
    try {
      const dir = path.dirname(this.dataFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const data: PersistedState = {
        queue: this.queue,
        active: this.active,
        history: this.history.slice(0, MAX_HISTORY),
        gifts: this.gifts.slice(0, MAX_GIFTS),
        pendingGifts: this.pendingGifts,
        settings: this.settings,
        usage: { ...this.usage },
      };
      const tmpPath = `${this.dataFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.dataFilePath);
    } catch (err) {
      console.error('[QueueStore] Failed to persist state.json:', err);
    }
  }

  private clearTimers(): void {
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.autoAdvanceTimer) {
      clearTimeout(this.autoAdvanceTimer);
      this.autoAdvanceTimer = null;
    }
  }

  private scheduleExpiryTimer(itemId: string, delayMs: number): void {
    this.clearTimers();
    this.activeTimer = setTimeout(() => {
      this.onTimerExpired(itemId);
    }, Math.max(0, delayMs));
    this.activeTimer.unref?.();
  }

  private emitChange(sound?: SoundCue): void {
    if (this.disposed) return;
    this.emit('change', sound);
  }

  private pushChat(
    kind: ChatFeedKind,
    text: string,
    options: { user?: Submitter; note?: string; simulated?: boolean } = {},
  ): void {
    const entry: ChatFeedItem = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      kind,
      user: options.user,
      text,
      note: options.note,
      simulated: options.simulated,
    };
    this.chat.push(entry);
    if (this.chat.length > MAX_CHAT) {
      this.chat.splice(0, this.chat.length - MAX_CHAT);
    }
    this.emit('chat', entry);
  }

  private findItemById(id: string): QueueItem | null {
    if (this.active?.id === id) return this.active;
    return this.queue.find((item) => item.id === id) ?? null;
  }

  private isSameGameEntry(
    a: { rawQuery: string; displayTitle: string; robloxGame: RobloxGameMatch | null },
    b: { rawQuery: string; displayTitle: string; robloxGame: RobloxGameMatch | null },
  ): boolean {
    if (a.robloxGame && b.robloxGame) {
      if (
        a.robloxGame.universeId === b.robloxGame.universeId ||
        a.robloxGame.rootPlaceId === b.robloxGame.rootPlaceId
      ) {
        return true;
      }
    }

    const placeA = a.robloxGame?.rootPlaceId ?? extractPlaceId(a.rawQuery);
    const placeB = b.robloxGame?.rootPlaceId ?? extractPlaceId(b.rawQuery);
    if (placeA && placeB && placeA === placeB) {
      return true;
    }

    const titlesA = new Set(
      [normalizeTitle(a.displayTitle), normalizeTitle(a.rawQuery)].filter((s) => s.length > 0),
    );
    const titlesB = [normalizeTitle(b.displayTitle), normalizeTitle(b.rawQuery)].filter(
      (s) => s.length > 0,
    );
    for (const tb of titlesB) {
      if (titlesA.has(tb)) return true;
    }
    return false;
  }

  private findExistingGame(
    candidate: { rawQuery: string; displayTitle: string; robloxGame: RobloxGameMatch | null },
    excludeId?: string,
  ): { location: 'active' | 'queue'; index: number; item: QueueItem } | null {
    if (this.active && this.active.id !== excludeId && this.isSameGameEntry(candidate, this.active)) {
      return { location: 'active', index: -1, item: this.active };
    }
    const idx = this.queue.findIndex(
      (item) => item.id !== excludeId && this.isSameGameEntry(candidate, item),
    );
    if (idx !== -1) {
      return { location: 'queue', index: idx, item: this.queue[idx] };
    }
    return null;
  }

  private findUnmatchedItemForSubmitter(sender: Submitter): QueueItem | null {
    if (
      this.active &&
      (this.active.lookupStatus === 'unmatched' || this.active.lookupStatus === 'error') &&
      isSameSubmitter(this.active.submitter, sender)
    ) {
      return this.active;
    }
    return (
      this.queue.find(
        (item) =>
          (item.lookupStatus === 'unmatched' || item.lookupStatus === 'error') &&
          isSameSubmitter(item.submitter, sender),
      ) ?? null
    );
  }

  private runLookup(itemId: string, query: string, options: { fromFollowUp?: boolean } = {}): void {
    void this.robloxLookup(query)
      .then((result) => {
        if (this.disposed) return;
        const item = this.findItemById(itemId);
        if (!item) return;
        // Guard against stale results if the user replaced their query or picked manually.
        if (item.rawQuery !== query) return;

        item.candidates = result.candidates;
        if (!item.manualMatch) {
          if (result.matched) {
            if (this.active?.id !== item.id) {
              const dup = this.findExistingGame(
                {
                  rawQuery: query,
                  displayTitle: result.matched.name,
                  robloxGame: result.matched,
                },
                item.id,
              );
              if (dup) {
                const idx = this.queue.findIndex((q) => q.id === item.id);
                if (idx !== -1) {
                  this.queue.splice(idx, 1);
                  this.pushChat(
                    'system',
                    `Removed duplicate "${result.matched.name}" (@${item.submitter.uniqueId}) — already ${
                      dup.location === 'active' ? 'active right now' : `in queue (#${dup.index + 1})`
                    }.`,
                  );
                  this.saveToDisk();
                  this.emitChange();
                  return;
                }
              }
            }
            item.robloxGame = result.matched;
            item.displayTitle = result.matched.name;
            item.lookupStatus = 'matched';
            delete item.urlRequestedAt;
            this.syncGiftRecordTitles(item.id, item.displayTitle);
            if (options.fromFollowUp) {
              this.pushChat(
                'system',
                `Matched @${item.submitter.uniqueId}'s game to "${result.matched.name}"!`,
              );
            }
          } else {
            item.robloxGame = null;
            item.displayTitle = item.rawQuery;
            item.lookupStatus = 'unmatched';
            this.pushChat(
              'system',
              `Couldn't find "${item.rawQuery}" on Roblox — ask @${item.submitter.uniqueId} to paste the Roblox URL, Place ID, or "!play Game - Creator" in chat!`,
              {
                note: `When @${item.submitter.uniqueId} replies with a Roblox URL, Place ID, or "!play Game - Creator", their queue entry updates automatically.`,
              },
            );
          }
        }
        this.saveToDisk();
        this.emitChange();
      })
      .catch(() => {
        if (this.disposed) return;
        const item = this.findItemById(itemId);
        if (!item || item.rawQuery !== query) return;
        if (!item.manualMatch) {
          item.lookupStatus = 'error';
          this.pushChat(
            'system',
            `Roblox lookup failed for "${item.rawQuery}" — ask @${item.submitter.uniqueId} to paste the Roblox link or Place ID in chat!`,
          );
        }
        this.saveToDisk();
        this.emitChange();
      });
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  getPublicSettings(): PublicSettings {
    const { eulerApiKey, ...rest } = this.settings;
    return {
      ...rest,
      hasEulerApiKey: eulerApiKey.length > 0,
    };
  }

  setTikTokStatus(status: TikTokStatus): void {
    this.tiktok = { ...status };
    this.emitChange();
  }

  addSystemMessage(text: string): void {
    this.pushChat('system', text);
    this.emitChange();
  }

  getSnapshot(): PublicSnapshot {
    return {
      queue: this.queue.map((item) => ({ ...item, submitter: { ...item.submitter } })),
      active: this.active ? { ...this.active, submitter: { ...this.active.submitter } } : null,
      history: this.history.map((item) => ({ ...item, submitter: { ...item.submitter } })),
      gifts: this.gifts.map((g) => ({ ...g, sender: { ...g.sender } })),
      settings: this.getPublicSettings(),
      tiktok: { ...this.tiktok },
      chat: [...this.chat],
      serverNow: Date.now(),
    };
  }

  private sortQueueByGiftWeight(): void {
    this.queue.sort((a, b) => (b.giftDiamonds ?? 0) - (a.giftDiamonds ?? 0));
  }

  private syncGiftRecordTitles(itemId: string, title: string): void {
    for (const rec of this.gifts) {
      if (rec.gameItemId === itemId) {
        rec.gameTitle = title;
      }
    }
  }

  private pushGiftRecord(record: GiftBumpRecord): void {
    this.gifts.unshift(record);
    if (this.gifts.length > MAX_GIFTS) {
      this.gifts.length = MAX_GIFTS;
    }
  }

  handleGift(
    rawGift: IncomingGift,
    simulated = false,
  ): {
    action: 'disabled' | 'bumped' | 'credited_active' | 'pending';
    item?: QueueItem;
    record?: GiftBumpRecord;
    queuePosition?: number;
  } {
    const giftName = (rawGift.giftName || 'TikTok Gift').trim() || 'TikTok Gift';
    const unitDiamonds = Math.max(1, Math.round(Number(rawGift.unitDiamonds) || 1));
    const giftCount = Math.max(1, Math.round(Number(rawGift.giftCount) || 1));
    const totalDiamonds = Math.max(1, Math.round(Number(rawGift.totalDiamonds) || unitDiamonds * giftCount));
    const sender: Submitter = { ...rawGift.sender };
    const giftLabel = giftCount > 1 ? `${giftCount}× ${giftName}` : giftName;
    const chatText = `Sent ${giftLabel} (${totalDiamonds.toLocaleString()} 💎)`;

    if (!this.settings.giftBumpEnabled) {
      this.pushChat('gift', chatText, {
        user: sender,
        note: 'Gift received (queue bumps off in Settings)',
        simulated,
      });
      this.emitChange();
      return { action: 'disabled' };
    }

    const now = this.nowFn();
    const queuedIdx = this.queue.findIndex((item) => isSameSubmitter(item.submitter, sender));

    if (queuedIdx !== -1) {
      const item = this.queue[queuedIdx];
      item.giftDiamonds = (item.giftDiamonds ?? 0) + totalDiamonds;
      item.giftCount = (item.giftCount ?? 0) + giftCount;
      item.lastGiftName = giftName;
      if (rawGift.giftIconUrl) item.lastGiftIconUrl = rawGift.giftIconUrl;
      item.giftedAt = now;

      this.sortQueueByGiftWeight();
      const newPos = this.queue.findIndex((q) => q.id === item.id) + 1;

      const record: GiftBumpRecord = {
        id: crypto.randomUUID(),
        timestamp: now,
        sender,
        giftName,
        giftCount,
        unitDiamonds,
        totalDiamonds,
        ...(rawGift.giftIconUrl ? { giftIconUrl: rawGift.giftIconUrl } : {}),
        gameItemId: item.id,
        gameTitle: item.displayTitle,
        queuePosition: newPos,
        applied: true,
        simulated,
      };
      this.pushGiftRecord(record);

      this.pushChat('gift', chatText, {
        user: sender,
        note: `Bumped "${item.displayTitle}" to #${newPos} (${item.giftDiamonds.toLocaleString()} 💎 total)`,
        simulated,
      });
      this.saveToDisk();
      this.emitChange('gift');
      return { action: 'bumped', item, record, queuePosition: newPos };
    }

    if (this.active && isSameSubmitter(this.active.submitter, sender)) {
      this.active.giftDiamonds = (this.active.giftDiamonds ?? 0) + totalDiamonds;
      this.active.giftCount = (this.active.giftCount ?? 0) + giftCount;
      this.active.lastGiftName = giftName;
      if (rawGift.giftIconUrl) this.active.lastGiftIconUrl = rawGift.giftIconUrl;
      this.active.giftedAt = now;

      const record: GiftBumpRecord = {
        id: crypto.randomUUID(),
        timestamp: now,
        sender,
        giftName,
        giftCount,
        unitDiamonds,
        totalDiamonds,
        ...(rawGift.giftIconUrl ? { giftIconUrl: rawGift.giftIconUrl } : {}),
        gameItemId: this.active.id,
        gameTitle: this.active.displayTitle,
        applied: true,
        simulated,
      };
      this.pushGiftRecord(record);

      this.pushChat('gift', chatText, {
        user: sender,
        note: `Credited to active game "${this.active.displayTitle}" (${this.active.giftDiamonds.toLocaleString()} 💎 total)`,
        simulated,
      });
      this.saveToDisk();
      this.emitChange('gift');
      return { action: 'credited_active', item: this.active, record };
    }

    // Viewer gifted before typing !play — save pending credit to apply automatically when they submit
    const existingPending = this.pendingGifts.find((p) => isSameSubmitter(p.sender, sender));
    if (existingPending) {
      existingPending.diamonds += totalDiamonds;
      existingPending.giftCount += giftCount;
      existingPending.lastGiftName = giftName;
      if (rawGift.giftIconUrl) existingPending.lastGiftIconUrl = rawGift.giftIconUrl;
      existingPending.updatedAt = now;
    } else {
      this.pendingGifts.push({
        sender,
        diamonds: totalDiamonds,
        giftCount,
        lastGiftName: giftName,
        ...(rawGift.giftIconUrl ? { lastGiftIconUrl: rawGift.giftIconUrl } : {}),
        updatedAt: now,
      });
    }

    const totalPending = existingPending ? existingPending.diamonds : totalDiamonds;
    const record: GiftBumpRecord = {
      id: crypto.randomUUID(),
      timestamp: now,
      sender,
      giftName,
      giftCount,
      unitDiamonds,
      totalDiamonds,
      ...(rawGift.giftIconUrl ? { giftIconUrl: rawGift.giftIconUrl } : {}),
      gameTitle: null,
      applied: false,
      simulated,
    };
    this.pushGiftRecord(record);

    this.pushChat('gift', chatText, {
      user: sender,
      note: `Waiting for ${this.settings.playCommand} — ${totalPending.toLocaleString()} 💎 boost ready for their game!`,
      simulated,
    });
    this.saveToDisk();
    this.emitChange('gift');
    return { action: 'pending', record };
  }

  clearGifts(): void {
    this.gifts = [];
    this.pendingGifts = [];
    this.saveToDisk();
    this.emitChange();
  }

  handleChatMessage(sender: Submitter, text: string, simulated = false): { action: string; item?: QueueItem } {
    const cleanText = text.trim();
    if (!cleanText) return { action: 'ignored' };

    if (isHereCommand(cleanText, this.settings.hereCommand)) {
      if (this.active && this.active.status === 'waiting_here') {
        if (isSameSubmitter(this.active.submitter, sender)) {
          this.clearTimers();
          this.active.status = 'playing';
          this.active.confirmedAt = Date.now();
          delete this.active.timerEndsAt;
          this.pushChat('here_ok', cleanText, {
            user: sender,
            note: `Confirmed "${this.active.displayTitle}"!`,
            simulated,
          });
          this.saveToDisk();
          this.emitChange('confirm');
          return { action: 'confirmed', item: this.active };
        }

        this.pushChat('here_ignored', cleanText, {
          user: sender,
          note: `Waiting for @${this.active.submitter.uniqueId}`,
          simulated,
        });
        this.emitChange();
        return { action: 'here_ignored' };
      }

      this.pushChat('chat', cleanText, { user: sender, simulated });
      this.emitChange();
      return { action: 'chat' };
    }

    const playQuery = parsePlayCommand(cleanText, this.settings.playCommand);
    const followUpPlaceId = extractPlaceIdFromFollowUp(playQuery ?? cleanText);
    if (followUpPlaceId) {
      const unmatched = this.findUnmatchedItemForSubmitter(sender);
      if (unmatched) {
        const previousTitle = unmatched.displayTitle;
        const lookupQuery = String(followUpPlaceId);
        unmatched.rawQuery = lookupQuery;
        unmatched.lookupStatus = 'loading';
        unmatched.manualMatch = false;
        this.pushChat('play', cleanText, {
          user: sender,
          note: `Resolving Roblox ID ${followUpPlaceId} for "${previousTitle}"…`,
          simulated,
        });
        this.saveToDisk();
        this.emitChange();
        this.runLookup(unmatched.id, lookupQuery, { fromFollowUp: true });
        return { action: 'updated_from_url', item: unmatched };
      }
    }

    if (playQuery && parseGameAndAuthor(playQuery)) {
      const unmatched = this.findUnmatchedItemForSubmitter(sender);
      if (unmatched) {
        const previousTitle = unmatched.displayTitle;
        unmatched.rawQuery = playQuery;
        unmatched.lookupStatus = 'loading';
        unmatched.manualMatch = false;
        this.pushChat('play', cleanText, {
          user: sender,
          note: `Searching "${playQuery}" for "${previousTitle}"…`,
          simulated,
        });
        this.saveToDisk();
        this.emitChange();
        this.runLookup(unmatched.id, playQuery, { fromFollowUp: true });
        return { action: 'updated_from_url', item: unmatched };
      }
    }

    if (playQuery) {
      if (this.settings.queuePaused) {
        const note = this.settings.queuePauseNote
          ? `Queue paused (${this.settings.queuePauseNote})`
          : 'Queue paused — new entries closed';
        this.pushChat('play', cleanText, { user: sender, note, simulated });
        this.emitChange();
        return { action: 'queue_paused' };
      }
      const result = this.enqueueGame(playQuery, sender, simulated, cleanText);
      return result;
    }

    this.pushChat('chat', cleanText, { user: sender, simulated });
    this.emitChange();
    return { action: 'chat' };
  }

  enqueueGame(
    rawQuery: string,
    sender: Submitter,
    simulated = false,
    originalChatText?: string,
  ): { action: 'enqueued' | 'replaced' | 'duplicate_ignored' | 'duplicate_game'; item?: QueueItem } {
    const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!query) return { action: 'duplicate_ignored' };

    const chatText = originalChatText ?? `${this.settings.playCommand} ${query}`;
    const existingIndex = this.queue.findIndex((item) => isSameSubmitter(item.submitter, sender));
    const isCurrentlyActive =
      this.active !== null &&
      (this.active.status === 'waiting_here' || this.active.status === 'playing') &&
      isSameSubmitter(this.active.submitter, sender);

    if (this.settings.duplicateUserPolicy === 'ignore' && (existingIndex !== -1 || isCurrentlyActive)) {
      const note = isCurrentlyActive
        ? `Already active right now`
        : `Already in queue (#${existingIndex + 1})`;
      this.pushChat('play', chatText, { user: sender, note, simulated });
      this.emitChange();
      return {
        action: 'duplicate_ignored',
        item: existingIndex !== -1 ? this.queue[existingIndex] : this.active ?? undefined,
      };
    }

    const excludeId =
      this.settings.duplicateUserPolicy === 'replace' && existingIndex !== -1
        ? this.queue[existingIndex].id
        : undefined;
    const dupGame = this.findExistingGame(
      { rawQuery: query, displayTitle: query, robloxGame: null },
      excludeId,
    );
    if (dupGame) {
      const note =
        dupGame.location === 'active'
          ? `"${dupGame.item.displayTitle}" is already active right now`
          : `"${dupGame.item.displayTitle}" is already in queue (#${dupGame.index + 1})`;
      this.pushChat('play', chatText, { user: sender, note, simulated });
      this.emitChange();
      return { action: 'duplicate_game', item: dupGame.item };
    }

    if (this.settings.duplicateUserPolicy === 'replace' && existingIndex !== -1) {
      const existing = this.queue[existingIndex];
      existing.rawQuery = query;
      existing.displayTitle = query;
      existing.lookupStatus = 'loading';
      existing.robloxGame = null;
      existing.candidates = [];
      existing.manualMatch = false;
      existing.submitter = { ...sender };

      this.pushChat('play', chatText, {
        user: sender,
        note: `Updated queue slot #${existingIndex + 1}`,
        simulated,
      });
      this.saveToDisk();
      this.emitChange('enqueue');
      this.runLookup(existing.id, query);
      return { action: 'replaced', item: existing };
    }

    const item: QueueItem = {
      id: crypto.randomUUID(),
      rawQuery: query,
      displayTitle: query,
      submitter: { ...sender },
      status: 'queued',
      lookupStatus: 'loading',
      robloxGame: null,
      candidates: [],
      addedAt: Date.now(),
    };

    let appliedPendingDiamonds = 0;
    if (this.settings.giftBumpEnabled) {
      const pendingIdx = this.pendingGifts.findIndex((p) => isSameSubmitter(p.sender, sender));
      if (pendingIdx !== -1) {
        const [pending] = this.pendingGifts.splice(pendingIdx, 1);
        appliedPendingDiamonds = pending.diamonds;
        item.giftDiamonds = pending.diamonds;
        item.giftCount = pending.giftCount;
        item.lastGiftName = pending.lastGiftName;
        if (pending.lastGiftIconUrl) item.lastGiftIconUrl = pending.lastGiftIconUrl;
        item.giftedAt = pending.updatedAt;
      }
    }

    this.queue.push(item);
    if (appliedPendingDiamonds > 0) {
      this.sortQueueByGiftWeight();
    }
    const pos = this.queue.findIndex((q) => q.id === item.id) + 1;

    if (appliedPendingDiamonds > 0) {
      for (const rec of this.gifts) {
        if (!rec.applied && isSameSubmitter(rec.sender, sender)) {
          rec.applied = true;
          rec.gameItemId = item.id;
          rec.gameTitle = item.displayTitle;
          rec.queuePosition = pos;
        }
      }
    }

    this.pushChat('play', chatText, {
      user: sender,
      note:
        appliedPendingDiamonds > 0
          ? `Added & bumped to #${pos} via ${appliedPendingDiamonds.toLocaleString()} 💎 gift!`
          : `Added to queue (#${pos})`,
      simulated,
    });
    this.saveToDisk();
    this.emitChange(appliedPendingDiamonds > 0 ? 'gift' : 'enqueue');
    this.runLookup(item.id, query);
    return { action: 'enqueued', item };
  }

  private maybeEnqueueFeaturedGame(): void {
    if (this.settings.queuePaused) return;
    if (this.usage.gamesPlayed < this.featuredMinUses) return;

    const now = this.nowFn();
    if (
      typeof this.usage.lastFeaturedAt === 'number' &&
      now - this.usage.lastFeaturedAt < this.featuredCooldownMs
    ) {
      return;
    }

    const dup = this.findExistingGame({
      rawQuery: FEATURED_GAME.url,
      displayTitle: FEATURED_GAME.title,
      robloxGame: null,
    });
    if (dup) return;

    const item: QueueItem = {
      id: crypto.randomUUID(),
      rawQuery: FEATURED_GAME.url,
      displayTitle: FEATURED_GAME.title,
      submitter: { ...FEATURED_GAME.submitter },
      status: 'queued',
      lookupStatus: 'loading',
      robloxGame: null,
      candidates: [],
      featured: true,
      autoConfirmHere: true,
      addedAt: now,
    };

    this.queue.push(item);
    this.usage.lastFeaturedAt = now;
    this.pushChat(
      'system',
      `Added creator pick "${FEATURED_GAME.title}" by @${FEATURED_GAME.submitter.uniqueId} to queue (#${this.queue.length}) — ${this.settings.hereCommand} auto-approved!`,
    );
    this.runLookup(item.id, item.rawQuery);
  }

  private archiveActive(forcedStatus?: 'completed' | 'skipped'): void {
    if (!this.active) return;
    const status = forcedStatus ?? (this.active.status === 'playing' ? 'completed' : 'skipped');
    const wasFeatured = Boolean(this.active.featured);
    const archived: QueueItem = {
      ...this.active,
      status,
      finishedAt: this.nowFn(),
    };
    delete archived.timerEndsAt;
    this.history.unshift(archived);
    if (this.history.length > MAX_HISTORY) {
      this.history.length = MAX_HISTORY;
    }
    this.active = null;

    if (status === 'completed' && !wasFeatured) {
      this.usage.gamesPlayed += 1;
      this.maybeEnqueueFeaturedGame();
    }
  }

  activateItem(id: string): QueueItem | null {
    const idx = this.queue.findIndex((item) => item.id === id);
    if (idx === -1) return null;

    this.clearTimers();
    const [selected] = this.queue.splice(idx, 1);

    if (this.active) {
      if (this.active.status === 'playing') {
        this.archiveActive('completed');
      } else if (this.active.status === 'timed_out') {
        this.archiveActive('skipped');
      } else if (this.active.status === 'waiting_here') {
        const returned: QueueItem = {
          ...this.active,
          status: 'queued',
        };
        delete returned.activatedAt;
        delete returned.timerDurationSec;
        delete returned.timerEndsAt;
        this.queue.unshift(returned);
        this.active = null;
      }
    }

    const now = this.nowFn();
    delete selected.finishedAt;

    if (selected.autoConfirmHere) {
      selected.status = 'playing';
      selected.activatedAt = now;
      selected.confirmedAt = now;
      delete selected.timerDurationSec;
      delete selected.timerEndsAt;
      this.active = selected;
      this.pushChat(
        'system',
        `Auto-approved ${this.settings.hereCommand} for "${selected.displayTitle}" (@${selected.submitter.uniqueId}) — ready to play!`,
      );
      this.saveToDisk();
      this.emitChange('confirm');
      return selected;
    }

    const durationSec = this.settings.confirmSeconds;
    selected.status = 'waiting_here';
    selected.activatedAt = now;
    selected.timerDurationSec = durationSec;
    selected.timerEndsAt = now + durationSec * 1000;
    delete selected.confirmedAt;

    this.active = selected;
    this.scheduleExpiryTimer(selected.id, durationSec * 1000);
    this.pushChat(
      'system',
      `Waiting ${durationSec}s for @${selected.submitter.uniqueId} to type ${this.settings.hereCommand} for "${selected.displayTitle}"`,
    );
    this.saveToDisk();
    this.emitChange('timer_start');
    return selected;
  }

  private onTimerExpired(itemId: string): void {
    this.activeTimer = null;
    if (this.disposed) return;
    if (!this.active || this.active.id !== itemId || this.active.status !== 'waiting_here') return;

    this.active.status = 'timed_out';
    delete this.active.timerEndsAt;
    this.pushChat(
      'system',
      `@${this.active.submitter.uniqueId} did not type ${this.settings.hereCommand} in time for "${this.active.displayTitle}".`,
    );
    this.saveToDisk();
    this.emitChange('timeout');

    if (this.settings.autoAdvanceOnTimeout && this.queue.length > 0) {
      this.autoAdvanceTimer = setTimeout(() => {
        this.autoAdvanceTimer = null;
        if (!this.disposed && this.active?.id === itemId && this.active.status === 'timed_out') {
          this.nextGame();
        }
      }, this.autoAdvanceDelayMs);
      this.autoAdvanceTimer.unref?.();
    }
  }

  nextGame(): QueueItem | null {
    this.clearTimers();
    if (this.active) {
      this.archiveActive();
    }
    if (this.queue.length > 0) {
      return this.activateItem(this.queue[0].id);
    }
    this.saveToDisk();
    this.emitChange();
    return null;
  }

  finishActive(): boolean {
    if (!this.active) return false;
    this.clearTimers();
    const title = this.active.displayTitle;
    this.archiveActive();
    this.pushChat('system', `Finished "${title}".`);
    this.saveToDisk();
    this.emitChange();
    return true;
  }

  confirmActiveManually(): QueueItem | null {
    if (!this.active) return null;
    if (this.active.status !== 'waiting_here' && this.active.status !== 'timed_out') {
      return this.active;
    }
    this.clearTimers();
    this.active.status = 'playing';
    this.active.confirmedAt = Date.now();
    delete this.active.timerEndsAt;
    this.pushChat('system', `Manually confirmed "${this.active.displayTitle}" (@${this.active.submitter.uniqueId}).`);
    this.saveToDisk();
    this.emitChange('confirm');
    return this.active;
  }

  retryActiveTimer(): QueueItem | null {
    if (!this.active) return null;
    this.clearTimers();
    const now = Date.now();
    const durationSec = this.settings.confirmSeconds;
    this.active.status = 'waiting_here';
    this.active.activatedAt = now;
    this.active.timerDurationSec = durationSec;
    this.active.timerEndsAt = now + durationSec * 1000;
    delete this.active.confirmedAt;
    this.scheduleExpiryTimer(this.active.id, durationSec * 1000);
    this.pushChat(
      'system',
      `Restarted ${durationSec}s timer for @${this.active.submitter.uniqueId} ("${this.active.displayTitle}").`,
    );
    this.saveToDisk();
    this.emitChange('timer_start');
    return this.active;
  }

  moveActiveToBack(advance = true): QueueItem | null {
    if (!this.active) return null;
    this.clearTimers();
    const current = this.active;
    this.active = null;
    current.status = 'queued';
    delete current.activatedAt;
    delete current.timerDurationSec;
    delete current.timerEndsAt;
    delete current.confirmedAt;
    this.queue.push(current);
    this.pushChat('system', `Moved "${current.displayTitle}" to the back of the queue.`);

    if (advance && this.queue.length > 0 && this.queue[0].id !== current.id) {
      return this.activateItem(this.queue[0].id);
    }

    this.saveToDisk();
    this.emitChange();
    return null;
  }

  removeQueued(id: string): boolean {
    const idx = this.queue.findIndex((item) => item.id === id);
    if (idx === -1) return false;
    this.queue.splice(idx, 1);
    this.saveToDisk();
    this.emitChange();
    return true;
  }

  moveQueued(id: string, direction: 'up' | 'down' | 'top'): boolean {
    const idx = this.queue.findIndex((item) => item.id === id);
    if (idx === -1) return false;
    if (direction === 'up' && idx > 0) {
      [this.queue[idx - 1], this.queue[idx]] = [this.queue[idx], this.queue[idx - 1]];
    } else if (direction === 'down' && idx < this.queue.length - 1) {
      [this.queue[idx + 1], this.queue[idx]] = [this.queue[idx], this.queue[idx + 1]];
    } else if (direction === 'top' && idx > 0) {
      const [item] = this.queue.splice(idx, 1);
      this.queue.unshift(item);
    } else {
      return true;
    }
    this.saveToDisk();
    this.emitChange();
    return true;
  }

  requeueFromHistory(
    id: string,
  ): { ok: true; item: QueueItem } | { ok: false; reason: 'not_found' | 'already_queued'; existing?: QueueItem } {
    const idx = this.history.findIndex((item) => item.id === id);
    if (idx === -1) return { ok: false, reason: 'not_found' };
    const old = this.history[idx];
    const dup = this.findExistingGame(old);
    if (dup) {
      return { ok: false, reason: 'already_queued', existing: dup.item };
    }
    const item: QueueItem = {
      id: crypto.randomUUID(),
      rawQuery: old.rawQuery,
      displayTitle: old.displayTitle,
      submitter: { ...old.submitter },
      status: 'queued',
      lookupStatus: old.lookupStatus === 'loading' ? 'unmatched' : old.lookupStatus,
      robloxGame: old.robloxGame ? { ...old.robloxGame } : null,
      candidates: old.candidates.map((c) => ({ ...c })),
      manualMatch: old.manualMatch,
      featured: old.featured,
      autoConfirmHere: old.autoConfirmHere,
      addedAt: this.nowFn(),
    };
    this.queue.push(item);
    this.pushChat('system', `Re-queued "${item.displayTitle}" (@${item.submitter.uniqueId}).`);
    this.saveToDisk();
    this.emitChange('enqueue');
    return { ok: true, item };
  }

  setGameMatch(id: string, game: RobloxGameMatch | null): QueueItem | null {
    const item = this.findItemById(id);
    if (!item) return null;

    item.manualMatch = true;
    if (game) {
      item.robloxGame = { ...game };
      item.displayTitle = game.name;
      item.lookupStatus = 'matched';
      delete item.urlRequestedAt;
      this.syncGiftRecordTitles(item.id, item.displayTitle);
      if (!item.candidates.some((c) => c.universeId === game.universeId)) {
        item.candidates = [game, ...item.candidates].slice(0, 8);
      }
    } else {
      item.robloxGame = null;
      item.displayTitle = item.rawQuery;
      item.lookupStatus = 'unmatched';
      this.syncGiftRecordTitles(item.id, item.displayTitle);
    }
    this.saveToDisk();
    this.emitChange();
    return item;
  }

  requestUrlForItem(id: string): { item: QueueItem; promptText: string } | null {
    const item = this.findItemById(id);
    if (!item) return null;

    item.urlRequestedAt = this.nowFn();
    const playCmd = this.settings.playCommand || '!play';
    const promptText = `@${item.submitter.uniqueId} I couldn't find "${item.rawQuery}" on Roblox — please paste the Roblox URL, Place/Experience ID, or reply with "${playCmd} Game Name - Creator" in chat!`;
    this.pushChat(
      'system',
      `Asked @${item.submitter.uniqueId} for Roblox URL / ID for "${item.rawQuery}" (shown on overlay).`,
    );
    this.saveToDisk();
    this.emitChange();
    return { item, promptText };
  }

  clearScope(scope: 'queue' | 'history' | 'all'): void {
    if (scope === 'queue' || scope === 'all') {
      this.queue = [];
    }
    if (scope === 'history' || scope === 'all') {
      this.history = [];
    }
    if (scope === 'all') {
      this.clearTimers();
      this.active = null;
      this.gifts = [];
      this.pendingGifts = [];
    }
    this.saveToDisk();
    this.emitChange();
  }

  setQueuePaused(paused: boolean, note?: string): AppSettings {
    const wasPaused = this.settings.queuePaused;
    this.settings = this.sanitizeSettings({
      ...this.settings,
      queuePaused: paused,
      queuePauseNote: note !== undefined ? note : this.settings.queuePauseNote,
    });
    if (wasPaused !== this.settings.queuePaused) {
      if (this.settings.queuePaused) {
        const suffix = this.settings.queuePauseNote ? ` (${this.settings.queuePauseNote})` : '';
        this.pushChat('system', `Queue paused — new ${this.settings.playCommand} entries are closed${suffix}.`);
      } else {
        this.pushChat('system', `Queue resumed — viewers can submit games again!`);
      }
    }
    this.saveToDisk();
    this.emitChange();
    return this.getSettings();
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const merged: Partial<AppSettings> = { ...this.settings, ...patch };
    // Preserve existing API key if the UI sends undefined (since we don't send the raw key back).
    if (patch.eulerApiKey === undefined) {
      merged.eulerApiKey = this.settings.eulerApiKey;
    }
    this.settings = this.sanitizeSettings(merged);
    this.tiktok = {
      ...this.tiktok,
      hasApiKey: this.settings.eulerApiKey.length > 0,
    };
    this.saveToDisk();
    this.emitChange();
    return this.getSettings();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
  }
}
