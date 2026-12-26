import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express, NextFunction, Request, Response } from 'express';

// ── Allowlist of POS keys synced across Wi-Fi LAN devices ────────────────────
// Strictly EXCLUDES per-device secrets/credentials (sm_pos_api_key, sm_pw_*,
// sm_sweets_pw_v1, sm_logged, UI collapse prefs).
export const LAN_SYNC_KEYS = new Set<string>([
  'sm_menu_data',
  'sm_menu_revision',
  'sm_orders',
  'sm_expenses',
  'sm_inventory',
  'sm_customers',
  'sm_points_history',
  'sm_employees',
  'sm_attendance',
  'sm_salaries',
  'sm_advances',
  'sm_tables',
  'sm_reservations',
  'sm_deliveries',
  'sm_delivery_zones',
  'sm_shifts',
  'sm_order_counter',
  'sm_settings',
  'sm_deleted_orders',
  'smfoods_local_audit_v1',
  'smfoods_audit_log_v1',
  'smfoods_local_approvals_v1',
  'smfoods_local_deleted_orders_v1',
  'smfoods_local_edits_v1',
  'sm_sweets_orders_v1',
  'sm_sweets_menu_v1',
  'sm_sweets_expenses_v1',
  'sm_sweets_shifts_v1',
  'sm_sweets_counter_v1',
  'sm_waiters_cache_v1',
  'sm_waiter_ledger_v1',
]);

// Allowlisted relative pages that can be encoded into Wi-Fi QR codes
const QR_ALLOWED_PATHS = new Set<string>([
  '/owner-dashboard.html',
  '/admin.html',
  '/cashier.html',
  '/staff.html',
  '/sweets.html',
  '/system-tester.html',
  '/lan-connect.html',
]);

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'lan-pos-store.json');
const BACKUP_FILE = path.join(DATA_DIR, 'lan-pos-store.bak.json');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PATCH_BYTES = 8 * 1024 * 1024; // 8 MB ceiling for safety

interface LanAuthRecord {
  salt: string;
  hash: string;
  claimedAt: string;
}

interface LanStoreShape {
  version: number;
  updatedAt: string;
  auth: LanAuthRecord | null;
  keys: Record<string, string>;
}

interface LanSession {
  token: string;
  label: string;
  role: string;
  ip: string;
  createdAt: number;
  expiresAt: number;
}

interface PresenceClient {
  id: string;
  label: string;
  role: string;
  ip: string;
  connectedAt: string;
  res: Response;
}

function hashSecret(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64).toString('hex');
  return { salt, hash };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function getEnvPasscode(): string {
  return String(process.env.LAN_PASSCODE || '').trim();
}

function sanitizeText(v: unknown, maxLen: number, fallback = ''): string {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return (s || fallback).slice(0, maxLen);
}

function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  const raw = req.socket.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '');
}

function stripSensitiveFromSettings(rawVal: string): string {
  try {
    const parsed = JSON.parse(rawVal);
    if (!parsed || typeof parsed !== 'object') return rawVal;
    const copy: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };
    // Never store or broadcast API keys or dashboard passwords inside sm_settings
    for (const bad of [
      'apiKey', 'posApiKey', 'POS_API_KEY',
      'adminPassword', 'cashierPassword', 'staffPassword', 'password', 'pin',
    ]) {
      if (bad in copy) delete copy[bad];
    }
    return JSON.stringify(copy);
  } catch {
    return rawVal;
  }
}

export function getLanAddresses(port: number): { ip: string; iface: string; baseUrl: string }[] {
  const nets = os.networkInterfaces();
  const out: { ip: string; iface: string; baseUrl: string }[] = [];
  for (const [iface, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const a of addrs) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue; // skip APIPA link-local
      out.push({ ip: a.address, iface, baseUrl: `http://${a.address}:${port}` });
    }
  }
  // Prefer typical Wi-Fi private LAN subnets first
  out.sort((a, b) => {
    const rank = (ip: string) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
    return rank(a.ip) - rank(b.ip);
  });
  return out;
}

class LanHub {
  private store: LanStoreShape;
  private sessions = new Map<string, LanSession>();
  private clients = new Map<string, PresenceClient>();
  private loginBuckets = new Map<string, number[]>();
  private writeLock = false;
  private dirty = false;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.store = this.loadStore();
  }

  private emptyStore(): LanStoreShape {
    return {
      version: 0,
      updatedAt: new Date().toISOString(),
      auth: null,
      keys: {},
    };
  }

  private ensureDir(): void {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  private loadStore(): LanStoreShape {
    try {
      this.ensureDir();
      if (fs.existsSync(STORE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.keys && typeof parsed.keys === 'object') {
          const cleanKeys: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed.keys)) {
            if (LAN_SYNC_KEYS.has(k) && typeof v === 'string') {
              cleanKeys[k] = k === 'sm_settings' ? stripSensitiveFromSettings(v) : v;
            }
          }
          return {
            version: Number(parsed.version) || 0,
            updatedAt: String(parsed.updatedAt || new Date().toISOString()),
            auth: parsed.auth && parsed.auth.salt && parsed.auth.hash ? parsed.auth : null,
            keys: cleanKeys,
          };
        }
      }
    } catch (err) {
      console.error('[LAN Hub] Failed reading primary store, checking backup:', err);
      try {
        if (fs.existsSync(BACKUP_FILE)) {
          const bak = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
          if (bak && typeof bak === 'object' && bak.keys) return bak as LanStoreShape;
        }
      } catch {
        // fall through to empty store
      }
    }
    return this.emptyStore();
  }

  private persistNow(): void {
    if (this.writeLock) {
      this.dirty = true;
      return;
    }
    this.writeLock = true;
    this.dirty = false;
    try {
      this.ensureDir();
      const payload = JSON.stringify(this.store);
      const tmp = STORE_FILE + '.tmp';
      fs.writeFileSync(tmp, payload, 'utf8');
      if (fs.existsSync(STORE_FILE)) {
        try { fs.copyFileSync(STORE_FILE, BACKUP_FILE); } catch { /* ignore backup error */ }
      }
      fs.renameSync(tmp, STORE_FILE);
    } catch (err) {
      console.error('[LAN Hub] Atomic persist failed:', err);
    } finally {
      this.writeLock = false;
      if (this.dirty) setImmediate(() => this.persistNow());
    }
  }

  private schedulePersist(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 250);
  }

  public isAuthConfigured(): boolean {
    return Boolean(getEnvPasscode() || this.store.auth);
  }

  public isEnvManaged(): boolean {
    return Boolean(getEnvPasscode());
  }

  public claimPassword(passcode: string): { ok: boolean; error?: string; status?: number } {
    if (getEnvPasscode()) {
      return { ok: false, status: 409, error: 'LAN password is managed via LAN_PASSCODE environment variable.' };
    }
    if (this.store.auth) {
      return { ok: false, status: 409, error: 'LAN password is already configured. Please sign in.' };
    }
    if (passcode.length < 4 || passcode.length > 64) {
      return { ok: false, status: 400, error: 'Password must be between 4 and 64 characters.' };
    }
    const { salt, hash } = hashSecret(passcode);
    this.store.auth = { salt, hash, claimedAt: new Date().toISOString() };
    this.persistNow();
    return { ok: true };
  }

  public verifyPasscode(passcode: string): boolean {
    const envPw = getEnvPasscode();
    if (envPw) return timingSafeEqualStr(passcode, envPw);
    if (!this.store.auth) return false;
    const { hash } = hashSecret(passcode, this.store.auth.salt);
    return timingSafeEqualStr(hash, this.store.auth.hash);
  }

  public changePasscode(currentPass: string, nextPass: string): { ok: boolean; error?: string; status?: number } {
    if (getEnvPasscode()) {
      return { ok: false, status: 400, error: 'Update LAN_PASSCODE in server environment / .env to change it.' };
    }
    if (!this.verifyPasscode(currentPass)) {
      return { ok: false, status: 401, error: 'Current LAN password is incorrect.' };
    }
    if (nextPass.length < 4 || nextPass.length > 64) {
      return { ok: false, status: 400, error: 'New password must be 4–64 characters.' };
    }
    const { salt, hash } = hashSecret(nextPass);
    this.store.auth = { salt, hash, claimedAt: new Date().toISOString() };
    // Revoke existing sessions so every device re-authenticates cleanly
    this.sessions.clear();
    this.persistNow();
    return { ok: true };
  }

  public checkLoginRate(ip: string): boolean {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const hits = (this.loginBuckets.get(ip) || []).filter((t) => now - t < windowMs);
    if (hits.length >= 12) {
      this.loginBuckets.set(ip, hits);
      return false;
    }
    hits.push(now);
    this.loginBuckets.set(ip, hits);
    return true;
  }

  public clearLoginRate(ip: string): void {
    this.loginBuckets.delete(ip);
  }

  public createSession(label: string, role: string, ip: string): LanSession {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const s: LanSession = { token, label, role, ip, createdAt: now, expiresAt: now + SESSION_TTL_MS };
    this.sessions.set(token, s);
    return s;
  }

  public getSession(token: string): LanSession | null {
    if (!token) return null;
    const s = this.sessions.get(token);
    if (!s) return null;
    if (Date.now() > s.expiresAt) {
      this.sessions.delete(token);
      return null;
    }
    return s;
  }

  public deleteSession(token: string): void {
    this.sessions.delete(token);
  }

  public getSnapshot(): { version: number; updatedAt: string; keys: Record<string, string>; stats: Record<string, number> } {
    return {
      version: this.store.version,
      updatedAt: this.store.updatedAt,
      keys: { ...this.store.keys },
      stats: this.computeStats(),
    };
  }

  public computeStats(): Record<string, number> {
    const len = (k: string): number => {
      const raw = this.store.keys[k];
      if (!raw) return 0;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.length;
        if (parsed && typeof parsed === 'object') {
          if (k === 'sm_menu_data') {
            const p = parsed as { menu?: unknown[]; deals?: unknown[] };
            return (Array.isArray(p.menu) ? p.menu.length : 0) + (Array.isArray(p.deals) ? p.deals.length : 0);
          }
          return Object.keys(parsed).length;
        }
        return 1;
      } catch {
        return 0;
      }
    };
    return {
      keyCount: Object.keys(this.store.keys).length,
      orders: len('sm_orders'),
      menuItems: len('sm_menu_data'),
      customers: len('sm_customers'),
      expenses: len('sm_expenses'),
      shifts: len('sm_shifts'),
      sweetsOrders: len('sm_sweets_orders_v1'),
      sweetsMenu: len('sm_sweets_menu_v1'),
      sweetsExpenses: len('sm_sweets_expenses_v1'),
      connectedDevices: this.clients.size,
    };
  }

  public applyPatch(
    incomingSet: Record<string, unknown> | undefined,
    incomingRemove: unknown[] | undefined,
    originClientId: string,
    actorLabel: string
  ): { appliedSet: Record<string, string>; appliedRemove: string[]; skipped: string[]; version: number; updatedAt: string } {
    const appliedSet: Record<string, string> = {};
    const appliedRemove: string[] = [];
    const skipped: string[] = [];

    if (incomingSet && typeof incomingSet === 'object') {
      for (const [k, rawVal] of Object.entries(incomingSet)) {
        if (!LAN_SYNC_KEYS.has(k)) { skipped.push(k); continue; }
        const val = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
        if (val.length > MAX_PATCH_BYTES) { skipped.push(k); continue; }
        const safeVal = k === 'sm_settings' ? stripSensitiveFromSettings(val) : val;
        if (this.store.keys[k] === safeVal) continue; // idempotent: skip identical payload
        this.store.keys[k] = safeVal;
        appliedSet[k] = safeVal;
      }
    }

    if (Array.isArray(incomingRemove)) {
      for (const rk of incomingRemove) {
        if (typeof rk !== 'string' || !LAN_SYNC_KEYS.has(rk)) { skipped.push(String(rk)); continue; }
        if (rk in this.store.keys) {
          delete this.store.keys[rk];
          appliedRemove.push(rk);
        }
      }
    }

    const changed = Object.keys(appliedSet).length > 0 || appliedRemove.length > 0;
    if (changed) {
      this.store.version += 1;
      this.store.updatedAt = new Date().toISOString();
      this.schedulePersist();
      this.broadcast('lan:patch', {
        version: this.store.version,
        updatedAt: this.store.updatedAt,
        originClientId,
        actor: actorLabel,
        set: appliedSet,
        remove: appliedRemove,
      });
    }

    return {
      appliedSet,
      appliedRemove,
      skipped,
      version: this.store.version,
      updatedAt: this.store.updatedAt,
    };
  }

  public resetData(actorLabel: string): { version: number; updatedAt: string } {
    this.store.keys = {};
    this.store.version += 1;
    this.store.updatedAt = new Date().toISOString();
    this.persistNow();
    this.broadcast('lan:reset', {
      version: this.store.version,
      updatedAt: this.store.updatedAt,
      actor: actorLabel,
    });
    return { version: this.store.version, updatedAt: this.store.updatedAt };
  }

  public getPresenceList(): { id: string; label: string; role: string; ip: string; connectedAt: string }[] {
    return Array.from(this.clients.values()).map((c) => ({
      id: c.id,
      label: c.label,
      role: c.role,
      ip: c.ip,
      connectedAt: c.connectedAt,
    }));
  }

  public registerSse(clientId: string, label: string, role: string, ip: string, res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const entry: PresenceClient = {
      id: clientId,
      label,
      role,
      ip,
      connectedAt: new Date().toISOString(),
      res,
    };
    this.clients.set(clientId, entry);

    const write = (event: string, data: unknown) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        this.clients.delete(clientId);
      }
    };

    write('lan:connected', {
      clientId,
      version: this.store.version,
      updatedAt: this.store.updatedAt,
      devices: this.getPresenceList(),
    });
    this.broadcast('lan:presence', { devices: this.getPresenceList() }, clientId);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        this.clients.delete(clientId);
      }
    }, 20000);

    res.on('close', () => {
      clearInterval(heartbeat);
      this.clients.delete(clientId);
      this.broadcast('lan:presence', { devices: this.getPresenceList() });
    });
  }

  public broadcast(event: string, payload: unknown, exceptClientId?: string): void {
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const [id, c] of this.clients.entries()) {
      if (exceptClientId && id === exceptClientId) continue;
      try {
        c.res.write(frame);
      } catch {
        this.clients.delete(id);
      }
    }
  }

  public buildOwnerSummary(): Record<string, unknown> {
    const parseArr = (k: string): Record<string, unknown>[] => {
      try {
        const v = JSON.parse(this.store.keys[k] || '[]');
        return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
      } catch {
        return [];
      }
    };
    return {
      ok: true,
      source: 'lan-server',
      version: this.store.version,
      updatedAt: this.store.updatedAt,
      orders: parseArr('sm_orders'),
      expenses: parseArr('sm_expenses'),
      deletedOrders: parseArr('sm_deleted_orders'),
      shifts: parseArr('sm_shifts'),
      inventory: parseArr('sm_inventory'),
      employees: parseArr('sm_employees'),
      customers: parseArr('sm_customers'),
      sweetsOrders: parseArr('sm_sweets_orders_v1'),
      sweetsExpenses: parseArr('sm_sweets_expenses_v1'),
      sweetsShifts: parseArr('sm_sweets_shifts_v1'),
    };
  }
}

export const lanHub = new LanHub();

function extractBearer(req: Request): string {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

function requireLanAuth(req: Request, res: Response, next: NextFunction): void {
  const s = lanHub.getSession(extractBearer(req));
  if (!s) {
    res.status(401).json({ ok: false, error: 'lan_unauthorized', message: 'Wi-Fi LAN password sign-in required.' });
    return;
  }
  (req as Request & { lanSession?: LanSession }).lanSession = s;
  next();
}

export function registerLanRoutes(app: Express, port: number): void {
  // Public status: exposes only LAN address list, setup flag & counts (NO POS records, NO secrets)
  app.get('/api/lan/status', (_req, res) => {
    res.json({
      ok: true,
      port,
      addresses: getLanAddresses(port),
      authConfigured: lanHub.isAuthConfigured(),
      needsSetup: !lanHub.isAuthConfigured(),
      envManaged: lanHub.isEnvManaged(),
      version: lanHub.getSnapshot().version,
      connectedDevices: lanHub.getPresenceList().length,
    });
  });

  // One-time first-run password claim (locks itself immediately once claimed or when LAN_PASSCODE is set)
  app.post('/api/lan/setup', (req, res) => {
    const passcode = String(req.body?.passcode || '');
    const label = sanitizeText(req.body?.label, 40, 'Main PC');
    const role = sanitizeText(req.body?.role, 20, 'admin').toLowerCase();
    const result = lanHub.claimPassword(passcode);
    if (!result.ok) {
      res.status(result.status || 400).json({ ok: false, error: result.error });
      return;
    }
    const session = lanHub.createSession(label, role, clientIp(req));
    res.status(201).json({
      ok: true,
      token: session.token,
      device: { label: session.label, role: session.role, ip: session.ip },
      version: lanHub.getSnapshot().version,
    });
  });

  // Sign in to obtain an in-memory Bearer token
  app.post('/api/lan/login', (req, res) => {
    const ip = clientIp(req);
    if (!lanHub.checkLoginRate(ip)) {
      res.status(429).json({ ok: false, error: 'Too many attempts. Wait 15 minutes and try again.' });
      return;
    }
    if (!lanHub.isAuthConfigured()) {
      res.status(409).json({ ok: false, needsSetup: true, error: 'Set a LAN password first.' });
      return;
    }
    const passcode = String(req.body?.passcode || '');
    if (!passcode || !lanHub.verifyPasscode(passcode)) {
      res.status(401).json({ ok: false, error: 'Wrong Wi-Fi LAN password.' });
      return;
    }
    lanHub.clearLoginRate(ip);
    const label = sanitizeText(req.body?.label, 40, 'Wi-Fi Device');
    const role = sanitizeText(req.body?.role, 20, 'staff').toLowerCase();
    const session = lanHub.createSession(label, role, ip);
    res.json({
      ok: true,
      token: session.token,
      device: { label: session.label, role: session.role, ip: session.ip },
      version: lanHub.getSnapshot().version,
    });
  });

  app.post('/api/lan/logout', requireLanAuth, (req, res) => {
    lanHub.deleteSession(extractBearer(req));
    res.json({ ok: true });
  });

  app.post('/api/lan/password', requireLanAuth, (req, res) => {
    const currentPasscode = String(req.body?.currentPasscode || '');
    const newPasscode = String(req.body?.newPasscode || '');
    const result = lanHub.changePasscode(currentPasscode, newPasscode);
    if (!result.ok) {
      res.status(result.status || 400).json({ ok: false, error: result.error });
      return;
    }
    const s = lanHub.createSession('Admin Device', 'admin', clientIp(req));
    res.json({ ok: true, token: s.token, message: 'LAN password updated. Other devices must sign in again.' });
  });

  // Protected QR generator for joining dashboards on Wi-Fi
  app.get('/api/lan/qr', async (req, res) => {
    const targetPath = String(req.query.path || '/owner-dashboard.html');
    if (!QR_ALLOWED_PATHS.has(targetPath)) {
      res.status(400).json({ ok: false, error: 'Invalid dashboard path.' });
      return;
    }
    const addresses = getLanAddresses(port);
    const requestedIp = String(req.query.ip || '');
    const chosen = addresses.find((a) => a.ip === requestedIp) || addresses[0];
    const url = chosen ? `${chosen.baseUrl}${targetPath}` : `http://localhost:${port}${targetPath}`;
    try {
      const mod = await import('qrcode');
      const QRCode = mod.default || mod;
      const dataUrl = await QRCode.toDataURL(url, { width: 220, margin: 1, errorCorrectionLevel: 'M' });
      res.json({ ok: true, url, dataUrl });
    } catch (err) {
      const msg = (err as { code?: string })?.code === 'ERR_MODULE_NOT_FOUND'
        ? 'Package "qrcode" missing — run "npm install" in your project folder.'
        : 'Failed generating QR code.';
      res.status(503).json({ ok: false, error: msg, url });
    }
  });

  // Protected live state endpoints
  app.get('/api/lan/snapshot', requireLanAuth, (_req, res) => {
    res.json({ ok: true, ...lanHub.getSnapshot(), devices: lanHub.getPresenceList() });
  });

  app.get('/api/lan/devices', requireLanAuth, (_req, res) => {
    res.json({ ok: true, devices: lanHub.getPresenceList(), stats: lanHub.computeStats() });
  });

  app.post('/api/lan/patch', requireLanAuth, (req, res) => {
    const s = (req as Request & { lanSession?: LanSession }).lanSession!;
    const setObj = req.body?.set && typeof req.body.set === 'object' ? req.body.set : undefined;
    const remArr = Array.isArray(req.body?.remove) ? req.body.remove : undefined;
    const originClientId = sanitizeText(req.body?.clientId, 80, '');
    const result = lanHub.applyPatch(setObj, remArr, originClientId, s.label);
    res.json({
      ok: true,
      version: result.version,
      updatedAt: result.updatedAt,
      appliedKeys: Object.keys(result.appliedSet),
      removedKeys: result.appliedRemove,
      skippedKeys: result.skipped,
      stats: lanHub.computeStats(),
    });
  });

  app.post('/api/lan/reset', requireLanAuth, (req, res) => {
    const s = (req as Request & { lanSession?: LanSession }).lanSession!;
    const confirmText = String(req.body?.confirm || '');
    if (confirmText !== 'RESET') {
      res.status(400).json({ ok: false, error: 'Send { confirm: "RESET" } to clear server snapshot.' });
      return;
    }
    const r = lanHub.resetData(s.label);
    res.json({ ok: true, ...r, stats: lanHub.computeStats() });
  });

  app.get('/api/lan/owner-summary', requireLanAuth, (_req, res) => {
    res.json(lanHub.buildOwnerSummary());
  });

  // Real-time SSE stream (authenticated via Bearer header fetched with fetch() ReadableStream)
  app.get('/api/lan/events', requireLanAuth, (req, res) => {
    const s = (req as Request & { lanSession?: LanSession }).lanSession!;
    const clientId = sanitizeText(req.query.clientId, 80, crypto.randomBytes(8).toString('hex'));
    lanHub.registerSse(clientId, s.label, s.role, s.ip, res);
  });
}
