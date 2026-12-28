/* ⚫⚪ 알까기 — 절차 생성 텍스처 (외부 이미지 0건)
 *  나무 테이블 · 다다미 매트 · 비자나무 바둑판(먹선/화점/베벨) · 흑/백 바둑돌 · 대나무 기둥 · 미니 프리뷰
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const HALF = 468;

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.round(w); c.height = Math.round(h);
    return c;
  }

  function rr(g, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
  }

  /* ───────────────────────── 어두운 원목 테이블 + 조명 비네팅 ───────────────────────── */
  function makeTable(W, H, dpr) {
    const c = makeCanvas(W * dpr, H * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    g.fillStyle = '#1a110b';
    g.fillRect(0, 0, W, H);

    const rand = rng(20261228);
    const plankH = Math.max(96, H / 5);
    for (let y = -24, k = 0; y < H + 40; y += plankH, k++) {
      const shade = rand();
      g.fillStyle = 'rgb(' + Math.round(30 + 13 * shade) + ',' + Math.round(19 + 8 * shade) + ',' + Math.round(12 + 5 * shade) + ')';
      g.fillRect(0, y, W, plankH);
      // 판 이음매
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, y, W, 1.6);
      g.fillStyle = 'rgba(150,100,58,0.10)'; g.fillRect(0, y + 1.6, W, 1);
      // 나뭇결
      for (let i = 0; i < 24; i++) {
        const gy = y + rand() * plankH;
        const amp = 1 + rand() * 3.2, ph = rand() * 10, freq = 0.004 + rand() * 0.012;
        g.beginPath();
        for (let x = 0; x <= W; x += 26) {
          const yy = gy + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 2.7 + ph * 2) * amp * 0.4;
          if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
        }
        g.strokeStyle = rand() > 0.5 ? 'rgba(0,0,0,' + (0.10 + rand() * 0.20) + ')' : 'rgba(160,108,62,' + (0.03 + rand() * 0.05) + ')';
        g.lineWidth = 0.6 + rand() * 1.8;
        g.stroke();
      }
      // 나뭇결 결절
      if (rand() < 0.7) {
        const kx = rand() * W, ky = y + plankH * (0.3 + rand() * 0.4);
        for (let j = 0; j < 4; j++) {
          g.beginPath();
          g.ellipse(kx, ky, 26 + j * 16, 5 + j * 3.4, 0, 0, TAU);
          g.strokeStyle = 'rgba(0,0,0,' + (0.12 - j * 0.02) + ')';
          g.lineWidth = 1.4; g.stroke();
        }
      }
    }

    // 위쪽 중앙의 은은한 따뜻한 조명
    let rg = g.createRadialGradient(W * 0.5, H * 0.32, 40, W * 0.5, H * 0.44, Math.max(W, H) * 0.74);
    rg.addColorStop(0, 'rgba(255,214,160,0.20)');
    rg.addColorStop(0.42, 'rgba(220,160,100,0.085)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);

    // 비네팅
    rg = g.createRadialGradient(W * 0.5, H * 0.47, Math.min(W, H) * 0.28, W * 0.5, H * 0.5, Math.max(W, H) * 0.80);
    rg.addColorStop(0, 'rgba(0,0,0,0)');
    rg.addColorStop(0.60, 'rgba(6,3,2,0.36)');
    rg.addColorStop(1, 'rgba(4,2,1,0.86)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);

    // HUD 가독성을 위한 상·하단 어두움
    let lg = g.createLinearGradient(0, 0, 0, 100);
    lg.addColorStop(0, 'rgba(8,5,3,0.62)'); lg.addColorStop(1, 'rgba(8,5,3,0)');
    g.fillStyle = lg; g.fillRect(0, 0, W, 100);
    lg = g.createLinearGradient(0, H - 90, 0, H);
    lg.addColorStop(0, 'rgba(8,5,3,0)'); lg.addColorStop(1, 'rgba(8,5,3,0.55)');
    g.fillStyle = lg; g.fillRect(0, H - 90, W, 90);
    return c;
  }

  /* ───────────────────────── 다다미 매트 (월드 -500..500 정사각형) ───────────────────────── */
  function makeMat(px) {
    px = px || 1200;
    const c = makeCanvas(px, px);
    const g = c.getContext('2d');
    const S = px / 1000;
    const rand = rng(777);

    let lg = g.createLinearGradient(0, 0, px, px);
    lg.addColorStop(0, '#cdb887'); lg.addColorStop(0.5, '#bea875'); lg.addColorStop(1, '#a28d5d');
    g.fillStyle = lg; g.fillRect(0, 0, px, px);

    // 돗자리 결 (가로 줄)
    const rowH = Math.max(2, 2.3 * S);
    let k = 0;
    for (let y = 0; y < px; y += rowH, k++) {
      const a = 0.03 + rand() * 0.05;
      g.fillStyle = (k % 2 === 0) ? 'rgba(255,246,216,' + a + ')' : 'rgba(92,72,36,' + a + ')';
      g.fillRect(0, y, px, rowH * 0.48);
      g.fillStyle = 'rgba(80,60,30,0.075)';
      g.fillRect(0, y + rowH * 0.78, px, Math.max(0.6, rowH * 0.22));
    }
    // 가는 세로 실
    for (let x = 0; x < px; x += Math.max(1, 1.6 * S)) {
      g.fillStyle = 'rgba(255,246,222,0.028)';
      g.fillRect(x, 0, 1, px);
    }
    // 장판 이음매
    g.fillStyle = 'rgba(92,72,40,0.30)';
    g.fillRect(250 * S - 1.5, 0, 3, px);
    g.fillRect(750 * S - 1.5, 0, 3, px);

    // 가장자리 헤리(천 테두리)
    const bw = 26 * S;
    g.fillStyle = '#25242c';
    g.beginPath();
    g.rect(0, 0, px, px);
    g.rect(bw, bw, px - 2 * bw, px - 2 * bw);
    g.fill('evenodd');
    // 헤리 무늬 (작은 금빛 점)
    g.fillStyle = 'rgba(201,166,98,0.55)';
    for (let p = bw * 0.5; p < px; p += 13 * S) {
      const pts = [[p, bw * 0.5], [p, px - bw * 0.5], [bw * 0.5, p], [px - bw * 0.5, p]];
      for (let i = 0; i < 4; i++) {
        g.beginPath(); g.arc(pts[i][0], pts[i][1], 1.5 * S, 0, TAU); g.fill();
      }
    }
    g.strokeStyle = 'rgba(208,172,104,0.55)'; g.lineWidth = 1.5 * S;
    g.strokeRect(bw + 4 * S, bw + 4 * S, px - 2 * (bw + 4 * S), px - 2 * (bw + 4 * S));
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2 * S;
    g.strokeRect(bw, bw, px - 2 * bw, px - 2 * bw);

    // 매트 위 은은한 빛·그늘
    lg = g.createLinearGradient(0, 0, px, px);
    lg.addColorStop(0, 'rgba(255,240,205,0.10)');
    lg.addColorStop(0.5, 'rgba(0,0,0,0)');
    lg.addColorStop(1, 'rgba(40,24,8,0.24)');
    g.fillStyle = lg;
    g.fillRect(bw, bw, px - 2 * bw, px - 2 * bw);

    g.strokeStyle = 'rgba(0,0,0,0.65)'; g.lineWidth = 2;
    g.strokeRect(1, 1, px - 2, px - 2);
    return c;
  }

  /* ───────────────────────── 비자나무 바둑판 윗면 (베벨·결·먹선·화점) ───────────────────────── */
  function makeBoard(px) {
    px = px || 1408;
    const c = makeCanvas(px, px);
    const g = c.getContext('2d');
    const S = px / (HALF * 2);        // px per world unit
    const P = function (u) { return (u + HALF) * S; };
    const rand = rng(4242);

    // 따뜻한 황갈색 바탕
    let lg = g.createLinearGradient(0, 0, px, 0);
    lg.addColorStop(0, '#dcae6c'); lg.addColorStop(0.45, '#d3a05b'); lg.addColorStop(1, '#c38e4b');
    g.fillStyle = lg; g.fillRect(0, 0, px, px);
    lg = g.createLinearGradient(0, 0, 0, px);
    lg.addColorStop(0, 'rgba(255,236,192,0.18)');
    lg.addColorStop(0.5, 'rgba(255,220,160,0.02)');
    lg.addColorStop(1, 'rgba(116,66,22,0.16)');
    g.fillStyle = lg; g.fillRect(0, 0, px, px);

    // 길게 흐르는 나뭇결
    g.lineCap = 'round';
    for (let i = 0; i < 140; i++) {
      const y0 = rand() * px;
      const amp = (2 + rand() * 9) * S * 0.7;
      const k1 = 0.0018 + rand() * 0.004;
      const k2 = k1 * (2.1 + rand() * 2);
      const ph = rand() * TAU, ph2 = rand() * TAU;
      const dark = rand() < 0.68;
      const alpha = dark ? 0.045 + rand() * 0.11 : 0.03 + rand() * 0.06;
      g.beginPath();
      for (let x = -20; x <= px + 20; x += 14) {
        const y = y0 + Math.sin(x * k1 + ph) * amp + Math.sin(x * k2 + ph2) * amp * 0.35;
        if (x === -20) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.strokeStyle = dark ? 'rgba(108,60,21,' + alpha + ')' : 'rgba(255,230,178,' + alpha + ')';
      g.lineWidth = 0.7 + rand() * 2.6;
      g.stroke();
    }
    // 결절 고양이 눈 (2곳)
    const knots = [[0.22, 0.33, 0.135], [0.80, 0.74, 0.11]];
    for (let k = 0; k < knots.length; k++) {
      const cx = knots[k][0] * px, cy = knots[k][1] * px, R = knots[k][2] * px;
      for (let j = 0; j < 7; j++) {
        g.beginPath();
        g.ellipse(cx, cy, R * (0.5 + j * 0.22), R * (0.13 + j * 0.052), 0.05, 0.12 * Math.PI, 0.88 * Math.PI);
        g.strokeStyle = 'rgba(112,64,23,' + (0.06 - j * 0.0055) + ')';
        g.lineWidth = 1.6 * S;
        g.stroke();
      }
    }
    // 가는 기공
    for (let i = 0; i < 1700; i++) {
      const x = rand() * px, y = rand() * px, len = (3 + rand() * 13) * S;
      g.fillStyle = rand() < 0.5
        ? 'rgba(98,54,19,' + (0.04 + rand() * 0.08) + ')'
        : 'rgba(255,234,188,' + (0.03 + rand() * 0.05) + ')';
      g.fillRect(x, y, len, Math.max(0.6, 0.9 * S));
    }
    // 은은한 사선 윤기
    lg = g.createLinearGradient(0, 0, px, px);
    lg.addColorStop(0, 'rgba(255,246,218,0.16)');
    lg.addColorStop(0.32, 'rgba(255,232,184,0)');
    lg.addColorStop(0.72, 'rgba(120,70,25,0)');
    lg.addColorStop(1, 'rgba(88,48,16,0.17)');
    g.fillStyle = lg; g.fillRect(0, 0, px, px);

    // 모서리 깊이감 (아주 은은한 원형 비네팅)
    const vg = g.createRadialGradient(px / 2, px / 2, px * 0.30, px / 2, px / 2, px * 0.74);
    vg.addColorStop(0, 'rgba(66,36,12,0)');
    vg.addColorStop(0.72, 'rgba(66,36,12,0.09)');
    vg.addColorStop(1, 'rgba(58,30,9,0.26)');
    g.fillStyle = vg; g.fillRect(0, 0, px, px);

    // 모서리 안쪽 베벨 (네 방향 대칭 그늘)
    const bevel = 15 * S;
    let bg;
    bg = g.createLinearGradient(0, 0, 0, bevel);
    bg.addColorStop(0, 'rgba(58,31,10,0.36)'); bg.addColorStop(1, 'rgba(58,31,10,0)');
    g.fillStyle = bg; g.fillRect(0, 0, px, bevel);
    bg = g.createLinearGradient(0, px, 0, px - bevel);
    bg.addColorStop(0, 'rgba(58,31,10,0.36)'); bg.addColorStop(1, 'rgba(58,31,10,0)');
    g.fillStyle = bg; g.fillRect(0, px - bevel, px, bevel);
    bg = g.createLinearGradient(0, 0, bevel, 0);
    bg.addColorStop(0, 'rgba(58,31,10,0.34)'); bg.addColorStop(1, 'rgba(58,31,10,0)');
    g.fillStyle = bg; g.fillRect(0, 0, bevel, px);
    bg = g.createLinearGradient(px, 0, px - bevel, 0);
    bg.addColorStop(0, 'rgba(58,31,10,0.34)'); bg.addColorStop(1, 'rgba(58,31,10,0)');
    g.fillStyle = bg; g.fillRect(px - bevel, 0, bevel, px);
    // 가장자리 하이라이트 + 외곽선
    g.strokeStyle = 'rgba(255,240,204,0.24)'; g.lineWidth = 1.8 * S;
    g.strokeRect(2.6 * S, 2.6 * S, px - 5.2 * S, px - 5.2 * S);
    g.strokeStyle = 'rgba(46,25,9,0.70)'; g.lineWidth = 2.8 * S;
    g.strokeRect(1.4 * S, 1.4 * S, px - 2.8 * S, px - 2.8 * S);

    // ── 먹선 19줄 ──
    const SP = 48, span = 9 * SP;
    const gridColor = 'rgba(36,22,10,0.72)';
    for (let i = 0; i < 19; i++) {
      const u = (i - 9) * SP;
      const edge = (i === 0 || i === 18);
      g.strokeStyle = gridColor;
      g.lineWidth = (edge ? 2.35 : 1.45) * S;
      const p = P(u);
      g.beginPath(); g.moveTo(p, P(-span)); g.lineTo(p, P(span)); g.stroke();
      g.beginPath(); g.moveTo(P(-span), p); g.lineTo(P(span), p); g.stroke();
    }
    // 화점 9개
    g.fillStyle = gridColor;
    const stars = [3, 9, 15];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      g.beginPath();
      g.arc(P((stars[a] - 9) * SP), P((stars[b] - 9) * SP), 3.4 * S, 0, TAU);
      g.fill();
    }
    // 먼지 같은 미세 입자 (질감 마무리)
    for (let i = 0; i < 500; i++) {
      g.fillStyle = 'rgba(255,240,210,' + (0.02 + rand() * 0.03) + ')';
      g.fillRect(rand() * px, rand() * px, 1.2, 1.2);
    }
    return c;
  }

  /* ───────────────────────── 바둑돌 스프라이트 ───────────────────────── */
  function makeStone(side, px) {
    px = px || 224;
    const c = makeCanvas(px, px);
    const g = c.getContext('2d');
    const cx = px / 2, cy = px / 2, R = px * 0.46;
    const rand = rng(side === 'black' ? 101 : 202);
    g.save();
    g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();

    if (side === 'black') {
      // 슬레이트 질감 흑돌
      let rg = g.createRadialGradient(cx - R * 0.30, cy - R * 0.34, R * 0.04, cx - R * 0.05, cy - R * 0.05, R * 1.42);
      rg.addColorStop(0, '#6b707a'); rg.addColorStop(0.20, '#3e424a'); rg.addColorStop(0.52, '#24262c');
      rg.addColorStop(0.80, '#131418'); rg.addColorStop(1, '#07080a');
      g.fillStyle = rg; g.fillRect(0, 0, px, px);
      // 미세한 점토 입자
      for (let i = 0; i < 950; i++) {
        const a = rand() * TAU, rr = Math.sqrt(rand()) * R * 0.98;
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        g.fillStyle = rand() < 0.5
          ? 'rgba(190,200,214,' + (0.03 + rand() * 0.09) + ')'
          : 'rgba(0,0,0,' + (0.08 + rand() * 0.18) + ')';
        const s = 0.5 + rand() * 1.8;
        g.fillRect(x, y, s, s);
      }
      // 슬레이트 결
      for (let i = 0; i < 16; i++) {
        g.beginPath();
        const y = cy + (rand() - 0.5) * R * 1.7;
        g.moveTo(cx - R, y);
        g.quadraticCurveTo(cx, y + (rand() - 0.5) * R * 0.4, cx + R, y + (rand() - 0.5) * R * 0.5);
        g.strokeStyle = 'rgba(150,160,175,' + (0.025 + rand() * 0.03) + ')';
        g.lineWidth = 1 + rand() * 3; g.stroke();
      }
      // 아래쪽 따뜻한 반사광
      rg = g.createRadialGradient(cx + R * 0.62, cy + R * 0.72, R * 0.1, cx + R * 0.55, cy + R * 0.62, R * 0.95);
      rg.addColorStop(0, 'rgba(208,172,120,0.24)'); rg.addColorStop(0.6, 'rgba(160,120,80,0.06)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.fillRect(0, 0, px, px);
      // 부드러운 반사광
      g.save();
      g.translate(cx - R * 0.26, cy - R * 0.36); g.rotate(-0.62);
      let sg = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.54);
      sg.addColorStop(0, 'rgba(255,250,240,0.44)'); sg.addColorStop(0.45, 'rgba(255,250,240,0.14)'); sg.addColorStop(1, 'rgba(255,250,240,0)');
      g.scale(1, 0.48); g.fillStyle = sg; g.beginPath(); g.arc(0, 0, R * 0.54, 0, TAU); g.fill();
      g.restore();
      // 작은 하이라이트 점
      rg = g.createRadialGradient(cx - R * 0.34, cy - R * 0.42, 0, cx - R * 0.34, cy - R * 0.42, R * 0.20);
      rg.addColorStop(0, 'rgba(255,255,255,0.58)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg; g.fillRect(0, 0, px, px);
      // 안쪽 테두리 그림자
      rg = g.createRadialGradient(cx, cy, R * 0.80, cx, cy, R);
      rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(0,0,0,0.55)');
      g.fillStyle = rg; g.fillRect(0, 0, px, px);
    } else {
      // 조개껍질 아이보리 백돌
      let rg = g.createRadialGradient(cx - R * 0.30, cy - R * 0.36, R * 0.05, cx - R * 0.02, cy - R * 0.02, R * 1.42);
      rg.addColorStop(0, '#fffef9'); rg.addColorStop(0.25, '#faf5e8'); rg.addColorStop(0.55, '#f0e8d6');
      rg.addColorStop(0.80, '#dfd3ba'); rg.addColorStop(0.93, '#c9b899'); rg.addColorStop(1, '#ab9775');
      g.fillStyle = rg; g.fillRect(0, 0, px, px);
      // 조개 성장선
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        g.arc(cx - R * 0.55, cy - R * 0.50, R * (0.72 + i * 0.115), 0, TAU);
        g.strokeStyle = 'rgba(150,122,80,' + (0.058 - i * 0.0045) + ')';
        g.lineWidth = 1.2 + i * 0.25; g.stroke();
      }
      // 미세한 따뜻한 점
      for (let i = 0; i < 260; i++) {
        const a = rand() * TAU, rr = Math.sqrt(rand()) * R * 0.97;
        g.fillStyle = 'rgba(150,120,80,' + (0.02 + rand() * 0.05) + ')';
        const s = 0.6 + rand() * 1.5;
        g.fillRect(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, s, s);
      }
      // 아래쪽 따뜻한 그림자
      rg = g.createRadialGradient(cx + R * 0.66, cy + R * 0.78, R * 0.10, cx + R * 0.55, cy + R * 0.62, R * 1.05);
      rg.addColorStop(0, 'rgba(120,86,42,0.30)'); rg.addColorStop(0.55, 'rgba(130,95,50,0.10)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.fillRect(0, 0, px, px);
      // 반사광
      g.save();
      g.translate(cx - R * 0.28, cy - R * 0.38); g.rotate(-0.62);
      let sg = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.56);
      sg.addColorStop(0, 'rgba(255,255,255,0.95)'); sg.addColorStop(0.5, 'rgba(255,253,244,0.42)'); sg.addColorStop(1, 'rgba(255,253,244,0)');
      g.scale(1, 0.50); g.fillStyle = sg; g.beginPath(); g.arc(0, 0, R * 0.56, 0, TAU); g.fill();
      g.restore();
      // 가장자리 그늘
      rg = g.createRadialGradient(cx, cy, R * 0.86, cx, cy, R);
      rg.addColorStop(0, 'rgba(90,66,34,0)'); rg.addColorStop(1, 'rgba(90,66,34,0.45)');
      g.fillStyle = rg; g.fillRect(0, 0, px, px);
    }
    g.restore();

    // 또렷한 외곽선
    g.beginPath(); g.arc(cx, cy, R - 0.8, 0, TAU);
    g.strokeStyle = side === 'black' ? 'rgba(0,0,0,0.78)' : 'rgba(96,74,42,0.55)';
    g.lineWidth = px * 0.012; g.stroke();
    // 윗면 윤곽 빛
    g.beginPath(); g.arc(cx, cy, R - 3, Math.PI * 0.96, Math.PI * 1.62);
    g.strokeStyle = side === 'black' ? 'rgba(222,228,238,0.22)' : 'rgba(255,255,255,0.78)';
    g.lineWidth = px * 0.014; g.stroke();
    return c;
  }

  function makeShadow(px) {
    px = px || 160;
    const c = makeCanvas(px, px);
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
    rg.addColorStop(0, 'rgba(22,10,4,0.55)');
    rg.addColorStop(0.52, 'rgba(22,10,4,0.34)');
    rg.addColorStop(1, 'rgba(22,10,4,0)');
    g.fillStyle = rg; g.fillRect(0, 0, px, px);
    return c;
  }

  /* ───────────────────────── 대나무 기둥 (위에서 본 단면) ───────────────────────── */
  function makePost(px) {
    px = px || 192;
    const c = makeCanvas(px, px);
    const g = c.getContext('2d');
    const cx = px / 2, cy = px / 2, R = px * 0.46;

    // 겉껍질
    let rg = g.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R * 1.1);
    rg.addColorStop(0, '#b0b96b'); rg.addColorStop(0.72, '#7f8b45'); rg.addColorStop(1, '#4b5425');
    g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fillStyle = rg; g.fill();

    // 속살
    g.beginPath(); g.arc(cx, cy, R * 0.84, 0, TAU);
    rg = g.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.05, cx, cy, R * 0.9);
    rg.addColorStop(0, '#f2ebc4'); rg.addColorStop(0.6, '#d9d09e'); rg.addColorStop(1, '#b6aa72');
    g.fillStyle = rg; g.fill();

    g.save();
    g.beginPath(); g.arc(cx, cy, R * 0.84, 0, TAU); g.clip();
    for (let k = 1; k <= 5; k++) {
      g.beginPath();
      g.arc(cx + k * R * 0.015, cy + k * R * 0.01, R * 0.84 * (k / 5.6), 0, TAU);
      g.strokeStyle = 'rgba(122,106,58,' + (0.42 - k * 0.045) + ')';
      g.lineWidth = px * 0.010; g.stroke();
    }
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU + 0.1;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * R * 0.12, cy + Math.sin(a) * R * 0.12);
      g.lineTo(cx + Math.cos(a) * R * 0.84, cy + Math.sin(a) * R * 0.84);
      g.strokeStyle = 'rgba(120,104,58,0.13)'; g.lineWidth = px * 0.006; g.stroke();
    }
    g.restore();

    g.beginPath(); g.arc(cx, cy, R * 0.84, 0, TAU);
    g.strokeStyle = 'rgba(78,84,36,0.65)'; g.lineWidth = px * 0.012; g.stroke();
    g.beginPath(); g.arc(cx, cy, R - px * 0.006, 0, TAU);
    g.strokeStyle = 'rgba(36,40,16,0.8)'; g.lineWidth = px * 0.014; g.stroke();
    g.beginPath(); g.arc(cx, cy, R * 0.93, Math.PI * 1.05, Math.PI * 1.55);
    g.strokeStyle = 'rgba(255,255,220,0.45)'; g.lineWidth = px * 0.022; g.stroke();
    return c;
  }

  /* ───────────────────────── 타이틀 판 선택 카드용 미니 프리뷰 ───────────────────────── */
  function drawMini(canvas, def) {
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    const size = canvas.clientWidth || 92;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = size, pad = s * 0.055, inner = s - 2 * pad;

    rr(g, pad, pad, inner, inner, s * 0.09);
    g.fillStyle = '#d2a05c'; g.fill();
    const lg = g.createLinearGradient(0, 0, s, s);
    lg.addColorStop(0, 'rgba(255,240,200,0.38)'); lg.addColorStop(1, 'rgba(90,50,18,0.28)');
    g.fillStyle = lg; g.fill();
    g.strokeStyle = 'rgba(60,34,12,0.6)'; g.lineWidth = Math.max(1, s * 0.014); g.stroke();

    const span = inner * 0.86, o = s / 2 - span / 2, step = span / 18;
    g.strokeStyle = 'rgba(46,28,12,0.42)'; g.lineWidth = Math.max(0.5, s * 0.006);
    for (let i = 0; i <= 18; i++) {
      const p = o + i * step;
      g.beginPath(); g.moveTo(p, o); g.lineTo(p, o + span); g.stroke();
      g.beginPath(); g.moveTo(o, p); g.lineTo(o + span, p); g.stroke();
    }
    const W2 = function (u) { return pad + (u + HALF) / (HALF * 2) * inner; };
    const scaleW = inner / (HALF * 2);
    // 기둥
    for (let i = 0; i < def.posts.length; i++) {
      const p = def.posts[i];
      g.beginPath(); g.arc(W2(p.x) + 1.5, W2(p.y) + 2, p.r * scaleW, 0, TAU);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fill();
      g.beginPath(); g.arc(W2(p.x), W2(p.y), p.r * scaleW, 0, TAU);
      g.fillStyle = '#8b954c'; g.fill();
      g.beginPath(); g.arc(W2(p.x), W2(p.y), p.r * scaleW * 0.62, 0, TAU);
      g.fillStyle = '#ddd3a2'; g.fill();
    }
    // 돌
    const sr = 22 * scaleW * 1.18;
    for (let i = 0; i < def.stones.length; i++) {
      const st = def.stones[i];
      const x = W2(st.x), y = W2(st.y);
      g.beginPath(); g.arc(x + sr * 0.25, y + sr * 0.35, sr, 0, TAU);
      g.fillStyle = 'rgba(20,10,4,0.35)'; g.fill();
      g.beginPath(); g.arc(x, y, sr, 0, TAU);
      g.fillStyle = st.side === 'black' ? '#1b1d21' : '#f4eedf'; g.fill();
      g.beginPath(); g.arc(x - sr * 0.3, y - sr * 0.32, sr * 0.32, 0, TAU);
      g.fillStyle = st.side === 'black' ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.9)'; g.fill();
    }
  }

  let cache = null;
  function assets() {
    if (cache) return cache;
    cache = {
      board: makeBoard(1408),
      mat: makeMat(1200),
      stoneBlack: makeStone('black', 224),
      stoneWhite: makeStone('white', 224),
      shadow: makeShadow(160),
      post: makePost(192),
    };
    return cache;
  }

  root.AlkkagiTextures = {
    makeTable: makeTable,
    makeMat: makeMat,
    makeBoard: makeBoard,
    makeStone: makeStone,
    makeShadow: makeShadow,
    makePost: makePost,
    drawMini: drawMini,
    assets: assets,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
