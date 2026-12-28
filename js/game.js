/* ⚫⚪ 알까기 — 대국 상태 머신 (모드/턴 인터페이스 모듈화)
 *
 *  mode:
 *    'local'   한 기기 1:1 (흑 1P ↔ 백 2P 번갈아)
 *    'ai'      혼자 하기 (흑 = 사람, 백 = AI, difficulty: easy|normal|hard)
 *    'online'  온라인 1:1 — netRole 'host'(흑, 권위 물리) / 'guest'(백, 스냅샷 미러)
 *    'attract' 타이틀 배경용 정적 대국
 *
 *  이벤트(emit): shot, hit, fall, toast, shotEnd, turn, gameOver, foul, netShot,
 *                timeoutRequest, remoteShot, reset
 *  온라인 확장을 위해 상태는 snapshot()/applySnapshot() 으로 직렬화 가능하다.
 */
(function (root) {
  'use strict';

  const P = root.AlkkagiPhysics;
  const C = P.CONST;
  const BOARDS = root.AlkkagiBoards.DEFS;

  function other(side) { return side === 'black' ? 'white' : 'black'; }
  function label(side) { return side === 'black' ? '흑' : '백'; }

  /** 직접 배치 돌 목록 정리: {x,y,side} 또는 {i,j,side} → {side,x,y} (유효 범위·중복·최대 12개 검증) */
  function normalizeCustomStones(list) {
    if (!Array.isArray(list)) return null;
    const out = [];
    const seen = {};
    let nb = 0, nw = 0;
    for (let k = 0; k < list.length; k++) {
      const s = list[k];
      if (!s) continue;
      const side = s.side === 'black' ? 'black' : (s.side === 'white' ? 'white' : null);
      if (!side) continue;
      let x, y;
      if (typeof s.x === 'number' && typeof s.y === 'number') { x = s.x; y = s.y; }
      else if (typeof s.i === 'number' && typeof s.j === 'number') { x = (s.i - 9) * 48; y = (s.j - 9) * 48; }
      else continue;
      if (!isFinite(x) || !isFinite(y)) continue;
      if (Math.abs(x) > C.HALF || Math.abs(y) > C.HALF) continue;
      const key = Math.round(x) + ',' + Math.round(y);
      if (seen[key]) continue;
      if (side === 'black') { if (nb >= 12) continue; nb++; } else { if (nw >= 12) continue; nw++; }
      seen[key] = 1;
      out.push({ side: side, x: x, y: y });
    }
    return out;
  }

  function AlkkagiGame(opts) {
    opts = opts || {};
    this.opts = {
      mode: 'local',
      boardId: 'classic',
      difficulty: 'normal',
      timerSec: 0,
      faceToFace: false,
      netRole: null,       // online: 'host' | 'guest'
      customStones: null,  // 직접 배치: [{side, x, y}] 또는 [{side, i, j}]
    };
    for (const k in opts) if (opts[k] !== undefined) this.opts[k] = opts[k];
    this.emit = opts.emit || function () {};
    this.mode = this.opts.mode;
    this.netRole = this.opts.netRole;
    this.aiSide = 'white';
    this.humanSide = 'black';
    this.acc = 0;
    this.snapSeq = 0;
    this.clockQ = 0;
    this.resetRound();
  }

  /** 현재 대국의 판 정의 (직접 배치면 opts.customStones 로 19줄 판 구성) */
  AlkkagiGame.prototype.resolveBoard = function () {
    if (this.opts.boardId === 'custom') {
      const base = BOARDS.custom || BOARDS.classic;
      let list = normalizeCustomStones(this.opts.customStones);
      if (!list || !list.length) list = normalizeCustomStones(BOARDS.classic.stones);
      return { id: 'custom', name: base.name, tag: base.tag, lines: 19, posts: [], stones: list };
    }
    return BOARDS[this.opts.boardId] || BOARDS.classic;
  };

  AlkkagiGame.prototype.resetRound = function () {
    const def = this.resolveBoard();
    P.resetIds();
    this.board = def;
    this.posts = def.posts.map(function (p) { return { x: p.x, y: p.y, r: p.r }; });
    this.stones = def.stones.map(function (s) { return P.createStone(s.side, s.x, s.y); });
    this.turn = 'black';
    this.phase = 'aim';                 // 'aim' | 'sim' | 'over'
    this.shot = null;
    this.timerLeft = this.opts.timerSec > 0 ? this.opts.timerSec : null;
    this.timerRequested = false;
    this.foulStreak = { black: 0, white: 0 };
    this.moveCount = 0;
    this.winner = null;
    this.endReason = '';
    this.lastShot = null;
    this.ai = null;                     // {thinking, t, delay, plan, show, showDur}
    this.pendingShot = false;
    this.acc = 0;
    this.simTime = 0;
    this.settleDelay = 0;
    this.snapSeq = 0;
    this.clockQ = 0;
    this.emit('reset', {});
  };

  /** 판 위에 남은 돌 수 */
  AlkkagiGame.prototype.counts = function () {
    let b = 0, w = 0;
    for (let i = 0; i < this.stones.length; i++) {
      const s = this.stones[i];
      if (!s.onBoard) continue;
      if (s.side === 'black') b++; else w++;
    }
    return { black: b, white: w };
  };

  AlkkagiGame.prototype.isLocalTurn = function () {
    if (this.mode === 'local') return true;
    if (this.mode === 'ai') return this.turn === this.humanSide;
    if (this.mode === 'online') {
      if (this.netRole === 'host') return this.turn === 'black';
      if (this.netRole === 'guest') return this.turn === 'white';
    }
    return false;
  };

  AlkkagiGame.prototype.canAim = function () {
    if (this.phase !== 'aim') return false;
    if (this.mode === 'attract') return false;
    if (!this.isLocalTurn()) return false;
    if (this.mode === 'ai' && this.ai) return false;
    return true;
  };

  AlkkagiGame.prototype.timerRuns = function () {
    if (!(this.opts.timerSec > 0)) return false;
    if (this.mode === 'attract') return false;
    if (this.mode === 'ai' && this.turn === this.aiSide) return false;
    return true;
  };

  /** 로컬/호스트: 발사. 성공 시 true */
  AlkkagiGame.prototype.shoot = function (stoneId, angle, power) {
    if (this.phase !== 'aim') return false;
    let s = null;
    for (let i = 0; i < this.stones.length; i++) {
      const c = this.stones[i];
      if (c.id === stoneId && c.onBoard && c.side === this.turn) { s = c; break; }
    }
    if (!s) return false;
    const p = Math.max(0.03, Math.min(1, power));
    P.launch(s, angle, p);
    this.beginSim(s, angle, p);
    return true;
  };

  /** 게스트: 내 돌을 쏘겠다고 요청 (실제 물리는 호스트가 실행) */
  AlkkagiGame.prototype.guestShoot = function (stoneId, angle, power) {
    if (this.phase !== 'aim' || this.turn !== 'white' || this.netRole !== 'guest') return false;
    let s = null;
    for (let i = 0; i < this.stones.length; i++) {
      const c = this.stones[i];
      if (c.id === stoneId && c.onBoard && c.side === 'white') { s = c; break; }
    }
    if (!s) return false;
    const p = Math.max(0.03, Math.min(1, power));
    const v = C.V_MIN + p * (C.V_MAX - C.V_MIN);
    const vx = Math.cos(angle) * v, vy = Math.sin(angle) * v;
    this.phase = 'sim';
    this.pendingShot = true;
    this.acc = 0; this.settleDelay = 0; this.simTime = 0;
    this.shot = {
      by: 'white', side: 'white', hits: 0, offs: { black: 0, white: 0 },
      stoneId: stoneId, angle: angle, power: p, vx: vx, vy: vy, startCounts: this.counts(),
    };
    this.emit('netShot', { stoneId: stoneId, angle: Math.round(angle * 10000) / 10000, power: Math.round(p * 1000) / 1000 });
    return true;
  };

  /** 호스트: 게스트의 발사 요청 수신 → 물리 실행 */
  AlkkagiGame.prototype.applyRemoteShot = function (stoneId, angle, power) {
    if (this.mode !== 'online' || this.netRole !== 'host') return false;
    if (this.phase !== 'aim' || this.turn !== 'white') return false;
    if (!isFinite(angle) || !isFinite(power)) return false;
    return this.shoot(stoneId, angle, power);
  };

  /** 호스트: 게스트의 시간 초과 파울 요청 */
  AlkkagiGame.prototype.applyRemoteTimeout = function (side) {
    if (this.mode !== 'online' || this.netRole !== 'host') return;
    if (side !== 'white') return;
    if (this.phase !== 'aim' || this.turn !== 'white') return;
    this.applyTimeout('white');
  };

  AlkkagiGame.prototype.beginSim = function (s, angle, power) {
    this.phase = 'sim';
    this.acc = 0;
    this.simTime = 0;
    this.settleDelay = 0;
    this.shot = {
      by: this.turn, side: this.turn, hits: 0, offs: { black: 0, white: 0 },
      stoneId: s.id, angle: angle, power: power, vx: s.vx, vy: s.vy,
      startCounts: this.counts(),
    };
    this.emit('shot', { stoneId: s.id, side: this.turn, vx: s.vx, vy: s.vy, angle: angle, power: power });
  };

  /** 게스트: 호스트가 보낸 발사 소식 반영 */
  AlkkagiGame.prototype.remoteShotStart = function (m) {
    let s = null;
    for (let i = 0; i < this.stones.length; i++) {
      const c = this.stones[i];
      if (c.id === m.stoneId) { s = c; break; }
    }
    if (!s) return;
    s.vx = m.vx; s.vy = m.vy;
    this.turn = m.side;
    this.phase = 'sim';
    this.pendingShot = false;
    this.acc = 0; this.settleDelay = 0; this.simTime = 0;
    this.shot = {
      by: m.side, side: m.side, hits: 0, offs: { black: 0, white: 0 },
      stoneId: m.stoneId, angle: m.angle, power: m.power, vx: m.vx, vy: m.vy,
      startCounts: this.counts(), foul: !!m.foul,
    };
    this.emit('remoteShot', m);
  };

  AlkkagiGame.prototype.handleEvents = function (ev) {
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type === 'hit') {
        if (this.shot) this.shot.hits++;
        this.emit('hit', e);
      } else if (e.type === 'fall') {
        if (this.shot) this.shot.offs[e.side]++;
        this.emit('fall', e);
      }
    }
  };

  AlkkagiGame.prototype.finishShot = function () {
    const sh = this.shot;
    if (!sh) return;
    this.shot = null;
    const c = this.counts();
    const shooter = sh.side;
    const opp = other(shooter);
    const summary = {
      by: sh.by, side: shooter, hits: sh.hits, offs: sh.offs,
      knockedOpp: sh.offs[opp], selfOff: sh.offs[shooter],
      counts: c, foul: !!sh.foul,
    };
    this.lastShot = summary;
    this.moveCount++;
    this.foulStreak[shooter] = 0;
    this.emit('shotEnd', summary);

    // 2개 이상 장외 → 킬 토스트
    if (!sh.foul && summary.knockedOpp >= 2) {
      let title = '더블 킬!';
      if (summary.knockedOpp >= 4 || (c[opp] === 0 && summary.knockedOpp >= 2)) title = '올인 샷!';
      else if (summary.knockedOpp === 3) title = '트리플 킬!';
      this.emit('toast', {
        kind: 'kill', title: title,
        sub: label(opp) + ' 돌 ' + summary.knockedOpp + '개가 한 번에 판을 벗어났습니다',
      });
    }

    // 승패 판정
    if (c.black === 0 && c.white === 0) { this.endGame('draw', 'simultaneous'); return; }
    if (c.white === 0) { this.endGame('black', sh.foul ? 'foul' : 'stones'); return; }
    if (c.black === 0) { this.endGame('white', sh.foul ? 'foul' : 'stones'); return; }

    this.nextTurn();
  };

  AlkkagiGame.prototype.nextTurn = function () {
    this.turn = other(this.turn);
    this.phase = 'aim';
    this.acc = 0;
    this.settleDelay = 0;
    this.simTime = 0;
    this.timerLeft = this.opts.timerSec > 0 ? this.opts.timerSec : null;
    this.timerRequested = false;
    this.emit('turn', { turn: this.turn });
    if (this.mode === 'ai' && this.turn === this.aiSide) {
      this.ai = { thinking: true, t: 0, delay: 0.55 + Math.random() * 0.3, plan: null, show: 0, showDur: 0.55 };
      this.emit('aiThink', { state: 'thinking' });
    }
  };

  AlkkagiGame.prototype.endGame = function (winner, reason) {
    this.phase = 'over';
    this.winner = winner;
    this.endReason = reason || '';
    this.ai = null;
    this.pendingShot = false;
    const info = {
      winner: winner, reason: this.endReason,
      counts: this.counts(), moves: this.moveCount, lastShot: this.lastShot,
    };
    this.emit('aiThink', { state: null });
    this.emit('gameOver', info);
    return info;
  };

  /** 시간 초과 파울. 연속 2회면 내 돌 하나가 판을 벗어난다. */
  AlkkagiGame.prototype.applyTimeout = function (side) {
    if (this.phase !== 'aim' || this.turn !== side) return;
    if (this.mode === 'ai' && side === this.aiSide) return;
    const streak = ++this.foulStreak[side];
    if (streak >= 2) {
      this.foulStreak[side] = 0;
      // 가장자리에 가까운 내 돌 하나를 바깥으로 밀어낸다
      let victim = null, bestGap = Infinity;
      for (let i = 0; i < this.stones.length; i++) {
        const s = this.stones[i];
        if (!s.onBoard || s.side !== side) continue;
        const gap = C.HALF - Math.max(Math.abs(s.x), Math.abs(s.y));
        if (gap < bestGap) { bestGap = gap; victim = s; }
      }
      if (victim) {
        const ex = C.HALF - Math.abs(victim.x), ey = C.HALF - Math.abs(victim.y);
        const ang = ex <= ey ? (victim.x >= 0 ? 0 : Math.PI) : (victim.y >= 0 ? Math.PI / 2 : -Math.PI / 2);
        victim.vx = Math.cos(ang) * 900;
        victim.vy = Math.sin(ang) * 900;
        this.phase = 'sim';
        this.acc = 0; this.settleDelay = 0; this.simTime = 0;
        this.shot = {
          by: side, side: side, foul: true, hits: 0, offs: { black: 0, white: 0 },
          stoneId: victim.id, angle: ang, power: P.powerOfSpeed(900), vx: victim.vx, vy: victim.vy,
          startCounts: this.counts(),
        };
        this.emit('foul', { side: side, streak: 0, removed: true, stoneId: victim.id });
        this.emit('toast', { kind: 'foul', title: '연속 파울', sub: label(side) + ' 돌 하나가 판을 벗어납니다' });
        this.emit('shot', { stoneId: victim.id, side: side, vx: victim.vx, vy: victim.vy, angle: ang, power: this.shot.power, foul: true });
        return;
      }
    }
    this.emit('foul', { side: side, streak: streak, removed: false });
    this.emit('toast', {
      kind: 'foul', title: '시간 초과',
      sub: label(side) + '의 턴이 넘어갑니다  (파울 ' + streak + '/2)',
    });
    this.nextTurn();
  };

  AlkkagiGame.prototype.updateAI = function (dt) {
    const ai = this.ai;
    if (!ai) return;
    ai.t += dt;
    if (ai.thinking) {
      if (ai.t >= ai.delay) {
        let plan = null;
        try { plan = root.AlkkagiAI.chooseShot(this, this.opts.difficulty); } catch (e) { plan = null; }
        if (!plan) {
          const mine = this.stones.filter(function (s) { return s.onBoard && s.side === 'white'; });
          if (!mine.length) { this.ai = null; return; }
          const s = mine[Math.floor(Math.random() * mine.length)];
          plan = { stoneId: s.id, angle: Math.random() * Math.PI * 2, power: 0.45 };
        }
        ai.plan = plan;
        ai.thinking = false;
        ai.show = 0;
        ai.t = 0;
        this.emit('aiThink', { state: 'aiming', plan: plan });
      }
      return;
    }
    ai.show += dt;
    if (ai.show >= ai.showDur) {
      const plan = ai.plan;
      this.ai = null;
      this.emit('aiThink', { state: null });
      let ok = plan && this.shoot(plan.stoneId, plan.angle, plan.power);
      if (!ok) {
        const mine = this.stones.filter(function (s) { return s.onBoard && s.side === 'white'; });
        if (mine.length) {
          const s = mine[Math.floor(Math.random() * mine.length)];
          this.shoot(s.id, Math.atan2(-s.y, -s.x) + (Math.random() - 0.5), 0.5);
        }
      }
    }
  };

  AlkkagiGame.prototype.update = function (dt) {
    const isGuest = this.mode === 'online' && this.netRole === 'guest';
    if (!isGuest) {
      // 로컬/호스트/AI: 화면 좌표(rx, ry)를 물리 좌표와 즉시 동기화
      for (let i = 0; i < this.stones.length; i++) {
        const s = this.stones[i];
        s.rx = s.x; s.ry = s.y;
      }
    }
    if (this.mode === 'attract' || this.phase === 'over') return;
    dt = Math.min(dt, 0.05);

    // ── 온라인 게스트: 물리 없이 보간 + 내 턴 타이머만 ──
    if (isGuest) {
      const k = 1 - Math.exp(-dt * 26);
      for (let i = 0; i < this.stones.length; i++) {
        const s = this.stones[i];
        s.rx += (s.x - s.rx) * k;
        s.ry += (s.y - s.ry) * k;
      }
      if (this.phase === 'aim' && this.turn === 'white' && this.timerLeft != null && !this.timerRequested) {
        this.timerLeft = Math.max(0, this.timerLeft - dt);
        if (this.timerLeft <= 0) {
          this.timerRequested = true;
          this.emit('timeoutRequest', {});
        }
      }
      return;
    }

    // ── AI 턴 ──
    if (this.mode === 'ai' && this.phase === 'aim' && this.turn === this.aiSide) {
      this.updateAI(dt);
      return;
    }

    // ── 조준 중: 타이머 ──
    if (this.phase === 'aim') {
      if (this.timerRuns() && this.timerLeft != null) {
        this.timerLeft -= dt;
        if (this.timerLeft <= 0) {
          this.timerLeft = 0;
          this.applyTimeout(this.turn);
        }
      }
      return;
    }

    // ── 시뮬레이션 ──
    if (this.phase === 'sim') {
      this.simTime += dt;
      this.acc += dt;
      let guard = 0;
      while (this.acc >= C.STEP && guard < 10) {
        const ev = [];
        P.step(this.stones, this.posts, C.STEP, C.SUBSTEPS, ev);
        if (ev.length) this.handleEvents(ev);
        this.acc -= C.STEP;
        guard++;
      }
      if (guard >= 10) this.acc = 0;
      P.advanceFalls(this.stones, dt);

      if (this.simTime > C.MAX_SHOT_TIME) P.freeze(this.stones);

      if (P.allAtRest(this.stones)) {
        this.settleDelay += dt;
        if (this.settleDelay >= 0.10) {
          // 남은 낙하 연출이 있으면 조금 더 기다린다 (allAtRest 가 falling 도 검사)
          this.finishShot();
        }
      } else {
        this.settleDelay = 0;
      }
      if (!isGuest) {
        for (let i = 0; i < this.stones.length; i++) {
          const s = this.stones[i];
          s.rx = s.x; s.ry = s.y;
        }
      }
    }
  };

  /* ───────────── 온라인 동기화용 직렬화 ───────────── */

  AlkkagiGame.prototype.snapshot = function () {
    return {
      q: ++this.snapSeq,
      turn: this.turn,
      phase: this.phase,
      move: this.moveCount,
      timer: this.timerLeft == null ? null : Math.round(this.timerLeft * 10) / 10,
      win: this.winner,
      reason: this.endReason,
      stones: this.stones.map(function (s) {
        return [
          s.id,
          Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10,
          Math.round(s.vx), Math.round(s.vy),
          s.onBoard ? 1 : 0, s.falling ? 1 : 0, s.out ? 1 : 0,
          Math.round(s.fallT * 100) / 100,
          s.side === 'black' ? 0 : 1,
        ];
      }),
    };
  };

  AlkkagiGame.prototype.applySnapshot = function (sn) {
    if (!sn || !sn.stones) return;
    // 전송 채널이 순서를 보장하므로 도착 순서대로 반영한다.
    this.snapSeq = sn.q; this.clockQ = Math.max(this.clockQ, 0);
    if (this.phase !== 'over') this.phase = sn.phase;
    this.turn = sn.turn;
    this.moveCount = sn.move;
    if (sn.timer != null) this.timerLeft = sn.timer;
    // 판 위 돌 수가 달라졌으면(디버그 배치 등) 스냅샷 기준으로 다시 구성
    if (sn.stones.length !== this.stones.length) {
      const copy = [];
      for (let i = 0; i < sn.stones.length; i++) {
        const d = sn.stones[i];
        const st = P.createStone(d[9] === 0 ? 'black' : 'white', d[1], d[2]);
        st.id = d[0]; st.rx = d[1]; st.ry = d[2];
        copy.push(st);
      }
      this.stones = copy;
    }
    for (let i = 0; i < this.stones.length && i < sn.stones.length; i++) {
      const s = this.stones[i], d = sn.stones[i];
      if (!d) continue;
      if (d[0] !== s.id) {
        s.id = d[0];
        s.side = d[9] === 0 ? 'black' : 'white';
      }
      const nx = d[1], ny = d[2];
      if (Math.hypot(nx - s.rx, ny - s.ry) > 130) { s.rx = nx; s.ry = ny; }
      s.x = nx; s.y = ny; s.vx = d[3]; s.vy = d[4];
      s.onBoard = !!d[5]; s.falling = !!d[6]; s.out = !!d[7]; s.fallT = d[8];
    }
    this.pendingShot = false;
  };

  AlkkagiGame.prototype.clock = function () {
    return {
      q: ++this.clockQ,
      turn: this.turn,
      phase: this.phase,
      move: this.moveCount,
      timer: this.timerLeft == null ? null : Math.round(this.timerLeft * 10) / 10,
    };
  };

  AlkkagiGame.prototype.applyClock = function (clk) {
    if (!clk) return;
    this.clockQ = clk.q;
    if (this.phase === 'over') return;
    if (clk.turn !== this.turn) this.timerRequested = false;
    this.turn = clk.turn;
    if (clk.phase === 'aim') this.phase = 'aim';
    this.moveCount = clk.move;
    if (clk.timer != null) this.timerLeft = clk.timer;
  };

  AlkkagiGame.prototype.applyRemoteShotEnd = function (sum) {
    if (!sum) return;
    this.lastShot = sum;
    this.moveCount = sum.move != null ? sum.move : this.moveCount + 1;
    this.emit('shotEnd', Object.assign({ remote: true }, sum));
  };

  AlkkagiGame.prototype.applyRemoteGameOver = function (info) {
    this.phase = 'over';
    this.winner = info.winner;
    this.endReason = info.reason || '';
    if (info.moves != null) this.moveCount = info.moves;
    this.ai = null;
    this.emit('gameOver', Object.assign({}, info, { remote: true }));
  };

  /** 디버그/테스트: 판 위 돌을 임의 배치로 바꾼다 */
  AlkkagiGame.prototype.loadPosition = function (list) {
    P.resetIds();
    this.stones = list.map(function (p) { return P.createStone(p.side, p.x, p.y); });
    this.turn = 'black';
    this.phase = 'aim';
    this.shot = null;
    this.lastShot = null;
    this.winner = null;
    this.endReason = '';
    this.moveCount = 0;
    this.foulStreak = { black: 0, white: 0 };
    this.timerLeft = this.opts.timerSec > 0 ? this.opts.timerSec : null;
    this.timerRequested = false;
    this.ai = null;
    this.pendingShot = false;
    this.acc = 0; this.simTime = 0; this.settleDelay = 0;
    this.snapSeq = 0; this.clockQ = 0;
    this.emit('reset', {});
  };

  AlkkagiGame.other = other;
  AlkkagiGame.label = label;
  AlkkagiGame.normalizeCustomStones = normalizeCustomStones;
  root.AlkkagiGame = AlkkagiGame;
})(typeof globalThis !== 'undefined' ? globalThis : this);
