'use strict';

/**
 * Krikbuzz Live — 3D-Perspective Stickman Cricket Arena
 * Two modes:
 *  1) Live Broadcast Sync (animates incoming WebSocket deliveries)
 *  2) Interactive Playable 3D Game (real pitch target marker, timing meter,
 *     keyboard & button shots: DRIVE / LOFT SIX / PULL / DEFEND, combo streak,
 *     flying bails, golden fireworks, and Web Audio bat-crack / timber SFX!)
 */
(() => {
  class Stickman3DArena {
    constructor(canvas, onHudUpdate = null) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onHudUpdate = onHudUpdate;
      this.running = false;
      this.rafId = null;
      this.lastTs = 0;

      // Mode: 'live' | 'game'
      this.mode = 'live';
      this.soundEnabled = true;
      this.difficulty = 'pace'; // 'pace' | 'swing' | 'spin'

      // Game scoreboard
      this.game = {
        runs: 0,
        balls: 0,
        wickets: 0,
        maxWickets: 3,
        maxBalls: 12,
        streak: 0,
        best: Number(localStorage.getItem('kb_3d_best') || 0),
        state: 'ready', // ready | bowling | feedback | gameover
        swung: false,
        shotType: null,
        timingScore: 0, // -1..1 (0 = dead center sweet spot)
        targetX: 0,
        batterX: -0.45,
        deliverySpeed: 140,
        deliveryLabel: 'Good Length',
      };

      // Active animation state
      this.phase = 'idle';
      this.t = 0;
      this.duration = 2.6;
      this.outcome = {
        label: 'READY',
        runs: 0,
        batterRuns: 0,
        isWicket: false,
        extraType: null,
        deliveryType: 'Yorker',
        speedKph: 142.4,
        shotDistanceM: null,
        batter: 'Batter',
        bowler: 'Bowler',
        teamAColor: '#FFC53D',
        teamBColor: '#38BDF8',
      };
      this.particles = [];
      this.bails = [];
      this.shake = 0;
      this.bannerText = '';
      this.bannerColor = '#FFC53D';
      this.bannerAlpha = 0;
      this.fielders = [
        { x: -16, z: 22 }, { x: 16, z: 21 },
        { x: -24, z: 42 }, { x: 24, z: 40 },
        { x: -10, z: 54 }, { x: 12, z: 54 },
        { x: -1.5, z: 31 }, // wicket keeper
      ];

      this.resize();
      window.addEventListener('resize', () => this.resize());
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, rect.width || 680);
      const h = Math.max(260, rect.height || 380);
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.w = w;
      this.h = h;
    }

    emitHud() {
      if (this.onHudUpdate) {
        this.onHudUpdate({ ...this.game, mode: this.mode });
      }
    }

    playSfx(kind) {
      if (!this.soundEnabled) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ctx = new AC();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        if (kind === 'bat') {
          osc.type = 'square';
          osc.frequency.setValueAtTime(240, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + 0.08);
          gain.gain.setValueAtTime(0.18, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
        } else if (kind === 'six') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(360, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(720, ctx.currentTime + 0.25);
          gain.gain.setValueAtTime(0.16, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        } else if (kind === 'wicket') {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(420, ctx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(85, ctx.currentTime + 0.28);
          gain.gain.setValueAtTime(0.16, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
        } else {
          return;
        }
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.36);
      } catch { /* ignore */ }
    }

    setMode(mode) {
      this.mode = mode === 'game' ? 'game' : 'live';
      if (this.mode === 'game') {
        this.resetGame();
      } else {
        this.phase = 'idle';
        this.bannerAlpha = 0;
      }
      this.emitHud();
    }

    setDifficulty(diff) {
      this.difficulty = ['pace', 'swing', 'spin'].includes(diff) ? diff : 'pace';
    }

    moveBatter(dir) {
      this.game.batterX = Math.max(-1.4, Math.min(0.6, this.game.batterX + dir * 0.35));
    }

    resetGame() {
      this.game.runs = 0;
      this.game.balls = 0;
      this.game.wickets = 0;
      this.game.streak = 0;
      this.game.state = 'ready';
      this.game.swung = false;
      this.game.batterX = -0.45;
      this.phase = 'idle';
      this.bails = [];
      this.particles = [];
      this.bannerText = 'PRESS BOWL TO START!';
      this.bannerColor = '#FFC53D';
      this.bannerAlpha = 0.9;
      this.emitHud();
    }

    bowlNextGameBall() {
      if (this.mode !== 'game') return;
      if (this.game.state === 'gameover') this.resetGame();
      if (this.game.state === 'bowling') return;

      const diffSpeed = this.difficulty === 'spin' ? 88 : this.difficulty === 'swing' ? 136 : 146;
      const rand = Math.random();
      this.game.deliverySpeed = Number((diffSpeed + (rand - 0.5) * 14).toFixed(1));
      this.game.deliveryLabel = this.difficulty === 'spin'
        ? (rand > 0.5 ? 'Googly' : 'Leg-Break')
        : this.difficulty === 'swing'
          ? (rand > 0.5 ? 'Outswinger' : 'Inswinger')
          : (rand > 0.5 ? 'Yorker' : 'Hard Length');
      this.game.targetX = (Math.random() - 0.5) * 0.9;
      this.game.swung = false;
      this.game.shotType = null;
      this.game.state = 'bowling';
      this.t = 0;
      this.phase = 'active';
      this.bails = [];
      this.particles = [];
      this.bannerAlpha = 0;
      this.outcome = {
        ...this.outcome,
        isWicket: false,
        runs: 0,
        batterRuns: 0,
        extraType: null,
        speedKph: this.game.deliverySpeed,
        deliveryType: this.game.deliveryLabel,
        batter: 'YOU',
        bowler: this.difficulty.toUpperCase() + ' BOWLER',
      };
      this.emitHud();
    }

    swing(shotType = 'drive') {
      if (this.mode !== 'game' || this.game.state !== 'bowling' || this.game.swung) return;
      this.game.swung = true;
      this.game.shotType = shotType;

      // Sweet spot right when ball reaches batter (t = 1.25s)
      const idealT = 1.25;
      const err = this.t - idealT; // negative = early, positive = late
      const absErr = Math.abs(err);
      this.game.timingScore = Math.max(-1, Math.min(1, err / 0.35));

      let runs = 0;
      let isWicket = false;
      let label = '';

      if (shotType === 'defend') {
        if (absErr < 0.28) { runs = 0; label = 'SOLID DEFENSE'; this.playSfx('bat'); }
        else { isWicket = true; label = 'BOWLED! MISSED DEFENSE'; }
      } else if (absErr < 0.085) {
        // PERFECT timing!
        runs = shotType === 'loft' ? 6 : shotType === 'pull' ? 6 : 4;
        label = runs === 6 ? `PERFECT! MASSIVE ${Math.round(88 + Math.random() * 24)}m SIX!` : 'PERFECT TIMING! CRACKING FOUR!';
        this.playSfx('six');
      } else if (absErr < 0.17) {
        runs = shotType === 'loft' ? 4 : 2;
        label = runs === 4 ? 'GREAT HIT! FOUR!' : 'GOOD TIMING · 2 RUNS';
        this.playSfx('bat');
      } else if (absErr < 0.27) {
        runs = 1;
        label = 'OFF THE EDGE · 1 RUN';
        this.playSfx('bat');
      } else {
        isWicket = Math.random() > 0.32;
        runs = 0;
        label = isWicket ? (err < 0 ? 'TOO EARLY · CAUGHT!' : 'TOO LATE · CLEAN BOWLED!') : 'SWING & A MISS!';
      }

      this.finishGameDelivery(runs, isWicket, label);
    }

    finishGameDelivery(runs, isWicket, label) {
      this.outcome.runs = runs;
      this.outcome.batterRuns = runs;
      this.outcome.isWicket = isWicket;
      this.outcome.shotDistanceM = runs === 6 ? Math.round(86 + Math.random() * 24) : null;
      this.game.balls += 1;

      if (isWicket) {
        this.game.wickets += 1;
        this.game.streak = 0;
        this.shake = 10;
        this.bannerText = label;
        this.bannerColor = '#F04438';
        this.bannerAlpha = 1;
        this.bails = [
          { x: -0.15, y: 0.9, z: 22, vx: -2.6, vy: 4.8, vz: 3.5, rot: 0 },
          { x: 0.15, y: 0.9, z: 22, vx: 2.9, vy: 5.4, vz: 4.1, rot: 0 },
        ];
        this.spawnBurst(0, 0.7, 22, '#F04438', 32);
        this.playSfx('wicket');
      } else {
        this.game.runs += runs;
        this.game.streak = runs >= 4 ? this.game.streak + 1 : runs > 0 ? this.game.streak : 0;
        if (this.game.runs > this.game.best) {
          this.game.best = this.game.runs;
          localStorage.setItem('kb_3d_best', String(this.game.best));
        }
        this.bannerText = label;
        this.bannerColor = runs === 6 ? '#FFC53D' : runs === 4 ? '#12B76A' : '#F5F7FA';
        this.bannerAlpha = 1;
        if (runs === 6) {
          this.shake = 5;
          this.spawnBurst(0, 1.0, 21, '#FFC53D', 40);
        } else if (runs === 4) {
          this.spawnBurst(0, 0.6, 21, '#12B76A', 26);
        }
      }

      this.t = 1.25;
      if (this.game.wickets >= this.game.maxWickets || this.game.balls >= this.game.maxBalls) {
        this.game.state = 'gameover';
        this.bannerText = `INNINGS OVER! ${this.game.runs}/${this.game.wickets} (${this.game.balls}b)`;
      } else {
        this.game.state = 'feedback';
      }
      this.emitHud();
    }

    proj(x, y, z) {
      const camZ = -9.5;
      const camY = 4.6;
      const fov = Math.min(this.w, this.h) * 0.92;
      const dz = Math.max(1.2, z - camZ);
      const scale = fov / dz;
      return {
        sx: this.w * 0.5 + x * scale,
        sy: this.h * 0.43 + (camY - y) * scale,
        scale,
      };
    }

    playBall(ball) {
      if (this.mode === 'game') return; // Don't interrupt user's active game
      this.outcome = {
        label: ball.isWicket ? 'WICKET!' : ball.batterRuns === 6 ? 'SIX!' : ball.batterRuns === 4 ? 'FOUR!' : ball.extraType ? ball.extraType.toUpperCase() : `${ball.runs} RUN${ball.runs === 1 ? '' : 'S'}`,
        runs: Number(ball.runs || 0),
        batterRuns: Number(ball.batterRuns || 0),
        isWicket: Boolean(ball.isWicket),
        extraType: ball.extraType || null,
        deliveryType: ball.deliveryType || 'Good Length',
        speedKph: ball.speedKph || 140,
        shotDistanceM: ball.shotDistanceM || null,
        batter: ball.batter || 'Batter',
        bowler: ball.bowler || 'Bowler',
        teamAColor: ball.teamAColor || '#FFC53D',
        teamBColor: ball.teamBColor || '#38BDF8',
      };
      this.t = 0;
      this.phase = 'active';
      this.bails = [];
      this.particles = [];
      this.shake = 0;
      this.bannerAlpha = 0;
      if (!this.running) this.start();
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.lastTs = performance.now();
      const loop = (now) => {
        if (!this.running) return;
        const dt = Math.min(0.05, (now - this.lastTs) / 1000);
        this.lastTs = now;
        this.update(dt);
        this.draw();
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    stop() {
      this.running = false;
      if (this.rafId) cancelAnimationFrame(this.rafId);
    }

    spawnBurst(x, y, z, color, count = 28) {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const spd = 2 + Math.random() * 8;
        this.particles.push({
          x, y, z,
          vx: Math.cos(ang) * spd,
          vy: 2 + Math.random() * 7,
          vz: Math.sin(ang) * spd,
          color,
          life: 1.0,
        });
      }
    }

    update(dt) {
      if (this.phase === 'active') {
        const prevT = this.t;
        const speedMult = this.mode === 'game' ? (this.difficulty === 'spin' ? 0.86 : this.difficulty === 'swing' ? 0.96 : 1.05) : 1;
        this.t += dt * speedMult;

        if (this.mode === 'game' && this.game.state === 'bowling' && !this.game.swung && this.t >= 1.5) {
          this.finishGameDelivery(0, true, 'BOWLED! YOU DID NOT SWING!');
        }

        if (this.mode === 'live' && prevT < 1.25 && this.t >= 1.25) {
          if (this.outcome.isWicket) {
            this.shake = 9;
            this.bannerText = 'WICKET! STUMPS SHATTERED!';
            this.bannerColor = '#F04438';
            this.bannerAlpha = 1;
            this.bails = [
              { x: -0.15, y: 0.9, z: 22, vx: -2.4, vy: 4.5, vz: 3.5, rot: 0 },
              { x: 0.15, y: 0.9, z: 22, vx: 2.8, vy: 5.2, vz: 4.0, rot: 0 },
            ];
            this.spawnBurst(0, 0.7, 22, '#F04438', 30);
          } else if (this.outcome.batterRuns === 6) {
            this.shake = 5;
            this.bannerText = `MAXIMUM SIX!${this.outcome.shotDistanceM ? ` ${this.outcome.shotDistanceM}m!` : ''}`;
            this.bannerColor = '#FFC53D';
            this.bannerAlpha = 1;
            this.spawnBurst(0, 1.0, 21, '#FFC53D', 38);
          } else if (this.outcome.batterRuns === 4) {
            this.bannerText = 'FOUR! RACING TO THE ROPE!';
            this.bannerColor = '#12B76A';
            this.bannerAlpha = 1;
            this.spawnBurst(0, 0.6, 21, '#12B76A', 24);
          } else if (this.outcome.extraType === 'wide') {
            this.bannerText = 'WIDE BALL! +1 EXTRA';
            this.bannerColor = '#38BDF8';
            this.bannerAlpha = 1;
          } else if (this.outcome.extraType === 'noball') {
            this.bannerText = 'NO-BALL! FREE HIT NEXT!';
            this.bannerColor = '#F04438';
            this.bannerAlpha = 1;
          } else {
            this.bannerText = this.outcome.runs > 0 ? `${this.outcome.runs} RUN${this.outcome.runs > 1 ? 'S' : ''}` : 'DOT BALL';
            this.bannerColor = '#F5F7FA';
            this.bannerAlpha = 0.85;
          }
        }

        if (this.t >= this.duration) {
          this.phase = 'idle';
          this.t = 0;
          if (this.mode === 'game' && this.game.state === 'feedback') {
            this.game.state = 'ready';
            this.emitHud();
          }
        }
      }

      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 24);
      if (this.bannerAlpha > 0 && this.phase === 'idle' && this.mode === 'live') {
        this.bannerAlpha = Math.max(0, this.bannerAlpha - dt * 1.1);
      }

      for (const b of this.bails) {
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        b.vy -= 12 * dt; b.rot += 14 * dt;
        if (b.y < 0.05) { b.y = 0.05; b.vy *= -0.3; b.vx *= 0.6; }
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.vy -= 10 * dt; p.life -= dt * 0.9;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
    }

    drawStickman(x, y, z, color, pose = 'idle', scaleMult = 1) {
      const ctx = this.ctx;
      const head = this.proj(x, y + 1.85 * scaleMult, z);
      const neck = this.proj(x, y + 1.5 * scaleMult, z);
      const hip = this.proj(x, y + 0.85 * scaleMult, z);
      const swing = pose === 'swing' ? 1 : pose === 'bowl' ? Math.sin(this.t * 14) : Math.sin(performance.now() / 320) * 0.1;
      const strideZ = pose === 'bowl' ? Math.sin(this.t * 16) * 0.45 : 0;

      const lFoot = this.proj(x - 0.24 * scaleMult, y, z + strideZ);
      const rFoot = this.proj(x + 0.24 * scaleMult, y, z - strideZ);
      const lHand = this.proj(x - (0.48 + swing * 0.2) * scaleMult, y + (pose === 'bowl' ? 1.9 + swing * 0.45 : 1.15) * scaleMult, z + (pose === 'swing' ? 0.5 : 0));
      const rHand = this.proj(x + (0.48 + (pose === 'swing' ? -0.9 : swing * 0.15)) * scaleMult, y + (pose === 'swing' ? 1.58 : pose === 'bowl' ? 1.3 - swing * 0.35 : 1.15) * scaleMult, z + (pose === 'swing' ? 0.65 : 0));

      const sh = this.proj(x, y, z);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(sh.sx, sh.sy, Math.max(4, sh.scale * 0.48 * scaleMult), Math.max(2, sh.scale * 0.15 * scaleMult), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, head.scale * 0.11 * scaleMult);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(neck.sx, neck.sy); ctx.lineTo(hip.sx, hip.sy);
      ctx.moveTo(hip.sx, hip.sy); ctx.lineTo(lFoot.sx, lFoot.sy);
      ctx.moveTo(hip.sx, hip.sy); ctx.lineTo(rFoot.sx, rFoot.sy);
      ctx.moveTo(neck.sx, neck.sy); ctx.lineTo(lHand.sx, lHand.sy);
      ctx.moveTo(neck.sx, neck.sy); ctx.lineTo(rHand.sx, rHand.sy);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(head.sx, head.sy, Math.max(3, head.scale * 0.22 * scaleMult), 0, Math.PI * 2);
      ctx.fill();

      if (pose === 'bat' || pose === 'swing') {
        const batTip = this.proj(
          x + (pose === 'swing' ? -1.48 : 0.72) * scaleMult,
          y + (pose === 'swing' ? 1.88 : 0.18) * scaleMult,
          z + (pose === 'swing' ? 0.95 : -0.2)
        );
        ctx.strokeStyle = '#FDE68A';
        ctx.lineWidth = Math.max(2.6, head.scale * 0.15 * scaleMult);
        ctx.beginPath();
        ctx.moveTo(rHand.sx, rHand.sy);
        ctx.lineTo(batTip.sx, batTip.sy);
        ctx.stroke();
      }
    }

    drawStumps(z, shattered = false) {
      const ctx = this.ctx;
      [-0.26, 0, 0.26].forEach((x, idx) => {
        const lean = shattered ? (idx === 1 ? -0.45 : idx === 0 ? -0.25 : 0.35) : 0;
        const base = this.proj(x, 0, z);
        const top = this.proj(x + lean, shattered ? 0.65 : 0.85, z + (shattered ? 0.5 : 0));
        ctx.strokeStyle = '#FFC53D';
        ctx.lineWidth = Math.max(2, base.scale * 0.065);
        ctx.beginPath();
        ctx.moveTo(base.sx, base.sy); ctx.lineTo(top.sx, top.sy);
        ctx.stroke();
      });
      if (!shattered) {
        const l = this.proj(-0.28, 0.86, z);
        const r = this.proj(0.28, 0.86, z);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.5, l.scale * 0.045);
        ctx.beginPath(); ctx.moveTo(l.sx, l.sy); ctx.lineTo(r.sx, r.sy); ctx.stroke();
      }
    }

    drawTimingMeter() {
      if (this.mode !== 'game' || this.game.state !== 'bowling') return;
      const ctx = this.ctx;
      const mw = Math.min(260, this.w - 40);
      const mh = 12;
      const mx = (this.w - mw) * 0.5;
      const my = this.h - 28;

      ctx.fillStyle = 'rgba(7,26,47,0.85)';
      ctx.fillRect(mx - 4, my - 18, mw + 8, 36);
      ctx.fillStyle = '#F5F7FA';
      ctx.font = 'bold 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('HIT SPACE / SHOT BUTTON IN GREEN ZONE', this.w * 0.5, my - 5);

      // Bar background
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(mx, my, mw, mh);
      // Good zone (gold)
      ctx.fillStyle = '#FFC53D';
      ctx.fillRect(mx + mw * 0.58, my, mw * 0.28, mh);
      // Sweet spot (green)
      ctx.fillStyle = '#12B76A';
      ctx.fillRect(mx + mw * 0.67, my, mw * 0.1, mh);
      // Moving marker
      const norm = Math.max(0, Math.min(1, (this.t - 0.5) / 1.05));
      const px = mx + norm * mw;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(px - 2.5, my - 3, 5, mh + 6);
      ctx.textAlign = 'left';
    }

    draw() {
      const ctx = this.ctx;
      const w = this.w;
      const h = this.h;
      ctx.save();
      if (this.shake > 0) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);

      // Sky
      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.45);
      sky.addColorStop(0, '#040E1C'); sky.addColorStop(1, '#0C2D48');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);

      // Floodlights
      for (const fx of [w * 0.14, w * 0.86]) {
        const beam = ctx.createRadialGradient(fx, h * 0.14, 4, fx, h * 0.14, w * 0.34);
        beam.addColorStop(0, 'rgba(255,245,205,0.58)');
        beam.addColorStop(1, 'rgba(255,245,205,0)');
        ctx.fillStyle = beam;
        ctx.beginPath(); ctx.arc(fx, h * 0.14, w * 0.34, 0, Math.PI * 2); ctx.fill();
      }

      // Stands
      ctx.fillStyle = '#0B1D33';
      ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.42, w * 0.62, h * 0.16, 0, Math.PI, Math.PI * 2); ctx.fill();

      // Turf
      const turf = ctx.createLinearGradient(0, h * 0.4, 0, h);
      turf.addColorStop(0, '#0A4B33'); turf.addColorStop(1, '#0D6A46');
      ctx.fillStyle = turf; ctx.fillRect(0, h * 0.42, w, h * 0.58);

      // Boundary rope
      const ropeL = this.proj(-29, 0, 38);
      const ropeR = this.proj(29, 0, 38);
      ctx.strokeStyle = 'rgba(245,247,250,0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.62, Math.abs(ropeR.sx - ropeL.sx) * 0.58, h * 0.28, 0, 0, Math.PI * 2); ctx.stroke();

      // Pitch
      const pBL = this.proj(-1.8, 0, 1.5), pBR = this.proj(1.8, 0, 1.5), pTR = this.proj(1.8, 0, 23.5), pTL = this.proj(-1.8, 0, 23.5);
      ctx.fillStyle = '#C8A97E';
      ctx.beginPath(); ctx.moveTo(pBL.sx, pBL.sy); ctx.lineTo(pBR.sx, pBR.sy); ctx.lineTo(pTR.sx, pTR.sy); ctx.lineTo(pTL.sx, pTL.sy); ctx.closePath(); ctx.fill();

      // Creases
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
      const c1L = this.proj(-1.6, 0, 20.8), c1R = this.proj(1.6, 0, 20.8);
      const c2L = this.proj(-1.6, 0, 2.8), c2R = this.proj(1.6, 0, 2.8);
      ctx.beginPath(); ctx.moveTo(c1L.sx, c1L.sy); ctx.lineTo(c1R.sx, c1R.sy); ctx.moveTo(c2L.sx, c2L.sy); ctx.lineTo(c2R.sx, c2R.sy); ctx.stroke();

      // Pitch bounce target ring in Playable Game mode
      if (this.mode === 'game' && this.game.state === 'bowling') {
        const tgt = this.proj(this.game.targetX, 0.02, 16.5);
        ctx.strokeStyle = '#FFC53D';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(tgt.sx, tgt.sy, Math.max(8, tgt.scale * 0.65), Math.max(4, tgt.scale * 0.25), 0, 0, Math.PI * 2); ctx.stroke();
      }

      // Fielders
      for (const f of this.fielders) this.drawStickman(f.x, 0, f.z, this.outcome.teamBColor, 'idle', 0.9);

      // Far stumps
      this.drawStumps(22.2, this.outcome.isWicket && this.t >= 1.25);

      // Batter stickman
      const isSwinging = this.phase === 'active' && (this.mode === 'game' ? this.game.swung && this.t <= 1.7 : this.t >= 1.15 && this.t <= 1.65);
      const bxDraw = this.mode === 'game' ? this.game.batterX : -0.5;
      this.drawStickman(bxDraw, 0, 20.7, this.outcome.teamAColor, isSwinging ? 'swing' : 'bat', 1.1);

      // Ball trajectory
      if (this.phase === 'active' && this.t >= 0.55) {
        let bx = 0.25, by = 1.9, bz = 2.0;
        if (this.t < 1.25) {
          const p = (this.t - 0.55) / 0.7;
          bz = 2.0 + p * 19.6;
          const drift = this.mode === 'game' && this.difficulty === 'swing' ? Math.sin(p * Math.PI) * 0.9 : 0;
          bx = (this.outcome.extraType === 'wide' ? 0.35 + p * 1.9 : 0.35 - p * 0.35) + drift;
          by = p < 0.72 ? 1.9 * (1 - Math.pow(p / 0.72, 2)) : 0.08 + Math.sin(((p - 0.72) / 0.28) * Math.PI * 0.65) * 0.85;
        } else {
          const hp = Math.min(1, (this.t - 1.25) / 1.2);
          if (this.outcome.batterRuns === 6) { bx = hp * 16; bz = 21 + hp * 48; by = 0.9 + Math.sin(hp * Math.PI) * 14.5; }
          else if (this.outcome.batterRuns === 4) { bx = -hp * 22; bz = 21 + hp * 36; by = 0.15 + Math.abs(Math.sin(hp * 12)) * 0.35; }
          else if (this.outcome.isWicket) { bx = hp * 0.8; bz = 22 + hp * 5; by = 0.8 + Math.sin(hp * Math.PI) * 1.6; }
          else { bx = hp * 6; bz = 21 + hp * 12; by = 0.2 + Math.sin(hp * Math.PI) * 1.1; }
        }
        const bp = this.proj(bx, by, bz);
        ctx.fillStyle = '#F04438';
        ctx.beginPath(); ctx.arc(bp.sx, bp.sy, Math.max(3, bp.scale * 0.16), 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5; ctx.stroke();
      }

      // Flying bails
      for (const b of this.bails) {
        const p = this.proj(b.x, b.y, b.z);
        ctx.save(); ctx.translate(p.sx, p.sy); ctx.rotate(b.rot);
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-6, -1.5, 12, 3);
        ctx.restore();
      }

      // Fireworks particles
      for (const pt of this.particles) {
        const p = this.proj(pt.x, pt.y, pt.z);
        ctx.globalAlpha = Math.max(0, pt.life);
        ctx.fillStyle = pt.color;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, Math.max(2, p.scale * 0.12), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Bowler end
      this.drawStumps(2.4, false);
      const bowlerZ = this.phase === 'active' && this.t < 0.65 ? -3.0 + (this.t / 0.65) * 4.8 : 1.5;
      this.drawStickman(-0.35, 0, bowlerZ, this.outcome.teamBColor, this.phase === 'active' && this.t < 0.7 ? 'bowl' : 'idle', 1.0);

      // HUD
      ctx.fillStyle = 'rgba(7,26,47,0.82)';
      ctx.fillRect(10, 10, 226, 44);
      ctx.strokeStyle = 'rgba(255,197,61,0.55)';
      ctx.strokeRect(10, 10, 226, 44);
      ctx.fillStyle = '#FFC53D';
      ctx.font = 'bold 12px Inter, sans-serif';
      ctx.fillText(this.mode === 'game' ? `GAME · ${this.game.runs}/${this.game.wickets} (${this.game.balls}/${this.game.maxBalls}b) · ${this.outcome.speedKph} km/h` : `LIVE · ${this.outcome.speedKph} km/h ${this.outcome.deliveryType}`, 18, 28);
      ctx.fillStyle = '#F5F7FA';
      ctx.font = '11px Inter, sans-serif';
      ctx.fillText(this.mode === 'game' ? `Best: ${this.game.best} · Streak: ${this.game.streak} · ${this.outcome.deliveryType}` : `${this.outcome.bowler} → ${this.outcome.batter}`, 18, 45);

      if (this.bannerAlpha > 0.05) {
        ctx.globalAlpha = this.bannerAlpha;
        ctx.fillStyle = 'rgba(7,26,47,0.9)';
        ctx.fillRect(w * 0.5 - 165, h * 0.16, 330, 40);
        ctx.strokeStyle = this.bannerColor;
        ctx.strokeRect(w * 0.5 - 165, h * 0.16, 330, 40);
        ctx.fillStyle = this.bannerColor;
        ctx.font = '900 18px Barlow Condensed, Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(this.bannerText, w * 0.5, h * 0.16 + 26);
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
      }

      this.drawTimingMeter();
      ctx.restore();
    }
  }

  window.Stickman3DArena = Stickman3DArena;
})();
