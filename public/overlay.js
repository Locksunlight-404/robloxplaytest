(() => {
  'use strict';

  const params = new URLSearchParams(location.search);
  const bgMode = params.get('bg') === 'transparent' ? 'bg-transparent' : 'bg-dark';
  const showQueue = params.get('queue') !== '0';
  const autoScrollEnabled = params.get('autoscroll') !== '0';
  const parsedLimit = Number(params.get('limit'));
  const queueLimit =
    Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : Infinity;

  document.body.className = bgMode;

  const card = document.getElementById('overlayCard');
  const main = document.getElementById('overlayMain');
  const progress = document.getElementById('overlayProgress');
  const progressFill = document.getElementById('overlayProgressFill');
  const footer = document.getElementById('overlayFooter');
  const joinBar = document.getElementById('overlayJoinBar');
  const toastEl = document.getElementById('overlayToast');

  let state = null;
  let serverOffsetMs = 0;
  let lastRenderKey = '';

  // Auto-scroll sweep state machine:
  // 'at_top' -> 'scrolling_down' -> 'at_bottom' -> 'scrolling_up' -> 'at_top'
  let scrollListEl = null;
  let scrollPhase = 'at_top';
  let phaseStartAt = performance.now();
  let phaseDurationMs = 15000;
  let sweepStartPos = 0;
  let sweepTargetPos = 0;
  let isHoveringList = false;
  let userScrollPausedUntil = 0;
  let wasPaused = false;
  let lastIntervalSec = 15;

  // New game toast & highlight state
  let hasInitializedQueue = false;
  const seenQueueIds = new Set();
  const newlyAddedUntil = new Map();
  const toastQueue = [];
  let currentToastItemId = null;
  let toastHideTimer = null;
  let toastCleanupTimer = null;

  function formatElapsed(ts) {
    if (!ts) return '0:00';
    const totalSec = Math.max(0, Math.floor((Date.now() + serverOffsetMs - ts) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = String(totalSec % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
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

  function makeIcon(iconUrl, className = 'ov-icon') {
    const box = document.createElement('div');
    box.className = className;
    const setFallback = () => {
      box.innerHTML = '';
      const fb = document.createElement('img');
      fb.src = '/brand-icon.svg';
      fb.alt = '';
      box.appendChild(fb);
    };
    const safeUrl = safeHttpUrl(iconUrl);
    if (safeUrl) {
      const img = document.createElement('img');
      img.src = safeUrl;
      img.alt = '';
      img.addEventListener('error', setFallback);
      box.appendChild(img);
    } else {
      setFallback();
    }
    return box;
  }

  function fitHeroTitle() {
    const titleEl = main.querySelector('.ov-title');
    if (!titleEl) return;

    // Reset inline override so CSS fluid clamp() size takes effect first.
    titleEl.style.fontSize = '';
    const availableWidth = titleEl.clientWidth;
    if (availableWidth <= 0) return;

    let size = parseFloat(getComputedStyle(titleEl).fontSize) || 22;
    const minSize = 13;
    while (titleEl.scrollWidth > availableWidth + 1 && size > minSize) {
      size -= 1;
      titleEl.style.fontSize = `${size}px`;
    }
  }

  function easeInOutSine(t) {
    return -(Math.cos(Math.PI * t) - 1) / 2;
  }

  function getScrollIntervalSec() {
    const raw = Number(state?.settings?.autoScrollIntervalSec);
    if (!Number.isFinite(raw)) return 15;
    if (raw <= 0) return 0;
    return Math.max(3, Math.min(120, raw));
  }

  function attachListScrollHandlers(list) {
    // Only pause on genuine user input — never on asynchronous `scroll` events,
    // which previously caused programmatic steps to pause themselves.
    list.addEventListener('mouseenter', () => {
      isHoveringList = true;
    });
    list.addEventListener('mouseleave', () => {
      isHoveringList = false;
    });
    list.addEventListener(
      'wheel',
      () => {
        userScrollPausedUntil = performance.now() + 4500;
      },
      { passive: true },
    );
    list.addEventListener(
      'touchstart',
      () => {
        userScrollPausedUntil = performance.now() + 4500;
      },
      { passive: true },
    );
    list.addEventListener(
      'pointerdown',
      () => {
        userScrollPausedUntil = performance.now() + 4500;
      },
      { passive: true },
    );
  }

  function startAutoScrollLoop() {
    function step(now) {
      if (autoScrollEnabled && scrollListEl && document.body.contains(scrollListEl)) {
        const intervalSec = getScrollIntervalSec();
        if (intervalSec !== lastIntervalSec) {
          lastIntervalSec = intervalSec;
          if (scrollPhase === 'at_top' && intervalSec > 0) {
            phaseDurationMs = intervalSec * 1000;
            phaseStartAt = Math.min(phaseStartAt, now);
          }
        }

        const maxScroll = Math.max(0, scrollListEl.scrollHeight - scrollListEl.clientHeight);
        if (intervalSec === 0 || maxScroll <= 4) {
          scrollPhase = 'at_top';
          phaseStartAt = now;
          phaseDurationMs = Math.max(1000, intervalSec * 1000);
          if (maxScroll <= 4 && scrollListEl.scrollTop !== 0) {
            scrollListEl.scrollTop = 0;
          }
        } else {
          const paused = isHoveringList || now < userScrollPausedUntil;
          if (paused) {
            wasPaused = true;
          } else {
            if (wasPaused) {
              wasPaused = false;
              // After manual scroll/hover, smoothly sweep back to top if displaced, else wait interval.
              const current = scrollListEl.scrollTop;
              if (current > 4) {
                scrollPhase = 'scrolling_up';
                sweepStartPos = current;
                sweepTargetPos = 0;
                phaseStartAt = now;
                phaseDurationMs = Math.max(800, Math.min(3500, (current / 180) * 1000));
              } else {
                scrollPhase = 'at_top';
                phaseStartAt = now;
                phaseDurationMs = intervalSec * 1000;
              }
            }

            if (scrollPhase === 'at_top') {
              if (scrollListEl.scrollTop !== 0) scrollListEl.scrollTop = 0;
              if (now - phaseStartAt >= phaseDurationMs) {
                scrollPhase = 'scrolling_down';
                sweepStartPos = 0;
                sweepTargetPos = maxScroll;
                phaseStartAt = now;
                phaseDurationMs = Math.max(1800, Math.min(7000, (maxScroll / 110) * 1000));
              }
            } else if (scrollPhase === 'scrolling_down') {
              const t = Math.min(1, Math.max(0, (now - phaseStartAt) / Math.max(1, phaseDurationMs)));
              const target = Math.min(maxScroll, sweepTargetPos);
              scrollListEl.scrollTop = sweepStartPos + (target - sweepStartPos) * easeInOutSine(t);
              if (t >= 1) {
                scrollListEl.scrollTop = maxScroll;
                scrollPhase = 'at_bottom';
                phaseStartAt = now;
                phaseDurationMs = 2200;
              }
            } else if (scrollPhase === 'at_bottom') {
              if (now - phaseStartAt >= phaseDurationMs) {
                scrollPhase = 'scrolling_up';
                sweepStartPos = scrollListEl.scrollTop;
                sweepTargetPos = 0;
                phaseStartAt = now;
                phaseDurationMs = Math.max(1200, Math.min(4500, (sweepStartPos / 160) * 1000));
              }
            } else if (scrollPhase === 'scrolling_up') {
              const t = Math.min(1, Math.max(0, (now - phaseStartAt) / Math.max(1, phaseDurationMs)));
              scrollListEl.scrollTop = sweepStartPos + (0 - sweepStartPos) * easeInOutSine(t);
              if (t >= 1) {
                scrollListEl.scrollTop = 0;
                scrollPhase = 'at_top';
                phaseStartAt = now;
                phaseDurationMs = intervalSec * 1000;
              }
            }
          }
        }
      }

      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function renderToastContent(item, posIndex) {
    toastEl.innerHTML = '';

    const pos = document.createElement('span');
    pos.className = 'ov-q-pos';
    pos.textContent = posIndex >= 0 ? `#${posIndex + 1}` : '+';
    toastEl.appendChild(pos);

    toastEl.appendChild(makeIcon(item.robloxGame?.iconUrl, 'ov-toast-icon'));

    const body = document.createElement('div');
    body.className = 'ov-toast-body';

    const title = document.createElement('div');
    title.className = 'ov-toast-title';
    title.textContent = item.displayTitle;

    const sub = document.createElement('div');
    sub.className = 'ov-toast-sub';

    const handle = document.createElement('span');
    handle.textContent = `@${item.submitter?.uniqueId || 'viewer'}`;

    const pill = document.createElement('span');
    pill.className = 'ov-toast-pill';
    pill.textContent = 'NEW IN QUEUE';

    sub.append(handle, pill);
    body.append(title, sub);
    toastEl.appendChild(body);
  }

  function showNextToast() {
    if (currentToastItemId || toastQueue.length === 0) return;

    const nextItem = toastQueue.shift();
    currentToastItemId = nextItem.id;

    const latestIndex = state?.queue?.findIndex((q) => q.id === nextItem.id) ?? -1;
    const latestItem = latestIndex >= 0 ? state.queue[latestIndex] : nextItem;
    renderToastContent(latestItem, latestIndex);

    clearTimeout(toastCleanupTimer);
    toastEl.classList.remove('hidden');
    requestAnimationFrame(() => {
      toastEl.classList.add('visible');
    });

    clearTimeout(toastHideTimer);
    toastHideTimer = setTimeout(() => {
      toastEl.classList.remove('visible');
      toastCleanupTimer = setTimeout(() => {
        toastEl.classList.add('hidden');
        currentToastItemId = null;
        showNextToast();
      }, 300);
    }, 4500);
  }

  function processNewQueueItems(snapshot) {
    const queue = snapshot.queue || [];
    const active = snapshot.active || null;

    if (!hasInitializedQueue) {
      hasInitializedQueue = true;
      for (const item of queue) seenQueueIds.add(item.id);
      if (active) seenQueueIds.add(active.id);
      return;
    }

    const now = Date.now();
    for (const item of queue) {
      if (!seenQueueIds.has(item.id)) {
        seenQueueIds.add(item.id);
        newlyAddedUntil.set(item.id, now + 6000);
        toastQueue.push(item);
        setTimeout(() => {
          if (newlyAddedUntil.get(item.id) <= Date.now()) {
            newlyAddedUntil.delete(item.id);
            const rowEl = footer.querySelector(`[data-item-id="${CSS.escape(item.id)}"]`);
            if (rowEl) rowEl.classList.remove('is-new');
          }
        }, 6100);
      }
    }

    // Live-refresh the active toast if Roblox finished resolving its icon/title.
    if (currentToastItemId) {
      const idx = queue.findIndex((q) => q.id === currentToastItemId);
      if (idx >= 0) {
        renderToastContent(queue[idx], idx);
      }
    }

    showNextToast();
  }

  function render() {
    if (!state) return;
    const active = state.active;
    const settings = state.settings;

    const queueKey = state.queue
      .map((item) =>
        [
          item.id,
          item.displayTitle,
          item.lookupStatus,
          item.robloxGame?.iconUrl || '',
          item.submitter?.uniqueId || '',
          item.giftDiamonds || 0,
          item.lastGiftName || '',
        ].join(':'),
      )
      .join(',');

    const key = [
      active?.id || 'idle',
      active?.status || '',
      active?.lookupStatus || '',
      active?.displayTitle || '',
      active?.robloxGame?.iconUrl || '',
      active?.submitter?.uniqueId || '',
      active?.timerEndsAt || '',
      active?.confirmedAt || '',
      active?.urlRequestedAt || 0,
      active?.giftDiamonds || 0,
      queueKey,
      settings.playCommand,
      settings.hereCommand,
      settings.autoScrollIntervalSec ?? 15,
      settings.queuePaused ? 'paused' : 'open',
      settings.queuePauseNote || '',
    ].join('|');

    if (key !== lastRenderKey) {
      lastRenderKey = key;
      const prevScrollTop = scrollListEl ? scrollListEl.scrollTop : 0;

      main.innerHTML = '';

      const isPaused = Boolean(settings.queuePaused);
      const pauseNote = settings.queuePauseNote || '';

      if (!active) {
        card.className = `overlay-card state-idle${isPaused ? ' is-queue-paused' : ''}`;
        progress.classList.add('hidden');
        main.appendChild(makeIcon(null));

        const body = document.createElement('div');
        body.className = 'ov-body';
        const pill = document.createElement('div');
        pill.className = isPaused ? 'ov-pill pill-paused' : 'ov-pill pill-idle';
        pill.textContent = isPaused ? 'QUEUE PAUSED' : 'ROBLOX QUEUE OPEN';
        const title = document.createElement('h1');
        title.className = 'ov-title';
        title.textContent = isPaused
          ? pauseNote || 'Queue Closed for New Games'
          : `Type ${settings.playCommand} <URL or game>`;
        const sub = document.createElement('div');
        sub.className = 'ov-sub';
        if (isPaused) {
          sub.textContent =
            state.queue.length > 0
              ? `Finishing ${state.queue.length} remaining game${state.queue.length === 1 ? '' : 's'} — no new entries`
              : 'Not taking new game requests right now';
        } else {
          sub.textContent =
            state.queue.length > 0
              ? `${state.queue.length} waiting · paste Roblox URL or "- creator" for exact match`
              : 'Paste Roblox URL or add "- creator" for an exact match';
        }
        body.append(pill, title, sub);
        main.appendChild(body);
      } else {
        card.className = `overlay-card state-${active.status}${isPaused ? ' is-queue-paused' : ''}`;
        main.appendChild(makeIcon(active.robloxGame?.iconUrl));

        const body = document.createElement('div');
        body.className = 'ov-body';

        const pill = document.createElement('div');
        if (active.status === 'waiting_here') {
          pill.className = 'ov-pill pill-waiting';
          pill.textContent = `TYPE ${settings.hereCommand.toUpperCase()} TO CONFIRM`;
        } else if (active.status === 'playing') {
          pill.className = 'ov-pill pill-playing';
          pill.textContent = 'NOW PLAYING ✓';
        } else {
          pill.className = 'ov-pill pill-timeout';
          pill.textContent = 'NO RESPONSE';
        }

        const topRow = document.createElement('div');
        topRow.className = 'ov-top-row';
        topRow.appendChild(pill);

        if (active.status === 'playing' && active.confirmedAt) {
          const playedEl = document.createElement('div');
          playedEl.id = 'ovPlayedTime';
          playedEl.className = 'ov-played-pill';
          playedEl.textContent = `⏱ ${formatElapsed(active.confirmedAt)}`;
          topRow.appendChild(playedEl);
        }

        const title = document.createElement('h1');
        title.className = 'ov-title';
        title.textContent = active.displayTitle;

        const sub = document.createElement('div');
        sub.className = 'ov-sub';
        sub.textContent =
          active.status === 'waiting_here'
            ? `Waiting for @${active.submitter.uniqueId}`
            : active.status === 'timed_out'
              ? `@${active.submitter.uniqueId} missed ${settings.hereCommand}`
              : `Requested by @${active.submitter.uniqueId}`;

        body.append(topRow, title, sub);
        if (
          (active.lookupStatus === 'unmatched' || active.lookupStatus === 'error') &&
          (active.status !== 'timed_out' || Boolean(active.urlRequestedAt))
        ) {
          const askEl = document.createElement('div');
          askEl.className = 'ov-ask-url';
          askEl.textContent = `@${active.submitter.uniqueId} — please paste Roblox URL or Place/Experience ID in chat!`;
          body.appendChild(askEl);
        }
        main.appendChild(body);

        if (active.status === 'waiting_here') {
          const timerBox = document.createElement('div');
          timerBox.className = 'ov-timer';
          const num = document.createElement('div');
          num.id = 'ovTimerNum';
          num.className = 'ov-timer-num';
          num.textContent = String(active.timerDurationSec || settings.confirmSeconds);
          const lbl = document.createElement('div');
          lbl.className = 'ov-timer-label';
          lbl.textContent = 'sec';
          timerBox.append(num, lbl);
          main.appendChild(timerBox);
          progress.classList.remove('hidden');
        } else {
          progress.classList.add('hidden');
        }
      }

      if (showQueue && state.queue.length > 0) {
        footer.classList.remove('hidden');
        card.classList.remove('no-footer');
        footer.innerHTML = '';

        const header = document.createElement('div');
        header.className = 'ov-queue-header';
        const heading = document.createElement('span');
        heading.className = 'ov-queue-heading';
        heading.textContent = 'Up Next in Queue';

        const badges = document.createElement('span');
        badges.className = 'ov-queue-badges';
        if (isPaused) {
          const pausedTag = document.createElement('span');
          pausedTag.className = 'ov-paused-tag';
          pausedTag.textContent = 'PAUSED';
          badges.appendChild(pausedTag);
        }
        const countPill = document.createElement('span');
        countPill.className = 'ov-queue-pill';
        countPill.textContent = isPaused
          ? `${state.queue.length} left`
          : `${state.queue.length} in queue`;
        badges.appendChild(countPill);

        header.append(heading, badges);
        footer.appendChild(header);

        const list = document.createElement('div');
        list.className = 'ov-queue-list';
        const nowMs = Date.now();

        const visibleItems = Number.isFinite(queueLimit) ? state.queue.slice(0, queueLimit) : state.queue;
        visibleItems.forEach((item, idx) => {
          const row = document.createElement('div');
          row.className = 'ov-queue-row' + ((item.giftDiamonds || 0) > 0 ? ' has-gift' : '');
          row.dataset.itemId = item.id;
          if ((newlyAddedUntil.get(item.id) || 0) > nowMs) {
            row.classList.add('is-new');
          }

          const pos = document.createElement('span');
          pos.className = 'ov-q-pos';
          pos.textContent = `#${idx + 1}`;
          row.appendChild(pos);

          row.appendChild(makeIcon(item.robloxGame?.iconUrl, 'ov-q-icon'));

          const info = document.createElement('div');
          info.className = 'ov-q-info';
          const title = document.createElement('div');
          title.className = 'ov-q-title';
          title.textContent = item.displayTitle;
          const sub = document.createElement('div');
          sub.className = 'ov-q-sub';
          const handle = document.createElement('span');
          handle.textContent = `@${item.submitter.uniqueId}`;
          sub.appendChild(handle);
          if ((item.giftDiamonds || 0) > 0) {
            const giftTag = document.createElement('span');
            giftTag.className = 'ov-q-gift';
            giftTag.textContent = `🎁 ${Number(item.giftDiamonds).toLocaleString()} 💎`;
            sub.appendChild(giftTag);
          }
          if (item.lookupStatus === 'unmatched' || item.lookupStatus === 'error') {
            const tag = document.createElement('span');
            tag.className = 'ov-q-unmatched';
            tag.textContent = 'Needs URL';
            sub.appendChild(tag);
          }
          info.append(title, sub);
          row.appendChild(info);

          list.appendChild(row);
        });

        attachListScrollHandlers(list);
        footer.appendChild(list);
        scrollListEl = list;

        const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight);
        list.scrollTop = Math.min(prevScrollTop, maxScroll);

        const remaining = state.queue.length - visibleItems.length;
        if (remaining > 0) {
          const more = document.createElement('div');
          more.className = 'ov-queue-more';
          more.textContent = `+${remaining} more in queue`;
          footer.appendChild(more);
        }
      } else {
        scrollListEl = null;
        scrollPhase = 'at_top';
        footer.classList.add('hidden');
        card.classList.add('no-footer');
      }

      if (!active) {
        joinBar.className = 'ov-join-bar hidden';
      } else if (isPaused) {
        joinBar.className = 'ov-join-bar ov-join-paused';
        joinBar.innerHTML = '';
        const cmd = document.createElement('span');
        cmd.className = 'ov-join-cmd';
        cmd.textContent = 'QUEUE PAUSED';
        joinBar.append(
          cmd,
          document.createTextNode(pauseNote || 'Not accepting new entries right now'),
        );
      } else {
        joinBar.className = 'ov-join-bar';
        joinBar.innerHTML = '';
        joinBar.append(document.createTextNode('Type'));
        const cmd = document.createElement('span');
        cmd.className = 'ov-join-cmd';
        cmd.textContent = settings.playCommand;
        joinBar.append(cmd, document.createTextNode('followed by Game - Creator or Roblox URL'));
      }

      fitHeroTitle();
    }

    updateCountdown();
  }

  function updateCountdown() {
    const active = state?.active;
    if (active && active.status === 'playing' && active.confirmedAt) {
      const playedEl = document.getElementById('ovPlayedTime');
      if (playedEl) playedEl.textContent = `⏱ ${formatElapsed(active.confirmedAt)}`;
    }
    if (!active || active.status !== 'waiting_here' || !active.timerEndsAt) {
      card.classList.remove('is-urgent');
      return;
    }
    const totalMs = (active.timerDurationSec || state.settings.confirmSeconds || 20) * 1000;
    const remainMs = Math.max(0, active.timerEndsAt - (Date.now() + serverOffsetMs));
    const remainSec = Math.ceil(remainMs / 1000);
    const pct = Math.min(100, (remainMs / totalMs) * 100);

    card.classList.toggle('is-urgent', remainSec <= 5);
    const numEl = document.getElementById('ovTimerNum');
    if (numEl) numEl.textContent = String(remainSec);
    progressFill.style.width = `${pct.toFixed(2)}%`;
  }

  function applySnapshot(snapshot) {
    state = snapshot;
    if (typeof snapshot.serverNow === 'number') {
      serverOffsetMs = snapshot.serverNow - Date.now();
    }
    processNewQueueItems(snapshot);
    render();
  }

  function connectWs() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'state' && msg.payload) {
          applySnapshot(msg.payload);
        }
      } catch {
        // Ignore malformed payloads.
      }
    });
    ws.addEventListener('close', () => setTimeout(connectWs, 1500));
    ws.addEventListener('error', () => ws.close());
  }

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => fitHeroTitle()).observe(card);
  }
  window.addEventListener('resize', fitHeroTitle);

  startAutoScrollLoop();
  setInterval(updateCountdown, 100);
  fetch('/api/state')
    .then((r) => r.json())
    .then(applySnapshot)
    .catch(() => {})
    .finally(connectWs);
})();
