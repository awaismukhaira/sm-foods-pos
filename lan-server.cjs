/* ============================================================
   SM FOOD'S POS — lan-server.cjs
   Zero-dependency built-in HTTP + SSE Wi-Fi LAN Server for the
   installed Electron desktop software (.exe).
   - Starts automatically inside Electron on 0.0.0.0:3000 when
     no external server (like `npm run dev`) is already listening.
   - Uses Node built-ins only (http, fs, os, path, crypto) so it
     works inside the packaged .exe without extra npm installs.
   - Implements the exact same /api/lan/* contract as server/lan-hub.ts
     (scrypt password + one-time claim, strict key allowlist,
      atomic JSON persistence, SSE real-time sync, owner summary).
   ============================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const LAN_SYNC_KEYS = new Set([
  'sm_menu_data', 'sm_menu_revision', 'sm_orders', 'sm_expenses',
  'sm_inventory', 'sm_customers', 'sm_points_history', 'sm_employees',
  'sm_attendance', 'sm_salaries', 'sm_advances', 'sm_tables',
  'sm_reservations', 'sm_deliveries', 'sm_delivery_zones', 'sm_shifts',
  'sm_order_counter', 'sm_settings', 'sm_deleted_orders',
  'smfoods_local_audit_v1', 'smfoods_audit_log_v1',
  'smfoods_local_approvals_v1', 'smfoods_local_deleted_orders_v1',
  'smfoods_local_edits_v1',
  'sm_sweets_orders_v1', 'sm_sweets_menu_v1', 'sm_sweets_expenses_v1',
  'sm_sweets_shifts_v1', 'sm_sweets_counter_v1',
  'sm_waiters_cache_v1', 'sm_waiter_ledger_v1',
]);

const QR_ALLOWED_PATHS = new Set([
  '/owner-dashboard.html', '/admin.html', '/cashier.html',
  '/staff.html', '/sweets.html', '/system-tester.html', '/lan-connect.html',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;

function hashSecret(password, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 64).toString('hex');
  return { salt, hash };
}

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function sanitizeText(v, maxLen, fallback) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return (s || fallback || '').slice(0, maxLen);
}

function stripSensitiveSettings(rawVal) {
  try {
    const parsed = JSON.parse(rawVal);
    if (!parsed || typeof parsed !== 'object') return rawVal;
    const copy = Object.assign({}, parsed);
    ['apiKey', 'posApiKey', 'POS_API_KEY', 'adminPassword', 'cashierPassword', 'staffPassword', 'password', 'pin'].forEach((k) => {
      if (k in copy) delete copy[k];
    });
    return JSON.stringify(copy);
  } catch {
    return rawVal;
  }
}

function getLanAddresses(port) {
  const nets = os.networkInterfaces();
  const out = [];
  for (const [iface, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const a of addrs) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;
      out.push({ ip: a.address, iface, baseUrl: `http://${a.address}:${port}` });
    }
  }
  out.sort((a, b) => {
    const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
    return rank(a.ip) - rank(b.ip);
  });
  return out;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('payload_too_large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('invalid_json'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function createEmbeddedLanServer(opts) {
  const port = Number(opts && opts.port) || 3000;
  const appRoot = path.resolve((opts && opts.appRoot) || __dirname);
  const dataDir = path.resolve((opts && opts.dataDir) || path.join(appRoot, 'data'));
  const storeFile = path.join(dataDir, 'lan-pos-store.json');
  const backupFile = path.join(dataDir, 'lan-pos-store.bak.json');
  const envPass = () => String(process.env.LAN_PASSCODE || '').trim();

  const sessions = new Map();
  const clients = new Map();
  const loginBuckets = new Map();
  let saveTimer = null;
  let server = null;

  function ensureDir() {
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  }

  function loadStore() {
    try {
      ensureDir();
      if (fs.existsSync(storeFile)) {
        const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.keys && typeof parsed.keys === 'object') {
          const clean = {};
          for (const [k, v] of Object.entries(parsed.keys)) {
            if (LAN_SYNC_KEYS.has(k) && typeof v === 'string') {
              clean[k] = k === 'sm_settings' ? stripSensitiveSettings(v) : v;
            }
          }
          return {
            version: Number(parsed.version) || 0,
            updatedAt: String(parsed.updatedAt || new Date().toISOString()),
            auth: parsed.auth && parsed.auth.salt && parsed.auth.hash ? parsed.auth : null,
            keys: clean,
          };
        }
      }
    } catch {
      try {
        if (fs.existsSync(backupFile)) {
          const bak = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
          if (bak && typeof bak === 'object' && bak.keys) return bak;
        }
      } catch { /* fall through */ }
    }
    return { version: 0, updatedAt: new Date().toISOString(), auth: null, keys: {} };
  }

  const store = loadStore();

  function persistNow() {
    try {
      ensureDir();
      const tmp = storeFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
      if (fs.existsSync(storeFile)) {
        try { fs.copyFileSync(storeFile, backupFile); } catch { /* ignore */ }
      }
      fs.renameSync(tmp, storeFile);
    } catch (e) {
      console.error('[SM LAN Embedded] Save error:', e);
    }
  }

  function schedulePersist() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; persistNow(); }, 250);
  }

  function isAuthConfigured() { return Boolean(envPass() || store.auth); }
  function verifyPass(pw) {
    if (envPass()) return timingSafeEqualStr(pw, envPass());
    if (!store.auth) return false;
    return timingSafeEqualStr(hashSecret(pw, store.auth.salt).hash, store.auth.hash);
  }
  function createSession(label, role, ip) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const s = { token, label, role, ip, createdAt: now, expiresAt: now + SESSION_TTL_MS };
    sessions.set(token, s);
    return s;
  }
  function getAuthSession(req) {
    const h = String(req.headers.authorization || '');
    const tok = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    if (!tok) return null;
    const s = sessions.get(tok);
    if (!s) return null;
    if (Date.now() > s.expiresAt) { sessions.delete(tok); return null; }
    return s;
  }
  function clientIp(req) {
    return String(req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
  }
  function checkRate(ip) {
    const now = Date.now();
    const hits = (loginBuckets.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
    if (hits.length >= 12) { loginBuckets.set(ip, hits); return false; }
    hits.push(now);
    loginBuckets.set(ip, hits);
    return true;
  }
  function presenceList() {
    return Array.from(clients.values()).map((c) => ({
      id: c.id, label: c.label, role: c.role, ip: c.ip, connectedAt: c.connectedAt,
    }));
  }
  function broadcast(event, payload, exceptId) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const [id, c] of clients.entries()) {
      if (exceptId && id === exceptId) continue;
      try { c.res.write(frame); } catch { clients.delete(id); }
    }
  }
  function computeStats() {
    const len = (k) => {
      try {
        const p = JSON.parse(store.keys[k] || 'null');
        if (Array.isArray(p)) return p.length;
        if (p && typeof p === 'object') {
          if (k === 'sm_menu_data') return (Array.isArray(p.menu) ? p.menu.length : 0) + (Array.isArray(p.deals) ? p.deals.length : 0);
          return Object.keys(p).length;
        }
        return p ? 1 : 0;
      } catch { return 0; }
    };
    return {
      keyCount: Object.keys(store.keys).length,
      orders: len('sm_orders'),
      menuItems: len('sm_menu_data'),
      customers: len('sm_customers'),
      expenses: len('sm_expenses'),
      shifts: len('sm_shifts'),
      sweetsOrders: len('sm_sweets_orders_v1'),
      sweetsMenu: len('sm_sweets_menu_v1'),
      sweetsExpenses: len('sm_sweets_expenses_v1'),
      connectedDevices: clients.size,
    };
  }
  function parseArr(k) {
    try {
      const v = JSON.parse(store.keys[k] || '[]');
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  }

  function resolveStaticFile(urlPath) {
    let clean = decodeURIComponent(urlPath.split('?')[0] || '/');
    if (clean === '/') clean = '/cashier.html';
    // Never serve backend source, data folder, secrets, or hidden files
    const rel = clean.replace(/^\/+/, '');
    if (!rel || rel.includes('..') || rel.startsWith('.') || rel.startsWith('data/') || rel.startsWith('server/')) {
      return null;
    }
    const candidates = [
      path.resolve(appRoot, rel),
      path.resolve(appRoot, 'public', rel),
      path.resolve(appRoot, 'dist', rel),
    ];
    for (const full of candidates) {
      const base = full.startsWith(path.join(appRoot, 'public') + path.sep)
        ? path.join(appRoot, 'public')
        : full.startsWith(path.join(appRoot, 'dist') + path.sep)
          ? path.join(appRoot, 'dist')
          : appRoot;
      if (!full.startsWith(base + path.sep)) continue;
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full).toLowerCase();
        // Block non-asset sensitive extensions
        if (ext === '.gs' || ext === '.ts' || ext === '.env' || ext === '.log' || ext === '.lock') return null;
        if (path.basename(full).toLowerCase() === 'package.json' || path.basename(full).toLowerCase() === 'electron-builder.json') return null;
        return full;
      }
    }
    return null;
  }

  async function handleRequest(req, res) {
    const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    const p = parsedUrl.pathname;
    const method = req.method || 'GET';

    if (p === '/api/lan/status' && method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        port,
        mode: 'electron-embedded',
        addresses: getLanAddresses(port),
        authConfigured: isAuthConfigured(),
        needsSetup: !isAuthConfigured(),
        envManaged: Boolean(envPass()),
        version: store.version,
        connectedDevices: clients.size,
      });
    }

    if (p === '/api/lan/setup' && method === 'POST') {
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, error: 'Invalid JSON.' }); }
      if (envPass()) return sendJson(res, 409, { ok: false, error: 'Managed via LAN_PASSCODE.' });
      if (store.auth) return sendJson(res, 409, { ok: false, error: 'LAN password is already configured.' });
      const pw = String(body.passcode || '');
      if (pw.length < 4 || pw.length > 64) return sendJson(res, 400, { ok: false, error: 'Password must be 4–64 characters.' });
      const { salt, hash } = hashSecret(pw);
      store.auth = { salt, hash, claimedAt: new Date().toISOString() };
      persistNow();
      const s = createSession(sanitizeText(body.label, 40, 'Main PC'), sanitizeText(body.role, 20, 'admin').toLowerCase(), clientIp(req));
      return sendJson(res, 201, { ok: true, token: s.token, device: { label: s.label, role: s.role, ip: s.ip }, version: store.version });
    }

    if (p === '/api/lan/login' && method === 'POST') {
      const ip = clientIp(req);
      if (!checkRate(ip)) return sendJson(res, 429, { ok: false, error: 'Too many attempts. Wait 15 minutes.' });
      if (!isAuthConfigured()) return sendJson(res, 409, { ok: false, needsSetup: true, error: 'Set a LAN password first.' });
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, error: 'Invalid JSON.' }); }
      const pw = String(body.passcode || '');
      if (!pw || !verifyPass(pw)) return sendJson(res, 401, { ok: false, error: 'Wrong Wi-Fi LAN password.' });
      loginBuckets.delete(ip);
      const s = createSession(sanitizeText(body.label, 40, 'Wi-Fi Device'), sanitizeText(body.role, 20, 'staff').toLowerCase(), ip);
      return sendJson(res, 200, { ok: true, token: s.token, device: { label: s.label, role: s.role, ip: s.ip }, version: store.version });
    }

    if (p === '/api/lan/qr' && method === 'GET') {
      const targetPath = String(parsedUrl.searchParams.get('path') || '/owner-dashboard.html');
      if (!QR_ALLOWED_PATHS.has(targetPath)) return sendJson(res, 400, { ok: false, error: 'Invalid dashboard path.' });
      const addrs = getLanAddresses(port);
      const reqIp = String(parsedUrl.searchParams.get('ip') || '');
      const chosen = addrs.find((a) => a.ip === reqIp) || addrs[0];
      const targetUrl = chosen ? `${chosen.baseUrl}${targetPath}` : `http://localhost:${port}${targetPath}`;
      try {
        const QRCode = require('qrcode');
        const dataUrl = await QRCode.toDataURL(targetUrl, { width: 220, margin: 1, errorCorrectionLevel: 'M' });
        return sendJson(res, 200, { ok: true, url: targetUrl, dataUrl });
      } catch {
        return sendJson(res, 503, { ok: false, error: 'QR package not bundled — open the URL below directly on your phone.', url: targetUrl });
      }
    }

    // All remaining /api/lan/* endpoints require a valid Bearer token
    if (p.startsWith('/api/lan/')) {
      const sess = getAuthSession(req);
      if (!sess) return sendJson(res, 401, { ok: false, error: 'lan_unauthorized', message: 'Wi-Fi LAN password sign-in required.' });

      if (p === '/api/lan/logout' && method === 'POST') {
        sessions.delete(sess.token);
        return sendJson(res, 200, { ok: true });
      }

      if (p === '/api/lan/password' && method === 'POST') {
        if (envPass()) return sendJson(res, 400, { ok: false, error: 'Managed via LAN_PASSCODE.' });
        let body;
        try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, error: 'Invalid JSON.' }); }
        if (!verifyPass(String(body.currentPasscode || ''))) return sendJson(res, 401, { ok: false, error: 'Current LAN password is incorrect.' });
        const nextPw = String(body.newPasscode || '');
        if (nextPw.length < 4 || nextPw.length > 64) return sendJson(res, 400, { ok: false, error: 'New password must be 4–64 characters.' });
        const { salt, hash } = hashSecret(nextPw);
        store.auth = { salt, hash, claimedAt: new Date().toISOString() };
        sessions.clear();
        persistNow();
        const ns = createSession('Admin Device', 'admin', clientIp(req));
        return sendJson(res, 200, { ok: true, token: ns.token, message: 'LAN password updated.' });
      }

      if (p === '/api/lan/snapshot' && method === 'GET') {
        return sendJson(res, 200, { ok: true, version: store.version, updatedAt: store.updatedAt, keys: Object.assign({}, store.keys), stats: computeStats(), devices: presenceList() });
      }

      if (p === '/api/lan/devices' && method === 'GET') {
        return sendJson(res, 200, { ok: true, devices: presenceList(), stats: computeStats() });
      }

      if (p === '/api/lan/patch' && method === 'POST') {
        let body;
        try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, error: 'Invalid JSON.' }); }
        const originClientId = sanitizeText(body.clientId, 80, '');
        const appliedSet = {};
        const appliedRemove = [];
        const skipped = [];
        if (body.set && typeof body.set === 'object') {
          for (const [k, raw] of Object.entries(body.set)) {
            if (!LAN_SYNC_KEYS.has(k)) { skipped.push(k); continue; }
            const val = typeof raw === 'string' ? raw : JSON.stringify(raw);
            if (val.length > MAX_BODY_BYTES) { skipped.push(k); continue; }
            const safeVal = k === 'sm_settings' ? stripSensitiveSettings(val) : val;
            if (store.keys[k] === safeVal) continue;
            store.keys[k] = safeVal;
            appliedSet[k] = safeVal;
          }
        }
        if (Array.isArray(body.remove)) {
          for (const rk of body.remove) {
            if (typeof rk !== 'string' || !LAN_SYNC_KEYS.has(rk)) { skipped.push(String(rk)); continue; }
            if (rk in store.keys) { delete store.keys[rk]; appliedRemove.push(rk); }
          }
        }
        if (Object.keys(appliedSet).length || appliedRemove.length) {
          store.version += 1;
          store.updatedAt = new Date().toISOString();
          schedulePersist();
          broadcast('lan:patch', { version: store.version, updatedAt: store.updatedAt, originClientId, actor: sess.label, set: appliedSet, remove: appliedRemove });
        }
        return sendJson(res, 200, { ok: true, version: store.version, updatedAt: store.updatedAt, appliedKeys: Object.keys(appliedSet), removedKeys: appliedRemove, skippedKeys: skipped, stats: computeStats() });
      }

      if (p === '/api/lan/reset' && method === 'POST') {
        let body;
        try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { ok: false, error: 'Invalid JSON.' }); }
        if (String(body.confirm || '') !== 'RESET') return sendJson(res, 400, { ok: false, error: 'Send { confirm: "RESET" }.' });
        store.keys = {};
        store.version += 1;
        store.updatedAt = new Date().toISOString();
        persistNow();
        broadcast('lan:reset', { version: store.version, updatedAt: store.updatedAt, actor: sess.label });
        return sendJson(res, 200, { ok: true, version: store.version, updatedAt: store.updatedAt, stats: computeStats() });
      }

      if (p === '/api/lan/owner-summary' && method === 'GET') {
        return sendJson(res, 200, {
          ok: true, source: 'lan-server-embedded', version: store.version, updatedAt: store.updatedAt,
          orders: parseArr('sm_orders'), expenses: parseArr('sm_expenses'), deletedOrders: parseArr('sm_deleted_orders'),
          shifts: parseArr('sm_shifts'), inventory: parseArr('sm_inventory'), employees: parseArr('sm_employees'),
          customers: parseArr('sm_customers'), sweetsOrders: parseArr('sm_sweets_orders_v1'),
          sweetsExpenses: parseArr('sm_sweets_expenses_v1'), sweetsShifts: parseArr('sm_sweets_shifts_v1'),
        });
      }

      if (p === '/api/lan/events' && method === 'GET') {
        const cid = sanitizeText(parsedUrl.searchParams.get('clientId'), 80, crypto.randomBytes(8).toString('hex'));
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        const entry = { id: cid, label: sess.label, role: sess.role, ip: sess.ip, connectedAt: new Date().toISOString(), res };
        clients.set(cid, entry);
        res.write(`event: lan:connected\ndata: ${JSON.stringify({ clientId: cid, version: store.version, updatedAt: store.updatedAt, devices: presenceList() })}\n\n`);
        broadcast('lan:presence', { devices: presenceList() }, cid);
        const hb = setInterval(() => { try { res.write(': keepalive\n\n'); } catch { clearInterval(hb); clients.delete(cid); } }, 20000);
        req.on('close', () => { clearInterval(hb); clients.delete(cid); broadcast('lan:presence', { devices: presenceList() }); });
        return;
      }

      return sendJson(res, 404, { ok: false, error: 'Not found' });
    }

    // Serve static POS dashboard files safely
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405); res.end('Method Not Allowed'); return;
    }
    const file = resolveStaticFile(p);
    if (!file) {
      res.writeHead(404); res.end('Not Found'); return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    if (method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  }

  return {
    start() {
      return new Promise((resolve) => {
        server = http.createServer((req, res) => {
          handleRequest(req, res).catch((err) => {
            console.error('[SM LAN Embedded] Request error:', err);
            if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Server error' });
          });
        });
        server.on('error', (err) => {
          console.warn('[SM LAN Embedded] Could not start on port', port, err.code || err.message);
          resolve({ started: false, error: err.code || err.message });
        });
        server.listen(port, '0.0.0.0', () => {
          console.log(`[SM LAN Embedded] Built-in Wi-Fi server listening on http://0.0.0.0:${port}`);
          resolve({ started: true, port, addresses: getLanAddresses(port) });
        });
      });
    },
    stop() {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; persistNow(); }
      if (server) {
        for (const c of clients.values()) { try { c.res.end(); } catch { /* ignore */ } }
        clients.clear();
        try { server.close(); } catch { /* ignore */ }
        server = null;
      }
    },
    getAddresses: () => getLanAddresses(port),
  };
}

module.exports = { createEmbeddedLanServer, getLanAddresses };
