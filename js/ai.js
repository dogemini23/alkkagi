/* ⚫⚪ 알까기 — 컴퓨터 대전 AI (쉬움 / 보통 / 어려움)
 *  실제 물리 시뮬레이션(Physics.simulate)으로 후보 샷을 모두 돌려 보고,
 *  "상대 돌 장외 +, 내 돌 장외 −, 상대 돌을 가장자리로 몰기 +" 점수로 고른다.
 *  난이도에 따라 후보 수와 조준 오차(각도/파워 노이즈)를 조절한다.
 */
(function (root) {
  'use strict';

  const P = root.AlkkagiPhysics;
  const C = P.CONST;
  const DEG = Math.PI / 180;

  const DIFF = {
    easy: {
      label: '쉬움',
      shooters: 2, targets: 2,
      powers: [1.06, 1.34],
      offsets: [0],
      noiseA: 5.5, noiseP: 0.10, second: 0.45,
    },
    normal: {
      label: '보통',
      shooters: 3, targets: 3,
      powers: [1.10, 1.30, 1.55],
      offsets: [-2.0, 0, 2.0],
      noiseA: 2.3, noiseP: 0.05, second: 0.0,
    },
    hard: {
      label: '어려움',
      shooters: 4, targets: 3,
      powers: [1.04, 1.20, 1.45, 1.85],
      offsets: [-2.4, -1.2, 0, 1.2, 2.4],
      noiseA: 0.7, noiseP: 0.02, second: 0.0,
    },
  };

  function evaluate(res, side) {
    const sim = res.stones;
    let oppOff = 0, ownOff = 0, dangerOpp = 0, dangerOwn = 0;
    for (let i = 0; i < sim.length; i++) {
      const s = sim[i];
      const off = !s.onBoard || s.falling || s.out;
      const own = s.side === side;
      if (off) { if (own) ownOff++; else oppOff++; continue; }
      const gap = C.HALF - Math.max(Math.abs(s.x), Math.abs(s.y)) - s.r;
      const danger = Math.max(0, Math.min(1, 1 - gap / 260));
      const d2 = danger * danger;
      if (own) dangerOwn += d2; else dangerOpp += d2;
    }
    let score = oppOff * 1000 - ownOff * 1400;
    score += dangerOpp * 120 - dangerOwn * 150;
    if (!res.hit) score -= 90; else score += 25;
    return score;
  }

  function chooseShot(game, diffName) {
    const cfg = DIFF[diffName] || DIFF.normal;
    const side = game.aiSide || 'white';
    const all = game.stones;
    const onBoard = [];
    const origIdx = [];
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

    const cands = [];
    for (let oi = 0; oi < ownInfo.length; oi++) {
      const k = ownInfo[oi].k;
      const s = onBoard[k];
      const tgts = enemies.map(function (e) {
        const es = onBoard[e];
        return { e: e, d: Math.hypot(es.x - s.x, es.y - s.y) };
      }).sort(function (a, b) { return a.d - b.d; }).slice(0, cfg.targets);

      for (let ti = 0; ti < tgts.length; ti++) {
        const t = onBoard[tgts[ti].e];
        const base = Math.atan2(t.y - s.y, t.x - s.x);
        const travel = Math.max(8, Math.hypot(t.x - s.x, t.y - s.y) - 2 * C.STONE_R);
        const vNeed = Math.sqrt(2 * C.FRICTION * travel);
        for (let pi = 0; pi < cfg.powers.length; pi++) {
          let power = (vNeed * cfg.powers[pi] - C.V_MIN) / (C.V_MAX - C.V_MIN);
          power = Math.max(0.04, Math.min(1, power));
          for (let ai = 0; ai < cfg.offsets.length; ai++) {
            cands.push({ k: k, angle: base + cfg.offsets[ai] * DEG, power: power });
          }
        }
      }
    }

    let best = null, second = null;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      const res = P.simulate(onBoard, game.posts || [], c.k, c.angle, c.power, { maxTime: 5 });
      if (!res) continue;
      const sc = evaluate(res, side) + Math.random() * 1.5;
      const cand = { k: c.k, angle: c.angle, power: c.power, score: sc };
      if (!best || sc > best.score) { second = best; best = cand; }
      else if (!second || sc > second.score) { second = cand; }
    }
    if (!best) return null;

    let pick = best;
    if (cfg.second > 0 && second && Math.random() < cfg.second) pick = second;

    // 난이도별 조준 오차
    const na = (Math.random() * 2 - 1) * cfg.noiseA * DEG;
    const np = 1 + (Math.random() * 2 - 1) * cfg.noiseP;
    return {
      stoneId: all[origIdx[pick.k]].id,
      angle: pick.angle + na,
      power: Math.max(0.05, Math.min(1, pick.power * np)),
      score: pick.score,
      evaluated: cands.length,
    };
  }

  root.AlkkagiAI = { chooseShot: chooseShot, evaluate: evaluate, DIFF: DIFF };
})(typeof globalThis !== 'undefined' ? globalThis : this);
