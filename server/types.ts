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
  featured?: boolean;
  autoConfirmHere?: boolean;
  addedAt: number;
  activatedAt?: number;
  timerDurationSec?: number;
  timerEndsAt?: number;
  confirmedAt?: number;
  finishedAt?: number;
}

export type ChatFeedKind = 'chat' | 'play' | 'here_ok' | 'here_ignored' | 'system';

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
  soundEnabled: boolean;
  autoScrollIntervalSec: number;
  queuePaused: boolean;
  queuePauseNote: string;
  tiktokUsername: string;
  eulerApiKey: string;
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

export type SoundCue = 'enqueue' | 'timer_start' | 'confirm' | 'timeout';

export interface PublicSnapshot {
  queue: QueueItem[];
  active: QueueItem | null;
  history: QueueItem[];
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
  settings: AppSettings;
  usage?: UsageMetrics;
}

export interface RobloxSearchResult {
  matched: RobloxGameMatch | null;
  candidates: RobloxGameMatch[];
  confidence: 'exact' | 'high' | 'medium' | 'none';
}

export type RobloxLookupFn = (query: string) => Promise<RobloxSearchResult>;
