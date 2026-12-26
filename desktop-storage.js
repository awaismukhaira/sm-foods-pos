/* ============================================================
   SM FOOD'S POS — desktop-storage.js
   ------------------------------------------------------------
   Loaded FIRST on every dashboard (before menu-data.js / app.js).
   Inside the Electron desktop app only (window.smDesktop exists).
   In a normal browser it does nothing at all.

   What it does
   1. RESTORE : any localStorage key that is missing is restored from the
                permanent data folder  (<userData>/pos-data/pos-store.json).
   2. MIGRATE : everything already in localStorage (existing POS data) is copied
                into the permanent data folder. Nothing is deleted or replaced.
   3. MIRROR  : from now on every localStorage write is mirrored to disk
                (debounced, atomic, with backups) by the Electron main process.

   The rest of the POS keeps using localStorage exactly as before.
   ============================================================ */
(function (window) {
  'use strict';

  var D = window.smDesktop;
  if (!D || !D.storage) return;                       // plain browser → untouched

  var ls;
  try { ls = window.localStorage; ls.length; } catch (e) { return; }

  // Keys that must never be restored/mirrored (they are "who is logged in right now" flags).
  var SKIP = { 'sm_logged': 1 };

  var proto = Storage.prototype;
  var origSet = proto.setItem;
  var origRemove = proto.removeItem;
  var origClear = proto.clear;

  var stats = { restored: 0, migrated: 0, mirrored: 0, errors: 0 };
  var pending = { set: {}, remove: {} };
  var timer = null;

  function hasPending() {
    return Object.keys(pending.set).length > 0 || Object.keys(pending.remove).length > 0;
  }

  function takeBatch() {
    var b = { set: pending.set, remove: Object.keys(pending.remove) };
    pending = { set: {}, remove: {} };
    return b;
  }

  function flush(sync) {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!hasPending()) return;
    var batch = takeBatch();
    try {
      if (sync) D.storage.applySync(batch); else D.storage.apply(batch);
      stats.mirrored += Object.keys(batch.set).length + batch.remove.length;
    } catch (e) { stats.errors++; }
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; flush(false); }, 250);
  }

  // ── 1 + 2. restore missing keys, then copy existing keys to the data folder ──
  try {
    var snap = D.storage.snapshot() || {};
    var durable = snap.keys || {};

    Object.keys(durable).forEach(function (k) {
      if (SKIP[k]) return;
      var cur = null;
      try { cur = ls.getItem(k); } catch (e) {}
      if (cur === null) {
        try { origSet.call(ls, k, durable[k]); stats.restored++; } catch (e) { stats.errors++; }
      }
    });

    for (var i = 0; i < ls.length; i++) {
      var key = ls.key(i);
      if (!key || SKIP[key]) continue;
      var val = ls.getItem(key);
      if (val !== null && durable[key] !== val) { pending.set[key] = val; stats.migrated++; }
    }
    if (hasPending()) flush(true);
  } catch (e) {
    stats.errors++;
    try { console.warn('[SM desktop-storage] startup sync failed:', e); } catch (_) {}
  }

  // ── 3. mirror every future write ──
  proto.setItem = function (k, v) {
    origSet.call(this, k, v);
    if (this === ls && !SKIP[k]) {
      try { pending.set[String(k)] = String(v); delete pending.remove[String(k)]; schedule(); } catch (e) { stats.errors++; }
    }
  };
  proto.removeItem = function (k) {
    origRemove.call(this, k);
    if (this === ls && !SKIP[k]) {
      try { pending.remove[String(k)] = true; delete pending.set[String(k)]; schedule(); } catch (e) { stats.errors++; }
    }
  };
  proto.clear = function () {
    if (this === ls) {
      // User pressed "Reset all data". Main process keeps a safety copy first, then clears.
      pending = { set: {}, remove: {} };
      if (timer) { clearTimeout(timer); timer = null; }
      try { D.storage.clear('localStorage.clear()'); } catch (e) { stats.errors++; }
    }
    return origClear.call(this);
  };

  window.addEventListener('pagehide', function () { flush(true); });
  window.addEventListener('beforeunload', function () { flush(true); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(true); });

  window.SM_DESKTOP_STORAGE = {
    stats: function () { return Object.assign({}, stats); },
    info: function () { return D.storage.info(); },
    openFolder: function () { return D.storage.openFolder(); },
    backupNow: function () { return D.storage.backupNow(); },
    flush: function () { flush(true); }
  };

  try { console.log('[SM desktop-storage] restored ' + stats.restored + ' key(s), copied ' + stats.migrated + ' existing key(s) to the permanent data folder.'); } catch (e) {}
})(window);
