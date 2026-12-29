import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { normalizeHandle } from './commands.js';
import { QueueStore } from './queueStore.js';
import { searchRobloxGames, searchRobloxGamesPaged } from './roblox.js';
import { TikTokService } from './tiktokService.js';
import type { AppSettings, IncomingGift, RobloxGameMatch, SoundCue, Submitter } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ServerOptions {
  port?: number;
  dataFilePath?: string;
  publicDir?: string;
  onOpenOverlay?: (bg: 'dark' | 'transparent') => boolean;
}

export interface RunningServer {
  port: number;
  server: http.Server;
  store: QueueStore;
  tiktok: TikTokService;
  close: () => Promise<void>;
}

interface LanAddressInfo {
  name: string;
  address: string;
  url: string;
  score: number;
}

function getLocalLanAddresses(port: number): LanAddressInfo[] {
  const ifaces = os.networkInterfaces();
  const list: LanAddressInfo[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const addr = entry.address;
      if (!addr || addr.startsWith('169.254.')) continue;

      let score = 0;
      const lower = name.toLowerCase();
      if (/wi-?fi|wlan|wireless/i.test(lower)) score += 30;
      else if (/ethernet|en\d|eth\d/i.test(lower)) score += 25;
      if (/vethernet|wsl|hyper-v|docker|vmware|virtualbox|vbox|tailscale|zerotier|hamachi|bluetooth/i.test(lower)) {
        score -= 50;
      }
      if (addr.startsWith('192.168.')) score += 20;
      else if (addr.startsWith('10.')) score += 15;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(addr)) score += 10;

      list.push({
        name,
        address: addr,
        url: `http://${addr}:${port}/mobile`,
        score,
      });
    }
  }

  return list.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
}

function findChromiumBrowser(): string | null {
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ];
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const port = options.port ?? (Number(process.env.PORT) || 3847);
  const dataFilePath =
    options.dataFilePath ?? process.env.DATA_FILE ?? path.join(process.cwd(), 'data', 'state.json');

  // Works both from server/ (tsx dev) and dist/server/ (compiled Electron build)
  const defaultPublicDir = fs.existsSync(path.resolve(__dirname, '..', 'public'))
    ? path.resolve(__dirname, '..', 'public')
    : path.resolve(__dirname, '..', '..', 'public');
  const publicDir = options.publicDir ?? defaultPublicDir;

  const store = new QueueStore({ dataFilePath });
  const tiktok = new TikTokService();
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.use(
    express.static(publicDir, {
      etag: false,
      maxAge: 0,
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store');
      },
    }),
  );

  app.get('/overlay', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, 'overlay.html'));
  });

  app.get('/mobile', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, 'mobile.html'));
  });

  app.get('/api/network-info', async (req, res) => {
    const addresses = getLocalLanAddresses(port);
    const requestedIp = typeof req.query.ip === 'string' ? req.query.ip.trim() : '';
    const selected =
      addresses.find((a) => a.address === requestedIp) ??
      addresses[0] ?? {
        name: 'Localhost',
        address: 'localhost',
        url: `http://localhost:${port}/mobile`,
        score: 0,
      };

    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(selected.url, {
        width: 240,
        margin: 2,
        color: { dark: '#0b0e14', light: '#ffffff' },
      });
    } catch {
      qrDataUrl = '';
    }

    res.json({
      port,
      selectedAddress: selected.address,
      primaryUrl: selected.url,
      qrDataUrl,
      addresses: addresses.map(({ name, address, url }) => ({ name, address, url })),
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/state', (_req, res) => {
    res.json(store.getSnapshot());
  });

  app.post('/api/tiktok/connect', async (req, res) => {
    try {
      const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
      const cleanUsername = normalizeHandle(rawUsername);
      if (!cleanUsername) {
        res.status(400).json({ error: 'Please enter a TikTok @username.' });
        return;
      }

      const patch: Partial<AppSettings> = { tiktokUsername: cleanUsername };
      if (typeof req.body?.eulerApiKey === 'string') {
        patch.eulerApiKey = req.body.eulerApiKey;
      }
      const settings = store.updateSettings(patch);
      const status = await tiktok.connect(cleanUsername, settings.eulerApiKey);
      store.addSystemMessage(`Connected to @${cleanUsername} TikTok LIVE chat.`);
      res.json({ status, state: store.getSnapshot() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to TikTok LIVE.';
      res.status(502).json({ error: msg, status: tiktok.getStatus() });
    }
  });

  app.post('/api/tiktok/disconnect', async (_req, res) => {
    const status = await tiktok.disconnect(true);
    store.addSystemMessage('Disconnected from TikTok LIVE chat.');
    res.json({ status, state: store.getSnapshot() });
  });

  app.post('/api/simulate/chat', (req, res) => {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const comment = typeof req.body?.comment === 'string' ? req.body.comment : '';
    const uniqueId = normalizeHandle(rawUsername) || 'tester';
    const nickname =
      typeof req.body?.nickname === 'string' && req.body.nickname.trim()
        ? req.body.nickname.trim()
        : rawUsername.trim().replace(/^@+/, '') || uniqueId;

    if (!comment.trim()) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const sender: Submitter = {
      userId: `sim:${uniqueId}`,
      uniqueId,
      nickname,
    };
    const result = store.handleChatMessage(sender, comment, true);
    res.json({ result: result.action, item: result.item ?? null, state: store.getSnapshot() });
  });

  app.post('/api/simulate/gift', (req, res) => {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const uniqueId = normalizeHandle(rawUsername) || 'tester1';
    const nickname =
      typeof req.body?.nickname === 'string' && req.body.nickname.trim()
        ? req.body.nickname.trim()
        : rawUsername.trim().replace(/^@+/, '') || uniqueId;
    const giftName =
      typeof req.body?.giftName === 'string' && req.body.giftName.trim()
        ? req.body.giftName.trim()
        : 'Rose';
    const giftCount = Math.max(1, Math.round(Number(req.body?.giftCount) || 1));
    const unitDiamonds = Math.max(1, Math.round(Number(req.body?.unitDiamonds) || 1));
    const totalDiamonds = Math.max(1, Math.round(Number(req.body?.totalDiamonds) || unitDiamonds * giftCount));

    const sender: Submitter = {
      userId: `sim:${uniqueId}`,
      uniqueId,
      nickname,
    };
    const result = store.handleGift(
      { sender, giftName, giftCount, unitDiamonds, totalDiamonds },
      true,
    );
    res.json({
      result: result.action,
      item: result.item ?? null,
      record: result.record ?? null,
      queuePosition: result.queuePosition ?? null,
      state: store.getSnapshot(),
    });
  });

  app.post('/api/gifts/clear', (_req, res) => {
    store.clearGifts();
    res.json({ ok: true, state: store.getSnapshot() });
  });

  app.post('/api/queue/add', (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const rawUser = typeof req.body?.username === 'string' ? req.body.username : 'manual';
    const uniqueId = normalizeHandle(rawUser) || 'manual';
    if (!query) {
      res.status(400).json({ error: 'Game name or Roblox URL is required.' });
      return;
    }
    const sender: Submitter = {
      userId: `manual:${uniqueId}`,
      uniqueId,
      nickname: rawUser.trim().replace(/^@+/, '') || uniqueId,
    };
    const result = store.enqueueGame(query, sender, false);
    if (result.action === 'duplicate_game') {
      res.status(409).json({
        error: 'That game is already active or in the queue.',
        action: result.action,
        item: result.item ?? null,
        state: store.getSnapshot(),
      });
      return;
    }
    res.json({ action: result.action, item: result.item ?? null, state: store.getSnapshot() });
  });

  app.post('/api/queue/:id/activate', (req, res) => {
    const item = store.activateItem(req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Queued game not found.' });
      return;
    }
    res.json({ item, state: store.getSnapshot() });
  });

  app.post('/api/queue/:id/move', (req, res) => {
    const direction = req.body?.direction;
    if (direction !== 'up' && direction !== 'down' && direction !== 'top') {
      res.status(400).json({ error: 'Invalid direction.' });
      return;
    }
    const ok = store.moveQueued(req.params.id, direction);
    if (!ok) {
      res.status(404).json({ error: 'Queued game not found.' });
      return;
    }
    res.json({ ok: true, state: store.getSnapshot() });
  });

  app.post('/api/queue/:id/match', (req, res) => {
    const rawGame = req.body?.game as RobloxGameMatch | null | undefined;
    if (rawGame !== null && rawGame !== undefined) {
      if (
        typeof rawGame.universeId !== 'number' ||
        typeof rawGame.rootPlaceId !== 'number' ||
        typeof rawGame.name !== 'string'
      ) {
        res.status(400).json({ error: 'Invalid Roblox game match payload.' });
        return;
      }
    }
    const item = store.setGameMatch(req.params.id, rawGame ?? null);
    if (!item) {
      res.status(404).json({ error: 'Game item not found.' });
      return;
    }
    res.json({ item, state: store.getSnapshot() });
  });

  app.post('/api/queue/:id/ask-url', (req, res) => {
    const result = store.requestUrlForItem(req.params.id);
    if (!result) {
      res.status(404).json({ error: 'Game item not found.' });
      return;
    }
    res.json({ item: result.item, promptText: result.promptText, state: store.getSnapshot() });
  });

  app.delete('/api/queue/:id', (req, res) => {
    const ok = store.removeQueued(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Queued game not found.' });
      return;
    }
    res.json({ ok: true, state: store.getSnapshot() });
  });

  app.post('/api/active/next', (_req, res) => {
    const next = store.nextGame();
    res.json({ active: next, state: store.getSnapshot() });
  });

  app.post('/api/active/confirm', (_req, res) => {
    const active = store.confirmActiveManually();
    if (!active) {
      res.status(404).json({ error: 'No active game.' });
      return;
    }
    res.json({ active, state: store.getSnapshot() });
  });

  app.post('/api/active/retry', (_req, res) => {
    const active = store.retryActiveTimer();
    if (!active) {
      res.status(404).json({ error: 'No active game.' });
      return;
    }
    res.json({ active, state: store.getSnapshot() });
  });

  app.post('/api/active/finish', (_req, res) => {
    const ok = store.finishActive();
    if (!ok) {
      res.status(404).json({ error: 'No active game.' });
      return;
    }
    res.json({ ok: true, state: store.getSnapshot() });
  });

  app.post('/api/active/move-to-back', (req, res) => {
    const advance = req.body?.advance !== false;
    const active = store.moveActiveToBack(advance);
    res.json({ active, state: store.getSnapshot() });
  });

  app.post('/api/history/:id/requeue', (req, res) => {
    const result = store.requeueFromHistory(req.params.id);
    if (!result.ok) {
      if (result.reason === 'already_queued') {
        res.status(409).json({
          error: 'That game is already active or in the queue.',
          state: store.getSnapshot(),
        });
        return;
      }
      res.status(404).json({ error: 'History item not found.' });
      return;
    }
    res.json({ item: result.item, state: store.getSnapshot() });
  });

  app.post('/api/queue/pause', (req, res) => {
    const paused =
      typeof req.body?.paused === 'boolean'
        ? req.body.paused
        : !store.getSettings().queuePaused;
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    store.setQueuePaused(paused, note);
    res.json({ settings: store.getPublicSettings(), state: store.getSnapshot() });
  });

  app.post('/api/queue/clear', (req, res) => {
    const scope = req.body?.scope;
    if (scope !== 'queue' && scope !== 'history' && scope !== 'all') {
      res.status(400).json({ error: 'scope must be queue, history, or all.' });
      return;
    }
    store.clearScope(scope);
    res.json({ ok: true, state: store.getSnapshot() });
  });

  app.patch('/api/settings', (req, res) => {
    const body = req.body ?? {};
    const patch: Partial<AppSettings> = {};
    if (typeof body.playCommand === 'string') patch.playCommand = body.playCommand;
    if (typeof body.hereCommand === 'string') patch.hereCommand = body.hereCommand;
    if (body.confirmSeconds !== undefined) patch.confirmSeconds = Number(body.confirmSeconds);
    if (body.duplicateUserPolicy !== undefined) patch.duplicateUserPolicy = body.duplicateUserPolicy;
    if (body.autoAdvanceOnTimeout !== undefined) patch.autoAdvanceOnTimeout = Boolean(body.autoAdvanceOnTimeout);
    if (body.giftBumpEnabled !== undefined) patch.giftBumpEnabled = Boolean(body.giftBumpEnabled);
    if (body.soundEnabled !== undefined) patch.soundEnabled = Boolean(body.soundEnabled);
    if (body.anonymousTelemetry !== undefined) patch.anonymousTelemetry = Boolean(body.anonymousTelemetry);
    if (body.autoScrollIntervalSec !== undefined) patch.autoScrollIntervalSec = Number(body.autoScrollIntervalSec);
    if (body.queuePaused !== undefined) patch.queuePaused = Boolean(body.queuePaused);
    if (typeof body.queuePauseNote === 'string') patch.queuePauseNote = body.queuePauseNote;
    if (typeof body.tiktokUsername === 'string') patch.tiktokUsername = body.tiktokUsername;
    if (typeof body.eulerApiKey === 'string') patch.eulerApiKey = body.eulerApiKey;
    if (body.clearEulerApiKey === true) patch.eulerApiKey = '';
    if (body.onboardingCompleted !== undefined) patch.onboardingCompleted = Boolean(body.onboardingCompleted);

    store.updateSettings(patch);
    res.json({ settings: store.getPublicSettings(), state: store.getSnapshot() });
  });

  app.post('/api/overlay/open', (req, res) => {
    const bg = req.body?.bg === 'transparent' ? 'transparent' : 'dark';
    const overlayUrl = `http://localhost:${port}/overlay?bg=${bg}`;

    if (options.onOpenOverlay && options.onOpenOverlay(bg)) {
      res.json({ ok: true, mode: 'electron', url: overlayUrl });
      return;
    }

    const browser = findChromiumBrowser();
    if (!browser) {
      res.json({ ok: false, fallback: true });
      return;
    }

    const profileDir = path.join(path.dirname(dataFilePath), 'overlay-profile');
    fs.mkdirSync(profileDir, { recursive: true });

    try {
      const child = spawn(
        browser,
        [
          `--app=${overlayUrl}`,
          `--user-data-dir=${profileDir}`,
          '--window-size=540,600',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-features=Translate',
        ],
        { detached: true, stdio: 'ignore' },
      );
      child.unref();
      res.json({ ok: true, mode: 'app', url: overlayUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not launch overlay window.';
      res.status(500).json({ ok: false, fallback: true, error: msg });
    }
  });

  app.post('/api/roblox/launch', (req, res) => {
    const placeId = Number(req.body?.placeId);
    if (!Number.isSafeInteger(placeId) || placeId <= 0) {
      res.status(400).json({ error: 'Valid numeric placeId is required.' });
      return;
    }

    let deepLink = `roblox://placeId=${placeId}`;
    const launchData = typeof req.body?.launchData === 'string' ? req.body.launchData : '';
    if (launchData.length > 0) {
      deepLink += `&launchData=${encodeURIComponent(launchData)}`;
    }

    if (process.platform === 'win32') {
      try {
        const child = spawn('cmd.exe', ['/c', 'start', '', deepLink], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        res.json({ ok: true, deepLink });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not launch Roblox Player.';
        res.status(500).json({ ok: false, fallback: true, deepLink, error: msg });
        return;
      }
    }

    res.json({ ok: false, fallback: true, deepLink });
  });

  app.get('/api/roblox/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({
        matched: null,
        candidates: [],
        confidence: 'none',
        page: 0,
        pageSize: 8,
        hasNext: false,
        hasPrev: false,
        sessionId: '',
      });
      return;
    }

    if (req.query.page !== undefined || req.query.sessionId !== undefined) {
      const page = Number(req.query.page) || 0;
      const pageSize = Number(req.query.pageSize) || 8;
      const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
      const result = await searchRobloxGamesPaged(q, { page, pageSize, sessionId });
      res.json(result);
      return;
    }

    const result = await searchRobloxGames(q);
    res.json(result);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastState(sound?: SoundCue): void {
    if (wss.clients.size === 0) return;
    const message = JSON.stringify({
      type: 'state',
      payload: store.getSnapshot(),
      ...(sound ? { sound } : {}),
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  store.on('change', (sound?: SoundCue) => {
    broadcastState(sound);
  });

  tiktok.on('chat', ({ sender, text }: { sender: Submitter; text: string }) => {
    store.handleChatMessage(sender, text, false);
  });

  tiktok.on('gift', (gift: IncomingGift) => {
    store.handleGift(gift, false);
  });

  tiktok.on('status', (status) => {
    store.setTikTokStatus(status);
  });

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'state',
        payload: store.getSnapshot(),
      }),
    );
  });

  async function close(): Promise<void> {
    store.dispose();
    await tiktok.disconnect(false);
    wss.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 1500).unref();
    });
  }

  return new Promise<RunningServer>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject);
      const lan = getLocalLanAddresses(port)[0];
      console.log('');
      console.log('====================================================');
      console.log('  RobloxPlaytest is running!');
      console.log(`  Dashboard:       http://localhost:${port}`);
      console.log(`  Overlay Window:  http://localhost:${port}/overlay?bg=transparent`);
      console.log(`  Pop-Out Window:  http://localhost:${port}/overlay?bg=dark`);
      console.log(`  Mobile Remote:   ${lan ? lan.url : `http://localhost:${port}/mobile`}`);
      console.log('====================================================');
      console.log('');
      resolve({ port, server, store, tiktok, close });
    });
  });
}

// Run directly when launched via CLI (`tsx server/index.ts` or `node dist/server/index.js`)
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const selfPath = path.resolve(fileURLToPath(import.meta.url));
if (invokedPath === selfPath) {
  startServer()
    .then((running) => {
      const onSignal = () => {
        void running.close().finally(() => process.exit(0));
      };
      process.on('SIGINT', onSignal);
      process.on('SIGTERM', onSignal);
    })
    .catch((err) => {
      console.error('Failed to start RobloxPlaytest server:', err);
      process.exit(1);
    });
}
