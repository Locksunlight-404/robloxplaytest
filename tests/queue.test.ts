import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { isHereCommand, isSameSubmitter, parsePlayCommand } from '../server/commands.js';
import { QueueStore } from '../server/queueStore.js';
import { extractPlaceId, extractPlaceIdFromFollowUp, parseGameAndAuthor, scoreTitleMatch } from '../server/roblox.js';
import type { RobloxGameMatch, RobloxLookupFn, Submitter } from '../server/types.js';

const tempDirs: string[] = [];

function makeTempDataFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-roblox-queue-'));
  tempDirs.push(dir);
  return path.join(dir, 'state.json');
}

function makeUser(uniqueId: string, userId = ''): Submitter {
  return { userId, uniqueId, nickname: uniqueId };
}

function makeGame(name: string, universeId: number, rootPlaceId: number): RobloxGameMatch {
  return {
    universeId,
    rootPlaceId,
    name,
    iconUrl: `https://tr.rbxcdn.com/fake-${universeId}/512/512/Image/Png`,
    playerCount: 1234,
    creatorName: 'TestDev',
    url: `https://www.roblox.com/games/${rootPlaceId}`,
    score: 0.95,
  };
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('commands', () => {
  it('parses !play commands accurately', () => {
    assert.equal(parsePlayCommand('!play Dyno Drive'), 'Dyno Drive');
    assert.equal(parsePlayCommand('  !PLAY   Brookhaven   RP  '), 'Brookhaven RP');
    assert.equal(parsePlayCommand('!play'), null);
    assert.equal(parsePlayCommand('!play    '), null);
    assert.equal(parsePlayCommand('hello !play Doors'), null);
    assert.equal(parsePlayCommand('?req Doors', '?req'), 'Doors');
  });

  it('matches !here commands without false positives', () => {
    assert.equal(isHereCommand('!here'), true);
    assert.equal(isHereCommand('  !HERE! '), true);
    assert.equal(isHereCommand('!here I am watching'), true);
    assert.equal(isHereCommand('!here?'), true);
    assert.equal(isHereCommand('!hereby'), false);
    assert.equal(isHereCommand('hello everyone'), false);
    assert.equal(isHereCommand('!ready', '!ready'), true);
  });

  it('matches submitter by userId or normalized handle', () => {
    assert.equal(isSameSubmitter(makeUser('Alice', '100'), makeUser('alice_new', '100')), true);
    assert.equal(isSameSubmitter(makeUser('Alice', '100'), makeUser('Alice', '200')), false);
    assert.equal(isSameSubmitter(makeUser('@Alice'), makeUser('alice')), true);
    assert.equal(isSameSubmitter(makeUser('alice'), makeUser('bob')), false);
  });
});

describe('roblox helpers', () => {
  it('extracts Roblox place IDs from URLs and raw IDs', () => {
    assert.equal(
      extractPlaceId('https://www.roblox.com/games/4924922222/Brookhaven-RP'),
      4924922222,
    );
    assert.equal(
      extractPlaceId('https://create.roblox.com/dashboard/creations/experiences/10792915337/overview'),
      10792915337,
    );
    assert.equal(extractPlaceId('4924922222'), 4924922222);
    assert.equal(extractPlaceId('10792915337'), 10792915337);
    assert.equal(extractPlaceId('My Game 123456789'), 123456789);
    assert.equal(extractPlaceId('Dyno Drive'), null);
  });

  it('extracts place IDs from follow-up chat messages including trailing ? and embedded IDs', () => {
    assert.equal(
      extractPlaceIdFromFollowUp('https://www.roblox.com/games/117343815060708/Dino-Drive?'),
      117343815060708,
    );
    assert.equal(extractPlaceIdFromFollowUp('117343815060708'), 117343815060708);
    assert.equal(extractPlaceIdFromFollowUp('my id is 117343815060708 thanks!'), 117343815060708);
    assert.equal(extractPlaceIdFromFollowUp('released in 2026'), null);
  });

  it('parses Game - Author and Game by Author queries safely', () => {
    assert.deepEqual(parseGameAndAuthor('dyno drive - locksunlight'), {
      gameQuery: 'dyno drive',
      authorQuery: 'locksunlight',
    });
    assert.deepEqual(parseGameAndAuthor('dyno drive - @Locksunlight'), {
      gameQuery: 'dyno drive',
      authorQuery: 'Locksunlight',
    });
    assert.deepEqual(parseGameAndAuthor('dino drive by locksunlight'), {
      gameQuery: 'dino drive',
      authorQuery: 'locksunlight',
    });
    assert.equal(parseGameAndAuthor('Spider-Man'), null);
    assert.equal(parseGameAndAuthor('Brookhaven'), null);
  });

  it('scores title matches well and rejects unrelated games', () => {
    assert.ok(scoreTitleMatch('Brookhaven', 'Brookhaven 🎁RP') >= 0.9);
    assert.ok(scoreTitleMatch('Adopt Me', '[🎄] Adopt Me!') >= 0.8);
    assert.ok(scoreTitleMatch('Doors', 'DOORS 👁️') >= 0.9);
    assert.ok(scoreTitleMatch('Dyno Drive', 'Dino Drive') >= 0.55);
    assert.ok(scoreTitleMatch('Dyno Drive', 'Truck Driver') < 0.55);
    assert.ok(scoreTitleMatch('Dyno Drive', 'Drive An Uber [🎁]') < 0.55);
  });
});

describe('QueueStore', () => {
  it('runs the full !play -> activate -> !here -> next flow and resolves Roblox metadata', async () => {
    const fakeLookup: RobloxLookupFn = async (q) => {
      await delay(15);
      if (q.toLowerCase().includes('brookhaven')) {
        const g = makeGame('Brookhaven 🎁RP', 1686885941, 4924922222);
        return { matched: g, candidates: [g], confidence: 'exact' };
      }
      return { matched: null, candidates: [], confidence: 'none' };
    };

    const dataFile = makeTempDataFile();
    const store = new QueueStore({ dataFilePath: dataFile, robloxLookup: fakeLookup });
    try {
      const u1 = makeUser('alice', 'u1');
      const u2 = makeUser('bob', 'u2');

      const r1 = store.handleChatMessage(u1, '!play Brookhaven');
      assert.equal(r1.action, 'enqueued');
      const r2 = store.handleChatMessage(u2, '!play Dyno Drive');
      assert.equal(r2.action, 'enqueued');

      // Activate before async lookup finishes to verify race safety.
      const activated = store.activateItem(r1.item!.id);
      assert.equal(activated?.status, 'waiting_here');
      assert.ok(activated?.timerEndsAt && activated.timerEndsAt > Date.now());

      await delay(60);
      const afterLookup = store.getSnapshot();
      assert.equal(afterLookup.active?.displayTitle, 'Brookhaven 🎁RP');
      assert.equal(afterLookup.active?.lookupStatus, 'matched');
      assert.equal(afterLookup.queue[0]?.displayTitle, 'Dyno Drive');
      assert.equal(afterLookup.queue[0]?.lookupStatus, 'unmatched');

      // Wrong user typing !here must be ignored.
      const wrongHere = store.handleChatMessage(u2, '!here');
      assert.equal(wrongHere.action, 'here_ignored');
      assert.equal(store.getSnapshot().active?.status, 'waiting_here');

      // Matching user typing !here confirms!
      const okHere = store.handleChatMessage(u1, '!HERE!');
      assert.equal(okHere.action, 'confirmed');
      assert.equal(store.getSnapshot().active?.status, 'playing');
      assert.equal(store.getSnapshot().active?.timerEndsAt, undefined);

      // Next game archives active as completed and activates Dyno Drive with waiting_here.
      const next = store.nextGame();
      assert.equal(next?.displayTitle, 'Dyno Drive');
      assert.equal(next?.status, 'waiting_here');

      const snap = store.getSnapshot();
      assert.equal(snap.history.length, 1);
      assert.equal(snap.history[0]?.status, 'completed');
      assert.equal(snap.history[0]?.displayTitle, 'Brookhaven 🎁RP');
    } finally {
      store.dispose();
    }
  });

  it('enforces duplicate user policies (ignore, replace, allow)', () => {
    const noopLookup: RobloxLookupFn = async () => ({
      matched: null,
      candidates: [],
      confidence: 'none',
    });
    const store = new QueueStore({ dataFilePath: makeTempDataFile(), robloxLookup: noopLookup });
    try {
      const u1 = makeUser('sam', 's1');

      // Default: ignore
      store.handleChatMessage(u1, '!play Game One');
      const dupIgnored = store.handleChatMessage(u1, '!play Game Two');
      assert.equal(dupIgnored.action, 'duplicate_ignored');
      assert.equal(store.getSnapshot().queue.length, 1);
      assert.equal(store.getSnapshot().queue[0]?.rawQuery, 'Game One');

      // Replace
      store.updateSettings({ duplicateUserPolicy: 'replace' });
      const replaced = store.handleChatMessage(u1, '!play Game Two');
      assert.equal(replaced.action, 'replaced');
      assert.equal(store.getSnapshot().queue.length, 1);
      assert.equal(store.getSnapshot().queue[0]?.rawQuery, 'Game Two');

      // Allow
      store.updateSettings({ duplicateUserPolicy: 'allow' });
      const allowed = store.handleChatMessage(u1, '!play Game Three');
      assert.equal(allowed.action, 'enqueued');
      assert.equal(store.getSnapshot().queue.length, 2);
    } finally {
      store.dispose();
    }
  });

  it('times out after confirmSeconds, supports retry and next/skip, and returns waiting item when switching', async () => {
    const noopLookup: RobloxLookupFn = async () => ({
      matched: null,
      candidates: [],
      confidence: 'none',
    });
    const store = new QueueStore({ dataFilePath: makeTempDataFile(), robloxLookup: noopLookup });
    try {
      store.updateSettings({ confirmSeconds: 1 });
      const u1 = makeUser('first', '1');
      const u2 = makeUser('second', '2');

      const a = store.handleChatMessage(u1, '!play First Game').item!;
      const b = store.handleChatMessage(u2, '!play Second Game').item!;

      store.activateItem(a.id);
      assert.equal(store.getSnapshot().active?.id, a.id);

      // Clicking B while A is waiting_here returns A to front of queue safely.
      store.activateItem(b.id);
      assert.equal(store.getSnapshot().active?.id, b.id);
      assert.equal(store.getSnapshot().queue[0]?.id, a.id);
      assert.equal(store.getSnapshot().queue[0]?.status, 'queued');

      // Wait for 1s timer to expire.
      await delay(1150);
      assert.equal(store.getSnapshot().active?.status, 'timed_out');

      // Retry starts a fresh timer.
      store.retryActiveTimer();
      assert.equal(store.getSnapshot().active?.status, 'waiting_here');
      assert.ok(store.getSnapshot().active?.timerEndsAt);

      // Next skips waiting_here active item into history and starts First Game.
      store.nextGame();
      const snap = store.getSnapshot();
      assert.equal(snap.active?.id, a.id);
      assert.equal(snap.history[0]?.id, b.id);
      assert.equal(snap.history[0]?.status, 'skipped');
    } finally {
      store.dispose();
    }
  });

  it('persists queue, active, history, and settings to disk and reloads cleanly', () => {
    const dataFile = makeTempDataFile();
    const noopLookup: RobloxLookupFn = async () => ({
      matched: null,
      candidates: [],
      confidence: 'none',
    });

    const store1 = new QueueStore({ dataFilePath: dataFile, robloxLookup: noopLookup });
    assert.equal(store1.getSnapshot().settings.confirmSeconds, 20);
    store1.updateSettings({ confirmSeconds: 25, playCommand: '!add' });
    const item = store1.handleChatMessage(makeUser('nova', 'n1'), '!add Super Obby').item!;
    store1.activateItem(item.id);
    store1.handleChatMessage(makeUser('nova', 'n1'), '!here');
    store1.handleChatMessage(makeUser('kai', 'k1'), '!add Drift Kings');
    store1.dispose();

    const store2 = new QueueStore({ dataFilePath: dataFile, robloxLookup: noopLookup });
    try {
      const snap = store2.getSnapshot();
      assert.equal(snap.settings.confirmSeconds, 25);
      assert.equal(snap.settings.playCommand, '!add');
      assert.equal(snap.active?.rawQuery, 'Super Obby');
      assert.equal(snap.active?.status, 'playing');
      assert.equal(snap.queue.length, 1);
      assert.equal(snap.queue[0]?.rawQuery, 'Drift Kings');
    } finally {
      store2.dispose();
    }
  });

  it('prompts for a Roblox URL when unmatched and updates in place on same-user follow-up', async () => {
    const fakeLookup: RobloxLookupFn = async (q) => {
      if (q === '117343815060708') {
        const g = makeGame('Dino Drive', 10792915337, 117343815060708);
        return { matched: g, candidates: [g], confidence: 'exact' };
      }
      return { matched: null, candidates: [], confidence: 'none' };
    };

    const store = new QueueStore({ dataFilePath: makeTempDataFile(), robloxLookup: fakeLookup });
    try {
      const u1 = makeUser('tester1', 'u1');
      const u2 = makeUser('tester2', 'u2');

      store.handleChatMessage(u1, '!play Dyno Drive');
      store.handleChatMessage(u2, '!play Another Unmatched');
      await delay(30);

      // Should log a system prompt asking @tester1 for the Roblox URL/ID.
      const afterMiss = store.getSnapshot();
      assert.equal(afterMiss.queue[0]?.lookupStatus, 'unmatched');
      assert.ok(
        afterMiss.chat.some(
          (m) => m.kind === 'system' && m.text.includes('@tester1') && /roblox link|place id/i.test(m.text),
        ),
      );

      // A different user pasting a URL must NOT alter tester1's unmatched item.
      const other = store.handleChatMessage(
        makeUser('bystander', 'u9'),
        'https://www.roblox.com/games/117343815060708/Dino-Drive?',
      );
      assert.notEqual(other.action, 'updated_from_url');
      assert.equal(store.getSnapshot().queue[0]?.lookupStatus, 'unmatched');

      // Same user pasting the URL (even without !play and with duplicateUserPolicy: 'ignore')
      // updates their existing queue slot #1 in place!
      const reply = store.handleChatMessage(
        u1,
        'https://www.roblox.com/games/117343815060708/Dino-Drive?',
      );
      assert.equal(reply.action, 'updated_from_url');
      await delay(30);

      const finalSnap = store.getSnapshot();
      assert.equal(finalSnap.queue.length, 2); // bystander's plain chat didn't add, tester1 stayed in #1
      assert.equal(finalSnap.queue[0]?.displayTitle, 'Dino Drive');
      assert.equal(finalSnap.queue[0]?.lookupStatus, 'matched');
      assert.equal(finalSnap.queue[0]?.robloxGame?.rootPlaceId, 117343815060708);
      assert.ok(
        finalSnap.chat.some((m) => m.kind === 'system' && m.text.includes('Matched @tester1')),
      );
    } finally {
      store.dispose();
    }
  });

  it('upgrades an unmatched queue item in place when the same user follows up with !play Game - Author', async () => {
    const fakeLookup: RobloxLookupFn = async (q) => {
      if (q.toLowerCase() === 'dyno drive - locksunlight') {
        const g = makeGame('Dino Drive', 10792915337, 117343815060708);
        return { matched: g, candidates: [g], confidence: 'medium' };
      }
      return { matched: null, candidates: [], confidence: 'none' };
    };

    const store = new QueueStore({ dataFilePath: makeTempDataFile(), robloxLookup: fakeLookup });
    try {
      const u1 = makeUser('tester1', 'u1');
      store.handleChatMessage(u1, '!play Dyno Drive');
      await delay(30);
      assert.equal(store.getSnapshot().queue[0]?.lookupStatus, 'unmatched');

      const followUp = store.handleChatMessage(u1, '!play dyno drive - locksunlight');
      assert.equal(followUp.action, 'updated_from_url');
      await delay(30);

      const snap = store.getSnapshot();
      assert.equal(snap.queue.length, 1);
      assert.equal(snap.queue[0]?.displayTitle, 'Dino Drive');
      assert.equal(snap.queue[0]?.lookupStatus, 'matched');
    } finally {
      store.dispose();
    }
  });

  it('pauses new !play entries while allowing !here, URL follow-ups, and persists pause state', async () => {
    const dataFile = makeTempDataFile();
    const fakeLookup: RobloxLookupFn = async (q) => {
      if (q === '117343815060708') {
        const g = makeGame('Dino Drive', 10792915337, 117343815060708);
        return { matched: g, candidates: [g], confidence: 'exact' };
      }
      if (q.toLowerCase().includes('brookhaven')) {
        const g = makeGame('Brookhaven 🎁RP', 1686885941, 4924922222);
        return { matched: g, candidates: [g], confidence: 'exact' };
      }
      return { matched: null, candidates: [], confidence: 'none' };
    };

    const store1 = new QueueStore({ dataFilePath: dataFile, robloxLookup: fakeLookup });
    try {
      const u1 = makeUser('alice', 'u1');
      const u2 = makeUser('bob', 'u2');
      const u3 = makeUser('carol', 'u3');

      const g1 = store1.handleChatMessage(u1, '!play Brookhaven').item!;
      store1.handleChatMessage(u2, '!play Dyno Drive');
      await delay(30);

      store1.activateItem(g1.id);
      store1.setQueuePaused(true, 'Last 2 games!');

      // New !play submission is blocked while paused.
      const blocked = store1.handleChatMessage(u3, '!play Doors');
      assert.equal(blocked.action, 'queue_paused');
      assert.equal(store1.getSnapshot().queue.length, 1);

      // Active submitter can still type !here while paused.
      const here = store1.handleChatMessage(u1, '!here');
      assert.equal(here.action, 'confirmed');
      assert.equal(store1.getSnapshot().active?.status, 'playing');

      // Already-queued unmatched viewer can still paste their Roblox URL while paused.
      const followUp = store1.handleChatMessage(
        u2,
        'https://www.roblox.com/games/117343815060708/Dino-Drive?',
      );
      assert.equal(followUp.action, 'updated_from_url');
      await delay(30);
      assert.equal(store1.getSnapshot().queue[0]?.displayTitle, 'Dino Drive');
    } finally {
      store1.dispose();
    }

    // Pause state & note persist to disk.
    const store2 = new QueueStore({ dataFilePath: dataFile, robloxLookup: fakeLookup });
    try {
      const reloaded = store2.getSnapshot();
      assert.equal(reloaded.settings.queuePaused, true);
      assert.equal(reloaded.settings.queuePauseNote, 'Last 2 games!');

      // Resume allows new !play entries again.
      store2.setQueuePaused(false);
      const added = store2.handleChatMessage(makeUser('carol', 'u3'), '!play Doors');
      assert.equal(added.action, 'enqueued');
      assert.equal(store2.getSnapshot().queue.length, 2);
    } finally {
      store2.dispose();
    }
  });

  it('sanitizes and persists autoScrollIntervalSec (default 15, 0 = off, clamps 3..120)', () => {
    const dataFile = makeTempDataFile();
    const noopLookup: RobloxLookupFn = async () => ({
      matched: null,
      candidates: [],
      confidence: 'none',
    });

    const store1 = new QueueStore({ dataFilePath: dataFile, robloxLookup: noopLookup });
    assert.equal(store1.getSnapshot().settings.autoScrollIntervalSec, 15);
    assert.equal(store1.updateSettings({ autoScrollIntervalSec: 1 }).autoScrollIntervalSec, 3);
    assert.equal(store1.updateSettings({ autoScrollIntervalSec: 999 }).autoScrollIntervalSec, 120);
    assert.equal(store1.updateSettings({ autoScrollIntervalSec: 0 }).autoScrollIntervalSec, 0);
    assert.equal(store1.updateSettings({ autoScrollIntervalSec: 20 }).autoScrollIntervalSec, 20);
    store1.dispose();

    const store2 = new QueueStore({ dataFilePath: dataFile, robloxLookup: noopLookup });
    try {
      assert.equal(store2.getSnapshot().settings.autoScrollIntervalSec, 20);
    } finally {
      store2.dispose();
    }
  });

  it('prevents duplicate games across chat submissions, requeueFromHistory, and async Roblox resolution', async () => {
    const fakeLookup: RobloxLookupFn = async (q) => {
      await delay(15);
      if (q.toLowerCase().includes('brookhaven') || q === '4924922222') {
        const g = makeGame('Brookhaven 🎁RP', 1686885941, 4924922222);
        return { matched: g, candidates: [g], confidence: 'exact' };
      }
      if (q.toLowerCase().includes('build an ai')) {
        const g = makeGame('[UPD! 🚀] Build an AI', 999001, 888001);
        return { matched: g, candidates: [g], confidence: 'high' };
      }
      return { matched: null, candidates: [], confidence: 'none' };
    };

    const store = new QueueStore({ dataFilePath: makeTempDataFile(), robloxLookup: fakeLookup });
    try {
      // 1. Different users submitting the same normalized game name are blocked.
      const first = store.handleChatMessage(makeUser('u1', '1'), '!play [UPD! 🚀] Build an AI');
      assert.equal(first.action, 'enqueued');
      const dupTitle = store.handleChatMessage(makeUser('u2', '2'), '!play build an ai');
      assert.equal(dupTitle.action, 'duplicate_game');
      assert.equal(store.getSnapshot().queue.length, 1);

      // 2. Async resolution deduplicates different text inputs matching the same universeId.
      store.handleChatMessage(makeUser('u3', '3'), '!play Brookhaven');
      store.handleChatMessage(makeUser('u4', '4'), '!play 4924922222');
      await delay(80);
      assert.equal(store.getSnapshot().queue.length, 2);

      // 3. Re-queue from History succeeds once, then rejects while active or queued.
      store.activateItem(first.item!.id);
      store.finishActive();
      const histId = store.getSnapshot().history[0]!.id;
      const req1 = store.requeueFromHistory(histId);
      assert.equal(req1.ok, true);
      const req2 = store.requeueFromHistory(histId);
      assert.equal(req2.ok, false);
      if (!req2.ok) assert.equal(req2.reason, 'already_queued');
    } finally {
      store.dispose();
    }
  });

  it('queues Dino Drive by Locksunlight with auto-approved !here after 20th game played and once per week thereafter', async () => {
    const dataFile = makeTempDataFile();
    const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    let fakeNow = Date.UTC(2026, 0, 1, 12, 0, 0);

    const fakeLookup: RobloxLookupFn = async (q) => {
      if (q.includes('117343815060708')) {
        const g = makeGame('Dino Drive', 10792915337, 117343815060708);
        return { matched: g, candidates: [g], confidence: 'exact' };
      }
      return { matched: null, candidates: [], confidence: 'none' };
    };

    const store1 = new QueueStore({
      dataFilePath: dataFile,
      robloxLookup: fakeLookup,
      featuredMinUses: 20,
      featuredCooldownMs: ONE_WEEK_MS,
      nowFn: () => fakeNow,
    });

    const playOneGame = (n: number) => {
      const u = makeUser(`player${n}`, `uid-${n}`);
      const res = store1.handleChatMessage(u, `!play Test Game ${n}`);
      assert.equal(res.action, 'enqueued');
      store1.activateItem(res.item!.id);
      store1.handleChatMessage(u, '!here');
      store1.finishActive();
    };

    try {
      // First 19 completed games should NOT enqueue Dino Drive yet.
      for (let i = 1; i <= 19; i++) {
        playOneGame(i);
      }
      assert.equal(store1.getSnapshot().queue.length, 0);

      // 20th completed game automatically enqueues Dino Drive by Locksunlight.
      playOneGame(20);
      await delay(30);

      const snap20 = store1.getSnapshot();
      assert.equal(snap20.queue.length, 1);
      const dino = snap20.queue[0]!;
      assert.equal(dino.displayTitle, 'Dino Drive');
      assert.equal(dino.submitter.uniqueId, 'Locksunlight');
      assert.equal(dino.featured, true);
      assert.equal(dino.autoConfirmHere, true);
      assert.equal(dino.robloxGame?.rootPlaceId, 117343815060708);

      // Activating Dino Drive auto-approves !here immediately (no waiting_here timer).
      const activated = store1.activateItem(dino.id);
      assert.equal(activated?.status, 'playing');
      assert.ok(activated?.confirmedAt);
      assert.equal(activated?.timerEndsAt, undefined);
      store1.finishActive();

      // Completing another game 3 days later should NOT re-enqueue yet.
      fakeNow += 3 * 24 * 60 * 60 * 1000;
      playOneGame(21);
      assert.equal(store1.getSnapshot().queue.length, 0);

      // Clearing history/queue preserves usage metrics on disk.
      store1.clearScope('history');
    } finally {
      store1.dispose();
    }

    // Reload from disk and advance past 7 days: next completed game re-enqueues Dino Drive.
    fakeNow += 5 * 24 * 60 * 60 * 1000; // now 8 days after first trigger
    const store2 = new QueueStore({
      dataFilePath: dataFile,
      robloxLookup: fakeLookup,
      featuredMinUses: 20,
      featuredCooldownMs: ONE_WEEK_MS,
      nowFn: () => fakeNow,
    });
    try {
      const u = makeUser('player22', 'uid-22');
      const res = store2.handleChatMessage(u, '!play Test Game 22');
      store2.activateItem(res.item!.id);
      store2.handleChatMessage(u, '!here');
      store2.finishActive();
      await delay(30);

      const snapWeekly = store2.getSnapshot();
      assert.equal(snapWeekly.queue.length, 1);
      assert.equal(snapWeekly.queue[0]?.displayTitle, 'Dino Drive');
      assert.equal(snapWeekly.queue[0]?.autoConfirmHere, true);
    } finally {
      store2.dispose();
    }
  });

  it('triggers onboarding once for both fresh installs and upgraded state files without onboardingCompleted', () => {
    const fakeLookup: RobloxLookupFn = async () => ({ matched: null, candidates: [], confidence: 'none' });

    // 1. Fresh install starts with onboardingCompleted = false
    const freshFile = makeTempDataFile();
    const freshStore = new QueueStore({ dataFilePath: freshFile, robloxLookup: fakeLookup });
    try {
      assert.equal(freshStore.getSnapshot().settings.onboardingCompleted, false);
      freshStore.updateSettings({
        tiktokUsername: '@fresh_host',
        autoAdvanceOnTimeout: true,
        playCommand: '!req',
        hereCommand: '!ready',
        onboardingCompleted: true,
      });
      assert.equal(freshStore.getSnapshot().settings.onboardingCompleted, true);
    } finally {
      freshStore.dispose();
    }

    // Reloading fresh install keeps onboardingCompleted = true (never auto-shows again)
    const freshReload = new QueueStore({ dataFilePath: freshFile, robloxLookup: fakeLookup });
    try {
      const s = freshReload.getSnapshot().settings;
      assert.equal(s.onboardingCompleted, true);
      assert.equal(s.tiktokUsername, 'fresh_host');
      assert.equal(s.autoAdvanceOnTimeout, true);
      assert.equal(s.playCommand, '!req');
      assert.equal(s.hereCommand, '!ready');
    } finally {
      freshReload.dispose();
    }

    // 2. Upgraded state.json from an older version (has tiktokUsername, no onboardingCompleted field)
    const legacyFile = makeTempDataFile();
    fs.writeFileSync(
      legacyFile,
      JSON.stringify({
        queue: [],
        active: null,
        history: [],
        settings: {
          playCommand: '!play',
          hereCommand: '!here',
          confirmSeconds: 20,
          duplicateUserPolicy: 'ignore',
          autoAdvanceOnTimeout: false,
          soundEnabled: true,
          autoScrollIntervalSec: 15,
          queuePaused: false,
          queuePauseNote: '',
          tiktokUsername: 'existing_streamer',
          eulerApiKey: '',
        },
      }),
      'utf8',
    );

    const upgradedStore = new QueueStore({ dataFilePath: legacyFile, robloxLookup: fakeLookup });
    try {
      const s = upgradedStore.getSnapshot().settings;
      assert.equal(s.tiktokUsername, 'existing_streamer');
      // Must be false so upgraded users also see the guide once
      assert.equal(s.onboardingCompleted, false);
      upgradedStore.updateSettings({ onboardingCompleted: true });
    } finally {
      upgradedStore.dispose();
    }

    // After completing once, subsequent launches stay completed
    const upgradedReload = new QueueStore({ dataFilePath: legacyFile, robloxLookup: fakeLookup });
    try {
      assert.equal(upgradedReload.getSnapshot().settings.onboardingCompleted, true);
      assert.equal(upgradedReload.getSnapshot().settings.tiktokUsername, 'existing_streamer');
    } finally {
      upgradedReload.dispose();
    }
  });

  it('bumps queued games by TikTok gift diamond weight, handles pre-queue gifts, and logs gift bumps', async () => {
    const fakeLookup: RobloxLookupFn = async (q) => {
      await delay(10);
      if (q.toLowerCase().includes('arsenal')) {
        const g = makeGame('Arsenal Reloaded', 111958650, 286090429);
        return { matched: g, candidates: [g], confidence: 'exact' };
      }
      return { matched: null, candidates: [], confidence: 'none' };
    };

    const dataFile = makeTempDataFile();
    const store = new QueueStore({ dataFilePath: dataFile, robloxLookup: fakeLookup });
    try {
      const alice = makeUser('alice', 'u-alice');
      const bob = makeUser('bob', 'u-bob');
      const charlie = makeUser('charlie', 'u-charlie');
      const dana = makeUser('dana', 'u-dana');

      store.handleChatMessage(alice, '!play Brookhaven');
      store.handleChatMessage(bob, '!play Doors');
      store.handleChatMessage(charlie, '!play Adopt Me');

      // Default giftBumpEnabled = false -> gift logged in chat, queue untouched
      const disabledRes = store.handleGift({
        sender: charlie,
        giftName: 'Rose',
        giftCount: 1,
        unitDiamonds: 1,
        totalDiamonds: 1,
      });
      assert.equal(disabledRes.action, 'disabled');
      assert.deepEqual(
        store.getSnapshot().queue.map((i) => i.submitter.uniqueId),
        ['alice', 'bob', 'charlie'],
      );
      assert.equal(store.getSnapshot().gifts.length, 0);

      // Enable gift bumps
      store.updateSettings({ giftBumpEnabled: true });

      // Charlie sends 1 Rose (1 diamond) -> bumps to #1
      const r1 = store.handleGift({
        sender: charlie,
        giftName: 'Rose',
        giftCount: 1,
        unitDiamonds: 1,
        totalDiamonds: 1,
      });
      assert.equal(r1.action, 'bumped');
      assert.equal(r1.queuePosition, 1);
      assert.deepEqual(
        store.getSnapshot().queue.map((i) => i.submitter.uniqueId),
        ['charlie', 'alice', 'bob'],
      );

      // Bob sends 1 Doughnut (30 diamonds) -> overtakes Charlie to #1
      const r2 = store.handleGift({
        sender: bob,
        giftName: 'Doughnut',
        giftCount: 1,
        unitDiamonds: 30,
        totalDiamonds: 30,
      });
      assert.equal(r2.action, 'bumped');
      assert.equal(r2.queuePosition, 1);
      assert.deepEqual(
        store.getSnapshot().queue.map((i) => i.submitter.uniqueId),
        ['bob', 'charlie', 'alice'],
      );

      // Charlie stacks 50 more diamonds (total 51) -> overtakes Bob (30) to #1
      const r3 = store.handleGift({
        sender: charlie,
        giftName: 'Hand Heart',
        giftCount: 1,
        unitDiamonds: 50,
        totalDiamonds: 50,
      });
      assert.equal(r3.action, 'bumped');
      assert.equal(r3.queuePosition, 1);
      assert.equal(store.getSnapshot().queue[0]?.giftDiamonds, 51);
      assert.deepEqual(
        store.getSnapshot().queue.map((i) => i.submitter.uniqueId),
        ['charlie', 'bob', 'alice'],
      );

      // Dana gifts 1000 diamonds BEFORE typing !play -> saved as pending, then auto-bumps on !play
      const r4 = store.handleGift({
        sender: dana,
        giftName: 'Galaxy',
        giftCount: 1,
        unitDiamonds: 1000,
        totalDiamonds: 1000,
      });
      assert.equal(r4.action, 'pending');
      assert.equal(store.getSnapshot().gifts[0]?.applied, false);
      assert.equal(store.getSnapshot().gifts[0]?.gameTitle, null);

      store.handleChatMessage(dana, '!play Arsenal');
      await delay(40);

      const snap = store.getSnapshot();
      assert.deepEqual(
        snap.queue.map((i) => i.submitter.uniqueId),
        ['dana', 'charlie', 'bob', 'alice'],
      );
      assert.equal(snap.queue[0]?.giftDiamonds, 1000);
      // Pending gift record updated with resolved Roblox title!
      assert.equal(snap.gifts[0]?.applied, true);
      assert.equal(snap.gifts[0]?.gameTitle, 'Arsenal Reloaded');
      assert.equal(snap.gifts[0]?.sender.uniqueId, 'dana');
    } finally {
      store.dispose();
    }

    // Verify persistence across reload
    const reloaded = new QueueStore({ dataFilePath: dataFile, robloxLookup: fakeLookup });
    try {
      const snap = reloaded.getSnapshot();
      assert.equal(snap.settings.giftBumpEnabled, true);
      assert.equal(snap.gifts.length, 4);
      assert.equal(snap.queue[0]?.submitter.uniqueId, 'dana');
      assert.equal(snap.queue[0]?.giftDiamonds, 1000);
    } finally {
      reloaded.dispose();
    }
  });
});
