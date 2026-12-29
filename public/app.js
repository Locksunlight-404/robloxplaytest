(() => {
  'use strict';

  const RING_CIRCUMFERENCE = 2 * Math.PI * 40;

  let state = null;
  let serverOffsetMs = 0;
  let activeTab = 'queue';
  let ws = null;
  let wsReconnectTimer = null;
  let matchModalItemId = null;
  let matchSearchQuery = '';
  let matchSearchPage = 0;
  let matchSearchSessionId = '';
  let matchSearchHasNext = false;
  let matchSearchHasPrev = false;
  let matchSearchLoading = false;
  let lastTickSecond = null;
  let audioCtx = null;
  let lastActiveRenderKey = '';
  let chatUserScrolledUp = false;
  let chatResumeTimer = null;
  let ignoreChatScrollUntil = 0;
  let lastChatKey = '';
  let onboardingAutoOpened = false;
  let wizStep = 1;

  const el = {
    connectForm: document.getElementById('connectForm'),
    tiktokUsernameInput: document.getElementById('tiktokUsernameInput'),
    connectBtn: document.getElementById('connectBtn'),
    statusPill: document.getElementById('statusPill'),
    statusText: document.getElementById('statusText'),
    popoutBtn: document.getElementById('popoutBtn'),
    copyOverlayBtn: document.getElementById('copyOverlayBtn'),
    openMobileBtn: document.getElementById('openMobileBtn'),
    setupGuideBtn: document.getElementById('setupGuideBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    errorBanner: document.getElementById('errorBanner'),
    errorBannerText: document.getElementById('errorBannerText'),
    errorBannerClose: document.getElementById('errorBannerClose'),
    heroCard: document.getElementById('heroCard'),
    heroContent: document.getElementById('heroContent'),
    tabQueue: document.getElementById('tabQueue'),
    tabHistory: document.getElementById('tabHistory'),
    queueCountBadge: document.getElementById('queueCountBadge'),
    historyCountBadge: document.getElementById('historyCountBadge'),
    openAddGameBtn: document.getElementById('openAddGameBtn'),
    pauseQueueBtn: document.getElementById('pauseQueueBtn'),
    pausedBanner: document.getElementById('pausedBanner'),
    pauseNoteForm: document.getElementById('pauseNoteForm'),
    pauseNoteInput: document.getElementById('pauseNoteInput'),
    clearScopeBtn: document.getElementById('clearScopeBtn'),
    listContainer: document.getElementById('listContainer'),
    giftBumpsPanel: document.getElementById('giftBumpsPanel'),
    giftCountBadge: document.getElementById('giftCountBadge'),
    giftModeBadge: document.getElementById('giftModeBadge'),
    toggleGiftBumpBtn: document.getElementById('toggleGiftBumpBtn'),
    clearGiftsBtn: document.getElementById('clearGiftsBtn'),
    giftBumpsList: document.getElementById('giftBumpsList'),
    cmdHint: document.getElementById('cmdHint'),
    wsBadge: document.getElementById('wsBadge'),
    chatFeed: document.getElementById('chatFeed'),
    chatJumpBtn: document.getElementById('chatJumpBtn'),
    simToggleBtn: document.getElementById('simToggleBtn'),
    simChevron: document.getElementById('simChevron'),
    simBody: document.getElementById('simBody'),
    simUseActiveBtn: document.getElementById('simUseActiveBtn'),
    simUserInput: document.getElementById('simUserInput'),
    simMsgInput: document.getElementById('simMsgInput'),
    simSendBtn: document.getElementById('simSendBtn'),
    addGameModal: document.getElementById('addGameModal'),
    addGameForm: document.getElementById('addGameForm'),
    addGameQueryInput: document.getElementById('addGameQueryInput'),
    addGameUserInput: document.getElementById('addGameUserInput'),
    matchModal: document.getElementById('matchModal'),
    matchModalSubtitle: document.getElementById('matchModalSubtitle'),
    matchSearchForm: document.getElementById('matchSearchForm'),
    matchSearchInput: document.getElementById('matchSearchInput'),
    matchClearBtn: document.getElementById('matchClearBtn'),
    matchResults: document.getElementById('matchResults'),
    matchPagination: document.getElementById('matchPagination'),
    matchPrevBtn: document.getElementById('matchPrevBtn'),
    matchPageInfo: document.getElementById('matchPageInfo'),
    matchNextBtn: document.getElementById('matchNextBtn'),
    settingsModal: document.getElementById('settingsModal'),
    settingsForm: document.getElementById('settingsForm'),
    setPlayCmd: document.getElementById('setPlayCmd'),
    setHereCmd: document.getElementById('setHereCmd'),
    setConfirmSec: document.getElementById('setConfirmSec'),
    setDupPolicy: document.getElementById('setDupPolicy'),
    setAutoAdvance: document.getElementById('setAutoAdvance'),
    setGiftBumpEnabled: document.getElementById('setGiftBumpEnabled'),
    setSoundEnabled: document.getElementById('setSoundEnabled'),
    setAnonymousTelemetry: document.getElementById('setAnonymousTelemetry'),
    setAutoScrollSec: document.getElementById('setAutoScrollSec'),
    setEulerKey: document.getElementById('setEulerKey'),
    eulerKeyLabel: document.getElementById('eulerKeyLabel'),
    clearEulerWrap: document.getElementById('clearEulerWrap'),
    setClearEuler: document.getElementById('setClearEuler'),
    mobileLinkModal: document.getElementById('mobileLinkModal'),
    mobileQrImg: document.getElementById('mobileQrImg'),
    mobileUrlInput: document.getElementById('mobileUrlInput'),
    copyMobileUrlBtn: document.getElementById('copyMobileUrlBtn'),
    mobileIpWrap: document.getElementById('mobileIpWrap'),
    mobileIpSelect: document.getElementById('mobileIpSelect'),
    openMobilePreviewLink: document.getElementById('openMobilePreviewLink'),
    setupWizardModal: document.getElementById('setupWizardModal'),
    wizCloseBtn: document.getElementById('wizCloseBtn'),
    wizStepBadge: document.getElementById('wizStepBadge'),
    wizProg1: document.getElementById('wizProg1'),
    wizProg2: document.getElementById('wizProg2'),
    wizProg3: document.getElementById('wizProg3'),
    wizStep1: document.getElementById('wizStep1'),
    wizStep2: document.getElementById('wizStep2'),
    wizStep3: document.getElementById('wizStep3'),
    wizUsername: document.getElementById('wizUsername'),
    wizAutoRotateYes: document.getElementById('wizAutoRotateYes'),
    wizAutoRotateNo: document.getElementById('wizAutoRotateNo'),
    wizGiftBumpYes: document.getElementById('wizGiftBumpYes'),
    wizGiftBumpNo: document.getElementById('wizGiftBumpNo'),
    wizSkipBtn: document.getElementById('wizSkipBtn'),
    wizNext1Btn: document.getElementById('wizNext1Btn'),
    wizPlayCmd: document.getElementById('wizPlayCmd'),
    wizHereCmd: document.getElementById('wizHereCmd'),
    wizPlayPreview: document.getElementById('wizPlayPreview'),
    wizHerePreview: document.getElementById('wizHerePreview'),
    wizBack2Btn: document.getElementById('wizBack2Btn'),
    wizSave2Btn: document.getElementById('wizSave2Btn'),
    wizSummaryBar: document.getElementById('wizSummaryBar'),
    wizPopoutChoiceBtn: document.getElementById('wizPopoutChoiceBtn'),
    wizObsCard: document.getElementById('wizObsCard'),
    wizObsChoiceBtn: document.getElementById('wizObsChoiceBtn'),
    wizObsDetails: document.getElementById('wizObsDetails'),
    wizObsUrlInput: document.getElementById('wizObsUrlInput'),
    wizCopyObsUrlBtn: document.getElementById('wizCopyObsUrlBtn'),
    wizObsHereCmd: document.getElementById('wizObsHereCmd'),
    wizBack3Btn: document.getElementById('wizBack3Btn'),
    wizFinishBtn: document.getElementById('wizFinishBtn'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
  }

  function showError(message) {
    if (!message) {
      el.errorBanner.classList.add('hidden');
      return;
    }
    el.errorBannerText.textContent = message;
    el.errorBanner.classList.remove('hidden');
  }

  function safeHttpUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
      return '';
    } catch {
      return '';
    }
  }

  function formatRelative(ts) {
    if (!ts) return '';
    const sec = Math.max(0, Math.floor((Date.now() + serverOffsetMs - ts) / 1000));
    if (sec < 60) return `${sec}s ago`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    return `${Math.floor(min / 60)}h ago`;
  }

  function formatElapsed(ts) {
    if (!ts) return '0:00';
    const totalSec = Math.max(0, Math.floor((Date.now() + serverOffsetMs - ts) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = String(totalSec % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function formatPlayers(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '';
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k playing`;
    return `${n} playing`;
  }

  // Synthesized subtle audio cues (no external MP3 files required)
  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, type = 'sine', gainVal = 0.06, delay = 0) {
    if (!state?.settings?.soundEnabled) return;
    ensureAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playCue(cue) {
    if (!state?.settings?.soundEnabled) return;
    if (cue === 'enqueue') {
      playTone(540, 0.09, 'triangle', 0.05);
    } else if (cue === 'timer_start') {
      playTone(440, 0.08, 'sine', 0.04);
      playTone(554, 0.09, 'sine', 0.04, 0.07);
    } else if (cue === 'confirm') {
      playTone(523.25, 0.12, 'triangle', 0.07, 0);
      playTone(659.25, 0.14, 'triangle', 0.07, 0.08);
      playTone(783.99, 0.22, 'triangle', 0.08, 0.16);
    } else if (cue === 'timeout') {
      playTone(280, 0.18, 'sawtooth', 0.04, 0);
      playTone(210, 0.28, 'sawtooth', 0.04, 0.14);
    } else if (cue === 'tick') {
      playTone(880, 0.05, 'sine', 0.035, 0);
    } else if (cue === 'gift') {
      playTone(587.33, 0.09, 'triangle', 0.06, 0);
      playTone(739.99, 0.09, 'triangle', 0.06, 0.07);
      playTone(880, 0.11, 'triangle', 0.065, 0.14);
      playTone(1174.66, 0.2, 'triangle', 0.07, 0.22);
    }
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    if (data.state) {
      applySnapshot(data.state);
    }
    return data;
  }

  function normalizeGameTitleClient(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isSameGameClient(a, b) {
    if (!a || !b) return false;
    if (a.robloxGame && b.robloxGame) {
      if (
        a.robloxGame.universeId === b.robloxGame.universeId ||
        a.robloxGame.rootPlaceId === b.robloxGame.rootPlaceId
      ) {
        return true;
      }
    }
    const ta = [normalizeGameTitleClient(a.displayTitle), normalizeGameTitleClient(a.rawQuery)].filter(Boolean);
    const tb = [normalizeGameTitleClient(b.displayTitle), normalizeGameTitleClient(b.rawQuery)].filter(Boolean);
    return ta.some((x) => tb.includes(x));
  }

  function existingGameStatus(item) {
    if (state?.active && isSameGameClient(item, state.active)) return 'active';
    if (state?.queue?.some((q) => isSameGameClient(item, q))) return 'queued';
    return null;
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to execCommand copy below (safe in Electron).
      }
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  async function copyAskForUrlPrompt(item) {
    const playCmd = state?.settings?.playCommand || '!play';
    const fallbackPrompt = `@${item.submitter.uniqueId} I couldn't find "${item.rawQuery}" on Roblox — please paste the Roblox URL, Place/Experience ID, or reply with "${playCmd} Game Name - Creator" in chat!`;
    let promptText = fallbackPrompt;
    let overlayNotified = false;

    try {
      const data = await api(`/api/queue/${encodeURIComponent(item.id)}/ask-url`, {
        method: 'POST',
      });
      if (data?.promptText) promptText = data.promptText;
      overlayNotified = true;
    } catch {
      // Still copy prompt to clipboard even if the API call failed.
    }

    const copied = await copyTextToClipboard(promptText);
    if (overlayNotified && copied) {
      showToast(`Asked @${item.submitter.uniqueId} for URL (shown on overlay & copied!)`);
    } else if (overlayNotified) {
      showToast(`Asked @${item.submitter.uniqueId} for URL (shown on overlay & chat)`);
    } else if (copied) {
      showToast(`Copied chat prompt for @${item.submitter.uniqueId}`);
    } else {
      showError(`Ask @${item.submitter.uniqueId} in chat: ${promptText}`);
    }
  }

  function makeIconBox(iconUrl, className, isLoading = false) {
    const wrap = document.createElement('div');
    wrap.className = className + (isLoading ? ' loading' : '');
    const setFallback = () => {
      wrap.innerHTML = '';
      const fb = document.createElement('img');
      fb.src = '/brand-icon.svg';
      fb.alt = '';
      wrap.appendChild(fb);
    };
    const safeUrl = safeHttpUrl(iconUrl);
    if (safeUrl) {
      const img = document.createElement('img');
      img.src = safeUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', setFallback);
      wrap.appendChild(img);
    } else if (!isLoading) {
      setFallback();
    }
    return wrap;
  }

  function renderHeader() {
    if (!state) return;
    const { tiktok, settings } = state;

    if (document.activeElement !== el.tiktokUsernameInput && !el.tiktokUsernameInput.value && settings.tiktokUsername) {
      el.tiktokUsernameInput.value = settings.tiktokUsername;
    }

    el.cmdHint.textContent = `${settings.playCommand} <URL or game - creator> · ${settings.hereCommand}`;

    const paused = Boolean(settings.queuePaused);
    el.pauseQueueBtn.textContent = paused ? 'Resume Entries' : 'Pause New Entries';
    el.pauseQueueBtn.className = paused ? 'btn btn-warning btn-sm' : 'btn btn-secondary btn-sm';
    el.pausedBanner.classList.toggle('hidden', !paused);
    if (document.activeElement !== el.pauseNoteInput) {
      el.pauseNoteInput.value = settings.queuePauseNote || '';
    }

    el.statusPill.className = `status-pill status-${tiktok.state}`;
    if (tiktok.state === 'connected') {
      const viewers = typeof tiktok.viewerCount === 'number' ? ` · ${tiktok.viewerCount} viewers` : '';
      el.statusText.textContent = `LIVE @${tiktok.username}${viewers}`;
      el.connectBtn.textContent = 'Disconnect';
      el.connectBtn.className = 'btn btn-danger';
      el.connectBtn.disabled = false;
    } else if (tiktok.state === 'connecting') {
      el.statusText.textContent = `Connecting @${tiktok.username}…`;
      el.connectBtn.textContent = 'Connecting…';
      el.connectBtn.className = 'btn btn-secondary';
      el.connectBtn.disabled = true;
    } else if (tiktok.state === 'error') {
      el.statusText.textContent = 'Connection error';
      el.connectBtn.textContent = 'Connect';
      el.connectBtn.className = 'btn btn-primary';
      el.connectBtn.disabled = false;
      if (tiktok.error) showError(tiktok.error);
    } else {
      el.statusText.textContent = 'Offline';
      el.connectBtn.textContent = 'Connect';
      el.connectBtn.className = 'btn btn-primary';
      el.connectBtn.disabled = false;
    }
  }

  function renderHero() {
    if (!state) return;
    const active = state.active;
    const settings = state.settings;
    const nextItem = state.queue[0] || null;

    if (!active) {
      lastTickSecond = null;
      const key = `idle:${state.queue.length}:${nextItem?.id || ''}:${nextItem?.displayTitle || ''}:${settings.playCommand}:${settings.confirmSeconds}:${settings.queuePaused ? 'paused' : 'open'}:${settings.queuePauseNote || ''}`;
      if (key === lastActiveRenderKey) return;
      lastActiveRenderKey = key;

      el.heroCard.className = 'hero-card hero-idle';
      el.heroContent.innerHTML = '';

      const inner = document.createElement('div');
      inner.className = 'hero-idle-inner';

      const copy = document.createElement('div');
      copy.className = 'hero-idle-copy';
      const h2 = document.createElement('h2');
      const p = document.createElement('p');
      if (settings.queuePaused) {
        h2.textContent =
          state.queue.length > 0
            ? 'Queue paused — finishing remaining games'
            : 'Queue is paused for new entries';
        p.textContent = settings.queuePauseNote
          ? `Note: ${settings.queuePauseNote}`
          : 'New !play commands are blocked until you click Resume Entries.';
      } else {
        h2.textContent = state.queue.length > 0 ? 'Ready for the next game!' : 'Waiting for game submissions';
        p.textContent =
          state.queue.length > 0
            ? `Click any game below to start the ${settings.confirmSeconds}-second ${settings.hereCommand} check-in.`
            : `Tell viewers to type "${settings.playCommand} <Roblox URL>" (or "${settings.playCommand} Game - Creator") in TikTok chat — plain game names work too!`;
      }
      copy.append(h2, p);
      inner.appendChild(copy);

      if (nextItem) {
        const startNextBtn = document.createElement('button');
        startNextBtn.type = 'button';
        startNextBtn.className = 'btn btn-primary btn-lg';
        startNextBtn.textContent = `Start "${nextItem.displayTitle}" →`;
        startNextBtn.addEventListener('click', () => {
          ensureAudio();
          api(`/api/queue/${encodeURIComponent(nextItem.id)}/activate`, { method: 'POST' }).catch((e) =>
            showError(e.message),
          );
        });
        inner.appendChild(startNextBtn);
      }

      el.heroContent.appendChild(inner);
      return;
    }

    const renderKey = [
      active.id,
      active.status,
      active.displayTitle,
      active.lookupStatus,
      active.robloxGame?.iconUrl || '',
      active.robloxGame?.url || '',
      active.robloxGame?.playerCount ?? '',
      active.timerEndsAt || '',
      active.confirmedAt || '',
      active.urlRequestedAt || 0,
      active.giftDiamonds || 0,
      nextItem?.displayTitle || '',
      settings.hereCommand,
      settings.confirmSeconds,
    ].join('|');

    if (renderKey !== lastActiveRenderKey) {
      lastActiveRenderKey = renderKey;
      el.heroCard.className = `hero-card hero-${active.status}`;
      el.heroContent.innerHTML = '';

      const top = document.createElement('div');
      top.className = 'hero-top';

      top.appendChild(makeIconBox(active.robloxGame?.iconUrl, 'hero-icon-wrap', active.lookupStatus === 'loading'));

      const main = document.createElement('div');
      main.className = 'hero-main';

      const stateRow = document.createElement('div');
      stateRow.className = 'hero-state-row';

      const badge = document.createElement('span');
      badge.id = 'heroStateBadge';
      if (active.status === 'waiting_here') {
        badge.className = 'state-badge badge-waiting';
        badge.textContent = `WAITING FOR ${settings.hereCommand.toUpperCase()}`;
      } else if (active.status === 'playing') {
        badge.className = 'state-badge badge-playing';
        badge.textContent = 'NOW PLAYING ✓';
      } else {
        badge.className = 'state-badge badge-timed_out';
        badge.textContent = 'TIMED OUT — NO RESPONSE';
      }
      stateRow.appendChild(badge);

      if (active.featured) {
        const ft = document.createElement('span');
        ft.className = 'state-badge badge-playing';
        ft.textContent = 'Creator Pick';
        stateRow.appendChild(ft);
      }

      if ((active.giftDiamonds || 0) > 0) {
        const gt = document.createElement('span');
        gt.className = 'item-tag tag-gift';
        const giftSuffix = active.lastGiftName ? ` · ${active.lastGiftName}` : '';
        gt.textContent = `🎁 ${Number(active.giftDiamonds).toLocaleString()} 💎${giftSuffix}`;
        stateRow.appendChild(gt);
      }

      if (active.lookupStatus === 'unmatched') {
        const um = document.createElement('span');
        um.className = 'state-badge badge-unmatched';
        um.textContent = active.urlRequestedAt
          ? 'Asked viewer for URL ✓ — waiting for link or click Match Game'
          : 'No exact Roblox match — click Match Game';
        stateRow.appendChild(um);
      } else if (active.lookupStatus === 'loading') {
        const ld = document.createElement('span');
        ld.className = 'state-badge badge-unmatched';
        ld.textContent = 'Looking up Roblox icon…';
        stateRow.appendChild(ld);
      }

      if (active.status === 'playing' && active.confirmedAt) {
        const elapsed = document.createElement('span');
        elapsed.id = 'heroElapsed';
        elapsed.className = 'hero-played-pill';
        elapsed.textContent = `⏱ ${formatElapsed(active.confirmedAt)}`;
        stateRow.appendChild(elapsed);
      }

      main.appendChild(stateRow);

      const title = document.createElement('h2');
      title.className = 'hero-title';
      title.textContent = active.displayTitle;
      main.appendChild(title);

      const meta = document.createElement('div');
      meta.className = 'hero-meta';
      const bySpan = document.createElement('span');
      bySpan.append('Requested by ');
      const strongUser = document.createElement('strong');
      strongUser.textContent = `@${active.submitter.uniqueId}`;
      bySpan.appendChild(strongUser);
      meta.appendChild(bySpan);

      if (!active.featured && active.displayTitle.toLowerCase() !== active.rawQuery.toLowerCase()) {
        const typed = document.createElement('span');
        typed.textContent = `Typed: "${active.rawQuery}"`;
        meta.appendChild(typed);
      }

      if (active.robloxGame?.creatorName) {
        const creator = document.createElement('span');
        creator.textContent = `By ${active.robloxGame.creatorName}`;
        meta.appendChild(creator);
      }

      if (typeof active.robloxGame?.playerCount === 'number') {
        const pl = document.createElement('span');
        pl.textContent = formatPlayers(active.robloxGame.playerCount);
        meta.appendChild(pl);
      }

      main.appendChild(meta);

      const prompt = document.createElement('div');
      if (active.status === 'waiting_here') {
        prompt.className = 'hero-prompt';
        prompt.textContent = `Ask @${active.submitter.uniqueId} to type ${settings.hereCommand} in chat to confirm they're watching!`;
      } else if (active.status === 'playing') {
        prompt.className = 'hero-prompt prompt-playing';
        prompt.textContent = active.autoConfirmHere
          ? `Creator pick by @${active.submitter.uniqueId} — ${settings.hereCommand} auto-approved! Press Next Game when done testing.`
          : `@${active.submitter.uniqueId} confirmed they are here — press Next Game when done testing.`;
      } else {
        prompt.className = 'hero-prompt prompt-timeout';
        prompt.textContent = `@${active.submitter.uniqueId} did not type ${settings.hereCommand} in time.`;
      }
      main.appendChild(prompt);

      top.appendChild(main);

      if (active.status === 'waiting_here') {
        const cbox = document.createElement('div');
        cbox.className = 'countdown-box';
        cbox.innerHTML = `
          <div class="ring-wrap">
            <svg viewBox="0 0 96 96" aria-hidden="true">
              <circle class="ring-bg" cx="48" cy="48" r="40"></circle>
              <circle id="heroRingFg" class="ring-fg" cx="48" cy="48" r="40"
                stroke-dasharray="${RING_CIRCUMFERENCE}" stroke-dashoffset="0"></circle>
            </svg>
            <div class="ring-label">
              <span id="heroRingSec" class="ring-seconds">${active.timerDurationSec || settings.confirmSeconds}</span>
              <span class="ring-sub">sec</span>
            </div>
          </div>
        `;
        top.appendChild(cbox);
      }

      el.heroContent.appendChild(top);

      if (active.status === 'waiting_here') {
        const track = document.createElement('div');
        track.className = 'timer-bar-track';
        const fill = document.createElement('div');
        fill.id = 'heroBarFill';
        fill.className = 'timer-bar-fill';
        fill.style.width = '100%';
        track.appendChild(fill);
        el.heroContent.appendChild(track);
      }

      const actions = document.createElement('div');
      actions.className = 'hero-actions';

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = active.status === 'playing' ? 'btn btn-success btn-lg' : 'btn btn-primary btn-lg';
      nextBtn.textContent = nextItem ? 'Next Game →' : 'Finish & Clear';
      nextBtn.addEventListener('click', () => {
        ensureAudio();
        api('/api/active/next', { method: 'POST' }).catch((e) => showError(e.message));
      });
      actions.appendChild(nextBtn);

      if (active.status === 'waiting_here' || active.status === 'timed_out') {
        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-secondary';
        confirmBtn.textContent = active.status === 'timed_out' ? 'Confirm Anyway' : 'Confirm Manually';
        confirmBtn.addEventListener('click', () => {
          ensureAudio();
          api('/api/active/confirm', { method: 'POST' }).catch((e) => showError(e.message));
        });
        actions.appendChild(confirmBtn);

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn btn-secondary';
        retryBtn.textContent = active.status === 'timed_out' ? `Retry ${settings.confirmSeconds}s` : `Restart ${settings.confirmSeconds}s`;
        retryBtn.addEventListener('click', () => {
          ensureAudio();
          api('/api/active/retry', { method: 'POST' }).catch((e) => showError(e.message));
        });
        actions.appendChild(retryBtn);

        const backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'btn btn-ghost';
        backBtn.textContent = 'Move to Back';
        backBtn.addEventListener('click', () => {
          api('/api/active/move-to-back', {
            method: 'POST',
            body: JSON.stringify({ advance: true }),
          }).catch((e) => showError(e.message));
        });
        actions.appendChild(backBtn);
      } else {
        const finishOnlyBtn = document.createElement('button');
        finishOnlyBtn.type = 'button';
        finishOnlyBtn.className = 'btn btn-ghost';
        finishOnlyBtn.textContent = 'Finish Game';
        finishOnlyBtn.title = 'Finish current game without starting the next timer';
        finishOnlyBtn.addEventListener('click', () => {
          api('/api/active/finish', { method: 'POST' }).catch((e) => showError(e.message));
        });
        actions.appendChild(finishOnlyBtn);
      }

      const matchBtn = document.createElement('button');
      matchBtn.type = 'button';
      matchBtn.className = 'btn btn-ghost';
      matchBtn.textContent = active.robloxGame ? 'Change Match' : 'Match Game';
      matchBtn.addEventListener('click', () => openMatchModal(active));
      actions.appendChild(matchBtn);

      if (active.lookupStatus === 'unmatched' || active.lookupStatus === 'error') {
        const askBtn = document.createElement('button');
        askBtn.type = 'button';
        askBtn.className = 'btn btn-secondary';
        askBtn.textContent = active.urlRequestedAt ? 'Ask for URL Again' : 'Ask for URL';
        askBtn.title = `Show URL prompt on overlay and copy chat message for @${active.submitter.uniqueId}`;
        askBtn.addEventListener('click', () => {
          void copyAskForUrlPrompt(active);
        });
        actions.appendChild(askBtn);
      }

      const placeId = Number(active.robloxGame?.rootPlaceId);
      if (Number.isSafeInteger(placeId) && placeId > 0) {
        const launchBtn = document.createElement('button');
        launchBtn.type = 'button';
        launchBtn.className = 'btn btn-secondary';
        launchBtn.textContent = 'Launch in Roblox ▶';
        launchBtn.title = `Open directly in Roblox Player (roblox://placeId=${placeId})`;
        launchBtn.addEventListener('click', async () => {
          try {
            const res = await fetch('/api/roblox/launch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ placeId }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok) {
              showToast(`Launching "${active.displayTitle}" in Roblox Player…`);
              return;
            }
          } catch {
            // Fall back to direct deep link navigation below.
          }
          window.location.href = `roblox://placeId=${placeId}`;
        });
        actions.appendChild(launchBtn);
      }

      const safeGameUrl = safeHttpUrl(active.robloxGame?.url);
      if (safeGameUrl) {
        const openLink = document.createElement('a');
        openLink.href = safeGameUrl;
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
        openLink.className = 'btn btn-ghost';
        openLink.textContent = 'Web ↗';
        openLink.title = 'Open Roblox web page';
        actions.appendChild(openLink);
      }

      if (nextItem) {
        const preview = document.createElement('span');
        preview.className = 'hero-next-preview';
        preview.textContent = `Up next: ${nextItem.displayTitle}`;
        actions.appendChild(preview);
      }

      el.heroContent.appendChild(actions);
    }

    updateLiveTimers();
  }

  function updateLiveTimers() {
    if (!state?.active) return;
    const active = state.active;
    const now = Date.now() + serverOffsetMs;

    if (active.status === 'waiting_here' && active.timerEndsAt) {
      const totalMs = (active.timerDurationSec || state.settings.confirmSeconds || 20) * 1000;
      const remainMs = Math.max(0, active.timerEndsAt - now);
      const frac = Math.min(1, remainMs / totalMs);
      const remainSec = Math.ceil(remainMs / 1000);
      const urgent = remainSec <= 5;

      el.heroCard.classList.toggle('hero-urgent', urgent);
      const badge = document.getElementById('heroStateBadge');
      if (badge) badge.classList.toggle('urgent', urgent);

      const ringFg = document.getElementById('heroRingFg');
      if (ringFg) {
        ringFg.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE * (1 - frac)));
      }
      const ringSec = document.getElementById('heroRingSec');
      if (ringSec) ringSec.textContent = String(remainSec);

      const barFill = document.getElementById('heroBarFill');
      if (barFill) barFill.style.width = `${(frac * 100).toFixed(2)}%`;

      if (remainSec > 0 && remainSec <= 5 && remainSec !== lastTickSecond) {
        lastTickSecond = remainSec;
        playCue('tick');
      }
    } else if (active.status === 'playing' && active.confirmedAt) {
      const elapsed = document.getElementById('heroElapsed');
      if (elapsed) elapsed.textContent = `⏱ ${formatElapsed(active.confirmedAt)}`;
      lastTickSecond = null;
    } else {
      lastTickSecond = null;
    }
  }

  function renderList() {
    if (!state) return;
    el.queueCountBadge.textContent = String(state.queue.length);
    el.historyCountBadge.textContent = String(state.history.length);
    el.tabQueue.classList.toggle('active', activeTab === 'queue');
    el.tabHistory.classList.toggle('active', activeTab === 'history');
    el.tabQueue.setAttribute('aria-selected', String(activeTab === 'queue'));
    el.tabHistory.setAttribute('aria-selected', String(activeTab === 'history'));
    el.clearScopeBtn.textContent = activeTab === 'queue' ? 'Clear Queue' : 'Clear History';

    el.listContainer.innerHTML = '';

    if (activeTab === 'queue') {
      if (state.queue.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        const strong = document.createElement('strong');
        strong.textContent = 'Queue is empty';
        empty.appendChild(strong);
        empty.append(
          `Viewers can type "${state.settings.playCommand} <Roblox URL>", "${state.settings.playCommand} Game - Creator", or "${state.settings.playCommand} Game Name" in TikTok chat.`,
        );
        el.listContainer.appendChild(empty);
        return;
      }

      state.queue.forEach((item, index) => {
        const card = document.createElement('div');
        card.className = 'queue-card' + ((item.giftDiamonds || 0) > 0 ? ' has-gift' : '');
        card.title = item.autoConfirmHere
          ? `Click to play immediately (${state.settings.hereCommand} auto-approved)`
          : `Click to start ${state.settings.confirmSeconds}s ${state.settings.hereCommand} timer`;
        card.addEventListener('click', () => {
          ensureAudio();
          api(`/api/queue/${encodeURIComponent(item.id)}/activate`, { method: 'POST' }).catch((e) =>
            showError(e.message),
          );
        });

        const pos = document.createElement('div');
        pos.className = 'pos-num';
        pos.textContent = `#${index + 1}`;
        card.appendChild(pos);

        card.appendChild(makeIconBox(item.robloxGame?.iconUrl, 'item-icon', item.lookupStatus === 'loading'));

        const info = document.createElement('div');
        info.className = 'item-info';

        const titleRow = document.createElement('div');
        titleRow.className = 'item-title-row';
        const title = document.createElement('span');
        title.className = 'item-title';
        title.textContent = item.displayTitle;
        titleRow.appendChild(title);

        if (item.featured) {
          const ft = document.createElement('span');
          ft.className = 'item-tag';
          ft.textContent = 'Creator Pick';
          titleRow.appendChild(ft);
        }

        if ((item.giftDiamonds || 0) > 0) {
          const gt = document.createElement('span');
          gt.className = 'item-tag tag-gift';
          const giftSuffix = item.lastGiftName ? ` · ${item.lastGiftName}` : '';
          gt.textContent = `🎁 ${Number(item.giftDiamonds).toLocaleString()} 💎${giftSuffix}`;
          titleRow.appendChild(gt);
        }

        if (item.lookupStatus === 'loading') {
          const t = document.createElement('span');
          t.className = 'item-tag';
          t.textContent = 'Finding icon…';
          titleRow.appendChild(t);
        } else if (item.lookupStatus === 'unmatched') {
          const t = document.createElement('span');
          t.className = 'item-tag';
          t.textContent = 'Unmatched';
          titleRow.appendChild(t);
        }
        info.appendChild(titleRow);

        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.textContent = `@${item.submitter.uniqueId} · ${formatRelative(item.addedAt)}`;
        if (!item.featured && item.displayTitle.toLowerCase() !== item.rawQuery.toLowerCase()) {
          meta.textContent += ` · typed "${item.rawQuery}"`;
        }
        if (typeof item.robloxGame?.playerCount === 'number') {
          meta.textContent += ` · ${formatPlayers(item.robloxGame.playerCount)}`;
        }
        info.appendChild(meta);
        card.appendChild(info);

        const controls = document.createElement('div');
        controls.className = 'item-controls';
        controls.addEventListener('click', (e) => e.stopPropagation());

        const startBtn = document.createElement('button');
        startBtn.type = 'button';
        startBtn.className = 'mini-btn start-btn';
        startBtn.textContent = item.autoConfirmHere ? 'Play Now' : `Start ${state.settings.confirmSeconds}s`;
        startBtn.addEventListener('click', () => {
          ensureAudio();
          api(`/api/queue/${encodeURIComponent(item.id)}/activate`, { method: 'POST' }).catch((e) =>
            showError(e.message),
          );
        });
        controls.appendChild(startBtn);

        const matchBtn = document.createElement('button');
        matchBtn.type = 'button';
        matchBtn.className = 'mini-btn';
        matchBtn.title = 'Match or change Roblox game';
        matchBtn.textContent = '🔍';
        matchBtn.addEventListener('click', () => openMatchModal(item));
        controls.appendChild(matchBtn);

        if (item.lookupStatus === 'unmatched' || item.lookupStatus === 'error') {
          const askBtn = document.createElement('button');
          askBtn.type = 'button';
          askBtn.className = 'mini-btn';
          askBtn.title = `Copy chat prompt asking @${item.submitter.uniqueId} for the Roblox link`;
          askBtn.textContent = 'Ask for URL';
          askBtn.addEventListener('click', () => copyAskForUrlPrompt(item));
          controls.appendChild(askBtn);
        }

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'mini-btn';
        upBtn.title = 'Move up';
        upBtn.textContent = '↑';
        upBtn.disabled = index === 0;
        upBtn.addEventListener('click', () => {
          api(`/api/queue/${encodeURIComponent(item.id)}/move`, {
            method: 'POST',
            body: JSON.stringify({ direction: 'up' }),
          }).catch((e) => showError(e.message));
        });
        controls.appendChild(upBtn);

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'mini-btn';
        downBtn.title = 'Move down';
        downBtn.textContent = '↓';
        downBtn.disabled = index === state.queue.length - 1;
        downBtn.addEventListener('click', () => {
          api(`/api/queue/${encodeURIComponent(item.id)}/move`, {
            method: 'POST',
            body: JSON.stringify({ direction: 'down' }),
          }).catch((e) => showError(e.message));
        });
        controls.appendChild(downBtn);

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'mini-btn danger';
        rmBtn.title = 'Remove from queue';
        rmBtn.textContent = '✕';
        rmBtn.addEventListener('click', () => {
          api(`/api/queue/${encodeURIComponent(item.id)}`, { method: 'DELETE' }).catch((e) =>
            showError(e.message),
          );
        });
        controls.appendChild(rmBtn);

        card.appendChild(controls);
        el.listContainer.appendChild(card);
      });
    } else {
      if (state.history.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        const strong = document.createElement('strong');
        strong.textContent = 'No finished games yet';
        empty.appendChild(strong);
        empty.append('Completed and skipped games will show up here so you can re-queue them anytime.');
        el.listContainer.appendChild(empty);
        return;
      }

      state.history.forEach((item) => {
        const card = document.createElement('div');
        card.className = 'queue-card history-card';

        card.appendChild(makeIconBox(item.robloxGame?.iconUrl, 'item-icon'));

        const info = document.createElement('div');
        info.className = 'item-info';

        const titleRow = document.createElement('div');
        titleRow.className = 'item-title-row';
        const title = document.createElement('span');
        title.className = 'item-title';
        title.textContent = item.displayTitle;
        titleRow.appendChild(title);

        const statusTag = document.createElement('span');
        statusTag.className = `item-tag ${item.status === 'completed' ? 'tag-completed' : 'tag-skipped'}`;
        statusTag.textContent = item.status === 'completed' ? 'Completed ✓' : 'Skipped';
        titleRow.appendChild(statusTag);
        info.appendChild(titleRow);

        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.textContent = `@${item.submitter.uniqueId} · ${formatRelative(item.finishedAt || item.addedAt)}`;
        info.appendChild(meta);
        card.appendChild(info);

        const existingStatus = existingGameStatus(item);
        const reqBtn = document.createElement('button');
        reqBtn.type = 'button';
        reqBtn.className = 'mini-btn';
        if (existingStatus === 'active') {
          reqBtn.textContent = 'Active';
          reqBtn.disabled = true;
        } else if (existingStatus === 'queued') {
          reqBtn.textContent = 'In Queue';
          reqBtn.disabled = true;
        } else {
          reqBtn.textContent = 'Re-queue';
          reqBtn.addEventListener('click', () => {
            api(`/api/history/${encodeURIComponent(item.id)}/requeue`, { method: 'POST' }).catch((e) =>
              showError(e.message),
            );
          });
        }
        card.appendChild(reqBtn);

        el.listContainer.appendChild(card);
      });
    }
  }

  function isChatNearBottom() {
    return el.chatFeed.scrollHeight - el.chatFeed.scrollTop - el.chatFeed.clientHeight <= 40;
  }

  function scrollChatToBottom(smooth = false) {
    clearTimeout(chatResumeTimer);
    chatResumeTimer = null;
    chatUserScrolledUp = false;
    el.chatJumpBtn?.classList.add('hidden');
    ignoreChatScrollUntil = performance.now() + (smooth ? 600 : 120);
    if (smooth && el.chatFeed.scrollTo) {
      el.chatFeed.scrollTo({ top: el.chatFeed.scrollHeight, behavior: 'smooth' });
    } else {
      el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
    }
  }

  function scheduleChatAutoResume() {
    clearTimeout(chatResumeTimer);
    chatResumeTimer = setTimeout(() => {
      chatResumeTimer = null;
      if (chatUserScrolledUp) {
        scrollChatToBottom(true);
      }
    }, 10000);
  }

  el.chatFeed.addEventListener(
    'scroll',
    () => {
      if (performance.now() < ignoreChatScrollUntil) return;
      if (isChatNearBottom()) {
        clearTimeout(chatResumeTimer);
        chatResumeTimer = null;
        chatUserScrolledUp = false;
        el.chatJumpBtn?.classList.add('hidden');
      } else {
        chatUserScrolledUp = true;
        el.chatJumpBtn?.classList.remove('hidden');
        scheduleChatAutoResume();
      }
    },
    { passive: true },
  );

  el.chatFeed.addEventListener(
    'wheel',
    () => {
      if (chatUserScrolledUp) scheduleChatAutoResume();
    },
    { passive: true },
  );

  el.chatFeed.addEventListener(
    'touchmove',
    () => {
      if (chatUserScrolledUp) scheduleChatAutoResume();
    },
    { passive: true },
  );

  el.chatJumpBtn?.addEventListener('click', () => scrollChatToBottom(true));

  function renderChat() {
    if (!state) return;
    const chatKey =
      state.chat.length === 0
        ? 'empty'
        : `${state.chat.length}:${state.chat[state.chat.length - 1].id}`;
    if (chatKey === lastChatKey) return;
    lastChatKey = chatKey;

    const prevScrollTop = el.chatFeed.scrollTop;

    el.chatFeed.innerHTML = '';
    if (state.chat.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Chat messages and queue events will appear here.';
      el.chatFeed.appendChild(empty);
      return;
    }

    state.chat.forEach((entry) => {
      const row = document.createElement('div');
      row.className = `chat-entry kind-${entry.kind}`;

      if (entry.simulated) {
        const sim = document.createElement('span');
        sim.className = 'chat-sim-tag';
        sim.textContent = 'TEST';
        row.appendChild(sim);
      }

      if (entry.user) {
        const userSpan = document.createElement('span');
        userSpan.className = 'chat-user';
        userSpan.textContent = `@${entry.user.uniqueId}:`;
        row.appendChild(userSpan);
      }

      row.appendChild(document.createTextNode(entry.text));

      if (entry.note) {
        const note = document.createElement('span');
        note.className = 'chat-note';
        note.textContent = entry.note;
        row.appendChild(note);
      }

      el.chatFeed.appendChild(row);
    });

    if (!chatUserScrolledUp) {
      scrollChatToBottom(false);
    } else {
      ignoreChatScrollUntil = performance.now() + 120;
      el.chatFeed.scrollTop = prevScrollTop;
    }
  }

  function applySnapshot(snapshot, soundCue) {
    state = snapshot;
    if (typeof snapshot.serverNow === 'number') {
      serverOffsetMs = snapshot.serverNow - Date.now();
    }
    renderHeader();
    renderHero();
    renderList();
    renderGiftBumps();
    renderChat();
    if (!onboardingAutoOpened && snapshot?.settings && snapshot.settings.onboardingCompleted === false) {
      onboardingAutoOpened = true;
      openSetupWizard(1);
    }
    if (soundCue) {
      playCue(soundCue);
    }
  }

  // WebSocket Connection
  function connectWs() {
    clearTimeout(wsReconnectTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    el.wsBadge.className = 'ws-badge ws-connecting';
    el.wsBadge.textContent = 'WS…';

    ws.addEventListener('open', () => {
      el.wsBadge.className = 'ws-badge ws-open';
      el.wsBadge.textContent = 'Synced';
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'state' && msg.payload) {
          applySnapshot(msg.payload, msg.sound);
        }
      } catch {
        // Ignore malformed payloads.
      }
    });

    ws.addEventListener('close', () => {
      el.wsBadge.className = 'ws-badge ws-closed';
      el.wsBadge.textContent = 'Reconnecting…';
      wsReconnectTimer = setTimeout(connectWs, 1500);
    });

    ws.addEventListener('error', () => {
      ws.close();
    });
  }

  // Modals
  function openModal(id) {
    document.getElementById(id)?.classList.remove('hidden');
  }
  function closeModal(id) {
    document.getElementById(id)?.classList.add('hidden');
  }

  document.querySelectorAll('.close-modal').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close')));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target !== backdrop) return;
      if (backdrop.id === 'setupWizardModal') {
        dismissSetupWizard();
      } else {
        backdrop.classList.add('hidden');
      }
    });
  });

  // First-Launch Setup & Explanation Guide
  function updateWizardCmdPreviews() {
    const playCmd = el.wizPlayCmd.value.trim() || '!play';
    const hereCmd = el.wizHereCmd.value.trim() || '!here';
    el.wizPlayPreview.textContent = `${playCmd} Brookhaven`;
    el.wizHerePreview.textContent = hereCmd;
    el.wizObsHereCmd.textContent = hereCmd;
  }

  function renderGiftBumps() {
    if (!state) return;
    const enabled = Boolean(state.settings.giftBumpEnabled);
    const gifts = Array.isArray(state.gifts) ? state.gifts : [];

    el.giftCountBadge.textContent = String(gifts.length);
    el.giftModeBadge.textContent = enabled ? 'ON' : 'OFF';
    el.giftModeBadge.className = `gift-mode-badge ${enabled ? 'gift-mode-on' : 'gift-mode-off'}`;
    el.toggleGiftBumpBtn.textContent = enabled ? 'Disable Gift Bumps' : 'Enable Gift Bumps';
    el.clearGiftsBtn.classList.toggle('hidden', gifts.length === 0);

    el.giftBumpsList.innerHTML = '';

    if (gifts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gift-empty';
      empty.textContent = enabled
        ? 'Gift bumping is active — when viewers send TikTok gifts, who gifted and the game they want tested will appear here.'
        : 'Gift bumping is off. Enable it to automatically bump queued games higher by TikTok gift weight.';
      el.giftBumpsList.appendChild(empty);
      return;
    }

    gifts.forEach((rec) => {
      const row = document.createElement('div');
      row.className = 'gift-row';

      const main = document.createElement('div');
      main.className = 'gift-row-main';

      const user = document.createElement('span');
      user.className = 'gift-row-user';
      user.textContent = `@${rec.sender?.uniqueId || 'viewer'}`;

      const weight = document.createElement('span');
      weight.className = 'gift-row-weight';
      const qty = rec.giftCount > 1 ? `${rec.giftCount}× ` : '';
      weight.textContent = `🎁 ${qty}${rec.giftName} (${Number(rec.totalDiamonds).toLocaleString()} 💎)`;

      const arrow = document.createElement('span');
      arrow.className = 'gift-row-arrow';
      arrow.textContent = '→';

      const game = document.createElement('span');
      if (rec.gameTitle) {
        game.className = 'gift-row-game';
        game.textContent = rec.gameTitle;
      } else {
        game.className = 'gift-row-waiting';
        game.textContent = `Waiting for ${state.settings.playCommand}…`;
      }

      main.append(user, weight, arrow, game);

      const right = document.createElement('div');
      right.className = 'gift-row-right';

      if (rec.applied) {
        const posBadge = document.createElement('span');
        posBadge.className = 'gift-row-pos';
        const liveIdx = rec.gameItemId ? state.queue.findIndex((q) => q.id === rec.gameItemId) : -1;
        if (state.active && rec.gameItemId && state.active.id === rec.gameItemId) {
          posBadge.textContent = 'Active now';
        } else if (liveIdx !== -1) {
          posBadge.textContent = `Queue #${liveIdx + 1}`;
        } else if (rec.queuePosition) {
          posBadge.textContent = `Bumped #${rec.queuePosition}`;
        } else {
          posBadge.textContent = 'Boosted';
        }
        right.appendChild(posBadge);
      }

      const time = document.createElement('span');
      time.className = 'gift-row-time';
      time.textContent = formatRelative(rec.timestamp);
      right.appendChild(time);

      row.append(main, right);
      el.giftBumpsList.appendChild(row);
    });
  }

  function renderWizardSummary() {
    el.wizSummaryBar.innerHTML = '';
    const username = el.wizUsername.value.trim().replace(/^@+/, '');
    const playCmd = state?.settings?.playCommand || el.wizPlayCmd.value.trim() || '!play';
    const hereCmd = state?.settings?.hereCommand || el.wizHereCmd.value.trim() || '!here';
    const autoRotate = state?.settings ? Boolean(state.settings.autoAdvanceOnTimeout) : el.wizAutoRotateYes.checked;
    const giftBump = state?.settings ? Boolean(state.settings.giftBumpEnabled) : el.wizGiftBumpYes.checked;

    const pills = [
      username ? `TikTok: @${username}` : 'TikTok: set in top bar anytime',
      `Enter: ${playCmd}`,
      `Present: ${hereCmd}`,
      `Auto-rotate: ${autoRotate ? 'ON' : 'OFF'}`,
      `Gift bumps: ${giftBump ? 'ON' : 'OFF'}`,
    ];
    pills.forEach((text) => {
      const span = document.createElement('span');
      span.className = 'wizard-summary-pill';
      span.textContent = text;
      el.wizSummaryBar.appendChild(span);
    });
  }

  function setWizardObsVisible(visible) {
    el.wizObsDetails.classList.toggle('hidden', !visible);
    el.wizObsCard.classList.toggle('selected', visible);
    el.wizObsChoiceBtn.setAttribute('aria-expanded', String(visible));
    el.wizObsChoiceBtn.textContent = visible ? 'Hide OBS Setup Details' : 'Get OBS Setup Details';
    if (visible) {
      el.wizObsUrlInput.value = `${location.origin}/overlay?bg=transparent`;
      el.wizObsHereCmd.textContent = state?.settings?.hereCommand || el.wizHereCmd.value.trim() || '!here';
      el.wizObsDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function setWizardStep(step) {
    wizStep = step;
    el.wizStep1.classList.toggle('hidden', step !== 1);
    el.wizStep2.classList.toggle('hidden', step !== 2);
    el.wizStep3.classList.toggle('hidden', step !== 3);
    el.wizStepBadge.textContent = `Step ${step} of 3`;

    [el.wizProg1, el.wizProg2, el.wizProg3].forEach((seg, idx) => {
      const num = idx + 1;
      seg.classList.toggle('active', num === step);
      seg.classList.toggle('done', num < step);
    });

    if (step === 2) {
      updateWizardCmdPreviews();
    } else if (step === 3) {
      renderWizardSummary();
      setWizardObsVisible(false);
    }
  }

  function openSetupWizard(startStep = 1) {
    const s = state?.settings;
    el.wizUsername.value = (s?.tiktokUsername || el.tiktokUsernameInput.value || '').replace(/^@+/, '');
    const autoAdv = Boolean(s?.autoAdvanceOnTimeout);
    el.wizAutoRotateYes.checked = autoAdv;
    el.wizAutoRotateNo.checked = !autoAdv;
    const giftBump = Boolean(s?.giftBumpEnabled);
    el.wizGiftBumpYes.checked = giftBump;
    el.wizGiftBumpNo.checked = !giftBump;
    el.wizPlayCmd.value = s?.playCommand || '!play';
    el.wizHereCmd.value = s?.hereCommand || '!here';
    el.wizObsUrlInput.value = `${location.origin}/overlay?bg=transparent`;
    updateWizardCmdPreviews();
    setWizardObsVisible(false);
    setWizardStep(startStep);
    openModal('setupWizardModal');
    if (startStep === 1) {
      setTimeout(() => el.wizUsername.focus(), 50);
    }
  }

  async function markOnboardingDone() {
    if (state?.settings?.onboardingCompleted) return;
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ onboardingCompleted: true }),
      });
    } catch {
      // Non-fatal if server is busy
    }
  }

  function dismissSetupWizard() {
    closeModal('setupWizardModal');
    void markOnboardingDone();
  }

  el.setupGuideBtn.addEventListener('click', () => openSetupWizard(1));
  el.wizCloseBtn.addEventListener('click', dismissSetupWizard);
  el.wizSkipBtn.addEventListener('click', dismissSetupWizard);
  el.wizFinishBtn.addEventListener('click', dismissSetupWizard);

  el.wizNext1Btn.addEventListener('click', () => setWizardStep(2));
  el.wizBack2Btn.addEventListener('click', () => setWizardStep(1));
  el.wizBack3Btn.addEventListener('click', () => setWizardStep(2));

  el.wizPlayCmd.addEventListener('input', updateWizardCmdPreviews);
  el.wizHereCmd.addEventListener('input', updateWizardCmdPreviews);

  el.wizUsername.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      setWizardStep(2);
    }
  });

  el.wizSave2Btn.addEventListener('click', async () => {
    const username = el.wizUsername.value.trim().replace(/^@+/, '');
    const playCommand = el.wizPlayCmd.value.trim() || '!play';
    const hereCommand = el.wizHereCmd.value.trim() || '!here';
    const autoAdvanceOnTimeout = Boolean(el.wizAutoRotateYes.checked);
    const giftBumpEnabled = Boolean(el.wizGiftBumpYes.checked);

    el.wizSave2Btn.disabled = true;
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          tiktokUsername: username,
          autoAdvanceOnTimeout,
          giftBumpEnabled,
          playCommand,
          hereCommand,
          onboardingCompleted: true,
        }),
      });
      if (username) {
        el.tiktokUsernameInput.value = username;
      }
      setWizardStep(3);
      showToast('Setup preferences saved!');
    } catch (err) {
      showError(err.message);
    } finally {
      el.wizSave2Btn.disabled = false;
    }
  });

  async function openPopoutOverlayWindow() {
    try {
      const res = await fetch('/api/overlay/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bg: 'dark' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        showToast('Opened Pop-Out Window (no URL bar)');
        return;
      }
    } catch {
      // Fall back to standard popup window below.
    }
    window.open('/overlay?bg=dark', 'roblox-current-game', 'width=490,height=460,resizable=yes');
  }

  el.wizPopoutChoiceBtn.addEventListener('click', async () => {
    await markOnboardingDone();
    closeModal('setupWizardModal');
    await openPopoutOverlayWindow();
  });

  el.wizObsChoiceBtn.addEventListener('click', () => {
    const currentlyHidden = el.wizObsDetails.classList.contains('hidden');
    setWizardObsVisible(currentlyHidden);
  });

  el.wizCopyObsUrlBtn.addEventListener('click', async () => {
    const url = `${location.origin}/overlay?bg=transparent`;
    const copied = await copyTextToClipboard(url);
    if (copied) {
      el.wizCopyObsUrlBtn.textContent = '✓ Copied!';
      showToast('Copied OBS overlay URL!');
      setTimeout(() => {
        el.wizCopyObsUrlBtn.textContent = 'Copy URL';
      }, 2000);
    } else {
      el.wizObsUrlInput.select();
      showToast('Selected OBS overlay URL — press Ctrl+C to copy');
    }
  });

  // Match Picker Modal
  function updateMatchPagination(countOnPage) {
    const showBar = matchSearchHasPrev || matchSearchHasNext || matchSearchPage > 0;
    el.matchPagination.classList.toggle('hidden', !showBar);
    el.matchPrevBtn.disabled = matchSearchLoading || !matchSearchHasPrev;
    el.matchNextBtn.disabled = matchSearchLoading || !matchSearchHasNext;
    const startIdx = matchSearchPage * 8 + 1;
    const endIdx = matchSearchPage * 8 + Math.max(0, countOnPage);
    el.matchPageInfo.textContent =
      countOnPage > 0
        ? `Page ${matchSearchPage + 1} · Results ${startIdx}–${endIdx}`
        : `Page ${matchSearchPage + 1}`;
  }

  function renderMatchCandidates(candidates) {
    el.matchResults.innerHTML = '';
    if (!candidates || candidates.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        matchSearchPage > 0
          ? 'No more Roblox games on this page. Click Previous or try searching "Game Name - Creator".'
          : 'No Roblox games found for that query. Try "Game Name - Creator" or paste a Roblox Place ID / URL.';
      el.matchResults.appendChild(empty);
      updateMatchPagination(0);
      return;
    }

    candidates.forEach((game) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'match-option';
      btn.addEventListener('click', () => {
        if (!matchModalItemId) return;
        api(`/api/queue/${encodeURIComponent(matchModalItemId)}/match`, {
          method: 'POST',
          body: JSON.stringify({ game }),
        })
          .then(() => {
            closeModal('matchModal');
            showToast(`Matched to "${game.name}"`);
          })
          .catch((e) => showError(e.message));
      });

      btn.appendChild(makeIconBox(game.iconUrl, 'match-option-icon'));

      const meta = document.createElement('div');
      meta.className = 'match-option-meta';
      const title = document.createElement('div');
      title.className = 'match-option-title';
      title.textContent = game.name;
      const sub = document.createElement('div');
      sub.className = 'match-option-sub';
      const parts = [];
      if (game.creatorName) parts.push(`by ${game.creatorName}`);
      if (typeof game.playerCount === 'number') parts.push(formatPlayers(game.playerCount));
      parts.push(`Place ${game.rootPlaceId}`);
      sub.textContent = parts.join(' · ');
      meta.append(title, sub);
      btn.appendChild(meta);
      el.matchResults.appendChild(btn);
    });
    updateMatchPagination(candidates.length);
  }

  function openMatchModal(item) {
    matchModalItemId = item.id;
    matchSearchQuery = item.rawQuery;
    matchSearchPage = 0;
    matchSearchSessionId = '';
    matchSearchHasNext = false;
    matchSearchHasPrev = false;
    el.matchModalSubtitle.textContent = `Viewer typed "${item.rawQuery}" (@${item.submitter.uniqueId})`;
    el.matchSearchInput.value = item.rawQuery;
    if (item.candidates && item.candidates.length > 0) {
      renderMatchCandidates(item.candidates);
    }
    openModal('matchModal');
    // Fetch live paginated results so the Next button is ready immediately
    void runMatchSearch(item.rawQuery, 0, true);
  }

  async function runMatchSearch(query, page = 0, keepExistingWhileLoading = false) {
    const q = query.trim();
    if (!q) return;

    const isNewQuery = q.toLowerCase() !== matchSearchQuery.toLowerCase();
    if (isNewQuery) {
      matchSearchQuery = q;
      matchSearchSessionId = '';
      page = 0;
    }
    matchSearchPage = Math.max(0, page);
    matchSearchLoading = true;
    el.matchPrevBtn.disabled = true;
    el.matchNextBtn.disabled = true;

    if (!keepExistingWhileLoading) {
      el.matchResults.innerHTML = '';
      const loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = `Searching Roblox (Page ${matchSearchPage + 1})…`;
      el.matchResults.appendChild(loading);
    }

    try {
      const params = new URLSearchParams({
        q,
        page: String(matchSearchPage),
        pageSize: '8',
      });
      if (matchSearchSessionId) {
        params.set('sessionId', matchSearchSessionId);
      }
      const data = await fetch(`/api/roblox/search?${params.toString()}`).then((r) => r.json());
      if (matchSearchQuery.toLowerCase() !== q.toLowerCase()) return;
      matchSearchSessionId = data.sessionId || matchSearchSessionId;
      matchSearchHasNext = Boolean(data.hasNext);
      matchSearchHasPrev = Boolean(data.hasPrev);
      matchSearchLoading = false;
      renderMatchCandidates(data.candidates || []);
    } catch {
      matchSearchLoading = false;
      matchSearchHasNext = false;
      matchSearchHasPrev = matchSearchPage > 0;
      if (!keepExistingWhileLoading) {
        renderMatchCandidates([]);
      } else {
        updateMatchPagination(el.matchResults.querySelectorAll('.match-option').length);
      }
    }
  }

  el.matchSearchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    matchSearchSessionId = '';
    void runMatchSearch(el.matchSearchInput.value, 0, false);
  });

  el.matchPrevBtn.addEventListener('click', () => {
    if (matchSearchLoading || matchSearchPage <= 0) return;
    void runMatchSearch(matchSearchQuery || el.matchSearchInput.value, matchSearchPage - 1, false);
  });

  el.matchNextBtn.addEventListener('click', () => {
    if (matchSearchLoading || !matchSearchHasNext) return;
    void runMatchSearch(matchSearchQuery || el.matchSearchInput.value, matchSearchPage + 1, false);
  });

  el.matchClearBtn.addEventListener('click', () => {
    if (!matchModalItemId) return;
    api(`/api/queue/${encodeURIComponent(matchModalItemId)}/match`, {
      method: 'POST',
      body: JSON.stringify({ game: null }),
    })
      .then(() => {
        closeModal('matchModal');
        showToast('Keeping custom submitted title');
      })
      .catch((e) => showError(e.message));
  });

  // Connect Form
  el.connectForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    ensureAudio();
    showError('');
    if (state?.tiktok?.state === 'connected') {
      await api('/api/tiktok/disconnect', { method: 'POST' }).catch((err) => showError(err.message));
      return;
    }
    const username = el.tiktokUsernameInput.value.trim();
    if (!username) {
      showError('Enter your TikTok @username first.');
      return;
    }
    el.connectBtn.disabled = true;
    el.connectBtn.textContent = 'Connecting…';
    try {
      await api('/api/tiktok/connect', {
        method: 'POST',
        body: JSON.stringify({ username }),
      });
      showToast(`Connected to @${username.replace(/^@+/, '')}`);
    } catch (err) {
      showError(err.message);
      renderHeader();
    }
  });

  el.errorBannerClose.addEventListener('click', () => showError(''));

  // Overlay Buttons
  el.popoutBtn.addEventListener('click', () => {
    void openPopoutOverlayWindow();
  });

  el.copyOverlayBtn.addEventListener('click', async () => {
    const url = `${location.origin}/overlay?bg=transparent`;
    const copied = await copyTextToClipboard(url);
    if (copied) {
      showToast('Copied OBS overlay URL!');
    } else {
      showError(`Copy OBS Browser Source URL: ${url}`);
    }
  });

  // Open on Local Mobile Modal
  async function loadMobileNetworkInfo(selectedIp = '') {
    try {
      const qs = selectedIp ? `?ip=${encodeURIComponent(selectedIp)}` : '';
      const data = await fetch(`/api/network-info${qs}`).then((r) => r.json());
      const url = data.primaryUrl || `${location.origin}/mobile`;
      el.mobileUrlInput.value = url;
      el.openMobilePreviewLink.href = '/mobile';
      if (data.qrDataUrl) {
        el.mobileQrImg.src = data.qrDataUrl;
      }

      const addrs = Array.isArray(data.addresses) ? data.addresses : [];
      if (addrs.length > 1) {
        el.mobileIpWrap.classList.remove('hidden');
        if (el.mobileIpSelect.options.length !== addrs.length) {
          el.mobileIpSelect.innerHTML = '';
          addrs.forEach((a) => {
            const opt = document.createElement('option');
            opt.value = a.address;
            opt.textContent = `${a.name} — ${a.address}`;
            el.mobileIpSelect.appendChild(opt);
          });
        }
        el.mobileIpSelect.value = data.selectedAddress || addrs[0].address;
      } else {
        el.mobileIpWrap.classList.add('hidden');
      }
    } catch {
      el.mobileUrlInput.value = `${location.origin}/mobile`;
      el.mobileIpWrap.classList.add('hidden');
    }
  }

  el.openMobileBtn.addEventListener('click', () => {
    openModal('mobileLinkModal');
    void loadMobileNetworkInfo();
  });

  el.mobileIpSelect.addEventListener('change', () => {
    void loadMobileNetworkInfo(el.mobileIpSelect.value);
  });

  el.copyMobileUrlBtn.addEventListener('click', async () => {
    const url = el.mobileUrlInput.value.trim();
    if (!url) return;
    const copied = await copyTextToClipboard(url);
    if (copied) {
      el.copyMobileUrlBtn.textContent = '✓ Copied';
      showToast('Copied local mobile URL!');
      setTimeout(() => {
        el.copyMobileUrlBtn.textContent = 'Copy';
      }, 2000);
    }
  });

  // Tabs & Queue Actions
  el.tabQueue.addEventListener('click', () => {
    activeTab = 'queue';
    renderList();
  });
  el.tabHistory.addEventListener('click', () => {
    activeTab = 'history';
    renderList();
  });

  el.pauseQueueBtn.addEventListener('click', async () => {
    if (!state) return;
    const nextPaused = !state.settings.queuePaused;
    try {
      await api('/api/queue/pause', {
        method: 'POST',
        body: JSON.stringify({ paused: nextPaused }),
      });
      showToast(nextPaused ? 'Queue paused — new entries closed' : 'Queue resumed!');
    } catch (err) {
      showError(err.message);
    }
  });

  el.pauseNoteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/queue/pause', {
        method: 'POST',
        body: JSON.stringify({ paused: true, note: el.pauseNoteInput.value.trim() }),
      });
      showToast('Updated pause note');
    } catch (err) {
      showError(err.message);
    }
  });

  el.openAddGameBtn.addEventListener('click', () => {
    el.addGameQueryInput.value = '';
    openModal('addGameModal');
    setTimeout(() => el.addGameQueryInput.focus(), 50);
  });

  el.addGameForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    ensureAudio();
    const query = el.addGameQueryInput.value.trim();
    const username = el.addGameUserInput.value.trim() || 'streamer';
    if (!query) return;
    try {
      await api('/api/queue/add', {
        method: 'POST',
        body: JSON.stringify({ query, username }),
      });
      closeModal('addGameModal');
      showToast(`Added "${query}"`);
    } catch (err) {
      showError(err.message);
    }
  });

  el.clearScopeBtn.addEventListener('click', () => {
    const label = activeTab === 'queue' ? 'queued games' : 'history';
    if (!window.confirm(`Clear all ${label}?`)) return;
    api('/api/queue/clear', {
      method: 'POST',
      body: JSON.stringify({ scope: activeTab }),
    }).catch((e) => showError(e.message));
  });

  // Settings Modal
  el.settingsBtn.addEventListener('click', () => {
    if (!state) return;
    const s = state.settings;
    el.setPlayCmd.value = s.playCommand;
    el.setHereCmd.value = s.hereCommand;
    el.setConfirmSec.value = String(s.confirmSeconds);
    el.setDupPolicy.value = s.duplicateUserPolicy;
    el.setAutoAdvance.checked = Boolean(s.autoAdvanceOnTimeout);
    el.setGiftBumpEnabled.checked = Boolean(s.giftBumpEnabled);
    el.setSoundEnabled.checked = Boolean(s.soundEnabled);
    el.setAnonymousTelemetry.checked = s.anonymousTelemetry !== false;
    el.setAutoScrollSec.value = String(s.autoScrollIntervalSec ?? 15);
    el.setEulerKey.value = '';
    el.setClearEuler.checked = false;
    el.eulerKeyLabel.textContent = s.hasEulerApiKey
      ? 'Optional EulerStream API Key (key saved — enter new to replace)'
      : 'Optional EulerStream API Key (only needed if TikTok rate-limits)';
    el.clearEulerWrap.classList.toggle('hidden', !s.hasEulerApiKey);
    openModal('settingsModal');
  });

  el.settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      playCommand: el.setPlayCmd.value.trim(),
      hereCommand: el.setHereCmd.value.trim(),
      confirmSeconds: Number(el.setConfirmSec.value),
      duplicateUserPolicy: el.setDupPolicy.value,
      autoAdvanceOnTimeout: el.setAutoAdvance.checked,
      giftBumpEnabled: el.setGiftBumpEnabled.checked,
      soundEnabled: el.setSoundEnabled.checked,
      anonymousTelemetry: el.setAnonymousTelemetry.checked,
      autoScrollIntervalSec: Number(el.setAutoScrollSec.value),
    };
    const newKey = el.setEulerKey.value.trim();
    if (el.setClearEuler.checked) {
      payload.clearEulerApiKey = true;
    } else if (newKey) {
      payload.eulerApiKey = newKey;
    }
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      closeModal('settingsModal');
      showToast('Settings saved');
    } catch (err) {
      showError(err.message);
    }
  });

  // Chat Simulator
  el.simToggleBtn.addEventListener('click', () => {
    const isHidden = el.simBody.classList.toggle('hidden');
    el.simToggleBtn.setAttribute('aria-expanded', String(!isHidden));
    el.simChevron.textContent = isHidden ? '▸' : '▾';
  });

  el.simUseActiveBtn.addEventListener('click', () => {
    if (state?.active?.submitter?.uniqueId) {
      el.simBody.classList.remove('hidden');
      el.simToggleBtn.setAttribute('aria-expanded', 'true');
      el.simChevron.textContent = '▾';
      el.simUserInput.value = state.active.submitter.uniqueId;
      el.simMsgInput.value = state.settings.hereCommand;
      el.simMsgInput.focus();
    } else {
      showToast('No active game right now.');
    }
  });

  async function sendSimulatedChat(customText) {
    ensureAudio();
    const username = el.simUserInput.value.trim() || 'tester1';
    const comment = (customText !== undefined ? customText : el.simMsgInput.value).trim();
    if (!comment) return;
    try {
      const data = await api('/api/simulate/chat', {
        method: 'POST',
        body: JSON.stringify({ username, comment }),
      });
      if (data.result === 'queue_paused') {
        showToast('Queue is paused — new entry blocked');
      } else if (data.result === 'duplicate_ignored') {
        showToast('Ignored: user already in queue');
      } else if (data.result === 'duplicate_game') {
        showToast('Ignored: that game is already in the queue');
      }
      if (customText === undefined) {
        el.simMsgInput.value = '';
      }
    } catch (err) {
      showError(err.message);
    }
  }

  el.simSendBtn.addEventListener('click', () => sendSimulatedChat());
  el.simMsgInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendSimulatedChat();
    }
  });

  document.querySelectorAll('.chip[data-sim]').forEach((chip) => {
    chip.addEventListener('click', () => {
      sendSimulatedChat(chip.getAttribute('data-sim'));
    });
  });

  document.querySelectorAll('.chip[data-sim-gift]').forEach((chip) => {
    chip.addEventListener('click', async () => {
      ensureAudio();
      const spec = (chip.getAttribute('data-sim-gift') || '').split(':');
      const giftName = spec[0] || 'Rose';
      const giftCount = Number(spec[1]) || 1;
      const unitDiamonds = Number(spec[2]) || 1;
      const username = el.simUserInput.value.trim() || 'tester1';
      try {
        const data = await api('/api/simulate/gift', {
          method: 'POST',
          body: JSON.stringify({ username, giftName, giftCount, unitDiamonds }),
        });
        if (data.result === 'disabled') {
          showToast('Gift received — turn on Gift Bumps to boost queue');
        } else if (data.result === 'bumped' && data.queuePosition) {
          showToast(`🎁 Bumped @${username.replace(/^@+/, '')} to #${data.queuePosition}!`);
        } else if (data.result === 'pending') {
          showToast(`🎁 Saved ${unitDiamonds * giftCount} 💎 boost for @${username.replace(/^@+/, '')}'s next game!`);
        }
      } catch (err) {
        showError(err.message);
      }
    });
  });

  el.toggleGiftBumpBtn.addEventListener('click', async () => {
    if (!state) return;
    const nextEnabled = !state.settings.giftBumpEnabled;
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ giftBumpEnabled: nextEnabled }),
      });
      showToast(nextEnabled ? 'Gift bumps enabled!' : 'Gift bumps disabled');
    } catch (err) {
      showError(err.message);
    }
  });

  el.clearGiftsBtn.addEventListener('click', () => {
    api('/api/gifts/clear', { method: 'POST' })
      .then(() => showToast('Cleared Gift Bumps log'))
      .catch((e) => showError(e.message));
  });

  // Keyboard / timer loop
  setInterval(updateLiveTimers, 100);
  setInterval(() => {
    if (state && activeTab === 'queue') {
      renderList();
    }
  }, 15000);

  // Initial load + WS connect
  fetch('/api/state')
    .then((r) => r.json())
    .then((snapshot) => applySnapshot(snapshot))
    .catch(() => {})
    .finally(connectWs);
})();
