/**
 * ══════════════════════════════════════════════════════════════════════════════
 * SM FOOD'S POS — GOOGLE APPS SCRIPT WEB APP BACKEND (v3.1 DESKTOP, CLOUD SYNC & ONLINE ORDERING)
 * ══════════════════════════════════════════════════════════════════════════════
 *
 * This Google Apps Script powers the SM Food's POS Desktop Software.
 * It connects your Google Spreadsheet directly to your POS system so that:
 *  - Every order, punch, payment, edit, or cancellation saves in real-time.
 *  - Menu, inventory, expenses, staff, and customer data sync automatically.
 *  - All data is safely stored in your own Google Drive spreadsheet.
 *
 * HOW TO INSTALL / DEPLOY IN 3 SIMPLE STEPS:
 * ─────────────────────────────────────────────────────────────────────────────
 * 1. Open your Google Sheet (or create a new blank Google Sheet at sheets.new).
 * 2. Click "Extensions" -> "Apps Script".
 * 3. Delete any code in the editor, paste this entire file, and click "Save" (💾).
 * 4. Click "Deploy" (top right) -> "New deployment":
 *    - Select type: "Web app" (click gear icon ⚙️ if not visible).
 *    - Description: "SM Food's POS Backend"
 *    - Execute as: "Me" (your email)
 *    - Who has access: "Anyone"  <-- CRITICAL so the POS app can save data
 * 5. Click "Deploy", authorize access with your Google account, and COPY the
 *    Web App URL (ends with "/exec").
 * 6. In your SM Food's POS software:
 *    - Go to Admin Dashboard -> Settings -> Google Apps Script Link.
 *    - Paste your URL and click "Save & Test Connection".
 *    - Done! Your software is now connected to Google Sheets.
 * 7. NEW (v3.1) — ONLINE ORDERING: in the Apps Script editor select the function
 *    setupOnlineOrdering and press ▶ Run ONCE. Copy the POS API KEY it prints in the
 *    Execution log and paste it in POS → Settings → Online Ordering.
 *    (Running it also locks the original POS API behind that key so the public
 *    Blogger page cannot read or overwrite your restaurant data.)
 *    After changing this file: Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy.
 * ══════════════════════════════════════════════════════════════════════════════
 */

// Table Schemas & Headers
var SCHEMAS = {
  Orders: [
    'ID', 'Timestamp', 'Customer', 'Phone', 'OrderType', 'Items', 'Subtotal', 'Tax',
    'Discount', 'DeliveryCharge', 'Total', 'LoyaltyDiscount', 'LoyaltyPointsUsed',
    'LoyaltyCustomerId', 'Paid', 'Change', 'PaymentMethod', 'PaymentTiming', 'Status',
    'KDSStatus', 'TableId', 'Address', 'ShiftID', 'Version', 'UpdatedAt', 'UpdatedBy', 'CreatedBy',
    'Source', 'OnlineOrderID', 'Notes', 'VipCard'
  ],
  Menu: [
    'Category', 'Name', 'Price', 'Size', 'Type'
  ],
  Inventory: [
    'ID', 'Name', 'Unit', 'Stock', 'Min', 'LastAdded'
  ],
  Expenses: [
    'Date', 'Time', 'Description', 'Amount', 'Category', 'ShiftID', 'ShiftNumber', 'AddedBy'
  ],
  Customers: [
    'ID', 'Name', 'Phone', 'Email', 'CNIC', 'DOB', 'Gender', 'Address', 'Notes',
    'Points', 'TotalSpent', 'Visits', 'Tier', 'CreatedAt', 'LastVisit'
  ],
  PointsHistory: [
    'ID', 'CustomerID', 'CustomerName', 'Type', 'Points', 'Value', 'Timestamp', 'Note'
  ],
  Employees: [
    'ID', 'Name', 'Phone', 'Role', 'CNIC', 'Email', 'Joining', 'Salary', 'Status',
    'Address', 'Notes', 'CreatedAt'
  ],
  Attendance: [
    'Date', 'EmployeeID', 'Status'
  ],
  Salaries: [
    'ID', 'EmpID', 'EmpName', 'EmpRole', 'Month', 'Base', 'Bonus', 'Deduction',
    'Advance', 'Net', 'Method', 'Notes', 'Timestamp', 'AbsentDays', 'AbsentDeduction'
  ],
  Advances: [
    'ID', 'EmpID', 'Amount', 'Date', 'Reason', 'Deducted', 'DeductedAt', 'CreatedAt'
  ],
  Tables: [
    'ID', 'Number', 'Name', 'Capacity', 'Status', 'CurrentOrderID', 'OccupiedAt', 'CreatedAt'
  ],
  Reservations: [
    'ID', 'CustomerName', 'Phone', 'Date', 'Time', 'Size', 'TableID', 'Notes',
    'Status', 'CreatedAt', 'CompletedAt'
  ],
  Deliveries: [
    'ID', 'OrderID', 'CustomerName', 'Phone', 'Address', 'Boy', 'BoyPhone', 'Status',
    'Charge', 'Notes', 'Total', 'Timestamp', 'CreatedAt', 'DeliveredAt'
  ],
  DeliveryZones: [
    'ID', 'Name', 'Charge'
  ],
  Shifts: [
    'ID', 'Number', 'StartTime', 'EndTime', 'Status', 'Note',
    'TotalOrders', 'TotalSales', 'TotalPaid', 'TotalPending', 'Cash', 'Card', 'Online'
  ],
  AuditLog: [
    'EventID', 'At', 'ServerAt', 'OrderID', 'ActorName', 'ActorRole', 'Action', 'Reason', 'Details', 'SyncStatus'
  ],
  DeletedOrders: [
    'OrderID', 'DeletedAt', 'DeletedBy', 'DeletedByRole', 'Reason', 'OriginalStatus',
    'OrderCreatedAt', 'Customer', 'Phone', 'OrderType', 'Total', 'Paid', 'Remaining', 'Snapshot'
  ],
  Settings: [
    'Key', 'Value'
  ],
  SweetsOrders: [
    'ID', 'Timestamp', 'Customer', 'Phone', 'OrderType', 'Items',
    'Subtotal', 'Discount', 'Total', 'Paid', 'Change', 'PaymentMethod',
    'Status', 'ShiftID', 'Notes', 'UpdatedAt', 'CreatedBy'
  ],
  SweetsMenu: [
    'ID', 'Category', 'Name', 'Price', 'Size', 'Available'
  ],
  SweetsExpenses: [
    'ID', 'Date', 'Time', 'Description', 'Amount', 'Category', 'ShiftID', 'AddedBy'
  ],
  SweetsShifts: [
    'ID', 'Number', 'StartTime', 'EndTime', 'Status',
    'TotalOrders', 'TotalSales', 'TotalPaid', 'TotalPending',
    'Cash', 'Card', 'Online', 'TotalExpenses'
  ],
  Waiters: [
    'ID', 'Name', 'Username', 'PinSalt', 'PinHash', 'Phone', 'Status', 'CreatedAt', 'LastLoginAt'
  ],
  WaiterOrders: [
    'ID', 'Timestamp', 'WaiterID', 'WaiterName', 'WaiterUsername',
    'OrderType', 'Table', 'Customer', 'Items', 'Subtotal', 'Total',
    'Notes', 'Status', 'POSOrderID', 'ConfirmedBy', 'ConfirmedAt', 'UpdatedAt', 'ClientToken'
  ]
};

/**
 * Handle HTTP GET Requests
 */
function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'ping';
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  try {
    // ── Online ordering (QR / Blogger) ──
    if (action === 'onlineMenu') {                 // PUBLIC
      return jsonResponse(handleOnlineMenu_(ss, e.parameter || {}));
    }
    if (action === 'onlinePoll') {                 // PRIVATE (POS API key when LEGACY_LOCK=1)
      if (!legacyAllowed_(e.parameter && e.parameter.key)) return unauthorized_();
      return jsonResponse(handleOnlinePoll_(ss, e.parameter || {}));
    }
    if (action === 'ownerDashboard') {             // PRIVATE (Owner Mobile Dashboard)
      if (!legacyAllowed_(e.parameter && e.parameter.key)) return unauthorized_();
      return jsonResponse(handleOwnerDashboard_(ss, e.parameter || {}));
    }
    if (action === 'sweetsGetAll') {               // PRIVATE (Separate Sweets / Cream Chaat Dashboard)
      if (!legacyAllowed_(e.parameter && e.parameter.key)) return unauthorized_();
      return jsonResponse(handleSweetsGetAll_(ss));
    }
    if (action === 'waitersList') {                // PRIVATE (Admin waiter accounts list — no PIN hashes)
      if (!legacyAllowed_(e.parameter && e.parameter.key)) return unauthorized_();
      return jsonResponse(handleWaitersList_(ss));
    }
    if (action === 'waiterOrdersPoll') {           // PRIVATE (Cashier/Admin live waiter order queue)
      if (!legacyAllowed_(e.parameter && e.parameter.key)) return unauthorized_();
      return jsonResponse(handleWaiterOrdersPoll_(ss, e.parameter || {}));
    }
    // Everything below is the original POS API. After setupOnlineOrdering() it needs the POS API key.
    if (action !== 'ping' && !legacyAllowed_(e.parameter && e.parameter.key)) return unauthorized_();

    if (action === 'ping') {
      if (getScriptProps_().getProperty('LEGACY_LOCK') === '1' && !isKeyValid_(e.parameter && e.parameter.key)) {
        // Public ping: reveal nothing about the spreadsheet.
        return jsonResponse({ ok: true, message: "SM Food's POS Google Apps Script is running.", version: "3.1" });
      }
      return jsonResponse({
        ok: true,
        message: "SM Food's POS Google Apps Script connected successfully!",
        version: "3.1",
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'setup') {
      var setupResult = setupAllSheets(ss);
      return jsonResponse({
        ok: true,
        message: "All POS sheets created and formatted successfully!",
        sheets: setupResult
      });
    }

    if (action === 'getAll') {
      var allData = getAllSheetsData(ss);
      return jsonResponse({
        ok: true,
        data: allData,
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'getSheet') {
      var sheetName = e.parameter.sheet;
      if (!sheetName) return jsonResponse({ ok: false, error: 'missing_sheet_param' });
      var rows = readSheetRows(ss, sheetName);
      return jsonResponse({ ok: true, sheet: sheetName, data: rows });
    }

    return jsonResponse({ ok: true, message: "SM Food's POS Web App ready. Use POST to sync data." });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * Handle HTTP POST Requests (All data operations from POS)
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    // Wait up to 15 seconds to safely acquire script lock for concurrency protection
    lock.waitLock(15000);
  } catch (lockErr) {
    return jsonResponse({ ok: false, error: 'busy', message: 'Server busy processing another request. Please retry.' });
  }

  try {
    var raw = (e && e.postData && e.postData.contents) || '{}';
    var payload = JSON.parse(raw);
    var action = String(payload.action || '');
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (!action || action === 'ping') {
      return jsonResponse({ ok: true, status: 'pong', time: new Date().toISOString() });
    }

    // ── Online ordering & daily Plinko game (QR / Blogger) ──
    if (action === 'onlineOrderCreate') {          // PUBLIC (customers)
      return jsonResponse(handleOnlineOrderCreate_(ss, payload));
    }
    if (action === 'plinkoCheck') {                // PUBLIC (customers)
      return jsonResponse(handlePlinkoCheck_(ss, payload));
    }
    if (action === 'plinkoPlay') {                 // PUBLIC (customers)
      return jsonResponse(handlePlinkoPlay_(ss, payload));
    }
    if (action === 'onlineOrderUpdate') {          // PRIVATE (POS API key when LEGACY_LOCK=1)
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleOnlineOrderUpdate_(ss, payload));
    }
    if (action === 'ownerSettingUpdate') {         // PRIVATE (Owner Mobile Dashboard controls)
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleOwnerSettingUpdate_(ss, payload));
    }
    // ── Separate Sweets / Cream Chaat Dashboard Actions ──
    if (action === 'sweetsGetAll') {
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleSweetsGetAll_(ss));
    }
    if (action === 'sweetsOrderUpsert') {
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleSweetsOrderUpsert_(ss, payload.order || payload.data));
    }
    if (action === 'sweetsOrderDelete') {
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleSweetsOrderDelete_(ss, payload));
    }
    if (action === 'sweetsSaveAll') {
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleSweetsSaveAll_(ss, payload));
    }
    // ── Waiter Accounts & Waiter Ordering (Blogger XML → Cashier POS) ──
    if (action === 'waiterLogin') {                // PUBLIC (verifies salted SHA-256 PIN, returns signed token)
      return jsonResponse(handleWaiterLogin_(ss, payload));
    }
    if (action === 'waiterOrderCreate') {          // WAITER TOKEN AUTH
      return jsonResponse(handleWaiterOrderCreate_(ss, payload));
    }
    if (action === 'waiterMyOrders') {             // WAITER TOKEN AUTH
      return jsonResponse(handleWaiterMyOrders_(ss, payload));
    }
    if (action === 'waiterSave') {                 // PRIVATE (Admin)
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleWaiterSave_(ss, payload));
    }
    if (action === 'waiterDelete') {               // PRIVATE (Admin)
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleWaiterDelete_(ss, payload));
    }
    if (action === 'waiterOrderUpdate') {          // PRIVATE (Cashier / Admin confirm or reject)
      if (!legacyAllowed_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleWaiterOrderUpdate_(ss, payload));
    }
    // Everything below is the original POS API. After setupOnlineOrdering() it needs the POS API key.
    if (!legacyAllowed_(payload.apiKey)) return unauthorized_();

    if (action === 'setup') {
      var created = setupAllSheets(ss);
      return jsonResponse({ ok: true, sheets: created });
    }

    // 1. Bulk Save All POS Data
    if (action === 'saveAll') {
      var result = handleSaveAll(ss, payload);
      return jsonResponse(result);
    }

    // 2. Single Order Create or Update
    if (action === 'orderUpsert') {
      var orderRes = handleOrderUpsert(ss, payload.order || payload.data);
      return jsonResponse(orderRes);
    }

    // 3. Single Order Delete / Archive
    if (action === 'orderDelete') {
      var deleteRes = handleOrderDelete(ss, payload);
      return jsonResponse(deleteRes);
    }

    // 4. Single Order Cancel or Refund
    if (action === 'orderCancelOrRefund') {
      var cancelRes = handleOrderCancelOrRefund(ss, payload);
      return jsonResponse(cancelRes);
    }

    // 5. Replace Entire Sheet (used for bulk updating Menu, Expenses, Inventory, etc.)
    if (action === 'replace') {
      var sheet = payload.sheet;
      var data = payload.data || [];
      var replaceRes = handleReplaceSheet(ss, sheet, data);
      return jsonResponse(replaceRes);
    }

    // 6. Append Row to Sheet
    if (action === 'append') {
      var appendSheet = payload.sheet;
      var appendRow = payload.data;
      var appendRes = handleAppendRow(ss, appendSheet, appendRow);
      return jsonResponse(appendRes);
    }

    // 7. Get All Data from Sheets
    if (action === 'getAll') {
      var all = getAllSheetsData(ss);
      return jsonResponse({ ok: true, data: all, timestamp: new Date().toISOString() });
    }

    // 8. Set Setting Key/Value
    if (action === 'setSetting') {
      handleSetSetting(ss, payload.key, payload.value);
      return jsonResponse({ ok: true, key: payload.key });
    }

    // 9. Get Setting Value
    if (action === 'getSetting') {
      var val = handleGetSetting(ss, payload.key);
      return jsonResponse({ ok: true, key: payload.key, value: val });
    }

    return jsonResponse({ ok: false, error: 'unknown_action', message: 'Action not recognized: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: 'exception', message: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/**
 * Helper: Send JSON Output
 */
function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Ensure a sheet exists with the correct header schema and styling
 */
function getOrCreateSheet(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  var schema = SCHEMAS[sheetName] || [];

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    if (schema.length > 0) {
      sheet.getRange(1, 1, 1, schema.length).setValues([schema]);
      sheet.getRange(1, 1, 1, schema.length)
        .setFontWeight('bold')
        .setBackground('#1e293b')
        .setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    }
  } else {
    // If sheet exists but is empty or missing headers
    if (sheet.getLastRow() === 0 && schema.length > 0) {
      sheet.getRange(1, 1, 1, schema.length).setValues([schema]);
      sheet.getRange(1, 1, 1, schema.length)
        .setFontWeight('bold')
        .setBackground('#1e293b')
        .setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    }
  }
  return sheet;
}

/**
 * Setup All Required Sheets
 */
function setupAllSheets(ss) {
  var created = [];
  var sheetNames = Object.keys(SCHEMAS);
  for (var i = 0; i < sheetNames.length; i++) {
    var name = sheetNames[i];
    getOrCreateSheet(ss, name);
    created.push(name);
  }
  getOnlineOrdersSheet_(ss);
  created.push(ONLINE_ORDERS_SHEET);
  getOnlineSettingsSheet_(ss);
  created.push(ONLINE_SETTINGS_SHEET);
  getOnlineDealsSheet_(ss);
  created.push(ONLINE_DEALS_SHEET);
  getDailySpinsSheet_(ss);
  created.push(DAILY_SPINS_SHEET);
  // Delete default 'Sheet1' if other sheets exist
  try {
    var sheet1 = ss.getSheetByName('Sheet1');
    if (sheet1 && ss.getSheets().length > 1) {
      ss.deleteSheet(sheet1);
    }
  } catch (e) {}
  return created;
}

/**
 * Read all rows of a sheet into an array of objects
 */
function readSheetRows(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return [];

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var rows = [];

  for (var i = 1; i < values.length; i++) {
    var rowData = values[i];
    var rowObj = {};
    var hasContent = false;
    for (var c = 0; c < headers.length; c++) {
      var header = String(headers[c] || '').trim();
      if (!header) continue;
      var cellVal = rowData[c];
      if (cellVal !== '' && cellVal !== null && cellVal !== undefined) hasContent = true;
      rowObj[header] = cellVal;
    }
    if (hasContent) rows.push(rowObj);
  }
  return rows;
}

/**
 * Get all data across all sheets in one payload
 */
function getAllSheetsData(ss) {
  var result = {};
  var sheetNames = Object.keys(SCHEMAS);
  for (var i = 0; i < sheetNames.length; i++) {
    var name = sheetNames[i];
    result[name] = readSheetRows(ss, name);
  }
  return result;
}

/**
 * Replace all data in a sheet with the given array of row objects
 */
function handleReplaceSheet(ss, sheetName, dataArray) {
  var sheet = getOrCreateSheet(ss, sheetName);
  var schema = SCHEMAS[sheetName];

  // If no predefined schema, infer from first row
  if (!schema || schema.length === 0) {
    if (dataArray && dataArray.length > 0) schema = Object.keys(dataArray[0]);
    else schema = [];
  }

  // Clear everything except the header row
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, Math.max(lastCol, schema.length)).clearContent();
  }

  // Ensure header row is set ONLY when missing or changed (saves slow Sheets formatting RPCs)
  if (schema.length > 0) {
    var needsHeader = true;
    if (lastCol >= schema.length && sheet.getLastRow() >= 1) {
      var curHeader = sheet.getRange(1, 1, 1, schema.length).getValues()[0];
      needsHeader = false;
      for (var hc = 0; hc < schema.length; hc++) {
        if (String(curHeader[hc] || '').trim() !== String(schema[hc]).trim()) {
          needsHeader = true;
          break;
        }
      }
    }
    if (needsHeader) {
      sheet.getRange(1, 1, 1, schema.length).setValues([schema]);
      sheet.getRange(1, 1, 1, schema.length)
        .setFontWeight('bold')
        .setBackground('#1e293b')
        .setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    }
  }

  if (!dataArray || dataArray.length === 0) {
    return { ok: true, sheet: sheetName, rowsWritten: 0 };
  }

  // Convert array of objects to 2D values array based on schema (clamped to Sheets 50k cell limit)
  var rowsToWrite = [];
  for (var i = 0; i < dataArray.length; i++) {
    var item = dataArray[i] || {};
    var row = [];
    for (var col = 0; col < schema.length; col++) {
      var colName = schema[col];
      var val = item[colName];
      if (val === undefined || val === null) val = '';
      else if (typeof val === 'object') val = JSON.stringify(val);
      if (typeof val === 'string' && val.length > 48000) val = val.substring(0, 48000);
      row.push(val);
    }
    rowsToWrite.push(row);
  }

  if (rowsToWrite.length > 0) {
    sheet.getRange(2, 1, rowsToWrite.length, schema.length).setValues(rowsToWrite);
  }

  return { ok: true, sheet: sheetName, rowsWritten: rowsToWrite.length };
}

/**
 * Append a single row object to a sheet
 */
function handleAppendRow(ss, sheetName, rowObj) {
  var sheet = getOrCreateSheet(ss, sheetName);
  var schema = SCHEMAS[sheetName];
  if (!schema || schema.length === 0) schema = Object.keys(rowObj || {});

  var row = [];
  for (var c = 0; c < schema.length; c++) {
    var colName = schema[c];
    var val = rowObj[colName];
    if (val === undefined || val === null) val = '';
    else if (typeof val === 'object') val = JSON.stringify(val);
    if (typeof val === 'string' && val.length > 48000) val = val.substring(0, 48000);
    row.push(val);
  }

  sheet.appendRow(row);
  return { ok: true, sheet: sheetName, appended: true };
}

/**
 * Handle Single Order Upsert (Create or Update in 'Orders' sheet)
 */
function handleOrderUpsert(ss, order) {
  if (!order || !order.id) {
    return { ok: false, error: 'invalid_order', message: 'Order object must contain an id.' };
  }

  var sheet = getOrCreateSheet(ss, 'Orders');
  var schema = SCHEMAS.Orders;
  var lastRow = sheet.getLastRow();
  var orderRowIndex = -1;

  // Search existing order ID
  if (lastRow > 1) {
    var idColValues = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var r = 0; r < idColValues.length; r++) {
      if (String(idColValues[r][0]).trim() === String(order.id).trim()) {
        orderRowIndex = r + 2; // 1-indexed including header
        break;
      }
    }
  }

  // Build row values
  var rowValues = [];
  for (var c = 0; c < schema.length; c++) {
    var key = schema[c];
    var val = '';
    switch (key) {
      case 'ID': val = order.id; break;
      case 'Timestamp': val = order.timestamp || new Date().toISOString(); break;
      case 'Customer': val = order.customer || 'Walk-in Customer'; break;
      case 'Phone': val = order.phone || ''; break;
      case 'OrderType': val = order.orderType || 'Take Away'; break;
      case 'Items': val = JSON.stringify(order.items || []); break;
      case 'Subtotal': val = order.subtotal || 0; break;
      case 'Tax': val = order.tax || 0; break;
      case 'Discount': val = order.discount || 0; break;
      case 'DeliveryCharge': val = order.deliveryCharge || 0; break;
      case 'Total': val = order.total || 0; break;
      case 'LoyaltyDiscount': val = order.loyaltyDiscount || 0; break;
      case 'LoyaltyPointsUsed': val = order.loyaltyPointsUsed || 0; break;
      case 'LoyaltyCustomerId': val = order.loyaltyCustomerId || ''; break;
      case 'Paid': val = order.paid || 0; break;
      case 'Change': val = order.change || 0; break;
      case 'PaymentMethod': val = order.paymentMethod || ''; break;
      case 'PaymentTiming': val = order.paymentTiming || 'Pay First'; break;
      case 'Status': val = order.status || 'pending'; break;
      case 'KDSStatus': val = order.kdsStatus || ''; break;
      case 'TableId': val = order.tableId || ''; break;
      case 'Address': val = order.address || ''; break;
      case 'ShiftID': val = order.shiftId || ''; break;
      case 'Version': val = (order.version || 0) + 1; break;
      case 'UpdatedAt': val = new Date().toISOString(); break;
      case 'UpdatedBy': val = order.updatedBy || 'Cashier'; break;
      case 'CreatedBy': val = order.createdBy || 'Cashier'; break;
      case 'Source': val = order.source || ''; break;
      case 'OnlineOrderID': val = order.onlineOrderId || ''; break;
      case 'Notes': val = order.notes || ''; break;
      case 'VipCard': val = order.vipCard || ''; break;
      default:
        val = order[key] !== undefined ? order[key] : '';
        if (typeof val === 'object') val = JSON.stringify(val);
        break;
    }
    rowValues.push(val);
  }

  if (orderRowIndex > 1) {
    sheet.getRange(orderRowIndex, 1, 1, schema.length).setValues([rowValues]);
    return { ok: true, action: 'updated', id: order.id, row: orderRowIndex };
  } else {
    sheet.appendRow(rowValues);
    return { ok: true, action: 'created', id: order.id, row: sheet.getLastRow() };
  }
}

/**
 * Handle Order Deletion (Archive into DeletedOrders & mark/delete in Orders)
 */
function handleOrderDelete(ss, payload) {
  var orderId = payload.orderId || payload.id;
  if (!orderId) return { ok: false, error: 'missing_order_id' };

  var ordersSheet = getOrCreateSheet(ss, 'Orders');
  var lastRow = ordersSheet.getLastRow();
  var targetRow = -1;
  var orderSnapshot = null;

  if (lastRow > 1) {
    var idColValues = ordersSheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var r = 0; r < idColValues.length; r++) {
      if (String(idColValues[r][0]).trim() === String(orderId).trim()) {
        targetRow = r + 2;
        var fullRow = ordersSheet.getRange(targetRow, 1, 1, SCHEMAS.Orders.length).getValues()[0];
        orderSnapshot = {};
        for (var c = 0; c < SCHEMAS.Orders.length; c++) {
          orderSnapshot[SCHEMAS.Orders[c]] = fullRow[c];
        }
        break;
      }
    }
  }

  // Record into DeletedOrders (avoid duplicates on retry)
  var delSheet = getOrCreateSheet(ss, 'DeletedOrders');
  var alreadyArchived = false;
  var delLastRow = delSheet.getLastRow();
  if (delLastRow > 1) {
    var delIds = delSheet.getRange(2, 1, delLastRow - 1, 1).getValues();
    for (var di = 0; di < delIds.length; di++) {
      if (String(delIds[di][0]).trim() === String(orderId).trim()) {
        alreadyArchived = true;
        break;
      }
    }
  }

  if (!alreadyArchived) {
    var snap = orderSnapshot || payload.snapshot || {};
    var delObj = {
      OrderID: orderId,
      DeletedAt: new Date().toISOString(),
      DeletedBy: payload.actor || payload.deletedBy || 'Admin',
      DeletedByRole: payload.role || payload.deletedByRole || 'Admin',
      Reason: payload.reason || 'Order Deleted from POS',
      OriginalStatus: (snap && (snap.Status || snap.status)) || 'unknown',
      OrderCreatedAt: (snap && (snap.Timestamp || snap.timestamp)) || '',
      Customer: (snap && (snap.Customer || snap.customer)) || '',
      Phone: (snap && (snap.Phone || snap.phone)) || '',
      OrderType: (snap && (snap.OrderType || snap.orderType)) || '',
      Total: (snap && (snap.Total != null ? snap.Total : snap.total)) || 0,
      Paid: (snap && (snap.Paid != null ? snap.Paid : snap.paid)) || 0,
      Remaining: Math.max(0, ((snap && Number(snap.Total != null ? snap.Total : snap.total)) || 0) - ((snap && Number(snap.Paid != null ? snap.Paid : snap.paid)) || 0)),
      Snapshot: JSON.stringify(snap)
    };
    handleAppendRow(ss, 'DeletedOrders', delObj);
  }

  // Remove from Orders sheet
  if (targetRow > 1) {
    ordersSheet.deleteRow(targetRow);
  }

  return { ok: true, deleted: true, orderId: orderId, archived: !alreadyArchived };
}

/**
 * Handle Order Cancellation or Refund
 */
function handleOrderCancelOrRefund(ss, payload) {
  var orderId = payload.orderId;
  if (!orderId) return { ok: false, error: 'missing_order_id' };

  var ordersSheet = getOrCreateSheet(ss, 'Orders');
  var lastRow = ordersSheet.getLastRow();
  if (lastRow <= 1) return { ok: false, error: 'order_not_found' };

  var idColValues = ordersSheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var r = 0; r < idColValues.length; r++) {
    if (String(idColValues[r][0]).trim() === String(orderId).trim()) {
      var row = r + 2;
      // Status column is 19 (1-indexed) in SCHEMAS.Orders
      var statusCol = SCHEMAS.Orders.indexOf('Status') + 1;
      var updatedByCol = SCHEMAS.Orders.indexOf('UpdatedBy') + 1;
      var updatedAtCol = SCHEMAS.Orders.indexOf('UpdatedAt') + 1;

      if (statusCol > 0) ordersSheet.getRange(row, statusCol).setValue(payload.status || 'cancelled');
      if (updatedByCol > 0) ordersSheet.getRange(row, updatedByCol).setValue(payload.actor || 'Cashier');
      if (updatedAtCol > 0) ordersSheet.getRange(row, updatedAtCol).setValue(new Date().toISOString());
      return { ok: true, orderId: orderId, status: payload.status };
    }
  }
  return { ok: false, error: 'order_not_found' };
}

/**
 * Bulk Save All POS Tables to Google Sheet
 */
function handleSaveAll(ss, payload) {
  var data = payload.data || payload;
  var written = {};

  if (Array.isArray(data.orders)) written.orders = handleReplaceSheet(ss, 'Orders', data.orders).rowsWritten;
  if (Array.isArray(data.menu)) {
    var menuRows = [];
    data.menu.forEach(function(cat) {
      (cat.items || []).forEach(function(it) {
        menuRows.push({
          Category: cat.category,
          Name: it.name,
          Price: it.price,
          Size: it.size || '',
          Type: it.type || ''
        });
      });
    });
    written.menu = handleReplaceSheet(ss, 'Menu', menuRows).rowsWritten;
  }
  if (Array.isArray(data.inventory)) written.inventory = handleReplaceSheet(ss, 'Inventory', data.inventory).rowsWritten;
  if (data.expenses) {
    var expenseRows = [];
    if (Array.isArray(data.expenses)) {
      expenseRows = data.expenses;
    } else if (typeof data.expenses === 'object') {
      Object.keys(data.expenses).forEach(function(date) {
        (data.expenses[date] || []).forEach(function(e) {
          expenseRows.push({
            Date: e.date || date,
            Time: e.time || '',
            Description: e.desc || e.description || '',
            Amount: e.amount || 0,
            Category: e.category || '',
            ShiftID: e.shiftId || e.ShiftID || '',
            ShiftNumber: e.shiftNumber || e.ShiftNumber || '',
            AddedBy: e.addedBy || e.AddedBy || ''
          });
        });
      });
    }
    written.expenses = handleReplaceSheet(ss, 'Expenses', expenseRows).rowsWritten;
  }
  if (Array.isArray(data.customers)) written.customers = handleReplaceSheet(ss, 'Customers', data.customers).rowsWritten;
  if (Array.isArray(data.pointsHistory)) written.pointsHistory = handleReplaceSheet(ss, 'PointsHistory', data.pointsHistory).rowsWritten;
  if (Array.isArray(data.employees)) written.employees = handleReplaceSheet(ss, 'Employees', data.employees).rowsWritten;
  if (Array.isArray(data.attendance)) written.attendance = handleReplaceSheet(ss, 'Attendance', data.attendance).rowsWritten;
  if (Array.isArray(data.salaries)) written.salaries = handleReplaceSheet(ss, 'Salaries', data.salaries).rowsWritten;
  if (Array.isArray(data.advances)) written.advances = handleReplaceSheet(ss, 'Advances', data.advances).rowsWritten;
  if (Array.isArray(data.shifts)) written.shifts = handleReplaceSheet(ss, 'Shifts', data.shifts).rowsWritten;
  if (Array.isArray(data.tables)) written.tables = handleReplaceSheet(ss, 'Tables', data.tables).rowsWritten;
  if (Array.isArray(data.reservations)) written.reservations = handleReplaceSheet(ss, 'Reservations', data.reservations).rowsWritten;
  if (Array.isArray(data.deliveries)) written.deliveries = handleReplaceSheet(ss, 'Deliveries', data.deliveries).rowsWritten;
  if (Array.isArray(data.deliveryZones)) written.deliveryZones = handleReplaceSheet(ss, 'DeliveryZones', data.deliveryZones).rowsWritten;
  if (Array.isArray(data.deletedOrders)) written.deletedOrders = handleReplaceSheet(ss, 'DeletedOrders', data.deletedOrders).rowsWritten;

  // Non-destructive Settings upsert (NEVER wipe deals / orderCounter / loyaltySettings / auditLog / approvals)
  if (data.settings && typeof data.settings === 'object') {
    handleSetSetting(ss, 'appSettings', JSON.stringify(data.settings));
    written.settings = 1;
  }
  if (Array.isArray(data.deals)) {
    handleSetSetting(ss, 'deals', JSON.stringify(data.deals));
    written.deals = data.deals.length;
  }
  if (data.orderCounter != null) {
    handleSetSetting(ss, 'orderCounter', JSON.stringify(typeof data.orderCounter === 'object' ? data.orderCounter : { counter: Number(data.orderCounter) || 1000 }));
  }
  if (data.loyaltySettings && typeof data.loyaltySettings === 'object') {
    handleSetSetting(ss, 'loyaltySettings', JSON.stringify(data.loyaltySettings));
  }
  if (data.kdsSettings && typeof data.kdsSettings === 'object') {
    handleSetSetting(ss, 'kdsSettings', JSON.stringify(data.kdsSettings));
  }

  return { ok: true, message: 'All POS data synchronized to Google Sheets!', written: written };
}

/**
 * Handle Setting Key/Value Store
 */
function handleSetSetting(ss, key, value) {
  var sheet = getOrCreateSheet(ss, 'Settings');
  var lastRow = sheet.getLastRow();
  var valStr = typeof value === 'object' ? JSON.stringify(value) : String(value || '');
  if (valStr.length > 48000) {
    try {
      var parsed = JSON.parse(valStr);
      if (Array.isArray(parsed)) {
        var trimmed = parsed.slice(-100);
        while (trimmed.length > 1 && JSON.stringify(trimmed).length > 47000) {
          trimmed = trimmed.slice(Math.ceil(trimmed.length / 4));
        }
        valStr = JSON.stringify(trimmed);
      } else {
        valStr = valStr.substring(0, 48000);
      }
    } catch (e) {
      valStr = valStr.substring(0, 48000);
    }
  }

  if (lastRow > 1) {
    var keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]).trim() === String(key).trim()) {
        sheet.getRange(i + 2, 2).setValue(valStr);
        return;
      }
    }
  }
  sheet.appendRow([key, valStr]);
}

function handleGetSetting(ss, key) {
  var sheet = ss.getSheetByName('Settings');
  if (!sheet) return null;
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  var data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(key).trim()) {
      return data[i][1];
    }
  }
  return null;
}

/* ══════════════════════════════════════════════════════════════════════════════
 * ONLINE QR ORDERING (Blogger page → Google Sheets → Electron POS)
 * ──────────────────────────────────────────────────────────────────────────────
 * PUBLIC actions (no key, used by the Blogger page):
 *     GET  ?action=onlineMenu            → menu + settings for the customer page
 *     POST action=onlineOrderCreate      → place a new order (always saved as Pending)
 * PRIVATE actions (need the POS API key, used only by the Electron POS):
 *     GET  ?action=onlinePoll&key=..&since=REV  → new / changed online orders
 *     POST action=onlineOrderUpdate      → Confirm / Reject an order
 *
 * The POS API key lives in Script Properties (never in the Blogger page).
 * Run setupOnlineOrdering() ONCE from the Apps Script editor to create it.
 * ══════════════════════════════════════════════════════════════════════════════ */

var ONLINE_ORDERS_SHEET = 'OnlineOrders';
var ONLINE_SETTINGS_SHEET = 'OnlineSettings';
var ONLINE_DEALS_SHEET = 'OnlineDeals';
var DAILY_SPINS_SHEET = 'DailySpins';

var PLINKO_SLOTS = [15, 13, 10, 8, 5, 3, 5, 8, 10, 13, 15];
var PLINKO_DEFAULT_WEIGHTS = '1,2,5,10,20,24,20,10,5,2,1';
var DAILY_SPINS_COLS = [
  'ID', 'Spin Date', 'Phone', 'Name', 'Slot Index', 'Discount %', 'Claim Code',
  'Drop Seed', 'Redeemed', 'Order ID', 'Device ID', 'Created At'
];

// Column order of the OnlineOrders sheet (header text = what you see in Google Sheets).
// New discount columns are appended at the end so existing column positions never shift.
var ONLINE_COLS = [
  'Order ID', 'Order Date', 'Customer Name', 'Customer Phone', 'Order Type', 'Delivery Address',
  'Items', 'Item Quantities', 'Item Prices', 'Subtotal', 'Delivery Charge', 'Total',
  'Special Instructions', 'Order Status', 'Payment Status', 'Confirmation Time', 'Rejection Time',
  'Source', 'POS Order ID', 'Handled By', 'Client Token', 'Rev', 'Updated At', 'Items JSON', 'Table',
  'Discount %', 'Discount Amount', 'Claim Code'
];

var ONLINE_SETTINGS_DEFAULTS = [
  ['OrdersOpen', 'Yes'],
  ['RestaurantName', "SM FOOD'S"],
  ['DeliveryFee', '0'],
  ['MinOrder', '0'],
  ['ClosedMessage', 'Online ordering is currently closed. Please try again later.'],
  ['HiddenCategories', ''],
  ['ShowDeals', 'Yes'],
  ['DineInEnabled', 'Yes'],
  ['PlinkoEnabled', 'Yes'],
  ['PlinkoWeights', PLINKO_DEFAULT_WEIGHTS]
];

// Used ONLY when the "Menu" sheet is empty. Once the POS has synced its menu to
// the "Menu" sheet, that sheet is the single source of truth for names/sizes/prices.
// Format: [category, [[name, size, type, price], ...]]
var ONLINE_FALLBACK_MENU = [["Pizza - Regular Flavor",[["Tikka","Small","Regular",499],["Tikka","Medium","Regular",950],["Tikka","Large","Regular",1350],["Tikka","XL","Regular",2000],["Fajita","Small","Regular",499],["Fajita","Medium","Regular",950],["Fajita","Large","Regular",1350],["Fajita","XL","Regular",2000],["Supreme","Small","Regular",499],["Supreme","Medium","Regular",950],["Supreme","Large","Regular",1350],["Supreme","XL","Regular",2000],["Hot & Spicy","Small","Regular",499],["Hot & Spicy","Medium","Regular",950],["Hot & Spicy","Large","Regular",1350],["Hot & Spicy","XL","Regular",2000],["B.B.Q","Small","Regular",499],["B.B.Q","Medium","Regular",950],["B.B.Q","Large","Regular",1350],["B.B.Q","XL","Regular",2000],["Bone Fire","Small","Regular",499],["Bone Fire","Medium","Regular",950],["Bone Fire","Large","Regular",1350],["Bone Fire","XL","Regular",2000]]],["Pizza - Special Flavor",[["Malai Boti","Small","Special",600],["Malai Boti","Medium","Special",1100],["Malai Boti","Large","Special",1550],["Malai Boti","XL","Special",2250],["Behari Kabab","Small","Special",600],["Behari Kabab","Medium","Special",1100],["Behari Kabab","Large","Special",1550],["Behari Kabab","XL","Special",2250],["Kabab Stuffer","Small","Special",600],["Kabab Stuffer","Medium","Special",1100],["Kabab Stuffer","Large","Special",1550],["Kabab Stuffer","XL","Special",2250],["Mughlai","Small","Special",600],["Mughlai","Medium","Special",1100],["Mughlai","Large","Special",1550],["Mughlai","XL","Special",2250],["2in1 Pizza","Small","Special",600],["2in1 Pizza","Medium","Special",1100],["2in1 Pizza","Large","Special",1550],["2in1 Pizza","XL","Special",2250],["Chicken Cheese Stuffer","Small","Special",600],["Chicken Cheese Stuffer","Medium","Special",1100],["Chicken Cheese Stuffer","Large","Special",1550],["Chicken Cheese Stuffer","XL","Special",2250],["Cocktail Pizza","Small","Special",600],["Cocktail Pizza","Medium","Special",1100],["Cocktail Pizza","Large","Special",1550],["Cocktail Pizza","XL","Special",2250],["Creamy Tikka","Small","Special",600],["Creamy Tikka","Medium","Special",1100],["Creamy Tikka","Large","Special",1550],["Creamy Tikka","XL","Special",2250]]],["Pizza - SM Special Flavor",[["Crown Crust","Medium","SM Special",1200],["Crown Crust","Large","SM Special",1600],["Crown Crust","XL","SM Special",2300],["Lazania","Medium","SM Special",1200],["Lazania","Large","SM Special",1600],["Lazania","XL","SM Special",2300],["Jamaican","Medium","SM Special",1200],["Jamaican","Large","SM Special",1600],["Jamaican","XL","SM Special",2300],["Kababish","Medium","SM Special",1200],["Kababish","Large","SM Special",1600],["Kababish","XL","SM Special",2300]]],["Burger",[["Patty Burger","","Regular",350],["Zinger Burger","","Regular",400],["Chapli Burger","","Regular",400],["Double Patty Burger","","Regular",450],["Wrap Cheesy Burger","","Regular",450],["Tower Burger","","Regular",500],["Double Decker Burger","","Regular",550],["Mughlai Double Decker","","Regular",600]]],["Sandwich",[["Club Sandwich","","Regular",400],["Cheese Sandwich","","Regular",450],["Crunch Sandwich","","Regular",500],["Malai Boti Sandwich","","Regular",650],["Pizza Sandwich","","Regular",600]]],["Shawarma",[["Chicken Shawarma","","Regular",200],["Special Sauce Shawarma","","Regular",250],["Kabab Shawarma","","Regular",250],["Chapli Shawarma","","Regular",250],["Zinger Shawarma","","Regular",300],["Chicken Cheese Shawarma","","Regular",300],["Zinger Cheese Shawarma","","Regular",350]]],["Pasta",[["Oven Baked Pasta","Medium","Regular",450],["Oven Baked Pasta","Large","Regular",650],["Crunchy Pasta","Medium","Regular",500],["Crunchy Pasta","Large","Regular",700],["Mashroom Olive's Pasta","Medium","Regular",550],["Mashroom Olive's Pasta","Large","Regular",750]]],["Fries",[["Cheesy Fries","","Regular",550],["Loaded Fries","","Regular",500],["Mayo Fries","","Regular",350],["Plain Fries","","Regular",250]]],["Paratha",[["Chicken Paratha","","Regular",350],["Zinger Paratha","","Regular",400],["Kabab Paratha","","Regular",400],["Malai Boti Paratha","","Regular",420],["Chapli Paratha","","Regular",450]]],["Appitizer",[["Hot Wings","6pcs","Regular",400],["Hot Wings","12pcs","Regular",700],["Oven Baked Wings","6pcs","Regular",450],["Oven Baked Wings","12pcs","Regular",750],["Mughlai Wings","5pcs","Regular",450],["Mughlai Wings","10pcs","Regular",750],["Hot Chili Wings","5pcs","Regular",430],["Hot Chili Wings","10pcs","Regular",650],["Hot Shots","5pcs","Regular",300],["Hot Shots","10pcs","Regular",550],["Nuggets","6pcs","Regular",300],["Nuggets","12pcs","Regular",600]]],["Fried Chicken",[["Fried Chicken","1 Pcs","Regular",250],["Fried Chicken","3 Pcs","Regular",650]]],["Roll",[["Kabab Roll","","Regular",550],["Spin Roll","","Regular",650],["Queen Roll","","Regular",700]]],["Platter",[["Platter-2 Shawarma Platter","","Regular",450],["Platter-2 Kabab Roll + 4 wings + Fries + Mayo Dip","","Regular",850],["Platter-3 Spin Roll + 4 Oven Baked Wing + Dip + 300ml Drink","","Regular",950]]],["Wrap",[["Zinger Wrap","","Regular",550],["Chicken Wrap","","Regular",500],["Chapotla Wrap","","Regular",600],["Jalapeno Wrap","","Regular",500],["Crunch Wrap","","Regular",550]]]];

// Used ONLY to seed the "OnlineDeals" sheet the first time. Edit deals in that sheet afterwards.
// Format: [title, price, description]
var ONLINE_FALLBACK_DEALS = [["Deal-1",999,"1 Small Pizza, 1 Shawarma, 1 Fries, 500ml Drink"],["Deal-2",900,"1 Special Small Pizza, 1 Kabab, 1 Shawarma, 300ml Drink"],["Deal-3",1250,"3 Zinger Burger, 1 Ltr Drink"],["Deal-4",1400,"1 Medium Pizza, 1 Chapli Shawarma, 1 Fries, 1 Ltr Drink"],["Deal-5",1700,"1 Medium Pizza, 5 Wings, 1 Zinger Burger, 1 Ltr Drink"],["Deal-6",1950,"3 Medium Pasta, 3 Pcs Fried Chicken, 1 Ltr Drink"],["Deal-7",2050,"1 Large Pizza, 1 Medium Pasta, 5 Hot Shots, 1 Ltr Drink"],["Deal-8",2350,"1 M Special Pizza, 1 Large Pasta, 1 Plain Fries, 5 Pcs Oven Backed Wing, 1.5 Ltr Drink"],["Deal-9",2450,"1 Large Pizza, 2 Zinger Burger, 1 Special Sauce Shawarma, 500ml Drink"],["Deal-10",3050,"1 Large Pizza, 1 Chapli Burger, 1 Crunch Wrap, 5 Hot Chili Wings, 1 Mayo Fries, 1.5 Ltr Drink"],["Deal-11",2950,"1 XL Pizza, Platter 2, 1.5 Ltr Drink"],["Deal-12",3950,"1 M Crown Crust, 1 Zinger Wrap, 3 Pcs Fried Chicken, 1 Spin Roll, 1 Large Pasta, 1 Zinger Burger, 1 Ltr +300 ml Drink"],["Student Deal-1",750,"1 Small Pizza, 1 Fries, 1 300ml Drink"],["Student Deal-2",1050,"1 Special S Pizza, 1 Medium Pasta, 300ml Drink"],["Student Deal-3",1650,"4 Zinger Burger, 1 Ltr Drink"],["Student Deal-4",1450,"1 Medium Pizza, 12 Hot Wings"],["Family Deal",2499,"1 Large Pizza, 2 Zinger Burger, 1 Mayo Fries, 1.5 Ltr Drink"]];

// ── Security helpers ─────────────────────────────────────────────────────────
function getScriptProps_() { return PropertiesService.getScriptProperties(); }

function constantTimeEquals_(a, b) {
  a = String(a == null ? '' : a); b = String(b == null ? '' : b);
  var diff = a.length ^ b.length;
  var n = Math.max(a.length, b.length);
  for (var i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

// True only if a POS API key exists AND the supplied key matches it.
function isKeyValid_(key) {
  var stored = getScriptProps_().getProperty('POS_API_KEY');
  if (!stored) return false;
  return constantTimeEquals_(stored, key);
}

// Existing POS actions (saveAll, getAll, replace ...) stay open ONLY until
// setupOnlineOrdering() is run. After that they require the same POS API key,
// so the public Blogger page URL can not be used to read or overwrite your data.
function legacyAllowed_(key) {
  var locked = getScriptProps_().getProperty('LEGACY_LOCK') === '1';
  if (!locked) return true;
  return isKeyValid_(key);
}

function unauthorized_() {
  return jsonResponse({
    ok: false,
    error: 'unauthorized',
    message: 'POS API key missing or incorrect. Open POS → Settings → Online Ordering and paste the key shown by setupOnlineOrdering().'
  });
}

// ── Small utilities ──────────────────────────────────────────────────────────
function cleanText_(v, maxLen) {
  var s = String(v == null ? '' : v);
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^[=+\-@]+\s*/, '');     // block spreadsheet formula injection
  if (maxLen && s.length > maxLen) s = s.substring(0, maxLen);
  return s;
}

function cleanMultiline_(v, maxLen) {
  var s = String(v == null ? '' : v);
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  s = s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  s = s.replace(/^[=+\-@]+\s*/, '');
  if (maxLen && s.length > maxLen) s = s.substring(0, maxLen);
  return s;
}

function cleanPhone_(v) {
  var raw = String(v == null ? '' : v).trim();
  var plus = raw.charAt(0) === '+' ? '+' : '';
  var digits = raw.replace(/[^0-9]/g, '');
  return plus + digits;
}

function toNum_(v) {
  var n = Number(v);
  return isFinite(n) ? n : 0;
}

function nextOnlineRev_() {
  var props = getScriptProps_();
  var cur = parseInt(props.getProperty('ONLINE_REV') || '0', 10) || 0;
  cur += 1;
  props.setProperty('ONLINE_REV', String(cur));
  return cur;
}

function currentOnlineRev_() {
  return parseInt(getScriptProps_().getProperty('ONLINE_REV') || '0', 10) || 0;
}

function onlineHeaderIndex_() {
  var idx = {};
  for (var i = 0; i < ONLINE_COLS.length; i++) idx[ONLINE_COLS[i]] = i;
  return idx;
}

function styleHeader_(sheet, width) {
  var r = sheet.getRange(1, 1, 1, width);
  r.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
}

// ── Sheets (auto-created) ────────────────────────────────────────────────────
function getOnlineOrdersSheet_(ss) {
  var sheet = ss.getSheetByName(ONLINE_ORDERS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(ONLINE_ORDERS_SHEET);
  }
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() < ONLINE_COLS.length) {
    // new sheet, or an older sheet that is missing the newest column(s) (e.g. "Table")
    sheet.getRange(1, 1, 1, ONLINE_COLS.length).setValues([ONLINE_COLS]);
    styleHeader_(sheet, ONLINE_COLS.length);
    try { sheet.getRange(1, 1, sheet.getMaxRows(), ONLINE_COLS.length).setNumberFormat('@'); } catch (e) {}
  }
  return sheet;
}

function getOnlineSettingsSheet_(ss) {
  var sheet = ss.getSheetByName(ONLINE_SETTINGS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(ONLINE_SETTINGS_SHEET);
    sheet.getRange(1, 1, 1, 2).setValues([['Key', 'Value']]);
    styleHeader_(sheet, 2);
    try { sheet.getRange(1, 1, sheet.getMaxRows(), 2).setNumberFormat('@'); } catch (e) {}
    sheet.getRange(2, 1, ONLINE_SETTINGS_DEFAULTS.length, 2).setValues(ONLINE_SETTINGS_DEFAULTS);
  }
  return sheet;
}

function getOnlineDealsSheet_(ss) {
  var sheet = ss.getSheetByName(ONLINE_DEALS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(ONLINE_DEALS_SHEET);
    sheet.getRange(1, 1, 1, 4).setValues([['Title', 'Price', 'Description', 'Active']]);
    styleHeader_(sheet, 4);
    try { sheet.getRange(1, 1, sheet.getMaxRows(), 4).setNumberFormat('@'); } catch (e) {}
    var rows = [];
    for (var i = 0; i < ONLINE_FALLBACK_DEALS.length; i++) {
      var d = ONLINE_FALLBACK_DEALS[i];
      rows.push([d[0], String(d[1]), d[2], 'Yes']);
    }
    if (rows.length) sheet.getRange(2, 1, rows.length, 4).setValues(rows);
  }
  return sheet;
}

function getDailySpinsSheet_(ss) {
  var sheet = ss.getSheetByName(DAILY_SPINS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(DAILY_SPINS_SHEET);
  }
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() < DAILY_SPINS_COLS.length) {
    sheet.getRange(1, 1, 1, DAILY_SPINS_COLS.length).setValues([DAILY_SPINS_COLS]);
    styleHeader_(sheet, DAILY_SPINS_COLS.length);
    try { sheet.getRange(1, 1, sheet.getMaxRows(), DAILY_SPINS_COLS.length).setNumberFormat('@'); } catch (e) {}
  }
  return sheet;
}

function dailySpinHeaderIndex_() {
  var idx = {};
  for (var i = 0; i < DAILY_SPINS_COLS.length; i++) idx[DAILY_SPINS_COLS[i]] = i;
  return idx;
}

function todayDateStr_(ss) {
  var tz = ss.getSpreadsheetTimeZone() || 'Asia/Karachi';
  return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
}

function normalizeSpinPhone_(v) {
  var digits = String(v == null ? '' : v).replace(/[^0-9]/g, '');
  if (digits.length === 11 && digits.charAt(0) === '0') return '92' + digits.substring(1);
  return digits;
}

function parsePlinkoWeights_(raw) {
  var parts = String(raw || PLINKO_DEFAULT_WEIGHTS).split(',');
  var fallback = PLINKO_DEFAULT_WEIGHTS.split(',').map(function (x) { return Number(x) || 1; });
  if (parts.length !== PLINKO_SLOTS.length) return fallback;
  var out = [];
  var sum = 0;
  for (var i = 0; i < PLINKO_SLOTS.length; i++) {
    var w = parseFloat(parts[i]);
    if (!isFinite(w) || w < 0) w = 0;
    out.push(w);
    sum += w;
  }
  return sum > 0 ? out : fallback;
}

function pickWeightedSlot_(weights) {
  var sum = 0;
  for (var i = 0; i < weights.length; i++) sum += weights[i];
  if (sum <= 0) return Math.floor(weights.length / 2);
  var r = Math.random() * sum;
  var acc = 0;
  for (var j = 0; j < weights.length; j++) {
    acc += weights[j];
    if (r < acc) return j;
  }
  return weights.length - 1;
}

function generateClaimCode_() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var code = 'SM-';
  for (var i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function spinRowToObject_(row, SH) {
  function str(k) {
    var v = row[SH[k]];
    if (v instanceof Date) return v.toISOString();
    return String(v == null ? '' : v);
  }
  return {
    id: str('ID'),
    spinDate: str('Spin Date'),
    phone: str('Phone'),
    name: str('Name'),
    slotIndex: parseInt(str('Slot Index'), 10) || 0,
    discountPercent: toNum_(str('Discount %')),
    claimCode: str('Claim Code'),
    dropSeed: parseInt(str('Drop Seed'), 10) || 1,
    isRedeemed: str('Redeemed').trim().toLowerCase() === 'yes',
    orderId: str('Order ID'),
    createdAt: str('Created At')
  };
}

function findSpinRowForToday_(sheet, today, phoneNorm, deviceId) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { byPhone: null, byDevice: null };
  var SH = dailySpinHeaderIndex_();
  var vals = sheet.getRange(2, 1, lastRow - 1, DAILY_SPINS_COLS.length).getValues();
  var byPhone = null, byDevice = null;
  for (var i = vals.length - 1; i >= 0; i--) {
    var rDate = vals[i][SH['Spin Date']];
    var dateStr = rDate instanceof Date ? Utilities.formatDate(rDate, sheet.getParent().getSpreadsheetTimeZone() || 'Asia/Karachi', 'yyyy-MM-dd') : String(rDate || '').trim();
    if (dateStr !== today) continue;
    var rowPhone = normalizeSpinPhone_(vals[i][SH['Phone']]);
    var rowDev = String(vals[i][SH['Device ID']] || '').trim();
    if (phoneNorm && rowPhone === phoneNorm && !byPhone) {
      byPhone = { rowIndex: i + 2, row: vals[i] };
    }
    if (deviceId && rowDev && rowDev === deviceId && !byDevice) {
      byDevice = { rowIndex: i + 2, row: vals[i] };
    }
    if (byPhone && byDevice) break;
  }
  return { byPhone: byPhone, byDevice: byDevice };
}

function handlePlinkoCheck_(ss, p) {
  p = p || {};
  var settings = readOnlineSettings_(ss);
  var enabled = String(settings.PlinkoEnabled || 'Yes').trim().toLowerCase() !== 'no';
  var phoneNorm = normalizeSpinPhone_(p.phone);
  if (phoneNorm.length < 10 || phoneNorm.length > 15) {
    return { ok: false, error: 'invalid_phone', message: 'Please enter a valid mobile number (10-15 digits).' };
  }
  var deviceId = cleanText_(p.deviceId || '', 80);
  var today = todayDateStr_(ss);
  var sheet = getDailySpinsSheet_(ss);
  var SH = dailySpinHeaderIndex_();
  var found = findSpinRowForToday_(sheet, today, phoneNorm, deviceId.length >= 8 ? deviceId : '');
  var match = found.byPhone || found.byDevice;
  return {
    ok: true,
    enabled: enabled,
    todayDate: today,
    hasPlayedToday: !!match,
    blockedByDevice: !found.byPhone && !!found.byDevice,
    spin: match ? spinRowToObject_(match.row, SH) : null,
    slots: PLINKO_SLOTS
  };
}

function handlePlinkoPlay_(ss, p) {
  p = p || {};
  if (p.website) return { ok: false, error: 'rejected', message: 'Request could not be accepted.' };
  var settings = readOnlineSettings_(ss);
  if (String(settings.PlinkoEnabled || 'Yes').trim().toLowerCase() === 'no') {
    return { ok: false, error: 'game_disabled', message: 'The Plinko discount game is currently paused. You can order from the menu!' };
  }
  var phoneRaw = cleanPhone_(p.phone);
  var phoneNorm = normalizeSpinPhone_(phoneRaw);
  if (phoneNorm.length < 10 || phoneNorm.length > 15) {
    return { ok: false, error: 'invalid_phone', message: 'Please enter a valid mobile number (10-15 digits).' };
  }
  var name = cleanText_(p.name || '', 60);
  var deviceId = cleanText_(p.deviceId || '', 80);
  var today = todayDateStr_(ss);
  var sheet = getDailySpinsSheet_(ss);
  var SH = dailySpinHeaderIndex_();

  var found = findSpinRowForToday_(sheet, today, phoneNorm, deviceId.length >= 8 ? deviceId : '');
  if (found.byPhone || found.byDevice) {
    var existing = found.byPhone || found.byDevice;
    return {
      ok: false,
      error: 'already_played',
      message: found.byPhone
        ? 'You have already played today with this phone number.'
        : 'This device has already been used for today\'s drop.',
      blockedByDevice: !found.byPhone && !!found.byDevice,
      spin: spinRowToObject_(existing.row, SH)
    };
  }

  var weights = parsePlinkoWeights_(settings.PlinkoWeights);
  var slotIndex = pickWeightedSlot_(weights);
  var discountPercent = PLINKO_SLOTS[slotIndex];
  var claimCode = generateClaimCode_();
  var dropSeed = Math.floor(Math.random() * 2000000000) + 1;
  var nowIso = new Date().toISOString();
  var id = 'SP-' + today.replace(/-/g, '') + '-' + Math.floor(1000 + Math.random() * 9000);

  // Ensure claim code uniqueness across existing rows.
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var existingCodes = sheet.getRange(2, SH['Claim Code'] + 1, lastRow - 1, 1).getValues();
    var codeSet = {};
    for (var i = 0; i < existingCodes.length; i++) codeSet[String(existingCodes[i][0] || '').trim().toUpperCase()] = true;
    var guard = 0;
    while (codeSet[claimCode] && guard < 20) {
      claimCode = generateClaimCode_();
      guard++;
    }
  }

  var row = new Array(DAILY_SPINS_COLS.length);
  for (var c = 0; c < row.length; c++) row[c] = '';
  row[SH['ID']] = id;
  row[SH['Spin Date']] = today;
  row[SH['Phone']] = phoneRaw || phoneNorm;
  row[SH['Name']] = name;
  row[SH['Slot Index']] = String(slotIndex);
  row[SH['Discount %']] = String(discountPercent);
  row[SH['Claim Code']] = claimCode;
  row[SH['Drop Seed']] = String(dropSeed);
  row[SH['Redeemed']] = 'No';
  row[SH['Order ID']] = '';
  row[SH['Device ID']] = deviceId;
  row[SH['Created At']] = nowIso;
  sheet.appendRow(row);

  return {
    ok: true,
    todayDate: today,
    spin: spinRowToObject_(row, SH),
    slots: PLINKO_SLOTS
  };
}

function readOnlineSettings_(ss) {
  var out = {};
  for (var i = 0; i < ONLINE_SETTINGS_DEFAULTS.length; i++) out[ONLINE_SETTINGS_DEFAULTS[i][0]] = ONLINE_SETTINGS_DEFAULTS[i][1];
  var sheet = ss.getSheetByName(ONLINE_SETTINGS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return out;
  var vals = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  for (var r = 0; r < vals.length; r++) {
    var k = String(vals[r][0] || '').trim();
    if (k) out[k] = String(vals[r][1] == null ? '' : vals[r][1]).trim();
  }
  return out;
}

// ── Menu (what customers see + what the server prices against) ──────────────
// Returns { categories: [{name, items:[{n,s,t,p}]}], deals: [{n,p,d}] }
function buildOnlineMenu_(ss, settings) {
  var hidden = {};
  String(settings.HiddenCategories || '').split(',').forEach(function (h) {
    h = h.trim().toLowerCase(); if (h) hidden[h] = true;
  });

  var catMap = {}, catOrder = [];
  function addItem(cat, name, size, type, price) {
    cat = String(cat || '').trim(); name = String(name || '').trim();
    price = toNum_(price);
    if (!cat || !name || price <= 0) return;
    if (hidden[cat.toLowerCase()]) return;
    if (!catMap[cat]) { catMap[cat] = []; catOrder.push(cat); }
    catMap[cat].push({ n: name, s: String(size == null ? '' : size).trim(), t: String(type == null ? '' : type).trim(), p: price });
  }

  var rows = readSheetRows(ss, 'Menu');
  if (rows.length) {
    for (var i = 0; i < rows.length; i++) addItem(rows[i].Category, rows[i].Name, rows[i].Size, rows[i].Type, rows[i].Price);
  } else {
    for (var c = 0; c < ONLINE_FALLBACK_MENU.length; c++) {
      var cat = ONLINE_FALLBACK_MENU[c];
      for (var j = 0; j < cat[1].length; j++) addItem(cat[0], cat[1][j][0], cat[1][j][1], cat[1][j][2], cat[1][j][3]);
    }
  }

  var categories = catOrder.map(function (name) { return { name: name, items: catMap[name] }; });

  var deals = [];
  if (String(settings.ShowDeals || 'Yes').toLowerCase() !== 'no') {
    var dSheet = getOnlineDealsSheet_(ss);
    if (dSheet.getLastRow() > 1) {
      var dv = dSheet.getRange(2, 1, dSheet.getLastRow() - 1, 4).getValues();
      for (var k = 0; k < dv.length; k++) {
        var title = String(dv[k][0] || '').trim();
        var price = toNum_(dv[k][1]);
        var active = String(dv[k][3] == null || dv[k][3] === '' ? 'Yes' : dv[k][3]).trim().toLowerCase() !== 'no';
        if (title && price > 0 && active) deals.push({ n: title, p: price, d: String(dv[k][2] || '').trim() });
      }
    }
  }
  return { categories: categories, deals: deals };
}

function menuLookupKey_(category, name, size) {
  return String(category).trim().toLowerCase() + '\u0001' + String(name).trim().toLowerCase() + '\u0001' + String(size || '').trim().toLowerCase();
}

function buildPriceIndex_(menu) {
  var idx = {};
  menu.categories.forEach(function (cat) {
    cat.items.forEach(function (it) {
      var k = menuLookupKey_(cat.name, it.n, it.s);
      if (!idx[k]) idx[k] = { category: cat.name, name: it.n, size: it.s, type: it.t, price: it.p, isDeal: false };
    });
  });
  menu.deals.forEach(function (d) {
    var k = menuLookupKey_('Deals', d.n, '');
    if (!idx[k]) idx[k] = { category: 'Deals', name: d.n, size: '', type: '', price: d.p, isDeal: true };
  });
  return idx;
}

// ── GET ?action=onlineMenu (public) ──────────────────────────────────────────
function handleOnlineMenu_(ss, params) {
  var settings = readOnlineSettings_(ss);
  var open = String(settings.OrdersOpen || 'Yes').trim().toLowerCase() !== 'no';
  var cache = CacheService.getScriptCache();
  var cacheKey = 'online_menu_v1';
  var noCache = params && String(params.nocache || '') === '1';
  var menu = null;
  if (!noCache) {
    try { var hit = cache.get(cacheKey); if (hit) menu = JSON.parse(hit); } catch (e) { menu = null; }
  }
  if (!menu) {
    menu = buildOnlineMenu_(ss, settings);
    try { cache.put(cacheKey, JSON.stringify(menu), 60); } catch (e) {}
  }
  return {
    ok: true,
    open: open,
    closedMessage: settings.ClosedMessage,
    restaurant: settings.RestaurantName,
    deliveryFee: toNum_(settings.DeliveryFee),
    dineIn: String(settings.DineInEnabled || 'Yes').trim().toLowerCase() !== 'no',
    plinkoEnabled: String(settings.PlinkoEnabled || 'Yes').trim().toLowerCase() !== 'no',
    plinkoSlots: PLINKO_SLOTS,
    minOrder: toNum_(settings.MinOrder),
    categories: menu.categories,
    deals: menu.deals,
    serverTime: new Date().toISOString()
  };
}

// ── POST action=onlineOrderCreate (public) ───────────────────────────────────
// Runs inside doPost's script lock, so IDs / duplicate checks are race-free.
function handleOnlineOrderCreate_(ss, p) {
  p = p || {};

  // Honeypot: real customers never fill this hidden field.
  if (p.website) return { ok: false, error: 'rejected', message: 'Order could not be accepted.' };

  var settings = readOnlineSettings_(ss);
  if (String(settings.OrdersOpen || 'Yes').trim().toLowerCase() === 'no') {
    return { ok: false, error: 'closed', message: settings.ClosedMessage };
  }

  var token = String(p.token || '').trim();
  if (!/^[A-Za-z0-9_\-]{8,64}$/.test(token)) return { ok: false, error: 'invalid_token', message: 'Invalid request. Please refresh the page and try again.' };

  var name = cleanText_(p.name, 60);
  var phone = cleanPhone_(p.phone);
  var rawType = String(p.orderType || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  var type = rawType === 'delivery' ? 'Delivery' : (rawType === 'pickup' ? 'Pickup' : (rawType === 'dinein' ? 'Dine In' : ''));
  var address = cleanMultiline_(p.address, 250);
  var notes = cleanMultiline_(p.notes, 300);
  var table = '';

  if (!type) return { ok: false, error: 'invalid_type', message: 'Please choose Delivery or Pickup.' };

  if (type === 'Dine In') {
    // Table QR order: name + phone are optional, a table number is required.
    if (String(settings.DineInEnabled || 'Yes').trim().toLowerCase() === 'no') {
      return { ok: false, error: 'closed', message: 'Table ordering is not available right now. Please ask the waiter.' };
    }
    table = cleanText_(p.table, 10).replace(/[^A-Za-z0-9\- ]/g, '').trim();
    if (!table) return { ok: false, error: 'invalid_table', message: 'Table number missing. Please scan the QR code on your table again.' };
    if (!name || name.length < 2) name = 'Table ' + table;
    if (phone) {
      var dc = phone.replace(/[^0-9]/g, '').length;
      if (dc < 10 || dc > 15) return { ok: false, error: 'invalid_phone', message: 'Please enter a valid phone number or leave it empty.' };
    }
    address = '';
  } else {
    if (name.length < 2) return { ok: false, error: 'invalid_name', message: 'Please enter your name.' };
    var digitCount = phone.replace(/[^0-9]/g, '').length;
    if (digitCount < 10 || digitCount > 15) return { ok: false, error: 'invalid_phone', message: 'Please enter a valid phone number.' };
    if (type === 'Delivery' && address.length < 6) return { ok: false, error: 'invalid_address', message: 'Please enter your full delivery address.' };
    if (type === 'Pickup') address = '';
  }

  var rawItems = p.items;
  if (!rawItems || Object.prototype.toString.call(rawItems) !== '[object Array]' || rawItems.length < 1 || rawItems.length > 40) {
    return { ok: false, error: 'invalid_items', message: 'Your cart is empty or too large.' };
  }

  var sheet = getOnlineOrdersSheet_(ss);
  var H = onlineHeaderIndex_();
  var lastRow = sheet.getLastRow();
  var existing = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, ONLINE_COLS.length).getValues() : [];

  // 1) Duplicate submission (double click / retry after network loss) → return the SAME order.
  for (var e = existing.length - 1; e >= 0; e--) {
    if (String(existing[e][H['Client Token']]) === token) {
      return {
        ok: true, duplicate: true,
        orderId: String(existing[e][H['Order ID']]),
        status: String(existing[e][H['Order Status']]),
        subtotal: toNum_(existing[e][H['Subtotal']]),
        deliveryCharge: toNum_(existing[e][H['Delivery Charge']]),
        discountPercent: toNum_(existing[e][H['Discount %']]),
        discountAmount: toNum_(existing[e][H['Discount Amount']]),
        claimCode: String(existing[e][H['Claim Code']] || ''),
        total: toNum_(existing[e][H['Total']])
      };
    }
  }

  // 2) Basic abuse limit: max 3 still-pending orders per phone (or 5 per table) within 15 minutes.
  var nowMs = new Date().getTime();
  var samePhonePending = 0;
  var limitN = type === 'Dine In' ? 5 : 3;
  for (var q = existing.length - 1; q >= 0 && q >= existing.length - 200; q--) {
    var same = type === 'Dine In'
      ? (String(existing[q][H['Table']]) === table && String(existing[q][H['Order Type']]) === 'Dine In')
      : (String(existing[q][H['Customer Phone']]) === phone);
    if (same && String(existing[q][H['Order Status']]) === 'Pending') {
      var t = Date.parse(String(existing[q][H['Order Date']]));
      if (!isNaN(t) && nowMs - t < 15 * 60 * 1000) samePhonePending++;
    }
  }
  if (samePhonePending >= limitN) {
    return { ok: false, error: 'too_many_orders', message: 'You already have several orders awaiting confirmation. Please wait for the restaurant to respond.' };
  }

  // 3) Re-price everything on the server (never trust prices from the browser).
  var menu = buildOnlineMenu_(ss, settings);
  var index = buildPriceIndex_(menu);
  var merged = {}, order = [];
  for (var i = 0; i < rawItems.length; i++) {
    var it = rawItems[i] || {};
    var qty = parseInt(it.qty, 10);
    if (!(qty >= 1 && qty <= 50)) return { ok: false, error: 'invalid_qty', message: 'Invalid quantity for an item.' };
    var found = index[menuLookupKey_(it.category, it.name, it.size)];
    if (!found) {
      return { ok: false, error: 'item_unavailable', message: '"' + cleanText_(it.name, 60) + '" is no longer available. Please refresh the menu.' };
    }
    var mk = menuLookupKey_(found.category, found.name, found.size);
    if (!merged[mk]) { merged[mk] = { category: found.category, name: found.name, size: found.size, type: found.type, price: found.price, qty: 0, isDeal: found.isDeal }; order.push(mk); }
    merged[mk].qty += qty;
    if (merged[mk].qty > 50) return { ok: false, error: 'invalid_qty', message: 'Maximum 50 of one item per order.' };
  }

  var items = order.map(function (k) { return merged[k]; });
  var subtotal = 0;
  items.forEach(function (x) { subtotal += x.price * x.qty; });
  var deliveryCharge = type === 'Delivery' ? toNum_(settings.DeliveryFee) : 0;

  // 3b) Validate & prepare optional Plinko daily discount claim code (never trust client %).
  var claimCode = String(p.claimCode || '').trim().toUpperCase().replace(/[^A-Z0-9\-]/g, '');
  var discountPercent = 0;
  var discountAmount = 0;
  var spinSheet = null;
  var spinRowIndex = -1;
  var spinH = null;
  if (claimCode) {
    var phoneNormForSpin = normalizeSpinPhone_(phone);
    if (phoneNormForSpin.length < 10 || phoneNormForSpin.length > 15) {
      return { ok: false, error: 'invalid_claim_code', message: 'Please enter the phone number you used to play the discount game.' };
    }
    var today = todayDateStr_(ss);
    spinSheet = getDailySpinsSheet_(ss);
    spinH = dailySpinHeaderIndex_();
    var spinLastRow = spinSheet.getLastRow();
    var matchedSpin = null;
    if (spinLastRow > 1) {
      var spinVals = spinSheet.getRange(2, 1, spinLastRow - 1, DAILY_SPINS_COLS.length).getValues();
      for (var sr = spinVals.length - 1; sr >= 0; sr--) {
        var sCode = String(spinVals[sr][spinH['Claim Code']] || '').trim().toUpperCase();
        if (sCode !== claimCode) continue;
        var sDateRaw = spinVals[sr][spinH['Spin Date']];
        var sDate = sDateRaw instanceof Date ? Utilities.formatDate(sDateRaw, ss.getSpreadsheetTimeZone() || 'Asia/Karachi', 'yyyy-MM-dd') : String(sDateRaw || '').trim();
        var sPhone = normalizeSpinPhone_(spinVals[sr][spinH['Phone']]);
        var sRed = String(spinVals[sr][spinH['Redeemed']] || '').trim().toLowerCase() === 'yes';
        if (sDate !== today) {
          return { ok: false, error: 'invalid_claim_code', message: 'This discount code has expired (valid for the day it was won).' };
        }
        if (sPhone !== phoneNormForSpin) {
          return { ok: false, error: 'invalid_claim_code', message: 'This discount code belongs to a different phone number.' };
        }
        if (sRed) {
          return { ok: false, error: 'invalid_claim_code', message: 'This discount code has already been used today.' };
        }
        matchedSpin = spinVals[sr];
        spinRowIndex = sr + 2;
        break;
      }
    }
    if (!matchedSpin) {
      return { ok: false, error: 'invalid_claim_code', message: 'Discount code not found. Please play today\'s game first.' };
    }
    discountPercent = toNum_(matchedSpin[spinH['Discount %']]);
    if (discountPercent < 0 || discountPercent > 50) discountPercent = 0;
    discountAmount = Math.round(subtotal * discountPercent / 100);
  }

  var total = Math.max(0, subtotal - discountAmount) + deliveryCharge;

  var minOrder = toNum_(settings.MinOrder);
  if (type !== 'Dine In' && minOrder > 0 && subtotal < minOrder) {
    return { ok: false, error: 'min_order', message: 'Minimum order is Rs. ' + minOrder + '.' };
  }

  // The total the customer saw must match the server's total.
  if (p.clientTotal != null && Math.abs(toNum_(p.clientTotal) - total) > 0.5) {
    return { ok: false, error: 'price_changed', message: 'Prices or discount changed. Please review your order and submit again.', total: total };
  }

  // 4) Unique, readable order ID: ON-YYMMDD-0001 (counter kept in Script Properties).
  var props = getScriptProps_();
  var tz = ss.getSpreadsheetTimeZone() || 'Asia/Karachi';
  var ymd = Utilities.formatDate(new Date(), tz, 'yyMMdd');
  var seqKey = 'ONLINE_SEQ_' + ymd;
  var seq = (parseInt(props.getProperty(seqKey) || '0', 10) || 0) + 1;
  props.setProperty(seqKey, String(seq));
  if (seq === 1) {   // first order of the day → drop old daily counters
    try {
      var all = props.getKeys();
      for (var pk = 0; pk < all.length; pk++) {
        if (all[pk].indexOf('ONLINE_SEQ_') === 0 && all[pk] !== seqKey) props.deleteProperty(all[pk]);
      }
    } catch (e2) {}
  }
  var orderId = 'ON-' + ymd + '-' + ('0000' + seq).slice(-4);

  var nowIso = new Date().toISOString();
  var rev = nextOnlineRev_();
  var finalNotes = notes;
  if (claimCode && discountPercent > 0) {
    var discTag = '[Plinko ' + discountPercent + '% OFF · ' + claimCode + ': -Rs. ' + discountAmount + ']';
    finalNotes = finalNotes ? (finalNotes + '\n' + discTag) : discTag;
  }

  var row = new Array(ONLINE_COLS.length);
  for (var c = 0; c < row.length; c++) row[c] = '';
  row[H['Order ID']] = orderId;
  row[H['Order Date']] = nowIso;
  row[H['Customer Name']] = name;
  row[H['Customer Phone']] = phone;
  row[H['Order Type']] = type;
  row[H['Delivery Address']] = address;
  row[H['Items']] = items.map(function (x) { return x.qty + ' x ' + x.name + (x.size ? ' (' + x.size + ')' : ''); }).join('\n');
  row[H['Item Quantities']] = items.map(function (x) { return x.qty; }).join(', ');
  row[H['Item Prices']] = items.map(function (x) { return x.price; }).join(', ');
  row[H['Subtotal']] = String(subtotal);
  row[H['Delivery Charge']] = String(deliveryCharge);
  row[H['Total']] = String(total);
  row[H['Special Instructions']] = finalNotes;
  row[H['Order Status']] = 'Pending';
  row[H['Payment Status']] = 'Pending';
  row[H['Source']] = 'ONLINE';
  row[H['Client Token']] = token;
  row[H['Table']] = table;
  row[H['Rev']] = String(rev);
  row[H['Updated At']] = nowIso;
  row[H['Items JSON']] = JSON.stringify(items);
  row[H['Discount %']] = discountPercent > 0 ? String(discountPercent) : '0';
  row[H['Discount Amount']] = discountAmount > 0 ? String(discountAmount) : '0';
  row[H['Claim Code']] = claimCode || '';

  sheet.appendRow(row);
  if (spinSheet && spinRowIndex > 1 && spinH) {
    spinSheet.getRange(spinRowIndex, spinH['Redeemed'] + 1).setValue('Yes');
    spinSheet.getRange(spinRowIndex, spinH['Order ID'] + 1).setValue(orderId);
  }
  try { CacheService.getScriptCache().remove('online_menu_v1'); } catch (e3) {}

  return {
    ok: true,
    orderId: orderId,
    status: 'Pending',
    subtotal: subtotal,
    deliveryCharge: deliveryCharge,
    discountPercent: discountPercent,
    discountAmount: discountAmount,
    claimCode: claimCode || '',
    total: total
  };
}

// ── Row → object (for the POS) ───────────────────────────────────────────────
function onlineRowToObject_(row, H) {
  function str(k) {
    var v = row[H[k]];
    if (v instanceof Date) return v.toISOString();
    return String(v == null ? '' : v);
  }
  var items = [];
  try { items = JSON.parse(str('Items JSON') || '[]'); } catch (e) { items = []; }
  return {
    id: str('Order ID'),
    date: str('Order Date'),
    customer: str('Customer Name'),
    phone: str('Customer Phone'),
    type: str('Order Type'),
    address: str('Delivery Address'),
    items: items,
    subtotal: toNum_(str('Subtotal')),
    deliveryCharge: toNum_(str('Delivery Charge')),
    discountPercent: toNum_(str('Discount %')),
    discountAmount: toNum_(str('Discount Amount')),
    claimCode: str('Claim Code'),
    total: toNum_(str('Total')),
    notes: str('Special Instructions'),
    status: str('Order Status'),
    paymentStatus: str('Payment Status'),
    confirmedAt: str('Confirmation Time'),
    rejectedAt: str('Rejection Time'),
    posOrderId: str('POS Order ID'),
    handledBy: str('Handled By'),
    table: str('Table'),
    rev: toNum_(str('Rev')),
    updatedAt: str('Updated At')
  };
}

// ── GET ?action=onlinePoll&key=..&since=N (private, no lock, read-only) ─────
// since = last revision the POS has seen. Nothing changed → tiny response, sheet not read.
function handleOnlinePoll_(ss, params) {
  var since = parseInt(params.since || '0', 10) || 0;
  var includeRecent = String(params.includeRecent || '') === '1';
  var revNow = currentOnlineRev_();     // read BEFORE the sheet → at-least-once delivery
  if (!includeRecent && since > 0 && since === revNow) {
    return { ok: true, unchanged: true, rev: revNow, serverTime: new Date().toISOString() };
  }
  var sheet = ss.getSheetByName(ONLINE_ORDERS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, rev: revNow, orders: [], recent: [], serverTime: new Date().toISOString() };

  var H = onlineHeaderIndex_();
  var n = sheet.getLastRow() - 1;
  var revCol = sheet.getRange(2, H['Rev'] + 1, n, 1).getValues();
  var statusCol = sheet.getRange(2, H['Order Status'] + 1, n, 1).getValues();
  var wanted = [];
  for (var i = 0; i < n; i++) {
    var rev = toNum_(revCol[i][0]);
    var st = String(statusCol[i][0] || '');
    if (since <= 0) { if (st === 'Pending') wanted.push(i + 2); }
    else if (rev > since) wanted.push(i + 2);
  }
  if (wanted.length > 100) wanted = wanted.slice(wanted.length - 100);

  var orders = [];
  for (var w = 0; w < wanted.length; w++) {
    var rowVals = sheet.getRange(wanted[w], 1, 1, ONLINE_COLS.length).getValues()[0];
    orders.push(onlineRowToObject_(rowVals, H));
  }

  var recent = [];
  if (includeRecent) {
    var startRow = Math.max(2, sheet.getLastRow() - 39);
    var countRows = sheet.getLastRow() - startRow + 1;
    var recentVals = sheet.getRange(startRow, 1, countRows, ONLINE_COLS.length).getValues();
    for (var r = recentVals.length - 1; r >= 0; r--) {
      recent.push(onlineRowToObject_(recentVals[r], H));
    }
  }

  var resp = { ok: true, rev: revNow, orders: orders, serverTime: new Date().toISOString() };
  if (includeRecent) resp.recent = recent;
  return resp;
}

// ── POST action=onlineOrderUpdate (private) ──────────────────────────────────
// payload: { orderId, status: 'Confirmed'|'Rejected', device, actor, posOrderId?, reason? }
// Only a Pending order can change state. Whoever changes it first wins; a second
// terminal gets transitioned:false and must NOT add / print the order again.
function handleOnlineOrderUpdate_(ss, p) {
  p = p || {};
  var orderId = String(p.orderId || '').trim();
  var target = String(p.status || '').trim();
  if (!orderId) return { ok: false, error: 'missing_order_id' };
  if (target !== 'Confirmed' && target !== 'Rejected') return { ok: false, error: 'invalid_status', message: 'status must be Confirmed or Rejected' };
  var device = cleanText_(p.device || '', 80);

  var sheet = ss.getSheetByName(ONLINE_ORDERS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'order_not_found' };
  var H = onlineHeaderIndex_();
  var n = sheet.getLastRow() - 1;
  var ids = sheet.getRange(2, H['Order ID'] + 1, n, 1).getValues();
  var rowIndex = -1;
  for (var i = 0; i < n; i++) {
    if (String(ids[i][0]).trim() === orderId) { rowIndex = i + 2; break; }
  }
  if (rowIndex < 0) return { ok: false, error: 'order_not_found' };

  var rowVals = sheet.getRange(rowIndex, 1, 1, ONLINE_COLS.length).getValues()[0];
  var current = String(rowVals[H['Order Status']] || '');
  var handledBy = String(rowVals[H['Handled By']] || '');
  var nowIso = new Date().toISOString();

  if (current !== 'Pending') {
    // Idempotent replay: same device repeating the same decision (e.g. lost response).
    if (current === target && device && handledBy === device) {
      var posId = String(rowVals[H['POS Order ID']] || '');
      if (target === 'Confirmed' && !posId && p.posOrderId) {
        sheet.getRange(rowIndex, H['POS Order ID'] + 1).setValue(cleanText_(p.posOrderId, 40));
        var revB = nextOnlineRev_();
        sheet.getRange(rowIndex, H['Rev'] + 1).setValue(String(revB));
        sheet.getRange(rowIndex, H['Updated At'] + 1).setValue(nowIso);
        posId = cleanText_(p.posOrderId, 40);
      }
      return { ok: true, transitioned: true, replay: true, orderId: orderId, status: current, posOrderId: posId,
               confirmedAt: String(rowVals[H['Confirmation Time']] || ''), rejectedAt: String(rowVals[H['Rejection Time']] || '') };
    }
    return { ok: true, transitioned: false, orderId: orderId, status: current, handledBy: handledBy,
             posOrderId: String(rowVals[H['POS Order ID']] || '') };
  }

  var rev = nextOnlineRev_();
  sheet.getRange(rowIndex, H['Order Status'] + 1).setValue(target);
  if (target === 'Confirmed') {
    sheet.getRange(rowIndex, H['Confirmation Time'] + 1).setValue(nowIso);
    if (p.posOrderId) sheet.getRange(rowIndex, H['POS Order ID'] + 1).setValue(cleanText_(p.posOrderId, 40));
    // Payment Status intentionally stays "Pending".
  } else {
    sheet.getRange(rowIndex, H['Rejection Time'] + 1).setValue(nowIso);
  }
  sheet.getRange(rowIndex, H['Handled By'] + 1).setValue(device || cleanText_(p.actor || 'POS', 80));
  sheet.getRange(rowIndex, H['Rev'] + 1).setValue(String(rev));
  sheet.getRange(rowIndex, H['Updated At'] + 1).setValue(nowIso);

  return { ok: true, transitioned: true, orderId: orderId, status: target, rev: rev,
           confirmedAt: target === 'Confirmed' ? nowIso : '', rejectedAt: target === 'Rejected' ? nowIso : '' };
}

// ── ONE-TIME SETUP — run from the Apps Script editor (select function → ▶ Run) ──
function setupOnlineOrdering() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  getOnlineOrdersSheet_(ss);
  getOnlineSettingsSheet_(ss);
  getOnlineDealsSheet_(ss);
  getDailySpinsSheet_(ss);

  // Make sure the existing "Orders" sheet has the 3 extra columns used for ONLINE orders.
  try {
    var o = ss.getSheetByName('Orders');
    if (o) {
      o.getRange(1, 1, 1, SCHEMAS.Orders.length).setValues([SCHEMAS.Orders]);
      o.getRange(1, 1, 1, SCHEMAS.Orders.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    }
  } catch (e) {}

  var props = getScriptProps_();
  var key = props.getProperty('POS_API_KEY');
  var created = false;
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('POS_API_KEY', key);
    created = true;
  }
  props.setProperty('LEGACY_LOCK', '1');

  Logger.log('════════════════════════════════════════════════════════');
  Logger.log('ONLINE ORDERING IS SET UP.');
  Logger.log(created ? 'A new POS API key was created.' : 'Your existing POS API key is unchanged.');
  Logger.log('POS API KEY (paste into POS → Settings → Online Ordering):');
  Logger.log(key);
  Logger.log('The Blogger page does NOT need this key. Never put it in the Blogger page.');
  Logger.log('════════════════════════════════════════════════════════');
  return key;
}

// Shows the current key again (Run → View → Logs).
function showOnlineApiKey() {
  var key = getScriptProps_().getProperty('POS_API_KEY') || '(none yet — run setupOnlineOrdering first)';
  Logger.log('POS API KEY: ' + key);
  return key;
}

// Use if you think the key leaked. Then paste the new key into every POS.
function rotateOnlineApiKey() {
  var key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  getScriptProps_().setProperty('POS_API_KEY', key);
  getScriptProps_().setProperty('LEGACY_LOCK', '1');
  Logger.log('NEW POS API KEY: ' + key);
  return key;
}

/* ══════════════════════════════════════════════════════════════════════════════
 * OWNER MOBILE DASHBOARD (owner-dashboard.html → Google Apps Script)
 * Read-only executive overview + safe remote controls (NO POS billing).
 * Protected by POS_API_KEY whenever LEGACY_LOCK = 1.
 * ══════════════════════════════════════════════════════════════════════════════ */

function ownerDateKey_(val, tz) {
  if (val == null || val === '') return '';
  if (val instanceof Date) {
    try { return Utilities.formatDate(val, tz, 'yyyy-MM-dd'); } catch (e) { return ''; }
  }
  var s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
  var ms = Date.parse(s);
  if (!isNaN(ms)) {
    try { return Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'); } catch (e2) {}
  }
  return '';
}

function ownerShiftDateKey_(ymd, deltaDays, tz) {
  var parts = ymd.split('-');
  var dt = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return Utilities.formatDate(dt, tz, 'yyyy-MM-dd');
}

function ownerMonthKey_(ymd) {
  return String(ymd || '').substring(0, 7);
}

function ownerStr_(val) {
  if (val instanceof Date) return val.toISOString();
  return String(val == null ? '' : val).trim();
}

function upsertOnlineSetting_(ss, key, value) {
  var sheet = getOnlineSettingsSheet_(ss);
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === key) {
        sheet.getRange(i + 2, 2).setValue(String(value));
        return;
      }
    }
  }
  sheet.appendRow([key, String(value)]);
}

function handleOwnerSettingUpdate_(ss, p) {
  p = p || {};
  var allowed = {
    'OrdersOpen': true,
    'DineInEnabled': true,
    'PlinkoEnabled': true,
    'ShowDeals': true,
    'DeliveryFee': true,
    'MinOrder': true,
    'ClosedMessage': true,
    'PlinkoWeights': true
  };
  var updates = p.settings && typeof p.settings === 'object' ? p.settings : {};
  if (p.key && p.value !== undefined) updates[String(p.key)] = p.value;

  var applied = {};
  Object.keys(updates).forEach(function (k) {
    if (!allowed[k]) return;
    var val = updates[k];
    if (k === 'OrdersOpen' || k === 'DineInEnabled' || k === 'PlinkoEnabled' || k === 'ShowDeals') {
      val = String(val).toLowerCase() === 'no' || val === false || String(val) === 'false' ? 'No' : 'Yes';
    } else if (k === 'DeliveryFee' || k === 'MinOrder') {
      var n = Math.max(0, Math.round(toNum_(val)));
      val = String(n);
    } else if (k === 'ClosedMessage') {
      val = cleanText_(val, 220);
    } else if (k === 'PlinkoWeights') {
      var w = parsePlinkoWeights_(val);
      val = w.map(function (x) { return String(Math.max(0, Number(x) || 0)); }).join(',');
    }
    upsertOnlineSetting_(ss, k, val);
    applied[k] = val;
  });

  try { CacheService.getScriptCache().remove('online_menu_v1'); } catch (e) {}
  return { ok: true, applied: applied, onlineSettings: readOnlineSettings_(ss) };
}

function handleOwnerDashboard_(ss, params) {
  params = params || {};
  var tz = ss.getSpreadsheetTimeZone() || 'Asia/Karachi';
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var range = String(params.range || 'today').toLowerCase();

  var startDate = today;
  var endDate = today;
  if (range === 'yesterday') {
    startDate = ownerShiftDateKey_(today, -1, tz);
    endDate = startDate;
  } else if (range === '7d') {
    startDate = ownerShiftDateKey_(today, -6, tz);
  } else if (range === '30d') {
    startDate = ownerShiftDateKey_(today, -29, tz);
  } else if (range === 'month') {
    startDate = today.substring(0, 8) + '01';
  } else {
    range = 'today';
  }
  function inRange(dk) {
    return !!dk && dk >= startDate && dk <= endDate;
  }

  var onlineSettings = readOnlineSettings_(ss);

  // ── Last 7-day trend buckets ──────────────────────────────
  var seriesKeys = [];
  var seriesMap = {};
  for (var d = -6; d <= 0; d++) {
    var kDay = ownerShiftDateKey_(today, d, tz);
    var dayParts = kDay.split('-');
    seriesKeys.push(kDay);
    seriesMap[kDay] = { date: kDay, label: dayParts[2] + '/' + dayParts[1], sales: 0, expenses: 0, orders: 0 };
  }

  // ── Orders aggregation ────────────────────────────────────
  var ordersRows = readSheetRows(ss, 'Orders');
  var summary = {
    totalOrders: 0,
    grossSales: 0,
    totalPaid: 0,
    totalPending: 0,
    avgOrderValue: 0,
    totalDiscount: 0,
    loyaltyDiscount: 0,
    deliveryCharges: 0,
    cancelledCount: 0,
    cancelledAmount: 0,
    deletedCount: 0,
    deletedAmount: 0,
    totalExpenses: 0,
    netAfterExpenses: 0,
    totalSalaries: 0,
    netAfterSalaries: 0,
    cashSales: 0,
    cardSales: 0,
    onlinePaySales: 0,
    dineInCount: 0,
    dineInSales: 0,
    takeAwayCount: 0,
    takeAwaySales: 0,
    deliveryCount: 0,
    deliverySales: 0,
    onlinePendingCount: 0
  };
  var itemMap = {};
  var periodOrders = [];

  for (var oi = 0; oi < ordersRows.length; oi++) {
    var o = ordersRows[oi];
    var oDate = ownerDateKey_(o.Timestamp, tz);
    var status = String(o.Status || '').trim().toLowerCase();
    var total = toNum_(o.Total);
    var isCancelled = (status === 'cancelled' || status === 'canceled' || status === 'refunded');

    if (seriesMap[oDate] && !isCancelled) {
      seriesMap[oDate].sales += total;
      seriesMap[oDate].orders += 1;
    }

    if (!inRange(oDate)) continue;

    if (isCancelled) {
      summary.cancelledCount += 1;
      summary.cancelledAmount += total;
    } else {
      summary.totalOrders += 1;
      summary.grossSales += total;
      var paid = toNum_(o.Paid);
      summary.totalPaid += paid;
      summary.totalPending += Math.max(0, total - paid);
      summary.totalDiscount += toNum_(o.Discount);
      summary.loyaltyDiscount += toNum_(o.LoyaltyDiscount);
      summary.deliveryCharges += toNum_(o.DeliveryCharge);

      var pm = String(o.PaymentMethod || '').trim().toLowerCase();
      var payAmt = paid > 0 ? paid : total;
      if (pm.indexOf('card') >= 0) summary.cardSales += payAmt;
      else if (pm.indexOf('online') >= 0 || pm.indexOf('jazz') >= 0 || pm.indexOf('easy') >= 0 || pm.indexOf('bank') >= 0 || pm.indexOf('transfer') >= 0) summary.onlinePaySales += payAmt;
      else summary.cashSales += payAmt;

      var ot = String(o.OrderType || '').trim().toLowerCase().replace(/[^a-z]/g, '');
      if (ot === 'dinein') { summary.dineInCount += 1; summary.dineInSales += total; }
      else if (ot === 'delivery') { summary.deliveryCount += 1; summary.deliverySales += total; }
      else { summary.takeAwayCount += 1; summary.takeAwaySales += total; }

      try {
        var parsedItems = typeof o.Items === 'string' ? JSON.parse(o.Items || '[]') : (Array.isArray(o.Items) ? o.Items : []);
        for (var ii = 0; ii < parsedItems.length; ii++) {
          var it = parsedItems[ii] || {};
          var iName = String(it.name || it.n || '').trim();
          if (!iName) continue;
          var iSize = String(it.size || it.s || '').trim();
          var fullKey = iSize ? (iName + ' (' + iSize + ')') : iName;
          var qty = Math.max(1, toNum_(it.qty || it.quantity || 1));
          var price = toNum_(it.price || it.p || 0);
          if (!itemMap[fullKey]) itemMap[fullKey] = { name: fullKey, qty: 0, revenue: 0 };
          itemMap[fullKey].qty += qty;
          itemMap[fullKey].revenue += price * qty;
        }
      } catch (eItems) {}
    }

    periodOrders.push({
      id: ownerStr_(o.ID),
      timestamp: ownerStr_(o.Timestamp),
      date: oDate,
      customer: ownerStr_(o.Customer || 'Walk-in'),
      phone: ownerStr_(o.Phone),
      orderType: ownerStr_(o.OrderType),
      tableId: ownerStr_(o.TableId),
      subtotal: toNum_(o.Subtotal),
      discount: toNum_(o.Discount),
      loyaltyDiscount: toNum_(o.LoyaltyDiscount),
      deliveryCharge: toNum_(o.DeliveryCharge),
      total: total,
      paid: toNum_(o.Paid),
      paymentMethod: ownerStr_(o.PaymentMethod),
      status: ownerStr_(o.Status || 'pending'),
      source: ownerStr_(o.Source),
      createdBy: ownerStr_(o.CreatedBy),
      notes: ownerStr_(o.Notes),
      vipCard: ownerStr_(o.VipCard),
      itemsSummary: (function (raw) {
        try {
          var arr = typeof raw === 'string' ? JSON.parse(raw || '[]') : (Array.isArray(raw) ? raw : []);
          return arr.map(function (x) {
            return (x.qty || x.quantity || 1) + 'x ' + (x.name || x.n || 'Item') + ((x.size || x.s) ? ' (' + (x.size || x.s) + ')' : '');
          }).join(', ');
        } catch (e) { return String(raw || '').substring(0, 120); }
      })(o.Items)
    });
  }

  periodOrders.sort(function (a, b) { return b.timestamp.localeCompare(a.timestamp); });
  if (summary.totalOrders > 0) summary.avgOrderValue = Math.round(summary.grossSales / summary.totalOrders);

  var topItems = Object.keys(itemMap).map(function (k) { return itemMap[k]; });
  topItems.sort(function (a, b) { return b.revenue - a.revenue; });
  topItems = topItems.slice(0, 12);

  // ── Deleted Orders audit ──────────────────────────────────
  var delRows = readSheetRows(ss, 'DeletedOrders');
  var deletedOrders = [];
  for (var di = delRows.length - 1; di >= 0; di--) {
    var dr = delRows[di];
    var dd = ownerDateKey_(dr.DeletedAt, tz);
    if (inRange(dd)) {
      summary.deletedCount += 1;
      summary.deletedAmount += toNum_(dr.Total);
    }
    if (deletedOrders.length < 50) {
      deletedOrders.push({
        orderId: ownerStr_(dr.OrderID),
        deletedAt: ownerStr_(dr.DeletedAt),
        deletedBy: ownerStr_(dr.DeletedBy),
        role: ownerStr_(dr.DeletedByRole),
        reason: ownerStr_(dr.Reason),
        originalStatus: ownerStr_(dr.OriginalStatus),
        customer: ownerStr_(dr.Customer),
        orderType: ownerStr_(dr.OrderType),
        total: toNum_(dr.Total),
        paid: toNum_(dr.Paid)
      });
    }
  }

  // ── Expenses ──────────────────────────────────────────────
  var expRows = readSheetRows(ss, 'Expenses');
  var expCatMap = {};
  var periodExpenses = [];
  for (var ei = 0; ei < expRows.length; ei++) {
    var ex = expRows[ei];
    var ed = ownerDateKey_(ex.Date, tz);
    var eAmt = toNum_(ex.Amount);
    if (seriesMap[ed]) seriesMap[ed].expenses += eAmt;
    if (!inRange(ed)) continue;
    summary.totalExpenses += eAmt;
    var cat = ownerStr_(ex.Category || 'General') || 'General';
    if (!expCatMap[cat]) expCatMap[cat] = { category: cat, amount: 0, count: 0 };
    expCatMap[cat].amount += eAmt;
    expCatMap[cat].count += 1;
    periodExpenses.push({
      date: ed,
      time: ownerStr_(ex.Time),
      description: ownerStr_(ex.Description),
      category: cat,
      amount: eAmt,
      shiftId: ownerStr_(ex.ShiftID),
      shiftNumber: ownerStr_(ex.ShiftNumber),
      addedBy: ownerStr_(ex.AddedBy)
    });
  }
  periodExpenses.sort(function (a, b) { return (b.date + ' ' + b.time).localeCompare(a.date + ' ' + a.time); });
  var expenseByCategory = Object.keys(expCatMap).map(function (k) { return expCatMap[k]; });
  expenseByCategory.sort(function (a, b) { return b.amount - a.amount; });

  // ── Salaries & Advances ───────────────────────────────────
  var thisMonth = ownerMonthKey_(today);
  var salRows = readSheetRows(ss, 'Salaries');
  var salariesList = [];
  var monthSalTotal = 0;
  for (var si = salRows.length - 1; si >= 0; si--) {
    var sal = salRows[si];
    var sMonth = ownerStr_(sal.Month);
    var sDate = ownerDateKey_(sal.Timestamp, tz);
    var net = toNum_(sal.Net);
    if (range === 'month' ? sMonth === thisMonth : inRange(sDate)) {
      summary.totalSalaries += net;
    }
    if (sMonth === thisMonth) monthSalTotal += net;
    if (salariesList.length < 50) {
      salariesList.push({
        id: ownerStr_(sal.ID),
        empName: ownerStr_(sal.EmpName),
        role: ownerStr_(sal.EmpRole),
        month: sMonth,
        base: toNum_(sal.Base),
        bonus: toNum_(sal.Bonus),
        deduction: toNum_(sal.Deduction),
        advance: toNum_(sal.Advance),
        net: net,
        method: ownerStr_(sal.Method),
        timestamp: ownerStr_(sal.Timestamp)
      });
    }
  }

  summary.netAfterExpenses = summary.grossSales - summary.totalExpenses;
  summary.netAfterSalaries = summary.grossSales - summary.totalExpenses - summary.totalSalaries;

  var advRows = readSheetRows(ss, 'Advances');
  var advancesList = [];
  var unpaidAdvancesTotal = 0;
  for (var ai = advRows.length - 1; ai >= 0; ai--) {
    var adv = advRows[ai];
    var deducted = String(adv.Deducted || '').trim().toLowerCase() === 'true' || String(adv.Deducted || '').trim().toLowerCase() === 'yes';
    var aAmt = toNum_(adv.Amount);
    if (!deducted) unpaidAdvancesTotal += aAmt;
    if (advancesList.length < 40) {
      advancesList.push({
        id: ownerStr_(adv.ID),
        empId: ownerStr_(adv.EmpID),
        amount: aAmt,
        date: ownerDateKey_(adv.Date, tz) || ownerStr_(adv.Date),
        reason: ownerStr_(adv.Reason),
        deducted: deducted
      });
    }
  }

  // ── Inventory ─────────────────────────────────────────────
  var invRows = readSheetRows(ss, 'Inventory');
  var inventory = [];
  var lowStockCount = 0;
  for (var vi = 0; vi < invRows.length; vi++) {
    var iv = invRows[vi];
    var stock = toNum_(iv.Stock);
    var minStock = toNum_(iv.Min);
    var isLow = minStock > 0 ? stock <= minStock : stock <= 0;
    if (isLow) lowStockCount += 1;
    inventory.push({
      id: ownerStr_(iv.ID),
      name: ownerStr_(iv.Name),
      unit: ownerStr_(iv.Unit),
      stock: stock,
      min: minStock,
      isLow: isLow,
      lastAdded: ownerStr_(iv.LastAdded)
    });
  }
  inventory.sort(function (a, b) {
    if (a.isLow !== b.isLow) return a.isLow ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  // ── Staff & Today Attendance ──────────────────────────────
  var attRows = readSheetRows(ss, 'Attendance');
  var todayAtt = {};
  for (var ti = 0; ti < attRows.length; ti++) {
    var at = attRows[ti];
    var ad = ownerDateKey_(at.Date, tz);
    if (ad === today) todayAtt[ownerStr_(at.EmployeeID)] = ownerStr_(at.Status);
  }
  var empRows = readSheetRows(ss, 'Employees');
  var employees = [];
  var attSummary = { present: 0, absent: 0, leave: 0, unmarked: 0, total: 0 };
  for (var mi = 0; mi < empRows.length; mi++) {
    var em = empRows[mi];
    var eId = ownerStr_(em.ID);
    var eSt = ownerStr_(em.Status || 'Active');
    var aStatus = todayAtt[eId] || '';
    var aLow = aStatus.toLowerCase();
    if (eSt.toLowerCase() !== 'inactive') {
      attSummary.total += 1;
      if (aLow === 'present' || aLow === 'p') attSummary.present += 1;
      else if (aLow === 'absent' || aLow === 'a') attSummary.absent += 1;
      else if (aLow === 'leave' || aLow === 'l') attSummary.leave += 1;
      else attSummary.unmarked += 1;
    }
    employees.push({
      id: eId,
      name: ownerStr_(em.Name),
      role: ownerStr_(em.Role),
      phone: ownerStr_(em.Phone),
      salary: toNum_(em.Salary),
      status: eSt,
      todayAttendance: aStatus || 'Unmarked'
    });
  }

  // ── Customers (Top 40 by spend) ───────────────────────────
  var custRows = readSheetRows(ss, 'Customers');
  var customers = custRows.map(function (c) {
    return {
      name: ownerStr_(c.Name),
      phone: ownerStr_(c.Phone),
      tier: ownerStr_(c.Tier || 'Standard'),
      points: toNum_(c.Points),
      visits: toNum_(c.Visits),
      totalSpent: toNum_(c.TotalSpent),
      lastVisit: ownerStr_(c.LastVisit)
    };
  });
  customers.sort(function (a, b) { return b.totalSpent - a.totalSpent; });
  customers = customers.slice(0, 40);

  // ── Online Orders ─────────────────────────────────────────
  var onlineRows = [];
  var onlineSheet = ss.getSheetByName(ONLINE_ORDERS_SHEET);
  if (onlineSheet && onlineSheet.getLastRow() > 1) {
    var OH = onlineHeaderIndex_();
    var oLast = onlineSheet.getLastRow();
    var oStart = Math.max(2, oLast - 99);
    var oVals = onlineSheet.getRange(oStart, 1, oLast - oStart + 1, Math.min(onlineSheet.getLastColumn(), ONLINE_COLS.length)).getValues();
    for (var or = oVals.length - 1; or >= 0; or--) {
      var obj = onlineRowToObject_(oVals[or], OH);
      if (obj.status === 'Pending') summary.onlinePendingCount += 1;
      onlineRows.push(obj);
    }
  }
  onlineRows.sort(function (a, b) {
    var ap = a.status === 'Pending' ? 0 : 1;
    var bp = b.status === 'Pending' ? 0 : 1;
    if (ap !== bp) return ap - bp;
    return String(b.date || '').localeCompare(String(a.date || ''));
  });
  onlineRows = onlineRows.slice(0, 50);

  // ── Plinko Daily Spins analytics ──────────────────────────
  var plinko = {
    enabled: String(onlineSettings.PlinkoEnabled || 'Yes').trim().toLowerCase() !== 'no',
    slots: PLINKO_SLOTS,
    weights: parsePlinkoWeights_(onlineSettings.PlinkoWeights),
    todaySpins: 0,
    periodSpins: 0,
    redeemedCount: 0,
    unusedCount: 0,
    slotCounts: PLINKO_SLOTS.map(function () { return 0; }),
    recentSpins: []
  };
  var spinSheet = ss.getSheetByName(DAILY_SPINS_SHEET);
  if (spinSheet && spinSheet.getLastRow() > 1) {
    var SH = dailySpinHeaderIndex_();
    var sVals = spinSheet.getRange(2, 1, spinSheet.getLastRow() - 1, DAILY_SPINS_COLS.length).getValues();
    for (var spI = sVals.length - 1; spI >= 0; spI--) {
      var spObj = spinRowToObject_(sVals[spI], SH);
      var spDate = ownerDateKey_(spObj.spinDate, tz) || spObj.spinDate;
      if (spDate === today) plinko.todaySpins += 1;
      if (inRange(spDate)) {
        plinko.periodSpins += 1;
        if (spObj.isRedeemed) plinko.redeemedCount += 1;
        else plinko.unusedCount += 1;
        if (spObj.slotIndex >= 0 && spObj.slotIndex < plinko.slotCounts.length) {
          plinko.slotCounts[spObj.slotIndex] += 1;
        }
      }
      if (plinko.recentSpins.length < 50) {
        plinko.recentSpins.push(spObj);
      }
    }
  }

  // ── Shifts & Audit Log ────────────────────────────────────
  var shiftRows = readSheetRows(ss, 'Shifts');
  var shifts = shiftRows.slice(-15).reverse().map(function (sh) {
    return {
      number: ownerStr_(sh.Number || sh.ID),
      startTime: ownerStr_(sh.StartTime),
      endTime: ownerStr_(sh.EndTime),
      status: ownerStr_(sh.Status),
      totalOrders: toNum_(sh.TotalOrders),
      totalSales: toNum_(sh.TotalSales),
      totalPaid: toNum_(sh.TotalPaid),
      totalPending: toNum_(sh.TotalPending),
      cash: toNum_(sh.Cash),
      card: toNum_(sh.Card),
      online: toNum_(sh.Online)
    };
  });

  var auditRows = readSheetRows(ss, 'AuditLog');
  var auditLog = auditRows.slice(-50).reverse().map(function (al) {
    return {
      at: ownerStr_(al.At || al.ServerAt),
      orderId: ownerStr_(al.OrderID),
      actor: ownerStr_(al.ActorName),
      role: ownerStr_(al.ActorRole),
      action: ownerStr_(al.Action),
      reason: ownerStr_(al.Reason),
      details: ownerStr_(al.Details)
    };
  });

  // ── Separate Sweets / Cream Chaat summary ─────────────────
  var swOrdersRows = readSheetRows(ss, 'SweetsOrders');
  var swExpRows = readSheetRows(ss, 'SweetsExpenses');
  var swSummary = {
    totalOrders: 0,
    grossSales: 0,
    totalPaid: 0,
    totalPending: 0,
    totalDiscount: 0,
    totalExpenses: 0,
    netAfterExpenses: 0,
    cashSales: 0,
    cardSales: 0,
    onlinePaySales: 0
  };
  var swItemMap = {};
  var swPeriodOrders = [];
  var swPeriodExpenses = [];

  for (var swo = 0; swo < swOrdersRows.length; swo++) {
    var so = swOrdersRows[swo];
    var soDate = ownerDateKey_(so.Timestamp, tz);
    if (!inRange(soDate)) continue;
    var soSt = String(so.Status || '').trim().toLowerCase();
    var soTotal = toNum_(so.Total);
    var soPaid = toNum_(so.Paid);
    if (soSt !== 'cancelled' && soSt !== 'canceled') {
      swSummary.totalOrders += 1;
      swSummary.grossSales += soTotal;
      swSummary.totalPaid += soPaid;
      swSummary.totalPending += Math.max(0, soTotal - soPaid);
      swSummary.totalDiscount += toNum_(so.Discount);
      var spm = String(so.PaymentMethod || '').trim().toLowerCase();
      var spAmt = soPaid > 0 ? soPaid : soTotal;
      if (spm.indexOf('card') >= 0) swSummary.cardSales += spAmt;
      else if (spm.indexOf('online') >= 0 || spm.indexOf('jazz') >= 0 || spm.indexOf('easy') >= 0 || spm.indexOf('bank') >= 0) swSummary.onlinePaySales += spAmt;
      else swSummary.cashSales += spAmt;
      try {
        var spArr = typeof so.Items === 'string' ? JSON.parse(so.Items || '[]') : (Array.isArray(so.Items) ? so.Items : []);
        for (var spj = 0; spj < spArr.length; spj++) {
          var sit = spArr[spj] || {};
          var sName = String(sit.name || '').trim();
          if (!sName) continue;
          var sSize = String(sit.size || '').trim();
          var sKey = sSize ? (sName + ' (' + sSize + ')') : sName;
          var sQty = Math.max(1, toNum_(sit.qty || 1));
          var sPrice = toNum_(sit.price || 0);
          if (!swItemMap[sKey]) swItemMap[sKey] = { name: sKey, qty: 0, revenue: 0 };
          swItemMap[sKey].qty += sQty;
          swItemMap[sKey].revenue += sPrice * sQty;
        }
      } catch (eSwI) {}
    }
    swPeriodOrders.push({
      id: ownerStr_(so.ID),
      timestamp: ownerStr_(so.Timestamp),
      date: soDate,
      customer: ownerStr_(so.Customer || 'Walk-in'),
      phone: ownerStr_(so.Phone),
      orderType: ownerStr_(so.OrderType || 'Take Away'),
      total: soTotal,
      paid: soPaid,
      paymentMethod: ownerStr_(so.PaymentMethod || 'Cash'),
      status: ownerStr_(so.Status || 'paid'),
      notes: ownerStr_(so.Notes),
      itemsSummary: (function (raw) {
        try {
          var a = typeof raw === 'string' ? JSON.parse(raw || '[]') : (Array.isArray(raw) ? raw : []);
          return a.map(function (x) { return (x.qty || 1) + 'x ' + (x.name || 'Item') + (x.size ? ' (' + x.size + ')' : ''); }).join(', ');
        } catch (e) { return ''; }
      })(so.Items)
    });
  }
  swPeriodOrders.sort(function (a, b) { return b.timestamp.localeCompare(a.timestamp); });

  for (var swe = 0; swe < swExpRows.length; swe++) {
    var sx = swExpRows[swe];
    var sxDate = ownerDateKey_(sx.Date, tz);
    if (!inRange(sxDate)) continue;
    var sxAmt = toNum_(sx.Amount);
    swSummary.totalExpenses += sxAmt;
    swPeriodExpenses.push({
      id: ownerStr_(sx.ID),
      date: sxDate,
      time: ownerStr_(sx.Time),
      description: ownerStr_(sx.Description),
      category: ownerStr_(sx.Category || 'Ingredients'),
      amount: sxAmt,
      addedBy: ownerStr_(sx.AddedBy)
    });
  }
  swPeriodExpenses.sort(function (a, b) { return (b.date + ' ' + b.time).localeCompare(a.date + ' ' + a.time); });
  swSummary.netAfterExpenses = swSummary.grossSales - swSummary.totalExpenses;
  var swTopItems = Object.keys(swItemMap).map(function (k) { return swItemMap[k]; });
  swTopItems.sort(function (a, b) { return b.revenue - a.revenue; });

  return {
    ok: true,
    restaurant: onlineSettings.RestaurantName || "SM FOOD'S",
    spreadsheetName: ss.getName(),
    timezone: tz,
    todayDate: today,
    range: range,
    startDate: startDate,
    endDate: endDate,
    generatedAt: new Date().toISOString(),
    onlineSettings: onlineSettings,
    summary: summary,
    dailySeries: seriesKeys.map(function (k) { return seriesMap[k]; }),
    topItems: topItems,
    expenseByCategory: expenseByCategory,
    recentOrders: periodOrders.slice(0, 80),
    deletedOrders: deletedOrders,
    onlineOrders: onlineRows,
    expenses: periodExpenses.slice(0, 80),
    inventory: inventory,
    lowStockCount: lowStockCount,
    employees: employees,
    attendanceSummary: attSummary,
    salaries: salariesList,
    monthSalariesTotal: monthSalTotal,
    advances: advancesList,
    unpaidAdvancesTotal: unpaidAdvancesTotal,
    customers: customers,
    plinko: plinko,
    shifts: shifts,
    auditLog: auditLog,
    sweets: {
      summary: swSummary,
      topItems: swTopItems.slice(0, 12),
      recentOrders: swPeriodOrders.slice(0, 80),
      expenses: swPeriodExpenses.slice(0, 80)
    }
  };
}

/* ══════════════════════════════════════════════════════════════════════════════
 * SEPARATE SWEETS / CREAM CHAAT DASHBOARD BACKEND
 * Stored in SweetsOrders / SweetsMenu / SweetsExpenses / SweetsShifts
 * Completely isolated from the main Fast Food POS accounting.
 * ══════════════════════════════════════════════════════════════════════════════ */
function handleSweetsGetAll_(ss) {
  return {
    ok: true,
    orders: readSheetRows(ss, 'SweetsOrders'),
    menu: readSheetRows(ss, 'SweetsMenu'),
    expenses: readSheetRows(ss, 'SweetsExpenses'),
    shifts: readSheetRows(ss, 'SweetsShifts'),
    timestamp: new Date().toISOString()
  };
}

function handleSweetsOrderUpsert_(ss, order) {
  if (!order || !order.id) {
    return { ok: false, error: 'invalid_order', message: 'Sweets order must include an id.' };
  }
  var sheet = getOrCreateSheet(ss, 'SweetsOrders');
  var schema = SCHEMAS.SweetsOrders;
  var lastRow = sheet.getLastRow();
  var targetRow = -1;
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var r = 0; r < ids.length; r++) {
      if (String(ids[r][0]).trim() === String(order.id).trim()) {
        targetRow = r + 2;
        break;
      }
    }
  }
  var rowVals = [
    order.id,
    order.timestamp || new Date().toISOString(),
    order.customer || 'Walk-in Customer',
    order.phone || '',
    order.orderType || 'Take Away',
    typeof order.items === 'string' ? order.items : JSON.stringify(order.items || []),
    toNum_(order.subtotal),
    toNum_(order.discount),
    toNum_(order.total),
    toNum_(order.paid),
    toNum_(order.change),
    order.paymentMethod || 'Cash',
    order.status || 'paid',
    order.shiftId || '',
    order.notes || '',
    new Date().toISOString(),
    order.createdBy || 'Sweets Cashier'
  ];
  if (targetRow > 1) {
    sheet.getRange(targetRow, 1, 1, schema.length).setValues([rowVals]);
    return { ok: true, action: 'updated', id: order.id };
  }
  sheet.appendRow(rowVals);
  return { ok: true, action: 'created', id: order.id };
}

function handleSweetsOrderDelete_(ss, payload) {
  var orderId = (payload && (payload.orderId || payload.id)) || '';
  if (!orderId) return { ok: false, error: 'missing_order_id' };
  var sheet = getOrCreateSheet(ss, 'SweetsOrders');
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var r = 0; r < ids.length; r++) {
      if (String(ids[r][0]).trim() === String(orderId).trim()) {
        sheet.deleteRow(r + 2);
        return { ok: true, deleted: true, orderId: orderId };
      }
    }
  }
  return { ok: true, deleted: false, orderId: orderId };
}

function handleSweetsSaveAll_(ss, payload) {
  var data = (payload && payload.data) || payload || {};
  var written = {};
  if (Array.isArray(data.orders)) written.orders = handleReplaceSheet(ss, 'SweetsOrders', data.orders).rowsWritten;
  if (Array.isArray(data.menu)) written.menu = handleReplaceSheet(ss, 'SweetsMenu', data.menu).rowsWritten;
  if (Array.isArray(data.expenses)) written.expenses = handleReplaceSheet(ss, 'SweetsExpenses', data.expenses).rowsWritten;
  if (Array.isArray(data.shifts)) written.shifts = handleReplaceSheet(ss, 'SweetsShifts', data.shifts).rowsWritten;
  return { ok: true, written: written, timestamp: new Date().toISOString() };
}

/* ══════════════════════════════════════════════════════════════════════════════
 * WAITER ACCOUNTS & WAITER ORDERING (Blogger XML → Cashier POS)
 * - PINs stored only as salted SHA-256 hashes (never returned to any client).
 * - Waiter sessions use HMAC-SHA256 signed tokens (12h expiry).
 * - Order prices are recomputed server-side from live Menu / Deals sheets.
 * ══════════════════════════════════════════════════════════════════════════════ */
function getWaiterTokenSecret_() {
  var props = getScriptProps_();
  var secret = props.getProperty('WAITER_TOKEN_SECRET');
  if (!secret || secret.length < 24) {
    secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('WAITER_TOKEN_SECRET', secret);
  }
  return secret;
}

function bytesToHex_(bytes) {
  var out = [];
  for (var i = 0; i < bytes.length; i++) {
    var v = (bytes[i] < 0 ? bytes[i] + 256 : bytes[i]).toString(16);
    out.push(v.length === 1 ? '0' + v : v);
  }
  return out.join('');
}

function safeEqual_(a, b) {
  a = String(a || '');
  b = String(b || '');
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function hashWaiterPin_(pin, salt) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + '::SM_WAITER::' + String(pin), Utilities.Charset.UTF_8);
  return bytesToHex_(raw);
}

function signWaiterToken_(waiter) {
  var payloadObj = {
    wid: String(waiter.id || ''),
    u: String(waiter.username || ''),
    n: String(waiter.name || ''),
    exp: Date.now() + 12 * 3600 * 1000
  };
  var payloadB64 = Utilities.base64EncodeWebSafe(JSON.stringify(payloadObj)).replace(/=+$/, '');
  var sigBytes = Utilities.computeHmacSha256Signature(payloadB64, getWaiterTokenSecret_(), Utilities.Charset.UTF_8);
  var sigB64 = Utilities.base64EncodeWebSafe(sigBytes).replace(/=+$/, '');
  return payloadB64 + '.' + sigB64;
}

function verifyWaiterToken_(token, ss) {
  if (!token || typeof token !== 'string' || token.indexOf('.') < 1) return null;
  var parts = token.split('.');
  if (parts.length !== 2) return null;
  var expectedBytes = Utilities.computeHmacSha256Signature(parts[0], getWaiterTokenSecret_(), Utilities.Charset.UTF_8);
  var expectedSig = Utilities.base64EncodeWebSafe(expectedBytes).replace(/=+$/, '');
  if (!safeEqual_(parts[1], expectedSig)) return null;
  var decoded;
  try {
    var b64 = parts[0].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    decoded = JSON.parse(Utilities.newBlob(Utilities.base64Decode(b64)).getDataAsString());
  } catch (e) {
    return null;
  }
  if (!decoded || !decoded.wid || !decoded.exp || Date.now() > Number(decoded.exp)) return null;
  // Confirm waiter is still active in sheet
  var rows = readSheetRows(ss, 'Waiters');
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].ID || '').trim() === String(decoded.wid).trim()) {
      var st = String(rows[i].Status || 'active').trim().toLowerCase();
      if (st !== 'active') return null;
      return {
        id: String(rows[i].ID).trim(),
        name: String(rows[i].Name || decoded.n).trim(),
        username: String(rows[i].Username || decoded.u).trim()
      };
    }
  }
  return null;
}

function nextWaiterRev_() {
  var props = getScriptProps_();
  var cur = parseInt(props.getProperty('WAITER_REV') || '0', 10) || 0;
  cur += 1;
  props.setProperty('WAITER_REV', String(cur));
  return cur;
}

function currentWaiterRev_() {
  return parseInt(getScriptProps_().getProperty('WAITER_REV') || '0', 10) || 0;
}

function handleWaitersList_(ss) {
  var rows = readSheetRows(ss, 'Waiters');
  var list = rows.map(function (r) {
    return {
      id: String(r.ID || ''),
      name: String(r.Name || ''),
      username: String(r.Username || ''),
      phone: String(r.Phone || ''),
      status: String(r.Status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active',
      createdAt: String(r.CreatedAt || ''),
      lastLoginAt: String(r.LastLoginAt || '')
    };
  }).filter(function (w) { return w.id && w.username; });
  return { ok: true, waiters: list, timestamp: new Date().toISOString() };
}

function handleWaiterSave_(ss, payload) {
  var w = (payload && payload.waiter) || payload || {};
  var name = cleanText_(w.name, 60);
  var username = cleanText_(w.username, 32).toLowerCase().replace(/[^a-z0-9_.\-]/g, '');
  var phone = cleanPhone_(w.phone || '');
  var status = String(w.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active';
  var pin = String(w.pin == null ? '' : w.pin).trim();
  var existingId = cleanText_(w.id || '', 40);

  if (name.length < 2) return { ok: false, error: 'invalid_name', message: 'Waiter name kam az kam 2 huroof ka ho.' };
  if (username.length < 2) return { ok: false, error: 'invalid_username', message: 'Username valid nahi hai (sirf letters/numbers).' };
  if (!existingId && (pin.length < 4 || pin.length > 16)) {
    return { ok: false, error: 'invalid_pin', message: 'PIN / Password 4 se 16 characters ka hona chahiye.' };
  }
  if (existingId && pin && (pin.length < 4 || pin.length > 16)) {
    return { ok: false, error: 'invalid_pin', message: 'Naya PIN / Password 4 se 16 characters ka hona chahiye.' };
  }

  var sheet = getOrCreateSheet(ss, 'Waiters');
  var schema = SCHEMAS.Waiters;
  var lastRow = sheet.getLastRow();
  var targetRow = -1;
  var existingSalt = '';
  var existingHash = '';
  var existingCreated = new Date().toISOString();
  var existingLastLogin = '';

  if (lastRow > 1) {
    var data = sheet.getRange(2, 1, lastRow - 1, schema.length).getValues();
    for (var i = 0; i < data.length; i++) {
      var rId = String(data[i][0] || '').trim();
      var rUser = String(data[i][2] || '').trim().toLowerCase();
      if (existingId && rId === existingId) {
        targetRow = i + 2;
        existingSalt = String(data[i][3] || '');
        existingHash = String(data[i][4] || '');
        existingCreated = String(data[i][7] || existingCreated);
        existingLastLogin = String(data[i][8] || '');
      } else if (rUser === username) {
        return { ok: false, error: 'duplicate_username', message: 'Ye username pehle se kisi waiter ke paas hai.' };
      }
    }
  }

  var id = targetRow > 1 ? existingId : ('WTR-' + Math.random().toString(36).substring(2, 7).toUpperCase() + Date.now().toString(36).slice(-3).toUpperCase());
  var salt = existingSalt;
  var hash = existingHash;
  if (pin) {
    salt = Utilities.getUuid().replace(/-/g, '').substring(0, 16);
    hash = hashWaiterPin_(pin, salt);
  }
  var rowVals = [id, name, username, salt, hash, phone, status, existingCreated, existingLastLogin];
  if (targetRow > 1) {
    sheet.getRange(targetRow, 1, 1, schema.length).setValues([rowVals]);
  } else {
    sheet.appendRow(rowVals);
  }
  return {
    ok: true,
    waiter: { id: id, name: name, username: username, phone: phone, status: status, createdAt: existingCreated, lastLoginAt: existingLastLogin }
  };
}

function handleWaiterDelete_(ss, payload) {
  var id = cleanText_((payload && (payload.id || payload.waiterId)) || '', 40);
  if (!id) return { ok: false, error: 'missing_id' };
  var sheet = getOrCreateSheet(ss, 'Waiters');
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() === id) {
        sheet.deleteRow(i + 2);
        return { ok: true, deleted: true, id: id };
      }
    }
  }
  return { ok: true, deleted: false, id: id };
}

function handleWaiterLogin_(ss, payload) {
  var username = cleanText_((payload && payload.username) || '', 32).toLowerCase().replace(/[^a-z0-9_.\-]/g, '');
  var pin = String((payload && payload.pin) || '').trim();
  if (!username || !pin) return { ok: false, error: 'missing_credentials', message: 'Username aur PIN dono likhein.' };

  // Lightweight brute-force protection
  var cache = CacheService.getScriptCache();
  var rlKey = 'wtr_fail_' + username;
  var fails = parseInt(cache.get(rlKey) || '0', 10) || 0;
  if (fails >= 8) {
    return { ok: false, error: 'too_many_attempts', message: 'Bohat ghalat attempts. 10 minute baad try karein.' };
  }

  var sheet = getOrCreateSheet(ss, 'Waiters');
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { ok: false, error: 'no_waiters', message: 'Abhi koi waiter account nahi bana. Admin Dashboard se waiter account banayein.' };
  }
  var data = sheet.getRange(2, 1, lastRow - 1, SCHEMAS.Waiters.length).getValues();
  for (var i = 0; i < data.length; i++) {
    var rUser = String(data[i][2] || '').trim().toLowerCase();
    if (rUser !== username) continue;
    var status = String(data[i][6] || 'active').trim().toLowerCase();
    if (status !== 'active') {
      return { ok: false, error: 'inactive', message: 'Ye waiter account band (inactive) hai. Admin se rabta karein.' };
    }
    var salt = String(data[i][3] || '');
    var hash = String(data[i][4] || '');
    var expected = hashWaiterPin_(pin, salt);
    if (!salt || !hash || !safeEqual_(expected, hash)) {
      cache.put(rlKey, String(fails + 1), 600);
      return { ok: false, error: 'invalid_credentials', message: 'Username ya PIN ghalat hai.' };
    }
    cache.remove(rlKey);
    var nowIso = new Date().toISOString();
    sheet.getRange(i + 2, 9).setValue(nowIso);
    var waiter = { id: String(data[i][0]).trim(), name: String(data[i][1]).trim(), username: rUser };
    return {
      ok: true,
      token: signWaiterToken_(waiter),
      waiter: waiter,
      timestamp: nowIso
    };
  }
  cache.put(rlKey, String(fails + 1), 600);
  return { ok: false, error: 'invalid_credentials', message: 'Username ya PIN ghalat hai.' };
}

function buildWaiterPriceMap_(ss) {
  var map = {};
  var menuRows = readSheetRows(ss, 'Menu');
  for (var i = 0; i < menuRows.length; i++) {
    var m = menuRows[i];
    var cat = String(m.Category || '').trim().toLowerCase();
    var nm = String(m.Name || '').trim().toLowerCase();
    var sz = String(m.Size || '').trim().toLowerCase();
    var p = toNum_(m.Price);
    if (!nm || p <= 0) continue;
    map[cat + '||' + nm + '||' + sz] = { category: String(m.Category || '').trim(), name: String(m.Name || '').trim(), size: String(m.Size || '').trim(), price: p, isDeal: false };
    if (!map['||' + nm + '||' + sz]) map['||' + nm + '||' + sz] = map[cat + '||' + nm + '||' + sz];
  }
  try {
    var dealSheet = getOnlineDealsSheet_(ss);
    var dLast = dealSheet.getLastRow();
    if (dLast > 1) {
      var dRows = dealSheet.getRange(2, 1, dLast - 1, 4).getValues();
      for (var j = 0; j < dRows.length; j++) {
        var dn = String(dRows[j][0] || '').trim();
        var dp = toNum_(dRows[j][1]);
        var avail = String(dRows[j][3] || 'Yes').trim().toLowerCase();
        if (dn && dp > 0 && avail !== 'no') {
          map['deals||' + dn.toLowerCase() + '||'] = { category: 'Deals', name: dn, size: '', price: dp, isDeal: true };
        }
      }
    }
  } catch (eD) {}
  return map;
}

function handleWaiterOrderCreate_(ss, payload) {
  var waiter = verifyWaiterToken_(payload && payload.waiterToken, ss);
  if (!waiter) {
    return { ok: false, error: 'waiter_unauthorized', message: 'Waiter session expire ho gaya hai. Dobara login karein.' };
  }
  var orderType = String((payload && payload.orderType) || 'Dine In').trim();
  if (orderType !== 'Take Away' && orderType !== 'Dine In') orderType = 'Dine In';
  var table = cleanText_((payload && payload.table) || '', 16);
  if (orderType === 'Dine In' && !table) {
    return { ok: false, error: 'missing_table', message: 'Dine In ke liye Table Number select ya enter karein.' };
  }
  var customer = cleanText_((payload && payload.customer) || (table ? ('Table ' + table) : 'Walk-in'), 60);
  var notes = cleanMultiline_((payload && payload.notes) || '', 300);
  var clientToken = cleanText_((payload && payload.clientToken) || '', 80);
  var reqItems = (payload && Array.isArray(payload.items)) ? payload.items : [];
  if (!reqItems.length) return { ok: false, error: 'empty_cart', message: 'Order mein kam az kam 1 item add karein.' };

  var sheet = getOrCreateSheet(ss, 'WaiterOrders');
  var lastRow = sheet.getLastRow();
  if (clientToken && lastRow > 1) {
    var existingTokens = sheet.getRange(2, 18, lastRow - 1, 1).getValues();
    for (var t = 0; t < existingTokens.length; t++) {
      if (String(existingTokens[t][0] || '').trim() === clientToken) {
        var existingRow = sheet.getRange(t + 2, 1, 1, SCHEMAS.WaiterOrders.length).getValues()[0];
        return { ok: true, duplicate: true, orderId: String(existingRow[0]), total: toNum_(existingRow[10]), status: String(existingRow[12]) };
      }
    }
  }

  var priceMap = buildWaiterPriceMap_(ss);
  var finalItems = [];
  var subtotal = 0;
  for (var i = 0; i < reqItems.length; i++) {
    var it = reqItems[i] || {};
    var cat = String(it.category || '').trim().toLowerCase();
    var nm = String(it.name || '').trim().toLowerCase();
    var sz = String(it.size || '').trim().toLowerCase();
    var qty = Math.min(50, Math.max(1, parseInt(it.qty, 10) || 1));
    var matched = priceMap[cat + '||' + nm + '||' + sz] || priceMap['||' + nm + '||' + sz];
    if (!matched) {
      return { ok: false, error: 'item_unavailable', message: 'Item menu mein mojood nahi: ' + String(it.name || '') };
    }
    finalItems.push({
      category: matched.category,
      name: matched.name,
      size: matched.size,
      price: matched.price,
      qty: qty,
      isDeal: matched.isDeal
    });
    subtotal += matched.price * qty;
  }

  var now = new Date();
  var nowIso = now.toISOString();
  var id = 'WO-' + Utilities.formatDate(now, ss.getSpreadsheetTimeZone() || 'Asia/Karachi', 'MMdd-HHmmss') + '-' + Math.floor(10 + Math.random() * 89);
  var rowVals = [
    id, nowIso, waiter.id, waiter.name, waiter.username,
    orderType, table, customer, JSON.stringify(finalItems),
    subtotal, subtotal, notes, 'Pending', '', '', '', nowIso, clientToken
  ];
  sheet.appendRow(rowVals);
  nextWaiterRev_();
  return {
    ok: true,
    orderId: id,
    total: subtotal,
    status: 'Pending',
    table: table,
    orderType: orderType,
    waiterName: waiter.name,
    timestamp: nowIso
  };
}

function handleWaiterMyOrders_(ss, payload) {
  var waiter = verifyWaiterToken_(payload && payload.waiterToken, ss);
  if (!waiter) return { ok: false, error: 'waiter_unauthorized', message: 'Session expire ho gaya hai.' };
  var rows = readSheetRows(ss, 'WaiterOrders');
  var cutoff = Date.now() - 24 * 3600 * 1000;
  var out = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var r = rows[i];
    if (String(r.WaiterID || '').trim() !== waiter.id) continue;
    var ts = Date.parse(r.Timestamp || '');
    if (isFinite(ts) && ts < cutoff) continue;
    out.push(waiterOrderRowObj_(r));
    if (out.length >= 40) break;
  }
  return { ok: true, orders: out };
}

function waiterOrderRowObj_(r) {
  var items = [];
  try { items = typeof r.Items === 'string' ? JSON.parse(r.Items || '[]') : (Array.isArray(r.Items) ? r.Items : []); } catch (e) { items = []; }
  return {
    id: String(r.ID || ''),
    timestamp: String(r.Timestamp || ''),
    waiterId: String(r.WaiterID || ''),
    waiterName: String(r.WaiterName || ''),
    waiterUsername: String(r.WaiterUsername || ''),
    orderType: String(r.OrderType || 'Dine In'),
    table: String(r.Table || ''),
    customer: String(r.Customer || ''),
    items: items,
    subtotal: toNum_(r.Subtotal),
    total: toNum_(r.Total),
    notes: String(r.Notes || ''),
    status: String(r.Status || 'Pending'),
    posOrderId: String(r.POSOrderID || ''),
    confirmedBy: String(r.ConfirmedBy || ''),
    confirmedAt: String(r.ConfirmedAt || ''),
    updatedAt: String(r.UpdatedAt || '')
  };
}

function handleWaiterOrdersPoll_(ss, params) {
  var rev = currentWaiterRev_();
  var since = parseInt(params.since || '0', 10) || 0;
  if (since > 0 && since === rev && params.includeRecent !== '1') {
    return { ok: true, rev: rev, unchanged: true, pending: [], recent: [] };
  }
  var rows = readSheetRows(ss, 'WaiterOrders');
  var pending = [];
  var recent = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var obj = waiterOrderRowObj_(rows[i]);
    if (!obj.id) continue;
    if (obj.status.toLowerCase() === 'pending') pending.push(obj);
    if (recent.length < 60) recent.push(obj);
  }
  pending.reverse();
  return { ok: true, rev: rev, unchanged: false, pending: pending, recent: recent, timestamp: new Date().toISOString() };
}

function handleWaiterOrderUpdate_(ss, payload) {
  var orderId = cleanText_(payload.orderId || '', 60);
  var newStatus = String(payload.status || '').trim();
  if (newStatus !== 'Confirmed' && newStatus !== 'Rejected') {
    return { ok: false, error: 'invalid_status' };
  }
  if (!orderId) return { ok: false, error: 'missing_order_id' };
  var sheet = getOrCreateSheet(ss, 'WaiterOrders');
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok: false, error: 'order_not_found' };
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || '').trim() !== orderId) continue;
    var rowIdx = i + 2;
    var curStatus = String(sheet.getRange(rowIdx, 13).getValue() || 'Pending').trim();
    if (curStatus === 'Confirmed' || curStatus === 'Rejected') {
      return {
        ok: true,
        transitioned: false,
        status: curStatus,
        posOrderId: String(sheet.getRange(rowIdx, 14).getValue() || ''),
        confirmedBy: String(sheet.getRange(rowIdx, 15).getValue() || '')
      };
    }
    var nowIso = new Date().toISOString();
    var actor = cleanText_(payload.actor || 'Cashier', 60);
    var posOrderId = cleanText_(payload.posOrderId || '', 40);
    sheet.getRange(rowIdx, 13, 1, 5).setValues([[newStatus, posOrderId, actor, nowIso, nowIso]]);
    nextWaiterRev_();
    return { ok: true, transitioned: true, status: newStatus, posOrderId: posOrderId, confirmedBy: actor, confirmedAt: nowIso };
  }
  return { ok: false, error: 'order_not_found' };
}



