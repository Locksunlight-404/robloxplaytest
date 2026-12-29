import crypto from 'node:crypto';
import type { RobloxGameMatch, RobloxPagedSearchResult, RobloxSearchResult } from './types.js';

const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const AUTO_MATCH_THRESHOLD = 0.55;
const HIGH_MATCH_THRESHOLD = 0.82;
const MAX_CANDIDATES = 8;

interface CacheEntry {
  expiresAt: number;
  result: RobloxSearchResult;
}

const searchCache = new Map<string, CacheEntry>();

function buildGameUrl(rootPlaceId: number): string {
  return `https://www.roblox.com/games/${rootPlaceId}`;
}

export function extractPlaceId(query: string): number | null {
  const trimmed = query.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/roblox\.com\/(?:games|experiences)\/(\d{5,18})/i);
  if (urlMatch) {
    const id = Number(urlMatch[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  const creatorUrlMatch = trimmed.match(/create\.roblox\.com\/dashboard\/creations\/experiences\/(\d{5,18})/i);
  if (creatorUrlMatch) {
    const id = Number(creatorUrlMatch[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  const pureDigits = trimmed.match(/^(\d{5,18})$/);
  if (pureDigits) {
    const id = Number(pureDigits[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  const trailingDigits = trimmed.match(/\s(\d{6,18})$/);
  if (trailingDigits) {
    const id = Number(trailingDigits[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  return null;
}

export function extractPlaceIdFromFollowUp(text: string): number | null {
  const direct = extractPlaceId(text);
  if (direct) return direct;

  // Allow viewers to paste an ID inside a short chat reply like "id is 4924922222"
  const embedded = text.match(/\b(\d{7,18})\b/);
  if (embedded) {
    const id = Number(embedded[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  return null;
}

export function parseGameAndAuthor(query: string): { gameQuery: string; authorQuery: string } | null {
  const trimmed = query.trim();
  if (!trimmed) return null;

  // Require spaces around the separator so hyphenated titles like "Spider-Man" stay intact.
  const sepMatch = trimmed.match(/^(.+?)\s+[-–—|]\s+@?([a-zA-Z0-9_.\s]{2,40})$/);
  if (sepMatch) {
    const gameQuery = sepMatch[1].trim();
    const authorQuery = sepMatch[2].trim();
    if (gameQuery.length >= 2 && authorQuery.length >= 2) {
      return { gameQuery, authorQuery };
    }
  }

  const byMatch = trimmed.match(/^(.+?)\s+by\s+@?([a-zA-Z0-9_.\s]{2,40})$/i);
  if (byMatch) {
    const gameQuery = byMatch[1].trim();
    const authorQuery = byMatch[2].trim();
    if (gameQuery.length >= 2 && authorQuery.length >= 2) {
      return { gameQuery, authorQuery };
    }
  }

  return null;
}

export function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function diceBigrams(a: string, b: string): number {
  const s1 = a.replace(/\s+/g, '');
  const s2 = b.replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) {
    return s1 === s2 ? 1 : 0;
  }

  const counts = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = counts.get(bg) ?? 0;
    if (count > 0) {
      intersection++;
      counts.set(bg, count - 1);
    }
  }

  return (2 * intersection) / (s1.length - 1 + s2.length - 1);
}

function tokenCoverage(queryTokens: string[], candidateTokens: string[]): number {
  if (queryTokens.length === 0 || candidateTokens.length === 0) return 0;

  let matchedWeight = 0;
  for (const qt of queryTokens) {
    let bestToken = 0;
    for (const ct of candidateTokens) {
      if (qt === ct) {
        bestToken = 1;
        break;
      }
      if (qt.length >= 3 && ct.length >= 3) {
        const bg = diceBigrams(qt, ct);
        if (bg > bestToken) bestToken = bg;
      }
    }
    matchedWeight += bestToken >= 0.72 ? bestToken : bestToken * 0.35;
  }

  return matchedWeight / queryTokens.length;
}

export function scoreTitleMatch(query: string, candidateTitle: string): number {
  const qNorm = normalizeTitle(query);
  const cNorm = normalizeTitle(candidateTitle);
  if (!qNorm || !cNorm) return 0;

  if (qNorm === cNorm) return 1.0;

  const paddedCandidate = ` ${cNorm} `;
  const paddedQuery = ` ${qNorm} `;
  const extraRatio = Math.max(0, cNorm.length - qNorm.length) / Math.max(cNorm.length, 1);

  if (cNorm.startsWith(qNorm + ' ')) {
    return Number(Math.max(0.82, 0.95 - extraRatio * 0.13).toFixed(4));
  }

  if (paddedCandidate.includes(paddedQuery)) {
    return Number(Math.max(0.78, 0.91 - extraRatio * 0.13).toFixed(4));
  }

  const qTokens = qNorm.split(' ');
  const cTokens = cNorm.split(' ');
  const coverage = tokenCoverage(qTokens, cTokens);
  const reverseCoverage = tokenCoverage(cTokens, qTokens);
  const bigram = diceBigrams(qNorm, cNorm);

  // Require meaningful per-token alignment so generic single-word overlaps like
  // "Drive" vs "Truck Driver" do not falsely auto-match unrelated games.
  const combined = coverage * 0.55 + bigram * 0.3 + reverseCoverage * 0.15;
  return Number(Math.min(0.77, combined).toFixed(4));
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchIconsMap(universeIds: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (universeIds.length === 0) return map;

  const uniqueIds = Array.from(new Set(universeIds.filter((id) => Number.isFinite(id) && id > 0)));
  if (uniqueIds.length === 0) return map;

  const url = `https://thumbnails.roblox.com/v1/games/icons?universeIds=${uniqueIds.join(',')}&size=512x512&format=Png&isCircular=false`;
  const data = await fetchJson<{
    data?: Array<{ targetId?: number; state?: string; imageUrl?: string }>;
  }>(url);

  for (const entry of data?.data ?? []) {
    if (entry.targetId && entry.imageUrl && (!entry.state || entry.state === 'Completed')) {
      map.set(entry.targetId, entry.imageUrl);
    }
  }
  return map;
}

interface UniverseDetailsResponse {
  data?: Array<{
    id?: number;
    rootPlaceId?: number;
    name?: string;
    playing?: number;
    creator?: { name?: string };
  }>;
}

async function lookupByPlaceId(id: number): Promise<RobloxSearchResult> {
  // 1) Try treating the numeric ID as a Place ID -> Universe ID.
  const universeRes = await fetchJson<{ universeId?: number | null }>(
    `https://apis.roblox.com/universes/v1/places/${id}/universe`,
  );
  let universeId = universeRes?.universeId ?? null;

  // 2) Fallback: many developers paste their Universe / Experience ID directly.
  if (!universeId) {
    universeId = id;
  }

  const [detailsRes, icons] = await Promise.all([
    fetchJson<UniverseDetailsResponse>(`https://games.roblox.com/v1/games?universeIds=${universeId}`),
    fetchIconsMap([universeId]),
  ]);

  const game = detailsRes?.data?.[0];
  if (!game?.name) {
    return { matched: null, candidates: [], confidence: 'none' };
  }

  const resolvedUniverseId = Number(game.id) || universeId;
  const resolvedPlaceId = Number(game.rootPlaceId) || id;
  const match: RobloxGameMatch = {
    universeId: resolvedUniverseId,
    rootPlaceId: resolvedPlaceId,
    name: game.name,
    iconUrl: icons.get(resolvedUniverseId) ?? icons.get(universeId) ?? null,
    playerCount: typeof game.playing === 'number' ? game.playing : undefined,
    creatorName: game.creator?.name || undefined,
    url: buildGameUrl(resolvedPlaceId),
    score: 1,
  };

  return { matched: match, candidates: [match], confidence: 'exact' };
}

interface OmniSearchResponse {
  nextPageToken?: string | null;
  searchResults?: Array<{
    contentGroupType?: string;
    contents?: Array<{
      universeId?: number;
      rootPlaceId?: number;
      name?: string;
      playerCount?: number;
      creatorName?: string;
    }>;
  }>;
}

interface CreatorGameEntry {
  id?: number;
  name?: string;
  placeVisits?: number;
  rootPlace?: { id?: number };
}

interface CreatorGamesResponse {
  data?: CreatorGameEntry[];
}

async function fetchJsonPost<T>(url: string, body: unknown): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchCreatorCandidates(
  gameQuery: string,
  games: CreatorGameEntry[],
  creatorName: string,
): Promise<RobloxGameMatch[]> {
  const deduped = new Map<number, RobloxGameMatch & { visits: number }>();
  for (const g of games) {
    const universeId = Number(g.id);
    const rootPlaceId = Number(g.rootPlace?.id);
    const name = typeof g.name === 'string' ? g.name.trim() : '';
    if (!universeId || !rootPlaceId || !name || deduped.has(universeId)) continue;

    const score = scoreTitleMatch(gameQuery, name);
    const visits = typeof g.placeVisits === 'number' ? g.placeVisits : 0;
    deduped.set(universeId, {
      universeId,
      rootPlaceId,
      name,
      iconUrl: null,
      creatorName: creatorName || undefined,
      url: buildGameUrl(rootPlaceId),
      score,
      visits,
    });
  }

  const top = Array.from(deduped.values())
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.visits - a.visits))
    .slice(0, MAX_CANDIDATES);

  if (top.length === 0) return [];
  const icons = await fetchIconsMap(top.map((item) => item.universeId));
  return top.map(({ visits: _visits, ...item }) => ({
    ...item,
    iconUrl: icons.get(item.universeId) ?? null,
  }));
}

async function lookupByGameAndAuthor(
  gameQuery: string,
  authorQuery: string,
): Promise<{ result: RobloxSearchResult | null; fallbackCandidates: RobloxGameMatch[] }> {
  const AUTHOR_MATCH_THRESHOLD = 0.45;
  const fallbackCandidates: RobloxGameMatch[] = [];

  // 1) Try exact Roblox username lookup first (usernames cannot contain spaces).
  if (!/\s/.test(authorQuery)) {
    const userRes = await fetchJsonPost<{ data?: Array<{ id?: number; name?: string }> }>(
      'https://users.roblox.com/v1/usernames/users',
      { usernames: [authorQuery], excludeBannedUsers: true },
    );
    const user = userRes?.data?.[0];
    if (user?.id) {
      const gamesRes = await fetchJson<CreatorGamesResponse>(
        `https://games.roblox.com/v2/users/${user.id}/games?accessFilter=Public&limit=50`,
      );
      const candidates = await fetchCreatorCandidates(
        gameQuery,
        gamesRes?.data ?? [],
        user.name || authorQuery,
      );
      if (candidates.length > 0) {
        if (candidates[0].score >= AUTHOR_MATCH_THRESHOLD) {
          return {
            result: {
              matched: candidates[0],
              candidates,
              confidence: candidates[0].score >= 0.8 ? 'high' : 'medium',
            },
            fallbackCandidates,
          };
        }
        fallbackCandidates.push(...candidates);
      }
    }
  }

  // 2) Try Roblox group lookup (handles studios like "Brookhaven by Voldex").
  const groupRes = await fetchJson<{ data?: Array<{ id?: number; name?: string }> }>(
    `https://groups.roblox.com/v1/groups/search/lookup?groupName=${encodeURIComponent(authorQuery)}`,
  );
  const groups = (groupRes?.data ?? []).slice(0, 2);
  if (groups.length > 0) {
    const combined: RobloxGameMatch[] = [];
    for (const grp of groups) {
      if (!grp.id) continue;
      const gRes = await fetchJson<CreatorGamesResponse>(
        `https://games.roblox.com/v2/groups/${grp.id}/games?accessFilter=Public&limit=50`,
      );
      const groupCandidates = await fetchCreatorCandidates(
        gameQuery,
        gRes?.data ?? [],
        grp.name || authorQuery,
      );
      combined.push(...groupCandidates);
    }

    const deduped = new Map<number, RobloxGameMatch>();
    for (const item of combined) {
      if (!deduped.has(item.universeId)) deduped.set(item.universeId, item);
    }
    const candidates = Array.from(deduped.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_CANDIDATES);

    if (candidates.length > 0) {
      if (candidates[0].score >= AUTHOR_MATCH_THRESHOLD) {
        return {
          result: {
            matched: candidates[0],
            candidates,
            confidence: candidates[0].score >= 0.8 ? 'high' : 'medium',
          },
          fallbackCandidates,
        };
      }
      for (const c of candidates) {
        if (!fallbackCandidates.some((f) => f.universeId === c.universeId)) {
          fallbackCandidates.push(c);
        }
      }
    }
  }

  return { result: null, fallbackCandidates };
}

export async function searchRobloxGames(query: string): Promise<RobloxSearchResult> {
  const cleaned = query.trim();
  if (!cleaned) {
    return { matched: null, candidates: [], confidence: 'none' };
  }

  const cacheKey = cleaned.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  try {
    const placeId = extractPlaceId(cleaned);
    let result: RobloxSearchResult;

    if (placeId) {
      result = await lookupByPlaceId(placeId);
    } else {
      const parsed = parseGameAndAuthor(cleaned);
      let authorFallbackCandidates: RobloxGameMatch[] = [];
      let authorResult: RobloxSearchResult | null = null;

      if (parsed) {
        const lookup = await lookupByGameAndAuthor(parsed.gameQuery, parsed.authorQuery);
        authorResult = lookup.result;
        authorFallbackCandidates = lookup.fallbackCandidates;
      }

      if (authorResult) {
        result = authorResult;
      } else {
        const url =
          `https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(cleaned)}` +
          `&sessionId=${crypto.randomUUID()}&pageType=all`;
        const data = await fetchJson<OmniSearchResponse>(url);

        if (!data) {
          return {
            matched: null,
            candidates: authorFallbackCandidates.slice(0, MAX_CANDIDATES),
            confidence: 'none',
          };
        }

        const rawGames = (data.searchResults ?? [])
          .filter((group) => group.contentGroupType === 'Game')
          .flatMap((group) => group.contents ?? []);

        const deduped = new Map<number, RobloxGameMatch & { rankScore: number }>();
        for (const g of rawGames) {
          const universeId = Number(g.universeId);
          const rootPlaceId = Number(g.rootPlaceId);
          const name = typeof g.name === 'string' ? g.name.trim() : '';
          if (!universeId || !rootPlaceId || !name || deduped.has(universeId)) continue;

          const score = scoreTitleMatch(cleaned, name);
          const playerCount = typeof g.playerCount === 'number' ? g.playerCount : 0;
          const popTieBreak = Math.min(0.06, Math.log10(playerCount + 1) * 0.012);

          deduped.set(universeId, {
            universeId,
            rootPlaceId,
            name,
            iconUrl: null,
            playerCount: typeof g.playerCount === 'number' ? g.playerCount : undefined,
            creatorName: g.creatorName?.trim() || undefined,
            url: buildGameUrl(rootPlaceId),
            score,
            rankScore: score + popTieBreak,
          });
        }

        const top = Array.from(deduped.values())
          .sort((a, b) => b.rankScore - a.rankScore)
          .slice(0, MAX_CANDIDATES);

        const icons = await fetchIconsMap(top.map((item) => item.universeId));
        const omniCandidates: RobloxGameMatch[] = top.map(({ rankScore: _rank, ...item }) => ({
          ...item,
          iconUrl: icons.get(item.universeId) ?? null,
        }));

        const best = omniCandidates[0] ?? null;
        if (best && best.score >= HIGH_MATCH_THRESHOLD) {
          result = { matched: best, candidates: omniCandidates, confidence: 'high' };
        } else if (best && best.score >= AUTO_MATCH_THRESHOLD) {
          result = { matched: best, candidates: omniCandidates, confidence: 'medium' };
        } else {
          const merged = [...authorFallbackCandidates];
          for (const c of omniCandidates) {
            if (!merged.some((m) => m.universeId === c.universeId)) merged.push(c);
          }
          result = { matched: null, candidates: merged.slice(0, MAX_CANDIDATES), confidence: 'none' };
        }
      }
    }

    searchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
    return result;
  } catch {
    return { matched: null, candidates: [], confidence: 'none' };
  }
}

interface PagedSessionCache {
  expiresAt: number;
  query: string;
  sessionId: string;
  items: RobloxGameMatch[];
  seenUniverseIds: Set<number>;
  nextPageToken: string | null;
  exhausted: boolean;
}

const pagedSessions = new Map<string, PagedSessionCache>();
const MAX_PAGED_SESSIONS = 40;

function prunePagedSessions(): void {
  const now = Date.now();
  for (const [key, sess] of pagedSessions.entries()) {
    if (sess.expiresAt <= now) pagedSessions.delete(key);
  }
  while (pagedSessions.size > MAX_PAGED_SESSIONS) {
    const oldest = pagedSessions.keys().next().value;
    if (oldest) pagedSessions.delete(oldest);
    else break;
  }
}

async function fetchOmniBatch(
  query: string,
  sessionId: string,
  pageToken: string | null,
): Promise<{ games: RobloxGameMatch[]; nextPageToken: string | null }> {
  const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
  const url =
    `https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(query)}` +
    `&sessionId=${encodeURIComponent(sessionId)}&pageType=all${tokenParam}`;
  const data = await fetchJson<OmniSearchResponse>(url);
  if (!data) {
    return { games: [], nextPageToken: null };
  }

  const rawGames = (data.searchResults ?? [])
    .filter((group) => group.contentGroupType === 'Game')
    .flatMap((group) => group.contents ?? []);

  const games: RobloxGameMatch[] = [];
  const seen = new Set<number>();
  for (const g of rawGames) {
    const universeId = Number(g.universeId);
    const rootPlaceId = Number(g.rootPlaceId);
    const name = typeof g.name === 'string' ? g.name.trim() : '';
    if (!universeId || !rootPlaceId || !name || seen.has(universeId)) continue;
    seen.add(universeId);

    games.push({
      universeId,
      rootPlaceId,
      name,
      iconUrl: null,
      playerCount: typeof g.playerCount === 'number' ? g.playerCount : undefined,
      creatorName: g.creatorName?.trim() || undefined,
      url: buildGameUrl(rootPlaceId),
      score: scoreTitleMatch(query, name),
    });
  }

  const nextToken =
    typeof data.nextPageToken === 'string' && data.nextPageToken.trim().length > 0
      ? data.nextPageToken.trim()
      : null;

  return { games, nextPageToken: nextToken };
}

export async function searchRobloxGamesPaged(
  query: string,
  options: { page?: number; pageSize?: number; sessionId?: string } = {},
): Promise<RobloxPagedSearchResult> {
  const cleaned = query.trim();
  const page = Math.max(0, Math.floor(Number(options.page) || 0));
  const pageSize = Math.max(1, Math.min(20, Math.floor(Number(options.pageSize) || MAX_CANDIDATES)));
  const fallbackSessionId = (options.sessionId || '').trim() || crypto.randomUUID();

  if (!cleaned) {
    return {
      candidates: [],
      page: 0,
      pageSize,
      hasNext: false,
      hasPrev: false,
      nextPageToken: null,
      sessionId: fallbackSessionId,
    };
  }

  const placeId = extractPlaceId(cleaned);
  if (placeId) {
    const res = await lookupByPlaceId(placeId);
    return {
      candidates: page === 0 ? res.candidates : [],
      page,
      pageSize,
      hasNext: false,
      hasPrev: page > 0,
      nextPageToken: null,
      sessionId: fallbackSessionId,
    };
  }

  const parsed = parseGameAndAuthor(cleaned);
  if (parsed) {
    const lookup = await lookupByGameAndAuthor(parsed.gameQuery, parsed.authorQuery);
    const list = lookup.result?.candidates ?? lookup.fallbackCandidates;
    if (list.length > 0) {
      const start = page * pageSize;
      const slice = list.slice(start, start + pageSize);
      return {
        candidates: slice,
        page,
        pageSize,
        hasNext: start + pageSize < list.length,
        hasPrev: page > 0,
        nextPageToken: null,
        sessionId: fallbackSessionId,
      };
    }
  }

  prunePagedSessions();
  const cacheKey = `${cleaned.toLowerCase()}::${fallbackSessionId}`;
  let session = pagedSessions.get(cacheKey);
  if (!session || session.expiresAt <= Date.now()) {
    session = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      query: cleaned,
      sessionId: fallbackSessionId,
      items: [],
      seenUniverseIds: new Set<number>(),
      nextPageToken: null,
      exhausted: false,
    };
    pagedSessions.set(cacheKey, session);
  } else {
    session.expiresAt = Date.now() + CACHE_TTL_MS;
  }

  const neededCount = (page + 1) * pageSize + 1;
  let safetyBatches = 0;

  while (session.items.length < neededCount && !session.exhausted && safetyBatches < 3) {
    const isFirstBatch = session.items.length === 0 && session.nextPageToken === null;
    if (!isFirstBatch && !session.nextPageToken) {
      session.exhausted = true;
      break;
    }

    safetyBatches++;
    const batch = await fetchOmniBatch(cleaned, session.sessionId, isFirstBatch ? null : session.nextPageToken);
    let added = 0;
    for (const g of batch.games) {
      if (session.seenUniverseIds.has(g.universeId)) continue;
      session.seenUniverseIds.add(g.universeId);
      session.items.push(g);
      added++;
    }
    session.nextPageToken = batch.nextPageToken;
    if (!batch.nextPageToken || added === 0) {
      session.exhausted = true;
    }
  }

  const start = page * pageSize;
  const pageItems = session.items.slice(start, start + pageSize);

  const missingIcons = pageItems.filter((item) => !item.iconUrl).map((item) => item.universeId);
  if (missingIcons.length > 0) {
    const icons = await fetchIconsMap(missingIcons);
    for (const item of pageItems) {
      if (!item.iconUrl) {
        item.iconUrl = icons.get(item.universeId) ?? null;
      }
    }
  }

  const hasNext = start + pageSize < session.items.length || (!session.exhausted && Boolean(session.nextPageToken));

  return {
    candidates: pageItems,
    page,
    pageSize,
    hasNext,
    hasPrev: page > 0,
    nextPageToken: session.nextPageToken,
    sessionId: session.sessionId,
  };
}
