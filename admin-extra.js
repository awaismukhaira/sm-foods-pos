(function (window) {
  'use strict';
  if (String(window.SM_ROLE || '').toLowerCase() !== 'admin') return;

  const APP = window.APP;
  if (!APP) { console.error('admin-extra: APP not loaded'); return; }

  var C = null; // SMCALC, resolved lazily
  function calc() { return (C = C || window.SMCALC); }

  function esc(s) { return window.escapeHtml ? window.escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s); }
  function rs(n) { return calc() ? calc().rs(n) : ('Rs ' + (Math.round((Number(n) || 0) * 100) / 100)); }
  function fmtDt(s) { try { return s ? new Date(s).toLocaleString() : '-'; } catch (e) { return String(s || '-'); } }

  // ---------------------------------------------------------------
  // Shared filter bar helpers
  // ---------------------------------------------------------------
  function readFilter(prefix) {
    const g = id => document.getElementById(prefix + id);
    const fromD = g('From')?.value, toD = g('To')?.value;
    return {
      from: fromD ? new Date(fromD + 'T00:00:00').toISOString() : null,
      to: toD ? new Date(toD + 'T23:59:59').toISOString() : null,
      employee: (g('Employee')?.value || '').trim(),
      orderType: g('OrderType')?.value || 'all',
      action: g('Action')?.value || 'all'
    };
  }
  function resetFilterAndRun(prefix, renderer) {
    ['From', 'To', 'Employee', 'OrderType', 'Action'].forEach(id => { const el = document.getElementById(prefix + id); if (el) el.value = el.tagName === 'SELECT' ? 'all' : ''; });
    renderer();
  }

  // ---------------------------------------------------------------
  // DELETED ORDERS
  // ---------------------------------------------------------------
  function renderDeletedOrders() {
    const el = document.getElementById('deletedOrdersBody');
    if (!el) return;
    const f = readFilter('do');
    let rows = (APP.deletedOrders || []).slice();
    if (f.from || f.to) rows = rows.filter(d => calc().inRange(d.deletedAt, f.from, f.to));
    if (f.employee) rows = rows.filter(d => calc().nameMatches(d.deletedBy, f.employee));
    if (f.orderType !== 'all') rows = rows.filter(d => calc().norm((d.snapshot || {}).orderType) === calc().norm(f.orderType));
    rows.sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt));

    if (!rows.length) { el.innerHTML = '<div class="empty-state"><i class="fas fa-trash-can"></i><h4>No deleted orders found</h4></div>'; return; }
    el.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Order#</th><th>Deleted At</th><th>By</th><th>Reason</th><th>Status</th><th>Total</th><th></th></tr></thead><tbody>' +
      rows.map((d, i) => {
        const badge = d.deletedByRole === 'admin' ? 'badge-danger' : (d.deletedByRole === 'cashier' ? 'badge-warning' : 'badge-info');
        const tag = d.deletedByRole === 'admin' ? 'DELETED BY ADMIN' : (d.deletedByRole === 'cashier' ? 'DELETED BY CASHIER' : 'DELETED');
        return '<tr><td><b>' + esc(d.orderId) + '</b></td><td class="fs-sm">' + fmtDt(d.deletedAt) + '</td>' +
          '<td>' + esc(d.deletedBy) + '<br><span class="badge ' + badge + ' fs-xs">' + tag + '</span></td>' +
          '<td class="fs-sm">' + esc(d.reason || '-') + '</td><td>' + esc(d.originalStatus || '-') + '</td><td><b>' + rs(d.total) + '</b></td>' +
          '<td><button class="btn btn-outline btn-sm" onclick="SM_ADMIN.openDeletedOrder(' + i + ')"><i class="fas fa-eye"></i></button></td></tr>';
      }).join('') + '</tbody></table></div>';
    window.__deletedRowsRendered = rows;
  }

  function openDeletedOrder(i) {
    const d = (window.__deletedRowsRendered || APP.deletedOrders || [])[i];
    if (!d) return;
    const s = d.snapshot || {};
    let txt = 'DELETED ORDER — ' + d.orderId + '\n';
    txt += (d.deletedByRole === 'admin' ? 'DELETED BY ADMIN' : 'DELETED BY CASHIER') + (d.approvedBy ? ' (approved by ' + d.approvedBy + ')' : '') + '\n\n';
    txt += 'Deleted at: ' + fmtDt(d.deletedAt) + '\nDeleted by: ' + d.deletedBy + ' (' + d.deletedByRole + ')\nReason: ' + (d.reason || '-') + '\n';
    txt += 'Original order created: ' + fmtDt(d.orderCreatedAt) + '\nOriginal status: ' + d.originalStatus + '\nOrder type: ' + (s.orderType || d.orderType || '-') + '\n';
    txt += 'Customer: ' + (s.customer || d.customer || '-') + '\nPhone: ' + (s.phone || d.phone || '-') + '\n\nITEMS:\n';
    (s.items || []).forEach(it => { txt += (it.qty || 0) + 'x ' + it.name + (it.size ? ' (' + it.size + ')' : '') + ' @ ' + rs(it.price) + ' = ' + rs((it.qty || 0) * (it.price || 0)) + '\n'; });
    txt += '\nSubtotal: ' + rs(s.subtotal) + '\nDiscount: ' + rs(s.discount) + '\nTax: ' + rs(s.tax) + '\nDelivery: ' + rs(s.deliveryCharge) + '\nGRAND TOTAL: ' + rs(d.total) + '\n';
    txt += 'Received: ' + rs(d.paid) + '\nRemaining at time of deletion: ' + rs(d.remaining) + '\n';
    showTextModal('Deleted Order ' + d.orderId, txt);
  }

  // ---------------------------------------------------------------
  // EDIT HISTORY
  // ---------------------------------------------------------------
  function renderEditHistory() {
    const el = document.getElementById('editHistoryBody');
    if (!el) return;
    const f = readFilter('eh');
    let rows = (APP.editHistory || []).slice();
    if (f.from || f.to) rows = rows.filter(e => calc().inRange(e.at, f.from, f.to));
    if (f.employee) rows = rows.filter(e => calc().nameMatches(e.actorName, f.employee));
    rows.sort((a, b) => new Date(b.at) - new Date(a.at));
    if (!rows.length) { el.innerHTML = '<div class="empty-state"><i class="fas fa-pen"></i><h4>No edits found</h4></div>'; return; }
    el.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Order#</th><th>At</th><th>By</th><th>Reason</th><th>Changes</th><th></th></tr></thead><tbody>' +
      rows.map((e, i) => {
        const tag = e.actorRole === 'cashier' ? '<span class="badge badge-warning fs-xs">EDITED BY CASHIER</span>' : (e.actorRole === 'admin' ? '<span class="badge badge-info fs-xs">EDITED BY ADMIN</span>' : '');
        const ch = (e.changes || []).map(c => c.text).slice(0, 3).join('; ') + ((e.changes || []).length > 3 ? ' …' : '');
        return '<tr><td><b>' + esc(e.orderId) + '</b></td><td class="fs-sm">' + fmtDt(e.at) + '</td><td>' + esc(e.actorName) + '<br>' + tag + '</td>' +
          '<td class="fs-sm">' + esc(e.reason || '-') + '</td><td class="fs-sm">' + esc(ch || '-') + '</td>' +
          '<td><button class="btn btn-outline btn-sm" onclick="SM_ADMIN.openEditRecord(' + i + ')"><i class="fas fa-eye"></i></button></td></tr>';
      }).join('') + '</tbody></table></div>';
    window.__editRowsRendered = rows;
  }

  function openEditRecord(i) {
    const e = (window.__editRowsRendered || APP.editHistory || [])[i];
    if (!e) return;
    const g = calc().groupChanges(e.changes || []);
    let txt = 'ORDER EDITED — ' + e.orderId + '\n' + fmtDt(e.at) + ' by ' + e.actorName + ' (' + e.actorRole + ')\nReason: ' + (e.reason || '-') + '\n\n';
    if (g.added.length) { txt += 'ADDED:\n'; g.added.forEach(c => txt += '  + ' + c.text + '\n'); }
    if (g.removed.length) { txt += 'REMOVED:\n'; g.removed.forEach(c => txt += '  - ' + c.text + '\n'); }
    if (g.modified.length) { txt += 'MODIFIED:\n'; g.modified.forEach(c => txt += '  ~ ' + c.text + '\n'); }
    if (!e.changes || !e.changes.length) txt += '(no field-level changes recorded)\n';
    showTextModal('Edit — ' + e.orderId, txt);
  }

  // ---------------------------------------------------------------
  // FULL AUDIT LOG
  // ---------------------------------------------------------------
  function renderFullAuditLog() {
    const el = document.getElementById('fullAuditLogBody');
    if (!el) return;
    const f = readFilter('al');
    let rows = (APP.auditLog || []).slice();
    if (f.from || f.to) rows = rows.filter(a => calc().inRange(a.at, f.from, f.to));
    if (f.employee) rows = rows.filter(a => calc().nameMatches(a.actor, f.employee));
    if (f.action !== 'all') rows = rows.filter(a => calc().actionMatches(a.action, f.action));
    rows.sort((a, b) => new Date(b.at) - new Date(a.at));
    rows = rows.slice(0, 500);
    if (!rows.length) { el.innerHTML = '<div class="empty-state"><i class="fas fa-clipboard-list"></i><h4>No activity found</h4></div>'; return; }
    el.innerHTML = '<div class="table-wrap"><table><thead><tr><th>At</th><th>Operator</th><th>Action</th><th>Order</th><th>Details</th></tr></thead><tbody>' +
      rows.map((a, i) => '<tr class="audit-click-row" style="cursor:pointer" onclick="SM_ADMIN.openAuditRow(' + i + ')">' +
        '<td class="fs-sm">' + fmtDt(a.at) + '</td><td>' + esc(a.actor) + ' <span class="text-muted fs-xs">(' + esc(a.role || '-') + ')</span></td>' +
        '<td><span class="badge badge-info">' + esc(a.action) + '</span></td><td>' + esc(a.orderId || '-') + '</td>' +
        '<td class="fs-sm">' + esc((a.details || '').slice(0, 200)) + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p class="text-muted fs-xs mt-8">Showing latest ' + rows.length + ' of ' + (APP.auditLog || []).length + ' events. This log is append-only from every dashboard screen — there is no button anywhere to edit or delete an entry.</p>';
    window.__auditRowsRendered = rows;
  }
  function openAuditRow(i) {
    const a = (window.__auditRowsRendered || APP.auditLog || [])[i];
    if (!a) return;
    let txt = 'AUDIT EVENT\n' + fmtDt(a.at) + '\nOperator: ' + a.actor + ' (' + (a.role || '-') + ')\nAction: ' + a.action + '\nOrder: ' + (a.orderId || '-') + '\n';
    if (a.reason) txt += 'Reason: ' + a.reason + '\n';
    if (a.details) txt += 'Details: ' + a.details + '\n';
    const snap = a.orderSnapshot;
    if (snap) {
      txt += '\n--- ORDER SNAPSHOT AT THIS EVENT ---\n';
      txt += 'Customer: ' + (snap.customer || '-') + ' | Type: ' + (snap.orderType || '-') + ' | Status: ' + (snap.status || '-') + '\n';
      (snap.items || []).forEach(it => txt += '  ' + (it.qty || 0) + 'x ' + it.name + ' = ' + rs((it.qty || 0) * (it.price || 0)) + '\n');
      txt += 'Total: ' + rs(snap.total) + ' | Received: ' + rs(snap.paid) + '\n';
    }
    showTextModal('Audit Event', txt);
  }

  // ---------------------------------------------------------------
  // SHIFT SUMMARY (financially correct, filterable)
  // ---------------------------------------------------------------
  function businessRanges_() {
    const c = calc();
    const now = new Date();
    const todayStr = now.getHours() < 4 ? new Date(now.getTime() - 86400000).toISOString().slice(0, 10) : now.toISOString().slice(0, 10);
    const yStr = new Date(new Date(todayStr).getTime() - 86400000).toISOString().slice(0, 10);
    const today = c.businessDayISO(todayStr);
    const yesterday = c.businessDayISO(yStr);
    const weekStart = new Date(new Date(todayStr).getTime() - 6 * 86400000).toISOString().slice(0, 10);
    const week = { from: c.businessDayISO(weekStart).from, to: today.to, label: 'last 7 days' };
    return { today: Object.assign({ label: 'today' }, today), yesterday: Object.assign({ label: 'yesterday' }, yesterday), week: week };
  }
  window.businessRanges_ = businessRanges_;

  function localDeletedForCalc_() {
    return (APP.deletedOrders || []).map(d => ({ orderId: d.orderId, deletedAt: d.deletedAt, deletedBy: d.deletedBy, deletedByRole: d.deletedByRole, reason: d.reason, total: d.total, paid: d.paid, snapshot: d.snapshot }));
  }
  function localEventsForCalc_() {
    return (APP.auditLog || []).map(a => ({ at: a.at, orderId: a.orderId, actorName: a.actor, actorRole: a.role, action: a.action, reason: a.reason, details: a.details }));
  }

  function renderShiftSummaryFull() {
    const el = document.getElementById('shiftSummaryFullBody');
    if (!el || !calc()) return;
    const f = readFilter('ss');
    const S = calc().summarize({ orders: APP.orders, deleted: localDeletedForCalc_(), events: localEventsForCalc_(), from: f.from, to: f.to,
      filters: { employee: f.employee, orderType: f.orderType, action: f.action } });

    el.innerHTML =
      '<div class="stat-grid">' +
        stat('Orders Created', S.ordersCreated) + stat('Active Orders', S.activeOrders) + stat('Deleted Orders', S.deletedOrders) +
        stat('Cancelled Orders', S.cancelledOrders) + stat('Edited Orders', S.editedOrders, S.editActions + ' edit action(s)') +
      '</div>' +
      '<div class="stat-grid mt-12">' +
        stat('Total Sales (active)', rs(S.grossSales)) + stat('Received', rs(S.receivedActive)) + stat('Pending Balance', rs(S.pending)) +
        stat('Refunds', rs(S.refundTotal), S.refundedOrders + ' order(s)') +
      '</div>' +
      '<div class="stat-grid mt-12">' +
        stat('Deleted Orders Amount', rs(S.deletedAmount), 'received on them: ' + rs(S.deletedReceived)) +
        stat('Cancelled Orders Amount', rs(S.cancelledAmount)) +
        stat('Delivery Charges Billed', rs(S.deliveryBilled)) + stat('Delivery Charges Collected', rs(S.deliveryCollected)) +
      '</div>' +
      '<div class="grid grid-2 mt-16">' +
        '<div class="card"><h3>Cash vs Account</h3><table class="simple-table"><tr><td>Cash</td><td><b>' + rs(S.payments.cash) + '</b></td></tr>' +
          '<tr><td>Card</td><td><b>' + rs(S.payments.card) + '</b></td></tr><tr><td>Online</td><td><b>' + rs(S.payments.online) + '</b></td></tr>' +
          '<tr><td>Account (Card+Online)</td><td><b>' + rs(S.payments.account) + '</b></td></tr>' +
          '<tr><td>Total Received</td><td><b>' + rs(S.payments.total) + '</b></td></tr><tr><td>Net Retained (after refunds)</td><td><b>' + rs(S.netRetained) + '</b></td></tr></table></div>' +
        '<div class="card"><h3>Orders Handled By Employee</h3><div class="table-wrap"><table><thead><tr><th>Employee</th><th>Role</th><th>Created</th><th>Edited</th><th>Cancelled</th><th>Deleted</th><th>Refunded</th></tr></thead><tbody>' +
          S.byEmployee.map(e => '<tr><td>' + esc(e.name) + '</td><td class="fs-xs">' + esc(e.role) + '</td><td>' + e.created + '</td><td>' + e.edited + '</td><td>' + e.cancelled + '</td><td>' + e.deleted + '</td><td>' + e.refunded + '</td></tr>').join('') +
          '</tbody></table></div></div>' +
      '</div>' +
      '<div class="card mt-16"><h3>Order Activity (who did what)</h3><div class="table-wrap"><table><thead><tr><th>Order#</th><th>Created</th><th>Edited</th><th>Cancelled By</th><th>Deleted By</th><th>Status</th></tr></thead><tbody>' +
        S.orderActivity.slice(0, 300).map(a => '<tr><td><b>' + esc(a.orderId) + '</b></td><td class="fs-sm">' + esc(a.createdBy) + '<br>' + fmtDt(a.createdAt) + '</td>' +
          '<td class="fs-sm">' + (a.edited.length ? a.edited.map(e => esc(e.by)).join(', ') : '-') + '</td><td class="fs-sm">' + esc(a.cancelledBy || '-') + '</td>' +
          '<td class="fs-sm">' + esc(a.deletedBy || '-') + '</td><td>' + esc(a.status) + '</td></tr>').join('') +
        '</tbody></table></div><p class="text-muted fs-xs mt-8">Showing up to 300 rows. Range: ' + (f.from ? fmtDt(f.from) : 'all time') + ' → ' + (f.to ? fmtDt(f.to) : 'now') + '.</p></div>';
  }
  function stat(label, value, sub) {
    return '<div class="stat-card"><div class="label">' + esc(label) + '</div><div class="value">' + esc(value) + '</div>' + (sub ? '<div class="fs-xs text-muted">' + esc(sub) + '</div>' : '') + '</div>';
  }

  // ---------------------------------------------------------------
  // CSV export
  // ---------------------------------------------------------------
  function toCsv(rows, headers) {
    const esc1 = v => { const s = String(v == null ? '' : v).replace(/"/g, '""'); return /[",\n]/.test(s) ? '"' + s + '"' : s; };
    return headers.map(h => esc1(h.label)).join(',') + '\n' + rows.map(r => headers.map(h => esc1(typeof h.get === 'function' ? h.get(r) : r[h.key])).join(',')).join('\n');
  }
  function downloadCsv(filename, csv) {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------------------------------------------------------------
  // Reports Generator additions
  // ---------------------------------------------------------------
  function extraReportTypes() {
    return [
      ['all_orders', 'All Orders'], ['deleted', 'Deleted Orders'], ['cancelled', 'Cancelled Orders'], ['edited', 'Edited Orders'],
      ['deleted_cashier', 'Orders Deleted by Cashier'], ['deleted_admin', 'Orders Deleted by Admin'],
      ['edited_cashier', 'Orders Edited by Cashier'], ['edited_admin', 'Orders Edited by Admin'],
      ['refunds', 'Refund History'], ['payments', 'Payment History'], ['pending', 'Pending Balances'],
      ['employee_activity', 'Employee Activity History'], ['audit', 'Full Audit Log'], ['shift_summary', 'Shift Summary']
    ];
  }
  function injectExtraReportUI() {
    const host = document.getElementById('customReportOutput');
    if (!host || document.getElementById('extraReportsCard')) return;
    const parent = host.closest('.card');
    if (!parent) return;
    const card = document.createElement('div'); card.className = 'card'; card.id = 'extraReportsCard';
    card.innerHTML = '<h3><i class="fas fa-list-check"></i> Order History Reports</h3>' +
      '<p class="text-muted fs-sm mb-12">Deleted / cancelled / edited orders, refunds, payments, pending balances, employee activity, the full audit log, and shift summary — filterable and exportable as CSV.</p>' +
      '<div class="report-filter-grid">' +
      '<div class="rp-field" style="grid-column:1/-1;"><label>Report Type</label><select id="erType">' + extraReportTypes().map(t => '<option value="' + t[0] + '">' + t[1] + '</option>').join('') + '</select></div>' +
      '<div class="rp-field"><label>From</label><input id="erFrom" type="date"></div>' +
      '<div class="rp-field"><label>To</label><input id="erTo" type="date"></div>' +
      '<div class="rp-field"><label>Employee</label><input id="erEmployee" type="text" placeholder="Name contains…"></div>' +
      '<div class="rp-field"><label>Order ID</label><input id="erOrderId" type="text" placeholder="ORD-1234"></div>' +
      '</div><div class="report-filter-actions">' +
      '<button class="btn btn-primary" onclick="SM_ADMIN.runExtraReport()"><i class="fas fa-chart-line"></i> Generate</button>' +
      '<button class="btn btn-outline" onclick="SM_ADMIN.exportExtraReport()"><i class="fas fa-file-csv"></i> Export CSV</button>' +
      '<button class="btn btn-outline" onclick="window.print()"><i class="fas fa-print"></i> Print</button>' +
      '</div><div id="erOutput" class="mt-16"></div>';
    parent.parentElement.insertBefore(card, parent.nextSibling);
  }
  var lastExtraReport = { rows: [], headers: [], title: '' };
  function extraReportFilter() {
    const g = id => document.getElementById(id)?.value || '';
    const fromD = g('erFrom'), toD = g('erTo');
    return { type: g('erType') || 'all_orders', from: fromD ? new Date(fromD + 'T00:00:00').toISOString() : null,
      to: toD ? new Date(toD + 'T23:59:59').toISOString() : null, employee: g('erEmployee').trim(), orderId: g('erOrderId').trim().toUpperCase() };
  }
  function runExtraReport() {
    if (!calc()) return;
    const c = calc();
    const f = extraReportFilter();
    const out = document.getElementById('erOutput');
    const inR = at => c.inRange(at, f.from, f.to);
    const empOk = name => !f.employee || c.nameMatches(name, f.employee);
    const idOk = id => !f.orderId || String(id || '').toUpperCase().indexOf(f.orderId) >= 0;
    const H = { deleted: APP.deletedOrders || [], edits: APP.editHistory || [], audit: APP.auditLog || [] };
    let rows = [], headers = [], title = '';

    function orderRows(filterFn) { return APP.orders.filter(o => idOk(o.id) && filterFn(o)); }

    if (f.type === 'all_orders') {
      title = 'All Orders'; headers = [{ label: 'Order#', key: 'id' }, { label: 'Date', get: r => fmtDt(r.timestamp) }, { label: 'Customer', key: 'customer' },
        { label: 'Type', key: 'orderType' }, { label: 'Status', key: 'status' }, { label: 'Total', get: r => c.round2(r.total) }, { label: 'Paid', get: r => c.round2(r.paid) }];
      rows = orderRows(o => inR(o.timestamp) && empOk(c.creatorOf(o).name));
    } else if (f.type === 'deleted' || f.type === 'deleted_cashier' || f.type === 'deleted_admin') {
      title = f.type === 'deleted' ? 'Deleted Orders' : (f.type === 'deleted_cashier' ? 'Orders Deleted by Cashier' : 'Orders Deleted by Admin');
      headers = [{ label: 'Order#', key: 'orderId' }, { label: 'Deleted At', get: r => fmtDt(r.deletedAt) }, { label: 'By', key: 'deletedBy' }, { label: 'Role', key: 'deletedByRole' },
        { label: 'Reason', key: 'reason' }, { label: 'Total', get: r => c.round2(r.total) }, { label: 'Paid', get: r => c.round2(r.paid) }];
      rows = H.deleted.filter(d => idOk(d.orderId) && inR(d.deletedAt) && empOk(d.deletedBy) &&
        (f.type === 'deleted' || (f.type === 'deleted_cashier' && d.deletedByRole === 'cashier') || (f.type === 'deleted_admin' && d.deletedByRole === 'admin')));
    } else if (f.type === 'cancelled') {
      title = 'Cancelled Orders'; headers = [{ label: 'Order#', key: 'id' }, { label: 'Cancelled At', get: r => fmtDt(r.cancelledAt) }, { label: 'By', key: 'cancelledBy' },
        { label: 'Reason', key: 'cancelReason' }, { label: 'Total', get: r => c.round2(r.total) }];
      rows = orderRows(o => c.lc(o.status) === 'cancelled' && inR(o.cancelledAt || o.updatedAt) && empOk(o.cancelledBy));
    } else if (f.type === 'edited' || f.type === 'edited_cashier' || f.type === 'edited_admin') {
      title = f.type === 'edited' ? 'Edited Orders' : (f.type === 'edited_cashier' ? 'Orders Edited by Cashier' : 'Orders Edited by Admin');
      headers = [{ label: 'Order#', key: 'orderId' }, { label: 'At', get: r => fmtDt(r.at) }, { label: 'By', key: 'actorName' }, { label: 'Role', key: 'actorRole' },
        { label: 'Reason', key: 'reason' }, { label: 'Changes', get: r => (r.changes || []).map(x => x.text).join('; ') }];
      rows = H.edits.filter(e => idOk(e.orderId) && inR(e.at) && empOk(e.actorName) &&
        (f.type === 'edited' || (f.type === 'edited_cashier' && e.actorRole === 'cashier') || (f.type === 'edited_admin' && e.actorRole === 'admin')));
    } else if (f.type === 'refunds') {
      title = 'Refund History'; headers = [{ label: 'Order#', key: 'id' }, { label: 'Refunded At', get: r => fmtDt(r.refundAt) }, { label: 'By', key: 'refundBy' },
        { label: 'Requested By', key: 'refundRequestedBy' }, { label: 'Reason', key: 'refundReason' }, { label: 'Amount', get: r => c.round2(r.refundAmount) }];
      rows = orderRows(o => c.lc(o.status) === 'refunded' && inR(o.refundAt) && empOk(o.refundBy));
    } else if (f.type === 'payments') {
      title = 'Payment History'; headers = [{ label: 'Order#', key: 'order' }, { label: 'At', get: r => fmtDt(r.at) }, { label: 'Actor', key: 'actor' }, { label: 'Method', key: 'method' }, { label: 'Amount', get: r => c.round2(r.amount) }];
      rows = [];
      APP.orders.forEach(o => { if (!idOk(o.id)) return; c.txList(o).forEach(t => { if (inR(t.at || o.timestamp) && empOk(t.actor || c.creatorOf(o).name)) rows.push(Object.assign({ order: o.id }, t)); }); });
    } else if (f.type === 'pending') {
      title = 'Pending Balances'; headers = [{ label: 'Order#', key: 'id' }, { label: 'Date', get: r => fmtDt(r.timestamp) }, { label: 'Customer', key: 'customer' },
        { label: 'Total', get: r => c.round2(r.total) }, { label: 'Paid', get: r => c.round2(r.paid) }, { label: 'Remaining', get: r => c.remaining(r) }];
      rows = orderRows(o => c.isActive(o) && c.remaining(o) > 0 && empOk(c.creatorOf(o).name));
    } else if (f.type === 'employee_activity') {
      title = 'Employee Activity History'; headers = [{ label: 'At', get: r => fmtDt(r.at) }, { label: 'Employee', key: 'actor' }, { label: 'Role', key: 'role' },
        { label: 'Action', key: 'action' }, { label: 'Order', key: 'orderId' }, { label: 'Details', key: 'details' }];
      rows = H.audit.filter(a => idOk(a.orderId) && inR(a.at) && empOk(a.actor));
    } else if (f.type === 'audit') {
      title = 'Full Audit Log'; headers = [{ label: 'At', get: r => fmtDt(r.at) }, { label: 'Employee', key: 'actor' }, { label: 'Role', key: 'role' },
        { label: 'Action', key: 'action' }, { label: 'Order', key: 'orderId' }, { label: 'Reason', key: 'reason' }, { label: 'Details', key: 'details' }];
      rows = H.audit.filter(a => idOk(a.orderId) && inR(a.at) && empOk(a.actor));
    } else if (f.type === 'shift_summary') {
      title = 'Shift Summary'; headers = [{ label: 'Metric', key: 'k' }, { label: 'Value', key: 'v' }];
      const S = c.summarize({ orders: APP.orders, deleted: localDeletedForCalc_(), events: localEventsForCalc_(), from: f.from, to: f.to, filters: { employee: f.employee } });
      rows = [
        { k: 'Orders Created', v: S.ordersCreated }, { k: 'Active Orders', v: S.activeOrders }, { k: 'Deleted Orders', v: S.deletedOrders },
        { k: 'Cancelled Orders', v: S.cancelledOrders }, { k: 'Edited Orders', v: S.editedOrders }, { k: 'Gross Sales', v: rs(S.grossSales) },
        { k: 'Received', v: rs(S.receivedActive) }, { k: 'Pending', v: rs(S.pending) }, { k: 'Deleted Amount', v: rs(S.deletedAmount) },
        { k: 'Cancelled Amount', v: rs(S.cancelledAmount) }, { k: 'Refunds', v: rs(S.refundTotal) }, { k: 'Cash', v: rs(S.payments.cash) },
        { k: 'Card', v: rs(S.payments.card) }, { k: 'Online', v: rs(S.payments.online) }, { k: 'Delivery Billed', v: rs(S.deliveryBilled) },
        { k: 'Delivery Collected', v: rs(S.deliveryCollected) }
      ];
    }

    rows.sort((a, b) => new Date(b.at || b.timestamp || b.deletedAt || b.refundAt || b.cancelledAt || 0) - new Date(a.at || a.timestamp || a.deletedAt || a.refundAt || a.cancelledAt || 0));
    lastExtraReport = { rows: rows, headers: headers, title: title };
    out.innerHTML = '<h4>' + esc(title) + ' <span class="text-muted fs-sm">(' + rows.length + ' rows)</span></h4>' +
      (rows.length ? '<div class="table-wrap"><table><thead><tr>' + headers.map(h => '<th>' + esc(h.label) + '</th>').join('') + '</tr></thead><tbody>' +
        rows.slice(0, 500).map(r => '<tr>' + headers.map(h => '<td class="fs-sm">' + esc(typeof h.get === 'function' ? h.get(r) : r[h.key]) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>' + (rows.length > 500 ? '<p class="text-muted fs-xs">Showing first 500 of ' + rows.length + ' rows — narrow the filters or export CSV for the full set.</p>' : '')
        : '<div class="empty-state"><i class="fas fa-inbox"></i><h4>No matching records</h4></div>');
  }
  function exportExtraReport() {
    if (!lastExtraReport.rows.length) { toast('Generate a report first', 'warning'); return; }
    downloadCsv('SM_Foods_' + lastExtraReport.title.replace(/\s+/g, '_') + '_' + Date.now() + '.csv', toCsv(lastExtraReport.rows, lastExtraReport.headers));
    toast('CSV downloaded', 'success');
  }

  // ---------------------------------------------------------------
  // Small shared text-viewer modal
  // ---------------------------------------------------------------
  function showTextModal(title, text) {
    const content = document.getElementById('orderDetailContent');
    if (!content) { alert(text); return; }
    content.innerHTML = '<h4 class="mb-8">' + esc(title) + '</h4><pre style="white-space:pre-wrap;font-family:\'Courier New\',monospace;font-size:.85rem;max-height:65vh;overflow:auto;">' + esc(text) + '</pre>';
    const modal = document.getElementById('orderDetailModal');
    if (modal) { modal.dataset.orderId = ''; openModal('orderDetailModal'); }
  }

  // ---------------------------------------------------------------
  // APPROVALS
  // ---------------------------------------------------------------
  function approvalRows_() {
    return (window.APP && Array.isArray(window.APP.approvals))
      ? window.APP.approvals
      : JSON.parse(localStorage.getItem('smfoods_local_approvals_v1') || '[]');
  }

  function updateApprovalsBadge() {
    try {
      const rows = approvalRows_();
      const pendingCount = rows.filter(r => r && r.status === 'pending').length;
      const navItem = document.querySelector('.nav-item[data-page="pageApprovals"]');
      if (!navItem) return;
      let badge = navItem.querySelector('.sm-approvals-badge');
      if (pendingCount > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'sm-approvals-badge';
          badge.style.cssText = 'margin-left:auto;background:#e11d48;color:#fff;border-radius:999px;padding:1px 7px;font-size:11px;font-weight:800;line-height:1.4;';
          navItem.appendChild(badge);
        }
        badge.textContent = String(pendingCount);
      } else if (badge) {
        badge.remove();
      }
    } catch (e) {}
  }

  function renderApprovals() {
    updateApprovalsBadge();
    const el = document.getElementById('approvalsBody');
    if (!el) return;

    const rows = approvalRows_();
    const pending = rows.filter(r => r.status === 'pending');
    const decided = rows.filter(r => r.status !== 'pending').slice(0, 20);

    if (!rows.length) {
      el.innerHTML = '<div class="empty-state"><i class="fas fa-circle-check"></i><h4>No approval requests</h4><p>Cashier deletion requests will appear here.</p></div>';
      return;
    }

    function rowHtml(r, actionable) {
      const snap = r.snapshot || {};
      const badge = r.status === 'approved' ? 'badge-success'
                  : r.status === 'rejected' ? 'badge-danger'
                  : 'badge-warning';
      return '<div class="card" style="margin-bottom:10px;">'
        + '<div class="flex-between">'
        +   '<div><b>' + esc((r.type || '').toUpperCase()) + '</b> — ' + esc(r.orderId) + '</div>'
        +   '<span class="badge ' + badge + '">' + esc(r.status) + '</span>'
        + '</div>'
        + '<div class="fs-sm text-muted">Requested by ' + esc(r.requestedBy)
        +   ' (' + esc(r.requestedRole) + ') at ' + fmtDt(r.requestedAt)
        +   ' — amount ' + rs(r.amount || 0) + '</div>'
        + '<div class="fs-sm">Reason: ' + esc(r.reason || '-') + '</div>'
        + (snap.customer ? '<div class="fs-sm text-muted">Customer: ' + esc(snap.customer) + ' — Total: ' + rs(snap.total) + '</div>' : '')
        + (actionable
          ? '<div class="flex gap-4 mt-8">'
          +   '<button class="btn btn-success btn-sm" onclick="SM_ADMIN.decideApproval(\'' + esc(r.id) + '\',\'approve\')"><i class="fas fa-check"></i> Approve</button>'
          +   '<button class="btn btn-danger btn-sm" onclick="SM_ADMIN.decideApproval(\'' + esc(r.id) + '\',\'reject\')"><i class="fas fa-times"></i> Reject</button>'
          + '</div>'
          : '')
        + '</div>';
    }

    let html = '';
    if (pending.length) {
      html += '<h3 class="mb-8">Pending (' + pending.length + ')</h3>';
      html += pending.map(r => rowHtml(r, true)).join('');
    } else {
      html += '<div class="empty-state"><i class="fas fa-circle-check"></i><h4>No pending requests</h4></div>';
    }
    if (decided.length) {
      html += '<h3 class="mt-16 mb-8">Recent decisions</h3>';
      html += decided.map(r => rowHtml(r, false)).join('');
    }
    el.innerHTML = html;
  }

  async function decideApproval(id, decision) {
    const rows = JSON.parse(localStorage.getItem('smfoods_local_approvals_v1') || '[]');
    const idx = rows.findIndex(r => r.id === id);
    if (idx < 0) { toast('Request not found', 'error'); return; }
    const r = rows[idx];

    if (r.status !== 'pending') { toast('Already ' + r.status, 'warning'); return; }

    const actor = (window.SM_SECURITY && window.SM_SECURITY.actorName) ? window.SM_SECURITY.actorName() : 'Admin';
    const nowIso = new Date().toISOString();

    function persist() {
      localStorage.setItem('smfoods_local_approvals_v1', JSON.stringify(rows));
      if (Array.isArray(window.APP.approvals)) {
        const i2 = window.APP.approvals.findIndex(x => x.id === id);
        if (i2 >= 0) window.APP.approvals[i2] = r;
      }
      if (typeof window.saveFile === 'function') window.saveFile('approvals', rows).catch(function () {});
    }

    if (decision === 'reject') {
      r.status = 'rejected';
      r.decidedBy = actor;
      r.decidedAt = nowIso;
      persist();
      toast('Request rejected', 'success');
      renderApprovals();
      if (typeof window.renderOrdersList === 'function') window.renderOrdersList();
      if (typeof window.renderPendingOrders === 'function') window.renderPendingOrders();
      updateApprovalsBadge();
      return;
    }

    // Approve
    const orderId = r.orderId;
    const orderIdx = Array.isArray(window.APP.orders) ? window.APP.orders.findIndex(o => o.id === orderId) : -1;

    if (orderIdx < 0) {
      toast('Order ' + orderId + ' no longer exists', 'error');
      r.status = 'void';
      r.decidedBy = actor;
      r.decidedAt = nowIso;
      persist();
      renderApprovals();
      updateApprovalsBadge();
      return;
    }

    const o = window.APP.orders[orderIdx];

    if (r.type === 'delete') {
      let serverDeleted = false;
      try {
        const sess = window.SM_SECURE && window.SM_SECURE.getSession();
        if (sess && sess.role === 'admin' && window.SM_SECURE.isSessionValid()) {
          const res = await window.SM_SECURE.orderDelete(o.id, r.reason || 'Approved cashier request');
          serverDeleted = !!(res && res.ok);
        }
      } catch (e) { /* stays local-only */ }

      try {
        if (typeof window.restoreInventoryForOrder === 'function' && (!window.activeOrder || window.activeOrder(o))) {
          await window.restoreInventoryForOrder(o);
        }
      } catch (e) {}
      try {
        if (o.tableId && typeof window.freeTableForOrder === 'function') {
          await window.freeTableForOrder(o);
        }
      } catch (e) {}

      const delRecord = {
        orderId: o.id,
        deletedAt: nowIso,
        deletedBy: r.requestedBy,
        deletedByRole: r.requestedRole,
        approvedBy: actor,
        reason: r.reason,
        originalStatus: o.status,
        orderCreatedAt: o.timestamp || o.createdAt || null,
        total: Number(o.total) || 0,
        paid: Number(o.paid) || 0,
        remaining: Math.max(0, (Number(o.total) || 0) - (Number(o.paid) || 0)),
        snapshot: JSON.parse(JSON.stringify(o)),
        syncStatus: serverDeleted ? 'synced' : 'local-only'
      };
      const deleted = JSON.parse(localStorage.getItem('smfoods_local_deleted_orders_v1') || '[]');
      deleted.unshift(delRecord);
      localStorage.setItem('smfoods_local_deleted_orders_v1', JSON.stringify(deleted));
      if (!Array.isArray(window.APP.deletedOrders)) window.APP.deletedOrders = [];
      window.APP.deletedOrders.unshift(delRecord);

      window.APP.orders.splice(orderIdx, 1);
      if (typeof window.saveToLocalStorage === 'function') window.saveToLocalStorage();
      if (typeof window.saveFile === 'function') {
        window.saveFile('orders', window.APP.orders, true).catch(function () {});
        window.saveFile('deletedOrders', deleted).catch(function () {});
      }
      if (o.shiftId && typeof window.refreshShiftStats === 'function') {
        window.refreshShiftStats(o.shiftId);
        if (typeof window.updateShiftUI === 'function') window.updateShiftUI();
      }

      try{
        if (typeof window.notifyOrderDeletedWhatsApp === 'function') {
          window.notifyOrderDeletedWhatsApp(o, r.reason || '', r.requestedBy, r.requestedRole).catch(function(){});
        }
      }catch(e){}

    } else if (r.type === 'refund') {
      o.status = 'refunded';
      o.refundAmount = Number(o.paid) || 0;
      o.refundAt = nowIso;
      o.refundBy = actor;
      o.refundReason = r.reason;
      o.refundRequestedBy = r.requestedBy;
      if (typeof window.saveToLocalStorage === 'function') window.saveToLocalStorage();
      if (typeof window.saveFile === 'function') window.saveFile('orders', window.APP.orders, true).catch(function () {});

      try{
        if (typeof window.notifyOrderRefundedWhatsApp === 'function') {
          window.notifyOrderRefundedWhatsApp(o, r.reason || '', actor).catch(function(){});
        }
      }catch(e){}
    }

    r.status = 'approved';
    r.decidedBy = actor;
    r.decidedAt = nowIso;
    persist();

    try {
      const logs = JSON.parse(localStorage.getItem('smfoods_local_audit_v1') || '[]');
      const ev = {
        at: nowIso,
        actor: actor,
        role: 'admin',
        action: 'Approval Approved — ' + String(r.type || '').toUpperCase(),
        details: 'Order ' + orderId + '; requested by ' + r.requestedBy + '; reason: ' + r.reason,
        orderId: orderId
      };
      logs.unshift(ev);
      localStorage.setItem('smfoods_local_audit_v1', JSON.stringify(logs));
      if (!Array.isArray(window.APP.auditLog)) window.APP.auditLog = [];
      window.APP.auditLog.unshift(ev);
    } catch (e) {}

    toast('Approved — ' + r.type + ' executed for ' + orderId, 'success');
    renderApprovals();
    updateApprovalsBadge();
    if (typeof window.renderOrdersList === 'function') window.renderOrdersList();
    if (typeof window.renderPendingOrders === 'function') window.renderPendingOrders();
    if (typeof window.renderKDS === 'function') window.renderKDS();
    if (typeof window.renderTables === 'function') window.renderTables();
    if (typeof window.refreshReports === 'function') { try { window.refreshReports(); } catch (e) {} }
  }

  // ---------------------------------------------------------------
  // Expose
  // ---------------------------------------------------------------
  window.SM_ADMIN = {
    renderApprovals: renderApprovals, decideApproval: decideApproval, updateApprovalsBadge: updateApprovalsBadge,
    openDeletedOrder: openDeletedOrder, openEditRecord: openEditRecord, openAuditRow: openAuditRow,
    runExtraReport: runExtraReport, exportExtraReport: exportExtraReport,
    applyDeletedFilter: function () { renderDeletedOrders(); }, resetDeletedFilter: function () { resetFilterAndRun('do', renderDeletedOrders); },
    applyEditFilter: function () { renderEditHistory(); }, resetEditFilter: function () { resetFilterAndRun('eh', renderEditHistory); },
    applyAuditFilter: function () { renderFullAuditLog(); }, resetAuditFilter: function () { resetFilterAndRun('al', renderFullAuditLog); },
    applyShiftFilter: function () { renderShiftSummaryFull(); }, resetShiftFilter: function () { resetFilterAndRun('ss', renderShiftSummaryFull); },
    refreshAndRender: async function (renderFn) {
      if (typeof window.loadAllData === 'function') { try { await window.loadAllData(); } catch (e) {} }
      updateApprovalsBadge();
      if (typeof renderFn === 'function') renderFn();
    },
    refreshHistory: async function (cb) {
      if (typeof window.loadAllData === 'function') {
        try { await window.loadAllData(); } catch (e) {}
      }
      updateApprovalsBadge();
      if (typeof cb === 'function') cb(); else renderApprovals();
    }
  };

  function extendNavigation() {
    const prev = window.navigateTo;
    if (typeof prev !== 'function' || prev.__adminExtra) return;
    function wrapped(pageId) {
      const r = prev.apply(this, arguments);
      if (r === false) return r;
      if (pageId === 'pageApprovals') renderApprovals();
      else if (pageId === 'pageDeletedOrders') renderDeletedOrders();
      else if (pageId === 'pageEditHistory') renderEditHistory();
      else if (pageId === 'pageAuditLog') renderFullAuditLog();
      else if (pageId === 'pageReports') { renderShiftSummaryFull(); injectExtraReportUI(); }
      return r;
    }
    wrapped.__adminExtra = true;
    window.navigateTo = wrapped;
  }

  document.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () {
      extendNavigation();
      updateApprovalsBadge();
    }, 350);
  });
})(window);
