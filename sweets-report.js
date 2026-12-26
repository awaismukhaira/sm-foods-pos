/* ============================================================
   SM SWEETS (Cream Chaat & Sweets) — Admin Sweet Report
   Reads 100% separate Sweets data from localStorage AND can
   pull live directly from Google Sheets (SweetsOrders / SweetsExpenses / SweetsShifts).
   ============================================================ */
(function (window) {
  'use strict';

  var LS_ORDERS   = 'sm_sweets_orders_v1';
  var LS_EXPENSES = 'sm_sweets_expenses_v1';
  var LS_SHIFTS   = 'sm_sweets_shifts_v1';

  var state = {
    range: 'today',
    from: '',
    to: '',
    orders: [],
    expenses: [],
    shifts: [],
    loading: false,
    lastSource: 'Local POS'
  };

  function $(id) { return document.getElementById(id); }
  function money(n) { return Math.round(Number(n) || 0).toLocaleString('en-PK'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function readJSON(k, fb) {
    try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? fb : v; }
    catch (e) { return fb; }
  }
  function bDay(ts) {
    var d = ts ? new Date(ts) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    if (d.getHours() < 4) d.setDate(d.getDate() - 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function addDaysStr(dayStr, delta) {
    var p = dayStr.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    d.setDate(d.getDate() + delta);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function gsUrl() {
    try {
      if (window.APP && window.APP.settings && window.APP.settings.googleSheetURL) {
        return String(window.APP.settings.googleSheetURL).trim();
      }
      var u = localStorage.getItem('sm_gs_url');
      if (u && u.trim()) return u.trim();
      var s = readJSON('sm_settings', {});
      return String((s && s.googleSheetURL) || 'https://script.google.com/macros/s/AKfycbwacSykQZGfdsxq0QTUadibqXvUr2J_pbmenFW9FCUetfEe5VbBlzfRnAHgHuyf-3P7/exec').trim();
    } catch (e) { return ''; }
  }
  function gsKey() {
    try { return String(localStorage.getItem('sm_pos_api_key') || '').trim(); } catch (e) { return ''; }
  }
  function notify(msg, type) {
    if (typeof window.showToast === 'function') window.showToast(msg, type || 'info');
  }

  function loadLocal() {
    state.orders = readJSON(LS_ORDERS, []);
    state.expenses = readJSON(LS_EXPENSES, []);
    state.shifts = readJSON(LS_SHIFTS, []);
    if (!Array.isArray(state.orders)) state.orders = [];
    if (!Array.isArray(state.expenses)) state.expenses = [];
    if (!Array.isArray(state.shifts)) state.shifts = [];
  }

  function parseItems(val) {
    if (Array.isArray(val)) return val;
    try { var p = JSON.parse(String(val || '[]')); return Array.isArray(p) ? p : []; }
    catch (e) { return []; }
  }

  function normalizeSheetOrder(r) {
    return {
      id: String(r.ID || r.id || ''),
      timestamp: r.Timestamp || r.timestamp || new Date().toISOString(),
      customer: r.Customer || r.customer || 'Walk-in',
      phone: r.Phone || r.phone || '',
      orderType: r.OrderType || r.orderType || 'Take Away',
      items: parseItems(r.Items || r.items),
      subtotal: Number(r.Subtotal != null ? r.Subtotal : r.subtotal) || 0,
      discount: Number(r.Discount != null ? r.Discount : r.discount) || 0,
      total: Number(r.Total != null ? r.Total : r.total) || 0,
      paid: Number(r.Paid != null ? r.Paid : r.paid) || 0,
      change: Number(r.Change != null ? r.Change : r.change) || 0,
      paymentMethod: r.PaymentMethod || r.paymentMethod || 'Cash',
      status: String(r.Status || r.status || 'paid').toLowerCase(),
      shiftId: r.ShiftID || r.shiftId || '',
      notes: r.Notes || r.notes || ''
    };
  }
  function normalizeSheetExpense(r) {
    return {
      id: String(r.ID || r.id || ''),
      date: String(r.Date || r.date || '').slice(0, 10),
      time: r.Time || r.time || '',
      desc: r.Description || r.desc || '',
      amount: Number(r.Amount != null ? r.Amount : r.amount) || 0,
      category: r.Category || r.category || 'Other',
      shiftId: r.ShiftID || r.shiftId || '',
      addedBy: r.AddedBy || r.addedBy || 'Sweets Cashier'
    };
  }

  function loadFromSheets() {
    var url = gsUrl();
    if (!url) { notify('Google Sheet URL not set in Settings', 'warning'); return; }
    if (state.loading) return;
    state.loading = true;
    var badge = $('swrSourceBadge');
    if (badge) badge.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading from Sheets…';

    var q = url + '?action=sweetsGetAll&key=' + encodeURIComponent(gsKey()) + '&_=' + Date.now();
    fetch(q, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        state.loading = false;
        if (!res || res.ok === false) {
          var err = (res && (res.message || res.error)) || 'Could not load Sweets sheets';
          if (/unauthorized/i.test(err)) err = 'API Key needed in Admin Settings';
          if (badge) badge.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Sheets error';
          notify(err, 'error');
          return;
        }
        var d = res.data || res;
        var rawOrd = Array.isArray(d.orders) ? d.orders : (Array.isArray(d.SweetsOrders) ? d.SweetsOrders : []);
        var rawExp = Array.isArray(d.expenses) ? d.expenses : (Array.isArray(d.SweetsExpenses) ? d.SweetsExpenses : []);
        var rawSh  = Array.isArray(d.shifts) ? d.shifts : (Array.isArray(d.SweetsShifts) ? d.SweetsShifts : []);
        var so = rawOrd.map(normalizeSheetOrder).filter(function (o) { return o.id; });
        var se = rawExp.map(normalizeSheetExpense).filter(function (e) { return e.id; });
        var ss = rawSh;
        state.orders = so;
        state.expenses = se;
        state.shifts = ss;
        state.lastSource = 'Google Sheets (' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')';
        render();
        notify('Loaded ' + so.length + ' Sweets orders from Google Sheets', 'success');
      })
      .catch(function () {
        state.loading = false;
        if (badge) badge.innerHTML = '<i class="fas fa-exclamation-circle"></i> Network error';
        notify('Network error loading Sweets data from Google Sheets', 'error');
      });
  }

  function getBounds() {
    var today = bDay();
    if (state.range === 'today') return { from: today, to: today, label: 'Today (' + today + ')' };
    if (state.range === 'yesterday') { var y = addDaysStr(today, -1); return { from: y, to: y, label: 'Yesterday (' + y + ')' }; }
    if (state.range === '7d') return { from: addDaysStr(today, -6), to: today, label: 'Last 7 Days' };
    if (state.range === 'month') return { from: today.slice(0, 7) + '-01', to: today, label: 'This Month' };
    if (state.range === 'custom' && state.from && state.to) return { from: state.from, to: state.to, label: state.from + ' → ' + state.to };
    return { from: '', to: '', label: 'All Time' };
  }

  function computeFiltered() {
    var b = getBounds();
    var orders = state.orders.filter(function (o) {
      if (!b.from && !b.to) return true;
      var d = bDay(o.timestamp);
      if (b.from && d < b.from) return false;
      if (b.to && d > b.to) return false;
      return true;
    }).sort(function (a, b2) { return String(b2.timestamp || '').localeCompare(String(a.timestamp || '')); });

    var expenses = state.expenses.filter(function (e) {
      if (!b.from && !b.to) return true;
      var d = String(e.date || '').slice(0, 10);
      if (!d) return false;
      if (b.from && d < b.from) return false;
      if (b.to && d > b.to) return false;
      return true;
    }).sort(function (a, b2) { return String(b2.date || '').localeCompare(String(a.date || '')); });

    var sales = 0, paid = 0, pending = 0, discount = 0;
    var cash = 0, card = 0, online = 0;
    var itemMap = {};
    orders.forEach(function (o) {
      var st = String(o.status || 'paid').toLowerCase();
      if (st === 'cancelled' || st === 'deleted') return;
      var tot = Number(o.total) || 0;
      var pd = Number(o.paid) || (st === 'paid' ? tot : 0);
      sales += tot;
      discount += Number(o.discount) || 0;
      if (st === 'paid') paid += tot;
      else pending += Math.max(0, tot - pd);
      var pm = String(o.paymentMethod || 'Cash').toLowerCase();
      if (pm === 'card') card += tot;
      else if (pm === 'online' || pm === 'transfer' || pm === 'easypaisa' || pm === 'jazzcash') online += tot;
      else cash += tot;

      (o.items || []).forEach(function (it) {
        var name = String(it.name || 'Item') + (it.size ? ' (' + it.size + ')' : '');
        var qty = Number(it.qty || it.quantity || 1) || 1;
        var rev = (Number(it.price) || 0) * qty;
        if (!itemMap[name]) itemMap[name] = { name: name, qty: 0, revenue: 0 };
        itemMap[name].qty += qty;
        itemMap[name].revenue += rev;
      });
    });

    var expTotal = expenses.reduce(function (sum, e) { return sum + (Number(e.amount) || 0); }, 0);
    var topItems = Object.keys(itemMap).map(function (k) { return itemMap[k]; }).sort(function (a, b2) { return b2.revenue - a.revenue; });

    return {
      bounds: b,
      orders: orders,
      expenses: expenses,
      sales: sales,
      paid: paid,
      pending: pending,
      discount: discount,
      cash: cash,
      card: card,
      online: online,
      expTotal: expTotal,
      net: sales - expTotal,
      topItems: topItems
    };
  }

  function render() {
    var root = $('pageSweetReport');
    if (!root) return;
    var r = computeFiltered();

    var badge = $('swrSourceBadge');
    if (badge) badge.innerHTML = '<i class="fas fa-database"></i> ' + esc(state.lastSource);

    var setText = function (id, txt) { var el = $(id); if (el) el.textContent = txt; };
    setText('swrKpiSales', 'Rs. ' + money(r.sales));
    setText('swrKpiOrders', r.orders.length + ' orders · Disc Rs. ' + money(r.discount));
    setText('swrKpiExp', 'Rs. ' + money(r.expTotal));
    setText('swrKpiExpCount', r.expenses.length + ' expense entries');
    setText('swrKpiNet', (r.net < 0 ? '-Rs. ' : 'Rs. ') + money(Math.abs(r.net)));
    setText('swrKpiPaid', 'Paid Rs. ' + money(r.paid) + ' · Pending Rs. ' + money(r.pending));
    setText('swrKpiPay', 'Rs. ' + money(r.cash) + ' Cash');
    setText('swrKpiPaySub', 'Card Rs. ' + money(r.card) + ' · Online Rs. ' + money(r.online));

    var netEl = $('swrKpiNet');
    if (netEl) netEl.style.color = r.net >= 0 ? '#10b981' : '#ef4444';

    // Top items bars
    var topEl = $('swrTopItems');
    if (topEl) {
      if (!r.topItems.length) {
        topEl.innerHTML = '<div class="text-muted fs-sm" style="padding:14px 0;">No Sweets / Cream Chaat items sold in this period.</div>';
      } else {
        var maxRev = Math.max(1, r.topItems[0].revenue);
        topEl.innerHTML = r.topItems.slice(0, 12).map(function (it) {
          var pct = Math.max(3, Math.round((it.revenue / maxRev) * 100));
          return '<div style="margin-bottom:10px;">' +
            '<div style="display:flex;justify-content:space-between;font-size:0.86rem;margin-bottom:4px;">' +
              '<span><strong>' + esc(it.qty) + '×</strong> ' + esc(it.name) + '</span>' +
              '<span style="font-weight:700;color:#ec4899;">Rs. ' + money(it.revenue) + '</span>' +
            '</div>' +
            '<div style="height:7px;background:rgba(236,72,153,0.14);border-radius:99px;overflow:hidden;">' +
              '<div style="height:100%;width:' + pct + '%;background:linear-gradient(90deg,#ec4899,#f472b6);border-radius:99px;"></div>' +
            '</div>' +
          '</div>';
        }).join('');
      }
    }

    // Orders table
    var ordEl = $('swrOrdersBody');
    if (ordEl) {
      if (!r.orders.length) {
        ordEl.innerHTML = '<tr><td colspan="7" class="text-muted" style="text-align:center;padding:20px;">No Sweets orders found for ' + esc(r.bounds.label) + '.</td></tr>';
      } else {
        ordEl.innerHTML = r.orders.slice(0, 150).map(function (o) {
          var itemsTxt = (o.items || []).map(function (i) { return (i.qty || 1) + '× ' + (i.name || 'Item'); }).join(', ');
          var stClass = o.status === 'paid' ? 'badge-success' : (o.status === 'pending' ? 'badge-warning' : 'badge-danger');
          return '<tr>' +
            '<td><strong>' + esc(o.id) + '</strong></td>' +
            '<td class="fs-xs">' + esc(fmtTime(o.timestamp)) + '</td>' +
            '<td>' + esc(o.customer || 'Walk-in') + '</td>' +
            '<td class="fs-xs" style="max-width:240px;white-space:normal;">' + esc(itemsTxt || '—') + '</td>' +
            '<td>' + esc(o.paymentMethod || 'Cash') + '</td>' +
            '<td><span class="badge ' + stClass + '">' + esc(o.status || 'paid') + '</span></td>' +
            '<td style="text-align:right;font-weight:700;">Rs. ' + money(o.total) + ' ' +
              '<button type="button" class="btn btn-sm btn-outline" style="padding:2px 6px;margin-left:6px;" onclick="SM_SWEETS_REPORT.printOrder(\'' + esc(o.id).replace(/'/g, "\\'") + '\')" title="Print receipt"><i class="fas fa-print"></i></button>' +
            '</td>' +
          '</tr>';
        }).join('');
      }
    }

    // Expenses table
    var expEl = $('swrExpensesBody');
    if (expEl) {
      if (!r.expenses.length) {
        expEl.innerHTML = '<tr><td colspan="5" class="text-muted" style="text-align:center;padding:18px;">No Sweets expenses recorded for ' + esc(r.bounds.label) + '.</td></tr>';
      } else {
        expEl.innerHTML = r.expenses.slice(0, 150).map(function (e) {
          return '<tr>' +
            '<td>' + esc(e.date || '—') + '</td>' +
            '<td>' + esc(e.category || 'Other') + '</td>' +
            '<td>' + esc(e.desc || '—') + '</td>' +
            '<td class="fs-xs">' + esc(e.addedBy || '—') + '</td>' +
            '<td style="text-align:right;font-weight:700;color:#ef4444;">Rs. ' + money(e.amount) + '</td>' +
          '</tr>';
        }).join('');
      }
    }

    // Active range buttons
    root.querySelectorAll('[data-swr-range]').forEach(function (b) {
      var active = b.getAttribute('data-swr-range') === state.range;
      b.className = active ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline';
    });
  }

  function setRange(range) {
    state.range = range;
    if (range === 'custom') {
      var f = $('swrFrom'), t = $('swrTo');
      state.from = f ? f.value : '';
      state.to = t ? t.value : '';
    }
    render();
  }

  function refresh() {
    loadLocal();
    state.lastSource = 'Live Local POS';
    render();
  }

  function openPrintWin(html) {
    var frame = document.getElementById('swrPrintFrame');
    if (!frame) {
      frame = document.createElement('iframe');
      frame.id = 'swrPrintFrame';
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      document.body.appendChild(frame);
    }
    var doc = frame.contentWindow.document;
    doc.open(); doc.write(html); doc.close();
    setTimeout(function () {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) {}
    }, 150);
  }

  function printReport() {
    var r = computeFiltered();
    var rows = r.topItems.slice(0, 20).map(function (it) {
      return '<tr><td>' + esc(it.name) + '</td><td style="text-align:center;">' + it.qty + '</td><td style="text-align:right;">Rs. ' + money(it.revenue) + '</td></tr>';
    }).join('');
    openPrintWin(
      '<!doctype html><html><head><meta charset="utf-8"><title>Sweet Report</title>' +
      '<style>body{font-family:Arial,sans-serif;color:#111;padding:20px;max-width:720px;margin:auto;}h2{margin:0 0 4px;}table{width:100%;border-collapse:collapse;margin-top:12px;}th,td{border:1px solid #ccc;padding:6px 8px;font-size:13px;}th{background:#f3f3f3;text-align:left;}</style></head><body>' +
      '<h2>SM Sweets (Cream Chaat &amp; Sweets) — Profit &amp; Sales Report</h2>' +
      '<div>Period: ' + esc(r.bounds.label) + ' | Source: ' + esc(state.lastSource) + '</div>' +
      '<table><tr><th>Metric</th><th>Amount</th></tr>' +
      '<tr><td>Total Sales (' + r.orders.length + ' orders)</td><td>Rs. ' + money(r.sales) + '</td></tr>' +
      '<tr><td>Collected (Paid)</td><td>Rs. ' + money(r.paid) + '</td></tr>' +
      '<tr><td>Pending</td><td>Rs. ' + money(r.pending) + '</td></tr>' +
      '<tr><td>Cash / Card / Online</td><td>Rs. ' + money(r.cash) + ' / ' + money(r.card) + ' / ' + money(r.online) + '</td></tr>' +
      '<tr><td>Total Expenses (' + r.expenses.length + ' entries)</td><td>Rs. ' + money(r.expTotal) + '</td></tr>' +
      '<tr><th>Net Profit</th><th>Rs. ' + money(r.net) + '</th></tr></table>' +
      '<h3 style="margin-top:18px;">Top Selling Items</h3>' +
      '<table><tr><th>Item</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Revenue</th></tr>' + (rows || '<tr><td colspan="3">No items</td></tr>') + '</table>' +
      '</body></html>'
    );
  }

  function printOrder(id) {
    var o = state.orders.find(function (x) { return x.id === id; });
    if (!o) { notify('Order not found', 'warning'); return; }
    var lines = (o.items || []).map(function (it) {
      var qty = Number(it.qty || 1);
      var amt = (Number(it.price) || 0) * qty;
      return '<tr><td>' + qty + '× ' + esc(it.name) + (it.size ? ' (' + esc(it.size) + ')' : '') + '</td><td style="text-align:right;">' + money(amt) + '</td></tr>';
    }).join('');
    openPrintWin(
      '<!doctype html><html><head><meta charset="utf-8"><title>Sweets Receipt</title>' +
      '<style>@page{margin:4mm;}body{font-family:monospace;color:#000;width:72mm;margin:0 auto;font-size:12px;}h3,p{margin:2px 0;text-align:center;}table{width:100%;border-collapse:collapse;margin:6px 0;}td{padding:2px 0;}.line{border-top:1px dashed #000;margin:6px 0;}</style></head><body>' +
      '<h3>SM SWEETS</h3><p>Cream Chaat &amp; Sweets</p><div class="line"></div>' +
      '<div>Order: ' + esc(o.id) + '</div><div>Date: ' + esc(fmtTime(o.timestamp)) + '</div><div>Customer: ' + esc(o.customer || 'Walk-in') + '</div><div>Type: ' + esc(o.orderType || 'Take Away') + ' | ' + esc(o.paymentMethod || 'Cash') + '</div>' +
      '<div class="line"></div><table>' + lines + '</table><div class="line"></div>' +
      '<table><tr><td>Subtotal</td><td style="text-align:right;">Rs. ' + money(o.subtotal || o.total) + '</td></tr>' +
      (o.discount ? '<tr><td>Discount</td><td style="text-align:right;">-Rs. ' + money(o.discount) + '</td></tr>' : '') +
      '<tr><td><b>TOTAL</b></td><td style="text-align:right;"><b>Rs. ' + money(o.total) + '</b></td></tr></table>' +
      '<div class="line"></div><p>Thank you for visiting SM Sweets!</p></body></html>'
    );
  }

  window.SM_SWEETS_REPORT = {
    refresh: refresh,
    setRange: setRange,
    loadFromSheets: loadFromSheets,
    printReport: printReport,
    printOrder: printOrder
  };
})(window);
