/* ============================================================
   SM FOOD'S POS — LIQUID GLASS THEME ENGINE (Light & Dark)
   - Persists mode (light|dark), tint (aqua|gold|emerald|crimson), blur (px)
   - Injects animated water-glass backdrop + topbar Light/Dark switch
   - Injects Appearance card inside Admin #pageSettings
   - Powers elastic sliding water-glass lenses on sidebar & .tabs
   ============================================================ */
(function () {
  'use strict';

  var KEYS = {
    mode: 'sm_pos_theme_v1',
    tint: 'sm_pos_tint_v1',
    blur: 'sm_pos_blur_v1',
  };

  var TINTS = [
    { id: 'aqua',    label: 'Aqua Glass',  color: '#0284c7' },
    { id: 'gold',    label: 'SM Gold',     color: '#c88918' },
    { id: 'emerald', label: 'Sea Emerald', color: '#059669' },
    { id: 'crimson', label: 'Chili Coral', color: '#dc2626' },
  ];

  function readPref(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v != null ? v : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function savePref(key, val) {
    try {
      localStorage.setItem(key, String(val));
    } catch (_) {}
  }

  function getState() {
    var mode = readPref(KEYS.mode, 'light');
    if (mode !== 'light' && mode !== 'dark') mode = 'light';
    var tint = readPref(KEYS.tint, 'aqua');
    if (!TINTS.some(function (t) { return t.id === tint; })) tint = 'aqua';
    var blur = parseInt(readPref(KEYS.blur, '14'), 10);
    if (isNaN(blur) || blur < 0 || blur > 28) blur = 14;
    return { mode: mode, tint: tint, blur: blur };
  }

  function applyState(state) {
    var html = document.documentElement;
    html.setAttribute('data-sm-theme', state.mode);
    html.setAttribute('data-sm-tint', state.tint);
    html.style.setProperty('--sm-blur', state.blur + 'px');

    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.mode === 'dark' ? '#071320' : '#dbe7f2');
    }

    syncUI(state);
  }

  function setMode(mode) {
    if (mode !== 'light' && mode !== 'dark') return;
    savePref(KEYS.mode, mode);
    applyState(getState());
  }

  function setTint(tint) {
    if (!TINTS.some(function (t) { return t.id === tint; })) return;
    savePref(KEYS.tint, tint);
    applyState(getState());
  }

  function setBlur(blur) {
    var parsed = parseInt(blur, 10);
    var n = isNaN(parsed) ? 14 : Math.max(0, Math.min(28, parsed));
    savePref(KEYS.blur, n);
    applyState(getState());
  }

  function toggle() {
    setMode(getState().mode === 'light' ? 'dark' : 'light');
  }

  function syncUI(state) {
    document.querySelectorAll('.sm-theme-opt[data-mode]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === state.mode);
    });
    document.querySelectorAll('.sm-mode-tile[data-mode]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === state.mode);
    });
    document.querySelectorAll('.sm-tint-chip[data-tint]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tint') === state.tint);
    });
    var blurInput = document.getElementById('smBlurSlider');
    var blurVal = document.getElementById('smBlurVal');
    if (blurInput) blurInput.value = String(state.blur);
    if (blurVal) blurVal.textContent = state.blur + 'px';
  }

  /* ── Inject Lightweight Static Ambient Water Backdrop ──────── */
  function injectWaterBg() {
    if (document.querySelector('.sm-water-bg')) return;
    var bg = document.createElement('div');
    bg.className = 'sm-water-bg';
    bg.setAttribute('aria-hidden', 'true');
    document.body.insertBefore(bg, document.body.firstChild);
  }

  /* ── Inject Light / Dark Switch in Topbar ─────────────────── */
  function injectTopbarSwitch() {
    var topbar = document.querySelector('.topbar');
    if (!topbar || topbar.querySelector('.sm-theme-switch')) return;

    var wrap = document.createElement('div');
    wrap.className = 'sm-theme-switch';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Liquid Glass Theme');

    var thumb = document.createElement('div');
    thumb.className = 'sm-theme-thumb';
    wrap.appendChild(thumb);

    var lightBtn = document.createElement('button');
    lightBtn.type = 'button';
    lightBtn.className = 'sm-theme-opt';
    lightBtn.setAttribute('data-mode', 'light');
    lightBtn.title = 'Light Water Glass';
    var sunIcon = document.createElement('i');
    sunIcon.className = 'fas fa-sun';
    var sunText = document.createElement('span');
    sunText.textContent = 'Light';
    lightBtn.appendChild(sunIcon);
    lightBtn.appendChild(sunText);
    lightBtn.addEventListener('click', function () { setMode('light'); });

    var darkBtn = document.createElement('button');
    darkBtn.type = 'button';
    darkBtn.className = 'sm-theme-opt';
    darkBtn.setAttribute('data-mode', 'dark');
    darkBtn.title = 'Dark Water Glass';
    var moonIcon = document.createElement('i');
    moonIcon.className = 'fas fa-moon';
    var moonText = document.createElement('span');
    moonText.textContent = 'Dark';
    darkBtn.appendChild(moonIcon);
    darkBtn.appendChild(moonText);
    darkBtn.addEventListener('click', function () { setMode('dark'); });

    wrap.appendChild(lightBtn);
    wrap.appendChild(darkBtn);

    var badge = document.getElementById('sheetsHeaderBadge');
    if (badge && badge.parentNode) {
      badge.parentNode.insertBefore(wrap, badge);
    } else {
      topbar.appendChild(wrap);
    }
  }

  /* ── Inject Appearance Card in Admin Settings Page ────────── */
  function injectSettingsCard() {
    var settingsPage = document.getElementById('pageSettings');
    if (!settingsPage || settingsPage.querySelector('.sm-appearance-card')) return;

    var card = document.createElement('div');
    card.className = 'card sm-appearance-card';

    var h3 = document.createElement('h3');
    var icon = document.createElement('i');
    icon.className = 'fas fa-droplet';
    h3.appendChild(icon);
    h3.appendChild(document.createTextNode(' Appearance — Liquid Glass Theme'));
    card.appendChild(h3);

    var modeGrid = document.createElement('div');
    modeGrid.className = 'sm-mode-grid';

    [
      { mode: 'light', title: 'Light Water Glass', desc: 'Bright pearlescent frosted glass for daytime POS' },
      { mode: 'dark',  title: 'Dark Water Glass',  desc: 'Midnight smoked frosted glass for night shifts' },
    ].forEach(function (opt) {
      var tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'sm-mode-tile';
      tile.setAttribute('data-mode', opt.mode);
      var st = document.createElement('strong');
      st.textContent = opt.title;
      var sp = document.createElement('span');
      sp.textContent = opt.desc;
      tile.appendChild(st);
      tile.appendChild(sp);
      tile.addEventListener('click', function () { setMode(opt.mode); });
      modeGrid.appendChild(tile);
    });
    card.appendChild(modeGrid);

    var tintLabel = document.createElement('div');
    tintLabel.style.cssText = 'font-size:12.5px;font-weight:700;margin-bottom:8px;color:var(--text-soft);';
    tintLabel.textContent = 'Accent Tint';
    card.appendChild(tintLabel);

    var tintGrid = document.createElement('div');
    tintGrid.className = 'sm-tint-grid';
    TINTS.forEach(function (t) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'sm-tint-chip';
      chip.setAttribute('data-tint', t.id);
      var sw = document.createElement('span');
      sw.className = 'sm-tint-swatch';
      sw.style.background = t.color;
      chip.appendChild(sw);
      chip.appendChild(document.createTextNode(t.label));
      chip.addEventListener('click', function () { setTint(t.id); });
      tintGrid.appendChild(chip);
    });
    card.appendChild(tintGrid);

    var blurRow = document.createElement('div');
    blurRow.className = 'sm-blur-row';
    var bLbl = document.createElement('span');
    bLbl.textContent = 'Frost Blur';
    var bInput = document.createElement('input');
    bInput.type = 'range';
    bInput.id = 'smBlurSlider';
    bInput.min = '0';
    bInput.max = '28';
    bInput.value = String(getState().blur);
    bInput.addEventListener('input', function () { setBlur(bInput.value); });
    var bVal = document.createElement('strong');
    bVal.id = 'smBlurVal';
    bVal.style.minWidth = '42px';
    bVal.style.textAlign = 'right';
    bVal.textContent = getState().blur + 'px';
    blurRow.appendChild(bLbl);
    blurRow.appendChild(bInput);
    blurRow.appendChild(bVal);
    card.appendChild(blurRow);

    var header = settingsPage.querySelector('.page-header');
    if (header && header.nextSibling) {
      settingsPage.insertBefore(card, header.nextSibling);
    } else {
      settingsPage.appendChild(card);
    }
  }

  /* ── Elastic Vertical Sliding Water Lens on Sidebar ───────── */
  function positionNavLens() {
    var nav = document.querySelector('.sidebar-nav');
    if (!nav) return;
    var lens = nav.querySelector('.sm-nav-lens');
    if (!lens) {
      lens = document.createElement('div');
      lens.className = 'sm-nav-lens';
      lens.setAttribute('aria-hidden', 'true');
      nav.insertBefore(lens, nav.firstChild);
    }
    var active = nav.querySelector('.nav-item.active');
    if (!active || active.offsetParent === null) {
      lens.classList.remove('visible');
      return;
    }
    var y = active.offsetTop;
    var h = active.offsetHeight;
    lens.style.height = h + 'px';
    lens.style.transform = 'translate3d(0, ' + y + 'px, 0)';
    lens.classList.add('visible');
  }

  /* ── Elastic Horizontal Sliding Water Lens on .tabs ───────── */
  function positionTabLens(tabBar) {
    if (!tabBar) return;
    var lens = tabBar.querySelector('.sm-tab-lens');
    if (!lens) {
      lens = document.createElement('div');
      lens.className = 'sm-tab-lens';
      lens.setAttribute('aria-hidden', 'true');
      tabBar.insertBefore(lens, tabBar.firstChild);
    }
    var active = tabBar.querySelector('.tab-btn.active');
    if (!active || active.offsetWidth === 0) {
      lens.classList.remove('visible');
      return;
    }
    var x = active.offsetLeft - 4;
    var y = active.offsetTop - 4;
    lens.style.width = active.offsetWidth + 'px';
    lens.style.height = active.offsetHeight + 'px';
    lens.style.transform = 'translate3d(' + x + 'px, ' + y + 'px, 0)';
    lens.classList.add('visible');
  }

  function syncAllLenses() {
    positionNavLens();
    document.querySelectorAll('.tabs').forEach(positionTabLens);
  }

  var rafNav = 0;
  function scheduleNavLens() {
    if (rafNav) return;
    rafNav = requestAnimationFrame(function () {
      rafNav = 0;
      positionNavLens();
    });
  }

  function bindLensObservers() {
    var nav = document.querySelector('.sidebar-nav');
    if (nav) {
      var navObs = new MutationObserver(scheduleNavLens);
      navObs.observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
      nav.addEventListener('click', function () {
        setTimeout(syncAllLenses, 30);
      });
    }

    document.querySelectorAll('.tabs').forEach(function (bar) {
      var rafTab = 0;
      var tabObs = new MutationObserver(function () {
        if (rafTab) return;
        rafTab = requestAnimationFrame(function () {
          rafTab = 0;
          positionTabLens(bar);
        });
      });
      tabObs.observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      bar.addEventListener('click', function () {
        setTimeout(function () { positionTabLens(bar); }, 25);
      });
    });

    // Re-sync after login reveals #appRoot
    var appRoot = document.getElementById('appRoot');
    if (appRoot) {
      var rootObs = new MutationObserver(function () {
        if (appRoot.style.display !== 'none') {
          setTimeout(syncAllLenses, 60);
        }
      });
      rootObs.observe(appRoot, { attributes: true, attributeFilter: ['style', 'class'] });
    }

    window.addEventListener('resize', function () {
      requestAnimationFrame(syncAllLenses);
    });
  }

  /* ── Init ─────────────────────────────────────────────────── */
  applyState(getState());

  function onReady() {
    injectWaterBg();
    injectTopbarSwitch();
    injectSettingsCard();
    syncUI(getState());
    bindLensObservers();
    setTimeout(syncAllLenses, 120);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }

  window.SM_THEME = {
    getState: getState,
    setMode: setMode,
    setTint: setTint,
    setBlur: setBlur,
    toggle: toggle,
    syncLenses: syncAllLenses,
  };
})();
