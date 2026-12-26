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
    'Date', 'Time', 'Description', 'Amount', 'Category'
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
    if (action === 'onlinePoll') {                 // PRIVATE (POS API key)
      if (!isKeyValid_(e.parameter && e.parameter.key)) return unauthorized_();
      return jsonResponse(handleOnlinePoll_(ss, e.parameter || {}));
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

    // ── Online ordering (QR / Blogger) ──
    if (action === 'onlineOrderCreate') {          // PUBLIC (customers)
      return jsonResponse(handleOnlineOrderCreate_(ss, payload));
    }
    if (action === 'onlineOrderUpdate') {          // PRIVATE (POS API key)
      if (!isKeyValid_(payload.apiKey)) return unauthorized_();
      return jsonResponse(handleOnlineOrderUpdate_(ss, payload));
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

  // Ensure header row is set
  if (schema.length > 0) {
    sheet.getRange(1, 1, 1, schema.length).setValues([schema]);
    sheet.getRange(1, 1, 1, schema.length)
      .setFontWeight('bold')
      .setBackground('#1e293b')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }

  if (!dataArray || dataArray.length === 0) {
    return { ok: true, sheet: sheetName, rowsWritten: 0 };
  }

  // Convert array of objects to 2D values array based on schema
  var rowsToWrite = [];
  for (var i = 0; i < dataArray.length; i++) {
    var item = dataArray[i];
    var row = [];
    for (var col = 0; col < schema.length; col++) {
      var colName = schema[col];
      var val = item[colName];
      if (val === undefined || val === null) val = '';
      else if (typeof val === 'object') val = JSON.stringify(val);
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

  // Record into DeletedOrders
  var delSheet = getOrCreateSheet(ss, 'DeletedOrders');
  var delObj = {
    OrderID: orderId,
    DeletedAt: new Date().toISOString(),
    DeletedBy: payload.actor || payload.deletedBy || 'Admin',
    DeletedByRole: payload.role || payload.deletedByRole || 'Admin',
    Reason: payload.reason || 'Order Deleted from POS',
    OriginalStatus: (orderSnapshot && orderSnapshot.Status) || 'unknown',
    OrderCreatedAt: (orderSnapshot && orderSnapshot.Timestamp) || '',
    Customer: (orderSnapshot && orderSnapshot.Customer) || '',
    Phone: (orderSnapshot && orderSnapshot.Phone) || '',
    OrderType: (orderSnapshot && orderSnapshot.OrderType) || '',
    Total: (orderSnapshot && orderSnapshot.Total) || 0,
    Paid: (orderSnapshot && orderSnapshot.Paid) || 0,
    Remaining: Math.max(0, ((orderSnapshot && Number(orderSnapshot.Total)) || 0) - ((orderSnapshot && Number(orderSnapshot.Paid)) || 0)),
    Snapshot: JSON.stringify(orderSnapshot || payload.snapshot || {})
  };
  handleAppendRow(ss, 'DeletedOrders', delObj);

  // Remove or mark status in Orders sheet
  if (targetRow > 1) {
    ordersSheet.deleteRow(targetRow);
  }

  return { ok: true, deleted: true, orderId: orderId };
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

  if (data.orders) written.orders = handleReplaceSheet(ss, 'Orders', data.orders).rowsWritten;
  if (data.menu) {
    var menuRows = [];
    (data.menu || []).forEach(function(cat) {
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
  if (data.inventory) written.inventory = handleReplaceSheet(ss, 'Inventory', data.inventory).rowsWritten;
  if (data.expenses) {
    var expenseRows = [];
    if (Array.isArray(data.expenses)) {
      expenseRows = data.expenses;
    } else if (typeof data.expenses === 'object') {
      Object.keys(data.expenses).forEach(function(date) {
        (data.expenses[date] || []).forEach(function(e) {
          expenseRows.push({
            Date: date,
            Time: e.time || '',
            Description: e.desc || e.description || '',
            Amount: e.amount || 0,
            Category: e.category || ''
          });
        });
      });
    }
    written.expenses = handleReplaceSheet(ss, 'Expenses', expenseRows).rowsWritten;
  }
  if (data.customers) written.customers = handleReplaceSheet(ss, 'Customers', data.customers).rowsWritten;
  if (data.employees) written.employees = handleReplaceSheet(ss, 'Employees', data.employees).rowsWritten;
  if (data.salaries) written.salaries = handleReplaceSheet(ss, 'Salaries', data.salaries).rowsWritten;
  if (data.shifts) written.shifts = handleReplaceSheet(ss, 'Shifts', data.shifts).rowsWritten;
  if (data.tables) written.tables = handleReplaceSheet(ss, 'Tables', data.tables).rowsWritten;
  if (data.deliveries) written.deliveries = handleReplaceSheet(ss, 'Deliveries', data.deliveries).rowsWritten;
  if (data.deliveryZones) written.deliveryZones = handleReplaceSheet(ss, 'DeliveryZones', data.deliveryZones).rowsWritten;

  // Settings
  if (data.settings) {
    var settingRows = [];
    Object.keys(data.settings).forEach(function(k) {
      var val = data.settings[k];
      if (typeof val === 'object') val = JSON.stringify(val);
      settingRows.push({ Key: k, Value: val });
    });
    handleReplaceSheet(ss, 'Settings', settingRows);
    written.settings = settingRows.length;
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

// Column order of the OnlineOrders sheet (header text = what you see in Google Sheets).
var ONLINE_COLS = [
  'Order ID', 'Order Date', 'Customer Name', 'Customer Phone', 'Order Type', 'Delivery Address',
  'Items', 'Item Quantities', 'Item Prices', 'Subtotal', 'Delivery Charge', 'Total',
  'Special Instructions', 'Order Status', 'Payment Status', 'Confirmation Time', 'Rejection Time',
  'Source', 'POS Order ID', 'Handled By', 'Client Token', 'Rev', 'Updated At', 'Items JSON', 'Table'
];

var ONLINE_SETTINGS_DEFAULTS = [
  ['OrdersOpen', 'Yes'],
  ['RestaurantName', "SM FOOD'S"],
  ['DeliveryFee', '0'],
  ['MinOrder', '0'],
  ['ClosedMessage', 'Online ordering is currently closed. Please try again later.'],
  ['HiddenCategories', ''],
  ['ShowDeals', 'Yes'],
  ['DineInEnabled', 'Yes']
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
  var total = subtotal + deliveryCharge;

  var minOrder = toNum_(settings.MinOrder);
  if (type !== 'Dine In' && minOrder > 0 && subtotal < minOrder) {
    return { ok: false, error: 'min_order', message: 'Minimum order is Rs. ' + minOrder + '.' };
  }

  // The total the customer saw must match the server's total.
  if (p.clientTotal != null && Math.abs(toNum_(p.clientTotal) - total) > 0.5) {
    return { ok: false, error: 'price_changed', message: 'Prices were updated. Please review your order and submit again.', total: total };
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
  row[H['Special Instructions']] = notes;
  row[H['Order Status']] = 'Pending';
  row[H['Payment Status']] = 'Pending';
  row[H['Source']] = 'ONLINE';
  row[H['Client Token']] = token;
  row[H['Table']] = table;
  row[H['Rev']] = String(rev);
  row[H['Updated At']] = nowIso;
  row[H['Items JSON']] = JSON.stringify(items);

  sheet.appendRow(row);
  try { CacheService.getScriptCache().remove('online_menu_v1'); } catch (e3) {}

  return { ok: true, orderId: orderId, status: 'Pending', subtotal: subtotal, deliveryCharge: deliveryCharge, total: total };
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
  var revNow = currentOnlineRev_();     // read BEFORE the sheet → at-least-once delivery
  if (since > 0 && since === revNow) {
    return { ok: true, unchanged: true, rev: revNow, serverTime: new Date().toISOString() };
  }
  var sheet = ss.getSheetByName(ONLINE_ORDERS_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return { ok: true, rev: revNow, orders: [], serverTime: new Date().toISOString() };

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
  return { ok: true, rev: revNow, orders: orders, serverTime: new Date().toISOString() };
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
