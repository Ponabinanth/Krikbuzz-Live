'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const safeParse = (s, f) => { try { return s ? JSON.parse(s) : f; } catch { return f; } };

  const state = {
    matchId: 'demo',
    cycle: 1,
    scorecardInnings: 1,
    matches: [],
    token: localStorage.getItem('kb_token') || '',
    user: safeParse(localStorage.getItem('kb_user'), null),
    authMode: 'login',
    scorecard: null,
    winProb: { teamAPct: 50, teamBPct: 50 },
    balls: [],
    seen: new Set(),
    lastSeq: 0,
    ws: null,
    reconnectAttempts: 0,
    reconnectTimer: null,
    hasConnected: false,
    leaderboard: [],
    myPredictions: [],
    chat: [],
    asks: [],
    notify: localStorage.getItem('kb_notify') === '1',
    flashTimer: null,
    voiceRec: null,
    arena3d: null,
    iplPool: null,
    season: null,
    seasonFilter: 'all',
    draft: {
      step: 1,
      teamACode: 'CSK',
      teamBCode: 'MI',
      venue: 'MA Chidambaram Stadium, Chennai',
      oversLimit: 20,
      archetype: 'high-scoring-thriller',
      roleFilter: 'ALL',
      activeTeam: 'A',
      xiA: [],
      xiB: [],
      error: '',
    },
  };

  const API_BASE = (window.KRIKBUZZ_API_BASE || '').replace(/\/+$/, '');
  const IS_VERCEL_STANDALONE = !API_BASE && /\.vercel\.app$/i.test(location.hostname);
  let pollTimer = null;

  async function api(url, opts = {}) {
    const fullUrl = /^https?:\/\//.test(url) ? url : `${API_BASE}${url}`;
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(fullUrl, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.error || `HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return data;
  }

  function startHttpPolling() {
    clearInterval(pollTimer);
    let pollCount = 0;
    setConn('live', IS_VERCEL_STANDALONE ? 'Live (Vercel)' : 'Live (Poll)');
    pollTimer = setInterval(async () => {
      try {
        pollCount += 1;
        const res = await api(`/api/matches/${encodeURIComponent(state.matchId)}/balls?since=${state.lastSeq}&tick=1`);
        // Recover seamlessly if a serverless cold start resets in-memory seq
        if (typeof res.lastSeq === 'number' && res.lastSeq < state.lastSeq) {
          state.lastSeq = 0;
          state.balls = [];
          state.seen.clear();
          state.scorecardInnings = 1;
          await loadMatch(state.matchId);
          return;
        }
        if (res.scorecard) state.scorecard = res.scorecard;
        if (res.winProbability) state.winProb = res.winProbability;
        if (Array.isArray(res.balls) && res.balls.length > 0) {
          for (const b of res.balls) {
            if (typeof b.cycle === 'number' && b.cycle !== state.cycle) {
              state.cycle = b.cycle;
              state.balls = [];
              state.seen.clear();
              state.scorecardInnings = 1;
            }
            const added = addBall(b);
            if (added) {
              flash(b);
              trigger3D(b);
            }
          }
          saveOffline();
          if (state.scorecard) renderScoreboard();
          renderFeed();
          renderPredictions();
        }
        if (pollCount % 4 === 0) {
          const [lb, ch] = await Promise.all([
            api(`/api/matches/${encodeURIComponent(state.matchId)}/leaderboard`).catch(() => null),
            api(`/api/matches/${encodeURIComponent(state.matchId)}/chat`).catch(() => null),
          ]);
          if (lb?.leaderboard) { state.leaderboard = lb.leaderboard; renderLeaderboard(); }
          if (ch?.messages) { state.chat = ch.messages; renderChat(); }
        }
        setConn('live', IS_VERCEL_STANDALONE ? 'Live (Vercel)' : 'Live (Poll)');
      } catch {
        setConn('reconnecting', 'Retrying…');
      }
    }, 2500);
  }

  function toast(text) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function setConn(kind, text) {
    const b = $('conn-badge');
    b.className = `conn-badge is-${kind}`;
    $('conn-text').textContent = text;
  }

  function flash(ball) {
    const el = $('flash-strip');
    if (ball.isWicket) {
      el.textContent = `WICKET! ${ball.dismissedBatter || ball.batter} OUT`;
      el.className = 'flash-strip is-wicket';
      $('sr-alert').textContent = el.textContent;
      if (state.notify && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification('Krikbuzz Live · Wicket!', { body: el.textContent, icon: '/favicon.svg' }); } catch {}
      }
    } else if (ball.batterRuns === 6) {
      el.textContent = `SIX! ${ball.batter}`;
      el.className = 'flash-strip is-six';
    } else if (ball.batterRuns === 4) {
      el.textContent = `FOUR! ${ball.batter}`;
      el.className = 'flash-strip is-four';
    } else {
      return;
    }
    clearTimeout(state.flashTimer);
    state.flashTimer = setTimeout(() => el.classList.add('hidden'), 2000);
  }

  function popEmoji(emoji) {
    const el = document.createElement('span');
    el.className = 'floating-emoji';
    el.textContent = emoji;
    el.style.right = `${Math.floor(Math.random() * 60)}px`;
    $('reaction-layer').appendChild(el);
    setTimeout(() => el.remove(), 1500);
  }

  function saveOffline() {
    try {
      localStorage.setItem('kb_offline_demo', JSON.stringify({
        scorecard: state.scorecard,
        winProb: state.winProb,
        balls: state.balls.slice(-30),
        lastSeq: state.lastSeq,
      }));
    } catch {}
  }

  function addBall(b) {
    if (!b || typeof b.seq !== 'number' || state.seen.has(b.seq)) return false;
    state.seen.add(b.seq);
    state.balls.push(b);
    state.balls.sort((a, x) => a.seq - x.seq);
    if (state.balls.length > 90) state.balls = state.balls.slice(-90);
    if (b.seq > state.lastSeq) state.lastSeq = b.seq;
    return true;
  }

  function renderAuth() {
    const btn = $('btn-auth');
    btn.textContent = state.user ? `${state.user.name} · Sign out` : 'Sign in';
  }

  function renderScoreboard() {
    const sc = state.scorecard;
    if (!sc) return;

    const meta = sc.meta || {};
    const teamA = sc.innings[0];
    const teamB = sc.innings[1];

    // Dynamic worldwide team names & crests
    $('team-a-name').textContent = teamA.team;
    $('team-b-name').textContent = teamB.team;
    $('crest-a-txt').textContent = teamA.teamShort;
    $('crest-b-txt').textContent = teamB.teamShort;
    if (meta.teamAColor) {
      $('crest-a').querySelector('path').setAttribute('stroke', meta.teamAColor);
      $('crest-a-txt').setAttribute('fill', meta.teamAColor);
    }
    if (meta.teamBColor) {
      $('crest-b').querySelector('path').setAttribute('stroke', meta.teamBColor);
      $('crest-b-txt').setAttribute('fill', meta.teamBColor);
    }

    // Dynamic venue, cycle, archetype, pitch, phase, Free Hit, Hat-trick Ball
    const venueEl = document.querySelector('.brand-venue');
    if (venueEl) venueEl.textContent = sc.venue;
    $('tag-cycle').textContent = `MATCH #${sc.cycle}`;
    $('tag-archetype').textContent = meta.archetypeLabel || 'Dynamic Match';
    $('tag-pitch').textContent = meta.pitchType || 'Balanced Deck';
    $('tag-phase').textContent = meta.currentPhase || 'Powerplay';
    $('tag-freehit').classList.toggle('hidden', !meta.freeHitActive);
    $('tag-hattrick').classList.toggle('hidden', !meta.hatTrickBall);

    $('inn1-score-line').textContent = teamA.scoreLine;
    $('inn2-score-line').textContent = teamB.legalBalls > 0 || teamB.runs > 0 ? teamB.scoreLine : 'Yet to bat';
    $('sb-active-code').textContent = sc.battingTeamShort;
    $('sb-runs-wkts').textContent = `${sc.runs}/${sc.wickets}`;
    $('sb-overs').textContent = `(${sc.overs})`;
    $('sb-equation').textContent = sc.equationText;
    $('sb-crr').textContent = Number(sc.runRate).toFixed(2);
    $('sb-target').textContent = sc.target !== null ? String(sc.target) : '—';
    $('sb-rrr').textContent = sc.requiredRunRate !== null ? Number(sc.requiredRunRate).toFixed(2) : '—';
    $('sb-seq').textContent = `#${sc.lastSeq}`;

    // Win probability estimate
    const req = sc.requiredRuns ?? 0;
    const rem = Math.max(1, sc.remainingBalls ?? 1);
    let pA = 50;
    if (sc.currentInnings === 1) {
      const z = ((sc.runRate || 10) - 10.5) * 0.25 - sc.wickets * 0.14;
      pA = Math.round(Math.max(15, Math.min(85, 100 / (1 + Math.exp(-z)))));
    } else if (sc.target !== null && sc.runs >= sc.target) {
      pA = 0;
    } else if ((sc.remainingBalls ?? 0) === 0 || sc.wickets >= 10) {
      pA = 100;
    } else {
      const rrr = (req * 6) / rem;
      const z = (11 - rrr) * 0.22 + (10 - sc.wickets) * 0.18 - 1.1;
      const pB = Math.round(Math.max(5, Math.min(95, 100 / (1 + Math.exp(-z)))));
      pA = 100 - pB;
    }
    $('wp-a').textContent = `${teamA.teamShort} ${pA}%`;
    $('wp-b').textContent = `${100 - pA}% ${teamB.teamShort}`;
    $('wp-fill-a').style.width = `${pA}%`;

    $('crease-bat1').textContent = sc.onStrike ? `${sc.onStrike.name}* ${sc.onStrike.runs}(${sc.onStrike.balls})` : '—';
    $('crease-bat2').textContent = sc.nonStriker ? `${sc.nonStriker.name} ${sc.nonStriker.runs}(${sc.nonStriker.balls})` : '';
    $('crease-bowl').textContent = sc.currentBowler ? `${sc.currentBowler.name} ${sc.currentBowler.wickets}/${sc.currentBowler.runs} (${sc.currentBowler.overs})` : '—';

    renderWormChart();
    renderMiniScorecard();
  }

  function renderFeed() {
    const list = [...state.balls].reverse();
    $('feed-count').textContent = `${state.balls.length} balls`;
    if (list.length === 0) {
      $('ball-feed').innerHTML = '<div class="empty">Waiting for live deliveries…</div>';
      return;
    }
    $('ball-feed').innerHTML = list.map((b) => {
      const chipText = b.isWicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'noball' ? 'Nb' : b.extraType === 'bye' ? `${b.runs}b` : b.extraType === 'legbye' ? `${b.runs}lb` : String(b.runs);
      const cls = b.isWicket ? 'is-wicket' : b.batterRuns === 6 ? 'is-six' : b.batterRuns === 4 ? 'is-four' : b.extraType ? 'is-extra' : '';
      const rowCls = b.isWicket ? 'is-wicket' : b.batterRuns === 6 ? 'is-six' : b.batterRuns === 4 ? 'is-four' : '';
      const comm = b.commentary || b.eventNote || `${b.bowler} to ${b.batter}: ${b.runs} run(s)`;

      const techPills = [];
      if (b.freeHit) techPills.push('<span class="tech-pill tp-freehit">FREE HIT</span>');
      if (b.hatTrickBall) techPills.push('<span class="tech-pill tp-freehit">HAT-TRICK BALL</span>');
      if (b.speedKph) techPills.push(`<span class="tech-pill">${b.speedKph} km/h</span>`);
      if (b.deliveryType) techPills.push(`<span class="tech-pill">${esc(b.deliveryType)}</span>`);
      if (b.shotDistanceM) techPills.push(`<span class="tech-pill tp-dist">${b.shotDistanceM}m${b.wagonZone ? ` · ${esc(b.wagonZone)}` : ''}</span>`);
      if (b.exitVelocityKph) techPills.push(`<span class="tech-pill tp-dist">${b.exitVelocityKph} km/h exit</span>`);
      if (b.drs) techPills.push(`<span class="tech-pill tp-drs">DRS: ${esc(b.drs.technology)} · ${esc(b.drs.outcome)}</span>`);
      if (b.impactSub) techPills.push(`<span class="tech-pill tp-drs">IMPACT SUB: ${esc(b.impactSub)}</span>`);

      return `
        <article class="ball-row ${rowCls}">
          <div class="chip-col">
            <span class="ball-chip ${cls}">${esc(chipText)}</span>
            <span class="ball-lbl">${esc(b.ballLabel)}</span>
          </div>
          <div>
            <div class="ball-comm">${esc(comm)}</div>
            ${techPills.length ? `<div class="tech-row">${techPills.join('')}</div>` : ''}
            <div class="ball-meta">Inn ${b.innings} · Over ${b.over} · ${esc(b.phase || '')} · seq #${b.seq}${b.commentarySource ? ` · ${esc(b.commentarySource)}` : ''}</div>
          </div>
        </article>`;
    }).join('');
  }

  function renderWormChart() {
    const sc = state.scorecard;
    if (!sc) return;
    const makePts = (inn) => {
      const pts = [{ x: 0, y: 0 }];
      let cum = 0;
      for (const o of inn.oversSummary || []) {
        cum += o.runs;
        pts.push({ x: o.over, y: cum });
      }
      return pts;
    };
    const p1 = makePts(sc.innings[0]);
    const p2 = makePts(sc.innings[1]);
    const maxX = Math.max(sc.oversLimit || 4, 1);
    const maxY = Math.max(50, ...p1.map((p) => p.y), ...p2.map((p) => p.y));
    const W = 280, H = 135, pad = 22;
    const sx = (x) => pad + (x / maxX) * (W - pad * 2);
    const sy = (y) => H - pad - (y / maxY) * (H - pad * 1.6);
    const toPoly = (pts) => pts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');

    $('worm-chart').innerHTML = `
      <svg class="worm-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Worm chart comparing cumulative runs for Chargers and Mariners">
        <line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="rgba(245,247,250,0.22)" />
        <line x1="${pad}" y1="${pad / 2}" x2="${pad}" y2="${H - pad}" stroke="rgba(245,247,250,0.22)" />
        <polyline fill="none" stroke="#FFC53D" stroke-width="3" stroke-linecap="round" points="${toPoly(p1)}" />
        ${p2.length > 1 ? `<polyline fill="none" stroke="#38BDF8" stroke-width="3" stroke-linecap="round" points="${toPoly(p2)}" />` : ''}
        <text x="${pad}" y="${H - 6}" font-size="9" fill="#A9B8CA">0 ov</text>
        <text x="${W - pad}" y="${H - 6}" text-anchor="end" font-size="9" fill="#A9B8CA">${maxX} ov</text>
        <text x="${W - pad}" y="14" text-anchor="end" font-size="9" fill="${sc.meta?.teamAColor || '#FFC53D'}">● ${esc(sc.innings[0].teamShort)}</text>
        <text x="${W - pad - 44}" y="14" text-anchor="end" font-size="9" fill="${sc.meta?.teamBColor || '#38BDF8'}">● ${esc(sc.innings[1].teamShort)}</text>
      </svg>`;
  }

  function renderMiniScorecard() {
    const sc = state.scorecard;
    if (!sc) return;
    const idx = state.scorecardInnings === 2 ? 1 : 0;
    const inn = sc.innings[idx];
    const b1 = $('sc-view-1');
    const b2 = $('sc-view-2');
    if (b1 && b2) {
      b1.classList.toggle('judge-link', idx === 0);
      b2.classList.toggle('judge-link', idx === 1);
      b1.textContent = `${sc.innings[0].teamShort} (${sc.innings[0].scoreLine})`;
      b2.textContent = `${sc.innings[1].teamShort} (${sc.innings[1].legalBalls > 0 || sc.innings[1].runs > 0 ? sc.innings[1].scoreLine : 'yet'})`;
    }
    const batRows = inn.batting.map((b) => `<tr><td>${esc(b.name)}${b.out ? `<div style="font-size:0.64rem;color:var(--muted)">${esc(b.dismissal)}</div>` : '*'}</td><td><strong>${b.runs}</strong></td><td>${b.balls}</td><td>${b.fours}</td><td>${b.sixes}</td><td>${b.strikeRate.toFixed(0)}</td></tr>`).join('');
    const bowlRows = inn.bowling.map((bw) => `<tr><td>${esc(bw.name)}</td><td>${bw.overs}</td><td>${bw.runs}</td><td><strong>${bw.wickets}</strong></td><td>${bw.economy.toFixed(1)}</td></tr>`).join('');
    $('mini-scorecard').innerHTML = `
      <div class="muted small" style="margin-bottom:6px;">Extras: ${inn.extras.total} (wd ${inn.extras.wides}, nb ${inn.extras.noballs}, b ${inn.extras.byes}, lb ${inn.extras.legbyes})</div>
      <table class="sc-table"><thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead><tbody>${batRows || '<tr><td colspan="6" class="muted">No batting data</td></tr>'}</tbody></table>
      <table class="sc-table"><thead><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead><tbody>${bowlRows || '<tr><td colspan="5" class="muted">No bowling data</td></tr>'}</tbody></table>`;
  }

  function renderPredictions() {
    const win = state.scorecard?.predictionWindow;
    const pill = $('pred-window-pill');
    const existing = win?.nextOver ? state.myPredictions.find((p) => p.innings === win.innings && p.over === win.nextOver) : null;
    if (win?.open && !existing) {
      pill.textContent = `Inn ${win.innings} · Over ${win.nextOver} Open`;
      pill.className = 'badge badge-green';
    } else if (existing) {
      pill.textContent = `Locked: ${existing.bucket}`;
      pill.className = 'badge badge-gold';
    } else {
      pill.textContent = 'Locked';
      pill.className = 'badge badge-red';
    }
    document.querySelectorAll('.bucket-btn').forEach((btn) => {
      const b = btn.dataset.bucket;
      btn.classList.toggle('selected', existing?.bucket === b);
      btn.disabled = !win?.open || Boolean(existing);
    });
    if (!state.user) {
      $('my-preds').innerHTML = '<div class="empty">Sign in to lock in predictions.</div>';
      return;
    }
    if (state.myPredictions.length === 0) {
      $('my-preds').innerHTML = '<div class="empty">No predictions yet for this cycle.</div>';
      return;
    }
    $('my-preds').innerHTML = state.myPredictions.map((p) => {
      const badge = p.scored
        ? `<span class="badge ${p.points === 10 ? 'badge-green' : p.points === 3 ? 'badge-gold' : 'badge-red'}">${p.points} pts (${esc(p.actualBucket)})</span>`
        : '<span class="badge badge-gold">Pending</span>';
      return `<div class="pred-item"><span>Inn ${p.innings} · Ov ${p.over} · <strong>${esc(p.bucket)}</strong></span>${badge}</div>`;
    }).join('');
  }

  function renderLeaderboard() {
    if (state.leaderboard.length === 0) {
      $('leaderboard-list').innerHTML = '<div class="empty">No scored predictions yet.</div>';
      return;
    }
    $('leaderboard-list').innerHTML = state.leaderboard.map((r) => `
      <div class="lb-item ${state.user && state.user.id === r.userId ? 'me' : ''}">
        <span style="display:flex;align-items:center;gap:8px;">
          <span class="lb-rank">#${r.rank}</span>
          <span><strong>${esc(r.name)}</strong>${r.badge ? ` <span class="badge badge-gold">${esc(r.badge)}</span>` : ''}${r.streak >= 2 ? ` <span class="small muted">🔥${r.streak}</span>` : ''}</span>
        </span>
        <span class="lb-pts">${r.points} pts</span>
      </div>`).join('');
  }

  function renderChat() {
    const box = $('chat-messages');
    if (state.chat.length === 0) {
      box.innerHTML = '<div class="empty">No messages yet. Say hello!</div>';
      return;
    }
    // Note: server already escapes, and we render with esc() via textContent safety for defense-in-depth
    box.innerHTML = state.chat.map((m) => `<div class="chat-item"><span class="chat-author">${esc(m.userName)}:</span>${m.text}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  function renderAsk() {
    if (state.asks.length === 0) {
      $('ask-list').innerHTML = '<div class="empty">Ask a match stat question above.</div>';
      return;
    }
    $('ask-list').innerHTML = state.asks.map((a) => `
      <div class="ask-card">
        <div class="ask-q">Q: ${esc(a.question)}</div>
        <div class="ask-a">${esc(a.answer)}</div>
        <div class="ask-src">Source: ${esc((a.source || []).join(', ') || 'out of scope')}</div>
      </div>`).join('');
  }

  async function loadMyPredictions() {
    if (!state.token) { state.myPredictions = []; return; }
    try {
      const d = await api(`/api/matches/${encodeURIComponent(state.matchId)}/predictions/me`);
      state.myPredictions = d.predictions || [];
    } catch {}
  }

  function renderMatchBar() {
    const bar = $('match-bar');
    const sw = $('match-switcher');
    const cc = $('custom-controls');
    if (!bar || !sw) return;
    bar.classList.remove('hidden');
    sw.innerHTML = state.matches.map((m) => `
      <button type="button" class="match-switch-btn ${m.id === state.matchId ? 'active' : ''}" data-switch-match="${esc(m.id)}">
        ${m.id === 'demo' ? '🌍 ' : '🏏 '}${esc(m.shortTitle)} (${m.oversLimit} ov)
      </button>
    `).join('');
    cc.classList.toggle('hidden', state.matchId === 'demo');
  }

  function ensureArena3D() {
    const canvas = $('stickman-canvas');
    if (!canvas || !window.Stickman3DArena) return null;
    if (!state.arena3d) {
      state.arena3d = new window.Stickman3DArena(canvas, (hud) => {
        const el = $('game3d-hud');
        if (el) {
          el.textContent = `Runs: ${hud.runs}/${hud.wickets} · Balls: ${hud.balls}/${hud.maxBalls} · Streak: ${hud.streak} · Best: ${hud.best}`;
        }
      });
      state.arena3d.start();
    } else {
      state.arena3d.resize();
    }
    return state.arena3d;
  }

  function trigger3D(ball) {
    if (!state.arena3d) return;
    state.arena3d.playBall({
      ...ball,
      teamAColor: state.scorecard?.meta?.teamAColor || '#FFC53D',
      teamBColor: state.scorecard?.meta?.teamBColor || '#38BDF8',
    });
  }

  async function loadMatch(matchId = 'demo') {
    state.matchId = matchId;
    state.balls = [];
    state.seen.clear();
    state.lastSeq = 0;
    try {
      const [allMatches, detail, lb, ch] = await Promise.all([
        api('/api/matches'),
        api(`/api/matches/${encodeURIComponent(matchId)}`),
        api(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),
        api(`/api/matches/${encodeURIComponent(matchId)}/chat`),
      ]);
      state.matches = allMatches.matches || [];
      state.scorecard = detail.scorecard;
      state.cycle = detail.scorecard.cycle || 1;
      state.scorecardInnings = detail.scorecard.currentInnings || 1;
      state.winProb = detail.winProbability || state.winProb;
      state.lastSeq = detail.scorecard.lastSeq || 0;
      $('summary-container')?.classList.add('hidden');
      (detail.balls || []).forEach(addBall);
      state.leaderboard = lb.leaderboard || [];
      state.chat = ch.messages || [];
      await loadMyPredictions();
      saveOffline();
      $('loading-state').classList.add('hidden');
      $('scoreboard').classList.remove('hidden');
      $('app-shell').classList.remove('hidden');
      renderMatchBar();
      renderScoreboard();
      renderFeed();
      renderPredictions();
      renderLeaderboard();
      renderChat();
      connectWs();
    } catch (err) {
      const cached = safeParse(localStorage.getItem('kb_offline_demo'), null);
      if (cached && cached.scorecard && matchId === 'demo') {
        state.scorecard = cached.scorecard;
        state.lastSeq = cached.lastSeq || 0;
        (cached.balls || []).forEach(addBall);
        $('loading-state').classList.add('hidden');
        $('scoreboard').classList.remove('hidden');
        $('app-shell').classList.remove('hidden');
        setConn('reconnecting', 'Offline (cached)');
        renderScoreboard();
        renderFeed();
        connectWs();
      } else {
        $('loading-state').classList.add('hidden');
        $('error-state').classList.remove('hidden');
        $('error-text').textContent = err.message;
      }
    }
  }

  async function boot() {
    renderAuth();
    await loadMatch(state.matchId);
  }

  function connectWs() {
    clearTimeout(state.reconnectTimer);
    clearInterval(pollTimer);
    if (state.ws) { try { state.ws.onclose = null; state.ws.close(); } catch {} }

    // Vercel Serverless Functions don't hold persistent WS connections — use smooth 2.5s live HTTP polling!
    if (IS_VERCEL_STANDALONE) {
      startHttpPolling();
      return;
    }

    const wsBase = API_BASE
      ? API_BASE.replace(/^http/, 'ws')
      : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
    const since = state.lastSeq > 0 ? `&since=${state.lastSeq}` : '';
    const ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(state.matchId)}${since}`);
    state.ws = ws;
    setConn(state.hasConnected ? 'catching' : 'connecting', state.hasConnected ? 'Reconnecting…' : 'Connecting…');

    let caughtUpCount = 0;
    ws.onopen = () => {
      state.hasConnected = true;
      state.reconnectAttempts = 0;
      setConn('live', 'Live');
    };
    ws.onmessage = (ev) => {
      const msg = safeParse(ev.data, null);
      if (!msg) return;
      // Guard against stale events leaking across match switches
      if (msg.matchId && msg.matchId !== state.matchId) return;

      if (msg.type === 'ball') {
        // When a demo match rolls into a new cycle/matchup, clear old match balls & summary cleanly!
        if (typeof msg.cycle === 'number' && msg.cycle !== state.cycle) {
          state.cycle = msg.cycle;
          state.balls = [];
          state.seen.clear();
          state.scorecardInnings = 1;
          $('summary-container')?.classList.add('hidden');
          if (msg.scorecard?.title) {
            toast(`New Match: ${msg.scorecard.title}`);
          }
        }
        const added = addBall(msg);
        if (msg.scorecard) state.scorecard = msg.scorecard;
        if (msg.innings && msg.innings !== state.scorecardInnings && state.balls.length > 0 && msg.over === 1 && msg.ballInOver <= 1) {
          state.scorecardInnings = msg.innings;
        }
        if (msg.replayed) {
          caughtUpCount += 1;
          setConn('catching', `Catching up ${caughtUpCount} balls`);
        } else {
          if (caughtUpCount > 0) {
            toast(`Caught up ${caughtUpCount} missed balls!`);
            caughtUpCount = 0;
          }
          setConn('live', 'Live');
          if (added) {
            flash(msg);
            trigger3D(msg);
            $('sr-score').textContent = `${state.scorecard.battingTeam} ${state.scorecard.scoreLine}`;
          }
        }
        saveOffline();
        renderScoreboard();
        renderFeed();
        renderPredictions();
      } else if (msg.type === 'commentary') {
        const b = state.balls.find((x) => x.seq === msg.seq);
        if (b) {
          b.commentary = msg.text;
          b.commentarySource = msg.source;
          renderFeed();
        }
      } else if (msg.type === 'chat' && msg.message) {
        if (!state.chat.some((c) => c.id === msg.message.id)) {
          state.chat.push(msg.message);
          renderChat();
        }
      } else if (msg.type === 'leaderboard') {
        state.leaderboard = msg.leaderboard || [];
        renderLeaderboard();
        loadMyPredictions().then(renderPredictions);
        toast(`Over ${msg.over} scored: ${msg.actualRuns} runs (${msg.actualBucket})`);
      } else if (msg.type === 'innings_summary' && msg.summary) {
        $('summary-container').classList.remove('hidden');
        $('summary-container').innerHTML = `
          <div class="card summary-card">
            <h3>Innings ${msg.summary.innings} Summary · ${esc(msg.summary.team)} ${esc(msg.summary.scoreLine)}</h3>
            <ul>${(msg.summary.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
          </div>`;
      } else if (msg.type === 'reaction' && msg.emoji) {
        popEmoji(msg.emoji);
      }
    };
    ws.onclose = () => {
      if (state.ws !== ws) return;
      state.reconnectAttempts += 1;
      if (state.reconnectAttempts >= 3) {
        // Automatic graceful fallback to live HTTP polling if proxy/host blocks WebSockets
        startHttpPolling();
        return;
      }
      const delay = Math.min(8000, 600 * Math.pow(1.6, state.reconnectAttempts - 1));
      setConn('reconnecting', 'Reconnecting');
      state.reconnectTimer = setTimeout(connectWs, delay);
    };
  }

  // ---- IPL Auction Step Draft ----
  async function loadIplPool() {
    if (state.iplPool) return renderDraft();
    try {
      state.iplPool = await api('/api/ipl/pool');
      const preferredA = state.iplPool.teams.find((t) => t.code === state.draft.teamACode);
      if (preferredA) state.draft.venue = preferredA.venue;
      renderDraft();
    } catch (err) {
      $('draft-root').innerHTML = `<div class="inline-msg msg-err">${esc(err.message)}</div>`;
    }
  }

  function autoFillXI(side) {
    if (!state.iplPool) return;
    const pool = state.iplPool.players;
    const otherIds = new Set(side === 'A' ? state.draft.xiB : state.draft.xiA);
    const code = side === 'A' ? state.draft.teamACode : state.draft.teamBCode;

    // Prioritize franchise players first, then best available respecting max 4 overseas & min 1 WK & min 4 BOWL/AR
    const candidates = [
      ...pool.filter((p) => p.baseTeam === code && !otherIds.has(p.id)),
      ...pool.filter((p) => p.baseTeam !== code && !otherIds.has(p.id)),
    ];

    const picked = [];
    let overseas = 0;
    let spent = 0;
    const canAdd = (p) => {
      if (picked.some((x) => x.id === p.id)) return false;
      if (p.overseas && overseas >= 4) return false;
      if (spent + p.priceCr > state.iplPool.purseCr) return false;
      return true;
    };

    const add = (p) => { picked.push(p); if (p.overseas) overseas++; spent += p.priceCr; };

    // Ensure 1 WK + 4 BOWL/AR first
    const wk = candidates.find((p) => p.role === 'WK' && canAdd(p));
    if (wk) add(wk);
    for (const p of candidates) {
      if (picked.filter((x) => x.role === 'BOWL' || x.role === 'AR').length >= 4) break;
      if ((p.role === 'BOWL' || p.role === 'AR') && canAdd(p)) add(p);
    }
    for (const p of candidates) {
      if (picked.length >= 11) break;
      if (canAdd(p)) add(p);
    }

    if (side === 'A') state.draft.xiA = picked.map((p) => p.id);
    else state.draft.xiB = picked.map((p) => p.id);
    state.draft.error = '';
    renderDraft();
  }

  function summarizeXI(ids) {
    const pool = state.iplPool?.players || [];
    const list = ids.map((id) => pool.find((p) => p.id === id)).filter(Boolean);
    return {
      count: list.length,
      overseas: list.filter((p) => p.overseas).length,
      wk: list.filter((p) => p.role === 'WK').length,
      bowl: list.filter((p) => p.role === 'BOWL' || p.role === 'AR').length,
      spent: Number(list.reduce((s, p) => s + p.priceCr, 0).toFixed(2)),
    };
  }

  function renderDraft() {
    const root = $('draft-root');
    const pool = state.iplPool;
    if (!root || !pool) return;
    const d = state.draft;
    $('draft-step-badge').textContent = `Step ${d.step} of 3`;

    const stepsHtml = `
      <div class="draft-steps">
        <div class="draft-step-item ${d.step === 1 ? 'active' : ''}">1. Teams &amp; Venue</div>
        <div class="draft-step-item ${d.step === 2 ? 'active' : ''}">2. Draft 11 Players</div>
        <div class="draft-step-item ${d.step === 3 ? 'active' : ''}">3. Start Match</div>
      </div>`;

    if (d.step === 1) {
      root.innerHTML = `
        ${stepsHtml}
        <div class="draft-grid-2">
          <div>
            <label class="draft-label">Team A (Batting First)</label>
            <select id="d-team-a" class="draft-select">
              ${pool.teams.map((t) => `<option value="${t.code}" ${t.code === d.teamACode ? 'selected' : ''}>${t.code} — ${esc(t.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="draft-label">Team B (Chasing)</label>
            <select id="d-team-b" class="draft-select">
              ${pool.teams.map((t) => `<option value="${t.code}" ${t.code === d.teamBCode ? 'selected' : ''}>${t.code} — ${esc(t.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="draft-label">Indian Stadium Venue</label>
            <select id="d-venue" class="draft-select">
              ${pool.venues.map((v) => `<option value="${esc(v)}" ${v === d.venue ? 'selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="draft-label">Match Format &amp; Overs</label>
            <select id="d-overs" class="draft-select">
              <option value="20" ${d.oversLimit === 20 ? 'selected' : ''}>20 Overs · Full IPL T20 (Powerplay 1–6, Death 16–20, Max 4 ov/bowler)</option>
              <option value="10" ${d.oversLimit === 10 ? 'selected' : ''}>10 Overs · Fast T10</option>
              <option value="5" ${d.oversLimit === 5 ? 'selected' : ''}>5 Overs · Quick Blitz</option>
              <option value="4" ${d.oversLimit === 4 ? 'selected' : ''}>4 Overs · Super Chase</option>
            </select>
          </div>
        </div>
        <div style="margin-top:10px;">
          <label class="draft-label">Pitch &amp; Match Archetype</label>
          <select id="d-arch" class="draft-select">
            ${pool.archetypes.map((a) => `<option value="${a.id}" ${a.id === d.archetype ? 'selected' : ''}>${esc(a.label)} — ${esc(a.pitchType)} (${esc(a.weather)})</option>`).join('')}
          </select>
        </div>
        ${d.error ? `<div class="inline-msg msg-err">${esc(d.error)}</div>` : ''}
        <div style="display:flex;justify-content:flex-end;margin-top:12px;">
          <button type="button" class="btn-green" id="d-next-2">Next: Draft Players →</button>
        </div>`;
      return;
    }

    if (d.step === 2) {
      const sA = summarizeXI(d.xiA);
      const sB = summarizeXI(d.xiB);
      const activeSum = d.activeTeam === 'A' ? sA : sB;
      const activeCode = d.activeTeam === 'A' ? d.teamACode : d.teamBCode;
      const filtered = pool.players.filter((p) => d.roleFilter === 'ALL' || p.role === d.roleFilter);

      root.innerHTML = `
        ${stepsHtml}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;gap:6px;">
            <button type="button" class="match-switch-btn ${d.activeTeam === 'A' ? 'active' : ''}" data-draft-side="A">${d.teamACode} (${sA.count}/11)</button>
            <button type="button" class="match-switch-btn ${d.activeTeam === 'B' ? 'active' : ''}" data-draft-side="B">${d.teamBCode} (${sB.count}/11)</button>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="pill-btn" data-autofill="A">Auto-Fill ${d.teamACode}</button>
            <button type="button" class="pill-btn" data-autofill="B">Auto-Fill ${d.teamBCode}</button>
          </div>
        </div>
        <div class="rule-pills">
          <span class="rule-pill ${activeSum.count === 11 ? 'ok' : ''}">${activeCode}: ${activeSum.count}/11 players</span>
          <span class="rule-pill ${activeSum.overseas <= 4 ? 'ok' : ''}">Overseas: ${activeSum.overseas}/4 max</span>
          <span class="rule-pill ${activeSum.wk >= 1 ? 'ok' : ''}">WK: ${activeSum.wk}/1 min</span>
          <span class="rule-pill ${activeSum.bowl >= 4 ? 'ok' : ''}">BOWL+AR: ${activeSum.bowl}/4 min</span>
          <span class="rule-pill ${activeSum.spent <= pool.purseCr ? 'ok' : ''}">Purse: ₹${activeSum.spent}/${pool.purseCr} Cr</span>
        </div>
        <div class="chip-row">
          ${['ALL', 'BAT', 'WK', 'AR', 'BOWL'].map((r) => `<button type="button" class="sample-chip ${d.roleFilter === r ? 'badge-gold' : ''}" data-role-filter="${r}">${r}</button>`).join('')}
        </div>
        <div class="player-grid">
          ${filtered.map((p) => {
            const inA = d.xiA.includes(p.id);
            const inB = d.xiB.includes(p.id);
            const lockedOther = (d.activeTeam === 'A' && inB) || (d.activeTeam === 'B' && inA);
            return `
              <button type="button" class="player-card ${inA ? 'picked-a' : inB ? 'picked-b' : ''}" data-pick-player="${p.id}" ${lockedOther ? 'disabled' : ''}>
                <div>
                  <div class="p-name">${esc(p.name)} ${inA ? `(${d.teamACode})` : inB ? `(${d.teamBCode})` : ''}</div>
                  <div class="p-sub">${p.role} · ${p.baseTeam} · ${p.country}${p.overseas ? ' ✈' : ''}</div>
                </div>
                <div class="p-price">₹${p.priceCr}Cr</div>
              </button>`;
          }).join('')}
        </div>
        ${d.error ? `<div class="inline-msg msg-err">${esc(d.error)}</div>` : ''}
        <div style="display:flex;justify-content:space-between;margin-top:12px;">
          <button type="button" class="pill-btn" id="d-back-1">← Back</button>
          <button type="button" class="btn-green" id="d-next-3">Review &amp; Confirm →</button>
        </div>`;
      return;
    }

    const sA = summarizeXI(d.xiA);
    const sB = summarizeXI(d.xiB);
    root.innerHTML = `
      ${stepsHtml}
      <div class="draft-grid-2">
        <div class="card" style="background:rgba(7,26,47,0.65);">
          <h3 style="margin:0 0 6px;color:var(--gold);">${d.teamACode} Playing XI (${sA.count}/11)</h3>
          <div class="muted small">₹${sA.spent} Cr · ${sA.overseas} Overseas · ${sA.wk} WK · ${sA.bowl} Bowlers/AR</div>
          <p class="small" style="margin:8px 0 0;">${d.xiA.map((id) => esc(pool.players.find((p) => p.id === id)?.name || id)).join(', ')}</p>
        </div>
        <div class="card" style="background:rgba(7,26,47,0.65);">
          <h3 style="margin:0 0 6px;color:#38BDF8;">${d.teamBCode} Playing XI (${sB.count}/11)</h3>
          <div class="muted small">₹${sB.spent} Cr · ${sB.overseas} Overseas · ${sB.wk} WK · ${sB.bowl} Bowlers/AR</div>
          <p class="small" style="margin:8px 0 0;">${d.xiB.map((id) => esc(pool.players.find((p) => p.id === id)?.name || id)).join(', ')}</p>
        </div>
      </div>
      <div class="inline-msg msg-ok" style="margin-top:10px;">
        ${esc(d.venue)} · <strong>${d.oversLimit} Overs</strong> · ${d.oversLimit === 20 ? 'Powerplay 1–6, Death 16–20, Max 4 overs/bowler' : 'Scaled bowler quota & phases'} · Free Hit &amp; DRS enabled
      </div>
      ${d.error ? `<div class="inline-msg msg-err">${esc(d.error)}</div>` : ''}
      <div style="display:flex;justify-content:space-between;margin-top:12px;">
        <button type="button" class="pill-btn" id="d-back-2">← Edit XIs</button>
        <button type="button" class="btn-gold-sm" style="padding:10px 18px;font-size:0.9rem;" id="d-launch">Launch Live ${d.oversLimit}-Over Match 🚀</button>
      </div>`;
  }

  // ---- Complete IPL Season Hub (45 League + Top 4 Semifinals + Final + Scorecard Predictor) ----
  async function loadSeason() {
    try {
      const data = await api('/api/season');
      state.season = data.season;
      renderSeason();
    } catch (err) {
      $('season-root').innerHTML = `<div class="inline-msg msg-err">${esc(err.message)}</div>`;
    }
  }

  async function simulateSeason(mode) {
    try {
      const data = await api('/api/season/simulate', { method: 'POST', body: JSON.stringify({ mode }) });
      state.season = data.season;
      renderSeason();
      toast(data.played > 0 ? `Simulated ${data.played} match${data.played === 1 ? '' : 'es'}!` : 'Season already completed.');
    } catch (err) {
      toast(err.message);
    }
  }

  async function openSeasonScorecard(matchId) {
    $('season-modal').classList.remove('hidden');
    $('season-modal-title').textContent = 'Full Match Scorecard';
    $('season-modal-body').innerHTML = '<div class="empty">Loading scorecard…</div>';
    try {
      const { match: m } = await api(`/api/season/matches/${encodeURIComponent(matchId)}`);
      $('season-modal-title').textContent = `${m.label} · ${m.teamACode} vs ${m.teamBCode}`;
      const renderInn = (inn) => {
        if (!inn) return '<div class="empty">Innings not played.</div>';
        return `
          <div style="margin-top:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong>${esc(inn.teamName)} (${esc(inn.teamCode)})</strong>
              <span class="badge badge-gold">${esc(inn.scoreLine)}</span>
            </div>
            <table class="sc-table">
              <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
              <tbody>${inn.batting.map((b) => `<tr><td>${esc(b.name)}<div style="font-size:0.64rem;color:var(--muted)">${esc(b.dismissal)}</div></td><td><strong>${b.runs}</strong></td><td>${b.balls}</td><td>${b.fours}</td><td>${b.sixes}</td><td>${b.sr}</td></tr>`).join('')}</tbody>
            </table>
            <div class="muted small" style="margin-bottom:6px;">Extras: ${inn.extras} · FoW: ${esc((inn.fallOfWickets || []).slice(0, 6).join(', ') || 'None')}</div>
            <table class="sc-table">
              <thead><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead>
              <tbody>${inn.bowling.map((bw) => `<tr><td>${esc(bw.name)}</td><td>${bw.overs}</td><td>${bw.runs}</td><td><strong>${bw.wickets}</strong></td><td>${bw.economy}</td></tr>`).join('')}</tbody>
            </table>
          </div>`;
      };
      const predBanner = m.prediction
        ? `<div class="inline-msg ${m.prediction.scored ? (m.prediction.points > 0 ? 'msg-ok' : 'msg-err') : 'msg-ok'}">Prediction: ${esc(m.prediction.winnerCode)} · ${esc(m.prediction.scoreBracket)}${m.prediction.scored ? ` → <strong>+${m.prediction.points} pts</strong>` : ' (Pending)'}</div>`
        : '';
      $('season-modal-body').innerHTML = `
        <div class="muted small">${esc(m.venue)}</div>
        ${m.marginText ? `<div class="inline-msg msg-ok" style="margin-top:6px;"><strong>${esc(m.marginText)}</strong>${m.mvp ? ` · MVP: ${esc(m.mvp)}` : ''}</div>` : ''}
        ${predBanner}
        ${renderInn(m.inn1)}
        ${renderInn(m.inn2)}`;
    } catch (err) {
      $('season-modal-body').innerHTML = `<div class="inline-msg msg-err">${esc(err.message)}</div>`;
    }
  }

  function openSeasonPredict(matchId) {
    const m = state.season?.matches.find((x) => x.id === matchId);
    if (!m) return;
    $('season-modal').classList.remove('hidden');
    $('season-modal-title').textContent = `Predict ${m.label}: ${m.teamACode} vs ${m.teamBCode}`;
    const curW = m.prediction?.winnerCode || m.teamACode;
    const curB = m.prediction?.scoreBracket || '150-175';
    $('season-modal-body').innerHTML = `
      <p class="muted small">${esc(m.venue)} · Earn <strong>+20 pts</strong> correct winner, <strong>+15 pts</strong> 1st-innings score bracket, <strong>+10 bonus</strong> for both!</p>
      <form id="season-pred-form" data-match-id="${esc(m.id)}" style="display:flex;flex-direction:column;gap:12px;">
        <div>
          <label class="draft-label">Who wins?</label>
          <select id="sp-winner" class="draft-select">
            <option value="${m.teamACode}" ${curW === m.teamACode ? 'selected' : ''}>${m.teamACode}</option>
            <option value="${m.teamBCode}" ${curW === m.teamBCode ? 'selected' : ''}>${m.teamBCode}</option>
          </select>
        </div>
        <div>
          <label class="draft-label">1st Innings Score Bracket</label>
          <select id="sp-bracket" class="draft-select">
            ${['<150', '150-175', '176-200', '200+'].map((br) => `<option value="${br}" ${curB === br ? 'selected' : ''}>${br} runs</option>`).join('')}
          </select>
        </div>
        <button type="submit" class="btn-green btn-full">Lock Prediction</button>
      </form>`;
  }

  function renderSeason() {
    const root = $('season-root');
    const s = state.season;
    if (!root || !s) return;

    const sf1 = s.matches.find((m) => m.stage === 'sf1');
    const sf2 = s.matches.find((m) => m.stage === 'sf2');
    const fin = s.matches.find((m) => m.stage === 'final');

    const filtered = s.matches.filter((m) => {
      if (state.seasonFilter === 'upcoming') return m.status === 'upcoming';
      if (state.seasonFilter === 'completed') return m.status === 'completed';
      if (state.seasonFilter === 'playoffs') return m.stage !== 'league';
      return true;
    });

    const bracketCard = (m, title, isFinal = false) => {
      if (!m) return `<div class="bracket-card ${isFinal ? 'is-final' : ''}"><div class="cap-lbl">${title}</div><div class="muted small" style="margin-top:8px;">TBD after previous stage</div></div>`;
      return `
        <div class="bracket-card ${isFinal ? 'is-final' : ''}">
          <div class="cap-lbl">${esc(m.label)}</div>
          <div style="font-weight:800;font-size:0.95rem;margin:5px 0;">${esc(m.teamACode)} vs ${esc(m.teamBCode)}</div>
          <div class="small muted">${m.status === 'completed' ? `${esc(m.inn1?.scoreLine || '')} · ${esc(m.inn2?.scoreLine || '')}` : esc(m.venue)}</div>
          ${m.marginText ? `<div class="small" style="color:var(--green);font-weight:700;margin-top:4px;">${esc(m.marginText)}</div>` : ''}
          <div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;">
            ${m.status === 'upcoming'
              ? `<button type="button" class="pill-btn judge-link" data-season-pred="${esc(m.id)}">${m.prediction ? `Edit Pick (${esc(m.prediction.winnerCode)})` : 'Predict'}</button>`
              : `<button type="button" class="pill-btn judge-link" data-season-card="${esc(m.id)}">Full Scorecard</button>`}
          </div>
        </div>`;
    };

    root.innerHTML = `
      <div class="season-hero">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <div class="cap-lbl">${esc(s.seasonId)} · ${esc(s.stage.toUpperCase())} STAGE</div>
            <div class="season-champ">${s.championName ? `🏆 CHAMPION: ${esc(s.championName)}` : `League Progress: ${s.completedLeagueMatches} / ${s.totalLeagueMatches} Matches`}</div>
          </div>
          <span class="badge ${s.stage === 'completed' ? 'badge-gold' : 'badge-green'}">${s.stage === 'league' ? 'Round-Robin' : s.stage === 'semifinals' ? 'Top 4 Semifinals' : s.stage === 'final' ? 'Grand Final' : 'Finished'}</span>
        </div>
        <div class="caps-grid">
          <div class="cap-card orange">
            <div class="cap-lbl">🧡 Orange Cap</div>
            <div class="cap-val">${s.orangeCap ? `${esc(s.orangeCap.name)} · ${s.orangeCap.value}` : '—'}</div>
            <div class="muted small">${s.orangeCap ? `${esc(s.orangeCap.teamCode)} (${esc(s.orangeCap.secondary)})` : 'No runs yet'}</div>
          </div>
          <div class="cap-card purple">
            <div class="cap-lbl">💜 Purple Cap</div>
            <div class="cap-val">${s.purpleCap ? `${esc(s.purpleCap.name)} · ${s.purpleCap.value}` : '—'}</div>
            <div class="muted small">${s.purpleCap ? `${esc(s.purpleCap.teamCode)} (${esc(s.purpleCap.secondary)})` : 'No wickets yet'}</div>
          </div>
          <div class="cap-card pred">
            <div class="cap-lbl">🎯 Season Predictor</div>
            <div class="cap-val">${s.predictorPoints} pts</div>
            <div class="muted small">${s.predictorCorrect}/${s.predictorPlayed} winners right</div>
          </div>
        </div>
      </div>

      <div class="season-actions">
        <button type="button" class="btn-green" data-season-sim="next">▶ Play Next</button>
        <button type="button" class="pill-btn" data-season-sim="round">Sim 5 Matches</button>
        <button type="button" class="pill-btn" data-season-sim="league">Finish League (45)</button>
        <button type="button" class="pill-btn judge-link" data-season-sim="semifinals">Play Semifinals</button>
        <button type="button" class="btn-gold-sm" data-season-sim="final">🏆 Play Final</button>
        <button type="button" class="pill-btn" data-season-sim="full">Sim Full Season</button>
      </div>

      <h3 class="subhead" style="margin-top:4px;">Points Table / Season Leaderboard (Top 4 Qualify)</h3>
      <div class="pts-table-wrap">
        <table class="pts-table">
          <thead><tr><th>#</th><th>Team</th><th>P</th><th>W</th><th>L</th><th>Pts</th><th>NRR</th><th>Form</th></tr></thead>
          <tbody>
            ${s.standings.map((r, i) => `
              <tr class="${i < 4 ? 'top4' : ''} ${i === 3 ? 'cutoff-row' : ''}">
                <td><strong>${r.rank}</strong></td>
                <td><span class="team-dot" style="background:${r.color}"></span><strong>${esc(r.code)}</strong> <span class="muted small">${r.qualified ? '<span class="badge badge-green">Q</span>' : ''}</span></td>
                <td>${r.played}</td>
                <td>${r.won}</td>
                <td>${r.lost}</td>
                <td><strong>${r.points}</strong></td>
                <td class="${r.nrr >= 0 ? 'nrr-pos' : 'nrr-neg'}">${r.nrr >= 0 ? '+' : ''}${r.nrr.toFixed(3)}</td>
                <td>${r.form.map((f) => `<span class="form-pill form-${f}">${f}</span>`).join('') || '—'}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>

      <h3 class="subhead">Playoffs Bracket (Top 4)</h3>
      <div class="bracket-grid">
        ${bracketCard(sf1, 'Semifinal 1 (#1 vs #4)')}
        ${bracketCard(sf2, 'Semifinal 2 (#2 vs #3)')}
        ${bracketCard(fin, '🏆 Grand Final', true)}
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;">
        <h3 class="subhead" style="margin:0;">Season Fixtures (${filtered.length})</h3>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          ${['all', 'upcoming', 'completed', 'playoffs'].map((f) => `<button type="button" class="sample-chip ${state.seasonFilter === f ? 'badge-gold' : ''}" data-season-filter="${f}">${f}</button>`).join('')}
        </div>
      </div>
      <div class="fixtures-list">
        ${filtered.map((m) => `
          <div class="fixture-card ${m.status === 'completed' ? 'is-done' : ''} ${m.stage !== 'league' ? 'is-playoff' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong>${esc(m.label)} · ${esc(m.teamACode)} vs ${esc(m.teamBCode)}</strong>
              <span class="badge ${m.status === 'completed' ? 'badge-green' : 'badge-gold'}">${m.status === 'completed' ? 'FT' : 'Next'}</span>
            </div>
            <div class="muted small" style="margin:3px 0;">${m.status === 'completed' ? `${esc(m.inn1?.scoreLine || '')} · ${esc(m.inn2?.scoreLine || '')}` : esc(m.venue)}</div>
            ${m.marginText ? `<div class="small" style="color:#6CE9A6;font-weight:700;">${esc(m.marginText)}</div>` : ''}
            ${m.prediction ? `<div class="small" style="color:var(--gold);">Pick: ${esc(m.prediction.winnerCode)} · ${esc(m.prediction.scoreBracket)}${m.prediction.scored ? ` (+${m.prediction.points} pts)` : ''}</div>` : ''}
            <div style="margin-top:6px;display:flex;gap:5px;">
              ${m.status === 'upcoming'
                ? `<button type="button" class="pill-btn judge-link" data-season-pred="${esc(m.id)}">${m.prediction ? 'Edit Prediction' : 'Predict'}</button>`
                : `<button type="button" class="pill-btn judge-link" data-season-card="${esc(m.id)}">Scorecard</button>`}
            </div>
          </div>`).join('')}
      </div>`;
  }

  function switchTab(name) {
    document.querySelectorAll('.tab').forEach((t) => {
      const active = t.dataset.tab === name;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    ['feed', 'season', '3d', 'draft', 'predict', 'leaderboard', 'chat', 'ask'].forEach((id) => {
      const el = $(`panel-${id}`);
      if (el) el.classList.toggle('hidden', id !== name);
    });
    if (name === '3d') {
      ensureArena3D();
      const latest = state.balls[state.balls.length - 1];
      if (latest && state.arena3d?.mode === 'live') trigger3D(latest);
    } else if (name === 'draft') {
      loadIplPool();
    } else if (name === 'season') {
      loadSeason();
    }
  }

  // Events
  const tabs = [...document.querySelectorAll('.tab')];
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => switchTab(t.dataset.tab));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        next.focus();
        switchTab(next.dataset.tab);
      }
    });
  });

  $('btn-retry').addEventListener('click', boot);
  $('btn-notify').addEventListener('click', async () => {
    if (!state.notify && 'Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch {}
    }
    state.notify = !state.notify;
    localStorage.setItem('kb_notify', state.notify ? '1' : '0');
    $('btn-notify').setAttribute('aria-pressed', String(state.notify));
    $('notify-icon').textContent = state.notify ? '🔔' : '🔕';
    toast(state.notify ? 'Wicket alerts on!' : 'Wicket alerts muted.');
  });

  $('btn-auth').addEventListener('click', () => {
    if (state.user) {
      state.token = ''; state.user = null; state.myPredictions = [];
      localStorage.removeItem('kb_token'); localStorage.removeItem('kb_user');
      renderAuth(); renderPredictions(); renderLeaderboard();
      toast('Signed out.');
    } else {
      $('auth-modal').classList.remove('hidden');
      $('auth-err').classList.add('hidden');
    }
  });
  $('btn-close-auth').addEventListener('click', () => $('auth-modal').classList.add('hidden'));
  $('auth-modal').addEventListener('click', (e) => { if (e.target.dataset.close) $('auth-modal').classList.add('hidden'); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $('auth-modal').classList.add('hidden');
      $('season-modal')?.classList.add('hidden');
    }
    if (state.arena3d && state.arena3d.mode === 'game' && !$('panel-3d').classList.contains('hidden')) {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') state.arena3d.moveBatter(-1);
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') state.arena3d.moveBatter(1);
      else if (e.key === ' ') { e.preventDefault(); if (state.arena3d.game.state === 'bowling') state.arena3d.swing('drive'); else state.arena3d.bowlNextGameBall(); }
      else if (e.key === 's' || e.key === 'S') state.arena3d.swing('loft');
      else if (e.key === 'w' || e.key === 'W') state.arena3d.swing('pull');
      else if (e.key === 'e' || e.key === 'E') state.arena3d.swing('defend');
    }
  });

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'season-pred-form') {
      e.preventDefault();
      const mid = e.target.dataset.matchId;
      try {
        const res = await api(`/api/season/matches/${encodeURIComponent(mid)}/predict`, {
          method: 'POST',
          body: JSON.stringify({ winnerCode: $('sp-winner').value, scoreBracket: $('sp-bracket').value }),
        });
        state.season = res.season;
        $('season-modal').classList.add('hidden');
        renderSeason();
        toast('Season match prediction locked!');
      } catch (err) { toast(err.message); }
    }
  });

  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.authMode = btn.dataset.mode;
      document.querySelectorAll('.auth-tab').forEach((x) => x.classList.toggle('active', x === btn));
      const isUp = state.authMode === 'signup';
      $('name-field').classList.toggle('hidden', !isUp);
      $('auth-name').required = isUp;
      $('auth-title').textContent = isUp ? 'Create Fan Account' : 'Sign in';
      $('auth-submit').textContent = isUp ? 'Sign up' : 'Log in';
    });
  });

  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('auth-err').classList.add('hidden');
    try {
      const body = state.authMode === 'signup'
        ? { email: $('auth-email').value.trim(), password: $('auth-pass').value, name: $('auth-name').value.trim() }
        : { email: $('auth-email').value.trim(), password: $('auth-pass').value };
      const data = await api(`/api/auth/${state.authMode}`, { method: 'POST', body: JSON.stringify(body) });
      state.token = data.token; state.user = data.user;
      localStorage.setItem('kb_token', state.token);
      localStorage.setItem('kb_user', JSON.stringify(state.user));
      $('auth-modal').classList.add('hidden');
      renderAuth();
      await loadMyPredictions();
      renderPredictions();
      renderLeaderboard();
      toast(`Welcome, ${state.user.name}!`);
    } catch (err) {
      $('auth-err').textContent = err.message;
      $('auth-err').classList.remove('hidden');
    }
  });

  document.querySelectorAll('.bucket-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      $('pred-msg').classList.add('hidden');
      if (!state.user) { $('auth-modal').classList.remove('hidden'); return; }
      const win = state.scorecard?.predictionWindow;
      if (!win?.open) return;
      try {
        await api(`/api/matches/${encodeURIComponent(state.matchId)}/predictions`, {
          method: 'POST',
          body: JSON.stringify({ innings: win.innings, over: win.nextOver, bucket: btn.dataset.bucket }),
        });
        $('pred-msg').textContent = `Locked ${btn.dataset.bucket} for Inn ${win.innings}, Over ${win.nextOver}!`;
        $('pred-msg').className = 'inline-msg msg-ok';
        await loadMyPredictions();
        renderPredictions();
      } catch (err) {
        $('pred-msg').textContent = err.message;
        $('pred-msg').className = 'inline-msg msg-err';
      }
    });
  });

  $('chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('chat-msg').classList.add('hidden');
    if (!state.user) { $('auth-modal').classList.remove('hidden'); return; }
    const text = $('chat-input').value.trim();
    if (!text) return;
    try {
      await api(`/api/matches/${encodeURIComponent(state.matchId)}/chat`, { method: 'POST', body: JSON.stringify({ text }) });
      $('chat-input').value = '';
    } catch (err) {
      $('chat-msg').textContent = `${err.status === 422 ? 'Moderation (422)' : err.status === 429 ? 'Rate limit (429)' : 'Error'}: ${err.message}`;
      $('chat-msg').className = 'inline-msg msg-err';
    }
  });

  async function askQuestion(q) {
    if (!q.trim()) return;
    try {
      const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/ask`, { method: 'POST', body: JSON.stringify({ question: q }) });
      state.asks.unshift({ question: q, ...data });
      $('ask-input').value = '';
      renderAsk();
    } catch (err) {
      toast(err.message);
    }
  }
  $('ask-form').addEventListener('submit', (e) => { e.preventDefault(); askQuestion($('ask-input').value); });
  document.querySelectorAll('.sample-chip').forEach((c) => c.addEventListener('click', () => askQuestion(c.dataset.q)));

  $('btn-voice').addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      $('voice-note').textContent = 'Voice input unavailable in this browser — type your question above.';
      $('voice-note').classList.remove('hidden');
      return;
    }
    if (state.voiceRec) { state.voiceRec.stop(); return; }
    const rec = new SR();
    rec.lang = 'en-IN';
    state.voiceRec = rec;
    $('btn-voice').classList.add('listening');
    $('voice-note').textContent = 'Listening…';
    $('voice-note').classList.remove('hidden');
    rec.onresult = (e) => {
      const text = e.results?.[0]?.[0]?.transcript || '';
      if (text) { $('ask-input').value = text; askQuestion(text); }
    };
    rec.onend = () => { $('btn-voice').classList.remove('listening'); state.voiceRec = null; };
    rec.start();
  });

  document.querySelectorAll('.react-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      api(`/api/matches/${encodeURIComponent(state.matchId)}/reactions`, { method: 'POST', body: JSON.stringify({ emoji: btn.dataset.emoji }) }).catch(() => {});
    });
  });

  // Delegated events: match switcher, custom fast-forward, 3D demo buttons, IPL step draft
  document.addEventListener('click', async (e) => {
    const sw = e.target.closest('[data-switch-match]');
    if (sw) return loadMatch(sw.dataset.switchMatch);

    if (e.target.id === 'sc-view-1') { state.scorecardInnings = 1; return renderMiniScorecard(); }
    if (e.target.id === 'sc-view-2') { state.scorecardInnings = 2; return renderMiniScorecard(); }

    // Season Hub events
    const sSim = e.target.closest('[data-season-sim]');
    if (sSim) return simulateSeason(sSim.dataset.seasonSim);
    const sFilter = e.target.closest('[data-season-filter]');
    if (sFilter) { state.seasonFilter = sFilter.dataset.seasonFilter; return renderSeason(); }
    const sCard = e.target.closest('[data-season-card]');
    if (sCard) return openSeasonScorecard(sCard.dataset.seasonCard);
    const sPred = e.target.closest('[data-season-pred]');
    if (sPred) return openSeasonPredict(sPred.dataset.seasonPred);
    if (e.target.id === 'btn-season-new') {
      const data = await api('/api/season/new', { method: 'POST' });
      state.season = data.season;
      toast('Started a brand new 45-match IPL season!');
      return renderSeason();
    }
    if (e.target.id === 'btn-close-season-modal' || e.target.dataset?.closeSeason) {
      $('season-modal').classList.add('hidden');
      return;
    }

    // 3D Playable Game controls
    if (e.target.id === 'btn-3d-mode-live') {
      ensureArena3D()?.setMode('live');
      $('controls-3d-live').classList.remove('hidden');
      $('controls-3d-game').classList.add('hidden');
      $('btn-3d-mode-live').classList.add('judge-link');
      $('btn-3d-mode-game').classList.remove('judge-link');
      return;
    }
    if (e.target.id === 'btn-3d-mode-game') {
      ensureArena3D()?.setMode('game');
      $('controls-3d-live').classList.add('hidden');
      $('controls-3d-game').classList.remove('hidden');
      $('btn-3d-mode-game').classList.add('judge-link');
      $('btn-3d-mode-live').classList.remove('judge-link');
      return;
    }
    if (e.target.id === 'btn-3d-sfx') {
      const a = ensureArena3D();
      if (a) { a.soundEnabled = !a.soundEnabled; e.target.textContent = a.soundEnabled ? '🔊' : '🔇'; }
      return;
    }
    if (e.target.id === 'btn-3d-bowl') {
      ensureArena3D()?.bowlNextGameBall();
      return;
    }
    const d3Diff = e.target.closest('[data-3d-diff]');
    if (d3Diff) {
      ensureArena3D()?.setDifficulty(d3Diff.dataset['3dDiff']);
      document.querySelectorAll('[data-3d-diff]').forEach((x) => x.classList.toggle('badge-gold', x === d3Diff));
      return;
    }
    const d3Shot = e.target.closest('[data-3d-shot]');
    if (d3Shot) {
      ensureArena3D()?.swing(d3Shot.dataset['3dShot']);
      return;
    }

    const adv = e.target.closest('[data-adv]');
    if (adv && state.matchId !== 'demo') {
      try {
        await api(`/api/matches/${encodeURIComponent(state.matchId)}/advance`, { method: 'POST', body: JSON.stringify({ count: Number(adv.dataset.adv) }) });
      } catch (err) { toast(err.message); }
      return;
    }

    const demo3d = e.target.closest('[data-demo3d]');
    if (demo3d) {
      ensureArena3D();
      const act = demo3d.dataset.demo3d;
      const samples = {
        six: { runs: 6, batterRuns: 6, isWicket: false, deliveryType: 'Slot Ball', speedKph: 138.4, shotDistanceM: 96, batter: state.scorecard?.onStrike?.name || 'Batter', bowler: state.scorecard?.currentBowler?.name || 'Bowler' },
        four: { runs: 4, batterRuns: 4, isWicket: false, deliveryType: 'Full Outswinger', speedKph: 141.2, batter: state.scorecard?.onStrike?.name || 'Batter', bowler: state.scorecard?.currentBowler?.name || 'Bowler' },
        wicket: { runs: 0, batterRuns: 0, isWicket: true, deliveryType: 'Yorker', speedKph: 146.8, batter: state.scorecard?.onStrike?.name || 'Batter', bowler: state.scorecard?.currentBowler?.name || 'Bowler' },
        wide: { runs: 1, batterRuns: 0, extraType: 'wide', isWicket: false, deliveryType: 'Bouncer', speedKph: 143.1, batter: state.scorecard?.onStrike?.name || 'Batter', bowler: state.scorecard?.currentBowler?.name || 'Bowler' },
        noball: { runs: 1, batterRuns: 0, extraType: 'noball', isWicket: false, deliveryType: 'Full Toss', speedKph: 145.0, batter: state.scorecard?.onStrike?.name || 'Batter', bowler: state.scorecard?.currentBowler?.name || 'Bowler' },
        dot: { runs: 0, batterRuns: 0, isWicket: false, deliveryType: 'Good Length', speedKph: 139.5, batter: state.scorecard?.onStrike?.name || 'Batter', bowler: state.scorecard?.currentBowler?.name || 'Bowler' },
      };
      trigger3D(samples[act] || samples.dot);
      return;
    }

    // IPL Draft actions
    const dSide = e.target.closest('[data-draft-side]');
    if (dSide) { state.draft.activeTeam = dSide.dataset.draftSide; return renderDraft(); }

    const rf = e.target.closest('[data-role-filter]');
    if (rf) { state.draft.roleFilter = rf.dataset.roleFilter; return renderDraft(); }

    const af = e.target.closest('[data-autofill]');
    if (af) return autoFillXI(af.dataset.autofill);

    const pick = e.target.closest('[data-pick-player]');
    if (pick) {
      const pid = pick.dataset.pickPlayer;
      const list = state.draft.activeTeam === 'A' ? state.draft.xiA : state.draft.xiB;
      const idx = list.indexOf(pid);
      if (idx >= 0) list.splice(idx, 1);
      else if (list.length < 11) list.push(pid);
      state.draft.error = '';
      return renderDraft();
    }

    if (e.target.id === 'd-next-2') {
      state.draft.teamACode = $('d-team-a').value;
      state.draft.teamBCode = $('d-team-b').value;
      state.draft.venue = $('d-venue').value;
      state.draft.oversLimit = Number($('d-overs').value);
      state.draft.archetype = $('d-arch').value;
      if (state.draft.teamACode === state.draft.teamBCode) {
        state.draft.error = 'Choose two different IPL franchises.';
        return renderDraft();
      }
      state.draft.error = '';
      state.draft.step = 2;
      if (state.draft.xiA.length === 0) autoFillXI('A');
      if (state.draft.xiB.length === 0) autoFillXI('B');
      return renderDraft();
    }
    if (e.target.id === 'd-back-1') { state.draft.step = 1; return renderDraft(); }
    if (e.target.id === 'd-next-3') { state.draft.step = 3; state.draft.error = ''; return renderDraft(); }
    if (e.target.id === 'd-back-2') { state.draft.step = 2; return renderDraft(); }
    if (e.target.id === 'd-launch') {
      try {
        const res = await api('/api/draft/matches', {
          method: 'POST',
          body: JSON.stringify({
            teamACode: state.draft.teamACode,
            teamBCode: state.draft.teamBCode,
            venue: state.draft.venue,
            oversLimit: state.draft.oversLimit,
            archetype: state.draft.archetype,
            xiA: state.draft.xiA,
            xiB: state.draft.xiB,
            autoPlay: true,
          }),
        });
        toast(`Live ${state.draft.oversLimit}-over IPL match created!`);
        await loadMatch(res.match.id);
        switchTab('feed');
      } catch (err) {
        state.draft.error = err.message;
        renderDraft();
      }
    }
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  $('btn-notify').setAttribute('aria-pressed', String(state.notify));
  $('notify-icon').textContent = state.notify ? '🔔' : '🔕';
  boot();
})();
