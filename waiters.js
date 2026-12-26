/* ============================================================
   SM FOOD'S POS — waiters.js
   - Admin: Waiter Accounts CRUD (Name, Username, PIN hashed in Code.gs, Phone, Active/Inactive)
   - Cashier & Admin: Live 5s polling queue for Waiter Orders sent from Blogger XML
   - Popup alert + Confirm & Print Receipt (adds order to POS, occupies table, prints thermal parchi)
   ============================================================ */
(function (window) {
  'use strict';

  if (window.__smWaitersLoaded) return;
  window.__smWaitersLoaded = true;

  var LS_LEDGER = 'sm_waiter_ledger_v1';
  var LS_WAITERS_CACHE = 'sm_waiters_cache_v1';
  var POLL_MS = 5000;

  var state = {
    waiters: [],
    pending: [],
    recent: [],
    rev: 0,
    inflight: false,
    timer: null,
    shown: {},
    busy: {},
    minimized: false,
    lastStatus: 'idle',
    lastError: ''
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return Math.round(Number(n) || 0).toLocaleString('en-PK'); }
  function toast(msg, type) {
    try { if (typeof window.toast === 'function') window.toast(msg, type || 'info'); } catch (e) {}
  }
  function readJSON(k, fb) {
    try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? fb : v; }
    catch (e) { return fb; }
  }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function actorName() {
    var role = String(window.SM_ROLE || 'cashier').toLowerCase();
    return role === 'admin' ? 'Admin' : 'Cashier';
  }
  function gsUrl() {
    try {
      if (window.SM_SECURE && window.SM_SECURE.backendUrl) {
        var u = window.SM_SECURE.backendUrl();
        if (u) return String(u).trim();
      }
      if (window.APP && window.APP.settings && window.APP.settings.googleSheetURL) {
        return String(window.APP.settings.googleSheetURL).trim();
      }
      var s = localStorage.getItem('sm_gs_url');
      if (s && s.trim()) return s.trim();
      return 'https://script.google.com/macros/s/AKfycbwacSykQZGfdsxq0QTUadibqXvUr2J_pbmenFW9FCUetfEe5VbBlzfRnAHgHuyf-3P7/exec';
    } catch (e) { return ''; }
  }
  function gsKey() {
    try { return String(localStorage.getItem('sm_pos_api_key') || '').trim(); } catch (e) { return ''; }
  }

  function getLedger() { return readJSON(LS_LEDGER, {}); }
  function setLedger(l) { writeJSON(LS_LEDGER, l); }

  function playChime() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      var ctx = new AC();
      [660, 880, 1046].forEach(function (f, i) {
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = 'triangle';
        var t = ctx.currentTime + i * 0.11;
        o.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(t + 0.38);
      });
    } catch (e) {}
  }

  function parseJsonSafe(res) {
    return res.text().then(function (txt) {
      var trimmed = String(txt || '').trim();
      if (!trimmed) throw new Error('empty_response');
      try {
        return JSON.parse(trimmed);
      } catch (e) {
        if (/<!doctype|<html/i.test(trimmed)) {
          throw new Error('bad_html_response');
        }
        throw new Error('bad_json_response');
      }
    });
  }

  function friendlyErr(errOrMsg, fallback) {
    var msg = String((errOrMsg && (errOrMsg.message || errOrMsg.error)) || errOrMsg || '');
    if (/no_url/i.test(msg)) return 'Google Sheet Script URL set nahi hai (Admin → Settings → Online Ordering).';
    if (/unauthorized/i.test(msg)) return 'POS API Key missing ya ghalat hai! Admin → Settings → Online Ordering mein apni POS_API_KEY paste karein.';
    if (/duplicate_username/i.test(msg)) return 'Ye username pehle se kisi waiter ke paas hai. Dusra username likhein.';
    if (/invalid_pin/i.test(msg)) return 'PIN / Password 4 se 16 characters ka hona chahiye.';
    if (/invalid_name/i.test(msg)) return 'Waiter name kam az kam 2 letters ka ho.';
    if (/invalid_username/i.test(msg)) return 'Valid username likhein (sirf letters/numbers, e.g. bilal1).';
    if (/AbortError|timeout/i.test(msg)) return 'Server timeout (20s) — internet ya Google Script check karein.';
    if (/bad_html_response/i.test(msg)) return 'Google Apps Script ne JSON ke bajaye HTML page bheja. Web App access "Anyone" verify karein.';
    if (/bad_json_response|empty_response/i.test(msg)) return 'Google Apps Script se invalid response aya. System Tester se check karein.';
    if (/Failed to fetch|NetworkError/i.test(msg)) return 'Network error — internet connection check karein.';
    return msg || fallback || 'Operation failed';
  }

  function fetchWithTimeout(url, opts, timeoutMs) {
    var ms = timeoutMs || 20000;
    if (typeof AbortController !== 'function') {
      return fetch(url, opts);
    }
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms);
    var merged = Object.assign({}, opts || {}, { signal: ctrl.signal });
    return fetch(url, merged).finally(function () { clearTimeout(timer); });
  }

  function rawGet(qs) {
    var url = gsUrl();
    if (!url) return Promise.reject(new Error('no_url'));
    var k = gsKey();
    var full = url + '?' + qs + (k ? '&key=' + encodeURIComponent(k) : '') + '&_=' + Date.now();
    return fetchWithTimeout(full, { cache: 'no-store' }, 20000).then(parseJsonSafe);
  }

  function rawPost(action, body) {
    var url = gsUrl();
    if (!url) return Promise.reject(new Error('no_url'));
    var payload = Object.assign({ action: action }, body || {});
    var k = gsKey();
    if (k) payload.apiKey = k;
    return fetchWithTimeout(url, {
      method: 'POST', redirect: 'follow', cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    }, 20000).then(parseJsonSafe);
  }

  function setListAlert(msg, kind) {
    var host = $('wtrAuthAlert');
    if (!host) {
      var page = $('pageWaiters');
      if (!page) return;
      host = document.createElement('div');
      host.id = 'wtrAuthAlert';
      host.style.display = 'none';
      var card = page.querySelector('.card');
      if (card) page.insertBefore(host, card);
      else page.appendChild(host);
    }
    if (!msg) {
      host.style.display = 'none';
      host.innerHTML = '';
      return;
    }
    var isWarn = kind !== 'error';
    host.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px 14px;border-radius:12px;margin-bottom:12px;font-size:0.86rem;font-weight:600;' +
      (isWarn
        ? 'background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.45);color:#f59e0b;'
        : 'background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.45);color:#ef4444;');
    host.innerHTML = '<span><i class="fas fa-exclamation-triangle" style="margin-right:6px;"></i>' + esc(msg) + '</span>' +
      '<a href="system-tester.html" class="btn btn-sm btn-outline" style="white-space:nowrap;"><i class="fas fa-stethoscope"></i> Open System Tester</a>';
  }

  // ══════════════════════════════════════════════════════════
  //  1. ADMIN — WAITER ACCOUNTS CRUD
  // ══════════════════════════════════════════════════════════
  function loadWaiters(silent) {
    var statusEl = $('wtrListStatus');
    if (statusEl && !silent) statusEl.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading waiters…';
    if (!gsKey()) {
      setListAlert('POS API Key set nahi hai — Waiter add/load karne ke liye Settings → Online Ordering mein apni POS_API_KEY save karein.', 'warning');
    } else {
      setListAlert('');
    }
    return rawGet('action=waitersList')
      .then(function (res) {
        if (!res || res.ok === false) {
          var msg = friendlyErr(res, 'Waiters load nahi hue');
          if (statusEl) statusEl.textContent = /unauthorized|API Key/i.test(msg) ? 'API Key missing' : 'Error';
          setListAlert(msg, 'warning');
          if (!silent) toast(msg, 'warning');
          renderWaitersTable();
          return;
        }
        setListAlert('');
        state.waiters = Array.isArray(res.waiters) ? res.waiters : [];
        writeJSON(LS_WAITERS_CACHE, state.waiters);
        if (statusEl) statusEl.textContent = state.waiters.length + ' waiter account(s)';
        renderWaitersTable();
      })
      .catch(function (err) {
        state.waiters = readJSON(LS_WAITERS_CACHE, []);
        var msg = friendlyErr(err, 'Offline — cached list');
        if (statusEl) statusEl.textContent = 'Offline — cached list';
        setListAlert(msg, 'error');
        renderWaitersTable();
      });
  }

  function renderWaitersTable() {
    var body = $('wtrTableBody');
    if (!body) return;
    if (!state.waiters.length) {
      body.innerHTML = '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:22px;">Abhi koi waiter account nahi bana. "Add Waiter" par click karein.</td></tr>';
      return;
    }
    body.innerHTML = state.waiters.map(function (w) {
      var active = w.status === 'active';
      return '<tr>' +
        '<td><strong>' + esc(w.name) + '</strong></td>' +
        '<td><code>' + esc(w.username) + '</code></td>' +
        '<td>' + esc(w.phone || '—') + '</td>' +
        '<td><span class="badge ' + (active ? 'badge-success' : 'badge-danger') + '">' + (active ? 'Active' : 'Inactive') + '</span></td>' +
        '<td class="fs-xs">' + (w.lastLoginAt ? esc(new Date(w.lastLoginAt).toLocaleString()) : 'Never') + '</td>' +
        '<td style="text-align:right;white-space:nowrap;">' +
          '<button type="button" class="btn btn-sm btn-outline" onclick="SM_WAITERS.openModal(\'' + esc(w.id).replace(/'/g, "\\'") + '\')" title="Edit / Reset PIN"><i class="fas fa-pen"></i></button> ' +
          '<button type="button" class="btn btn-sm ' + (active ? 'btn-warning' : 'btn-success') + '" onclick="SM_WAITERS.toggleStatus(\'' + esc(w.id).replace(/'/g, "\\'") + '\')" title="' + (active ? 'Disable' : 'Enable') + '"><i class="fas fa-' + (active ? 'ban' : 'check') + '"></i></button> ' +
          '<button type="button" class="btn btn-sm btn-danger" onclick="SM_WAITERS.remove(\'' + esc(w.id).replace(/'/g, "\\'") + '\')" title="Delete"><i class="fas fa-trash"></i></button>' +
        '</td>' +
      '</tr>';
    }).join('');
  }

  function setModalErr(msg) {
    var el = $('smWtrErr');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      el.textContent = '';
      return;
    }
    el.style.display = 'block';
    el.textContent = msg;
  }

  function ensureWaiterModal() {
    if ($('smWaiterModal')) return;
    var ov = document.createElement('div');
    ov.id = 'smWaiterModal';
    ov.className = 'modal';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'smWtrModalTitle');
    ov.innerHTML =
      '<div class="modal-box modal-sm" style="max-width:460px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;">' +
          '<h3 id="smWtrModalTitle" style="margin:0;"><i class="fas fa-user-plus"></i> Add Waiter Account</h3>' +
          '<button type="button" onclick="SM_WAITERS.closeModal()" aria-label="Close" style="width:32px;height:32px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:transparent;color:inherit;font-size:1.25rem;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;">&times;</button>' +
        '</div>' +
        '<div id="smWtrErr" style="display:none;padding:9px 12px;border-radius:10px;margin-bottom:12px;font-size:0.84rem;font-weight:600;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.45);color:#ef4444;"></div>' +
        '<form id="smWtrForm" onsubmit="event.preventDefault();SM_WAITERS.save();" style="display:flex;flex-direction:column;gap:10px;">' +
          '<input type="hidden" id="smWtrId">' +
          '<div><label for="smWtrName">Waiter Name *</label><input id="smWtrName" type="text" placeholder="e.g. Bilal Ahmed" maxlength="60" autocomplete="off"></div>' +
          '<div><label for="smWtrUser">Login Username *</label><input id="smWtrUser" type="text" placeholder="e.g. bilal1" maxlength="32" autocapitalize="none" autocomplete="off"></div>' +
          '<div><label id="smWtrPinLbl" for="smWtrPin">PIN / Password (4–16 chars) *</label>' +
            '<div style="display:flex;gap:6px;align-items:center;">' +
              '<input id="smWtrPin" type="password" placeholder="Enter PIN or password" maxlength="16" autocomplete="new-password" style="flex:1;">' +
              '<button type="button" class="btn btn-sm btn-outline" id="smWtrPinToggle" onclick="SM_WAITERS.togglePin()" title="Show/Hide PIN" style="height:40px;padding:0 12px;"><i class="fas fa-eye"></i></button>' +
            '</div>' +
          '</div>' +
          '<div><label for="smWtrPhone">Phone (optional)</label><input id="smWtrPhone" type="tel" placeholder="03XX XXXXXXX" maxlength="20"></div>' +
          '<div><label for="smWtrStatus">Status</label><select id="smWtrStatus"><option value="active">Active</option><option value="inactive">Inactive</option></select></div>' +
          '<div class="modal-actions" style="margin-top:14px;">' +
            '<button type="button" class="btn btn-outline" onclick="SM_WAITERS.closeModal()">Cancel</button>' +
            '<button type="submit" class="btn btn-primary" id="smWtrSaveBtn"><i class="fas fa-save"></i> Save Waiter</button>' +
          '</div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var m = $('smWaiterModal');
        if (m && m.classList.contains('active')) closeModal();
      }
    });
  }

  function togglePin() {
    var inp = $('smWtrPin');
    var btn = $('smWtrPinToggle');
    if (!inp) return;
    var show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    if (btn) btn.innerHTML = show ? '<i class="fas fa-eye-slash"></i>' : '<i class="fas fa-eye"></i>';
  }

  function openModal(id) {
    ensureWaiterModal();
    var w = id ? state.waiters.find(function (x) { return x.id === id; }) : null;
    $('smWtrId').value = w ? w.id : '';
    $('smWtrName').value = w ? w.name : '';
    $('smWtrUser').value = w ? w.username : '';
    $('smWtrPin').value = '';
    $('smWtrPin').type = 'password';
    var tg = $('smWtrPinToggle');
    if (tg) tg.innerHTML = '<i class="fas fa-eye"></i>';
    $('smWtrPhone').value = w ? (w.phone || '') : '';
    $('smWtrStatus').value = w ? w.status : 'active';
    $('smWtrModalTitle').innerHTML = w ? '<i class="fas fa-user-pen"></i> Edit Waiter Account' : '<i class="fas fa-user-plus"></i> Add Waiter Account';
    $('smWtrPinLbl').textContent = w ? 'New PIN / Password (leave blank to keep current)' : 'PIN / Password (4–16 chars) *';
    var btn = $('smWtrSaveBtn');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-save"></i> Save Waiter';
    }
    if (!gsKey()) {
      setModalErr('POS API Key missing hai — pehle Admin → Settings → Online Ordering mein apni POS_API_KEY save karein.');
    } else {
      setModalErr('');
    }
    $('smWaiterModal').classList.add('active');
    setTimeout(function () {
      var nm = $('smWtrName');
      if (nm) nm.focus();
    }, 60);
  }

  function closeModal() {
    var m = $('smWaiterModal');
    if (m) m.classList.remove('active');
  }

  function save() {
    setModalErr('');
    var id = $('smWtrId').value.trim();
    var name = $('smWtrName').value.trim();
    var username = $('smWtrUser').value.trim().toLowerCase().replace(/[^a-z0-9_.\-]/g, '');
    $('smWtrUser').value = username;
    var pin = $('smWtrPin').value.trim();
    var phone = $('smWtrPhone').value.trim();
    var status = $('smWtrStatus').value;

    if (name.length < 2) { setModalErr('Waiter name likhein (kam az kam 2 letters).'); toast('Waiter name likhein (kam az kam 2 letters)', 'warning'); return; }
    if (username.length < 2) { setModalErr('Valid username likhein (e.g. bilal1 — sirf letters/numbers).'); toast('Valid username likhein (e.g. bilal1)', 'warning'); return; }
    if (!id && pin.length < 4) { setModalErr('PIN kam az kam 4 characters ka rakhein.'); toast('PIN kam az kam 4 characters ka rakhein', 'warning'); return; }
    if (id && pin && pin.length < 4) { setModalErr('Naya PIN kam az kam 4 characters ka ho.'); toast('Naya PIN kam az kam 4 characters ka ho', 'warning'); return; }
    if (!gsKey()) {
      var keyMsg = 'POS API Key missing hai! Pehle Settings → Online Ordering mein apni POS_API_KEY paste kar ke Save karein.';
      setModalErr(keyMsg);
      toast(keyMsg, 'error');
      return;
    }

    var btn = $('smWtrSaveBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving…';
    rawPost('waiterSave', { waiter: { id: id, name: name, username: username, pin: pin, phone: phone, status: status } })
      .then(function (res) {
        if (!res || res.ok === false) {
          var errMsg = friendlyErr(res, 'Waiter save nahi hua');
          setModalErr(errMsg);
          toast(errMsg, 'error');
          return;
        }
        closeModal();
        toast(id ? 'Waiter updated!' : 'Waiter account created!', 'success');
        loadWaiters(true);
      })
      .catch(function (err) {
        var errMsg = friendlyErr(err, 'Network error saving waiter');
        setModalErr(errMsg);
        toast(errMsg, 'error');
      })
      .finally(function () {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-save"></i> Save Waiter';
      });
  }

  function toggleStatus(id) {
    var w = state.waiters.find(function (x) { return x.id === id; });
    if (!w) return;
    var next = w.status === 'active' ? 'inactive' : 'active';
    rawPost('waiterSave', { waiter: { id: w.id, name: w.name, username: w.username, phone: w.phone || '', status: next } })
      .then(function (res) {
        if (!res || res.ok === false) { toast(friendlyErr(res, 'Update failed'), 'error'); return; }
        toast(w.name + ' → ' + next.toUpperCase(), 'success');
        loadWaiters(true);
      })
      .catch(function (err) { toast(friendlyErr(err, 'Network error'), 'error'); });
  }

  function remove(id) {
    var w = state.waiters.find(function (x) { return x.id === id; });
    if (!w) return;
    if (!confirm('Waiter "' + w.name + '" ka account delete karein?')) return;
    rawPost('waiterDelete', { id: id })
      .then(function (res) {
        if (!res || res.ok === false) { toast(friendlyErr(res, 'Delete failed'), 'error'); return; }
        toast('Waiter account deleted', 'success');
        loadWaiters(true);
      })
      .catch(function (err) { toast(friendlyErr(err, 'Network error'), 'error'); });
  }

  // ══════════════════════════════════════════════════════════
  //  2. CASHIER & ADMIN — LIVE WAITER ORDERS QUEUE + POPUP
  // ══════════════════════════════════════════════════════════
  function poll(includeRecent) {
    if (state.inflight || !gsUrl() || !navigator.onLine) return;
    state.inflight = true;
    var qs = 'action=waiterOrdersPoll&since=' + encodeURIComponent(includeRecent ? 0 : state.rev) +
      (includeRecent ? '&includeRecent=1' : '');
    rawGet(qs)
      .then(function (res) {
        state.inflight = false;
        if (!res || res.ok === false) {
          state.lastStatus = 'error';
          state.lastError = (res && (res.message || res.error)) || 'poll_error';
          updateBadges();
          return;
        }
        state.lastStatus = 'live';
        state.lastError = '';
        if (res.unchanged) { updateBadges(); return; }
        state.rev = Number(res.rev || 0);
        var ledger = getLedger();
        var incoming = (Array.isArray(res.pending) ? res.pending : []).filter(function (o) {
          var l = ledger[o.id];
          return !(l && (l.state === 'confirmed' || l.state === 'rejected'));
        });
        var hadNew = false;
        incoming.forEach(function (o) {
          if (!state.shown[o.id]) {
            state.shown[o.id] = true;
            hadNew = true;
          }
        });
        state.pending = incoming;
        if (Array.isArray(res.recent)) state.recent = res.recent;
        if (hadNew && incoming.length > 0) {
          state.minimized = false;
          playChime();
          toast('New Waiter Order: ' + incoming[0].waiterName + ' (Table ' + (incoming[0].table || 'Take Away') + ')', 'info');
        }
        updateBadges();
        renderOrdersPage();
        renderPopup();
      })
      .catch(function () {
        state.inflight = false;
        state.lastStatus = 'offline';
        updateBadges();
      });
  }

  function updateBadges() {
    var n = state.pending.length;
    document.querySelectorAll('.waiter-pending-badge').forEach(function (el) {
      el.textContent = String(n);
      el.style.display = n > 0 ? 'inline-block' : 'none';
    });
    var st = $('woPollStatus');
    if (st) {
      if (state.lastStatus === 'live') st.innerHTML = '<i class="fas fa-circle" style="color:#10b981;font-size:8px;"></i> Live (5s auto-refresh)';
      else if (state.lastStatus === 'offline') st.innerHTML = '<i class="fas fa-wifi" style="color:#f59e0b;"></i> Offline';
      else if (state.lastStatus === 'error') st.innerHTML = '<i class="fas fa-exclamation-triangle" style="color:#ef4444;"></i> ' + esc(state.lastError);
      else st.textContent = 'Connecting…';
    }
  }

  function confirmOrder(id) {
    if (state.busy[id]) return;
    var wo = state.pending.find(function (x) { return x.id === id; }) || state.recent.find(function (x) { return x.id === id; });
    if (!wo) return;
    state.busy[id] = true;
    renderOrdersPage();
    renderPopup();

    var addFn = (window.APP_API && window.APP_API.addWaiterOrderToPOS) || window.addWaiterOrderToPOS;
    if (typeof addFn !== 'function') {
      state.busy[id] = false;
      toast('POS handler missing — please refresh page', 'error');
      return;
    }

    Promise.resolve(addFn(wo, { print: true }))
      .then(function (posRes) {
        if (!posRes || !posRes.ok) {
          state.busy[id] = false;
          toast((posRes && posRes.message) || 'Could not add waiter order to POS', 'error');
          renderPopup();
          renderOrdersPage();
          return;
        }
        var posOrderId = posRes.order ? posRes.order.id : '';
        var ledger = getLedger();
        ledger[id] = { state: 'confirmed', posOrderId: posOrderId, at: new Date().toISOString() };
        setLedger(ledger);
        state.pending = state.pending.filter(function (x) { return x.id !== id; });
        var rec = state.recent.find(function (x) { return x.id === id; });
        if (rec) { rec.status = 'Confirmed'; rec.posOrderId = posOrderId; }
        delete state.busy[id];
        updateBadges();
        renderOrdersPage();
        renderPopup();
        toast('Confirmed & printed receipt! POS Order: ' + (posOrderId || id), 'success');

        return rawPost('waiterOrderUpdate', {
          orderId: id, status: 'Confirmed', posOrderId: posOrderId, actor: actorName()
        }).catch(function () {});
      })
      .catch(function (err) {
        state.busy[id] = false;
        toast('Error confirming order: ' + (err && err.message || err), 'error');
        renderPopup();
        renderOrdersPage();
      });
  }

  function rejectOrder(id) {
    if (state.busy[id]) return;
    if (!confirm('Waiter order ' + id + ' reject karein?')) return;
    state.busy[id] = true;
    renderOrdersPage();
    renderPopup();

    rawPost('waiterOrderUpdate', { orderId: id, status: 'Rejected', actor: actorName() })
      .then(function () {
        var ledger = getLedger();
        ledger[id] = { state: 'rejected', at: new Date().toISOString() };
        setLedger(ledger);
        state.pending = state.pending.filter(function (x) { return x.id !== id; });
        var rec = state.recent.find(function (x) { return x.id === id; });
        if (rec) rec.status = 'Rejected';
        delete state.busy[id];
        toast('Waiter order rejected', 'warning');
        updateBadges();
        renderOrdersPage();
        renderPopup();
      })
      .catch(function () {
        delete state.busy[id];
        toast('Network error rejecting order', 'error');
        renderOrdersPage();
        renderPopup();
      });
  }

  function renderOrdersPage() {
    var pendingBox = $('woPendingList');
    var recentBox = $('woRecentList');
    if (pendingBox) {
      if (!state.pending.length) {
        pendingBox.innerHTML = '<div class="text-muted" style="padding:20px;text-align:center;"><i class="fas fa-check-circle" style="color:#10b981;"></i> Koi pending waiter order nahi hai.</div>';
      } else {
        pendingBox.innerHTML = state.pending.map(function (o) {
          var itemsHtml = (o.items || []).map(function (it) {
            return '<li><b>' + (it.qty || 1) + '×</b> ' + esc(it.name) + (it.size ? ' (' + esc(it.size) + ')' : '') + ' — Rs. ' + money((Number(it.price) || 0) * (Number(it.qty) || 1)) + '</li>';
          }).join('');
          var isBusy = !!state.busy[o.id];
          return '<div class="card" style="border-left:4px solid #f59e0b;margin-bottom:10px;">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;">' +
              '<div>' +
                '<div style="font-size:1.05rem;font-weight:800;">' +
                  '<span class="badge badge-warning" style="margin-right:6px;">' + esc(o.orderType === 'Dine In' ? ('Table ' + o.table) : 'Take Away') + '</span>' +
                  esc(o.id) +
                '</div>' +
                '<div class="text-muted fs-xs mt-4"><i class="fas fa-user"></i> Waiter: <b>' + esc(o.waiterName) + '</b> · Customer: ' + esc(o.customer || 'Walk-in') + ' · ' + esc(fmtTime(o.timestamp)) + '</div>' +
              '</div>' +
              '<div style="font-size:1.25rem;font-weight:800;color:#f59e0b;">Rs. ' + money(o.total) + '</div>' +
            '</div>' +
            '<ul style="margin:10px 0 10px 18px;font-size:0.9rem;line-height:1.6;">' + itemsHtml + '</ul>' +
            (o.notes ? '<div class="fs-xs" style="background:rgba(245,158,11,0.12);padding:6px 10px;border-radius:8px;margin-bottom:10px;"><b>Note:</b> ' + esc(o.notes) + '</div>' : '') +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-success" ' + (isBusy ? 'disabled' : '') + ' onclick="SM_WAITERS.confirmOrder(\'' + esc(o.id).replace(/'/g, "\\'") + '\')"><i class="fas fa-print"></i> ' + (isBusy ? 'Confirming…' : 'Confirm & Print Receipt') + '</button>' +
              '<button type="button" class="btn btn-danger btn-outline" ' + (isBusy ? 'disabled' : '') + ' onclick="SM_WAITERS.rejectOrder(\'' + esc(o.id).replace(/'/g, "\\'") + '\')"><i class="fas fa-times"></i> Reject</button>' +
            '</div>' +
          '</div>';
        }).join('');
      }
    }
    if (recentBox) {
      if (!state.recent.length) {
        recentBox.innerHTML = '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:18px;">Abhi koi waiter order history nahi hai.</td></tr>';
      } else {
        recentBox.innerHTML = state.recent.slice(0, 40).map(function (o) {
          var st = String(o.status || 'Pending');
          var cls = st === 'Confirmed' ? 'badge-success' : (st === 'Rejected' ? 'badge-danger' : 'badge-warning');
          var itemsTxt = (o.items || []).map(function (i) { return (i.qty || 1) + '× ' + i.name; }).join(', ');
          return '<tr>' +
            '<td><strong>' + esc(o.id) + '</strong>' + (o.posOrderId ? '<div class="fs-xs text-muted">POS: ' + esc(o.posOrderId) + '</div>' : '') + '</td>' +
            '<td>' + esc(o.waiterName) + '</td>' +
            '<td>' + esc(o.orderType === 'Dine In' ? ('Table ' + o.table) : 'Take Away') + '</td>' +
            '<td class="fs-xs" style="max-width:220px;white-space:normal;">' + esc(itemsTxt) + '</td>' +
            '<td><span class="badge ' + cls + '">' + esc(st) + '</span></td>' +
            '<td style="text-align:right;font-weight:700;">Rs. ' + money(o.total) + '</td>' +
          '</tr>';
        }).join('');
      }
    }
  }

  function renderPopup() {
    var existing = $('smWaiterOrderPopup');
    if (!state.pending.length || state.minimized) {
      if (existing) existing.style.display = 'none';
      return;
    }
    if (!existing) {
      existing = document.createElement('div');
      existing.id = 'smWaiterOrderPopup';
      existing.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:99995;width:min(380px,92vw);border-radius:16px;overflow:hidden;box-shadow:0 18px 46px rgba(0,0,0,0.42);background:var(--surface,#141923);border:2px solid #f59e0b;color:var(--text,#f5f1ea);';
      document.body.appendChild(existing);
    }
    var o = state.pending[0];
    var isBusy = !!state.busy[o.id];
    var itemsHtml = (o.items || []).map(function (it) {
      return '<div style="display:flex;justify-content:space-between;font-size:0.86rem;padding:3px 0;border-bottom:1px dashed rgba(148,163,184,0.22);">' +
        '<span><b>' + (it.qty || 1) + '×</b> ' + esc(it.name) + (it.size ? ' (' + esc(it.size) + ')' : '') + '</span>' +
        '<span>Rs. ' + money((Number(it.price) || 0) * (Number(it.qty) || 1)) + '</span>' +
      '</div>';
    }).join('');
    existing.style.display = 'block';
    existing.innerHTML =
      '<div style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#111318;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;">' +
        '<div style="font-weight:900;font-size:0.95rem;"><i class="fas fa-bell"></i> NEW WAITER ORDER (' + state.pending.length + ')</div>' +
        '<button type="button" onclick="SM_WAITERS.minimizePopup()" style="background:transparent;border:0;color:#111318;font-weight:900;font-size:1.1rem;cursor:pointer;">&minus;</button>' +
      '</div>' +
      '<div style="padding:12px 14px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
          '<div><div style="font-weight:800;font-size:1rem;">' + esc(o.orderType === 'Dine In' ? ('Table ' + o.table) : 'Take Away') + '</div>' +
          '<div style="font-size:0.78rem;opacity:0.8;">Waiter: <b>' + esc(o.waiterName) + '</b> · ' + esc(fmtTime(o.timestamp)) + '</div></div>' +
          '<div style="font-size:1.15rem;font-weight:900;color:#f59e0b;">Rs. ' + money(o.total) + '</div>' +
        '</div>' +
        '<div style="max-height:160px;overflow:auto;margin-bottom:10px;">' + itemsHtml + '</div>' +
        (o.notes ? '<div style="font-size:0.78rem;background:rgba(245,158,11,0.14);padding:5px 8px;border-radius:6px;margin-bottom:10px;"><b>Note:</b> ' + esc(o.notes) + '</div>' : '') +
        '<div style="display:grid;grid-template-columns:1.6fr 1fr;gap:8px;">' +
          '<button type="button" class="btn btn-success btn-sm" ' + (isBusy ? 'disabled' : '') + ' onclick="SM_WAITERS.confirmOrder(\'' + esc(o.id).replace(/'/g, "\\'") + '\')"><i class="fas fa-print"></i> ' + (isBusy ? 'Printing…' : 'Confirm & Print') + '</button>' +
          '<button type="button" class="btn btn-danger btn-sm" ' + (isBusy ? 'disabled' : '') + ' onclick="SM_WAITERS.rejectOrder(\'' + esc(o.id).replace(/'/g, "\\'") + '\')">Reject</button>' +
        '</div>' +
      '</div>';
  }

  function minimizePopup() {
    state.minimized = true;
    renderPopup();
  }

  function start() {
    if (state.timer) return;
    setTimeout(function () { poll(true); }, 1200);
    state.timer = setInterval(function () { poll(false); }, POLL_MS);
  }

  window.SM_WAITERS = {
    loadWaiters: loadWaiters,
    openModal: openModal,
    closeModal: closeModal,
    togglePin: togglePin,
    save: save,
    toggleStatus: toggleStatus,
    remove: remove,
    poll: poll,
    confirmOrder: confirmOrder,
    rejectOrder: rejectOrder,
    renderOrdersPage: renderOrdersPage,
    minimizePopup: minimizePopup
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})(window);
