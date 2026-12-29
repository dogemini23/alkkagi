/* ⚫⚪ 알까기 — 컴퓨터 대전 AI v2 (쉬움 / 보통 / 어려움)
 *
 *  실제 물리 시뮬레이션(Physics.simulate)으로 후보 샷을 모두 돌려 보고 고른다.
 *  - 후보: 직접 조준 + 가장자리로 몰기(고스트볼 조준점) + 각도 오프셋(빗겨치기·쿠션) × 다단계 힘
 *  - 1차 Coarse(빠른 타임스텝) → 보통·어려움은 2차 Fine(게임과 동일한 1/960 물리)로 각도·힘 미세 조정
 *  - 평가: 상대 장외(+), 내 돌 장외(−), 승리/무승부/패배 종결 처리, 상대 돌 가장자리 압박,
 *          내 돌 안전·중앙 유지, 연쇄 충돌, 상대의 다음 한 방 위협(기하 1-ply) 회피
 *  - 난이도: 탐색 폭·정밀 탐색·조준 오차로 조절. 시간 예산(performance.now) 안에서만 탐색해
 *            모바일에서도 프레임이 멈추지 않는다.
 */
(function (root) {
  'use strict';

  const P = root.AlkkagiPhysics;
  const C = P.CONST;
  const DEG = Math.PI / 180;
  const now = (typeof performance !== 'undefined' && performance.now)
    ? function () { return performance.now(); }
    : function () { return Date.now(); };

  const DIFF = {
    easy: {
      label: '쉬움',
      shooters: 3, targets: 3, aims: 2,
      powers: [1.06, 1.38, 1.9],
      offsets: [0],
      bank: null,
      fine: null,
      noiseA: 1.05, noiseP: 0.035, second: 0.12,
      budgetMs: 45, coarseDt: 1 / 50, coarseSub: 4,
    },
    normal: {
      label: '보통',
      shooters: 4, targets: 4, aims: 3,
      powers: [1.04, 1.24, 1.58, 2.15],
      offsets: [-1.6, 0, 1.6],
      bank: null,
      fine: { top: 4, offsets: [-0.5, -0.25, 0, 0.25, 0.5], mults: [0.96, 1.0, 1.04], budgetMs: 35 },
      noiseA: 0.55, noiseP: 0.02, second: 0,
      budgetMs: 105, coarseDt: 1 / 50, coarseSub: 4,
    },
    hard: {
      label: '어려움',
      shooters: 6, targets: 6, aims: 3,
      powers: [1.03, 1.16, 1.38, 1.72, 2.25],
      offsets: [-1.8, 0, 1.8],
      bank: { offsets: [-7, -4, 4, 7], mults: [1.16, 1.72] },
      fine: { top: 10, offsets: [-0.6, -0.3, 0, 0.3, 0.6], mults: [0.94, 0.97, 1.0, 1.03, 1.06], budgetMs: 110 },
      noiseA: 0.05, noiseP: 0.004, second: 0,
      budgetMs: 260, coarseDt: 1 / 50, coarseSub: 4,
    },
  };
  // 게임과 동일한 정밀 물리(1/120 s × 8 서브스텝 = 1/960)
  const EXACT = { dt: C.STEP, sub: C.SUBSTEPS };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /** 점 p 에서 선분 a–b 까지의 거리 (위협 경로 차단 판정용) */
  function segDist(p, a, b) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
  }

  /**
   * 상대가 다음 한 수로 내 돌 하나를 한 번에 떨굴 수 있는 위협도(기하 근사 1-ply).
   * 상대 돌 E 가 내 돌 O 를 밀어 장외로 보내는 경로가 뚫려 있고 대부분의 힘으로 닿으면 위협.
   */
  function threatAfter(ownPos, oppPos, posts) {
    let threat = 0;
    for (let j = 0; j < oppPos.length; j++) {
      const e = oppPos[j];
      for (let i = 0; i < ownPos.length; i++) {
        const o = ownPos[i];
        let dx = o.x - e.x, dy = o.y - e.y;
        const d = Math.hypot(dx, dy);
        if (d < 1 || d > 780) continue;
        const ux = dx / d, uy = dy / d;
        let tExit = Infinity;
        if (ux > 1e-6) tExit = Math.min(tExit, (C.HALF - o.x) / ux);
        else if (ux < -1e-6) tExit = Math.min(tExit, (-C.HALF - o.x) / ux);
        if (uy > 1e-6) tExit = Math.min(tExit, (C.HALF - o.y) / uy);
        else if (uy < -1e-6) tExit = Math.min(tExit, (-C.HALF - o.y) / uy);
        if (!(tExit < 130)) continue;
        // 상대 돌이 닿을 수 있는 거리인가 (마찰 감속)
        const reach = Math.sqrt(2 * C.FRICTION * Math.max(8, d - 2 * C.STONE_R));
        if (reach > C.V_MAX * 0.98) continue;
        // 경로 차단 검사: 다른 돌·기둥이 E→O 직선을 막고 있으면 위협 아님
        let blocked = false;
        for (let k = 0; k < oppPos.length && !blocked; k++) {
          if (k !== j && segDist(oppPos[k], e, o) < 2 * C.STONE_R * 0.92) blocked = true;
        }
        for (let k = 0; k < ownPos.length && !blocked; k++) {
          if (k !== i && segDist(ownPos[k], e, o) < 2 * C.STONE_R * 0.92) blocked = true;
        }
        for (let k = 0; posts && k < posts.length && !blocked; k++) {
          if (segDist(posts[k], e, o) < C.STONE_R + posts[k].r) blocked = true;
        }
        if (blocked) continue;
        const nearEdge = 1 - tExit / 130;
        const close = 1 - clamp((d - 2 * C.STONE_R) / 460, 0, 1);
        threat += nearEdge * (0.35 + 0.65 * close);
      }
    }
    return threat;
  }

  /** 시뮬레이션 결과 평가 점수 (높을수록 좋다) */
  function evaluate(res, side, orig, posts) {
    const sim = res.stones;
    let ownOff = 0, oppOff = 0, ownAlive = 0, oppAlive = 0;
    let pressOpp = 0, safeOwn = 0, dispOpp = 0;
    const ownPos = [], oppPos = [];
    for (let i = 0; i < sim.length; i++) {
      const s = sim[i];
      const own = s.side === side;
      if (!s.onBoard || s.falling || s.out) { if (own) ownOff++; else oppOff++; continue; }
      if (own) ownAlive++; else oppAlive++;
      const gap = C.HALF - Math.max(Math.abs(s.x), Math.abs(s.y)) - s.r;
      if (own) {
        ownPos.push(s);
        // 내 돌 안전: 가장자리에서 멀수록 좋다 (최대 180)
        safeOwn += clamp(gap / 180, 0, 1);
      } else {
        oppPos.push(s);
        // 상대 돌을 가장자리로 몰아낸 정도
        const pr = clamp(1 - gap / 180, 0, 1);
        pressOpp += pr + pr * pr;
        const o = orig && orig[i];
        if (o) dispOpp += Math.min(160, Math.hypot(s.x - o.x, s.y - o.y)) / 160;
      }
    }
    // 종결 상태: 승리 최우선, 자멸·동반 낙하(무승부)는 크게 회피
    if (oppAlive === 0 && ownAlive === 0) return -60000 + (orig ? -ownOff * 10 : 0);
    if (oppAlive === 0) return 100000;
    if (ownAlive === 0) return -100000;

    let score = 0;
    score += oppOff * 5000;
    score -= ownOff * 16000;
    score += pressOpp * 260;
    score += safeOwn * 110;
    score += dispOpp * 60;
    if (!res.hit) score -= 180;
    else score += 50 + Math.max(0, (res.hits || 1) - 1) * 70;   // 연쇄 충돌 보너스
    score -= threatAfter(ownPos, oppPos, posts) * 320;
    return score;
  }

  function powerForSpeed(v) {
    return clamp((v - C.V_MIN) / (C.V_MAX - C.V_MIN), 0.05, 1);
  }

  /** 각 (내 돌, 상대 돌) 쌍에서 직접 조준 + 가장자리로 몰기(고스트볼) 조준선을 만든다. */
  function baseAims(sx, sy, e, aimsCount) {
    const out = [];
    const dx = e.x - sx, dy = e.y - sy;
    const d0 = Math.hypot(dx, dy);
    if (d0 < 1e-6) return out;
    out.push({ angle: Math.atan2(dy, dx), L: Math.max(8, d0 - 2 * C.STONE_R) });
    if (aimsCount <= 1) return out;
    // 상대 돌에서 가장 가까운 가장자리 방향부터 (동→서→남→북 순, 거리순)
    const dirs = [
      { x: e.x >= 0 ? 1 : -1, y: 0, g: C.HALF - Math.abs(e.x) },
      { x: 0, y: e.y >= 0 ? 1 : -1, g: C.HALF - Math.abs(e.y) },
      { x: e.x >= 0 ? -1 : 1, y: 0, g: C.HALF - Math.abs(e.x) },
      { x: 0, y: e.y >= 0 ? -1 : 1, g: C.HALF - Math.abs(e.y) },
    ].sort(function (a, b) { return a.g - b.g; });
    for (let k = 0; k < dirs.length && out.length < aimsCount; k++) {
      const d = dirs[k];
      // 고스트볼: 상대 돌이 d 방향으로 밀리도록, 내 돌 중심이 닿아야 할 자리 C = E − d·2R
      const cx = e.x - d.x * 2 * C.STONE_R, cy = e.y - d.y * 2 * C.STONE_R;
      const vx = cx - sx, vy = cy - sy;
      if (vx * d.x + vy * d.y <= 4) continue;   // 내 돌이 바깥쪽에 있어 정면 충돌이 됨 → 건너뜀
      const L = Math.hypot(vx, vy);
      if (L < 4) continue;
      out.push({ angle: Math.atan2(vy, vx), L: L });
    }
    return out;
  }

  function chooseShot(game, diffName) {
    const cfg = DIFF[diffName] || DIFF.normal;
    const t0 = now();
    const side = game.aiSide || 'white';
    const all = game.stones;
    const posts = game.posts || [];
    const onBoard = [], origIdx = [];
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      if (s.onBoard) { onBoard.push(s); origIdx.push(i); }
    }
    const own = [], enemies = [];
    for (let k = 0; k < onBoard.length; k++) {
      if (onBoard[k].side === side) own.push(k); else enemies.push(k);
    }
    if (!own.length || !enemies.length) return null;

    // 내 돌마다 가장 가까운 상대까지의 거리 → 가까운 돌부터 cfg.shooters 개
    const ownInfo = own.map(function (k) {
      let dmin = Infinity;
      for (let i = 0; i < enemies.length; i++) {
        const e = onBoard[enemies[i]];
        const d = Math.hypot(e.x - onBoard[k].x, e.y - onBoard[k].y);
        if (d < dmin) dmin = d;
      }
      return { k: k, dmin: dmin };
    }).sort(function (a, b) { return a.dmin - b.dmin; }).slice(0, cfg.shooters);

    // ── 후보 생성기: 1차 Coarse ──
    const cands = [];
    const seen = {};
    function add(k, angle, power) {
      power = clamp(power, 0.05, 1);
      const key = k + '|' + Math.round(angle * 4000) + '|' + Math.round(power * 1000);
      if (seen[key]) return;
      seen[key] = 1;
      cands.push({ k: k, angle: angle, power: power });
    }
    for (let oi = 0; oi < ownInfo.length; oi++) {
      const k = ownInfo[oi].k;
      const s = onBoard[k];
      const tgts = enemies.map(function (e) {
        const es = onBoard[e];
        return { e: e, d: Math.hypot(es.x - s.x, es.y - s.y) };
      }).sort(function (a, b) { return a.d - b.d; }).slice(0, cfg.targets);
      for (let ti = 0; ti < tgts.length; ti++) {
        const e = onBoard[tgts[ti].e];
        const aims = baseAims(s.x, s.y, e, cfg.aims);
        for (let a = 0; a < aims.length; a++) {
          const vNeed = Math.sqrt(2 * C.FRICTION * Math.max(8, aims[a].L));
          for (let o = 0; o < cfg.offsets.length; o++) {
            const ang = aims[a].angle + cfg.offsets[o] * DEG;
            for (let p = 0; p < cfg.powers.length; p++) {
              add(k, ang, powerForSpeed(vNeed * cfg.powers[p]));
            }
          }
          // 어려움: 빗겨치기·기둥/쿠션 반동을 노리는 넓은 각도 오프셋
          if (cfg.bank) {
            for (let o = 0; o < cfg.bank.offsets.length; o++) {
              const ang = aims[a].angle + cfg.bank.offsets[o] * DEG;
              for (let p = 0; p < cfg.bank.mults.length; p++) {
                add(k, ang, powerForSpeed(vNeed * cfg.bank.mults[p]));
              }
            }
          }
        }
      }
    }
    if (!cands.length) return null;

    const fineBudget = cfg.fine ? cfg.fine.budgetMs : 0;
    const coarseDeadline = t0 + Math.max(10, cfg.budgetMs - fineBudget);
    let evaluated = 0;
    const scored = [];   // coarse 상위 후보
    const COARSE = { maxTime: 4.5, dt: cfg.coarseDt, sub: cfg.coarseSub };

    for (let i = 0; i < cands.length; i++) {
      if (i >= 12 && now() > coarseDeadline) break;
      const c = cands[i];
      const res = P.simulate(onBoard, posts, c.k, c.angle, c.power, COARSE);
      if (!res) continue;
      evaluated++;
      let ownLost = 0;
      for (let q = 0; q < res.stones.length; q++) {
        const st = res.stones[q];
        if (st.side === side && (!st.onBoard || st.falling || st.out)) ownLost++;
      }
      const sc = evaluate(res, side, onBoard, posts);
      scored.push({ k: c.k, angle: c.angle, power: c.power, score: sc, ownLost: ownLost, exact: false });
    }
    if (!scored.length) return null;

    scored.sort(function (a, b) { return b.score - a.score; });

    // ── 2차 Fine: 유망 후보의 각도·파워를 게임과 동일한 정밀 물리로 미세 조정 ──
    let fineResults = [];
    if (cfg.fine) {
      const F = cfg.fine;
      const fineDeadline = t0 + cfg.budgetMs;
      const top = scored.slice(0, F.top);
      const EXACTOPTS = { maxTime: 5, dt: EXACT.dt, sub: EXACT.sub };
      for (let i = 0; i < top.length; i++) {
        if (fineResults.length > 0 && now() > fineDeadline) break;
        const c = top[i];
        for (let o = 0; o < F.offsets.length; o++) {
          const ang = c.angle + F.offsets[o] * DEG;
          for (let m = 0; m < F.mults.length; m++) {
            if (fineResults.length > 0 && now() > fineDeadline) break;
            const pw = clamp(c.power * F.mults[m], 0.05, 1);
            const res = P.simulate(onBoard, posts, c.k, ang, pw, EXACTOPTS);
            if (!res) continue;
            evaluated++;
            let ownLost = 0;
            for (let q = 0; q < res.stones.length; q++) {
              const st = res.stones[q];
              if (st.side === side && (!st.onBoard || st.falling || st.out)) ownLost++;
            }
            fineResults.push({ k: c.k, angle: ang, power: pw, score: evaluate(res, side, onBoard, posts), ownLost: ownLost, exact: true });
          }
        }
      }
    }
    // 정밀 평가가 있으면 정밀 결과만으로, 없으면(쉬움·시간 초과) coarse 결과로 고른다.
    const pool0 = fineResults.length ? fineResults : scored;
    // 자멸 방지: 내 돌이 떨어지는 후보는 정말 불가피할 때만 고른다
    const safe = pool0.filter(function (x) { return x.ownLost === 0; });
    const pool = (safe.length ? safe : pool0).slice().sort(function (a, b) { return b.score - a.score; });
    let pick = pool[0];

    if (cfg.second > 0 && pool.length > 1 && Math.random() < cfg.second) pick = pool[1];

    // 난이도별 조준 오차 (쉬움만 의미 있는 수준, 어려움은 거의 없음)
    let na = (Math.random() * 2 - 1) * cfg.noiseA * DEG;
    let np = 1 + (Math.random() * 2 - 1) * cfg.noiseP;
    // 자멸 방지 재검증: 오차를 섞은 최종 샷이 내 돌을 떨어뜨리면(정밀 물리) 오차를 빼고 그대로 쏜다.
    if (pick.ownLost === 0 && (cfg.noiseA > 0 || cfg.noiseP > 0)) {
      const res = P.simulate(onBoard, posts, pick.k, pick.angle + na, clamp(pick.power * np, 0.05, 1),
        { maxTime: 5, dt: EXACT.dt, sub: EXACT.sub });
      if (res) {
        for (let q = 0; q < res.stones.length; q++) {
          const st = res.stones[q];
          if (st.side === side && (!st.onBoard || st.falling || st.out)) { na = 0; np = 1; break; }
        }
      }
    }
    return {
      stoneId: all[origIdx[pick.k]].id,
      angle: pick.angle + na,
      power: clamp(pick.power * np, 0.05, 1),
      score: pick.score,
      evaluated: evaluated,
    };
  }

  root.AlkkagiAI = { chooseShot: chooseShot, evaluate: evaluate, DIFF: DIFF };
})(typeof globalThis !== 'undefined' ? globalThis : this);
