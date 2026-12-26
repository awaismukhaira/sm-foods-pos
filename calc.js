/* ============================================================
   SM FOOD'S POS — calc.js  (SHARED CALCULATION MODULE)
   ------------------------------------------------------------
   Pure functions only: no DOM, no network, no storage.
   This exact text is ALSO embedded in Code.gs (between the
   SMCALC markers) by tools/build-code-gs.js, so the browser and
   the Google Apps Script backend always compute the same
   numbers. Edit THIS file, then run:  node tools/build-code-gs.js
   ============================================================ */
// ==== SMCALC:BEGIN ====
var SMCALC = (function(){
  'use strict';

  function num(v){ var n = Number(v); return isFinite(n) ? n : 0; }
  function round2(v){ return Math.round(num(v) * 100) / 100; }
  function lc(v){ return String(v == null ? '' : v).toLowerCase(); }
  function rs(v){ var n = round2(v); return 'Rs ' + (Math.floor(n) === n ? String(n) : n.toFixed(2)); }
  function isActive(o){ var s = lc(o && o.status); return !!o && s !== 'cancelled' && s !== 'refunded'; }
  function remaining(o){ return Math.max(0, round2(num(o && o.total) - num(o && o.paid))); }
  function lineTotal(it){ return round2(num(it && it.qty) * num(it && it.price)); }
  function itemLabel(it){ return String((it && it.name) || 'Item') + (it && it.size ? ' (' + it.size + ')' : ''); }
  function clone(o){ return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function ts(v){ var t = new Date(v).getTime(); return isNaN(t) ? 0 : t; }
  function inRange(at, from, to){
    var t = ts(at); if(!t) return false;
    if(from && t < ts(from)) return false;
    if(to && t > ts(to)) return false;
    return true;
  }
  function norm(orderType){
    var s = lc(orderType).replace(/[^a-z]/g, '');
    if(s === 'takeaway' || s === 'takeway') return 'takeaway';
    if(s === 'dinein') return 'dinein';
    if(s === 'delivery') return 'delivery';
    return s;
  }
  function sameText(a, b){ return lc(a).replace(/\s+/g, ' ').trim() === lc(b).replace(/\s+/g, ' ').trim(); }
  function nameMatches(actual, wanted){
    var w = lc(wanted).trim(); if(!w) return true;
    return lc(actual).indexOf(w) >= 0;
  }

  // ----- fields that are bookkeeping, never reported as a user "change" -----
  var IGNORE = { version:1, updatedAt:1, updatedBy:1, auditTrail:1, paymentTransactions:1, kdsStatus:1,
                 kdsUpdatedAt:1, editedAt:1, change:1, uid:1, createdBy:1, createdByRole:1, lastChange:1,
                 syncState:1, editedBy:1, shiftId:1 };

  // --------------------------------------------------------------
  // diffOrders(before, after) -> [{type, kind, text, ...}]
  //   kind: 'added' | 'removed' | 'modified'
  // --------------------------------------------------------------
  function groupItems(items){
    var g = {}, order = [];
    (items || []).forEach(function(it){
      var k = String(it.name || '') + '|' + String(it.size || '');
      if(!g[k]){ g[k] = []; order.push(k); }
      g[k].push(it);
    });
    return { map: g, keys: order };
  }

  function diffItems(bItems, aItems){
    var out = [];
    var B = groupItems(bItems), A = groupItems(aItems);
    var seen = {};
    B.keys.concat(A.keys).forEach(function(k){
      if(seen[k]) return; seen[k] = 1;
      var bl = B.map[k] || [], al = A.map[k] || [];
      var n = Math.max(bl.length, al.length);
      for(var i = 0; i < n; i++){
        var b = bl[i], a = al[i];
        if(b && !a){
          out.push({ type:'item_removed', kind:'removed', item:itemLabel(b), qty:num(b.qty), price:num(b.price),
            text:'Item removed: ' + itemLabel(b) + ', quantity ' + num(b.qty) + ', ' + rs(b.price) });
        } else if(a && !b){
          out.push({ type:'item_added', kind:'added', item:itemLabel(a), qty:num(a.qty), price:num(a.price),
            text:'Item added: ' + itemLabel(a) + ', quantity ' + num(a.qty) + ', ' + rs(a.price) });
        } else {
          if(num(b.qty) !== num(a.qty)){
            out.push({ type:'qty_changed', kind:'modified', item:itemLabel(a), from:num(b.qty), to:num(a.qty),
              text:'Quantity changed: ' + itemLabel(a) + ', ' + num(b.qty) + ' \u2192 ' + num(a.qty) });
          }
          if(round2(b.price) !== round2(a.price)){
            out.push({ type:'price_changed', kind:'modified', item:itemLabel(a), from:num(b.price), to:num(a.price),
              text:'Price changed: ' + itemLabel(a) + ', ' + rs(b.price) + ' \u2192 ' + rs(a.price) });
          }
        }
      }
    });
    return out;
  }

  function diffOrders(before, after){
    before = before || {}; after = after || {};
    var out = diffItems(before.items, after.items);
    function money(field, type, label){
      if(round2(before[field]) !== round2(after[field])){
        out.push({ type:type, kind:'modified', field:field, from:round2(before[field]), to:round2(after[field]),
          text: label + ' changed: ' + rs(before[field]) + ' \u2192 ' + rs(after[field]) });
      }
    }
    function txt(field, type, label){
      var b = before[field] == null ? '' : String(before[field]);
      var a = after[field] == null ? '' : String(after[field]);
      if(!sameText(b, a)){
        out.push({ type:type, kind:'modified', field:field, from:b, to:a,
          text: label + ' changed: ' + (b || '(empty)') + ' \u2192 ' + (a || '(empty)') });
      }
    }
    money('discount', 'discount_changed', 'Discount');
    money('deliveryCharge', 'delivery_changed', 'Delivery charges');
    money('tax', 'tax_changed', 'Tax');
    money('loyaltyDiscount', 'loyalty_changed', 'Loyalty discount');
    money('paid', 'payment_changed', 'Payment received');
    if(norm(before.orderType) !== norm(after.orderType)){
      out.push({ type:'order_type_changed', kind:'modified', field:'orderType', from:before.orderType || '', to:after.orderType || '',
        text:'Order type changed: ' + (before.orderType || '(empty)') + ' \u2192 ' + (after.orderType || '(empty)') });
    }
    txt('customer', 'customer_changed', 'Customer name');
    txt('phone', 'phone_changed', 'Phone');
    txt('address', 'address_changed', 'Address');
    txt('paymentMethod', 'payment_method_changed', 'Payment method');
    txt('tableId', 'table_changed', 'Table');
    if(lc(before.status) !== lc(after.status)){
      out.push({ type:'status_changed', kind:'modified', field:'status', from:before.status || '', to:after.status || '',
        text:'Status changed: ' + (before.status || '(none)') + ' \u2192 ' + (after.status || '(none)') });
    }
    if(round2(before.total) !== round2(after.total)){
      out.push({ type:'total_changed', kind:'modified', field:'total', from:round2(before.total), to:round2(after.total),
        text:'Order total changed: ' + rs(before.total) + ' \u2192 ' + rs(after.total) });
    }
    return out;
  }

  // changes that count as an "edit" of the order content (as opposed to payment/status bookkeeping)
  var EDIT_TYPES = { item_added:1, item_removed:1, qty_changed:1, price_changed:1, discount_changed:1,
    delivery_changed:1, tax_changed:1, loyalty_changed:1, order_type_changed:1, customer_changed:1,
    phone_changed:1, address_changed:1, table_changed:1 };
  var SENSITIVE_TYPES = { item_removed:1, price_changed:1, discount_changed:1, delivery_changed:1,
    qty_changed:1, loyalty_changed:1, tax_changed:1 };

  function editChanges(changes){ return (changes || []).filter(function(c){ return EDIT_TYPES[c.type]; }); }
  function hasSensitive(changes){ return (changes || []).some(function(c){ return SENSITIVE_TYPES[c.type]; }); }
  function groupChanges(changes){
    var g = { added:[], removed:[], modified:[] };
    (changes || []).forEach(function(c){ (g[c.kind] || g.modified).push(c); });
    return g;
  }

  // --------------------------------------------------------------
  // Order total consistency check (used by the backend on every write)
  // --------------------------------------------------------------
  function checkOrderMath(o){
    var sub = 0, i, it;
    if(!o || !Array.isArray(o.items) || !o.items.length) return 'Order has no items';
    for(i = 0; i < o.items.length; i++){
      it = o.items[i];
      if(!isFinite(Number(it.qty)) || Number(it.qty) <= 0) return 'Invalid quantity for ' + itemLabel(it);
      if(!isFinite(Number(it.price)) || Number(it.price) < 0) return 'Invalid price for ' + itemLabel(it);
      sub += num(it.qty) * num(it.price);
    }
    var fields = ['subtotal','tax','discount','deliveryCharge','total','paid','loyaltyDiscount'];
    for(i = 0; i < fields.length; i++){
      var v = o[fields[i]];
      if(v != null && v !== '' && (!isFinite(Number(v)) || Number(v) < 0)) return 'Invalid amount in ' + fields[i];
    }
    if(Math.abs(round2(sub) - round2(o.subtotal)) > 1) return 'Subtotal does not match items';
    var expect = Math.max(0, num(o.subtotal) + num(o.tax) + num(o.deliveryCharge) - num(o.discount) - num(o.loyaltyDiscount));
    if(Math.abs(round2(expect) - round2(o.total)) > 1) return 'Total does not match subtotal, tax, discount and delivery';
    if(num(o.paid) > num(o.total) + 0.5) return 'Received amount exceeds total';
    return '';
  }

  // --------------------------------------------------------------
  // Payment transactions helpers
  // --------------------------------------------------------------
  function txList(o){
    var list = (o && Array.isArray(o.paymentTransactions)) ? o.paymentTransactions : [];
    if(list.length) return list;
    if(num(o && o.paid) > 0) return [{ at:o.paidAt || o.timestamp, amount:num(o.paid), method:o.paymentMethod || 'Unknown', legacy:true }];
    return [];
  }
  function methodBucket(m){
    var s = lc(m);
    if(s === 'cash') return 'cash';
    if(s === 'card') return 'card';
    if(s === 'online') return 'online';
    return 'other';
  }

  // --------------------------------------------------------------
  // Order creator (new orders carry createdBy; legacy ones use their audit trail)
  // --------------------------------------------------------------
  function creatorOf(o){
    if(!o) return { name:'Unknown', role:'unknown' };
    if(o.createdBy) return { name:String(o.createdBy), role:o.createdByRole || 'unknown' };
    var tr = Array.isArray(o.auditTrail) ? o.auditTrail : [];
    for(var i = 0; i < tr.length; i++){
      if(/created/i.test(tr[i].action || '')) return { name:String(tr[i].actor || 'Unknown'), role:'unknown' };
    }
    return { name:'Unknown (legacy order)', role:'unknown' };
  }

  // old per-order audit trail -> pseudo events (used only when the central log has nothing for the order)
  function legacyEvents(o){
    var tr = Array.isArray(o && o.auditTrail) ? o.auditTrail : [];
    return tr.map(function(a, i){
      return { eventId:'legacy-' + o.id + '-' + i, at:a.at, orderId:o.id, actorName:a.actor || 'Unknown', actorRole:'unknown',
               action:a.action || 'Activity', reason:'', details:a.details || '', legacy:true };
    });
  }

  var ACTION_GROUPS = {
    created:   /order created/i,
    edited:    /order edited/i,
    deleted:   /order deleted/i,
    cancelled: /order cancelled/i,
    refunded:  /refund/i,
    payment:   /payment|balance/i
  };
  function actionMatches(action, wanted){
    var w = lc(wanted).trim();
    if(!w || w === 'all') return true;
    if(ACTION_GROUPS[w]) return ACTION_GROUPS[w].test(action || '');
    return lc(action).indexOf(w) >= 0;
  }

  // --------------------------------------------------------------
  // summarize(input) -> shift summary object
  //  input: {orders, deleted, events, from, to, filters:{employee, orderType, action}}
  //  Rules (also printed in the UI):
  //   * ORDER counts / sales / pending use the order creation time.
  //   * ACTION counts (deleted, cancelled, refunded, edited) use the time the action happened.
  //   * Deleted and cancelled orders are NEVER part of sales. Refunded orders are not part of sales either;
  //     their money shows as "refunded".
  // --------------------------------------------------------------
  function summarize(input){
    input = input || {};
    var orders = input.orders || [], deleted = input.deleted || [], events = input.events || [];
    var from = input.from || null, to = input.to || null;
    var f = input.filters || {};
    var wantType = f.orderType && f.orderType !== 'all' ? norm(f.orderType) : '';
    var wantEmp = f.employee || '';
    var wantAction = f.action || '';

    var orderById = {};
    orders.forEach(function(o){ orderById[o.id] = o; });
    deleted.forEach(function(d){ if(d.snapshot && !orderById[d.orderId]) orderById[d.orderId] = d.snapshot; });

    // central events + legacy fallback for orders without any central event
    var haveEv = {};
    events.forEach(function(e){ if(e.orderId) haveEv[e.orderId] = true; });
    var allEvents = events.slice();
    orders.forEach(function(o){ if(!haveEv[o.id]) allEvents = allEvents.concat(legacyEvents(o)); });

    function typeOk(o){ return !wantType || norm(o && o.orderType) === wantType; }
    function actorOk(name){ return nameMatches(name, wantEmp); }

    // which orders did the employee touch (when an employee filter is set)
    var touched = null;
    if(wantEmp){
      touched = {};
      orders.forEach(function(o){ if(actorOk(creatorOf(o).name)) touched[o.id] = true; });
      deleted.forEach(function(d){
        if(d.snapshot && actorOk(creatorOf(d.snapshot).name)) touched[d.orderId] = true;
        if(actorOk(d.deletedBy)) touched[d.orderId] = true;
      });
      allEvents.forEach(function(e){ if(e.orderId && actorOk(e.actorName)) touched[e.orderId] = true; });
    }
    function touchOk(id){ return !touched || touched[id]; }

    var S = {
      range:{ from:from, to:to }, filters:{ employee:wantEmp, orderType:f.orderType || 'all', action:wantAction || 'all' },
      ordersCreated:0, activeOrders:0, deletedOrders:0, cancelledOrders:0, editedOrders:0, editActions:0, refundedOrders:0,
      grossSales:0, receivedActive:0, pending:0,
      deletedAmount:0, deletedReceived:0, cancelledAmount:0, refundTotal:0, refundedOrderTotal:0,
      deliveryBilled:0, deliveryCollected:0,
      payments:{ cash:0, card:0, online:0, other:0, account:0, total:0 },
      netRetained:0,
      byEmployee:[], orderActivity:[], notes:[]
    };

    var emp = {};
    function E(name, role){
      var k = String(name || 'Unknown') + '|' + (role || 'unknown');
      if(!emp[k]) emp[k] = { name:name || 'Unknown', role:role || 'unknown', created:0, edited:0, cancelled:0, deleted:0, refunded:0 };
      return emp[k];
    }
    var act = {};
    function A(id){
      if(!act[id]) act[id] = { orderId:id, createdBy:'', createdAt:'', edited:[], cancelledBy:'', deletedBy:'', refundedBy:'', status:'' };
      return act[id];
    }

    // ---- orders created in window (live) ----
    orders.forEach(function(o){
      if(!inRange(o.timestamp, from, to)) return;
      if(!typeOk(o)) return;
      if(!touchOk(o.id)) return;
      var cr = creatorOf(o);
      S.ordersCreated++;
      E(cr.name, cr.role).created++;
      var a = A(o.id); a.createdBy = cr.name + (cr.role !== 'unknown' ? ' (' + cr.role + ')' : ''); a.createdAt = o.timestamp; a.status = o.status;
      if(isActive(o)){
        S.activeOrders++;
        S.grossSales += num(o.total);
        S.receivedActive += num(o.paid);
        S.pending += remaining(o);
        S.deliveryBilled += num(o.deliveryCharge);
        if(remaining(o) === 0 && num(o.total) > 0) S.deliveryCollected += num(o.deliveryCharge);
      }
    });
    // ---- deleted orders that were created in the window also count as "created" ----
    deleted.forEach(function(d){
      var s = d.snapshot || {};
      if(!inRange(s.timestamp, from, to)) return;
      if(!typeOk(s)) return;
      if(!touchOk(d.orderId)) return;
      var cr = creatorOf(s);
      S.ordersCreated++;
      E(cr.name, cr.role).created++;
      var a = A(d.orderId); a.createdBy = cr.name + (cr.role !== 'unknown' ? ' (' + cr.role + ')' : ''); a.createdAt = s.timestamp; a.status = 'deleted';
    });

    // ---- cancelled / refunded (by action time) ----
    orders.forEach(function(o){
      if(!typeOk(o) || !touchOk(o.id)) return;
      var s = lc(o.status);
      if(s === 'cancelled'){
        var at = o.cancelledAt || o.updatedAt || o.timestamp;
        if(inRange(at, from, to) && (!wantEmp || actorOk(o.cancelledBy))){
          S.cancelledOrders++; S.cancelledAmount += num(o.total);
          var who = o.cancelledBy || 'Unknown';
          E(who, 'unknown').cancelled++; A(o.id).cancelledBy = who;
        }
      } else if(s === 'refunded'){
        var rat = o.refundAt || o.updatedAt || o.timestamp;
        if(inRange(rat, from, to) && (!wantEmp || actorOk(o.refundBy))){
          S.refundedOrders++; S.refundTotal += num(o.refundAmount); S.refundedOrderTotal += num(o.total);
          var rw = o.refundBy || 'Unknown';
          E(rw, 'unknown').refunded++; A(o.id).refundedBy = rw;
        }
      }
    });

    // ---- deleted (by action time) ----
    deleted.forEach(function(d){
      var s = d.snapshot || {};
      if(!inRange(d.deletedAt, from, to)) return;
      if(!typeOk(s) || !touchOk(d.orderId)) return;
      if(wantEmp && !actorOk(d.deletedBy) && !actorOk(creatorOf(s).name)) return;
      S.deletedOrders++;
      S.deletedAmount += num(s.total);
      S.deletedReceived += num(s.paid);
      E(d.deletedBy, d.deletedByRole).deleted++;
      var a = A(d.orderId); a.deletedBy = (d.deletedBy || 'Unknown') + (d.deletedByRole ? ' (' + d.deletedByRole + ')' : '');
      if(!a.createdBy){ var cr = creatorOf(s); a.createdBy = cr.name; a.createdAt = s.timestamp; }
      a.status = 'deleted';
    });

    // ---- edits (by action time) from central events ----
    var editedIds = {};
    allEvents.forEach(function(e){
      if(!/order edited/i.test(e.action || '')) return;
      if(!inRange(e.at, from, to)) return;
      var o = orderById[e.orderId];
      if(o && !typeOk(o)) return;
      if(!touchOk(e.orderId)) return;
      if(wantEmp && !actorOk(e.actorName)) return;
      S.editActions++; editedIds[e.orderId] = true;
      E(e.actorName, e.actorRole).edited++;
      A(e.orderId).edited.push({ by:e.actorName + (e.actorRole && e.actorRole !== 'unknown' ? ' (' + e.actorRole + ')' : ''), at:e.at });
    });
    S.editedOrders = Object.keys(editedIds).length;

    // ---- payments by method (by transaction time) ----
    orders.forEach(function(o){
      if(!typeOk(o) || !touchOk(o.id)) return;
      txList(o).forEach(function(t){
        if(!inRange(t.at || o.timestamp, from, to)) return;
        if(wantEmp && !actorOk(t.actor || creatorOf(o).name)) return;
        var b = methodBucket(t.method);
        S.payments[b] += num(t.amount);
        S.payments.total += num(t.amount);
      });
    });
    S.payments.account = S.payments.card + S.payments.online;
    S.netRetained = S.payments.total - S.refundTotal;

    // round all money
    ['grossSales','receivedActive','pending','deletedAmount','deletedReceived','cancelledAmount','refundTotal',
     'refundedOrderTotal','deliveryBilled','deliveryCollected','netRetained'].forEach(function(k){ S[k] = round2(S[k]); });
    Object.keys(S.payments).forEach(function(k){ S.payments[k] = round2(S.payments[k]); });

    // action filter narrows the activity table only
    var rows = Object.keys(act).map(function(k){ return act[k]; });
    if(wantAction && wantAction !== 'all'){
      rows = rows.filter(function(r){
        switch(lc(wantAction)){
          case 'created': return !!r.createdBy;
          case 'edited': return r.edited.length > 0;
          case 'deleted': return !!r.deletedBy;
          case 'cancelled': return !!r.cancelledBy;
          case 'refunded': return !!r.refundedBy;
          default: return true;
        }
      });
    }
    S.orderActivity = rows.sort(function(a, b){ return ts(b.createdAt) - ts(a.createdAt); });
    S.byEmployee = Object.keys(emp).map(function(k){ return emp[k]; })
      .sort(function(a, b){ return b.created - a.created || String(a.name).localeCompare(String(b.name)); });
    return S;
  }

  // --------------------------------------------------------------
  // Business day helpers (11 AM -> 4 AM: anything before 04:00 belongs to yesterday)
  // `dateStr` is YYYY-MM-DD in LOCAL time of the caller. Returns ISO range.
  // --------------------------------------------------------------
  function businessDayISO(dateStr){
    var p = String(dateStr).split('-').map(Number);
    var s = new Date(p[0], p[1] - 1, p[2], 4, 0, 0, 0);
    var e = new Date(p[0], p[1] - 1, p[2] + 1, 3, 59, 59, 999);
    return { from:s.toISOString(), to:e.toISOString() };
  }

  return {
    num:num, round2:round2, rs:rs, lc:lc, isActive:isActive, remaining:remaining, lineTotal:lineTotal, itemLabel:itemLabel,
    clone:clone, ts:ts, inRange:inRange, norm:norm, sameText:sameText, nameMatches:nameMatches,
    diffOrders:diffOrders, editChanges:editChanges, hasSensitive:hasSensitive, groupChanges:groupChanges,
    checkOrderMath:checkOrderMath, txList:txList, methodBucket:methodBucket, creatorOf:creatorOf,
    legacyEvents:legacyEvents, actionMatches:actionMatches, summarize:summarize, businessDayISO:businessDayISO,
    EDIT_TYPES:EDIT_TYPES, SENSITIVE_TYPES:SENSITIVE_TYPES, IGNORE:IGNORE
  };
})();
// ==== SMCALC:END ====
if(typeof window !== 'undefined') window.SMCALC = SMCALC;
if(typeof module !== 'undefined' && module.exports) module.exports = SMCALC;
