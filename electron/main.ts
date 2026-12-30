import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  nativeImage,
  shell,
  Tray,
} from 'electron';
import electronUpdater from 'electron-updater';
import { startServer, type RunningServer } from '../server/index.js';

const { autoUpdater } = electronUpdater;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_PORT = Number(process.env.PORT) || 3847;
const VERCEL_PING_URL = 'https://robloxplaytest.vercel.app/app-ping';
const VERCEL_PING_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let pingWindow: BrowserWindow | null = null;
let pingIntervalTimer: NodeJS.Timeout | null = null;
let pingInitialTimer: NodeJS.Timeout | null = null;
let tray: Tray | null = null;
let runningServer: RunningServer | null = null;
let isQuitting = false;
let manualUpdateCheck = false;

function resolveAppRoot(): string {
  // In compiled build: dist/electron/main.js -> app root is 2 dirs up
  return path.resolve(__dirname, '..', '..');
}

function getIconPath(): string {
  const root = resolveAppRoot();
  const ico = path.join(root, 'build', 'icon.ico');
  if (fs.existsSync(ico)) return ico;
  const png = path.join(root, 'build', 'icon.png');
  return png;
}

function focusMainWindow(): void {
  if (!mainWindow) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'TikTok Stream Queue',
    backgroundColor: '#17134a',
    icon: getIconPath(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Open external links (Roblox web pages, roblox:// deep links, etc.) outside Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://localhost:${APP_PORT}`) || url.startsWith(`http://127.0.0.1:${APP_PORT}`)) {
      return { action: 'allow' };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(`http://localhost:${APP_PORT}`) || url.startsWith(`http://127.0.0.1:${APP_PORT}`)) {
      return;
    }
    event.preventDefault();
    void shell.openExternal(url);
  });

  void mainWindow.loadURL(`http://localhost:${APP_PORT}/`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function openOverlayWindow(bg: 'dark' | 'transparent' = 'dark'): boolean {
  const targetUrl = `http://localhost:${APP_PORT}/overlay?bg=${bg}`;

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    if (overlayWindow.isMinimized()) overlayWindow.restore();
    overlayWindow.show();
    overlayWindow.focus();
    if (overlayWindow.webContents.getURL() !== targetUrl) {
      void overlayWindow.loadURL(targetUrl);
    }
    return true;
  }

  overlayWindow = new BrowserWindow({
    width: 520,
    height: 680,
    minWidth: 340,
    minHeight: 320,
    title: 'Stream Queue Overlay',
    backgroundColor: bg === 'transparent' ? '#00000000' : '#17134a',
    transparent: bg === 'transparent',
    icon: getIconPath(),
    alwaysOnTop: true,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  overlayWindow.setMenuBarVisibility(false);
  void overlayWindow.loadURL(targetUrl);

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
  return true;
}

function createTray(): void {
  const iconPath = getIconPath();
  const img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) return;

  tray = new Tray(img);
  tray.setToolTip(`RobloxPlaytest v${app.getVersion()}`);
  const menu = Menu.buildFromTemplate([
    { label: `RobloxPlaytest v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: 'Open Dashboard', click: () => focusMainWindow() },
    { label: 'Open Pop-Out Overlay', click: () => openOverlayWindow('dark') },
    {
      label: 'Copy OBS Overlay URL',
      click: () => {
        clipboard.writeText(`http://localhost:${APP_PORT}/overlay?bg=transparent`);
      },
    },
    { type: 'separator' },
    {
      label: 'Check for Updates…',
      click: () => {
        if (!app.isPackaged) {
          void dialog.showMessageBox({
            type: 'info',
            title: 'RobloxPlaytest Updates',
            message: 'Auto-updates run in the installed Windows app.',
          });
          return;
        }
        manualUpdateCheck = true;
        void autoUpdater.checkForUpdates().catch((err: unknown) => {
          manualUpdateCheck = false;
          const msg = err instanceof Error ? err.message : String(err);
          void dialog.showMessageBox({
            type: 'error',
            title: 'Update Check Failed',
            message: `Could not check for updates right now:\n${msg}`,
          });
        });
      },
    },
    { type: 'separator' },
    {
      label: 'Quit RobloxPlaytest',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', () => focusMainWindow());
}

function setupAutoUpdater(): void {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => {
    runningServer?.store.addSystemMessage(
      `Update v${info.version} found — downloading in the background…`,
    );
  });

  autoUpdater.on('update-not-available', () => {
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      void dialog.showMessageBox({
        type: 'info',
        title: 'RobloxPlaytest is Up to Date',
        message: `You are running the latest version (v${app.getVersion()}).`,
      });
    }
  });

  autoUpdater.on('update-downloaded', (info) => {
    manualUpdateCheck = false;
    runningServer?.store.addSystemMessage(
      `RobloxPlaytest v${info.version} downloaded and ready to install!`,
    );
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const opts = {
      type: 'info' as const,
      buttons: ['Restart & Update Now', 'Install When I Close'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update Ready',
      message: `RobloxPlaytest v${info.version} is ready to install.`,
      detail: 'Your queue, history, and settings are stored safely and will be kept.',
    };
    const promise = parent
      ? dialog.showMessageBox(parent, opts)
      : dialog.showMessageBox(opts);

    void promise.then(({ response }) => {
      if (response === 0) {
        isQuitting = true;
        autoUpdater.quitAndInstall();
      }
    });
  });

  autoUpdater.on('error', (err) => {
    console.warn('[AutoUpdater] Update check skipped:', err?.message || err);
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      void dialog.showMessageBox({
        type: 'warning',
        title: 'Update Check Failed',
        message: 'Could not reach GitHub Releases right now. Please try again later.',
      });
    }
  });

  // Check on startup shortly after the UI appears so startup stays snappy
  setTimeout(() => {
    void autoUpdater.checkForUpdates().catch(() => {});
  }, 3500).unref();
}

function sendAnonymousActivePing(): void {
  if (isQuitting) return;
  if (runningServer && runningServer.store.getSettings().anonymousTelemetry === false) {
    return;
  }

  try {
    if (pingWindow && !pingWindow.isDestroyed()) {
      pingWindow.destroy();
    }
    const win = new BrowserWindow({
      show: false,
      width: 320,
      height: 240,
      skipTaskbar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        partition: 'persist:analytics',
      },
    });
    pingWindow = win;

    let closeTimer: NodeJS.Timeout | null = null;
    const cleanup = () => {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (!win.isDestroyed()) {
        win.destroy();
      }
      if (pingWindow === win) {
        pingWindow = null;
      }
    };

    // Hard safety cap so the hidden window never lingers if offline or slow
    closeTimer = setTimeout(cleanup, 15000);
    closeTimer.unref?.();

    win.webContents.once('did-finish-load', () => {
      if (closeTimer) clearTimeout(closeTimer);
      // Give @vercel/analytics script a moment to send /_vercel/insights/view, then free RAM
      closeTimer = setTimeout(cleanup, 3500);
      closeTimer.unref?.();
    });

    win.webContents.once('did-fail-load', () => {
      cleanup();
    });

    void win.loadURL(VERCEL_PING_URL).catch(cleanup);
  } catch {
    // Non-fatal: never interrupt the app if analytics ping fails.
  }
}

function setupAnonymousActivePing(): void {
  pingInitialTimer = setTimeout(() => {
    sendAnonymousActivePing();
  }, 4500);
  pingInitialTimer.unref?.();

  pingIntervalTimer = setInterval(() => {
    sendAnonymousActivePing();
  }, VERCEL_PING_INTERVAL_MS);
  pingIntervalTimer.unref?.();
}

function teardownAnonymousActivePing(): void {
  if (pingInitialTimer) {
    clearTimeout(pingInitialTimer);
    pingInitialTimer = null;
  }
  if (pingIntervalTimer) {
    clearInterval(pingIntervalTimer);
    pingIntervalTimer = null;
  }
  if (pingWindow && !pingWindow.isDestroyed()) {
    pingWindow.destroy();
  }
  pingWindow = null;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusMainWindow();
  });

  app.whenReady().then(async () => {
    const dataFilePath = path.join(app.getPath('userData'), 'state.json');
    const publicDir = path.join(resolveAppRoot(), 'public');

    try {
      runningServer = await startServer({
        port: APP_PORT,
        dataFilePath,
        publicDir,
        onOpenOverlay: (bg) => openOverlayWindow(bg),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      dialog.showErrorBox(
        'Could Not Start RobloxPlaytest',
        `Failed to start local server on port ${APP_PORT}.\n\n${msg}\n\nMake sure another copy of RobloxPlaytest is not already using port ${APP_PORT}.`,
      );
      app.quit();
      return;
    }

    createMainWindow();
    createTray();
    setupAutoUpdater();
    setupAnonymousActivePing();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || isQuitting) {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    teardownAnonymousActivePing();
    if (runningServer) {
      const srv = runningServer;
      runningServer = null;
      void srv.close();
    }
  });
}
