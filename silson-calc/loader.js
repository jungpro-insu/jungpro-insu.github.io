/* 실손 보험 계산기 — 입장 잠금 화면 스크립트 (build_locked.py가 loader.js로 복사)
 *
 * payload.enc = 'SLC1' + salt(16) + iv(12) + AES-GCM-256 암호문(gzip 된 HTML)
 * 열쇠 = PBKDF2-SHA256(비밀번호, salt, 150,000회, 32바이트)
 *
 * "이 기기에서 로그인 유지"를 켜면 비밀번호나 복호화된 페이지를 저장하지 않고,
 * 비밀번호에서 유도한 복호화 열쇠(32바이트)만 이 브라우저의 localStorage에 둡니다.
 * (payload.enc의 salt가 바뀌면 — 새로 빌드하면 — 저장된 열쇠로는 풀리지 않아 자동으로 지워집니다.)
 * 로그인 유지 해제: 자동 입장 전 잠금 화면의 [로그인 유지 해제]를 누르거나,
 *                   비밀번호를 다시 넣고 체크를 끈 채 입장하면 지워집니다.
 */
(function () {
  'use strict';

  var ITER = 150000;
  var MAGIC = [0x53, 0x4C, 0x43, 0x31]; /* 'SLC1' */
  var MAX = 5;
  var LOCK_MS = 30000;
  var AUTO_MS = 2000;
  var K_STATE = 'silson_gate_state_v1';
  var K_KEEP = 'silson_gate_keep_v1';

  var form = document.getElementById('f');
  var pw = document.getElementById('pw');
  var pwToggle = document.getElementById('pwToggle');
  var btn = document.getElementById('btn');
  var msg = document.getElementById('msg');
  var keep = document.getElementById('keep');
  var keepBar = document.getElementById('keepBar');
  var keepClear = document.getElementById('keepClear');

  var busy = false;
  var lockTimer = null;
  var autoTimer = null;
  var mem = { n: 0, until: 0 };

  /* ---------- 상태 저장 ---------- */
  function getState() {
    try {
      var s = JSON.parse(localStorage.getItem(K_STATE) || 'null');
      if (s && typeof s === 'object') return { n: Number(s.n) || 0, until: Number(s.until) || 0 };
    } catch (e) {}
    return { n: mem.n, until: mem.until };
  }
  function setState(s) {
    mem = s;
    try { localStorage.setItem(K_STATE, JSON.stringify(s)); } catch (e) {}
  }

  function b64enc(u8) {
    var s = '';
    var CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) {
      s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    }
    return btoa(s);
  }
  function b64dec(str) {
    var bin = atob(str);
    var u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  /* ---------- 이 기기 로그인 유지 ---------- */
  function getKeep() {
    try {
      var o = JSON.parse(localStorage.getItem(K_KEEP) || 'null');
      if (o && typeof o.k === 'string' && o.k.length >= 40) {
        var u = b64dec(o.k);
        if (u.length === 32) return { key: u, at: Number(o.at) || 0 };
      }
    } catch (e) {}
    return null;
  }
  function saveKeep(keyBytes) {
    try {
      localStorage.setItem(K_KEEP, JSON.stringify({ v: 1, k: b64enc(keyBytes), at: Date.now() }));
    } catch (e) {}
  }
  function dropKeep() {
    try { localStorage.removeItem(K_KEEP); } catch (e) {}
  }

  /* ---------- 화면 도우미 ---------- */
  function say(text) {
    msg.textContent = text || '';
  }

  function cancelAuto() {
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  }

  function applyLock() {
    var s = getState();
    var now = Date.now();
    if (s.until && now < s.until) {
      var left = Math.ceil((s.until - now) / 1000);
      pw.disabled = true;
      btn.disabled = true;
      say('시도 횟수를 초과했습니다. ' + left + '초 후 다시 시도해 주세요.');
      if (!lockTimer) lockTimer = setInterval(applyLock, 250);
      return true;
    }
    if (s.until && now >= s.until) {
      setState({ n: 0, until: 0 });
      say('');
    }
    if (lockTimer) { clearInterval(lockTimer); lockTimer = null; }
    if (!busy) { pw.disabled = false; btn.disabled = false; }
    return false;
  }

  function fail() {
    var s = getState();
    var n = s.n + 1;
    if (n >= MAX) {
      setState({ n: 0, until: Date.now() + LOCK_MS });
      applyLock();
      return;
    }
    setState({ n: n, until: 0 });
    say('비밀번호가 올바르지 않습니다. (' + n + '/' + MAX + ')');
    pw.value = '';
    if (!pw.disabled) pw.focus();
  }

  function setBusy(on) {
    busy = on;
    if (on) {
      cancelAuto();
      pw.disabled = true;
      btn.disabled = true;
      btn.textContent = '복호화 중…';
    } else {
      btn.textContent = '입장하기';
      if (!applyLock()) { pw.disabled = false; btn.disabled = false; }
    }
  }

  /* ---------- 복호화 ---------- */
  async function enterWith(secret, rawKey) {
    var resp = await fetch('payload.enc', { cache: 'no-store' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    var buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.length < 48 || buf[0] !== MAGIC[0] || buf[1] !== MAGIC[1] || buf[2] !== MAGIC[2] || buf[3] !== MAGIC[3]) {
      var bad = new Error('bad payload');
      bad.code = 'BADPAYLOAD';
      throw bad;
    }
    var salt = buf.slice(4, 20);
    var iv = buf.slice(20, 32);
    var ct = buf.slice(32);

    var keyBytes = rawKey;
    if (!keyBytes) {
      var km = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'PBKDF2' }, false, ['deriveBits']);
      var bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: ITER, hash: 'SHA-256' }, km, 256);
      keyBytes = new Uint8Array(bits);
    }
    var ck = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
    var gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, ck, ct);

    if (typeof DecompressionStream === 'undefined') {
      var uns = new Error('unsupported');
      uns.code = 'UNSUPPORTED';
      throw uns;
    }
    var stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
    var raw = new Uint8Array(await new Response(stream).arrayBuffer());
    return { html: new TextDecoder('utf-8').decode(raw), key: keyBytes };
  }

  function openHtml(html) {
    document.open();
    document.write(html);
    document.close();
  }

  function isWrongSecret(e) {
    return !!(e && (e.name === 'OperationError' || e.name === 'DataError'));
  }

  /* ---------- 자동 입장 (로그인 유지 중인 기기) ---------- */
  function beginKeepEntry() {
    var kp = getKeep();
    if (!kp) return;
    if (applyLock()) return;
    keep.checked = true;
    keepBar.hidden = false;
    say('이 기기에서 로그인 유지 중 · 잠시 후 자동으로 입장합니다.');
    cancelAuto();
    autoTimer = setTimeout(async function () {
      autoTimer = null;
      if (busy || applyLock()) return;
      setBusy(true);
      try {
        var res = await enterWith(null, kp.key);
        setState({ n: 0, until: 0 });
        openHtml(res.html);
      } catch (e) {
        dropKeep();
        keep.checked = false;
        keepBar.hidden = true;
        setBusy(false);
        if (e && e.code === 'UNSUPPORTED') {
          say('이 브라우저에서는 열 수 없습니다. 최신 Chrome · Edge · Safari · Firefox로 열어 주세요.');
        } else {
          say('저장된 로그인 정보가 만료되었습니다. 비밀번호를 다시 입력해 주세요.');
        }
        try { pw.focus(); } catch (e2) {}
      }
    }, AUTO_MS);
  }

  /* ---------- 이벤트 ---------- */
  form.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (busy) return;
    cancelAuto();
    keepBar.hidden = true;
    if (applyLock()) return;
    var secret = pw.value;
    if (!secret) { say('비밀번호를 입력해 주세요.'); pw.focus(); return; }
    say('');
    setBusy(true);
    try {
      var res = await enterWith(secret, null);
      setState({ n: 0, until: 0 });
      if (keep.checked) saveKeep(res.key); else dropKeep();
      openHtml(res.html);
    } catch (e) {
      if (e && e.code === 'UNSUPPORTED') {
        say('이 브라우저에서는 열 수 없습니다. 최신 Chrome · Edge · Safari · Firefox로 열어 주세요.');
      } else if (isWrongSecret(e)) {
        fail();
      } else {
        say('페이지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
      setBusy(false);
    }
  });

  pwToggle.addEventListener('click', function () {
    var show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    pwToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
    pwToggle.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 보기');
    pwToggle.setAttribute('title', show ? '비밀번호 숨기기' : '비밀번호 보기');
    try { pw.focus(); } catch (e) {}
  });

  pw.addEventListener('input', function () {
    /* 비밀번호를 직접 입력하기 시작하면 자동 입장을 멈춥니다. */
    if (autoTimer) { cancelAuto(); keepBar.hidden = true; say(''); }
  });

  keepClear.addEventListener('click', function () {
    cancelAuto();
    dropKeep();
    keep.checked = false;
    keepBar.hidden = true;
    say('이 기기에서 로그인 유지를 해제했습니다. 비밀번호를 입력해 주세요.');
    try { pw.focus(); } catch (e) {}
  });

  applyLock();
  beginKeepEntry();
  if (!pw.disabled && !autoTimer) { try { pw.focus(); } catch (e) {} }
})();
