import { EventEmitter } from 'node:events';
import {
  ControlEvent,
  SignConfig,
  TikTokLiveConnection,
  WebcastEvent,
} from 'tiktok-live-connector';
import type { WebcastChatMessage, WebcastGiftMessage, WebcastRoomUserSeqMessage } from 'tiktok-live-connector';
import { normalizeHandle } from './commands.js';
import type { IncomingGift, Submitter, TikTokStatus } from './types.js';

function formatConnectionError(err: unknown, hasApiKey: boolean): string {
  const message = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';

  if (name === 'UserOfflineError' || /not live|offline|room.?not.?found/i.test(message)) {
    return 'That creator does not appear to be LIVE right now. Start the TikTok Live stream and try again.';
  }
  if (
    name === 'SignatureRateLimitError' ||
    /rate.?limit|429|quota|signature/i.test(message)
  ) {
    return hasApiKey
      ? `TikTok signing rate limit hit: ${message}`
      : 'TikTok shared signer rate limit reached. Wait a moment or add a free EulerStream API key in Settings.';
  }
  if (name === 'InvalidUniqueIdError') {
    return 'Invalid TikTok username. Enter the @handle without spaces or URLs.';
  }
  return message || 'Failed to connect to TikTok LIVE.';
}

function extractAvatarUrl(user: WebcastChatMessage['user']): string | undefined {
  const urls = user?.avatarThumb?.urlList ?? user?.avatarMedium?.urlList;
  if (Array.isArray(urls) && urls.length > 0 && typeof urls[0] === 'string') {
    return urls[0];
  }
  return undefined;
}

export class TikTokService extends EventEmitter {
  private connection: TikTokLiveConnection | null = null;
  private status: TikTokStatus = {
    state: 'disconnected',
    username: '',
    hasApiKey: false,
  };
  private attemptId = 0;

  getStatus(): TikTokStatus {
    return { ...this.status };
  }

  private setStatus(next: TikTokStatus): void {
    this.status = next;
    this.emit('status', this.getStatus());
  }

  async connect(rawUsername: string, eulerApiKey = ''): Promise<TikTokStatus> {
    const username = normalizeHandle(rawUsername);
    if (!username) {
      throw new Error('Please enter a TikTok @username.');
    }

    const trimmedKey = eulerApiKey.trim();
    const hasApiKey = trimmedKey.length > 0;

    await this.disconnect(false);
    const currentAttempt = ++this.attemptId;

    // Reset cached Euler clients so switching/clearing the API key takes effect immediately.
    SignConfig.apiKey = hasApiKey ? trimmedKey : undefined;
    SignConfig.cachedInstances = undefined;

    this.setStatus({
      state: 'connecting',
      username,
      hasApiKey,
    });

    const conn = new TikTokLiveConnection(username, {
      apiKey: hasApiKey ? trimmedKey : undefined,
      processInitialData: false,
      fetchRoomInfoOnConnect: true,
      enableExtendedGiftInfo: true,
    });
    this.connection = conn;

    conn.on(WebcastEvent.CHAT, (event: WebcastChatMessage) => {
      if (this.connection !== conn) return;
      const text = typeof event.content === 'string' ? event.content : '';
      if (!text.trim()) return;

      const user = event.user;
      const displayId = (user?.displayId || '').trim();
      const nickname = (user?.nickname || displayId || 'viewer').trim();
      const userId = (user?.id || '').trim();

      const sender: Submitter = {
        userId,
        uniqueId: displayId || nickname.replace(/\s+/g, '_').toLowerCase(),
        nickname,
        avatarUrl: extractAvatarUrl(user),
      };

      this.emit('chat', { sender, text });
    });

    conn.on(WebcastEvent.GIFT, (event: WebcastGiftMessage) => {
      if (this.connection !== conn) return;

      const ext = event.extendedGiftInfo as
        | { name?: string; diamond_count?: number; type?: number; image?: { url_list?: string[] } }
        | undefined;
      const giftType = Number(event.gift?.type ?? ext?.type ?? 0);
      const isStreakable = giftType === 1 || Boolean(event.gift?.combo);
      const repeatEnd = Boolean(event.repeatEnd);
      // For streakable gifts (e.g. Rose combos), wait for the final streak packet to avoid double-counting.
      if (isStreakable && !repeatEnd) return;

      const user = event.user;
      const displayId = (user?.displayId || '').trim();
      const nickname = (user?.nickname || displayId || 'viewer').trim();
      const userId = (user?.id || '').trim();

      const sender: Submitter = {
        userId,
        uniqueId: displayId || nickname.replace(/\s+/g, '_').toLowerCase(),
        nickname,
        avatarUrl: extractAvatarUrl(user),
      };

      const giftName = String(event.gift?.name || ext?.name || 'TikTok Gift').trim() || 'TikTok Gift';
      const rawUnit = Number(event.gift?.diamondCount ?? ext?.diamond_count ?? 1);
      const unitDiamonds = Number.isFinite(rawUnit) && rawUnit > 0 ? Math.round(rawUnit) : 1;
      const rawCount = Number(event.repeatCount || event.comboCount || 1);
      const giftCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.round(rawCount) : 1;
      const totalDiamonds = unitDiamonds * giftCount;

      const iconCandidates = [
        event.gift?.icon?.urlList?.[0],
        event.gift?.image?.urlList?.[0],
        ext?.image?.url_list?.[0],
      ];
      const giftIconUrl = iconCandidates.find((u) => typeof u === 'string' && u.length > 0);

      const payload: IncomingGift = {
        sender,
        giftName,
        giftCount,
        unitDiamonds,
        totalDiamonds,
        ...(giftIconUrl ? { giftIconUrl } : {}),
      };
      this.emit('gift', payload);
    });

    conn.on(WebcastEvent.ROOM_USER, (event: WebcastRoomUserSeqMessage) => {
      if (this.connection !== conn) return;
      const count = Number(event.total);
      if (Number.isFinite(count) && count >= 0) {
        this.setStatus({
          ...this.status,
          viewerCount: count,
        });
      }
    });

    conn.on(WebcastEvent.STREAM_END, () => {
      if (this.connection !== conn) return;
      this.connection = null;
      this.setStatus({
        state: 'disconnected',
        username,
        hasApiKey,
        error: 'The TikTok LIVE stream ended.',
      });
    });

    conn.on(ControlEvent.DISCONNECTED, () => {
      if (this.connection !== conn) return;
      if (this.status.state === 'connected') {
        this.connection = null;
        this.setStatus({
          state: 'disconnected',
          username,
          hasApiKey,
        });
      }
    });

    conn.on(ControlEvent.ERROR, (err: unknown) => {
      if (this.connection !== conn) return;
      console.warn('[TikTokService] Stream warning:', err instanceof Error ? err.message : err);
    });

    try {
      const state = await conn.connect();
      if (currentAttempt !== this.attemptId) {
        await conn.disconnect().catch(() => {});
        return this.getStatus();
      }

      const initialViewers = Number(
        (state.roomInfo as { data?: { user_count?: number } } | null)?.data?.user_count,
      );

      this.setStatus({
        state: 'connected',
        username,
        roomId: state.roomId,
        viewerCount: Number.isFinite(initialViewers) && initialViewers >= 0 ? initialViewers : undefined,
        hasApiKey,
      });
      return this.getStatus();
    } catch (err) {
      if (currentAttempt !== this.attemptId) {
        return this.getStatus();
      }
      this.connection = null;
      const friendly = formatConnectionError(err, hasApiKey);
      this.setStatus({
        state: 'error',
        username,
        error: friendly,
        hasApiKey,
      });
      throw new Error(friendly);
    }
  }

  async disconnect(emitUpdate = true): Promise<TikTokStatus> {
    this.attemptId++;
    const conn = this.connection;
    this.connection = null;

    if (conn) {
      try {
        await conn.disconnect();
      } catch {
        // Ignore disconnect errors on stale sockets.
      }
    }

    if (emitUpdate) {
      this.setStatus({
        state: 'disconnected',
        username: this.status.username,
        hasApiKey: this.status.hasApiKey,
      });
    }
    return this.getStatus();
  }
}
