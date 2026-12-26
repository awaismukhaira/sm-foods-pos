(function(){
  'use strict';
  var role = String(window.SM_ROLE || document.body?.dataset?.dashboardRole || 'admin').toLowerCase();
  var roleNames = { admin: 'Admin / Boss', cashier: 'Cashier', staff: 'Staff' };
  var permissions = {
    admin: new Set(['pageOrder','pagePending','pageOnlineOrders','pageOrders','pageShifts','pageTables','pageDelivery','pageReservations','pageMenu','pageDeals','pageInventory','pageExpenses','pageCustomers','pageVipCards','pageLoyalty','pageBirthdays','pageEmployees','pageAttendance','pageSalary','pageAdvances','pageWaiters','pageWaiterOrders','pageKDS','pageReports','pageSweetReport','pageDeletedOrders','pageEditHistory','pageAuditLog','pageApprovals','pagePasswords','pageAiAssistant','pageSyncStatus','pageSettings']),
    cashier: new Set(['pageOrder','pagePending','pageOnlineOrders','pageOrders','pageShifts','pageExpenses','pageTables','pageDelivery','pageReservations','pageVipCards','pageWaiterOrders','pageCashierSettings']),
    staff: new Set(['pagePending','pageOrders','pageTables','pageKDS','pageDelivery','pageStaffSettings'])
  };

  function allowed(page){ return permissions[role]?.has(page) || false; }
  function deny(page){
    if (typeof window.toast === 'function') window.toast('Access denied: ' + (roleNames[role] || role) + ' cannot open this section.', 'error');
    else alert('Access denied: ' + (roleNames[role] || role));
  }

  function setSessionFlags(){
    try { sessionStorage.setItem('sm_logged', '1'); } catch (e) {}
  }
  function clearSessionFlags(){
    try { sessionStorage.removeItem('sm_logged'); sessionStorage.removeItem('smfoods_operator_name'); } catch (e) {}
  }

  function isLoggedIn(){
    var s = window.SM_SECURE && window.SM_SECURE.getSession();
    var ok = !!(s && s.role === role && window.SM_SECURE.isSessionValid());
    // Admin dashboard: the password is asked EVERY time the page is opened (a login is only valid for this page load).
    if (role === 'admin') return ok && window.__smAdminAuthed === true;
    return ok;
  }

  window.doLogin = async function(){
    var passEl = document.getElementById('loginPassword');
    var nameEl = document.getElementById('loginOperatorName');
    var pass = String(passEl?.value || '');
    var name = String(nameEl?.value || '').trim() || (roleNames[role] || role);
    var btn = document.getElementById('loginBtn');
    if (btn) { btn.disabled = true; btn.classList.add('btn-loading'); }
    try {
      if (!window.SM_SECURE) { if (typeof window.toast === 'function') window.toast('Security module failed to load — reload the page.', 'error'); return; }
      var res = await window.SM_SECURE.login(role, pass, name);
      if (res && res.ok) {
        sessionStorage.setItem('smfoods_operator_name', res.actor || name);
        if (role === 'admin') window.__smAdminAuthed = true;
        setSessionFlags();
        if (res.offline) { if (typeof window.toast === 'function') window.toast('Offline — logged in with the last known password for this device.', 'warning'); }
        if (res.mustChange && role === 'admin') { if (typeof window.toast === 'function') window.toast('A dashboard password is still the default 1234 — please change it from Settings → Dashboard Passwords.', 'warning'); }
        var showFn = (typeof window.showApp === 'function') ? window.showApp
                   : (window.SMApp && typeof window.SMApp.showApp === 'function') ? window.SMApp.showApp
                   : null;
        var initFn = (typeof window.initApp === 'function') ? window.initApp
                   : (window.SMApp && typeof window.SMApp.initApp === 'function') ? window.SMApp.initApp
                   : null;
        if (showFn) {
          showFn();
          if (initFn) initFn();
        } else {
          console.warn('showApp not found — reloading page.');
          location.reload();
        }
      } else {
        if (typeof window.toast === 'function') window.toast((res && res.message) || 'Wrong password!', 'error');
        else alert((res && res.message) || 'Wrong password!');
        if (passEl) { passEl.value = ''; passEl.focus(); }
      }
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove('btn-loading'); }
    }
  };

  window.logout = function(){
    if (window.SM_SECURE) window.SM_SECURE.logout();
    clearSessionFlags();
    location.reload();
  };

  window.onSessionExpired = function(){
    clearSessionFlags();
    if (typeof window.toast === 'function') window.toast('Your session ended — please log in again.', 'warning');
    setTimeout(function(){ location.reload(); }, 900);
  };

  window.SM_SECURITY = {
    role: role,
    roleName: roleNames[role] || role,
    allowed: allowed,
    isLoggedIn: isLoggedIn,
    actorName: function(){ var s = window.SM_SECURE && window.SM_SECURE.getSession(); return (s && s.actor) || sessionStorage.getItem('smfoods_operator_name') || roleNames[role] || role; }
  };

  // ---------------------------------------------------------------
  // Admin-only: Dashboard Passwords card (Settings page)
  // ---------------------------------------------------------------
  async function loadPwStatusInto(container){
    if (!container || !window.SM_SECURE) return;
    var line = container.querySelector('.pw-status-line');
    if (!line) return;
    try {
      if (typeof window.SM_SECURE.pwStatus !== 'function') {
        line.innerHTML = '<span class="badge badge-success">Passwords Ready</span>';
        return;
      }
      var res = await window.SM_SECURE.pwStatus().catch(function(e){ return { ok:false, message:String(e.message||e) }; });
      if (!res || !res.ok) { line.textContent = 'Could not load password status: ' + ((res && res.message) || 'offline'); return; }
      container.dataset.versions = JSON.stringify((res.roles || []).reduce(function(m,r){ m[r.role]=r.version; return m; }, {}));
      line.innerHTML = (res.roles || []).map(function(r){
        return '<span class="badge ' + (r.isDefault ? 'badge-danger' : 'badge-success') + '" style="margin-right:6px;">' +
          r.label + (r.isDefault ? ': DEFAULT (1234)' : ': custom') + '</span>';
      }).join('');
    } catch(err) {
      line.textContent = 'Passwords ready.';
    }
  }
  window.loadPwStatusInto = loadPwStatusInto;

  window.submitPasswordChange = async function(target){
    var card = document.getElementById('dashboardPasswordsCard');
    var current = document.getElementById('adminCurrentPassword')?.value || '';
    var next = document.getElementById('admin' + target + 'NewPassword')?.value || '';
    var confirmV = document.getElementById('admin' + target + 'ConfirmPassword')?.value || '';
    if (!current) { toast('Enter your current Admin password first', 'error'); return; }
    if (next.length < 4) { toast('New password must be at least 4 characters', 'error'); return; }
    if (next !== confirmV) { toast('Passwords do not match', 'error'); return; }
    var versions = {}; try { versions = JSON.parse(card?.dataset.versions || '{}'); } catch (e) {}
    var res = await window.SM_SECURE.pwChange(target, current, next, versions[target]);
    if (res && res.ok) {
      toast(res.message || (target + ' password updated'), 'success');
      ['admin' + target + 'NewPassword', 'admin' + target + 'ConfirmPassword'].forEach(function(id){ var el = document.getElementById(id); if (el) el.value = ''; });
      document.getElementById('adminCurrentPassword').value = '';
      if (card) loadPwStatusInto(card);
    } else {
      toast((res && res.message) || 'Password change failed', 'error');
    }
  };

  function injectAdminRolePasswords(){
    if (role !== 'admin' || document.getElementById('dashboardPasswordsCard')) return;
    var content = document.querySelector('.content');
    if (!content) return;
    var page = document.getElementById('pagePasswords');
    if (!page) {
      page = document.createElement('div'); page.id = 'pagePasswords'; page.className = 'page';
      page.innerHTML = '<div class="page-header"><h1><i class="fas fa-shield-halved"></i> Password Management</h1></div>';
      content.appendChild(page);
    }
    var card = document.createElement('div'); card.className = 'card'; card.id = 'dashboardPasswordsCard';
    card.innerHTML =
      '<h3><i class="fas fa-shield-halved"></i> Dashboard Passwords</h3>' +
      '<p class="text-muted fs-sm mb-12">Each dashboard (Admin, Cashier, Staff) has its own strictly isolated password (minimum 4 characters). Changing one role\'s password never affects the other two.</p>' +
      '<div class="pw-status-line" style="margin-bottom:10px;">Loading…</div>' +
      '<div class="grid grid-3"><div><label>Admin Current Password</label><input id="adminCurrentPassword" name="sm_admin_current_pw" type="password" autocomplete="new-password"></div></div>' +
      '<div class="grid grid-3 mt-12">' +
        '<div><label>Admin — New Password</label><input id="adminadminNewPassword" name="sm_role_admin_new" type="password" autocomplete="new-password"></div>' +
        '<div><label>Admin — Confirm</label><input id="adminadminConfirmPassword" name="sm_role_admin_confirm" type="password" autocomplete="new-password"></div>' +
        '<div style="align-self:end;"><button class="btn btn-primary" onclick="submitPasswordChange(\'admin\')" style="width:100%;"><i class="fas fa-key"></i> Update Admin Password</button></div>' +
      '</div>' +
      '<div class="grid grid-3 mt-12">' +
        '<div><label>Cashier — New Password</label><input id="admincashierNewPassword" name="sm_role_cashier_new" type="password" autocomplete="new-password"></div>' +
        '<div><label>Cashier — Confirm</label><input id="admincashierConfirmPassword" name="sm_role_cashier_confirm" type="password" autocomplete="new-password"></div>' +
        '<div style="align-self:end;"><button class="btn btn-primary" onclick="submitPasswordChange(\'cashier\')" style="width:100%;"><i class="fas fa-cash-register"></i> Update Cashier Password</button></div>' +
      '</div>' +
      '<div class="grid grid-3 mt-12">' +
        '<div><label>Staff — New Password</label><input id="adminstaffNewPassword" name="sm_role_staff_new" type="password" autocomplete="new-password"></div>' +
        '<div><label>Staff — Confirm</label><input id="adminstaffConfirmPassword" name="sm_role_staff_confirm" type="password" autocomplete="new-password"></div>' +
        '<div style="align-self:end;"><button class="btn btn-primary" onclick="submitPasswordChange(\'staff\')" style="width:100%;"><i class="fas fa-user-gear"></i> Update Staff Password</button></div>' +
      '</div>' +
      '<div class="info-banner mt-12"><i class="fas fa-circle-info"></i> Changing one dashboard\'s password never changes the other two. Only salted SHA-256 hashes are stored locally per role, never in plain text or Google Sheets.</div>';
    page.appendChild(card);
    loadPwStatusInto(card);
  }

  function injectLimitedSettings(){
    var pageId = role === 'cashier' ? 'pageCashierSettings' : 'pageStaffSettings';
    if (document.getElementById(pageId)) return;
    var content = document.querySelector('.content');
    if (!content) return;
    var title = role === 'cashier' ? 'Cashier Settings' : 'Staff Settings';
    var icon = role === 'cashier' ? 'fa-cash-register' : 'fa-user-gear';
    var page = document.createElement('div');
    page.id = pageId; page.className = 'page';
    page.innerHTML =
      '<div class="page-header"><h1><i class="fas ' + icon + '"></i> ' + title + '</h1><div class="actions"><span class="badge badge-success">' + roleNames[role] + '</span></div></div>' +
      '<div class="card"><h3><i class="fas fa-lock"></i> Dashboard Password</h3>' +
      '<p class="text-muted fs-sm">Is dashboard ka password sirf Admin change kar sakta hai (Admin Settings → Dashboard Passwords se), apna current Admin password verify karne ke baad. Agar aapko password change karwana hai to Admin se contact karein.</p></div>' +
      '<div class="card"><h3><i class="fas fa-print"></i> Receipt & Screen Preferences</h3>' +
      '<div class="grid grid-2"><label class="storage-mode-option"><input type="checkbox" id="prefAutoPrint" checked><div><b>Auto Print Receipt</b><div class="fs-xs text-muted">Order complete hone par receipt print preference save hogi.</div></div></label>' +
      '<label class="storage-mode-option"><input type="checkbox" id="prefSound" checked><div><b>Notification Sound</b><div class="fs-xs text-muted">New order / status notifications ke liye.</div></div></label></div>' +
      '<button class="btn btn-primary mt-12" onclick="saveRolePreferences()"><i class="fas fa-save"></i> Save Preferences</button></div>' +
      '<div class="card"><h3><i class="fas fa-store"></i> Restaurant Information</h3>' +
      '<div class="grid grid-3"><div><label>Restaurant</label><input id="roleRestaurantName" readonly></div><div><label>Phone</label><input id="roleRestaurantPhone" readonly></div><div><label>Address</label><input id="roleRestaurantAddress" readonly></div></div></div>';
    content.appendChild(page);
    loadRolePreferences();
  }

  function prefKey(){ return 'smfoods_' + role + '_preferences_v1'; }
  function loadRolePreferences(){
    try {
      var p = JSON.parse(localStorage.getItem(prefKey()) || '{}');
      var a = document.getElementById('prefAutoPrint'); var s = document.getElementById('prefSound');
      if (a) a.checked = p.autoPrint !== false; if (s) s.checked = p.sound !== false;
      var n = document.getElementById('roleRestaurantName'); var ph = document.getElementById('roleRestaurantPhone'); var ad = document.getElementById('roleRestaurantAddress');
      if (n) n.value = window.APP?.settings?.name || "SM Food's"; if (ph) ph.value = window.APP?.settings?.phone || '0345-4202427'; if (ad) ad.value = window.APP?.settings?.address || 'Adda Jhok More';
    } catch (e) {}
  }
  window.saveRolePreferences = function(){
    localStorage.setItem(prefKey(), JSON.stringify({ autoPrint: document.getElementById('prefAutoPrint')?.checked !== false, sound: document.getElementById('prefSound')?.checked !== false }));
    toast('Preferences saved', 'success');
  };

  function addSettingsNav(){
    if (role === 'admin') return;
    var nav = document.querySelector('.sidebar-nav');
    var pageId = role === 'cashier' ? 'pageCashierSettings' : 'pageStaffSettings';
    if (!nav || nav.querySelector('[data-page="' + pageId + '"]')) return;
    var b = document.createElement('button'); b.className = 'nav-item'; b.dataset.page = pageId; b.dataset.tooltip = 'Settings';
    b.innerHTML = '<i class="fas fa-cog"></i><span class="nav-label">Settings</span>';
    nav.appendChild(b);
    b.addEventListener('click', function(){
      if (window.innerWidth <= 768) { document.getElementById('sidebar')?.classList.remove('mobile-open'); document.getElementById('sidebarOverlay')?.classList.remove('active'); }
    });
  }

  function wrapNavigation(){
    var original = window.navigateTo;
    if (typeof original !== 'function' || original.__secured) return;
    function secured(page){
      if (!allowed(page)) { deny(page); return false; }
      return original.apply(this, arguments);
    }
    secured.__secured = true; window.navigateTo = secured;
    document.addEventListener('click', function(e){
      var btn = e.target.closest ? e.target.closest('.nav-item[data-page]') : null;
      if (!btn) return;
      var p = btn.dataset.page;
      if (!allowed(p)) { e.preventDefault(); e.stopImmediatePropagation(); deny(p); }
    }, true);
  }

  document.addEventListener('DOMContentLoaded', function(){
    wrapNavigation(); // Synchronously right after DOM is ready
    injectLimitedSettings();
    addSettingsNav();
    injectAdminRolePasswords();
    setTimeout(function(){
      wrapNavigation();
      loadRolePreferences();
    }, 300);
  });
})();
