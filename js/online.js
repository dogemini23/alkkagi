/* ⚫⚪ 알까기 — 온라인 1:1 연결 (WebRTC DataChannel + PeerJS 공개 시그널링)
 *
 *  · 온라인 모드에 들어갈 때만 PeerJS 스크립트를 지연 로드한다 (vendor/peerjs.min.js → CDN 폴백).
 *    로컬 1:1 · AI 모드는 이 파일이 전혀 개입하지 않으며 외부 요청도 0건이다.
 *  · 호스트(흑돌)가 방 코드(A7K9 형태, 4자리)로 방을 열고, 게스트(백돌)는 코드나 ?room=CODE 링크로 입장.
 *  · PeerJS 시그널링을 쓸 수 없으면(오프라인/차단) 같은 브라우저 탭끼리만 통하는
 *    BroadcastChannel 대체 연결(local)로 넘어간다 — UI 에 명시적으로 안내한다.
 *
 *  메시지는 호스트가 물리를 실행하는 권위(Authoritative) 구조이며, 이 모듈은 전송만 담당한다.
 */
(function (root) {
  'use strict';

  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const CODE_LEN = 4;
  const PEER_PREFIX = 'alkkagi-v1-';
  const SCRIPT_SOURCES = [
    'vendor/peerjs.min.js',
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
  ];

  function genCode() {
    let s = '';
    for (let i = 0; i < CODE_LEN; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return s;
  }

  function normalizeCode(v) {
    let s = String(v == null ? '' : v).trim();
    const m = s.match(/room=([A-Za-z0-9]+)/);
    if (m) s = m[1];
    s = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.slice(0, CODE_LEN);
  }

  function roomLink(code) {
    try {
      const u = new URL(root.location.href);
      u.searchParams.set('room', code);
      u.hash = '';
      return u.toString();
    } catch (e) {
      return '?room=' + code;
    }
  }

  function roomFromUrl() {
    try {
      const u = new URL(root.location.href);
      const q = u.searchParams.get('room');
      if (q) return normalizeCode(q);
      const h = u.hash.match(/room=([A-Za-z0-9]+)/);
      if (h) return normalizeCode(h[1]);
    } catch (e) {}
    return '';
  }

  /* ───────────── PeerJS 지연 로드 ───────────── */
  let peerLoadPromise = null;

  function loadScript(src, timeout) {
    return new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      let done = false;
      const to = setTimeout(function () {
        if (done) return;
        done = true;
        s.remove();
        reject(new Error('timeout ' + src));
      }, timeout);
      s.onload = function () {
        if (done) return;
        done = true;
        clearTimeout(to);
        resolve();
      };
      s.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(to);
        s.remove();
        reject(new Error('load ' + src));
      };
      document.head.appendChild(s);
    });
  }

  function loadPeerJs() {
    if (root.Peer) return Promise.resolve(true);
    if (peerLoadPromise) return peerLoadPromise;
    peerLoadPromise = (function () {
      let i = 0;
      function next() {
        if (i >= SCRIPT_SOURCES.length) { peerLoadPromise = null; return Promise.resolve(false); }
        const src = SCRIPT_SOURCES[i++];
        return loadScript(src, src.indexOf('vendor/') === 0 ? 5000 : 7000)
          .then(function () { return !!root.Peer ? true : next(); })
          .catch(function () { return next(); });
      }
      return next();
    })();
    return peerLoadPromise;
  }

  /* ───────────── Net: 호스트/게스트 공통 연결 관리 ───────────── */
  function Net(opts) {
    opts = opts || {};
    this.role = opts.role;                       // 'host' | 'guest'
    this.code = this.role === 'host' ? (normalizeCode(opts.code) || genCode()) : normalizeCode(opts.code);
    this.handlers = opts.handlers || {};         // onStatus, onOpen, onMessage, onClose, onError, onTransport, onCode
    this.forceLocal = !!opts.forceLocal;
    this.kind = null;                            // 'peer' | 'local'
    this.peer = null;
    this.conn = null;
    this.channel = null;
    this.open = false;
    this.closed = false;
    this.guestId = null;
    this.localId = 'g' + Math.random().toString(36).slice(2, 8);
    this.timers = [];
    this._peerAttempts = 0;
  }

  Net.prototype._clearTimers = function () {
    for (let i = 0; i < this.timers.length; i++) {
      try { clearInterval(this.timers[i]); } catch (e) {}
      try { clearTimeout(this.timers[i]); } catch (e) {}
    }
    this.timers = [];
  };

  Net.prototype._emitStatus = function (text, kind) {
    if (this.handlers.onStatus) this.handlers.onStatus(text, kind || 'info');
  };
  Net.prototype._emitError = function (kind, message) {
    if (this.handlers.onError) this.handlers.onError(kind, message);
  };

  Net.prototype._dispatch = function (data) {
    if (!data || typeof data !== 'object') return;
    if (data.t === 'bye') { this._closed('peer-left'); return; }
    if (data.t === 'full') { this._emitError('full', '이미 두 사람이 입장한 방이에요.'); return; }
    if (this.handlers.onMessage) this.handlers.onMessage(data);
  };

  Net.prototype._closed = function (reason) {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    this._clearTimers();
    if (this.handlers.onClose) this.handlers.onClose(reason);
  };

  Net.prototype.start = function () {
    const self = this;
    return (async function () {
      let forced = self.forceLocal;
      if (!forced) {
        try { forced = new URLSearchParams(root.location.search).get('net') === 'local'; } catch (e) {}
      }
      let kind = 'local';
      if (!forced) {
        let ok = false;
        try { ok = await loadPeerJs(); } catch (e) { ok = false; }
        kind = ok ? 'peer' : 'local';
      }
      if (self.closed) return;
      self.kind = kind;
      if (self.handlers.onTransport) self.handlers.onTransport(kind);
      if (kind === 'local') {
        if (self.role === 'host') self._startLocalHost(); else self._startLocalGuest();
      } else {
        if (self.role === 'host') await self._startPeerHost(); else await self._startPeerGuest();
      }
    })();
  };

  /* ───────────── BroadcastChannel 대체 연결 (같은 브라우저 탭 전용) ───────────── */

  Net.prototype._startLocalHost = function () {
    const self = this;
    const ch = new BroadcastChannel('alkkagi-bc-' + this.code);
    this.channel = ch;
    this.guestId = null;
    ch.onmessage = function (e) {
      const m = e.data;
      if (!m || typeof m !== 'object') return;
      if (m.__bc === 'join') {
        if (!self.open && !self.closed) {
          self.guestId = m.from;
          ch.postMessage({ __bc: 'welcome', to: m.from });
          self.open = true;
          self._emitStatus('상대가 입장했습니다.', 'ok');
          if (self.handlers.onOpen) self.handlers.onOpen();
        } else if (m.from !== self.guestId) {
          ch.postMessage({ __bc: 'full', to: m.from });
        }
      } else if (m.__bc === 'bye') {
        if (m.from === self.guestId) self._closed('peer-left');
      } else if ((m.to === 'host' || m.to === self.guestId) && m.payload) {
        self._dispatch(m.payload);
      }
    };
  };

  Net.prototype._startLocalGuest = function () {
    const self = this;
    const ch = new BroadcastChannel('alkkagi-bc-' + this.code);
    this.channel = ch;
    let joined = false;
    ch.onmessage = function (e) {
      const m = e.data;
      if (!m || typeof m !== 'object') return;
      if (m.__bc === 'welcome' && m.to === self.localId) {
        if (joined || self.closed) return;
        joined = true;
        self.open = true;
        self._clearTimers();
        self._emitStatus('방에 연결되었습니다.', 'ok');
        if (self.handlers.onOpen) self.handlers.onOpen();
      } else if (m.__bc === 'full' && m.to === self.localId) {
        self._clearTimers();
        self._emitError('full', '이미 두 사람이 입장한 방이에요.');
      } else if (m.__bc === 'bye' && m.from === 'host') {
        self._closed('peer-left');
      } else if (m.to === self.localId && m.payload) {
        self._dispatch(m.payload);
      }
    };
    const tryJoin = function () {
      if (!self.closed && !joined) ch.postMessage({ __bc: 'join', from: self.localId });
    };
    tryJoin();
    this.timers.push(setInterval(tryJoin, 450));
    this.timers.push(setTimeout(function () {
      if (!joined && !self.closed) {
        self._emitStatus('아직 방을 찾지 못했어요. 방 코드를 확인하거나, 연결이 오래 걸리면 모바일 데이터·다른 와이파이로 다시 시도해 보세요.', 'warn');
      }
    }, 12000));
  };

  /* ───────────── PeerJS (WebRTC DataChannel) ───────────── */

  Net.prototype._startPeerHost = async function () {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await this._peerHostOnce();
        return;
      } catch (err) {
        if (err && err.retry) {
          this.code = genCode();
          if (this.handlers.onCode) this.handlers.onCode(this.code);
          continue;
        }
        throw err;
      }
    }
    throw { kind: 'network', message: '사용 가능한 방 코드를 찾지 못했어요. 잠시 후 다시 시도해 주세요.' };
  };

  Net.prototype._peerHostOnce = function () {
    const self = this;
    return new Promise(function (resolve, reject) {
      const peer = new root.Peer(PEER_PREFIX + self.code, { debug: 0 });
      self.peer = peer;
      let opened = false;
      peer.on('open', function () { opened = true; resolve(); });
      peer.on('error', function (err) {
        const type = err && err.type;
        if (!opened) {
          if (type === 'unavailable-id') { try { peer.destroy(); } catch (e) {} reject({ retry: true }); return; }
          reject({ kind: 'network', message: '신호 서버에 연결할 수 없어요. 인터넷 연결을 확인하거나 잠시 후 다시 시도해 주세요.' });
          return;
        }
        if (type === 'peer-unavailable') return;
        if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
          self._emitStatus('신호 서버 연결이 불안정해요. 잠시 기다려 주세요…', 'warn');
        }
      });
      peer.on('connection', function (conn) {
        if (self.closed) { try { conn.close(); } catch (e) {} return; }
        if (self.open && self.conn) {
          try { conn.on('open', function () { try { conn.send({ t: 'full' }); } catch (e) {} setTimeout(function () { try { conn.close(); } catch (e) {} }, 250); }); } catch (e) {}
          return;
        }
        self._attachConn(conn);
      });
      peer.on('disconnected', function () {
        if (!self.closed) { try { peer.reconnect(); } catch (e) {} }
      });
    });
  };

  Net.prototype._attachConn = function (conn) {
    const self = this;
    this.conn = conn;
    conn.on('open', function () {
      if (self.closed) return;
      self.open = true;
      self._emitStatus('상대가 입장했습니다.', 'ok');
      if (self.handlers.onOpen) self.handlers.onOpen();
    });
    conn.on('data', function (data) { self._dispatch(data); });
    conn.on('close', function () { self._closed('peer-left'); });
    conn.on('error', function () { /* close 이벤트로 처리 */ });
  };

  Net.prototype._startPeerGuest = async function () {
    const self = this;
    await new Promise(function (resolve, reject) {
      const peer = new root.Peer({ debug: 0 });
      self.peer = peer;
      let opened = false;
      peer.on('open', function () { opened = true; resolve(); });
      peer.on('error', function (err) {
        const type = err && err.type;
        if (!opened) {
          reject({ kind: 'network', message: '신호 서버에 연결할 수 없어요. 인터넷 연결을 확인하거나 잠시 후 다시 시도해 주세요.' });
          return;
        }
        if (type === 'peer-unavailable') {
          if (!self.open && !self.closed) self._tryConnectGuestPeer();
        } else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
          self._emitStatus('신호 서버 연결이 불안정해요…', 'warn');
        }
      });
      peer.on('disconnected', function () {
        if (!self.closed) { try { peer.reconnect(); } catch (e) {} }
      });
    });
    this._tryConnectGuestPeer();
    this.timers.push(setTimeout(function () {
      if (!self.open && !self.closed) {
        self._emitStatus('연결이 오래 걸리고 있어요. 모바일 데이터나 다른 와이파이로 시도해 보거나, 같은 기기 1:1로 즐겨 보세요.', 'warn');
      }
    }, 15000));
  };

  Net.prototype._tryConnectGuestPeer = function () {
    const self = this;
    if (this.closed || this.open) return;
    this._peerAttempts++;
    let conn;
    try {
      conn = this.peer.connect(PEER_PREFIX + this.code, { reliable: true, serialization: 'json' });
    } catch (e) {
      this._emitError('network', '연결을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
      return;
    }
    this.conn = conn;
    let settled = false;
    conn.on('open', function () {
      if (self.closed) return;
      settled = true;
      self.open = true;
      self._clearTimers();
      self._emitStatus('방에 연결되었습니다.', 'ok');
      if (self.handlers.onOpen) self.handlers.onOpen();
    });
    conn.on('data', function (data) { self._dispatch(data); });
    conn.on('close', function () {
      if (self.open) self._closed('peer-left');
      else if (!settled && self._peerAttempts < 3 && !self.closed) {
        // 연결 실패 → 잠시 뒤 재시도 ('peer-unavailable' 오류와 함께 처리)
      }
    });
    conn.on('error', function () {});
  };

  /* ───────────── 전송 / 종료 ───────────── */

  Net.prototype.send = function (msg) {
    if (this.closed) return false;
    try {
      if (this.kind === 'local') {
        if (!this.channel) return false;
        if (this.role === 'host') {
          if (!this.guestId) return false;
          this.channel.postMessage({ from: 'host', to: this.guestId, payload: msg });
        } else {
          this.channel.postMessage({ from: this.localId, to: 'host', payload: msg });
        }
        return true;
      }
      if (this.kind === 'peer') {
        if (!this.conn || !this.open) return false;
        this.conn.send(msg);
        return true;
      }
    } catch (e) { /* noop */ }
    return false;
  };

  Net.prototype.close = function () {
    if (this.closed) { this.destroy(); return; }
    try {
      if (this.kind === 'local' && this.channel) {
        this.channel.postMessage({ __bc: 'bye', from: this.role === 'host' ? 'host' : this.localId });
      } else if (this.kind === 'peer' && this.conn && this.open) {
        try { this.conn.send({ t: 'bye' }); } catch (e) {}
      }
    } catch (e) {}
    this._closed('local');
    const self = this;
    // 상대가 bye 를 받을 아주 짧은 틈을 준 뒤 정리
    setTimeout(function () { self.destroy(); }, 120);
  };

  Net.prototype.destroy = function () {
    this._clearTimers();
    try { if (this.conn) this.conn.close(); } catch (e) {}
    try { if (this.peer) this.peer.destroy(); } catch (e) {}
    try { if (this.channel) this.channel.close(); } catch (e) {}
    this.conn = null; this.peer = null; this.channel = null; this.open = false;
  };

  root.AlkkagiOnline = {
    Net: Net,
    genCode: genCode,
    normalizeCode: normalizeCode,
    roomLink: roomLink,
    roomFromUrl: roomFromUrl,
    loadPeerJs: loadPeerJs,
    CODE_LEN: CODE_LEN,
    PEER_PREFIX: PEER_PREFIX,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
