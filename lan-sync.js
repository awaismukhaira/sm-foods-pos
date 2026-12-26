/* ============================================================
   SM FOOD'S POS — lan-sync.js
   Real-time Local Wi-Fi LAN Live Sync across Admin, Cashier,
   Kitchen (Staff), Sweets, and Owner dashboards.
   - Zero disruption when not unlocked/connected
   - Holds session token strictly in JS memory (never localStorage)
   - Uses fetch() SSE with Authorization: Bearer header
   - Prevents infinite loops with clientId + isRemoteApplying guard
   ============================================================ */
(function (window) {
  'use strict';

  if (window.__smLanSyncLoaded) return;
  window.__smLanSyncLoaded = true;

  var SYNC_KEYS = new Set([
    'sm_menu_data', 'sm_menu_revision', 'sm_orders', 'sm_expenses',
    'sm_inventory', 'sm_customers', 'sm_points_history', 'sm_employees',
    'sm_attendance', 'sm_salaries', 'sm_advances', 'sm_tables',
    'sm_reservations', 'sm_deliveries', 'sm_delivery_zones', 'sm_shifts',
    'sm_order_counter', 'sm_settings', 'sm_deleted_orders',
    'smfoods_local_audit_v1', 'smfoods_audit_log_v1',
    'smfoods_local_approvals_v1', 'smfoods_local_deleted_orders_v1',
    'smfoods_local_edits_v1',
    'sm_sweets_orders_v1', 'sm_sweets_menu_v1', 'sm_sweets_expenses_v1',
    'sm_sweets_shifts_v1', 'sm_sweets_counter_v1',
    'sm_waiters_cache_v1', 'sm_waiter_ledger_v1'
  ]);

  var ls;
  try { ls = window.localStorage; ls.length; } catch (e) { return; }

  var proto = Storage.prototype;
  var origSet = proto.setItem;
  var origRemove = proto.removeItem;

  // Strictly in-memory session state (no secrets saved to browser storage)
  var state = {
    token: '',
    clientId: 'lan-' + Math.random().toString(36).slice(2, 10) + '-' + Date.now().toString(36),
    connected: false,
    reconnecting: false,
    needsSetup: false,
    version: 0,
    devices: [],
    lastSyncAt: '',
    error: '',
    isRemoteApplying: false,
    abortCtrl: null,
    reconnectTimer: null,
    patchTimer: null,
    refreshTimer: null,
    pendingSet: {},
    pendingRemove: {},
    serverAvailable: false,
    label: '',
    role: String(window.SM_ROLE || (document.body && document.body.dataset && document.body.dataset.dashboardRole) || (location.pathname.indexOf('sweets') >= 0 ? 'sweets' : 'pos')).toLowerCase()
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function defaultDeviceLabel() {
    var page = location.pathname.indexOf('admin') >= 0 ? 'Admin'
      : location.pathname.indexOf('cashier') >= 0 ? 'Cashier'
      : location.pathname.indexOf('staff') >= 0 ? 'Kitchen'
      : location.pathname.indexOf('sweets') >= 0 ? 'Sweets'
      : 'POS';
    var isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
    return page + (isMobile ? ' Mobile' : ' PC');
  }

  function authHeaders(extra) {
    var h = Object.assign({ 'Content-Type': 'application/json' }, extra || {});
    if (state.token) h['Authorization'] = 'Bearer ' + state.token;
    return h;
  }

  function stripSensitiveSettings(rawVal) {
    try {
      var parsed = JSON.parse(rawVal);
      if (!parsed || typeof parsed !== 'object') return rawVal;
      ['apiKey', 'posApiKey', 'POS_API_KEY', 'adminPassword', 'cashierPassword', 'staffPassword', 'password', 'pin'].forEach(function (k) {
        if (k in parsed) delete parsed[k];
      });
      return JSON.stringify(parsed);
    } catch (e) {
      return rawVal;
    }
  }

  // ── Transparent Storage Mirroring (skips remote writes to stop loops) ──
  proto.setItem = function (k, v) {
    origSet.call(this, k, v);
    if (this === ls && !state.isRemoteApplying && state.token && SYNC_KEYS.has(String(k))) {
      var sk = String(k);
      var sv = sk === 'sm_settings' ? stripSensitiveSettings(String(v)) : String(v);
      state.pendingSet[sk] = sv;
      delete state.pendingRemove[sk];
      schedulePatch();
    }
  };

  proto.removeItem = function (k) {
    origRemove.call(this, k);
    if (this === ls && !state.isRemoteApplying && state.token && SYNC_KEYS.has(String(k))) {
      var sk = String(k);
      state.pendingRemove[sk] = true;
      delete state.pendingSet[sk];
      schedulePatch();
    }
  };

  function schedulePatch() {
    if (state.patchTimer) return;
    state.patchTimer = setTimeout(function () {
      state.patchTimer = null;
      flushPatch();
    }, 220);
  }

  function flushPatch() {
    if (!state.token) return;
    var setKeys = Object.keys(state.pendingSet);
    var remKeys = Object.keys(state.pendingRemove);
    if (!setKeys.length && !remKeys.length) return;
    var payload = {
      clientId: state.clientId,
      set: state.pendingSet,
      remove: remKeys
    };
    state.pendingSet = {};
    state.pendingRemove = {};

    fetch('/api/lan/patch', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload)
    }).then(function (r) {
      if (r.status === 401) { handleAuthLost(); return null; }
      return r.json();
    }).then(function (res) {
      if (res && res.ok) {
        state.version = Number(res.version) || state.version;
        state.lastSyncAt = new Date().toISOString();
        updateBadge();
      }
    }).catch(function () {
      // Re-queue failed keys so reconnect sends them cleanly
      setKeys.forEach(function (k) { if (!(k in state.pendingSet)) state.pendingSet[k] = payload.set[k]; });
      remKeys.forEach(function (k) { state.pendingRemove[k] = true; });
    });
  }

  function collectLocalKeys() {
    var out = {};
    SYNC_KEYS.forEach(function (k) {
      var v = ls.getItem(k);
      if (v !== null) out[k] = k === 'sm_settings' ? stripSensitiveSettings(v) : v;
    });
    return out;
  }

  function applyRemoteKeys(setObj, remArr) {
    var changedKeys = [];
    state.isRemoteApplying = true;
    try {
      if (setObj && typeof setObj === 'object') {
        Object.keys(setObj).forEach(function (k) {
          if (!SYNC_KEYS.has(k)) return;
          var nextVal = String(setObj[k]);
          if (ls.getItem(k) !== nextVal) {
            origSet.call(ls, k, nextVal);
            changedKeys.push(k);
          }
        });
      }
      if (Array.isArray(remArr)) {
        remArr.forEach(function (k) {
          if (!SYNC_KEYS.has(k)) return;
          if (ls.getItem(k) !== null) {
            origRemove.call(ls, k);
            changedKeys.push(k);
          }
        });
      }
    } finally {
      state.isRemoteApplying = false;
    }
    if (changedKeys.length) {
      state.lastSyncAt = new Date().toISOString();
      scheduleSoftUiRefresh(changedKeys);
    }
  }

  function scheduleSoftUiRefresh(changedKeys) {
    if (state.refreshTimer) clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(function () {
      state.refreshTimer = null;
      try {
        window.dispatchEvent(new CustomEvent('sm:lan-update', { detail: { keys: changedKeys, version: state.version } }));
      } catch (e) {}

      // Refresh main POS (Admin / Cashier / Staff) safely without wiping active checkout cart
      try {
        if (window.APP && typeof window.loadFromLocal === 'function') {
          var savedCart = Array.isArray(window.APP.cart) ? window.APP.cart.slice() : null;
          window.loadFromLocal();
          if (savedCart && savedCart.length) window.APP.cart = savedCart;
          if (typeof window.renderDashboard === 'function') window.renderDashboard();
          if (typeof window.renderOrders === 'function') window.renderOrders();
          if (typeof window.renderPendingOrders === 'function') window.renderPendingOrders();
          if (typeof window.renderKDS === 'function') window.renderKDS();
          if (typeof window.renderTables === 'function') window.renderTables();
          if (typeof window.renderExpenses === 'function') window.renderExpenses();
          if (typeof window.renderInventory === 'function') window.renderInventory();
          if (typeof window.renderCustomers === 'function') window.renderCustomers();
          if (typeof window.renderShifts === 'function') window.renderShifts();
        }
      } catch (e) {}

      // Refresh Sweets Dashboard if loaded
      try {
        if (window.SM_SWEETS && typeof window.SM_SWEETS.reloadFromStorage === 'function') {
          window.SM_SWEETS.reloadFromStorage();
        }
      } catch (e) {}

      // Refresh Admin Sweets Report tab if loaded
      try {
        if (window.SM_SWEETS_REPORT && typeof window.SM_SWEETS_REPORT.refresh === 'function') {
          window.SM_SWEETS_REPORT.refresh();
        }
      } catch (e) {}

      updateBadge();
    }, 180);
  }

  function handleAuthLost() {
    state.token = '';
    state.connected = false;
    state.reconnecting = false;
    state.error = 'Session expired';
    if (state.abortCtrl) { try { state.abortCtrl.abort(); } catch (e) {} state.abortCtrl = null; }
    if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
    updateBadge();
  }

  function syncSnapshotAndPushIfNeeded() {
    return fetch('/api/lan/snapshot', { headers: authHeaders(), cache: 'no-store' })
      .then(function (r) {
        if (r.status === 401) { handleAuthLost(); throw new Error('unauthorized'); }
        return r.json();
      })
      .then(function (snap) {
        if (!snap || !snap.ok) throw new Error('bad_snapshot');
        var serverKeys = snap.keys || {};
        state.version = Number(snap.version) || 0;
        if (Array.isArray(snap.devices)) state.devices = snap.devices;
        var serverHasData = Object.keys(serverKeys).length > 0;

        if (!serverHasData) {
          // Main PC seed: push this device's existing POS data to the LAN server
          var localKeys = collectLocalKeys();
          if (Object.keys(localKeys).length > 0) {
            return fetch('/api/lan/patch', {
              method: 'POST',
              headers: authHeaders(),
              body: JSON.stringify({ clientId: state.clientId, set: localKeys, remove: [] })
            }).then(function (r) { return r.json(); }).then(function (res) {
              if (res && res.ok) state.version = Number(res.version) || state.version;
              state.lastSyncAt = new Date().toISOString();
            });
          }
        } else {
          applyRemoteKeys(serverKeys, []);
        }
        state.lastSyncAt = new Date().toISOString();
      });
  }

  // Streaming SSE via fetch() so Authorization: Bearer stays in headers (never in URL)
  function startSseStream() {
    if (!state.token) return;
    if (state.abortCtrl) { try { state.abortCtrl.abort(); } catch (e) {} }
    var ctrl = new AbortController();
    state.abortCtrl = ctrl;

    fetch('/api/lan/events?clientId=' + encodeURIComponent(state.clientId), {
      headers: { 'Authorization': 'Bearer ' + state.token, 'Accept': 'text/event-stream' },
      signal: ctrl.signal,
      cache: 'no-store'
    }).then(function (resp) {
      if (resp.status === 401) { handleAuthLost(); return; }
      if (!resp.ok || !resp.body) throw new Error('sse_http_' + resp.status);
      state.connected = true;
      state.reconnecting = false;
      state.error = '';
      updateBadge();
      flushPatch();

      var reader = resp.body.getReader();
      var decoder = new TextDecoder('utf-8');
      var buf = '';

      function pump() {
        return reader.read().then(function (chunk) {
          if (chunk.done) {
            if (state.token && !ctrl.signal.aborted) scheduleReconnect();
            return;
          }
          buf += decoder.decode(chunk.value, { stream: true });
          var idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            var block = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            processSseBlock(block);
          }
          return pump();
        });
      }
      return pump();
    }).catch(function () {
      if (ctrl.signal.aborted) return;
      state.connected = false;
      if (state.token) scheduleReconnect();
      updateBadge();
    });
  }

  function processSseBlock(block) {
    var eventName = 'message';
    var dataLines = [];
    block.split('\n').forEach(function (line) {
      if (!line || line.charAt(0) === ':') return;
      if (line.indexOf('event:') === 0) eventName = line.slice(6).trim();
      else if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).trim());
    });
    if (!dataLines.length) return;
    var payload;
    try { payload = JSON.parse(dataLines.join('\n')); } catch (e) { return; }

    if (eventName === 'lan:connected' || eventName === 'lan:presence') {
      if (Array.isArray(payload.devices)) state.devices = payload.devices;
      if (payload.version != null) state.version = Number(payload.version) || state.version;
      updateBadge();
    } else if (eventName === 'lan:patch') {
      if (payload.originClientId === state.clientId) return; // ignore own echo
      state.version = Number(payload.version) || state.version;
      applyRemoteKeys(payload.set, payload.remove);
      updateBadge();
    } else if (eventName === 'lan:reset') {
      state.version = Number(payload.version) || state.version;
      updateBadge();
    }
  }

  function scheduleReconnect() {
    if (state.reconnectTimer || !state.token) return;
    state.reconnecting = true;
    updateBadge();
    state.reconnectTimer = setTimeout(function () {
      state.reconnectTimer = null;
      if (!state.token) return;
      syncSnapshotAndPushIfNeeded()
        .then(startSseStream)
        .catch(function () { scheduleReconnect(); });
    }, 3000);
  }

  function connect(passcode, label, isSetup) {
    state.label = (label || defaultDeviceLabel()).slice(0, 40);
    var endpoint = isSetup ? '/api/lan/setup' : '/api/lan/login';
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: String(passcode || ''), label: state.label, role: state.role })
    }).then(function (r) {
      return r.json().then(function (d) { return { ok: r.ok, status: r.status, data: d }; });
    }).then(function (res) {
      if (!res.ok || !res.data || !res.data.ok || !res.data.token) {
        return { ok: false, error: (res.data && res.data.error) || 'Failed to connect' };
      }
      state.token = res.data.token;
      state.needsSetup = false;
      state.error = '';
      return syncSnapshotAndPushIfNeeded().then(function () {
        startSseStream();
        updateBadge();
        return { ok: true, version: state.version };
      });
    }).catch(function () {
      return { ok: false, error: 'Wi-Fi LAN server unreachable.' };
    });
  }

  function disconnect() {
    var tok = state.token;
    state.token = '';
    state.connected = false;
    state.reconnecting = false;
    if (state.abortCtrl) { try { state.abortCtrl.abort(); } catch (e) {} state.abortCtrl = null; }
    if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
    if (tok) {
      fetch('/api/lan/logout', { method: 'POST', headers: { 'Authorization': 'Bearer ' + tok } }).catch(function () {});
    }
    updateBadge();
  }

  function pushAllLocal() {
    if (!state.token) return Promise.resolve({ ok: false, error: 'Not connected' });
    return fetch('/api/lan/patch', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ clientId: state.clientId, set: collectLocalKeys(), remove: [] })
    }).then(function (r) { return r.json(); });
  }

  function pullAllServer() {
    if (!state.token) return Promise.resolve({ ok: false, error: 'Not connected' });
    return syncSnapshotAndPushIfNeeded().then(function () { return { ok: true, version: state.version }; });
  }

  // ── Compact Floating Status Pill & Inline Unlock Modal ──
  function injectPill() {
    if (!document.body || document.getElementById('smLanPill')) return;
    var pill = document.createElement('button');
    pill.id = 'smLanPill';
    pill.type = 'button';
    pill.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:9980;display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;border:1px solid rgba(148,163,184,0.35);background:rgba(15,23,42,0.86);color:#f1f5f9;font-size:12px;font-weight:700;cursor:pointer;backdrop-filter:blur(10px);box-shadow:0 6px 20px rgba(0,0,0,0.28);font-family:inherit;';
    pill.addEventListener('click', openLanModal);
    document.body.appendChild(pill);
    updateBadge();
  }

  function updateBadge() {
    var pill = document.getElementById('smLanPill');
    if (!pill) return;
    if (!state.serverAvailable) {
      pill.style.display = 'none';
      return;
    }
    pill.style.display = 'inline-flex';
    var dotColor, labelText;
    if (state.connected) {
      dotColor = '#10b981';
      var cnt = state.devices.length || 1;
      labelText = 'Wi-Fi Live · ' + cnt + (cnt === 1 ? ' device' : ' devices');
    } else if (state.reconnecting) {
      dotColor = '#f59e0b';
      labelText = 'Wi-Fi Reconnecting…';
    } else if (state.needsSetup) {
      dotColor = '#0ea5e9';
      labelText = 'Setup Wi-Fi LAN';
    } else {
      dotColor = '#94a3b8';
      labelText = 'Wi-Fi LAN Sync';
    }
    pill.innerHTML = '<span style="width:8px;height:8px;border-radius:50%;background:' + dotColor + ';display:inline-block;"></span><span>' + esc(labelText) + '</span>';
  }

  function openLanModal() {
    var old = document.getElementById('smLanModal');
    if (old) old.remove();
    var ov = document.createElement('div');
    ov.id = 'smLanModal';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99990;background:rgba(2,6,23,0.62);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,sans-serif;';

    var bodyHtml;
    if (state.connected) {
      var devRows = state.devices.map(function (d) {
        return '<div style="display:flex;justify-content:space-between;padding:6px 10px;border-radius:8px;background:rgba(148,163,184,0.12);font-size:12px;">' +
          '<span><b>' + esc(d.label) + '</b> (' + esc(d.role) + ')</span><span style="opacity:.75;">' + esc(d.ip) + '</span></div>';
      }).join('');
      bodyHtml =
        '<div style="color:#10b981;font-weight:800;font-size:13px;margin-bottom:8px;">● Live Wi-Fi Sync Active (v' + state.version + ')</div>' +
        '<div style="display:flex;flex-direction:column;gap:6px;max-height:150px;overflow:auto;margin-bottom:12px;">' + (devRows || '<div style="font-size:12px;opacity:.7;">1 connected device</div>') + '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">' +
          '<button type="button" id="smLanPushBtn" style="padding:9px;border-radius:9px;border:1px solid #0ea5e9;background:rgba(14,165,233,0.14);color:#38bdf8;font-weight:700;cursor:pointer;">Push Local → Server</button>' +
          '<button type="button" id="smLanPullBtn" style="padding:9px;border-radius:9px;border:1px solid #10b981;background:rgba(16,185,129,0.14);color:#34d399;font-weight:700;cursor:pointer;">Pull Server → Local</button>' +
        '</div>' +
        '<div style="display:flex;gap:8px;justify-content:space-between;align-items:center;">' +
          '<a href="lan-connect.html" style="font-size:12px;color:#38bdf8;font-weight:700;text-decoration:none;">Open Wi-Fi Hub &amp; QR ↗</a>' +
          '<button type="button" id="smLanDiscBtn" style="padding:7px 12px;border-radius:8px;border:1px solid #ef4444;background:rgba(239,68,68,0.14);color:#f87171;font-weight:700;cursor:pointer;">Disconnect</button>' +
        '</div>';
    } else {
      bodyHtml =
        '<div style="font-size:12.5px;color:#cbd5e1;margin-bottom:10px;">' +
          (state.needsSetup
            ? 'Pehli dafa <b>Wi-Fi LAN Password</b> set karein taake same Wi-Fi par Cashier, Kitchen, Sweets, Admin aur Owner phone ek hi live data dekhein.'
            : 'Apna <b>Wi-Fi LAN Password</b> likhein aur live multi-device sync start karein (internet ke bina bhi chalta hai).') +
        '</div>' +
        '<div id="smLanErr" style="display:none;color:#f87171;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.4);padding:7px 10px;border-radius:8px;font-size:12px;margin-bottom:8px;"></div>' +
        '<label style="display:block;font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;margin-bottom:4px;">Device Name</label>' +
        '<input id="smLanLabel" value="' + esc(defaultDeviceLabel()) + '" maxlength="40" style="width:100%;padding:9px 11px;border-radius:9px;border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;margin-bottom:8px;box-sizing:border-box;">' +
        '<label style="display:block;font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;margin-bottom:4px;">' + (state.needsSetup ? 'Create LAN Password (min 4 chars)' : 'LAN Password') + '</label>' +
        '<input id="smLanPass" type="password" placeholder="Enter LAN password" autocomplete="off" style="width:100%;padding:9px 11px;border-radius:9px;border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;margin-bottom:12px;box-sizing:border-box;">' +
        '<div style="display:flex;gap:8px;justify-content:space-between;align-items:center;">' +
          '<a href="lan-connect.html" style="font-size:12px;color:#38bdf8;font-weight:700;text-decoration:none;">Wi-Fi QR Codes ↗</a>' +
          '<button type="button" id="smLanConnectBtn" style="padding:9px 16px;border-radius:9px;border:0;background:linear-gradient(135deg,#0ea5e9,#0284c7);color:#fff;font-weight:800;cursor:pointer;">' + (state.needsSetup ? 'Set Password &amp; Connect' : 'Connect Live') + '</button>' +
        '</div>';
    }

    ov.innerHTML =
      '<div style="width:min(410px,94vw);background:#101c2d;color:#f1f5f9;border:1px solid rgba(148,163,184,0.3);border-radius:16px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,0.5);">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
          '<div style="font-size:15px;font-weight:800;">📶 Local Wi-Fi LAN Live Sync</div>' +
          '<button type="button" id="smLanClose" style="background:transparent;border:0;color:#94a3b8;font-size:20px;cursor:pointer;">&times;</button>' +
        '</div>' +
        bodyHtml +
      '</div>';
    document.body.appendChild(ov);

    ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
    document.getElementById('smLanClose').onclick = function () { ov.remove(); };

    if (state.connected) {
      document.getElementById('smLanPushBtn').onclick = function () {
        var btn = this; btn.disabled = true; btn.textContent = 'Pushing…';
        pushAllLocal().then(function () { btn.textContent = 'Pushed ✓'; setTimeout(function () { ov.remove(); }, 600); });
      };
      document.getElementById('smLanPullBtn').onclick = function () {
        var btn = this; btn.disabled = true; btn.textContent = 'Pulling…';
        pullAllServer().then(function () { btn.textContent = 'Updated ✓'; setTimeout(function () { ov.remove(); }, 600); });
      };
      document.getElementById('smLanDiscBtn').onclick = function () { disconnect(); ov.remove(); };
    } else {
      var passEl = document.getElementById('smLanPass');
      var submit = function () {
        var errEl = document.getElementById('smLanErr');
        var btn = document.getElementById('smLanConnectBtn');
        errEl.style.display = 'none';
        btn.disabled = true;
        btn.textContent = 'Connecting…';
        connect(passEl.value, document.getElementById('smLanLabel').value.trim(), state.needsSetup).then(function (r) {
          btn.disabled = false;
          if (!r.ok) {
            btn.textContent = state.needsSetup ? 'Set Password & Connect' : 'Connect Live';
            errEl.textContent = r.error || 'Could not connect';
            errEl.style.display = 'block';
            return;
          }
          if (typeof window.toast === 'function') window.toast('Wi-Fi LAN Live Sync connected!', 'success');
          ov.remove();
        });
      };
      document.getElementById('smLanConnectBtn').onclick = submit;
      passEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      setTimeout(function () { passEl.focus(); }, 60);
    }
  }

  function probeServer() {
    if (!/^https?:/.test(location.protocol)) return; // skip under file://
    fetch('/api/lan/status', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.ok) return;
        state.serverAvailable = true;
        state.needsSetup = !!d.needsSetup;
        state.version = Number(d.version) || 0;
        injectPill();
      })
      .catch(function () {
        state.serverAvailable = false;
      });
  }

  window.SM_LAN_SYNC = {
    connect: connect,
    disconnect: disconnect,
    pushAllLocal: pushAllLocal,
    pullAllServer: pullAllServer,
    openModal: openLanModal,
    status: function () {
      return {
        serverAvailable: state.serverAvailable,
        connected: state.connected,
        reconnecting: state.reconnecting,
        needsSetup: state.needsSetup,
        version: state.version,
        devices: state.devices.slice(),
        lastSyncAt: state.lastSyncAt
      };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', probeServer);
  } else {
    probeServer();
  }
})(window);
