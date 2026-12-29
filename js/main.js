/* ⚫⚪ 알까기 — 앱 진입점: 화면 전환, 입력(새총 드래그), HUD, 오디오 연동, 온라인 글루 */
(function () {
  'use strict';

  const P = window.AlkkagiPhysics;
  const C = P.CONST;
  const BOARDS = window.AlkkagiBoards;
  const DEFS = BOARDS.DEFS;
  const ORDER = BOARDS.ORDER;
  const CUSTOM_ID = BOARDS.CUSTOM_ID || 'custom';
  const SP = BOARDS.SP || 48;
  const T = window.AlkkagiTextures;
  const Sfx = window.AlkkagiAudio;
  const AI = window.AlkkagiAI;
  const Game = window.AlkkagiGame;
  const Renderer = window.AlkkagiRenderer;
  const Online = window.AlkkagiOnline;

  const $ = function (id) { return document.getElementById(id); };
  const canvas = $('stage');
  const renderer = new Renderer(canvas);
  const TAU = Math.PI * 2;

  /* ════════════════ 저장소 (설정 + 전적 + 직접 배치) ════════════════ */
  const STORE_KEY = 'alkkagi.v1';
  const settings = {
    mode: 'local',        // 'local' | 'online' | 'ai'
    difficulty: 'normal',
    board: 'classic',
    timer: 0,             // 0 | 15 | 20
    f2f: window.innerWidth < 860,
    customSym: true,      // 직접 배치 180° 대칭 자동 배치
  };
  const record = { blackWins: 0, whiteWins: 0, draws: 0 };

  function classicCustomStones() {
    return DEFS.classic.stones.map(function (s) {
      return { side: s.side, i: Math.round(s.x / SP + 9), j: Math.round(s.y / SP + 9) };
    });
  }

  /** 직접 배치 돌 목록을 19×19 교차점 {side,i,j} 로 정리 (범위·중복·색별 1~12개 검증) */
  function gridFromList(list) {
    if (!Array.isArray(list)) return null;
    const out = [], seen = {};
    let nb = 0, nw = 0;
    for (let k = 0; k < list.length; k++) {
      const s = list[k];
      if (!s) continue;
      const side = s.side === 'black' ? 'black' : (s.side === 'white' ? 'white' : null);
      if (!side) continue;
      let i, j;
      if (Number.isInteger(s.i) && Number.isInteger(s.j)) { i = s.i; j = s.j; }
      else if (typeof s.x === 'number' && typeof s.y === 'number') {
        i = Math.round(s.x / SP + 9); j = Math.round(s.y / SP + 9);
      } else continue;
      if (!(i >= 0 && i <= 18 && j >= 0 && j <= 18)) continue;
      const key = i + ',' + j;
      if (seen[key]) continue;
      if (side === 'black') { if (nb >= 12) continue; nb++; } else { if (nw >= 12) continue; nw++; }
      seen[key] = 1;
      out.push({ side: side, i: i, j: j });
    }
    if (nb < 1 || nw < 1) return null;
    return out;
  }

  function cloneStones(list) {
    return (list || []).map(function (s) { return { side: s.side, i: s.i, j: s.j }; });
  }

  let customStones = classicCustomStones(); // 마지막으로 저장된 유효한 직접 배치

  (function loadStore() {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data && data.settings) {
        const s = data.settings;
        if (s.mode === 'local' || s.mode === 'online' || s.mode === 'ai') settings.mode = s.mode;
        if (AI.DIFF[s.difficulty]) settings.difficulty = s.difficulty;
        if (DEFS[s.board]) settings.board = s.board;
        if (s.timer === 0 || s.timer === 15 || s.timer === 20) settings.timer = s.timer;
        if (typeof s.f2f === 'boolean') settings.f2f = s.f2f;
        if (typeof s.customSym === 'boolean') settings.customSym = s.customSym;
      }
      if (data && data.record) {
        record.blackWins = Math.max(0, data.record.blackWins | 0);
        record.whiteWins = Math.max(0, data.record.whiteWins | 0);
        record.draws = Math.max(0, data.record.draws | 0);
      }
      const cs = gridFromList(data && data.customStones);
      if (cs) customStones = cs;
    } catch (e) { /* noop */ }
  })();

  function saveStore() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify({
        settings: settings, record: record, customStones: customStones,
      }));
    } catch (e) {}
  }

  /* ════════════════ 전역 상태 ════════════════ */
  let game = null;           // 현재 대국 (local | ai | online)
  let demo = null;           // 타이틀 배경 (attract)
  let screen = 'title';      // 'title' | 'lobby' | 'join' | 'game' | 'result' | 'placement'
  let placement = null;      // 직접 배치 편집 상태
  let net = null;            // 온라인 Net
  let netRole = null;        // 'host' | 'guest'
  let onlineConfig = null;   // {boardId, timerSec}
  let netWarn = false;

  let drag = null;           // {stoneId, pointerId, client:{x,y}, down:{x,y}, moved, lastSeen}
  const canvasPointers = new Map(); // 캔버스에서 시작해 아직 눌려 있는 포인터: pointerId -> {x, y, type, seen, armed}
  const TOUCH_PICK_PX = 32;      // 터치 최소 잡기 반경(화면 px) — 작은 판에서도 손끝으로 돌을 잡을 수 있게
  const DRAG_SLOP_PX = 5;        // 이보다 적게 움직였다 놓으면 '탭'으로 보고 조준 취소(오발사 방지)
  const POINTER_STALE_MS = 1500; // 이 시간 넘게 소식 없는 포인터는 유실된 것으로 본다
  let hitstopUntil = 0;
  let toastTimer = 0;
  let lastTime = performance.now();
  let hudAcc = 0;
  let snapAcc = 0;
  let clockAcc = 0;
  let lastPipsSig = '';
  let lastHudSig = '';
  let noticeAction = null;

  /* ════════════════ 화면 전환 ════════════════ */
  function makeDemo() {
    return new Game({
      mode: 'attract', boardId: settings.board,
      customStones: settings.board === CUSTOM_ID ? cloneStones(customStones) : null,
    });
  }

  function setScreen(name) {
    const wasPlacement = screen === 'placement';
    canvasPointers.clear();
    screen = name;
    document.body.dataset.screen = name;
    $('screen-title').classList.toggle('hidden', name !== 'title');
    $('screen-lobby').classList.toggle('hidden', name !== 'lobby');
    $('screen-join').classList.toggle('hidden', name !== 'join');
    $('screen-result').classList.toggle('hidden', name !== 'result');
    $('placement-ui').classList.toggle('hidden', name !== 'placement');
    if (name === 'title' || name === 'lobby' || name === 'join') {
      hideToast();
      if (!demo) demo = makeDemo();
    }
    if (wasPlacement !== (name === 'placement')) resizeRenderer();
  }

  /* ════════════════ 토스트 / 모달 ════════════════ */
  function showToast(t) {
    const el = $('toast');
    el.className = 'show ' + (t.kind || '');
    $('toast-title').textContent = t.title || '';
    $('toast-sub').textContent = t.sub || '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, t.kind === 'kill' ? 1750 : 1550);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    const el = $('toast');
    if (el) el.classList.remove('show');
    setTimeout(function () {
      if (el && !el.classList.contains('show')) {
        $('toast-title').textContent = '';
        $('toast-sub').textContent = '';
      }
    }, 300);
  }

  function openRules() { $('modal-rules').classList.remove('hidden'); }
  function closeRules() { $('modal-rules').classList.add('hidden'); }

  function showNotice(title, text, onTitle) {
    $('notice-title').textContent = title;
    $('notice-text').textContent = text;
    noticeAction = onTitle || null;
    $('modal-notice').classList.remove('hidden');
  }
  function hideNotice() { $('modal-notice').classList.add('hidden'); noticeAction = null; }

  /* ════════════════ 온라인 도우미 ════════════════ */
  function isOnlineHost() { return netRole === 'host' && !!net && !net.closed; }
  function isOnlineGuest() { return netRole === 'guest' && !!net && !net.closed; }
  function sendNet(msg) { if (net && !net.closed) net.send(msg); }

  function closeNet() {
    if (!net) return;
    const n = net;
    net = null;
    if (n.handlers) {
      n.handlers.onClose = null; n.handlers.onMessage = null; n.handlers.onStatus = null;
      n.handlers.onError = null; n.handlers.onOpen = null; n.handlers.onTransport = null; n.handlers.onCode = null;
    }
    try { n.close(); } catch (e) {}
  }

  function sendSnap() { if (isOnlineHost() && game) sendNet(Object.assign({ t: 'snap' }, game.snapshot())); }
  function sendClock() { if (isOnlineHost() && game) sendNet(Object.assign({ t: 'clock' }, game.clock(), { ai: null })); }

  function parseOnlineConfig(cfg) {
    const boardId = (cfg && DEFS[cfg.boardId]) ? cfg.boardId : 'classic';
    let stones = null;
    if (boardId === CUSTOM_ID) {
      stones = gridFromList(cfg && cfg.customStones) || classicCustomStones();
    }
    return { boardId: boardId, timerSec: (cfg && cfg.timerSec) || 0, customStones: stones };
  }

  function sameStoneList(a, b) {
    if (!a && !b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i], y = b[i];
      if (!x || !y || x.side !== y.side) return false;
      const xi = x.i != null ? x.i : Math.round(x.x / SP + 9), xj = x.j != null ? x.j : Math.round(x.y / SP + 9);
      const yi = y.i != null ? y.i : Math.round(y.x / SP + 9), yj = y.j != null ? y.j : Math.round(y.y / SP + 9);
      if (xi !== yi || xj !== yj) return false;
    }
    return true;
  }

  function onlineConfigLabel(cfg) {
    const timerText = cfg.timerSec ? cfg.timerSec + '초' : '없음';
    if (cfg.boardId === CUSTOM_ID && cfg.customStones) {
      const c = { black: 0, white: 0 };
      cfg.customStones.forEach(function (s) { c[s.side]++; });
      return '직접 배치 · 흑 ' + c.black + ' · 백 ' + c.white + ' · 턴 제한 ' + timerText;
    }
    return DEFS[cfg.boardId].name + ' · 턴 제한 ' + timerText;
  }

  /* ════════════════ 게임 이벤트 (로컬 · AI · 온라인 호스트) ════════════════ */
  function onGameEvent(type, data) {
    switch (type) {
      case 'shot': onShot(data); break;
      case 'hit': onHit(data, true); break;
      case 'fall': onFall(data, true); break;
      case 'toast': showToast(data); break;
      case 'shotEnd': onShotEnd(data); break;
      case 'turn': onTurn(data); break;
      case 'gameOver': onGameOver(data); break;
      case 'aiThink': updateHud(true); break;
      default: break;
    }
  }

  /* 게스트 게임 인스턴스의 이벤트 (요청 전송 + 원격 반영) */
  function onGuestEvent(type, data) {
    if (type === 'netShot') { sendNet({ t: 'shot', stoneId: data.stoneId, angle: data.angle, power: data.power }); return; }
    if (type === 'timeoutRequest') { sendNet({ t: 'timeout' }); return; }
    if (type === 'remoteShot') { onRemoteShot(data); return; }
    if (type === 'shotEnd') { updateHud(true); return; }
    if (type === 'gameOver') { onGameOver(data); return; }
    if (type === 'reset') return;
  }

  function onShot(d) {
    Sfx.unlock();
    Sfx.pick();
    cancelDrag();
    if (isOnlineHost()) {
      sendNet({ t: 'shot', stoneId: d.stoneId, side: d.side, vx: d.vx, vy: d.vy, angle: d.angle, power: d.power, foul: !!d.foul });
      snapAcc = 0;
      sendSnap();
    }
    updateHud(true);
  }

  function applyHitFx(e) {
    const kind = e.b === 'post' ? 'post' : 'stone';
    Sfx.hit(e.speed, kind);
    renderer.addHit(e.x, e.y, e.nx, e.ny, e.speed, kind);
    if (e.speed > 430 && kind !== 'post') {
      const ms = 20 + Math.min(15, (e.speed - 430) / 1000 * 15);
      hitstopUntil = Math.max(hitstopUntil, performance.now() + ms);
    }
  }

  function onHit(e, fromHost) {
    applyHitFx(e);
    if (fromHost && isOnlineHost()) {
      sendNet({
        t: 'ev', kind: 'hit',
        data: { x: Math.round(e.x * 10) / 10, y: Math.round(e.y * 10) / 10, nx: Math.round((e.nx || 0) * 100) / 100, ny: Math.round((e.ny || 0) * 100) / 100, speed: Math.round(e.speed), b: e.b },
      });
    }
  }

  function onFall(e, fromHost) {
    Sfx.fall(e.speed);
    renderer.addFall(e.x, e.y);
    if (fromHost && isOnlineHost()) {
      sendNet({ t: 'ev', kind: 'fall', data: { x: Math.round(e.x), y: Math.round(e.y), speed: Math.round(e.speed) } });
    }
  }

  function onShotEnd(sum) {
    updateHud(true);
    if (isOnlineHost() && !sum.foul) {
      sendNet({
        t: 'ev', kind: 'shotEnd',
        data: {
          by: sum.by, side: sum.side, hits: sum.hits, offs: sum.offs,
          knockedOpp: sum.knockedOpp, selfOff: sum.selfOff, counts: sum.counts,
          foul: !!sum.foul, move: game.moveCount,
        },
      });
    }
    if (isOnlineHost()) { sendSnap(); sendClock(); }
  }

  function onTurn(d) {
    updateHud(true);
    if (isOnlineHost()) { snapAcc = 0; sendSnap(); sendClock(); }
  }

  function onGameOver(info) {
    lastResultInfo = info;
    recordResult(info.winner);
    fillResult(info);
    setScreen('result');
    $('result-wait').hidden = true;
    const kind = info.winner === 'draw' ? 'draw' : (playerWon(info.winner) ? 'win' : 'lose');
    Sfx.win(kind);
    if (isOnlineHost()) {
      sendNet({
        t: 'ev', kind: 'gameOver',
        data: { winner: info.winner, reason: info.reason, counts: info.counts, moves: info.moves, lastShot: info.lastShot },
      });
      sendSnap();
    }
    updateHud(true);
  }
  let lastResultInfo = null;

  function playerWon(winner) {
    if (!game) return false;
    if (winner === 'draw') return false;
    if (game.mode === 'ai') return winner === 'black';
    if (game.mode === 'online') return winner === (netRole === 'host' ? 'black' : 'white');
    return true; // local: 항상 밝은 승리 음
  }

  function recordResult(winner) {
    if (winner === 'black') record.blackWins++;
    else if (winner === 'white') record.whiteWins++;
    else if (winner === 'draw') record.draws++;
    saveStore();
    refreshRecordUi();
  }

  function refreshRecordUi() {
    const text = '흑 ' + record.blackWins + '승 · 백 ' + record.whiteWins + '승 · 무 ' + record.draws;
    const el = $('record-text');
    if (el) el.textContent = text;
  }

  /* ════════════════ 게스트: 원격 메시지 처리 ════════════════ */
  function onRemoteShot(m) {
    Sfx.unlock();
    Sfx.pick();
    cancelDrag();
    updateHud(true);
  }

  function onGuestMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello':
        onlineConfig = parseOnlineConfig(msg.config);
        sendNet({ t: 'ready' });
        break;
      case 'start':
        guestApplyStart(msg);
        break;
      case 'shot':
        if (game) game.remoteShotStart(msg);
        break;
      case 'snap':
        if (game) game.applySnapshot(msg);
        break;
      case 'clock':
        if (game) game.applyClock(msg);
        break;
      case 'ev':
        onGuestEv(msg.kind, msg.data);
        break;
      default:
        break;
    }
  }

  function onGuestEv(kind, data) {
    if (!data) return;
    switch (kind) {
      case 'hit': applyHitFx(data); break;
      case 'fall': Sfx.fall(data.speed); renderer.addFall(data.x, data.y); break;
      case 'toast': showToast(data); break;
      case 'shotEnd': if (game) game.applyRemoteShotEnd(data); updateHud(true); break;
      case 'gameOver': if (game) game.applyRemoteGameOver(data); break;
      default: break;
    }
  }

  function guestApplyStart(msg) {
    onlineConfig = parseOnlineConfig(msg.config);
    const cfgStones = onlineConfig.customStones ? cloneStones(onlineConfig.customStones) : null;
    if (!game || game.mode !== 'online' || game.opts.boardId !== onlineConfig.boardId || game.opts.timerSec !== onlineConfig.timerSec || !sameStoneList(game.opts.customStones, cfgStones)) {
      game = new Game({
        mode: 'online', netRole: 'guest',
        boardId: onlineConfig.boardId, timerSec: onlineConfig.timerSec,
        customStones: cfgStones,
        emit: onGuestEvent,
      });
    } else {
      game.resetRound();
    }
    lastResultInfo = null;
    drag = null;
    renderer.rot = 0; renderer.rotTarget = 0;
    setScreen('game');
    setupHudForGame();
    Sfx.unlock(); Sfx.start();
    updateHud(true);
  }

  /* ════════════════ 호스트: 메시지 처리 & 방 열기 ════════════════ */
  function onHostMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'ready':
        startOnlineHostGame();
        break;
      case 'shot':
        if (game && game.mode === 'online') game.applyRemoteShot(msg.stoneId, msg.angle, msg.power);
        break;
      case 'timeout':
        if (game && game.mode === 'online') game.applyRemoteTimeout('white');
        break;
      case 'rematch':
        if (game && game.phase === 'over') hostStartOnlineRound();
        break;
      default:
        break;
    }
  }

  function startOnlineHostGame() {
    const cfgStones = onlineConfig.customStones ? cloneStones(onlineConfig.customStones) : null;
    if (game && game.mode === 'online' && game.netRole === 'host' && game.opts.boardId === onlineConfig.boardId && game.opts.timerSec === onlineConfig.timerSec && sameStoneList(game.opts.customStones, cfgStones)) {
      game.resetRound();
    } else {
      game = new Game({
        mode: 'online', netRole: 'host',
        boardId: onlineConfig.boardId, timerSec: onlineConfig.timerSec,
        customStones: cfgStones,
        emit: onGameEvent,
      });
    }
    lastResultInfo = null;
    drag = null;
    renderer.rot = 0; renderer.rotTarget = 0;
    sendNet({ t: 'start', v: 1, config: onlineConfig });
    setScreen('game');
    setupHudForGame();
    Sfx.unlock(); Sfx.start();
    snapAcc = 0; clockAcc = 0;
    sendSnap();
    sendClock();
    updateHud(true);
  }

  function hostStartOnlineRound() {
    if (!game || netRole !== 'host') return;
    game.resetRound();
    lastResultInfo = null;
    drag = null;
    renderer.rot = 0; renderer.rotTarget = 0;
    setScreen('game');
    Sfx.start();
    sendNet({ t: 'start', v: 1, config: onlineConfig });
    snapAcc = 0; clockAcc = 0;
    sendSnap();
    sendClock();
    updateHud(true);
  }

  function setLobbyStatus(text, kind) {
    const el = $('lobby-status-text');
    el.textContent = text;
    const wrap = el.parentElement;
    wrap.classList.remove('warn', 'err', 'ok');
    if (kind) wrap.classList.add(kind);
  }
  function setJoinStatus(text, kind) {
    const el = $('join-status-text');
    el.textContent = text;
    const wrap = el.parentElement;
    wrap.classList.remove('warn', 'err', 'ok');
    if (kind) wrap.classList.add(kind);
  }

  function hostCreateRoom() {
    Sfx.unlock();
    closeNet();
    onlineConfig = {
      boardId: settings.board, timerSec: settings.timer,
      customStones: settings.board === CUSTOM_ID ? cloneStones(customStones) : null,
    };
    netRole = 'host';
    netWarn = false;

    const code = Online.genCode();
    $('lobby-code').textContent = code;
    $('invite-link').value = Online.roomLink(code);
    $('lobby-config').textContent = onlineConfigLabel(onlineConfig);
    $('lobby-note').textContent = '친구에게 링크를 보내거나 방 코드를 알려 주세요. 링크를 연 친구는 자동으로 입장합니다.';
    setLobbyStatus('친구의 입장을 기다리는 중…', 'wait');
    setScreen('lobby');

    net = new Online.Net({
      role: 'host', code: code,
      handlers: {
        onCode: function (c) { $('lobby-code').textContent = c; $('invite-link').value = Online.roomLink(c); },
        onTransport: function (kind) {
          if (kind === 'local') {
            $('lobby-note').textContent = '오프라인 대체 연결(같은 브라우저 탭 전용)로 방을 열었어요. 다른 기기와 연결하려면 인터넷 연결이 필요합니다.';
          }
        },
        onStatus: function (text, kind) { setLobbyStatus(text, kind === 'warn' ? 'warn' : 'wait'); },
        onOpen: function () {
          setLobbyStatus('상대가 입장했습니다! 곧 대국이 시작됩니다…', 'ok');
          setTimeout(function () {
            if (net && !net.closed && netRole === 'host' && screen === 'lobby') {
              sendNet({ t: 'hello', v: 1, config: onlineConfig });
            }
          }, 180);
        },
        onMessage: function (msg) { if (screen === 'lobby' || screen === 'game' || screen === 'result') onHostMessage(msg); },
        onClose: function () { handleNetClosed(); },
        onError: function (kind, message) { setLobbyStatus(message, 'err'); },
      },
    });
    net.start().catch(function (err) {
      if (screen === 'lobby') {
        setLobbyStatus((err && err.message) || '방을 열지 못했어요. 인터넷 연결을 확인해 주세요.', 'err');
      }
    });
  }

  function guestJoin(code) {
    code = Online.normalizeCode(code);
    if (code.length < Online.CODE_LEN) return false;
    Sfx.unlock();
    closeNet();
    netRole = 'guest';
    netWarn = false;
    $('join-room-code').textContent = code;
    $('join-hint').textContent = '방을 만든 친구가 기다리는 중이어야 입장할 수 있어요. 연결이 오래 걸리면 모바일 데이터나 다른 와이파이로 다시 시도해 보세요.';
    setJoinStatus('방에 연결하는 중…', 'wait');
    setScreen('join');

    net = new Online.Net({
      role: 'guest', code: code,
      handlers: {
        onTransport: function (kind) {
          if (kind === 'local') $('join-hint').textContent = '오프라인 대체 연결(같은 브라우저 탭 전용)로 연결합니다. 다른 기기와 연결하려면 인터넷 연결이 필요합니다.';
        },
        onStatus: function (text, kind) { setJoinStatus(text, kind === 'warn' ? 'warn' : 'wait'); },
        onOpen: function () { setJoinStatus('방에 연결되었습니다. 곧 대국이 시작됩니다…', 'ok'); },
        onMessage: function (msg) { onGuestMessage(msg); },
        onClose: function () { handleNetClosed(); },
        onError: function (kind, message) { setJoinStatus(message, 'err'); },
      },
    });
    net.start().catch(function (err) {
      if (screen === 'join') setJoinStatus((err && err.message) || '연결하지 못했어요. 잠시 후 다시 시도해 주세요.', 'err');
    });
    return true;
  }

  function handleNetClosed() {
    if (!net) return; // 의도적 종료
    netWarn = true;
    updateNetChip();
    if (screen === 'lobby') {
      setLobbyStatus('연결이 끊어졌어요. 취소 후 다시 시도해 주세요.', 'err');
      return;
    }
    if (screen === 'join') {
      setJoinStatus('연결이 끊어졌어요. 잠시 후 다시 시도해 주세요.', 'err');
      return;
    }
    if (screen === 'game' || screen === 'result') {
      showNotice(
        '상대와의 연결이 끊어졌습니다',
        '네트워크가 불안정하거나 상대가 방을 나갔어요. 같은 기기 1:1 모드나 컴퓨터 대전은 언제든 즐길 수 있습니다.',
        function () { goTitle(); }
      );
    }
  }

  /* ════════════════ 대국 시작 / 종료 ════════════════ */
  function startLocalGame() {
    Sfx.unlock();
    const cfg = {
      mode: settings.mode === 'ai' ? 'ai' : 'local',
      boardId: settings.board,
      difficulty: settings.difficulty,
      timerSec: settings.timer,
      faceToFace: settings.mode === 'local' && settings.f2f,
      customStones: settings.board === CUSTOM_ID ? cloneStones(customStones) : null,
      emit: onGameEvent,
    };
    game = new Game(cfg);
    lastResultInfo = null;
    drag = null;
    hitstopUntil = 0;
    renderer.rot = 0; renderer.rotTarget = 0;
    setScreen('game');
    setupHudForGame();
    Sfx.start();
    updateHud(true);
  }

  function goTitle() {
    closeNet();
    hideNotice();
    closeRules();
    game = null;
    placement = null;
    lastResultInfo = null;
    drag = null;
    netRole = null;
    onlineConfig = null;
    netWarn = false;
    renderer.rot = 0; renderer.rotTarget = 0;
    demo = makeDemo();
    setScreen('title');
    refreshTitleUi();
    redrawMinis();
  }

  function onRematchClick() {
    Sfx.unlock();
    Sfx.ui();
    if (!game) return;
    if (game.mode === 'online') {
      if (netRole === 'host') {
        hostStartOnlineRound();
      } else if (isOnlineGuest()) {
        sendNet({ t: 'rematch' });
        $('result-wait').hidden = false;
      }
      return;
    }
    game.resetRound();
    lastResultInfo = null;
    drag = null;
    hitstopUntil = 0;
    renderer.rot = 0; renderer.rotTarget = 0;
    setScreen('game');
    Sfx.start();
    updateHud(true);
  }

  /* ════════════════ 결과 화면 채우기 ════════════════ */
  function fillResult(info) {
    const card = document.querySelector('.result-card');
    card.classList.remove('win-black', 'win-white', 'draw');
    const w = info.winner;
    card.classList.add(w === 'draw' ? 'draw' : (w === 'black' ? 'win-black' : 'win-white'));

    const kicker = game && game.mode === 'online' ? '온라인 대국 종료' : (game && game.mode === 'ai' ? '컴퓨터 대국 종료' : '대국 종료');
    $('result-kicker').textContent = kicker;
    $('result-title').textContent = w === 'draw' ? '무승부' : (w === 'black' ? '흑 승리' : '백 승리');

    const loser = w === 'black' ? '백' : '흑';
    let sub;
    if (w === 'draw') sub = '두 색의 마지막 돌이 한 수에 함께 판을 벗어났습니다';
    else if (info.reason === 'foul') sub = loser + '의 연속 파울로 돌이 모두 판을 벗어났습니다';
    else sub = loser + '의 돌이 모두 판을 벗어났습니다';
    if (game && game.mode === 'local') sub += ' · ' + (w === 'black' ? '흑(1P)' : '백(2P)') + ' 승';
    $('result-sub').textContent = sub;

    const c = info.counts || (game ? game.counts() : { black: 0, white: 0 });
    const moves = info.moves != null ? info.moves : (game ? game.moveCount : 0);
    $('result-stats').innerHTML =
      '<div class="stat"><span class="stat-label">남은 돌</span><b class="stat-val">흑 ' + c.black + ' · 백 ' + c.white + '</b></div>' +
      '<div class="stat"><span class="stat-label">둔 수</span><b class="stat-val">' + moves + '수</b></div>' +
      '<div class="stat"><span class="stat-label">누적 전적</span><b class="stat-val">흑 ' + record.blackWins + '승 · 백 ' + record.whiteWins + '승</b></div>';
    $('result-record').textContent = record.draws ? '무승부 ' + record.draws + '회' : '';

    const isCustom = game && game.opts.boardId === CUSTOM_ID;
    const isGuest = game && game.mode === 'online' && netRole === 'guest';
    $('btn-rematch').textContent = isCustom ? '같은 배치 재대국' : '재대결';
    $('btn-edit-place').classList.toggle('hidden', !(isCustom && !isGuest));
  }

  /* ════════════════ HUD ════════════════ */
  function setupHudForGame() {
    lastPipsSig = '';
    lastHudSig = '';
    updateRoleLabels();
    $('net-chip').classList.toggle('hidden', !(game && game.mode === 'online'));
    updateNetChip();
  }

  function updateNetChip() {
    const el = $('net-chip');
    if (!el) return;
    const online = !!(game && game.mode === 'online') || netRole != null;
    el.classList.toggle('hidden', !online);
    el.classList.remove('warn', 'off');
    if (!online) return;
    if (!net || net.closed || netWarn) el.classList.add('off');
    else if (!net.open) el.classList.add('warn');
  }

  function updateRoleLabels() {
    let rb = '1P', rw = '2P';
    if (game) {
      if (game.mode === 'ai') {
        rb = '나';
        rw = '컴퓨터 · ' + (AI.DIFF[game.opts.difficulty] ? AI.DIFF[game.opts.difficulty].label : '보통');
      } else if (game.mode === 'online') {
        if (game.netRole === 'host') { rb = '나'; rw = '친구'; }
        else { rb = '친구'; rw = '나'; }
      }
    }
    $('role-black').textContent = rb;
    $('role-white').textContent = rw;
  }

  function fillPips(el, side, n) {
    let html = '';
    for (let i = 0; i < n; i++) html += '<span class="pip ' + side + '"></span>';
    el.innerHTML = html;
  }

  function updateHud(force) {
    if (!game) return;
    const c = game.counts();

    // 턴 칩
    let mainText = (game.turn === 'black' ? '흑' : '백') + ' 차례', sub = '';
    if (game.phase === 'over') {
      mainText = '대국 종료';
    } else if (game.mode === 'ai' && game.turn === 'white') {
      mainText = '컴퓨터 차례';
      if (game.ai) sub = game.ai.thinking ? '생각 중…' : '겨냥 중…';
      else if (game.phase === 'sim') sub = '쏘는 중…';
    } else if (game.mode === 'online') {
      sub = game.isLocalTurn() ? '내 차례' : '상대 차례';
      if (game.phase === 'sim') sub = game.isLocalTurn() ? '쏘는 중…' : '상대가 쏘는 중…';
    } else if (game.mode === 'local' && game.phase === 'sim') {
      sub = '쏘는 중…';
    }
    if (game.phase === 'sim' && game.pendingShot) sub = '전송 중…';

    // 타이머
    const showTimer = game.timerLeft != null && game.phase !== 'over';
    let timerNum = '', timerFrac = 0, low = false;
    if (showTimer) {
      const t = Math.max(0, game.timerLeft);
      timerNum = String(Math.ceil(t));
      timerFrac = Math.max(0, Math.min(1, t / (game.opts.timerSec || 1)));
      low = t <= 5.05;
    }

    // 힌트
    let hint = '';
    if (game.phase === 'over') hint = '';
    else if (game.phase === 'sim') {
      if (game.mode === 'ai' && game.turn === 'white') hint = '컴퓨터가 쏘는 중…';
      else if (game.mode === 'online') hint = game.isLocalTurn() ? '' : '상대가 쏘는 중…';
    } else if (game.phase === 'aim') {
      if (game.mode === 'ai' && game.turn === 'white') hint = game.ai && !game.ai.thinking ? '컴퓨터가 겨냥하고 있어요…' : '컴퓨터가 생각 중…';
      else if (game.mode === 'online' && !game.isLocalTurn()) hint = '상대의 차례를 기다리는 중…';
      else if (drag) {
        const aim = aimFromDrag();
        hint = (aim && aim.cancel) ? '여기서 놓으면 취소됩니다' : '손을 떼면 쏩니다';
      } else hint = '돌을 잡고 뒤로 당겼다 놓으세요';
    }

    const sig = [mainText, sub, showTimer ? timerNum : '', c.black, c.white, hint, game.phase].join('|');
    if (!force && sig === lastHudSig) return;
    lastHudSig = sig;

    $('turn-text').textContent = mainText;
    $('turn-sub').textContent = sub;
    const dot = $('turn-dot');
    dot.classList.toggle('black', game.turn === 'black' || game.phase === 'over');
    dot.classList.toggle('white', game.turn === 'white' && game.phase !== 'over');

    const tc = $('timer-chip');
    tc.classList.toggle('hidden', !showTimer);
    tc.classList.toggle('low', low);
    if (showTimer) {
      $('timer-num').textContent = timerNum;
      $('timer-arc').style.strokeDashoffset = (94.25 * (1 - timerFrac)).toFixed(2);
    }

    const active = game.phase === 'aim' ? game.turn : null;
    $('plate-black').classList.toggle('active', active === 'black');
    $('plate-white').classList.toggle('active', active === 'white');

    const pipsSig = c.black + ':' + c.white;
    if (force || pipsSig !== lastPipsSig) {
      lastPipsSig = pipsSig;
      fillPips($('pips-black'), 'black', c.black);
      fillPips($('pips-white'), 'white', c.white);
      $('count-black').textContent = String(c.black);
      $('count-white').textContent = String(c.white);
    }
    $('hint-text').textContent = hint;
    updateNetChip();
  }

  /* ════════════════ 타이틀 UI ════════════════ */
  function refreshTitleUi() {
    document.querySelectorAll('#opt-mode .seg-btn').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === settings.mode);
    });
    $('row-difficulty').hidden = settings.mode !== 'ai';
    document.querySelectorAll('#opt-difficulty .seg-btn').forEach(function (b) {
      b.classList.toggle('on', b.dataset.diff === settings.difficulty);
    });
    document.querySelectorAll('#opt-board .board-card').forEach(function (b) {
      b.classList.toggle('on', b.dataset.board === settings.board);
    });
    $('board-desc').textContent = DEFS[settings.board].desc;
    document.querySelectorAll('#opt-timer .seg-btn').forEach(function (b) {
      b.classList.toggle('on', Number(b.dataset.timer) === settings.timer);
    });
    const f2f = $('opt-f2f');
    f2f.setAttribute('aria-pressed', settings.f2f ? 'true' : 'false');
    f2f.querySelector('.toggle-text').textContent = settings.f2f ? '켬' : '끔';
    $('col-facetoface').style.display = settings.mode === 'local' ? '' : 'none';

    $('online-panel').hidden = settings.mode !== 'online';
    $('local-panel').hidden = settings.mode === 'online';
    const onlineNote = $('online-note');
    if (onlineNote) {
      onlineNote.innerHTML = settings.board === CUSTOM_ID
        ? '방 만들기를 누르면 먼저 <b>직접 배치</b> 화면이 열립니다. 방을 만든 사람이 <b>흑돌</b>로 먼저 둡니다.'
        : '방을 만든 사람이 <b>흑돌</b>로 먼저 둡니다. 서로 다른 기기·다른 와이파이에서도 연결됩니다.';
    }
    if (settings.mode === 'ai') {
      $('start-note').textContent = '컴퓨터 실력 ' + AI.DIFF[settings.difficulty].label + ' · 흑(나)부터 시작합니다';
    } else if (settings.board === CUSTOM_ID) {
      $('start-note').textContent = '누르면 직접 배치 화면이 열립니다 · 클래식 19줄';
    } else {
      $('start-note').textContent = '흑(1P)부터 번갈아 쏩니다 · 드래그 중 Esc 로 취소';
    }
    $('btn-start').textContent = settings.board === CUSTOM_ID ? '배치 편집 · 대국 시작' : '대국 시작';
    refreshRecordUi();
  }

  function buildBoardCards() {
    const wrap = $('opt-board');
    wrap.innerHTML = '';
    const ids = ORDER.concat([CUSTOM_ID]);
    ids.forEach(function (id) {
      const d = DEFS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'board-card' + (id === CUSTOM_ID ? ' custom' : '');
      btn.dataset.board = id;
      btn.innerHTML = '<canvas class="mini" aria-hidden="true"></canvas><span class="card-text"><b>' + d.name + '</b><small>' + d.tag + '</small></span>';
      wrap.appendChild(btn);
    });
    redrawMinis();
  }

  function customMiniDef() {
    const list = customStones.map(function (s) {
      return { side: s.side, x: (s.i - 9) * SP, y: (s.j - 9) * SP };
    });
    return {
      id: 'custom', name: DEFS.custom.name, tag: DEFS.custom.tag, desc: DEFS.custom.desc,
      lines: 19, posts: [], stones: list.length ? list : DEFS.custom.stones,
    };
  }

  function redrawMinis() {
    document.querySelectorAll('#opt-board .board-card').forEach(function (card) {
      const cv = card.querySelector('canvas');
      if (!cv) return;
      const id = card.dataset.board;
      T.drawMini(cv, id === CUSTOM_ID ? customMiniDef() : DEFS[id]);
    });
  }

  /* ════════════════ 직접 배치 (클래식 19줄 자유 배치) ════════════════ */
  function countPlaceStones(list) {
    let b = 0, w = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i].side === 'black') b++; else w++;
    }
    return { black: b, white: w };
  }

  function findPlaceStone(i, j) {
    if (!placement) return null;
    for (let k = 0; k < placement.stones.length; k++) {
      const s = placement.stones[k];
      if (s.i === i && s.j === j) return s;
    }
    return null;
  }

  function rebuildPlacementBoard() {
    if (!placement) return;
    const stones = placement.stones.map(function (s, idx) {
      const x = (s.i - 9) * SP, y = (s.j - 9) * SP;
      return {
        id: idx + 1, side: s.side, x: x, y: y, rx: x, ry: y, r: C.STONE_R,
        vx: 0, vy: 0, onBoard: true, falling: false, out: false, fallT: 0,
      };
    });
    placement.board = {
      id: CUSTOM_ID, stones: stones, posts: [],
      turn: placement.color, phase: 'aim', opts: { boardId: CUSTOM_ID },
    };
  }

  function defaultPlaceHint() {
    if (!placement) return '';
    return placement.symmetry
      ? '빈 교차점을 누르면 180° 대칭으로 흑·백이 함께 놓입니다 · 같은 돌을 다시 누르면 함께 지워집니다'
      : '빈 교차점을 누르면 돌이 놓입니다 · 같은 돌을 다시 누르면 지워집니다';
  }

  function refreshPlacementUi() {
    if (!placement) return;
    const c = countPlaceStones(placement.stones);
    $('place-count-black').textContent = String(c.black);
    $('place-count-white').textContent = String(c.white);
    document.querySelectorAll('#place-color .place-color-btn').forEach(function (b) {
      b.classList.toggle('on', b.dataset.color === placement.color);
    });
    const sym = $('opt-place-sym');
    sym.setAttribute('aria-pressed', placement.symmetry ? 'true' : 'false');
    sym.querySelector('.toggle-text').textContent = placement.symmetry ? '켬' : '끔';
    $('btn-place-undo').disabled = placement.history.length === 0;
    $('btn-place-clear').disabled = placement.stones.length === 0;
    const valid = c.black >= 1 && c.white >= 1 && c.black <= 12 && c.white <= 12;
    $('btn-place-start').disabled = !valid;
    const online = settings.mode === 'online';
    $('btn-place-start-label').textContent = online ? '이 배치로 방 만들기' : '이 배치로 대국 시작';
    $('place-start-sub').textContent = '흑 ' + c.black + ' · 백 ' + c.white + ' · 클래식 19줄';
    clearTimeout(placement.msgTimer);
    placement.msgTimer = 0;
    const hint = $('place-hint');
    hint.classList.toggle('warn', !valid);
    hint.textContent = valid ? defaultPlaceHint() : '흑·백 돌을 각각 1개 이상 놓아 주세요 (각 최대 12개)';
  }

  function showPlaceMsg(text) {
    if (!placement) return;
    const el = $('place-hint');
    el.textContent = text;
    el.classList.add('warn');
    clearTimeout(placement.msgTimer);
    placement.msgTimer = setTimeout(function () {
      if (placement && screen === 'placement') refreshPlacementUi();
    }, 2300);
  }

  function commitPlacement() {
    if (!placement) return;
    rebuildPlacementBoard();
    const c = countPlaceStones(placement.stones);
    if (c.black >= 1 && c.white >= 1) {
      customStones = cloneStones(placement.stones);
      saveStore();
    }
    refreshPlacementUi();
    redrawMinis();
  }

  function placeTap(i, j) {
    if (!placement) return;
    const color = placement.color;
    const opp = color === 'black' ? 'white' : 'black';
    const sym = !!placement.symmetry;
    const mi = 18 - i, mj = 18 - j;
    const isCenter = (mi === i && mj === j);
    const before = cloneStones(placement.stones);
    const c = countPlaceStones(placement.stones);
    const existing = findPlaceStone(i, j);

    if (existing) {
      if (existing.side !== color) {
        showPlaceMsg('다른 색 돌이에요 · 그 색을 선택해 누르면 지울 수 있어요');
        return;
      }
      // 같은 색 돌을 다시 누르면 제거 (대칭이 켜져 있으면 반대편 짝 돌도 함께 제거)
      placement.stones = placement.stones.filter(function (s) { return !(s.i === i && s.j === j); });
      if (sym && !isCenter) {
        const m = findPlaceStone(mi, mj);
        if (m && m.side === opp) {
          placement.stones = placement.stones.filter(function (s) { return !(s.i === mi && s.j === mj); });
        }
      }
      placement.history.push(before);
      if (placement.history.length > 80) placement.history.shift();
      commitPlacement();
      Sfx.ui();
      return;
    }

    if (sym && isCenter) {
      showPlaceMsg('대칭 자동 배치에서는 중앙점에 놓을 수 없어요 (대칭을 끄면 놓을 수 있어요)');
      return;
    }

    let addB = color === 'black' ? 1 : 0;
    let addW = color === 'white' ? 1 : 0;
    let mirrorStone = null;
    if (sym && !isCenter) {
      mirrorStone = findPlaceStone(mi, mj);
      if (mirrorStone && mirrorStone.side === color) {
        showPlaceMsg('대칭 위치에 같은 색 돌이 있어요 · 대칭을 끄거나 그 돌을 지워 주세요');
        return;
      }
      if (!mirrorStone) {
        if (opp === 'black') addB++; else addW++;
      }
    }
    if (c.black + addB > 12 || c.white + addW > 12) {
      showPlaceMsg('각 색 돌은 최대 12개까지 놓을 수 있어요');
      return;
    }

    placement.stones.push({ side: color, i: i, j: j });
    if (sym && !isCenter && !mirrorStone) {
      placement.stones.push({ side: opp, i: mi, j: mj });
    }
    placement.history.push(before);
    if (placement.history.length > 80) placement.history.shift();
    commitPlacement();
    Sfx.pick();
  }

  function placementUndo() {
    if (!placement || !placement.history.length) return;
    placement.stones = placement.history.pop();
    commitPlacement();
    Sfx.ui();
  }

  function placementDefault() {
    if (!placement) return;
    placement.history.push(cloneStones(placement.stones));
    if (placement.history.length > 80) placement.history.shift();
    placement.stones = classicCustomStones();
    commitPlacement();
    Sfx.ui();
  }

  function placementClear() {
    if (!placement || !placement.stones.length) return;
    placement.history.push(cloneStones(placement.stones));
    if (placement.history.length > 80) placement.history.shift();
    placement.stones = [];
    commitPlacement();
    Sfx.ui();
  }

  function goPlacement() {
    Sfx.unlock();
    let src = customStones;
    if (game && game.opts && game.opts.boardId === CUSTOM_ID && Array.isArray(game.opts.customStones)) {
      src = game.opts.customStones;
    }
    const san = gridFromList(src) || classicCustomStones();
    closeNet();
    netRole = null;
    onlineConfig = null;
    netWarn = false;
    game = null;
    lastResultInfo = null;
    drag = null;
    hideNotice();
    hideToast();
    placement = {
      stones: cloneStones(san), color: 'black', symmetry: settings.customSym !== false,
      history: [], ghost: null, msgTimer: 0, board: null,
    };
    rebuildPlacementBoard();
    renderer.rot = 0; renderer.rotTarget = 0;
    setScreen('placement');
    refreshPlacementUi();
  }

  function startFromPlacement() {
    if (!placement) return;
    const c = countPlaceStones(placement.stones);
    if (c.black < 1 || c.white < 1 || c.black > 12 || c.white > 12) {
      showPlaceMsg('흑·백 돌을 각각 1개 이상 놓아 주세요 (각 최대 12개)');
      return;
    }
    customStones = cloneStones(placement.stones);
    saveStore();
    Sfx.unlock();
    Sfx.ui();
    if (settings.mode === 'online') hostCreateRoom();
    else startLocalGame();
  }

  function cellFromPoint(sx, sy) {
    const w = renderer.screenToWorld(sx, sy);
    if (Math.abs(w.x) > C.HALF || Math.abs(w.y) > C.HALF) return null;
    const i = Math.max(0, Math.min(18, Math.round(w.x / SP + 9)));
    const j = Math.max(0, Math.min(18, Math.round(w.y / SP + 9)));
    return { i: i, j: j };
  }

  function buildPlaceGhost() {
    if (!placement || !placement.ghost) return null;
    const i = placement.ghost.i, j = placement.ghost.j;
    if (findPlaceStone(i, j)) return null;
    if (placement.symmetry && i === 18 - i && j === 18 - j) return null;
    const items = [{ i: i, j: j, side: placement.color, primary: true }];
    if (placement.symmetry) {
      const mi = 18 - i, mj = 18 - j;
      if (!findPlaceStone(mi, mj)) {
        items.push({ i: mi, j: mj, side: placement.color === 'black' ? 'white' : 'black', primary: false });
      }
    }
    return { items: items };
  }

  /* ════════════════ 입력: 새총 드래그 ════════════════ */
  //  drag는 화면(클라이언트) 좌표만 들고 있다가 그릴 때·놓을 때 그 순간의 renderer로 월드 변환한다.
  //  → 판이 180° 회전 중이거나 캔버스 CSS 크기가 달라도 손가락 위치와 판이 어긋나지 않는다.
  function dragWorld() {
    return renderer.screenToWorld(drag.client.x, drag.client.y);
  }

  function aimFromDrag() {
    if (!drag || !game) return null;
    if (game.phase !== 'aim' || !game.canAim()) return null;
    const s = game.stones.find(function (x) { return x.id === drag.stoneId && x.onBoard && x.side === game.turn; });
    if (!s) return null;
    const pointer = dragWorld();
    const dx = s.x - pointer.x, dy = s.y - pointer.y;
    const dist = Math.hypot(dx, dy);
    // 당긴 거리 = 지금 돌과의 거리 − 잡은 순간 돌과의 거리.
    //  (돌 가장자리를 약간 벗어나 잡아도 그 오차가 파워로 둔갑하지 않는다)
    const pull = dist - drag.startDist;
    const power = Math.max(0, Math.min(1, pull / C.MAX_DRAG));
    // 누른 자리에서 거의 움직이지 않았거나(탭) 돌 쪽으로 붙였으면 발사가 아니라 취소.
    const cancel = !drag.moved || pull < C.CANCEL_DRAG;
    const angle = dist > 1e-3 ? Math.atan2(dy, dx) : 0;
    return { active: true, stoneId: drag.stoneId, angle: angle, power: cancel ? 0 : power, cancel: cancel, dragging: true, pointer: pointer };
  }

  function releaseDragCapture(d) {
    if (!d || d.pointerId == null) return;
    try {
      if (canvas.hasPointerCapture && canvas.hasPointerCapture(d.pointerId)) canvas.releasePointerCapture(d.pointerId);
    } catch (err) { /* noop */ }
  }

  function cancelDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    releaseDragCapture(d);
    updateHud(true);
  }

  /** 현재 드래그를 시작한 포인터의 이벤트인가 (멀티터치 시 다른 손가락 무시) */
  function isDragPointer(e) {
    return !!drag && (drag.pointerId == null || e.pointerId == null || e.pointerId === drag.pointerId);
  }

  /** 캔버스에서 시작한 포인터를 기억한다(턴이 오기 전에 누른 손가락도 놓치지 않고 잡기 위해). */
  function trackPointer(e) {
    if (e.pointerId == null || e.clientX == null) return null;
    const cp = { x: e.clientX, y: e.clientY, type: e.pointerType || 'touch', seen: performance.now(), armed: false };
    canvasPointers.set(e.pointerId, cp);
    return cp;
  }
  function untrackPointer(e) {
    if (e.pointerId != null) canvasPointers.delete(e.pointerId);
  }
  function clearPointers() {
    canvasPointers.clear();
  }
  function pointerIsAlive(id) {
    const cp = id != null ? canvasPointers.get(id) : null;
    return !!cp && (performance.now() - cp.seen) < POINTER_STALE_MS;
  }

  /** 화면 좌표 아래에서 현재 차례의 돌을 찾는다. 터치는 화면 px 기준 최소 반경(TOUCH_PICK_PX)을 보장한다. */
  function pickStoneAt(clientX, clientY, pointerType) {
    if (!game) return null;
    const w = renderer.screenToWorld(clientX, clientY);
    const pad = pointerType === 'touch'
      ? Math.max(52, TOUCH_PICK_PX / Math.max(1e-4, renderer.scale) - C.STONE_R)
      : 26;
    let best = null, bestD = Infinity;
    for (let i = 0; i < game.stones.length; i++) {
      const s = game.stones[i];
      if (!s.onBoard || s.side !== game.turn) continue;
      const d = Math.hypot(s.x - w.x, s.y - w.y);
      if (d <= s.r + pad && d < bestD) { best = s; bestD = d; }
    }
    return best;
  }

  function beginDrag(stone, pointerId, clientX, clientY) {
    const w = renderer.screenToWorld(clientX, clientY);
    drag = {
      stoneId: stone.id,
      pointerId: pointerId != null ? pointerId : null,
      client: { x: clientX, y: clientY },
      down: { x: clientX, y: clientY },
      startDist: Math.hypot(stone.x - w.x, stone.y - w.y),
      moved: false,
      lastSeen: performance.now(),
    };
    // 바둑판·캔버스 밖(창 밖 포함)으로 나가도 놓치지 않도록 포인터 캡처.
    //  캡처가 실패해도 아래 window 리스너가 폴백으로 계속 추적한다.
    try {
      if (canvas.setPointerCapture && pointerId != null) canvas.setPointerCapture(pointerId);
    } catch (err) { /* noop */ }
    Sfx.pick();
    updateHud(true);
  }

  function noteDragPointer(clientX, clientY) {
    if (!drag || clientX == null) return;
    drag.client.x = clientX; drag.client.y = clientY;
    drag.lastSeen = performance.now();
    if (!drag.moved && Math.hypot(clientX - drag.down.x, clientY - drag.down.y) >= DRAG_SLOP_PX) drag.moved = true;
  }

  function fireShot(stoneId, angle, power) {
    if (!game) return;
    if (game.mode === 'online' && game.netRole === 'guest') {
      game.guestShoot(stoneId, angle, power);
    } else {
      game.shoot(stoneId, angle, power);
    }
    updateHud(true);
  }

  function onPointerDown(e) {
    if (screen === 'placement') {
      if (e.button != null && e.button !== 0) return;
      Sfx.unlock();
      const cell = cellFromPoint(e.clientX, e.clientY);
      if (!cell) return;
      e.preventDefault();
      placeTap(cell.i, cell.j);
      return;
    }
    if (screen !== 'game' || !game) return;
    Sfx.unlock();
    if (e.button != null && e.button !== 0) return;
    const cp = trackPointer(e);
    // 아직 조준할 수 없거나(상대 턴·물리 시뮬레이션) 판이 180° 회전 중이면: 손가락은 기억해 두었다가
    //  조준할 수 있게 되는 순간(회전이 끝나면) 그 자리에 있는 내 돌을 자동으로 잡는다(frame 참고).
    if (game.phase !== 'aim' || !game.canAim() || !renderer.isRotSettled()) {
      if (cp) cp.armed = true;
      return;
    }
    if (drag) {
      const dp = drag.pointerId;
      const samePointer = dp == null || e.pointerId == null || dp === e.pointerId;
      // 새 포인터가 이 터치 세션의 '주 포인터'(첫 손가락)라면 다른 손가락이 아직 눌려 있을 수 없다.
      //  → 이전 드래그의 포인터는 이미 사라졌다(pointerup 유실)는 뜻이므로 고착을 풀고 새로 잡는다.
      const staleByPrimary = e.isPrimary === true;
      if (!samePointer && !staleByPrimary && pointerIsAlive(dp)) return; // 다른 손가락이 조준 중이면 두 번째 손가락은 무시
      // 같은 포인터의 새 down(이전 up 유실)이거나 소식이 끊긴 고착 드래그 → 새 입력으로 복구한다.
      cancelDrag();
    }
    const best = pickStoneAt(e.clientX, e.clientY, e.pointerType);
    if (!best) return;
    e.preventDefault();
    beginDrag(best, e.pointerId, e.clientX, e.clientY);
  }

  function onPointerMove(e) {
    const cp = e.pointerId != null ? canvasPointers.get(e.pointerId) : null;
    if (cp && e.clientX != null) { cp.x = e.clientX; cp.y = e.clientY; cp.seen = performance.now(); }
    if (screen === 'placement') {
      if (placement) placement.ghost = cellFromPoint(e.clientX, e.clientY);
      return;
    }
    if (!isDragPointer(e)) return;
    if (e.cancelable) e.preventDefault();
    noteDragPointer(e.clientX, e.clientY);
  }

  function onPointerUp(e) {
    untrackPointer(e);
    if (!isDragPointer(e)) return;
    if (e.cancelable) e.preventDefault();
    noteDragPointer(e.clientX, e.clientY);
    const aim = aimFromDrag();
    const d = drag;
    drag = null;
    releaseDragCapture(d);
    if (!aim || !game) { updateHud(true); return; }
    if (aim.cancel) { Sfx.ui(); updateHud(true); return; }
    fireShot(aim.stoneId, aim.angle, aim.power);
  }

  function onPointerCancel(e) {
    untrackPointer(e);
    if (!isDragPointer(e)) return;
    cancelDrag();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      if (!$('modal-rules').classList.contains('hidden')) { closeRules(); return; }
      if (drag) { cancelDrag(); Sfx.ui(); return; }
      if (screen === 'placement') { Sfx.ui(); goTitle(); return; }
      return;
    }
    if (e.key === 'm' || e.key === 'M') {
      toggleSound();
    }
  }

  function toggleSound() {
    Sfx.unlock();
    const muted = Sfx.toggle();
    applySoundUi(muted);
    if (!muted) Sfx.ui();
  }
  function applySoundUi(muted) {
    const b = $('btn-sound');
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    b.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기');
    b.title = muted ? '소리 켜기 (M)' : '소리 끄기 (M)';
  }

  /* ════════════════ 렌더 크기 ════════════════ */
  function placementInsets() {
    const mobile = window.innerWidth < 860;
    return mobile
      ? { top: 54, bottom: 146, side: 36 }
      : { top: 72, bottom: 166, side: 240 };
  }

  function resizeRenderer() {
    const W = Math.max(1, window.innerWidth), H = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.resize(W, H, dpr, screen === 'placement' ? placementInsets() : undefined);
    redrawMinis();
  }

  /** 주소창·툴바로 보이는 높이가 바뀌면(안드로이드 크롬 등) 캔버스 크기를 맞춘다. */
  function syncViewportSize() {
    if (renderer.W === window.innerWidth && renderer.H === window.innerHeight) return;
    clearPointers();
    cancelDrag();
    resizeRenderer();
  }

  /* ════════════════ 메인 루프 ════════════════ */
  function frame(now) {
    const dtRaw = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    let dt = dtRaw;
    if (now < hitstopUntil) dt = 0;

    const inGame = screen === 'game' || screen === 'result';
    const active = screen === 'placement' ? (placement ? placement.board : null) : (inGame ? game : demo);

    if (active && active.update) active.update(dt);

    // 드래그 상태 점검
    //  · 턴·단계가 바뀌었으면(시간 초과·상대 샷 등) 조준을 즉시 푼다.
    //  · 턴이 오기 전부터 눌러 둔 손가락이 내 돌 위에 있으면 턴이 시작되는 순간(회전이 끝나는 대로) 자동으로 잡는다.
    if (screen === 'game' && game) {
      if (drag && !aimFromDrag()) cancelDrag();
      if (drag && drag.pointerId != null && !canvasPointers.has(drag.pointerId)) cancelDrag();
      if (!drag && game.phase === 'aim' && game.canAim() && renderer.isRotSettled()) {
        // 턴이 시작되는 순간의 손가락 위치로 딱 한 번만 시도한다(끌고 다니며 우연히 돌을 집지 않도록).
        canvasPointers.forEach(function (cp, id) {
          if (!cp.armed) return;
          cp.armed = false;
          if (drag) return;
          if ((performance.now() - cp.seen) >= POINTER_STALE_MS) return;
          const st = pickStoneAt(cp.x, cp.y, cp.type);
          if (st) beginDrag(st, id, cp.x, cp.y);
        });
      }
    }

    // 마주보기: 백 차례에 판 180° 회전 (대국 중에만 계산, 결과 화면에선 유지)
    let rotTarget = renderer.rotTarget;
    if (screen === 'game' && game && game.mode === 'local' && game.opts.faceToFace) {
      rotTarget = game.turn === 'white' ? Math.PI : 0;
    } else if (screen === 'game') {
      rotTarget = 0;
    } else if (!inGame) {
      rotTarget = 0;
    }

    renderer.update(dtRaw, rotTarget);

    // 온라인 동기화 전송 (호스트)
    if (isOnlineHost() && game) {
      if (game.phase === 'sim') {
        snapAcc += dtRaw;
        if (snapAcc >= 1 / 30) { snapAcc = 0; sendSnap(); }
      } else if (game.phase === 'aim') {
        clockAcc += dtRaw;
        if (clockAcc >= 0.25) { clockAcc = 0; sendClock(); }
      }
    }

    // 판 위 미끄러짐 마찰음
    let maxSp = 0;
    if (inGame && game && (game.phase === 'sim' || game.pendingShot)) {
      for (let i = 0; i < game.stones.length; i++) {
        const s = game.stones[i];
        if (!s.onBoard) continue;
        const sp = Math.hypot(s.vx, s.vy);
        if (sp > maxSp) maxSp = sp;
      }
    }
    Sfx.setSlide(Math.min(1, maxSp / 1250));

    // HUD 갱신 (10Hz + 이벤트 시 즉시)
    hudAcc += dtRaw;
    if (inGame && game && (hudAcc >= 0.1)) {
      hudAcc = 0;
      updateHud(false);
    }

    // 렌더
    let aim = null;
    let aiAim = null;
    if (screen === 'game' && game && game.phase === 'aim') {
      if (drag) aim = aimFromDrag();
      if (game.mode === 'ai' && game.ai && !game.ai.thinking && game.ai.plan) aiAim = game.ai.plan;
    }
    renderer.draw(active, {
      now: now,
      aim: aim,
      aiAim: aiAim,
      showTurnRing: inGame && !!game && game.phase !== 'over',
      placeGhost: screen === 'placement' ? buildPlaceGhost() : null,
    });

    window.requestAnimationFrame(frame);
  }

  /* ════════════════ 이벤트 바인딩 ════════════════ */
  function bindUi() {
    // 타이틀: 대국 방식
    document.querySelectorAll('#opt-mode .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        Sfx.unlock(); Sfx.ui();
        settings.mode = b.dataset.mode;
        saveStore();
        refreshTitleUi();
      });
    });
    // 컴퓨터 실력
    document.querySelectorAll('#opt-difficulty .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        Sfx.unlock(); Sfx.ui();
        settings.difficulty = b.dataset.diff;
        saveStore();
        refreshTitleUi();
      });
    });
    // 판 카드
    $('opt-board').addEventListener('click', function (e) {
      const card = e.target.closest('.board-card');
      if (!card) return;
      Sfx.unlock(); Sfx.ui();
      settings.board = card.dataset.board;
      saveStore();
      demo = makeDemo();
      refreshTitleUi();
      redrawMinis();
    });
    // 턴 제한
    document.querySelectorAll('#opt-timer .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        Sfx.unlock(); Sfx.ui();
        settings.timer = Number(b.dataset.timer);
        saveStore();
        refreshTitleUi();
      });
    });
    // 마주보기
    $('opt-f2f').addEventListener('click', function () {
      Sfx.unlock(); Sfx.ui();
      settings.f2f = !settings.f2f;
      saveStore();
      refreshTitleUi();
    });
    // 시작
    $('btn-start').addEventListener('click', function () {
      Sfx.unlock(); Sfx.ui();
      if (settings.board === CUSTOM_ID) goPlacement();
      else startLocalGame();
    });
    // 온라인: 방 만들기
    $('btn-create').addEventListener('click', function () {
      Sfx.unlock(); Sfx.ui();
      if (settings.board === CUSTOM_ID) goPlacement();
      else hostCreateRoom();
    });

    // 직접 배치 화면 컨트롤
    document.querySelectorAll('#place-color .place-color-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!placement) return;
        Sfx.unlock(); Sfx.ui();
        placement.color = b.dataset.color;
        refreshPlacementUi();
      });
    });
    $('opt-place-sym').addEventListener('click', function () {
      if (!placement) return;
      Sfx.unlock(); Sfx.ui();
      placement.symmetry = !placement.symmetry;
      settings.customSym = placement.symmetry;
      saveStore();
      refreshPlacementUi();
    });
    $('btn-place-default').addEventListener('click', placementDefault);
    $('btn-place-undo').addEventListener('click', placementUndo);
    $('btn-place-clear').addEventListener('click', placementClear);
    $('btn-place-start').addEventListener('click', startFromPlacement);
    $('btn-place-back').addEventListener('click', function () { Sfx.unlock(); Sfx.ui(); goTitle(); });
    // 온라인: 코드 입장
    const joinInput = $('join-code');
    joinInput.addEventListener('input', function () {
      const v = Online.normalizeCode(joinInput.value);
      joinInput.value = v;
      joinInput.classList.remove('shake');
    });
    joinInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') $('btn-join').click();
    });
    function tryJoinFromInput() {
      const code = Online.normalizeCode(joinInput.value);
      if (code.length < Online.CODE_LEN) {
        joinInput.classList.remove('shake');
        void joinInput.offsetWidth;
        joinInput.classList.add('shake');
        joinInput.focus();
        return;
      }
      Sfx.ui();
      guestJoin(code);
    }
    $('btn-join').addEventListener('click', tryJoinFromInput);

    // 로비: 링크 복사
    $('btn-copy').addEventListener('click', function () {
      Sfx.ui();
      const input = $('invite-link');
      const text = input.value;
      const done = function (ok) {
        const b = $('btn-copy');
        b.textContent = ok ? '복사됨 ✓' : '길게 눌러 복사';
        setTimeout(function () { b.textContent = '링크 복사'; }, 1600);
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { done(true); }, function () {
            input.select(); input.setSelectionRange(0, 999);
            let ok = false;
            try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
            done(ok);
          });
        } else {
          input.focus(); input.select();
          let ok = false;
          try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
          done(ok);
        }
      } catch (err) { done(false); }
    });
    $('btn-lobby-cancel').addEventListener('click', function () { Sfx.ui(); goTitle(); });
    $('btn-join-cancel').addEventListener('click', function () { Sfx.ui(); goTitle(); });

    // 결과 화면
    $('btn-rematch').addEventListener('click', onRematchClick);
    $('btn-edit-place').addEventListener('click', function () { Sfx.ui(); goPlacement(); });
    $('btn-to-title').addEventListener('click', function () { Sfx.ui(); goTitle(); });

    // 상단 액션
    $('btn-sound').addEventListener('click', toggleSound);
    $('btn-rules').addEventListener('click', function () { Sfx.unlock(); Sfx.ui(); openRules(); });
    $('btn-home').addEventListener('click', function () { Sfx.ui(); if (screen === 'game' || screen === 'result') goTitle(); });
    $('btn-rules-close').addEventListener('click', function () { Sfx.ui(); closeRules(); });
    $('modal-rules').addEventListener('click', function (e) { if (e.target === $('modal-rules')) closeRules(); });
    $('btn-notice-title').addEventListener('click', function () {
      Sfx.ui();
      const act = noticeAction;
      hideNotice();
      if (act) act(); else goTitle();
    });

    // 캔버스 포인터 — pointerdown은 캔버스에서, move/up/cancel은 window에서 받는다.
    //  setPointerCapture가 되면 캔버스 밖·창 밖으로 나가도 window까지 이벤트가 올라오고,
    //  캡처가 안 되는 환경에서도 window 리스너가 폴백으로 드래그를 끝까지 추적한다.
    //  lostpointercapture로는 드래그를 취소하지 않는다 — 캡처만 풀려도 window가 계속 추적하므로
    //  오히려 진행 중인 드래그를 끊을 수 있다.
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerleave', function () { if (placement) placement.ghost = null; });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp, { passive: false });
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', function () { clearPointers(); cancelDrag(); });
    window.addEventListener('resize', function () {
      clearPointers();
      cancelDrag();
      resizeRenderer();
    });
    window.addEventListener('orientationchange', function () {
      clearPointers(); cancelDrag();
      setTimeout(function () { clearPointers(); cancelDrag(); resizeRenderer(); }, 120);
    });
    document.addEventListener('visibilitychange', function () { lastTime = performance.now(); clearPointers(); cancelDrag(); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', syncViewportSize);
  }

  /* ════════════════ 디버그 / 테스트 API ════════════════ */
  function debugSnapshot() {
    if (!game) return { screen: screen, game: null, drag: drag ? { stoneId: drag.stoneId, pointerId: drag.pointerId, moved: !!drag.moved } : null };
    return {
      screen: screen, mode: game.mode, netRole: netRole,
      drag: drag ? { stoneId: drag.stoneId, pointerId: drag.pointerId, moved: !!drag.moved, client: { x: drag.client.x, y: drag.client.y } } : null,
      pointers: Array.from(canvasPointers.keys()),
      boardId: game.opts.boardId, difficulty: game.opts.difficulty,
      timerSec: game.opts.timerSec, faceToFace: !!game.opts.faceToFace,
      turn: game.turn, phase: game.phase, move: game.moveCount,
      winner: game.winner, endReason: game.endReason,
      counts: game.counts(), timerLeft: game.timerLeft,
      rot: renderer.rot, rotTarget: renderer.rotTarget, rotSettled: renderer.isRotSettled(),
      view: { cx: renderer.cx, cy: renderer.cy, scale: renderer.scale, boardPx: renderer.boardPx, matPx: renderer.matPx },
      stones: game.stones.map(function (s) {
        return {
          id: s.id, side: s.side, x: s.x, y: s.y, vx: s.vx, vy: s.vy,
          onBoard: s.onBoard, falling: s.falling, out: s.out, fallT: s.fallT,
          screen: renderer.worldToScreen(s.rx, s.ry),
        };
      }),
      lastShot: game.lastShot,
      moves: game.moveCount,
      ai: game.ai ? { thinking: game.ai.thinking, plan: game.ai.plan } : null,
      connected: !!(net && net.open && !net.closed),
      netOpen: !!(net && net.open && !net.closed),
      netCode: net ? net.code : null,
      netKind: net ? net.kind : null,
      record: { blackWins: record.blackWins, whiteWins: record.whiteWins, draws: record.draws },
      settings: JSON.parse(JSON.stringify(settings)),
    };
  }

  function debugDragFor(stoneId, angle, power) {
    if (!game) return null;
    const s = game.stones.find(function (x) { return x.id === stoneId && x.onBoard; });
    if (!s) return null;
    const p = Math.max(0, Math.min(1, power));
    const dist = p <= 0 ? 2 : Math.max(C.CANCEL_DRAG + 4, p * C.MAX_DRAG);
    const wx = s.x - Math.cos(angle) * dist;
    const wy = s.y - Math.sin(angle) * dist;
    const a = renderer.worldToScreen(s.rx, s.ry);
    const b = renderer.worldToScreen(wx, wy);
    return { start: { x: a.x, y: a.y }, end: { x: b.x, y: b.y }, dist: dist };
  }

  function debugFindShot(opts) {
    if (!game) return null;
    opts = opts || {};
    const side = opts.side || game.turn;
    const minKnock = opts.minKnock || 1;
    const onBoard = [], idx = [];
    game.stones.forEach(function (s, i) { if (s.onBoard) { onBoard.push(s); idx.push(i); } });
    const shooters = [], enemies = [];
    onBoard.forEach(function (s, k) { (s.side === side ? shooters : enemies).push({ s: s, k: k }); });
    const mults = opts.mults || [1.05, 1.18, 1.35, 1.6, 2.0];
    const offs = opts.offs || [-1.8, 0, 1.8];
    let best = null;
    for (let a = 0; a < shooters.length; a++) {
      const sh = shooters[a];
      for (let b = 0; b < enemies.length; b++) {
        const en = enemies[b];
        const base = Math.atan2(en.s.y - sh.s.y, en.s.x - sh.s.x);
        const travel = Math.max(8, Math.hypot(en.s.x - sh.s.x, en.s.y - sh.s.y) - 2 * C.STONE_R);
        const vNeed = Math.sqrt(2 * C.FRICTION * travel);
        for (let mi = 0; mi < mults.length; mi++) {
          let power = (vNeed * mults[mi] - C.V_MIN) / (C.V_MAX - C.V_MIN);
          power = Math.max(0.05, Math.min(1, power));
          for (let oi = 0; oi < offs.length; oi++) {
            const ang = base + offs[oi] * Math.PI / 180;
            const res = P.simulate(onBoard, game.posts, sh.k, ang, power, { maxTime: 6 });
            if (!res) continue;
            let oppOff = 0, ownOff = 0;
            for (let q = 0; q < res.stones.length; q++) {
              if (!res.off[q]) continue;
              if (res.stones[q].side === side) ownOff++; else oppOff++;
            }
            if (ownOff === 0 && oppOff >= minKnock) {
              const score = oppOff * 10 + (res.hit ? 1 : 0);
              if (!best || score > best.score) {
                best = { score: score, stoneId: game.stones[idx[sh.k]].id, angle: ang, power: power, oppOff: oppOff, ownOff: ownOff };
              }
            }
          }
        }
      }
    }
    return best;
  }

  function debugLoadPosition(list) {
    if (!game) return;
    game.loadPosition(list);
    cancelDrag();
    if (isOnlineHost()) { snapAcc = 0; sendSnap(); sendClock(); }
    updateHud(true);
  }

  function debugPlacement() {
    if (!placement) return { active: false, stored: cloneStones(customStones) };
    const c = countPlaceStones(placement.stones);
    return {
      active: screen === 'placement',
      stones: cloneStones(placement.stones),
      counts: c,
      color: placement.color,
      symmetry: placement.symmetry,
      undoDepth: placement.history.length,
      canStart: c.black >= 1 && c.white >= 1 && c.black <= 12 && c.white <= 12,
      stored: cloneStones(customStones),
      view: { cx: renderer.cx, cy: renderer.cy, scale: renderer.scale, matPx: renderer.matPx, boardPx: renderer.boardPx },
    };
  }

  window.Alkkagi = {
    get game() { return game; },
    get screen() { return screen; },
    get net() { return net; },
    get netRole() { return netRole; },
    get record() { return record; },
    get settings() { return settings; },
    renderer: renderer,
    Physics: P,
    AI: AI,
    Sfx: Sfx,
    Online: Online,
    debug: {
      snapshot: debugSnapshot,
      dragFor: debugDragFor,
      findShot: debugFindShot,
      loadPosition: debugLoadPosition,
      setTimer: function (sec) { if (game) { game.timerLeft = sec; updateHud(true); } },
      forceTimeout: function (side) { if (game) game.applyTimeout(side || game.turn); },
      screenOf: function (wx, wy) { return renderer.worldToScreen(wx, wy); },
      startLocal: startLocalGame,
      guestJoin: guestJoin,
      hostCreate: hostCreateRoom,
      goTitle: goTitle,
      toast: showToast,
      placement: debugPlacement,
      openPlacement: goPlacement,
      aimGuide: function () { return JSON.parse(JSON.stringify(renderer.aimGuideDebug)); },
    },
  };

  /* ════════════════ 부팅 ════════════════ */
  function boot() {
    buildBoardCards();
    applySoundUi(Sfx.isMuted());
    refreshTitleUi();
    bindUi();
    resizeRenderer();
    demo = makeDemo();
    setScreen('title');
    refreshTitleUi();

    // 초대 링크(?room=CODE)로 들어오면 자동 입장 시도
    const code = Online.roomFromUrl();
    if (code && code.length === Online.CODE_LEN) {
      guestJoin(code);
    }
    window.requestAnimationFrame(function (t) { lastTime = t; window.requestAnimationFrame(frame); });
  }

  boot();
})();
