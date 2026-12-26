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
      '.vipcard-pair{display:flex;flex-wrap:wrap;gap:14px;width:100%}' +
      '.vipcard-wrap{display:flex;flex-direction:column;gap:4px;max-width:100%}' +
      '.vipcard-side-label{font-size:.7rem;font-weight:800;letter-spacing:1.2px;color:#64748b;text-transform:uppercase}' +
      '.vipcard-back{width:340px;max-width:100%;aspect-ratio:1.586;border-radius:16px;padding:0;color:#fff;background:linear-gradient(155deg,#1e120d 0%,#3a1f15 65%,#5a2e1e 100%);border:1px solid rgba(246,199,143,.38);box-shadow:0 10px 28px rgba(0,0,0,.28);display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden}' +
      '.vipcard-magstripe{height:34px;background:#0f0906;border-bottom:2px solid #d49b54;margin-top:14px;width:100%}' +
      '.vipcard-back-body{padding:10px 16px 12px;display:flex;flex-direction:column;justify-content:space-between;flex:1;gap:6px}' +
      '.vipcard-sigrow{display:flex;align-items:center;gap:8px}' +
      '.vipcard-sigstrip{flex:1;height:24px;background:#fff;color:#2b1b14;border-radius:4px;padding:0 8px;display:flex;align-items:center;justify-content:space-between;font-size:.72rem;font-weight:700}' +
      '.vipcard-back-meta{display:flex;justify-content:space-between;gap:8px;font-size:.74rem;color:#f6c78f}' +
      '.vipcard-back-terms{font-size:.64rem;color:rgba(255,255,255,.76);line-height:1.3}' +
      '.vip-actions{display:flex;gap:6px;flex-wrap:wrap}' +
      '.vip-gen{display:grid;grid-template-columns:1.1fr 1.2fr;gap:18px;align-items:start}' +
      '@media(max-width:960px){.vip-gen{grid-template-columns:1fr}}';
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

  // ══════════════════════════════════════════════════════════
  //  3) VIP CARDS PAGE (Admin)
  // ══════════════════════════════════════════════════════════
  var editingNumber = null;
  var lastGenerated = null;

  function injectVipPage() {
    var isAdmin = ROLE === 'admin';
    var canAccess = isAdmin || ROLE === 'cashier';
    if (!canAccess || $('pageVipCards')) return;
    var content = document.querySelector('.content'); if (!content) return;
    var page = document.createElement('div'); page.id = 'pageVipCards'; page.className = 'page';
    var discountFieldHtml = isAdmin
      ? '<div><label>Is card ka discount % <span class="text-muted fs-xs">(khali = default <b id="vipDefaultPct">10</b>%)</span></label><input id="vipDisc" type="number" min="0" max="100" step="0.5" placeholder="default"></div>'
      : '<div><label>Discount % <span class="text-muted fs-xs">(Set by Admin)</span></label><div style="padding:10px 12px;border-radius:8px;background:#f1f5f9;border:1px solid #cbd5e1;font-weight:700;color:#334155;">Default: <b id="vipDefaultPct">10</b>% (locked)</div></div>';
    var noteFieldHtml = isAdmin
      ? '<div class="mt-12"><label>Note (optional)</label><input id="vipNote" placeholder="e.g. Family card"></div>'
      : '';
    page.innerHTML =
      '<div class="page-header"><h1><i class="fas fa-crown"></i> VIP Cards</h1>' +
        (!isAdmin ? '<div class="actions"><span class="badge badge-success">Cashier · Create, Download & Print</span></div>' : '') +
      '</div>' +
      '<div class="card"><h3 id="vipFormTitle"><i class="fas fa-id-card"></i> Naya VIP Card banayein</h3>' +
        '<div class="vip-gen"><div>' +
          '<div class="grid grid-2">' +
            '<div><label>Customer Name *</label><input id="vipName" placeholder="e.g. Ali Khan"></div>' +
            '<div><label>Phone</label><input id="vipPhone" placeholder="03XX XXXXXXX"></div>' +
          '</div>' +
          '<div class="grid grid-2 mt-12">' +
            '<div><label>Address (optional)</label><input id="vipAddress" placeholder="Delivery address"></div>' +
            discountFieldHtml +
          '</div>' +
          noteFieldHtml +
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

    // sidebar entry (after Customers, or after Reservations on Cashier)
    var nav = document.querySelector('.sidebar-nav');
    if (nav && !nav.querySelector('[data-page="pageVipCards"]')) {
      var b = document.createElement('button'); b.className = 'nav-item'; b.dataset.page = 'pageVipCards'; b.dataset.tooltip = 'VIP Cards';
      b.innerHTML = '<i class="fas fa-crown"></i><span class="nav-label">VIP Cards</span>';
      var after = nav.querySelector('[data-page="pageCustomers"]') || nav.querySelector('[data-page="pageReservations"]');
      if (after && after.nextSibling) nav.insertBefore(b, after.nextSibling); else nav.appendChild(b);
      b.addEventListener('click', function () {
        if (window.innerWidth <= 768) {
          var sb = $('sidebar'), ov = $('sidebarOverlay');
          if (sb) sb.classList.remove('mobile-open');
          if (ov) ov.classList.remove('active');
        }
      });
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
      var adminBtns = ROLE === 'admin'
        ? '<button class="btn btn-sm btn-outline" data-vip="edit" data-n="' + n + '" title="Edit"><i class="fas fa-pen"></i></button>' +
          '<button class="btn btn-sm ' + (blocked ? 'btn-success' : 'btn-warning') + '" data-vip="toggle" data-n="' + n + '" title="' + (blocked ? 'Unblock' : 'Block') + '"><i class="fas fa-' + (blocked ? 'unlock' : 'ban') + '"></i></button>' +
          '<button class="btn btn-sm btn-danger" data-vip="delete" data-n="' + n + '" title="Delete"><i class="fas fa-trash"></i></button>'
        : '';
      return '<tr><td><b>' + n + '</b></td><td>' + esc(c.name) + '</td><td>' + esc(c.phone || '-') + '</td>' +
        '<td>' + cardPercent(c) + '%' + ((c.discount === null || c.discount === undefined || c.discount === '') ? ' <span class="text-muted fs-xs">(default)</span>' : '') + '</td>' +
        '<td><span class="badge ' + (blocked ? 'badge-danger' : 'badge-success') + '">' + (blocked ? 'Blocked' : 'Active') + '</span></td>' +
        '<td>' + u.count + '</td><td>Rs. ' + money(u.saved) + '</td>' +
        '<td class="vip-actions" style="white-space:nowrap;">' +
          '<button class="btn btn-sm btn-outline" data-vip="preview" data-n="' + n + '" title="Preview Front & Back"><i class="fas fa-eye"></i></button>' +
          '<button class="btn btn-sm btn-primary" data-vip="save" data-n="' + n + '" title="Save Front & Back PNG"><i class="fas fa-image"></i></button>' +
          '<button class="btn btn-sm btn-outline" data-vip="print" data-n="' + n + '" title="Print Front & Back"><i class="fas fa-print"></i></button>' +
          adminBtns +
        '</td></tr>';
    }).join('');
    body.onclick = function (ev) {
      var t = ev.target; while (t && t !== body && !(t.getAttribute && t.getAttribute('data-vip'))) t = t.parentNode;
      if (!t || t === body) return;
      var act = t.getAttribute('data-vip'), num = t.getAttribute('data-n');
      if (act === 'preview') { var c = findCard(num); if (c) showPreview(c); }
      else if (act === 'save') { var cs = findCard(num); if (cs) showPreview(cs); downloadCardImage(num, 'both'); }
      else if (act === 'print') printCard(num);
      else if (act === 'edit' && ROLE === 'admin') startEdit(num);
      else if (act === 'toggle' && ROLE === 'admin') toggleCard(num);
      else if (act === 'delete' && ROLE === 'admin') deleteCard(num);
    };
  }

  function brandInfo() {
    var st = (window.APP && window.APP.settings) || {};
    return {
      name: String(st.name || "SM FOOD'S").trim() || "SM FOOD'S",
      phone: String(st.phone || '0345-4202427').trim(),
      address: String(st.address || 'Adda Jhok More').trim()
    };
  }

  function previewHtml(c) {
    var brand = brandInfo();
    var pct = cardPercent(c);
    var front =
      '<div class="vipcard-wrap"><span class="vipcard-side-label">Front</span>' +
      '<div class="vipcard"><div class="t"><div>' + esc(brand.name) + '</div><span>VIP MEMBER</span></div>' +
      '<div class="n">' + esc(c.number) + '</div>' +
      '<div class="b"><div>' + esc(c.name) + (c.phone ? '<br><small>' + esc(c.phone) + '</small>' : '') + '</div><div>' + pct + '% OFF</div></div></div></div>';
    var back =
      '<div class="vipcard-wrap"><span class="vipcard-side-label">Back</span>' +
      '<div class="vipcard-back">' +
        '<div class="vipcard-magstripe"></div>' +
        '<div class="vipcard-back-body">' +
          '<div class="vipcard-back-meta"><span><b>' + esc(brand.name) + '</b></span><span>' + pct + '% VIP DISCOUNT</span></div>' +
          '<div class="vipcard-sigrow"><div class="vipcard-sigstrip"><span>' + esc(c.name) + '</span><span>' + esc(c.number) + '</span></div></div>' +
          '<div class="vipcard-back-terms">' +
            (brand.address ? esc(brand.address) + ' · ' : '') + (brand.phone ? 'Tel: ' + esc(brand.phone) : '') +
            '<br>Present this card at checkout for your VIP privilege. Valid for dine-in & takeaway.</div>' +
        '</div>' +
      '</div></div>';
    return '<div class="vipcard-pair">' + front + back + '</div>';
  }

  function showPreview(c) {
    var box = $('vipPreview'); if (!box || !c) return;
    box.innerHTML = previewHtml(c) +
      '<div class="vip-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" id="vipSaveFront"><i class="fas fa-download"></i> Save Front (PNG)</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="vipSaveBack"><i class="fas fa-download"></i> Save Back (PNG)</button>' +
        '<button type="button" class="btn btn-success btn-sm" id="vipSaveBoth"><i class="fas fa-images"></i> Save Both (PNG)</button>' +
        '<button type="button" class="btn btn-outline btn-sm" id="vipPrintNow"><i class="fas fa-print"></i> Print Front & Back</button>' +
        '<button type="button" class="btn btn-outline btn-sm" id="vipCopyNow"><i class="fas fa-copy"></i> Copy No.</button>' +
      '</div>';
    $('vipSaveFront').onclick = function () { downloadCardImage(c.number, 'front'); };
    $('vipSaveBack').onclick = function () { downloadCardImage(c.number, 'back'); };
    $('vipSaveBoth').onclick = function () { downloadCardImage(c.number, 'both'); };
    $('vipPrintNow').onclick = function () { printCard(c.number); };
    $('vipCopyNow').onclick = function () {
      try { navigator.clipboard.writeText(c.number).then(function () { toast('Card number copy ho gaya', 'success'); }); } catch (e) { toast(c.number, 'info', 6000); }
    };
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
    if (ROLE !== 'admin') { toast('Sirf Admin VIP card edit kar sakta hai.', 'error'); return; }
    var c = findCard(num); if (!c) return;
    editingNumber = c.number;
    $('vipName').value = c.name || ''; $('vipPhone').value = c.phone || ''; $('vipAddress').value = c.address || '';
    if ($('vipDisc')) $('vipDisc').value = (c.discount === null || c.discount === undefined) ? '' : c.discount;
    if ($('vipNote')) $('vipNote').value = c.note || '';
    $('vipFormTitle').innerHTML = '<i class="fas fa-pen"></i> Card edit: ' + esc(c.number);
    $('vipGenBtn').innerHTML = '<i class="fas fa-save"></i> Update Card';
    $('vipCancelEdit').style.display = '';
    $('vipSaveCustWrap').style.display = 'none';
    showPreview(c);
    $('vipName').focus();
  }

  function submitCard() {
    var name = String(($('vipName') || {}).value || '').trim();
    var phone = String(($('vipPhone') || {}).value || '').trim();
    var address = String(($('vipAddress') || {}).value || '').trim();
    var note = ROLE === 'admin' ? String(($('vipNote') || {}).value || '').trim() : '';
    var discRaw = ROLE === 'admin' && $('vipDisc') ? String($('vipDisc').value || '').trim() : '';
    if (name.length < 2) { toast('Customer ka naam likhein', 'error'); return; }
    if (phone && phone.replace(/\D/g, '').length < 10) { toast('Phone number theek likhein (ya khali chhor dein)', 'error'); return; }
    var disc = ROLE === 'admin' && discRaw !== '' ? clampPct(discRaw) : null;
    var cards = getCards();

    if (editingNumber) {
      if (ROLE !== 'admin') { toast('Sirf Admin VIP card edit kar sakta hai.', 'error'); return; }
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
    if (phone && $('vipSaveCust') && $('vipSaveCust').checked && window.APP && Array.isArray(window.APP.customers) && typeof window.saveFile === 'function') {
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
    if (ROLE !== 'admin') { toast('Sirf Admin VIP card block/unblock kar sakta hai.', 'error'); return; }
    var cards = getCards(), c = findCard(num); if (!c) return;
    // find the same object inside the array we are about to save
    for (var i = 0; i < cards.length; i++) if (cards[i].number === c.number) { cards[i].status = cards[i].status === 'blocked' ? 'active' : 'blocked'; }
    saveCards(cards); renderVipTable();
    toast('Card ' + (c.status === 'blocked' ? 'unblock' : 'block') + ' ho gaya', 'info');
  }
  function deleteCard(num) {
    if (ROLE !== 'admin') { toast('Sirf Admin VIP card delete kar sakta hai.', 'error'); return; }
    var c = findCard(num); if (!c) return;
    if (!confirm('VIP card ' + c.number + ' (' + c.name + ') delete karein?')) return;
    saveCards(getCards().filter(function (x) { return x.number !== c.number; }));
    renderVipTable(); toast('Card delete ho gaya', 'success');
  }

  // ── Canvas CR80 VIP Card Image Generators (1011 x 638 px) ──
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawGoldChip(ctx, x, y) {
    var w = 112, h = 84;
    var g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#f9dc9c');
    g.addColorStop(0.5, '#d99e4c');
    g.addColorStop(1, '#f3ca7d');
    ctx.save();
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(43,27,20,0.45)';
    ctx.stroke();
    ctx.strokeStyle = 'rgba(43,27,20,0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 36, y); ctx.lineTo(x + 36, y + h);
    ctx.moveTo(x + 76, y); ctx.lineTo(x + 76, y + h);
    ctx.moveTo(x, y + 28); ctx.lineTo(x + 36, y + 28);
    ctx.moveTo(x, y + 56); ctx.lineTo(x + 36, y + 56);
    ctx.moveTo(x + 76, y + 28); ctx.lineTo(x + w, y + 28);
    ctx.moveTo(x + 76, y + 56); ctx.lineTo(x + w, y + 56);
    ctx.stroke();
    // Contactless arcs beside chip
    var cx = x + w + 34, cy = y + h / 2;
    for (var i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, 12 + i * 11, -Math.PI / 4, Math.PI / 4);
      ctx.strokeStyle = 'rgba(246,199,143,0.75)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBarcode(ctx, text, x, y, w, h) {
    var s = String(text || 'VIP-000000');
    ctx.save();
    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    var padX = 18, padY = 10;
    var innerW = w - padX * 2;
    var barH = h - padY * 2;
    var bits = [];
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      for (var b = 6; b >= 0; b--) bits.push((code >> b) & 1);
      bits.push(0);
    }
    var step = innerW / Math.max(1, bits.length);
    ctx.fillStyle = '#1b110d';
    for (var k = 0; k < bits.length; k++) {
      if (bits[k] || k % 5 === 0) {
        ctx.fillRect(x + padX + k * step, y + padY, Math.max(1.5, step * 0.72), barH);
      }
    }
    ctx.restore();
  }

  function renderCardSideCanvas(c, side) {
    var W = 1011, H = 638;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    var brand = brandInfo();
    var pct = cardPercent(c);

    ctx.save();
    roundRectPath(ctx, 0, 0, W, H, 36);
    ctx.clip();

    if (side === 'back') {
      var bgBack = ctx.createLinearGradient(0, 0, W, H);
      bgBack.addColorStop(0, '#1d110c');
      bgBack.addColorStop(0.6, '#391e14');
      bgBack.addColorStop(1, '#582c1c');
      ctx.fillStyle = bgBack;
      ctx.fillRect(0, 0, W, H);

      // Decorative subtle watermark circle
      ctx.fillStyle = 'rgba(246,199,143,0.05)';
      ctx.beginPath(); ctx.arc(W - 80, H - 40, 220, 0, Math.PI * 2); ctx.fill();

      // Gold inset border
      roundRectPath(ctx, 10, 10, W - 20, H - 20, 28);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(246,199,143,0.4)';
      ctx.stroke();

      // Magnetic stripe
      ctx.fillStyle = '#0e0805';
      ctx.fillRect(0, 48, W, 92);
      ctx.fillStyle = '#d49b54';
      ctx.fillRect(0, 140, W, 5);

      // Brand & privilege header
      ctx.fillStyle = '#f6c78f';
      ctx.font = '800 28px Arial, sans-serif';
      ctx.fillText(brand.name.toUpperCase() + '  ·  VIP MEMBERSHIP', 54, 198);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 28px Arial, sans-serif';
      ctx.fillText(pct + '% OFF PRIVILEGE', W - 54, 198);
      ctx.textAlign = 'left';

      // Signature / card verification white strip
      roundRectPath(ctx, 54, 226, W - 108, 72, 10);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.font = '700 18px Arial, sans-serif';
      ctx.fillText('AUTHORIZED HOLDER', 74, 252);
      ctx.fillStyle = '#1e120d';
      ctx.font = '800 28px Arial, sans-serif';
      ctx.fillText(String(c.name || 'VIP Member'), 74, 284);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#1e120d';
      ctx.font = '900 28px "Courier New", monospace';
      ctx.fillText(String(c.number || ''), W - 74, 274);
      ctx.textAlign = 'left';

      // Info row + Barcode
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = '700 22px Arial, sans-serif';
      ctx.fillText('Status: ' + (c.status === 'blocked' ? 'BLOCKED' : 'ACTIVE') + (c.phone ? '   ·   Member Tel: ' + c.phone : ''), 54, 348);

      ctx.fillStyle = 'rgba(246,199,143,0.95)';
      ctx.font = '700 22px Arial, sans-serif';
      ctx.fillText((brand.address ? brand.address + '   ·   ' : '') + (brand.phone ? 'Order / Info: ' + brand.phone : ''), 54, 386);

      // Barcode strip
      drawBarcode(ctx, c.number, 54, 418, W - 108, 104);

      // Footer terms
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 20px Arial, sans-serif';
      ctx.fillText('Present this VIP card at checkout. Valid on dine-in & takeaway orders. Non-transferable.', 54, 566);

      ctx.fillStyle = 'rgba(246,199,143,0.8)';
      ctx.font = '700 19px "Courier New", monospace';
      ctx.fillText('CARD ID: ' + String(c.number || ''), 54, 598);
      ctx.restore();
      return canvas;
    }

    // FRONT SIDE
    var bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#261710');
    bg.addColorStop(0.55, '#5a2e1e');
    bg.addColorStop(1, '#e67e22');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle decorative circles
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.arc(W - 60, 40, 220, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(246,199,143,0.06)';
    ctx.beginPath(); ctx.arc(110, H - 20, 170, 0, Math.PI * 2); ctx.fill();

    // Gold border
    roundRectPath(ctx, 10, 10, W - 20, H - 20, 28);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(246,199,143,0.45)';
    ctx.stroke();

    // Brand name (top left)
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 42px Arial, sans-serif';
    ctx.fillText(brand.name.toUpperCase(), 58, 96);

    // VIP MEMBER gold pill (top right)
    roundRectPath(ctx, W - 270, 52, 212, 54, 27);
    ctx.fillStyle = '#f6c78f';
    ctx.fill();
    ctx.fillStyle = '#2b1b14';
    ctx.font = '900 24px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VIP MEMBER', W - 164, 88);
    ctx.textAlign = 'left';

    // EMV Gold chip
    drawGoldChip(ctx, 58, 160);

    // Card Number
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 66px "Courier New", monospace';
    ctx.fillText(String(c.number || ''), 58, 368);

    // Holder Name & Phone (bottom left)
    ctx.fillStyle = 'rgba(246,199,143,0.85)';
    ctx.font = '700 20px Arial, sans-serif';
    ctx.fillText('CARD HOLDER', 58, 466);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px Arial, sans-serif';
    ctx.fillText(String(c.name || ''), 58, 514);

    if (c.phone) {
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.font = '600 26px Arial, sans-serif';
      ctx.fillText(String(c.phone), 58, 556);
    }

    // Discount badge (bottom right)
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f6c78f';
    ctx.font = '900 54px Arial, sans-serif';
    ctx.fillText(pct + '% OFF', W - 58, 536);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '700 20px Arial, sans-serif';
    ctx.fillText('EXCLUSIVE DISCOUNT', W - 58, 568);
    ctx.textAlign = 'left';

    ctx.restore();
    return canvas;
  }

  function renderCombinedCardCanvas(c) {
    var front = renderCardSideCanvas(c, 'front');
    var back = renderCardSideCanvas(c, 'back');
    var pad = 30, labelH = 34;
    var W = front.width + pad * 2;
    var H = pad + labelH + front.height + pad + labelH + back.height + pad;
    var out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#475569';
    ctx.font = '800 22px Arial, sans-serif';
    ctx.fillText('FRONT SIDE', pad, pad + 22);
    ctx.drawImage(front, pad, pad + labelH);
    var backTop = pad + labelH + front.height + pad;
    ctx.fillText('BACK SIDE', pad, backTop + 22);
    ctx.drawImage(back, pad, backTop + labelH);
    return out;
  }

  function triggerCanvasDownload(canvas, filename) {
    function saveUrl(url, revoke) {
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (revoke) setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (!blob) { saveUrl(canvas.toDataURL('image/png'), false); return; }
        saveUrl(URL.createObjectURL(blob), true);
      }, 'image/png');
    } else {
      saveUrl(canvas.toDataURL('image/png'), false);
    }
  }

  function downloadCardImage(num, mode) {
    var c = findCard(num);
    if (!c) { toast('VIP card nahi mila', 'error'); return false; }
    var m = String(mode || 'both').toLowerCase();
    var safeNum = String(c.number || 'VIP').replace(/[^A-Za-z0-9_-]/g, '');
    if (m === 'front') {
      triggerCanvasDownload(renderCardSideCanvas(c, 'front'), safeNum + '-Front.png');
      toast('Front card image saved (' + safeNum + '-Front.png)', 'success');
    } else if (m === 'back') {
      triggerCanvasDownload(renderCardSideCanvas(c, 'back'), safeNum + '-Back.png');
      toast('Back card image saved (' + safeNum + '-Back.png)', 'success');
    } else {
      triggerCanvasDownload(renderCombinedCardCanvas(c), safeNum + '-Front-Back.png');
      toast('Front & Back card image saved (' + safeNum + '-Front-Back.png)', 'success');
    }
    return true;
  }

  function printCard(num) {
    var c = findCard(num); if (!c) return;
    var frontUrl = renderCardSideCanvas(c, 'front').toDataURL('image/png');
    var backUrl = renderCardSideCanvas(c, 'back').toDataURL('image/png');

    try {
      var oldFrame = document.getElementById('smVipPrintFrame');
      if (oldFrame) oldFrame.remove();
      var frame = document.createElement('iframe');
      frame.id = 'smVipPrintFrame';
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
      document.body.appendChild(frame);

      var doc = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
      if (!doc) { toast('Print frame unavailable', 'error'); return; }

      var html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>VIP Card ' + esc(c.number) + '</title><style>' +
        '@page{size:85.6mm 54mm;margin:0}' +
        '*{box-sizing:border-box}' +
        'html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
        '.page-card{width:85.6mm;height:54mm;overflow:hidden;page-break-inside:avoid;break-inside:avoid}' +
        '.page-card.front{page-break-after:always;break-after:page}' +
        '.page-card img{display:block;width:85.6mm;height:54mm;object-fit:fill}' +
        '</style></head><body>' +
        '<div class="page-card front"><img id="vipPrintFront" src="' + frontUrl + '" alt="VIP Front"></div>' +
        '<div class="page-card back"><img id="vipPrintBack" src="' + backUrl + '" alt="VIP Back"></div>' +
        '</body></html>';

      doc.open();
      doc.write(html);
      doc.close();

      var imgs = Array.prototype.slice.call(doc.querySelectorAll('img'));
      var printed = false;
      function doPrint() {
        if (printed) return;
        printed = true;
        setTimeout(function () {
          try {
            frame.contentWindow.focus();
            frame.contentWindow.print();
          } catch (err) {
            toast('Print failed: ' + (err && err.message ? err.message : err), 'error');
          }
        }, 120);
      }

      Promise.all(imgs.map(function (img) {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve();
        return new Promise(function (resolve) {
          img.onload = resolve;
          img.onerror = resolve;
        });
      })).then(doPrint);
      setTimeout(doPrint, 1000);
    } catch (e) {
      toast('Print error: ' + (e && e.message ? e.message : e), 'error');
    }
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

  // ── boot ───────────────────────────────────────────────────
  function boot() {
    injectStyle();
    initClock();
    injectSettingsCard();
    injectVipPage();
    watchCheckout();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.SM_EXTRAS = {
    currentVipNumber: function () { return currentVip ? currentVip.number : ''; },
    cards: getCards, settings: getSettings,
    downloadCardImage: downloadCardImage,
    printCard: printCard,
    showPreview: showPreview,
    _test: { normNumber: normNumber, findCard: findCard, effectivePercent: effectivePercent, generateNumber: generateNumber, cardPercent: cardPercent }
  };
})(window);
