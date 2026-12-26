import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { normalizePhone, store } from './server/store.ts';
import { registerLanRoutes } from './server/lan-hub.ts';
import type { OrderStatus } from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// ── In-memory Admin Session Store ────────────────────────────
interface SessionEntry {
  token: string;
  createdAt: number;
  expiresAt: number;
}
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const adminSessions = new Map<string, SessionEntry>();

function createAdminSession(): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  adminSessions.set(token, { token, createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function isValidAdminToken(token: string): boolean {
  if (!token) return false;
  const entry = adminSessions.get(token);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!isValidAdminToken(token)) {
    res.status(401).json({ error: 'Unauthorized. Please sign in to the Admin Dashboard.' });
    return;
  }
  next();
}

// ── Simple Sliding-Window Rate Limiter ───────────────────────
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= maxRequests) {
    rateBuckets.set(key, hits);
    return false;
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  return true;
}

function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

// ── Real-Time SSE Hub for Admin / Kitchen Dashboard ──────────
const sseClients = new Set<Response>();
function broadcastAdminEvent(event: string, payload: unknown): void {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  // Larger body limit strictly for local Wi-Fi POS snapshot/delta patches
  app.use('/api/lan', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '256kb' }));

  // ── Local Wi-Fi LAN Live Sync Routes ───────────────────────
  registerLanRoutes(app, PORT);

  // ── Public Customer APIs ───────────────────────────────────
  app.get('/api/config', (_req, res) => {
    res.json(store.getPublicConfig());
  });

  app.get('/api/menu', (_req, res) => {
    res.json(store.getMenu(false));
  });

  app.post('/api/spin/check', (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const deviceId = String(req.body?.deviceId || '').slice(0, 100);
    if (!phone) {
      res.status(400).json({ error: 'Please enter a valid mobile phone number (10–15 digits).' });
      return;
    }
    const status = store.checkSpinStatus(phone, deviceId);
    res.json(status);
  });

  app.post('/api/spin/play', (req, res) => {
    const ip = clientIp(req);
    if (!checkRateLimit(`spin:${ip}`, 15, 60 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many game attempts from this network. Please try again later.' });
      return;
    }
    const phone = normalizePhone(req.body?.phone);
    const name = String(req.body?.name || '').trim().slice(0, 60);
    const deviceId = String(req.body?.deviceId || '').slice(0, 100);
    if (!phone) {
      res.status(400).json({ error: 'Please enter a valid mobile phone number (10–15 digits).' });
      return;
    }
    const result = store.playDailySpin({ phone, name, deviceId, ipAddress: ip });
    if (!result.ok) {
      if (result.alreadyPlayed && result.spin) {
        res.status(409).json({
          error: 'You have already played today. Here is your discount!',
          alreadyPlayed: true,
          spin: {
            slotIndex: result.spin.slotIndex,
            discountPercent: result.spin.discountPercent,
            claimCode: result.spin.claimCode,
            dropSeed: result.spin.dropSeed,
            isRedeemed: result.spin.isRedeemed,
            redeemedOrderId: result.spin.redeemedOrderId,
            spinDate: result.spin.spinDate,
            createdAt: result.spin.createdAt,
          },
        });
        return;
      }
      res.status(409).json({
        error: result.error || 'Daily drop already used.',
        blockedByDevice: Boolean(result.blockedByDevice),
      });
      return;
    }

    const s = result.spin!;
    broadcastAdminEvent('spin_created', s);
    res.status(201).json({
      ok: true,
      spin: {
        slotIndex: s.slotIndex,
        discountPercent: s.discountPercent,
        claimCode: s.claimCode,
        dropSeed: s.dropSeed,
        isRedeemed: s.isRedeemed,
        redeemedOrderId: s.redeemedOrderId,
        spinDate: s.spinDate,
        createdAt: s.createdAt,
      },
    });
  });

  app.post('/api/orders', (req, res) => {
    const ip = clientIp(req);
    if (!checkRateLimit(`order:${ip}`, 30, 60 * 60 * 1000)) {
      res.status(429).json({ error: 'Order rate limit reached. Please try again shortly.' });
      return;
    }
    const phone = normalizePhone(req.body?.phone);
    if (!phone) {
      res.status(400).json({ error: 'Valid mobile phone number is required to place an order.' });
      return;
    }
    const tableNumber = Number(req.body?.tableNumber);
    const customerName = String(req.body?.customerName || '').trim().slice(0, 60);
    const claimCode = typeof req.body?.claimCode === 'string' ? req.body.claimCode : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    const result = store.placeOrder({
      tableNumber,
      phone,
      customerName,
      claimCode,
      notes,
      items,
    });
    if (!result.ok || !result.order) {
      res.status(400).json({ error: result.error || 'Failed to place order.' });
      return;
    }

    broadcastAdminEvent('order_created', result.order);
    res.status(201).json({ ok: true, order: result.order });
  });

  // ── Admin Auth APIs ────────────────────────────────────────
  app.post('/api/admin/login', (req, res) => {
    const ip = clientIp(req);
    if (!checkRateLimit(`adminlogin:${ip}`, 12, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many failed attempts. Please wait 15 minutes.' });
      return;
    }
    const password = String(req.body?.password || '');
    if (!password || !store.checkAdminPassword(password)) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }
    const token = createAdminSession();
    res.json({
      ok: true,
      token,
      authInfo: store.getAdminAuthState(),
    });
  });

  app.post('/api/admin/logout', requireAdmin, (req, res) => {
    const token = extractBearerToken(req);
    adminSessions.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/admin/me', requireAdmin, (_req, res) => {
    res.json({ ok: true, authInfo: store.getAdminAuthState() });
  });

  app.post('/api/admin/password', requireAdmin, (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!store.checkAdminPassword(currentPassword)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    store.changeAdminPassword(newPassword);
    res.json({ ok: true, authInfo: store.getAdminAuthState() });
  });

  // ── Protected Admin Real-Time Stream (SSE via Bearer) ──────
  app.get('/api/admin/events', requireAdmin, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // ── Protected Admin Orders ─────────────────────────────────
  app.get('/api/admin/orders', requireAdmin, (_req, res) => {
    res.json({ orders: store.getOrders() });
  });

  const ALLOWED_STATUSES = new Set<OrderStatus>(['New', 'Preparing', 'Served', 'Paid', 'Cancelled']);
  app.patch('/api/admin/orders/:id/status', requireAdmin, (req, res) => {
    const status = String(req.body?.status || '') as OrderStatus;
    if (!ALLOWED_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    const updated = store.updateOrderStatus(req.params.id, status);
    if (!updated) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    broadcastAdminEvent('order_updated', updated);
    res.json({ ok: true, order: updated });
  });

  // ── Protected Admin Menu CRUD ──────────────────────────────
  app.get('/api/admin/menu', requireAdmin, (_req, res) => {
    res.json(store.getMenu(true));
  });

  app.post('/api/admin/categories', requireAdmin, (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const category = store.addCategory(name, req.body?.sortOrder);
    res.status(201).json({ ok: true, category });
  });

  app.patch('/api/admin/categories/:id', requireAdmin, (req, res) => {
    const updated = store.updateCategory(req.params.id, {
      name: req.body?.name,
      sortOrder: req.body?.sortOrder,
    });
    if (!updated) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    res.json({ ok: true, category: updated });
  });

  app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
    const result = store.deleteCategory(req.params.id);
    if (!result.ok) {
      res.status(400).json({ error: result.reason });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/items', requireAdmin, (req, res) => {
    const { categoryId, name, description, price, size, imageUrl, isAvailable } = req.body || {};
    if (!categoryId || !String(name || '').trim() || !(Number(price) > 0)) {
      res.status(400).json({ error: 'Category, name, and positive price are required.' });
      return;
    }
    const item = store.addItem({
      categoryId: String(categoryId),
      name: String(name),
      description,
      price: Number(price),
      size,
      imageUrl,
      isAvailable,
    });
    if (!item) {
      res.status(400).json({ error: 'Selected category does not exist.' });
      return;
    }
    res.status(201).json({ ok: true, item });
  });

  app.patch('/api/admin/items/:id', requireAdmin, (req, res) => {
    const updated = store.updateItem(req.params.id, {
      categoryId: req.body?.categoryId,
      name: req.body?.name,
      description: req.body?.description,
      price: typeof req.body?.price === 'number' ? req.body.price : undefined,
      size: req.body?.size,
      imageUrl: req.body?.imageUrl,
      isAvailable: typeof req.body?.isAvailable === 'boolean' ? req.body.isAvailable : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    res.json({ ok: true, item: updated });
  });

  app.delete('/api/admin/items/:id', requireAdmin, (req, res) => {
    const deleted = store.deleteItem(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Menu item not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ── Protected Admin Spins & Settings ───────────────────────
  app.get('/api/admin/spins', requireAdmin, (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    res.json({ spins: store.getSpins(dateParam) });
  });

  app.post('/api/admin/spins/reset-test', requireAdmin, (req, res) => {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : undefined;
    const result = store.resetSpinsForTest(phone || undefined);
    broadcastAdminEvent('spins_reset', result);
    res.json({ ok: true, ...result });
  });

  app.get('/api/admin/settings', requireAdmin, (_req, res) => {
    res.json({
      settings: store.getSettings(),
      authInfo: store.getAdminAuthState(),
    });
  });

  app.patch('/api/admin/settings', requireAdmin, (req, res) => {
    const updated = store.updateSettings(req.body || {});
    broadcastAdminEvent('settings_updated', updated);
    res.json({ ok: true, settings: updated });
  });

  // ── Frontend / Static Serving ──────────────────────────────
  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    // Serve SPA fallback for /, /t/:table, /admin (without .html)
    app.get(/^\/(?!api\/|admin\.html|cashier\.html|staff\.html|sweets\.html|system-tester\.html|lan-connect\.html|table-qr-generator\.html|owner-dashboard\.html|theme-studio\.html|liquid-glass-pos\.html).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    // Explicitly serve legacy POS HTML pages unmodified by SPA fallback
    const legacyPages = ['/admin.html', '/cashier.html', '/staff.html', '/sweets.html', '/system-tester.html', '/lan-connect.html', '/table-qr-generator.html', '/owner-dashboard.html', '/theme-studio.html', '/liquid-glass-pos.html'];
    app.get(/^\/(?!api\/).*/, async (req, res, next) => {
      try {
        const cleanPath = req.path;
        if (legacyPages.includes(cleanPath)) {
          const filePath = path.resolve(process.cwd(), cleanPath.slice(1));
          if (fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath, 'utf8');
            const transformed = await vite.transformIndexHtml(req.originalUrl, raw);
            res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
            return;
          }
        }
        // Serve SPA index.html for /, /t/:tableNumber, /admin, etc.
        if (!path.extname(cleanPath) || cleanPath === '/index.html') {
          const indexPath = path.resolve(process.cwd(), 'index.html');
          const raw = fs.readFileSync(indexPath, 'utf8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, raw);
          res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
          return;
        }
        next();
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SM Food's server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
