(function(){
  'use strict';
  var role = String(window.SM_ROLE || document.body?.dataset?.dashboardRole || 'admin').toLowerCase();
  var roleNames = { admin: 'Admin / Boss', cashier: 'Cashier', staff: 'Staff' };
  var permissions = {
    admin: new Set(['pageOrder','pagePending','pageOrders','pageShifts','pageTables','pageDelivery','pageReservations','pageMenu','pageDeals','pageInventory','pageExpenses','pageCustomers','pageVipCards','pageAnalytics','pageLoyalty','pageBirthdays','pageEmployees','pageAttendance','pageSalary','pageAdvances','pageKDS','pageReports','pageDeletedOrders','pageEditHistory','pageAuditLog','pageApprovals','pagePasswords','pageAiAssistant','pageSyncStatus','pageSettings']),
    cashier: new Set(['pageOrder','pagePending','pageOrders','pageShifts','pageTables','pageDelivery','pageReservations','pageCashierSettings']),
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
        if (role === 'admin') {
          var cfgOk = waConfig();
          if (otpEnabled() && cfgOk.number && cfgOk.key) {
            var passed = await adminOtpGate(res.actor || name);
            if (!passed) {
              try { window.SM_SECURE.logout(); } catch (e) {}
              if (typeof window.toast === 'function') window.toast('OTP verify nahi hua — login cancel.', 'warning');
              if (passEl) { passEl.value = ''; passEl.focus(); }
              return;
            }
          } else if (otpEnabled() && typeof window.toast === 'function') {
            window.toast('OTP skip: WhatsApp number / API key set nahi hai (Settings → WhatsApp).', 'warning', 6000);
          }
          window.__smAdminAuthed = true;
        }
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


  // ---------------------------------------------------------------
  // FORGOT PASSWORD — needs the CREATOR password. Only a salted hash of it is stored here
  // (never the readable password). Wrong attempts are rate-limited (5 tries → 60 s lock, doubling).
  // To change the creator password run:  node scripts/make-creator-hash.cjs "NewCreatorPassword"
  // ---------------------------------------------------------------
// compact SHA-256 (hex) — used so the creator password is never stored as readable text
function sha256hex(msg){
  function R(n,x){return (x>>>n)|(x<<(32-n));}
  var K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  var H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  var bytes=[],i,s=unescape(encodeURIComponent(msg));
  for(i=0;i<s.length;i++)bytes.push(s.charCodeAt(i));
  var l=bytes.length*8; bytes.push(0x80);
  while(bytes.length%64!==56)bytes.push(0);
  for(i=7;i>=0;i--)bytes.push(i>3?0:(l>>>(i*8))&255);
  var w=new Array(64);
  for(var o=0;o<bytes.length;o+=64){
    for(i=0;i<16;i++)w[i]=(bytes[o+i*4]<<24)|(bytes[o+i*4+1]<<16)|(bytes[o+i*4+2]<<8)|bytes[o+i*4+3];
    for(i=16;i<64;i++){var s0=R(7,w[i-15])^R(18,w[i-15])^(w[i-15]>>>3),s1=R(17,w[i-2])^R(19,w[i-2])^(w[i-2]>>>10);w[i]=(w[i-16]+s0+w[i-7]+s1)|0;}
    var a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
    for(i=0;i<64;i++){var S1=R(6,e)^R(11,e)^R(25,e),ch=(e&f)^(~e&g),t1=(h+S1+ch+K[i]+w[i])|0,S0=R(2,a)^R(13,a)^R(22,a),mj=(a&b)^(a&c)^(b&c),t2=(S0+mj)|0;h=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;}
    H[0]=(H[0]+a)|0;H[1]=(H[1]+b)|0;H[2]=(H[2]+c)|0;H[3]=(H[3]+d)|0;H[4]=(H[4]+e)|0;H[5]=(H[5]+f)|0;H[6]=(H[6]+g)|0;H[7]=(H[7]+h)|0;
  }
  var out='';for(i=0;i<8;i++)out+=('00000000'+(H[i]>>>0).toString(16)).slice(-8);return out;
}
function creatorHash(pw,salt,rounds){var h=sha256hex(salt+':'+pw);for(var i=0;i<rounds;i++)h=sha256hex(h+salt);return h;}

  var CREATOR = { salt: "smfoods-creator-eef53873c087", rounds: 20000, hash: "afe3b7f3e4a3518533c4717b905c19c62e8ccb4bef117ad6bf0c6c6c93e715f4" };
  var FP_KEY = 'sm_forgot_guard_v1';

  function fpGuard(){ try { return JSON.parse(localStorage.getItem(FP_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function fpSave(g){ try { localStorage.setItem(FP_KEY, JSON.stringify(g)); } catch (e) {} }
  function fpLockLeft(){ var g = fpGuard(); return Math.max(0, Math.ceil(((g.until || 0) - Date.now()) / 1000)); }
  function fpFail(){
    var g = fpGuard(); g.fails = (g.fails || 0) + 1;
    if (g.fails >= 5) { g.locks = (g.locks || 0) + 1; g.until = Date.now() + 60000 * Math.pow(2, Math.min(g.locks - 1, 5)); g.fails = 0; }
    fpSave(g);
  }
  function fpOk(){ fpSave({}); }
  function fpCheckCreator(pw){
    var h = creatorHash(String(pw), CREATOR.salt, CREATOR.rounds);
    var ok = h.length === CREATOR.hash.length, diff = 0;
    for (var i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ (CREATOR.hash.charCodeAt(i) || 0);
    return ok && diff === 0;
  }

  function injectForgot(){
    var btn = document.getElementById('loginBtn');
    if (!btn || document.getElementById('smForgotLink')) return;
    var a = document.createElement('a');
    a.id = 'smForgotLink'; a.href = '#'; a.textContent = 'Forgot password?';
    a.style.cssText = 'display:block;text-align:center;margin-top:10px;font-size:.85rem;color:var(--accent,#e67e22);font-weight:700;text-decoration:underline;cursor:pointer;';
    a.addEventListener('click', function (e) { e.preventDefault(); openForgot(); });
    btn.parentNode.insertBefore(a, btn.nextSibling);
  }

  function openForgot(){
    var old = document.getElementById('smForgotOverlay'); if (old) old.remove();
    var ov = document.createElement('div'); ov.id = 'smForgotOverlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:100002;background:rgba(43,27,20,.7);display:flex;align-items:center;justify-content:center;padding:16px;';
    var names = { admin: 'Admin / Boss', cashier: 'Cashier', staff: 'Staff / Kitchen' };
    ov.innerHTML =
      '<div style="background:#fff;border-radius:16px;width:min(420px,100%);padding:22px;box-shadow:0 24px 70px rgba(0,0,0,.45);">' +
        '<h3 style="margin:0 0 4px;"><i class="fas fa-key" style="color:var(--accent,#e67e22);"></i> Forgot Password</h3>' +
        '<p id="fpHelp" style="margin:0 0 12px;font-size:.85rem;color:#6a7a8a;">Password reset karne ke liye <b>Creator password</b> likhein.</p>' +
        '<div id="fpStep1">' +
          '<input id="fpCreator" type="password" autocomplete="off" placeholder="Creator password" style="width:100%;padding:11px 12px;border:1px solid #d8dee6;border-radius:10px;">' +
        '</div>' +
        '<div id="fpStep2" style="display:none;">' +
          '<label style="font-weight:700;font-size:.8rem;">Kis dashboard ka password reset karna hai?</label>' +
          '<select id="fpRole" style="width:100%;padding:10px;border:1px solid #d8dee6;border-radius:10px;margin:4px 0 10px;"></select>' +
          '<input id="fpNew" type="password" autocomplete="off" placeholder="Naya password (kam az kam 4 characters)" style="width:100%;padding:11px 12px;border:1px solid #d8dee6;border-radius:10px;margin-bottom:8px;">' +
          '<input id="fpNew2" type="password" autocomplete="off" placeholder="Naya password dobara" style="width:100%;padding:11px 12px;border:1px solid #d8dee6;border-radius:10px;">' +
        '</div>' +
        '<div id="fpMsg" style="min-height:1.3em;margin-top:10px;font-size:.85rem;color:#c0392b;font-weight:600;"></div>' +
        '<div style="display:flex;gap:8px;margin-top:12px;">' +
          '<button id="fpGo" type="button" class="btn btn-primary" style="flex:1;">Verify</button>' +
          '<button id="fpCancel" type="button" class="btn btn-outline">Cancel</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    var step = 1, $ = function (id) { return document.getElementById(id); };
    var sel = $('fpRole');
    ['admin', 'cashier', 'staff'].forEach(function (r) { var o = document.createElement('option'); o.value = r; o.textContent = names[r] + (r === role ? ' (is page ka)' : ''); if (r === role) o.selected = true; sel.appendChild(o); });
    function msg(t, ok){ var m = $('fpMsg'); m.textContent = t || ''; m.style.color = ok ? '#1e8449' : '#c0392b'; }
    function close(){ ov.remove(); }
    $('fpCancel').onclick = close;
    $('fpCreator').focus();
    async function go(){
      if (step === 1) {
        var left = fpLockLeft();
        if (left > 0) { msg('Bohat zyada galat koshishein. ' + left + ' second baad dobara try karein.'); return; }
        var pw = $('fpCreator').value;
        if (!pw) { msg('Creator password likhein.'); return; }
        $('fpGo').disabled = true; msg('Checking…', true);
        await new Promise(function (r) { setTimeout(r, 30); });          // let the "Checking…" text paint (hashing takes ~0.2 s)
        var good = fpCheckCreator(pw);
        $('fpGo').disabled = false;
        if (!good) { fpFail(); var l2 = fpLockLeft(); msg(l2 > 0 ? 'Galat password. ' + l2 + ' second ke liye lock.' : 'Creator password galat hai.'); $('fpCreator').value = ''; return; }
        fpOk(); step = 2; $('fpStep1').style.display = 'none'; $('fpStep2').style.display = 'block';
        $('fpHelp').textContent = 'Creator verify ho gaya. Ab naya password set karein.'; $('fpGo').textContent = 'Reset Password'; msg('');
        $('fpNew').focus();
      } else {
        var r = $('fpRole').value, n1 = $('fpNew').value.trim(), n2 = $('fpNew2').value.trim();
        if (n1.length < 4) { msg('Naya password kam az kam 4 characters ka ho.'); return; }
        if (n1 !== n2) { msg('Dono password match nahi karte.'); return; }
        var res = window.SM_SECURE && window.SM_SECURE.resetRolePassword ? window.SM_SECURE.resetRolePassword(r, n1) : { ok: false, message: 'Security module missing.' };
        if (!res.ok) { msg(res.message); return; }
        try {
          var log = JSON.parse(localStorage.getItem('sm_password_reset_log_v1') || '[]'); log.unshift({ at: new Date().toISOString(), role: r, page: role }); localStorage.setItem('sm_password_reset_log_v1', JSON.stringify(log.slice(0, 50)));
        } catch (e) {}
        msg(names[r] + ' ka password reset ho gaya. Ab naye password se login karein.', true);
        $('fpGo').style.display = 'none'; $('fpCancel').textContent = 'Close';
        var lp = document.getElementById('loginPassword'); if (lp) { lp.value = ''; }
      }
    }
    $('fpGo').onclick = go;
    ov.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } if (e.key === 'Escape') close(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectForgot); else injectForgot();


  // ---------------------------------------------------------------
  // ADMIN LOGIN OTP (WhatsApp, same number + TextMeBot key as the order-delete alerts)
  // After the right Admin password a 6-digit code is sent to the owner's WhatsApp number.
  // Valid 5 minutes, 3 wrong tries, resend every 30 s. If the message cannot be sent
  // (no internet / API problem) the Creator password can be used instead.
  // Turn on/off: Admin → Settings → Admin Login OTP.
  // ---------------------------------------------------------------
  var OTP_KEY = 'sm_admin_otp_v1';
  function otpEnabled(){ try { var v = JSON.parse(localStorage.getItem(OTP_KEY) || 'null'); return !(v && v.enabled === false); } catch (e) { return true; } }
  function waConfig(){
    var s = {}; try { s = JSON.parse(localStorage.getItem('sm_settings') || '{}') || {}; } catch (e) {}
    var A = (window.APP && window.APP.settings) || {};
    return { number: String(s.waNumber || A.waNumber || '').trim(), key: String(s.waApiKey || A.waApiKey || '').trim() };
  }
  function waDigits(n){ var p = String(n).replace(/[^0-9]/g, ''); if (p.indexOf('0') === 0) p = '92' + p.slice(1); else if (p.length === 10 && p.charAt(0) === '3') p = '92' + p; return p; }
  function maskNumber(n){ var p = waDigits(n); return p.length > 6 ? '+' + p.slice(0, 2) + '*****' + p.slice(-3) : '(number)'; }
  async function sendOtpWhatsApp(text){
    var c = waConfig();
    if (!c.number || !c.key) return { ok: false, reason: 'WhatsApp number / API key set nahi hai (Settings → WhatsApp).' };
    var url = 'https://api.textmebot.com/send.php?recipient=' + encodeURIComponent(waDigits(c.number)) + '&apikey=' + encodeURIComponent(c.key) + '&text=' + encodeURIComponent(text);
    try {
      var res = await fetch(url, { method: 'GET', mode: 'cors' });
      var body = ''; try { body = await res.text(); } catch (e) {}
      if (res.ok && !/(error|invalid|fail|not\s*found|expired)/i.test(body)) return { ok: true };
      if (!res.ok) return { ok: false, reason: 'WhatsApp service ne HTTP ' + res.status + ' diya.' };
      return { ok: false, reason: 'WhatsApp service ka jawab: ' + String(body).slice(0, 80) };
    } catch (e) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'Internet connection nahi hai.' };
      // browsers may block reading the reply; the message is usually still delivered via a plain GET
      try {
        await new Promise(function (r) { var im = new Image(); im.onload = im.onerror = function () { r(); }; im.src = url; setTimeout(r, 3000); });
        return { ok: true, unconfirmed: true };
      } catch (e2) { return { ok: false, reason: 'Internet / WhatsApp service tak pohanch nahi saka.' }; }
    }
  }
  function randomCode(){
    var n = 0;
    try { var u = new Uint32Array(1); (window.crypto || window.msCrypto).getRandomValues(u); n = u[0] % 1000000; } catch (e) { n = Math.floor(Math.random() * 1000000); }
    return ('000000' + n).slice(-6);
  }

  // Resolves true when the OTP (or creator override) was accepted.
  function adminOtpGate(operator){
    return new Promise(function (resolve) {
      var ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:100003;background:rgba(43,27,20,.78);display:flex;align-items:center;justify-content:center;padding:16px;';
      ov.innerHTML =
        '<div style="background:#fff;border-radius:16px;width:min(430px,100%);padding:22px;box-shadow:0 24px 70px rgba(0,0,0,.5);">' +
          '<h3 style="margin:0 0 4px;"><i class="fas fa-shield-halved" style="color:var(--accent,#e67e22);"></i> Admin Verification (OTP)</h3>' +
          '<p id="otpInfo" style="margin:0 0 12px;font-size:.88rem;color:#6a7a8a;">OTP bheja ja raha hai…</p>' +
          '<div id="otpMain"><input id="otpCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6-digit OTP" style="width:100%;padding:13px;border:2px solid #d8dee6;border-radius:12px;font-size:1.5rem;letter-spacing:8px;text-align:center;font-weight:800;"></div>' +
          '<div id="otpAlt" style="display:none;margin-top:10px;"><input id="otpCreator" type="password" autocomplete="off" placeholder="Creator password" style="width:100%;padding:11px 12px;border:1px solid #d8dee6;border-radius:10px;"></div>' +
          '<div id="otpMsg" style="min-height:1.3em;margin-top:10px;font-size:.85rem;color:#c0392b;font-weight:600;"></div>' +
          '<div style="display:flex;gap:8px;margin-top:10px;"><button id="otpGo" type="button" class="btn btn-primary" style="flex:1;">Verify</button><button id="otpResend" type="button" class="btn btn-outline" disabled>Resend</button><button id="otpCancel" type="button" class="btn btn-outline">Cancel</button></div>' +
          '<a id="otpAltLink" href="#" style="display:block;text-align:center;margin-top:12px;font-size:.82rem;color:var(--accent,#e67e22);font-weight:700;text-decoration:underline;">OTP nahi aaya? Creator password se continue karein</a>' +
        '</div>';
      document.body.appendChild(ov);
      var $ = function (id) { return document.getElementById(id); };
      var st = { hash: '', salt: '', exp: 0, tries: 0, sent: 0, sends: [], useCreator: false, done: false };
      function msg(t, ok){ var m = $('otpMsg'); m.textContent = t || ''; m.style.color = ok ? '#1e8449' : '#c0392b'; }
      function finish(ok){ if (st.done) return; st.done = true; clearInterval(tick); ov.remove(); resolve(ok); }
      var tick = setInterval(function () {
        var b = $('otpResend'); if (!b) return;
        var wait = Math.ceil((st.sent + 30000 - Date.now()) / 1000);
        if (wait > 0) { b.disabled = true; b.textContent = 'Resend (' + wait + 's)'; } else { b.disabled = false; b.textContent = 'Resend'; }
      }, 500);

      async function sendNew(){
        var now = Date.now();
        st.sends = st.sends.filter(function (t) { return now - t < 600000; });
        if (st.sends.length >= 5) { msg('Bohat zyada OTP maange gaye. 10 minute baad dobara try karein ya Creator password use karein.'); return; }
        var code = randomCode(), salt = 'otp' + now;
        st.salt = salt; st.hash = sha256hex(salt + ':' + code); st.exp = now + 300000; st.tries = 0; st.sent = now; st.sends.push(now);
        $('otpInfo').textContent = 'OTP bheja ja raha hai…'; $('otpResend').disabled = true;
        var text = '🔐 ADMIN LOGIN OTP\n\nCode: ' + code + '\nValid: 5 minutes\n\nLogin by: ' + operator + '\nTime: ' + new Date().toLocaleString() +
          '\n\nAgar ye aap nahi hain to Admin password foran badal dein.\n\n— SM Food\'s POS';
        var r = await sendOtpWhatsApp(text);
        code = null;
        if (r.ok) { $('otpInfo').textContent = 'OTP aapke WhatsApp number ' + maskNumber(waConfig().number) + ' par bhej diya gaya' + (r.unconfirmed ? ' (confirm nahi ho saka — na aaye to Resend karein)' : '') + '. 5 minute tak valid hai.'; msg(''); $('otpCode').focus(); }
        else { $('otpInfo').textContent = 'OTP bhej nahi saka.'; msg(r.reason + ' Creator password se continue kar sakte hain.'); showAlt(true); }
      }
      function showAlt(on){
        st.useCreator = on; $('otpAlt').style.display = on ? 'block' : 'none'; $('otpMain').style.display = on ? 'none' : 'block';
        $('otpAltLink').textContent = on ? 'OTP se verify karein' : 'OTP nahi aaya? Creator password se continue karein';
        (on ? $('otpCreator') : $('otpCode')).focus();
      }
      async function verify(){
        if (st.useCreator) {
          var left = fpLockLeft(); if (left > 0) { msg('Bohat zyada galat koshishein. ' + left + ' second baad try karein.'); return; }
          var pw = $('otpCreator').value; if (!pw) { msg('Creator password likhein.'); return; }
          $('otpGo').disabled = true; msg('Checking…', true); await new Promise(function (r) { setTimeout(r, 30); });
          var good = fpCheckCreator(pw); $('otpGo').disabled = false;
          if (!good) { fpFail(); msg(fpLockLeft() > 0 ? 'Galat password. Kuch der ke liye lock.' : 'Creator password galat hai.'); $('otpCreator').value = ''; return; }
          fpOk(); finish(true); return;
        }
        var c = String($('otpCode').value || '').replace(/\D/g, '');
        if (c.length !== 6) { msg('6-digit OTP likhein.'); return; }
        if (!st.hash) { msg('Pehle OTP bheja jaye (Resend).'); return; }
        if (Date.now() > st.exp) { msg('OTP expire ho gaya. Resend karein.'); return; }
        if (st.tries >= 3) { msg('3 galat koshishein ho chuki. Naya OTP (Resend) mangwayein.'); return; }
        if (sha256hex(st.salt + ':' + c) === st.hash) { finish(true); return; }
        st.tries++; $('otpCode').value = '';
        msg(st.tries >= 3 ? 'Galat OTP. Ab naya OTP mangwayein.' : 'Galat OTP. ' + (3 - st.tries) + ' koshish baqi.');
      }
      $('otpGo').onclick = verify;
      $('otpResend').onclick = sendNew;
      $('otpCancel').onclick = function () { finish(false); };
      $('otpAltLink').onclick = function (e) { e.preventDefault(); showAlt(!st.useCreator); };
      ov.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); verify(); } if (e.key === 'Escape') finish(false); });
      sendNew();
    });
  }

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
    if (next.length < 6) { toast('New password must be at least 6 characters', 'error'); return; }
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
      '<p class="text-muted fs-sm mb-12">Har dashboard (Admin, Cashier, Staff) ka apna independent password hai. Koi bhi password change karne ke liye Admin ka CURRENT password yahan backend par verify hota hai — sirf browser check nahi.</p>' +
      '<div class="pw-status-line" style="margin-bottom:10px;">Loading…</div>' +
      '<div class="grid grid-3"><div><label>Admin Current Password</label><input id="adminCurrentPassword" type="password" autocomplete="off"></div></div>' +
      '<div class="grid grid-3 mt-12">' +
        '<div><label>Admin — New Password</label><input id="adminadminNewPassword" type="password" autocomplete="off"></div>' +
        '<div><label>Admin — Confirm</label><input id="adminadminConfirmPassword" type="password" autocomplete="off"></div>' +
        '<div style="align-self:end;"><button class="btn btn-primary" onclick="submitPasswordChange(\'admin\')" style="width:100%;"><i class="fas fa-key"></i> Update Admin Password</button></div>' +
      '</div>' +
      '<div class="grid grid-3 mt-12">' +
        '<div><label>Cashier — New Password</label><input id="admincashierNewPassword" type="password" autocomplete="off"></div>' +
        '<div><label>Cashier — Confirm</label><input id="admincashierConfirmPassword" type="password" autocomplete="off"></div>' +
        '<div style="align-self:end;"><button class="btn btn-primary" onclick="submitPasswordChange(\'cashier\')" style="width:100%;"><i class="fas fa-cash-register"></i> Update Cashier Password</button></div>' +
      '</div>' +
      '<div class="grid grid-3 mt-12">' +
        '<div><label>Staff — New Password</label><input id="adminstaffNewPassword" type="password" autocomplete="off"></div>' +
        '<div><label>Staff — Confirm</label><input id="adminstaffConfirmPassword" type="password" autocomplete="off"></div>' +
        '<div style="align-self:end;"><button class="btn btn-primary" onclick="submitPasswordChange(\'staff\')" style="width:100%;"><i class="fas fa-user-gear"></i> Update Staff Password</button></div>' +
      '</div>' +
      '<div class="info-banner mt-12"><i class="fas fa-circle-info"></i> Changing one dashboard\'s password never changes the other two. Passwords are never stored as plain text — only a salted hash is kept, in Script Properties, never in a Sheet cell. Changing a password logs out every other open session for that dashboard.</div>';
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
