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

  function enqueue(action, body) {
    var q = getQueue();
    // Key-based deduplication for whole sheet replaces
    if (action === 'replace' && body && body.sheet) {
      q = q.filter(function (it) { return !(it.action === 'replace' && it.body && it.body.sheet === body.sheet); });
    }
    q.push({
      id: uid(),
      action: action,
      body: body,
      createdAt: nowIso(),
      attempts: 0
    });
    setQueue(q);
    return q[q.length - 1].id;
  }

  function rawPost(action, body) {
    var url = backendUrl();
    if (!url) return Promise.reject(new Error('Google Apps Script URL is not configured.'));

    var payload = Object.assign({ action: action }, body || {});
    payload.device = deviceId();
    payload.clientTime = nowIso();
    var apiKey = backendKey();
    if (apiKey) payload.apiKey = apiKey;

    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (json) {
      if (json && json.error === 'unauthorized') { warnUnauthorized(); throw new Error('unauthorized'); }
      return json;
    });
  }

  function call(action, body, opts) {
    opts = opts || {};
    var url = backendUrl();

    if (!url) {
      // No URL configured yet -> store locally without failing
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
      return res || { ok: true };
    }).catch(function (e) {
      if (opts.queueOnOffline) {
        try { enqueue(action, body); } catch (err) {}
        return { ok: true, queued: true, reason: 'network' };
      }
      return { ok: false, error: 'call_failed', message: String(e && e.message ? e.message : e) };
    });
  }

  function flushQueue() {
    var url = backendUrl();
    if (!url || !navigator.onLine) return Promise.resolve(false);

    var q = getQueue();
    if (!q || q.length === 0) return Promise.resolve(true);

    var remaining = [];
    var chain = Promise.resolve();

    q.forEach(function (item) {
      chain = chain.then(function () {
        return rawPost(item.action, item.body).catch(function (err) {
          // Wrong / missing API key: keep the change and do not count it as a failed attempt.
          if (err && /unauthorized/.test(String(err.message))) { remaining.push(item); return; }
          item.attempts = (item.attempts || 0) + 1;
          if (item.attempts < 10) remaining.push(item);
        });
      });
    });

    return chain.then(function () {
      setQueue(remaining);
      if (typeof window.toast === 'function' && q.length > remaining.length) {
        window.toast('Synced ' + (q.length - remaining.length) + ' offline change(s) to Google Sheets', 'success');
      }
      return remaining.length === 0;
    });
  }

  function orderUpsert(order, meta) {
    return call('orderUpsert', { order: order, meta: meta || {} }, { queueOnOffline: true });
  }

  function orderDelete(orderId, reason) {
    return call('orderDelete', { orderId: orderId, reason: reason }, { queueOnOffline: true });
  }

  function orderCancelOrRefund(orderId, status, refundAmount, reason) {
    return call('orderCancelOrRefund', {
      orderId: orderId,
      status: status,
      refundAmount: refundAmount,
      reason: reason
    }, { queueOnOffline: true });
  }

  function saveAll(allData) {
    return call('saveAll', { data: allData });
  }

  function sheetWrite(action, sheet, extra) {
    return call(action, Object.assign({ sheet: sheet }, extra || {}), { queueOnOffline: true });
  }

  function setSetting(key, value) {
    return call('setSetting', { key: key, value: value }, { queueOnOffline: true });
  }

  function getSetting(key) {
    return call('getSetting', { key: key });
  }

  function getAll() {
    var url = backendUrl();
    if (!url) return Promise.reject(new Error('Google Apps Script URL is not set.'));
    // Try GET first, fallback to POST
    return fetch(url + '?action=getAll' + keyQuery()).then(function (r) {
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
    // A public ping always answers "ok"; the key is verified with a harmless read of the original POS API.
    return fetch(url + '?action=getSheet&sheet=Settings' + keyQuery()).then(function (r) {
      if (!r.ok) return false;
      return r.json().then(function (j) {
        if (j && j.error === 'unauthorized') { warnUnauthorized(); return false; }
        return !!(j && j.ok);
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

  function getRolePassword(targetRole) {
    targetRole = String(targetRole || '').toLowerCase();
    try {
      var stored = localStorage.getItem('sm_pw_' + targetRole);
      if (stored && String(stored).trim()) return String(stored).trim();
      if (targetRole === 'admin' && window.APP && window.APP.settings && window.APP.settings.password) {
        return String(window.APP.settings.password).trim();
      }
    } catch (e) {}
    return '1234';
  }

  function setRolePassword(targetRole, newPass) {
    targetRole = String(targetRole || '').toLowerCase();
    try {
      localStorage.setItem('sm_pw_' + targetRole, String(newPass).trim());
      if (targetRole === 'admin' && window.APP && window.APP.settings) {
        window.APP.settings.password = String(newPass).trim();
        localStorage.setItem('sm_settings', JSON.stringify(window.APP.settings));
      }
    } catch (e) {}
  }

  function pwStatus() {
    var adminPw = getRolePassword('admin');
    var cashierPw = getRolePassword('cashier');
    var staffPw = getRolePassword('staff');

    return Promise.resolve({
      ok: true,
      roles: [
        { role: 'admin', label: 'Admin', isDefault: adminPw === '1234', version: 1 },
        { role: 'cashier', label: 'Cashier', isDefault: cashierPw === '1234', version: 1 },
        { role: 'staff', label: 'Staff', isDefault: staffPw === '1234', version: 1 }
      ]
    });
  }

  function pwChange(targetRole, currentAdminPass, newPass, version) {
    var actualAdminPw = getRolePassword('admin');
    if (String(currentAdminPass).trim() !== actualAdminPw) {
      return Promise.resolve({ ok: false, message: 'Current Admin password is incorrect.' });
    }
    newPass = String(newPass == null ? '' : newPass).trim();
    if (!newPass || newPass.length < 4) {
      return Promise.resolve({ ok: false, message: 'New password must be at least 4 characters.' });
    }
    setRolePassword(targetRole, newPass);
    // Read it back: if it did not stick (storage full / blocked) tell the user instead of pretending.
    if (getRolePassword(targetRole) !== newPass) {
      return Promise.resolve({ ok: false, message: 'Password could not be saved on this PC. Please try again.' });
    }
    // (The password is intentionally NOT sent to Google Sheets any more.)
    return Promise.resolve({ ok: true, message: targetRole + ' password updated successfully!' });
  }

  // One session slot PER dashboard role, so a Cashier login can never open the Admin dashboard.
  function sessionKey(role) { return 'smfoods_session_' + String(role || window.SM_ROLE || 'admin').toLowerCase(); }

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
    return String(entered == null ? '' : entered).trim() === getRolePassword('admin');
  }

  function isSessionValid() {
    var s = getSession();
    if (!s) return false;
    if (window.SM_ROLE && s.role !== window.SM_ROLE) return false;
    return true;
  }

  function login(loginRole, password, operatorName) {
    var expected = getRolePassword(loginRole);
    if (String(password).trim() === expected) {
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
      } catch (e) {}
      return Promise.resolve({
        ok: true,
        role: loginRole,
        actor: actor,
        mustChange: expected === '1234'
      });
    }
    return Promise.resolve({
      ok: false,
      message: 'Invalid password. (Default is 1234)'
    });
  }

  function logout() {
    try {
      sessionStorage.removeItem(sessionKey());
      sessionStorage.removeItem('sm_logged');
      sessionStorage.removeItem('smfoods_operator_name');
    } catch (e) {}
  }

  // Forgot-password reset. Caller (dashboard-security.js) has ALREADY verified the creator password.
  function resetRolePassword(targetRole, newPass) {
    targetRole = String(targetRole || '').toLowerCase();
    newPass = String(newPass == null ? '' : newPass).trim();
    if (['admin', 'cashier', 'staff'].indexOf(targetRole) < 0) return { ok: false, message: 'Unknown dashboard.' };
    if (newPass.length < 4) return { ok: false, message: 'New password must be at least 4 characters.' };
    setRolePassword(targetRole, newPass);
    if (getRolePassword(targetRole) !== newPass) return { ok: false, message: 'Password could not be saved on this PC.' };
    return { ok: true, message: targetRole + ' password has been reset.' };
  }

  function refundWithAdmin(orderId, reason, adminPass) {
    return orderCancelOrRefund(orderId, 'refunded', 0, reason);
  }

  function syncInfo() {
    return {
      queueLength: queueLength(),
      backendUrl: backendUrl(),
      deviceId: deviceId(),
      online: navigator.onLine
    };
  }

  function aiStatus() {
    return Promise.resolve({ ok: true, ready: true, model: 'SM Food POS Assistant' });
  }

  function aiAsk(text, ctx) {
    return Promise.resolve({
      ok: true,
      answer: 'SM Food POS Assistant: All operations are running locally and syncing to Google Sheets.'
    });
  }

  // Active sync interface on window.SM_SECURE
  window.SM_SECURE = {
    deviceId: deviceId,
    backendUrl: backendUrl,
    backendKey: backendKey,
    verifyAdminPassword: verifyAdminPassword,
    resetRolePassword: resetRolePassword,
    call: call,
    rawPost: rawPost,
    flushQueue: flushQueue,
    getQueue: getQueue,
    queueLength: queueLength,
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

  // Auto-flush on reconnection and periodic interval
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', function () {
      flushQueue().catch(function () {});
    });
  }
  if (typeof setInterval === 'function') {
    setInterval(function () {
      if (typeof navigator !== 'undefined' && navigator.onLine && queueLength() > 0) {
        flushQueue().catch(function () {});
      }
    }, 30000);
  }

})(window);
