/* ============================================================
   SM FOOD'S POS — pos-extras.js
   1) Live clock in the top bar (all dashboards)
   2) Discount settings (Admin → Settings):
        • Automatic discount for EVERY customer (percent)
        • Default VIP-card discount (percent)
   3) VIP Cards page (Admin): generate / save / print / block / delete cards
   4) Checkout (Admin + Cashier): type a VIP card number →
        customer name + phone (+address) are filled and the discount is applied
   Everything is stored on this PC (localStorage → also in the permanent data folder).
   ============================================================ */
(function (window) {
  'use strict';
  if (window.__smExtrasLoaded) return;
  window.__smExtrasLoaded = true;

  var ROLE = String(window.SM_ROLE || 'admin').toLowerCase();
  var LS_SETTINGS = 'sm_discount_settings_v1';
  var LS_CARDS = 'sm_vip_cards_v1';
  var DEFAULT_SETTINGS = { autoEnabled: false, autoPercent: 0, vipPercent: 10, stack: false };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return typeof window.money === 'function' ? window.money(n) : Number(n || 0).toLocaleString('en-US'); }
  function toast(m, t, ms) { try { if (typeof window.toast === 'function') window.toast(m, t || 'info', ms || 3500); } catch (e) {} }
  function readJSON(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function actor() { try { return window.SM_SECURE.getSession().actor || ROLE; } catch (e) { return ROLE; } }

  // ── settings & cards storage ───────────────────────────────
  function getSettings() {
    var s = Object.assign({}, DEFAULT_SETTINGS, readJSON(LS_SETTINGS, {}));
    s.autoPercent = clampPct(s.autoPercent); s.vipPercent = clampPct(s.vipPercent);
    s.autoEnabled = !!s.autoEnabled; s.stack = !!s.stack;
    return s;
  }
  function clampPct(v) { v = Number(v); if (!isFinite(v) || v < 0) return 0; return Math.min(100, Math.round(v * 100) / 100); }
  function getCards() { var c = readJSON(LS_CARDS, []); return Array.isArray(c) ? c : []; }
  function saveCards(list) { return writeJSON(LS_CARDS, list); }

  // "vip-123 456" → "VIP123456"  (lets the cashier type with or without the prefix)
  function normNumber(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function findCard(input) {
    var n = normNumber(input); if (!n) return null;
    var cards = getCards();
    for (var i = 0; i < cards.length; i++) {
      var cn = normNumber(cards[i].number);
      if (cn === n || cn === 'VIP' + n) return cards[i];
    }
    return null;
  }
  function randomDigits(len) {
    var out = '';
    try { var u = new Uint32Array(len); (window.crypto || window.msCrypto).getRandomValues(u); for (var i = 0; i < len; i++) out += String(u[i] % 10); }
    catch (e) { for (var j = 0; j < len; j++) out += String(Math.floor(Math.random() * 10)); }
    return out;
  }
  function generateNumber() {
    for (var tries = 0; tries < 50; tries++) {
      var n = 'VIP-' + randomDigits(6);
      if (!findCard(n)) return n;
    }
    return 'VIP-' + randomDigits(8);
  }
  function cardPercent(card) {
    var s = getSettings();
    var own = card && card.discount !== null && card.discount !== undefined && card.discount !== '' ? Number(card.discount) : NaN;
    return isFinite(own) ? clampPct(own) : s.vipPercent;
  }
  // Which % applies right now (automatic discount + optional VIP card)
  function effectivePercent(card) {
    var s = getSettings();
    var auto = s.autoEnabled ? s.autoPercent : 0;
    var vip = card ? cardPercent(card) : 0;
    var pct = s.stack ? auto + vip : Math.max(auto, vip);
    return Math.min(100, pct);
  }
  function cartSubtotal() {
    try { return (window.APP.cart || []).reduce(function (s, c) { return s + (Number(c.price) || 0) * (Number(c.qty) || 0); }, 0); } catch (e) { return 0; }
  }

  // ══════════════════════════════════════════════════════════
  //  STYLE
  // ══════════════════════════════════════════════════════════
  function injectStyle() {
    if ($('smExtrasStyle')) return;
    var st = document.createElement('style'); st.id = 'smExtrasStyle';
    st.textContent = '' +
      '.sm-clock{display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1;margin:0 12px;padding:4px 14px;border-radius:10px;background:var(--accent-soft,#fef5ed);border:1px solid var(--accent,#e67e22);color:var(--brand-dark,#2b1b14);white-space:nowrap}' +
      '.sm-clock b{font-size:1.05rem;letter-spacing:.5px;font-variant-numeric:tabular-nums}' +
      '.sm-clock small{font-size:.66rem;opacity:.75}' +
      '@media(max-width:700px){.sm-clock{margin:0 6px;padding:3px 8px}.sm-clock small{display:none}.sm-clock b{font-size:.9rem}}' +
      '.vip-box{background:linear-gradient(135deg,#2b1b14,#5a2e1e);color:#fff;border-radius:12px;padding:8px 10px;margin-bottom:8px}' +
      '.vip-row{display:flex;gap:6px;align-items:center}' +
      '.vip-row label{font-weight:800;font-size:.72rem;letter-spacing:.5px;white-space:nowrap;color:#f6c78f;margin:0}' +
      '.vip-row input{flex:1;min-width:0;padding:7px 10px;border-radius:8px;border:0;font-weight:700;letter-spacing:.5px;text-transform:uppercase}' +
      '.vip-status{font-size:.78rem;margin-top:5px;min-height:1em}' +
      '.vip-status.ok{color:#8df0b0}.vip-status.bad{color:#ffb3a8}.vip-status.info{color:#f6c78f}' +
      '.vipcard{width:340px;max-width:100%;aspect-ratio:1.586;border-radius:16px;padding:16px 18px;color:#fff;background:linear-gradient(135deg,#2b1b14 0%,#5a2e1e 55%,#e67e22 140%);box-shadow:0 10px 28px rgba(0,0,0,.28);display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden}' +
      '.vipcard:after{content:"";position:absolute;right:-40px;top:-40px;width:140px;height:140px;border-radius:50%;background:rgba(255,255,255,.08)}' +
      '.vipcard .t{display:flex;justify-content:space-between;align-items:center;font-weight:800;letter-spacing:1px}' +
      '.vipcard .t span{background:#f6c78f;color:#2b1b14;border-radius:50px;padding:2px 10px;font-size:.72rem}' +
      '.vipcard .n{font-size:1.5rem;font-weight:900;letter-spacing:3px;font-variant-numeric:tabular-nums}' +
      '.vipcard .b{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;font-size:.82rem}' +
      '.vipcard .b div:last-child{text-align:right;font-weight:800;color:#f6c78f}' +
      '.vip-actions{display:flex;gap:6px;flex-wrap:wrap}' +
      '.vip-gen{display:grid;grid-template-columns:1.2fr 1fr;gap:18px;align-items:start}' +
      '@media(max-width:900px){.vip-gen{grid-template-columns:1fr}}';
    document.head.appendChild(st);
  }

  // ══════════════════════════════════════════════════════════
  //  1) CLOCK
  // ══════════════════════════════════════════════════════════
  var clockTimer = null;
  function initClock() {
    var bar = document.querySelector('.topbar');
    if (!bar || $('smClock')) return;
    var c = document.createElement('div'); c.id = 'smClock'; c.className = 'sm-clock';
    c.innerHTML = '<b id="smClockTime">--:--:--</b><small id="smClockDate"></small>';
    var spacer = null;
    for (var i = 0; i < bar.children.length; i++) {
      var st = bar.children[i].getAttribute && bar.children[i].getAttribute('style');
      if (st && st.indexOf('margin-left:auto') >= 0) { spacer = bar.children[i]; break; }
    }
    if (spacer) bar.insertBefore(c, spacer); else bar.appendChild(c);
    function tick() {
      var d = new Date();
      var t = $('smClockTime'), dt = $('smClockDate');
      if (t) t.textContent = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (dt) dt.textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
    }
    tick();
    if (!clockTimer) clockTimer = setInterval(tick, 1000);
  }

  // ══════════════════════════════════════════════════════════
  //  2) DISCOUNT SETTINGS CARD (Admin → Settings)
  // ══════════════════════════════════════════════════════════
  function injectSettingsCard() {
    var page = $('pageSettings');
    if (ROLE !== 'admin' || !page || $('smDiscountCard')) return;
    var s = getSettings();
    var card = document.createElement('div'); card.className = 'card'; card.id = 'smDiscountCard'; card.style.marginTop = '16px';
    card.innerHTML =
      '<h3><i class="fas fa-percent" style="color:var(--accent,#e67e22);"></i> Discount Settings</h3>' +
      '<p class="text-muted fs-sm">Yahan jo discount set karenge wo checkout par khud lag jayega (cashier chahe to checkout mein badal bhi sakta hai).</p>' +
      '<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:14px;margin:10px 0;">' +
        '<label style="display:flex;gap:8px;align-items:center;font-weight:700;"><input type="checkbox" id="smAutoOn"> Har customer par automatic discount lagao</label>' +
        '<div style="margin-top:10px;max-width:240px;"><label>Discount % (sab customers)</label><input type="number" id="smAutoPct" min="0" max="100" step="0.5"></div>' +
      '</div>' +
      '<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:14px;margin:10px 0;">' +
        '<b><i class="fas fa-crown" style="color:#c56613;"></i> VIP Card discount</b>' +
        '<div style="margin-top:10px;max-width:240px;"><label>Default VIP Discount %</label><input type="number" id="smVipPct" min="0" max="100" step="0.5"></div>' +
        '<label style="display:flex;gap:8px;align-items:center;margin-top:10px;"><input type="checkbox" id="smStack"> VIP discount automatic discount ke <b>upar</b> bhi add karo</label>' +
        '<div class="fs-xs text-muted" style="margin-top:4px;">Band ho to in dono mein se jo zyada hai wahi lagega (jama nahi hoga).</div>' +
      '</div>' +
      '<button type="button" class="btn btn-primary" id="smDiscSave"><i class="fas fa-save"></i> Save Discount Settings</button>';
    page.appendChild(card);
    $('smAutoOn').checked = s.autoEnabled; $('smAutoPct').value = s.autoPercent;
    $('smVipPct').value = s.vipPercent; $('smStack').checked = s.stack;
    $('smDiscSave').onclick = function () {
      var next = { autoEnabled: $('smAutoOn').checked, autoPercent: clampPct($('smAutoPct').value), vipPercent: clampPct($('smVipPct').value), stack: $('smStack').checked };
      if (next.autoEnabled && next.autoPercent <= 0) { toast('Automatic discount ka % likhein (0 se zyada).', 'error'); return; }
      writeJSON(LS_SETTINGS, next);
      toast('Discount settings save ho gayi', 'success');
      renderVipPage();
    };
  }

  // ── Admin login OTP switch (Admin → Settings) ──────────────
  function injectOtpCard() {
    var page = $('pageSettings');
    if (ROLE !== 'admin' || !page || $('smOtpCard')) return;
    function cfg() {
      var st = {}; try { st = JSON.parse(localStorage.getItem('sm_settings') || '{}') || {}; } catch (e) {}
      var A = (window.APP && window.APP.settings) || {};
      return { number: String(st.waNumber || A.waNumber || '').trim(), key: String(st.waApiKey || A.waApiKey || '').trim() };
    }
    var on = true; try { var v = JSON.parse(localStorage.getItem('sm_admin_otp_v1') || 'null'); if (v && v.enabled === false) on = false; } catch (e) {}
    var c = document.createElement('div'); c.className = 'card'; c.id = 'smOtpCard'; c.style.marginTop = '16px';
    c.innerHTML = '<h3><i class="fas fa-shield-halved" style="color:var(--accent,#e67e22);"></i> Admin Login OTP (WhatsApp)</h3>' +
      '<p class="text-muted fs-sm">Admin password ke baad ek 6-digit OTP usi WhatsApp number par jata hai jis par order delete / approval ke alerts jate hain (Settings → WhatsApp wala number).</p>' +
      '<label style="display:flex;gap:8px;align-items:center;font-weight:700;margin:10px 0;"><input type="checkbox" id="smOtpOn"> Admin login par OTP zaroori karo</label>' +
      '<div class="fs-sm" id="smOtpStatus" style="margin-bottom:10px;"></div>' +
      '<div class="flex gap-8 flex-wrap"><button type="button" class="btn btn-primary" id="smOtpSave"><i class="fas fa-save"></i> Save</button>' +
      '<button type="button" class="btn btn-outline" id="smOtpTest"><i class="fas fa-paper-plane"></i> Test message bhejein</button></div>';
    page.appendChild(c);
    $('smOtpOn').checked = on;
    function status() {
      var k = cfg(), ok = !!(k.number && k.key);
      $('smOtpStatus').innerHTML = ok ? '✓ WhatsApp number set hai: <b>' + esc(k.number.replace(/.(?=.{3})/g, '•')) + '</b>' : '<b style="color:#c0392b">✗ WhatsApp number / API key set nahi — OTP kaam nahi karega (login bina OTP ke hoga).</b>';
    }
    status();
    $('smOtpSave').onclick = function () {
      try { localStorage.setItem('sm_admin_otp_v1', JSON.stringify({ enabled: $('smOtpOn').checked })); } catch (e) {}
      toast($('smOtpOn').checked ? 'Admin OTP ON' : 'Admin OTP OFF — login sirf password se hoga', $('smOtpOn').checked ? 'success' : 'warning');
    };
    $('smOtpTest').onclick = function () {
      if (typeof window.sendWhatsAppMessage !== 'function') { toast('WhatsApp module nahi mila', 'error'); return; }
      var k = cfg(); if (!k.number) { toast('Pehle WhatsApp number set karein', 'error'); return; }
      toast('Test message bheja ja raha hai…', 'info');
      window.sendWhatsAppMessage("🔐 SM Food's POS — OTP test message. Agar ye mil gaya to Admin OTP kaam karega.", k.number).then(function (r) { toast(r && r.ok ? 'Test message bhej diya — WhatsApp check karein' : 'Test fail: ' + ((r && (r.error || r.reason)) || 'unknown'), r && r.ok ? 'success' : 'error', 6000); });
    };
    try { new MutationObserver(function () { if (page.classList.contains('active')) status(); }).observe(page, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
  }

  // ══════════════════════════════════════════════════════════
  //  3) VIP CARDS PAGE (Admin)
  // ══════════════════════════════════════════════════════════
  var editingNumber = null;
  var lastGenerated = null;

  function injectVipPage() {
    if (ROLE !== 'admin' || $('pageVipCards')) return;
    var content = document.querySelector('.content'); if (!content) return;
    var page = document.createElement('div'); page.id = 'pageVipCards'; page.className = 'page';
    page.innerHTML =
      '<div class="page-header"><h1><i class="fas fa-crown"></i> VIP Cards</h1></div>' +
      '<div class="card"><h3 id="vipFormTitle"><i class="fas fa-id-card"></i> Naya VIP Card banayein</h3>' +
        '<div class="vip-gen"><div>' +
          '<div class="grid grid-2">' +
            '<div><label>Customer Name *</label><input id="vipName" placeholder="e.g. Ali Khan"></div>' +
            '<div><label>Phone</label><input id="vipPhone" placeholder="03XX XXXXXXX"></div>' +
          '</div>' +
          '<div class="grid grid-2 mt-12">' +
            '<div><label>Address (optional)</label><input id="vipAddress" placeholder="Delivery address"></div>' +
            '<div><label>Is card ka discount % <span class="text-muted fs-xs">(khali = default <b id="vipDefaultPct">10</b>%)</span></label><input id="vipDisc" type="number" min="0" max="100" step="0.5" placeholder="default"></div>' +
          '</div>' +
          '<div class="mt-12"><label>Note (optional)</label><input id="vipNote" placeholder="e.g. Family card"></div>' +
          '<label style="display:flex;gap:8px;align-items:center;margin-top:10px;" id="vipSaveCustWrap"><input type="checkbox" id="vipSaveCust" checked> Customer ko "Customers" list mein bhi save karo (phone ho to)</label>' +
          '<div class="vip-actions mt-12"><button type="button" class="btn btn-primary" id="vipGenBtn"><i class="fas fa-wand-magic-sparkles"></i> Generate Card</button>' +
            '<button type="button" class="btn btn-outline" id="vipCancelEdit" style="display:none;">Cancel edit</button></div>' +
        '</div>' +
        '<div id="vipPreview" style="display:flex;flex-direction:column;gap:10px;align-items:flex-start;"><div class="text-muted fs-sm">Card banne ke baad yahan nazar aayega.</div></div></div>' +
      '</div>' +
      '<div class="card mt-12"><div class="flex-between mb-12"><h3 style="margin:0;"><i class="fas fa-list"></i> Saved Cards <span class="badge badge-success" id="vipCount">0</span></h3>' +
        '<input id="vipSearch" placeholder="Search name / phone / card no." style="max-width:280px;"></div>' +
        '<div class="table-wrap"><table class="table-compact"><thead><tr><th>Card No.</th><th>Holder</th><th>Phone</th><th>Discount</th><th>Status</th><th>Used</th><th>Saved</th><th></th></tr></thead><tbody id="vipBody"></tbody></table></div></div>';
    content.appendChild(page);

    // sidebar entry (after Customers)
    var nav = document.querySelector('.sidebar-nav');
    if (nav && !nav.querySelector('[data-page="pageVipCards"]')) {
      var b = document.createElement('button'); b.className = 'nav-item'; b.dataset.page = 'pageVipCards'; b.dataset.tooltip = 'VIP Cards';
      b.innerHTML = '<i class="fas fa-crown"></i><span class="nav-label">VIP Cards</span>';
      var after = nav.querySelector('[data-page="pageCustomers"]');
      if (after && after.nextSibling) nav.insertBefore(b, after.nextSibling); else nav.appendChild(b);
    }
    $('vipGenBtn').onclick = submitCard;
    $('vipCancelEdit').onclick = cancelEdit;
    $('vipSearch').oninput = renderVipTable;
    try {
      new MutationObserver(function () { if (page.classList.contains('active')) renderVipPage(); })
        .observe(page, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
  }

  function usageFor(number) {
    var n = normNumber(number), count = 0, saved = 0;
    try {
      (window.APP.orders || []).forEach(function (o) {
        if (o && o.vipCard && normNumber(o.vipCard) === n) { count++; saved += Number(o.discount) || 0; }
      });
    } catch (e) {}
    return { count: count, saved: saved };
  }

  function renderVipPage() {
    if (!$('vipBody')) return;
    var d = $('vipDefaultPct'); if (d) d.textContent = getSettings().vipPercent;
    renderVipTable();
  }

  function renderVipTable() {
    var body = $('vipBody'); if (!body) return;
    var q = String(($('vipSearch') || {}).value || '').toLowerCase().trim();
    var cards = getCards().slice().sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    $('vipCount').textContent = cards.length;
    var list = cards.filter(function (c) {
      return !q || (String(c.number) + ' ' + String(c.name) + ' ' + String(c.phone)).toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) { body.innerHTML = '<tr><td colspan="8" class="text-muted" style="text-align:center;padding:18px;">' + (cards.length ? 'Koi card nahi mila.' : 'Abhi koi VIP card nahi banaya.') + '</td></tr>'; return; }
    body.innerHTML = list.map(function (c) {
      var u = usageFor(c.number), blocked = c.status === 'blocked';
      var n = esc(c.number);
      return '<tr><td><b>' + n + '</b></td><td>' + esc(c.name) + '</td><td>' + esc(c.phone || '-') + '</td>' +
        '<td>' + cardPercent(c) + '%' + ((c.discount === null || c.discount === undefined || c.discount === '') ? ' <span class="text-muted fs-xs">(default)</span>' : '') + '</td>' +
        '<td><span class="badge ' + (blocked ? 'badge-danger' : 'badge-success') + '">' + (blocked ? 'Blocked' : 'Active') + '</span></td>' +
        '<td>' + u.count + '</td><td>Rs. ' + money(u.saved) + '</td>' +
        '<td class="vip-actions" style="white-space:nowrap;">' +
          '<button class="btn btn-sm btn-outline" data-vip="print" data-n="' + n + '" title="Print"><i class="fas fa-print"></i></button>' +
          '<button class="btn btn-sm btn-outline" data-vip="save" data-n="' + n + '" title="Save front+back image"><i class="fas fa-download"></i></button>' +
          '<button class="btn btn-sm btn-outline" data-vip="edit" data-n="' + n + '" title="Edit"><i class="fas fa-pen"></i></button>' +
          '<button class="btn btn-sm ' + (blocked ? 'btn-success' : 'btn-warning') + '" data-vip="toggle" data-n="' + n + '" title="' + (blocked ? 'Unblock' : 'Block') + '"><i class="fas fa-' + (blocked ? 'unlock' : 'ban') + '"></i></button>' +
          '<button class="btn btn-sm btn-danger" data-vip="delete" data-n="' + n + '" title="Delete"><i class="fas fa-trash"></i></button>' +
        '</td></tr>';
    }).join('');
    body.onclick = function (ev) {
      var t = ev.target; while (t && t !== body && !(t.getAttribute && t.getAttribute('data-vip'))) t = t.parentNode;
      if (!t || t === body) return;
      var act = t.getAttribute('data-vip'), num = t.getAttribute('data-n');
      if (act === 'print') printCard(num);
      else if (act === 'save') saveCard(num, 'both');
      else if (act === 'edit') startEdit(num);
      else if (act === 'toggle') toggleCard(num);
      else if (act === 'delete') deleteCard(num);
    };
  }

  // ── VIP card artwork (front + back) drawn on a canvas, 1011×638 px = credit-card size at 300 dpi ──
  var CW = 1011, CH = 638;
  function rrect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  function fitText(g, text, maxW, size, weight) {
    var fs = size;
    while (fs > 14) { g.font = weight + ' ' + fs + 'px "Segoe UI", Arial, sans-serif'; if (g.measureText(text).width <= maxW) break; fs -= 2; }
    return fs;
  }
  function wrapLines(g, text, maxW) {
    var words = String(text).split(' '), lines = [], line = '';
    words.forEach(function (w) { var t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; });
    if (line) lines.push(line);
    return lines;
  }
  function restName() { return String((window.APP && window.APP.settings && window.APP.settings.name) || "SM FOOD'S"); }
  function drawCard(card, side) {
    var cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
    var g = cv.getContext('2d');
    g.save(); rrect(g, 0, 0, CW, CH, 44); g.clip();
    var grd = g.createLinearGradient(0, 0, CW, CH);
    grd.addColorStop(0, '#2b1b14'); grd.addColorStop(0.6, '#5a2e1e'); grd.addColorStop(1, '#e67e22');
    g.fillStyle = grd; g.fillRect(0, 0, CW, CH);
    g.fillStyle = 'rgba(255,255,255,0.07)'; g.beginPath(); g.arc(CW - 90, 40, 230, 0, 7); g.fill();
    g.beginPath(); g.arc(120, CH + 40, 200, 0, 7); g.fill();
    g.textBaseline = 'alphabetic';
    var pct = cardPercent(card);
    if (side === 'front') {
      g.fillStyle = '#fff'; g.font = '800 46px "Segoe UI", Arial, sans-serif'; g.fillText(restName(), 56, 100);
      var pill = 'VIP MEMBER'; g.font = '800 28px "Segoe UI", Arial, sans-serif';
      var pw = g.measureText(pill).width + 44; rrect(g, CW - 56 - pw, 56, pw, 56, 28); g.fillStyle = '#f6c78f'; g.fill();
      g.fillStyle = '#2b1b14'; g.fillText(pill, CW - 56 - pw + 22, 94);
      g.fillStyle = '#fff'; var ns = fitText(g, card.number, CW - 112, 112, '900'); g.font = '900 ' + ns + 'px "Segoe UI", Arial, sans-serif';
      try { g.letterSpacing = '6px'; } catch (e) {}
      g.fillText(card.number, 56, 330);
      try { g.letterSpacing = '0px'; } catch (e) {}
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = '600 26px "Segoe UI", Arial, sans-serif'; g.fillText('CARD HOLDER', 56, 470);
      g.fillStyle = '#fff'; var hs = fitText(g, String(card.name).toUpperCase(), 560, 52, '800'); g.font = '800 ' + hs + 'px "Segoe UI", Arial, sans-serif';
      g.fillText(String(card.name).toUpperCase(), 56, 530);
      if (card.phone) { g.font = '600 30px "Segoe UI", Arial, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillText(card.phone, 56, 584); }
      g.textAlign = 'right'; g.fillStyle = '#f6c78f'; g.font = '900 96px "Segoe UI", Arial, sans-serif'; g.fillText(pct + '%', CW - 56, 540);
      g.font = '800 34px "Segoe UI", Arial, sans-serif'; g.fillText('DISCOUNT', CW - 56, 588); g.textAlign = 'left';
    } else {
      g.fillStyle = '#111'; g.fillRect(0, 60, CW, 110);
      g.fillStyle = '#f6c78f'; g.font = '800 30px "Segoe UI", Arial, sans-serif'; g.fillText(restName() + ' — VIP CARD', 56, 235);
      g.fillStyle = '#fff'; g.font = '500 27px "Segoe UI", Arial, sans-serif';
      var terms = ['Is card par har bill par ' + pct + '% discount milta hai.',
        'Payment se pehle cashier ko card number batayein.',
        'Card sirf card-holder ke liye hai (non-transferable).',
        'Card gum hone par foran restaurant ko batayein.'];
      var y = 285; terms.forEach(function (t) { wrapLines(g, '•  ' + t, CW - 112).forEach(function (l) { g.fillText(l, 56, y); y += 38; }); y += 6; });
      rrect(g, 56, 470, 520, 70, 10); g.fillStyle = '#fff'; g.fill();
      g.fillStyle = '#777'; g.font = '600 22px "Segoe UI", Arial, sans-serif'; g.fillText('Signature', 70, 498);
      g.fillStyle = '#2b1b14'; g.font = '800 34px "Segoe UI", Arial, sans-serif'; g.textAlign = 'right'; g.fillText(card.number, CW - 56, 520); g.textAlign = 'left';
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = '500 24px "Segoe UI", Arial, sans-serif';
      var st = window.APP && window.APP.settings || {};
      var foot = [st.address, st.phone].filter(Boolean).join('  ·  ');
      if (foot) g.fillText(foot, 56, 592);
    }
    g.restore();
    return cv;
  }
  function slug(n) { return String(n).replace(/[^A-Za-z0-9\-]/g, ''); }
  function saveCanvas(cv, filename) {
    cv.toBlob(function (blob) {
      if (!blob) { toast('Image nahi ban saki', 'error'); return; }
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 2000);
    }, 'image/png');
  }
  function bothCanvas(card) {
    var f = drawCard(card, 'front'), b = drawCard(card, 'back'), gap = 50;
    var cv = document.createElement('canvas'); cv.width = CW + 80; cv.height = CH * 2 + gap + 80;
    var g = cv.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(f, 40, 40); g.drawImage(b, 40, 40 + CH + gap);
    return cv;
  }
  function saveCard(num, which) {
    var c = findCard(num); if (!c) return;
    var base = slug(c.number);
    if (which === 'front') saveCanvas(drawCard(c, 'front'), base + '-front.png');
    else if (which === 'back') saveCanvas(drawCard(c, 'back'), base + '-back.png');
    else saveCanvas(bothCanvas(c), base + '-front-back.png');
    toast('Image save ho rahi hai — save dialog mein jagah chunein', 'info', 4000);
  }

  function showPreview(c) {
    var box = $('vipPreview'); if (!box) return;
    box.innerHTML = '';
    ['front', 'back'].forEach(function (side) {
      var wrap = document.createElement('div');
      var cap = document.createElement('div'); cap.className = 'fs-xs text-muted'; cap.textContent = side === 'front' ? 'FRONT' : 'BACK'; wrap.appendChild(cap);
      var img = document.createElement('img'); img.src = drawCard(c, side).toDataURL('image/png');
      img.style.cssText = 'width:320px;max-width:100%;border-radius:14px;box-shadow:0 8px 22px rgba(0,0,0,.25);display:block;';
      wrap.appendChild(img); box.appendChild(wrap);
    });
    var act = document.createElement('div'); act.className = 'vip-actions';
    act.innerHTML = '<button class="btn btn-primary btn-sm" data-pv="print"><i class="fas fa-print"></i> Print</button>' +
      '<button class="btn btn-outline btn-sm" data-pv="front"><i class="fas fa-image"></i> Save Front</button>' +
      '<button class="btn btn-outline btn-sm" data-pv="back"><i class="fas fa-image"></i> Save Back</button>' +
      '<button class="btn btn-success btn-sm" data-pv="both"><i class="fas fa-download"></i> Save Front + Back</button>' +
      '<button class="btn btn-outline btn-sm" data-pv="copy"><i class="fas fa-copy"></i> Copy number</button>';
    act.onclick = function (ev) {
      var t = ev.target; while (t && t !== act && !(t.getAttribute && t.getAttribute('data-pv'))) t = t.parentNode;
      if (!t || t === act) return;
      var k = t.getAttribute('data-pv');
      if (k === 'print') printCard(c.number);
      else if (k === 'copy') { try { navigator.clipboard.writeText(c.number).then(function () { toast('Card number copy ho gaya', 'success'); }); } catch (e) { toast(c.number, 'info', 6000); } }
      else saveCard(c.number, k);
    };
    box.appendChild(act);
  }

  function clearForm() {
    ['vipName', 'vipPhone', 'vipAddress', 'vipDisc', 'vipNote'].forEach(function (id) { var e = $(id); if (e) e.value = ''; });
    editingNumber = null;
    $('vipFormTitle').innerHTML = '<i class="fas fa-id-card"></i> Naya VIP Card banayein';
    $('vipGenBtn').innerHTML = '<i class="fas fa-wand-magic-sparkles"></i> Generate Card';
    $('vipCancelEdit').style.display = 'none';
    $('vipSaveCustWrap').style.display = '';
  }
  function cancelEdit() { clearForm(); }

  function startEdit(num) {
    var c = findCard(num); if (!c) return;
    editingNumber = c.number;
    $('vipName').value = c.name || ''; $('vipPhone').value = c.phone || ''; $('vipAddress').value = c.address || '';
    $('vipDisc').value = (c.discount === null || c.discount === undefined) ? '' : c.discount; $('vipNote').value = c.note || '';
    $('vipFormTitle').innerHTML = '<i class="fas fa-pen"></i> Card edit: ' + esc(c.number);
    $('vipGenBtn').innerHTML = '<i class="fas fa-save"></i> Update Card';
    $('vipCancelEdit').style.display = '';
    $('vipSaveCustWrap').style.display = 'none';
    showPreview(c);
    $('vipName').focus();
  }

  function submitCard() {
    var name = String($('vipName').value || '').trim();
    var phone = String($('vipPhone').value || '').trim();
    var address = String($('vipAddress').value || '').trim();
    var note = String($('vipNote').value || '').trim();
    var discRaw = String($('vipDisc').value || '').trim();
    if (name.length < 2) { toast('Customer ka naam likhein', 'error'); return; }
    if (phone && phone.replace(/\D/g, '').length < 10) { toast('Phone number theek likhein (ya khali chhor dein)', 'error'); return; }
    var disc = discRaw === '' ? null : clampPct(discRaw);
    var cards = getCards();

    if (editingNumber) {
      var c = findCard(editingNumber);
      if (!c) { toast('Card nahi mila', 'error'); return; }
      Object.assign(c, { name: name, phone: phone, address: address, note: note, discount: disc });
      if (!saveCards(cards)) { toast('Card save nahi hua', 'error'); return; }
      toast('Card update ho gaya', 'success');
      showPreview(c); clearForm(); renderVipTable();
      return;
    }

    var card = { number: generateNumber(), name: name, phone: phone, address: address, note: note, discount: disc, status: 'active', createdAt: new Date().toISOString(), createdBy: actor() };
    cards.push(card);
    if (!saveCards(cards)) { toast('Card save nahi hua (storage full?)', 'error'); return; }

    // also keep the customer in the normal Customers list
    if (phone && $('vipSaveCust').checked && window.APP && Array.isArray(window.APP.customers) && typeof window.saveFile === 'function') {
      var exists = window.APP.customers.find(function (x) { return String(x.phone) === phone; });
      if (!exists) {
        window.APP.customers.push({ id: window.uid('CUST'), name: name, phone: phone, email: '', cnic: '', dob: '', gender: '', address: address, notes: 'VIP ' + card.number,
          points: 0, totalSpent: 0, visits: 0, tier: 'Bronze', createdAt: new Date().toISOString(), lastVisit: null });
        window.saveFile('customers', window.APP.customers);
      }
    }
    lastGenerated = card;
    toast('VIP card ban gaya: ' + card.number, 'success', 5000);
    showPreview(card); clearForm(); renderVipTable();
    var pv = $('vipPreview'); if (pv && pv.scrollIntoView) pv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function toggleCard(num) {
    var cards = getCards(), c = findCard(num); if (!c) return;
    // find the same object inside the array we are about to save
    for (var i = 0; i < cards.length; i++) if (cards[i].number === c.number) { cards[i].status = cards[i].status === 'blocked' ? 'active' : 'blocked'; }
    saveCards(cards); renderVipTable();
    toast('Card ' + (c.status === 'blocked' ? 'unblock' : 'block') + ' ho gaya', 'info');
  }
  function deleteCard(num) {
    var c = findCard(num); if (!c) return;
    if (!confirm('VIP card ' + c.number + ' (' + c.name + ') delete karein?')) return;
    saveCards(getCards().filter(function (x) { return x.number !== c.number; }));
    renderVipTable(); toast('Card delete ho gaya', 'success');
  }

  // Prints front + back. Uses normal page size (works on A4/PVC/laser AND an 80 mm receipt printer);
  // same window method as the receipt print.
  function printCard(num) {
    var c = findCard(num); if (!c) return;
    var front, back;
    try { front = drawCard(c, 'front').toDataURL('image/png'); back = drawCard(c, 'back').toDataURL('image/png'); }
    catch (e) { toast('Card image nahi ban saki', 'error'); return; }
    var w = window.open('', '_blank', 'width=520,height=760');
    if (!w) { toast('Print window block ho gayi — "Save Front + Back" se image save karke print karein', 'error', 6000); return; }
    w.document.open();
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>VIP Card ' + esc(c.number) + '</title><style>' +
      '@page{margin:4mm}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}' +
      'body{width:74mm;margin:0 auto;text-align:center;font-family:Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.l{font-size:9px;color:#666;margin:6px 0 2px}img{width:74mm;max-width:100%;display:block;margin:0 auto 6px;border-radius:3mm}' +
      '</style></head><body><div class="l">FRONT</div><img src="' + front + '"><div class="l">BACK</div><img src="' + back + '">' +
      '<script>window.onload=function(){setTimeout(function(){window.focus();window.print();},300);};<\/script></body></html>');
    w.document.close();
  }

  // ══════════════════════════════════════════════════════════
  //  4) CHECKOUT INTEGRATION
  // ══════════════════════════════════════════════════════════
  var currentVip = null;

  function setStatus(msg, kind) { var s = $('vipStatus'); if (s) { s.textContent = msg || ''; s.className = 'vip-status ' + (kind || ''); } }

  function applyDiscount(reasonText) {
    var field = $('payDiscount'); if (!field) return;
    var pct = effectivePercent(currentVip);
    var amount = Math.round(cartSubtotal() * pct / 100);
    field.value = amount;
    try { if (typeof window.calcChange === 'function') window.calcChange(); else field.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    return { pct: pct, amount: amount };
  }

  function injectCheckoutBox() {
    var modal = $('checkoutModal'); if (!modal || $('vipCheckoutBox')) return;
    var host = modal.querySelector('.checkout-compact'); if (!host) return;
    var box = document.createElement('div'); box.id = 'vipCheckoutBox'; box.className = 'vip-box';
    box.innerHTML = '<div class="vip-row"><label><i class="fas fa-crown"></i> VIP CARD</label>' +
      '<input id="vipCardInput" placeholder="VIP-123456" autocomplete="off" spellcheck="false">' +
      '<button type="button" class="btn btn-sm btn-primary" id="vipApplyBtn">Apply</button>' +
      '<button type="button" class="btn btn-sm btn-outline" id="vipClearBtn" style="display:none;color:#fff;border-color:#fff;">✕</button></div>' +
      '<div class="vip-status" id="vipStatus"></div>';
    host.insertBefore(box, host.firstChild);
    $('vipApplyBtn').onclick = applyVip;
    $('vipClearBtn').onclick = function () { clearVip(true); };
    $('vipCardInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyVip(); } });
  }

  function applyVip() {
    var input = $('vipCardInput'); var val = input ? input.value : '';
    if (!normNumber(val)) { setStatus('Card number likhein', 'bad'); return; }
    var card = findCard(val);
    if (!card) { setStatus('Ye card number nahi mila', 'bad'); return; }
    if (card.status === 'blocked') { setStatus('Ye VIP card block hai', 'bad'); return; }
    currentVip = card;
    input.value = card.number; input.readOnly = true;
    $('vipApplyBtn').style.display = 'none'; $('vipClearBtn').style.display = '';
    // customer data
    var nm = $('payCustomer'), ph = $('payPhone'), ad = $('payAddress');
    if (nm) nm.value = card.name || '';
    if (ph) { ph.value = card.phone || ''; try { ph.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {} }
    if (ad && card.address && !String(ad.value || '').trim()) ad.value = card.address;
    var r = applyDiscount();
    var s = getSettings();
    setStatus('✓ ' + card.name + ' — ' + (s.stack && s.autoEnabled ? 'discount ' : 'VIP discount ') + r.pct + '% (Rs. ' + money(r.amount) + ' off)', 'ok');
  }

  function clearVip(recalc) {
    currentVip = null;
    var input = $('vipCardInput'); if (input) { input.value = ''; input.readOnly = false; }
    var a = $('vipApplyBtn'), c = $('vipClearBtn'); if (a) a.style.display = ''; if (c) c.style.display = 'none';
    if (recalc) {
      var nm = $('payCustomer'), ph = $('payPhone');
      if (nm) nm.value = 'Walk-in Customer'; if (ph) { ph.value = ''; try { ph.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {} }
      var r = applyDiscount();
      setStatus(r && r.pct > 0 ? 'Automatic discount ' + r.pct + '% laga hua hai' : '', 'info');
    }
  }

  // Runs every time the Checkout window opens: reset the VIP card + apply the automatic discount.
  function onCheckoutOpened() {
    injectCheckoutBox();
    clearVip(false);
    var r = applyDiscount();
    setStatus(r && r.pct > 0 ? 'Automatic discount ' + r.pct + '% (Rs. ' + money(r.amount) + ') lag gaya' : '', 'info');
    var i = $('vipCardInput'); if (i && r) i.value = '';
  }

  function watchCheckout() {
    var modal = $('checkoutModal'); if (!modal) return;
    injectCheckoutBox();
    var was = modal.classList.contains('active');
    try {
      new MutationObserver(function () {
        var now = modal.classList.contains('active');
        if (now && !was) onCheckoutOpened();
        was = now;
      }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    } catch (e) {}
  }

  // ══════════════════════════════════════════════════════════
  //  5) ADMIN: tell the admin when a Cashier asks for approval
  // ══════════════════════════════════════════════════════════
  var lastPending = -1, approvalTimer = null;
  function pendingApprovals() {
    try { return (JSON.parse(localStorage.getItem('smfoods_local_approvals_v1') || '[]') || []).filter(function (r) { return r && r.status === 'pending'; }).length; }
    catch (e) { return 0; }
  }
  function watchApprovals() {
    if (ROLE !== 'admin' || approvalTimer) return;
    approvalTimer = setInterval(function () {
      var root = $('appRoot'); if (!root || root.style.display === 'none') return;     // only after the admin logged in
      var n = pendingApprovals();
      var nav = document.querySelector('.nav-item[data-page="pageApprovals"]');
      if (nav) {
        var b = nav.querySelector('.sm-appr-badge');
        if (n > 0) {
          if (!b) { b = document.createElement('span'); b.className = 'sm-appr-badge'; b.style.cssText = 'background:#e74c3c;color:#fff;border-radius:50px;padding:1px 7px;font-size:.7rem;font-weight:800;margin-left:6px;'; nav.appendChild(b); }
          b.textContent = n;
        } else if (b) b.remove();
      }
      if (n > 0 && (lastPending < 0 || n > lastPending)) {
        toast('🔔 ' + n + ' approval request pending — sidebar mein "Approvals" kholein', 'warning', 9000);
        try { if ($('pageApprovals') && $('pageApprovals').classList.contains('active') && window.SM_ADMIN) window.SM_ADMIN.renderApprovals(); } catch (e) {}
      }
      lastPending = n;
    }, 4000);
  }

  // ── boot ───────────────────────────────────────────────────
  function boot() {
    watchApprovals();
    injectStyle();
    initClock();
    injectSettingsCard();
    injectOtpCard();
    injectVipPage();
    watchCheckout();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.SM_EXTRAS = {
    currentVipNumber: function () { return currentVip ? currentVip.number : ''; },
    cards: getCards, settings: getSettings,
    _test: { normNumber: normNumber, findCard: findCard, effectivePercent: effectivePercent, generateNumber: generateNumber, cardPercent: cardPercent }
  };
})(window);
