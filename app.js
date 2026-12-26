/* ============================================================
   SM FOOD'S POS — APP.JS (Part 1) — FULL UPDATED
   ------------------------------------------------------------
   Core + POS + Menu + Inventory + Orders + Reports + AUTO SHIFTS
   + WhatsApp notifications (TextMeBot)
   ============================================================ */

(function(window){
  'use strict';

  // ============================================================
  // 1. GLOBAL APP STATE
  // ============================================================
  const defaultMenuSource = (typeof window !== 'undefined' && window.SM_DEFAULT_MENU_DATA) ? window.SM_DEFAULT_MENU_DATA : null;
  const APP = {
    menu: (defaultMenuSource && Array.isArray(defaultMenuSource.menu)) ? JSON.parse(JSON.stringify(defaultMenuSource.menu)) : [],
    deals: (defaultMenuSource && Array.isArray(defaultMenuSource.deals)) ? JSON.parse(JSON.stringify(defaultMenuSource.deals)) : [],
    cart: [],
    orders: [],

    // History collections (read by admin-extra.js pages)
    deletedOrders: [],
    editHistory: [],
    auditLog: [],
    approvals: [],

    expenses: {},
    inventory: [],
    customers: [],
    pointsHistory: [],
    employees: [],
    attendance: {},
    salaries: [],
    advances: [],
    tables: [],
    reservations: [],
    deliveries: [],
    deliveryZones: [],

    // Shift Management (auto)
    shifts: [],
    currentShift: null,
    orderIdCounter: 1000,

    settings: {
      name: "SM Food's",
      phone: "0345-4202427",
      address: "Adda Jhok More",
      tax: 0,
      googleSheetURL: "https://script.google.com/macros/s/AKfycbwacSykQZGfdsxq0QTUadibqXvUr2J_pbmenFW9FCUetfEe5VbBlzfRnAHgHuyf-3P7/exec",
      storageMode: "sheets",
      allowUnpaidTakeaway: true,

      // WhatsApp notification toggles (each independent)
      waNotifyOnDelete: true,
      waNotifyOnCancel: true,
      waNotifyOnRefund: true,
      waNotifyOnEdit: true,
      waNotifyOnApproval: true,
      waNotifyOnSalary: true,
      waNotifyOnAdvance: true,
      waNotifyOnBirthday: true,

      // TextMeBot credentials
      waNumber: '+923187003349',
      waApiKey: '22XutF4RvUr9'
    },
    loyaltySettings: {
      pointsPer100: 1,
      redeemPoints: 100,
      redeemValue: 50
    },
    kdsSettings: {
      freshMin: 5,
      warningMin: 10,
      soundOn: true,
      excludeDrinks: true
    },

    currentPage: 'pageOrder',
    currentCategory: null,
    paymentMethod: 'Cash',
    orderType: 'Take Away',
    payTiming: 'now',
    currentDeliveryCharge: 0,
    currentLoyaltyCustomer: null,
    currentLoyaltyDiscount: 0,
    currentLoyaltyPointsUsed: 0,
    gsStatus: 'idle',
    pendingMarkOrderId: null,
    charts: {},

    folder: null,
    folderName: '',
    folderReady: false,
    folderNeedsReconnect: false,
    pendingFolderHandle: null
  };

  window.APP = APP;

  function asArray_(v){
    if(Array.isArray(v)) return v;
    if(v && typeof v === 'object') return Object.values(v);
    return [];
  }
  function asObject_(v){
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  }
  function lsGet_(key, fallback){
    try{ const v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }
    catch(e){ return fallback; }
  }

  let __authWarnedAt = 0;
  function warnAuthOnce_(msg){
    const now = Date.now();
    if(now - __authWarnedAt < 60000) return;
    __authWarnedAt = now;
    console.warn(msg);
  }

  function currentActor(){
    const sec = window.SM_SECURITY || {};
    if(sec.actorName) return sec.actorName();
    return String(APP.currentEmployeeName || sessionStorage.getItem('smfoods_operator_name') || sec.roleName || sec.role || 'Operator');
  }
  function currentRole(){
    if(window.SM_ROLE) return String(window.SM_ROLE).toLowerCase();
    const sec = window.SM_SECURITY;
    if(sec && sec.role) return String(sec.role).toLowerCase();
    const s = window.SM_SECURE && typeof window.SM_SECURE.getSession === 'function' && window.SM_SECURE.getSession();
    return (s && s.role) || 'admin';
  }

  // ============================================================
  // 1b. WHATSAPP NOTIFICATIONS (TextMeBot)
  // ============================================================
  async function sendWhatsAppMessage(text, recipientNumber){
    const number = String(recipientNumber || APP.settings.waNumber || '').trim();
    const apiKey = String(APP.settings.waApiKey || '').trim();
    if(!number || !apiKey) return { ok:false, skipped:true, reason:'not_configured' };

    let p = number.replace(/[^0-9]/g, '');
    if(p.startsWith('0')) p = '92' + p.slice(1);
    else if(p.length === 10 && p.startsWith('3')) p = '92' + p;

    const url = 'https://api.textmebot.com/send.php'
      + '?recipient=' + encodeURIComponent(p)
      + '&apikey=' + encodeURIComponent(apiKey)
      + '&text=' + encodeURIComponent(text);

    try{
      const res = await fetch(url, { method:'GET', mode:'cors' });
      if(res.ok){ console.log('[WhatsApp] sent OK to', p); return { ok:true }; }
    }catch(e){ console.warn('[WhatsApp] fetch failed:', e.message); }

    try{
      await new Promise(r => {
        const img = new Image();
        img.onload = img.onerror = () => r();
        img.src = url;
        setTimeout(r, 3000);
      });
      return { ok:true, viaImageFallback:true };
    }catch(e){ return { ok:false, error:String(e.message||e) }; }
  }

  function waAlert_(gate, text){
    if(APP.settings[gate] !== true) return Promise.resolve({ ok:false, skipped:true });
    return sendWhatsAppMessage(text, APP.settings.waNumber);
  }

  // Customer message helper — opens WhatsApp Web/Desktop with pre-filled text (+92 normalisation).
  function openCustomerWhatsApp(phone, text){
    let p = String(phone || '').replace(/[^0-9]/g, '');
    if(!p){
      if(typeof toast === 'function') toast('Customer phone missing', 'error');
      return false;
    }
    if(p.startsWith('0')) p = '92' + p.slice(1);
    else if(p.length === 10 && p.startsWith('3')) p = '92' + p;

    const url = 'https://wa.me/' + p + '?text=' + encodeURIComponent(text || '');
    window.open(url, '_blank');
    return true;
  }

  // ---- Owner alerts (automatic) ----
  async function notifyOrderDeletedWhatsApp(order, reason, deletedBy, deletedByRole){
    if(!order) return;
    const L = ['🚨 ORDER DELETED', '',
      'Order#: ' + order.id,
      'Customer: ' + (order.customer||'Walk-in'),
      order.phone ? ('Phone: ' + order.phone) : '',
      'Type: ' + (order.orderType||'-'),
      'Total: Rs. ' + money(order.total||0),
      'Received: Rs. ' + money(order.paid||0),
      '', '🗑️ Deleted by: ' + deletedBy + ' (' + deletedByRole + ')',
      '⏰ ' + new Date().toLocaleString(),
      '📝 Reason: ' + (reason||'-')];
    if(Array.isArray(order.items) && order.items.length){
      L.push('', 'Items:');
      order.items.forEach(it => L.push('  • ' + it.qty+'× '+it.name+
        (it.size?' ('+it.size+')':'')+' — Rs. '+((Number(it.qty)||0)*(Number(it.price)||0))));
    }
    L.push('', "— SM Food's POS");
    return waAlert_('waNotifyOnDelete', L.filter(Boolean).join('\n'));
  }

  async function notifyOrderCancelledWhatsApp(order, reason, cancelledBy){
    if(!order) return;
    const L = ['⚠️ ORDER CANCELLED', '',
      'Order#: ' + order.id,
      'Customer: ' + (order.customer||'Walk-in'),
      'Total: Rs. ' + money(order.total||0),
      'Status: ' + (order.status||'-'),
      '', '❌ By: ' + cancelledBy,
      '⏰ ' + new Date().toLocaleString(),
      '📝 Reason: ' + (reason||'-'),
      '', "— SM Food's POS"];
    return waAlert_('waNotifyOnCancel', L.join('\n'));
  }

  async function notifyOrderRefundedWhatsApp(order, reason, refundedBy){
    if(!order) return;
    const L = ['💸 ORDER REFUNDED', '',
      'Order#: ' + order.id,
      'Customer: ' + (order.customer||'Walk-in'),
      'Refund Amount: Rs. ' + money(order.refundAmount||order.paid||0),
      'Total: Rs. ' + money(order.total||0),
      '', '↩️ By: ' + refundedBy,
      '⏰ ' + new Date().toLocaleString(),
      '📝 Reason: ' + (reason||'-'),
      '', "— SM Food's POS"];
    return waAlert_('waNotifyOnRefund', L.join('\n'));
  }

  async function notifyOrderEditedWhatsApp(order, changes, editedBy, reason){
    if(!order || !Array.isArray(changes) || !changes.length) return;
    const L = ['✏️ ORDER EDITED', '',
      'Order#: ' + order.id,
      'Customer: ' + (order.customer||'Walk-in'),
      'New Total: Rs. ' + money(order.total||0),
      '', '👤 By: ' + editedBy,
      '⏰ ' + new Date().toLocaleString(),
      '📝 Reason: ' + (reason||'-'),
      '', 'Changes:'];
    changes.slice(0, 15).forEach(c => L.push('  • ' + (c.text||c.type)));
    if(changes.length > 15) L.push('  ... +' + (changes.length-15) + ' more');
    L.push('', "— SM Food's POS");
    return waAlert_('waNotifyOnEdit', L.join('\n'));
  }

  async function notifyApprovalRequestWhatsApp(req){
    if(!req) return;
    const L = ['🔔 APPROVAL REQUEST', '',
      'Type: ' + String(req.type||'').toUpperCase(),
      'Order#: ' + req.orderId,
      'Amount: Rs. ' + money(req.amount||0),
      '', '👤 Requested by: ' + req.requestedBy + ' (' + req.requestedRole + ')',
      '⏰ ' + new Date().toLocaleString(),
      '📝 Reason: ' + (req.reason||'-'),
      '', '➡️ Login to Admin Dashboard → Approvals to approve or reject.',
      '', "— SM Food's POS"];
    return waAlert_('waNotifyOnApproval', L.join('\n'));
  }

  async function notifySalaryPaidWhatsApp(record){
    if(!record) return;
    const L = ['💰 SALARY PAID', '',
      'Employee: ' + (record.empName||'-') + ' (' + (record.empRole||'-') + ')',
      'Month: ' + (record.month||'-'),
      'Base: Rs. ' + money(record.base||0),
      'Bonus: Rs. ' + money(record.bonus||0),
      'NET PAID: Rs. ' + money(record.net||0),
      '', '⏰ ' + new Date().toLocaleString(),
      '', "— SM Food's POS"];
    return waAlert_('waNotifyOnSalary', L.join('\n'));
  }

  async function notifyAdvanceGivenWhatsApp(advance, employee){
    if(!advance) return;
    const L = ['📤 ADVANCE GIVEN', '',
      'Employee: ' + (employee ? employee.name+' ('+(employee.role||'-')+')' : '-'),
      'Amount: Rs. ' + money(advance.amount||0),
      'Date: ' + (advance.date||'-'),
      'Reason: ' + (advance.reason||'-'),
      '', '⏰ ' + new Date().toLocaleString(),
      '', "— SM Food's POS"];
    return waAlert_('waNotifyOnAdvance', L.join('\n'));
  }

  async function notifyBirthdaysTodayWhatsApp(){
    const todayDate = new Date();
    const bdays = (APP.customers||[]).filter(c => {
      if(!c.dob) return false;
      const d = new Date(c.dob);
      if(isNaN(d.getTime())) return false;
      return d.getMonth() === todayDate.getMonth() && d.getDate() === todayDate.getDate();
    });
    if(!bdays.length) return { ok:true, count:0 };
    const L = ['🎂 TODAY\'S BIRTHDAYS', ''];
    bdays.forEach(c => {
      L.push('• ' + (c.name||'Unknown') + (c.phone ? ' — ' + c.phone : ''));
    });
    L.push('', 'Open Birthdays page to send wishes.', '', "— SM Food's POS");
    return waAlert_('waNotifyOnBirthday', L.join('\n'));
  }

  async function maybeSendBirthdayAlert(){
    try{
      const day = today();
      if(localStorage.getItem('smfoods_last_bday_alert') === day) return;
      const todayDate = new Date();
      const hasToday = (APP.customers||[]).some(c => {
        if(!c.dob) return false;
        const d = new Date(c.dob);
        if(isNaN(d.getTime())) return false;
        return d.getMonth() === todayDate.getMonth() && d.getDate() === todayDate.getDate();
      });
      localStorage.setItem('smfoods_last_bday_alert', day);
      if(!hasToday) return;
      await notifyBirthdaysTodayWhatsApp();
    }catch(e){}
  }

  // ---- Customer manual messages ----
  function sendOrderThankYouToCustomer(orderId){
    const o = APP.orders.find(x => x.id === orderId);
    if(!o){ toast('Order not found', 'error'); return; }
    if(!o.phone){ toast('Customer phone not saved on this order', 'error'); return; }
    const msg =
      'Assalam-o-Alaikum ' + (o.customer || 'Customer') + '! 👋\n\n' +
      "Thank you for ordering from SM Food's.\n" +
      'Hope you enjoyed your meal. 🍕\n\n' +
      'Your Order: ' + o.id + '\n' +
      'Total: Rs. ' + money(o.total || 0) + '\n\n' +
      'We would love to hear how the taste was — feel free to reply.\n' +
      'Visit us again!\n\n' +
      "SM Food's\n" +
      '📞 0345-4202427\n' +
      '📍 Adda Jhok More';
    openCustomerWhatsApp(o.phone, msg);
  }

  function sendBirthdayWishToCustomer(customerId){
    const c = APP.customers.find(x => x.id === customerId);
    if(!c){ toast('Customer not found', 'error'); return; }
    if(!c.phone){ toast('Customer phone missing', 'error'); return; }
    const msg =
      '🎂 Happy Birthday, ' + (c.name || 'Friend') + '! 🎉\n\n' +
      "SM Food's ki taraf se aapko dher saari duaein!\n\n" +
      'Aaj ke din aapke liye special offer:\n' +
      '• 10% off on all orders\n' +
      '• Free soft drink with any pizza\n\n' +
      'Visit us today!\n' +
      "📍 Adda Jhok More\n" +
      '📞 0345-4202427\n\n' +
      'Enjoy your special day! 🍕🎈';
    openCustomerWhatsApp(c.phone, msg);
  }

  async function saveWhatsAppSettings(){
    const g = id => document.getElementById(id);
    const set = (k, field) => {
      const el = g(field);
      if(el) APP.settings[k] = el.type === 'checkbox' ? !!el.checked : String(el.value||'').trim();
    };
    ['waNotifyOnDelete','waNotifyOnCancel','waNotifyOnRefund','waNotifyOnEdit',
     'waNotifyOnApproval','waNotifyOnSalary','waNotifyOnAdvance','waNotifyOnBirthday']
      .forEach(k => set(k, k));
    set('waNumber', 'waNumber');
    set('waApiKey', 'waApiKey');
    await saveSettings();
    toast('WhatsApp settings saved', 'success');
    if(APP.settings.waNumber && APP.settings.waApiKey){
      toast('Sending test message...', 'info');
      const r = await sendWhatsAppMessage("✅ SM Food's POS — WhatsApp notifications active.", APP.settings.waNumber);
      if(r.ok) toast('Test message sent! Check WhatsApp.', 'success', 6000);
      else toast('Test failed: ' + (r.error||'unknown'), 'error', 6000);
    }
  }

  // ============================================================
  // 1c. AUDIT LOG
  // ============================================================
  function auditOrder(order, action, details){
    if(!order) return;
    if(!Array.isArray(order.auditTrail)) order.auditTrail = [];
    const event = {
      at: new Date().toISOString(),
      actor: currentActor(),
      role: currentRole(),
      action: String(action),
      details: String(details||''),
      orderId: order.id
    };
    order.auditTrail.push(event);
    try{
      const logs = JSON.parse(localStorage.getItem('smfoods_local_audit_v1')||'[]');
      logs.unshift(event);
      const keptLocal = logs.slice(0, 300);
      localStorage.setItem('smfoods_local_audit_v1', JSON.stringify(keptLocal));

      if(!Array.isArray(APP.auditLog)) APP.auditLog = [];
      APP.auditLog.unshift(event);
      if(APP.auditLog.length > 300) APP.auditLog.length = 300;

      saveFile('auditLog', keptLocal.slice(0, 60)).catch(function(){});
    }catch(e){}
    order.updatedAt = new Date().toISOString();
    order.updatedBy = currentActor();
  }

  // ============================================================
  // 1d. ORDER SYNC
  // ============================================================
  function orderSyncIndicator(order, state){ order.syncState = state; }

  window.applyServerOrder = function(serverOrder){
    if(!serverOrder || !serverOrder.id) return;
    const i = APP.orders.findIndex(o => o.id === serverOrder.id);
    const merged = Object.assign({}, serverOrder, { syncState: 'synced' });
    if(i >= 0) APP.orders[i] = merged; else APP.orders.push(merged);
    saveToLocalStorage();
    if(APP.currentPage === 'pageOrders') renderOrdersList();
    if(APP.currentPage === 'pagePending') renderPendingOrders();
    if(typeof renderKDS === 'function') renderKDS();
  };
  window.applyServerDeletion = function(record){
    if(!record || !record.orderId) return;
    const i = APP.orders.findIndex(o => o.id === record.orderId);
    if(i >= 0) APP.orders.splice(i, 1);
    saveToLocalStorage();
    if(APP.currentPage === 'pageOrders') renderOrdersList();
    if(APP.currentPage === 'pagePending') renderPendingOrders();
  };

  async function syncOrder(order, meta){
    saveToLocalStorage();
    const mode = APP.settings.storageMode || 'sheets';

    if(mode === 'files'){
      if(!APP.folder || !APP.folderReady){
        if(typeof toast === 'function')
          toast('Folder connected nahi — order sirf browser mein save hua. Settings → Connect Folder karein.', 'warning', 5000);
        orderSyncIndicator(order, 'local-only');
        return {ok:true, order, localOnly:true, queued:false};
      }
      try{
        const ok = await saveFile('orders', APP.orders, true);
        if(ok) orderSyncIndicator(order, 'synced');
        else toast('Orders.txt save fail — data localStorage mein safe hai.', 'warning');
        return {ok:true, order, fileOnly:true};
      }catch(e){
        console.warn('Orders.txt save error:', e);
        toast('Orders.txt save error — check folder permission.', 'error');
        return {ok:true, order, fileOnly:true, error:String(e.message||e)};
      }
    }

    if(mode === 'local' || !window.SM_SECURE){ orderSyncIndicator(order, 'local-only'); return {ok:true, order, localOnly:true}; }
    try{
      // Non-blocking background upload: queues immediately, flushes silently to Google Sheets
      const res = await window.SM_SECURE.orderUpsert(order, meta);
      orderSyncIndicator(order, (res && res.queued) ? 'pending' : ((res && res.localOnly) ? 'local-only' : 'synced'));
      saveToLocalStorage();
      return {ok:true, order, queued: !!(res && res.queued), background: true};
    }catch(e){
      orderSyncIndicator(order, 'pending'); saveToLocalStorage();
      return {ok:true, order, queued:true, offlineError:String(e.message||e)};
    }
  }

  async function persistAuditEvent(event){
    try{
      const rows=JSON.parse(localStorage.getItem('smfoods_audit_log_v1')||'[]');
      rows.push(event);
      const kept=rows.slice(-300);
      localStorage.setItem('smfoods_audit_log_v1',JSON.stringify(kept));
      const mode=APP.settings.storageMode||'sheets';
      if(mode==='sheets'){
        try{await gsSetSetting('auditLog',JSON.stringify(kept.slice(-60)));}catch(e){console.warn('Audit cloud sync pending',e);}
      }else if(mode==='files'&&APP.folder){
        try{await writeJSON('AuditLog.txt',kept);}catch(e){console.warn('Audit file sync pending',e);}
      }
    }catch(e){console.warn('Audit save failed',e);}
  }

  function activeOrder(o){
    return !!o && !['cancelled','refunded'].includes(String(o.status || '').toLowerCase());
  }

  function orderRemaining(o){
    return Math.max(0, (Number(o?.total)||0) - (Number(o?.paid)||0));
  }

  // ============================================================
  // 2. INDEXEDDB
  // ============================================================
  const DB_NAME = 'smfoods_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'handles';
  const FOLDER_KEY = 'data_folder';

  let dbPromise = null;

  function openDB(){
    if(dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if(!db.objectStoreNames.contains(STORE_NAME)){
          db.createObjectStore(STORE_NAME);
        }
      };
    });
    return dbPromise;
  }

  async function saveFolderToIDB(handle){
    try{
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(handle, FOLDER_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    }catch(e){ console.warn('IDB save:', e); return false; }
  }

  async function getFolderFromIDB(){
    try{
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(FOLDER_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    }catch(e){ console.warn('IDB get:', e); return null; }
  }

  async function clearFolderFromIDB(){
    try{
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(FOLDER_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    }catch(e){ return false; }
  }

  async function queryPermissionSilent(handle, mode = 'readwrite'){
    try{ return (await handle.queryPermission({ mode })) === 'granted'; }
    catch(e){ return false; }
  }

  async function verifyPermission(handle, mode = 'readwrite'){
    try{
      const opts = { mode };
      if((await handle.queryPermission(opts)) === 'granted') return true;
      if((await handle.requestPermission(opts)) === 'granted') return true;
      return false;
    }catch(e){ return false; }
  }

  async function autoLoadFolder(){
    try{
      const handle = await getFolderFromIDB();
      if(!handle) return false;
      const granted = await queryPermissionSilent(handle);
      if(granted){
        APP.folder = handle;
        APP.folderName = handle.name;
        APP.folderReady = true;
        APP.folderNeedsReconnect = false;
        updateFolderStatusUI();
        return true;
      }
      APP.folder = null;
      APP.folderReady = false;
      APP.folderName = handle.name || '';
      APP.folderNeedsReconnect = true;
      APP.pendingFolderHandle = handle;
      updateFolderStatusUI();
    }catch(e){ console.warn('Auto load folder:', e); }
    return false;
  }

  async function reconnectFolder(){
    const handle = APP.pendingFolderHandle;
    if(!handle){
      toast('No saved folder to reconnect. Please connect a folder.', 'warning');
      return false;
    }
    const ok = await verifyPermission(handle);
    if(ok){
      APP.folder = handle;
      APP.folderName = handle.name;
      APP.folderReady = true;
      APP.folderNeedsReconnect = false;
      APP.pendingFolderHandle = null;
      updateFolderStatusUI();
      await loadAllData();
      navigateTo(APP.currentPage);
      toast(`Folder reconnected: ${handle.name}`, 'success');
      return true;
    }
    toast('Permission denied. Please connect the folder again.', 'error');
    await clearFolderFromIDB();
    APP.folderNeedsReconnect = false;
    APP.pendingFolderHandle = null;
    updateFolderStatusUI();
    return false;
  }

  // ============================================================
  // 3. FILE SYSTEM
  // ============================================================
  async function selectFolder(){
    if(!window.showDirectoryPicker){
      toast('Browser support nahi karta. Chrome/Edge use karo.', 'error');
      return null;
    }
    try{
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      APP.folder = handle;
      APP.folderName = handle.name;
      APP.folderReady = true;
      await saveFolderToIDB(handle);
      try{ sessionStorage.setItem('sm_folder_name', handle.name); }catch(e){}
      updateFolderStatusUI();
      toast(`Folder connected: ${handle.name}`, 'success');
      return handle;
    }catch(e){
      if(e.name !== 'AbortError') toast('Folder selection cancelled', 'warning');
      return null;
    }
  }

  async function disconnectFolder(){
    APP.folder = null;
    APP.folderName = '';
    APP.folderReady = false;
    APP.folderNeedsReconnect = false;
    APP.pendingFolderHandle = null;
    await clearFolderFromIDB();
    try{ sessionStorage.removeItem('sm_folder_name'); }catch(e){}
    updateFolderStatusUI();
  }

  async function getFileHandle(name, create = true){
    if(!APP.folder) return null;
    try{ return await APP.folder.getFileHandle(name, { create }); }
    catch(e){ return null; }
  }

  async function readFile(name){
    try{
      const fh = await getFileHandle(name, false);
      if(!fh) return null;
      const file = await fh.getFile();
      return await file.text();
    }catch(e){ return null; }
  }

  async function writeFile(name, content){
    try{
      const fh = await getFileHandle(name, true);
      if(!fh) return false;
      const w = await fh.createWritable();
      await w.write(content);
      await w.close();
      return true;
    }catch(e){ console.error('Write:', name, e); return false; }
  }

  async function fileExists(name){
    const fh = await getFileHandle(name, false);
    return !!fh;
  }

  async function readJSON(name, fallback = null){
    const txt = await readFile(name);
    if(!txt || !txt.trim()) return fallback;
    try{ return JSON.parse(txt); }
    catch(e){ return fallback; }
  }

  async function writeJSON(name, data){
    return await writeFile(name, JSON.stringify(data, null, 2));
  }

  async function readJSONLines(name){
    const txt = await readFile(name);
    if(!txt || !txt.trim()) return [];
    return txt.trim().split('\n').filter(l => l.trim())
      .map(l => { try{ return JSON.parse(l); }catch(e){ return null; } })
      .filter(Boolean);
  }

  async function writeJSONLines(name, arr){
    const content = arr.map(o => JSON.stringify(o)).join('\n') + (arr.length ? '\n' : '');
    return await writeFile(name, content);
  }

  // ============================================================
  // 4. UI HELPERS
  // ============================================================
  function toast(msg, type = 'info', duration = 2800){
    const existing = document.querySelectorAll('.toast');
    if(existing.length >= 3) existing[0].remove();
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    const icons = { success: 'check-circle', error: 'exclamation-circle', warning: 'exclamation-triangle', info: 'info-circle' };
    t.innerHTML = `<i class="fas fa-${icons[type] || icons.info}"></i> <span>${escapeHtml(msg)}</span>`;
    document.body.appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transform = 'translateX(120%)';
      setTimeout(() => t.remove(), 300);
    }, duration);
  }

  function openModal(id){
    const m = document.getElementById(id);
    if(!m) return;
    m.classList.add('active');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id){
    const m = document.getElementById(id);
    if(!m) return;
    m.classList.remove('active');
    document.body.style.overflow = '';
  }

  function escapeHtml(s){
    if(s === null || s === undefined) return '';
    return String(s).replace(/[&<>'"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[c]));
  }

  function escapeStr(s){
    if(s === null || s === undefined) return '';
    return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"');
  }

  function money(n){
    const num = Number(n) || 0;
    return num.toLocaleString('en-PK', { maximumFractionDigits: 2 });
  }

  function today(){
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function localDateOf(ts){
    if(!ts) return '';
    try{
      const d = new Date(ts);
      if(isNaN(d.getTime())) return '';
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }catch(e){ return ''; }
  }

  function businessDateOf(ts){
    if(!ts) return '';
    try{
      const d = new Date(ts);
      if(isNaN(d.getTime())) return '';
      if(d.getHours() < 4) d.setDate(d.getDate() - 1);
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }catch(e){ return ''; }
  }

  function currentBusinessDay(){
    const now = new Date();
    return businessDateOf(now.toISOString());
  }

  function formatDate(ts){
    if(!ts) return '-';
    try{
      const d = new Date(ts);
      if(isNaN(d.getTime())) return '-';
      return d.toLocaleString('en-US', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
    }catch(e){ return '-'; }
  }

  function formatDateOnly(ts){
    if(!ts) return '-';
    try{
      const d = new Date(ts);
      if(isNaN(d.getTime())) return '-';
      return d.toLocaleDateString('en-US', { year:'numeric', month:'short', day:'numeric' });
    }catch(e){ return '-'; }
  }

  function uid(prefix = 'ID'){
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
  }

  function nowTime(){
    const d = new Date();
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  }

  function showLoading(){
    let o = document.getElementById('loadingOverlay');
    if(!o){
      o = document.createElement('div');
      o.id = 'loadingOverlay';
      o.className = 'loading-overlay';
      o.innerHTML = '<div class="spinner-lg"></div>';
      document.body.appendChild(o);
    }
    o.classList.add('active');
  }

  function hideLoading(){
    const o = document.getElementById('loadingOverlay');
    if(o) o.classList.remove('active');
  }

  async function withButtonLoading(button, asyncFn, loadingText = 'Loading...'){
    if(typeof asyncFn !== 'function') return;
    if(!button) return await asyncFn();
    if(button.dataset.loading === '1') return;
    const originalHTML = button.innerHTML;
    const originalDisabled = button.disabled;
    button.dataset.loading = '1';
    button.disabled = true;
    button.classList.add('btn-loading');
    button.innerHTML = `<span class="spinner"></span> ${escapeHtml(loadingText)}`;
    try{ return await asyncFn(); }
    finally{
      delete button.dataset.loading;
      button.disabled = originalDisabled;
      button.classList.remove('btn-loading');
      button.innerHTML = originalHTML;
    }
  }

  async function btnAction(button, fn, loadingText, ...args){
    const target = (typeof fn === 'string') ? window[fn] : fn;
    if(typeof target !== 'function'){ console.warn('btnAction: not a function ->', fn); return; }
    try{ return await withButtonLoading(button, () => target(...args), loadingText || 'Loading...'); }
    catch(e){ console.error('btnAction error:', e); toast((e && e.message) ? e.message : 'Something went wrong', 'error'); }
  }

  async function btnActionOverlay(button, fn, loadingText, ...args){
    showLoading();
    try{ return await btnAction(button, fn, loadingText, ...args); }
    finally{ hideLoading(); }
  }

  function daysInMonth_(month){
    if(!month || !/^\d{4}-\d{2}$/.test(month)) return 30;
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }

  function countAbsenceForMonth(empId, month){
    const res = { present:0, absent:0, late:0, halfday:0, leave:0, absentDays:0 };
    if(!empId || !month) return res;
    Object.keys(APP.attendance || {}).forEach(date => {
      if(!String(date).startsWith(month)) return;
      const s = (APP.attendance[date] || {})[empId];
      if(!s) return;
      if(res[s] !== undefined) res[s]++;
    });
    res.absentDays = res.absent + (res.halfday * 0.5);
    return res;
  }

  function dailyWageFor(baseSalary, month){
    const days = daysInMonth_(month);
    if(!days) return 0;
    return (Number(baseSalary) || 0) / days;
  }

  function calcAbsentDeduction(empId, month, baseSalary){
    const counts = countAbsenceForMonth(empId, month);
    const totalDays = daysInMonth_(month);
    const dailyWage = dailyWageFor(baseSalary, month);
    const deduction = Math.round(dailyWage * counts.absentDays);
    return {
      totalDays, dailyWage: Math.round(dailyWage),
      absentDays: counts.absentDays, fullAbsent: counts.absent, halfDays: counts.halfday,
      lateDays: counts.late, leaveDays: counts.leave, presentDays: counts.present,
      deduction: Math.max(0, deduction)
    };
  }

  function download(filename, content, mime = 'text/plain'){
    try{
      const blob = new Blob([content], { type: mime + ';charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 500);
      return true;
    }catch(e){ return false; }
  }

  function downloadJSON(filename, data){
    return download(filename, JSON.stringify(data, null, 2), 'application/json');
  }

  function printReceipt(text, title = 'Receipt', existingWindow = null){
    const safe = escapeHtml(text);
    const bodyHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page{size:80mm auto;margin:3mm}
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:#fff}
  body{width:74mm;font-family:'Courier New',monospace;font-size:14px;font-weight:700;line-height:1.4;color:#000}
  .logo{text-align:center;font-size:25px;font-weight:900;line-height:1.05;margin:0 0 6px}
  .pizza{font-size:31px;vertical-align:middle}
  .title{text-align:center;font-size:18px;font-weight:900;margin-bottom:7px}
  pre{white-space:pre;margin:0;font:800 14px/1.4 'Courier New',monospace;color:#000}
</style></head><body>
<div class="logo"><span class="pizza">🍕</span> SM FOOD'S</div>
<div class="title">${escapeHtml(title)}</div>
<pre>${safe}</pre></body></html>`;

    let w = existingWindow;
    if(!w){
      try{ w = window.open('', '_blank', 'width=420,height=720'); }catch(e){ w = null; }
    }
    if(w){
      try{
        w.document.open();
        w.document.write(bodyHtml.replace('</body></html>', `<script>
window.onload=function(){setTimeout(function(){window.focus();window.print();},150);};
window.onafterprint=function(){setTimeout(function(){window.close();},250);};
<\/script></body></html>`));
        w.document.close();
        return true;
      }catch(e){}
    }
    // Hidden same-origin iframe fallback when pop-ups are blocked or restricted
    try{
      let frame = document.getElementById('smReceiptPrintFrame');
      if(frame) frame.remove();
      frame = document.createElement('iframe');
      frame.id = 'smReceiptPrintFrame';
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
      document.body.appendChild(frame);
      const doc = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
      if(!doc) return false;
      doc.open();
      doc.write(bodyHtml);
      doc.close();
      setTimeout(() => {
        try{
          frame.contentWindow.focus();
          frame.contentWindow.print();
        }catch(err){}
      }, 150);
      return true;
    }catch(e){
      toast('Print failed: ' + (e.message || e), 'error');
      return false;
    }
  }

  function logoText(){
    return `        SM FOOD'S\n      ${APP.settings.address}\n      ☎ ${APP.settings.phone}\n================================\n`;
  }

  // ============================================================
  // 5. SETTINGS & AUTH
  // ============================================================
  function sanitizeSettings_(obj){
    const out = Object.assign({}, obj && typeof obj === 'object' ? obj : {});
    if(Object.prototype.hasOwnProperty.call(out, 'password')) delete out.password;
    return out;
  }

  async function loadSettings(){
    try{
      const raw = localStorage.getItem('sm_settings');
      if(raw){
        const parsed = JSON.parse(raw);
        if(parsed && typeof parsed === 'object'){
          const hadPw = Object.prototype.hasOwnProperty.call(parsed, 'password');
          const clean = sanitizeSettings_(parsed);
          Object.assign(APP.settings, clean);
          if(hadPw) localStorage.setItem('sm_settings', JSON.stringify(clean));
        }
      }
      if(APP.folderReady && APP.folder){
        const fileSettings = await readJSON('Settings.txt', null);
        if(fileSettings && typeof fileSettings === 'object'){
          Object.assign(APP.settings, sanitizeSettings_(fileSettings));
        }
      }
    }catch(e){}
  }

  async function saveSettings(){
    const clean = sanitizeSettings_(APP.settings);
    try{ localStorage.setItem('sm_settings', JSON.stringify(clean)); }catch(e){}
    if(APP.folder) await writeJSON('Settings.txt', clean);
  }

  function isLoggedIn(){
    // Role-aware: a Cashier login must never open the Admin dashboard (and Admin asks for the password every time).
    try{
      if(window.SM_SECURITY && typeof window.SM_SECURITY.isLoggedIn === 'function') return !!window.SM_SECURITY.isLoggedIn();
      if(window.SM_SECURE && typeof window.SM_SECURE.isSessionValid === 'function') return !!window.SM_SECURE.isSessionValid();
    }catch(e){ return false; }
    return false;
  }

  function login(password){
    const role = currentRole();
    if(window.SM_SECURE && typeof window.SM_SECURE.verifyRolePassword === 'function'){
      if(window.SM_SECURE.verifyRolePassword(role, password)){
        try{ window.SM_SECURE.login(role, password); }catch(e){}
        return true;
      }
      return false;
    }
    return false;
  }

  function logout(){
    if(window.SM_SECURE && window.SM_SECURE.logout) window.SM_SECURE.logout();
    else location.reload();
  }

  async function changePassword(current, newPwd){
    if(window.SM_SECURE && typeof window.SM_SECURE.pwChange === 'function'){
      return await window.SM_SECURE.pwChange(currentRole(), current, newPwd);
    }
    return { ok:false, message:'Security module unavailable' };
  }

  // ============================================================
  // 6. SIDEBAR + NAVIGATION
  // ============================================================
  function initSidebar(){
    const sidebar = document.getElementById('sidebar');
    const toggle = document.querySelector('.sidebar-toggle');
    const menuBtn = document.querySelector('.menu-btn');

    try{
      if(localStorage.getItem('sm_sidebar_collapsed') === '1' && window.innerWidth > 768){
        sidebar.classList.add('collapsed');
        updateToggleIcon();
      }
    }catch(e){}

    if(toggle){
      toggle.addEventListener('click', () => {
        if(window.innerWidth <= 768){
          sidebar.classList.toggle('mobile-open');
        } else {
          sidebar.classList.toggle('collapsed');
          try{ localStorage.setItem('sm_sidebar_collapsed', sidebar.classList.contains('collapsed') ? '1' : '0'); }catch(e){}
          updateToggleIcon();
        }
      });
    }

    if(menuBtn){
      menuBtn.addEventListener('click', () => { sidebar.classList.toggle('mobile-open'); });
    }

    document.querySelector('.sidebar-overlay')?.addEventListener('click', () => {
      sidebar.classList.remove('mobile-open');
    });

    document.querySelectorAll('.nav-item[data-page]').forEach(item => {
      item.addEventListener('click', () => {
        const pageId = item.dataset.page;
        navigateTo(pageId);
        if(window.innerWidth <= 768) sidebar.classList.remove('mobile-open');
      });
    });
  }

  function updateToggleIcon(){
    const sidebar = document.getElementById('sidebar');
    const icon = sidebar?.querySelector('.sidebar-toggle i');
    if(!icon) return;
    icon.className = sidebar.classList.contains('collapsed') ? 'fas fa-chevron-right' : 'fas fa-chevron-left';
  }

  function navigateTo(pageId){
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.querySelector(`.nav-item[data-page="${pageId}"]`)?.classList.add('active');
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const page = document.getElementById(pageId);
    if(page) page.classList.add('active');
    APP.currentPage = pageId;

    const refreshMap = {
      pageOrder: () => { renderCategoryTabs(); renderItemGrid(); renderDealsQuick(); renderCart(); updateShiftUI(); },
      pagePending: () => renderPendingOrders(),
      pageMenu: () => renderMenuManagement(),
      pageDeals: () => renderDealsManagement(),
      pageInventory: () => renderInventoryList(),
      pageExpenses: () => renderExpensesList(),
      pageOrders: () => renderOrdersList(),
      pageShifts: () => renderShiftPage(),
      pageReports: () => refreshReports(),
      pageSweetReport: () => { if(window.SM_SWEETS_REPORT && typeof window.SM_SWEETS_REPORT.refresh === 'function') window.SM_SWEETS_REPORT.refresh(); },
      pageWaiters: () => { if(window.SM_WAITERS && typeof window.SM_WAITERS.loadWaiters === 'function') window.SM_WAITERS.loadWaiters(false); },
      pageWaiterOrders: () => { if(window.SM_WAITERS && typeof window.SM_WAITERS.poll === 'function') { window.SM_WAITERS.renderOrdersPage(); window.SM_WAITERS.poll(true); } },
      pageCustomers: () => { if(typeof renderCustomers === 'function') renderCustomers(); },
      pageLoyalty: () => { if(typeof renderLoyalty === 'function') renderLoyalty(); },
      pageBirthdays: () => { if(typeof renderBirthdays === 'function') renderBirthdays(); },
      pageEmployees: () => { if(typeof renderEmployees === 'function') renderEmployees(); },
      pageAttendance: () => { if(typeof renderAttendance === 'function') renderAttendance(); },
      pageSalary: () => { if(typeof renderSalary === 'function') renderSalary(); },
      pageAdvances: () => { if(typeof renderAdvance === 'function') renderAdvance(); },
      pageTables: () => { if(typeof renderTables === 'function') renderTables(); },
      pageKDS: () => { if(typeof renderKDS === 'function') renderKDS(); },
      pageDelivery: () => { if(typeof renderDelivery === 'function') renderDelivery(); },
      pageReservations: () => { if(typeof renderReservations === 'function') renderReservations(); },
      pageOnlineOrders: () => { if(window.SM_ONLINE && typeof window.SM_ONLINE.renderPage === 'function') window.SM_ONLINE.renderPage(); },
      pageApprovals: () => { if(window.SM_ADMIN && typeof window.SM_ADMIN.renderApprovals === 'function') window.SM_ADMIN.renderApprovals(); },
      pagePasswords: () => {
        const c = document.getElementById('dashboardPasswordsCard');
        if(c && window.loadPwStatusInto) window.loadPwStatusInto(c);
      },
      pageAiAssistant: () => {
        if(typeof window.loadAIStatus === 'function') window.loadAIStatus();
      },
      pageSettings: () => { renderSettingsPage(); }
    };
    if(refreshMap[pageId]) refreshMap[pageId]();
    if(pageId === 'pageKDS'){
      if(typeof startKDSAutoRefresh === 'function') startKDSAutoRefresh();
    } else if(typeof stopKDSAutoRefresh === 'function'){
      stopKDSAutoRefresh();
    }
  }

  // ============================================================
  // 7. FOLDER STATUS UI
  // ============================================================
  function updateFolderStatusUI(){
    const status = document.getElementById('folderStatusMini');
    if(!status) return;
    const mode = APP.settings.storageMode || 'sheets';
    if(mode === 'sheets'){
      if(APP.gsStatus === 'connected'){ status.className = 'folder-status connected'; status.innerHTML = `🟢 Google Sheets Connected`; }
      else if(APP.gsStatus === 'connecting'){ status.className = 'folder-status'; status.innerHTML = `🟡 Connecting...`; }
      else { status.className = 'folder-status'; status.innerHTML = `🔴 Sheets not connected`; }
      return;
    }
    if(mode === 'local'){ status.className = 'folder-status connected'; status.innerHTML = `🟢 LocalStorage only`; return; }
    if(APP.folderReady){ status.className = 'folder-status connected'; status.innerHTML = `🟢 Local Folder: ${escapeHtml(APP.folderName || 'Connected')}`; }
    else if(APP.folderNeedsReconnect){
      status.className = 'folder-status';
      status.innerHTML = `<button type="button" class="btn btn-warning btn-sm btn-block" onclick="reconnectFolder()" style="justify-content:flex-start;gap:6px;">
        <i class="fas fa-plug"></i> Reconnect "${escapeHtml(APP.folderName || 'folder')}"</button>`;
    } else { status.className = 'folder-status'; status.innerHTML = `🔴 No folder`; }
  }

  // ============================================================
  // 8. AUTO SHIFT MANAGEMENT
  // ============================================================
  function getShiftForOrder(order){
    const orderTime = new Date(order.timestamp).getTime();
    for(const shift of APP.shifts){
      const start = new Date(shift.startTime).getTime();
      const end = shift.endTime ? new Date(shift.endTime).getTime() : Date.now();
      if(orderTime >= start && orderTime <= end) return shift;
    }
    return null;
  }

  function getCurrentBusinessDayShiftId(){
    const bday = currentBusinessDay();
    return `SHIFT-${bday.replace(/-/g, '')}-001`;
  }

  function getOrCreateCurrentShift(){
    const shiftId = getCurrentBusinessDayShiftId();
    let shift = APP.shifts.find(s => s.id === shiftId);
    if(shift){ shift.status = 'active'; APP.currentShift = shift; return shift; }

    const oldActive = APP.shifts.find(s => s.status === 'active');
    if(oldActive && oldActive.id !== shiftId){
      oldActive.status = 'closed';
      oldActive.endTime = oldActive.endTime || new Date().toISOString();
      const oldOrders = APP.orders.filter(o => o.shiftId === oldActive.id);
      oldActive.stats = oldActive.stats || {};
      oldActive.stats.totalOrders = oldOrders.length;
      oldActive.stats.totalSales = oldOrders.reduce((s, o) => s + (o.total || 0), 0);
      oldActive.stats.totalPaid = oldOrders.filter(o => o.status === 'paid').reduce((s, o) => s + (o.total || 0), 0);
      oldActive.stats.totalPending = oldOrders.filter(o => o.status === 'pending').reduce((s, o) => s + (o.total || 0), 0);
      oldActive.stats.cash = oldOrders.filter(o => o.paymentMethod === 'Cash').reduce((s, o) => s + (o.total || 0), 0);
      oldActive.stats.card = oldOrders.filter(o => o.paymentMethod === 'Card').reduce((s, o) => s + (o.total || 0), 0);
      oldActive.stats.online = oldOrders.filter(o => o.paymentMethod === 'Online').reduce((s, o) => s + (o.total || 0), 0);
    }

    const newShift = {
      id: shiftId, number: APP.shifts.length + 1,
      startTime: new Date().toISOString(), endTime: null,
      status: 'active', note: 'Auto-generated shift (11 AM → 4 AM)',
      auto: true,
      stats: { totalOrders: 0, totalSales: 0, totalPaid: 0, totalPending: 0, cash: 0, card: 0, online: 0 }
    };
    APP.shifts.push(newShift);
    APP.currentShift = newShift;
    return newShift;
  }

  function refreshShiftStats(shiftId){
    const shift = APP.shifts.find(s => s.id === shiftId);
    if(!shift) return;
    const shiftOrders = APP.orders.filter(o => o.shiftId === shiftId);
    const active = shiftOrders.filter(activeOrder);
    shift.stats = shift.stats || {};
    shift.stats.totalOrders = active.length;
    shift.stats.totalSales = shiftOrders.filter(o => o.status !== 'cancelled').reduce((s, o) => s + (Number(o.total)||0), 0);
    shift.stats.totalPaid = active.reduce((s, o) => s + (Number(o.paid)||0), 0);
    shift.stats.totalPending = active.reduce((s, o) => s + orderRemaining(o), 0);
    shift.stats.cash = 0; shift.stats.card = 0; shift.stats.online = 0;
    active.forEach(o => {
      const txs = Array.isArray(o.paymentTransactions) && o.paymentTransactions.length ? o.paymentTransactions : ((Number(o.paid)||0)>0 ? [{amount:o.paid,method:o.paymentMethod}] : []);
      txs.forEach(tx => { const amount=Number(tx.amount)||0; if(tx.method==='Cash') shift.stats.cash+=amount; else if(tx.method==='Card') shift.stats.card+=amount; else if(tx.method==='Online') shift.stats.online+=amount; });
    });
  }

  function getCurrentShiftOrders(){
    if(!APP.currentShift) return [];
    return APP.orders.filter(o => o.shiftId === APP.currentShift.id);
  }

  function updateShiftUI(){
    const shiftLabel = document.getElementById('currentShiftLabel');
    const shiftBadge = document.getElementById('currentShiftBadge');
    const shiftBadgeText = document.getElementById('shiftBadgeText');
    const shiftStatusMini = document.getElementById('shiftStatusMini');

    if(APP.currentShift){
      const label = APP.currentShift.auto
        ? `Auto Shift · ${APP.currentShift.id.split('-').slice(0,2).join('-')}`
        : `Shift #${APP.currentShift.number}`;
      if(shiftLabel) shiftLabel.textContent = label;
      if(shiftBadgeText) shiftBadgeText.textContent = label;
      if(shiftBadge){ shiftBadge.className = 'badge badge-success'; shiftBadge.style.cssText = 'font-size:0.8rem;padding:6px 14px;'; }
      if(shiftStatusMini){ shiftStatusMini.className = 'shift-status-mini'; shiftStatusMini.innerHTML = `<i class="fas fa-clock"></i> <span>${label}</span>`; }
    } else {
      if(shiftLabel) shiftLabel.textContent = 'Loading...';
      if(shiftBadgeText) shiftBadgeText.textContent = 'Loading...';
      if(shiftBadge){ shiftBadge.className = 'badge badge-danger'; shiftBadge.style.cssText = 'font-size:0.8rem;padding:6px 14px;'; }
      if(shiftStatusMini){ shiftStatusMini.className = 'shift-status-mini no-shift'; shiftStatusMini.innerHTML = `<i class="fas fa-clock"></i> <span>Loading...</span>`; }
    }
  }

  function renderShiftPage(){
    updateShiftUI();
    const statsEl = document.getElementById('shiftStats');
    const currentCard = document.getElementById('currentShiftCard');
    const historyEl = document.getElementById('shiftHistoryList');

    if(statsEl){
      const totalShifts = APP.shifts.length;
      const activeShift = APP.currentShift ? 1 : 0;
      const totalSalesAllShifts = APP.shifts.reduce((s, sh) => s + (sh.stats?.totalSales || 0), 0);
      const totalPendingAllShifts = APP.shifts.reduce((s, sh) => s + (sh.stats?.totalPending || 0), 0);
      statsEl.innerHTML = `
        <div class="stat-card"><div class="label">Total Shifts</div><div class="value">${totalShifts}</div></div>
        <div class="stat-card ${activeShift ? 'green' : 'red'}"><div class="label">Active Shift</div><div class="value">${activeShift ? 'Yes' : 'No'}</div></div>
        <div class="stat-card blue"><div class="label">Total Sales (All)</div><div class="value">Rs. ${money(totalSalesAllShifts)}</div></div>
        <div class="stat-card warning"><div class="label">Total Pending (All)</div><div class="value">Rs. ${money(totalPendingAllShifts)}</div></div>
      `;
    }

    if(currentCard && APP.currentShift){
      currentCard.style.display = 'block';
      const s = APP.currentShift;
      const shiftOrders = getCurrentShiftOrders();
      const paidOrders = shiftOrders.filter(o => o.status === 'paid');
      const pendingOrders = shiftOrders.filter(o => o.status === 'pending');
      const totalSales = shiftOrders.reduce((sum, o) => sum + (o.total || 0), 0);
      const totalPaid = paidOrders.reduce((sum, o) => sum + (o.total || 0), 0);
      const totalPending = pendingOrders.reduce((sum, o) => sum + (o.total || 0), 0);
      const duration = Math.floor((Date.now() - new Date(s.startTime).getTime()) / 60000);
      document.getElementById('currentShiftDetails').innerHTML = `
        <div class="shift-card">
          <div class="shift-header">
            <div>
              <div class="shift-id">${escapeHtml(s.id)}</div>
              <div class="shift-time">Started: ${formatDate(s.startTime)}</div>
              ${s.auto ? '<div class="shift-time mt-4"><span class="badge badge-info">AUTO</span></div>' : ''}
            </div>
            <div style="text-align:right;">
              <span class="badge badge-success">ACTIVE</span>
              <div class="shift-time mt-4">Duration: ${Math.floor(duration/60)}h ${duration%60}m</div>
            </div>
          </div>
          <div class="shift-stats-grid">
            <div class="shift-stat"><div class="label">Orders</div><div class="value">${shiftOrders.length}</div></div>
            <div class="shift-stat"><div class="label">Total Sales</div><div class="value">Rs. ${money(totalSales)}</div></div>
            <div class="shift-stat"><div class="label">Paid</div><div class="value">Rs. ${money(totalPaid)}</div></div>
            <div class="shift-stat"><div class="label">Pending</div><div class="value">Rs. ${money(totalPending)}</div></div>
          </div>
        </div>
      `;
    } else if(currentCard){ currentCard.style.display = 'none'; }

    if(historyEl){
      const closedShifts = APP.shifts.filter(s => s.status === 'closed').sort((a,b) => new Date(b.endTime || 0) - new Date(a.endTime || 0));
      if(closedShifts.length === 0){
        historyEl.innerHTML = `<div class="empty-state"><i class="fas fa-clock-rotate-left"></i><h4>No closed shifts yet</h4></div>`;
      } else {
        historyEl.innerHTML = `<div class="table-wrap">
          <table>
            <thead><tr><th>Shift ID</th><th>Start</th><th>End</th><th>Orders</th><th>Sales</th><th>Paid</th><th>Pending</th><th></th></tr></thead>
            <tbody>
              ${closedShifts.map(s => `
                <tr class="shift-history-row" onclick="viewShiftDetail('${escapeStr(s.id)}')">
                  <td><b>${escapeHtml(s.id)}</b></td>
                  <td class="fs-sm">${formatDate(s.startTime)}</td>
                  <td class="fs-sm">${formatDate(s.endTime)}</td>
                  <td>${s.stats?.totalOrders || 0}</td>
                  <td><b>Rs. ${money(s.stats?.totalSales || 0)}</b></td>
                  <td class="text-success">Rs. ${money(s.stats?.totalPaid || 0)}</td>
                  <td class="${(s.stats?.totalPending || 0) > 0 ? 'text-danger' : ''}">Rs. ${money(s.stats?.totalPending || 0)}</td>
                  <td><button class="btn btn-outline btn-sm"><i class="fas fa-eye"></i></button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>`;
      }
    }
  }

  function viewShiftDetail(shiftId){
    const shift = APP.shifts.find(s => s.id === shiftId);
    if(!shift) return;
    const shiftOrders = APP.orders.filter(o => o.shiftId === shiftId);
    const paidOrders = shiftOrders.filter(o => o.status === 'paid');
    const pendingOrders = shiftOrders.filter(o => o.status === 'pending');
    const totalSales = shiftOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    const totalPaid = paidOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    const totalPending = pendingOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    let cash = 0, card = 0, online = 0;
    paidOrders.forEach(o => {
      if(o.paymentMethod === 'Cash') cash += (o.total || 0);
      else if(o.paymentMethod === 'Card') card += (o.total || 0);
      else if(o.paymentMethod === 'Online') online += (o.total || 0);
    });

    let html = `
      <div class="shift-card">
        <div class="shift-header">
          <div>
            <div class="shift-id">${escapeHtml(shift.id)}</div>
            <div class="shift-time">${formatDate(shift.startTime)} → ${formatDate(shift.endTime)}</div>
            ${shift.auto ? '<div class="shift-time mt-4"><span class="badge badge-info">AUTO</span></div>' : ''}
          </div>
          <span class="badge ${shift.status === 'active' ? 'badge-success' : 'badge-muted'}">${shift.status.toUpperCase()}</span>
        </div>
        <div class="shift-stats-grid">
          <div class="shift-stat"><div class="label">Orders</div><div class="value">${shiftOrders.length}</div></div>
          <div class="shift-stat"><div class="label">Sales</div><div class="value">Rs. ${money(totalSales)}</div></div>
          <div class="shift-stat"><div class="label">Paid</div><div class="value">Rs. ${money(totalPaid)}</div></div>
          <div class="shift-stat"><div class="label">Pending</div><div class="value">Rs. ${money(totalPending)}</div></div>
        </div>
      </div>
      <h4 class="mt-16 mb-8"><i class="fas fa-credit-card"></i> Payment Breakdown</h4>
      <div class="grid grid-3">
        <div class="stat-card"><div class="label">Cash</div><div class="value">Rs. ${money(cash)}</div></div>
        <div class="stat-card"><div class="label">Card</div><div class="value">Rs. ${money(card)}</div></div>
        <div class="stat-card"><div class="label">Online</div><div class="value">Rs. ${money(online)}</div></div>
      </div>
    `;
    if(pendingOrders.length > 0){
      html += `
        <h4 class="mt-16 mb-8 text-danger"><i class="fas fa-exclamation-circle"></i> Pending Orders (Rs. ${money(totalPending)})</h4>
        <div class="table-wrap"><table class="table-compact">
          <thead><tr><th>Order#</th><th>Customer</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr></thead>
          <tbody>${pendingOrders.map(o => `
            <tr>
              <td><b>${escapeHtml(o.id)}</b></td>
              <td>${escapeHtml(o.customer || 'Walk-in')}</td>
              <td>Rs. ${money(o.total)}</td>
              <td>Rs. ${money(o.paid || 0)}</td>
              <td class="text-danger"><b>Rs. ${money((o.total || 0) - (o.paid || 0))}</b></td>
              <td><span class="badge badge-warning">PENDING</span></td>
            </tr>`).join('')}
          </tbody>
        </table></div>
      `;
    }
    html += `
      <h4 class="mt-16 mb-8"><i class="fas fa-receipt"></i> All Orders (${shiftOrders.length})</h4>
      <div class="table-wrap"><table class="table-compact">
        <thead><tr><th>Order#</th><th>Time</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th></tr></thead>
        <tbody>${shiftOrders.slice(0, 50).map(o => `
          <tr>
            <td><b>${escapeHtml(o.id)}</b></td>
            <td class="fs-xs">${formatDate(o.timestamp)}</td>
            <td>${escapeHtml(o.customer || 'Walk-in')}</td>
            <td>${(o.items || []).length} items</td>
            <td>Rs. ${money(o.total)}</td>
            <td><span class="badge ${o.status === 'paid' ? 'badge-success' : 'badge-warning'}">${o.status}</span></td>
          </tr>`).join('')}
        </tbody>
      </table></div>
    `;
    document.getElementById('shiftDetailContent').innerHTML = html;
    document.getElementById('shiftDetailModal').dataset.shiftId = shiftId;
    openModal('shiftDetailModal');
  }

  function printShiftReport(){
    const shiftId = document.getElementById('shiftDetailModal').dataset.shiftId;
    const shift = APP.shifts.find(s => s.id === shiftId);
    if(!shift) return;
    const shiftOrders = APP.orders.filter(o => o.shiftId === shiftId);
    const paidOrders = shiftOrders.filter(o => o.status === 'paid');
    const pendingOrders = shiftOrders.filter(o => o.status === 'pending');
    const totalSales = shiftOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    const totalPaid = paidOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    const totalPending = pendingOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    let txt = logoText();
    txt += `SHIFT REPORT\nShift ID: ${shift.id}\nStart: ${new Date(shift.startTime).toLocaleString()}\nEnd: ${shift.endTime ? new Date(shift.endTime).toLocaleString() : 'ACTIVE'}\n`;
    txt += '='.repeat(32) + '\n';
    txt += `Total Orders:   ${shiftOrders.length}\nTotal Sales:    Rs. ${money(totalSales)}\nTotal Paid:     Rs. ${money(totalPaid)}\nTotal Pending:  Rs. ${money(totalPending)}\n`;
    txt += '='.repeat(32) + '\n';
    if(pendingOrders.length > 0){
      txt += `\nPENDING ORDERS:\n`;
      pendingOrders.forEach(o => { txt += `${o.id} - ${o.customer} - Due: Rs. ${money((o.total||0) - (o.paid||0))}\n`; });
    }
    printReceipt(txt, `Shift Report - ${shift.id}`);
  }

  // ============================================================
  // 9. ORDER ID GENERATION
  // ============================================================
  function getNextOrderId(){
    const prefix = 'ORD-';
    let maxNum = APP.orderIdCounter || 1000;
    APP.orders.forEach(o => {
      if(o.id && o.id.startsWith(prefix)){
        const num = parseInt(o.id.replace(prefix, ''), 10);
        if(!isNaN(num) && num > maxNum) maxNum = num;
      }
    });
    try{
      const storedCounter = localStorage.getItem('sm_order_counter');
      if(storedCounter){
        const storedNum = parseInt(storedCounter, 10);
        if(!isNaN(storedNum) && storedNum > maxNum) maxNum = storedNum;
      }
    }catch(e){}
    const nextId = maxNum + 1;
    APP.orderIdCounter = nextId;
    try{ localStorage.setItem('sm_order_counter', String(nextId)); }catch(e){}
    return `${prefix}${String(nextId).padStart(4, '0')}`;
  }

  function loadOrderCounter(){
    try{
      const stored = localStorage.getItem('sm_order_counter');
      if(stored) APP.orderIdCounter = parseInt(stored, 10) || 1000;
    }catch(e){}
    let maxNum = APP.orderIdCounter;
    APP.orders.forEach(o => {
      if(o.id && o.id.startsWith('ORD-')){
        const num = parseInt(o.id.replace('ORD-', ''), 10);
        if(!isNaN(num) && num > maxNum) maxNum = num;
      }
    });
    APP.orderIdCounter = maxNum;
  }

  async function saveOrderCounter(){
    try{ localStorage.setItem('sm_order_counter', String(APP.orderIdCounter)); }catch(e){}
    await saveFile('orderCounter', { counter: APP.orderIdCounter });
  }

  // ============================================================
  // 10. DATA LOADING & SAVING
  // ============================================================
  function mergeHistory_(local, other, keyFn, timeFn, pickFn){
    const map = new Map();
    asArray_(local).concat(asArray_(other)).forEach(r => {
      if(!r || typeof r !== 'object') return;
      const k = keyFn(r);
      if(!map.has(k)) map.set(k, r);
      else if(pickFn) map.set(k, pickFn(map.get(k), r));
    });
    const t = r => Date.parse(timeFn(r) || '') || 0;
    return Array.from(map.values()).sort((x, y) => t(y) - t(x));
  }

  async function loadHistoryArrays_(){
    const useFiles = (APP.settings.storageMode || 'sheets') === 'files' && APP.folderReady && APP.folder;
    const specs = [
      ['deletedOrders', 'smfoods_local_deleted_orders_v1', 'DeletedOrders.txt', r => r.orderId + '|' + r.deletedAt, r => r.deletedAt, null],
      ['editHistory',   'smfoods_local_edits_v1',          'EditHistory.txt',   r => r.id || (r.orderId + '|' + (r.at || r.editedAt)), r => r.at || r.editedAt || r.timestamp, null],
      ['auditLog',      'smfoods_local_audit_v1',          'AuditLog.txt',      r => [r.at, r.actor, r.action, r.orderId].join('|'), r => r.at, null],
      ['approvals',     'smfoods_local_approvals_v1',      'Approvals.txt',     r => r.id, r => r.requestedAt,
        (a, b) => (a.status === 'pending' && b.status && b.status !== 'pending') ? b : a]
    ];
    for(const [prop, lsKey, fname, keyFn, timeFn, pickFn] of specs){
      let rows = asArray_(lsGet_(lsKey, []));
      if(useFiles){
        let fromFile = [];
        try{ fromFile = asArray_(await readJSON(fname, [])); }catch(e){}
        rows = mergeHistory_(rows, fromFile, keyFn, timeFn, pickFn);
        try{ localStorage.setItem(lsKey, JSON.stringify(rows)); }catch(e){}
      }
      APP[prop] = rows;
    }
    APP.editHistory.forEach(e => {
      if(!e.at) e.at = e.editedAt || e.timestamp;
      if(!e.actorName) e.actorName = e.editedBy;
      if(!e.actorRole) e.actorRole = e.role;
      if(!Array.isArray(e.changes)){
        try{ e.changes = (typeof SMCALC !== 'undefined' && SMCALC.diffOrders && e.before && e.after) ? SMCALC.diffOrders(e.before, e.after) : []; }
        catch(err){ e.changes = []; }
      }
    });
  }

  function normalizeAppArrays_(){
    ['orders','inventory','customers','pointsHistory','employees','salaries','advances','tables','reservations',
     'deliveries','deliveryZones','shifts','deletedOrders','editHistory','auditLog','approvals']
      .forEach(k => { APP[k] = asArray_(APP[k]); });
    ['expenses','attendance'].forEach(k => { APP[k] = asObject_(APP[k]); });
  }

  async function refreshFromFile(cb){
    await loadAllData();
    if(typeof cb === 'function') cb();
  }

  async function loadAllData(){
    showLoading();
    try{
      if(APP.folderReady && APP.folder){
        const menuData = await readJSON('Menu.txt', { menu: [], deals: [] });
        if(menuData && !Array.isArray(menuData)){
          APP.menu = Array.isArray(menuData.menu) ? menuData.menu : [];
          APP.deals = Array.isArray(menuData.deals) ? menuData.deals : [];
        } else if(Array.isArray(menuData)){ APP.menu = menuData; APP.deals = []; }

        const fileOrders = await readJSONLines('Orders.txt');
        let lsOrders = [];
        try{ lsOrders = JSON.parse(localStorage.getItem('sm_orders') || '[]'); }catch(e){}
        if(!Array.isArray(lsOrders)) lsOrders = [];
        if(fileOrders.length === 0 && lsOrders.length > 0){
          APP.orders = lsOrders;
        } else if(lsOrders.length === 0 && fileOrders.length > 0){
          APP.orders = fileOrders;
        } else {
          const byId = {};
          lsOrders.forEach(o => { byId[o.id] = o; });
          fileOrders.forEach(o => { byId[o.id] = o; });
          APP.orders = Object.values(byId);
        }
        APP.orders = asArray_(APP.orders);
        APP.expenses = asObject_(await readJSON('Expenses.txt', {}));
        APP.inventory = asArray_(await readJSON('Inventory.txt', []));
        APP.customers = asArray_(await readJSON('Customers.txt', []));
        APP.pointsHistory = asArray_(await readJSON('PointsHistory.txt', []));
        APP.employees = asArray_(await readJSON('Employees.txt', []));
        APP.attendance = asObject_(await readJSON('Attendance.txt', {}));
        APP.salaries = asArray_(await readJSON('Salaries.txt', []));
        APP.advances = asArray_(await readJSON('Advances.txt', []));
        APP.tables = asArray_(await readJSON('Tables.txt', []));
        APP.reservations = asArray_(await readJSON('Reservations.txt', []));
        APP.deliveries = asArray_(await readJSON('Deliveries.txt', []));
        APP.deliveryZones = asArray_(await readJSON('DeliveryZones.txt', []));
        APP.shifts = asArray_(await readJSON('Shifts.txt', []));

        const lsList = (k) => { try{ const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; }catch(e){ return []; } };
        if(APP.menu.length === 0){
          try{
            const m = JSON.parse(localStorage.getItem('sm_menu_data') || 'null');
            if(m && Array.isArray(m.menu) && m.menu.length > 0){ APP.menu = m.menu; APP.deals = m.deals || APP.deals || []; }
          }catch(e){}
        }
        if(APP.customers.length === 0){ const v = lsList('sm_customers'); if(v.length) APP.customers = v; }
        if(APP.employees.length === 0){ const v = lsList('sm_employees'); if(v.length) APP.employees = v; }
        if(APP.tables.length === 0){ const v = lsList('sm_tables'); if(v.length) APP.tables = v; }

        const settings = await readJSON('Settings.txt', null);
        if(settings) Object.assign(APP.settings, settings);
        const loyalty = await readJSON('LoyaltySettings.txt', null);
        if(loyalty) Object.assign(APP.loyaltySettings, loyalty);
        const kds = await readJSON('KDSSettings.txt', null);
        if(kds) Object.assign(APP.kdsSettings, kds);
        const counterData = await readJSON('OrderCounter.txt', null);
        if(counterData && counterData.counter) APP.orderIdCounter = counterData.counter;
      } else {
        const menuLS = localStorage.getItem('sm_menu_data');
        if(menuLS){
          try{
            const p = JSON.parse(menuLS);
            if(p.menu){ APP.menu = p.menu; APP.deals = p.deals || []; }
            else if(Array.isArray(p)){ APP.menu = p; APP.deals = []; }
          }catch(e){}
        }
        APP.orders = asArray_(lsGet_('sm_orders', []));
        APP.expenses = asObject_(lsGet_('sm_expenses', {}));
        APP.inventory = asArray_(lsGet_('sm_inventory', []));
        APP.customers = asArray_(lsGet_('sm_customers', []));
        APP.pointsHistory = asArray_(lsGet_('sm_points_history', []));
        APP.employees = asArray_(lsGet_('sm_employees', []));
        APP.attendance = asObject_(lsGet_('sm_attendance', {}));
        APP.salaries = asArray_(lsGet_('sm_salaries', []));
        APP.advances = asArray_(lsGet_('sm_advances', []));
        APP.tables = asArray_(lsGet_('sm_tables', []));
        APP.reservations = asArray_(lsGet_('sm_reservations', []));
        APP.deliveries = asArray_(lsGet_('sm_deliveries', []));
        APP.deliveryZones = asArray_(lsGet_('sm_delivery_zones', []));
        APP.shifts = asArray_(lsGet_('sm_shifts', []));
      }

      await loadHistoryArrays_();
      normalizeAppArrays_();

      const CURRENT_MENU_REVISION = 'sm_menu_v2026_11_update';
      const storedRevision = localStorage.getItem('sm_menu_revision');
      const hasDefaultMenu = typeof window !== 'undefined' && window.SM_DEFAULT_MENU_DATA && Array.isArray(window.SM_DEFAULT_MENU_DATA.menu);

      if ((storedRevision !== CURRENT_MENU_REVISION || !APP.menu || APP.menu.length === 0) && hasDefaultMenu) {
        APP.menu = JSON.parse(JSON.stringify(window.SM_DEFAULT_MENU_DATA.menu));
        APP.deals = JSON.parse(JSON.stringify(window.SM_DEFAULT_MENU_DATA.deals || []));
        localStorage.setItem('sm_menu_data', JSON.stringify({ menu: APP.menu, deals: APP.deals }));
        localStorage.setItem('sm_menu_revision', CURRENT_MENU_REVISION);
      }

      APP.menu.forEach(cat => { if(!cat.items) cat.items = []; });
      APP.customers.forEach(c => {
        if(c.points == null) c.points = 0;
        if(c.totalSpent == null) c.totalSpent = 0;
        if(c.visits == null) c.visits = 0;
        if(!c.tier) c.tier = calcTier(c.totalSpent);
        if(!c.createdAt) c.createdAt = new Date().toISOString();
      });
      APP.employees.forEach(e => {
        if(!e.id) e.id = uid('EMP');
        if(e.status == null) e.status = 'active';
        if(e.salary == null) e.salary = 0;
      });
      APP.advances.forEach(a => { if(a.deducted == null) a.deducted = false; });

      APP.orders.forEach(o => {
        if(!o.shiftId){
          const shift = getShiftForOrder(o);
          if(shift) o.shiftId = shift.id;
        }
      });

      loadOrderCounter();
      saveToLocalStorage();
    }catch(e){
      console.error('Load error:', e);
      toast('Load error: ' + e.message, 'error');
    }finally{ hideLoading(); }
  }

  let __smSuppressDirty = false;
  let __smSyncDirty = false;
  let __smLastSyncedSig = '';
  let __smLastSyncedDomains = null;
  let __smAutoSyncBusy = false;

  try{ __smSyncDirty = localStorage.getItem('sm_sync_dirty_v1') === '1'; }catch(e){}

  function setSyncDirty_(flag){
    __smSyncDirty = !!flag;
    try{
      if(__smSyncDirty) localStorage.setItem('sm_sync_dirty_v1', '1');
      else localStorage.removeItem('sm_sync_dirty_v1');
    }catch(e){}
  }

  function hashStr_(s){
    s = String(s || '');
    let h = 2166136261;
    for(let i = 0; i < s.length; i++){
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function computeDomainSigs_(){
    const ordersSig = (APP.orders || []).map(o => [
      o.id, o.status || '', Number(o.total) || 0, Number(o.paid) || 0,
      (o.items || []).length, o.editedAt || '', o.updatedAt || '', o.paymentMethod || ''
    ].join(':')).join(';');

    const menuSig = (APP.menu || []).map(c =>
      (c.category || '') + ':' + (c.items || []).map(it => (it.name||'') + '|' + (it.size||'') + '|' + (it.price||0)).join(',')
    ).join(';');

    const dealsSig = (APP.deals || []).map(d => (d.title||'') + '|' + (d.price||0) + '|' + (d.description||'')).join(';');

    const expKeys = Object.keys(APP.expenses || {}).sort();
    const expensesSig = expKeys.map(k =>
      k + ':' + ((APP.expenses[k] || []).map(e => (e.time||'') + '|' + (e.desc||'') + '|' + (e.amount||0) + '|' + (e.shiftId||'')).join(','))
    ).join(';');

    const shiftsSig = (APP.shifts || []).map(s => [
      s.id, s.status || '', s.stats?.totalOrders || 0, s.stats?.totalSales || 0, s.stats?.totalPaid || 0, s.stats?.totalPending || 0
    ].join(':')).join(';');

    return {
      orders: hashStr_(ordersSig),
      menu: hashStr_(menuSig + '||' + dealsSig),
      inventory: hashStr_(JSON.stringify(APP.inventory || [])),
      expenses: hashStr_(expensesSig),
      customers: hashStr_(JSON.stringify(APP.customers || [])),
      employees: hashStr_(JSON.stringify(APP.employees || [])),
      attendance: hashStr_(JSON.stringify(APP.attendance || {})),
      salaries: hashStr_(JSON.stringify(APP.salaries || [])),
      advances: hashStr_(JSON.stringify(APP.advances || [])),
      shifts: hashStr_(shiftsSig),
      tables: hashStr_(JSON.stringify(APP.tables || [])),
      reservations: hashStr_(JSON.stringify(APP.reservations || [])),
      deliveries: hashStr_(JSON.stringify(APP.deliveries || [])),
      deliveryZones: hashStr_(JSON.stringify(APP.deliveryZones || [])),
      settings: hashStr_(JSON.stringify(sanitizeSettings_(APP.settings || {})))
    };
  }

  function saveToLocalStorage(){
    try{
      localStorage.setItem('sm_menu_data', JSON.stringify({ menu: APP.menu, deals: APP.deals }));
      localStorage.setItem('sm_orders', JSON.stringify(APP.orders));
      localStorage.setItem('sm_expenses', JSON.stringify(APP.expenses));
      localStorage.setItem('sm_inventory', JSON.stringify(APP.inventory));
      localStorage.setItem('sm_customers', JSON.stringify(APP.customers));
      localStorage.setItem('sm_points_history', JSON.stringify(APP.pointsHistory));
      localStorage.setItem('sm_employees', JSON.stringify(APP.employees));
      localStorage.setItem('sm_attendance', JSON.stringify(APP.attendance));
      localStorage.setItem('sm_salaries', JSON.stringify(APP.salaries));
      localStorage.setItem('sm_advances', JSON.stringify(APP.advances));
      localStorage.setItem('sm_tables', JSON.stringify(APP.tables));
      localStorage.setItem('sm_reservations', JSON.stringify(APP.reservations));
      localStorage.setItem('sm_deliveries', JSON.stringify(APP.deliveries));
      localStorage.setItem('sm_delivery_zones', JSON.stringify(APP.deliveryZones));
      localStorage.setItem('sm_shifts', JSON.stringify(APP.shifts));
      localStorage.setItem('sm_order_counter', String(APP.orderIdCounter));
      if(!__smSuppressDirty) setSyncDirty_(true);
    }catch(e){}
  }

  function buildAllSyncPayload_(){
    return {
      orders: ordersToRows_(APP.orders),
      menu: APP.menu,
      deals: APP.deals,
      inventory: inventoryToRows_(APP.inventory),
      expenses: APP.expenses,
      customers: customersToRows_(APP.customers),
      pointsHistory: pointsHistoryToRows_(APP.pointsHistory),
      employees: employeesToRows_(APP.employees),
      attendance: attendanceToRows_(APP.attendance),
      salaries: salariesToRows_(APP.salaries),
      advances: advancesToRows_(APP.advances),
      shifts: shiftsToRows_(APP.shifts),
      tables: tablesToRows_(APP.tables),
      reservations: reservationsToRows_(APP.reservations),
      deliveries: deliveriesToRows_(APP.deliveries),
      deliveryZones: zonesToRows_(APP.deliveryZones),
      orderCounter: { counter: APP.orderIdCounter || 1000 },
      loyaltySettings: APP.loyaltySettings,
      kdsSettings: APP.kdsSettings,
      settings: sanitizeSettings_(APP.settings)
    };
  }

  function computeSyncSig_(){
    try{
      const d = computeDomainSigs_();
      return Object.keys(d).sort().map(k => k + '=' + d[k]).join('|') + '|ctr=' + (APP.orderIdCounter || 0);
    }catch(e){ return String(Date.now()); }
  }

  async function saveFile(key, data, isLines = false){
    saveToLocalStorage();
    const mode = APP.settings.storageMode || 'sheets';

    if(mode === 'sheets'){
      try{
        const res = await gsSave(key, data);
        if(res && res.ok === false){
          if(res.error === 'auth_required' || res.error === 'offline'){
            warnAuthOnce_('[Sheets] ' + key + ' not synced (' + res.error + ') — data saved in localStorage only');
            return true;
          }
          console.warn('[Sheets] save failed for ' + key + ':', res.message || res.error);
          return false;
        }
        return true;
      }catch(e){
        const msg = String(e.message || e);
        if(msg.indexOf('auth_required') >= 0 || msg.indexOf('offline') >= 0){
          warnAuthOnce_('[Sheets] ' + key + ' not synced (' + msg + ') — data saved in localStorage only');
          return true;
        }
        console.warn('Google Sheets save failed, kept in localStorage only:', e);
        return false;
      }
    }

    if(mode === 'files'){
      if(!APP.folder){
        if(typeof toast === 'function' && !window.__folderWarningShown){
          toast('Folder connect nahi hai — Settings → Connect Folder karein. Data sirf browser mein save ho raha hai.', 'warning', 6000);
          window.__folderWarningShown = true;
          setTimeout(() => { window.__folderWarningShown = false; }, 60000);
        }
        return false;
      }
      const files = {
        menu: 'Menu.txt', orders: 'Orders.txt', expenses: 'Expenses.txt',
        inventory: 'Inventory.txt', customers: 'Customers.txt', pointsHistory: 'PointsHistory.txt',
        employees: 'Employees.txt', attendance: 'Attendance.txt', salaries: 'Salaries.txt',
        advances: 'Advances.txt', tables: 'Tables.txt', reservations: 'Reservations.txt',
        deliveries: 'Deliveries.txt', deliveryZones: 'DeliveryZones.txt', shifts: 'Shifts.txt',
        orderCounter: 'OrderCounter.txt', loyaltySettings: 'LoyaltySettings.txt',
        kdsSettings: 'KDSSettings.txt', settings: 'Settings.txt',
        auditLog: 'AuditLog.txt', deletedOrders: 'DeletedOrders.txt',
        editHistory: 'EditHistory.txt', approvals: 'Approvals.txt'
      };
      const fname = files[key];
      if(!fname) return false;
      if(key === 'menu') return await writeJSON(fname, { menu: APP.menu, deals: APP.deals });
      if(isLines) return await writeJSONLines(fname, data);
      return await writeJSON(fname, data);
    }

    return true;
  }

  // ============================================================
  // 10a. GOOGLE SHEETS
  // ============================================================
  const GS_SHEET_MAP = {
    menu: 'Menu', orders: 'Orders', inventory: 'Inventory', customers: 'Customers',
    pointsHistory: 'PointsHistory', employees: 'Employees', salaries: 'Salaries',
    advances: 'Advances', tables: 'Tables', reservations: 'Reservations',
    deliveries: 'Deliveries', deliveryZones: 'DeliveryZones', shifts: 'Shifts'
  };

  function gsUrl(){
    return String((APP.settings && APP.settings.googleSheetURL) || localStorage.getItem('sm_gs_url') || '').trim();
  }

  async function gsFetch(action, params = {}){
    if(action === 'ping'){
      const ok = await (window.SM_SECURE ? window.SM_SECURE.testConnection() : Promise.resolve(false));
      return { ok };
    }
    if(!window.SM_SECURE) throw new Error('Security module not loaded');
    const res = await window.SM_SECURE.call(action, params);
    if(!res || !res.ok) throw new Error((res && res.message) || (res && res.error) || 'Request failed');
    return res;
  }

  async function gsPost(action, payload = {}){
    if(!window.SM_SECURE) throw new Error('Security module not loaded');
    const res = await window.SM_SECURE.call(action, payload);
    if(!res || !res.ok) throw new Error((res && res.message) || (res && res.error) || 'Request failed');
    return res;
  }

  async function gsTestConnection(){
    try{
      APP.gsStatus = 'connecting';
      updateFolderStatusUI();
      const ok = window.SM_SECURE ? await window.SM_SECURE.testConnection() : false;
      APP.gsStatus = ok ? 'connected' : 'failed';
      updateFolderStatusUI();
      return ok;
    }catch(e){
      APP.gsStatus = 'failed';
      updateFolderStatusUI();
      return false;
    }
  }

  async function gsSetup(){
    const url = gsUrl();
    if(!url) throw new Error('Google Sheet URL not set');
    const k_ = (window.SM_SECURE && window.SM_SECURE.backendKey) ? window.SM_SECURE.backendKey() : '';
    const res = await fetch(url + '?action=setup' + (k_ ? '&key=' + encodeURIComponent(k_) : ''));
    return await res.json();
  }

  function gsNote_(what, res){
    if(res && res.ok === false){
      if(res.error === 'auth_required' || res.error === 'offline') warnAuthOnce_('[Sheets] ' + what + ' not synced (' + res.error + ') — data saved in localStorage only');
      else console.warn('[Sheets] ' + what + ' failed:', res.message || res.error);
    }
    return res;
  }

  async function gsReplaceSheet(sheet, dataArray){ return gsNote_('replace ' + sheet, await window.SM_SECURE.sheetWrite('replace', sheet, { data: dataArray })); }
  async function gsAppend(sheet, row){ return await window.SM_SECURE.sheetWrite('append', sheet, { data: row }); }
  async function gsUpdate(sheet, id, data, idField){ return await window.SM_SECURE.sheetWrite('update', sheet, { id, data, idField }); }
  async function gsDelete(sheet, id, idField){ return await window.SM_SECURE.sheetWrite('delete', sheet, { id, idField }); }
  async function gsSetSetting(key, value){ return gsNote_('setSetting ' + key, await window.SM_SECURE.setSetting(key, value)); }
  async function gsGetSetting(key){ const res = await window.SM_SECURE.getSetting(key); return res && res.ok ? res.value : null; }

  function safeParseJSON_(str, fallback){ try{ return JSON.parse(str); }catch(e){ return fallback; } }

  function ordersToRows_(orders){
    return (orders || []).map(o => ({
      ID: o.id, Timestamp: o.timestamp, Customer: o.customer, Phone: o.phone,
      OrderType: o.orderType, Items: JSON.stringify(o.items || []),
      Subtotal: o.subtotal, Tax: o.tax, Discount: o.discount,
      DeliveryCharge: o.deliveryCharge || 0, Total: o.total,
      LoyaltyDiscount: o.loyaltyDiscount || 0, LoyaltyPointsUsed: o.loyaltyPointsUsed || 0,
      LoyaltyCustomerId: o.loyaltyCustomerId || '', Paid: o.paid, Change: o.change,
      PaymentMethod: o.paymentMethod || '', PaymentTiming: o.paymentTiming,
      Status: o.status, KDSStatus: o.kdsStatus || '', TableId: o.tableId || '',
      Address: o.address || '', ShiftID: o.shiftId || '',
      Version: o.version || 1, UpdatedAt: o.updatedAt || o.editedAt || o.timestamp || '',
      UpdatedBy: o.updatedBy || '', CreatedBy: o.createdBy || '',
      Source: o.source || '', OnlineOrderID: o.onlineOrderId || '', Notes: o.notes || '', VipCard: o.vipCard || ''
    }));
  }

  function rowsToOrders_(rows){
    return (rows || []).map(r => ({
      id: r.ID,
      timestamp: r.Timestamp || new Date().toISOString(),
      customer: r.Customer || 'Walk-in Customer',
      phone: r.Phone || '',
      orderType: r.OrderType || 'Take Away',
      items: safeParseJSON_(r.Items, []),
      subtotal: Number(r.Subtotal) || 0,
      tax: Number(r.Tax) || 0,
      discount: Number(r.Discount) || 0,
      deliveryCharge: Number(r.DeliveryCharge) || 0,
      total: Number(r.Total) || 0,
      loyaltyDiscount: Number(r.LoyaltyDiscount) || 0,
      loyaltyPointsUsed: Number(r.LoyaltyPointsUsed) || 0,
      loyaltyCustomerId: r.LoyaltyCustomerId || '',
      paid: Number(r.Paid) || 0,
      change: Number(r.Change) || 0,
      paymentMethod: r.PaymentMethod || '',
      paymentTiming: r.PaymentTiming || 'Pay First',
      status: r.Status || 'pending',
      kdsStatus: r.KDSStatus || '',
      tableId: r.TableId || '',
      address: r.Address || '',
      shiftId: r.ShiftID || '',
      source: r.Source || undefined,
      onlineOrderId: r.OnlineOrderID || undefined,
      notes: r.Notes || undefined,
      vipCard: r.VipCard || undefined
    }));
  }

  function customersToRows_(list){
    return (list || []).map(c => ({
      ID: c.id, Name: c.name, Phone: c.phone, Email: c.email || '', CNIC: c.cnic || '',
      DOB: c.dob || '', Gender: c.gender || '', Address: c.address || '', Notes: c.notes || '',
      Points: c.points || 0, TotalSpent: c.totalSpent || 0, Visits: c.visits || 0,
      Tier: c.tier || 'Bronze', CreatedAt: c.createdAt || '', LastVisit: c.lastVisit || ''
    }));
  }

  // Google Sheets turns text like "786" into a number; the POS always needs text here.
  function txt_(v){ return (v === null || v === undefined) ? '' : String(v); }

  function rowsToCustomers_(rows){
    return (rows || []).map(r => ({
      id: r.ID, name: txt_(r.Name), phone: txt_(r.Phone), email: txt_(r.Email), cnic: txt_(r.CNIC), dob: r.DOB,
      gender: r.Gender, address: txt_(r.Address), notes: txt_(r.Notes),
      points: Number(r.Points) || 0, totalSpent: Number(r.TotalSpent) || 0, visits: Number(r.Visits) || 0,
      tier: r.Tier || 'Bronze', createdAt: r.CreatedAt, lastVisit: r.LastVisit
    }));
  }

  function pointsHistoryToRows_(list){
    return (list || []).map(p => ({ ID: p.id, CustomerID: p.customerId, CustomerName: p.customerName, Type: p.type, Points: p.points, Value: p.value, Timestamp: p.timestamp, Note: p.note || '' }));
  }
  function rowsToPointsHistory_(rows){
    return (rows || []).map(r => ({ id: r.ID, customerId: r.CustomerID, customerName: r.CustomerName, type: r.Type, points: Number(r.Points) || 0, value: Number(r.Value) || 0, timestamp: r.Timestamp, note: r.Note }));
  }

  function employeesToRows_(list){
    return (list || []).map(x => ({ ID: x.id, Name: x.name, Phone: x.phone, Role: x.role, CNIC: x.cnic || '', Email: x.email || '', Joining: x.joining || '', Salary: x.salary || 0, Status: x.status || 'active', Address: x.address || '', Notes: x.notes || '', CreatedAt: x.createdAt || '' }));
  }
  function rowsToEmployees_(rows){
    return (rows || []).map(r => ({ id: r.ID, name: txt_(r.Name), phone: txt_(r.Phone), role: r.Role, cnic: txt_(r.CNIC), email: r.Email, joining: r.Joining, salary: Number(r.Salary) || 0, status: r.Status || 'active', address: txt_(r.Address), notes: txt_(r.Notes), createdAt: r.CreatedAt }));
  }

  function salariesToRows_(list){
    return (list || []).map(s => ({ ID: s.id, EmpID: s.empId, EmpName: s.empName, EmpRole: s.empRole, Month: s.month, Base: s.base, Bonus: s.bonus, Deduction: s.deduction, Advance: s.advance, Net: s.net, Method: s.method, Notes: s.notes || '', Timestamp: s.timestamp, AbsentDays: s.absentDays || 0, AbsentDeduction: s.absentDeduction || 0 }));
  }
  function rowsToSalaries_(rows){
    return (rows || []).map(r => ({ id: r.ID, empId: r.EmpID, empName: r.EmpName, empRole: r.EmpRole, month: r.Month, base: Number(r.Base) || 0, bonus: Number(r.Bonus) || 0, deduction: Number(r.Deduction) || 0, advance: Number(r.Advance) || 0, net: Number(r.Net) || 0, method: r.Method, notes: r.Notes, timestamp: r.Timestamp, absentDays: Number(r.AbsentDays) || 0, absentDeduction: Number(r.AbsentDeduction) || 0 }));
  }

  function advancesToRows_(list){
    return (list || []).map(a => ({ ID: a.id, EmpID: a.empId, Amount: a.amount, Date: a.date, Reason: a.reason || '', Deducted: a.deducted ? 'TRUE' : 'FALSE', DeductedAt: a.deductedAt || '', CreatedAt: a.createdAt || '' }));
  }
  function rowsToAdvances_(rows){
    return (rows || []).map(r => ({ id: r.ID, empId: r.EmpID, amount: Number(r.Amount) || 0, date: r.Date, reason: r.Reason, deducted: String(r.Deducted).toUpperCase() === 'TRUE', deductedAt: r.DeductedAt || null, createdAt: r.CreatedAt }));
  }

  function tablesToRows_(list){
    return (list || []).map(t => ({ ID: t.id, Number: t.number, Name: t.name || '', Capacity: t.capacity, Status: t.status, CurrentOrderID: t.currentOrderId || '', OccupiedAt: t.occupiedAt || '', CreatedAt: t.createdAt || '' }));
  }
  function rowsToTables_(rows){
    return (rows || []).map(r => ({ id: r.ID, number: r.Number, name: r.Name, capacity: Number(r.Capacity) || 0, status: r.Status || 'available', currentOrderId: r.CurrentOrderID || null, occupiedAt: r.OccupiedAt || null, createdAt: r.CreatedAt }));
  }

  function reservationsToRows_(list){
    return (list || []).map(r => ({ ID: r.id, CustomerName: r.customerName, Phone: r.phone, Date: r.date, Time: r.time, Size: r.size, TableID: r.tableId || '', Notes: r.notes || '', Status: r.status, CreatedAt: r.createdAt || '', CompletedAt: r.completedAt || '' }));
  }
  function rowsToReservations_(rows){
    return (rows || []).map(r => ({ id: r.ID, customerName: r.CustomerName, phone: r.Phone, date: r.Date, time: r.Time, size: r.Size, tableId: r.TableID || null, notes: r.Notes, status: r.Status, createdAt: r.CreatedAt, completedAt: r.CompletedAt || null }));
  }

  function deliveriesToRows_(list){
    return (list || []).map(d => ({ ID: d.id, OrderID: d.orderId, CustomerName: d.customerName, Phone: d.phone, Address: d.address || '', Boy: d.boy || '', BoyPhone: d.boyPhone || '', Status: d.status, Charge: d.charge || 0, Notes: d.notes || '', Total: d.total || 0, Timestamp: d.timestamp, CreatedAt: d.createdAt || '', DeliveredAt: d.deliveredAt || '' }));
  }
  function rowsToDeliveries_(rows){
    return (rows || []).map(r => ({ id: r.ID, orderId: r.OrderID, customerName: r.CustomerName, phone: r.Phone, address: r.Address, boy: r.Boy, boyPhone: r.BoyPhone, status: r.Status, charge: Number(r.Charge) || 0, notes: r.Notes, total: Number(r.Total) || 0, timestamp: r.Timestamp, createdAt: r.CreatedAt, deliveredAt: r.DeliveredAt || null }));
  }

  function zonesToRows_(list){ return (list || []).map(z => ({ ID: z.id, Name: z.name, Charge: z.charge })); }
  function rowsToZones_(rows){ return (rows || []).map(r => ({ id: r.ID, name: r.Name, charge: Number(r.Charge) || 0 })); }

  function inventoryToRows_(list){
    return (list || []).map(i => ({ ID: i.id, Name: i.name, Unit: i.unit, Stock: i.stock, Min: i.min, LastAdded: i.lastAdded || '' }));
  }
  function rowsToInventory_(rows){
    return (rows || []).map(r => ({ id: r.ID, name: r.Name, unit: r.Unit, stock: Number(r.Stock) || 0, min: Number(r.Min) || 0, lastAdded: r.LastAdded }));
  }

  function expensesToRows_(expenses){
    const rows = [];
    Object.keys(expenses || {}).forEach(date => {
      (expenses[date] || []).forEach(e => {
        rows.push({
          Date: e.date || date,
          Time: e.time || '',
          Description: e.desc || '',
          Amount: e.amount || 0,
          Category: e.category || '',
          ShiftID: e.shiftId || '',
          ShiftNumber: e.shiftNumber || '',
          AddedBy: e.addedBy || ''
        });
      });
    });
    return rows;
  }
  function rowsToExpenses_(rows){
    const out = {};
    (rows || []).forEach(r => {
      const date = String(r.Date || '').slice(0, 10);
      if(!date) return;
      if(!out[date]) out[date] = [];
      out[date].push({
        time: r.Time || '',
        date: date,
        desc: r.Description || '',
        amount: Number(r.Amount) || 0,
        category: r.Category || 'Other',
        shiftId: r.ShiftID || '',
        shiftNumber: r.ShiftNumber ? Number(r.ShiftNumber) || r.ShiftNumber : '',
        addedBy: r.AddedBy || ''
      });
    });
    return out;
  }

  function attendanceToRows_(attendance){
    const rows = [];
    Object.keys(attendance || {}).forEach(date => { const day = attendance[date] || {}; Object.keys(day).forEach(empId => { rows.push({ Date: date, EmployeeID: empId, Status: day[empId] }); }); });
    return rows;
  }
  function rowsToAttendance_(rows){
    const out = {};
    (rows || []).forEach(r => { if(!r.Date || !r.EmployeeID) return; if(!out[r.Date]) out[r.Date] = {}; out[r.Date][r.EmployeeID] = r.Status; });
    return out;
  }

  function shiftsToRows_(shifts){
    return (shifts || []).map(s => ({ ID: s.id, Number: s.number, StartTime: s.startTime, EndTime: s.endTime || '', Status: s.status, Note: s.note || '', TotalOrders: s.stats?.totalOrders || 0, TotalSales: s.stats?.totalSales || 0, TotalPaid: s.stats?.totalPaid || 0, TotalPending: s.stats?.totalPending || 0, Cash: s.stats?.cash || 0, Card: s.stats?.card || 0, Online: s.stats?.online || 0 }));
  }
  function rowsToShifts_(rows){
    return (rows || []).map(r => ({ id: r.ID, number: Number(r.Number) || 0, startTime: r.StartTime, endTime: r.EndTime || null, status: r.Status, note: r.Note || '', auto: true, stats: { totalOrders: Number(r.TotalOrders) || 0, totalSales: Number(r.TotalSales) || 0, totalPaid: Number(r.TotalPaid) || 0, totalPending: Number(r.TotalPending) || 0, cash: Number(r.Cash) || 0, card: Number(r.Card) || 0, online: Number(r.Online) || 0 } }));
  }

  async function gsSave(key, data){
    if(key === 'orders'){
      await gsReplaceSheet('Orders', ordersToRows_(data || APP.orders));
      return;
    }
    if(key === 'menu'){
      const rows = [];
      (APP.menu || []).forEach(cat => { (cat.items || []).forEach(it => { rows.push({ Category: cat.category, Name: it.name, Price: it.price, Size: it.size || '', Type: it.type || '' }); }); });
      await gsReplaceSheet('Menu', rows);
      await gsSetSetting('deals', JSON.stringify(APP.deals || []));
      return;
    }
    if(key === 'expenses'){ await gsReplaceSheet('Expenses', expensesToRows_(data)); return; }
    if(key === 'attendance'){ await gsReplaceSheet('Attendance', attendanceToRows_(data)); return; }
    if(key === 'shifts'){ await gsReplaceSheet('Shifts', shiftsToRows_(data)); return; }
    if(key === 'deletedOrders'){
      const dRows = (data || []).map(d => ({
        OrderID: d.orderId || d.OrderID || '',
        DeletedAt: d.deletedAt || d.DeletedAt || '',
        DeletedBy: d.deletedBy || d.DeletedBy || '',
        DeletedByRole: d.deletedByRole || d.DeletedByRole || '',
        Reason: d.reason || d.Reason || '',
        OriginalStatus: d.originalStatus || d.OriginalStatus || '',
        OrderCreatedAt: d.orderCreatedAt || d.OrderCreatedAt || '',
        Customer: (d.snapshot && d.snapshot.customer) || d.customer || d.Customer || '',
        Phone: (d.snapshot && d.snapshot.phone) || d.phone || d.Phone || '',
        OrderType: (d.snapshot && d.snapshot.orderType) || d.orderType || d.OrderType || '',
        Total: Number(d.total != null ? d.total : d.Total) || 0,
        Paid: Number(d.paid != null ? d.paid : d.Paid) || 0,
        Remaining: Number(d.remaining != null ? d.remaining : d.Remaining) || 0,
        Snapshot: d.snapshot ? JSON.stringify(d.snapshot) : (d.Snapshot || '')
      }));
      await gsReplaceSheet('DeletedOrders', dRows);
      return;
    }
    if(key === 'orderCounter'){ await gsSetSetting('orderCounter', JSON.stringify(data)); return; }
    if(key === 'loyaltySettings' || key === 'kdsSettings'){ await gsSetSetting(key, JSON.stringify(data)); return; }
    if(key === 'settings'){ await gsSetSetting('appSettings', JSON.stringify(sanitizeSettings_(data))); return; }
    if(key === 'auditLog'){
      const compactAudit = Array.isArray(data) ? data.slice(0, 60) : [];
      await gsSetSetting('auditLog', JSON.stringify(compactAudit));
      return;
    }
    if(key === 'approvals'){ await gsSetSetting('approvals', JSON.stringify(data || [])); return; }
    const sheetName = GS_SHEET_MAP[key];
    if(!sheetName) return;
    const converters = {
      Customers: customersToRows_, PointsHistory: pointsHistoryToRows_, Employees: employeesToRows_,
      Salaries: salariesToRows_, Advances: advancesToRows_, Tables: tablesToRows_,
      Reservations: reservationsToRows_, Deliveries: deliveriesToRows_, DeliveryZones: zonesToRows_,
      Inventory: inventoryToRows_
    };
    const toRows = converters[sheetName];
    await gsReplaceSheet(sheetName, toRows ? toRows(data) : data);
  }

  async function gsLoadAll(){
    const res = await window.SM_SECURE.getAll();
    if(!res || !res.ok) throw new Error((res && res.message) || 'Could not load data from Google Sheets');
    const d = res.data || {};
    const role = res.role || currentRole();

    const menuRows = d.Menu || [];
    if(menuRows.length > 0){
      const grouped = {};
      menuRows.forEach(r => {
        const cat = r.Category || 'Uncategorized';
        if(!grouped[cat]) grouped[cat] = { category: cat, items: [] };
        grouped[cat].items.push({ name: r.Name, price: Number(r.Price) || 0, size: r.Size || '', type: r.Type || '' });
      });
      APP.menu = Object.values(grouped);
    }

    let settingsMap = {};
    if(Array.isArray(d.Settings)){
      d.Settings.forEach(row => {
        if(row && row.Key != null) settingsMap[String(row.Key)] = row.Value;
      });
    } else if(d.Settings && typeof d.Settings === 'object'){
      settingsMap = d.Settings;
    }

    if(settingsMap.deals) APP.deals = safeParseJSON_(settingsMap.deals, []);
    if(settingsMap.appSettings) Object.assign(APP.settings, sanitizeSettings_(safeParseJSON_(settingsMap.appSettings, {})));
    if(settingsMap.loyaltySettings) Object.assign(APP.loyaltySettings, safeParseJSON_(settingsMap.loyaltySettings, {}));
    if(settingsMap.kdsSettings) Object.assign(APP.kdsSettings, safeParseJSON_(settingsMap.kdsSettings, {}));
    if(settingsMap.orderCounter){ const counterData = safeParseJSON_(settingsMap.orderCounter, { counter: 1000 }); if(counterData.counter) APP.orderIdCounter = counterData.counter; }

    if(settingsMap.approvals){
      const remoteApprovals = safeParseJSON_(settingsMap.approvals, []);
      if(Array.isArray(remoteApprovals)){
        const localApprovals = asArray_(lsGet_('smfoods_local_approvals_v1', []));
        const mergedApprovals = mergeHistory_(
          localApprovals,
          remoteApprovals,
          r => r.id,
          r => r.requestedAt,
          (a, b) => (a.status === 'pending' && b.status && b.status !== 'pending') ? b : a
        );
        try{ localStorage.setItem('smfoods_local_approvals_v1', JSON.stringify(mergedApprovals)); }catch(e){}
      }
    }
    if(settingsMap.auditLog){
      const remoteAudit = safeParseJSON_(settingsMap.auditLog, []);
      if(Array.isArray(remoteAudit)){
        const localAudit = asArray_(lsGet_('smfoods_local_audit_v1', []));
        const mergedAudit = mergeHistory_(
          localAudit,
          remoteAudit,
          r => [r.at, r.actor, r.action, r.orderId].join('|'),
          r => r.at,
          null
        );
        try{ localStorage.setItem('smfoods_local_audit_v1', JSON.stringify(mergedAudit)); }catch(e){}
      }
    }

    if(Array.isArray(d.Orders)){
      APP.orders = rowsToOrders_(d.Orders);
    } else if(Array.isArray(res.orders)){
      APP.orders = res.orders;
    }
    APP.deletedOrderIds = res.deletedIds || [];
    if(d.Expenses) APP.expenses = rowsToExpenses_(d.Expenses);
    if(d.Inventory) APP.inventory = rowsToInventory_(d.Inventory);
    if(d.Customers) APP.customers = rowsToCustomers_(d.Customers);
    if(d.PointsHistory) APP.pointsHistory = rowsToPointsHistory_(d.PointsHistory);
    if(d.Employees) APP.employees = rowsToEmployees_(d.Employees);
    if(d.Attendance) APP.attendance = rowsToAttendance_(d.Attendance);
    if(d.Salaries) APP.salaries = rowsToSalaries_(d.Salaries);
    if(d.Advances) APP.advances = rowsToAdvances_(d.Advances);
    if(d.Tables) APP.tables = rowsToTables_(d.Tables);
    if(d.Reservations) APP.reservations = rowsToReservations_(d.Reservations);
    if(d.Deliveries) APP.deliveries = rowsToDeliveries_(d.Deliveries);
    if(d.DeliveryZones) APP.deliveryZones = rowsToZones_(d.DeliveryZones);
    if(d.Shifts) APP.shifts = rowsToShifts_(d.Shifts);

    APP.orders.forEach(o => { if(!o.shiftId){ const shift = getShiftForOrder(o); if(shift) o.shiftId = shift.id; } });

    if(role === 'admin' && APP.tables.length === 0){
      APP.tables = [
        {id:'T1', number:'1', name:'Table 1', capacity:4, status:'available', currentOrderId:null, occupiedAt:null},
        {id:'T2', number:'2', name:'Table 2', capacity:4, status:'available', currentOrderId:null, occupiedAt:null},
        {id:'T3', number:'3', name:'Table 3', capacity:6, status:'available', currentOrderId:null, occupiedAt:null}
      ];
      await gsReplaceSheet('Tables', tablesToRows_(APP.tables));
    }
    if(APP.deliveryZones.length === 0){
      APP.deliveryZones = [
        {id:'Z1', name:'Zone A - Nearby', charge:50},
        {id:'Z2', name:'Zone B - Medium', charge:100}
      ];
    }
    await loadHistoryArrays_();
    normalizeAppArrays_();
    loadOrderCounter();
    __smSuppressDirty = true;
    saveToLocalStorage();
    __smSuppressDirty = false;
    setSyncDirty_(false);
    __smLastSyncedDomains = computeDomainSigs_();
    __smLastSyncedSig = computeSyncSig_();
    if(window.SM_ADMIN && typeof window.SM_ADMIN.updateApprovalsBadge === 'function'){
      window.SM_ADMIN.updateApprovalsBadge();
    }
  }

  async function gsSyncNow(){
    try{
      if(window.SM_SECURE) await window.SM_SECURE.flushQueue();
      const ok = await gsTestConnection();
      if(!ok){ toast('Could not reach Google Sheets — changes remain queued safely.', 'warning'); return false; }
      if(window.SM_SECURE && window.SM_SECURE.queueLength() === 0){
        await gsLoadAll();
        navigateTo(APP.currentPage);
      }
      toast('Synced with Google Sheets', 'success');
      return true;
    }catch(e){ toast('Sync failed: ' + e.message, 'error'); return false; }
  }

  // ============================================================
  // 11. TIER LOGIC
  // ============================================================
  function calcTier(totalSpent){
    const t = Number(totalSpent) || 0;
    if(t >= 5000) return 'Platinum';
    if(t >= 2000) return 'Gold';
    if(t >= 500) return 'Silver';
    return 'Bronze';
  }

  // ============================================================
  // 12. POS — CATEGORY & ITEMS
  // ============================================================
  function renderCategoryTabs(){
    const el = document.getElementById('categoryTabs');
    if(!el) return;
    const hidden = Array.isArray(APP.settings.hiddenCategories) ? APP.settings.hiddenCategories : [];
    const visibleMenu = APP.menu.filter(c => !hidden.includes(c.category));
    if(visibleMenu.length === 0){ el.innerHTML = '<div class="text-muted p-12">No categories. Menu page se add karo.</div>'; return; }
    if(!APP.currentCategory || !visibleMenu.find(c => c.category === APP.currentCategory)) APP.currentCategory = visibleMenu[0]?.category || null;
    el.innerHTML = visibleMenu.map(c => `
      <button class="tab-btn ${APP.currentCategory === c.category ? 'active' : ''}" onclick="selectCategory('${escapeStr(c.category)}')">${escapeHtml(c.category)}</button>
    `).join('');
  }

  function selectCategory(cat){ APP.currentCategory = cat; renderCategoryTabs(); renderItemGrid(); }

  function renderItemGrid(){
    const el = document.getElementById('itemGrid');
    if(!el) return;
    const hidden = Array.isArray(APP.settings.hiddenCategories) ? APP.settings.hiddenCategories : [];
    const cat = APP.menu.find(c => c.category === APP.currentCategory && !hidden.includes(c.category));
    if(!cat){ el.innerHTML = '<div class="empty-state"><i class="fas fa-utensils"></i><h4>Select a category</h4></div>'; return; }
    if(!cat.items || cat.items.length === 0){ el.innerHTML = '<div class="empty-state"><i class="fas fa-utensils"></i><h4>No items</h4><p>Menu page se add karo</p></div>'; return; }
    el.innerHTML = cat.items.map((item, i) => `
      <div class="menu-card" onclick="addToCart('${escapeStr(cat.category)}', ${i})">
        <div class="menu-name">${escapeHtml(item.name)}</div>
        ${item.size ? `<div class="menu-size">${escapeHtml(item.size)}</div>` : ''}
        ${item.type && item.type !== 'Regular' ? `<div><span class="badge ${item.type === 'SM Special' ? 'badge-orange' : 'badge-purple'}">${escapeHtml(item.type)}</span></div>` : ''}
        <div class="menu-price">Rs. ${item.price}</div>
      </div>
    `).join('');
  }

  function renderDealsQuick(){
    const card = document.getElementById('dealsQuickCard');
    const el = document.getElementById('dealsQuickGrid');
    if(!card || !el) return;
    if(!APP.deals || APP.deals.length === 0){ card.style.display = 'none'; return; }
    card.style.display = 'block';
    el.innerHTML = APP.deals.map((d, i) => `
      <div class="deal-card" onclick="addDealToCart(${i})">
        <div><span class="deal-badge">DEAL</span><b>${escapeHtml(d.title)}</b><br><small>${escapeHtml(d.description || '')}</small></div>
        <span class="deal-price">Rs. ${d.price}</span>
      </div>
    `).join('');
  }

  // ============================================================
  // 13. POS — CART
  // ============================================================
  function addToCart(category, itemIndex){
    const cat = APP.menu.find(c => c.category === category);
    if(!cat) return;
    const item = cat.items[itemIndex];
    if(!item) return;
    const key = `${item.name}|${item.size || ''}|${item.price}`;
    const existing = APP.cart.find(c => c.key === key && !c.isDeal);
    if(existing) existing.qty++;
    else APP.cart.push({ key, name: item.name, size: item.size || '', price: item.price, qty: 1, category, type: item.type || 'Regular', isDeal: false });
    renderCart();
    toast(`Added: ${item.name}`, 'success', 1200);
  }

  function addDealToCart(dealIndex){
    const d = APP.deals[dealIndex];
    if(!d) return;
    const key = `DEAL|${d.title}|${d.price}`;
    const existing = APP.cart.find(c => c.key === key && c.isDeal);
    if(existing) existing.qty++;
    else APP.cart.push({ key, name: d.title, size: '', price: d.price, qty: 1, category: 'Deals', isDeal: true, description: d.description || '' });
    renderCart();
    toast(`Added: ${d.title}`, 'success', 1200);
  }

  function renderCart(){
    const el = document.getElementById('cartItems');
    if(!el) return;
    if(APP.cart.length === 0){
      el.innerHTML = `<div class="empty-state" style="padding:30px;"><i class="fas fa-shopping-cart"></i><h4>Cart is empty</h4><p>Items click karke add karo</p></div>`;
      updateCartTotals(); renderReceiptPreview(); return;
    }
    el.innerHTML = APP.cart.map((c, i) => `
      <div class="order-item">
        <div class="item-info">
          <div class="item-name">${c.isDeal ? '🎁 ' : ''}${escapeHtml(c.name)}${c.size ? ` (${escapeHtml(c.size)})` : ''}</div>
          <div class="item-meta">Rs. ${c.price} × ${c.qty} = <b>Rs. ${c.price * c.qty}</b></div>
        </div>
        <div class="item-actions">
          <button class="btn btn-outline btn-sm" onclick="changeQty(${i}, -1)">−</button>
          <span class="qty-display">${c.qty}</span>
          <button class="btn btn-outline btn-sm" onclick="changeQty(${i}, 1)">+</button>
          <button class="btn btn-danger btn-sm" onclick="removeFromCart(${i})"><i class="fas fa-times"></i></button>
        </div>
      </div>
    `).join('');
    updateCartTotals();
    renderReceiptPreview();
  }

  function changeQty(i, delta){ APP.cart[i].qty += delta; if(APP.cart[i].qty <= 0) APP.cart.splice(i, 1); renderCart(); }
  function removeFromCart(i){ APP.cart.splice(i, 1); renderCart(); }
  function clearCart(){ if(APP.cart.length && confirm('Clear cart?')){ APP.cart = []; renderCart(); } }
  function cartSubtotal(){ return APP.cart.reduce((s, c) => s + c.price * c.qty, 0); }
  function cartTax(){ return Math.round(cartSubtotal() * (Number(APP.settings.tax) || 0) / 100); }
  function cartTotal(){ return cartSubtotal() + cartTax(); }

  function updateCartTotals(){
    const subEl = document.getElementById('cartSubtotal');
    const taxEl = document.getElementById('cartTax');
    const totalEl = document.getElementById('cartTotal');
    const rateEl = document.getElementById('taxRateDisplay');
    if(subEl) subEl.textContent = 'Rs. ' + money(cartSubtotal());
    if(rateEl) rateEl.textContent = APP.settings.tax || 0;
    if(taxEl) taxEl.textContent = 'Rs. ' + money(cartTax());
    if(totalEl) totalEl.textContent = 'Rs. ' + money(cartTotal());
  }

  function renderReceiptPreview(){
    const el = document.getElementById('receiptPreview');
    if(!el) return;
    if(APP.cart.length === 0){ el.textContent = 'No items yet.'; return; }
    let txt = logoText();
    txt += `Date: ${new Date().toLocaleString()}\n`;
    txt += '-'.repeat(32) + '\n';
    APP.cart.forEach(c => {
      txt += `${c.name}${c.size ? ' (' + c.size + ')' : ''}\n`;
      txt += `  ${c.qty} x Rs. ${c.price} = Rs. ${c.qty * c.price}\n`;
    });
    txt += '-'.repeat(32) + '\n';
    txt += `Subtotal:   Rs. ${money(cartSubtotal())}\n`;
    if(Number(APP.settings.tax) > 0) txt += `Tax (${APP.settings.tax}%):  Rs. ${money(cartTax())}\n`;
    txt += '='.repeat(32) + '\n';
    txt += `TOTAL:      Rs. ${money(cartTotal())}\n`;
    txt += '='.repeat(32) + '\n';
    txt += '  Thank you! Visit again.\n';
    el.textContent = txt;
  }

  // ============================================================
  // 14. POS — CHECKOUT
  // ============================================================
  let loyaltyPhoneDebounce = null;

  function openCheckoutModal(){
    if(APP.cart.length === 0){ toast('Cart is empty', 'error'); return; }
    getOrCreateCurrentShift();
    document.getElementById('payCustomer').value = 'Walk-in Customer';
    document.getElementById('payPhone').value = '';
    document.getElementById('payDiscount').value = 0;
    const addrEl = document.getElementById('payAddress');
    if(addrEl) addrEl.value = '';
    APP.paymentMethod = 'Cash';
    APP.orderType = 'Take Away';
    APP.payTiming = 'now';
    hideLoyaltyBox();
    document.querySelectorAll('.order-type-btn-compact').forEach((b, i) => b.classList.toggle('active', i === 0));
    document.querySelectorAll('#paymentMethods button').forEach((b, i) => b.classList.toggle('active', i === 0));
    document.querySelectorAll('#payChoice button').forEach((b, i) => b.classList.toggle('active', i === 0));
    document.getElementById('paymentChoiceBox').style.display = 'none';
    document.getElementById('paymentMethodBox').style.display = 'block';
    const deliveryBox = document.getElementById('payDeliveryBox');
    if(deliveryBox) deliveryBox.style.display = 'none';
    populateZoneSelect();
    refreshCheckoutSummary();
    openModal('checkoutModal');
  }

  function populateZoneSelect(){
    const sel = document.getElementById('payZone');
    if(!sel) return;
    sel.innerHTML = '<option value="">No zone / manual</option>' +
      (APP.deliveryZones || []).map((z, i) => `<option value="${i}">${escapeHtml(z.name)} — Rs. ${money(z.charge)}</option>`).join('');
  }

  function applyDeliveryZoneCharge(){
    const sel = document.getElementById('payZone');
    if(!sel || sel.value === '') return;
    const zone = (APP.deliveryZones || [])[Number(sel.value)];
    if(zone) APP.currentDeliveryCharge = Number(zone.charge) || 0;
    refreshCheckoutSummary();
  }

  function checkCustomerOnPhoneInput(){
    clearTimeout(loyaltyPhoneDebounce);
    loyaltyPhoneDebounce = setTimeout(() => {
      const phone = document.getElementById('payPhone').value.trim();
      const banner = document.getElementById('loyaltyCustomerBanner');
      if(!phone){
        if(banner){ banner.style.display = 'none'; banner.innerHTML = ''; }
        hideLoyaltyBox();
        return;
      }
      const customer = APP.customers.find(c => c.phone === phone);
      if(customer){
        const redeemPoints = APP.loyaltySettings.redeemPoints || 100;
        const redeemValue = APP.loyaltySettings.redeemValue || 50;
        const eligibleUnits = Math.floor((customer.points || 0) / redeemPoints);
        const eligibleValue = eligibleUnits * redeemValue;
        if(banner){
          banner.style.display = 'block';
          banner.innerHTML = `<div class="info-banner success" style="margin-bottom:0;padding:8px 12px;font-size:0.8rem;"><i class="fas fa-check-circle"></i><div><b>${escapeHtml(customer.name)}</b> — ${customer.points || 0} points${eligibleValue > 0 ? ` (Rs. ${money(eligibleValue)} eligible)` : ''}</div></div>`;
        }
        showLoyaltyBox(customer);
      } else {
        if(banner){
          banner.style.display = 'block';
          banner.innerHTML = `<div class="info-banner" style="margin-bottom:0;padding:8px 12px;font-size:0.8rem;"><i class="fas fa-user-plus"></i> New customer</div>`;
        }
        hideLoyaltyBox();
      }
    }, 400);
  }

  function showLoyaltyBox(customer){
    const box = document.getElementById('loyaltyRedemptionBox');
    if(!box) return;
    APP.currentLoyaltyCustomer = customer;
    const redeemPoints = APP.loyaltySettings.redeemPoints || 100;
    const redeemValue = APP.loyaltySettings.redeemValue || 50;
    const points = customer.points || 0;
    const eligibleUnits = Math.floor(points / redeemPoints);
    const eligibleValue = eligibleUnits * redeemValue;
    const checkbox = document.getElementById('useLoyaltyCheckbox');
    const availableText = document.getElementById('loyaltyAvailableText');
    const label = document.getElementById('loyaltyCheckboxLabel');
    if(eligibleUnits > 0){
      availableText.innerHTML = `${points} pts · Rs. ${money(eligibleValue)}`;
      checkbox.disabled = false;
      label.textContent = `Use ${points} pts (Rs. ${money(eligibleValue)})`;
    } else {
      availableText.innerHTML = `${points} pts (need ${redeemPoints - points} more)`;
      checkbox.disabled = true;
      checkbox.checked = false;
      label.textContent = 'Use Loyalty Points';
    }
    box.classList.add('show');
    if(checkbox.checked) toggleLoyaltyRedemption(checkbox);
  }

  function hideLoyaltyBox(){
    const box = document.getElementById('loyaltyRedemptionBox');
    if(box) box.classList.remove('show');
    const checkbox = document.getElementById('useLoyaltyCheckbox');
    if(checkbox) checkbox.checked = false;
    APP.currentLoyaltyCustomer = null;
    APP.currentLoyaltyDiscount = 0;
    APP.currentLoyaltyPointsUsed = 0;
    refreshCheckoutSummary();
  }

  function calculateLoyaltyDiscount(){
    if(!APP.currentLoyaltyCustomer) return { discount: 0, pointsUsed: 0 };
    const redeemPoints = APP.loyaltySettings.redeemPoints || 100;
    const redeemValue = APP.loyaltySettings.redeemValue || 50;
    const customer = APP.currentLoyaltyCustomer;
    const sub = cartSubtotal();
    const tax = cartTax();
    const delCharge = APP.orderType === 'Delivery' ? (Number(APP.currentDeliveryCharge) || 0) : 0;
    const manualDisc = Number(document.getElementById('payDiscount')?.value) || 0;
    const remainingAfterManual = Math.max(0, sub + tax + delCharge - manualDisc);
    const eligibleUnits = Math.floor((customer.points || 0) / redeemPoints);
    const eligibleValue = eligibleUnits * redeemValue;
    const discount = Math.min(eligibleValue, remainingAfterManual);
    const pointsUsed = Math.min(customer.points || 0, Math.ceil(discount / redeemValue * redeemPoints));
    return { discount, pointsUsed };
  }

  function toggleLoyaltyRedemption(checkbox){
    if(checkbox.checked && APP.currentLoyaltyCustomer){
      const { discount, pointsUsed } = calculateLoyaltyDiscount();
      APP.currentLoyaltyDiscount = discount;
      APP.currentLoyaltyPointsUsed = pointsUsed;
      if(discount > 0) toast(`Rs. ${money(discount)} loyalty discount (${pointsUsed} pts)`, 'success', 1500);
    } else {
      APP.currentLoyaltyDiscount = 0;
      APP.currentLoyaltyPointsUsed = 0;
    }
    refreshCheckoutSummary();
  }

  function selectOrderType(btn){
    document.querySelectorAll('.order-type-btn-compact').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    APP.orderType = btn.dataset.type;
    APP.currentDeliveryCharge = 0;
    const choiceBox = document.getElementById('paymentChoiceBox');
    const methodBox = document.getElementById('paymentMethodBox');
    const deliveryBox = document.getElementById('payDeliveryBox');
    if(deliveryBox) deliveryBox.style.display = 'none';
    if(APP.orderType === 'Take Away'){
      APP.payTiming = 'now';
      const allowUnpaid = APP.settings.allowUnpaidTakeaway !== false;
      choiceBox.style.display = allowUnpaid ? 'block' : 'none';
      document.querySelectorAll('#payChoice button').forEach((b, i) => b.classList.toggle('active', i === 0));
      methodBox.style.display = 'block';
    } else if(APP.orderType === 'Dine In'){
      choiceBox.style.display = 'block';
      APP.payTiming = 'now';
      document.querySelectorAll('#payChoice button').forEach((b, i) => b.classList.toggle('active', i === 0));
      methodBox.style.display = 'block';
    } else if(APP.orderType === 'Delivery'){
      APP.payTiming = 'later';
      choiceBox.style.display = 'none';
      methodBox.style.display = 'none';
      if(deliveryBox){ deliveryBox.style.display = 'block'; populateZoneSelect(); }
    }
    refreshCheckoutSummary();
  }

  function selectPayTiming(btn){
    document.querySelectorAll('#payChoice button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    APP.payTiming = btn.dataset.pay;
    document.getElementById('paymentMethodBox').style.display = APP.payTiming === 'now' ? 'block' : 'none';
    refreshCheckoutSummary();
  }

  function selectPaymentMethod(btn){
    document.querySelectorAll('#paymentMethods button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    APP.paymentMethod = btn.dataset.method;
  }

  function refreshCheckoutSummary(){
    const sub = cartSubtotal();
    const tax = cartTax();
    const disc = Number(document.getElementById('payDiscount').value) || 0;
    const delCharge = APP.orderType === 'Delivery' ? (Number(APP.currentDeliveryCharge) || 0) : 0;
    const loyaltyCheckbox = document.getElementById('useLoyaltyCheckbox');
    if(loyaltyCheckbox && loyaltyCheckbox.checked && APP.currentLoyaltyCustomer){
      const { discount, pointsUsed } = calculateLoyaltyDiscount();
      APP.currentLoyaltyDiscount = discount;
      APP.currentLoyaltyPointsUsed = pointsUsed;
    }
    const loyaltyDisc = Number(APP.currentLoyaltyDiscount) || 0;
    const total = Math.max(0, sub + tax + delCharge - disc - loyaltyDisc);
    document.getElementById('summarySubtotal').textContent = 'Rs. ' + money(sub);
    document.getElementById('summaryTax').textContent = 'Rs. ' + money(tax);
    const delRow = document.getElementById('summaryDeliveryRow');
    if(delRow){ delRow.style.display = delCharge > 0 ? 'flex' : 'none'; document.getElementById('summaryDeliveryCharge').textContent = 'Rs. ' + money(delCharge); }
    document.getElementById('summaryDiscount').textContent = '-Rs. ' + money(disc);
    const loyaltyRow = document.getElementById('summaryLoyaltyRow');
    if(loyaltyRow){ loyaltyRow.style.display = loyaltyDisc > 0 ? 'flex' : 'none'; document.getElementById('summaryLoyaltyDiscount').textContent = '-Rs. ' + money(loyaltyDisc); }
    document.getElementById('summaryTotal').textContent = 'Rs. ' + money(total);
    const banner = document.getElementById('paymentStatusBanner');
    const paidInput = document.getElementById('payAmountPaid');
    if(APP.payTiming === 'now'){
      banner.innerHTML = `<div class="info-banner success" style="margin-bottom:0;padding:8px 12px;font-size:0.8rem;"><i class="fas fa-check-circle"></i> Payment: ${APP.paymentMethod} — partial payment allowed</div>`;
      if(paidInput && document.activeElement !== paidInput) paidInput.value = total;
    } else {
      banner.innerHTML = `<div class="info-banner warn" style="margin-bottom:0;padding:8px 12px;font-size:0.8rem;"><i class="fas fa-clock"></i> Payment PENDING — advance can still be recorded</div>`;
      if(paidInput && document.activeElement !== paidInput) paidInput.value = 0;
    }
    const paidNow = Number(paidInput?.value) || 0;
    const changeInput = document.getElementById('payChange');
    if(changeInput) changeInput.value = Math.max(0, paidNow - total);
  }

  function calcChange(){
    const sub = cartSubtotal();
    const tax = cartTax();
    const disc = Number(document.getElementById('payDiscount').value) || 0;
    const delCharge = APP.orderType === 'Delivery' ? (Number(APP.currentDeliveryCharge) || 0) : 0;
    const loyaltyDisc = Number(APP.currentLoyaltyDiscount) || 0;
    const total = Math.max(0, sub + tax + delCharge - disc - loyaltyDisc);
    const paid = Number(document.getElementById('payAmountPaid').value) || 0;
    document.getElementById('payChange').value = Math.max(0, paid - total);
    refreshCheckoutSummary();
  }

  async function completeOrder(){
    getOrCreateCurrentShift();
    const sub = cartSubtotal();
    const tax = cartTax();
    const disc = Number(document.getElementById('payDiscount').value) || 0;
    const delCharge = APP.orderType === 'Delivery' ? (Number(APP.currentDeliveryCharge) || 0) : 0;
    const loyaltyCheckbox = document.getElementById('useLoyaltyCheckbox');
    let loyaltyDiscount = 0, loyaltyPointsUsed = 0, loyaltyCustomerId = null;
    if(loyaltyCheckbox && loyaltyCheckbox.checked && APP.currentLoyaltyCustomer){
      const calc = calculateLoyaltyDiscount();
      loyaltyDiscount = calc.discount;
      loyaltyPointsUsed = calc.pointsUsed;
      loyaltyCustomerId = APP.currentLoyaltyCustomer.id;
    }
    const total = Math.max(0, sub + tax + delCharge - disc - loyaltyDiscount);
    let address = '';
    if(APP.orderType === 'Delivery'){
      address = document.getElementById('payAddress')?.value.trim() || '';
      if(!address){ toast('Delivery address is required', 'error'); return; }
    }
    let paid = 0, status = 'pending', method = null;
    if(APP.payTiming === 'now'){
      const tendered = Math.max(0, Number(document.getElementById('payAmountPaid').value) || 0);
      paid = Math.min(total, tendered);
      method = paid > 0 ? APP.paymentMethod : null;
      status = paid >= total ? 'paid' : 'pending';
      if(paid <= 0) method = null;
    }
    let orderId = getNextOrderId();
    const order = {
      id: orderId, uid: uid('OU'),
      timestamp: new Date().toISOString(),
      shiftId: APP.currentShift.id,
      customer: document.getElementById('payCustomer').value.trim() || 'Walk-in Customer',
      phone: document.getElementById('payPhone').value.trim(),
      orderType: APP.orderType,
      items: APP.cart.map(c => ({ name: c.name, size: c.size, price: c.price, qty: c.qty, category: c.category, isDeal: c.isDeal || false, type: c.type || '' })),
      subtotal: sub, tax, discount: disc,
      deliveryCharge: delCharge, total,
      loyaltyDiscount: loyaltyDiscount || 0,
      loyaltyPointsUsed: loyaltyPointsUsed || 0,
      loyaltyCustomerId: loyaltyCustomerId || null,
      paid, change: Math.max(0, (Number(document.getElementById('payAmountPaid').value)||0) - total),
      paymentMethod: method,
      paymentTiming: APP.payTiming,
      paymentTransactions: paid > 0 ? [{at:new Date().toISOString(),actor:currentActor(),amount:paid,method}] : [],
      auditTrail: [],
      status, kdsStatus: 'pending',
      tableId: null,
      address: address || null,
      vipCard: (window.SM_EXTRAS && window.SM_EXTRAS.currentVipNumber && window.SM_EXTRAS.currentVipNumber()) || undefined,
      createdBy: currentActor(), createdByRole: currentRole()
    };

    const receiptWindow = window.open('', '_blank', 'width=420,height=720');
    auditOrder(order, 'Order Created', `Type=${order.orderType}; Total=Rs.${money(order.total)}; Received=Rs.${money(order.paid)}; Status=${order.status}`);
    APP.orders.push(order);

    await saveOrderCounter();
    await deductInventoryForOrder(order);

    let syncRes = await syncOrder(order, {reason:'New order'});
    if(!syncRes.ok && syncRes.error === 'id_collision'){
      order.id = syncRes.data && syncRes.data.nextId ? syncRes.data.nextId : getNextOrderId();
      syncRes = await syncOrder(order, {reason:'New order (renumbered)'});
    }
    if(!syncRes.ok) toast('Order could not be saved: ' + syncRes.message, 'error');
    else if(syncRes.queued && !navigator.onLine) toast('Offline — order saved locally and will sync automatically.', 'warning');

    orderId = order.id;
    await saveFile('inventory', APP.inventory);
    refreshShiftStats(APP.currentShift.id);
    await saveFile('shifts', APP.shifts);

    if(order.orderType === 'Delivery') await createDeliveryFromOrder(order);
    await processLoyaltyForOrder(order);
    if(order.loyaltyPointsUsed > 0 && order.loyaltyCustomerId) await processLoyaltyRedemption(order);

    showOrderReceipt(order, receiptWindow);
    APP.cart = [];
    renderCart();
    closeModal('checkoutModal');
    hideLoyaltyBox();

    if(status === 'paid') toast(`Order ${order.id} complete — Payment received!`, 'success');
    else toast(`Order ${order.id} placed — Payment PENDING`, 'warning');

    renderPendingOrders();
    renderOrdersList();
    if(typeof renderKDS === 'function') renderKDS();
    if(typeof renderTables === 'function') renderTables();
    if(typeof renderDelivery === 'function') renderDelivery();
    updateShiftUI();
  }

  async function createDeliveryFromOrder(order){
    const exists = APP.deliveries.find(d => d.orderId === order.id);
    if(exists) return exists;
    const zoneSel = document.getElementById('payZone');
    let zoneName = '';
    if(zoneSel && zoneSel.value !== ''){
      const zone = (APP.deliveryZones || [])[Number(zoneSel.value)];
      if(zone) zoneName = zone.name;
    }
    const delivery = {
      id: uid('DEL'), orderId: order.id,
      customerName: order.customer || 'Walk-in Customer',
      phone: order.phone || '', address: order.address || '', zone: zoneName,
      boy: '', boyPhone: '', status: 'pending',
      charge: order.deliveryCharge || 0, notes: '',
      total: order.total || 0,
      timestamp: order.timestamp,
      createdAt: new Date().toISOString()
    };
    APP.deliveries.push(delivery);
    await saveFile('deliveries', APP.deliveries);
    return delivery;
  }

  // ============================================================
  // ONLINE ORDERS (QR / Blogger) → existing POS order management, KDS and receipt printing
  // Called by online-orders.js after the admin pressed CONFIRM ORDER.
  // It builds a normal POS order (same structure as completeOrder) with source = 'ONLINE',
  // so it appears in Orders / Pending / KDS / Delivery / Reports exactly like any other order.
  // Payment stays pending. Safe to call twice: the second call returns the first order (no duplicate, no reprint).
  // ============================================================
  async function addOnlineOrderToPOS(on, opts){
    opts = opts || {};
    if(!on || !on.onlineId) return { ok:false, error:'invalid_online_order' };

    const existing = APP.orders.find(o => o.onlineOrderId === on.onlineId);
    if(existing) return { ok:true, duplicate:true, order:existing };

    getOrCreateCurrentShift();
    const isDelivery = String(on.type || '').toLowerCase() === 'delivery';
    const isDine = String(on.type || '').toLowerCase() === 'dine in';
    const tableNo = isDine ? String(on.table || '').trim() : '';
    const tableRec = tableNo ? (APP.tables || []).find(t => String(t.number).trim().toLowerCase() === tableNo.toLowerCase()) : null;
    const items = (on.items || []).map(it => ({
      name: it.name, size: it.size || '', price: Number(it.price) || 0, qty: Number(it.qty) || 1,
      category: it.category || '', isDeal: !!it.isDeal, type: it.type || ''
    }));
    const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
    const delCharge = isDelivery ? (Number(on.deliveryCharge) || 0) : 0;
    const total = Number(on.total) > 0 ? Number(on.total) : (subtotal + delCharge);
    const nowIso = new Date().toISOString();

    const order = {
      id: getNextOrderId(), uid: uid('OU'),
      timestamp: nowIso,
      shiftId: APP.currentShift.id,
      customer: on.customer || 'Online Customer',
      phone: on.phone || '',
      orderType: isDelivery ? 'Delivery' : (isDine ? 'Dine In' : 'Take Away'),
      items,
      subtotal, tax: 0, discount: 0,
      deliveryCharge: delCharge, total,
      loyaltyDiscount: 0, loyaltyPointsUsed: 0, loyaltyCustomerId: null,
      paid: 0, change: 0,
      paymentMethod: null,
      paymentTiming: 'later',
      paymentTransactions: [],
      auditTrail: [],
      status: 'pending',            // payment status stays Pending
      kdsStatus: 'pending',         // goes straight to the KDS
      tableId: tableRec ? tableRec.id : null,
      tableNumber: tableNo || undefined,
      address: isDelivery ? (on.address || null) : null,
      createdBy: currentActor(), createdByRole: currentRole(),
      source: 'ONLINE',
      onlineOrderId: on.onlineId,
      onlineOrderedAt: on.date || nowIso,
      notes: on.notes || ''
    };

    auditOrder(order, 'Order Created', `Source=ONLINE (${on.onlineId}); Type=${order.orderType}${tableNo ? '; Table=' + tableNo : ''}; Total=Rs.${money(order.total)}; Payment=Pending`);
    APP.orders.push(order);

    await saveOrderCounter();
    await deductInventoryForOrder(order);

    let syncRes = await syncOrder(order, { reason: 'Online order confirmed' });
    if(!syncRes.ok && syncRes.error === 'id_collision'){
      order.id = syncRes.data && syncRes.data.nextId ? syncRes.data.nextId : getNextOrderId();
      syncRes = await syncOrder(order, { reason: 'Online order confirmed (renumbered)' });
    }
    if(!syncRes.ok) toast('Online order saved on this PC, cloud sync failed: ' + syncRes.message, 'warning');

    await saveFile('inventory', APP.inventory);
    refreshShiftStats(APP.currentShift.id);
    await saveFile('shifts', APP.shifts);

    // Table QR order: mark the table as occupied (same fields the Tables page uses).
    if(tableRec && tableRec.status !== 'occupied'){
      tableRec.status = 'occupied';
      tableRec.currentOrderId = order.id;
      tableRec.occupiedAt = nowIso;
      await saveFile('tables', APP.tables);
      if(typeof renderTables === 'function') renderTables();
    }

    if(order.orderType === 'Delivery' && !APP.deliveries.find(d => d.orderId === order.id)){
      APP.deliveries.push({
        id: uid('DEL'), orderId: order.id,
        customerName: order.customer, phone: order.phone || '', address: order.address || '', zone: '',
        boy: '', boyPhone: '', status: 'pending',
        charge: order.deliveryCharge || 0, notes: order.notes || '',
        total: order.total || 0, timestamp: order.timestamp, createdAt: nowIso
      });
      await saveFile('deliveries', APP.deliveries);
    }

    // Loyalty points only for customers that already exist (no blocking prompt for new ones).
    try{
      const phone = String(order.phone || '').trim();
      if(phone && APP.customers.find(c => c.phone === phone)) await processLoyaltyForOrder(order);
    }catch(e){ console.warn('Online order loyalty skipped:', e); }

    // Print exactly once. printedAt is stored BEFORE printing so a crash or retry can never print twice.
    if(opts.print !== false && !order.printedAt){
      order.printedAt = new Date().toISOString();
      saveToLocalStorage();
      showOrderReceipt(order, opts.printWindow || null);
    } else if(opts.printWindow){
      try{ opts.printWindow.close(); }catch(e){}
    }
    saveToLocalStorage();

    if(typeof renderPendingOrders === 'function') renderPendingOrders();
    if(typeof renderOrdersList === 'function') renderOrdersList();
    if(typeof renderKDS === 'function') renderKDS();
    if(typeof renderDelivery === 'function') renderDelivery();
    updateShiftUI();

    return { ok:true, order };
  }

  // Convert a Waiter Order (from Blogger XML waiter panel) into a real POS order & print receipt
  async function addWaiterOrderToPOS(wo, opts){
    opts = opts || {};
    if(!wo || !wo.id) return { ok:false, error:'invalid_waiter_order' };
    const existing = APP.orders.find(o => o.waiterOrderId === wo.id);
    if(existing) return { ok:true, duplicate:true, order:existing };

    getOrCreateCurrentShift();
    const isDine = String(wo.orderType || 'Dine In').toLowerCase() === 'dine in';
    const tableNo = isDine ? String(wo.table || '').trim() : '';
    const tableRec = tableNo ? (APP.tables || []).find(t => String(t.number).trim().toLowerCase() === tableNo.toLowerCase()) : null;
    const items = (wo.items || []).map(it => ({
      name: it.name, size: it.size || '', price: Number(it.price) || 0, qty: Number(it.qty) || 1,
      category: it.category || '', isDeal: !!it.isDeal, type: it.type || ''
    }));
    const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
    const total = Number(wo.total) > 0 ? Number(wo.total) : subtotal;
    const nowIso = new Date().toISOString();

    const order = {
      id: getNextOrderId(), uid: uid('WU'),
      timestamp: nowIso,
      shiftId: APP.currentShift.id,
      customer: wo.customer || (tableNo ? ('Table ' + tableNo) : 'Walk-in'),
      phone: '',
      orderType: isDine ? 'Dine In' : 'Take Away',
      items,
      subtotal, tax: 0, discount: 0,
      deliveryCharge: 0, total,
      loyaltyDiscount: 0, loyaltyPointsUsed: 0, loyaltyCustomerId: null,
      paid: 0, change: 0,
      paymentMethod: null,
      paymentTiming: 'later',
      paymentTransactions: [],
      auditTrail: [],
      status: 'pending',
      kdsStatus: 'pending',
      tableId: tableRec ? tableRec.id : null,
      tableNumber: tableNo || undefined,
      address: null,
      createdBy: currentActor(), createdByRole: currentRole(),
      source: 'WAITER',
      waiterOrderId: wo.id,
      waiterName: wo.waiterName || 'Waiter',
      waiterUsername: wo.waiterUsername || '',
      notes: wo.notes || ''
    };

    auditOrder(order, 'Order Created', `Source=WAITER (${order.waiterName} / ${wo.id}); Type=${order.orderType}${tableNo ? '; Table=' + tableNo : ''}; Total=Rs.${money(order.total)}`);
    APP.orders.push(order);

    await saveOrderCounter();
    await deductInventoryForOrder(order);

    let syncRes = await syncOrder(order, { reason: 'Waiter order confirmed' });
    if(!syncRes.ok && syncRes.error === 'id_collision'){
      order.id = syncRes.data && syncRes.data.nextId ? syncRes.data.nextId : getNextOrderId();
      syncRes = await syncOrder(order, { reason: 'Waiter order confirmed (renumbered)' });
    }
    if(!syncRes.ok) toast('Waiter order saved locally, cloud sync pending: ' + syncRes.message, 'warning');

    await saveFile('inventory', APP.inventory);
    refreshShiftStats(APP.currentShift.id);
    await saveFile('shifts', APP.shifts);

    if(tableRec && tableRec.status !== 'occupied'){
      tableRec.status = 'occupied';
      tableRec.currentOrderId = order.id;
      tableRec.occupiedAt = nowIso;
      await saveFile('tables', APP.tables);
      if(typeof renderTables === 'function') renderTables();
    }

    if(opts.print !== false && !order.printedAt){
      order.printedAt = new Date().toISOString();
      saveToLocalStorage();
      showOrderReceipt(order, opts.printWindow || null);
    }
    saveToLocalStorage();

    if(typeof renderPendingOrders === 'function') renderPendingOrders();
    if(typeof renderOrdersList === 'function') renderOrdersList();
    if(typeof renderKDS === 'function') renderKDS();
    updateShiftUI();

    return { ok:true, order };
  }

  async function processLoyaltyRedemption(order){
    const customer = APP.customers.find(c => c.id === order.loyaltyCustomerId);
    if(!customer) return;
    customer.points = Math.max(0, (customer.points || 0) - order.loyaltyPointsUsed);
    APP.pointsHistory.push({
      id: uid('PH'),
      customerId: customer.id, customerName: customer.name,
      type: 'redeemed', points: order.loyaltyPointsUsed,
      value: order.loyaltyDiscount,
      timestamp: new Date().toISOString(),
      note: `Redeemed on order ${order.id}`
    });
    await saveFile('customers', APP.customers);
    await saveFile('pointsHistory', APP.pointsHistory);
    if(typeof renderCustomers === 'function') renderCustomers();
    if(typeof renderLoyalty === 'function') renderLoyalty();
  }

  async function processLoyaltyForOrder(order){
    const phone = (order.phone || '').trim();
    if(!phone) return;
    let customer = APP.customers.find(c => c.phone === phone);
    if(customer){
      const pts = Math.floor(order.total / 100) * (APP.loyaltySettings.pointsPer100 || 1);
      customer.points = (customer.points || 0) + pts;
      customer.totalSpent = (customer.totalSpent || 0) + order.total;
      customer.visits = (customer.visits || 0) + 1;
      customer.lastVisit = new Date().toISOString();
      customer.tier = calcTier(customer.totalSpent);
      APP.pointsHistory.push({
        id: uid('PH'),
        customerId: customer.id, customerName: customer.name,
        type: 'earned', points: pts, value: 0,
        timestamp: new Date().toISOString(),
        note: `Auto-earned from order ${order.id}`
      });
      await saveFile('customers', APP.customers);
      await saveFile('pointsHistory', APP.pointsHistory);
      if(typeof renderCustomers === 'function') renderCustomers();
      if(typeof renderLoyalty === 'function') renderLoyalty();
      if(pts > 0) toast(`${pts} points added to ${customer.name}`, 'success');
    } else {
      const wantsSave = confirm(`No customer found with phone ${phone}. Save as new customer?`);
      if(wantsSave){
        const pts = Math.floor(order.total / 100) * (APP.loyaltySettings.pointsPer100 || 1);
        customer = {
          id: uid('CUST'), name: order.customer || 'Walk-in Customer',
          phone, email: '', cnic: '', dob: '', gender: '', address: order.address || '', notes: '',
          points: pts, totalSpent: order.total, visits: 1,
          tier: calcTier(order.total),
          createdAt: new Date().toISOString(),
          lastVisit: new Date().toISOString()
        };
        APP.customers.push(customer);
        if(pts > 0){
          APP.pointsHistory.push({
            id: uid('PH'),
            customerId: customer.id, customerName: customer.name,
            type: 'earned', points: pts, value: 0,
            timestamp: new Date().toISOString(),
            note: `Auto-earned from first order ${order.id}`
          });
          await saveFile('pointsHistory', APP.pointsHistory);
        }
        await saveFile('customers', APP.customers);
        if(typeof renderCustomers === 'function') renderCustomers();
        toast(`New customer "${customer.name}" saved`, 'success');
      }
    }
  }

  async function restoreInventoryForOrder(order){
    if(!order || order.inventoryRestored) return;
    if(!Array.isArray(APP.inventory)) APP.inventory = [];
    (order.items || []).forEach(item => {
      try{
        autoStockRules(item).forEach(r => {
          const stock = APP.inventory.find(s => s && String(s.name||'').toLowerCase() === String(r.name||'').toLowerCase());
          if(stock) stock.stock = (Number(stock.stock)||0) + ((Number(r.qty)||0) * (Number(item.qty)||0));
        });
      }catch(e){ console.warn('Inventory restore rule failed for', item && item.name, e); }
    });
    order.inventoryRestored = true;
    await saveFile('inventory', APP.inventory);
  }

  async function deductInventoryForOrder(order){
    if(!order || order.inventoryDeducted) return;
    if(!Array.isArray(APP.inventory)) APP.inventory = [];
    if(!Array.isArray(order.items)) return;
    order.items.forEach(item => {
      try{
        autoStockRules(item).forEach(r => {
          const stock = APP.inventory.find(s => s && String(s.name||'').toLowerCase() === String(r.name||'').toLowerCase());
          if(stock) stock.stock = Math.max(0, (Number(stock.stock)||0) - ((Number(r.qty)||0) * (Number(item.qty)||0)));
        });
      }catch(e){ console.warn('Inventory deduction rule failed for', item && item.name, e); }
    });
    order.inventoryDeducted = true;
  }

  function autoStockRules(item){
    const rules = [];
    const n = (item.name || '').toLowerCase();
    const s = (item.size || '').toLowerCase();
    const c = (item.category || '').toLowerCase();
    if(c.includes('burger') || n.includes('burger')){
      if(n.includes('zinger')){ rules.push({name: 'Zinger Bread', qty: 1}); rules.push({name: 'Zinger Patty', qty: 1}); }
      else { rules.push({name: 'Burger Bread', qty: 1}); rules.push({name: 'Burger Patty', qty: 1}); }
    }
    if(c.includes('shawarma') || n.includes('shawarma')) rules.push({name: 'Shawarma Bread', qty: 1});
    if(c.includes('pratha') || n.includes('paratha')) rules.push({name: 'Paratha', qty: 1});
    if(c.includes('drink') || n.includes('cola')){
      if(s.includes('1.5')) rules.push({name: 'Cold Drink 1.5 L', qty: 1});
      else if(s.includes('1 l') || s === '1l') rules.push({name: 'Cold Drink 1 L', qty: 1});
      else rules.push({name: 'Cold Drink 300 ML', qty: 1});
    }
    if(c.includes('water') || n === 'water'){
      if(s.includes('small')) rules.push({name: 'Water Small', qty: 1});
      else rules.push({name: 'Water Large', qty: 1});
    }
    return rules;
  }

  function showOrderReceipt(order, receiptWindow = null){
    let txt = logoText();
    txt += `Order#: ${order.id}\n`;
    txt += `Date: ${new Date(order.timestamp).toLocaleString()}\n`;
    if(order.shiftId) txt += `Shift: ${order.shiftId}\n`;
    txt += `Customer: ${order.customer}\n`;
    if(order.phone) txt += `Phone: ${order.phone}\n`;
    txt += `Type: ${order.orderType}\n`;
    if(order.source === 'ONLINE') txt += `Source: ONLINE (${order.onlineOrderId || '-'})\n`;
    if(order.source === 'WAITER') txt += `Waiter: ${order.waiterName || 'Waiter'} (${order.waiterOrderId || '-'})\n`;
    if(order.vipCard) txt += `VIP Card: ${order.vipCard}\n`;
    if(order.tableId){
      const t = APP.tables.find(x => x.id === order.tableId);
      if(t) txt += `Table: ${t.number}${t.name ? ' (' + t.name + ')' : ''}\n`;
    }
    if(!order.tableId && order.tableNumber) txt += `Table: ${order.tableNumber}\n`;
    if(order.address) txt += `Address: ${order.address}\n`;
    if(order.notes){
      const words_ = String(order.notes).replace(/\s+/g, ' ').trim().split(' ');
      let line_ = 'NOTE:';
      words_.forEach(w => {
        if((line_ + ' ' + w).length > 32){ txt += line_ + '\n'; line_ = w; }
        else line_ += ' ' + w;
      });
      txt += line_ + '\n';
    }
    txt += '-'.repeat(32) + '\n';
    order.items.forEach(it => {
      txt += `${it.name}${it.size ? ' (' + it.size + ')' : ''}\n`;
      txt += `  ${it.qty} x Rs. ${it.price} = Rs. ${it.qty * it.price}\n`;
    });
    txt += '-'.repeat(32) + '\n';
    txt += `Subtotal:    Rs. ${money(order.subtotal)}\n`;
    if(order.tax) txt += `Tax:         Rs. ${money(order.tax)}\n`;
    if(order.deliveryCharge) txt += `Delivery:    Rs. ${money(order.deliveryCharge)}\n`;
    if(order.discount) txt += `Discount:   -Rs. ${money(order.discount)}\n`;
    if(order.loyaltyDiscount) txt += `Loyalty Discount: -Rs. ${money(order.loyaltyDiscount)} (${order.loyaltyPointsUsed} points)\n`;
    txt += '='.repeat(32) + '\n';
    txt += `TOTAL:       Rs. ${money(order.total)}\n`;
    txt += `Received:    Rs. ${money(order.paid || 0)}\n`;
    txt += `Remaining:   Rs. ${money(orderRemaining(order))}\n`;
    if(order.status === 'paid'){
      txt += `Method: ${order.paymentMethod || 'Recorded'}\n`;
      txt += `Change:      Rs. ${money(order.change)}\n`;
      txt += `Status: PAID ✓\n`;
    } else if(order.status === 'cancelled'){
      txt += `Status: CANCELLED\n`;
    } else if(order.status === 'refunded'){
      txt += `Refunded: Rs. ${money(order.refundAmount || 0)}\n`;
      txt += `Status: REFUNDED\n`;
    } else {
      txt += `Status: PAYMENT PENDING\n`;
    }
    txt += '='.repeat(32) + '\n';
    txt += '  Thank you! Visit again.\n';
    const el = document.getElementById('receiptPreview');
    if(el) el.textContent = txt;
    printReceipt(txt, `Order ${order.id}`, receiptWindow);
  }

  function hasPendingDeleteApproval_(orderId){
    const list = Array.isArray(APP.approvals) && APP.approvals.length
      ? APP.approvals
      : asArray_(lsGet_('smfoods_local_approvals_v1', []));
    return list.some(r => r && r.orderId === orderId && r.type === 'delete' && r.status === 'pending');
  }

  function renderPendingOrders(){
    const el = document.getElementById('pendingOrdersList');
    if(!el) return;
    const shiftFilter = document.getElementById('pendingShiftFilter')?.value || 'current';
    let pending;
    if(shiftFilter === 'current' && APP.currentShift){
      pending = APP.orders.filter(o => o.status === 'pending' && o.shiftId === APP.currentShift.id);
    } else {
      pending = APP.orders.filter(o => o.status === 'pending');
    }
    pending = pending.reverse();
    if(pending.length === 0){
      el.innerHTML = `<div class="empty-state"><i class="fas fa-check-circle" style="color:var(--success)"></i><h4>Koi pending order nahi</h4><p>Sab clear hai! ✓</p></div>`;
      return;
    }
    const totalDue = pending.reduce((s, o) => s + o.total, 0);
    el.innerHTML = `
      <div class="card" style="background:linear-gradient(135deg,#fff8e6,#fff);">
        <div class="flex-between">
          <div><div class="label fs-xs">Total Pending ${shiftFilter === 'current' ? '(This Shift)' : '(All Shifts)'}</div><div class="fs-2xl fw-800 text-warning">Rs. ${money(totalDue)}</div></div>
          <div class="text-muted fs-sm"><b>${pending.length}</b> orders</div>
        </div>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Order#</th><th>Shift</th><th>Time</th><th>Customer</th><th>Type</th><th>Items</th><th>Due</th><th>Actions</th></tr></thead>
            <tbody>
              ${pending.map(o => `
                <tr>
                  <td><b>${escapeHtml(o.id)}</b>${o.source === 'ONLINE' ? ' <span class="badge badge-orange" style="font-size:9px;">ONLINE</span>' : ''}${hasPendingDeleteApproval_(o.id) ? ' <span class="badge badge-warning" style="font-size:9px;">DELETE PENDING</span>' : ''}</td>
                  <td class="fs-xs">${escapeHtml(o.shiftId || '-')}</td>
                  <td class="fs-sm">${formatDate(o.timestamp)}</td>
                  <td>${escapeHtml(o.customer)}<br><small class="text-muted">${escapeHtml(o.phone || '-')}</small></td>
                  <td><span class="badge badge-info">${escapeHtml(o.orderType)}</span></td>
                  <td>${o.items.length} items</td>
                  <td><b class="text-danger fs-lg">Rs. ${money(o.total)}</b></td>
                  <td>
                    <div class="flex gap-4">
                      <button class="btn btn-success btn-sm" onclick="openMarkPaid('${escapeStr(o.id)}')"><i class="fas fa-money-bill-wave"></i> Paid</button>
                      <button class="btn btn-outline btn-sm" onclick="viewOrder('${escapeStr(o.id)}')"><i class="fas fa-eye"></i></button>
                      <button class="btn btn-warning btn-sm" onclick="openEditOrderModal('${escapeStr(o.id)}')" title="Edit Order"><i class="fas fa-edit"></i></button>
                      <button class="btn btn-danger btn-sm" onclick="openCancelOrderModal('${escapeStr(o.id)}')" title="Cancel Order"><i class="fas fa-ban"></i></button>
                      <button class="btn btn-outline btn-sm" onclick="openDeleteOrderModal('${escapeStr(o.id)}')" title="Delete Order"><i class="fas fa-trash"></i></button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function openMarkPaid(orderId){
    const o = APP.orders.find(x => x.id === orderId);
    if(!o) return;
    APP.pendingMarkOrderId = orderId;
    document.getElementById('mpOrderId').textContent = `${o.id} — ${o.customer} (${o.orderType})`;
    document.getElementById('mpDue').value = orderRemaining(o);
    document.getElementById('mpReceived').value = orderRemaining(o);
    document.getElementById('mpChange').value = 0;
    document.getElementById('mpMethod').value = 'Cash';
    openModal('markPaidModal');
  }

  function mpCalcChange(){
    const due = Number(document.getElementById('mpDue').value) || 0;
    const rec = Number(document.getElementById('mpReceived').value) || 0;
    document.getElementById('mpChange').value = Math.max(0, rec - due);
  }

  async function confirmMarkPaid(){
    const id = APP.pendingMarkOrderId;
    const o = APP.orders.find(x => x.id === id);
    if(!o) return;
    const due = orderRemaining(o);
    const received = Number(document.getElementById('mpReceived').value) || 0;
    const method = document.getElementById('mpMethod').value;
    if(received <= 0){ toast('Received amount must be greater than zero', 'error'); return; }
    if(received > due){ toast('Received amount cannot exceed remaining balance', 'error'); return; }

    const receiptWindow = window.open('', '_blank', 'width=420,height=720');
    const beforeVersion = o.version || 0;
    const beforePaid = Number(o.paid) || 0;
    o.paid = beforePaid + received;
    o.change = 0;
    o.paymentMethod = method;
    if(!Array.isArray(o.paymentTransactions)) o.paymentTransactions = [];
    o.paymentTransactions.push({at:new Date().toISOString(),actor:currentActor(),amount:received,method});
    o.status = o.paid >= Number(o.total || 0) ? 'paid' : 'pending';
    if(o.status === 'paid') o.paidAt = new Date().toISOString();
    auditOrder(o, o.status === 'paid' ? 'Payment Completed' : 'Partial Payment Received', `Received=Rs.${money(received)}; Method=${method}; Remaining=Rs.${money(orderRemaining(o))}`);

    const syncRes = await syncOrder(o, {reason:'Payment received', baseVersion: beforeVersion});
    if(!syncRes.ok){ toast('Payment could not be saved: ' + syncRes.message, 'error'); return; }
    if(syncRes.queued) toast('Offline — payment saved on this device and will sync automatically.', 'warning');

    if(o.shiftId) refreshShiftStats(o.shiftId);
    await saveFile('shifts', APP.shifts);
    if(o.tableId) await freeTableForOrder(o);

    closeModal('markPaidModal');
    renderPendingOrders();
    renderOrdersList();
    updateShiftUI();
    toast(o.status === 'paid' ? `${o.id} fully paid (${method})` : `${o.id} partial payment saved; Rs. ${money(orderRemaining(o))} remains`, o.status === 'paid' ? 'success' : 'warning');
    showOrderReceipt(o, receiptWindow);
  }

  async function freeTableForOrder(order){
    if(!order.tableId) return;
    const t = APP.tables.find(x => x.id === order.tableId);
    if(!t) return;
    if(t.currentOrderId && t.currentOrderId !== order.id) return;
    t.status = 'available';
    t.currentOrderId = null;
    t.occupiedAt = null;
    await saveFile('tables', APP.tables);
    if(typeof renderTables === 'function') renderTables();
  }

  function renderOrdersList(){
    const el = document.getElementById('ordersList');
    if(!el) return;
    const q = (document.getElementById('orderSearch')?.value || '').toLowerCase();
    const statusFilter = document.getElementById('orderFilterStatus')?.value || 'all';
    const shiftFilter = document.getElementById('orderFilterShift')?.value || 'current';

    let list = [...APP.orders].reverse();
    if(shiftFilter === 'current' && APP.currentShift) list = list.filter(o => o.shiftId === APP.currentShift.id);
    if(statusFilter !== 'all') list = list.filter(o => o.status === statusFilter);
    if(q) list = list.filter(o => (o.id + o.customer + (o.phone || '') + JSON.stringify(o.items)).toLowerCase().includes(q));

    if(list.length === 0){
      el.innerHTML = `<div class="empty-state"><i class="fas fa-receipt"></i><h4>No orders found</h4><p>${shiftFilter === 'current' ? 'Current shift mein koi order nahi' : 'Koi order nahi mila'}</p></div>`;
      return;
    }

    el.innerHTML = `<div class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Order#</th><th>Shift</th><th>Date/Time</th><th>Customer</th><th>Type</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${list.map(o => `
              <tr>
                <td><b>${escapeHtml(o.id)}</b>${o.source === 'ONLINE' ? ' <span class="badge badge-orange" style="font-size:9px;">ONLINE</span>' : ''}${hasPendingDeleteApproval_(o.id) ? ' <span class="badge badge-warning" style="font-size:9px;">DELETE PENDING</span>' : ''}</td>
                <td class="fs-xs">${escapeHtml(o.shiftId || '-')}</td>
                <td class="fs-sm">${formatDate(o.timestamp)}</td>
                <td>${escapeHtml(o.customer)}</td>
                <td><span class="badge badge-info">${escapeHtml(o.orderType || '-')}</span></td>
                <td>${o.items.length} item(s)</td>
                <td><b>Rs. ${money(o.total)}</b></td>
                <td>${o.paymentMethod ? escapeHtml(o.paymentMethod) : '—'}</td>
                <td>${o.status === 'paid' ? '<span class="badge badge-success">PAID</span>' : o.status === 'cancelled' ? '<span class="badge badge-danger">CANCELLED</span>' : o.status === 'refunded' ? '<span class="badge badge-danger">REFUNDED</span>' : `<span class="badge badge-warning">PENDING · Rs. ${money(orderRemaining(o))} due</span>`}</td>
                <td>
                  <div class="flex gap-4">
                    <button class="btn btn-outline btn-sm" onclick="viewOrder('${escapeStr(o.id)}')"><i class="fas fa-eye"></i></button>
                    ${o.phone ? `<button class="btn btn-success btn-sm" onclick="event.stopPropagation();sendOrderThankYouToCustomer('${escapeStr(o.id)}')" title="WhatsApp thank-you"><i class="fab fa-whatsapp"></i></button>` : ''}
                    ${o.status !== 'paid' ? `<button class="btn btn-success btn-sm" onclick="openMarkPaid('${escapeStr(o.id)}')"><i class="fas fa-money-bill-wave"></i></button>` : ''}
                    <button class="btn btn-warning btn-sm" onclick="openEditOrderModal('${escapeStr(o.id)}')" title="Edit Order"><i class="fas fa-edit"></i></button>
                    ${activeOrder(o) ? `<button class="btn btn-danger btn-sm" onclick="openCancelOrderModal('${escapeStr(o.id)}')" title="Cancel / Refund"><i class="fas fa-ban"></i></button>` : ''}
                    <button class="btn btn-outline btn-sm" onclick="openDeleteOrderModal('${escapeStr(o.id)}')" title="Delete"><i class="fas fa-trash"></i></button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  function viewOrder(id){
    const o = APP.orders.find(x => x.id === id);
    if(!o) return;
    let txt = `Order: ${o.id}\n`;
    txt += `Shift: ${o.shiftId || '-'}\n`;
    txt += `Date: ${new Date(o.timestamp).toLocaleString()}\n`;
    txt += `Customer: ${o.customer}\n`;
    txt += `Phone: ${o.phone || '-'}\n`;
    txt += `Type: ${o.orderType}\n`;
    txt += `Payment: ${o.paymentMethod || 'PENDING'}\n`;
    txt += `Status: ${o.status.toUpperCase()}\n\nITEMS:\n`;
    o.items.forEach(it => {
      txt += `${it.qty}x ${it.name}${it.size ? ' (' + it.size + ')' : ''} = Rs. ${it.qty * it.price}\n`;
    });
    if(o.auditTrail?.length){ txt += `\nAUDIT HISTORY:\n`; o.auditTrail.forEach(a => { txt += `${new Date(a.at).toLocaleString()} | ${a.actor} | ${a.action}${a.details ? ' | ' + a.details : ''}\n`; }); }
    txt += `\nSubtotal: Rs. ${o.subtotal}\nTax: Rs. ${o.tax || 0}\nDiscount: Rs. ${o.discount || 0}\nTOTAL: Rs. ${o.total}\n`;
    txt += `Received: Rs. ${money(o.paid || 0)}\nRemaining: Rs. ${money(orderRemaining(o))}\n`;
    if(o.refundAmount) txt += `Refunded: Rs. ${money(o.refundAmount)}\nRefund reason: ${o.refundReason || '-'}\n`;
    if(o.cancelReason) txt += `Cancel reason: ${o.cancelReason}\n`;
    if(o.status === 'paid') txt += `Change: Rs. ${money(o.change || 0)}`;
    document.getElementById('orderDetailContent').innerHTML = `<pre style="white-space:pre-wrap;font-family:'Courier New',monospace;font-size:.85rem;">${escapeHtml(txt)}</pre>`;
    document.getElementById('orderDetailModal').dataset.orderId = id;
    openModal('orderDetailModal');
  }

  function printCurrentOrderDetail(){
    const id = document.getElementById('orderDetailModal').dataset.orderId;
    const o = APP.orders.find(x => x.id === id);
    if(!o) return;
    showOrderReceipt(o);
  }

  function openCancelOrderModal(id){
    const o = APP.orders.find(x => x.id === id);
    if(!o){ toast('Order not found', 'error'); return; }
    if(!activeOrder(o)){
      toast(`Order ${o.id} is already ${String(o.status||'').toUpperCase()}`, 'warning');
      return;
    }
    const modal = document.getElementById('cancelOrderModal');
    if(!modal){
      cancelOrRefundOrderDirect(id);
      return;
    }
    const hasReceived = (Number(o.paid)||0) > 0;
    const role = currentRole();
    document.getElementById('cancelOrderId').value = o.id;
    const displayEl = document.getElementById('cancelOrderDisplay');
    if(displayEl) displayEl.textContent = `${o.id} — ${o.customer || 'Customer'} (Total: Rs. ${money(o.total || 0)})`;
    const noticeEl = document.getElementById('cancelRefundNotice');
    const paidEl = document.getElementById('cancelPaidAmount');
    if(noticeEl && paidEl){
      if(hasReceived){
        paidEl.textContent = money(o.paid);
        noticeEl.style.display = 'block';
      } else {
        noticeEl.style.display = 'none';
      }
    }
    const btnConfirm = document.getElementById('btnConfirmCancel');
    if(btnConfirm){
      btnConfirm.innerHTML = hasReceived
        ? `<i class="fas fa-undo"></i> Confirm Refund & Cancel`
        : `<i class="fas fa-ban"></i> Confirm Cancellation`;
    }
    const authRow = document.getElementById('cancelAdminAuthRow');
    const pwInput = document.getElementById('cancelAdminPassword');
    if(pwInput) pwInput.value = '';
    if(authRow){
      authRow.style.display = (role !== 'admin' && hasReceived) ? 'block' : 'none';
    }
    const preset = document.getElementById('cancelReasonPreset');
    const input = document.getElementById('cancelReasonInput');
    if(preset && input){
      preset.selectedIndex = 0;
      input.value = preset.value;
    }
    openModal('cancelOrderModal');
  }

  async function executeCancelOrder(){
    const id = document.getElementById('cancelOrderId')?.value;
    const o = APP.orders.find(x => x.id === id);
    if(!o){ toast('Order not found', 'error'); closeModal('cancelOrderModal'); return; }
    const role = currentRole();
    const hasReceived = (Number(o.paid)||0) > 0;

    if(role !== 'admin' && hasReceived){
      const enteredPw = (document.getElementById('cancelAdminPassword')?.value || '').trim();
      if(!(window.SM_SECURE && window.SM_SECURE.verifyAdminPassword && window.SM_SECURE.verifyAdminPassword(enteredPw))){
        toast('Incorrect Admin password — refund not authorized', 'error');
        return;
      }
    }

    const reasonInput = document.getElementById('cancelReasonInput');
    const cleanReason = (reasonInput && reasonInput.value.trim()) || 'Order Cancelled';

    closeModal('cancelOrderModal');
    await cancelOrRefundOrderDirect(id, cleanReason);
  }

  async function cancelOrRefundOrderDirect(id, givenReason){
    const o = APP.orders.find(x => x.id === id);
    if(!o || !activeOrder(o)) return;
    const hasReceived = (Number(o.paid)||0) > 0;
    const cleanReason = givenReason || (hasReceived ? 'Customer Refund' : 'Order Cancelled');

    if(window.SM_SECURE && window.SM_SECURE.isSessionValid()){
      try{
        // Silently queue cancel/refund upload in the background (no blocking spinner)
        window.SM_SECURE.orderCancelOrRefund(o.id, hasReceived ? 'refunded' : 'cancelled', hasReceived ? Number(o.paid) || 0 : 0, cleanReason);
      }catch(e){
        console.warn('Server refund sync deferred:', e);
      }
    }

    try{
      await restoreInventoryForOrder(o);
      if(hasReceived){
        o.status = 'refunded';
        o.refundAmount = Number(o.paid) || 0;
        o.refundReason = cleanReason;
      } else {
        o.status = 'cancelled';
        o.cancelReason = cleanReason;
      }
      o.cancelledAt = new Date().toISOString();
      o.cancelledBy = currentActor();
      auditOrder(o, hasReceived ? 'Order Refunded' : 'Order Cancelled', `Amount=${hasReceived ? o.refundAmount : 0}; Reason=${cleanReason}`);
      saveToLocalStorage();
      try{ await saveFile('orders', APP.orders, true); }catch(e){}
      if(o.shiftId){
        refreshShiftStats(o.shiftId);
        try{ await saveFile('shifts', APP.shifts); }catch(e){}
      }
      if(o.tableId) await freeTableForOrder(o);
      renderOrdersList();
      renderPendingOrders();
      if(typeof refreshReports === 'function') { try { refreshReports(); } catch(e){} }
      updateShiftUI();
      if(typeof renderKDS === 'function') renderKDS();
      toast(hasReceived ? `Refund of Rs. ${money(o.refundAmount)} recorded & inventory restored` : `Order ${o.id} cancelled successfully`, 'success');
      try{ showOrderReceipt(o); }catch(e){}
      try{
        if(hasReceived && typeof notifyOrderRefundedWhatsApp === 'function'){
          notifyOrderRefundedWhatsApp(o, cleanReason, currentActor()).catch(function(){});
        } else if(!hasReceived && typeof notifyOrderCancelledWhatsApp === 'function'){
          notifyOrderCancelledWhatsApp(o, cleanReason, currentActor()).catch(function(){});
        }
      }catch(e){}
    }catch(err){
      hideLoading();
      console.error('Error cancelling order:', err);
      toast('Error processing cancellation: ' + (err.message || err), 'error');
    }
  }

  function cancelOrRefundOrder(id){
    openCancelOrderModal(id);
  }

  function updateDeleteModalBtnLabel_(role, pwValue){
    const btn = document.getElementById('btnConfirmDelete');
    if(!btn) return;
    if(role === 'admin'){
      btn.innerHTML = '<i class="fas fa-trash"></i> Delete Order';
      return;
    }
    if(String(pwValue || '').trim().length > 0){
      btn.innerHTML = '<i class="fas fa-trash"></i> Delete Immediately';
    } else {
      btn.innerHTML = '<i class="fas fa-paper-plane"></i> Send for Admin Approval';
    }
  }

  function openDeleteOrderModal(id){
    const o = APP.orders.find(x => x.id === id);
    if(!o){ toast('Order not found', 'error'); return; }
    const role = currentRole();
    if(role === 'staff'){
      toast('Staff accounts cannot delete orders. Admin or Cashier required.', 'error');
      return;
    }
    const modal = document.getElementById('deleteOrderModal');
    if(!modal){
      deleteOrderDirect(id);
      return;
    }
    document.getElementById('deleteOrderId').value = o.id;
    const displayEl = document.getElementById('deleteOrderDisplay');
    if(displayEl) displayEl.textContent = `${o.id} — ${o.customer || 'Customer'} (Total: Rs. ${money(o.total || 0)})`;
    const authRow = document.getElementById('deleteAdminAuthRow');
    const pwInput = document.getElementById('deleteAdminPassword');
    if(pwInput){
      pwInput.value = '';
      pwInput.oninput = () => updateDeleteModalBtnLabel_(role, pwInput.value);
    }
    if(authRow){
      authRow.style.display = (role !== 'admin') ? 'block' : 'none';
    }
    updateDeleteModalBtnLabel_(role, '');
    const preset = document.getElementById('deleteReasonPreset');
    const input = document.getElementById('deleteReasonInput');
    if(preset && input){
      preset.selectedIndex = 0;
      input.value = preset.value;
    }
    openModal('deleteOrderModal');
  }

  async function executeDeleteOrder(){
    const id = document.getElementById('deleteOrderId')?.value;
    const o = APP.orders.find(x => x.id === id);
    if(!o){ toast('Order not found', 'error'); closeModal('deleteOrderModal'); return; }
    const role = currentRole();

    if(role === 'staff'){
      toast('Staff accounts cannot delete orders. Admin or Cashier required.', 'error');
      closeModal('deleteOrderModal');
      return;
    }

    const reasonInput = document.getElementById('deleteReasonInput');
    const cleanReason = (reasonInput && reasonInput.value.trim()) || 'Order deleted';

    if(role === 'admin'){
      closeModal('deleteOrderModal');
      await deleteOrderDirect(id, cleanReason);
      return;
    }

    // Cashier flow:
    // - Password entered -> verify Admin password; delete immediately if valid, otherwise keep modal open with error.
    // - Password blank   -> submit Admin Approval request; do NOT delete order yet.
    const enteredPw = (document.getElementById('deleteAdminPassword')?.value || '').trim();
    if(enteredPw.length > 0){
      if(!(window.SM_SECURE && window.SM_SECURE.verifyAdminPassword && window.SM_SECURE.verifyAdminPassword(enteredPw))){
        toast('Incorrect Admin password — order was not deleted', 'error');
        return;
      }
      closeModal('deleteOrderModal');
      await deleteOrderDirect(id, cleanReason);
      return;
    }

    // Password left blank -> send to Admin for approval
    const approvals = asArray_(lsGet_('smfoods_local_approvals_v1', []));
    const alreadyPending = approvals.find(r => r && r.orderId === o.id && r.type === 'delete' && r.status === 'pending');
    if(alreadyPending){
      toast(`Delete approval is already pending for ${o.id}`, 'warning');
      closeModal('deleteOrderModal');
      return;
    }

    const req = {
      id: uid('APR'),
      type: 'delete',
      orderId: o.id,
      amount: Number(o.total) || 0,
      reason: cleanReason,
      requestedBy: currentActor(),
      requestedRole: role,
      requestedAt: new Date().toISOString(),
      status: 'pending',
      snapshot: JSON.parse(JSON.stringify(o))
    };
    approvals.unshift(req);
    try{ localStorage.setItem('smfoods_local_approvals_v1', JSON.stringify(approvals)); }catch(e){}
    APP.approvals = approvals;

    auditOrder(o, 'Delete Approval Requested', `Reason=${cleanReason}; ApprovalID=${req.id}`);
    saveToLocalStorage();
    try{ await saveFile('orders', APP.orders, true); }catch(e){}
    try{ await saveFile('approvals', approvals); }catch(e){}

    try{
      if(typeof notifyApprovalRequestWhatsApp === 'function'){
        notifyApprovalRequestWhatsApp(req).catch(function(){});
      }
    }catch(e){}

    renderOrdersList();
    renderPendingOrders();
    if(window.SM_ADMIN && typeof window.SM_ADMIN.updateApprovalsBadge === 'function'){
      window.SM_ADMIN.updateApprovalsBadge();
    }
    closeModal('deleteOrderModal');
    toast(`Delete request sent to Admin for approval (${o.id})`, 'info', 4500);
  }

  async function deleteOrderDirect(id, givenReason){
    const o = APP.orders.find(x => x.id === id);
    if(!o){ toast('Order not found', 'error'); return; }
    const role = currentRole();
    if(role === 'staff'){
      toast('Staff accounts cannot delete orders. Admin or Cashier required.', 'error');
      return;
    }
    const reason = givenReason || 'Deleted from POS';

    let serverQueued = false;
    const mode = APP.settings.storageMode || 'sheets';
    if(mode === 'sheets' && window.SM_SECURE && gsUrl()){
      try{
        // Fast single-row background delete (archives into DeletedOrders + removes from Orders in 1 call)
        window.SM_SECURE.orderDelete(o.id, reason, {
          actor: currentActor(),
          role: role,
          snapshot: o
        });
        serverQueued = true;
      }catch(e){
        console.warn('Server delete deferred:', e);
      }
    }

    try{
      const deletedRecordObj = {
        orderId: o.id,
        deletedAt: new Date().toISOString(),
        deletedBy: currentActor(),
        deletedByRole: role,
        reason: reason,
        originalStatus: o.status,
        orderCreatedAt: o.timestamp || o.createdAt || null,
        total: Number(o.total) || 0,
        paid: Number(o.paid) || 0,
        remaining: Math.max(0, (Number(o.total)||0) - (Number(o.paid)||0)),
        snapshot: JSON.parse(JSON.stringify(o)),
        syncStatus: serverQueued ? 'queued' : 'local'
      };

      const deleted = JSON.parse(localStorage.getItem('smfoods_local_deleted_orders_v1') || '[]');
      deleted.unshift(deletedRecordObj);
      const keptDeleted = deleted.slice(0, 200);
      localStorage.setItem('smfoods_local_deleted_orders_v1', JSON.stringify(keptDeleted));
      if(!Array.isArray(APP.deletedOrders)) APP.deletedOrders = [];
      APP.deletedOrders.unshift(deletedRecordObj);
      if(APP.deletedOrders.length > 200) APP.deletedOrders.length = 200;
      // Only write DeletedOrders file in local-folder mode (Sheets is already archived by orderDelete above)
      if(mode !== 'sheets'){
        try{ await saveFile('deletedOrders', keptDeleted); }catch(e){}
      }

      auditOrder(o, 'Order Deleted', `Reason=${reason}; Sync=${serverQueued ? 'queued' : 'local'}`);

      // Restore inventory if it was an active order
      if(activeOrder(o)){
        await restoreInventoryForOrder(o);
      }
      if(o.tableId) await freeTableForOrder(o);

      // Remove from APP.orders
      const i = APP.orders.findIndex(x => x.id === id);
      if(i >= 0) APP.orders.splice(i, 1);

      // Persist orders locally (avoid queueing a duplicate slow replace Orders right behind orderDelete)
      if(mode === 'sheets' && serverQueued){
        saveToLocalStorage();
        if(__smLastSyncedDomains){
          __smLastSyncedDomains.orders = computeDomainSigs_().orders;
        }
      } else {
        saveToLocalStorage();
        try{ await saveFile('orders', APP.orders, true); }catch(e){}
      }

      if(o.shiftId){
        refreshShiftStats(o.shiftId);
        try{ await saveFile('shifts', APP.shifts); }catch(e){}
      }

      // Immediately nudge background queue flush
      if(serverQueued && window.SM_SECURE && typeof window.SM_SECURE.scheduleFlush === 'function'){
        window.SM_SECURE.scheduleFlush(150);
      }

      renderOrdersList();
      renderPendingOrders();
      updateShiftUI();
      if(typeof renderKDS === 'function') renderKDS();
      if(window.SM_ADMIN && window.SM_ADMIN.refreshHistory) window.SM_ADMIN.refreshHistory();

      toast(`Order ${o.id} deleted successfully`, 'success');

      try{
        if(typeof notifyOrderDeletedWhatsApp === 'function'){
          notifyOrderDeletedWhatsApp(o, reason, currentActor(), role).catch(function(){});
        }
      }catch(e){}
    }catch(err){
      console.error('Error deleting order:', err);
      toast('Error deleting order: ' + (err.message || err), 'error');
    }
  }

  function deleteOrder(id){
    openDeleteOrderModal(id);
  }

  // ============================================================
  // 18. EDIT ORDER
  // ============================================================
  let editingOrder = null;

  function openEditOrderModal(orderId){
    const o = APP.orders.find(x => x.id === orderId);
    if(!o){ toast('Order not found', 'error'); return; }
    editingOrder = JSON.parse(JSON.stringify(o));
    document.getElementById('eoOrderId').textContent = o.id;
    document.getElementById('eoOrderIdInput').value = o.id;
    document.getElementById('eoCustomer').value = o.customer || '';
    document.getElementById('eoPhone').value = o.phone || '';
    document.getElementById('eoOrderType').value = o.orderType || 'Take Away';
    document.getElementById('eoStatus').value = o.status || 'pending';
    document.getElementById('eoPaymentMethod').value = o.paymentMethod || '';
    document.getElementById('eoAddress').value = o.address || '';
    document.getElementById('eoDiscount').value = o.discount || 0;
    document.getElementById('eoDelivery').value = o.deliveryCharge || 0;
    document.getElementById('eoPaid').value = o.paid || 0;
    document.getElementById('eoPaid').readOnly = true;
    document.getElementById('eoPaid').title = 'Payment amounts change only through Confirm Payment.';
    const menuSel = document.getElementById('eoMenuSelect');
    const dealsList = Array.isArray(APP.deals) ? APP.deals : [];
    const dealsGroup = dealsList.length
      ? `<optgroup label="Deals (${dealsList.length})">` +
          dealsList.map((d, di) => {
            const desc = d.description ? ` (${String(d.description).slice(0, 38)}${String(d.description).length > 38 ? '…' : ''})` : '';
            return `<option value="deal|${di}">DEAL — ${escapeHtml(d.title)}${escapeHtml(desc)} — Rs. ${money(d.price)}</option>`;
          }).join('') +
        `</optgroup>`
      : '';
    const menuGroups = (APP.menu || []).map((cat, ci) =>
      `<optgroup label="${escapeHtml(cat.category)}">` +
        (cat.items || []).map((it, ii) =>
          `<option value="${ci}|${ii}">${escapeHtml(it.name)}${it.size ? ' (' + escapeHtml(it.size) + ')' : ''} — Rs. ${money(it.price)}</option>`
        ).join('') +
      `</optgroup>`
    ).join('');
    menuSel.innerHTML = '<option value="">Select an item or deal…</option>' + dealsGroup + menuGroups;
    eoRenderItems();
    eoRecalcTotals();
    openModal('editOrderModal');
  }

  function eoRenderItems(){
    const el = document.getElementById('eoItemsList');
    if(!el || !editingOrder) return;
    if(!editingOrder.items || editingOrder.items.length === 0){
      el.innerHTML = '<div class="text-muted fs-sm p-12">No items. Add an item or deal below.</div>';
      return;
    }
    el.innerHTML = editingOrder.items.map((it, i) => `
      <div class="eo-item">
        <div class="eo-name">${(it.isDeal || it.category === 'Deals') ? '<span class="badge badge-warning" style="margin-right:6px;font-size:0.65rem;padding:2px 6px;">DEAL</span>' : ''}${escapeHtml(it.name)}${it.size ? `<small>${escapeHtml(it.size)}</small>` : ''}</div>
        <input type="number" min="1" value="${it.qty}" oninput="eoChangeQty(${i}, this.value)">
        <input type="number" min="0" value="${it.price}" oninput="eoChangePrice(${i}, this.value)">
        <button class="eo-remove" onclick="eoRemoveItem(${i})" title="Remove"><i class="fas fa-times"></i></button>
      </div>
    `).join('');
  }

  function eoChangeQty(i, v){ if(!editingOrder) return; editingOrder.items[i].qty = Math.max(1, Number(v)||1); eoRecalcTotals(); }
  function eoChangePrice(i, v){ if(!editingOrder) return; editingOrder.items[i].price = Math.max(0, Number(v)||0); eoRecalcTotals(); }
  function eoRemoveItem(i){ if(!editingOrder) return; editingOrder.items.splice(i, 1); eoRenderItems(); eoRecalcTotals(); }

  function eoAddItemFromMenu(){
    if(!editingOrder) return;
    const val = document.getElementById('eoMenuSelect').value;
    if(!val){ toast('Select an item or deal first', 'error'); return; }
    const qty = Math.max(1, Number(document.getElementById('eoAddQty').value) || 1);

    if(val.startsWith('deal|')){
      const di = Number(val.split('|')[1]);
      const d = (APP.deals || [])[di];
      if(!d){ toast('Deal not found', 'error'); return; }
      const price = Number(d.price) || 0;
      const key = `${d.title}||${price}|DEAL`;
      const existing = editingOrder.items.find(x => `${x.name}|${x.size || ''}|${Number(x.price)||0}${x.isDeal ? '|DEAL' : ''}` === key);
      if(existing) existing.qty += qty;
      else editingOrder.items.push({ name: d.title, size: '', price, qty, category: 'Deals', isDeal: true, description: d.description || '', type: 'Deal' });
    } else {
      const [ci, ii] = val.split('|').map(Number);
      const cat = APP.menu[ci]; const it = cat && cat.items[ii];
      if(!it){ toast('Item not found', 'error'); return; }
      const price = Number(it.price) || 0;
      const key = `${it.name}|${it.size || ''}|${price}`;
      const existing = editingOrder.items.find(x => !x.isDeal && `${x.name}|${x.size || ''}|${Number(x.price)||0}` === key);
      if(existing) existing.qty += qty;
      else editingOrder.items.push({ name: it.name, size: it.size || '', price, qty, category: cat.category, isDeal: false, type: it.type || 'Regular' });
    }

    document.getElementById('eoAddQty').value = 1;
    document.getElementById('eoMenuSelect').value = '';
    eoRenderItems();
    eoRecalcTotals();
  }

  function eoAddCustomItem(){
    if(!editingOrder) return;
    const name = document.getElementById('eoCustomName').value.trim();
    const price = Number(document.getElementById('eoCustomPrice').value) || 0;
    if(!name || price <= 0){ toast('Enter name and price', 'error'); return; }
    editingOrder.items.push({ name, size: '', price, qty: 1, category: 'Custom', isDeal: false, type: 'Regular' });
    document.getElementById('eoCustomName').value = '';
    document.getElementById('eoCustomPrice').value = '';
    eoRenderItems();
    eoRecalcTotals();
  }

  function eoRecalcTotals(){
    if(!editingOrder) return;
    const sub  = editingOrder.items.reduce((s, it) => s + (Number(it.price)||0) * (Number(it.qty)||0), 0);
    const disc = Number(document.getElementById('eoDiscount').value) || 0;
    const del  = Number(document.getElementById('eoDelivery').value) || 0;
    const paid = Number(document.getElementById('eoPaid').value) || 0;
    const total = Math.max(0, sub - disc + del);
    document.getElementById('eoSubtotal').textContent = 'Rs. ' + money(sub);
    document.getElementById('eoDiscountDisplay').textContent = '-Rs. ' + money(disc);
    document.getElementById('eoDeliveryRow').style.display = del > 0 ? 'flex' : 'none';
    document.getElementById('eoDeliveryDisplay').textContent = 'Rs. ' + money(del);
    document.getElementById('eoTotal').textContent = 'Rs. ' + money(total);
    document.getElementById('eoChange').textContent = 'Rs. ' + money(Math.max(0, paid - total));
  }

  async function saveEditedOrder(){
    if(!editingOrder){ toast('No order loaded', 'error'); return; }
    const id = document.getElementById('eoOrderIdInput').value;
    const idx = APP.orders.findIndex(x => x.id === id);
    if(idx < 0){ toast('Order not found', 'error'); return; }
    if(!editingOrder.items || editingOrder.items.length === 0){ toast('Order must have at least one item', 'error'); return; }
    const sub  = editingOrder.items.reduce((s, it) => s + (Number(it.price)||0) * (Number(it.qty)||0), 0);
    const disc = Number(document.getElementById('eoDiscount').value) || 0;
    const del  = Number(document.getElementById('eoDelivery').value) || 0;
    const total = Math.max(0, sub - disc + del);
    const paid = Number(document.getElementById('eoPaid').value) || 0;
    const wasStatus = APP.orders[idx].status;
    const status = document.getElementById('eoStatus').value;
    const method = document.getElementById('eoPaymentMethod').value || null;
    const live = APP.orders[idx];
    const baseVersion = live.version || 0;
    const beforeSnapshot = JSON.stringify({customer:live.customer,phone:live.phone,orderType:live.orderType,items:live.items,total:live.total,paid:live.paid,status:live.status});
    live.customer = document.getElementById('eoCustomer').value.trim() || 'Walk-in Customer';
    live.phone = document.getElementById('eoPhone').value.trim();
    live.orderType = document.getElementById('eoOrderType').value;
    live.address = document.getElementById('eoAddress').value.trim() || null;
    live.items = editingOrder.items.map(it => ({ name: it.name, size: it.size || '', price: Number(it.price)||0, qty: Number(it.qty)||1, category: it.category || '', isDeal: !!it.isDeal, type: it.type || '' }));
    live.subtotal = sub;
    live.discount = disc;
    live.deliveryCharge = del;
    live.total = total;
    live.paid = paid;
    live.change = Math.max(0, paid - total);
    live.status = status;
    live.paymentMethod = method;
    if(paid > total){ toast('Received amount cannot exceed order total', 'error'); return; }
    if(paid < total && status === 'paid'){ toast('Order cannot be marked paid while balance remains', 'error'); return; }
    const afterSnapshot = JSON.stringify({customer:live.customer,phone:live.phone,orderType:live.orderType,items:live.items,total:live.total,paid:live.paid,status:live.status});
    const changed = beforeSnapshot !== afterSnapshot;
    live.editedAt = new Date().toISOString();
    if(changed) auditOrder(live, 'Order Edited', `Previous=${beforeSnapshot}; Updated by ${currentActor()}`);
    if(status === 'paid' && wasStatus !== 'paid') live.paidAt = new Date().toISOString();

    let reason = 'Order details updated';
    if(changed){
      try{
        const userPrompt = (typeof prompt === 'function') ? prompt('Edit ki wajah likhein (order history mein record hogi):', 'Order details updated') : null;
        if(userPrompt !== null && userPrompt.trim()) reason = userPrompt.trim();
      }catch(e){}
    }
    if(changed){
      let editChanges = [];
      try{ editChanges = (typeof SMCALC !== 'undefined' && SMCALC.diffOrders) ? SMCALC.diffOrders(JSON.parse(beforeSnapshot), JSON.parse(afterSnapshot)) : []; }catch(e){}
      const editRecord = {
        id: 'EDIT-' + Date.now(), orderId: live.id, at: live.editedAt, editedAt: live.editedAt,
        editedBy: currentActor(), actorName: currentActor(), actorRole: currentRole(), role: currentRole(),
        reason: reason.trim(), before: JSON.parse(beforeSnapshot), after: JSON.parse(afterSnapshot),
        changes: editChanges, details: 'Before: ' + beforeSnapshot + '\nAfter: ' + afterSnapshot
      };
      try{
        const history = JSON.parse(localStorage.getItem('smfoods_local_edits_v1') || '[]');
        history.unshift(editRecord);
        localStorage.setItem('smfoods_local_edits_v1', JSON.stringify(history));
        if(!Array.isArray(APP.editHistory)) APP.editHistory = [];
        APP.editHistory.unshift(editRecord);
        saveFile('editHistory', history).catch(function(){});
      }catch(e){}
    }
    const syncRes = await syncOrder(live, {reason: reason.trim(), baseVersion});
    if(!syncRes.ok){ toast('Edit could not be saved: ' + syncRes.message, 'error'); return; }
    if(syncRes.queued) toast('Offline — edit saved on this device and will sync automatically.', 'warning');
    if(live.shiftId){ refreshShiftStats(live.shiftId); await saveFile('shifts', APP.shifts); }
    if(status === 'paid' && wasStatus !== 'paid' && live.tableId) await freeTableForOrder(live);
    if(live.orderType === 'Delivery'){
      const d = (APP.deliveries || []).find(x => x.orderId === live.id);
      if(d){ d.customerName = live.customer; d.phone = live.phone; d.address = live.address || ''; d.total = total; d.charge = del; await saveFile('deliveries', APP.deliveries); }
    }
    closeModal('editOrderModal');
    editingOrder = null;
    renderOrdersList();
    renderPendingOrders();
    updateShiftUI();
    if(typeof renderKDS === 'function') renderKDS();
    if(typeof renderDelivery === 'function') renderDelivery();
    toast('Order updated', 'success');

    try{
      if(typeof SMCALC !== 'undefined' && SMCALC && typeof SMCALC.diffOrders === 'function'){
        const beforeObj = JSON.parse(beforeSnapshot);
        const afterObj = JSON.parse(afterSnapshot);
        const changes = SMCALC.diffOrders(beforeObj, afterObj);
        const meaningful = changes.filter(c =>
          ['item_added','item_removed','qty_changed','price_changed','discount_changed',
           'delivery_changed','tax_changed','loyalty_changed','order_type_changed','total_changed']
            .indexOf(c.type) >= 0);
        if(meaningful.length && typeof notifyOrderEditedWhatsApp === 'function'){
          notifyOrderEditedWhatsApp(live, meaningful, currentActor(), reason || '').catch(function(){});
        }
      }
    }catch(e){}
  }

  // ============================================================
  // 19. MENU MANAGEMENT
  // ============================================================
  function renderMenuManagement(){
    const el = document.getElementById('menuManagement');
    if(!el) return;
    if(!APP.menu.length){
      el.innerHTML = `<div class="empty-state"><i class="fas fa-utensils"></i><h4>No categories</h4><p>Click "Add Category" to begin</p></div>`;
      return;
    }
    el.innerHTML = APP.menu.map((cat, ci) => `
      <div class="card">
        <div class="flex-between mb-12">
          <h3 style="margin:0;"><i class="fas fa-folder"></i> ${escapeHtml(cat.category)} <span class="badge badge-info">${(cat.items || []).length} items</span></h3>
          <div class="flex gap-8">
            <button class="btn btn-primary btn-sm" onclick="openItemModal(${ci})"><i class="fas fa-plus"></i> Add Item</button>
            <button class="btn btn-warning btn-sm" onclick="openCategoryModal(${ci})"><i class="fas fa-edit"></i> Rename</button>
            <button class="btn btn-danger btn-sm" onclick="removeCategory(${ci})"><i class="fas fa-trash"></i></button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Size</th><th>Type</th><th>Price</th><th>Actions</th></tr></thead>
            <tbody>
              ${(cat.items || []).map((it, ii) => `
                <tr>
                  <td><b>${escapeHtml(it.name)}</b></td>
                  <td>${escapeHtml(it.size || '-')}</td>
                  <td>${it.type && it.type !== 'Regular' ? `<span class="badge ${it.type === 'SM Special' ? 'badge-orange' : 'badge-purple'}">${escapeHtml(it.type)}</span>` : '<span class="badge badge-info">Regular</span>'}</td>
                  <td>Rs. ${it.price}</td>
                  <td>
                    <div class="flex gap-4">
                      <button class="btn btn-outline btn-sm" onclick="openItemModal(${ci}, ${ii})"><i class="fas fa-edit"></i></button>
                      <button class="btn btn-danger btn-sm" onclick="removeItem(${ci}, ${ii})"><i class="fas fa-trash"></i></button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `).join('');
  }

  function openCategoryModal(ci){
    const isEdit = ci !== undefined && ci !== null && ci >= 0;
    document.getElementById('catModalTitle').innerHTML = `<i class="fas fa-folder"></i> ${isEdit ? 'Rename' : 'Add'} Category`;
    document.getElementById('editCatIndex').value = isEdit ? ci : -1;
    document.getElementById('newCatName').value = isEdit ? APP.menu[ci].category : '';
    openModal('categoryModal');
    setTimeout(() => document.getElementById('newCatName').focus(), 100);
  }

  async function saveCategory(){
    const idx = Number(document.getElementById('editCatIndex').value);
    const name = document.getElementById('newCatName').value.trim();
    if(!name){ toast('Enter category name', 'error'); return; }
    if(idx >= 0){
      if(APP.menu.find((c, i) => i !== idx && c.category.toLowerCase() === name.toLowerCase())){ toast('Category already exists', 'error'); return; }
      APP.menu[idx].category = name;
    } else {
      if(APP.menu.find(c => c.category.toLowerCase() === name.toLowerCase())){ toast('Category already exists', 'error'); return; }
      APP.menu.push({ category: name, items: [] });
    }
    await saveFile('menu');
    closeModal('categoryModal');
    renderMenuManagement();
    renderCategoryTabs();
    renderItemGrid();
    toast(idx >= 0 ? 'Category renamed' : 'Category added', 'success');
  }

  async function removeCategory(ci){
    const cat = APP.menu[ci];
    if(!cat) return;
    if(!confirm(`Remove "${cat.category}" with all ${(cat.items || []).length} items?`)) return;
    APP.menu.splice(ci, 1);
    await saveFile('menu');
    renderMenuManagement();
    renderCategoryTabs();
    renderItemGrid();
    toast('Category removed', 'success');
  }

  function openItemModal(ci, ii){
    const isEdit = ii !== undefined && ii !== null && ii >= 0;
    document.getElementById('itemModalTitle').innerHTML = `<i class="fas fa-utensils"></i> ${isEdit ? 'Edit' : 'Add'} Item`;
    document.getElementById('editItemCatIndex').value = ci;
    document.getElementById('editItemIndex').value = isEdit ? ii : -1;
    if(isEdit){
      const item = APP.menu[ci].items[ii];
      document.getElementById('newItemName').value = item.name || '';
      document.getElementById('newItemPrice').value = item.price || '';
      document.getElementById('newItemSize').value = item.size || '';
      document.getElementById('newItemType').value = item.type || 'Regular';
    } else {
      document.getElementById('newItemName').value = '';
      document.getElementById('newItemPrice').value = '';
      document.getElementById('newItemSize').value = '';
      document.getElementById('newItemType').value = 'Regular';
    }
    openModal('itemModal');
    setTimeout(() => document.getElementById('newItemName').focus(), 100);
  }

  async function saveItem(){
    const ci = Number(document.getElementById('editItemCatIndex').value);
    const ii = Number(document.getElementById('editItemIndex').value);
    const name = document.getElementById('newItemName').value.trim();
    const price = Number(document.getElementById('newItemPrice').value);
    const size = document.getElementById('newItemSize').value.trim();
    const type = document.getElementById('newItemType').value;
    if(!name){ toast('Enter item name', 'error'); return; }
    if(price <= 0){ toast('Enter valid price', 'error'); return; }
    if(!APP.menu[ci]){ toast('Category not found', 'error'); return; }
    if(!APP.menu[ci].items) APP.menu[ci].items = [];
    const itemData = { name, price, size, type };
    if(ii >= 0) APP.menu[ci].items[ii] = itemData;
    else APP.menu[ci].items.push(itemData);
    await saveFile('menu');
    closeModal('itemModal');
    renderMenuManagement();
    renderItemGrid();
    toast(ii >= 0 ? 'Item updated' : 'Item added', 'success');
  }

  async function removeItem(ci, ii){
    const item = APP.menu[ci]?.items?.[ii];
    if(!item) return;
    if(!confirm(`Remove "${item.name}"?`)) return;
    APP.menu[ci].items.splice(ii, 1);
    await saveFile('menu');
    renderMenuManagement();
    renderItemGrid();
    toast('Item removed', 'success');
  }

  async function resetToOfficialMenu(silent){
    const def = (typeof window !== 'undefined' && window.SM_DEFAULT_MENU_DATA) ? window.SM_DEFAULT_MENU_DATA : null;
    if(!def || !Array.isArray(def.menu)){
      toast('Default menu data not found', 'error');
      return;
    }
    if(!silent && !confirm('Are you sure you want to load the latest official menu & deals? This will refresh your menu categories, items, and deals to the updated SM Food list.')){
      return;
    }
    APP.menu = JSON.parse(JSON.stringify(def.menu));
    APP.deals = JSON.parse(JSON.stringify(def.deals || []));
    localStorage.setItem('sm_menu_data', JSON.stringify({ menu: APP.menu, deals: APP.deals }));
    localStorage.setItem('sm_menu_revision', 'sm_menu_v2026_11_update');

    try {
      if(typeof gsSave === 'function'){
        await gsSave('menu');
      }
    } catch(e){
      console.warn('Could not auto-save to Google Sheet:', e);
    }

    if(typeof renderCategoryTabs === 'function') renderCategoryTabs();
    if(typeof renderItemGrid === 'function') renderItemGrid();
    if(typeof renderDealsQuick === 'function') renderDealsQuick();
    if(typeof renderMenuManagement === 'function') renderMenuManagement();
    if(typeof renderDealsManagement === 'function') renderDealsManagement();

    toast('Latest SM Food menu & deals loaded successfully!', 'success');
  }

  // ============================================================
  // 20. DEALS
  // ============================================================
  function renderDealsManagement(){
    const el = document.getElementById('dealsManagement');
    if(!el) return;
    if(!APP.deals.length){
      el.innerHTML = `<div class="empty-state"><i class="fas fa-tags"></i><h4>No deals</h4><p>Click "Add Deal" to begin</p></div>`;
      return;
    }
    el.innerHTML = `<div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Title</th><th>Price</th><th>Description</th><th>Actions</th></tr></thead>
          <tbody>
            ${APP.deals.map((d, i) => `
              <tr>
                <td><b>${escapeHtml(d.title)}</b></td>
                <td>Rs. ${d.price}</td>
                <td>${escapeHtml(d.description || '')}</td>
                <td>
                  <div class="flex gap-4">
                    <button class="btn btn-outline btn-sm" onclick="openDealModal(${i})"><i class="fas fa-edit"></i></button>
                    <button class="btn btn-danger btn-sm" onclick="removeDeal(${i})"><i class="fas fa-trash"></i></button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  function openDealModal(i){
    const isEdit = i !== undefined && i !== null && i >= 0;
    document.getElementById('dealModalTitle').innerHTML = `<i class="fas fa-tags"></i> ${isEdit ? 'Edit' : 'Add'} Deal`;
    document.getElementById('editDealIndex').value = isEdit ? i : -1;
    if(isEdit){
      const d = APP.deals[i];
      document.getElementById('newDealTitle').value = d.title || '';
      document.getElementById('newDealPrice').value = d.price || '';
      document.getElementById('newDealDesc').value = d.description || '';
    } else {
      document.getElementById('newDealTitle').value = '';
      document.getElementById('newDealPrice').value = '';
      document.getElementById('newDealDesc').value = '';
    }
    openModal('dealModal');
    setTimeout(() => document.getElementById('newDealTitle').focus(), 100);
  }

  async function saveDeal(){
    const idx = Number(document.getElementById('editDealIndex').value);
    const title = document.getElementById('newDealTitle').value.trim();
    const price = Number(document.getElementById('newDealPrice').value);
    const description = document.getElementById('newDealDesc').value.trim();
    if(!title || price <= 0){ toast('Enter valid title & price', 'error'); return; }
    if(idx >= 0) APP.deals[idx] = { title, price, description };
    else APP.deals.push({ title, price, description });
    await saveFile('menu');
    closeModal('dealModal');
    renderDealsManagement();
    renderDealsQuick();
    toast(idx >= 0 ? 'Deal updated' : 'Deal added', 'success');
  }

  async function removeDeal(i){
    if(!confirm('Remove this deal?')) return;
    APP.deals.splice(i, 1);
    await saveFile('menu');
    renderDealsManagement();
    renderDealsQuick();
    toast('Deal removed', 'success');
  }

  // ============================================================
  // 21. INVENTORY
  // ============================================================
  function openStockModal(){
    ['newStockName','newStockQty','newStockMin'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('newStockUnit').value = 'pcs';
    openModal('stockModal');
    setTimeout(() => document.getElementById('newStockName').focus(), 100);
  }

  async function saveStockItem(){
    const name = document.getElementById('newStockName').value.trim();
    const qty = Number(document.getElementById('newStockQty').value) || 0;
    const unit = document.getElementById('newStockUnit').value;
    const min = Number(document.getElementById('newStockMin').value) || 0;
    if(!name){ toast('Enter stock name', 'error'); return; }
    const existing = APP.inventory.find(s => s.name.toLowerCase() === name.toLowerCase());
    if(existing){ existing.stock = (existing.stock || 0) + qty; existing.lastAdded = new Date().toISOString(); }
    else APP.inventory.push({ id: uid('INV'), name, unit, stock: qty, min, lastAdded: new Date().toISOString() });
    await saveFile('inventory', APP.inventory);
    closeModal('stockModal');
    renderInventoryList();
    toast('Stock added', 'success');
  }

  function renderInventoryList(){
    const el = document.getElementById('inventoryList');
    if(!el) return;
    if(!APP.inventory.length){
      el.innerHTML = `<div class="empty-state"><i class="fas fa-boxes"></i><h4>No stock items</h4><p>Click "Add Stock Item" to begin</p></div>`;
      return;
    }
    el.innerHTML = `<div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Stock</th><th>Unit</th><th>Alert Level</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${APP.inventory.map((s, i) => {
              const low = Number(s.stock) <= Number(s.min || 0);
              return `<tr>
                <td><b>${escapeHtml(s.name)}</b></td>
                <td><input type="number" step="0.001" value="${s.stock}" style="max-width:110px;" onchange="updateStock(${i}, this.value)"></td>
                <td>${escapeHtml(s.unit || '')}</td>
                <td><input type="number" step="0.001" value="${s.min || 0}" style="max-width:90px;" onchange="updateStockMin(${i}, this.value)"></td>
                <td>${low ? '<span class="badge badge-danger">LOW</span>' : '<span class="badge badge-success">OK</span>'}</td>
                <td><button class="btn btn-danger btn-sm" onclick="removeStock(${i})"><i class="fas fa-trash"></i></button></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  async function updateStock(i, v){ APP.inventory[i].stock = Number(v) || 0; await saveFile('inventory', APP.inventory); }
  async function updateStockMin(i, v){ APP.inventory[i].min = Number(v) || 0; await saveFile('inventory', APP.inventory); renderInventoryList(); }
  async function removeStock(i){ if(!confirm('Remove this stock item?')) return; APP.inventory.splice(i, 1); await saveFile('inventory', APP.inventory); renderInventoryList(); toast('Stock removed', 'success'); }

  // ============================================================
  // 22. EXPENSES (Shift-Based — stays intact after midnight 12 AM)
  // ============================================================
  function getActiveShiftForExpenses_(){
    if(APP.currentShift && APP.currentShift.id) return APP.currentShift;
    if(typeof getOrCreateCurrentShift === 'function'){
      try{ return getOrCreateCurrentShift(); }catch(e){}
    }
    return null;
  }

  function getExpensesForShift_(shiftId){
    const out = [];
    const shift = (APP.shifts || []).find(s => String(s.id) === String(shiftId));
    const shiftStartDay = shift && shift.startTime ? localDateOf(shift.startTime) : '';
    const shiftEndDay = shift && shift.endTime ? localDateOf(shift.endTime) : '';
    Object.keys(APP.expenses || {}).sort().forEach(day => {
      const arr = APP.expenses[day] || [];
      arr.forEach((e, idx) => {
        if(!e) return;
        const eShiftId = e.shiftId ? String(e.shiftId) : '';
        if(shiftId === '__ALL__'){
          out.push({ day, idx, exp: e });
        } else if(eShiftId){
          if(eShiftId === String(shiftId)) out.push({ day, idx, exp: e });
        } else if(shiftStartDay && day >= shiftStartDay && (!shiftEndDay || day <= shiftEndDay)){
          // Legacy expenses created before shiftId tracking: attach to matching shift date range
          out.push({ day, idx, exp: e });
        }
      });
    });
    return out;
  }

  function populateExpenseShiftFilter_(activeShift){
    const sel = document.getElementById('expShiftFilter');
    if(!sel) return activeShift ? String(activeShift.id) : '__ALL__';
    const prev = sel.value;
    const isAdmin = currentRole() === 'admin';
    const shifts = (APP.shifts || []).slice().sort((a, b) => new Date(b.startTime || 0) - new Date(a.startTime || 0));
    const opts = [];
    if(activeShift){
      opts.push(`<option value="${escapeHtml(activeShift.id)}">Current Shift #${escapeHtml(activeShift.number || '')} (Active)</option>`);
    }
    shifts.forEach(s => {
      if(activeShift && String(s.id) === String(activeShift.id)) return;
      const lblDate = s.startTime ? localDateOf(s.startTime) : '';
      opts.push(`<option value="${escapeHtml(s.id)}">Shift #${escapeHtml(s.number || '')}${lblDate ? ' · ' + escapeHtml(lblDate) : ''}</option>`);
    });
    if(isAdmin){
      opts.push(`<option value="__ALL__">All Shifts (All Expenses)</option>`);
    }
    if(opts.length === 0){
      opts.push(`<option value="__ALL__">All Expenses</option>`);
    }
    sel.innerHTML = opts.join('');
    if(prev && Array.from(sel.options).some(o => o.value === prev)){
      sel.value = prev;
    } else if(activeShift){
      sel.value = String(activeShift.id);
    }
    return sel.value || '__ALL__';
  }

  async function addExpense(){
    const descEl = document.getElementById('expDesc');
    const amtEl = document.getElementById('expAmount');
    const catEl = document.getElementById('expCategory');
    const desc = (descEl ? descEl.value : '').trim();
    const amount = Number(amtEl ? amtEl.value : 0);
    const cat = catEl ? catEl.value : 'Other';
    if(!desc || amount <= 0){ toast('Enter valid description and amount', 'error'); return; }
    const day = today();
    const shift = getActiveShiftForExpenses_();
    if(!APP.expenses[day]) APP.expenses[day] = [];
    APP.expenses[day].push({
      desc,
      amount,
      category: cat,
      time: nowTime(),
      date: day,
      shiftId: shift ? shift.id : '',
      shiftNumber: shift ? (shift.number || '') : '',
      addedBy: currentActor(),
      addedByRole: currentRole()
    });
    await saveFile('expenses', APP.expenses);
    if(descEl) descEl.value = '';
    if(amtEl) amtEl.value = '';
    const sel = document.getElementById('expShiftFilter');
    if(sel && shift) sel.value = String(shift.id);
    renderExpensesList();
    toast(shift ? `Expense added to Shift #${shift.number || ''}` : 'Expense added', 'success');
  }

  function renderExpensesList(){
    const el = document.getElementById('expensesList');
    if(!el) return;
    const activeShift = getActiveShiftForExpenses_();
    const badgeEl = document.getElementById('expShiftBadge');
    if(badgeEl){
      badgeEl.textContent = activeShift ? `Active Shift #${activeShift.number || ''}` : 'No Active Shift';
    }
    const selectedShiftId = populateExpenseShiftFilter_(activeShift);
    const selectedShift = (APP.shifts || []).find(s => String(s.id) === String(selectedShiftId));
    const titleEl = document.getElementById('expListTitle');
    if(titleEl){
      if(selectedShiftId === '__ALL__') titleEl.textContent = 'All Shift Expenses';
      else if(activeShift && String(selectedShiftId) === String(activeShift.id)) titleEl.textContent = `Current Shift #${activeShift.number || ''} Expenses`;
      else if(selectedShift) titleEl.textContent = `Shift #${selectedShift.number || ''} Expenses`;
      else titleEl.textContent = 'Shift Expenses';
    }

    const entries = getExpensesForShift_(selectedShiftId);
    let total = 0;
    const canDelete = currentRole() === 'admin' || (activeShift && String(selectedShiftId) === String(activeShift.id));
    if(entries.length === 0){
      el.innerHTML = `<div class="empty-state" style="padding:20px;"><p>No expenses recorded for this shift yet.</p></div>`;
    } else {
      el.innerHTML = `<div class="table-wrap">
        <table>
          <thead><tr><th>Date / Time</th><th>Description</th><th>Category</th><th>Added By</th><th>Amount</th><th></th></tr></thead>
          <tbody>
            ${entries.map(({ day, idx, exp }) => {
              total += Number(exp.amount) || 0;
              const dtLabel = `${escapeHtml(exp.date || day)} · ${escapeHtml(exp.time || '')}`;
              const byLabel = escapeHtml(exp.addedBy || '—');
              const delBtn = canDelete
                ? `<button class="btn btn-danger btn-sm" onclick="removeExpense('${escapeStr(day)}', ${idx})" title="Delete expense"><i class="fas fa-times"></i></button>`
                : '';
              return `<tr>
                <td class="fs-sm">${dtLabel}</td>
                <td>${escapeHtml(exp.desc || '')}${selectedShiftId === '__ALL__' && exp.shiftNumber ? ` <span class="badge" style="margin-left:4px;">S#${escapeHtml(exp.shiftNumber)}</span>` : ''}</td>
                <td><span class="badge badge-info">${escapeHtml(exp.category || 'Other')}</span></td>
                <td class="fs-sm">${byLabel}</td>
                <td><b>Rs. ${money(exp.amount || 0)}</b></td>
                <td>${delBtn}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
    }
    const totEl = document.getElementById('todayExpTotal');
    if(totEl) totEl.textContent = 'Rs. ' + money(total);
  }

  async function removeExpense(dayOrIdx, maybeIdx){
    let day = today();
    let idx = Number(dayOrIdx);
    if(typeof maybeIdx === 'number'){
      day = String(dayOrIdx);
      idx = maybeIdx;
    }
    if(!APP.expenses[day] || !APP.expenses[day][idx]) return;
    APP.expenses[day].splice(idx, 1);
    if(APP.expenses[day].length === 0) delete APP.expenses[day];
    await saveFile('expenses', APP.expenses);
    renderExpensesList();
    toast('Expense removed', 'success');
  }

  // ============================================================
  // 23. REPORTS
  // ============================================================
  function renderAuditLog(){
    const el = document.getElementById('auditLogTable');
    if(!el) return;
    const events = [];
    (APP.orders || []).forEach(o => (o.auditTrail || []).forEach(a => events.push({...a,orderId:o.id})));
    try{ events.push(...JSON.parse(localStorage.getItem('smfoods_audit_log_v1') || '[]')); }catch(e){}
    events.sort((a,b)=>new Date(b.at)-new Date(a.at));
    const rows = events.slice(0,100);
    window.SM_AUDIT_EVENTS = rows;
    if(!rows.length){ el.innerHTML='<p class="text-muted">Abhi tak koi order activity record nahi hui.</p>'; return; }
    el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Date / Time</th><th>Operator</th><th>Action</th><th>Order</th><th>Details</th></tr></thead><tbody>${rows.map((a,i)=>`<tr class="audit-click-row" onclick="openAuditEvent(${i})" title="Click to view full order details" style="cursor:pointer"><td class="fs-sm">${escapeHtml(new Date(a.at).toLocaleString())}</td><td>${escapeHtml(a.actor||'Operator')}</td><td><span class="badge badge-info">${escapeHtml(a.action||'Activity')}</span></td><td><button class="btn btn-outline btn-sm" onclick="event.stopPropagation();openAuditEvent(${i})">${escapeHtml(a.orderId||'-')} <i class="fas fa-up-right-from-square"></i></button></td><td class="fs-sm">${escapeHtml(String(a.details||'').slice(0,220))} <span class="text-primary">· Click for full details</span></td></tr>`).join('')}</tbody></table></div>`;
  }

  function openAuditEvent(index){
    const a = (window.SM_AUDIT_EVENTS || [])[Number(index)];
    if(!a) return;
    const liveOrder = (APP.orders || []).find(o => String(o.id) === String(a.orderId));
    const o = liveOrder || a.orderSnapshot || null;
    let txt = `AUDIT ACTIVITY DETAILS\n`;
    txt += `Date / Time: ${a.at ? new Date(a.at).toLocaleString() : '-'}\nEmployee / Operator: ${a.actor || 'Operator'}\nAction: ${a.action || 'Activity'}\nOrder ID: ${a.orderId || '-'}\nActivity details: ${a.details || '-'}\n`;
    if(o){
      txt += `\n========== FULL ORDER DETAILS ==========\nCustomer: ${o.customer || '-'}\nPhone: ${o.phone || '-'}\nType: ${o.orderType || '-'}\nDate: ${o.timestamp ? new Date(o.timestamp).toLocaleString() : '-'}\nStatus: ${String(o.status || '-').toUpperCase()}\nPayment method: ${o.paymentMethod || '-'}\n\nITEMS:\n`;
      (o.items || []).forEach(it => { txt += `${Number(it.qty)||0} x ${it.name || 'Item'}${it.size ? ' ('+it.size+')' : ''} @ Rs.${money(it.price||0)} = Rs.${money((Number(it.qty)||0)*(Number(it.price)||0))}\n`; });
      txt += `\nSubtotal: Rs.${money(o.subtotal || 0)}\nTax: Rs.${money(o.tax || 0)}\nDiscount: Rs.${money(o.discount || 0)}\nDelivery charges: Rs.${money(o.deliveryCharge || 0)}\nTOTAL: Rs.${money(o.total || 0)}\nReceived: Rs.${money(o.paid || 0)}\nRemaining: Rs.${money(orderRemaining(o))}\nRefunded: Rs.${money(o.refundAmount || 0)}\n`;
      if(o.cancelReason) txt += `Cancel reason: ${o.cancelReason}\n`;
      if(o.refundReason) txt += `Refund reason: ${o.refundReason}\n`;
      txt += `Created by: ${o.createdBy || '-'}\nLast updated by: ${o.updatedBy || '-'}\n`;
      if(Array.isArray(o.auditTrail) && o.auditTrail.length){
        txt += `\nORDER HISTORY:\n`;
        o.auditTrail.forEach(h => { txt += `${h.at ? new Date(h.at).toLocaleString() : '-'} | ${h.actor || 'Operator'} | ${h.action || 'Activity'}${h.details ? ' | '+h.details : ''}\n`; });
      }
    } else {
      txt += `\nFull order snapshot is unavailable for this older/deleted record. Its activity summary is shown above.\n`;
    }
    const content = document.getElementById('orderDetailContent');
    if(content) content.innerHTML = `<pre style="white-space:pre-wrap;font-family:'Courier New',monospace;font-size:.85rem;max-height:65vh;overflow:auto;">${escapeHtml(txt)}</pre>`;
    const modal = document.getElementById('orderDetailModal');
    if(modal){ modal.dataset.orderId = o ? o.id : (a.orderId || ''); openModal('orderDetailModal'); }
  }

  function refreshReports(){
    renderAuditLog();
    const day = today();
    const validOrders = APP.orders.filter(activeOrder);
    const paid = validOrders.filter(o => o.status === 'paid');
    const todayOrders = validOrders.filter(o => localDateOf(o.timestamp) === day);
    const todayPaid = todayOrders.filter(o => o.status === 'paid');
    const todayGrossOrders = APP.orders.filter(o => o.status !== 'cancelled' && localDateOf(o.timestamp) === day);
    const todaySales = todayGrossOrders.reduce((s, o) => s + (Number(o.total)||0), 0);
    const todayDeliveryCharges = todayOrders.reduce((s, o) => s + (Number(o.deliveryCharge)||0), 0);
    const todayRefunds = APP.orders.filter(o => o.status === 'refunded' && localDateOf(o.refundAt || o.timestamp) === day).reduce((s,o)=>s+(Number(o.refundAmount)||0),0);
    const totalSales = APP.orders.filter(activeOrder).reduce((s, o) => s + (Number(o.total)||0), 0);
    const totalDeliveryCharges = validOrders.reduce((s, o) => s + (Number(o.deliveryCharge)||0), 0);
    const totalReceived = APP.orders.filter(o => o.status !== 'cancelled').reduce((s, o) => s + (Number(o.paid)||0), 0);
    const pendingOrders = validOrders.filter(o => orderRemaining(o) > 0);
    const pendingAmount = pendingOrders.reduce((s, o) => s + orderRemaining(o), 0);
    const totalRefunds = APP.orders.filter(o => o.status === 'refunded').reduce((s,o) => s + (Number(o.refundAmount)||0),0);
    const netCollected = Math.max(0, totalReceived - totalRefunds);
    const netSales = Math.max(0, totalSales - totalRefunds);
    let totalExp = 0;
    Object.values(APP.expenses).forEach(arr => arr.forEach(e => totalExp += (Number(e.amount) || 0)));
    let todayExp = 0;
    const activeShift = getActiveShiftForExpenses_();
    if(activeShift){
      todayExp = getExpensesForShift_(activeShift.id).reduce((s, row) => s + (Number(row.exp.amount) || 0), 0);
    } else if(APP.expenses[day]){
      todayExp = APP.expenses[day].reduce((s, e) => s + (Number(e.amount) || 0), 0);
    }

    const statsGrid = document.getElementById('reportStatsGrid');
    if(statsGrid){
      statsGrid.innerHTML = `
        <div class="stat-card"><div class="label">Today's Sales</div><div class="value">Rs. ${money(todaySales)}</div><div class="sub">${todayPaid.length} orders</div></div>
        <div class="stat-card orange"><div class="label">Delivery Charges (Today)</div><div class="value">Rs. ${money(todayDeliveryCharges)}</div><div class="sub">Active orders only</div></div>
        <div class="stat-card green"><div class="label">Gross Sales</div><div class="value">Rs. ${money(totalSales)}</div><div class="sub">${validOrders.length} active orders</div></div>
        <div class="stat-card blue"><div class="label">Total Received</div><div class="value">Rs. ${money(totalReceived)}</div><div class="sub">After refunds: Rs. ${money(netCollected)}</div></div>
        <div class="stat-card purple"><div class="label">Total Delivery Charges</div><div class="value">Rs. ${money(totalDeliveryCharges)}</div><div class="sub">Active orders only</div></div>
        <div class="stat-card warning"><div class="label">Remaining Balance</div><div class="value">Rs. ${money(pendingAmount)}</div><div class="sub">${pendingOrders.length} orders with due</div></div>
        <div class="stat-card purple"><div class="label">Refunds</div><div class="value">Rs. ${money(totalRefunds)}</div><div class="sub">Net sales: Rs. ${money(netSales)}</div></div>
        <div class="stat-card red"><div class="label">Today's Expense</div><div class="value">Rs. ${money(todayExp)}</div></div>
        <div class="stat-card purple"><div class="label">Net After Expenses (Today)</div><div class="value">Rs. ${money(todaySales - todayRefunds - todayExp)}</div></div>
        <div class="stat-card warning"><div class="label">Pending Orders</div><div class="value">${pendingOrders.length}</div><div class="sub">Rs. ${money(pendingAmount)} due</div></div>
        <div class="stat-card blue"><div class="label">Total Expenses</div><div class="value">Rs. ${money(totalExp)}</div></div>
      `;
    }

    const labels = [], salesData = [];
    for(let i = 6; i >= 0; i--){
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      labels.push(d.toLocaleDateString('en-US', { weekday: 'short' }));
      salesData.push(validOrders.filter(o => localDateOf(o.timestamp) === k).reduce((s, o) => s + (Number(o.total)||0), 0));
    }

    if(APP.charts.sales){ APP.charts.sales.destroy(); APP.charts.sales = null; }
    const salesCtx = document.getElementById('salesChart');
    if(salesCtx && window.Chart){
      APP.charts.sales = new Chart(salesCtx.getContext('2d'), {
        type: 'bar',
        data: { labels, datasets: [{ label: 'Sales (Rs.)', data: salesData, backgroundColor: '#e67e22', borderRadius: 6, maxBarThickness: 50 }] },
        options: { responsive: true, maintainAspectRatio: false, animation: { duration: 600 }, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { maxTicksLimit: 6, callback: v => 'Rs. ' + v } }, x: { grid: { display: false } } } }
      });
    }

    const catData = {};
    validOrders.forEach(o => o.items.forEach(it => {
      const cat = it.category || 'Other';
      catData[cat] = (catData[cat] || 0) + it.qty * it.price;
    }));
    if(Object.keys(catData).length === 0) catData['No data'] = 1;
    if(APP.charts.category){ APP.charts.category.destroy(); APP.charts.category = null; }
    const catCtx = document.getElementById('categoryChart');
    if(catCtx && window.Chart){
      APP.charts.category = new Chart(catCtx.getContext('2d'), {
        type: 'doughnut',
        data: { labels: Object.keys(catData), datasets: [{ data: Object.values(catData), backgroundColor: ['#e67e22','#27ae60','#2980b9','#8e44ad','#e74c3c','#f39c12','#1abc9c'] }] },
        options: { responsive: true, maintainAspectRatio: false, animation: { duration: 600 }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 8 } } }, cutout: '60%' }
      });
    }

    let txt = `SM FOOD'S — DETAILED REPORT\nGenerated: ${new Date().toLocaleString()}\n` + '='.repeat(40) + '\n';
    txt += `Total Orders: ${APP.orders.length}\nActive Orders: ${validOrders.length}\nFully Paid Orders: ${paid.length}\nOrders With Balance: ${pendingOrders.length} (Rs. ${money(pendingAmount)})\n`;
    txt += `Gross Sales: Rs. ${money(totalSales)}\nDelivery Charges Today: Rs. ${money(todayDeliveryCharges)}\nTotal Delivery Charges (Active Orders): Rs. ${money(totalDeliveryCharges)}\n`;
    txt += `Total Received: Rs. ${money(totalReceived)}\nRefunds: Rs. ${money(totalRefunds)}\nNet Sales After Refunds: Rs. ${money(netSales)}\nTotal Expenses: Rs. ${money(totalExp)}\n`;
    txt += `Net Collected After Refunds: Rs. ${money(netCollected)}\nNet After Expenses: Rs. ${money(netSales - totalExp)}\n`;
    const detailed = document.getElementById('detailedReport');
    if(detailed) detailed.textContent = txt;
    populateReportFilters();
  }

  function printReport(){
    const txt = document.getElementById('detailedReport')?.textContent || '';
    const w = window.open('', '_blank');
    if(w){
      w.document.write(`<html><head><title>Report</title></head><body><pre style="font-family:'Courier New',monospace;font-size:13px;">${escapeHtml(txt)}</pre><script>window.print()<\/script></body></html>`);
      w.document.close();
    }
  }

  function businessDayRange_(from, to){
    const days = [];
    let d = new Date(from + 'T12:00:00');
    const end = new Date(to + 'T12:00:00');
    if(isNaN(d.getTime()) || isNaN(end.getTime()) || d > end) return days;
    while(d <= end){
      days.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`);
      d.setDate(d.getDate() + 1);
    }
    return days;
  }

  let lastCustomReport = null;

  function reportCategoryList_(){
    const set = new Set();
    (APP.menu || []).forEach(c => { if(c && c.category) set.add(c.category); });
    (APP.orders || []).forEach(o => (o.items || []).forEach(it => { if(it && it.category) set.add(it.category); }));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function populateReportFilters(){
    const sel = document.getElementById('rpCategory');
    if(sel){
      const current = sel.value;
      const cats = reportCategoryList_();
      sel.innerHTML = '<option value="all">All Categories</option>' + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      if(current && Array.from(sel.options).some(o => o.value === current)) sel.value = current;
    }
    const from = document.getElementById('rpFrom');
    const to = document.getElementById('rpTo');
    if(from && !from.value) from.value = currentBusinessDay();
    if(to && !to.value) to.value = currentBusinessDay();
  }

  function resetReportFilters(){
    ['rpFromTime','rpToTime','rpItem','rpCustomer'].forEach(id => { const el = document.getElementById(id); if(el) el.value = ''; });
    ['rpCategory','rpOrderType','rpStatus','rpPayMethod'].forEach(id => { const el = document.getElementById(id); if(el) el.value = 'all'; });
    const from = document.getElementById('rpFrom');
    const to = document.getElementById('rpTo');
    if(from) from.value = currentBusinessDay();
    if(to) to.value = currentBusinessDay();
    const out = document.getElementById('customReportOutput');
    if(out) out.innerHTML = '';
    lastCustomReport = null;
    toast('Filters reset', 'info');
  }

  function timeOfDay_(ts){
    const d = new Date(ts);
    if(isNaN(d.getTime())) return null;
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  }

  function inTimeWindow_(ts, fromTime, toTime){
    if(!fromTime && !toTime) return true;
    const t = timeOfDay_(ts);
    if(t === null) return false;
    const a = fromTime || '00:00';
    const b = toTime || '23:59';
    if(a <= b) return t >= a && t <= b;
    return t >= a || t <= b;
  }

  function readReportFilters_(){
    const g = id => document.getElementById(id);
    return {
      from: g('rpFrom')?.value || '', to: g('rpTo')?.value || '',
      fromTime: g('rpFromTime')?.value || '', toTime: g('rpToTime')?.value || '',
      category: g('rpCategory')?.value || 'all',
      orderType: g('rpOrderType')?.value || 'all',
      status: g('rpStatus')?.value || 'all',
      payMethod: g('rpPayMethod')?.value || 'all',
      item: (g('rpItem')?.value || '').trim(),
      customer: (g('rpCustomer')?.value || '').trim()
    };
  }

  function filterLabels_(f){
    const rows = [];
    rows.push(['Date Range', `${f.from}  →  ${f.to}`]);
    rows.push(['Time Window', (f.fromTime || f.toTime) ? `${f.fromTime || '00:00'} — ${f.toTime || '23:59'}` : 'Full business day (11 AM → 4 AM)']);
    rows.push(['Category', f.category === 'all' ? 'All Categories' : f.category]);
    rows.push(['Order Type', f.orderType === 'all' ? 'All' : f.orderType]);
    rows.push(['Payment Status', f.status === 'all' ? 'All Orders' : (f.status === 'paid' ? 'Paid Only' : 'Pending Only')]);
    rows.push(['Payment Method', f.payMethod === 'all' ? 'All' : f.payMethod]);
    if(f.item) rows.push(['Item Search', f.item]);
    if(f.customer) rows.push(['Customer', f.customer]);
    return rows;
  }

  function generateCustomReport(){
    const f = readReportFilters_();
    const output = document.getElementById('customReportOutput');
    if(!f.from || !f.to){ toast('Select both From and To dates', 'error'); return; }
    if(f.from > f.to){ toast('"From" date must be before "To" date', 'error'); return; }
    const days = businessDayRange_(f.from, f.to);
    if(days.length === 0){ toast('Invalid date range', 'error'); return; }
    if(days.length > 366){ toast('Range too large — please pick under a year', 'error'); return; }
    const itemQ = f.item.toLowerCase();
    const custQ = f.customer.toLowerCase();
    const itemScoped = (f.category !== 'all') || !!itemQ;
    const matchesItem = it => {
      if(!it) return false;
      if(f.category !== 'all' && (it.category || 'Other') !== f.category) return false;
      if(itemQ && !String(it.name || '').toLowerCase().includes(itemQ)) return false;
      return true;
    };
    const dayIndex = {};
    days.forEach(d => { dayIndex[d] = true; });
    const matched = (APP.orders || []).filter(o => {
      const bd = businessDateOf(o.timestamp);
      if(!dayIndex[bd]) return false;
      if(!inTimeWindow_(o.timestamp, f.fromTime, f.toTime)) return false;
      if(f.status !== 'all' && o.status !== f.status) return false;
      if(f.orderType !== 'all' && o.orderType !== f.orderType) return false;
      if(f.payMethod !== 'all' && (o.paymentMethod || '') !== f.payMethod) return false;
      if(custQ){ const hay = `${o.customer || ''} ${o.phone || ''}`.toLowerCase(); if(!hay.includes(custQ)) return false; }
      if(itemScoped && !(o.items || []).some(matchesItem)) return false;
      return true;
    });
    const lineRevenue = it => (Number(it.qty) || 0) * (Number(it.price) || 0);
    const scopedItems = o => (o.items || []).filter(matchesItem);
    const orderSales = o => { if(['cancelled','refunded'].includes(String(o.status||'').toLowerCase())) return 0; return itemScoped ? scopedItems(o).reduce((s, it) => s + lineRevenue(it), 0) : (Number(o.total) || 0); };
    const orderQty = o => (itemScoped ? scopedItems(o) : (o.items || [])).reduce((s, it) => s + (Number(it.qty) || 0), 0);
    const includeExpenses = !itemScoped && f.orderType === 'all' && f.payMethod === 'all' && !custQ && f.status !== 'pending';
    const grand = { sales: 0, orders: 0, items: 0, cash: 0, card: 0, online: 0, discount: 0, loyaltyDiscount: 0, deliveryCharge: 0, expenses: 0 };
    const orderTypeTotals = {};
    const payMethodTotals = {};
    const itemTotals = {};
    const dayRows = [];

    days.forEach(day => {
      const dayOrders = matched.filter(o => businessDateOf(o.timestamp) === day);
      let sales = 0, items = 0, cash = 0, card = 0, online = 0;
      let discount = 0, loyaltyDiscount = 0, deliveryCharge = 0;
      dayOrders.forEach(o => {
        const amt = orderSales(o);
        const qty = orderQty(o);
        sales += amt; items += qty;
        const txs = Array.isArray(o.paymentTransactions) && o.paymentTransactions.length ? o.paymentTransactions : ((Number(o.paid)||0)>0 ? [{amount:Number(o.paid)||0,method:o.paymentMethod||'Other'}] : []);
        if(!itemScoped){
          (activeOrder(o) ? txs : []).forEach(tx => { const amount = Number(tx.amount)||0; const pm = tx.method||'Other'; if(pm==='Cash') cash+=amount; else if(pm==='Card') card+=amount; else if(pm==='Online') online+=amount; payMethodTotals[pm]=(payMethodTotals[pm]||0)+amount; });
          const due = orderRemaining(o); if(due>0) payMethodTotals['Unpaid']=(payMethodTotals['Unpaid']||0)+due;
        } else {
          const pm = o.paymentMethod || (o.status === 'pending' ? 'Unpaid' : 'Other');
          if(pm === 'Cash') cash += amt; else if(pm === 'Card') card += amt; else if(pm === 'Online') online += amt;
          payMethodTotals[pm] = (payMethodTotals[pm] || 0) + amt;
        }
        discount += (Number(o.discount) || 0);
        loyaltyDiscount += (Number(o.loyaltyDiscount) || 0);
        if(activeOrder(o)) deliveryCharge += (Number(o.deliveryCharge) || 0);
        const type = o.orderType || 'Other';
        orderTypeTotals[type] = (orderTypeTotals[type] || 0) + amt;
        (itemScoped ? scopedItems(o) : (o.items || [])).forEach(it => {
          const name = it.name || 'Unknown'; const size = it.size || ''; const cat = it.category || 'Other';
          const key = `${name}||${size}||${cat}`;
          if(!itemTotals[key]) itemTotals[key] = { name, size, category: cat, qty: 0, revenue: 0 };
          itemTotals[key].qty += (Number(it.qty) || 0);
          itemTotals[key].revenue += lineRevenue(it);
        });
      });
      const expenses = includeExpenses ? (APP.expenses[day] || []).reduce((s, e) => s + (Number(e.amount) || 0), 0) : 0;
      grand.sales += sales; grand.orders += dayOrders.filter(activeOrder).length; grand.items += items;
      grand.cash += cash; grand.card += card; grand.online += online;
      grand.discount += discount; grand.loyaltyDiscount += loyaltyDiscount;
      grand.deliveryCharge += deliveryCharge; grand.expenses += expenses;
      if(dayOrders.length > 0 || expenses > 0){
        dayRows.push({ day, orders: dayOrders.length, items, sales, cash, card, online, discount: discount + loyaltyDiscount, deliveryCharge, expenses, net: sales - expenses });
      }
    });

    const itemList = Object.values(itemTotals).sort((a, b) => b.revenue - a.revenue);
    const topItems = itemList.slice(0, 15);
    const categoryTotals = {};
    itemList.forEach(it => { if(!categoryTotals[it.category]) categoryTotals[it.category] = { qty: 0, revenue: 0 }; categoryTotals[it.category].qty += it.qty; categoryTotals[it.category].revenue += it.revenue; });
    const categoryRows = Object.entries(categoryTotals).map(([cat, v]) => ({ category: cat, qty: v.qty, revenue: v.revenue })).sort((a, b) => b.revenue - a.revenue);
    const orderRows = matched.slice().sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)).map(o => ({
      id: o.id, date: formatDate(o.timestamp), businessDay: businessDateOf(o.timestamp),
      customer: o.customer || 'Walk-in', phone: o.phone || '', type: o.orderType || '-',
      itemCount: orderQty(o),
      itemNames: (itemScoped ? scopedItems(o) : (o.items || [])).map(it => `${it.name}${it.size ? ' (' + it.size + ')' : ''} ×${it.qty}`).join(', '),
      total: orderSales(o), fullTotal: Number(o.total) || 0,
      status: o.status, method: o.paymentMethod || '-'
    }));
    const avgOrder = grand.orders ? (grand.sales / grand.orders) : 0;
    const netProfit = grand.sales - grand.expenses;

    lastCustomReport = { filters: f, filterLabels: filterLabels_(f), itemScoped, includeExpenses, dayRows, grand, orderTypeTotals, payMethodTotals, topItems, itemList, categoryRows, orderRows, avgOrder, netProfit, generatedAt: new Date().toLocaleString() };
    if(!output) return;
    if(matched.length === 0){
      output.innerHTML = `${renderFilterChips_(lastCustomReport.filterLabels)}<div class="empty-state mt-12"><i class="fas fa-filter"></i><h4>No orders match these filters</h4><p class="text-muted fs-sm">Try widening the date range or clearing a filter.</p></div>`;
      return;
    }
    const showItemDetail = itemScoped;
    output.innerHTML = `
      ${renderFilterChips_(lastCustomReport.filterLabels)}
      ${itemScoped ? `<div class="info-banner mt-12"><i class="fas fa-circle-info"></i><div>Item-level mode: sales figures below count <b>only the matching items</b>, not the full value of the orders they appeared in.</div></div>` : ''}
      <div class="stat-grid mt-12 mb-16">
        <div class="stat-card green"><div class="label">Total Sales</div><div class="value">Rs. ${money(grand.sales)}</div><div class="sub">${itemScoped ? 'matching items only' : 'order totals'}</div></div>
        <div class="stat-card"><div class="label">Total Orders</div><div class="value">${grand.orders}</div></div>
        <div class="stat-card blue"><div class="label">Total Items Sold</div><div class="value">${money(grand.items)}</div></div>
        <div class="stat-card purple"><div class="label">Avg Order Value</div><div class="value">Rs. ${money(Math.round(avgOrder))}</div></div>
        <div class="stat-card warning"><div class="label">Total Discount</div><div class="value">Rs. ${money(grand.discount + grand.loyaltyDiscount)}</div></div>
        <div class="stat-card"><div class="label">Delivery Charges</div><div class="value">Rs. ${money(grand.deliveryCharge)}</div></div>
        <div class="stat-card red"><div class="label">Total Expenses</div><div class="value">${includeExpenses ? 'Rs. ' + money(grand.expenses) : '—'}</div></div>
        <div class="stat-card ${netProfit >= 0 ? 'green' : 'red'}"><div class="label">${includeExpenses ? 'Net Profit' : 'Net Sales'}</div><div class="value">Rs. ${money(netProfit)}</div></div>
      </div>
      <h4 class="mb-8"><i class="fas fa-calendar-day"></i> Per-Day Breakdown</h4>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Orders</th><th>Items</th><th>Sales</th><th>Cash</th><th>Card</th><th>Online</th><th>Discount</th><th>Delivery</th>${includeExpenses ? '<th>Expenses</th><th>Net</th>' : ''}</tr></thead>
        <tbody>${dayRows.map(r => `<tr><td>${r.day}</td><td>${r.orders}</td><td>${money(r.items)}</td><td><b>Rs. ${money(r.sales)}</b></td><td>Rs. ${money(r.cash)}</td><td>Rs. ${money(r.card)}</td><td>Rs. ${money(r.online)}</td><td>Rs. ${money(r.discount)}</td><td>Rs. ${money(r.deliveryCharge)}</td>${includeExpenses ? `<td>Rs. ${money(r.expenses)}</td><td class="${r.net >= 0 ? 'text-success' : 'text-danger'}"><b>Rs. ${money(r.net)}</b></td>` : ''}</tr>`).join('')}</tbody>
        <tfoot><tr style="font-weight:800;border-top:2px solid var(--border);"><td>TOTAL</td><td>${grand.orders}</td><td>${money(grand.items)}</td><td>Rs. ${money(grand.sales)}</td><td>Rs. ${money(grand.cash)}</td><td>Rs. ${money(grand.card)}</td><td>Rs. ${money(grand.online)}</td><td>Rs. ${money(grand.discount + grand.loyaltyDiscount)}</td><td>Rs. ${money(grand.deliveryCharge)}</td>${includeExpenses ? `<td>Rs. ${money(grand.expenses)}</td><td>Rs. ${money(netProfit)}</td>` : ''}</tr></tfoot>
      </table></div>
      <div class="grid grid-2 mt-16">
        <div><h4 class="mb-8"><i class="fas fa-layer-group"></i> Category Breakdown</h4>${categoryRows.length ? categoryRows.map(c => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed var(--border);"><span>${escapeHtml(c.category)} <small class="text-muted">× ${money(c.qty)}</small></span><b>Rs. ${money(c.revenue)}</b></div>`).join('') : '<div class="text-muted fs-sm">No items</div>'}</div>
        <div><h4 class="mb-8"><i class="fas fa-trophy"></i> Top Selling Items</h4>${topItems.length ? topItems.map(t => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed var(--border);"><span>${escapeHtml(t.name)}${t.size ? ' <small class="text-muted">(' + escapeHtml(t.size) + ')</small>' : ''} × ${money(t.qty)}</span><b>Rs. ${money(t.revenue)}</b></div>`).join('') : '<div class="text-muted fs-sm">No items</div>'}</div>
      </div>
      <div class="grid grid-2 mt-16">
        <div><h4 class="mb-8"><i class="fas fa-motorcycle"></i> Order Type Breakdown</h4>${Object.entries(orderTypeTotals).length ? Object.entries(orderTypeTotals).sort((a,b) => b[1]-a[1]).map(([type, total]) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed var(--border);"><span>${escapeHtml(type)}</span><b>Rs. ${money(total)}</b></div>`).join('') : '<div class="text-muted fs-sm">No data</div>'}</div>
        <div><h4 class="mb-8"><i class="fas fa-credit-card"></i> Payment Method Breakdown</h4>${Object.entries(payMethodTotals).length ? Object.entries(payMethodTotals).sort((a,b) => b[1]-a[1]).map(([m, total]) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed var(--border);"><span>${escapeHtml(m)}</span><b>Rs. ${money(total)}</b></div>`).join('') : '<div class="text-muted fs-sm">No data</div>'}</div>
      </div>
      ${showItemDetail ? `<h4 class="mt-16 mb-8"><i class="fas fa-list"></i> Detailed Item List</h4><div class="table-wrap"><table class="table-compact"><thead><tr><th>Item Name</th><th>Size</th><th>Category</th><th>Qty Sold</th><th>Revenue</th></tr></thead><tbody>${itemList.map(t => `<tr><td>${escapeHtml(t.name)}</td><td>${escapeHtml(t.size || '—')}</td><td>${escapeHtml(t.category)}</td><td>${money(t.qty)}</td><td><b>Rs. ${money(t.revenue)}</b></td></tr>`).join('')}</tbody><tfoot><tr style="font-weight:800;"><td colspan="3">TOTAL</td><td>${money(grand.items)}</td><td>Rs. ${money(grand.sales)}</td></tr></tfoot></table></div>` : ''}
      <details class="report-orders mt-16"><summary><i class="fas fa-receipt"></i> Order List (${orderRows.length}) — click to expand</summary><div class="table-wrap mt-8"><table class="table-compact"><thead><tr><th>Order#</th><th>Date</th><th>Customer</th><th>Type</th><th>Items</th><th>Total</th><th>Status</th></tr></thead><tbody>${orderRows.map(r => `<tr><td><b>${escapeHtml(r.id)}</b></td><td class="fs-xs">${escapeHtml(r.date)}</td><td>${escapeHtml(r.customer)}${r.phone ? `<br><small class="text-muted">${escapeHtml(r.phone)}</small>` : ''}</td><td>${escapeHtml(r.type)}</td><td class="fs-xs">${escapeHtml(r.itemNames)}</td><td><b>Rs. ${money(r.total)}</b></td><td><span class="badge ${r.status === 'paid' ? 'badge-success' : 'badge-warning'}">${escapeHtml(r.status)}</span></td></tr>`).join('')}</tbody></table></div></details>
      <div class="info-banner mt-16"><i class="fas fa-info-circle"></i>Business day runs 11 AM → 4 AM next day.</div>
      <div class="flex gap-8 mt-12" style="flex-wrap:wrap;"><button class="btn btn-primary" onclick="btnAction(this, printCustomReport, 'Printing...')"><i class="fas fa-print"></i> Print This Report</button></div>
    `;
  }

  function renderFilterChips_(labels){
    return `<div class="report-filter-chips">${labels.map(([k, v]) => `<span class="report-chip"><b>${escapeHtml(k)}:</b> ${escapeHtml(v)}</span>`).join('')}</div>`;
  }

  function printCustomReport(){
    if(!lastCustomReport){ toast('Generate a report first', 'error'); return; }
    const { filterLabels, itemScoped, includeExpenses, dayRows, grand, orderTypeTotals, payMethodTotals, topItems, itemList, categoryRows, orderRows, avgOrder, netProfit, generatedAt } = lastCustomReport;
    const w = window.open('', '_blank');
    if(!w){ toast('Pop-up blocked', 'error'); return; }
    const filtersHtml = filterLabels.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('');
    const dayHtml = dayRows.map(r => `<tr><td>${r.day}</td><td>${r.orders}</td><td>${money(r.items)}</td><td>Rs. ${money(r.sales)}</td><td>Rs. ${money(r.cash)}</td><td>Rs. ${money(r.card)}</td><td>Rs. ${money(r.online)}</td><td>Rs. ${money(r.discount)}</td><td>Rs. ${money(r.deliveryCharge)}</td>${includeExpenses ? `<td>Rs. ${money(r.expenses)}</td><td><b>Rs. ${money(r.net)}</b></td>` : ''}</tr>`).join('');
    const catHtml = categoryRows.map(c => `<tr><td>${escapeHtml(c.category)}</td><td>${money(c.qty)}</td><td>Rs. ${money(c.revenue)}</td></tr>`).join('');
    const topHtml = topItems.map(t => `<tr><td>${escapeHtml(t.name)}</td><td>${escapeHtml(t.size || '-')}</td><td>${money(t.qty)}</td><td>Rs. ${money(t.revenue)}</td></tr>`).join('');
    const typeHtml = Object.entries(orderTypeTotals).map(([t, v]) => `<tr><td>${escapeHtml(t)}</td><td>Rs. ${money(v)}</td></tr>`).join('');
    const payHtml = Object.entries(payMethodTotals).map(([t, v]) => `<tr><td>${escapeHtml(t)}</td><td>Rs. ${money(v)}</td></tr>`).join('');
    const itemDetailHtml = itemList.map(t => `<tr><td>${escapeHtml(t.name)}</td><td>${escapeHtml(t.size || '-')}</td><td>${escapeHtml(t.category)}</td><td>${money(t.qty)}</td><td>Rs. ${money(t.revenue)}</td></tr>`).join('');
    const orderHtml = orderRows.map(r => `<tr><td>${escapeHtml(r.id)}</td><td>${escapeHtml(r.date)}</td><td>${escapeHtml(r.customer)}</td><td>${escapeHtml(r.type)}</td><td>${escapeHtml(r.itemNames)}</td><td>Rs. ${money(r.total)}</td><td>${escapeHtml(r.status)}</td></tr>`).join('');
    w.document.write(`<html><head><meta charset="utf-8"><title>SM Food's — Custom Report</title>
      <style>body{font-family:Arial,sans-serif;padding:22px;color:#222}h1{font-size:20px;margin:0 0 2px}h2{font-size:14px;margin:20px 0 6px;border-bottom:1px solid #ddd;padding-bottom:3px}table{width:100%;border-collapse:collapse;margin-top:6px;font-size:11.5px}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f2f2f2}tfoot td{font-weight:bold;background:#fafafa}.muted{color:#666;font-size:11px}.filters{width:auto;min-width:60%;margin-bottom:6px}.filters th{width:150px;background:#f7f7f7}.cards{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.card{border:1px solid #ccc;border-radius:5px;padding:7px 11px;min-width:125px}.card .l{font-size:10px;color:#666;text-transform:uppercase;letter-spacing:.4px}.card .v{font-size:15px;font-weight:bold}@media print{body{padding:8px}}</style></head><body>
      <h1>SM Food's — Custom Report</h1><div class="muted">Generated: ${escapeHtml(generatedAt)}</div>
      <h2>Applied Filters</h2><table class="filters">${filtersHtml}</table>
      <h2>Summary</h2><div class="cards">
        <div class="card"><div class="l">Total Sales</div><div class="v">Rs. ${money(grand.sales)}</div></div>
        <div class="card"><div class="l">Total Orders</div><div class="v">${grand.orders}</div></div>
        <div class="card"><div class="l">Items Sold</div><div class="v">${money(grand.items)}</div></div>
        <div class="card"><div class="l">Avg Order</div><div class="v">Rs. ${money(Math.round(avgOrder))}</div></div>
        <div class="card"><div class="l">Discount</div><div class="v">Rs. ${money(grand.discount + grand.loyaltyDiscount)}</div></div>
        <div class="card"><div class="l">Delivery Charges</div><div class="v">Rs. ${money(grand.deliveryCharge)}</div></div>
        <div class="card"><div class="l">Expenses</div><div class="v">${includeExpenses ? 'Rs. ' + money(grand.expenses) : '—'}</div></div>
        <div class="card"><div class="l">${includeExpenses ? 'Net Profit' : 'Net Sales'}</div><div class="v">Rs. ${money(netProfit)}</div></div>
      </div>
      <h2>Per-Day Breakdown</h2><table><thead><tr><th>Date</th><th>Orders</th><th>Items</th><th>Sales</th><th>Cash</th><th>Card</th><th>Online</th><th>Discount</th><th>Delivery</th>${includeExpenses ? '<th>Expenses</th><th>Net</th>' : ''}</tr></thead><tbody>${dayHtml || '<tr><td colspan="11">No data</td></tr>'}</tbody><tfoot><tr><td>TOTAL</td><td>${grand.orders}</td><td>${money(grand.items)}</td><td>Rs. ${money(grand.sales)}</td><td>Rs. ${money(grand.cash)}</td><td>Rs. ${money(grand.card)}</td><td>Rs. ${money(grand.online)}</td><td>Rs. ${money(grand.discount + grand.loyaltyDiscount)}</td><td>Rs. ${money(grand.deliveryCharge)}</td>${includeExpenses ? `<td>Rs. ${money(grand.expenses)}</td><td>Rs. ${money(netProfit)}</td>` : ''}</tr></tfoot></table>
      <h2>Category Breakdown</h2><table><thead><tr><th>Category</th><th>Qty</th><th>Revenue</th></tr></thead><tbody>${catHtml || '<tr><td colspan="3">No data</td></tr>'}</tbody></table>
      <h2>Top Selling Items</h2><table><thead><tr><th>Item</th><th>Size</th><th>Qty</th><th>Revenue</th></tr></thead><tbody>${topHtml || '<tr><td colspan="4">No data</td></tr>'}</tbody></table>
      <h2>Order Type Breakdown</h2><table><thead><tr><th>Type</th><th>Total</th></tr></thead><tbody>${typeHtml || '<tr><td colspan="2">No data</td></tr>'}</tbody></table>
      <h2>Payment Method Breakdown</h2><table><thead><tr><th>Method</th><th>Total</th></tr></thead><tbody>${payHtml || '<tr><td colspan="2">No data</td></tr>'}</tbody></table>
      ${itemScoped ? `<h2>Detailed Item List</h2><table><thead><tr><th>Item Name</th><th>Size</th><th>Category</th><th>Qty Sold</th><th>Revenue</th></tr></thead><tbody>${itemDetailHtml || '<tr><td colspan="5">No data</td></tr>'}</tbody></table>` : ''}
      <h2>Order List (${orderRows.length})</h2><table><thead><tr><th>Order#</th><th>Date</th><th>Customer</th><th>Type</th><th>Items</th><th>Total</th><th>Status</th></tr></thead><tbody>${orderHtml || '<tr><td colspan="7">No orders</td></tr>'}</tbody></table>
      <div class="muted" style="margin-top:14px;">Business day runs 11 AM to 4 AM next day.</div>
      <script>window.onload=function(){setTimeout(function(){window.print();},200);};<\/script></body></html>`);
    w.document.close();
  }

  // ============================================================
  // 24. SETTINGS PAGE
  // ============================================================
  function renderSettingsPage(){
    document.getElementById('setName').value = APP.settings.name;
    document.getElementById('setPhone').value = APP.settings.phone;
    document.getElementById('setAddress').value = APP.settings.address;
    document.getElementById('setTax').value = APP.settings.tax || 0;
    const unpaidTakeaway = document.getElementById('allowUnpaidTakeaway');
    if(unpaidTakeaway) unpaidTakeaway.checked = APP.settings.allowUnpaidTakeaway !== false;
    renderCategoryVisibilitySettings();
    const mode = APP.settings.storageMode || 'sheets';
    const radio = document.querySelector(`input[name="storageMode"][value="${mode}"]`);
    if(radio) radio.checked = true;
    const urlInput = document.getElementById('gsUrlInput');
    if(urlInput) urlInput.value = APP.settings.googleSheetURL || '';
    renderGsConnectionStatus();
    updateFolderStatusUI();
    renderFileStatusMini();

    ['waNotifyOnDelete','waNotifyOnCancel','waNotifyOnRefund','waNotifyOnEdit',
     'waNotifyOnApproval','waNotifyOnSalary','waNotifyOnAdvance','waNotifyOnBirthday']
      .forEach(k => { const el = document.getElementById(k); if(el) el.checked = APP.settings[k] === true; });
    const wn = document.getElementById('waNumber'); if(wn) wn.value = APP.settings.waNumber || '';
    const wk = document.getElementById('waApiKey'); if(wk) wk.value = APP.settings.waApiKey || '';
  }

  function renderGsConnectionStatus(statusOverride){
    const status = statusOverride || APP.gsStatus || (APP.settings.googleSheetURL ? 'checking' : 'idle');
    const badge = document.getElementById('gsConnectionBadge');
    const statusText = document.getElementById('gsConnectionStatus');
    const headerBadge = document.getElementById('sheetsHeaderBadge');
    const headerDot = headerBadge ? headerBadge.querySelector('.sheets-badge-dot') : null;
    const headerText = headerBadge ? headerBadge.querySelector('.sheets-badge-text') : null;

    if(status === 'connected'){
      if(badge){
        badge.className = 'badge badge-success';
        badge.innerHTML = '<i class="fas fa-check-circle"></i> Connected to Google Sheets';
      }
      if(statusText) statusText.innerHTML = '<span style="color:#10b981;"><i class="fas fa-check-circle"></i> Google Sheets active: all data is saving directly to your cloud sheet.</span>';
      if(headerBadge){
        headerBadge.className = 'sheets-header-badge connected';
        headerBadge.title = 'Google Sheets Connected (Sync Active)';
      }
      if(headerDot) headerDot.style.background = '#10b981';
      if(headerText) headerText.textContent = 'Sheets: Connected ✓';
    } else if(status === 'checking'){
      if(badge){
        badge.className = 'badge badge-warning';
        badge.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Checking connection...';
      }
      if(statusText) statusText.innerHTML = '<span style="color:#eab308;"><i class="fas fa-circle-notch fa-spin"></i> Testing Google Apps Script connection...</span>';
    } else if(status === 'failed'){
      if(badge){
        badge.className = 'badge badge-danger';
        badge.innerHTML = '<i class="fas fa-times-circle"></i> Connection Failed';
      }
      if(statusText) statusText.innerHTML = '<span style="color:#ef4444;"><i class="fas fa-times-circle"></i> Could not reach Google Apps Script. Check your Web App URL and deployment permissions (Who has access: Anyone).</span>';
      if(headerBadge){
        headerBadge.className = 'sheets-header-badge';
        headerBadge.title = 'Google Sheets Connection Failed';
      }
      if(headerDot) headerDot.style.background = '#ef4444';
      if(headerText) headerText.textContent = 'Sheets: Failed';
    } else {
      if(badge){
        badge.className = 'badge badge-info';
        badge.innerHTML = '<i class="fas fa-info-circle"></i> Not Connected Yet';
      }
      if(statusText) statusText.innerHTML = '<span class="text-muted">Paste your Google Apps Script Web App link above and click Save & Test Connection.</span>';
      if(headerBadge){
        headerBadge.className = 'sheets-header-badge';
        headerBadge.title = 'Google Sheets: Enter URL in Settings';
      }
      if(headerDot) headerDot.style.background = '#94a3b8';
      if(headerText) headerText.textContent = 'Sheets: Offline';
    }
  }

  async function saveGsUrlAndTest(){
    const input = document.getElementById('gsUrlInput');
    const url = input ? input.value.trim() : '';
    if(!url){
      toast('Please enter your Google Apps Script Web App URL first', 'warning');
      return;
    }
    APP.settings.googleSheetURL = url;
    localStorage.setItem('sm_gs_url', url);
    await saveSettings();

    renderGsConnectionStatus('checking');
    try{
      const ok = await gsTestConnection();
      if(ok){
        APP.gsStatus = 'connected';
        try{ await window.SM_SECURE.setupSheets(); }catch(e){}
        renderGsConnectionStatus('connected');
        updateFolderStatusUI();
        toast('Connected to Google Sheets successfully! Data will save to your sheet.', 'success');
      } else {
        APP.gsStatus = 'failed';
        renderGsConnectionStatus('failed');
        updateFolderStatusUI();
        toast('Could not connect. Ensure deployment has "Who has access: Anyone".', 'error');
      }
    }catch(e){
      APP.gsStatus = 'failed';
      renderGsConnectionStatus('failed');
      toast('Connection error: ' + (e.message || e), 'error');
    }
  }

  async function gsUploadAllData(){
    const url = gsUrl();
    if(!url){
      toast('Please paste and save your Google Apps Script Web App URL first.', 'warning');
      return;
    }
    showLoading();
    try{
      const ok = await gsTestConnection();
      if(!ok){
        toast('Cannot reach Google Sheets. Please check your Web App URL.', 'error');
        return;
      }

      const allData = buildAllSyncPayload_();

      const res = await window.SM_SECURE.saveAll(allData);
      if(res && res.ok){
        setSyncDirty_(false);
        __smLastSyncedDomains = computeDomainSigs_();
        __smLastSyncedSig = computeSyncSig_();
        APP.gsStatus = 'connected';
        renderGsConnectionStatus('connected');
        toast('All POS data successfully saved into your Google Sheets! ✓', 'success');
      } else {
        toast('Upload failed: ' + ((res && res.message) || 'Unknown response'), 'error');
      }
    }catch(e){
      toast('Upload error: ' + (e.message || e), 'error');
    }finally{
      hideLoading();
    }
  }

  async function gsDownloadAllData(){
    const url = gsUrl();
    if(!url){
      toast('Please paste and save your Google Apps Script Web App URL first.', 'warning');
      return;
    }
    showLoading();
    try{
      await gsLoadAll();
      navigateTo(APP.currentPage);
      APP.gsStatus = 'connected';
      renderGsConnectionStatus('connected');
      toast('All data successfully downloaded from Google Sheets! ✓', 'success');
    }catch(e){
      toast('Download failed: ' + (e.message || e), 'error');
    }finally{
      hideLoading();
    }
  }

  function openAppsScriptCodeModal(){
    const textarea = document.getElementById('appsScriptCodeTextarea');
    if(textarea && (!textarea.value || textarea.value.length < 50)){
      fetch('/Code.gs').then(r => r.text()).then(code => {
        textarea.value = code;
      }).catch(() => {
        textarea.value = '// Open Code.gs in your POS software directory to view the code.';
      });
    }
    openModal('appsScriptCodeModal');
  }

  function copyAppsScriptCode(){
    const textarea = document.getElementById('appsScriptCodeTextarea');
    const doCopy = text => {
      navigator.clipboard.writeText(text).then(() => {
        toast('Google Apps Script (Code.gs) copied to clipboard! ✓', 'success');
      }).catch(() => {
        if(textarea){
          textarea.select();
          document.execCommand('copy');
          toast('Code copied to clipboard! ✓', 'success');
        }
      });
    };

    if(textarea && textarea.value && textarea.value.length > 50){
      doCopy(textarea.value);
    } else {
      fetch('/Code.gs').then(r => r.text()).then(code => {
        if(textarea) textarea.value = code;
        doCopy(code);
      }).catch(() => {
        toast('Please copy Code.gs directly from your software project folder.', 'warning');
      });
    }
  }

  async function saveStorageModeFromUI(){
    const checked = document.querySelector('input[name="storageMode"]:checked');
    const urlInput = document.getElementById('gsUrlInput');
    APP.settings.storageMode = checked ? checked.value : 'sheets';
    if(urlInput) APP.settings.googleSheetURL = urlInput.value.trim();
    await saveSettings();
    toast(`Storage mode set to: ${APP.settings.storageMode}`, 'success');
    updateFolderStatusUI();
    renderGsConnectionStatus();
  }

  async function gsTestConnectionFromSettings(){
    return saveGsUrlAndTest();
  }

  async function gsSetupFromSettings(){
    const urlInput = document.getElementById('gsUrlInput');
    if(urlInput) APP.settings.googleSheetURL = urlInput.value.trim();
    if(!gsUrl()){ toast('Enter the Apps Script URL first', 'error'); return; }
    showLoading();
    try{
      await gsSetup();
      toast('Sheets created & formatted successfully', 'success');
      await gsTestConnectionFromSettings();
    }catch(e){ toast('Setup failed: ' + e.message, 'error'); }
    finally{ hideLoading(); }
  }

  async function gsSyncNowFromSettings(){
    return gsUploadAllData();
  }

  function applyTaxLive(v){
    APP.settings.tax = Number(v) || 0;
    saveSettings();
    updateCartTotals();
    renderReceiptPreview();
    const modal = document.getElementById('checkoutModal');
    if(modal && modal.classList.contains('active')) refreshCheckoutSummary();
  }

  function renderCategoryVisibilitySettings(){
    const el = document.getElementById('categoryVisibilityOptions');
    if(!el) return;
    const hidden = Array.isArray(APP.settings.hiddenCategories) ? APP.settings.hiddenCategories : [];
    const cats = [...new Set((APP.menu || []).map(c => c.category).filter(Boolean))];
    el.innerHTML = cats.length ? cats.map((cat,i) => `<label class="loyalty-checkbox-row" style="margin:8px 0;"><input type="checkbox" data-menu-category="${escapeStr(cat)}" ${hidden.includes(cat) ? '' : 'checked'}><span>${escapeHtml(cat)}</span></label>`).join('') : '<p class="text-muted">Menu categories load hone ke baad yahan show hongi.</p>';
  }

  async function saveSettingsFromUI(){
    APP.settings.name = document.getElementById('setName').value.trim();
    APP.settings.phone = document.getElementById('setPhone').value.trim();
    APP.settings.address = document.getElementById('setAddress').value.trim();
    APP.settings.tax = Number(document.getElementById('setTax').value) || 0;
    const unpaidTakeaway = document.getElementById('allowUnpaidTakeaway');
    if(unpaidTakeaway) APP.settings.allowUnpaidTakeaway = unpaidTakeaway.checked;
    const categoryInputs = [...document.querySelectorAll('[data-menu-category]')];
    if(categoryInputs.length) APP.settings.hiddenCategories = categoryInputs.filter(x => !x.checked).map(x => x.dataset.menuCategory);
    await saveSettings();
    renderCategoryTabs();
    renderItemGrid();
    updateCartTotals();
    renderReceiptPreview();
    toast('Settings saved', 'success');
  }

  async function changeAdminPassword(){
    toast('Password management has moved to Password Management in the sidebar.', 'warning');
  }

  async function renderFileStatusMini(){
    const el = document.getElementById('fileStatusMini');
    if(!el) return;
    if(!APP.folderReady){ el.innerHTML = '<div class="text-muted fs-sm">Folder connected nahi</div>'; return; }
    const files = ['Menu.txt','Orders.txt','Expenses.txt','Inventory.txt','Customers.txt','Employees.txt','Tables.txt','Shifts.txt','DeletedOrders.txt','EditHistory.txt','AuditLog.txt','Approvals.txt'];
    let html = '<div class="flex gap-8" style="flex-wrap:wrap;">';
    for(const f of files){
      const exists = await fileExists(f);
      html += `<span class="badge ${exists ? 'badge-success' : 'badge-danger'}">${exists ? '✓' : '✗'} ${f}</span>`;
    }
    html += '</div>';
    el.innerHTML = html;
  }

  async function runAutoSetup(){
    if(!APP.folderReady){ toast('Pehle folder select karo', 'error'); return; }
    if(!confirm('Yeh saari missing files create karega. Continue?')) return;
    const files = {
      'Menu.txt': JSON.stringify({ menu: APP.menu.length ? APP.menu : [], deals: APP.deals.length ? APP.deals : [] }, null, 2),
      'Orders.txt': '',
      'Deals.txt': JSON.stringify(APP.deals, null, 2),
      'Expenses.txt': JSON.stringify({}, null, 2),
      'Inventory.txt': JSON.stringify([], null, 2),
      'Settings.txt': JSON.stringify(sanitizeSettings_(APP.settings), null, 2),
      'Customers.txt': JSON.stringify([], null, 2),
      'PointsHistory.txt': JSON.stringify([], null, 2),
      'LoyaltySettings.txt': JSON.stringify(APP.loyaltySettings, null, 2),
      'Employees.txt': JSON.stringify([], null, 2),
      'Attendance.txt': JSON.stringify({}, null, 2),
      'Salaries.txt': JSON.stringify([], null, 2),
      'Advances.txt': JSON.stringify([], null, 2),
      'Tables.txt': JSON.stringify(APP.tables, null, 2),
      'Reservations.txt': JSON.stringify([], null, 2),
      'Deliveries.txt': JSON.stringify([], null, 2),
      'DeliveryZones.txt': JSON.stringify(APP.deliveryZones, null, 2),
      'Shifts.txt': JSON.stringify([], null, 2),
      'OrderCounter.txt': JSON.stringify({ counter: 1000 }, null, 2),
      'KDSSettings.txt': JSON.stringify(APP.kdsSettings, null, 2),
      'DeletedOrders.txt': JSON.stringify([], null, 2),
      'EditHistory.txt': JSON.stringify([], null, 2),
      'AuditLog.txt': JSON.stringify([], null, 2),
      'Approvals.txt': JSON.stringify([], null, 2)
    };
    let created = 0, skipped = 0;
    for(const [name, content] of Object.entries(files)){
      const exists = await fileExists(name);
      if(exists) skipped++;
      else { const ok = await writeFile(name, content); if(ok) created++; }
    }
    toast(`✅ ${created} created, ${skipped} existed`, 'success');
    renderFileStatusMini();
  }

  function exportAllData(){
    const data = {
      menu: APP.menu, deals: APP.deals, orders: APP.orders, expenses: APP.expenses,
      inventory: APP.inventory, customers: APP.customers, pointsHistory: APP.pointsHistory,
      employees: APP.employees, attendance: APP.attendance, salaries: APP.salaries, advances: APP.advances,
      tables: APP.tables, reservations: APP.reservations, deliveries: APP.deliveries, deliveryZones: APP.deliveryZones,
      shifts: APP.shifts, orderIdCounter: APP.orderIdCounter,
      settings: sanitizeSettings_(APP.settings), loyaltySettings: APP.loyaltySettings, kdsSettings: APP.kdsSettings,
      exportedAt: new Date().toISOString()
    };
    downloadJSON(`SM_Foods_Backup_${Date.now()}.json`, data);
    toast('Backup downloaded', 'success');
  }

  async function importData(event){
    const file = event.target.files[0];
    if(!file) return;
    try{
      const reader = new FileReader();
      reader.onload = async e => {
        const data = JSON.parse(e.target.result);
        if(data.menu) APP.menu = data.menu;
        if(data.deals) APP.deals = data.deals;
        if(data.orders) APP.orders = data.orders;
        if(data.expenses) APP.expenses = data.expenses;
        if(data.inventory) APP.inventory = data.inventory;
        if(data.customers) APP.customers = data.customers;
        if(data.employees) APP.employees = data.employees;
        if(data.shifts) APP.shifts = data.shifts;
        if(data.orderIdCounter) APP.orderIdCounter = data.orderIdCounter;
        if(data.settings) Object.assign(APP.settings, data.settings);
        saveToLocalStorage();
        toast('Data imported', 'success');
        location.reload();
      };
      reader.readAsText(file);
    }catch(e){ toast('Invalid file', 'error'); }
  }

  async function resetAllData(){
    if(!confirm('DELETE all data?')) return;
    if(!confirm('Really? Sab kuch delete ho jayega.')) return;
    localStorage.clear();
    await clearFolderFromIDB();
    location.reload();
  }

  // ============================================================
  // 25. LOGIN
  // ============================================================
  function showLoginScreen(){
    const s = document.getElementById('loginScreen');
    const a = document.getElementById('appRoot');
    if(s) s.style.display = 'flex';
    if(a) a.style.display = 'none';
  }

  function showApp(){
    const s = document.getElementById('loginScreen');
    const a = document.getElementById('appRoot');
    if(s) s.style.display = 'none';
    if(a) a.style.display = 'flex';
  }

  async function doLogin(){
    const pass = (document.getElementById('loginPassword')?.value || '');
    const role = currentRole();
    let ok = false;
    if(window.SM_SECURE && typeof window.SM_SECURE.login === 'function'){
      const res = await window.SM_SECURE.login(role, pass);
      ok = !!(res && res.ok);
    } else {
      ok = login(pass);
    }
    if(ok){ showApp(); await initApp(); }
    else { toast('Wrong password!', 'error'); const pw = document.getElementById('loginPassword'); if(pw) pw.value = ''; }
  }

  // ============================================================
  // 26. INIT APP
  // ============================================================
  async function initApp(){
    const mode = APP.settings.storageMode || 'sheets';
    // Always load local data immediately so the dashboard opens with ZERO blocking spinner
    await loadAllData();

    getOrCreateCurrentShift();
    await saveFile('shifts', APP.shifts);

    initSidebar();
    updateFolderStatusUI();
    updateShiftUI();
    navigateTo(APP.currentPage || 'pageOrder');
    updateDateTime();
    setInterval(updateDateTime, 30000);

    // Live 5-second background Google Sheets auto-sync (fast per-domain sync — never blocks POS UI)
    const runLiveBgSync = async () => {
      const curMode = APP.settings.storageMode || 'sheets';
      if(curMode !== 'sheets' || !gsUrl()) return;
      if(__smAutoSyncBusy || !navigator.onLine || !window.SM_SECURE) return;
      __smAutoSyncBusy = true;
      try{
        // 1) If any operations are already queued (e.g. orderUpsert / orderDelete / expense), flush them first
        if(window.SM_SECURE.queueLength() > 0){
          const flushed = await window.SM_SECURE.flushQueue();
          if(flushed || window.SM_SECURE.queueLength() === 0){
            APP.gsStatus = 'connected';
            updateFolderStatusUI();
          }
          return;
        }

        // 2) Compare lightweight per-domain signatures and push ONLY changed sheet(s)
        const curDomains = computeDomainSigs_();
        if(!__smLastSyncedDomains){
          __smLastSyncedDomains = curDomains;
          __smLastSyncedSig = computeSyncSig_();
          if(!__smSyncDirty) return;
        }

        const changedKeys = Object.keys(curDomains).filter(k => curDomains[k] !== __smLastSyncedDomains[k]);
        if(changedKeys.length === 0 && !__smSyncDirty) return;

        // If dirty after restart without specific changed key, push orders + shifts + expenses safely
        const keysToSync = changedKeys.length > 0 ? changedKeys : ['orders', 'shifts', 'expenses'];
        for(const k of keysToSync){
          if(k === 'orders') await gsSave('orders', APP.orders);
          else if(k === 'menu') await gsSave('menu', APP.menu);
          else if(k === 'expenses') await gsSave('expenses', APP.expenses);
          else if(k === 'shifts') await gsSave('shifts', APP.shifts);
          else if(k === 'attendance') await gsSave('attendance', APP.attendance);
          else if(k === 'settings') await gsSave('settings', APP.settings);
          else await gsSave(k, APP[k]);
        }

        const ok = await window.SM_SECURE.flushQueue();
        if(ok || window.SM_SECURE.queueLength() === 0){
          __smLastSyncedDomains = curDomains;
          __smLastSyncedSig = computeSyncSig_();
          setSyncDirty_(false);
          APP.gsStatus = 'connected';
          updateFolderStatusUI();
        }
      }catch(e){
        console.warn('Live 5s background sync retry pending:', e);
      }finally{
        __smAutoSyncBusy = false;
      }
    };

    // Initial startup sync: push pending local changes FIRST; only pull from Sheets when clean
    if(mode === 'sheets' && gsUrl()){
      setTimeout(async () => {
        try{
          if(window.SM_SECURE && window.SM_SECURE.queueLength() > 0){
            await window.SM_SECURE.flushQueue();
          }
          if((!window.SM_SECURE || window.SM_SECURE.queueLength() === 0) && !__smSyncDirty){
            const ok = await gsTestConnection();
            if(ok && !__smSyncDirty){
              await gsLoadAll();
              updateShiftUI();
              if(APP.currentPage === 'pageOrders') renderOrdersList();
              else if(APP.currentPage === 'pagePending') renderPendingOrders();
              else if(APP.currentPage === 'pageOrder'){ renderCategoryTabs(); renderItemGrid(); renderDealsQuick(); }
            }
          } else if(__smSyncDirty){
            await runLiveBgSync();
          }
        }catch(e){ console.warn('Startup Sheets sync skipped:', e); }
      }, 900);
    }

    // Guaranteed live auto-sync every 5 seconds (dynamically checks URL & storageMode)
    if(!window.__smLiveBgSyncTimer){
      window.__smLiveBgSyncTimer = setInterval(runLiveBgSync, 5000);
    }

    setInterval(async () => {
      const oldShiftId = APP.currentShift ? APP.currentShift.id : null;
      getOrCreateCurrentShift();
      if(APP.currentShift && APP.currentShift.id !== oldShiftId){
        await saveFile('shifts', APP.shifts);
        updateShiftUI();
        if(APP.currentPage === 'pageShifts') renderShiftPage();
        if(APP.currentPage === 'pageOrders') renderOrdersList();
        if(APP.currentPage === 'pagePending') renderPendingOrders();
      }
    }, 5 * 60 * 1000);

    setTimeout(function(){
      if(typeof maybeSendBirthdayAlert === 'function') maybeSendBirthdayAlert().catch(function(){});
    }, 3000);
  }

  function updateDateTime(){
    const el = document.getElementById('currentDateTime');
    if(el) el.textContent = new Date().toLocaleString();
  }

  async function connectFolderFromSettings(){
    const handle = await selectFolder();
    if(handle){ await loadAllData(); navigateTo(APP.currentPage); }
  }

  async function disconnectFolderFromSettings(){
    if(!confirm('Disconnect folder?')) return;
    await disconnectFolder();
    toast('Folder disconnected', 'warning');
  }

  // ============================================================
  // 28. EXPOSE
  // ============================================================
  const expose = {
    selectCategory, addToCart, addDealToCart, changeQty, removeFromCart, clearCart,
    openCheckoutModal, selectOrderType, selectPayTiming, selectPaymentMethod,
    refreshCheckoutSummary, calcChange, completeOrder,
    populateZoneSelect, applyDeliveryZoneCharge,
    freeTableForOrder, createDeliveryFromOrder, processLoyaltyForOrder, addOnlineOrderToPOS, addWaiterOrderToPOS,
    restoreInventoryForOrder, activeOrder,
    checkCustomerOnPhoneInput, showLoyaltyBox, hideLoyaltyBox, toggleLoyaltyRedemption,
    calculateLoyaltyDiscount, processLoyaltyRedemption,
    openMarkPaid, mpCalcChange, confirmMarkPaid, renderPendingOrders,
    openCategoryModal, saveCategory, removeCategory,
    openItemModal, saveItem, removeItem, renderMenuManagement,
    openDealModal, saveDeal, removeDeal, renderDealsManagement,
    openStockModal, saveStockItem, updateStock, updateStockMin, removeStock, renderInventoryList,
    addExpense, removeExpense, renderExpensesList,
    renderOrdersList, viewOrder, printCurrentOrderDetail, deleteOrder, cancelOrRefundOrder,
    openCancelOrderModal, executeCancelOrder, openDeleteOrderModal, executeDeleteOrder,
    openEditOrderModal, saveEditedOrder,
    eoRenderItems, eoChangeQty, eoChangePrice, eoRemoveItem,
    eoAddItemFromMenu, eoAddCustomItem, eoRecalcTotals,
    refreshReports, renderAuditLog, openAuditEvent, printReport, generateCustomReport, printCustomReport,
    populateReportFilters, resetReportFilters,
    renderShiftPage, viewShiftDetail, printShiftReport,
    getOrCreateCurrentShift, getCurrentShiftOrders, updateShiftUI, refreshShiftStats,
    renderSettingsPage, applyTaxLive, saveSettingsFromUI,
    changeAdminPassword, runAutoSetup, renderFileStatusMini,
    exportAllData, importData, resetAllData,
    connectFolderFromSettings, disconnectFolderFromSettings,
    gsFetch, gsPost, gsTestConnection, gsSetup, gsLoadAll, gsSave,
    gsAppend, gsUpdate, gsDelete, gsReplaceSheet, gsSyncNow,
    saveGsUrlAndTest, gsUploadAllData, gsDownloadAllData, openAppsScriptCodeModal, copyAppsScriptCode,
    saveStorageModeFromUI, gsTestConnectionFromSettings, gsSetupFromSettings, gsSyncNowFromSettings,
    renderGsConnectionStatus,
    doLogin, showApp, initApp,
    toast, openModal, closeModal, escapeHtml, escapeStr, money, today, formatDate,
    formatDateOnly, uid, nowTime, showLoading, hideLoading, download, downloadJSON,
    printReceipt, logoText, calcTier, localDateOf, businessDateOf, currentBusinessDay,
    withButtonLoading, btnAction, btnActionOverlay,
    daysInMonth_, countAbsenceForMonth, dailyWageFor, calcAbsentDeduction,
    getNextOrderId, loadOrderCounter, saveOrderCounter,
    loadAllData, refreshFromFile, saveToLocalStorage, saveFile, navigateTo,
    selectFolder, autoLoadFolder, disconnectFolder, updateFolderStatusUI, reconnectFolder,
    logout, changePassword,
    resetToOfficialMenu,

    sendWhatsAppMessage, openCustomerWhatsApp, sendOrderThankYouToCustomer,
    sendBirthdayWishToCustomer, saveWhatsAppSettings,
    notifyOrderDeletedWhatsApp, notifyOrderCancelledWhatsApp,
    notifyOrderRefundedWhatsApp, notifyOrderEditedWhatsApp,
    notifyApprovalRequestWhatsApp, notifySalaryPaidWhatsApp,
    notifyAdvanceGivenWhatsApp, notifyBirthdaysTodayWhatsApp,
    maybeSendBirthdayAlert
  };

  Object.keys(expose).forEach(k => { window[k] = expose[k]; });

  window.SMApp = {
    APP,
    resetToOfficialMenu,
    selectFolder, autoLoadFolder, disconnectFolder,
    readFile, writeFile, readJSON, writeJSON, readJSONLines, writeJSONLines,
    toast, openModal, closeModal, escapeHtml, escapeStr, money, today,
    formatDate, formatDateOnly, uid, nowTime,
    loadAllData, saveToLocalStorage, saveFile,
    initApp, doLogin, showLoginScreen, showApp,
    connectFolderFromSettings, disconnectFolderFromSettings,
    updateFolderStatusUI
  };

  async function boot(){
    await loadSettings();
    if((APP.settings.storageMode || 'sheets') === 'files'){
      await autoLoadFolder();
      await loadSettings();
    }
    document.querySelectorAll('.modal').forEach(m => {
      m.addEventListener('click', e => {
        if(e.target === m){ m.classList.remove('active'); document.body.style.overflow = ''; }
      });
    });
    document.addEventListener('keydown', e => {
      if(e.key === 'Escape'){
        const open = document.querySelector('.modal.active');
        if(open){ open.classList.remove('active'); document.body.style.overflow = ''; }
      }
      if((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey){
        if(e.key === '1'){ e.preventDefault(); window.location.href = '/admin.html'; }
        else if(e.key === '2'){ e.preventDefault(); window.location.href = '/cashier.html'; }
        else if(e.key === '3'){ e.preventDefault(); window.location.href = '/staff.html'; }
      }
    });
    document.getElementById('loginPassword')?.addEventListener('keypress', e => {
      if(e.key === 'Enter') doLogin();
    });
    if(isLoggedIn()){ showApp(); await initApp(); }
    else { showLoginScreen(); }
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', boot);
  } else { boot(); }

  console.log('%c🍕 SM Food\'s POS — app.js loaded (Auto-Shift + WhatsApp Notifications)', 'color:#e67e22;font-size:14px;font-weight:bold;');

})(window);
