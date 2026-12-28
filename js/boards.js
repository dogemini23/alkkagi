/* ⚫⚪ 알까기 — 바둑판 6종 프리셋 + 직접 배치(클래식 19줄)
 *  그리드 인덱스 i, j (0..18) → 월드 좌표 ((i-9)*48, (j-9)*48)
 *  모든 프리셋 배치는 180° 회전 대칭(흑↔백)이라 양쪽 조건이 공정하다.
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

  const CLASSIC_STONES = [
    { side: 'black', i: 4, j: 9 }, { side: 'black', i: 5, j: 7 }, { side: 'black', i: 5, j: 11 },
    { side: 'black', i: 6, j: 8 }, { side: 'black', i: 6, j: 10 },
    { side: 'white', i: 14, j: 9 }, { side: 'white', i: 13, j: 11 }, { side: 'white', i: 13, j: 7 },
    { side: 'white', i: 12, j: 10 }, { side: 'white', i: 12, j: 8 },
  ];

  const DEFS = {
    classic: {
      id: 'classic',
      name: '클래식 19줄',
      short: '클래식',
      tag: '5 : 5 대칭 배치',
      desc: '가장 기본이자 정석. 좌우에 5개씩 마주 본 대칭 진형으로, 한 수의 각도가 그대로 승부가 됩니다.',
      lines: 19,
      posts: [],
      stones: CLASSIC_STONES,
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
    frontline: {
      id: 'frontline',
      name: '전면 일자',
      short: '일자',
      tag: '7 : 7 일자 대치',
      desc: '양쪽 7개 돌이 나란히 긴 일자 진형으로 마주 봅니다. 정면 돌파와 연쇄 샷이 짜릿한 한 판입니다.',
      lines: 19,
      posts: [],
      stones: [
        { side: 'black', i: 5, j: 3 }, { side: 'black', i: 5, j: 5 }, { side: 'black', i: 5, j: 7 },
        { side: 'black', i: 5, j: 9 }, { side: 'black', i: 5, j: 11 }, { side: 'black', i: 5, j: 13 },
        { side: 'black', i: 5, j: 15 },
        { side: 'white', i: 13, j: 15 }, { side: 'white', i: 13, j: 13 }, { side: 'white', i: 13, j: 11 },
        { side: 'white', i: 13, j: 9 }, { side: 'white', i: 13, j: 7 }, { side: 'white', i: 13, j: 5 },
        { side: 'white', i: 13, j: 3 },
      ],
    },
    cross: {
      id: 'cross',
      name: '십자 진영',
      short: '십자',
      tag: '7 : 7 십자 대형',
      desc: '중앙으로 뻗은 십자(+) 대형. 대각선 각도 싸움과 측면 돌파가 살아나는 판입니다.',
      lines: 19,
      posts: [],
      stones: [
        { side: 'black', i: 3, j: 9 }, { side: 'black', i: 4, j: 9 }, { side: 'black', i: 5, j: 9 },
        { side: 'black', i: 6, j: 9 }, { side: 'black', i: 7, j: 9 },
        { side: 'black', i: 5, j: 7 }, { side: 'black', i: 5, j: 11 },
        { side: 'white', i: 15, j: 9 }, { side: 'white', i: 14, j: 9 }, { side: 'white', i: 13, j: 9 },
        { side: 'white', i: 12, j: 9 }, { side: 'white', i: 11, j: 9 },
        { side: 'white', i: 13, j: 11 }, { side: 'white', i: 13, j: 7 },
      ],
    },
    fortress: {
      id: 'fortress',
      name: '성곽 방어',
      short: '성곽',
      tag: '기둥 4개 · 6 : 6',
      desc: '중앙 네 기둥과 전면 수호석이 성곽처럼 진을 지킵니다. 기둥 사이 빈틈을 뚫거나 기둥을 튕겨 각도를 꺾어 보세요.',
      lines: 19,
      posts: [{ x: -96, y: -96, r: 30 }, { x: 96, y: -96, r: 30 }, { x: -96, y: 96, r: 30 }, { x: 96, y: 96, r: 30 }],
      stones: [
        { side: 'black', i: 4, j: 8 }, { side: 'black', i: 4, j: 10 },
        { side: 'black', i: 5, j: 7 }, { side: 'black', i: 5, j: 9 }, { side: 'black', i: 5, j: 11 },
        { side: 'black', i: 7, j: 9 },
        { side: 'white', i: 14, j: 10 }, { side: 'white', i: 14, j: 8 },
        { side: 'white', i: 13, j: 11 }, { side: 'white', i: 13, j: 9 }, { side: 'white', i: 13, j: 7 },
        { side: 'white', i: 11, j: 9 },
      ],
    },
    /* 직접 배치: 클래식 19줄 바둑판 위 사용자 배치 (기본값은 클래식 5:5) */
    custom: {
      id: 'custom',
      name: '직접 배치',
      short: '직접',
      tag: '클래식 19줄 · 자유 배치',
      desc: '클래식 19줄 바둑판에 흑·백 돌을 원하는 교차점에 직접 놓아 나만의 대국을 만듭니다. 180° 대칭 자동 배치로 공정하게도, 자유롭게도 배치할 수 있습니다.',
      lines: 19,
      posts: [],
      stones: CLASSIC_STONES,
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

  const ORDER = ['classic', 'bamboo', 'triangle', 'frontline', 'cross', 'fortress'];
  const CUSTOM_ID = 'custom';

  root.AlkkagiBoards = { DEFS: BOARDS, ORDER: ORDER, CUSTOM_ID: CUSTOM_ID, SP: SP, CLASSIC_STONES: CLASSIC_STONES };
})(typeof globalThis !== 'undefined' ? globalThis : this);
