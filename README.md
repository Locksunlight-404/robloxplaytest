# RobloxPlaytest

Open-source desktop app that turns **TikTok LIVE chat** into an automatic **Roblox playtest queue** with official game icons, `!here` check-in countdowns, one-click Roblox Player launch, and a transparent OBS / TikTok LIVE Studio overlay.

- **No TikTok or Roblox login required** — just enter your public TikTok `@username` and click **Connect**.
- **100% local & private** — your queue, history, and settings stay in `%APPDATA%\RobloxPlaytest\state.json`.
- **Automatic updates on startup** — checks GitHub Releases automatically whenever you launch the app.

## Download & Install (Windows 10 / 11)

1. Go to the [Latest Release](https://github.com/Locksunlight-404/robloxplaytest/releases/latest) and download **`RobloxPlaytest-Setup.exe`**.
2. Run the installer. Because this is a free, open-source community release without a paid Microsoft signing certificate, Windows Defender SmartScreen may show **"Windows protected your PC"**:
   - Click **More info**
   - Click **Run anyway**
   - *(You can audit 100% of the source code right here in this repository before running.)*
3. Launch **RobloxPlaytest** from your Desktop or Start Menu.

## Chat Commands

| Command | Example | What it does |
| --- | --- | --- |
| `!play <game>` | `!play Brookhaven` | Adds the game to the queue and fetches its official Roblox icon, creator, and player count. Supports `Game - Creator` or a direct Roblox URL. |
| `!here` | `!here` | Confirms the submitter is watching during the 20-second check-in countdown. |

## OBS Studio / TikTok LIVE Studio Overlay

While RobloxPlaytest is running, add a **Browser Source** with:

```text
http://localhost:3847/overlay?bg=transparent
```

Or click **Pop-Out Window** inside the dashboard for a native always-on-top dark overlay window.

## Build From Source (Developers)

Requires Node.js 20+.

```bash
npm install
npm test
npm run electron:start
```

Build a fresh Windows installer (`release/RobloxPlaytest-Setup.exe`):

```bash
npm run dist:win
```
