/* ⚫⚪ 알까기 — Web Audio 합성 효과음 (외부 오디오 파일 0건)
 *  돌–돌 '딱!' / 기둥 '툭' / 판 위 미끄러짐 마찰 / 장외 낙하 '툭' / 승리 펜타토닉 종소리
 *  AudioContext 는 첫 사용자 제스처(unlock) 때 생성되고, 모든 호출은 try/catch 로 보호된다.
 */
(function (root) {
  'use strict';

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let slideGain = null;
  let slideFilter = null;
  let muted = false;
  let lastHitAt = 0;

  try { muted = root.localStorage.getItem('alkkagi.muted') === '1'; } catch (e) { /* noop */ }

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(ctx.destination);

    // 0.4초 화이트 노이즈 버퍼
    const len = Math.floor(ctx.sampleRate * 0.4);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // 판 위 미끄러짐 마찰 (루프 노이즈 → 밴드패스 → 게인)
    try {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf; src.loop = true;
      slideFilter = ctx.createBiquadFilter();
      slideFilter.type = 'bandpass'; slideFilter.frequency.value = 720; slideFilter.Q.value = 0.8;
      slideGain = ctx.createGain();
      slideGain.gain.value = 0;
      src.connect(slideFilter); slideFilter.connect(slideGain); slideGain.connect(master);
      src.start();
    } catch (e) { /* noop */ }

    return ctx;
  }

  function now() { return ctx.currentTime; }

  function tone(freq, start, dur, gain, type, endFreq) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, start);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(master);
    o.start(start); o.stop(start + dur + 0.03);
  }

  function noise(start, dur, gain, filterType, freq, q) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filterType || 'bandpass';
    f.frequency.setValueAtTime(freq || 2500, start);
    f.Q.value = q || 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(start, Math.random() * 0.2); s.stop(start + dur + 0.02);
  }

  const api = {
    isMuted: function () { return muted; },

    setMuted: function (m) {
      muted = !!m;
      try { root.localStorage.setItem('alkkagi.muted', muted ? '1' : '0'); } catch (e) {}
      if (master && ctx) {
        try { master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.02); } catch (e) {}
      }
    },

    toggle: function () { api.setMuted(!muted); return muted; },

    unlock: function () { try { ensure(); } catch (e) {} },

    /** 돌–돌 '딱!' / 기둥 '툭' — 속도 비례 */
    hit: function (speed, kind) {
      try {
        if (!ctx || muted) return;
        const norm = Math.max(0, Math.min(1, speed / 1250));
        if (norm < 0.035) return;
        const t = now();
        if (t - lastHitAt < 0.018) return;
        lastHitAt = t;
        const g0 = 0.05 + 0.5 * Math.pow(norm, 0.75);
        if (kind === 'post') {
          const base = 520 + 280 * norm + Math.random() * 40;
          tone(base, t, 0.13, g0 * 0.95, 'triangle', base * 0.82);
          tone(base * 1.49, t, 0.07, g0 * 0.38, 'sine', base * 1.3);
          tone(base * 2.12, t, 0.04, g0 * 0.2, 'sine');
          noise(t, 0.035, g0 * 0.45, 'lowpass', 1500, 0.7);
        } else {
          const base = 1480 + 820 * norm + Math.random() * 170;
          tone(base, t, 0.055 + 0.02 * norm, g0, 'sine', base * 0.93);
          tone(base * 1.58, t, 0.042, g0 * 0.52, 'sine', base * 1.46);
          tone(base * 2.34, t, 0.03, g0 * 0.28, 'sine');
          noise(t, 0.02, g0 * 0.62, 'bandpass', 3300, 1.3);
        }
      } catch (e) { /* noop */ }
    },

    /** 장외 낙하 '툭' — 살짝 늦게 바닥에 떨어지는 소리 */
    fall: function (speed) {
      try {
        if (!ctx || muted) return;
        const norm = Math.max(0.2, Math.min(1, (speed || 300) / 1200));
        const t = now() + 0.17;
        tone(175, t, 0.15, 0.30 * (0.5 + norm * 0.5), 'sine', 54);
        noise(t, 0.06, 0.2 * (0.5 + norm * 0.5), 'lowpass', 520, 0.7);
        // 판 가장자리를 스치는 짧은 마찰
        noise(now(), 0.09, 0.05, 'bandpass', 1500, 0.9);
      } catch (e) { /* noop */ }
    },

    /** 판 위를 미끄러지는 미세 마찰 (level 0..1) */
    setSlide: function (level) {
      try {
        if (!ctx || !slideGain) return;
        const target = muted ? 0 : Math.max(0, Math.min(1, level)) * 0.055;
        slideGain.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
        if (slideFilter) slideFilter.frequency.setTargetAtTime(520 + level * 700, ctx.currentTime, 0.08);
      } catch (e) { /* noop */ }
    },

    /** UI 탭 */
    ui: function () {
      try {
        if (!ctx || muted) return;
        const t = now();
        tone(640, t, 0.055, 0.10, 'sine', 520);
        noise(t, 0.012, 0.05, 'bandpass', 2200, 1.2);
      } catch (e) { /* noop */ }
    },

    /** 돌을 집는 소리 */
    pick: function () {
      try {
        if (!ctx || muted) return;
        const t = now();
        tone(880, t, 0.035, 0.06, 'sine', 760);
      } catch (e) { /* noop */ }
    },

    foul: function () {
      try {
        if (!ctx || muted) return;
        const t = now();
        tone(300, t, 0.09, 0.22, 'triangle', 220);
        tone(280, t + 0.11, 0.11, 0.2, 'triangle', 190);
      } catch (e) { /* noop */ }
    },

    /** 승리/패배/무승부 — 오르골·국악풍 펜타토닉 화음 */
    win: function (kind) {
      try {
        if (!ctx || muted) return;
        const t = now() + 0.05;
        const G4 = 392.00, A4 = 440.00, C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880.00, D6 = 1174.66, G3 = 196.00, D4 = 293.66;
        let seq;
        if (kind === 'lose') seq = [[D5, 0], [C5, 0.14], [A4, 0.28], [G4, 0.42], [D4, 0.62]];
        else if (kind === 'draw') seq = [[D5, 0], [A4, 0.16], [D5, 0.32], [A5, 0.5]];
        else seq = [[G4, 0], [A4, 0.10], [C5, 0.20], [D5, 0.30], [E5, 0.40], [G5, 0.52], [D6, 0.70]];
        for (let i = 0; i < seq.length; i++) {
          const f = seq[i][0], s = t + seq[i][1];
          const last = i === seq.length - 1;
          const dur = last ? 1.5 : 0.75;
          const g = last ? 0.20 : 0.14;
          // 오르골: 기본음 + 2배음 + 살짝 어긋난 배음
          tone(f, s, dur, g, 'sine');
          tone(f * 2, s, dur * 0.6, g * 0.28, 'sine');
          tone(f * 3.01, s, dur * 0.35, g * 0.10, 'sine');
          tone(f * 0.5, s, dur * 1.1, g * 0.35, 'triangle');
        }
        // 낮은 배음 (국악풍 여운)
        if (kind !== 'lose') {
          tone(G3, t + 0.4, 1.7, 0.10, 'sine');
          tone(D4, t + 0.4, 1.7, 0.08, 'sine');
        } else {
          tone(G3 * 0.75, t + 0.42, 1.5, 0.10, 'sine');
        }
      } catch (e) { /* noop */ }
    },

    /** 대국 시작 알림 — 맑은 두 음 */
    start: function () {
      try {
        if (!ctx || muted) return;
        const t = now() + 0.02;
        tone(587.33, t, 0.5, 0.16, 'sine');
        tone(880.00, t + 0.11, 0.9, 0.17, 'sine');
        tone(1174.66, t + 0.11, 0.5, 0.06, 'sine');
      } catch (e) { /* noop */ }
    },
  };

  root.AlkkagiAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
