/* ============================================================
   SM SWEETS (Cream Chaat & Sweets) — sweets.js
   100% separate accounting, orders, menu, expenses, shifts &
   live 5-second Google Sheets background sync (Sweets* tabs).
   ============================================================ */
(function (window) {
  'use strict';

  var LS_ORDERS   = 'sm_sweets_orders_v1';
  var LS_MENU     = 'sm_sweets_menu_v1';
  var LS_EXPENSES = 'sm_sweets_expenses_v1';
  var LS_SHIFTS   = 'sm_sweets_shifts_v1';
  var LS_COUNTER  = 'sm_sweets_counter_v1';
  var LS_QUEUE    = 'sm_sweets_queue_v1';
  var LS_SYNCINFO = 'sm_sweets_sync_meta_v1';
  var LS_DIRTY    = 'sm_sweets_dirty_v1';
  var LS_PW       = 'sm_sweets_pw_v1';
  var SS_SESSION  = 'sm_sweets_session_v1';

  var STARTER_MENU = [
    { id: 'SWM-1', category: 'Cream Chaat', name: 'Special Cream Chaat', size: 'Small', price: 250, available: true },
    { id: 'SWM-2', category: 'Cream Chaat', name: 'Special Cream Chaat', size: 'Large', price: 450, available: true },
    { id: 'SWM-3', category: 'Cream Chaat', name: 'Dry Fruit Cream Chaat', size: 'Small', price: 320, available: true },
    { id: 'SWM-4', category: 'Cream Chaat', name: 'Dry Fruit Cream Chaat', size: 'Large', price: 580, available: true },
    { id: 'SWM-5', category: 'Cream Chaat', name: 'Mango Cream Chaat', size: 'Regular', price: 350, available: true },
    { id: 'SWM-6', category: 'Cream Chaat', name: 'Oreo Cream Chaat', size: 'Regular', price: 380, available: true },
    { id: 'SWM-7', category: 'Cream Chaat', name: 'Cocktail Fruit Chaat', size: 'Regular', price: 220, available: true },
    { id: 'SWM-8', category: 'Cream Chaat', name: 'Dahi Bhallay', size: 'Regular', price: 200, available: true },
    { id: 'SWM-9', category: 'Cream Chaat', name: 'Papri Chaat', size: 'Regular', price: 180, available: true },
    { id: 'SWM-10', category: 'Traditional Sweets', name: 'Gulab Jamun', size: '250g', price: 350, available: true },
    { id: 'SWM-11', category: 'Traditional Sweets', name: 'Gulab Jamun', size: '500g', price: 680, available: true },
    { id: 'SWM-12', category: 'Traditional Sweets', name: 'Gulab Jamun', size: '1 Kg', price: 1300, available: true },
    { id: 'SWM-13', category: 'Traditional Sweets', name: 'Special Barfi', size: '500g', price: 750, available: true },
    { id: 'SWM-14', category: 'Traditional Sweets', name: 'Special Barfi', size: '1 Kg', price: 1450, available: true },
    { id: 'SWM-15', category: 'Traditional Sweets', name: 'Crispy Jalebi', size: '250g', price: 280, available: true },
    { id: 'SWM-16', category: 'Traditional Sweets', name: 'Crispy Jalebi', size: '500g', price: 540, available: true },
    { id: 'SWM-17', category: 'Traditional Sweets', name: 'Ras Malai', size: 'Plate', price: 350, available: true },
    { id: 'SWM-18', category: 'Traditional Sweets', name: 'Shahi Kheer', size: 'Bowl', price: 260, available: true },
    { id: 'SWM-19', category: 'Traditional Sweets', name: 'Gajrela Halwa', size: '250g', price: 380, available: true },
    { id: 'SWM-20', category: 'Desserts & Drinks', name: 'Special Falooda', size: 'Regular', price: 380, available: true },
    { id: 'SWM-21', category: 'Desserts & Drinks', name: 'Kulfa Falooda', size: 'Regular', price: 420, available: true },
    { id: 'SWM-22', category: 'Desserts & Drinks', name: 'Rabri Milk', size: 'Glass', price: 220, available: true },
    { id: 'SWM-23', category: 'Desserts & Drinks', name: 'Sweet Lassi', size: 'Glass', price: 180, available: true },
    { id: 'SWM-24', category: 'Desserts & Drinks', name: 'Badam Milk', size: 'Glass', price: 240, available: true },
    { id: 'SWM-25', category: 'Desserts & Drinks', name: 'Ice Cream Scoop', size: 'Single', price: 150, available: true },
    { id: 'SWM-26', category: 'Desserts & Drinks', name: 'Ice Cream Scoop', size: 'Double', price: 280, available: true }
  ];

  var state = {
    orders: [],
    menu: [],
    expenses: [],
    shifts: [],
    counter: 100,
    cart: [],
    category: 'All',
    orderType: 'Take Away',
    paymentMethod: 'Cash',
    currentShift: null,
    lastReceiptText: '',
    lastSyncedAt: null,
    lastError: '',
    syncing: false,
    dirty: false,
    lastDomains: null,
    timer: null
  };

  function $(id) { return document.getElementById(id); }
  function money(n) { return Math.round(Number(n) || 0).toLocaleString('en-PK'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(p) { return p + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6); }
  function readJSON(k, fb) {
    try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? fb : v; }
    catch (e) { return fb; }
  }
  function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  function bDay(ts) {
    var d = ts ? new Date(ts) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    if (d.getHours() < 4) d.setDate(d.getDate() - 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmtDateTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function toast(msg, type) {
    var existing = document.querySelectorAll('.toast');
    if (existing.length >= 3) existing[0].remove();
    var t = document.createElement('div');
    t.className = 'toast ' + (type || 'info');
    t.innerHTML = '<i class="fas fa-' + (type === 'error' ? 'exclamation-circle' : (type === 'success' ? 'check-circle' : 'info-circle')) + '"></i> <span>' + esc(msg) + '</span>';
    document.body.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; setTimeout(function () { t.remove(); }, 280); }, 2600);
  }

  // ── Shared Google Apps Script credentials (read-only reuse) ──
  function gsUrl() {
    try {
      var u = localStorage.getItem('sm_gs_url');
      if (u && u.trim()) return u.trim();
      var s = readJSON('sm_settings', {});
      return String((s && s.googleSheetURL) || 'https://script.google.com/macros/s/AKfycbwacSykQZGfdsxq0QTUadibqXvUr2J_pbmenFW9FCUetfEe5VbBlzfRnAHgHuyf-3P7/exec').trim();
    } catch (e) { return ''; }
  }
  function gsKey() {
    try { return String(localStorage.getItem('sm_pos_api_key') || '').trim(); } catch (e) { return ''; }
  }

  // ── Lightweight auth (separate from main POS login) ─────────
  function hashPw(pw) {
    var s = 'SM-SWEETS-SALT::' + String(pw || '');
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }
  function checkPw(pw) {
    var saved = localStorage.getItem(LS_PW);
    if (!saved) {
      saved = hashPw('1234');
      try { localStorage.setItem(LS_PW, saved); } catch (e) {}
    }
    return hashPw(String(pw || '').trim()) === saved;
  }
  function isLoggedIn() {
    try { return sessionStorage.getItem(SS_SESSION) === '1'; } catch (e) { return false; }
  }
  function doLogin() {
    var pw = ($('swLoginPassword').value || '').trim();
    var err = $('swLoginError');
    if (checkPw(pw)) {
      err.style.display = 'none';
      try { sessionStorage.setItem(SS_SESSION, '1'); } catch (e) {}
      $('swLoginScreen').style.display = 'none';
      $('swAppRoot').style.display = 'flex';
      bootApp();
    } else {
      err.textContent = 'Incorrect password (default is 1234).';
      err.style.display = 'block';
      $('swLoginPassword').value = '';
    }
  }
  function logout() {
    try { sessionStorage.removeItem(SS_SESSION); } catch (e) {}
    location.reload();
  }

  // ── Local Persistence ───────────────────────────────────────
  function hashStr(s) {
    s = String(s || '');
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function domainSigs() {
    return {
      orders: hashStr(JSON.stringify(state.orders)),
      menu: hashStr(JSON.stringify(state.menu)),
      expenses: hashStr(JSON.stringify(state.expenses)),
      shifts: hashStr(JSON.stringify(state.shifts))
    };
  }
  function setDirty(flag) {
    state.dirty = !!flag;
    try {
      if (state.dirty) localStorage.setItem(LS_DIRTY, '1');
      else localStorage.removeItem(LS_DIRTY);
    } catch (e) {}
  }
  function loadLocal() {
    state.orders = readJSON(LS_ORDERS, []);
    state.menu = readJSON(LS_MENU, []);
    state.expenses = readJSON(LS_EXPENSES, []);
    state.shifts = readJSON(LS_SHIFTS, []);
    state.counter = Number(localStorage.getItem(LS_COUNTER) || '100') || 100;
    state.dirty = localStorage.getItem(LS_DIRTY) === '1';
    var meta = readJSON(LS_SYNCINFO, null);
    if (meta && meta.lastSyncedAt) state.lastSyncedAt = meta.lastSyncedAt;
    if (!Array.isArray(state.menu) || state.menu.length === 0) {
      state.menu = JSON.parse(JSON.stringify(STARTER_MENU));
      writeJSON(LS_MENU, state.menu);
    }
    if (!Array.isArray(state.orders)) state.orders = [];
    if (!Array.isArray(state.expenses)) state.expenses = [];
    if (!Array.isArray(state.shifts)) state.shifts = [];
    ensureShift();
    state.lastDomains = domainSigs();
  }
  function saveLocal(markDirty) {
    writeJSON(LS_ORDERS, state.orders);
    writeJSON(LS_MENU, state.menu);
    writeJSON(LS_EXPENSES, state.expenses);
    writeJSON(LS_SHIFTS, state.shifts);
    try { localStorage.setItem(LS_COUNTER, String(state.counter)); } catch (e) {}
    if (markDirty !== false) setDirty(true);
  }

  // ── Shift Management (100% separate from Fast Food POS) ────
  function ensureShift() {
    var sid = 'SWSHIFT-' + bDay().replace(/-/g, '');
    var found = state.shifts.find(function (s) { return s.id === sid; });
    if (!found) {
      state.shifts.forEach(function (s) {
        if (s.status === 'active') { s.status = 'closed'; s.endTime = s.endTime || new Date().toISOString(); }
      });
      found = {
        id: sid, number: state.shifts.length + 1, startTime: new Date().toISOString(),
        endTime: null, status: 'active', totalOrders: 0, totalSales: 0, totalPaid: 0,
        totalPending: 0, cash: 0, card: 0, online: 0, totalExpenses: 0
      };
      state.shifts.push(found);
    } else {
      found.status = 'active';
    }
    state.currentShift = found;
    refreshShiftStats(found.id);
    updateShiftUI();
    return found;
  }
  function refreshShiftStats(shiftId) {
    var sh = state.shifts.find(function (s) { return s.id === shiftId; });
    if (!sh) return;
    var ords = state.orders.filter(function (o) { return o.shiftId === shiftId && String(o.status).toLowerCase() !== 'cancelled'; });
    var exps = state.expenses.filter(function (e) { return e.shiftId === shiftId; });
    sh.totalOrders = ords.length;
    sh.totalSales = ords.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0);
    sh.totalPaid = ords.reduce(function (s, o) { return s + (Number(o.paid) || 0); }, 0);
    sh.totalPending = ords.reduce(function (s, o) { return s + Math.max(0, (Number(o.total) || 0) - (Number(o.paid) || 0)); }, 0);
    sh.cash = 0; sh.card = 0; sh.online = 0;
    ords.forEach(function (o) {
      var amt = Number(o.paid) > 0 ? Number(o.paid) : Number(o.total) || 0;
      var pm = String(o.paymentMethod || 'Cash').toLowerCase();
      if (pm === 'card') sh.card += amt;
      else if (pm === 'online') sh.online += amt;
      else sh.cash += amt;
    });
    sh.totalExpenses = exps.reduce(function (s, e) { return s + (Number(e.amount) || 0); }, 0);
  }
  function updateShiftUI() {
    var sh = state.currentShift;
    var lbl = sh ? ('Shift ' + sh.id.replace('SWSHIFT-', '#') + ' · Rs. ' + money(sh.totalSales)) : 'Shift Ready';
    if ($('swShiftMiniLabel')) $('swShiftMiniLabel').textContent = lbl;
    if ($('swActiveShiftBadge')) $('swActiveShiftBadge').innerHTML = '<i class="fas fa-clock"></i> ' + esc(lbl);
    if ($('swExpTotalBadge') && sh) $('swExpTotalBadge').textContent = 'Shift Expense: Rs. ' + money(sh.totalExpenses);
  }

  // ── Google Sheets Live Background Sync (5s interval) ────────
  function getQueue() { return readJSON(LS_QUEUE, []); }
  function setQueue(q) { writeJSON(LS_QUEUE, q); }

  function updateSyncBadge() {
    var el = $('swSheetsBadge');
    if (!el) return;
    var qLen = getQueue().length;
    el.className = 'badge';
    if (!gsUrl()) {
      el.classList.add('badge-muted');
      el.innerHTML = '<i class="fab fa-google"></i> Sweets: No URL';
    } else if (!navigator.onLine) {
      el.classList.add('badge-danger');
      el.innerHTML = '<i class="fab fa-google"></i> Offline' + (qLen ? ' (' + qLen + ')' : '');
    } else if (state.syncing) {
      el.classList.add('badge-info');
      el.innerHTML = '<i class="fas fa-rotate fa-spin"></i> Syncing' + (qLen ? ' (' + qLen + ')…' : '…');
    } else if (/unauthorized/i.test(state.lastError || '')) {
      el.classList.add('badge-danger');
      el.innerHTML = '<i class="fab fa-google"></i> Key Needed';
    } else if (qLen > 0) {
      el.classList.add('badge-warning');
      el.innerHTML = '<i class="fab fa-google"></i> Pending (' + qLen + ')';
    } else if (state.lastSyncedAt) {
      var ts = '';
      try { ts = new Date(state.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch (e) {}
      el.classList.add('badge-success');
      el.innerHTML = '<i class="fab fa-google"></i> Synced ' + ts;
    } else {
      el.classList.add('badge-muted');
      el.innerHTML = '<i class="fab fa-google"></i> Sweets: Ready';
    }
  }

  function enqueue(action, body) {
    var q = getQueue();
    if (action === 'sweetsOrderUpsert' && body.order && body.order.id) {
      q = q.filter(function (x) { return !(x.action === 'sweetsOrderUpsert' && x.body.order && x.body.order.id === body.order.id); });
    } else if (action === 'sweetsOrderDelete' && body.orderId) {
      q = q.filter(function (x) {
        if (x.action === 'sweetsOrderUpsert' && x.body.order && x.body.order.id === body.orderId) return false;
        if (x.action === 'sweetsOrderDelete' && x.body.orderId === body.orderId) return false;
        return true;
      });
    } else if (action === 'sweetsSaveAll') {
      q = q.filter(function (x) { return x.action !== 'sweetsSaveAll'; });
    }
    q.push({ id: uid('SQ'), action: action, body: body, attempts: 0 });
    if (q.length > 100) q = q.slice(-100);
    setQueue(q);
    updateSyncBadge();
    setTimeout(flushQueue, 200);
  }

  function rawPost(action, body) {
    var url = gsUrl();
    if (!url) return Promise.reject(new Error('No URL'));
    var payload = Object.assign({ action: action }, body || {});
    var k = gsKey();
    if (k) payload.apiKey = k;
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 30000) : null;
    return fetch(url, {
      method: 'POST', redirect: 'follow', cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.json();
    }).then(function (j) {
      if (j && j.error === 'unauthorized') throw new Error('unauthorized');
      if (j && j.ok === false) throw new Error(j.message || j.error || 'Sync error');
      return j;
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  function flushQueue() {
    if (state.syncing || !navigator.onLine || !gsUrl()) return Promise.resolve(false);
    var q = getQueue();
    if (!q.length) return Promise.resolve(true);
    state.syncing = true;
    updateSyncBadge();

    function next() {
      var cur = getQueue();
      if (!cur.length) {
        state.syncing = false;
        state.lastSyncedAt = new Date().toISOString();
        state.lastError = '';
        writeJSON(LS_SYNCINFO, { lastSyncedAt: state.lastSyncedAt });
        updateSyncBadge();
        return Promise.resolve(true);
      }
      var item = cur[0];
      return rawPost(item.action, item.body).then(function () {
        setQueue(getQueue().filter(function (x) { return x.id !== item.id; }));
        state.lastSyncedAt = new Date().toISOString();
        state.lastError = '';
        writeJSON(LS_SYNCINFO, { lastSyncedAt: state.lastSyncedAt });
        updateSyncBadge();
        return next();
      }).catch(function (err) {
        var msg = String((err && err.message) || err || '');
        state.lastError = msg;
        if (!/unauthorized|busy/i.test(msg)) {
          var fresh = getQueue();
          var idx = fresh.findIndex(function (x) { return x.id === item.id; });
          if (idx >= 0) {
            fresh[idx].attempts = (fresh[idx].attempts || 0) + 1;
            if (fresh[idx].attempts >= 12) fresh.splice(idx, 1);
            setQueue(fresh);
          }
        }
        state.syncing = false;
        updateSyncBadge();
        return false;
      });
    }
    return next();
  }

  function toOrderRows(orders) {
    return (orders || []).map(function (o) {
      return {
        ID: o.id, Timestamp: o.timestamp, Customer: o.customer || 'Walk-in',
        Phone: o.phone || '', OrderType: o.orderType || 'Take Away',
        Items: JSON.stringify(o.items || []), Subtotal: Number(o.subtotal) || 0,
        Discount: Number(o.discount) || 0, Total: Number(o.total) || 0,
        Paid: Number(o.paid) || 0, Change: Number(o.change) || 0,
        PaymentMethod: o.paymentMethod || 'Cash', Status: o.status || 'paid',
        ShiftID: o.shiftId || '', Notes: o.notes || '',
        UpdatedAt: o.updatedAt || o.timestamp, CreatedBy: o.createdBy || 'Sweets Cashier'
      };
    });
  }
  function toMenuRows(menu) {
    return (menu || []).map(function (m) {
      return { ID: m.id, Category: m.category, Name: m.name, Price: Number(m.price) || 0, Size: m.size || '', Available: m.available === false ? 'No' : 'Yes' };
    });
  }
  function toExpRows(exps) {
    return (exps || []).map(function (e) {
      return { ID: e.id, Date: e.date, Time: e.time || '', Description: e.desc || '', Amount: Number(e.amount) || 0, Category: e.category || 'Other', ShiftID: e.shiftId || '', AddedBy: e.addedBy || 'Sweets Cashier' };
    });
  }
  function toShiftRows(shifts) {
    return (shifts || []).map(function (s) {
      return {
        ID: s.id, Number: s.number || 1, StartTime: s.startTime || '', EndTime: s.endTime || '',
        Status: s.status || 'active', TotalOrders: s.totalOrders || 0, TotalSales: s.totalSales || 0,
        TotalPaid: s.totalPaid || 0, TotalPending: s.totalPending || 0,
        Cash: s.cash || 0, Card: s.card || 0, Online: s.online || 0, TotalExpenses: s.totalExpenses || 0
      };
    });
  }

  function runBgSync() {
    if (!navigator.onLine || !gsUrl() || state.syncing) return;
    if (getQueue().length > 0) { flushQueue(); return; }
    var cur = domainSigs();
    if (!state.lastDomains) { state.lastDomains = cur; return; }
    var patch = {};
    var changed = false;
    if (cur.orders !== state.lastDomains.orders) { patch.orders = toOrderRows(state.orders); changed = true; }
    if (cur.menu !== state.lastDomains.menu) { patch.menu = toMenuRows(state.menu); changed = true; }
    if (cur.expenses !== state.lastDomains.expenses) { patch.expenses = toExpRows(state.expenses); changed = true; }
    if (cur.shifts !== state.lastDomains.shifts) { patch.shifts = toShiftRows(state.shifts); changed = true; }
    if (!changed && !state.dirty) return;
    if (!changed && state.dirty) {
      patch = { orders: toOrderRows(state.orders), menu: toMenuRows(state.menu), expenses: toExpRows(state.expenses), shifts: toShiftRows(state.shifts) };
    }
    enqueue('sweetsSaveAll', { data: patch });
    state.lastDomains = cur;
    setDirty(false);
  }

  function syncNow() {
    if (!gsUrl()) { toast('Set Google Apps Script URL in Admin → Settings first.', 'error'); return; }
    enqueue('sweetsSaveAll', {
      data: {
        orders: toOrderRows(state.orders),
        menu: toMenuRows(state.menu),
        expenses: toExpRows(state.expenses),
        shifts: toShiftRows(state.shifts)
      }
    });
    state.lastDomains = domainSigs();
    setDirty(false);
    flushQueue();
    toast('Syncing Sweets data to Google Sheets…', 'info');
  }

  function pullFromSheets() {
    var url = gsUrl();
    if (!url) { toast('No Google Apps Script URL configured.', 'error'); return; }
    var k = gsKey();
    fetch(url + '?action=sweetsGetAll' + (k ? '&key=' + encodeURIComponent(k) : '') + '&_t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) { toast((res && res.message) || 'Could not load Sweets data from Sheets. Redeploy Code.gs.', 'error'); return; }
        if (Array.isArray(res.orders)) {
          state.orders = res.orders.map(function (r) {
            var items = [];
            try { items = typeof r.Items === 'string' ? JSON.parse(r.Items || '[]') : (Array.isArray(r.Items) ? r.Items : []); } catch (e) {}
            return {
              id: r.ID, timestamp: r.Timestamp, customer: r.Customer || 'Walk-in', phone: r.Phone || '',
              orderType: r.OrderType || 'Take Away', items: items, subtotal: Number(r.Subtotal) || 0,
              discount: Number(r.Discount) || 0, total: Number(r.Total) || 0, paid: Number(r.Paid) || 0,
              change: Number(r.Change) || 0, paymentMethod: r.PaymentMethod || 'Cash', status: r.Status || 'paid',
              shiftId: r.ShiftID || '', notes: r.Notes || '', updatedAt: r.UpdatedAt || r.Timestamp, createdBy: r.CreatedBy || 'Sweets Cashier'
            };
          });
        }
        if (Array.isArray(res.menu) && res.menu.length > 0) {
          state.menu = res.menu.map(function (m) {
            return { id: m.ID || uid('SWM'), category: m.Category || 'Sweets', name: m.Name, size: m.Size || '', price: Number(m.Price) || 0, available: String(m.Available || 'Yes').toLowerCase() !== 'no' };
          });
        }
        if (Array.isArray(res.expenses)) {
          state.expenses = res.expenses.map(function (e) {
            return { id: e.ID || uid('SWE'), date: String(e.Date || '').slice(0, 10), time: e.Time || '', desc: e.Description || '', amount: Number(e.Amount) || 0, category: e.Category || 'Other', shiftId: e.ShiftID || '', addedBy: e.AddedBy || '' };
          });
        }
        if (Array.isArray(res.shifts)) {
          state.shifts = res.shifts.map(function (s) {
            return {
              id: s.ID, number: Number(s.Number) || 1, startTime: s.StartTime, endTime: s.EndTime || null,
              status: s.Status || 'closed', totalOrders: Number(s.TotalOrders) || 0, totalSales: Number(s.TotalSales) || 0,
              totalPaid: Number(s.TotalPaid) || 0, totalPending: Number(s.TotalPending) || 0,
              cash: Number(s.Cash) || 0, card: Number(s.Card) || 0, online: Number(s.Online) || 0, totalExpenses: Number(s.TotalExpenses) || 0
            };
          });
        }
        ensureShift();
        saveLocal(false);
        state.lastDomains = domainSigs();
        state.lastSyncedAt = new Date().toISOString();
        writeJSON(LS_SYNCINFO, { lastSyncedAt: state.lastSyncedAt });
        updateSyncBadge();
        renderAll();
        toast('Loaded live Sweets data from Google Sheets!', 'success');
      }).catch(function () { toast('Failed to reach Google Sheets.', 'error'); });
  }

  // ── Navigation & UI ─────────────────────────────────────────
  function navigate(pageId) {
    document.querySelectorAll('[data-sw-page]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-sw-page') === pageId);
    });
    document.querySelectorAll('.page').forEach(function (p) { p.classList.remove('active'); });
    var p = $(pageId);
    if (p) p.classList.add('active');
    closeMobileMenu();
    if (pageId === 'swPagePos') { renderCategories(); renderMenuGrid(); renderCart(); }
    else if (pageId === 'swPageOrders') renderOrders();
    else if (pageId === 'swPageExpenses') renderExpenses();
    else if (pageId === 'swPageMenu') renderMenuTable();
    else if (pageId === 'swPageReport') renderReport();
  }
  function toggleSidebar() { $('sidebar').classList.toggle('collapsed'); }
  function toggleMobileMenu() { $('sidebar').classList.toggle('mobile-open'); $('sidebarOverlay').classList.toggle('active'); }
  function closeMobileMenu() { $('sidebar').classList.remove('mobile-open'); $('sidebarOverlay').classList.remove('active'); }
  function closeModal(id) { var m = $(id); if (m) m.classList.remove('active'); }
  function openModal(id) { var m = $(id); if (m) m.classList.add('active'); }

  // ── POS Screen ──────────────────────────────────────────────
  function renderCategories() {
    var cats = ['All'];
    state.menu.forEach(function (m) { if (m.category && cats.indexOf(m.category) < 0) cats.push(m.category); });
    if (cats.indexOf(state.category) < 0) state.category = 'All';
    $('swCatTabs').innerHTML = cats.map(function (c) {
      return '<button type="button" class="sw-cat-btn ' + (state.category === c ? 'active' : '') + '" onclick="SW.selectCategory(\'' + esc(c).replace(/'/g, "\\'") + '\')">' + esc(c) + '</button>';
    }).join('');
  }
  function selectCategory(cat) { state.category = cat; renderCategories(); renderMenuGrid(); }
  function renderMenuGrid() {
    var q = (($('swSearchItem') && $('swSearchItem').value) || '').toLowerCase().trim();
    var list = state.menu.filter(function (m) {
      if (state.category !== 'All' && m.category !== state.category) return false;
      if (q && (m.name + ' ' + m.category + ' ' + (m.size || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    if (!list.length) {
      $('swItemGrid').innerHTML = '<div class="text-muted fs-sm" style="grid-column:1/-1;text-align:center;padding:24px;">No items found.</div>';
      return;
    }
    $('swItemGrid').innerHTML = list.map(function (m) {
      var av = m.available !== false;
      return '<div class="sw-item-card ' + (av ? '' : 'unavailable') + '" onclick="' + (av ? "SW.addToCart('" + esc(m.id) + "')" : '') + '">' +
        '<div class="sw-item-name">' + esc(m.name) + '</div>' +
        '<div class="sw-item-meta"><span class="sw-item-size">' + esc(m.size || m.category) + '</span><span class="sw-item-price">Rs. ' + money(m.price) + '</span></div>' +
      '</div>';
    }).join('');
  }
  function addToCart(itemId) {
    var it = state.menu.find(function (m) { return m.id === itemId; });
    if (!it || it.available === false) return;
    var existing = state.cart.find(function (c) { return c.id === itemId; });
    if (existing) existing.qty += 1;
    else state.cart.push({ id: it.id, name: it.name, size: it.size || '', category: it.category, price: Number(it.price) || 0, qty: 1 });
    renderCart();
  }
  function changeCartQty(idx, delta) {
    var row = state.cart[idx];
    if (!row) return;
    row.qty += delta;
    if (row.qty <= 0) state.cart.splice(idx, 1);
    renderCart();
  }
  function clearCart() {
    state.cart = [];
    if ($('swDiscount')) $('swDiscount').value = 0;
    if ($('swCashReceived')) $('swCashReceived').value = '';
    if ($('swCustName')) $('swCustName').value = '';
    if ($('swCustPhone')) $('swCustPhone').value = '';
    if ($('swNote')) $('swNote').value = '';
    renderCart();
  }
  function setOrderType(type, btn) {
    state.orderType = type;
    document.querySelectorAll('#swOrderTypePills .sw-pill').forEach(function (b) { b.classList.remove('active'); });
    if (btn) btn.classList.add('active');
  }
  function setPayment(pm, btn) {
    state.paymentMethod = pm;
    document.querySelectorAll('#swPayPills .sw-pill').forEach(function (b) { b.classList.remove('active'); });
    if (btn) btn.classList.add('active');
  }
  function onPayStatusChange() { renderCart(); }
  function renderCart() {
    var wrap = $('swCartList');
    if (!state.cart.length) {
      wrap.innerHTML = '<div class="text-muted fs-sm" style="text-align:center;padding:24px 0;">Tap any sweet item to add</div>';
    } else {
      wrap.innerHTML = state.cart.map(function (c, i) {
        return '<div class="sw-cart-row">' +
          '<div style="min-width:0;flex:1;"><div style="font-weight:700;font-size:0.84rem;">' + esc(c.name) + (c.size ? ' <small class="text-muted">(' + esc(c.size) + ')</small>' : '') + '</div>' +
          '<div class="fs-xs text-muted">Rs. ' + money(c.price) + ' × ' + c.qty + ' = <strong>Rs. ' + money(c.price * c.qty) + '</strong></div></div>' +
          '<div class="sw-qty-box">' +
            '<button type="button" class="sw-qty-btn" onclick="SW.changeCartQty(' + i + ',-1)">−</button>' +
            '<span style="min-width:18px;text-align:center;font-weight:800;font-size:0.82rem;">' + c.qty + '</span>' +
            '<button type="button" class="sw-qty-btn" onclick="SW.changeCartQty(' + i + ',1)">+</button>' +
          '</div>' +
        '</div>';
      }).join('');
    }
    var sub = state.cart.reduce(function (s, c) { return s + c.price * c.qty; }, 0);
    var disc = Math.max(0, Number($('swDiscount').value) || 0);
    var total = Math.max(0, sub - disc);
    var cash = Math.max(0, Number($('swCashReceived').value) || 0);
    var change = ($('swPayStatus').value === 'paid' && cash > total) ? (cash - total) : 0;
    $('swSubtotal').textContent = 'Rs. ' + money(sub);
    $('swDiscShow').textContent = '-Rs. ' + money(disc);
    $('swTotal').textContent = 'Rs. ' + money(total);
    $('swChange').textContent = 'Rs. ' + money(change);
  }

  function buildReceiptText(o) {
    var lines = [
      '        SM SWEETS',
      '   Cream Chaat & Sweets',
      '================================',
      'Order:  ' + o.id,
      'Date:   ' + fmtDateTime(o.timestamp),
      'Type:   ' + o.orderType,
      'Cust:   ' + (o.customer || 'Walk-in'),
      '--------------------------------'
    ];
    (o.items || []).forEach(function (it) {
      var label = it.name + (it.size ? ' (' + it.size + ')' : '');
      lines.push(it.qty + 'x ' + label);
      lines.push('    Rs. ' + money(it.price) + ' = Rs. ' + money(it.price * it.qty));
    });
    lines.push('--------------------------------');
    lines.push('Subtotal:  Rs. ' + money(o.subtotal));
    if (o.discount > 0) lines.push('Discount: -Rs. ' + money(o.discount));
    lines.push('TOTAL:     Rs. ' + money(o.total));
    lines.push('Paid:      Rs. ' + money(o.paid) + ' (' + o.paymentMethod + ')');
    lines.push('Status:    ' + String(o.status || 'paid').toUpperCase());
    if (o.notes) lines.push('Note: ' + o.notes);
    lines.push('================================');
    lines.push('   Thank you for visiting!');
    return lines.join('\n');
  }

  function completeOrder(shouldPrint) {
    if (!state.cart.length) { toast('Add at least one sweet item first.', 'error'); return; }
    var sh = ensureShift();
    var sub = state.cart.reduce(function (s, c) { return s + c.price * c.qty; }, 0);
    var disc = Math.max(0, Number($('swDiscount').value) || 0);
    var total = Math.max(0, sub - disc);
    var status = $('swPayStatus').value || 'paid';
    var cash = Math.max(0, Number($('swCashReceived').value) || 0);
    var paid = status === 'paid' ? total : Math.min(total, cash);
    var change = (status === 'paid' && cash > total) ? (cash - total) : 0;

    state.counter += 1;
    var order = {
      id: 'SW-' + String(state.counter).padStart(4, '0'),
      timestamp: new Date().toISOString(),
      customer: ($('swCustName').value || '').trim() || 'Walk-in',
      phone: ($('swCustPhone').value || '').trim(),
      orderType: state.orderType,
      items: JSON.parse(JSON.stringify(state.cart)),
      subtotal: sub,
      discount: disc,
      total: total,
      paid: paid,
      change: change,
      paymentMethod: state.paymentMethod,
      status: status,
      shiftId: sh.id,
      notes: ($('swNote').value || '').trim(),
      updatedAt: new Date().toISOString(),
      createdBy: 'Sweets Cashier'
    };

    state.orders.unshift(order);
    refreshShiftStats(sh.id);
    saveLocal(true);
    updateShiftUI();
    if (gsUrl()) enqueue('sweetsOrderUpsert', { order: order });
    clearCart();
    toast('Sweets order ' + order.id + ' saved!', 'success');

    if (shouldPrint) {
      showReceipt(order, true);
    }
  }

  function showReceipt(o, autoPrint) {
    state.lastReceiptText = buildReceiptText(o);
    $('swReceiptPre').textContent = state.lastReceiptText;
    openModal('swReceiptModal');
    if (autoPrint) setTimeout(printCurrentReceipt, 150);
  }
  function printCurrentReceipt() {
    var txt = state.lastReceiptText || '';
    if (!txt) return;
    var safe = esc(txt);
    var w = window.open('', '_blank', 'width=380,height=640');
    if (!w) { window.print(); return; }
    w.document.open();
    w.document.write('<!doctype html><html><head><title>SM Sweets Receipt</title><style>@page{size:80mm auto;margin:3mm}body{font-family:Courier New,monospace;font-size:13px;font-weight:700;color:#000;background:#fff;width:74mm;margin:0;}</style></head><body><pre style="white-space:pre-wrap;margin:0;">' + safe + '</pre><script>window.onload=function(){setTimeout(function(){window.print();},150);};<\/script></body></html>');
    w.document.close();
  }

  // ── Orders History ──────────────────────────────────────────
  function renderOrders() {
    var q = (($('swOrderSearch') && $('swOrderSearch').value) || '').toLowerCase().trim();
    var flt = ($('swOrderFilter') && $('swOrderFilter').value) || 'today';
    var td = bDay();
    var list = state.orders.filter(function (o) {
      if (flt === 'today' && bDay(o.timestamp) !== td) return false;
      if (flt === 'pending' && o.status !== 'pending') return false;
      if (flt === 'paid' && o.status !== 'paid') return false;
      if (q) {
        var itTxt = (o.items || []).map(function (i) { return i.name; }).join(' ');
        if ((o.id + ' ' + o.customer + ' ' + o.phone + ' ' + itTxt).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    if (!list.length) {
      $('swOrdersTableWrap').innerHTML = '<div class="empty-state"><i class="fas fa-receipt"></i><h4>No sweets orders found</h4></div>';
      return;
    }
    $('swOrdersTableWrap').innerHTML = '<table><thead><tr><th>Order#</th><th>Time</th><th>Customer</th><th>Items</th><th>Payment</th><th>Status</th><th>Total</th><th>Actions</th></tr></thead><tbody>' +
      list.map(function (o) {
        var itemsTxt = (o.items || []).map(function (i) { return i.qty + '× ' + i.name + (i.size ? ' (' + i.size + ')' : ''); }).join(', ');
        return '<tr>' +
          '<td><b>' + esc(o.id) + '</b></td>' +
          '<td class="fs-xs">' + fmtDateTime(o.timestamp) + '</td>' +
          '<td>' + esc(o.customer || 'Walk-in') + '</td>' +
          '<td class="fs-xs">' + esc(itemsTxt) + '</td>' +
          '<td>' + esc(o.paymentMethod || 'Cash') + '</td>' +
          '<td><span class="badge ' + (o.status === 'paid' ? 'badge-success' : 'badge-warning') + '">' + esc(o.status) + '</span></td>' +
          '<td><b>Rs. ' + money(o.total) + '</b></td>' +
          '<td style="white-space:nowrap;">' +
            (o.status !== 'paid' ? '<button class="btn btn-success btn-sm" onclick="SW.markPaid(\'' + esc(o.id) + '\')" title="Mark Paid"><i class="fas fa-check"></i></button> ' : '') +
            '<button class="btn btn-outline btn-sm" onclick="SW.viewOrder(\'' + esc(o.id) + '\')" title="Receipt"><i class="fas fa-print"></i></button> ' +
            '<button class="btn btn-danger btn-sm" onclick="SW.deleteOrder(\'' + esc(o.id) + '\')" title="Delete"><i class="fas fa-trash"></i></button>' +
          '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function viewOrder(id) {
    var o = state.orders.find(function (x) { return x.id === id; });
    if (o) showReceipt(o, false);
  }
  function markPaid(id) {
    var o = state.orders.find(function (x) { return x.id === id; });
    if (!o) return;
    o.status = 'paid';
    o.paid = o.total;
    o.updatedAt = new Date().toISOString();
    refreshShiftStats(o.shiftId);
    saveLocal(true);
    updateShiftUI();
    if (gsUrl()) enqueue('sweetsOrderUpsert', { order: o });
    renderOrders();
    toast('Order ' + o.id + ' marked Paid!', 'success');
  }
  function deleteOrder(id) {
    if (!confirm('Delete Sweets order ' + id + '?')) return;
    var idx = state.orders.findIndex(function (x) { return x.id === id; });
    if (idx < 0) return;
    var sid = state.orders[idx].shiftId;
    state.orders.splice(idx, 1);
    refreshShiftStats(sid);
    saveLocal(true);
    updateShiftUI();
    if (gsUrl()) enqueue('sweetsOrderDelete', { orderId: id });
    renderOrders();
    toast('Order ' + id + ' deleted', 'success');
  }

  // ── Expenses (Separate Sweets Expenses) ─────────────────────
  function addExpense() {
    var desc = ($('swExpDesc').value || '').trim();
    var amt = Number($('swExpAmount').value) || 0;
    var cat = $('swExpCat').value || 'Other';
    if (!desc || amt <= 0) { toast('Enter description and valid amount.', 'error'); return; }
    var sh = ensureShift();
    var now = new Date();
    var exp = {
      id: uid('SWE'),
      date: bDay(now.toISOString()),
      time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      desc: desc,
      amount: amt,
      category: cat,
      shiftId: sh.id,
      addedBy: 'Sweets Cashier'
    };
    state.expenses.unshift(exp);
    refreshShiftStats(sh.id);
    saveLocal(true);
    updateShiftUI();
    $('swExpDesc').value = '';
    $('swExpAmount').value = '';
    renderExpenses();
    toast('Sweets expense added: Rs. ' + money(amt), 'success');
  }
  function deleteExpense(id) {
    if (!confirm('Remove this sweets expense?')) return;
    var idx = state.expenses.findIndex(function (e) { return e.id === id; });
    if (idx < 0) return;
    var sid = state.expenses[idx].shiftId;
    state.expenses.splice(idx, 1);
    refreshShiftStats(sid);
    saveLocal(true);
    updateShiftUI();
    renderExpenses();
  }
  function renderExpenses() {
    var flt = ($('swExpFilter') && $('swExpFilter').value) || 'shift';
    var sid = state.currentShift ? state.currentShift.id : '';
    var td = bDay();
    var list = state.expenses.filter(function (e) {
      if (flt === 'shift') return e.shiftId === sid;
      if (flt === 'today') return e.date === td;
      return true;
    });
    if (!list.length) {
      $('swExpTableWrap').innerHTML = '<div class="empty-state"><i class="fas fa-wallet"></i><h4>No sweets expenses logged</h4></div>';
      return;
    }
    var sum = list.reduce(function (s, e) { return s + (Number(e.amount) || 0); }, 0);
    $('swExpTableWrap').innerHTML = '<table><thead><tr><th>Date</th><th>Time</th><th>Description</th><th>Category</th><th>Amount</th><th></th></tr></thead><tbody>' +
      list.map(function (e) {
        return '<tr><td>' + esc(e.date) + '</td><td class="fs-xs">' + esc(e.time) + '</td><td><b>' + esc(e.desc) + '</b></td><td><span class="badge badge-info">' + esc(e.category) + '</span></td><td class="text-danger"><b>Rs. ' + money(e.amount) + '</b></td>' +
          '<td><button class="btn btn-danger btn-sm" onclick="SW.deleteExpense(\'' + esc(e.id) + '\')"><i class="fas fa-trash"></i></button></td></tr>';
      }).join('') +
      '<tr><td colspan="4" style="text-align:right;"><b>Total:</b></td><td class="text-danger"><b>Rs. ' + money(sum) + '</b></td><td></td></tr></tbody></table>';
  }

  // ── Menu Manager ────────────────────────────────────────────
  function renderMenuTable() {
    var dl = $('swCatDatalist');
    if (dl) {
      var cats = [];
      state.menu.forEach(function (m) { if (m.category && cats.indexOf(m.category) < 0) cats.push(m.category); });
      dl.innerHTML = cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');
    }
    $('swMenuTableWrap').innerHTML = '<table><thead><tr><th>Category</th><th>Item Name</th><th>Size</th><th>Price</th><th>Available</th><th>Actions</th></tr></thead><tbody>' +
      state.menu.map(function (m) {
        return '<tr><td><span class="badge sw-badge">' + esc(m.category) + '</span></td><td><b>' + esc(m.name) + '</b></td><td>' + esc(m.size || '—') + '</td><td><b>Rs. ' + money(m.price) + '</b></td>' +
          '<td><span class="badge ' + (m.available !== false ? 'badge-success' : 'badge-danger') + '">' + (m.available !== false ? 'Yes' : 'No') + '</span></td>' +
          '<td style="white-space:nowrap;"><button class="btn btn-warning btn-sm" onclick="SW.openMenuModal(\'' + esc(m.id) + '\')"><i class="fas fa-edit"></i></button> ' +
          '<button class="btn btn-danger btn-sm" onclick="SW.deleteMenuItem(\'' + esc(m.id) + '\')"><i class="fas fa-trash"></i></button></td></tr>';
      }).join('') + '</tbody></table>';
  }
  function openMenuModal(id) {
    renderMenuTable();
    var m = id ? state.menu.find(function (x) { return x.id === id; }) : null;
    $('swMenuModalTitle').innerHTML = '<i class="fas fa-ice-cream"></i> ' + (m ? 'Edit' : 'Add') + ' Sweets Item';
    $('swMenuItemId').value = m ? m.id : '';
    $('swMenuCat').value = m ? m.category : 'Cream Chaat';
    $('swMenuName').value = m ? m.name : '';
    $('swMenuSize').value = m ? (m.size || '') : '';
    $('swMenuPrice').value = m ? m.price : '';
    $('swMenuAvail').checked = m ? m.available !== false : true;
    openModal('swMenuModal');
  }
  function saveMenuItem() {
    var id = $('swMenuItemId').value;
    var cat = ($('swMenuCat').value || '').trim() || 'Cream Chaat';
    var name = ($('swMenuName').value || '').trim();
    var size = ($('swMenuSize').value || '').trim();
    var price = Number($('swMenuPrice').value) || 0;
    var avail = $('swMenuAvail').checked;
    if (!name || price <= 0) { toast('Enter item name and valid price.', 'error'); return; }
    if (id) {
      var idx = state.menu.findIndex(function (x) { return x.id === id; });
      if (idx >= 0) state.menu[idx] = { id: id, category: cat, name: name, size: size, price: price, available: avail };
    } else {
      state.menu.push({ id: uid('SWM'), category: cat, name: name, size: size, price: price, available: avail });
    }
    saveLocal(true);
    closeModal('swMenuModal');
    renderMenuTable();
    renderCategories();
    renderMenuGrid();
    toast('Sweets menu updated!', 'success');
  }
  function deleteMenuItem(id) {
    if (!confirm('Delete this item from Sweets Menu?')) return;
    state.menu = state.menu.filter(function (m) { return m.id !== id; });
    saveLocal(true);
    renderMenuTable();
    renderCategories();
    renderMenuGrid();
  }
  function resetStarterMenu() {
    if (!confirm('Restore default Cream Chaat & Sweets menu?')) return;
    state.menu = JSON.parse(JSON.stringify(STARTER_MENU));
    saveLocal(true);
    renderMenuTable();
    renderCategories();
    renderMenuGrid();
    toast('Starter Sweets menu restored!', 'success');
  }

  // ── Shift & Profit Report ───────────────────────────────────
  function filterByRange(range) {
    var td = bDay();
    var now = new Date(td + 'T12:00:00');
    function shiftDays(n) {
      var d = new Date(now.getTime()); d.setDate(d.getDate() + n);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    var start = td, end = td;
    if (range === 'yesterday') { start = shiftDays(-1); end = start; }
    else if (range === '7d') start = shiftDays(-6);
    else if (range === 'month') start = td.slice(0, 8) + '01';
    else if (range === 'all') { start = '0000-01-01'; end = '9999-12-31'; }
    return {
      start: start, end: end,
      orders: state.orders.filter(function (o) { var d = bDay(o.timestamp); return d >= start && d <= end && o.status !== 'cancelled'; }),
      expenses: state.expenses.filter(function (e) { return e.date >= start && e.date <= end; })
    };
  }
  function renderReport() {
    var range = ($('swReportRange') && $('swReportRange').value) || 'today';
    var data = filterByRange(range);
    var sales = data.orders.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0);
    var paid = data.orders.reduce(function (s, o) { return s + (Number(o.paid) || 0); }, 0);
    var pend = data.orders.reduce(function (s, o) { return s + Math.max(0, (Number(o.total) || 0) - (Number(o.paid) || 0)); }, 0);
    var exp = data.expenses.reduce(function (s, e) { return s + (Number(e.amount) || 0); }, 0);
    var net = sales - exp;
    var cash = 0, card = 0, online = 0;
    var itemMap = {};
    data.orders.forEach(function (o) {
      var amt = Number(o.paid) > 0 ? Number(o.paid) : Number(o.total) || 0;
      var pm = String(o.paymentMethod || 'Cash').toLowerCase();
      if (pm === 'card') card += amt;
      else if (pm === 'online') online += amt;
      else cash += amt;
      (o.items || []).forEach(function (it) {
        var k = it.name + (it.size ? ' (' + it.size + ')' : '');
        if (!itemMap[k]) itemMap[k] = { name: k, qty: 0, rev: 0 };
        itemMap[k].qty += Number(it.qty) || 1;
        itemMap[k].rev += (Number(it.price) || 0) * (Number(it.qty) || 1);
      });
    });
    $('swReportKpis').innerHTML =
      '<div class="stat-card"><div class="label">Sweets Sales</div><div class="value">Rs. ' + money(sales) + '</div><div class="fs-xs text-muted">' + data.orders.length + ' orders</div></div>' +
      '<div class="stat-card red"><div class="label">Sweets Expenses</div><div class="value">Rs. ' + money(exp) + '</div><div class="fs-xs text-muted">' + data.expenses.length + ' entries</div></div>' +
      '<div class="stat-card ' + (net >= 0 ? 'green' : 'red') + '"><div class="label">Net Profit</div><div class="value">Rs. ' + money(net) + '</div><div class="fs-xs text-muted">Sales − Expenses</div></div>' +
      '<div class="stat-card blue"><div class="label">Collected / Pending</div><div class="value">Rs. ' + money(paid) + '</div><div class="fs-xs text-muted">Pending: Rs. ' + money(pend) + '</div></div>';

    var maxP = Math.max(1, cash, card, online);
    $('swReportPayments').innerHTML =
      barHtml('Cash', 'Rs. ' + money(cash), (cash / maxP) * 100) +
      barHtml('Card', 'Rs. ' + money(card), (card / maxP) * 100) +
      barHtml('Online', 'Rs. ' + money(online), (online / maxP) * 100);

    var top = Object.keys(itemMap).map(function (k) { return itemMap[k]; }).sort(function (a, b) { return b.rev - a.rev; }).slice(0, 10);
    if (!top.length) {
      $('swReportTopItems').innerHTML = '<div class="text-muted fs-sm">No sweets sales in this range.</div>';
    } else {
      var mx = Math.max(1, top[0].rev);
      $('swReportTopItems').innerHTML = top.map(function (t) {
        return barHtml(t.qty + '× ' + t.name, 'Rs. ' + money(t.rev), (t.rev / mx) * 100);
      }).join('');
    }
  }
  function barHtml(lbl, val, pct) {
    return '<div class="sw-bar-row"><div class="sw-bar-top"><span>' + esc(lbl) + '</span><span>' + esc(val) + '</span></div>' +
      '<div class="sw-bar-track"><div class="sw-bar-fill" style="width:' + Math.max(2, Math.min(100, pct)) + '%"></div></div></div>';
  }
  function printReport() {
    var range = ($('swReportRange') && $('swReportRange').value) || 'today';
    var data = filterByRange(range);
    var sales = data.orders.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0);
    var exp = data.expenses.reduce(function (s, e) { return s + (Number(e.amount) || 0); }, 0);
    var txt = [
      '        SM SWEETS',
      '   CREAM CHAAT & SWEETS',
      '     SHIFT / PROFIT REPORT',
      '================================',
      'Range:    ' + data.start + ' → ' + data.end,
      'Orders:   ' + data.orders.length,
      'Sales:    Rs. ' + money(sales),
      'Expenses: Rs. ' + money(exp),
      '--------------------------------',
      'NET:      Rs. ' + money(sales - exp),
      '================================'
    ].join('\n');
    state.lastReceiptText = txt;
    $('swReceiptPre').textContent = txt;
    openModal('swReceiptModal');
    setTimeout(printCurrentReceipt, 150);
  }

  function renderAll() {
    renderCategories();
    renderMenuGrid();
    renderCart();
    renderOrders();
    renderExpenses();
    renderMenuTable();
    renderReport();
    updateShiftUI();
    updateSyncBadge();
  }

  function bootApp() {
    loadLocal();
    renderAll();
    if (!state.timer) {
      state.timer = setInterval(runBgSync, 5000);
    }
    setTimeout(function () {
      if (getQueue().length > 0) flushQueue();
      else if (state.dirty) runBgSync();
      else if (gsUrl()) pullFromSheets();
    }, 900);
    window.addEventListener('online', function () { flushQueue(); });
  }

  window.SW = {
    doLogin: doLogin, logout: logout, navigate: navigate,
    toggleSidebar: toggleSidebar, toggleMobileMenu: toggleMobileMenu, closeMobileMenu: closeMobileMenu,
    closeModal: closeModal,
    selectCategory: selectCategory, renderMenuGrid: renderMenuGrid,
    addToCart: addToCart, changeCartQty: changeCartQty, clearCart: clearCart,
    setOrderType: setOrderType, setPayment: setPayment, onPayStatusChange: onPayStatusChange,
    renderCart: renderCart, completeOrder: completeOrder, printCurrentReceipt: printCurrentReceipt,
    renderOrders: renderOrders, viewOrder: viewOrder, markPaid: markPaid, deleteOrder: deleteOrder,
    addExpense: addExpense, deleteExpense: deleteExpense, renderExpenses: renderExpenses,
    openMenuModal: openMenuModal, saveMenuItem: saveMenuItem, deleteMenuItem: deleteMenuItem, resetStarterMenu: resetStarterMenu,
    renderReport: renderReport, printReport: printReport,
    syncNow: syncNow, pullFromSheets: pullFromSheets
  };

  window.SM_SWEETS = {
    reloadFromStorage: function () {
      try {
        var savedCart = Array.isArray(state.cart) ? state.cart.slice() : [];
        loadLocal();
        if (savedCart.length) state.cart = savedCart;
        renderAll();
      } catch (e) {}
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    $('swLoginPassword').addEventListener('keypress', function (e) { if (e.key === 'Enter') doLogin(); });
    if (isLoggedIn()) {
      $('swLoginScreen').style.display = 'none';
      $('swAppRoot').style.display = 'flex';
      bootApp();
    }
  });
})(window);
