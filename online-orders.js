/* ============================================================
   SM FOOD'S POS — online-orders.js  (Online QR ordering → POS)
   ------------------------------------------------------------
   Loaded on admin.html and cashier.html (after dashboard-security.js).

   Customer scans QR → Blogger page → order saved in Google Sheets (status Pending)
   → THIS FILE polls Google Apps Script every 5 s (3–5 s allowed)
   → shows a "NEW ONLINE ORDER" popup → CONFIRM / REJECT
   → CONFIRM: Sheets = Confirmed (+time)  →  addOnlineOrderToPOS() (app.js)
              = normal POS order (source ONLINE) → KDS → receipt print.
   → REJECT : Sheets = Rejected (+time). Nothing is added or printed.

   Safety
   - One polling timer only; stopped when the page closes.
   - A local ledger (localStorage → also in the permanent data folder) remembers every decision,
     so an order can never be added or printed twice, even after a restart or a lost connection.
   - If the internet drops: decisions are kept and synced to Sheets later (retry with back-off).
   - The POS API key is typed once in Settings → Online Ordering. It is never in the Blogger page.
   ============================================================ */
(function (window) {
  'use strict';

  if (window.__smOnlineOrdersLoaded) return;          // never load twice (would create 2 timers)
  window.__smOnlineOrdersLoaded = true;

  // ── constants ──────────────────────────────────────────────
  var LS_KEY      = 'sm_pos_api_key';
  var LS_SETTINGS = 'sm_online_settings_v1';
  var LS_LEDGER   = 'sm_online_ledger_v1';
  var DEFAULTS    = { enabled: true, intervalSec: 5, sound: true, autoPrint: true };
  var LEDGER_KEEP_DAYS = 30;
  var REQUEST_TIMEOUT_MS = 12000;

  // ── tiny helpers ───────────────────────────────────────────
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function money(n) {
    if (typeof window.money === 'function') return window.money(n);
    return Number(n || 0).toLocaleString('en-US');
  }
  function toast(msg, type, ms) { try { if (typeof window.toast === 'function') window.toast(msg, type || 'info', ms || 3500); } catch (e) {} }
  function nowIso() { return new Date().toISOString(); }
  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout')); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  // ── configuration ──────────────────────────────────────────
  function getSettings() {
    var s = Object.assign({}, DEFAULTS, readJSON(LS_SETTINGS, {}));
    s.intervalSec = Math.min(5, Math.max(3, Number(s.intervalSec) || 5));
    return s;
  }
  function saveSettings(patch) { writeJSON(LS_SETTINGS, Object.assign(getSettings(), patch || {})); }
  function apiKey() { try { return String(localStorage.getItem(LS_KEY) || '').trim(); } catch (e) { return ''; } }
  function backendUrl() {
    try {
      return String((window.SM_SECURE && window.SM_SECURE.backendUrl && window.SM_SECURE.backendUrl()) ||
        (window.APP && window.APP.settings && window.APP.settings.googleSheetURL) || localStorage.getItem('sm_gs_url') || '').trim();
    } catch (e) { return ''; }
  }
  function deviceId() { try { return window.SM_SECURE.deviceId(); } catch (e) { return 'DEV-desktop'; } }

  // ── ledger: every online order decision, so nothing is added / printed twice ──
  // state: confirming | confirmed | rejecting | rejected | other
  var ledger = readJSON(LS_LEDGER, {});
  function saveLedger() { writeJSON(LS_LEDGER, ledger); }
  function pruneLedger() {
    var cutoff = Date.now() - LEDGER_KEEP_DAYS * 86400000, changed = false;
    Object.keys(ledger).forEach(function (id) {
      var e = ledger[id];
      var done = e.state === 'confirmed' || e.state === 'rejected' || e.state === 'other';
      if (done && e.serverSynced !== false && Date.parse(e.at || '') < cutoff) { delete ledger[id]; changed = true; }
    });
    if (changed) saveLedger();
  }

  // ── runtime state ──────────────────────────────────────────
  var running = false;
  var timer = null;
  var inflight = false;
  var abortCtl = null;
  var rev = 0;                       // last revision seen from the server
  var failures = 0;
  var recovered = false;
  var status = { state: 'idle', lastOkAt: null, lastError: '', rev: 0 };
  var queue = [];                    // orders waiting for a decision (popup shows queue[0])
  var shown = {};                    // id → true: already notified in this session
  var busy = {};                     // id → true: decision in progress
  var minimized = false;
  var rejectArmed = null;
  var syncRetry = {};                // id → { next: ms timestamp, tries: n }

  var recentOrders = [];               // recent online orders fetched for dashboard view

  function setStatus(state, err) {
    status.state = state;
    if (err !== undefined) status.lastError = err || '';
    if (state === 'live') { status.lastOkAt = nowIso(); status.lastError = ''; }
    status.rev = rev;
    renderPill();
    renderSettingsStatus();
    renderOnlinePage();
  }

  // ── server calls ───────────────────────────────────────────
  function pollServer(opts) {
    opts = opts || {};
    var url = backendUrl();
    var key = apiKey();
    if (!url) return Promise.reject(new Error('no_url'));
    var sinceVal = opts.forceReset ? 0 : rev;
    var qs = url + '?action=onlinePoll&since=' + encodeURIComponent(sinceVal) +
      (key ? '&key=' + encodeURIComponent(key) : '') +
      (opts.includeRecent ? '&includeRecent=1' : '');
    abortCtl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var t = abortCtl ? setTimeout(function () { try { abortCtl.abort(); } catch (e) {} }, REQUEST_TIMEOUT_MS) : null;
    return fetch(qs, abortCtl ? { method: 'GET', signal: abortCtl.signal, cache: 'no-store' } : { method: 'GET', cache: 'no-store' })
      .then(function (r) { if (t) clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function (e) { if (t) clearTimeout(t); throw e; });
  }

  // Confirm / Reject on the server (idempotent, first terminal wins).
  function updateServer(orderId, newStatus, posOrderId) {
    if (!window.SM_SECURE || !window.SM_SECURE.rawPost) return Promise.reject(new Error('no_secure_module'));
    var body = { orderId: orderId, status: newStatus, actor: actorName(), device: deviceId() };
    if (posOrderId) body.posOrderId = posOrderId;
    return withTimeout(window.SM_SECURE.rawPost('onlineOrderUpdate', body), 20000).then(function (res) {
      if (!res) throw new Error('empty_response');
      if (res.ok === false) {
        var err = new Error(res.error || res.message || 'update_failed');
        err.server = res;
        throw err;
      }
      return res;
    });
  }
  function actorName() {
    try { return (window.SM_SECURE.getSession() || {}).actor || 'POS'; } catch (e) { return 'POS'; }
  }

  // ── normalise a server row for the popup / POS ─────────────
  function normalise(o) {
    return {
      onlineId: String(o.id),
      date: o.date || nowIso(),
      customer: o.customer || 'Online Customer',
      phone: o.phone || '',
      type: (function (t) { t = String(t || '').toLowerCase().replace(/[^a-z]/g, ''); return t === 'delivery' ? 'Delivery' : (t === 'dinein' ? 'Dine In' : 'Pickup'); })(o.type),
      table: o.table || '',
      address: o.address || '',
      items: (o.items || []).map(function (it) {
        return { name: it.name, size: it.size || '', price: Number(it.price) || 0, qty: Number(it.qty) || 1, category: it.category || '', isDeal: !!it.isDeal, type: it.type || '' };
      }),
      subtotal: Number(o.subtotal) || 0,
      deliveryCharge: Number(o.deliveryCharge) || 0,
      total: Number(o.total) || 0,
      notes: o.notes || '',
      paymentStatus: o.paymentStatus || 'Pending'
    };
  }

  // ── polling loop (ONE timer, no overlapping requests) ──────
  function isReady() {
    try {
      if (!window.APP || !window.APP.currentShift) return false;
      var root = $('appRoot');
      if (root && root.style.display === 'none') return false;
      if (window.SM_SECURITY && typeof window.SM_SECURITY.isLoggedIn === 'function' && !window.SM_SECURITY.isLoggedIn()) return false;
      return true;
    } catch (e) { return false; }
  }

  function schedule(ms) {
    if (!running) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(tick, ms);
  }

  function nextDelay() {
    var base = getSettings().intervalSec * 1000;
    if (failures <= 0) return base;
    return Math.min(30000, base * Math.pow(2, Math.min(failures, 4)));
  }

  function tick(opts) {
    opts = opts || {};
    timer = null;
    if (!running) return;
    var cfg = getSettings();
    if (!cfg.enabled) { setStatus('disabled'); return schedule(5000); }
    if (!isReady()) return schedule(1000);
    if (!backendUrl()) { setStatus('no_config', 'Google Apps Script URL is not set (Settings -> Google Sheets).'); return schedule(5000); }
    if (inflight) return schedule(800);

    if (!recovered) { recovered = true; recoverLedger(); }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline', 'No internet connection');
      retrySyncs();
      return schedule(3000);
    }

    var pageEl = $('pageOnlineOrders');
    var includeRecent = !!(opts.includeRecent || (pageEl && pageEl.classList.contains('active')));

    inflight = true;
    pollServer({ forceReset: !!opts.forceReset, includeRecent: includeRecent }).then(function (res) {
      if (res && res.error === 'unauthorized') { var e = new Error('unauthorized'); throw e; }
      if (!res || res.ok !== true) throw new Error((res && (res.message || res.error)) || 'bad_response');
      failures = 0;
      handlePoll(res);
      setStatus('live');
    }).catch(function (e) {
      failures++;
      var msg = String(e && e.message || e);
      if (/unauthorized/.test(msg)) setStatus('auth_error', 'POS API key is required or incorrect. Paste the key in Settings -> Online Ordering (or run showOnlineApiKey in Apps Script).');
      else if (/abort|timeout|Failed to fetch|NetworkError|HTTP/i.test(msg)) setStatus('offline', 'Cannot reach Google Apps Script (' + msg + ')');
      else setStatus('error', msg);
    }).then(function () {
      inflight = false;
      try { retrySyncs(); } catch (e) {}
      schedule(nextDelay());
    });
  }

  function start() {
    if (running) return;                 // never create a second timer
    running = true;
    pruneLedger();
    schedule(1200);
  }

  function stop() {
    running = false;
    if (timer) { clearTimeout(timer); timer = null; }
    if (abortCtl) { try { abortCtl.abort(); } catch (e) {} }
    stopAlert();
  }

  function pollNow(opts) {
    if (!running) return;
    if (timer) { clearTimeout(timer); timer = null; }
    if (opts && opts.forceReset) rev = 0;
    tick(opts || { includeRecent: true });
  }

  // ── processing a poll response ─────────────────────────────
  function handlePoll(res) {
    var orders = res.orders || [];
    orders.forEach(function (o) { consider(o); });
    if (Array.isArray(res.recent)) {
      recentOrders = res.recent.map(function (o) {
        return Object.assign(normalise(o), {
          status: o.status || 'Pending',
          posOrderId: o.posOrderId || '',
          confirmedAt: o.confirmedAt || '',
          rejectedAt: o.rejectedAt || ''
        });
      });
    }
    if (typeof res.rev === 'number') rev = res.rev;
    status.rev = rev;
    renderOnlinePage();
  }

  function consider(o) {
    if (!o || !o.id) return;
    var id = String(o.id);
    var led = ledger[id];
    if (o.status === 'Pending') {
      if (led) return;                                  // already decided here (will sync) → never show again
      if (shown[id]) return;                            // already notified this session
      if (findLocalOrder(id)) return;                   // already in POS (e.g. ledger lost) → never add twice
      shown[id] = true;
      queue.push(normalise(o));
      newOrderAlert(queue[queue.length - 1]);
      render();
      return;
    }
    // Server says Confirmed / Rejected.
    var qi = indexInQueue(id);
    if (qi >= 0 && !busy[id]) {
      queue.splice(qi, 1);
      ledger[id] = { state: 'other', at: nowIso(), serverSynced: true, by: o.handledBy || '' };
      saveLedger();
      toast('Order ' + id + ' dusre terminal par ' + String(o.status).toLowerCase() + ' ho chuka hai.', 'info', 4500);
      render();
    }
  }

  function indexInQueue(id) {
    for (var i = 0; i < queue.length; i++) if (queue[i].onlineId === id) return i;
    return -1;
  }
  function findLocalOrder(id) {
    try { return (window.APP.orders || []).find(function (x) { return x.onlineOrderId === id; }) || null; } catch (e) { return null; }
  }

  // ── decisions ──────────────────────────────────────────────
  function confirmOrder(id) {
    var idx = indexInQueue(id);
    if (idx < 0 || busy[id]) return;
    var on = queue[idx];
    busy[id] = true;
    rejectArmed = null;
    render();

    // Open the print window NOW (inside the click) like the normal checkout does.
    var printWindow = null;
    if (getSettings().autoPrint) { try { printWindow = window.open('', '_blank', 'width=420,height=720'); } catch (e) { printWindow = null; } }

    // Remember the decision BEFORE anything else (crash-safe).
    ledger[id] = { state: 'confirming', at: nowIso(), serverSynced: false, snapshot: on };
    saveLedger();

    attemptServer(id, 'Confirmed', null, 2).then(function (srv) {
      if (srv && srv.transitioned === false) {
        // Another terminal already handled it → do NOT add or print here.
        ledger[id] = { state: 'other', at: nowIso(), serverSynced: true, by: srv.handledBy || '' };
        saveLedger();
        if (printWindow) { try { printWindow.close(); } catch (e) {} }
        toast('Order ' + id + ' pehle hi ' + String(srv.status || 'handled').toLowerCase() + ' ho chuka hai (dusra terminal).', 'warning', 5000);
        return null;
      }
      ledger[id].serverSynced = !!(srv && srv.transitioned);
      saveLedger();
      return completeLocal(id, on, printWindow);
    }).then(function (done) {
      removeFromQueue(id);
      delete busy[id];
      minimized = false;
      render();
      if (done && done.ok) {
        toast('Order ' + done.order.id + ' confirm — kitchen (KDS) ko bhej diya gaya' + (done.duplicate ? ' (already added)' : ''), 'success', 4500);
        if (ledger[id] && ledger[id].serverSynced) linkPosId(id, done.order.id);
      }
    }).catch(function (e) {
      delete busy[id];
      console.error('[online-orders] confirm failed', e);
      toast('Confirm fail: ' + (e && e.message ? e.message : e), 'error', 6000);
      render();
    });
  }

  // Server first; on network trouble retry a couple of times, then carry on locally (sync is retried later).
  function attemptServer(id, newStatus, posId, retries) {
    return updateServer(id, newStatus, posId).catch(function (err) {
      var srvErr = err && err.server && err.server.error;
      if (srvErr === 'order_not_found') { return { transitioned: false, status: 'not found on server' }; }
      if (retries > 0) {
        return new Promise(function (r) { setTimeout(r, 1500); }).then(function () { return attemptServer(id, newStatus, posId, retries - 1); });
      }
      return null;      // offline / server error → local-first, retried later
    });
  }

  function completeLocal(id, on, printWindow) {
    if (typeof window.addOnlineOrderToPOS !== 'function') return Promise.reject(new Error('POS integration missing (app.js)'));
    return window.addOnlineOrderToPOS(on, { print: getSettings().autoPrint, printWindow: printWindow }).then(function (res) {
      if (res && res.ok) {
        ledger[id] = Object.assign({}, ledger[id], { state: 'confirmed', posOrderId: res.order.id, at: nowIso() });
        delete ledger[id].snapshot;
        saveLedger();
        if (!ledger[id].serverSynced) syncRetry[id] = { next: 0, tries: 0 };
      }
      return res;
    });
  }

  function linkPosId(id, posId) {
    updateServer(id, 'Confirmed', posId).catch(function () { /* cosmetic only */ });
  }

  function rejectOrder(id) {
    var idx = indexInQueue(id);
    if (idx < 0 || busy[id]) return;
    busy[id] = true;
    rejectArmed = null;
    render();
    ledger[id] = { state: 'rejecting', at: nowIso(), serverSynced: false };
    saveLedger();
    attemptServer(id, 'Rejected', null, 2).then(function (srv) {
      if (srv && srv.transitioned === false) {
        ledger[id] = { state: 'other', at: nowIso(), serverSynced: true, by: srv.handledBy || '' };
        toast('Order ' + id + ' pehle hi ' + String(srv.status || 'handled').toLowerCase() + ' ho chuka hai.', 'warning', 5000);
      } else if (srv && srv.transitioned) {
        ledger[id] = { state: 'rejected', at: nowIso(), serverSynced: true };
        toast('Order ' + id + ' reject kar diya gaya.', 'info', 3500);
      } else {
        syncRetry[id] = { next: 0, tries: 0 };          // offline → keep 'rejecting', retry later
        toast('Reject save ho gaya — internet aane par Sheets update ho jayegi.', 'warning', 5000);
      }
      saveLedger();
    }).then(function () {
      removeFromQueue(id);
      delete busy[id];
      render();
    });
  }

  function removeFromQueue(id) {
    var i = indexInQueue(id);
    if (i >= 0) queue.splice(i, 1);
  }

  // ── retry failed synchronisation (never duplicates: the server decides) ──
  function retrySyncs() {
    var now = Date.now();
    Object.keys(ledger).forEach(function (id) {
      var e = ledger[id];
      if (!e || e.serverSynced !== false) return;
      if (e.state !== 'confirmed' && e.state !== 'rejecting' && e.state !== 'rejected') return;
      var r = syncRetry[id] || (syncRetry[id] = { next: 0, tries: 0 });
      if (r.running || now < r.next) return;
      r.running = true;
      var target = e.state === 'confirmed' ? 'Confirmed' : 'Rejected';
      updateServer(id, target, e.posOrderId).then(function (srv) {
        if (srv.transitioned === false) {
          // Another terminal got there first while we were offline.
          e.serverSynced = true;
          if (target === 'Confirmed') toast('Order ' + id + ' dusre terminal par bhi confirm hua — duplicate check karein (POS ' + (e.posOrderId || '') + ').', 'warning', 9000);
        } else {
          e.serverSynced = true;
          if (e.state === 'rejecting') e.state = 'rejected';
        }
        delete syncRetry[id];
        saveLedger();
      }).catch(function (err) {
        r.running = false;
        r.tries++;
        r.next = Date.now() + Math.min(60000, 3000 * Math.pow(2, Math.min(r.tries, 5)));
        if (err && err.server && err.server.error === 'order_not_found') { e.serverSynced = true; saveLedger(); }
      });
    });
  }

  // After a crash / restart: finish any half-done confirmation (never prints twice – printedAt guard).
  function recoverLedger() {
    Object.keys(ledger).forEach(function (id) {
      var e = ledger[id];
      if (!e) return;
      if (e.state === 'confirming' && e.snapshot) {
        var existing = findLocalOrder(id);
        if (existing) {
          ledger[id] = Object.assign({}, e, { state: 'confirmed', posOrderId: existing.id });
          delete ledger[id].snapshot;
          saveLedger();
          return;
        }
        completeLocal(id, e.snapshot, null).then(function (res) {
          if (res && res.ok) toast('Order ' + id + ' restart ke baad mukammal add kar diya gaya.', 'success', 5000);
        }).catch(function (err) { console.warn('[online-orders] recovery failed', id, err); recovered = false; });
        syncRetry[id] = { next: 0, tries: 0 };
      } else if (e.state === 'rejecting') {
        syncRetry[id] = syncRetry[id] || { next: 0, tries: 0 };
      }
    });
  }

  // ══════════════════════════════════════════════════════════
  //  UI — popup (same design language as the POS: accent orange, rounded cards)
  // ══════════════════════════════════════════════════════════
  var styleInjected = false;
  function injectStyle() {
    if (styleInjected || !document.head) return;
    styleInjected = true;
    var css = '' +
      '.sm-oo-overlay{position:fixed;inset:0;z-index:100000;background:rgba(43,27,20,.62);backdrop-filter:blur(3px);display:none;align-items:center;justify-content:center;padding:16px}' +
      '.sm-oo-overlay.show{display:flex}' +
      '.sm-oo-box{background:var(--surface,#fff);width:min(620px,100%);max-height:94vh;display:flex;flex-direction:column;border-radius:var(--radius-xl,20px);box-shadow:0 24px 70px rgba(0,0,0,.4);overflow:hidden;animation:smOoPop .28s ease}' +
      '@keyframes smOoPop{from{transform:translateY(14px) scale(.97);opacity:0}to{transform:none;opacity:1}}' +
      '@keyframes smOoPulse{0%,100%{box-shadow:0 0 0 0 rgba(230,126,34,.55)}50%{box-shadow:0 0 0 12px rgba(230,126,34,0)}}' +
      '.sm-oo-head{background:linear-gradient(135deg,var(--brand-dark,#2b1b14),var(--brand-mid,#5a2e1e));color:#fff;padding:16px 20px;display:flex;align-items:center;gap:12px}' +
      '.sm-oo-bell{width:44px;height:44px;border-radius:50%;background:var(--accent,#e67e22);display:flex;align-items:center;justify-content:center;font-size:20px;animation:smOoPulse 1.4s infinite;flex:none}' +
      '.sm-oo-head h2{margin:0;font-size:1.15rem;letter-spacing:.4px}' +
      '.sm-oo-head small{opacity:.8;display:block;margin-top:2px}' +
      '.sm-oo-count{margin-left:auto;background:rgba(255,255,255,.16);border-radius:var(--radius-pill,50px);padding:4px 12px;font-size:.78rem;font-weight:700;white-space:nowrap}' +
      '.sm-oo-body{padding:16px 20px;overflow:auto;display:flex;flex-direction:column;gap:12px}' +
      '.sm-oo-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}' +
      '.sm-oo-cell{background:var(--soft,#f8fafc);border:1px solid var(--border,#e9edf2);border-radius:var(--radius,12px);padding:9px 12px}' +
      '.sm-oo-cell label{display:block;font-size:.68rem;text-transform:uppercase;letter-spacing:.5px;color:var(--muted,#6a7a8a);margin-bottom:2px;font-weight:700}' +
      '.sm-oo-cell b{font-size:.95rem;word-break:break-word}' +
      '.sm-oo-cell.wide{grid-column:1/-1}' +
      '.sm-oo-items{border:1px solid var(--border,#e9edf2);border-radius:var(--radius,12px);overflow:hidden}' +
      '.sm-oo-items table{width:100%;border-collapse:collapse;font-size:.88rem}' +
      '.sm-oo-items th{background:var(--soft,#f8fafc);text-align:left;padding:7px 10px;font-size:.7rem;text-transform:uppercase;color:var(--muted,#6a7a8a)}' +
      '.sm-oo-items td{padding:7px 10px;border-top:1px solid var(--border,#e9edf2)}' +
      '.sm-oo-items td.n,.sm-oo-items th.n{text-align:right;white-space:nowrap}' +
      '.sm-oo-sz{display:inline-block;margin-left:6px;font-size:.7rem;background:var(--accent-soft,#fef5ed);color:var(--accent-dark,#c56613);border-radius:6px;padding:1px 6px;font-weight:700}' +
      '.sm-oo-totals{display:flex;flex-direction:column;gap:4px;font-size:.9rem}' +
      '.sm-oo-totals div{display:flex;justify-content:space-between}' +
      '.sm-oo-totals .t{font-size:1.25rem;font-weight:800;border-top:2px dashed var(--border-dark,#d8dee6);padding-top:8px;margin-top:4px}' +
      '.sm-oo-table{background:var(--accent,#e67e22);color:#fff;border-radius:var(--radius,12px);padding:12px;text-align:center;font-size:1.7rem;font-weight:900;letter-spacing:1px}' +
      '.sm-oo-table small{display:block;font-size:.75rem;font-weight:600;letter-spacing:0;opacity:.92;margin-top:2px}' +
      '.sm-oo-note{background:var(--warning-soft,#fef9e7);border:1px solid #f5d77a;border-radius:var(--radius,12px);padding:10px 12px;font-size:.9rem}' +
      '.sm-oo-note b{display:block;font-size:.68rem;text-transform:uppercase;letter-spacing:.5px;color:#9a6b00;margin-bottom:2px}' +
      '.sm-oo-foot{padding:14px 20px;border-top:1px solid var(--border,#e9edf2);background:var(--soft,#f8fafc);display:flex;flex-direction:column;gap:8px}' +
      '.sm-oo-btns{display:grid;grid-template-columns:1.4fr 1fr;gap:10px}' +
      '.sm-oo-btn{border:0;border-radius:var(--radius,12px);padding:15px 12px;font-size:1rem;font-weight:800;cursor:pointer;color:#fff;letter-spacing:.3px;transition:transform .1s,box-shadow .15s,opacity .15s}' +
      '.sm-oo-btn:active:not(:disabled){transform:scale(.98)}' +
      '.sm-oo-btn:disabled{opacity:.55;cursor:not-allowed}' +
      '.sm-oo-btn.ok{background:var(--success,#27ae60)}.sm-oo-btn.ok:hover:not(:disabled){background:#219a52;box-shadow:0 6px 16px rgba(39,174,96,.35)}' +
      '.sm-oo-btn.no{background:var(--danger,#e74c3c)}.sm-oo-btn.no:hover:not(:disabled){background:#c0392b;box-shadow:0 6px 16px rgba(231,76,60,.3)}' +
      '.sm-oo-btn.ghost{background:#fff;color:var(--text-soft,#4a5a6a);border:1px solid var(--border-dark,#d8dee6)}' +
      '.sm-oo-sure{display:flex;align-items:center;gap:10px;background:var(--danger-soft,#fadbd8);border-radius:var(--radius,12px);padding:10px 12px;font-weight:700;color:#922b21}' +
      '.sm-oo-sure span{flex:1}.sm-oo-sure .sm-oo-btn{padding:9px 14px;font-size:.88rem}' +
      '.sm-oo-later{background:none;border:0;color:var(--muted,#6a7a8a);font-size:.8rem;cursor:pointer;text-decoration:underline;align-self:center;padding:2px}' +
      '.sm-oo-pill{position:fixed;left:14px;bottom:14px;z-index:99990;display:flex;align-items:center;gap:8px;background:var(--brand-dark,#2b1b14);color:#fff;border-radius:var(--radius-pill,50px);padding:7px 14px;font-size:.78rem;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.28);cursor:default;user-select:none}' +
      '.sm-oo-pill .dot{width:9px;height:9px;border-radius:50%;background:#95a5a6}' +
      '.sm-oo-pill.live .dot{background:#2ecc71}.sm-oo-pill.offline .dot,.sm-oo-pill.error .dot{background:#f39c12}.sm-oo-pill.auth_error .dot,.sm-oo-pill.no_key .dot{background:#e74c3c}' +
      '.sm-oo-pill.waiting{background:var(--accent,#e67e22);cursor:pointer;animation:smOoPulse 1.4s infinite}' +
      '.sm-oo-pill{cursor:pointer}' +
      '.sm-oo-card{border:2px solid var(--accent,#e67e22);border-radius:14px;padding:14px;background:#fff;margin-bottom:12px;box-shadow:0 4px 14px rgba(0,0,0,.06)}' +
      '.sm-oo-card-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border,#e9edf2)}' +
      '@media(max-width:560px){.sm-oo-grid{grid-template-columns:1fr}.sm-oo-btns{grid-template-columns:1fr}}';
    var st = document.createElement('style');
    st.id = 'smOnlineOrdersStyle';
    st.textContent = css;
    document.head.appendChild(st);
  }

  var overlay = null, pill = null;
  function ensureDom() {
    if (!document.body) return false;
    injectStyle();
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'smOnlineOrderOverlay';
      overlay.className = 'sm-oo-overlay';
      overlay.setAttribute('role', 'alertdialog');
      overlay.setAttribute('aria-modal', 'true');
      document.body.appendChild(overlay);
      overlay.addEventListener('click', onOverlayClick);
    }
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'smOnlineOrderPill';
      pill.className = 'sm-oo-pill';
      document.body.appendChild(pill);
      pill.addEventListener('click', function () {
        if (queue.length) { minimized = false; render(); }
        else if (typeof window.navigateTo === 'function') { window.navigateTo('pageOnlineOrders'); }
      });
    }
    return true;
  }

  function onOverlayClick(ev) {
    var t = ev.target;
    while (t && t !== overlay && !(t.getAttribute && t.getAttribute('data-oo'))) t = t.parentNode;
    if (!t || t === overlay) return;                    // clicks outside buttons never close the popup
    var act = t.getAttribute('data-oo');
    var id = t.getAttribute('data-id');
    if (act === 'confirm') confirmOrder(id);
    else if (act === 'reject') { rejectArmed = id; render(); }
    else if (act === 'reject-yes') rejectOrder(id);
    else if (act === 'reject-no') { rejectArmed = null; render(); }
    else if (act === 'later') { minimized = true; render(); }
  }

  function typeLabel(t) { return t === 'Delivery' ? '🛵 Delivery' : (t === 'Dine In' ? '🍽️ Dine In' : '🛍️ Pickup'); }

  function render() {
    if (!ensureDom()) return;
    var on = queue[0];
    if (!on || minimized) {
      overlay.classList.remove('show');
      overlay.innerHTML = '';
      document.body.style.overflow = document.querySelector('.modal.active') ? 'hidden' : '';
      renderPill();
      updateAlert();
      return;
    }
    var isBusy = !!busy[on.onlineId];
    var armed = rejectArmed === on.onlineId;
    var itemsHtml = on.items.map(function (it) {
      return '<tr><td>' + esc(it.name) + (it.size ? '<span class="sm-oo-sz">' + esc(it.size) + '</span>' : '') + '</td>' +
        '<td class="n">' + esc(it.qty) + '</td><td class="n">Rs. ' + money(it.price) + '</td><td class="n"><b>Rs. ' + money(it.price * it.qty) + '</b></td></tr>';
    }).join('');
    var subtotal = on.subtotal || on.items.reduce(function (s, it) { return s + it.price * it.qty; }, 0);

    overlay.innerHTML =
      '<div class="sm-oo-box">' +
        '<div class="sm-oo-head"><div class="sm-oo-bell"><i class="fas fa-bell"></i></div>' +
          '<div><h2>NEW ONLINE ORDER</h2><small>Awaiting your confirmation · ' + esc(new Date(on.date).toLocaleString()) + '</small></div>' +
          '<div class="sm-oo-count">' + (queue.length > 1 ? '1 of ' + queue.length + ' waiting' : '1 order') + '</div></div>' +
        '<div class="sm-oo-body">' +
          (on.type === 'Dine In' ? '<div class="sm-oo-table">🍽️ TABLE ' + esc(on.table) + '<small>Scanned from the table QR — waiter must serve this table</small></div>' : '') +
          '<div class="sm-oo-grid">' +
            '<div class="sm-oo-cell"><label>Order ID</label><b>' + esc(on.onlineId) + '</b></div>' +
            '<div class="sm-oo-cell"><label>Order Type</label><b>' + typeLabel(on.type) + '</b></div>' +
            '<div class="sm-oo-cell"><label>Customer</label><b>' + esc(on.customer) + '</b></div>' +
            '<div class="sm-oo-cell"><label>Phone</label><b>' + esc(on.phone || '—') + '</b></div>' +
            (on.type === 'Delivery' ? '<div class="sm-oo-cell wide"><label>Delivery Address</label><b>' + esc(on.address) + '</b></div>' : '') +
          '</div>' +
          '<div class="sm-oo-items"><table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Total</th></tr></thead><tbody>' + itemsHtml + '</tbody></table></div>' +
          (on.notes ? '<div class="sm-oo-note"><b>Special Instructions</b>' + esc(on.notes) + '</div>' : '') +
          '<div class="sm-oo-totals">' +
            '<div><span>Subtotal</span><span>Rs. ' + money(subtotal) + '</span></div>' +
            (on.deliveryCharge ? '<div><span>Delivery charge</span><span>Rs. ' + money(on.deliveryCharge) + '</span></div>' : '') +
            '<div class="t"><span>TOTAL</span><span>Rs. ' + money(on.total) + '</span></div>' +
            '<div><span>Payment status</span><span><span class="badge badge-warning">' + esc(on.paymentStatus || 'Pending') + '</span></span></div>' +
          '</div>' +
        '</div>' +
        '<div class="sm-oo-foot">' +
          (armed
            ? '<div class="sm-oo-sure"><span>Reject this order? The customer will not be served.</span>' +
                '<button class="sm-oo-btn no" data-oo="reject-yes" data-id="' + esc(on.onlineId) + '"' + (isBusy ? ' disabled' : '') + '>Yes, reject</button>' +
                '<button class="sm-oo-btn ghost" data-oo="reject-no" data-id="' + esc(on.onlineId) + '">Back</button></div>'
            : '<div class="sm-oo-btns">' +
                '<button class="sm-oo-btn ok" data-oo="confirm" data-id="' + esc(on.onlineId) + '"' + (isBusy ? ' disabled' : '') + '><i class="fas fa-check"></i> CONFIRM ORDER</button>' +
                '<button class="sm-oo-btn no" data-oo="reject" data-id="' + esc(on.onlineId) + '"' + (isBusy ? ' disabled' : '') + '><i class="fas fa-xmark"></i> REJECT ORDER</button>' +
              '</div>') +
          (isBusy ? '<div style="text-align:center;font-size:.82rem;color:var(--muted,#6a7a8a)"><i class="fas fa-circle-notch fa-spin"></i> Processing…</div>' : '') +
          '<button class="sm-oo-later" data-oo="later">Decide later (keep working)</button>' +
        '</div>' +
      '</div>';
    overlay.classList.add('show');
    document.body.style.overflow = 'hidden';
    renderPill();
    renderOnlinePage();
    updateAlert();
  }

  function updateNavBadge() {
    var nb = $('smOoNavBadge');
    if (!nb) return;
    if (queue.length > 0) {
      nb.textContent = String(queue.length);
      nb.style.display = 'inline-block';
    } else {
      nb.style.display = 'none';
    }
  }

  function renderPill() {
    if (!ensureDom()) return;
    updateNavBadge();
    var s = getSettings();
    var label, cls = status.state;
    if (queue.length && (minimized || !overlay.classList.contains('show'))) {
      pill.className = 'sm-oo-pill waiting';
      pill.innerHTML = '<span class="dot" style="background:#fff"></span> ' + queue.length + ' online order' + (queue.length > 1 ? 's' : '') + ' waiting — click to view';
      return;
    }
    if (!s.enabled) label = 'Online orders: OFF';
    else if (status.state === 'live') label = 'Online orders: live';
    else if (status.state === 'offline') label = 'Online orders: offline (retrying)';
    else if (status.state === 'auth_error') label = 'Online orders: API key problem';
    else if (status.state === 'no_key') label = 'Online orders: API key needed';
    else if (status.state === 'no_config') label = 'Online orders: set Sheets URL in Settings';
    else if (status.state === 'error') label = 'Online orders: error';
    else label = 'Online orders: connecting…';
    pill.className = 'sm-oo-pill ' + cls;
    pill.title = status.lastError || (status.lastOkAt ? 'Last check: ' + new Date(status.lastOkAt).toLocaleTimeString() : 'Click to open Online Orders');
    pill.innerHTML = '<span class="dot"></span> ' + esc(label);
  }

  // ── sound + title flash while orders wait ──────────────────
  var alertTimer = null, titleTimer = null, baseTitle = null, audioCtx = null;
  function beep() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      [880, 1175, 880].forEach(function (f, i) {
        var o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        o.connect(g); g.connect(audioCtx.destination);
        var t0 = audioCtx.currentTime + i * 0.22;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
        o.start(t0); o.stop(t0 + 0.22);
      });
    } catch (e) {}
  }
  function soundEnabled() {
    var s = getSettings();
    if (!s.sound) return false;
    try { if (window.APP && window.APP.kdsSettings && window.APP.kdsSettings.soundOn === false) return false; } catch (e) {}
    return true;
  }
  function newOrderAlert() { if (soundEnabled()) beep(); }
  function updateAlert() {
    if (queue.length > 0) {
      if (!alertTimer) alertTimer = setInterval(function () { if (queue.length && soundEnabled()) beep(); }, 6000);
      if (!titleTimer) {
        baseTitle = document.title;
        var on = false;
        titleTimer = setInterval(function () {
          on = !on;
          document.title = on ? '🔔 (' + queue.length + ') NEW ONLINE ORDER' : baseTitle;
        }, 1000);
      }
    } else stopAlert();
  }
  function stopAlert() {
    if (alertTimer) { clearInterval(alertTimer); alertTimer = null; }
    if (titleTimer) { clearInterval(titleTimer); titleTimer = null; if (baseTitle !== null) document.title = baseTitle; }
  }

  // ══════════════════════════════════════════════════════════
  //  Settings cards (injected into the existing Settings page, same card style)
  // ══════════════════════════════════════════════════════════
  var STATE_TEXT = {
    idle: 'Starting…', live: 'Connected — checking for new orders', offline: 'Offline — will retry automatically',
    auth_error: 'API key rejected by Google Apps Script', no_key: 'API key not set', no_config: 'Google Apps Script URL not set',
    error: 'Error', disabled: 'Switched off'
  };

  function injectSettingsCards() {
    var page = $('pageSettings');
    if (!page || $('smOnlineSettingsCard')) return;
    var s = getSettings();
    var wrap = document.createElement('div');
    wrap.id = 'smOnlineSettingsWrap';
    wrap.innerHTML =
      '<div class="card" id="smOnlineSettingsCard" style="border:2px solid var(--accent,#e67e22);margin-top:16px;">' +
        '<div class="flex-between flex-wrap gap-8 mb-12">' +
          '<div><h3 style="margin-bottom:4px;"><i class="fas fa-qrcode" style="color:var(--accent,#e67e22);"></i> Online Ordering (QR / Blogger)</h3>' +
          '<p class="text-muted fs-sm">New customer orders from your Blogger page appear here as a popup. Uses the same Google Apps Script URL as Google Sheets Cloud Sync.</p></div>' +
          '<span id="smOoStatusBadge" class="badge badge-warning" style="font-size:.85rem;padding:6px 14px;">Starting…</span>' +
        '</div>' +
        '<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:16px;margin-bottom:12px;">' +
          '<label style="font-weight:700;font-size:13px;display:block;margin-bottom:6px;"><i class="fas fa-key" style="color:var(--accent,#e67e22);"></i> POS API Key (from Apps Script → run <code>setupOnlineOrdering</code>)</label>' +
          '<div class="flex gap-8 flex-wrap items-center">' +
            '<input id="smOoKey" type="password" autocomplete="off" spellcheck="false" placeholder="64-character key" style="flex:1;min-width:260px;font-family:monospace;font-size:13px;padding:10px 12px;">' +
            '<button type="button" class="btn btn-outline" id="smOoKeyToggle">Show</button>' +
          '</div>' +
          '<div class="flex gap-12 flex-wrap items-center" style="margin-top:12px;">' +
            '<label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" id="smOoEnabled"> Receive online orders</label>' +
            '<label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" id="smOoSound"> Notification sound</label>' +
            '<label style="display:flex;gap:6px;align-items:center;"><input type="checkbox" id="smOoPrint"> Print order on Confirm</label>' +
            '<label style="display:flex;gap:6px;align-items:center;">Check every <select id="smOoInterval" style="padding:4px 8px;"><option value="3">3 s</option><option value="4">4 s</option><option value="5">5 s</option></select></label>' +
          '</div>' +
          '<div class="flex gap-8 flex-wrap" style="margin-top:12px;">' +
            '<button type="button" class="btn btn-primary" id="smOoSave"><i class="fas fa-plug"></i> Save & Test</button>' +
          '</div>' +
          '<p class="text-muted fs-xs mt-8" id="smOoMsg"></p>' +
        '</div>' +
      '</div>' +
      '<div class="card" id="smDesktopStorageCard" style="margin-top:16px;">' +
        '<h3 style="margin-bottom:4px;"><i class="fas fa-hard-drive" style="color:var(--info,#2980b9);"></i> Local Data Storage (automatic)</h3>' +
        '<p class="text-muted fs-sm" id="smDsText">Checking…</p>' +
        '<div class="flex gap-8 flex-wrap" style="margin-top:10px;" id="smDsBtns" hidden>' +
          '<button type="button" class="btn btn-outline" id="smDsOpen"><i class="fas fa-folder-open"></i> Open data folder</button>' +
          '<button type="button" class="btn btn-outline" id="smDsBackup"><i class="fas fa-file-shield"></i> Backup now</button>' +
        '</div>' +
      '</div>';
    page.appendChild(wrap);

    $('smOoKey').value = apiKey();
    $('smOoEnabled').checked = !!s.enabled;
    $('smOoSound').checked = !!s.sound;
    $('smOoPrint').checked = !!s.autoPrint;
    $('smOoInterval').value = String(s.intervalSec);

    $('smOoKeyToggle').addEventListener('click', function () {
      var i = $('smOoKey'); var show = i.type === 'password';
      i.type = show ? 'text' : 'password'; this.textContent = show ? 'Hide' : 'Show';
    });
    $('smOoSave').addEventListener('click', saveFromUI);

    var d = window.smDesktop && window.smDesktop.storage;
    if (d) {
      $('smDsBtns').hidden = false;
      $('smDsOpen').addEventListener('click', function () { d.openFolder(); });
      $('smDsBackup').addEventListener('click', function () {
        d.backupNow().then(function (p) { toast(p ? 'Backup bana diya gaya.' : 'Backup nahi ban saka.', p ? 'success' : 'error'); refreshStorageInfo(); });
      });
    }
    refreshStorageInfo();
    renderSettingsStatus();

    // refresh the info whenever the Settings page is opened
    try {
      new MutationObserver(function () { if (page.classList.contains('active')) { refreshStorageInfo(); renderSettingsStatus(); } })
        .observe(page, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
  }

  function saveFromUI() {
    var key = ($('smOoKey').value || '').trim();
    if (key && !/^[A-Za-z0-9]{32,128}$/.test(key)) { toast('API key ka format theek nahi (sirf letters/numbers, 32+ characters).', 'error', 5000); return; }
    try { if (key) localStorage.setItem(LS_KEY, key); else localStorage.removeItem(LS_KEY); } catch (e) {}
    saveSettings({
      enabled: $('smOoEnabled').checked, sound: $('smOoSound').checked, autoPrint: $('smOoPrint').checked,
      intervalSec: Number($('smOoInterval').value) || 5
    });
    var msg = $('smOoMsg');
    if (!backendUrl()) { msg.textContent = 'Pehle Google Sheets Cloud Sync mein Apps Script URL save karein.'; setStatus('no_config'); return; }
    msg.textContent = 'Testing…';
    failures = 0;
    pollServer({ forceReset: true, includeRecent: true }).then(function (res) {
      if (res && res.error === 'unauthorized') throw new Error('unauthorized');
      if (!res || res.ok !== true) throw new Error((res && (res.message || res.error)) || 'bad_response');
      msg.textContent = '✓ Connected. Online orders will appear automatically.';
      toast('Online ordering connected', 'success');
      rev = 0;
      handlePoll(res);
      setStatus('live');
      pollNow({ forceReset: true, includeRecent: true });
    }).catch(function (e) {
      var m = String(e && e.message || e);
      msg.textContent = /unauthorized/.test(m) ? '✗ Key required or rejected. Run showOnlineApiKey in Apps Script and paste the key above.' :
        '✗ Could not reach Apps Script (' + m + '). Check the URL / deployment ("Anyone") and deploy Code.gs as a NEW version.';
      setStatus(/unauthorized/.test(m) ? 'auth_error' : 'error', m);
    });
  }

  function renderSettingsStatus() {
    var b = $('smOoStatusBadge');
    if (!b) return;
    var enabled = getSettings().enabled;
    var st = enabled ? status.state : 'disabled';
    b.textContent = STATE_TEXT[st] || st;
    b.className = 'badge ' + (st === 'live' ? 'badge-success' : (st === 'disabled' || st === 'idle') ? 'badge-warning' : 'badge-orange');
    var msg = $('smOoMsg');
    if (msg && status.lastError && st !== 'live' && !/^Testing/.test(msg.textContent)) msg.textContent = status.lastError;
  }

  // ══════════════════════════════════════════════════════════
  //  Dedicated Dashboard Page (pageOnlineOrders)
  // ══════════════════════════════════════════════════════════
  function injectOnlineOrdersPage() {
    var content = document.querySelector('.content');
    var nav = document.querySelector('.sidebar-nav');
    if (nav && !nav.querySelector('[data-page="pageOnlineOrders"]')) {
      var btn = document.createElement('button');
      btn.className = 'nav-item';
      btn.dataset.page = 'pageOnlineOrders';
      btn.dataset.tooltip = 'Online Orders';
      btn.innerHTML = '<i class="fas fa-globe"></i><span class="nav-label">Online Orders</span>' +
        '<span class="badge badge-orange" id="smOoNavBadge" style="display:none;margin-left:auto;font-size:11px;">0</span>';
      var after = nav.querySelector('[data-page="pagePending"]');
      if (after && after.nextSibling) nav.insertBefore(btn, after.nextSibling); else nav.appendChild(btn);
      btn.addEventListener('click', function () {
        if (typeof window.navigateTo === 'function') window.navigateTo('pageOnlineOrders');
        if (window.innerWidth <= 768) {
          var sb = $('sidebar'), ov = $('sidebarOverlay');
          if (sb) sb.classList.remove('mobile-open');
          if (ov) ov.classList.remove('active');
        }
      });
    }
    if (!content || $('pageOnlineOrders')) return;
    var role = String(window.SM_ROLE || '').toLowerCase();
    var page = document.createElement('div');
    page.id = 'pageOnlineOrders';
    page.className = 'page';
    page.innerHTML =
      '<div class="page-header">' +
        '<h1><i class="fas fa-globe"></i> Online Orders (QR / Website)</h1>' +
        '<div class="actions">' +
          '<span id="smOoPageBadge" class="badge badge-warning">Checking…</span>' +
          '<button type="button" class="btn btn-primary btn-sm" id="smOoRefreshBtn"><i class="fas fa-sync"></i> Check Now</button>' +
          (role === 'admin' ? '<button type="button" class="btn btn-outline btn-sm" onclick="navigateTo(\'pageSettings\')"><i class="fas fa-cog"></i> Settings</button>' : '') +
        '</div>' +
      '</div>' +
      '<div id="smOoPageBanner"></div>' +
      '<div class="card"><h3><i class="fas fa-bell" style="color:var(--accent,#e67e22);"></i> Waiting Confirmation <span class="badge badge-orange" id="smOoQueueCount">0</span></h3><div id="smOoPageQueue"></div></div>' +
      '<div class="card mt-12"><h3><i class="fas fa-history"></i> Confirmed &amp; Recent Online Orders</h3><div id="smOoPageHistory"></div></div>';
    content.appendChild(page);

    $('smOoRefreshBtn').addEventListener('click', function () {
      pollNow({ forceReset: true, includeRecent: true });
      toast('Checking Google Sheets for online orders…', 'info', 2200);
    });

    try {
      new MutationObserver(function () {
        if (page.classList.contains('active')) {
          renderOnlinePage();
          pollNow({ forceReset: false, includeRecent: true });
        }
      }).observe(page, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
  }

  function renderOnlinePage() {
    updateNavBadge();
    var page = $('pageOnlineOrders');
    if (!page) return;
    var s = getSettings();
    var st = s.enabled ? status.state : 'disabled';
    var badge = $('smOoPageBadge');
    if (badge) {
      badge.textContent = STATE_TEXT[st] || st;
      badge.className = 'badge ' + (st === 'live' ? 'badge-success' : (st === 'disabled' || st === 'idle') ? 'badge-warning' : 'badge-danger');
    }
    var banner = $('smOoPageBanner');
    if (banner) {
      if (status.lastError && st !== 'live') {
        banner.innerHTML = '<div class="info-banner warn" style="margin-bottom:12px;"><i class="fas fa-triangle-exclamation"></i> <div><b>Online Ordering Status:</b> ' + esc(status.lastError) + '</div></div>';
      } else if (!s.enabled) {
        banner.innerHTML = '<div class="info-banner warn" style="margin-bottom:12px;"><i class="fas fa-pause-circle"></i> Online ordering is currently switched off in Settings.</div>';
      } else {
        banner.innerHTML = '';
      }
    }

    var qCount = $('smOoQueueCount');
    if (qCount) qCount.textContent = String(queue.length);

    var qHost = $('smOoPageQueue');
    if (qHost) {
      if (!queue.length) {
        qHost.innerHTML = '<div class="empty-state" style="padding:20px;"><i class="fas fa-check-circle" style="color:var(--success);"></i><h4>No pending online orders</h4><p>New orders placed via your online menu or table QR will appear here automatically.</p></div>';
      } else {
        qHost.innerHTML = queue.map(function (on) {
          var isBusy = !!busy[on.onlineId];
          var itemsHtml = (on.items || []).map(function (it) {
            return '<li>' + esc(it.qty) + 'x ' + esc(it.name) + (it.size ? ' (' + esc(it.size) + ')' : '') + ' — <b>Rs. ' + money(it.price * it.qty) + '</b></li>';
          }).join('');
          return '<div class="sm-oo-card">' +
            '<div class="sm-oo-card-head">' +
              '<div><b style="font-size:1.05rem;">' + esc(on.onlineId) + '</b> · <span class="badge badge-info">' + typeLabel(on.type) + '</span>' +
                (on.type === 'Dine In' && on.table ? ' <span class="badge badge-orange">Table ' + esc(on.table) + '</span>' : '') +
              '</div>' +
              '<div class="fs-sm text-muted">' + esc(new Date(on.date).toLocaleString()) + '</div>' +
            '</div>' +
            '<div class="grid grid-2 fs-sm mb-8">' +
              '<div><b>Customer:</b> ' + esc(on.customer) + '</div>' +
              '<div><b>Phone:</b> ' + esc(on.phone || '—') + '</div>' +
              (on.type === 'Delivery' && on.address ? '<div style="grid-column:1/-1;"><b>Address:</b> ' + esc(on.address) + '</div>' : '') +
            '</div>' +
            '<ul style="margin:6px 0 8px 18px;font-size:.9rem;">' + itemsHtml + '</ul>' +
            (on.notes ? '<div class="sm-oo-note mb-8"><b>Note</b>' + esc(on.notes) + '</div>' : '') +
            '<div class="flex-between flex-wrap gap-8">' +
              '<div style="font-size:1.05rem;"><b>Total: Rs. ' + money(on.total) + '</b></div>' +
              '<div class="flex gap-8">' +
                '<button type="button" class="btn btn-success btn-sm" data-oopage="confirm" data-id="' + esc(on.onlineId) + '"' + (isBusy ? ' disabled' : '') + '><i class="fas fa-check"></i> Confirm Order</button>' +
                '<button type="button" class="btn btn-danger btn-sm" data-oopage="reject" data-id="' + esc(on.onlineId) + '"' + (isBusy ? ' disabled' : '') + '><i class="fas fa-times"></i> Reject</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        }).join('');

        qHost.onclick = function (ev) {
          var t = ev.target;
          while (t && t !== qHost && !(t.getAttribute && t.getAttribute('data-oopage'))) t = t.parentNode;
          if (!t || t === qHost) return;
          var act = t.getAttribute('data-oopage');
          var id = t.getAttribute('data-id');
          if (act === 'confirm') confirmOrder(id);
          else if (act === 'reject') {
            if (confirm('Reject online order ' + id + '?')) rejectOrder(id);
          }
        };
      }
    }

    var hHost = $('smOoPageHistory');
    if (hHost) {
      var byOnlineId = {};
      recentOrders.forEach(function (r) {
        if (r && r.onlineId) byOnlineId[r.onlineId] = Object.assign({}, r);
      });
      try {
        (window.APP && window.APP.orders || []).forEach(function (o) {
          if (o && (o.source === 'ONLINE' || o.onlineOrderId)) {
            var k = o.onlineOrderId || o.id;
            if (!byOnlineId[k]) {
              byOnlineId[k] = {
                onlineId: o.onlineOrderId || '-',
                posOrderId: o.id,
                date: o.timestamp,
                customer: o.customer,
                phone: o.phone,
                type: o.orderType,
                total: o.total,
                status: 'Confirmed'
              };
            } else {
              byOnlineId[k].posOrderId = byOnlineId[k].posOrderId || o.id;
              byOnlineId[k].status = 'Confirmed';
            }
          }
        });
      } catch (e) {}

      var rows = Object.keys(byOnlineId).map(function (k) { return byOnlineId[k]; })
        .sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });

      if (!rows.length) {
        hHost.innerHTML = '<div class="text-muted fs-sm" style="padding:12px 0;">No online order history yet.</div>';
      } else {
        hHost.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Online ID</th><th>POS Order#</th><th>Date/Time</th><th>Customer</th><th>Type</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>' +
          rows.slice(0, 50).map(function (r) {
            var stLower = String(r.status || '').toLowerCase();
            var bCls = stLower === 'confirmed' ? 'badge-success' : (stLower === 'rejected' ? 'badge-danger' : 'badge-warning');
            var posObj = r.posOrderId && window.APP && Array.isArray(window.APP.orders)
              ? window.APP.orders.find(function (x) { return x.id === r.posOrderId; }) : null;
            return '<tr>' +
              '<td><b>' + esc(r.onlineId) + '</b></td>' +
              '<td>' + esc(r.posOrderId || '—') + '</td>' +
              '<td class="fs-sm">' + esc(r.date ? new Date(r.date).toLocaleString() : '—') + '</td>' +
              '<td>' + esc(r.customer || '—') + '<br><small class="text-muted">' + esc(r.phone || '') + '</small></td>' +
              '<td>' + esc(r.type || '—') + '</td>' +
              '<td><b>Rs. ' + money(r.total) + '</b></td>' +
              '<td><span class="badge ' + bCls + '">' + esc(r.status || 'Pending') + '</span></td>' +
              '<td>' + (posObj && typeof window.viewOrder === 'function'
                ? '<button class="btn btn-outline btn-sm" onclick="viewOrder(\'' + esc(posObj.id).replace(/'/g, "\\'") + '\')"><i class="fas fa-eye"></i></button>'
                : '') + '</td>' +
            '</tr>';
          }).join('') + '</tbody></table></div>';
      }
    }
  }

  function refreshStorageInfo() {
    var el = $('smDsText');
    if (!el) return;
    var d = window.smDesktop && window.smDesktop.storage;
    if (!d) { el.textContent = 'Automatic permanent storage is active in the SM Food\'s POS desktop app (not in a normal browser).'; return; }
    d.info().then(function (i) {
      if (!i) { el.textContent = 'Storage info not available.'; return; }
      var kb = Math.max(1, Math.round((i.sizeBytes || 0) / 1024));
      el.innerHTML = 'Your POS data is saved automatically (no folder to choose) in:<br><code style="word-break:break-all">' + esc(i.dataDir) + '</code><br>' +
        '<span class="fs-xs">' + esc(i.keyCount) + ' data sets · ' + kb + ' KB · last saved ' + (i.updatedAt ? esc(new Date(i.updatedAt).toLocaleString()) : '-') +
        ' · stays safe on update, reinstall and uninstall · daily backups kept for 30 days' +
        (i.migratedFrom ? ' · migrated from an older location' : '') + (i.lastError ? ' · <b style="color:#c0392b">save error: ' + esc(i.lastError) + '</b>' : '') + '</span>';
    }).catch(function () { el.textContent = 'Storage info not available.'; });
  }

  // ── boot ───────────────────────────────────────────────────
  function boot() {
    ensureDom();
    injectOnlineOrdersPage();
    injectSettingsCards();
    renderOnlinePage();
    start();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.addEventListener('beforeunload', stop);          // stop polling properly when the app closes
  window.addEventListener('online', function () { failures = 0; pollNow({ includeRecent: true }); });

  window.SM_ONLINE = {
    start: start, stop: stop, pollNow: pollNow, renderPage: renderOnlinePage,
    status: function () { return Object.assign({}, status, { waiting: queue.length, running: running }); },
    settings: getSettings, saveSettings: saveSettings,
    // exposed for tests / support
    _ledger: function () { return ledger; },
    _queue: function () { return queue; }
  };

  try { console.log('%c🔔 SM Food\'s POS — online-orders.js ready', 'color:#e67e22;font-weight:bold'); } catch (e) {}
})(window);
