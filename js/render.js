/* ⚫⚪ 알까기 — 캔버스 렌더러
 *  화면 공간: 원목 테이블 → 다다미 매트 → 바둑판 두께/그림자 → 바둑판 윗면(회전)
 *  월드 공간(회전·스케일 변환): 기둥 → 턴 펄스 링 → 돌 그림자 → 돌 → 충돌 스파크/링 → 조준 오버레이 → 낙하 돌
 */
(function (root) {
  'use strict';

  const P = root.AlkkagiPhysics;
  const C = P.CONST;
  const T = root.AlkkagiTextures;
  const TAU = Math.PI * 2;

  // 조준 방향 표시: 충돌 지점을 숨기는 아주 짧고 옅은 방향 표시 전용 상수
  const AIM_GUIDE = { MIN_LEN: 72, MAX_LEN: 90, ALPHA: 0.28 };

  // 구석 돌을 바깥으로 끝까지 당기는 데 필요한 화면 반폭 비율(월드/매트 1000 기준).
  //  판 위 돌 중심은 |x|,|y| < HALF(468), 최대 파워 드래그 거리는 MAX_DRAG(168) 월드 단위다.
  //  따라서 돌이 판 가장자리 구석에 있어도 화면 안에서 (HALF + MAX_DRAG) = 636 월드 거리를
  //  확보해야 최대 파워까지 당길 수 있다 → 매트 크기 상한 = (화면 반폭 여유) / DRAG_REACH.
  const DRAG_REACH = (C.HALF + C.MAX_DRAG) / 1000;

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.W = 0; this.H = 0;
    this.assets = null;
    this.table = null;
    this.cx = 0; this.cy = 0;
    this.scale = 1;
    this.boardPx = 0;
    this.matPx = 0;
    this.mobile = false;
    this.rot = 0;
    this.rotTarget = 0;
    this.shake = 0;
    this.shakeX = 0; this.shakeY = 0;
    this.sparks = [];
    this.rings = [];
    this.dashPhase = 0;
    this.aimGuideDebug = { active: false, length: 0, alpha: 0, impactRing: false, dashed: false, dragging: false };
  }

  Renderer.prototype.resize = function (W, H, dpr, insets) {
    this.W = W; this.H = H; this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    // CSS 크기는 실제 보이는 영역(window.innerWidth/innerHeight)의 px로 직접 맞춘다.
    //  (100vw/100vh 는 모바일 주소창·툴바 상태에 따라 실제 보이는 영역과 달라질 수 있어
    //   손가락 좌표와 그려지는 판이 어긋난다)
    this.canvas.style.width = W + 'px';
    this.canvas.style.height = H + 'px';
    const mobile = W < 860;
    this.mobile = mobile;
    const topInset = insets && insets.top != null ? insets.top : (mobile ? 108 : 110);
    const bottomInset = insets && insets.bottom != null ? insets.bottom : (mobile ? 52 : 110);
    const sideInset = insets && insets.side != null ? insets.side : (mobile ? 36 : 250);
    this.insets = { top: topInset, bottom: bottomInset, side: sideInset };
    const availW = W - sideInset * 2;
    const availH = H - topInset - bottomInset;
    // 화면 가장자리에 남길 최소 여유(px). 이 안쪽에서 구석 돌도 최대 파워까지 당길 수 있어야 한다.
    const edgePad = mobile ? 6 : 10;
    const clearX = W / 2 - edgePad;
    const clearY = Math.min(topInset, bottomInset) + availH / 2 - edgePad;
    const dragCap = Math.min(clearX, clearY) / DRAG_REACH;
    const matPx = Math.max(140, Math.min(availW, availH, dragCap));
    this.cx = W / 2;
    this.cy = topInset + availH / 2;
    this.scale = matPx / 1000;      // 매트(월드 1000 정사각형) 기준
    this.matPx = matPx;
    this.boardPx = 936 * this.scale;
    this.table = T.makeTable(W, H, dpr);
  };

  /** 캔버스가 화면에 놓인 위치·크기(핀치줌·주소창 높이 변화까지 반영) */
  Renderer.prototype.canvasRect = function () {
    const r = this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null;
    if (r && r.width > 0 && r.height > 0) return r;
    return { left: 0, top: 0, width: this.W || 1, height: this.H || 1 };
  };

  Renderer.prototype.clientToCanvas = function (clientX, clientY) {
    const r = this.canvasRect();
    return { x: (clientX - r.left) * (this.W / r.width), y: (clientY - r.top) * (this.H / r.height) };
  };

  Renderer.prototype.canvasToClient = function (x, y) {
    const r = this.canvasRect();
    return { x: r.left + x * (r.width / this.W), y: r.top + y * (r.height / this.H) };
  };

  /** 월드 → 화면(클라이언트) 좌표. 현재 회전각(this.rot)을 반영한다. */
  Renderer.prototype.worldToScreen = function (wx, wy) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return this.canvasToClient(this.cx + (wx * c - wy * s) * this.scale, this.cy + (wx * s + wy * c) * this.scale);
  };

  /** 화면(클라이언트) 좌표 → 월드 좌표. 캔버스의 실제 화면 배치를 곱해 변환한다. */
  Renderer.prototype.screenToWorld = function (sx, sy) {
    const p = this.clientToCanvas(sx, sy);
    const dx = (p.x - this.cx) / this.scale, dy = (p.y - this.cy) / this.scale;
    const c = Math.cos(-this.rot), s = Math.sin(-this.rot);
    return { x: dx * c - dy * s, y: dx * s + dy * c };
  };

  Renderer.prototype.isRotSettled = function () {
    let d = this.rotTarget - this.rot;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    return Math.abs(d) < 0.01;
  };

  Renderer.prototype.addHit = function (x, y, nx, ny, speed, kind) {
    if (!(speed > 180)) return;
    const strength = Math.min(1, speed / 1300);
    const n = kind === 'post' ? 5 : Math.round(3 + strength * 8);
    const baseAng = Math.atan2(ny || 0, nx || 1);
    for (let i = 0; i < n; i++) {
      const a = baseAng + (Math.random() - 0.5) * 2.4;
      const sp = 90 + Math.random() * (160 + strength * 420);
      this.sparks.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.12 + Math.random() * 0.22, max: 0.34,
        size: 1.1 + Math.random() * 2.0 * (0.4 + strength),
        rgb: kind === 'post' ? '255,232,170' : (Math.random() < 0.4 ? '255,250,235' : '255,214,128'),
      });
    }
    if (this.sparks.length > 260) this.sparks.splice(0, this.sparks.length - 260);
    this.rings.push({
      x: x, y: y, r0: 4, r1: 13 + strength * 22,
      life: 0.22 + strength * 0.08, max: 0.30,
      alpha: 0.55 + strength * 0.35, rgb: '255,226,160', width: 2.2,
    });
    if (speed > 360 && kind !== 'post') {
      const amp = Math.min(5.2, (speed - 360) / 1200 * 4.6);
      if (amp > this.shake) this.shake = amp;
    }
  };

  Renderer.prototype.addFall = function (x, y) {
    this.rings.push({
      x: x, y: y, r0: 8, r1: 30, life: 0.32, max: 0.32,
      alpha: 0.34, rgb: '255,236,200', width: 2.0,
    });
  };

  Renderer.prototype.update = function (dt, rotTarget) {
    if (rotTarget == null) rotTarget = 0;
    this.rotTarget = rotTarget;
    let d = this.rotTarget - this.rot;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    this.rot += d * Math.min(1, dt * 12);
    if (Math.abs(d) < 0.004) this.rot = this.rotTarget;

    this.shake *= Math.exp(-dt * 13);
    if (this.shake < 0.05) this.shake = 0;
    this.shakeX = (Math.random() * 2 - 1) * this.shake;
    this.shakeY = (Math.random() * 2 - 1) * this.shake;

    this.dashPhase = (this.dashPhase + dt * 46) % 1000;

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) { this.sparks.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.vx *= Math.exp(-dt * 5.5); s.vy *= Math.exp(-dt * 5.5);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
  };

  Renderer.prototype.drawAim = function (g, aim, now) {
    const ctx = this.ctx;
    const s = g.stones.find(function (x) { return x.id === aim.stoneId && x.onBoard; });
    if (!s) return;
    const u = 1 / this.scale; // 1 CSS px 에 해당하는 월드 단위
    const power = Math.max(0, Math.min(1, aim.power || 0));
    const cancel = !!aim.cancel;
    const dragging = !!aim.dragging;

    // ── 아주 짧고 옅은 방향 표시 ──
    //  긴 가이드선·첫 충돌 지점·충돌 링은 그리지 않는다. 돌 앞쪽에 짧은 점선만 옅게 그려
    //  끝으로 갈수록 투명하게 사라진다(최대 90 월드 단위, 시작 투명도 0.28).
    if (power > 0.02 && !cancel) {
      const dx = Math.cos(aim.angle), dy = Math.sin(aim.angle);
      const len = AIM_GUIDE.MIN_LEN + (AIM_GUIDE.MAX_LEN - AIM_GUIDE.MIN_LEN) * power;
      const start = s.r + 5;
      const x0 = s.x + dx * start, y0 = s.y + dy * start;
      const x1 = s.x + dx * (start + len), y1 = s.y + dy * (start + len);
      const a0 = AIM_GUIDE.ALPHA * (dragging ? 1 : 0.8);
      const grad = ctx.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, 'rgba(255,246,220,' + a0.toFixed(3) + ')');
      grad.addColorStop(0.45, 'rgba(255,242,206,' + (a0 * 0.58).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(255,240,200,0)');

      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([5 * u, 5.5 * u]);
      ctx.lineDashOffset = -this.dashPhase * u * 0.35;
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.2 * u;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.restore();
      this.aimGuideDebug = { active: true, length: len, alpha: a0, impactRing: false, dashed: true, dragging: dragging };
    } else {
      this.aimGuideDebug = { active: false, length: 0, alpha: 0, impactRing: false, dashed: false, dragging: dragging };
    }

    // ── 파워 링 ──
    const ringR = s.r + Math.max(4.5, 4.2 * u);
    const ringW = Math.max(4.4, Math.min(8, 5.4 * u));
    let rgb = '143,199,162'; // 약 — 옥빛
    if (cancel) rgb = '150,148,142';
    else if (power >= 0.72) rgb = '228,88,58';       // 강 — 주홍
    else if (power >= 0.35) rgb = '233,182,84';      // 중 — 금빛

    ctx.save();
    ctx.beginPath(); ctx.arc(s.x, s.y, ringR, 0, TAU);
    ctx.strokeStyle = 'rgba(24,14,7,0.5)'; ctx.lineWidth = ringW; ctx.stroke();

    if (power > 0.004 && !cancel) {
      const a0 = -Math.PI / 2;
      const a1 = a0 + TAU * Math.max(0.04, power);
      ctx.beginPath(); ctx.arc(s.x, s.y, ringR, a0, a1);
      ctx.strokeStyle = 'rgba(' + rgb + ',0.92)';
      ctx.lineWidth = ringW; ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(' + rgb + ',0.85)'; ctx.shadowBlur = 9;
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (power >= 0.995) {
        const p2 = 0.5 + 0.5 * Math.sin(now * 0.014);
        ctx.beginPath(); ctx.arc(s.x, s.y, ringR + (5 + p2 * 3) * u, 0, TAU);
        ctx.strokeStyle = 'rgba(255,120,80,' + (0.30 + 0.40 * p2).toFixed(3) + ')';
        ctx.lineWidth = 2 * u; ctx.stroke();
      }
    }
    ctx.restore();

    // ── 당김 줄 + 손잡이 ──
    if (dragging && aim.pointer) {
      const px = aim.pointer.x, py = aim.pointer.y;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(px, py);
      ctx.strokeStyle = 'rgba(22,13,7,0.48)'; ctx.lineWidth = 7.6 * u; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(px, py);
      ctx.strokeStyle = cancel ? 'rgba(196,188,174,0.7)' : 'rgba(248,232,196,0.86)';
      ctx.lineWidth = 2.8 * u; ctx.stroke();
      // 손잡이
      ctx.beginPath(); ctx.arc(px, py, 10.5 * u, 0, TAU);
      ctx.fillStyle = cancel ? 'rgba(126,118,108,0.9)' : 'rgba(251,243,226,0.93)';
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 7 * u; ctx.shadowOffsetY = 2 * u;
      ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = 'rgba(46,30,16,0.58)'; ctx.lineWidth = 2 * u; ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 3.8 * u, 0, TAU);
      ctx.fillStyle = 'rgba(64,42,22,0.76)'; ctx.fill();
      ctx.restore();
    }
  };

  /** 직접 배치 화면: 교차점에 놓일 돌 미리보기(고스트) */
  Renderer.prototype.drawPlaceGhost = function (ghost, A) {
    if (!ghost || !ghost.items || !ghost.items.length) return;
    const ctx = this.ctx;
    for (let k = 0; k < ghost.items.length; k++) {
      const it = ghost.items[k];
      const wx = (it.i - 9) * 48, wy = (it.j - 9) * 48;
      const sp = it.side === 'black' ? A.stoneBlack : A.stoneWhite;
      const rr = 22 * 1.07;
      ctx.save();
      ctx.globalAlpha = it.primary ? 0.40 : 0.26;
      ctx.drawImage(sp, wx - rr, wy - rr, rr * 2, rr * 2);
      ctx.globalAlpha = 1;
      if (it.primary) {
        ctx.beginPath(); ctx.arc(wx, wy, 22 + 3.5, 0, TAU);
        ctx.strokeStyle = it.side === 'black' ? 'rgba(246,198,104,0.62)' : 'rgba(126,216,190,0.62)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  Renderer.prototype.draw = function (game, opts) {
    opts = opts || {};
    const ctx = this.ctx, W = this.W, H = this.H, dpr = this.dpr;
    if (!this.assets) this.assets = T.assets();
    const A = this.assets;
    const now = opts.now || 0;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (this.table) ctx.drawImage(this.table, 0, 0, W, H);

    const cx = this.cx + this.shakeX;
    const cy = this.cy + this.shakeY;
    const mh = this.matPx / 2;

    // ── 다다미 매트 ──
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.66)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 16;
    roundRectPath(ctx, cx - mh, cy - mh, mh * 2, mh * 2, Math.max(6, mh * 0.04));
    ctx.fillStyle = '#2b231c'; ctx.fill();
    ctx.restore();
    ctx.drawImage(A.mat, cx - mh, cy - mh, mh * 2, mh * 2);

    // ── 바둑판 그림자 + 두께(앞면) ──
    const bh = this.boardPx / 2;
    const th = Math.max(8, this.boardPx * 0.022);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#4a2c13';
    ctx.fillRect(cx - bh + 3, cy - bh + th * 0.5, bh * 2 - 6, bh * 2);
    ctx.restore();
    const grad = ctx.createLinearGradient(0, cy + bh - 2, 0, cy + bh + th);
    grad.addColorStop(0, '#8f5e2c'); grad.addColorStop(0.28, '#6c421c'); grad.addColorStop(0.72, '#462910'); grad.addColorStop(1, '#2a1709');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - bh + 2, cy + bh - 2, bh * 2 - 4, th + 2);
    ctx.fillStyle = 'rgba(255,224,176,0.20)';
    ctx.fillRect(cx - bh + 4, cy + bh - 1, bh * 2 - 8, Math.max(1, th * 0.12));
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(cx - bh + 2, cy + bh + th - 1, bh * 2 - 4, 1.5);

    // ── 바둑판 윗면 ──
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(this.rot);
    ctx.drawImage(A.board, -bh, -bh, bh * 2, bh * 2);
    ctx.restore();

    if (!game) return;

    const g = game;
    const turn = g.turn;
    const aimingPhase = g.phase === 'aim';

    // ── 월드 변환 ──
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(this.rot); ctx.scale(this.scale, this.scale);

    // 기둥 그림자
    if (g.posts && g.posts.length) {
      for (let i = 0; i < g.posts.length; i++) {
        const p = g.posts[i];
        const sz = p.r * 2.9;
        ctx.drawImage(A.shadow, p.x - sz / 2 + 5, p.y - sz / 2 + 8, sz, sz);
      }
      for (let i = 0; i < g.posts.length; i++) {
        const p = g.posts[i];
        const sz = p.r * 2.05;
        ctx.drawImage(A.post, p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }

    // 턴 중인 돌 발밑 펄스 링
    if (aimingPhase && opts.showTurnRing !== false) {
      for (let i = 0; i < g.stones.length; i++) {
        const s = g.stones[i];
        if (!s.onBoard || s.side !== turn) continue;
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.0034 + i * 0.85);
        ctx.save();
        ctx.beginPath(); ctx.arc(s.rx, s.ry, s.r + 4.5 + pulse * 2.4, 0, TAU);
        ctx.strokeStyle = turn === 'black'
          ? 'rgba(246,198,104,' + (0.30 + 0.34 * pulse).toFixed(3) + ')'
          : 'rgba(126,216,190,' + (0.32 + 0.38 * pulse).toFixed(3) + ')';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = turn === 'black' ? 'rgba(246,198,104,0.9)' : 'rgba(126,216,190,0.9)';
        ctx.shadowBlur = 9;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 돌 그림자
    for (let i = 0; i < g.stones.length; i++) {
      const s = g.stones[i];
      if (!s.onBoard) continue;
      const sz = s.r * 2.75;
      ctx.drawImage(A.shadow, s.rx - sz / 2 + 5.5, s.ry - sz / 2 + 8, sz, sz);
    }
    // 돌
    const grabbedId = opts.aim && opts.aim.dragging ? opts.aim.stoneId : -1;
    for (let i = 0; i < g.stones.length; i++) {
      const s = g.stones[i];
      if (!s.onBoard) continue;
      const sp = s.side === 'black' ? A.stoneBlack : A.stoneWhite;
      const rr = s.r * 1.07 * (s.id === grabbedId ? 1.03 : 1);
      ctx.drawImage(sp, s.rx - rr, s.ry - rr, rr * 2, rr * 2);
    }

    // 충돌 링
    for (let i = 0; i < this.rings.length; i++) {
      const rg = this.rings[i];
      const t = 1 - rg.life / rg.max;
      const r = rg.r0 + (rg.r1 - rg.r0) * (1 - Math.pow(1 - t, 2.2));
      ctx.beginPath(); ctx.arc(rg.x, rg.y, r, 0, TAU);
      ctx.strokeStyle = 'rgba(' + rg.rgb + ',' + Math.max(0, (1 - t) * rg.alpha).toFixed(3) + ')';
      ctx.lineWidth = rg.width * (1 - t * 0.6);
      ctx.stroke();
    }
    // 스파크
    if (this.sparks.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 0; i < this.sparks.length; i++) {
        const sp = this.sparks[i];
        const t = Math.max(0, sp.life / sp.max);
        ctx.strokeStyle = 'rgba(' + sp.rgb + ',' + (t * 0.92).toFixed(3) + ')';
        ctx.lineWidth = sp.size * (0.45 + t * 0.55);
        ctx.beginPath();
        ctx.moveTo(sp.x - sp.vx * 0.03, sp.y - sp.vy * 0.03);
        ctx.lineTo(sp.x, sp.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 조준 오버레이 (드래그 중 또는 AI 겨냥 표시)
    if (opts.aim && opts.aim.active) this.drawAim(g, opts.aim, now);
    if (opts.aiAim) {
      this.drawAim(g, {
        active: true, stoneId: opts.aiAim.stoneId, angle: opts.aiAim.angle,
        power: opts.aiAim.power, dragging: false, cancel: false,
      }, now);
    }
    if (opts.placeGhost) this.drawPlaceGhost(opts.placeGhost, A);

    // 장외 낙하 돌 (그림자가 벌어지며 작아진다)
    const sinR = Math.sin(this.rot), cosR = Math.cos(this.rot);
    for (let i = 0; i < g.stones.length; i++) {
      const s = g.stones[i];
      if (!s.falling) continue;
      const t = Math.max(0, Math.min(1, s.fallT / C.FALL_DUR));
      const f = s.fall || { x: s.x, y: s.y, vx: 0, vy: 0 };
      const drop = 340 * t * t;
      const fx = f.x + f.vx * 0.11 * t + drop * sinR;
      const fy = f.y + f.vy * 0.11 * t + drop * cosR;
      const sc = 1 - 0.66 * Math.pow(t, 1.25);
      const alpha = t < 0.5 ? 1 : Math.max(0, 1 - (t - 0.5) / 0.5);

      const dropSh = 150 * t * t + 30 * t;
      const shX = f.x + f.vx * 0.24 * t + dropSh * sinR + 6;
      const shY = f.y + f.vy * 0.24 * t + dropSh * cosR + 9;
      const shR = s.r * (2.6 + 2.6 * t);
      ctx.globalAlpha = Math.max(0, (1 - t * 0.92)) * 0.85;
      ctx.drawImage(A.shadow, shX - shR / 2, shY - shR / 2, shR, shR);

      ctx.globalAlpha = alpha;
      const spr = s.side === 'black' ? A.stoneBlack : A.stoneWhite;
      const rr = s.r * 1.07 * sc;
      ctx.drawImage(spr, fx - rr, fy - rr, rr * 2, rr * 2);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  };

  root.AlkkagiRenderer = Renderer;
})(typeof globalThis !== 'undefined' ? globalThis : this);
