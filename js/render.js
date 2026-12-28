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
  }

  Renderer.prototype.resize = function (W, H, dpr) {
    this.W = W; this.H = H; this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    const mobile = W < 860;
    this.mobile = mobile;
    const topInset = mobile ? 108 : 86;
    const bottomInset = mobile ? 52 : 58;
    const sideInset = mobile ? 8 : 250;
    const availW = W - sideInset * 2;
    const availH = H - topInset - bottomInset;
    const matPx = Math.max(140, Math.min(availW, availH));
    this.cx = W / 2;
    this.cy = topInset + availH / 2;
    this.scale = matPx / 1000;      // 매트(월드 1000 정사각형) 기준
    this.matPx = matPx;
    this.boardPx = 936 * this.scale;
    this.table = T.makeTable(W, H, dpr);
  };

  Renderer.prototype.worldToScreen = function (wx, wy) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return { x: this.cx + (wx * c - wy * s) * this.scale, y: this.cy + (wx * s + wy * c) * this.scale };
  };

  Renderer.prototype.screenToWorld = function (sx, sy) {
    const dx = (sx - this.cx) / this.scale, dy = (sy - this.cy) / this.scale;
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

  /** 조준 방향을 따라 첫 충돌(돌/기둥/가장자리) 또는 정지 지점까지의 거리 계산 */
  Renderer.prototype.predictPath = function (g, s, angle, power) {
    const v0 = C.V_MIN + Math.max(0, Math.min(1, power)) * (C.V_MAX - C.V_MIN);
    const maxDist = (v0 * v0) / (2 * C.FRICTION);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let dHit = maxDist, hitType = null, hitObj = null;
    const step = 3;
    for (let t = 0; t <= maxDist; t += step) {
      const x = s.x + dx * t, y = s.y + dy * t;
      if (Math.abs(x) >= C.HALF || Math.abs(y) >= C.HALF) {
        // 가장자리 교차점까지의 거리
        let te = t;
        if (Math.abs(x) >= C.HALF) te = (C.HALF * (dx > 0 ? 1 : -1) - s.x) / dx;
        else te = (C.HALF * (dy > 0 ? 1 : -1) - s.y) / dy;
        dHit = Math.min(t, Math.max(0, te)); hitType = 'edge'; break;
      }
      let hit = false;
      for (let i = 0; i < g.stones.length; i++) {
        const o = g.stones[i];
        if (o === s || !o.onBoard) continue;
        const rr = o.r + s.r;
        const ax = x - o.x, ay = y - o.y;
        if (ax * ax + ay * ay <= rr * rr) { hit = true; break; }
      }
      if (hit) { dHit = t; hitType = 'stone'; break; }
      if (g.posts && g.posts.length) {
        for (let i = 0; i < g.posts.length; i++) {
          const p = g.posts[i];
          const rr = p.r + s.r;
          const ax = x - p.x, ay = y - p.y;
          if (ax * ax + ay * ay <= rr * rr) { hit = true; break; }
        }
      }
      if (hit) { dHit = t; hitType = 'post'; break; }
    }
    return { d: dHit, hitType: hitType, maxDist: maxDist, dx: dx, dy: dy, v0: v0 };
  };

  Renderer.prototype.drawAim = function (g, aim, now) {
    const ctx = this.ctx;
    const s = g.stones.find(function (x) { return x.id === aim.stoneId && x.onBoard; });
    if (!s) return;
    const u = 1 / this.scale; // 1 CSS px 에 해당하는 월드 단위
    const power = Math.max(0, Math.min(1, aim.power || 0));
    const cancel = !!aim.cancel;
    const dragging = !!aim.dragging;

    // ── 가이드선 ──
    if (power > 0.02 && !cancel) {
      const path = this.predictPath(g, s, aim.angle, power);
      const start = s.r + 3 * u;
      const end = Math.max(start, path.d);
      const ex = s.x + path.dx * end, ey = s.y + path.dy * end;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([9 * u, 8 * u]);
      ctx.lineDashOffset = -this.dashPhase * u;
      ctx.strokeStyle = dragging ? 'rgba(255,245,216,0.86)' : 'rgba(255,245,216,0.55)';
      ctx.lineWidth = 3.2 * u;
      ctx.shadowColor = 'rgba(255,206,120,0.8)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(s.x + path.dx * start, s.y + path.dy * start);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;

      const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
      if (path.hitType === 'stone' || path.hitType === 'post') {
        // 첫 충돌 지점 링
        ctx.beginPath();
        ctx.arc(ex, ey, (7 + pulse * 2.5) * u, 0, TAU);
        ctx.strokeStyle = 'rgba(255,228,152,0.95)';
        ctx.lineWidth = 2.6 * u;
        ctx.shadowColor = 'rgba(255,210,120,0.9)'; ctx.shadowBlur = 8;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(ex, ey, 2.2 * u, 0, TAU);
        ctx.fillStyle = 'rgba(255,246,220,0.95)'; ctx.fill();
      } else if (path.hitType === 'edge') {
        // 판 가장자리 도달 표시
        ctx.beginPath();
        ctx.arc(ex, ey, 4.5 * u, 0, TAU);
        ctx.strokeStyle = 'rgba(255,220,170,0.8)'; ctx.lineWidth = 2.2 * u; ctx.stroke();
      } else {
        // 정지 예상 지점
        ctx.beginPath();
        ctx.arc(ex, ey, (3.2 + pulse * 1.4) * u, 0, TAU);
        ctx.fillStyle = 'rgba(255,244,214,0.6)'; ctx.fill();
      }
      ctx.restore();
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
      ctx.strokeStyle = 'rgba(' + rgb + ',0.96)';
      ctx.lineWidth = ringW; ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(' + rgb + ',0.95)'; ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (power >= 0.995) {
        const p2 = 0.5 + 0.5 * Math.sin(now * 0.014);
        ctx.beginPath(); ctx.arc(s.x, s.y, ringR + (5 + p2 * 3) * u, 0, TAU);
        ctx.strokeStyle = 'rgba(255,120,80,' + (0.35 + 0.45 * p2).toFixed(3) + ')';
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
      ctx.strokeStyle = 'rgba(22,13,7,0.55)'; ctx.lineWidth = 8.5 * u; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(px, py);
      ctx.strokeStyle = cancel ? 'rgba(196,188,174,0.75)' : 'rgba(248,232,196,0.94)';
      ctx.lineWidth = 3.2 * u; ctx.stroke();
      // 손잡이
      ctx.beginPath(); ctx.arc(px, py, 11.5 * u, 0, TAU);
      ctx.fillStyle = cancel ? 'rgba(126,118,108,0.92)' : 'rgba(251,243,226,0.97)';
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 8 * u; ctx.shadowOffsetY = 2 * u;
      ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = 'rgba(46,30,16,0.62)'; ctx.lineWidth = 2.2 * u; ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 4.2 * u, 0, TAU);
      ctx.fillStyle = 'rgba(64,42,22,0.8)'; ctx.fill();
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
