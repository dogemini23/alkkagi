/* ⚫⚪ 알까기 — 2D 원형 강체 물리 (서브스테핑)
 *
 *  - 등질량 원형 강체: 충돌 법선 방향 임펄스로 운동량 보존 + 반발 계수
 *  - 바닥 미끄러짐 마찰(일정 감속), 벽 없는 바둑판 — 중심이 판 밖으로 나가면 낙하
 *  - 대나무 기둥(장애물): 무한 질량 고정체로 반사
 *  - 한 프레임(1/120 s)을 8 서브스텝으로 나눠 터널링 없이 적분
 *
 *  좌표계: 바둑판 중심이 원점, 판 가장자리까지 ±HALF(468) 월드 단위.
 *  브라우저에서는 window.AlkkagiPhysics, Node 테스트에서는 module.exports 로도 노출.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AlkkagiPhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CONST = {
    STONE_R: 22,          // 바둑돌 반지름 (줄 간격 48의 절반 미만 → 실제 바둑돌 비율)
    HALF: 468,            // 바둑판 가장자리 반폭 (줄 범위 ±432 + 여백 36)
    FRICTION: 700,        // 미끄러짐 감속 (월드 단위/s²)
    REST_STONE: 0.94,     // 돌–돌 반발 계수 (슬레이트·조개는 매우 탄력적)
    REST_POST: 0.86,      // 돌–기둥 반발 계수
    SLEEP_V: 7,           // 이 속도 아래로 느려지면 정지
    V_MIN: 160,           // 최소 발사 속도
    V_MAX: 1750,          // 최대 발사 속도 (파워 100%)
    MAX_DRAG: 168,        // 최대 파워까지 뒤로 당기는 거리 (월드 단위)
    CANCEL_DRAG: 14,      // 이보다 짧게 당겼다 놓으면 취소
    FALL_DUR: 0.62,       // 장외 낙하 연출 시간 (s)
    STEP: 1 / 120,        // 고정 물리 프레임
    SUBSTEPS: 8,          // 프레임당 서브스텝
    MAX_SHOT_TIME: 14,    // 한 수 최대 시뮬레이션 시간 (안전 장치)
  };

  let idSeq = 1;

  function createStone(side, x, y) {
    return {
      id: idSeq++,
      side: side,
      x: x, y: y,
      vx: 0, vy: 0,
      r: CONST.STONE_R,
      onBoard: true,   // 물리에 참여 중 (판 위)
      falling: false,  // 장외 낙하 연출 중
      out: false,      // 완전히 제거됨
      fallT: 0,
      fall: null,      // {x, y, vx, vy} 낙하 시작 상태
      rx: x, ry: y,    // 화면 보간용 위치 (온라인 게스트)
    };
  }

  function resetIds() { idSeq = 1; }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /** 발사: 돌에 각도(라디안, 진행 방향)와 파워(0..1)로 속도를 준다. */
  function launch(stone, angle, power) {
    const p = clamp(power, 0, 1);
    const v = CONST.V_MIN + p * (CONST.V_MAX - CONST.V_MIN);
    stone.vx = Math.cos(angle) * v;
    stone.vy = Math.sin(angle) * v;
    return v;
  }

  function powerOfSpeed(v) {
    return clamp((v - CONST.V_MIN) / (CONST.V_MAX - CONST.V_MIN), 0, 1);
  }

  /** 1 서브스텝 적분 + 충돌 해. events 가 주어지면 충돌/낙하 이벤트를 push. */
  function substep(stones, posts, h, events) {
    // 1) 마찰 감속 + 위치 적분 + 판 밖 낙하 판정
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      if (!s.onBoard) continue;
      const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      if (sp > 0) {
        const ns = sp - CONST.FRICTION * h;
        if (ns <= CONST.SLEEP_V) {
          s.vx = 0; s.vy = 0;
        } else {
          const k = ns / sp;
          s.vx *= k; s.vy *= k;
          s.x += s.vx * h; s.y += s.vy * h;
        }
      }
      // 안전 장치: 수치 이상 방어
      if (!isFinite(s.x) || !isFinite(s.y) || !isFinite(s.vx) || !isFinite(s.vy)) {
        s.x = 0; s.y = 0; s.vx = 0; s.vy = 0;
      }
      const ax = Math.abs(s.x), ay = Math.abs(s.y);
      if (ax >= CONST.HALF || ay >= CONST.HALF) {
        s.onBoard = false;
        s.falling = true;
        s.fallT = 0;
        s.fall = { x: s.x, y: s.y, vx: s.vx, vy: s.vy };
        if (events) events.push({
          type: 'fall', id: s.id, side: s.side, x: s.x, y: s.y,
          speed: Math.sqrt(s.vx * s.vx + s.vy * s.vy),
        });
      }
    }

    // 2) 돌–돌 충돌 (등질량: 운동량 보존 + 반발 계수)
    for (let i = 0; i < stones.length; i++) {
      const a = stones[i];
      if (!a.onBoard) continue;
      for (let j = i + 1; j < stones.length; j++) {
        const b = stones[j];
        if (!b.onBoard) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        const minD = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-6) { dx = 1; dy = 0; d = 1e-6; }
        const nx = dx / d, ny = dy / d;
        // 겹침 위치 보정(질량 동일 → 반씩)
        const overlap = minD - d;
        a.x -= nx * overlap * 0.5; a.y -= ny * overlap * 0.5;
        b.x += nx * overlap * 0.5; b.y += ny * overlap * 0.5;
        // 법선 상대 속도
        const rvn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rvn < 0) {
          const imp = -(1 + CONST.REST_STONE) * rvn * 0.5; // 등질량 → 충격량/2
          a.vx -= imp * nx; a.vy -= imp * ny;
          b.vx += imp * nx; b.vy += imp * ny;
          if (events) events.push({
            type: 'hit', x: a.x + nx * a.r, y: a.y + ny * a.r,
            nx: nx, ny: ny, speed: -rvn,
            a: a.side, b: b.side, aId: a.id, bId: b.id,
          });
        }
      }
    }

    // 3) 돌–기둥 충돌 (고정 장애물)
    if (posts && posts.length) {
      for (let i = 0; i < stones.length; i++) {
        const s = stones[i];
        if (!s.onBoard) continue;
        for (let k = 0; k < posts.length; k++) {
          const p = posts[k];
          let dx = s.x - p.x, dy = s.y - p.y;
          const minD = s.r + p.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= minD * minD) continue;
          let d = Math.sqrt(d2);
          if (d < 1e-6) { dx = 1; dy = 0; d = 1e-6; }
          const nx = dx / d, ny = dy / d;
          s.x = p.x + nx * minD; s.y = p.y + ny * minD;
          const vn = s.vx * nx + s.vy * ny;
          if (vn < 0) {
            const jimp = -(1 + CONST.REST_POST) * vn;
            s.vx += jimp * nx; s.vy += jimp * ny;
            if (events) events.push({
              type: 'hit', x: p.x + nx * p.r, y: p.y + ny * p.r,
              nx: nx, ny: ny, speed: -vn,
              a: s.side, b: 'post', aId: s.id, bId: 'post',
            });
          }
        }
      }
    }
  }

  /** dt 동안 substeps 회 적분. */
  function step(stones, posts, dt, substeps, events) {
    const n = substeps || CONST.SUBSTEPS;
    const h = dt / n;
    for (let i = 0; i < n; i++) substep(stones, posts, h, events);
  }

  /** 판 위 돌이 모두 멈췄고 낙하 연출도 끝났는가. */
  function allAtRest(stones) {
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      if (s.onBoard && (s.vx !== 0 || s.vy !== 0)) return false;
      if (s.falling) return false;
    }
    return true;
  }

  function anyMoving(stones) {
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      if (s.onBoard && (s.vx !== 0 || s.vy !== 0)) return true;
    }
    return false;
  }

  /** 낙하 연출 진행 (FALL_DUR 이 지나면 out). */
  function advanceFalls(stones, dt) {
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      if (!s.falling) continue;
      s.fallT += dt;
      if (s.fallT >= CONST.FALL_DUR) {
        s.falling = false;
        s.out = true;
      }
    }
  }

  /** 판 위 돌을 즉시 멈춘다 (안전 장치 / 디버그). */
  function freeze(stones) {
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      if (s.onBoard) { s.vx = 0; s.vy = 0; }
    }
  }

  /**
   * AI·테스트용 헤드리스 시뮬레이션.
   * stonesIn: [{side, x, y, r, onBoard}] — 판 위 돌만, shooterIdx 는 이 배열의 인덱스.
   * 반환: {stones: 최종 상태, off: [bool], hit: bool, time: 초}
   */
  function simulate(stonesIn, posts, shooterIdx, angle, power, opts) {
    const maxTime = (opts && opts.maxTime) || 6;
    // 기본은 빠른 근사(1/50 × 4서브스텝). opts.dt / opts.sub 로 게임과 동일한 정밀도(1/120 × 8 = 1/960)를 지정할 수 있다.
    const dt = (opts && opts.dt) || 1 / 50, sub = (opts && opts.sub) || 4;
    const sim = new Array(stonesIn.length);
    for (let i = 0; i < stonesIn.length; i++) {
      const s = stonesIn[i];
      sim[i] = { side: s.side, x: s.x, y: s.y, vx: 0, vy: 0, r: s.r, onBoard: true, falling: false, out: false, fallT: 0 };
    }
    const sh = sim[shooterIdx];
    if (!sh) return null;
    const p = clamp(power, 0, 1);
    const v = CONST.V_MIN + p * (CONST.V_MAX - CONST.V_MIN);
    sh.vx = Math.cos(angle) * v;
    sh.vy = Math.sin(angle) * v;
    let hit = false, hits = 0, t = 0;
    const ev = [];
    while (t < maxTime) {
      step(sim, posts, dt, sub, ev);
      t += dt;
      if (ev.length) {
        hit = true;
        for (let e = 0; e < ev.length; e++) if (ev[e].type === 'hit') hits++;
        ev.length = 0;
      }
      let moving = false;
      for (let i = 0; i < sim.length; i++) {
        const s = sim[i];
        if (s.onBoard && (s.vx !== 0 || s.vy !== 0)) { moving = true; break; }
      }
      if (!moving) break;
    }
    const off = new Array(sim.length);
    for (let i = 0; i < sim.length; i++) {
      const s = sim[i];
      off[i] = (!s.onBoard || s.falling || s.out);
    }
    return { stones: sim, off: off, hit: hit, hits: hits, time: t };
  }

  return {
    CONST: CONST,
    createStone: createStone,
    resetIds: resetIds,
    launch: launch,
    powerOfSpeed: powerOfSpeed,
    step: step,
    substep: substep,
    allAtRest: allAtRest,
    anyMoving: anyMoving,
    advanceFalls: advanceFalls,
    freeze: freeze,
    simulate: simulate,
    clamp: clamp,
  };
});
