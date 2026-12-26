/* ============================================================
   SM FOOD'S POS — secure-sync.js (v3 Direct Google Apps Script Sync)
   ------------------------------------------------------------
   Direct, robust client for Google Apps Script Web App backend.
   - Synchronizes orders, menu, inventory, expenses, and staff.
   - Queues changes when offline and flushes automatically when online.
   - Zero-friction connection: paste Web App URL and data syncs.
   ============================================================ */
(function (window) {
  'use strict';

  var LS_QUEUE    = 'smfoods_pending_ops_v3';
  var LS_DEVICE   = 'smfoods_device_id_v3';
  var LS_SYNCINFO = 'smfoods_sync_info_v3';

  function uid() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function deviceId() {
    try {
      var d = localStorage.getItem(LS_DEVICE);
      if (!d) { d = 'DEV-' + uid(); localStorage.setItem(LS_DEVICE, d); }
      return d;
    } catch (e) { return 'DEV-desktop'; }
  }

  function readJSON_(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || 'null');
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }

  function writeJSON_(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function backendUrl() {
    try {
      var url = (window.APP && window.APP.settings && window.APP.settings.googleSheetURL) ||
                localStorage.getItem('sm_gs_url') || '';
      return String(url).trim();
    } catch (e) { return ''; }
  }

  // POS API key (created by setupOnlineOrdering() in Code.gs). Needed because the Apps Script URL
  // is also used by the public Blogger ordering page; with the key set, only this POS can use the
  // original POS API (saveAll / getAll / replace ...). Stored in localStorage → saved in the permanent data folder.
  function backendKey() {
    try { return String(localStorage.getItem('sm_pos_api_key') || '').trim(); } catch (e) { return ''; }
  }

  function keyQuery() {
    var k = backendKey();
    return k ? '&key=' + encodeURIComponent(k) : '';
  }

  var unauthorizedWarned = false;
  function warnUnauthorized() {
    if (unauthorizedWarned) return;
    unauthorizedWarned = true;
    setTimeout(function () { unauthorizedWarned = false; }, 120000);
    try {
      if (typeof window.toast === 'function') window.toast('Google Sheets: POS API key missing or wrong — Settings → Online Ordering. Changes are kept and will sync once fixed.', 'warning', 7000);
    } catch (e) {}
  }

  function isNetworkError(e) {
    return !navigator.onLine || !e || (e.message === 'Failed to fetch' || e.name === 'TypeError' || /network|fetch|offline/i.test(String(e && e.message)));
  }

  function getQueue() { return readJSON_(LS_QUEUE, []); }
  function setQueue(q) { writeJSON_(LS_QUEUE, q); }
  function queueLength() { return getQueue().length; }

  var flushing = false;
  var flushTimer = null;
  var retryBackoffMs = 1500;
  var lastSyncedAt = null;
  var lastError = '';
  var statusListeners = [];

  try {
    var savedInfo = readJSON_(LS_SYNCINFO, null);
    if (savedInfo && savedInfo.lastSyncedAt) lastSyncedAt = savedInfo.lastSyncedAt;
  } catch (e) {}

  function emitStatus() {
    var info = {
      queueLength: queueLength(),
      syncing: flushing,
      lastSyncedAt: lastSyncedAt,
      lastError: lastError,
      online: typeof navigator === 'undefined' ? true : navigator.onLine
    };
    for (var i = 0; i < statusListeners.length; i++) {
      try { statusListeners[i](info); } catch (e) {}
    }
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('sm-sync-status', { detail: info }));
      }
    } catch (e) {}
  }

  function enqueue(action, body) {
    var q = getQueue();
    // Smart coalescing so rapid edits never spam Google Apps Script
    if (action === 'replace' && body && body.sheet) {
      q = q.filter(function (it) { return !(it.action === 'replace' && it.body && it.body.sheet === body.sheet); });
    } else if (action === 'setSetting' && body && body.key) {
      q = q.filter(function (it) { return !(it.action === 'setSetting' && it.body && it.body.key === body.key); });
    } else if (action === 'orderUpsert' && body && body.order && body.order.id) {
      var oid = String(body.order.id);
      q = q.filter(function (it) { return !(it.action === 'orderUpsert' && it.body && it.body.order && String(it.body.order.id) === oid); });
    } else if (action === 'orderDelete' && body && body.orderId) {
      var delId = String(body.orderId);
      // Drop any pending upsert/cancel for an order that is now deleted
      q = q.filter(function (it) {
        if (it.action === 'orderUpsert' && it.body && it.body.order && String(it.body.order.id) === delId) return false;
        if (it.action === 'orderCancelOrRefund' && it.body && String(it.body.orderId) === delId) return false;
        if (it.action === 'orderDelete' && it.body && String(it.body.orderId) === delId) return false;
        return true;
      });
    } else if (action === 'orderCancelOrRefund' && body && body.orderId) {
      var cId = String(body.orderId);
      q = q.filter(function (it) { return !(it.action === 'orderCancelOrRefund' && it.body && String(it.body.orderId) === cId); });
    } else if (action === 'saveAll') {
      // A full saveAll supersedes earlier saveAll snapshots
      q = q.filter(function (it) { return it.action !== 'saveAll'; });
    }

    var id = uid();
    q.push({
      id: id,
      action: action,
      body: body,
      createdAt: nowIso(),
      attempts: 0
    });
    // Safety cap to prevent unbounded localStorage growth
    if (q.length > 250) q = q.slice(q.length - 250);
    setQueue(q);
    emitStatus();
    scheduleFlush(action === 'orderDelete' || action === 'orderUpsert' ? 200 : 350);
    return id;
  }

  function scheduleFlush(delayMs) {
    if (typeof setTimeout !== 'function') return;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(function () {
      flushTimer = null;
      flushQueue().catch(function () {});
    }, typeof delayMs === 'number' ? delayMs : 350);
  }

  // Protect Google Sheets 50,000-char cell limit so a huge setting (like auditLog) never jams the queue
  function clampSettingPayload_(action, body) {
    if (action !== 'setSetting' || !body) return body;
    var val = body.value;
    var str = typeof val === 'string' ? val : JSON.stringify(val == null ? '' : val);
    if (str.length <= 45000) return body;
    // If array JSON (e.g. auditLog / approvals), keep most recent entries that fit under 45,000 chars
    try {
      var parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        var trimmed = parsed.slice(-120);
        while (trimmed.length > 1 && JSON.stringify(trimmed).length > 44000) {
          trimmed = trimmed.slice(Math.ceil(trimmed.length / 4));
        }
        return Object.assign({}, body, { value: JSON.stringify(trimmed) });
      }
    } catch (e) {}
    return Object.assign({}, body, { value: str.slice(0, 45000) });
  }

  function rawPost(action, body, extraFetchOpts) {
    var url = backendUrl();
    if (!url) return Promise.reject(new Error('Google Apps Script URL is not configured.'));

    var safeBody = clampSettingPayload_(action, body);
    var payload = Object.assign({ action: action }, safeBody || {});
    payload.device = deviceId();
    payload.clientTime = nowIso();
    var apiKey = backendKey();
    if (apiKey) payload.apiKey = apiKey;

    var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    var timeoutMs = (action === 'saveAll') ? 60000 : 30000;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs) : null;

    var fetchOpts = Object.assign({
      method: 'POST',
      redirect: 'follow',
      cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    }, extraFetchOpts || {});
    if (ctrl && !fetchOpts.signal) fetchOpts.signal = ctrl.signal;

    return fetch(url, fetchOpts).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (txt) {
      var json;
      try { json = JSON.parse(txt); } catch (e) { throw new Error('Invalid JSON response from Apps Script'); }
      if (json && json.error === 'unauthorized') { warnUnauthorized(); throw new Error('unauthorized'); }
      if (json && json.error === 'busy') { throw new Error('busy'); }
      if (json && json.ok === false && json.error) { throw new Error(json.message || json.error); }
      return json;
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('timeout');
      throw err;
    });
  }

  function callBg(action, body) {
    var url = backendUrl();
    if (!url) {
      return Promise.resolve({ ok: true, localOnly: true, message: 'Google Apps Script URL not configured' });
    }
    try {
      enqueue(action, body);
      return Promise.resolve({ ok: true, queued: true, background: true });
    } catch (e) {
      return Promise.resolve({ ok: true, localOnly: true, reason: 'queue_error' });
    }
  }

  function call(action, body, opts) {
    opts = opts || {};
    if (opts.background) return callBg(action, body);

    var url = backendUrl();
    if (!url) {
      return Promise.resolve({ ok: true, localOnly: true, message: 'Google Apps Script URL not configured' });
    }

    if (!navigator.onLine) {
      if (opts.queueOnOffline) {
        try { enqueue(action, body); } catch (e) {}
        return Promise.resolve({ ok: true, queued: true, reason: 'offline' });
      }
      return Promise.resolve({ ok: false, error: 'offline', message: 'Device is offline' });
    }

    return rawPost(action, body).then(function (res) {
      lastSyncedAt = nowIso();
      lastError = '';
      writeJSON_(LS_SYNCINFO, { lastSyncedAt: lastSyncedAt });
      emitStatus();
      return res || { ok: true };
    }).catch(function (e) {
      if (opts.queueOnOffline) {
        try { enqueue(action, body); } catch (err) {}
        return { ok: true, queued: true, reason: 'network' };
      }
      return { ok: false, error: 'call_failed', message: String(e && e.message ? e.message : e) };
    });
  }

  // Serialized, silent background worker — processes one item at a time so
  // Google Apps Script ScriptLock stays fast and never blocks the POS UI.
  function flushQueue() {
    var url = backendUrl();
    if (!url || (typeof navigator !== 'undefined' && !navigator.onLine)) return Promise.resolve(false);
    if (flushing) return Promise.resolve(false);

    var initialQ = getQueue();
    if (!initialQ || initialQ.length === 0) return Promise.resolve(true);

    flushing = true;
    emitStatus();

    function processNext() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        flushing = false;
        emitStatus();
        return Promise.resolve(false);
      }
      var curQ = getQueue();
      if (!curQ || curQ.length === 0) {
        flushing = false;
        retryBackoffMs = 1500;
        lastSyncedAt = nowIso();
        lastError = '';
        writeJSON_(LS_SYNCINFO, { lastSyncedAt: lastSyncedAt });
        emitStatus();
        return Promise.resolve(true);
      }

      var item = curQ[0];
      return rawPost(item.action, item.body).then(function () {
        // Remove ONLY this completed item ID (preserving any newer ops added while uploading!)
        var fresh = getQueue().filter(function (x) { return x.id !== item.id; });
        setQueue(fresh);
        retryBackoffMs = 1500;
        lastSyncedAt = nowIso();
        lastError = '';
        writeJSON_(LS_SYNCINFO, { lastSyncedAt: lastSyncedAt });
        emitStatus();
        return processNext();
      }).catch(function (err) {
        var msg = String((err && err.message) || err || '');
        var isUnauth = /unauthorized/i.test(msg);
        var isBusy = /busy/i.test(msg);
        var isTimeout = /timeout/i.test(msg);
        var fresh = getQueue();
        var idx = fresh.findIndex(function (x) { return x.id === item.id; });
        if (idx >= 0) {
          if (!isUnauth && !isBusy) {
            fresh[idx].attempts = (fresh[idx].attempts || 0) + 1;
            if (fresh[idx].attempts >= 15) {
              fresh.splice(idx, 1); // drop permanently malformed op after 15 retries
            } else if (!isTimeout && item.action !== 'orderDelete') {
              // Move failed non-delete item to end so other queued updates keep flowing
              var moved = fresh.splice(idx, 1)[0];
              fresh.push(moved);
            }
          }
          setQueue(fresh);
        }
        lastError = msg;
        flushing = false;
        emitStatus();
        // Gentle exponential backoff so background retries always resume automatically
        if (fresh.length > 0) {
          retryBackoffMs = Math.min(20000, Math.round(retryBackoffMs * 1.5));
          var nextDelay = isUnauth ? 45000 : (isBusy ? 2500 : (isTimeout ? 4000 : retryBackoffMs));
          scheduleFlush(nextDelay);
        }
        return Promise.resolve(false);
      });
    }

    return processNext();
  }

  function orderUpsert(order, meta, opts) {
    // Snapshot order so later in-place mutations don't corrupt queued payload
    var snap = order;
    try { snap = JSON.parse(JSON.stringify(order)); } catch (e) {}
    if (opts && opts.immediate) {
      return call('orderUpsert', { order: snap, meta: meta || {} }, { queueOnOffline: true });
    }
    return callBg('orderUpsert', { order: snap, meta: meta || {} });
  }

  function orderDelete(orderId, reason, opts) {
    opts = opts || {};
    var payload = {
      orderId: orderId,
      reason: reason || 'Deleted from POS'
    };
    if (opts.actor) payload.actor = opts.actor;
    if (opts.role) payload.role = opts.role;
    if (opts.snapshot) {
      try { payload.snapshot = JSON.parse(JSON.stringify(opts.snapshot)); } catch (e) {}
    }
    if (opts.immediate) {
      return call('orderDelete', payload, { queueOnOffline: true });
    }
    return callBg('orderDelete', payload);
  }

  function orderCancelOrRefund(orderId, status, refundAmount, reason, opts) {
    var payload = {
      orderId: orderId,
      status: status,
      refundAmount: refundAmount,
      reason: reason
    };
    if (opts && opts.immediate) {
      return call('orderCancelOrRefund', payload, { queueOnOffline: true });
    }
    return callBg('orderCancelOrRefund', payload);
  }

  function saveAll(allData, opts) {
    if (opts && opts.background) {
      var snap = allData;
      try { snap = JSON.parse(JSON.stringify(allData)); } catch (e) {}
      return callBg('saveAll', { data: snap });
    }
    return call('saveAll', { data: allData });
  }

  function sheetWrite(action, sheet, extra, opts) {
    var payload = Object.assign({ sheet: sheet }, extra || {});
    if (opts && opts.immediate) {
      return call(action, payload, { queueOnOffline: true });
    }
    try { payload = JSON.parse(JSON.stringify(payload)); } catch (e) {}
    return callBg(action, payload);
  }

  function setSetting(key, value, opts) {
    if (opts && opts.immediate) {
      return call('setSetting', { key: key, value: value }, { queueOnOffline: true });
    }
    return callBg('setSetting', { key: key, value: value });
  }

  function getSetting(key) {
    return call('getSetting', { key: key });
  }

  function getAll() {
    var url = backendUrl();
    if (!url) return Promise.reject(new Error('Google Apps Script URL is not set.'));
    return fetch(url + '?action=getAll' + keyQuery() + '&_t=' + Date.now(), { cache: 'no-store', redirect: 'follow' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (json) {
      if (json && json.error === 'unauthorized') { warnUnauthorized(); throw new Error('unauthorized'); }
      return json;
    }).catch(function (err) {
      if (err && /unauthorized/.test(String(err.message))) throw err;
      return rawPost('getAll', {});
    });
  }

  function testConnection() {
    var url = backendUrl();
    if (!url) return Promise.resolve(false);
    return fetch(url + '?action=getSheet&sheet=Settings' + keyQuery() + '&_t=' + Date.now(), { cache: 'no-store', redirect: 'follow' }).then(function (r) {
      if (!r.ok) return false;
      return r.json().then(function (j) {
        if (j && j.error === 'unauthorized') {
          lastError = 'unauthorized';
          emitStatus();
          warnUnauthorized();
          return false;
        }
        if (j && j.ok) {
          lastError = '';
          emitStatus();
          return true;
        }
        return false;
      });
    }).catch(function () {
      return rawPost('ping', {}).then(function (res) {
        return !!(res && (res.ok || res.status === 'pong'));
      }).catch(function () {
        return false;
      });
    });
  }

  function setupSheets() {
    var url = backendUrl();
    if (!url) return Promise.reject(new Error('Google Apps Script URL is not set.'));
    return fetch(url + '?action=setup' + keyQuery()).then(function (r) {
      return r.json();
    }).catch(function () {
      return rawPost('setup', {});
    });
  }

  // ── Pure-JS SHA-256 (works in file://, HTTP, HTTPS, and Electron) ──────────
  function sha256Hex_(ascii) {
    function rightRotate(value, amount) { return (value >>> amount) | (value << (32 - amount)); }
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var lengthProperty = 'length';
    var i, j, result = '';
    var words = [];
    var asciiBitLength = ascii[lengthProperty] * 8;
    var hash = sha256Hex_.h = sha256Hex_.h || [];
    var k = sha256Hex_.k = sha256Hex_.k || [];
    var primeCounter = k[lengthProperty];
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while (ascii[lengthProperty] % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii[lengthProperty]; i++) {
      j = ascii.charCodeAt(i);
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words[lengthProperty]] = ((asciiBitLength / maxWord) | 0);
    words[words[lengthProperty]] = (asciiBitLength);
    for (j = 0; j < words[lengthProperty];) {
      var w = words.slice(j, j += 16);
      var oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ ((~e) & hash[6])) +
          k[i] +
          (w[i] = (i < 16) ? w[i] : (
            w[i - 16] +
            (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
            w[i - 7] +
            (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        var temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? 0 : '') + b.toString(16);
      }
    }
    return result;
  }

  function utf8Bytes_(str) {
    try { return unescape(encodeURIComponent(String(str == null ? '' : str))); }
    catch (e) { return String(str == null ? '' : str); }
  }

  function constEq_(a, b) {
    a = String(a == null ? '' : a); b = String(b == null ? '' : b);
    var diff = a.length ^ b.length;
    var n = Math.max(a.length, b.length);
    for (var i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return diff === 0;
  }

  function generateSalt_() {
    try {
      var arr = new Uint8Array(16);
      (window.crypto || window.msCrypto).getRandomValues(arr);
      var hex = '';
      for (var i = 0; i < arr.length; i++) hex += ('0' + arr[i].toString(16)).slice(-2);
      return hex;
    } catch (e) {
      return uid() + uid();
    }
  }

  function hashRolePw_(role, salt, pw) {
    return sha256Hex_(utf8Bytes_(String(salt) + '::' + String(role) + '::' + String(pw)));
  }

  var VALID_ROLES = { admin: true, cashier: true, staff: true };
  function normRole_(r) {
    r = String(r || '').toLowerCase().trim();
    return VALID_ROLES[r] ? r : 'staff';
  }

  function pwHashKey_(role) { return 'sm_pw_hash_' + normRole_(role); }

  function scrubSettingsPassword_() {
    try {
      if (window.APP && window.APP.settings && Object.prototype.hasOwnProperty.call(window.APP.settings, 'password')) {
        delete window.APP.settings.password;
      }
      var raw = localStorage.getItem('sm_settings');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(parsed, 'password')) {
          delete parsed.password;
          localStorage.setItem('sm_settings', JSON.stringify(parsed));
        }
      }
    } catch (e) {}
  }

  function writeRoleRecord_(role, plainPw, version) {
    role = normRole_(role);
    plainPw = String(plainPw == null ? '' : plainPw).trim();
    var salt = generateSalt_();
    var rec = {
      salt: salt,
      hash: hashRolePw_(role, salt, plainPw),
      version: Number(version) || 1,
      isDefault: plainPw === '1234',
      updatedAt: nowIso()
    };
    localStorage.setItem(pwHashKey_(role), JSON.stringify(rec));
    try { localStorage.removeItem('sm_pw_' + role); } catch (e) {}
    return rec;
  }

  function getRoleRecord_(targetRole) {
    targetRole = normRole_(targetRole);
    try {
      var raw = localStorage.getItem(pwHashKey_(targetRole));
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.salt && parsed.hash) return parsed;
      }
      // One-time migration from legacy plaintext sm_pw_<role> strictly for THIS role only
      var legacyRolePw = localStorage.getItem('sm_pw_' + targetRole);
      if (legacyRolePw && String(legacyRolePw).trim()) {
        return writeRoleRecord_(targetRole, String(legacyRolePw).trim(), 1);
      }
      // One-time migration from legacy APP.settings.password ONLY for admin (never cashier/staff)
      if (targetRole === 'admin') {
        var legacyAdminPw = '';
        if (window.APP && window.APP.settings && window.APP.settings.password) {
          legacyAdminPw = String(window.APP.settings.password).trim();
        } else {
          var sRaw = localStorage.getItem('sm_settings');
          if (sRaw) {
            var sObj = JSON.parse(sRaw);
            if (sObj && sObj.password) legacyAdminPw = String(sObj.password).trim();
          }
        }
        scrubSettingsPassword_();
        if (legacyAdminPw) return writeRoleRecord_('admin', legacyAdminPw, 1);
      }
    } catch (e) {}
    // Default independent record for this role
    return writeRoleRecord_(targetRole, '1234', 1);
  }

  function verifyRolePassword(targetRole, entered) {
    targetRole = normRole_(targetRole);
    var rec = getRoleRecord_(targetRole);
    var candidate = hashRolePw_(targetRole, rec.salt, String(entered == null ? '' : entered).trim());
    return constEq_(candidate, rec.hash);
  }

  // Ensure legacy APP.settings.password is scrubbed without cross-contaminating other roles
  scrubSettingsPassword_();

  function pwStatus() {
    var rAdmin = getRoleRecord_('admin');
    var rCashier = getRoleRecord_('cashier');
    var rStaff = getRoleRecord_('staff');

    return Promise.resolve({
      ok: true,
      roles: [
        { role: 'admin', label: 'Admin', isDefault: !!rAdmin.isDefault, version: rAdmin.version || 1 },
        { role: 'cashier', label: 'Cashier', isDefault: !!rCashier.isDefault, version: rCashier.version || 1 },
        { role: 'staff', label: 'Staff', isDefault: !!rStaff.isDefault, version: rStaff.version || 1 }
      ]
    });
  }

  function pwChange(targetRole, currentAdminPass, newPass, version) {
    targetRole = normRole_(targetRole);
    if (!verifyRolePassword('admin', currentAdminPass)) {
      return Promise.resolve({ ok: false, message: 'Current Admin password is incorrect.' });
    }
    newPass = String(newPass == null ? '' : newPass).trim();
    if (!newPass || newPass.length < 4) {
      return Promise.resolve({ ok: false, message: 'New password must be at least 4 characters.' });
    }
    var curRec = getRoleRecord_(targetRole);
    var nextVer = (Number(version) || curRec.version || 1) + 1;
    writeRoleRecord_(targetRole, newPass, nextVer);
    scrubSettingsPassword_();

    // Verify read-back for target role only
    if (!verifyRolePassword(targetRole, newPass)) {
      return Promise.resolve({ ok: false, message: 'Password could not be saved on this PC. Please try again.' });
    }
    return Promise.resolve({ ok: true, message: targetRole.charAt(0).toUpperCase() + targetRole.slice(1) + ' password updated successfully!' });
  }

  // One session slot PER dashboard role, so a Cashier login can never open the Admin dashboard.
  function sessionKey(role) { return 'smfoods_session_' + normRole_(role || window.SM_ROLE || 'admin'); }

  function getSession() {
    try {
      var s = JSON.parse(sessionStorage.getItem(sessionKey()) || 'null');
      if (s && s.role) return s;
      return null;
    } catch (e) {
      return null;
    }
  }

  function verifyAdminPassword(entered) {
    return verifyRolePassword('admin', entered);
  }

  function isSessionValid() {
    var s = getSession();
    if (!s) return false;
    if (window.SM_ROLE && s.role !== normRole_(window.SM_ROLE)) return false;
    return true;
  }

  function login(loginRole, password, operatorName) {
    loginRole = normRole_(loginRole);
    if (verifyRolePassword(loginRole, password)) {
      var rec = getRoleRecord_(loginRole);
      var actor = String(operatorName || '').trim() || (loginRole === 'admin' ? 'Admin' : (loginRole === 'cashier' ? 'Cashier' : 'Staff'));
      var sess = {
        role: loginRole,
        actor: actor,
        token: 'sess-' + uid(),
        loginAt: nowIso()
      };
      try {
        sessionStorage.setItem(sessionKey(loginRole), JSON.stringify(sess));
        sessionStorage.setItem('sm_logged', '1');
        sessionStorage.setItem('smfoods_operator_name', actor);
        localStorage.removeItem('sm_logged');
      } catch (e) {}
      return Promise.resolve({
        ok: true,
        role: loginRole,
        actor: actor,
        mustChange: !!rec.isDefault
      });
    }
    return Promise.resolve({
      ok: false,
      message: 'Invalid password for ' + loginRole + ' dashboard. (Default is 1234)'
    });
  }

  function logout() {
    try {
      sessionStorage.removeItem(sessionKey());
      sessionStorage.removeItem('sm_logged');
      sessionStorage.removeItem('smfoods_operator_name');
      localStorage.removeItem('sm_logged');
    } catch (e) {}
  }

  function refundWithAdmin(orderId, reason, adminPass) {
    return orderCancelOrRefund(orderId, 'refunded', 0, reason);
  }

  function syncInfo() {
    return {
      queueLength: queueLength(),
      syncing: flushing,
      lastSyncedAt: lastSyncedAt,
      lastError: lastError,
      backendUrl: backendUrl(),
      deviceId: deviceId(),
      online: typeof navigator === 'undefined' ? true : navigator.onLine
    };
  }

  function onStatusChange(fn) {
    if (typeof fn !== 'function') return function () {};
    statusListeners.push(fn);
    return function () {
      var idx = statusListeners.indexOf(fn);
      if (idx >= 0) statusListeners.splice(idx, 1);
    };
  }

  function aiStatus() {
    return Promise.resolve({ ok: true, ready: true, model: 'SM Food POS Assistant' });
  }

  function aiAsk(text, ctx) {
    return Promise.resolve({
      ok: true,
      answer: 'SM Food POS Assistant: All operations are running locally and syncing to Google Sheets in the background.'
    });
  }

  // Active sync interface on window.SM_SECURE
  window.SM_SECURE = {
    deviceId: deviceId,
    backendUrl: backendUrl,
    backendKey: backendKey,
    verifyAdminPassword: verifyAdminPassword,
    call: call,
    callBg: callBg,
    rawPost: rawPost,
    flushQueue: flushQueue,
    scheduleFlush: scheduleFlush,
    getQueue: getQueue,
    queueLength: queueLength,
    onStatusChange: onStatusChange,
    orderUpsert: orderUpsert,
    orderDelete: orderDelete,
    orderCancelOrRefund: orderCancelOrRefund,
    saveAll: saveAll,
    sheetWrite: sheetWrite,
    setSetting: setSetting,
    getSetting: getSetting,
    getAll: getAll,
    testConnection: testConnection,
    setupSheets: setupSheets,
    pwStatus: pwStatus,
    pwChange: pwChange,
    getSession: getSession,
    isSessionValid: isSessionValid,
    login: login,
    logout: logout,
    refundWithAdmin: refundWithAdmin,
    syncInfo: syncInfo,
    aiStatus: aiStatus,
    aiAsk: aiAsk
  };

  // Live header badge updater — shows real background upload status without popups
  function updateHeaderSyncBadge_(info) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('sheetsHeaderBadge');
    if (!el) return;
    el.classList.remove('badge-success', 'badge-warning', 'badge-danger', 'badge-info', 'badge-muted');
    var label = 'Sheets: Ready';
    var cls = 'badge-muted';
    var tip = 'Click to sync now';

    if (!backendUrl()) {
      label = 'Sheets: No URL';
      cls = 'badge-muted';
      tip = 'Set Google Apps Script URL in Settings';
    } else if (!info.online) {
      label = info.queueLength > 0 ? ('Offline · ' + info.queueLength + ' queued') : 'Sheets: Offline';
      cls = 'badge-danger';
      tip = 'Changes are safely queued locally';
    } else if (info.syncing) {
      label = info.queueLength > 0 ? ('Syncing (' + info.queueLength + ')…') : 'Syncing…';
      cls = 'badge-info';
      tip = 'Uploading background changes to Google Sheets';
    } else if (/unauthorized/i.test(info.lastError || '')) {
      label = 'Sheets: Key Needed';
      cls = 'badge-danger';
      tip = 'POS API key missing or wrong — Settings → Online Ordering';
    } else if (info.queueLength > 0) {
      label = info.lastError ? ('Retry (' + info.queueLength + ')') : ('Pending (' + info.queueLength + ')');
      cls = 'badge-warning';
      tip = info.lastError ? ('Retrying automatically: ' + info.lastError) : 'Queued for automatic background upload';
    } else if (info.lastSyncedAt) {
      var timeStr = '';
      try { timeStr = new Date(info.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch (e) {}
      label = timeStr ? ('Synced ' + timeStr) : 'Sheets: Live';
      cls = 'badge-success';
      tip = 'All data uploaded to Google Sheets (Click to sync now)';
    }

    el.classList.add(cls);
    el.title = tip;
    el.style.cursor = 'pointer';
    el.textContent = '';
    var icon = document.createElement('i');
    icon.className = info.syncing ? 'fas fa-rotate fa-spin' : 'fab fa-google';
    el.appendChild(icon);
    el.appendChild(document.createTextNode(' ' + label));
  }

  onStatusChange(updateHeaderSyncBadge_);

  function attachBadgeClick_() {
    var el = document.getElementById('sheetsHeaderBadge');
    if (el && !el.dataset.smSyncBound) {
      el.dataset.smSyncBound = '1';
      el.addEventListener('click', function () {
        if (queueLength() > 0 && backendUrl()) {
          flushQueue().catch(function () {});
        }
      });
    }
    updateHeaderSyncBadge_(syncInfo());
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attachBadgeClick_);
    else attachBadgeClick_();
  }

  // Auto-flush on reconnection, tab focus, startup, and 10s background interval
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', function () {
      retryBackoffMs = 1500;
      flushQueue().catch(function () {});
    });
    window.addEventListener('pagehide', function () {
      try {
        var q = getQueue();
        if (q.length > 0 && navigator.onLine && backendUrl()) {
          var first = q[0];
          var safeBody = clampSettingPayload_(first.action, first.body);
          var body = Object.assign({ action: first.action, device: deviceId(), clientTime: nowIso() }, safeBody || {});
          var apiKey = backendKey();
          if (apiKey) body.apiKey = apiKey;
          var s = JSON.stringify(body);
          if (s.length < 48000) {
            fetch(backendUrl(), { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: s, keepalive: true }).catch(function () {});
          }
        }
      } catch (e) {}
    });
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && queueLength() > 0) {
        flushQueue().catch(function () {});
      }
    });
  }
  if (typeof setTimeout === 'function') {
    setTimeout(function () {
      if (queueLength() > 0 && typeof navigator !== 'undefined' && navigator.onLine) {
        flushQueue().catch(function () {});
      }
    }, 1800);
  }
  // Auto-flush on reconnection, tab focus, startup, and 5s live background interval
  if (typeof setInterval === 'function') {
    setInterval(function () {
      if (typeof navigator !== 'undefined' && navigator.onLine && queueLength() > 0) {
        flushQueue().catch(function () {});
      }
    }, 5000);
  }

})(window);
