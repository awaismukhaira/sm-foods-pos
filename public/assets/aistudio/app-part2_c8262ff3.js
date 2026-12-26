/* ============================================================
   SM FOOD'S POS — APP.JS (Part 2) — FULL UPDATED
   ------------------------------------------------------------
   Customers + Loyalty + Employees + Attendance + Salary
   Tables + KDS + Delivery + Reservations + Settings Extras
   + WhatsApp notifications (salary, advance, birthday auto-wish)
   ============================================================ */

(function(window){
  'use strict';

  const APP = window.APP;
  if(!APP){
    console.error('APP not found — Part 1 load nahi hui');
    return;
  }

  const {
    toast, openModal, closeModal, escapeHtml, escapeStr, money, today,
    formatDate, formatDateOnly, uid, nowTime, showLoading, hideLoading,
    saveFile, saveToLocalStorage, calcTier,
    daysInMonth_, countAbsenceForMonth, calcAbsentDeduction
  } = window;


  // ============================================================
  // 1. CUSTOMER STATS & RENDERING
  // ============================================================
  function renderCustomerStats(){
    const el = document.getElementById('customerStats');
    if(!el) return;

    const total = APP.customers.length;
    const totalSpent = APP.customers.reduce((s, c) => s + (c.totalSpent || 0), 0);
    const totalPoints = APP.customers.reduce((s, c) => s + (c.points || 0), 0);
    const platinum = APP.customers.filter(c => c.tier === 'Platinum').length;
    const gold = APP.customers.filter(c => c.tier === 'Gold').length;

    el.innerHTML = `
      <div class="stat-card">
        <div class="label">Total Customers</div>
        <div class="value">${total}</div>
        <div class="sub">All registered</div>
      </div>
      <div class="stat-card green">
        <div class="label">Total Revenue</div>
        <div class="value">Rs. ${money(totalSpent)}</div>
      </div>
      <div class="stat-card warning">
        <div class="label">Loyalty Points</div>
        <div class="value">${totalPoints}</div>
        <div class="sub">Outstanding</div>
      </div>
      <div class="stat-card purple">
        <div class="label">Premium Members</div>
        <div class="value">${platinum + gold}</div>
        <div class="sub">${platinum} Platinum, ${gold} Gold</div>
      </div>
    `;
  }

  function tierBadgeClass(tier){
    const map = { Bronze:'tier-bronze', Silver:'tier-silver', Gold:'tier-gold', Platinum:'tier-platinum' };
    return map[tier] || 'tier-bronze';
  }

  function tierIcon(tier){
    const map = { Bronze:'fa-medal', Silver:'fa-award', Gold:'fa-crown', Platinum:'fa-gem' };
    return map[tier] || 'fa-medal';
  }

  function renderCustomers(){
    renderCustomerStats();

    const el = document.getElementById('customersList');
    if(!el) return;

    const q = (document.getElementById('custSearch')?.value || '').toLowerCase().trim();
    const tierFilter = document.getElementById('custTierFilter')?.value || 'all';
    const sortBy = document.getElementById('custSort')?.value || 'recent';

    let list = [...APP.customers];

    if(q){
      list = list.filter(c =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
      );
    }
    if(tierFilter !== 'all') list = list.filter(c => c.tier === tierFilter);

    switch(sortBy){
      case 'spent': list.sort((a,b) => (b.totalSpent||0) - (a.totalSpent||0)); break;
      case 'points': list.sort((a,b) => (b.points||0) - (a.points||0)); break;
      case 'visits': list.sort((a,b) => (b.visits||0) - (a.visits||0)); break;
      case 'name': list.sort((a,b) => (a.name||'').localeCompare(b.name||'')); break;
      default: list.sort((a,b) => new Date(b.createdAt||0) - new Date(a.createdAt||0));
    }

    if(list.length === 0){
      el.innerHTML = `
        <div class="empty-state">
          <i class="fas fa-users"></i>
          <h4>${q || tierFilter !== 'all' ? 'No matching customers' : 'No customers yet'}</h4>
          <p>Click "Add Customer" to begin</p>
        </div>`;
      return;
    }

    el.innerHTML = `
      <div class="grid grid-auto-lg">
        ${list.map(c => `
          <div class="entity-card" onclick="viewCustomer('${escapeStr(c.id)}')">
            <div class="flex gap-12">
              <div class="avatar">${escapeHtml(String(c.name||'?').charAt(0).toUpperCase())}</div>
              <div class="info">
                <div class="name">${escapeHtml(c.name || 'Unknown')}</div>
                <div class="role"><i class="fas fa-phone fa-xs"></i> ${escapeHtml(c.phone || '-')}</div>
              </div>
              <div>
                <span class="tier-badge ${tierBadgeClass(c.tier)}">
                  <i class="fas ${tierIcon(c.tier)}"></i> ${c.tier}
                </span>
              </div>
            </div>
            <div class="stats">
              <div><div class="val text-accent">${c.points || 0}</div><div class="lbl">Points</div></div>
              <div><div class="val">Rs. ${money(c.totalSpent || 0)}</div><div class="lbl">Spent</div></div>
              <div><div class="val">${c.visits || 0}</div><div class="lbl">Visits</div></div>
            </div>
            <div class="flex gap-4 mt-12" style="flex-wrap:wrap;">
              <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();viewCustomer('${escapeStr(c.id)}')">
                <i class="fas fa-eye"></i>
              </button>
              <button class="btn btn-primary btn-sm" onclick="event.stopPropagation();openCustomerModal('${escapeStr(c.id)}')">
                <i class="fas fa-edit"></i>
              </button>
              <button class="btn btn-success btn-sm" onclick="event.stopPropagation();whatsappCustomer('${escapeStr(c.id)}')">
                <i class="fab fa-whatsapp"></i>
              </button>
              <button class="btn btn-danger btn-sm" onclick="event.stopPropagation();deleteCustomer('${escapeStr(c.id)}')">
                <i class="fas fa-trash"></i>
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }


  // ============================================================
  // 2. CUSTOMER CRUD
  // ============================================================
  function openCustomerModal(id){
    const isEdit = !!id;
    document.getElementById('custModalTitle').innerHTML = 
      `<i class="fas fa-user-${isEdit?'edit':'plus'}"></i> ${isEdit?'Edit':'Add'} Customer`;
    document.getElementById('editCustId').value = id || '';

    if(isEdit){
      const c = APP.customers.find(x => x.id === id);
      if(!c) return;
      document.getElementById('mName').value = c.name || '';
      document.getElementById('mPhone').value = c.phone || '';
      document.getElementById('mEmail').value = c.email || '';
      document.getElementById('mCnic').value = c.cnic || '';
      document.getElementById('mDob').value = c.dob || '';
      document.getElementById('mGender').value = c.gender || '';
      document.getElementById('mAddress').value = c.address || '';
      document.getElementById('mNotes').value = c.notes || '';
      document.getElementById('manualPointsBox').style.display = 'block';
      document.getElementById('mPointsAdjust').value = 0;
      document.getElementById('mPointsNote').value = '';
    } else {
      ['mName','mPhone','mEmail','mCnic','mDob','mAddress','mNotes'].forEach(fid => 
        document.getElementById(fid).value = '');
      document.getElementById('mGender').value = '';
      document.getElementById('manualPointsBox').style.display = 'none';
    }

    openModal('customerModal');
    setTimeout(() => document.getElementById('mName').focus(), 100);
  }

  async function saveCustomer(){
    const id = document.getElementById('editCustId').value;
    const name = document.getElementById('mName').value.trim();
    const phone = document.getElementById('mPhone').value.trim();

    if(!name){ toast('Name required', 'error'); return; }
    if(!phone){ toast('Phone required', 'error'); return; }

    const email = document.getElementById('mEmail').value.trim();
    const cnic = document.getElementById('mCnic').value.trim();
    const dob = document.getElementById('mDob').value;
    const gender = document.getElementById('mGender').value;
    const address = document.getElementById('mAddress').value.trim();
    const notes = document.getElementById('mNotes').value.trim();

    if(id){
      const c = APP.customers.find(x => x.id === id);
      if(!c){ toast('Customer not found', 'error'); return; }

      const dup = APP.customers.find(x => x.id !== id && x.phone === phone);
      if(dup){ toast('Phone already exists', 'error'); return; }

      Object.assign(c, { name, phone, email, cnic, dob, gender, address, notes });

      const adj = Number(document.getElementById('mPointsAdjust').value) || 0;
      if(adj !== 0){
        c.points = Math.max(0, (c.points || 0) + adj);
        APP.pointsHistory.push({
          id: uid('PH'),
          customerId: c.id, customerName: c.name,
          type: adj > 0 ? 'earned' : 'redeemed',
          points: Math.abs(adj),
          timestamp: new Date().toISOString(),
          note: document.getElementById('mPointsNote').value.trim() || `Manual ${adj > 0 ? 'add' : 'remove'}`
        });
        await saveFile('pointsHistory', APP.pointsHistory);
      }

      await saveFile('customers', APP.customers);
      toast('Customer updated', 'success');
    } else {
      if(APP.customers.find(c => c.phone === phone)){
        toast('Phone already exists', 'error'); return;
      }

      APP.customers.push({
        id: uid('CUST'),
        name, phone, email, cnic, dob, gender, address, notes,
        points: 0, totalSpent: 0, visits: 0,
        tier: 'Bronze',
        createdAt: new Date().toISOString(),
        lastVisit: null
      });

      await saveFile('customers', APP.customers);
      toast('Customer added', 'success');
    }

    closeModal('customerModal');
    renderCustomers();
  }

  async function deleteCustomer(id){
    const c = APP.customers.find(x => x.id === id);
    if(!c) return;
    if(!confirm(`Delete "${c.name}"?`)) return;

    APP.customers = APP.customers.filter(x => x.id !== id);
    await saveFile('customers', APP.customers);
    renderCustomers();
    toast('Customer deleted', 'success');
  }

  function viewCustomer(id){
    const c = APP.customers.find(x => x.id === id);
    if(!c) return;

    window._currentCustomerId = id;

    let html = `
      <div style="background:linear-gradient(135deg,#2b1b14,#5a2e1e);color:#fff;border-radius:16px;padding:20px;margin-bottom:16px;">
        <div class="flex gap-12 mb-12">
          <div class="avatar" style="width:60px;height:60px;font-size:1.6rem;background:rgba(255,255,255,.15);color:#fff;display:flex;align-items:center;justify-content:center;border-radius:50%;">
            ${escapeHtml(String(c.name||'?').charAt(0).toUpperCase())}
          </div>
          <div style="flex:1;">
            <div style="font-size:1.4rem;font-weight:800;margin-bottom:4px;">${escapeHtml(c.name)}</div>
            <div style="opacity:.85;font-size:.88rem;">
              <div><i class="fas fa-phone"></i> ${escapeHtml(c.phone)}</div>
              ${c.email ? `<div><i class="fas fa-envelope"></i> ${escapeHtml(c.email)}</div>` : ''}
            </div>
            <div class="mt-8">
              <span class="tier-badge ${tierBadgeClass(c.tier)}" style="background:rgba(255,255,255,.15);color:#fff;">
                <i class="fas ${tierIcon(c.tier)}"></i> ${c.tier}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div class="grid grid-3 mb-16">
        <div class="stat-card"><div class="label">Points</div><div class="value text-accent">${c.points || 0}</div></div>
        <div class="stat-card green"><div class="label">Total Spent</div><div class="value">Rs. ${money(c.totalSpent || 0)}</div></div>
        <div class="stat-card blue"><div class="label">Visits</div><div class="value">${c.visits || 0}</div></div>
      </div>

      <div class="card" style="padding:14px;background:var(--soft);">
        <div class="grid grid-2" style="gap:8px;">
          ${c.dob ? `<div><b>DOB:</b> ${c.dob}</div>` : ''}
          ${c.gender ? `<div><b>Gender:</b> ${escapeHtml(c.gender)}</div>` : ''}
          ${c.cnic ? `<div><b>CNIC:</b> ${escapeHtml(c.cnic)}</div>` : ''}
          <div><b>Since:</b> ${formatDateOnly(c.createdAt)}</div>
        </div>
        ${c.address ? `<div class="mt-8"><b>Address:</b> ${escapeHtml(c.address)}</div>` : ''}
        ${c.notes ? `<div class="mt-8"><b>Notes:</b> ${escapeHtml(c.notes)}</div>` : ''}
      </div>
    `;

    const myHistory = APP.pointsHistory.filter(h => h.customerId === id).reverse().slice(0, 20);
    if(myHistory.length > 0){
      html += `
        <h4 class="mt-16 mb-8"><i class="fas fa-history"></i> Recent Points Activity</h4>
        <div class="table-wrap">
          <table class="table-compact">
            <thead><tr><th>Date</th><th>Type</th><th>Points</th><th>Note</th></tr></thead>
            <tbody>
              ${myHistory.map(h => `
                <tr>
                  <td>${formatDate(h.timestamp)}</td>
                  <td><span class="badge ${h.type === 'earned' ? 'badge-success' : 'badge-warning'}">
                    ${h.type === 'earned' ? '+ Earned' : '− Redeemed'}
                  </span></td>
                  <td><b>${h.points}</b></td>
                  <td>${escapeHtml(h.note || '')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    document.getElementById('custDetailContent').innerHTML = html;
    openModal('custDetailModal');
  }

  function editFromDetail(){
    const id = window._currentCustomerId;
    if(!id) return;
    closeModal('custDetailModal');
    setTimeout(() => openCustomerModal(id), 200);
  }

  function whatsappFromDetail(){
    const id = window._currentCustomerId;
    if(!id) return;
    whatsappCustomer(id);
  }

  async function whatsappCustomer(id){
    const c = APP.customers.find(x => x.id === id);
    if(!c) return;

    const msg = `Hello ${c.name}! 🍕\n\nThank you for being our valued customer at SM Food's.\n\nYour Loyalty Status:\n• Points: ${c.points || 0}\n• Tier: ${c.tier}\n• Total Visits: ${c.visits || 0}\n\nVisit us again for more delicious food!\n\nSM Food's\n📞 0345-4202427 | 0329-6340139\n📍 Adda Jhok More`;

    let phone = String(c.phone || '').replace(/[^0-9]/g, '');
    if(!phone){
      toast('Customer phone missing', 'error');
      return;
    }
    if(phone.startsWith('0')) phone = '92' + phone.slice(1);
    else if(phone.length === 10 && phone.startsWith('3')) phone = '92' + phone;

    const apiKey = String(APP.settings?.waApiKey || '').trim();
    if(!apiKey){
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
      return;
    }

    try{
      showLoading();
      const url = `https://api.textmebot.com/send.php?recipient=${encodeURIComponent(phone)}&apikey=${encodeURIComponent(apiKey)}&text=${encodeURIComponent(msg)}`;
      const res = await fetch(url, { method: 'GET', mode: 'cors' });
      const txt = await res.text();
      hideLoading();
      let ok = false;
      try{ ok = JSON.parse(txt).success === true || JSON.parse(txt).status === 'success'; }
      catch(_){ ok = res.ok; }
      if(ok) toast('WhatsApp message sent', 'success');
      else {
        toast('TextMeBot failed, opening WhatsApp Web', 'warning');
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
      }
    }catch(err){
      hideLoading();
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
    }
  }


  // ============================================================
  // 3. LOYALTY
  // ============================================================
  function renderLoyalty(){
    const el = document.getElementById('loyaltyStats');
    if(!el) return;

    const totalPoints = APP.customers.reduce((s, c) => s + (c.points || 0), 0);
    const totalRedeemed = APP.pointsHistory.filter(h => h.type === 'redeemed').reduce((s, h) => s + (h.points || 0), 0);
    const totalEarned = APP.pointsHistory.filter(h => h.type === 'earned').reduce((s, h) => s + (h.points || 0), 0);
    const redeemableValue = Math.floor(totalPoints / APP.loyaltySettings.redeemPoints) * APP.loyaltySettings.redeemValue;

    el.innerHTML = `
      <div class="stat-card"><div class="label">Total Points</div><div class="value">${totalPoints}</div></div>
      <div class="stat-card green"><div class="label">Points Earned</div><div class="value">${totalEarned}</div></div>
      <div class="stat-card warning"><div class="label">Points Redeemed</div><div class="value">${totalRedeemed}</div></div>
      <div class="stat-card purple"><div class="label">Redeemable</div><div class="value">Rs. ${money(redeemableValue)}</div></div>
    `;

    const disp = document.getElementById('loyaltyDisplay');
    if(disp) disp.textContent = `${APP.loyaltySettings.pointsPer100} pt per Rs. 100 | ${APP.loyaltySettings.redeemPoints} pts = Rs. ${APP.loyaltySettings.redeemValue}`;

    const a = document.getElementById('setPointsPer100');
    const b = document.getElementById('setRedeemPoints');
    const cc = document.getElementById('setRedeemValue');
    if(a) a.value = APP.loyaltySettings.pointsPer100;
    if(b) b.value = APP.loyaltySettings.redeemPoints;
    if(cc) cc.value = APP.loyaltySettings.redeemValue;

    renderPointsHistory();
  }

  function renderPointsHistory(){
    const el = document.getElementById('pointsHistory');
    if(!el) return;

    const history = [...APP.pointsHistory].reverse().slice(0, 100);
    if(history.length === 0){
      el.innerHTML = `<div class="empty-state" style="padding:20px;"><p>No points history</p></div>`;
      return;
    }

    el.innerHTML = `<div class="table-wrap">
      <table class="table-compact">
        <thead><tr><th>Date</th><th>Customer</th><th>Type</th><th>Points</th><th>Note</th></tr></thead>
        <tbody>
          ${history.map(h => `
            <tr>
              <td>${formatDate(h.timestamp)}</td>
              <td>${escapeHtml(h.customerName || '-')}</td>
              <td><span class="badge ${h.type === 'earned' ? 'badge-success' : 'badge-warning'}">
                ${h.type === 'earned' ? '+ Earned' : '− Redeemed'}
              </span></td>
              <td><b>${h.points}</b></td>
              <td>${escapeHtml(h.note || '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>`;
  }

  async function saveLoyaltySettings(){
    APP.loyaltySettings = {
      pointsPer100: Number(document.getElementById('setPointsPer100').value) || 1,
      redeemPoints: Number(document.getElementById('setRedeemPoints').value) || 100,
      redeemValue: Number(document.getElementById('setRedeemValue').value) || 50
    };
    await saveFile('loyaltySettings', APP.loyaltySettings);
    renderLoyalty();
    toast('Loyalty settings saved', 'success');
  }

  async function clearPointsHistory(){
    if(!confirm('Clear ALL points history?')) return;
    APP.pointsHistory = [];
    await saveFile('pointsHistory', APP.pointsHistory);
    renderLoyalty();
    toast('History cleared', 'success');
  }

  function openRedeemModal(){
    const eligible = APP.customers.filter(c => (c.points || 0) >= APP.loyaltySettings.redeemPoints);
    if(eligible.length === 0){
      toast(`No customer has ${APP.loyaltySettings.redeemPoints}+ points`, 'warning');
      return;
    }

    const sel = document.getElementById('redeemCustomer');
    sel.innerHTML = '<option value="">Select customer...</option>' +
      eligible.map(c => `<option value="${c.id}">${escapeHtml(c.name)} — ${c.points} points</option>`).join('');

    sel.onchange = () => {
      const c = eligible.find(x => x.id === sel.value);
      const avail = c ? (c.points || 0) : 0;
      document.getElementById('redeemAvailable').innerHTML = `<b>${avail}</b>`;
      if(c) document.getElementById('redeemPoints').value = APP.loyaltySettings.redeemPoints;
      calcRedeem();
    };

    document.getElementById('redeemAvailable').innerHTML = '<b>0</b>';
    document.getElementById('redeemPoints').value = APP.loyaltySettings.redeemPoints;
    document.getElementById('redeemDiscount').innerHTML = '<b>Rs. 0</b>';
    document.getElementById('redeemHintText').textContent = 
      `Minimum ${APP.loyaltySettings.redeemPoints} points required`;

    openModal('redeemModal');
  }

  function calcRedeem(){
    const sel = document.getElementById('redeemCustomer');
    const c = APP.customers.find(x => x.id === sel.value);
    const available = c ? (c.points || 0) : 0;
    const pts = Number(document.getElementById('redeemPoints').value) || 0;
    const value = Math.floor(pts / APP.loyaltySettings.redeemPoints) * APP.loyaltySettings.redeemValue;

    document.getElementById('redeemAvailable').innerHTML = `<b>${available}</b>`;
    document.getElementById('redeemDiscount').innerHTML = `<b>Rs. ${money(value)}</b>`;

    const hint = document.getElementById('redeemHint');
    const hintText = document.getElementById('redeemHintText');

    if(pts > available){
      hint.className = 'info-banner danger';
      hintText.textContent = `Not enough points! Available: ${available}`;
    } else if(pts < APP.loyaltySettings.redeemPoints){
      hint.className = 'info-banner warn';
      hintText.textContent = `Minimum ${APP.loyaltySettings.redeemPoints} points required`;
    } else {
      hint.className = 'info-banner success';
      hintText.textContent = `Customer will get Rs. ${money(value)} discount`;
    }
  }

  async function confirmRedeem(){
    const sel = document.getElementById('redeemCustomer');
    const id = sel.value;
    const pts = Number(document.getElementById('redeemPoints').value) || 0;

    if(!id){ toast('Select a customer', 'error'); return; }
    const c = APP.customers.find(x => x.id === id);
    if(!c){ toast('Not found', 'error'); return; }
    if(pts > (c.points || 0)){ toast('Not enough points', 'error'); return; }
    if(pts < APP.loyaltySettings.redeemPoints){
      toast(`Minimum ${APP.loyaltySettings.redeemPoints} required`, 'error'); return;
    }

    const discount = Math.floor(pts / APP.loyaltySettings.redeemPoints) * APP.loyaltySettings.redeemValue;
    c.points = Math.max(0, (c.points || 0) - pts);

    APP.pointsHistory.push({
      id: uid('PH'),
      customerId: c.id, customerName: c.name,
      type: 'redeemed',
      points: pts, value: discount,
      timestamp: new Date().toISOString(),
      note: `Redeemed for Rs. ${discount} discount`
    });

    await saveFile('customers', APP.customers);
    await saveFile('pointsHistory', APP.pointsHistory);

    closeModal('redeemModal');
    renderCustomers();
    renderLoyalty();
    toast(`Redeemed ${pts} pts for Rs. ${discount}`, 'success');
  }


  // ============================================================
  // 4. BIRTHDAYS
  // ============================================================
  function renderBirthdays(){
    const el = document.getElementById('birthdaysList');
    if(!el) return;

    const filter = document.getElementById('bdFilter')?.value || '60';
    const todayDate = new Date();
    todayDate.setHours(0,0,0,0);

    const upcoming = APP.customers
      .filter(c => c.dob)
      .map(c => {
        const dob = new Date(c.dob);
        if(isNaN(dob.getTime())) return null;
        const next = new Date(todayDate.getFullYear(), dob.getMonth(), dob.getDate());
        if(next < todayDate) next.setFullYear(todayDate.getFullYear() + 1);
        const daysAway = Math.round((next - todayDate) / (1000*60*60*24));
        return { ...c, nextBirthday: next, daysAway };
      })
      .filter(Boolean);

    let filtered = upcoming;
    if(filter === 'today') filtered = upcoming.filter(c => c.daysAway === 0);
    else if(filter !== 'all') filtered = upcoming.filter(c => c.daysAway <= Number(filter));

    filtered.sort((a, b) => a.daysAway - b.daysAway);

    if(filtered.length === 0){
      el.innerHTML = `<div class="empty-state">
        <i class="fas fa-birthday-cake"></i><h4>No birthdays</h4>
        <p>Customer DOB add karo</p>
      </div>`;
      return;
    }

    el.innerHTML = filtered.map(c => {
      const isToday = c.daysAway === 0;
      const dateStr = c.nextBirthday.toLocaleDateString('en-US', { month:'long', day:'numeric' });

      return `
        <div class="res-card" style="border-left-color:${isToday?'var(--success)':'var(--accent)'};${isToday?'animation:pulse 2s infinite;':''}">
          <div class="flex gap-12" style="flex:1;">
            <div class="avatar" style="width:48px;height:48px;background:linear-gradient(135deg,#f39c12,#e67e22);">
              <i class="fas fa-birthday-cake"></i>
            </div>
            <div style="flex:1;min-width:0;">
              <div class="fw-800" style="font-size:1rem;">${escapeHtml(c.name)}</div>
              <div class="text-muted fs-sm">
                <i class="fas fa-phone"></i> ${escapeHtml(c.phone)} · ${dateStr}
              </div>
              <div class="mt-4">
                ${isToday 
                  ? '<span class="badge badge-success"><i class="fas fa-gift"></i> TODAY!</span>' 
                  : `<span class="badge badge-warning">In ${c.daysAway} day${c.daysAway !== 1 ? 's' : ''}</span>`}
                <span class="tier-badge ${tierBadgeClass(c.tier)}">
                  <i class="fas ${tierIcon(c.tier)}"></i> ${c.tier}
                </span>
              </div>
            </div>
          </div>
          <button class="btn btn-success btn-sm" onclick="wishBirthday('${escapeStr(c.id)}')">
            <i class="fab fa-whatsapp"></i> Wish
          </button>
        </div>
      `;
    }).join('');

    const todayList = upcoming.filter(c => c.daysAway === 0);
    if(todayList.length > 0){
      const banner = document.createElement('div');
      banner.className = 'card';
      banner.style.marginTop = '12px';
      banner.innerHTML = `
        <div class="info-banner success" style="margin-bottom:10px;">
          <i class="fas fa-birthday-cake"></i>
          <div>
            <b>${todayList.length} customer(s)</b> ka aaj birthday hai. Auto-send WhatsApp wishes via TextMeBot?
          </div>
        </div>
        <button class="btn btn-success" onclick="autoSendBirthdayWishes()">
          <i class="fab fa-whatsapp"></i> Auto-Send Birthday Wishes Now
        </button>
      `;
      el.insertBefore(banner, el.firstChild);
    }
  }

  // Manual wish (opens wa.me with pre-filled message and proper country code)
  function wishBirthday(id){
    const c = APP.customers.find(x => x.id === id);
    if(!c) return;

    const msg = `🎂 Happy Birthday, ${c.name}! 🎉\n\nSM Food's ki taraf se aapko dher saari duaein!\n\nAaj ke din aapke liye special offer:\n• 10% off on all orders\n• Free soft drink with any pizza\n\nVisit us today!\n📍 Adda Jhok More\n📞 0345-4202427\n\nEnjoy your special day! 🍕🎈`;

    let phone = String(c.phone || '').replace(/[^0-9]/g, '');
    if(!phone){ toast('Invalid phone', 'error'); return; }
    if(phone.startsWith('0')) phone = '92' + phone.slice(1);
    else if(phone.length === 10 && phone.startsWith('3')) phone = '92' + phone;

    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
  }

  // Auto-send birthday wishes to today's customers via TextMeBot
  async function autoSendBirthdayWishes(){
    if(!APP.settings.waNumber || !APP.settings.waApiKey){
      toast('WhatsApp settings not configured. Go to Settings.', 'error');
      return;
    }
    const todayDate = new Date();
    const todayList = APP.customers.filter(c => {
      if(!c.dob) return false;
      const d = new Date(c.dob);
      if(isNaN(d.getTime())) return false;
      return d.getMonth() === todayDate.getMonth() && d.getDate() === todayDate.getDate();
    });
    if(!todayList.length){ toast('No birthdays today', 'warning'); return; }

    if(!confirm(`Send birthday wishes to ${todayList.length} customer(s) via WhatsApp?`)) return;

    showLoading();
    let sent = 0, failed = 0;
    for(const c of todayList){
      let phone = String(c.phone || '').replace(/[^0-9]/g, '');
      if(!phone){ failed++; continue; }
      if(phone.startsWith('0')) phone = '92' + phone.slice(1);
      else if(phone.length === 10 && phone.startsWith('3')) phone = '92' + phone;

      const msg = `🎂 Happy Birthday, ${c.name}! 🎉\n\nSM Food's ki taraf se aapko dher saari duaein!\n\nAaj ke din aapke liye special offer:\n• 10% off on all orders\n• Free soft drink with any pizza\n\nVisit us today!\n📍 Adda Jhok More\n📞 0345-4202427\n\nEnjoy your special day! 🍕🎈`;

      const r = await window.sendWhatsAppMessage ? await window.sendWhatsAppMessage(msg, phone) : { ok:false };
      if(r && r.ok) sent++; else failed++;
      await new Promise(res => setTimeout(res, 1000));
    }
    hideLoading();
    toast(`Sent ${sent}, failed ${failed}`, sent > 0 ? 'success' : 'warning', 6000);
  }

  // Called once per day at first app load
  async function checkAndAutoSendBirthdayWishes(){
    try{
      const day = today();
      if(localStorage.getItem('smfoods_last_bd_wish_sent') === day) return;
      localStorage.setItem('smfoods_last_bd_wish_sent', day);
      const todayDate = new Date();
      const todayList = APP.customers.filter(c => {
        if(!c.dob || !c.phone) return false;
        const d = new Date(c.dob);
        if(isNaN(d.getTime())) return false;
        return d.getMonth() === todayDate.getMonth() && d.getDate() === todayDate.getDate();
      });
      if(!todayList.length) return;
      if(!APP.settings.waNumber || !APP.settings.waApiKey) return;
      if(APP.settings.waNotifyOnBirthday !== true) return;
      for(const c of todayList){
        let phone = String(c.phone || '').replace(/[^0-9]/g, '');
        if(phone.startsWith('0')) phone = '92' + phone.slice(1);
        else if(phone.length === 10 && phone.startsWith('3')) phone = '92' + phone;

        const msg = `🎂 Happy Birthday, ${c.name}! 🎉\n\nSM Food's ki taraf se aapko dher saari duaein!\n\nAaj ke din aapke liye special offer:\n• 10% off on all orders\n• Free soft drink with any pizza\n\nVisit us today!\n📍 Adda Jhok More\n📞 0345-4202427\n\nEnjoy your special day! 🍕🎈`;
        if(window.sendWhatsAppMessage) await window.sendWhatsAppMessage(msg, phone);
        await new Promise(res => setTimeout(res, 1500));
      }
    }catch(e){ console.warn('[Birthday auto]', e); }
  }


  // ============================================================
  // 5. EMPLOYEES
  // ============================================================
  function roleBadgeClass(role){
    const map = {
      'Admin':'role-admin','Manager':'role-manager','Cashier':'role-cashier',
      'Chef':'role-chef','Waiter':'role-waiter','Delivery Boy':'role-delivery','Cleaner':'role-cleaner'
    };
    return map[role] || 'role-cleaner';
  }

  function roleIcon(role){
    const map = {
      'Admin':'fa-shield-halved','Manager':'fa-user-tie','Cashier':'fa-cash-register',
      'Chef':'fa-utensils','Waiter':'fa-concierge-bell','Delivery Boy':'fa-motorcycle','Cleaner':'fa-broom'
    };
    return map[role] || 'fa-user';
  }

  function countAttendanceThisMonth(empId){
    const now = new Date();
    const prefix = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
    let count = 0;
    Object.keys(APP.attendance).forEach(date => {
      if(date.startsWith(prefix) && APP.attendance[date][empId] === 'present') count++;
    });
    return count;
  }

  function getPendingAdvance(empId){
    return APP.advances
      .filter(a => a.empId === empId && !a.deducted)
      .reduce((s, a) => s + (Number(a.amount) || 0), 0);
  }

  function renderEmployeeStats(){
    const el = document.getElementById('employeeStats');
    if(!el) return;

    const total = APP.employees.length;
    const active = APP.employees.filter(e => e.status === 'active').length;
    const totalSalary = APP.employees.filter(e => e.status === 'active')
      .reduce((s, e) => s + (Number(e.salary) || 0), 0);
    const pendingAdv = APP.advances.filter(a => !a.deducted)
      .reduce((s, a) => s + (Number(a.amount) || 0), 0);

    el.innerHTML = `
      <div class="stat-card"><div class="label">Total</div><div class="value">${total}</div></div>
      <div class="stat-card green"><div class="label">Active</div><div class="value">${active}</div></div>
      <div class="stat-card blue"><div class="label">Payroll</div><div class="value">Rs. ${money(totalSalary)}</div></div>
      <div class="stat-card warning"><div class="label">Advances Due</div><div class="value">Rs. ${money(pendingAdv)}</div></div>
    `;
  }

  function renderEmployees(){
    renderEmployeeStats();

    const el = document.getElementById('employeesList');
    if(!el) return;

    const q = (document.getElementById('empSearch')?.value || '').toLowerCase().trim();
    const roleFilter = document.getElementById('empRoleFilter')?.value || 'all';
    const statusFilter = document.getElementById('empStatusFilter')?.value || 'all';

    let list = [...APP.employees];
    if(q) list = list.filter(e => 
      (e.name||'').toLowerCase().includes(q) || 
      (e.phone||'').toLowerCase().includes(q) || 
      (e.cnic||'').toLowerCase().includes(q));
    if(roleFilter !== 'all') list = list.filter(e => e.role === roleFilter);
    if(statusFilter !== 'all') list = list.filter(e => e.status === statusFilter);

    list.sort((a,b) => (a.name||'').localeCompare(b.name||''));

    if(list.length === 0){
      el.innerHTML = `<div class="empty-state">
        <i class="fas fa-user-tie"></i><h4>No employees</h4>
        <p>Click "Add Employee" to begin</p>
      </div>`;
      return;
    }

    el.innerHTML = `<div class="grid grid-auto-lg">
      ${list.map(e => `
        <div class="entity-card" onclick="viewEmployee('${escapeStr(e.id)}')">
          <div class="flex gap-12">
            <div class="avatar">${escapeHtml(String(e.name||'?').charAt(0).toUpperCase())}</div>
            <div class="info">
              <div class="name">${escapeHtml(e.name||'Unknown')}</div>
              <div class="role">
                <span class="role-badge ${roleBadgeClass(e.role)}">
                  <i class="fas ${roleIcon(e.role)}"></i> ${escapeHtml(e.role||'-')}
                </span>
              </div>
              <div class="text-muted fs-xs mt-4">
                <i class="fas fa-phone"></i> ${escapeHtml(e.phone||'-')}
              </div>
            </div>
            <div>${e.status === 'active' 
              ? '<span class="badge badge-success">Active</span>' 
              : '<span class="badge badge-danger">Inactive</span>'}</div>
          </div>
          <div class="stats">
            <div><div class="val">Rs. ${money(e.salary||0)}</div><div class="lbl">Salary</div></div>
            <div><div class="val">${countAttendanceThisMonth(e.id)}</div><div class="lbl">Present</div></div>
            <div><div class="val">${getPendingAdvance(e.id) > 0 ? 'Rs. ' + money(getPendingAdvance(e.id)) : '0'}</div><div class="lbl">Advance</div></div>
          </div>
          <div class="flex gap-4 mt-12" style="flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" onclick="event.stopPropagation();viewEmployee('${escapeStr(e.id)}')">
              <i class="fas fa-eye"></i>
            </button>
            <button class="btn btn-primary btn-sm" onclick="event.stopPropagation();openEmployeeModal('${escapeStr(e.id)}')">
              <i class="fas fa-edit"></i>
            </button>
            <button class="btn btn-success btn-sm" onclick="event.stopPropagation();whatsappEmployeeById('${escapeStr(e.id)}')">
              <i class="fab fa-whatsapp"></i>
            </button>
            <button class="btn btn-danger btn-sm" onclick="event.stopPropagation();deleteEmployee('${escapeStr(e.id)}')">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </div>
      `).join('')}
    </div>`;
  }

  function openEmployeeModal(id){
    const isEdit = !!id;
    document.getElementById('empModalTitle').innerHTML = 
      `<i class="fas fa-user-${isEdit?'edit':'plus'}"></i> ${isEdit?'Edit':'Add'} Employee`;
    document.getElementById('editEmpId').value = id || '';

    if(isEdit){
      const e = APP.employees.find(x => x.id === id);
      if(!e) return;
      document.getElementById('eName').value = e.name || '';
      document.getElementById('ePhone').value = e.phone || '';
      document.getElementById('eRole').value = e.role || '';
      document.getElementById('eCnic').value = e.cnic || '';
      document.getElementById('eEmail').value = e.email || '';
      document.getElementById('eJoining').value = e.joining || today();
      document.getElementById('eSalary').value = e.salary || '';
      document.getElementById('eStatus').value = e.status || 'active';
      document.getElementById('eAddress').value = e.address || '';
      document.getElementById('eNotes').value = e.notes || '';
    } else {
      ['eName','ePhone','eCnic','eEmail','eSalary','eAddress','eNotes'].forEach(fid => 
        document.getElementById(fid).value = '');
      document.getElementById('eRole').value = '';
      document.getElementById('eJoining').value = today();
      document.getElementById('eStatus').value = 'active';
    }
    openModal('employeeModal');
    setTimeout(() => document.getElementById('eName').focus(), 100);
  }

  async function saveEmployee(){
    const id = document.getElementById('editEmpId').value;
    const name = document.getElementById('eName').value.trim();
    const phone = document.getElementById('ePhone').value.trim();
    const role = document.getElementById('eRole').value;
    const salary = Number(document.getElementById('eSalary').value) || 0;

    if(!name){ toast('Name required', 'error'); return; }
    if(!phone){ toast('Phone required', 'error'); return; }
    if(!role){ toast('Role required', 'error'); return; }
    if(salary <= 0){ toast('Valid salary required', 'error'); return; }

    const data = {
      name, phone, role,
      cnic: document.getElementById('eCnic').value.trim(),
      email: document.getElementById('eEmail').value.trim(),
      joining: document.getElementById('eJoining').value || today(),
      salary,
      status: document.getElementById('eStatus').value,
      address: document.getElementById('eAddress').value.trim(),
      notes: document.getElementById('eNotes').value.trim()
    };

    if(id){
      const e = APP.employees.find(x => x.id === id);
      if(!e) return;
      Object.assign(e, data);
      toast('Employee updated', 'success');
    } else {
      APP.employees.push({ id: uid('EMP'), ...data, createdAt: new Date().toISOString() });
      toast('Employee added', 'success');
    }

    await saveFile('employees', APP.employees);
    closeModal('employeeModal');
    renderEmployees();
  }

  async function deleteEmployee(id){
    const e = APP.employees.find(x => x.id === id);
    if(!e) return;
    if(!confirm(`Delete "${e.name}"?`)) return;
    APP.employees = APP.employees.filter(x => x.id !== id);
    await saveFile('employees', APP.employees);
    renderEmployees();
    toast('Employee deleted', 'success');
  }

  function viewEmployee(id){
    const e = APP.employees.find(x => x.id === id);
    if(!e) return;

    window._currentEmployeeId = id;

    const attThisMonth = countAttendanceThisMonth(e.id);
    const pendingAdv = getPendingAdvance(e.id);
    const totalPaid = APP.salaries.filter(s => s.empId === id)
      .reduce((sum, s) => sum + (Number(s.net) || 0), 0);

    let html = `
      <div style="background:linear-gradient(135deg,#2b1b14,#5a2e1e);color:#fff;border-radius:16px;padding:20px;margin-bottom:16px;">
        <div class="flex gap-12 mb-12">
          <div class="avatar" style="width:60px;height:60px;font-size:1.5rem;background:rgba(255,255,255,.15);color:#fff;display:flex;align-items:center;justify-content:center;border-radius:50%;">
            ${escapeHtml(String(e.name||'?').charAt(0).toUpperCase())}
          </div>
          <div style="flex:1;">
            <div style="font-size:1.4rem;font-weight:800;">${escapeHtml(e.name)}</div>
            <div style="opacity:.85;font-size:.88rem;">
              <div><i class="fas fa-phone"></i> ${escapeHtml(e.phone)}</div>
              ${e.email ? `<div><i class="fas fa-envelope"></i> ${escapeHtml(e.email)}</div>` : ''}
            </div>
            <div class="flex gap-6 mt-8">
              <span class="role-badge ${roleBadgeClass(e.role)}" style="background:rgba(255,255,255,.15);color:#fff;">
                <i class="fas ${roleIcon(e.role)}"></i> ${escapeHtml(e.role)}
              </span>
              ${e.status === 'active' 
                ? '<span class="badge badge-success">Active</span>' 
                : '<span class="badge badge-danger">Inactive</span>'}
            </div>
          </div>
        </div>
      </div>

      <div class="grid grid-4 mb-16">
        <div class="stat-card"><div class="label">Salary</div><div class="value">Rs. ${money(e.salary||0)}</div></div>
        <div class="stat-card green"><div class="label">Present</div><div class="value">${attThisMonth}</div></div>
        <div class="stat-card warning"><div class="label">Advance</div><div class="value">Rs. ${money(pendingAdv)}</div></div>
        <div class="stat-card blue"><div class="label">Total Paid</div><div class="value">Rs. ${money(totalPaid)}</div></div>
      </div>

      <div class="card" style="padding:14px;background:var(--soft);">
        <div class="grid grid-2" style="gap:8px;">
          ${e.cnic ? `<div><b>CNIC:</b> ${escapeHtml(e.cnic)}</div>` : ''}
          ${e.joining ? `<div><b>Joined:</b> ${formatDateOnly(e.joining)}</div>` : ''}
        </div>
        ${e.address ? `<div class="mt-8"><b>Address:</b> ${escapeHtml(e.address)}</div>` : ''}
        ${e.notes ? `<div class="mt-8"><b>Notes:</b> ${escapeHtml(e.notes)}</div>` : ''}
      </div>
    `;

    document.getElementById('empDetailContent').innerHTML = html;
    openModal('empDetailModal');
  }

  function editEmployeeFromDetail(){
    const id = window._currentEmployeeId;
    if(!id) return;
    closeModal('empDetailModal');
    setTimeout(() => openEmployeeModal(id), 200);
  }

  function whatsappEmployeeFromDetail(){
    const id = window._currentEmployeeId;
    if(!id) return;
    whatsappEmployeeById(id);
  }

  function whatsappEmployeeById(id){
    const e = APP.employees.find(x => x.id === id);
    if(!e) return;
    const msg = `Assalam-o-Alaikum ${e.name},\n\nSM Food's management se contact kar rahe hain.\n\n📍 Adda Jhok More\n📞 0345-4202427`;
    let phone = String(e.phone || '').replace(/[^0-9]/g, '');
    if(!phone){ toast('Invalid phone', 'error'); return; }
    if(phone.startsWith('0')) phone = '92' + phone.slice(1);
    else if(phone.length === 10 && phone.startsWith('3')) phone = '92' + phone;

    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
  }


  // ============================================================
  // 6. ATTENDANCE
  // ============================================================
  function renderAttendance(){
    const grid = document.getElementById('attendanceGrid');
    if(!grid) return;

    const dateEl = document.getElementById('attDate');
    if(!dateEl.value) dateEl.value = today();
    const date = dateEl.value;

    const d = new Date(date);
    const dateDisplay = document.getElementById('attDateDisplay');
    if(dateDisplay) dateDisplay.textContent = d.toLocaleDateString('en-US', {
      weekday:'long', year:'numeric', month:'long', day:'numeric'
    });

    const active = APP.employees.filter(e => e.status === 'active');

    if(active.length === 0){
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">
        <i class="fas fa-users"></i><h4>No active employees</h4>
      </div>`;
      document.getElementById('attStats').innerHTML = '';
      return;
    }

    const dayAtt = APP.attendance[date] || {};

    const counts = { present:0, absent:0, late:0, halfday:0, leave:0, unmarked:0 };
    active.forEach(e => {
      const s = dayAtt[e.id];
      if(!s) counts.unmarked++;
      else if(counts[s] !== undefined) counts[s]++;
    });

    document.getElementById('attStats').innerHTML = `
      <div class="stat-card green"><div class="label">Present</div><div class="value">${counts.present}</div></div>
      <div class="stat-card red"><div class="label">Absent</div><div class="value">${counts.absent}</div></div>
      <div class="stat-card warning"><div class="label">Late</div><div class="value">${counts.late}</div></div>
      <div class="stat-card"><div class="label">Unmarked</div><div class="value">${counts.unmarked}</div></div>
    `;

    grid.innerHTML = active.map(e => {
      const status = dayAtt[e.id] || '';
      return `
        <div class="attendance-card ${status}">
          <div class="flex-between mb-8">
            <div>
              <b>${escapeHtml(e.name)}</b>
              <div class="role-badge ${roleBadgeClass(e.role)}" style="margin-top:4px;">
                <i class="fas ${roleIcon(e.role)}"></i> ${escapeHtml(e.role)}
              </div>
            </div>
            ${status 
              ? `<span class="attendance-status att-${status}">${status.toUpperCase()}</span>` 
              : '<span class="text-muted fs-xs">Not marked</span>'}
          </div>
          <div class="flex gap-4" style="flex-wrap:wrap;">
            <button class="btn btn-sm ${status === 'present' ? 'btn-success' : 'btn-outline'}" onclick="markAttendance('${e.id}','present')">P</button>
            <button class="btn btn-sm ${status === 'absent' ? 'btn-danger' : 'btn-outline'}" onclick="markAttendance('${e.id}','absent')">A</button>
            <button class="btn btn-sm ${status === 'late' ? 'btn-warning' : 'btn-outline'}" onclick="markAttendance('${e.id}','late')">L</button>
            <button class="btn btn-sm ${status === 'halfday' ? 'btn-accent' : 'btn-outline'}" onclick="markAttendance('${e.id}','halfday')">H</button>
            <button class="btn btn-sm ${status === 'leave' ? 'btn-primary' : 'btn-outline'}" onclick="markAttendance('${e.id}','leave')">V</button>
          </div>
        </div>
      `;
    }).join('');
  }

  async function markAttendance(empId, status){
    const date = document.getElementById('attDate').value || today();
    if(!APP.attendance[date]) APP.attendance[date] = {};

    if(APP.attendance[date][empId] === status){
      delete APP.attendance[date][empId];
    } else {
      APP.attendance[date][empId] = status;
    }

    await saveFile('attendance', APP.attendance);
    renderAttendance();
  }

  async function markAllPresent(){
    const date = document.getElementById('attDate').value || today();
    if(!APP.attendance[date]) APP.attendance[date] = {};
    APP.employees.filter(e => e.status === 'active').forEach(e => {
      if(!APP.attendance[date][e.id]) APP.attendance[date][e.id] = 'present';
    });
    await saveFile('attendance', APP.attendance);
    renderAttendance();
    toast('All marked present', 'success');
  }

  async function saveAttendance(){
    await saveFile('attendance', APP.attendance);
    toast('Attendance saved', 'success');
  }


  // ============================================================
  // 7. SALARY
  // ============================================================
  function getCurrentMonth(){
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  }

  function renderSalary(){
    const el = document.getElementById('salaryList');
    if(!el) return;

    const monthEl = document.getElementById('salMonth');
    if(!monthEl.value) monthEl.value = getCurrentMonth();
    const month = monthEl.value;

    const d = new Date(month + '-01');
    const disp = document.getElementById('salMonthDisplay');
    if(disp) disp.textContent = d.toLocaleDateString('en-US', { month:'long', year:'numeric' });

    const active = APP.employees.filter(e => e.status === 'active');
    if(active.length === 0){
      el.innerHTML = `<div class="empty-state"><i class="fas fa-users"></i><h4>No active employees</h4></div>`;
      document.getElementById('salaryStats').innerHTML = '';
      return;
    }

    let totalPayroll = 0, totalPaid = 0, totalPending = 0;

    const rows = active.map(e => {
      const baseSalary = Number(e.salary) || 0;
      let presentDays = 0, lateDays = 0, absentDays = 0;
      Object.keys(APP.attendance).forEach(date => {
        if(!date.startsWith(month)) return;
        const s = APP.attendance[date][e.id];
        if(s === 'present') presentDays++;
        else if(s === 'late') lateDays++;
        else if(s === 'absent') absentDays++;
      });

      const pendingAdv = getPendingAdvance(e.id);
      const paidRecord = APP.salaries.find(s => s.empId === e.id && s.month === month);

      const absInfo = calcAbsentDeduction(e.id, month, baseSalary);
      const netPayable = Math.max(0, baseSalary - absInfo.deduction - pendingAdv);

      totalPayroll += baseSalary;
      if(paidRecord) totalPaid += paidRecord.net;
      else totalPending += netPayable;

      return {
        emp:e, baseSalary, presentDays, lateDays, absentDays, halfDays: absInfo.halfDays,
        absInfo, netPayable, pendingAdv, paid:!!paidRecord, record:paidRecord
      };
    });

    document.getElementById('salaryStats').innerHTML = `
      <div class="stat-card"><div class="label">Total Payroll</div><div class="value">Rs. ${money(totalPayroll)}</div></div>
      <div class="stat-card green"><div class="label">Paid</div><div class="value">Rs. ${money(totalPaid)}</div></div>
      <div class="stat-card warning"><div class="label">Pending</div><div class="value">Rs. ${money(totalPending)}</div></div>
      <div class="stat-card blue"><div class="label">Employees</div><div class="value">${active.length}</div></div>
    `;

    el.innerHTML = `<div class="table-wrap">
      <table>
        <thead><tr><th>Employee</th><th>Base</th><th>Attendance</th><th>Absent Deduct</th><th>Advance</th><th>Net Payable</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td><b>${escapeHtml(r.emp.name)}</b><br>
                <span class="role-badge ${roleBadgeClass(r.emp.role)}"><i class="fas ${roleIcon(r.emp.role)}"></i> ${escapeHtml(r.emp.role)}</span>
              </td>
              <td>Rs. ${money(r.baseSalary)}</td>
              <td class="fs-sm">
                <span class="text-success">P:${r.presentDays}</span> ·
                <span class="text-warning">L:${r.lateDays}</span> ·
                <span class="text-danger">A:${r.absentDays}</span>
                ${r.halfDays ? ` · <span class="text-accent">H:${r.halfDays}</span>` : ''}
              </td>
              <td>${r.absInfo.deduction > 0
                ? `<b class="text-danger">− Rs. ${money(r.absInfo.deduction)}</b><br><small class="text-muted">${r.absInfo.absentDays} din × Rs. ${money(r.absInfo.dailyWage)}</small>`
                : '—'}</td>
              <td>${r.pendingAdv > 0 ? `<b class="text-warning">Rs. ${money(r.pendingAdv)}</b>` : '—'}</td>
              <td><b>Rs. ${money(r.paid ? r.record.net : r.netPayable)}</b></td>
              <td>${r.paid 
                ? `<span class="badge badge-success">Paid</span><br><small class="text-muted">${formatDateOnly(r.record.timestamp)}</small>` 
                : `<span class="badge badge-warning">Pending</span>`}</td>
              <td>${r.paid 
                ? `<button class="btn btn-outline btn-sm" onclick="viewSalaryReceipt('${escapeStr(r.record.id)}')"><i class="fas fa-receipt"></i></button>` 
                : `<button class="btn btn-success btn-sm" onclick="openPaySalary('${escapeStr(r.emp.id)}','${month}')"><i class="fas fa-money-bill-wave"></i> Pay</button>`}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>`;

    renderSalaryHistory();
  }

  function renderSalaryHistory(){
    const el = document.getElementById('salaryHistory');
    if(!el) return;

    const history = [...APP.salaries].sort((a,b) => 
      new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 50);

    if(history.length === 0){
      el.innerHTML = `<div class="empty-state" style="padding:20px;"><p>No payments yet</p></div>`;
      return;
    }

    el.innerHTML = `<div class="table-wrap">
      <table class="table-compact">
        <thead><tr><th>Date</th><th>Employee</th><th>Month</th><th>Net</th><th>Method</th><th></th></tr></thead>
        <tbody>
          ${history.map(s => {
            const emp = APP.employees.find(e => e.id === s.empId);
            return `<tr>
              <td>${formatDate(s.timestamp)}</td>
              <td>${escapeHtml(emp ? emp.name : 'Deleted')}</td>
              <td>${s.month}</td>
              <td><b>Rs. ${money(s.net)}</b></td>
              <td>${escapeHtml(s.method || '-')}</td>
              <td><button class="btn btn-outline btn-sm" onclick="viewSalaryReceipt('${escapeStr(s.id)}')"><i class="fas fa-receipt"></i></button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
  }

  function openPaySalary(empId, month){
    const e = APP.employees.find(x => x.id === empId);
    if(!e) return;

    document.getElementById('payEmpId').value = empId;
    document.getElementById('payEmpMonth').value = month;

    const baseSalary = Number(e.salary) || 0;
    const pendingAdv = getPendingAdvance(empId);
    const abs = calcAbsentDeduction(empId, month, baseSalary);

    document.getElementById('paySalaryInfo').innerHTML = `
      <div class="info-banner">
        <i class="fas fa-user"></i>
        <div><b>${escapeHtml(e.name)}</b> — ${escapeHtml(e.role)}<br><small>Month: ${month}</small></div>
      </div>
      ${abs.deduction > 0 ? `
        <div class="info-banner warn mt-8">
          <i class="fas fa-triangle-exclamation"></i>
          <div>
            Is month <b>${abs.absentDays} din absent</b> hain — <b>Rs. ${money(abs.deduction)}</b> deduct hoga.
            <br><small class="text-muted">
              ${abs.fullAbsent} full absent${abs.halfDays ? ` + ${abs.halfDays} half-day` : ''} ·
              Daily wage = Rs. ${money(baseSalary)} ÷ ${abs.totalDays} din = Rs. ${money(abs.dailyWage)}
              ${abs.lateDays ? ` · ${abs.lateDays} late (koi deduction nahi)` : ''}
              ${abs.leaveDays ? ` · ${abs.leaveDays} paid leave` : ''}
            </small>
          </div>
        </div>` : `
        <div class="info-banner success mt-8">
          <i class="fas fa-circle-check"></i>
          <div>Is month koi absent nahi — full salary banegi.${abs.lateDays ? ` (${abs.lateDays} late marked, deduction nahi)` : ''}</div>
        </div>`}
    `;

    document.getElementById('payBase').value = baseSalary;
    document.getElementById('payAdvance').value = pendingAdv;
    document.getElementById('payBonus').value = 0;
    document.getElementById('payDeduction').value = 0;
    document.getElementById('payMethod').value = 'Cash';
    document.getElementById('payNotes').value = '';

    const absInput = document.getElementById('payAbsentDeduct');
    if(absInput){
      absInput.value = abs.deduction;
      absInput.dataset.absentDays = abs.absentDays;
    }
    const absLabel = document.getElementById('payAbsentLabel');
    if(absLabel) absLabel.textContent = `Absent Deduction (${abs.absentDays} ${abs.absentDays === 1 ? 'day' : 'days'})`;

    calcSalaryTotal();
    openModal('paySalaryModal');
  }

  function calcSalaryTotal(){
    const base = Number(document.getElementById('payBase').value) || 0;
    const adv = Number(document.getElementById('payAdvance').value) || 0;
    const bonus = Number(document.getElementById('payBonus').value) || 0;
    const ded = Number(document.getElementById('payDeduction').value) || 0;
    const absDed = Number(document.getElementById('payAbsentDeduct')?.value) || 0;
    const net = Math.max(0, base - absDed - adv + bonus - ded);
    document.getElementById('payTotal').textContent = 'Rs. ' + money(net);
  }

  async function confirmPaySalary(){
    const empId = document.getElementById('payEmpId').value;
    const month = document.getElementById('payEmpMonth').value;
    const e = APP.employees.find(x => x.id === empId);
    if(!e) return;

    const base = Number(document.getElementById('payBase').value) || 0;
    const adv = Number(document.getElementById('payAdvance').value) || 0;
    const bonus = Number(document.getElementById('payBonus').value) || 0;
    const ded = Number(document.getElementById('payDeduction').value) || 0;

    const absInfo = calcAbsentDeduction(empId, month, base);
    const absentDeduction = absInfo.deduction;
    const absentDays = absInfo.absentDays;

    const net = Math.max(0, base - absentDeduction - adv + bonus - ded);
    const method = document.getElementById('payMethod').value;
    const notes = document.getElementById('payNotes').value.trim();

    if(APP.salaries.find(s => s.empId === empId && s.month === month)){
      toast('Salary already paid for this month', 'error');
      return;
    }

    const record = {
      id: uid('SAL'),
      empId, empName: e.name, empRole: e.role, month,
      base, bonus, deduction: ded, advance: adv, net,
      absentDays, absentDeduction,
      method, notes,
      timestamp: new Date().toISOString()
    };

    APP.salaries.push(record);

    if(adv > 0){
      let remaining = adv;
      APP.advances.filter(a => a.empId === empId && !a.deducted).forEach(a => {
        if(remaining <= 0) return;
        const amt = Number(a.amount) || 0;
        if(amt <= remaining){
          a.deducted = true;
          a.deductedAt = new Date().toISOString();
          remaining -= amt;
        }
      });
      await saveFile('advances', APP.advances);
    }

    await saveFile('salaries', APP.salaries);
    closeModal('paySalaryModal');
    renderSalary();
    toast(`Salary paid: Rs. ${money(net)}`, 'success');
    printSalarySlip(record);

    try{
      if(typeof window.notifySalaryPaidWhatsApp === 'function'){
        window.notifySalaryPaidWhatsApp(record).catch(function(){});
      }
    }catch(e){}
  }

  function printSalarySlip(record){
    let txt = '';
    txt += `        SM FOOD'S\n`;
    txt += `      SALARY SLIP\n`;
    txt += '='.repeat(34) + '\n';
    txt += `Slip#: ${record.id}\n`;
    txt += `Date: ${new Date(record.timestamp).toLocaleString()}\n`;
    txt += `Month: ${record.month}\n`;
    txt += '-'.repeat(34) + '\n';
    txt += `Employee: ${record.empName}\n`;
    txt += `Role: ${record.empRole}\n`;
    txt += '-'.repeat(34) + '\n';
    txt += `Base Salary:     Rs. ${money(record.base)}\n`;
    if(record.absentDeduction){
      const d = record.absentDays || 0;
      txt += `Absent (${d} day${d === 1 ? '' : 's'}):${' '.repeat(Math.max(1, 6 - String(d).length))}-Rs. ${money(record.absentDeduction)}\n`;
    }
    if(record.bonus) txt += `Bonus:           Rs. ${money(record.bonus)}\n`;
    if(record.advance) txt += `Advance Deduct: -Rs. ${money(record.advance)}\n`;
    if(record.deduction) txt += `Other Deduct:   -Rs. ${money(record.deduction)}\n`;
    txt += '='.repeat(34) + '\n';
    txt += `NET PAID:        Rs. ${money(record.net)}\n`;
    txt += '='.repeat(34) + '\n';
    txt += `Method: ${record.method}\n`;
    txt += `Signature: ______________\n`;
    txt += `SM Food's - Adda Jhok More\n`;
    txt += `☎ 0345-4202427`;

    window.printReceipt(txt, `Salary Slip — ${record.empName}`);
  }

  function viewSalaryReceipt(recordId){
    const record = APP.salaries.find(s => s.id === recordId);
    if(!record) return;
    printSalarySlip(record);
  }


  // ============================================================
  // 8. ADVANCES
  // ============================================================
  function renderAdvance(){
    const el = document.getElementById('advanceList');
    if(!el) return;

    const active = APP.advances.filter(a => !a.deducted);
    const pendingTotal = active.reduce((s,a) => s + (Number(a.amount) || 0), 0);
    const deductedTotal = APP.advances.filter(a => a.deducted).reduce((s,a) => s + (Number(a.amount)||0), 0);

    document.getElementById('advanceStats').innerHTML = `
      <div class="stat-card"><div class="label">Active</div><div class="value">${active.length}</div></div>
      <div class="stat-card warning"><div class="label">Pending Amount</div><div class="value">Rs. ${money(pendingTotal)}</div></div>
      <div class="stat-card green"><div class="label">Deducted</div><div class="value">Rs. ${money(deductedTotal)}</div></div>
      <div class="stat-card blue"><div class="label">All Time</div><div class="value">${APP.advances.length}</div></div>
    `;

    if(active.length === 0){
      el.innerHTML = `<div class="empty-state"><i class="fas fa-hand-holding-usd"></i><h4>No active advances</h4></div>`;
    } else {
      el.innerHTML = `<div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Employee</th><th>Amount</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            ${active.map(a => {
              const emp = APP.employees.find(e => e.id === a.empId);
              return `<tr>
                <td>${formatDateOnly(a.date)}</td>
                <td>${escapeHtml(emp ? emp.name : 'Deleted')}</td>
                <td><b class="text-warning">Rs. ${money(a.amount)}</b></td>
                <td>${escapeHtml(a.reason || '-')}</td>
                <td><button class="btn btn-success btn-sm" onclick="markAdvanceDeducted('${escapeStr(a.id)}')"><i class="fas fa-check"></i> Deducted</button></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
    }

    const history = [...APP.advances].sort((a,b) => new Date(b.date||0) - new Date(a.date||0)).slice(0, 50);
    const hist = document.getElementById('advanceHistory');
    if(history.length === 0){
      hist.innerHTML = `<div class="empty-state" style="padding:20px;"><p>No advances</p></div>`;
    } else {
      hist.innerHTML = `<div class="table-wrap">
        <table class="table-compact">
          <thead><tr><th>Date</th><th>Employee</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            ${history.map(a => {
              const emp = APP.employees.find(e => e.id === a.empId);
              return `<tr>
                <td>${formatDateOnly(a.date)}</td>
                <td>${escapeHtml(emp ? emp.name : 'Deleted')}</td>
                <td>Rs. ${money(a.amount)}</td>
                <td>${a.deducted ? '<span class="badge badge-success">Deducted</span>' : '<span class="badge badge-warning">Pending</span>'}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
    }
  }

  function openAdvanceModal(){
    const active = APP.employees.filter(e => e.status === 'active');
    if(active.length === 0){ toast('No active employees', 'warning'); return; }

    const sel = document.getElementById('advEmployee');
    sel.innerHTML = '<option value="">Select employee...</option>' +
      active.map(e => `<option value="${e.id}">${escapeHtml(e.name)} — ${e.role}</option>`).join('');

    document.getElementById('advAmount').value = '';
    document.getElementById('advDate').value = today();
    document.getElementById('advReason').value = '';
    openModal('advanceModal');
  }

  async function saveAdvance(){
    const empId = document.getElementById('advEmployee').value;
    const amount = Number(document.getElementById('advAmount').value) || 0;
    const date = document.getElementById('advDate').value || today();
    const reason = document.getElementById('advReason').value.trim();

    if(!empId){ toast('Select employee', 'error'); return; }
    if(amount <= 0){ toast('Valid amount required', 'error'); return; }

    const emp = APP.employees.find(x => x.id === empId);
    const advanceRecord = {
      id: uid('ADV'), empId, amount, date, reason,
      deducted: false, createdAt: new Date().toISOString()
    };
    APP.advances.push(advanceRecord);

    await saveFile('advances', APP.advances);
    closeModal('advanceModal');
    renderAdvance();
    toast('Advance recorded', 'success');

    try{
      if(typeof window.notifyAdvanceGivenWhatsApp === 'function'){
        window.notifyAdvanceGivenWhatsApp(advanceRecord, emp).catch(function(){});
      }
    }catch(e){}
  }

  async function markAdvanceDeducted(id){
    const adv = APP.advances.find(a => a.id === id);
    if(!adv) return;
    if(!confirm('Mark as deducted?')) return;
    adv.deducted = true;
    adv.deductedAt = new Date().toISOString();
    await saveFile('advances', APP.advances);
    renderAdvance();
    toast('Marked as deducted', 'success');
  }


  // ============================================================
  // 9. TABLES
  // ============================================================
  function renderTableStats(){
    const el = document.getElementById('tableStats');
    if(!el) return;

    const total = APP.tables.length;
    const available = APP.tables.filter(t => t.status === 'available').length;
    const occupied = APP.tables.filter(t => t.status === 'occupied').length;
    const reserved = APP.tables.filter(t => t.status === 'reserved').length;

    el.innerHTML = `
      <div class="stat-card"><div class="label">Total Tables</div><div class="value">${total}</div></div>
      <div class="stat-card green"><div class="label">Available</div><div class="value">${available}</div></div>
      <div class="stat-card red"><div class="label">Occupied</div><div class="value">${occupied}</div></div>
      <div class="stat-card warning"><div class="label">Reserved</div><div class="value">${reserved}</div></div>
    `;
  }

  function renderTables(){
    renderTableStats();

    const el = document.getElementById('tablesGrid');
    if(!el) return;

    if(APP.tables.length === 0){
      el.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">
        <i class="fas fa-chair"></i><h4>No tables</h4>
      </div>`;
      return;
    }

    const sorted = [...APP.tables].sort((a,b) => (parseInt(a.number)||0) - (parseInt(b.number)||0));

    el.innerHTML = sorted.map(t => `
      <div class="table-tile" data-status="${t.status}" onclick="viewTable('${escapeStr(t.id)}')">
        <div class="table-num">${escapeHtml(t.number || '?')}</div>
        <div class="table-name">${escapeHtml(t.name || '')}</div>
        <div class="table-cap"><i class="fas fa-users"></i> ${t.capacity} seats</div>
        <div class="table-status">${t.status}</div>
        <div class="table-actions">
          ${t.status !== 'available' 
            ? `<button class="btn btn-success btn-sm" onclick="event.stopPropagation();quickSetTableStatus('${escapeStr(t.id)}','available')"><i class="fas fa-check"></i></button>` 
            : ''}
          ${t.status !== 'cleaning' && t.status !== 'occupied'
            ? `<button class="btn btn-outline btn-sm" onclick="event.stopPropagation();quickSetTableStatus('${escapeStr(t.id)}','cleaning')"><i class="fas fa-broom"></i></button>` 
            : ''}
        </div>
      </div>
    `).join('');
  }

  function openAddTableModal(){
    document.getElementById('tableModalTitle').innerHTML = `<i class="fas fa-chair"></i> Add Table`;
    document.getElementById('editTableId').value = '';
    document.getElementById('tNum').value = '';
    document.getElementById('tName').value = '';
    document.getElementById('tCap').value = 4;
    document.getElementById('tStatus').value = 'available';
    openModal('tableModal');
    setTimeout(() => document.getElementById('tNum').focus(), 100);
  }

  function openEditTableModal(id){
    const t = APP.tables.find(x => x.id === id);
    if(!t) return;
    document.getElementById('tableModalTitle').innerHTML = `<i class="fas fa-chair"></i> Edit Table`;
    document.getElementById('editTableId').value = id;
    document.getElementById('tNum').value = t.number || '';
    document.getElementById('tName').value = t.name || '';
    document.getElementById('tCap').value = t.capacity || 4;
    document.getElementById('tStatus').value = t.status || 'available';
    openModal('tableModal');
  }

  async function saveTable(){
    const id = document.getElementById('editTableId').value;
    const number = document.getElementById('tNum').value.trim();
    const name = document.getElementById('tName').value.trim() || `Table ${number}`;
    const capacity = Number(document.getElementById('tCap').value) || 4;
    const status = document.getElementById('tStatus').value;

    if(!number){ toast('Table number required', 'error'); return; }

    if(id){
      const t = APP.tables.find(x => x.id === id);
      if(!t) return;
      Object.assign(t, { number, name, capacity, status });
      toast('Table updated', 'success');
    } else {
      if(APP.tables.find(t => String(t.number).toLowerCase() === number.toLowerCase())){
        toast('Table number exists', 'error'); return;
      }
      APP.tables.push({ id: uid('T'), number, name, capacity, status, currentOrderId: null, occupiedAt: null, createdAt: new Date().toISOString() });
      toast('Table added', 'success');
    }

    await saveFile('tables', APP.tables);
    closeModal('tableModal');
    renderTables();
  }

  async function quickSetTableStatus(id, status){
    const t = APP.tables.find(x => x.id === id);
    if(!t) return;
    t.status = status;
    if(status !== 'occupied'){
      t.currentOrderId = null;
      t.occupiedAt = null;
    }
    await saveFile('tables', APP.tables);
    renderTables();
    toast(`Table ${t.number} → ${status}`, 'success');
  }

  async function deleteTable(id){
    const t = APP.tables.find(x => x.id === id);
    if(!t) return;
    if(!confirm(`Delete Table ${t.number}?`)) return;
    APP.tables = APP.tables.filter(x => x.id !== id);
    await saveFile('tables', APP.tables);
    renderTables();
    toast('Table deleted', 'success');
  }

  function viewTable(id){
    const t = APP.tables.find(x => x.id === id);
    if(!t) return;
    window._currentTableId = id;

    const statusBadge = {
      available:'<span class="badge badge-success">Available</span>',
      occupied:'<span class="badge badge-danger">Occupied</span>',
      reserved:'<span class="badge badge-warning">Reserved</span>',
      cleaning:'<span class="badge badge-info">Cleaning</span>'
    }[t.status] || '';

    let html = `
      <div style="background:linear-gradient(135deg,#2b1b14,#5a2e1e);color:#fff;border-radius:16px;padding:20px;margin-bottom:16px;">
        <div class="flex-between">
          <div>
            <div style="font-size:2rem;font-weight:900;">Table ${escapeHtml(t.number)}</div>
            <div style="opacity:.85;">${escapeHtml(t.name || '')}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:1.2rem;font-weight:800;"><i class="fas fa-users"></i> ${t.capacity}</div>
            <div class="mt-8">${statusBadge}</div>
          </div>
        </div>
      </div>
    `;

    if(t.status === 'occupied' && t.currentOrderId){
      const curOrder = APP.orders.find(o => o.id === t.currentOrderId);
      if(curOrder){
        html += `
          <div class="card" style="border-left:4px solid var(--danger);">
            <h4 class="mb-8"><i class="fas fa-receipt"></i> Current Order — ${escapeHtml(curOrder.id)}</h4>
            <div class="fs-sm text-muted mb-8">
              ${escapeHtml(curOrder.customer)} · Seated ${t.occupiedAt ? formatDate(t.occupiedAt) : '-'}
            </div>
            ${curOrder.items.map(it => `<div class="fs-sm">${it.qty} × ${escapeHtml(it.name)}${it.size ? ' (' + escapeHtml(it.size) + ')' : ''}</div>`).join('')}
            <div class="mt-8 fw-800">Total: Rs. ${money(curOrder.total)} — <span class="${curOrder.status === 'paid' ? 'text-success' : 'text-warning'}">${curOrder.status.toUpperCase()}</span></div>
            <div class="flex gap-8 mt-12">
              <button class="btn btn-outline btn-sm" onclick="viewOrder('${escapeStr(curOrder.id)}')"><i class="fas fa-eye"></i> View / Print</button>
              ${curOrder.status === 'pending' ? `<button class="btn btn-success btn-sm" onclick="closeModal('tableDetailModal');openMarkPaid('${escapeStr(curOrder.id)}')"><i class="fas fa-money-bill-wave"></i> Mark Paid</button>` : ''}
            </div>
          </div>
        `;
      }
    }

    const recentOrders = APP.orders.filter(o => o.tableId === t.id).sort((a,b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 5);
    if(recentOrders.length){
      html += `
        <h4 class="mb-8 mt-16">Recent Orders</h4>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Order#</th><th>Time</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>
              ${recentOrders.map(o => `
                <tr>
                  <td><b>${escapeHtml(o.id)}</b></td>
                  <td class="fs-sm">${formatDate(o.timestamp)}</td>
                  <td>Rs. ${money(o.total)}</td>
                  <td>${o.status === 'paid' ? '<span class="badge badge-success">Paid</span>' : '<span class="badge badge-warning">Pending</span>'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    html += `
      <h4 class="mb-8 mt-16">Change Status</h4>
      <div class="grid grid-4" style="gap:8px;">
        ${['available','occupied','reserved','cleaning'].map(s => `
          <button class="btn ${t.status === s ? 'btn-primary' : 'btn-outline'}" 
                  onclick="quickSetTableStatus('${escapeStr(t.id)}','${s}');closeModal('tableDetailModal')">
            ${s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        `).join('')}
      </div>
    `;

    document.getElementById('tableDetailContent').innerHTML = html;
    openModal('tableDetailModal');
  }

  function editTableFromDetail(){
    const id = window._currentTableId;
    if(!id) return;
    closeModal('tableDetailModal');
    setTimeout(() => openEditTableModal(id), 200);
  }

  function deleteTableFromDetail(){
    const id = window._currentTableId;
    if(!id) return;
    closeModal('tableDetailModal');
    setTimeout(() => deleteTable(id), 200);
  }


  // ============================================================
  // 10. KDS
  // ============================================================
  let kdsTimerInterval = null;
  let lastKDSOrderCount = 0;

  function startKDSAutoRefresh(){
    stopKDSAutoRefresh();
    kdsTimerInterval = setInterval(() => {
      if(document.getElementById('pageKDS')?.classList.contains('active')) renderKDS();
    }, 30000);
  }

  function stopKDSAutoRefresh(){
    if(kdsTimerInterval){ clearInterval(kdsTimerInterval); kdsTimerInterval = null; }
  }

  function isDrinkOrWaterItem(item){
    const n = (item.name || '').toLowerCase();
    const c = (item.category || '').toLowerCase();
    return c.includes('drink') || c.includes('water') || n.includes('cola') || n === 'water' || n.includes('water bottle');
  }

  function renderKDSStats(activeOrders){
    const el = document.getElementById('kdsStats');
    if(!el) return;

    const pending = activeOrders.filter(o => !o.kdsStatus || o.kdsStatus === 'pending').length;
    const preparing = activeOrders.filter(o => o.kdsStatus === 'preparing').length;
    const ready = activeOrders.filter(o => o.kdsStatus === 'ready').length;
    const oldest = activeOrders.length > 0 
      ? Math.floor((Date.now() - new Date(activeOrders[0].timestamp).getTime()) / 60000)
      : 0;

    el.innerHTML = `
      <div class="stat-card warning"><div class="label">Pending</div><div class="value">${pending}</div></div>
      <div class="stat-card blue"><div class="label">Preparing</div><div class="value">${preparing}</div></div>
      <div class="stat-card green"><div class="label">Ready</div><div class="value">${ready}</div></div>
      <div class="stat-card red"><div class="label">Oldest</div><div class="value">${oldest} min</div></div>
    `;
  }

  function renderKDS(){
    const filter = document.getElementById('kdsFilter')?.value || 'active';
    const board = document.getElementById('kdsBoard');
    if(!board) return;

    const day = currentBusinessDay();
    const todayOrders = APP.orders.filter(o => businessDateOf(o.timestamp) === day);

    let filtered = todayOrders;
    if(filter === 'active') filtered = todayOrders.filter(o => o.kdsStatus !== 'served' && o.kdsStatus !== 'cancelled');
    else if(filter === 'pending') filtered = todayOrders.filter(o => !o.kdsStatus || o.kdsStatus === 'pending');
    else if(filter === 'preparing') filtered = todayOrders.filter(o => o.kdsStatus === 'preparing');
    else if(filter === 'ready') filtered = todayOrders.filter(o => o.kdsStatus === 'ready');

    filtered.sort((a,b) => new Date(a.timestamp) - new Date(b.timestamp));

    const excludeDrinks = APP.kdsSettings.excludeDrinks !== false;
    if(excludeDrinks){
      filtered = filtered
        .map(o => ({ ...o, items: (o.items || []).filter(it => !isDrinkOrWaterItem(it)) }))
        .filter(o => o.items.length > 0);
    }

    renderKDSStats(filtered);

    if(APP.kdsSettings.soundOn && filtered.length > lastKDSOrderCount && lastKDSOrderCount > 0){
      playNotificationSound();
    }
    lastKDSOrderCount = filtered.length;

    if(filtered.length === 0){
      board.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">
        <i class="fas fa-fire-burner"></i>
        <h4>No orders</h4>
        <p>${filter === 'active' ? 'Kitchen all caught up! ✓' : 'No orders match filter'}</p>
      </div>`;
      return;
    }

    board.innerHTML = filtered.map(o => {
      const ageMinutes = Math.floor((Date.now() - new Date(o.timestamp).getTime()) / 60000);
      let cls = 'fresh';
      if(o.kdsStatus === 'ready') cls = 'ready';
      else if(ageMinutes >= APP.kdsSettings.warningMin) cls = 'urgent';
      else if(ageMinutes >= APP.kdsSettings.freshMin) cls = 'warning';

      const mins = String(Math.floor(ageMinutes)).padStart(2,'0');
      const secs = String(Math.floor((Date.now() - new Date(o.timestamp).getTime())/1000) % 60).padStart(2,'0');

      const typeBadge = {
        'Dine In':'badge-info','Delivery':'badge-orange','Take Away':'badge-purple'
      }[o.orderType] || 'badge-info';

      return `
        <div class="kds-ticket ${cls}">
          <div class="kds-header">
            <div>
              <div class="order-id">${escapeHtml(o.id)}${o.source === 'ONLINE' ? ' <span class="badge badge-orange" style="font-size:9px;">ONLINE</span>' : ''}</div>
              <small>${escapeHtml(o.customer || 'Walk-in')}${o.tableNumber && !/table/i.test(o.customer || '') ? ' · Table ' + escapeHtml(o.tableNumber) : ''}</small>
            </div>
            <div style="text-align:right;">
              <div class="timer">⏱ ${mins}:${secs}</div>
              <span class="badge ${typeBadge}">${escapeHtml(o.orderType || '-')}</span>
            </div>
          </div>
          <div class="kds-body">
            ${(o.items || []).map(it => `
              <div class="item-row">
                <span class="item-qty">×${it.qty}</span>
                <span class="item-name">${escapeHtml(it.name)}${it.size ? `<span class="item-size">${escapeHtml(it.size)}</span>` : ''}</span>
              </div>
            `).join('')}
            ${o.notes ? `<div class="item-row" style="color:#c0392b;font-weight:700;"><i class="fas fa-comment-dots"></i>&nbsp;${escapeHtml(o.notes)}</div>` : ''}
          </div>
          <div class="kds-footer">
            ${o.kdsStatus === 'ready' 
              ? `<button class="btn btn-success btn-sm" onclick="kdsAction('${escapeStr(o.id)}','served')"><i class="fas fa-check-double"></i> Served</button>
                 <button class="btn btn-outline btn-sm" onclick="kdsAction('${escapeStr(o.id)}','preparing')"><i class="fas fa-undo"></i></button>`
              : o.kdsStatus === 'preparing'
              ? `<button class="btn btn-success btn-sm" onclick="kdsAction('${escapeStr(o.id)}','ready')"><i class="fas fa-check"></i> Ready</button>
                 <button class="btn btn-outline btn-sm" onclick="kdsAction('${escapeStr(o.id)}','pending')"><i class="fas fa-undo"></i></button>`
              : `<button class="btn btn-primary btn-sm" onclick="kdsAction('${escapeStr(o.id)}','preparing')"><i class="fas fa-play"></i> Start</button>
                 <button class="btn btn-success btn-sm" onclick="kdsAction('${escapeStr(o.id)}','ready')"><i class="fas fa-check"></i> Ready</button>`
            }
          </div>
        </div>
      `;
    }).join('');
  }

  async function kdsAction(orderId, newStatus){
    const order = APP.orders.find(o => o.id === orderId);
    if(!order) return;
    order.kdsStatus = newStatus;
    order.kdsUpdatedAt = new Date().toISOString();
    if(typeof window.saveFile === 'function') await window.saveFile('orders', APP.orders, true);
    renderKDS();
    toast(`${orderId} → ${newStatus}`, 'success');
  }

  function playNotificationSound(){
    try{
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = 800;
      gain.gain.value = 0.15;
      osc.start();
      setTimeout(() => { osc.stop(); ctx.close(); }, 200);
    }catch(e){}
  }

  function toggleSound(){
    APP.kdsSettings.soundOn = !APP.kdsSettings.soundOn;
    const btn = document.getElementById('soundToggle');
    if(btn){
      if(APP.kdsSettings.soundOn){
        btn.innerHTML = '<i class="fas fa-volume-up"></i> Sound ON';
        btn.className = 'btn btn-warning';
      } else {
        btn.innerHTML = '<i class="fas fa-volume-mute"></i> Sound OFF';
        btn.className = 'btn btn-outline';
      }
    }
    saveFile('kdsSettings', APP.kdsSettings);
  }


  // ============================================================
  // 11. DELIVERY
  // ============================================================
  function renderDeliveryStats(){
    const el = document.getElementById('delStats');
    if(!el) return;
    const day = today();
    const todayDel = APP.deliveries.filter(d => 
      localDateOf(d.timestamp || d.createdAt) === day);

    const pending = todayDel.filter(d => d.status === 'pending').length;
    const active = todayDel.filter(d => ['assigned','picked','transit'].includes(d.status)).length;
    const delivered = todayDel.filter(d => d.status === 'delivered').length;
    const failed = todayDel.filter(d => d.status === 'failed').length;

    el.innerHTML = `
      <div class="stat-card warning"><div class="label">Pending</div><div class="value">${pending}</div></div>
      <div class="stat-card blue"><div class="label">On the Way</div><div class="value">${active}</div></div>
      <div class="stat-card green"><div class="label">Delivered</div><div class="value">${delivered}</div></div>
      <div class="stat-card red"><div class="label">Failed</div><div class="value">${failed}</div></div>
    `;
  }

  function autoCreateDeliveries(){
    const day = today();
    const todayOrders = APP.orders.filter(o => 
      localDateOf(o.timestamp) === day && o.orderType === 'Delivery');

    let added = false;
    todayOrders.forEach(o => {
      const exists = APP.deliveries.find(d => d.orderId === o.id);
      if(!exists){
        APP.deliveries.push({
          id: uid('DEL'),
          orderId: o.id,
          customerName: o.customer || 'Walk-in Customer',
          phone: o.phone || '',
          address: o.address || '',
          boy: '', boyPhone: '',
          status: 'pending',
          charge: 0,
          notes: '',
          total: o.total || 0,
          timestamp: o.timestamp,
          createdAt: new Date().toISOString()
        });
        added = true;
      }
    });
    if(added) saveFile('deliveries', APP.deliveries);
  }

  function renderDelivery(){
    renderDeliveryStats();
    autoCreateDeliveries();

    const el = document.getElementById('deliveryList');
    if(!el) return;

    const filter = document.getElementById('delFilter')?.value || 'active';
    let list = [...APP.deliveries];
    const day = today();

    if(filter === 'active') list = list.filter(d => ['pending','assigned','picked','transit'].includes(d.status));
    else if(filter === 'pending') list = list.filter(d => d.status === 'pending');
    else if(filter === 'delivered') list = list.filter(d => d.status === 'delivered');
    else if(filter === 'failed') list = list.filter(d => d.status === 'failed');
    else list = list.filter(d => localDateOf(d.timestamp || d.createdAt) === day);

    list.sort((a,b) => new Date(b.createdAt||0) - new Date(a.createdAt||0));

    if(list.length === 0){
      el.innerHTML = `<div class="empty-state">
        <i class="fas fa-motorcycle"></i><h4>No deliveries</h4>
        <p>POS se "Delivery" order banao</p>
      </div>`;
      return;
    }

    el.innerHTML = list.map(d => {
      const statusBadge = {
        pending:'<span class="del-status del-pending">Pending</span>',
        assigned:'<span class="del-status del-assigned">Assigned</span>',
        picked:'<span class="del-status del-picked">Picked</span>',
        transit:'<span class="del-status del-transit">On the Way</span>',
        delivered:'<span class="del-status del-delivered">Delivered</span>',
        failed:'<span class="del-status del-failed">Failed</span>'
      }[d.status] || '';

      return `
        <div class="delivery-row">
          <div class="d-info">
            <div class="d-id"><i class="fas fa-motorcycle"></i> ${escapeHtml(d.id)} ${d.orderId ? `<small class="text-muted">· Order ${escapeHtml(d.orderId)}</small>` : ''}</div>
            <div class="d-detail"><i class="fas fa-user"></i> ${escapeHtml(d.customerName || 'Unknown')} · <i class="fas fa-phone"></i> ${escapeHtml(d.phone || '-')}</div>
            ${d.boy ? `<div class="d-detail"><i class="fas fa-id-badge"></i> Rider: <b>${escapeHtml(d.boy)}</b></div>` : ''}
          </div>
          <div class="d-actions">
            ${statusBadge}
            <button class="btn btn-primary btn-sm" onclick="openDeliveryModal('${escapeStr(d.id)}')">
              <i class="fas fa-edit"></i> Update
            </button>
            ${d.status !== 'delivered' && d.status !== 'failed' 
              ? `<button class="btn btn-success btn-sm" onclick="quickDeliveryStatus('${escapeStr(d.id)}','delivered')"><i class="fas fa-check"></i></button>` 
              : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function openDeliveryModal(id){
    const d = APP.deliveries.find(x => x.id === id);
    if(!d) return;

    document.getElementById('editDelId').value = id;
    document.getElementById('delBoy').value = d.boy || '';
    document.getElementById('delBoyPhone').value = d.boyPhone || '';
    document.getElementById('delStatus').value = d.status || 'pending';
    document.getElementById('delCharge').value = d.charge || 0;
    document.getElementById('delNotes').value = d.notes || '';

    document.getElementById('delInfoBox').innerHTML = `
      <div class="info-banner">
        <i class="fas fa-info-circle"></i>
        <div><b>${escapeHtml(d.customerName)}</b><br><small>📞 ${escapeHtml(d.phone || '-')} · Total: Rs. ${money(d.total || 0)}</small></div>
      </div>
    `;
    openModal('deliveryModal');
  }

  async function saveDelivery(){
    const id = document.getElementById('editDelId').value;
    const d = APP.deliveries.find(x => x.id === id);
    if(!d) return;

    d.boy = document.getElementById('delBoy').value.trim();
    d.boyPhone = document.getElementById('delBoyPhone').value.trim();
    d.status = document.getElementById('delStatus').value;
    d.charge = Number(document.getElementById('delCharge').value) || 0;
    d.notes = document.getElementById('delNotes').value.trim();
    d.updatedAt = new Date().toISOString();
    if(d.status === 'delivered') d.deliveredAt = new Date().toISOString();

    await saveFile('deliveries', APP.deliveries);
    closeModal('deliveryModal');
    renderDelivery();
    toast('Delivery updated', 'success');
  }

  async function quickDeliveryStatus(id, status){
    const d = APP.deliveries.find(x => x.id === id);
    if(!d) return;
    d.status = status;
    if(status === 'delivered') d.deliveredAt = new Date().toISOString();
    await saveFile('deliveries', APP.deliveries);
    renderDelivery();
    toast(`Delivery → ${status}`, 'success');
  }


  // ============================================================
  // 12. RESERVATIONS
  // ============================================================
  function renderResStats(){
    const el = document.getElementById('resStats');
    if(!el) return;
    const day = today();
    const todayRes = APP.reservations.filter(r => r.date === day && r.status === 'pending');
    const upcoming = APP.reservations.filter(r => r.date > day && r.status === 'pending');
    const completed = APP.reservations.filter(r => r.status === 'completed');
    const totalGuests = todayRes.reduce((s,r) => s + (Number(r.size)||0), 0);

    el.innerHTML = `
      <div class="stat-card blue"><div class="label">Today's</div><div class="value">${todayRes.length}</div></div>
      <div class="stat-card warning"><div class="label">Upcoming</div><div class="value">${upcoming.length}</div></div>
      <div class="stat-card green"><div class="label">Guests Today</div><div class="value">${totalGuests}</div></div>
      <div class="stat-card purple"><div class="label">Completed</div><div class="value">${completed.length}</div></div>
    `;
  }

  function renderReservations(){
    renderResStats();
    const day = today();

    const el1 = document.getElementById('resTodayList');
    if(el1){
      const todayRes = APP.reservations.filter(r => r.date === day).sort((a,b) => a.time.localeCompare(b.time));
      el1.innerHTML = todayRes.length === 0
        ? '<div class="text-muted fs-sm">No reservations today</div>'
        : todayRes.map(r => renderResCard(r)).join('');
    }

    const el2 = document.getElementById('resUpcomingList');
    if(el2){
      const upcoming = APP.reservations.filter(r => r.date > day && r.status === 'pending')
        .sort((a,b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).slice(0, 10);
      el2.innerHTML = upcoming.length === 0
        ? '<div class="text-muted fs-sm">No upcoming</div>'
        : upcoming.map(r => renderResCard(r)).join('');
    }

    const el3 = document.getElementById('resAllList');
    if(el3){
      const all = [...APP.reservations].sort((a,b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)).slice(0, 50);
      el3.innerHTML = all.length === 0
        ? '<div class="empty-state" style="padding:20px;"><p>No reservations</p></div>'
        : `<div class="table-wrap"><table class="table-compact">
            <thead><tr><th>Date</th><th>Time</th><th>Customer</th><th>Party</th><th>Table</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${all.map(r => {
                const table = APP.tables.find(t => t.id === r.tableId);
                return `<tr>
                  <td>${r.date}</td>
                  <td>${r.time}</td>
                  <td>${escapeHtml(r.customerName)}<br><small class="text-muted">${escapeHtml(r.phone)}</small></td>
                  <td>${r.size}</td>
                  <td>${table ? escapeHtml(table.number) : '-'}</td>
                  <td><span class="badge ${r.status === 'completed' ? 'badge-success' : r.status === 'cancelled' ? 'badge-danger' : 'badge-warning'}">${r.status}</span></td>
                  <td>${r.status === 'pending' 
                    ? `<div class="flex gap-4">
                         <button class="btn btn-success btn-sm" onclick="completeReservation('${escapeStr(r.id)}')"><i class="fas fa-check"></i></button>
                         <button class="btn btn-outline btn-sm" onclick="editReservation('${escapeStr(r.id)}')"><i class="fas fa-edit"></i></button>
                         <button class="btn btn-danger btn-sm" onclick="cancelReservation('${escapeStr(r.id)}')"><i class="fas fa-times"></i></button>
                       </div>` : ''}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table></div>`;
    }
  }

  function renderResCard(r){
    const table = APP.tables.find(t => t.id === r.tableId);
    return `
      <div class="res-card ${r.status}">
        <div>
          <div style="font-weight:800;">${escapeHtml(r.customerName)} <small class="text-muted">· ${r.size} guests</small></div>
          <div class="text-muted fs-sm">
            <i class="fas fa-clock"></i> ${r.time} · <i class="fas fa-phone"></i> ${escapeHtml(r.phone)}
            ${table ? ` · <i class="fas fa-chair"></i> T${escapeHtml(table.number)}` : ''}
          </div>
        </div>
        <div class="flex gap-4">
          ${r.status === 'pending' 
            ? `<button class="btn btn-success btn-sm" onclick="completeReservation('${escapeStr(r.id)}')"><i class="fas fa-check"></i></button>
               <button class="btn btn-danger btn-sm" onclick="cancelReservation('${escapeStr(r.id)}')"><i class="fas fa-times"></i></button>` 
            : `<span class="badge ${r.status === 'completed' ? 'badge-success' : 'badge-danger'}">${r.status}</span>`}
        </div>
      </div>
    `;
  }

  function openReservationModal(){
    document.getElementById('resModalTitle').innerHTML = `<i class="fas fa-calendar-check"></i> New Reservation`;
    document.getElementById('editResId').value = '';
    document.getElementById('rName').value = '';
    document.getElementById('rPhone').value = '';
    document.getElementById('rDate').value = today();
    document.getElementById('rTime').value = '19:00';
    document.getElementById('rSize').value = 2;
    document.getElementById('rNotes').value = '';

    const sel = document.getElementById('rTable');
    sel.innerHTML = '<option value="">Any table</option>' +
      APP.tables.map(t => `<option value="${t.id}">Table ${escapeHtml(t.number)} (${t.capacity} seats)</option>`).join('');

    openModal('reservationModal');
    setTimeout(() => document.getElementById('rName').focus(), 100);
  }

  function editReservation(id){
    const r = APP.reservations.find(x => x.id === id);
    if(!r) return;
    document.getElementById('resModalTitle').innerHTML = `<i class="fas fa-calendar-check"></i> Edit Reservation`;
    document.getElementById('editResId').value = id;
    document.getElementById('rName').value = r.customerName || '';
    document.getElementById('rPhone').value = r.phone || '';
    document.getElementById('rDate').value = r.date || today();
    document.getElementById('rTime').value = r.time || '19:00';
    document.getElementById('rSize').value = r.size || 2;
    document.getElementById('rNotes').value = r.notes || '';

    const sel = document.getElementById('rTable');
    sel.innerHTML = '<option value="">Any table</option>' +
      APP.tables.map(t => `<option value="${t.id}" ${t.id === r.tableId ? 'selected' : ''}>Table ${escapeHtml(t.number)} (${t.capacity} seats)</option>`).join('');

    openModal('reservationModal');
  }

  async function saveReservation(){
    const id = document.getElementById('editResId').value;
    const customerName = document.getElementById('rName').value.trim();
    const phone = document.getElementById('rPhone').value.trim();
    const date = document.getElementById('rDate').value;
    const time = document.getElementById('rTime').value;
    const size = Number(document.getElementById('rSize').value) || 2;
    const tableId = document.getElementById('rTable').value;
    const notes = document.getElementById('rNotes').value.trim();

    if(!customerName || !phone || !date || !time){
      toast('Fill all required fields', 'error'); return;
    }

    if(id){
      const r = APP.reservations.find(x => x.id === id);
      if(!r) return;
      Object.assign(r, { customerName, phone, date, time, size, tableId, notes });
      toast('Reservation updated', 'success');
    } else {
      APP.reservations.push({
        id: uid('RES'), customerName, phone, date, time, size, tableId, notes,
        status: 'pending', createdAt: new Date().toISOString()
      });
      toast('Reservation created', 'success');
    }

    if(tableId){
      const t = APP.tables.find(x => x.id === tableId);
      if(t && t.status === 'available'){
        t.status = 'reserved';
        await saveFile('tables', APP.tables);
        if(typeof renderTables === 'function') renderTables();
      }
    }

    await saveFile('reservations', APP.reservations);
    closeModal('reservationModal');
    renderReservations();
  }

  async function completeReservation(id){
    const r = APP.reservations.find(x => x.id === id);
    if(!r) return;
    r.status = 'completed';
    r.completedAt = new Date().toISOString();
    await saveFile('reservations', APP.reservations);

    if(r.tableId){
      const t = APP.tables.find(x => x.id === r.tableId);
      if(t && t.status === 'reserved'){
        t.status = 'occupied';
        t.currentOrderId = null;
        t.occupiedAt = new Date().toISOString();
        await saveFile('tables', APP.tables);
        if(typeof renderTables === 'function') renderTables();
      }
    }

    renderReservations();
    toast('Reservation completed — table marked occupied', 'success');
  }

  async function cancelReservation(id){
    const r = APP.reservations.find(x => x.id === id);
    if(!r) return;
    if(!confirm('Cancel this reservation?')) return;
    r.status = 'cancelled';
    await saveFile('reservations', APP.reservations);

    if(r.tableId){
      const t = APP.tables.find(x => x.id === r.tableId);
      if(t && t.status === 'reserved'){
        t.status = 'available';
        await saveFile('tables', APP.tables);
        if(typeof renderTables === 'function') renderTables();
      }
    }

    renderReservations();
    toast('Reservation cancelled', 'success');
  }


  // ============================================================
  // 13. SETTINGS EXTRAS
  // ============================================================
  function renderSettingsExtras(){
    const fresh = document.getElementById('kdsFreshMin');
    const warn = document.getElementById('kdsWarningMin');
    if(fresh) fresh.value = APP.kdsSettings.freshMin;
    if(warn) warn.value = APP.kdsSettings.warningMin;

    renderDeliveryZones();
  }

  async function saveKDSSettings(){
    APP.kdsSettings.freshMin = Number(document.getElementById('kdsFreshMin').value) || 5;
    APP.kdsSettings.warningMin = Number(document.getElementById('kdsWarningMin').value) || 10;
    await saveFile('kdsSettings', APP.kdsSettings);
    toast('KDS settings saved', 'success');
  }

  function renderDeliveryZones(){
    const el = document.getElementById('deliveryZonesList');
    if(!el) return;

    if(APP.deliveryZones.length === 0){
      el.innerHTML = '<div class="text-muted fs-sm">No zones</div>';
      return;
    }

    el.innerHTML = `<div class="table-wrap">
      <table class="table-compact">
        <thead><tr><th>Zone</th><th>Charge</th><th></th></tr></thead>
        <tbody>
          ${APP.deliveryZones.map((z, i) => `
            <tr>
              <td><b>${escapeHtml(z.name)}</b></td>
              <td>Rs. ${money(z.charge)}</td>
              <td><button class="btn btn-danger btn-sm" onclick="removeDeliveryZone(${i})"><i class="fas fa-trash"></i></button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>`;
  }

  async function addDeliveryZone(){
    const name = document.getElementById('newZoneName').value.trim();
    const charge = Number(document.getElementById('newZoneCharge').value) || 0;
    if(!name){ toast('Zone name required', 'error'); return; }
    APP.deliveryZones.push({ id: uid('Z'), name, charge });
    document.getElementById('newZoneName').value = '';
    document.getElementById('newZoneCharge').value = 0;
    await saveFile('deliveryZones', APP.deliveryZones);
    renderDeliveryZones();
    toast('Zone added', 'success');
  }

  async function removeDeliveryZone(i){
    if(!confirm('Remove zone?')) return;
    APP.deliveryZones.splice(i, 1);
    await saveFile('deliveryZones', APP.deliveryZones);
    renderDeliveryZones();
  }


  // ============================================================
  // 14. EXPOSE ALL TO WINDOW
  // ============================================================
  const expose = {
    renderCustomers, openCustomerModal, saveCustomer, deleteCustomer, viewCustomer,
    editFromDetail, whatsappFromDetail, whatsappCustomer,
    renderLoyalty, renderPointsHistory, saveLoyaltySettings, clearPointsHistory,
    openRedeemModal, calcRedeem, confirmRedeem,
    renderBirthdays, wishBirthday, autoSendBirthdayWishes, checkAndAutoSendBirthdayWishes,
    renderEmployees, openEmployeeModal, saveEmployee, deleteEmployee, viewEmployee,
    editEmployeeFromDetail, whatsappEmployeeFromDetail, whatsappEmployeeById,
    renderAttendance, markAttendance, markAllPresent, saveAttendance,
    renderSalary, renderSalaryHistory, openPaySalary, calcSalaryTotal,
    confirmPaySalary, printSalarySlip, viewSalaryReceipt,
    renderAdvance, openAdvanceModal, saveAdvance, markAdvanceDeducted,
    renderTables, openAddTableModal, openEditTableModal, saveTable,
    quickSetTableStatus, deleteTable, viewTable, editTableFromDetail, deleteTableFromDetail,
    renderKDS, kdsAction, toggleSound, startKDSAutoRefresh, stopKDSAutoRefresh,
    renderDelivery, openDeliveryModal, saveDelivery, quickDeliveryStatus,
    renderReservations, openReservationModal, editReservation, saveReservation,
    completeReservation, cancelReservation,
    renderSettingsExtras, saveKDSSettings, renderDeliveryZones,
    addDeliveryZone, removeDeliveryZone,
    tierBadgeClass, tierIcon, roleBadgeClass, roleIcon
  };

  Object.keys(expose).forEach(k => { window[k] = expose[k]; });

  // Auto-init shift UI when Part 2 loads
  if(window.updateShiftUI){
    try{ window.updateShiftUI(); }catch(e){}
  }

  console.log('%c🍕 SM Food\'s POS — app-part2.js loaded', 'color:#e67e22;font-size:14px;font-weight:bold;');

})(window);
