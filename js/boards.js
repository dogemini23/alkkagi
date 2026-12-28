/* ⚫⚪ 알까기 — 바둑판 3종 구성
 *  그리드 인덱스 i, j (0..18) → 월드 좌표 ((i-9)*48, (j-9)*48)
 *  모든 배치는 180° 회전 대칭(흑↔백)이라 양쪽 조건이 공정하다.
 */
(function (root) {
  'use strict';

  const SP = 48; // 줄 간격
  function g(i, j) { return { x: (i - 9) * SP, y: (j - 9) * SP }; }

  function expand(def) {
    return def.stones.map(function (s) {
      const p = g(s.i, s.j);
      return { side: s.side, x: p.x, y: p.y };
    });
  }

  const DEFS = {
    classic: {
      id: 'classic',
      name: '클래식 19줄',
      short: '클래식',
      tag: '5 : 5 대칭 배치',
      desc: '가장 기본이자 정석. 좌우에 5개씩 마주 본 대칭 진형으로, 한 수의 각도가 그대로 승부가 됩니다.',
      lines: 19,
      posts: [],
      stones: [
        { side: 'black', i: 4, j: 9 }, { side: 'black', i: 5, j: 7 }, { side: 'black', i: 5, j: 11 },
        { side: 'black', i: 6, j: 8 }, { side: 'black', i: 6, j: 10 },
        { side: 'white', i: 14, j: 9 }, { side: 'white', i: 13, j: 11 }, { side: 'white', i: 13, j: 7 },
        { side: 'white', i: 12, j: 10 }, { side: 'white', i: 12, j: 8 },
      ],
    },
    bamboo: {
      id: 'bamboo',
      name: '대나무 정원',
      short: '대나무',
      tag: '장애물 2개 · 6 : 6',
      desc: '중앙에 단단한 대나무 기둥 두 개가 서 있습니다. 기둥을 튕겨 각도를 꺾거나, 그늘에 숨은 돌을 노려 보세요.',
      lines: 19,
      posts: [{ x: 0, y: -144, r: 34 }, { x: 0, y: 144, r: 34 }],
      stones: [
        { side: 'black', i: 4, j: 9 }, { side: 'black', i: 5, j: 7 }, { side: 'black', i: 5, j: 11 },
        { side: 'black', i: 6, j: 8 }, { side: 'black', i: 6, j: 10 }, { side: 'black', i: 7, j: 9 },
        { side: 'white', i: 14, j: 9 }, { side: 'white', i: 13, j: 11 }, { side: 'white', i: 13, j: 7 },
        { side: 'white', i: 12, j: 10 }, { side: 'white', i: 12, j: 8 }, { side: 'white', i: 11, j: 9 },
      ],
    },
    triangle: {
      id: 'triangle',
      name: '삼각 대치',
      short: '삼각',
      tag: '7 : 7 정밀 대형',
      desc: '양쪽 7개 돌이 쇄기처럼 마주 선 대형전. 중앙 한 점을 뚫으면 무더기로 밀려나는 한 방의 쾌감을 노리세요.',
      lines: 19,
      posts: [],
      stones: [
        { side: 'black', i: 6, j: 9 }, { side: 'black', i: 5, j: 8 }, { side: 'black', i: 5, j: 10 },
        { side: 'black', i: 4, j: 7 }, { side: 'black', i: 4, j: 9 }, { side: 'black', i: 4, j: 11 },
        { side: 'black', i: 3, j: 9 },
        { side: 'white', i: 12, j: 9 }, { side: 'white', i: 13, j: 10 }, { side: 'white', i: 13, j: 8 },
        { side: 'white', i: 14, j: 11 }, { side: 'white', i: 14, j: 9 }, { side: 'white', i: 14, j: 7 },
        { side: 'white', i: 15, j: 9 },
      ],
    },
  };

  const BOARDS = {};
  Object.keys(DEFS).forEach(function (k) {
    const d = DEFS[k];
    BOARDS[k] = {
      id: d.id, name: d.name, short: d.short, tag: d.tag, desc: d.desc,
      lines: d.lines,
      posts: d.posts.map(function (p) { return { x: p.x, y: p.y, r: p.r }; }),
      stones: expand(d),
    };
  });

  const ORDER = ['classic', 'bamboo', 'triangle'];

  root.AlkkagiBoards = { DEFS: BOARDS, ORDER: ORDER, SP: SP };
})(typeof globalThis !== 'undefined' ? globalThis : this);
