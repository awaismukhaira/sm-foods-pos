/* ============================================================
   SM FOOD'S POS — pos-analytics.js   (Admin → "Analytics" in the sidebar)
   Graphical dashboard, no internet / no chart library needed (pure SVG):
   KPI cards with change vs previous period, sales trend, busiest hours,
   week heat-map, category / order-type / payment donuts, top items,
   POS vs Online vs Table-QR, staff performance, sales vs expenses, VIP & discounts.
   Numbers follow the same rule as the Reports page: cancelled + refunded orders are not sales.
   ============================================================ */
(function (window) {
  'use strict';
  if (window.__smAnalyticsLoaded) return;
  window.__smAnalyticsLoaded = true;
  if (String(window.SM_ROLE || 'admin').toLowerCase() !== 'admin') return;

  var PALETTE = ['#e67e22', '#27ae60', '#2980b9', '#8e44ad', '#e74c3c', '#f1c40f', '#16a085', '#d35400', '#7f8c8d', '#2c3e50'];
  var state = { period: '7d', from: '', to: '', itemMode: 'revenue' };
  var rootEl = null, timer = null, lastSig = '';

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { v = Number(v); return isFinite(v) ? v : 0; }
  function rs(n) { return 'Rs. ' + Math.round(num(n)).toLocaleString('en-US'); }
  function short(n) { n = num(n); var a = Math.abs(n); if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M'; if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k'; return String(Math.round(n)); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function startOfDay(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }

  // ── period handling ────────────────────────────────────────
  function range() {
    var now = new Date(), t0 = startOfDay(now), from, to;
    switch (state.period) {
      case 'today': from = t0; to = addDays(t0, 1); break;
      case 'yesterday': from = addDays(t0, -1); to = t0; break;
      case '30d': from = addDays(t0, -29); to = addDays(t0, 1); break;
      case 'month': from = new Date(now.getFullYear(), now.getMonth(), 1); to = addDays(t0, 1); break;
      case 'custom':
        from = state.from ? startOfDay(new Date(state.from + 'T00:00:00')) : addDays(t0, -6);
        to = state.to ? addDays(startOfDay(new Date(state.to + 'T00:00:00')), 1) : addDays(t0, 1);
        if (to <= from) to = addDays(from, 1); break;
      default: from = addDays(t0, -6); to = addDays(t0, 1);
    }
    var len = to - from;
    return { from: from, to: to, prevFrom: new Date(from - len), prevTo: from, days: Math.round(len / 86400000) };
  }
  function activeOrder(o) { return !!o && ['cancelled', 'refunded'].indexOf(String(o.status || '').toLowerCase()) < 0 && !o.deleted; }
  function inRange(o, a, b) { var t = new Date(o.timestamp); return !isNaN(t) && t >= a && t < b; }
  function orders() { try { return (window.APP.orders || []).filter(activeOrder); } catch (e) { return []; } }
  function sumDiscount(o) { return num(o.discount) + num(o.loyaltyDiscount); }
  function expensesIn(a, b) {
    var tot = 0, byDay = {};
    try { Object.keys(window.APP.expenses || {}).forEach(function (k) {
      var d = new Date(k + 'T12:00:00'); if (isNaN(d) || d < a || d >= b) return;
      var s = (window.APP.expenses[k] || []).reduce(function (x, e) { return x + num(e.amount); }, 0); byDay[k] = s; tot += s;
    }); } catch (e) {}
    return { total: tot, byDay: byDay };
  }

  // ── aggregation ────────────────────────────────────────────
  function aggregate(list, a, b) {
    var r = { orders: list.length, sales: 0, discount: 0, online: 0, onlineSales: 0, items: {}, itemsQty: {}, cats: {}, types: {}, pay: {}, staff: {}, source: {}, hours: new Array(24).fill(0), hourSales: new Array(24).fill(0), heat: [], trend: {}, vipOrders: 0, vipDiscount: 0, vip: {} };
    for (var i = 0; i < 7; i++) r.heat.push(new Array(24).fill(0));
    list.forEach(function (o) {
      var t = new Date(o.timestamp), total = num(o.total);
      r.sales += total; r.discount += sumDiscount(o);
      var h = t.getHours(), wd = (t.getDay() + 6) % 7;                 // Monday = 0
      r.hours[h]++; r.hourSales[h] += total; r.heat[wd][h]++;
      var day = ymd(t); r.trend[day] = r.trend[day] || { sales: 0, orders: 0, discount: 0 }; r.trend[day].sales += total; r.trend[day].orders++; r.trend[day].discount += sumDiscount(o);
      (o.items || []).forEach(function (it) {
        var line = num(it.price) * num(it.qty), nm = String(it.name || '?') + (it.size ? ' (' + it.size + ')' : '');
        r.items[nm] = (r.items[nm] || 0) + line; r.itemsQty[nm] = (r.itemsQty[nm] || 0) + num(it.qty);
        var c = it.category || 'Other'; r.cats[c] = (r.cats[c] || 0) + line;
      });
      var ty = o.orderType || 'Other'; r.types[ty] = (r.types[ty] || 0) + total;
      var txs = Array.isArray(o.paymentTransactions) && o.paymentTransactions.length ? o.paymentTransactions : (num(o.paid) > 0 ? [{ amount: o.paid, method: o.paymentMethod || 'Cash' }] : []);
      var got = 0; txs.forEach(function (x) { var m = x.method || 'Cash'; r.pay[m] = (r.pay[m] || 0) + num(x.amount); got += num(x.amount); });
      if (total - got > 0.5) r.pay['Unpaid / Pending'] = (r.pay['Unpaid / Pending'] || 0) + (total - got);
      var st = o.createdBy || 'Unknown'; r.staff[st] = r.staff[st] || { orders: 0, sales: 0 }; r.staff[st].orders++; r.staff[st].sales += total;
      var src = o.source === 'ONLINE' ? (o.orderType === 'Dine In' ? 'Table QR' : 'Online (Blogger)') : 'POS counter';
      r.source[src] = r.source[src] || { orders: 0, sales: 0 }; r.source[src].orders++; r.source[src].sales += total;
      if (o.source === 'ONLINE') { r.online++; r.onlineSales += total; }
      if (o.vipCard) { r.vipOrders++; r.vipDiscount += sumDiscount(o); r.vip[o.vipCard] = r.vip[o.vipCard] || { orders: 0, saved: 0 }; r.vip[o.vipCard].orders++; r.vip[o.vipCard].saved += sumDiscount(o); }
    });
    r.aov = r.orders ? r.sales / r.orders : 0;
    return r;
  }
  function sortedEntries(obj, valFn, limit) {
    return Object.keys(obj).map(function (k) { return [k, valFn ? valFn(obj[k]) : obj[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, limit || 999);
  }

  // ── SVG helpers ────────────────────────────────────────────
  function niceMax(m) { if (m <= 0) return 1; var p = Math.pow(10, Math.floor(Math.log(m) / Math.LN10)), n = m / p; var f = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10; return f * p; }
  function tip(t) { return ' data-tip="' + esc(t) + '"'; }

  function trendChart(points, wide) {
    var W = wide ? 1100 : 520, H = wide ? 270 : 230, L = 52, R = 14, T = 14, B = 34, iw = W - L - R, ih = H - T - B;
    if (!points.length) return empty();
    var max = niceMax(Math.max.apply(null, points.map(function (p) { return p.v; }).concat([1])));
    var n = points.length, step = n > 1 ? iw / (n - 1) : 0;
    var xy = points.map(function (p, i) { return [L + (n > 1 ? i * step : iw / 2), T + ih - (p.v / max) * ih]; });
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="an-svg">';
    for (var g = 0; g <= 4; g++) { var yy = T + ih - (g / 4) * ih; s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#e9edf2"/><text x="' + (L - 8) + '" y="' + (yy + 4) + '" text-anchor="end" class="an-ax">' + short(max * g / 4) + '</text>'; }
    var area = 'M' + xy[0][0] + ' ' + (T + ih) + ' L' + xy.map(function (p) { return p[0] + ' ' + p[1]; }).join(' L') + ' L' + xy[n - 1][0] + ' ' + (T + ih) + ' Z';
    s += '<defs><linearGradient id="anGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#e67e22" stop-opacity=".45"/><stop offset="100%" stop-color="#e67e22" stop-opacity=".02"/></linearGradient></defs>';
    s += '<path d="' + area + '" fill="url(#anGrad)"/><polyline fill="none" stroke="#e67e22" stroke-width="2.5" stroke-linejoin="round" points="' + xy.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + '"/>';
    var every = Math.ceil(n / 8);
    points.forEach(function (p, i) {
      s += '<circle cx="' + xy[i][0] + '" cy="' + xy[i][1] + '" r="' + (n > 40 ? 2 : 4) + '" fill="#fff" stroke="#e67e22" stroke-width="2"' + tip(p.label + ' — ' + rs(p.v) + (p.extra ? ' · ' + p.extra : '')) + '/>';
      if (i % every === 0 || i === n - 1) s += '<text x="' + xy[i][0] + '" y="' + (H - 12) + '" text-anchor="middle" class="an-ax">' + esc(p.short) + '</text>';
    });
    return s + '</svg>';
  }

  function barChart(vals, labels, color, fmt, tipFn) {
    var W = 520, H = 220, L = 40, R = 8, T = 12, B = 28, iw = W - L - R, ih = H - T - B, n = vals.length;
    var max = niceMax(Math.max.apply(null, vals.concat([1]))), bw = iw / n;
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="an-svg">';
    for (var g = 0; g <= 4; g++) { var yy = T + ih - (g / 4) * ih; s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#e9edf2"/><text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end" class="an-ax">' + short(max * g / 4) + '</text>'; }
    var peak = vals.indexOf(Math.max.apply(null, vals));
    vals.forEach(function (v, i) {
      var h = (v / max) * ih, x = L + i * bw + bw * 0.14;
      s += '<rect x="' + x + '" y="' + (T + ih - h) + '" width="' + bw * 0.72 + '" height="' + Math.max(h, v > 0 ? 2 : 0) + '" rx="3" fill="' + (i === peak && v > 0 ? '#c0392b' : color) + '"' + tip(tipFn ? tipFn(i, v) : labels[i] + ': ' + (fmt ? fmt(v) : v)) + '/>';
      if (n <= 14 || i % 2 === 0) s += '<text x="' + (L + i * bw + bw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" class="an-ax">' + esc(labels[i]) + '</text>';
    });
    return s + '</svg>';
  }

  function hbars(entries, fmt, colorFn) {
    if (!entries.length) return empty();
    var max = Math.max.apply(null, entries.map(function (e) { return e[1]; }).concat([1])), rows = entries.map(function (e, i) {
      return '<div class="an-hrow"' + tip(e[0] + ' — ' + fmt(e[1])) + '><span class="an-hl" title="' + esc(e[0]) + '">' + esc(e[0]) + '</span><div class="an-hb"><i style="width:' + Math.max(2, e[1] / max * 100) + '%;background:' + (colorFn ? colorFn(i) : PALETTE[i % PALETTE.length]) + '"></i></div><b>' + fmt(e[1]) + '</b></div>';
    });
    return '<div class="an-h">' + rows.join('') + '</div>';
  }

  function donut(entries, fmt) {
    var total = entries.reduce(function (s, e) { return s + e[1]; }, 0);
    if (total <= 0) return empty();
    var R = 70, C = 2 * Math.PI * R, off = 0, s = '<div class="an-donut"><svg viewBox="0 0 200 200" class="an-svg" style="max-width:190px"><g transform="rotate(-90 100 100)">';
    entries.forEach(function (e, i) {
      var len = e[1] / total * C;
      s += '<circle cx="100" cy="100" r="' + R + '" fill="none" stroke="' + PALETTE[i % PALETTE.length] + '" stroke-width="30" stroke-dasharray="' + len + ' ' + (C - len) + '" stroke-dashoffset="' + (-off) + '"' + tip(e[0] + ' — ' + fmt(e[1]) + ' (' + (e[1] / total * 100).toFixed(1) + '%)') + '/>';
      off += len;
    });
    s += '</g><text x="100" y="96" text-anchor="middle" style="font-size:12px;fill:#6a7a8a">Total</text><text x="100" y="116" text-anchor="middle" style="font-size:15px;font-weight:800;fill:#1e2a3a">' + short(total) + '</text></svg><div class="an-leg">';
    entries.forEach(function (e, i) { s += '<div><i style="background:' + PALETTE[i % PALETTE.length] + '"></i><span>' + esc(e[0]) + '</span><b>' + (e[1] / total * 100).toFixed(0) + '%</b></div>'; });
    return s + '</div></div>';
  }

  function heatmap(heat) {
    var max = 1; heat.forEach(function (r) { r.forEach(function (v) { if (v > max) max = v; }); });
    var days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], s = '<div class="an-heat"><div></div>';
    for (var h = 0; h < 24; h++) s += '<div class="an-hh">' + (h % 3 === 0 ? h : '') + '</div>';
    heat.forEach(function (row, d) {
      s += '<div class="an-hd">' + days[d] + '</div>';
      row.forEach(function (v, h2) { var a = v / max; s += '<div class="an-hc" style="background:' + (v ? 'rgba(230,126,34,' + (0.15 + a * 0.85).toFixed(2) + ')' : '#f1f4f8') + '"' + tip(days[d] + ' ' + pad(h2) + ':00 — ' + v + ' order' + (v === 1 ? '' : 's')) + '></div>'; });
    });
    return s + '</div>';
  }

  function pairedBars(rows) {          // sales vs expenses per day
    if (!rows.length) return empty();
    var W = 1100, H = 260, L = 52, R = 8, T = 12, B = 30, iw = W - L - R, ih = H - T - B, n = rows.length;
    var max = niceMax(Math.max.apply(null, rows.map(function (r) { return Math.max(r.sales, r.exp); }).concat([1]))), bw = iw / n;
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="an-svg">';
    for (var g = 0; g <= 4; g++) { var yy = T + ih - (g / 4) * ih; s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="#e9edf2"/><text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end" class="an-ax">' + short(max * g / 4) + '</text>'; }
    var every = Math.ceil(n / 10);
    rows.forEach(function (r, i) {
      var x = L + i * bw, h1 = r.sales / max * ih, h2 = r.exp / max * ih, w = bw * 0.36;
      s += '<rect x="' + (x + bw * 0.1) + '" y="' + (T + ih - h1) + '" width="' + w + '" height="' + h1 + '" rx="2" fill="#27ae60"' + tip(r.label + ' — Sales ' + rs(r.sales) + ' · Expenses ' + rs(r.exp) + ' · Net ' + rs(r.sales - r.exp)) + '/>';
      s += '<rect x="' + (x + bw * 0.1 + w + 2) + '" y="' + (T + ih - h2) + '" width="' + w + '" height="' + h2 + '" rx="2" fill="#e74c3c"' + tip(r.label + ' — Expenses ' + rs(r.exp)) + '/>';
      if (i % every === 0) s += '<text x="' + (x + bw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" class="an-ax">' + esc(r.short) + '</text>';
    });
    return s + '<g transform="translate(' + (L + 8) + ',2)"><rect width="10" height="10" fill="#27ae60"/><text x="14" y="9" class="an-ax">Sales</text><rect x="62" width="10" height="10" fill="#e74c3c"/><text x="76" y="9" class="an-ax">Expenses</text></g></svg>';
  }
  function empty() { return '<div class="an-empty">Is period mein koi data nahi</div>'; }

  // ── page ───────────────────────────────────────────────────
  function delta(cur, prev, invert) {
    if (!prev && !cur) return '<span class="an-d flat">—</span>';
    if (!prev) return '<span class="an-d up">new</span>';
    var p = (cur - prev) / Math.abs(prev) * 100, good = invert ? p <= 0 : p >= 0;
    return '<span class="an-d ' + (good ? 'up' : 'down') + '">' + (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p).toFixed(1) + '%</span>';
  }
  function kpi(label, value, sub, color, icon) {
    return '<div class="an-kpi" style="border-top-color:' + color + '"><div class="an-kl"><i class="fas ' + icon + '" style="color:' + color + '"></i> ' + label + '</div><div class="an-kv">' + value + '</div><div class="an-ks">' + sub + '</div></div>';
  }

  function render() {
    if (!rootEl) return;
    var rg = range(), all = orders();
    var cur = all.filter(function (o) { return inRange(o, rg.from, rg.to); });
    var prv = all.filter(function (o) { return inRange(o, rg.prevFrom, rg.prevTo); });
    var A = aggregate(cur), P = aggregate(prv);
    var exp = expensesIn(rg.from, rg.to), expP = expensesIn(rg.prevFrom, rg.prevTo);
    var net = A.sales - exp.total, netP = P.sales - expP.total;
    var bestHour = A.hours.indexOf(Math.max.apply(null, A.hours));

    // trend points (hourly for one day, otherwise daily)
    var points = [];
    if (rg.days <= 1) {
      for (var h = 0; h < 24; h++) points.push({ v: A.hourSales[h], label: pad(h) + ':00', short: pad(h), extra: A.hours[h] + ' orders' });
    } else {
      for (var d = 0; d < rg.days && d < 400; d++) { var day = addDays(rg.from, d), key = ymd(day), t = A.trend[key] || { sales: 0, orders: 0 };
        points.push({ v: t.sales, label: day.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }), short: pad(day.getDate()) + '/' + pad(day.getMonth() + 1), extra: t.orders + ' orders' }); }
    }
    var money = function (v) { return rs(v); };
    var days = [];
    for (var k = 0; k < Math.min(rg.days, 62); k++) { var dd = addDays(rg.from, k), kk = ymd(dd); days.push({ label: dd.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), short: pad(dd.getDate()), sales: (A.trend[kk] || { sales: 0 }).sales, exp: exp.byDay[kk] || 0 });}
    var hourLabels = []; for (var hh = 0; hh < 24; hh++) hourLabels.push(String(hh));
    var itemEntries = state.itemMode === 'qty' ? sortedEntries(A.itemsQty, null, 10) : sortedEntries(A.items, null, 10);
    var staffEntries = sortedEntries(A.staff, function (v) { return v.sales; }, 8).map(function (e) { return [e[0] + ' (' + A.staff[e[0]].orders + ')', e[1]]; });
    var srcEntries = sortedEntries(A.source, function (v) { return v.sales; });
    var vipTop = sortedEntries(A.vip, function (v) { return v.saved; }, 5);
    var onlineShare = A.orders ? (A.online / A.orders * 100) : 0;

    var label = rg.days <= 1 ? 'Hourly sales' : 'Daily sales';
    rootEl.querySelector('#anBody').innerHTML =
      '<div class="an-kpis">' +
        kpi('Net Sales', rs(A.sales), delta(A.sales, P.sales) + ' <small>vs previous ' + rg.days + 'd</small>', '#e67e22', 'fa-sack-dollar') +
        kpi('Orders', A.orders, delta(A.orders, P.orders) + ' <small>peak hour ' + (A.orders ? pad(bestHour) + ':00' : '—') + '</small>', '#2980b9', 'fa-receipt') +
        kpi('Average Order', rs(A.aov), delta(A.aov, P.aov), '#27ae60', 'fa-chart-simple') +
        kpi('Discounts Given', rs(A.discount), delta(A.discount, P.discount, true) + ' <small>' + A.vipOrders + ' VIP orders</small>', '#8e44ad', 'fa-percent') +
        kpi('Online + Table QR', A.online + ' <small style="font-size:.6em">(' + onlineShare.toFixed(0) + '%)</small>', rs(A.onlineSales), '#16a085', 'fa-qrcode') +
        kpi('After Expenses', rs(net), delta(net, netP) + ' <small>expenses ' + rs(exp.total) + '</small>', net >= 0 ? '#27ae60' : '#e74c3c', 'fa-scale-balanced') +
      '</div>' +
      '<div class="an-grid">' +
        card('fa-chart-line', label, trendChart(points, true), 'an-wide') +
        card('fa-clock', 'Busiest hours (orders)', barChart(A.hours, hourLabels, '#2980b9', null, function (i, v) { return pad(i) + ':00 — ' + v + ' orders · ' + rs(A.hourSales[i]); })) +
        card('fa-table-cells', 'Week heat-map (orders)', heatmap(A.heat)) +
        card('fa-layer-group', 'Category sales', donut(sortedEntries(A.cats, null, 8), money)) +
        card('fa-bag-shopping', 'Order types', donut(sortedEntries(A.types, null, 6), money)) +
        card('fa-wallet', 'Payment methods (received)', donut(sortedEntries(A.pay, null, 6), money)) +
        card('fa-globe', 'Where orders come from', hbars(srcEntries, money), '', '') +
        card('fa-ranking-star', 'Top items <span class="an-tog"><button data-im="revenue" class="' + (state.itemMode === 'revenue' ? 'on' : '') + '">Rs.</button><button data-im="qty" class="' + (state.itemMode === 'qty' ? 'on' : '') + '">Qty</button></span>', hbars(itemEntries, state.itemMode === 'qty' ? function (v) { return String(v); } : money), 'an-wide') +
        card('fa-user-tie', 'Staff performance (sales · orders)', hbars(staffEntries, money)) +
        card('fa-crown', 'VIP cards — top savings', vipTop.length ? hbars(vipTop, money) : '<div class="an-empty">Is period mein koi VIP card use nahi hua</div>') +
        card('fa-scale-balanced', 'Sales vs Expenses', pairedBars(days), 'an-wide') +
      '</div>';
    lastSig = signature();
  }
  function card(icon, title, body, cls) { return '<div class="an-card ' + (cls || '') + '"><h3><i class="fas ' + icon + '"></i> ' + title + '</h3>' + body + '</div>'; }

  function signature() { try { var o = window.APP.orders || []; return o.length + ':' + (o.length ? (o[o.length - 1].id + o[o.length - 1].status + o[o.length - 1].total) : '') + ':' + state.period + state.from + state.to + state.itemMode; } catch (e) { return ''; } }

  function exportCsv() {
    var rg = range(), A = aggregate(orders().filter(function (o) { return inRange(o, rg.from, rg.to); })), exp = expensesIn(rg.from, rg.to);
    var lines = ['Date,Orders,Sales,Discount,Expenses,Net'];
    for (var d = 0; d < rg.days && d < 400; d++) { var k = ymd(addDays(rg.from, d)), t = A.trend[k] || { sales: 0, orders: 0, discount: 0 }, e = exp.byDay[k] || 0; lines.push([k, t.orders, Math.round(t.sales), Math.round(t.discount), Math.round(e), Math.round(t.sales - e)].join(',')); }
    var blob = new Blob([lines.join('\n')], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'analytics-' + ymd(rg.from) + '_to_' + ymd(addDays(rg.to, -1)) + '.csv'; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function printPage() {
    var w = window.open('', '_blank', 'width=1000,height=800'); if (!w) return;
    var css = document.getElementById('smAnalyticsStyle').textContent;
    w.document.open(); w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Analytics</title><style>' + css + 'body{font-family:Arial,sans-serif;padding:14px}.an-bar,.an-tog{display:none}@page{margin:8mm}</style></head><body><h2>SM Food\'s — Analytics (' + esc(rootEl.querySelector('#anRange').textContent) + ')</h2>' + rootEl.querySelector('#anBody').innerHTML + '<script>window.onload=function(){setTimeout(function(){window.print();},300)};<\/script></body></html>'); w.document.close();
  }

  function injectStyle() {
    if ($('smAnalyticsStyle')) return;
    var st = document.createElement('style'); st.id = 'smAnalyticsStyle';
    st.textContent = '' +
      '.an-bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:14px}.an-bar button{border:1px solid var(--border,#e9edf2);background:#fff;border-radius:50px;padding:7px 14px;font-weight:700;font-size:.82rem;cursor:pointer;color:var(--text,#1e2a3a)}' +
      '.an-bar button.on{background:var(--accent,#e67e22);border-color:var(--accent,#e67e22);color:#fff}.an-bar input[type=date]{padding:6px 8px;border:1px solid var(--border,#e9edf2);border-radius:8px}' +
      '.an-range{font-weight:700;color:var(--muted,#6a7a8a);font-size:.85rem;margin-left:auto}' +
      '.an-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:14px}' +
      '.an-kpi{background:#fff;border:1px solid var(--border,#e9edf2);border-top:4px solid;border-radius:14px;padding:12px 14px}.an-kl{font-size:.74rem;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:var(--muted,#6a7a8a)}' +
      '.an-kv{font-size:1.45rem;font-weight:900;margin:4px 0;color:var(--text,#1e2a3a)}.an-ks{font-size:.8rem;color:var(--muted,#6a7a8a)}.an-ks small{opacity:.85}' +
      '.an-d{font-weight:800}.an-d.up{color:#1e8449}.an-d.down{color:#c0392b}.an-d.flat{color:#95a5a6}' +
      '.an-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:12px}.an-card{background:#fff;border:1px solid var(--border,#e9edf2);border-radius:14px;padding:14px;min-width:0}.an-card.an-wide{grid-column:1/-1}' +
      '.an-card h3{margin:0 0 10px;font-size:.95rem;display:flex;align-items:center;gap:8px}.an-card h3 i{color:var(--accent,#e67e22)}' +
      '.an-svg{width:100%;height:auto;display:block}.an-ax{font-size:11px;fill:#6a7a8a}.an-svg [data-tip]{cursor:pointer}.an-svg rect[data-tip]:hover{opacity:.8}' +
      '.an-h{display:flex;flex-direction:column;gap:7px}.an-hrow{display:grid;grid-template-columns:minmax(90px,34%) 1fr auto;gap:8px;align-items:center;font-size:.82rem}.an-hl{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.an-hb{background:#f1f4f8;border-radius:50px;height:12px;overflow:hidden}.an-hb i{display:block;height:100%;border-radius:50px}' +
      '.an-donut{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.an-leg{flex:1;min-width:130px;display:flex;flex-direction:column;gap:5px;font-size:.82rem}.an-leg div{display:flex;align-items:center;gap:7px}.an-leg i{width:11px;height:11px;border-radius:3px;flex:none}.an-leg span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.an-heat{display:grid;grid-template-columns:34px repeat(24,1fr);gap:2px;font-size:.62rem;align-items:center}.an-hh{text-align:center;color:#6a7a8a}.an-hd{color:#6a7a8a;font-weight:700}.an-hc{height:20px;border-radius:3px}' +
      '.an-empty{padding:30px 10px;text-align:center;color:#95a5a6;font-size:.88rem}' +
      '.an-tog{margin-left:auto;display:inline-flex;gap:0}.an-tog button{border:1px solid var(--border,#e9edf2);background:#fff;padding:3px 10px;font-size:.75rem;cursor:pointer}.an-tog button:first-child{border-radius:8px 0 0 8px}.an-tog button:last-child{border-radius:0 8px 8px 0}.an-tog button.on{background:var(--accent,#e67e22);color:#fff;border-color:var(--accent,#e67e22)}' +
      '#anTip{position:fixed;z-index:100010;pointer-events:none;background:#2b1b14;color:#fff;padding:6px 10px;border-radius:8px;font-size:.78rem;max-width:260px;display:none;box-shadow:0 6px 18px rgba(0,0,0,.3)}';
    document.head.appendChild(st);
  }

  function build() {
    if (rootEl || $('pageAnalytics')) return;
    var content = document.querySelector('.content'); if (!content) return;
    injectStyle();
    var page = document.createElement('div'); page.id = 'pageAnalytics'; page.className = 'page';
    page.innerHTML = '<div class="page-header"><h1><i class="fas fa-chart-line"></i> Analytics</h1><div class="actions"><button class="btn btn-outline" id="anCsv"><i class="fas fa-file-csv"></i> CSV</button><button class="btn btn-primary" id="anPrint"><i class="fas fa-print"></i> Print</button></div></div>' +
      '<div class="an-bar" id="anBar">' +
        '<button data-p="today">Today</button><button data-p="yesterday">Yesterday</button><button data-p="7d" class="on">7 Days</button><button data-p="30d">30 Days</button><button data-p="month">This Month</button><button data-p="custom">Custom</button>' +
        '<span id="anCustom" style="display:none;gap:6px;align-items:center;"><input type="date" id="anFrom"> → <input type="date" id="anTo"></span><span class="an-range" id="anRange"></span></div>' +
      '<div id="anBody"></div><div id="anTip"></div>';
    content.appendChild(page); rootEl = page;

    var nav = document.querySelector('.sidebar-nav');
    if (nav && !nav.querySelector('[data-page="pageAnalytics"]')) {
      var b = document.createElement('button'); b.className = 'nav-item'; b.dataset.page = 'pageAnalytics'; b.dataset.tooltip = 'Analytics';
      b.innerHTML = '<i class="fas fa-chart-line"></i><span class="nav-label">Analytics</span>';
      var after = nav.querySelector('[data-page="pageReports"]'); if (after && after.nextSibling) nav.insertBefore(b, after.nextSibling); else nav.appendChild(b);
    }
    page.querySelector('#anBar').addEventListener('click', function (e) {
      var t = e.target; while (t && t !== page && !(t.getAttribute && t.getAttribute('data-p'))) t = t.parentNode;
      if (!t || t === page) return;
      state.period = t.getAttribute('data-p');
      [].forEach.call(page.querySelectorAll('#anBar [data-p]'), function (x) { x.classList.toggle('on', x === t); });
      page.querySelector('#anCustom').style.display = state.period === 'custom' ? 'inline-flex' : 'none';
      refresh();
    });
    page.querySelector('#anFrom').onchange = function () { state.from = this.value; refresh(); };
    page.querySelector('#anTo').onchange = function () { state.to = this.value; refresh(); };
    page.querySelector('#anCsv').onclick = exportCsv; page.querySelector('#anPrint').onclick = printPage;
    page.addEventListener('click', function (e) { var t = e.target; if (t && t.getAttribute && t.getAttribute('data-im')) { state.itemMode = t.getAttribute('data-im'); refresh(); } });
    // tooltip
    var tipEl = page.querySelector('#anTip');
    page.addEventListener('mousemove', function (e) {
      var t = e.target.closest ? e.target.closest('[data-tip]') : null;
      if (!t) { tipEl.style.display = 'none'; return; }
      tipEl.textContent = t.getAttribute('data-tip'); tipEl.style.display = 'block';
      tipEl.style.left = Math.min(window.innerWidth - 270, e.clientX + 14) + 'px'; tipEl.style.top = (e.clientY + 14) + 'px';
    });
    page.addEventListener('mouseleave', function () { tipEl.style.display = 'none'; });

    try { new MutationObserver(function () { if (page.classList.contains('active')) { refresh(); startTimer(); } else stopTimer(); }).observe(page, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
  }
  function refresh() {
    if (!rootEl) return;
    var rg = range();
    rootEl.querySelector('#anRange').textContent = rg.days <= 1 ? rg.from.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' }) : ymd(rg.from) + '  →  ' + ymd(addDays(rg.to, -1));
    render();
  }
  function startTimer() { if (timer) return; timer = setInterval(function () { if (rootEl && rootEl.classList.contains('active') && signature() !== lastSig) refresh(); }, 15000); }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  // The old Reports charts need Chart.js from the internet. Offline they stay empty → point to this page instead.
  function chartFallback() {
    if (window.Chart) return;
    ['salesChart', 'categoryChart'].forEach(function (id) {
      var c = $(id); if (!c || !c.parentNode) return;
      c.parentNode.innerHTML = '<div class="an-empty">Internet na hone se ye chart load nahi hua.<br><button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="document.querySelector(\'.nav-item[data-page=pageAnalytics]\').click()">Analytics page kholein (offline kaam karta hai)</button></div>';
    });
  }
  function boot() { build(); setTimeout(chartFallback, 2500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.SM_ANALYTICS = { refresh: refresh, _aggregate: aggregate, _range: range };
})(window);
