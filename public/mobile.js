(() => {
  'use strict';

  let state = null;
  let serverOffsetMs = 0;
  let activeView = 'split';
  let ws = null;
  let wsReconnectTimer = null;
  let chatScrolledUp = false;
  let chatResumeTimer = null;
  let ignoreChatScrollUntil = 0;
  let lastChatKey = '';
  let lastHeroKey = '';

  const el = {
    liveStatus: document.getElementById('mobLiveStatus'),
    pauseBtn: document.getElementById('mobPauseBtn'),
    wsBadge: document.getElementById('mobWsBadge'),
    hero: document.getElementById('mobHero'),
    heroContent: document.getElementById('mobHeroContent'),
    queueCount: document.getElementById('mobQueueCount'),
    giftCount: document.getElementById('mobGiftCount'),
    main: document.getElementById('mobMain'),
    queueSection: document.getElementById('mobQueueSection'),
    chatSection: document.getElementById('mobChatSection'),
    giftsSection: document.getElementById('mobGiftsSection'),
    queueSub: document.getElementById('mobQueueSub'),
    queueList: document.getElementById('mobQueueList'),
    cmdHint: document.getElementById('mobCmdHint'),
    chatFeed: document.getElementById('mobChatFeed'),
    chatJump: document.getElementById('mobChatJump'),
    giftMode: document.getElementById('mobGiftMode'),
    giftsList: document.getElementById('mobGiftsList'),
    toast: document.getElementById('mobToast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2400);
  }

  function safeHttpUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
    } catch {
      return '';
    }
  }

  function formatElapsed(ts) {
    if (!ts) return '0:00';
    const totalSec = Math.max(0, Math.floor((Date.now() + serverOffsetMs - ts) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = String(totalSec % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function formatRelative(ts) {
    if (!ts) return '';
    const sec = Math.max(0, Math.floor((Date.now() + serverOffsetMs - ts) / 1000));
    if (sec < 60) return `${sec}s ago`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    return `${Math.floor(min / 60)}h ago`;
  }

  function makeIcon(iconUrl, className) {
    const wrap = document.createElement('div');
    wrap.className = className;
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
    } else {
      setFallback();
    }
    return wrap;
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    if (data.state) applySnapshot(data.state);
    return data;
  }

  function setView(view) {
    activeView = view;
    el.main.className = `mob-main view-${view}`;
    el.queueSection.classList.toggle('hidden', view !== 'split' && view !== 'queue');
    el.chatSection.classList.toggle('hidden', view !== 'split' && view !== 'chat');
    el.giftsSection.classList.toggle('hidden', view !== 'gifts');

    document.querySelectorAll('.mob-tab').forEach((btn) => {
      const match = btn.getAttribute('data-view') === view;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-selected', String(match));
    });

    if ((view === 'split' || view === 'chat') && !chatScrolledUp) {
      scrollChatBottom();
    }
  }

  document.querySelectorAll('.mob-tab').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.getAttribute('data-view') || 'split'));
  });

  function scrollChatBottom() {
    ignoreChatScrollUntil = performance.now() + 180;
    el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
    el.chatJump.classList.add('hidden');
  }

  el.chatFeed.addEventListener('scroll', () => {
    if (performance.now() < ignoreChatScrollUntil) return;
    const dist = el.chatFeed.scrollHeight - el.chatFeed.scrollTop - el.chatFeed.clientHeight;
    if (dist <= 28) {
      chatScrolledUp = false;
      clearTimeout(chatResumeTimer);
      el.chatJump.classList.add('hidden');
    } else {
      chatScrolledUp = true;
      el.chatJump.classList.remove('hidden');
      clearTimeout(chatResumeTimer);
      chatResumeTimer = setTimeout(() => {
        chatScrolledUp = false;
        scrollChatBottom();
      }, 10000);
    }
  });

  el.chatJump.addEventListener('click', () => {
    chatScrolledUp = false;
    clearTimeout(chatResumeTimer);
    scrollChatBottom();
  });

  el.pauseBtn.addEventListener('click', async () => {
    if (!state) return;
    const nextPaused = !state.settings.queuePaused;
    try {
      await api('/api/queue/pause', {
        method: 'POST',
        body: JSON.stringify({ paused: nextPaused }),
      });
      showToast(nextPaused ? 'Queue paused' : 'Queue resumed');
    } catch (err) {
      showToast(err.message);
    }
  });

  function renderHeader() {
    if (!state) return;
    const { tiktok, settings } = state;
    if (tiktok.state === 'connected') {
      const viewers = typeof tiktok.viewerCount === 'number' ? ` · ${tiktok.viewerCount}` : '';
      el.liveStatus.textContent = `LIVE @${tiktok.username}${viewers}`;
      el.liveStatus.className = 'mob-live-pill mob-live-on';
    } else if (tiktok.state === 'connecting') {
      el.liveStatus.textContent = `Connecting @${tiktok.username}…`;
      el.liveStatus.className = 'mob-live-pill mob-live-conn';
    } else {
      el.liveStatus.textContent = 'Offline';
      el.liveStatus.className = 'mob-live-pill';
    }

    const paused = Boolean(settings.queuePaused);
    el.pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    el.pauseBtn.className = paused ? 'mob-btn mob-btn-warn mob-btn-xs' : 'mob-btn mob-btn-ghost mob-btn-xs';
    el.cmdHint.textContent = `${settings.playCommand} <game> · ${settings.hereCommand}`;
    el.queueCount.textContent = String(state.queue.length);
    el.giftCount.textContent = String((state.gifts || []).length);
  }

  function renderHero() {
    if (!state) return;
    const active = state.active;
    const nextItem = state.queue[0] || null;
    const settings = state.settings;

    const key = [
      active?.id || 'idle',
      active?.status || '',
      active?.displayTitle || '',
      active?.lookupStatus || '',
      active?.robloxGame?.iconUrl || '',
      active?.robloxGame?.rootPlaceId || '',
      active?.urlRequestedAt || 0,
      active?.giftDiamonds || 0,
      nextItem?.id || '',
      nextItem?.displayTitle || '',
      settings.confirmSeconds,
      settings.queuePaused ? 'paused' : 'open',
    ].join('|');

    if (key === lastHeroKey) return;
    lastHeroKey = key;

    el.heroContent.innerHTML = '';

    if (!active) {
      el.hero.className = 'mob-hero mob-hero-idle';
      const row = document.createElement('div');
      row.className = 'mob-hero-idle-row';

      const copy = document.createElement('div');
      copy.className = 'mob-hero-idle-copy';
      const title = document.createElement('strong');
      const sub = document.createElement('span');
      if (nextItem) {
        title.textContent = 'Ready for the next game';
        sub.textContent = `Up next: ${nextItem.displayTitle} (@${nextItem.submitter.uniqueId})`;
      } else {
        title.textContent = settings.queuePaused ? 'Queue paused' : 'Waiting for game requests';
        sub.textContent = `Viewers type ${settings.playCommand} <game> in TikTok chat`;
      }
      copy.append(title, sub);
      row.appendChild(copy);

      if (nextItem) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mob-btn mob-btn-primary';
        btn.textContent = 'Start Next →';
        btn.addEventListener('click', () => {
          api(`/api/queue/${encodeURIComponent(nextItem.id)}/activate`, { method: 'POST' }).catch((e) =>
            showToast(e.message),
          );
        });
        row.appendChild(btn);
      }

      el.heroContent.appendChild(row);
      return;
    }

    el.hero.className = `mob-hero mob-hero-${active.status}`;

    const top = document.createElement('div');
    top.className = 'mob-hero-top';
    top.appendChild(makeIcon(active.robloxGame?.iconUrl, 'mob-hero-icon'));

    const info = document.createElement('div');
    info.className = 'mob-hero-info';

    const badges = document.createElement('div');
    badges.className = 'mob-hero-badges';

    const statePill = document.createElement('span');
    if (active.status === 'waiting_here') {
      statePill.className = 'mob-state-pill pill-wait';
      statePill.textContent = `WAIT ${settings.hereCommand}`;
    } else if (active.status === 'playing') {
      statePill.className = 'mob-state-pill pill-play';
      statePill.textContent = 'Now playing';
    } else {
      statePill.className = 'mob-state-pill pill-out';
      statePill.textContent = 'Timed out';
    }
    badges.appendChild(statePill);

    if (active.status === 'waiting_here') {
      const tPill = document.createElement('span');
      tPill.id = 'mobTimerPill';
      tPill.className = 'mob-timer-pill';
      tPill.textContent = `${active.timerDurationSec || settings.confirmSeconds}s`;
      badges.appendChild(tPill);
    } else if (active.status === 'playing' && active.confirmedAt) {
      const ePill = document.createElement('span');
      ePill.id = 'mobElapsedPill';
      ePill.className = 'mob-elapsed-pill';
      ePill.textContent = `⏱ ${formatElapsed(active.confirmedAt)}`;
      badges.appendChild(ePill);
    }

    if ((active.giftDiamonds || 0) > 0) {
      const gPill = document.createElement('span');
      gPill.className = 'mob-gift-pill';
      gPill.textContent = `🎁 ${Number(active.giftDiamonds).toLocaleString()} 💎`;
      badges.appendChild(gPill);
    }

    const title = document.createElement('div');
    title.className = 'mob-hero-title';
    title.textContent = active.displayTitle;

    const sub = document.createElement('div');
    sub.className = 'mob-hero-sub';
    sub.textContent = `@${active.submitter.uniqueId}` + (active.urlRequestedAt ? ' · Asked for URL ✓' : '');

    info.append(badges, title, sub);
    top.appendChild(info);
    el.heroContent.appendChild(top);

    const actions = document.createElement('div');
    actions.className = 'mob-hero-actions';

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = active.status === 'playing' ? 'mob-btn mob-btn-success' : 'mob-btn mob-btn-primary';
    nextBtn.textContent = nextItem ? 'Next Game →' : 'Finish';
    nextBtn.addEventListener('click', () => {
      api('/api/active/next', { method: 'POST' }).catch((e) => showToast(e.message));
    });
    actions.appendChild(nextBtn);

    if (active.status === 'waiting_here' || active.status === 'timed_out') {
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'mob-btn';
      confirmBtn.textContent = 'Confirm';
      confirmBtn.addEventListener('click', () => {
        api('/api/active/confirm', { method: 'POST' }).catch((e) => showToast(e.message));
      });
      actions.appendChild(confirmBtn);

      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'mob-btn';
      retryBtn.textContent = `Retry ${settings.confirmSeconds}s`;
      retryBtn.addEventListener('click', () => {
        api('/api/active/retry', { method: 'POST' }).catch((e) => showToast(e.message));
      });
      actions.appendChild(retryBtn);
    }

    if (active.lookupStatus === 'unmatched' || active.lookupStatus === 'error') {
      const askBtn = document.createElement('button');
      askBtn.type = 'button';
      askBtn.className = 'mob-btn mob-btn-warn';
      askBtn.textContent = 'Ask for URL';
      askBtn.addEventListener('click', () => {
        api(`/api/queue/${encodeURIComponent(active.id)}/ask-url`, { method: 'POST' })
          .then(() => showToast(`Asked @${active.submitter.uniqueId} on overlay`))
          .catch((e) => showToast(e.message));
      });
      actions.appendChild(askBtn);
    }

    const placeId = Number(active.robloxGame?.rootPlaceId);
    if (Number.isSafeInteger(placeId) && placeId > 0) {
      const launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.className = 'mob-btn';
      launchBtn.textContent = 'Launch PC ▶';
      launchBtn.addEventListener('click', () => {
        fetch('/api/roblox/launch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ placeId }),
        })
          .then(() => showToast(`Launching "${active.displayTitle}" on PC…`))
          .catch(() => showToast('Could not launch on PC'));
      });
      actions.appendChild(launchBtn);
    }

    el.heroContent.appendChild(actions);
  }

  function renderQueue() {
    if (!state) return;
    el.queueList.innerHTML = '';
    el.queueSub.textContent =
      state.queue.length > 0 ? `${state.queue.length} waiting · tap to start` : 'Queue empty';

    if (state.queue.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mob-empty';
      empty.textContent = `No games queued yet. Viewers type ${state.settings.playCommand} <game> in TikTok chat.`;
      el.queueList.appendChild(empty);
      return;
    }

    state.queue.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'mob-q-row' + ((item.giftDiamonds || 0) > 0 ? ' has-gift' : '');
      row.addEventListener('click', () => {
        api(`/api/queue/${encodeURIComponent(item.id)}/activate`, { method: 'POST' })
          .then(() => showToast(`Started "${item.displayTitle}"`))
          .catch((e) => showToast(e.message));
      });

      const pos = document.createElement('span');
      pos.className = 'mob-q-pos';
      pos.textContent = `#${idx + 1}`;

      const icon = makeIcon(item.robloxGame?.iconUrl, 'mob-q-icon');

      const info = document.createElement('div');
      info.className = 'mob-q-info';
      const title = document.createElement('div');
      title.className = 'mob-q-title';
      title.textContent = item.displayTitle;

      const meta = document.createElement('div');
      meta.className = 'mob-q-meta';
      const userSpan = document.createElement('span');
      userSpan.textContent = `@${item.submitter.uniqueId}`;
      meta.appendChild(userSpan);

      if ((item.giftDiamonds || 0) > 0) {
        const gp = document.createElement('span');
        gp.className = 'mob-gift-pill';
        gp.textContent = `🎁 ${Number(item.giftDiamonds).toLocaleString()} 💎`;
        meta.appendChild(gp);
      }

      info.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'mob-q-actions';
      actions.addEventListener('click', (e) => e.stopPropagation());

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'mob-btn mob-btn-danger mob-btn-xs';
      rmBtn.textContent = '✕';
      rmBtn.ariaLabel = 'Remove game';
      rmBtn.addEventListener('click', () => {
        api(`/api/queue/${encodeURIComponent(item.id)}`, { method: 'DELETE' }).catch((e) =>
          showToast(e.message),
        );
      });
      actions.appendChild(rmBtn);

      row.append(pos, icon, info, actions);
      el.queueList.appendChild(row);
    });
  }

  function renderChat() {
    if (!state) return;
    const chat = state.chat || [];
    const last = chat[chat.length - 1];
    const key = `${chat.length}:${last?.id || ''}`;
    if (key === lastChatKey) return;
    lastChatKey = key;

    const prevTop = el.chatFeed.scrollTop;
    el.chatFeed.innerHTML = '';

    if (chat.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mob-empty';
      empty.textContent = 'Live TikTok chat messages, !play requests, !here check-ins, and gifts will appear here.';
      el.chatFeed.appendChild(empty);
      return;
    }

    chat.forEach((entry) => {
      const row = document.createElement('div');
      row.className = `mob-chat-entry kind-${entry.kind}`;

      if (entry.user) {
        const u = document.createElement('span');
        u.className = 'mob-chat-user';
        u.textContent = `@${entry.user.uniqueId}:`;
        row.appendChild(u);
      }

      row.appendChild(document.createTextNode(entry.text));

      if (entry.note) {
        const note = document.createElement('span');
        note.className = 'mob-chat-note';
        note.textContent = entry.note;
        row.appendChild(note);
      }

      el.chatFeed.appendChild(row);
    });

    if (!chatScrolledUp) {
      scrollChatBottom();
    } else {
      ignoreChatScrollUntil = performance.now() + 120;
      el.chatFeed.scrollTop = prevTop;
    }
  }

  function renderGifts() {
    if (!state) return;
    const gifts = state.gifts || [];
    el.giftMode.textContent = state.settings.giftBumpEnabled ? 'Gift Bumps ON' : 'Gift Bumps OFF';
    el.giftsList.innerHTML = '';

    if (gifts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mob-empty';
      empty.textContent = state.settings.giftBumpEnabled
        ? 'No TikTok gifts yet. Viewers who gift will appear here with the game they want tested.'
        : 'Gift bumps are currently off (enable in Desktop Settings).';
      el.giftsList.appendChild(empty);
      return;
    }

    gifts.forEach((rec) => {
      const card = document.createElement('div');
      card.className = 'mob-gift-row';

      const top = document.createElement('div');
      top.className = 'mob-gift-top';
      const who = document.createElement('strong');
      who.textContent = `@${rec.sender?.uniqueId || 'viewer'}`;
      const pill = document.createElement('span');
      pill.className = 'mob-gift-pill';
      const qty = rec.giftCount > 1 ? `${rec.giftCount}× ` : '';
      pill.textContent = `🎁 ${qty}${rec.giftName} (${Number(rec.totalDiamonds).toLocaleString()} 💎)`;
      top.append(who, pill);

      const bottom = document.createElement('div');
      bottom.className = 'mob-gift-top';
      const game = document.createElement('span');
      game.className = 'mob-gift-game';
      game.textContent = rec.gameTitle || `Waiting for ${state.settings.playCommand}…`;
      const when = document.createElement('span');
      when.className = 'mob-panel-sub';
      when.textContent = formatRelative(rec.timestamp);
      bottom.append(game, when);

      card.append(top, bottom);
      el.giftsList.appendChild(card);
    });
  }

  function updateTimers() {
    if (!state?.active) return;
    if (state.active.status === 'waiting_here' && state.active.timerEndsAt) {
      const pill = document.getElementById('mobTimerPill');
      if (pill) {
        const rem = Math.max(0, Math.ceil((state.active.timerEndsAt - (Date.now() + serverOffsetMs)) / 1000));
        pill.textContent = `${rem}s`;
      }
    } else if (state.active.status === 'playing' && state.active.confirmedAt) {
      const pill = document.getElementById('mobElapsedPill');
      if (pill) {
        pill.textContent = `⏱ ${formatElapsed(state.active.confirmedAt)}`;
      }
    }
  }

  function applySnapshot(snapshot) {
    state = snapshot;
    if (typeof snapshot.serverNow === 'number') {
      serverOffsetMs = snapshot.serverNow - Date.now();
    }
    renderHeader();
    renderHero();
    renderQueue();
    renderChat();
    renderGifts();
  }

  function connectWs() {
    clearTimeout(wsReconnectTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    el.wsBadge.className = 'mob-ws mob-ws-conn';
    el.wsBadge.textContent = '…';

    ws.addEventListener('open', () => {
      el.wsBadge.className = 'mob-ws mob-ws-ok';
      el.wsBadge.textContent = 'Synced';
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'state' && msg.payload) applySnapshot(msg.payload);
      } catch {}
    });

    ws.addEventListener('close', () => {
      el.wsBadge.className = 'mob-ws mob-ws-conn';
      el.wsBadge.textContent = 'Reconnecting';
      wsReconnectTimer = setTimeout(connectWs, 1500);
    });

    ws.addEventListener('error', () => ws.close());
  }

  setInterval(updateTimers, 250);

  fetch('/api/state')
    .then((r) => r.json())
    .then(applySnapshot)
    .catch(() => {})
    .finally(connectWs);
})();
