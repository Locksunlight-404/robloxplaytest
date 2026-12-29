export interface Submitter {
  userId: string;
  uniqueId: string;
  nickname: string;
  avatarUrl?: string;
}

export interface RobloxGameMatch {
  universeId: number;
  rootPlaceId: number;
  name: string;
  iconUrl: string | null;
  playerCount?: number;
  creatorName?: string;
  url: string;
  score: number;
}

export type LookupStatus = 'loading' | 'matched' | 'unmatched' | 'error';

export type QueueItemStatus =
  | 'queued'
  | 'waiting_here'
  | 'playing'
  | 'timed_out'
  | 'completed'
  | 'skipped';

export interface QueueItem {
  id: string;
  rawQuery: string;
  displayTitle: string;
  submitter: Submitter;
  status: QueueItemStatus;
  lookupStatus: LookupStatus;
  robloxGame: RobloxGameMatch | null;
  candidates: RobloxGameMatch[];
  manualMatch?: boolean;
  urlRequestedAt?: number;
  featured?: boolean;
  autoConfirmHere?: boolean;
  giftDiamonds?: number;
  giftCount?: number;
  lastGiftName?: string;
  lastGiftIconUrl?: string;
  giftedAt?: number;
  addedAt: number;
  activatedAt?: number;
  timerDurationSec?: number;
  timerEndsAt?: number;
  confirmedAt?: number;
  finishedAt?: number;
}

export type ChatFeedKind = 'chat' | 'play' | 'here_ok' | 'here_ignored' | 'gift' | 'system';

export interface ChatFeedItem {
  id: string;
  timestamp: number;
  kind: ChatFeedKind;
  user?: Submitter;
  text: string;
  note?: string;
  simulated?: boolean;
}

export type DuplicateUserPolicy = 'ignore' | 'replace' | 'allow';

export interface AppSettings {
  playCommand: string;
  hereCommand: string;
  confirmSeconds: number;
  duplicateUserPolicy: DuplicateUserPolicy;
  autoAdvanceOnTimeout: boolean;
  giftBumpEnabled: boolean;
  soundEnabled: boolean;
  anonymousTelemetry: boolean;
  autoScrollIntervalSec: number;
  queuePaused: boolean;
  queuePauseNote: string;
  tiktokUsername: string;
  eulerApiKey: string;
  onboardingCompleted: boolean;
}

export type PublicSettings = Omit<AppSettings, 'eulerApiKey'> & {
  hasEulerApiKey: boolean;
};

export type TikTokConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface TikTokStatus {
  state: TikTokConnectionState;
  username: string;
  roomId?: string;
  viewerCount?: number;
  error?: string;
  hasApiKey: boolean;
}

export type SoundCue = 'enqueue' | 'timer_start' | 'confirm' | 'timeout' | 'gift';

export interface IncomingGift {
  sender: Submitter;
  giftName: string;
  giftCount: number;
  unitDiamonds: number;
  totalDiamonds: number;
  giftIconUrl?: string;
}

export interface GiftBumpRecord {
  id: string;
  timestamp: number;
  sender: Submitter;
  giftName: string;
  giftCount: number;
  unitDiamonds: number;
  totalDiamonds: number;
  giftIconUrl?: string;
  gameItemId?: string;
  gameTitle: string | null;
  queuePosition?: number;
  applied: boolean;
  simulated?: boolean;
}

export interface PendingGiftCredit {
  sender: Submitter;
  diamonds: number;
  giftCount: number;
  lastGiftName: string;
  lastGiftIconUrl?: string;
  updatedAt: number;
}

export interface PublicSnapshot {
  queue: QueueItem[];
  active: QueueItem | null;
  history: QueueItem[];
  gifts: GiftBumpRecord[];
  settings: PublicSettings;
  tiktok: TikTokStatus;
  chat: ChatFeedItem[];
  serverNow: number;
}

export interface UsageMetrics {
  gamesPlayed: number;
  lastFeaturedAt?: number;
}

export interface PersistedState {
  queue: QueueItem[];
  active: QueueItem | null;
  history: QueueItem[];
  gifts?: GiftBumpRecord[];
  pendingGifts?: PendingGiftCredit[];
  settings: AppSettings;
  usage?: UsageMetrics;
}

export interface RobloxSearchResult {
  matched: RobloxGameMatch | null;
  candidates: RobloxGameMatch[];
  confidence: 'exact' | 'high' | 'medium' | 'none';
}

export interface RobloxPagedSearchResult {
  candidates: RobloxGameMatch[];
  page: number;
  pageSize: number;
  hasNext: boolean;
  hasPrev: boolean;
  nextPageToken: string | null;
  sessionId: string;
}

export type RobloxLookupFn = (query: string) => Promise<RobloxSearchResult>;
