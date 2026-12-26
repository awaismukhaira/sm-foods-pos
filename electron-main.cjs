const { app, BrowserWindow, Menu } = require('electron');
const http = require('http');
const path = require('path');
const { createEmbeddedLanServer } = require('./lan-server.cjs');

// Avoid noisy Windows GPU disk-cache lock errors when restarting quickly
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
}

const DEV_ORIGIN = 'http://localhost:3000';
const LOCAL_PAGES = new Set([
  'index.html',
  'admin.html',
  'cashier.html',
  'staff.html',
  'sweets.html',
  'system-tester.html',
  'lan-connect.html',
  'table-qr-generator.html',
  'owner-dashboard.html',
  'theme-studio.html',
  'liquid-glass-pos.html',
]);

let mainWindow = null;
let embeddedLan = null;

// Prevent two Electron instances from locking the same Windows cache folder
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

function isDevServerRunning(timeoutMs = 450) {
  return new Promise((resolve) => {
    const req = http.get(
      { hostname: '127.0.0.1', port: 3000, path: '/cashier.html', timeout: timeoutMs },
      (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function loadDashboard(pageFile) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const safePage = LOCAL_PAGES.has(pageFile) ? pageFile : 'cashier.html';
  const serverUp = await isDevServerRunning();
  if (serverUp) {
    try {
      await mainWindow.loadURL(`${DEV_ORIGIN}/${safePage}`);
      return;
    } catch {
      // Fall through to local file
    }
  }
  await mainWindow.loadFile(path.join(__dirname, safePage));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: "SM Food's POS",
    icon: path.join(__dirname, 'public/pwa-512x512.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  // Route root-relative dashboard links (e.g. /cashier.html) cleanly under file:// mode
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === 'file:') {
        const base = path.basename(decodeURIComponent(parsed.pathname));
        if (LOCAL_PAGES.has(base)) {
          event.preventDefault();
          loadDashboard(base);
        }
      }
    } catch {
      // Ignore malformed URLs
    }
  });

  loadDashboard('cashier.html');

  const menuTemplate = [
    {
      label: 'Dashboards',
      submenu: [
        {
          label: 'Workstation Hub / Launcher',
          accelerator: 'CmdOrCtrl+0',
          click: () => loadDashboard('index.html'),
        },
        {
          label: 'Admin / Boss Dashboard',
          accelerator: 'CmdOrCtrl+1',
          click: () => loadDashboard('admin.html'),
        },
        {
          label: 'Cashier POS Dashboard',
          accelerator: 'CmdOrCtrl+2',
          click: () => loadDashboard('cashier.html'),
        },
        {
          label: 'Staff / Kitchen Display',
          accelerator: 'CmdOrCtrl+3',
          click: () => loadDashboard('staff.html'),
        },
        {
          label: 'Sweets / Cream Chaat Dashboard',
          accelerator: 'CmdOrCtrl+4',
          click: () => loadDashboard('sweets.html'),
        },
        {
          label: 'System Tester & Diagnostics',
          accelerator: 'CmdOrCtrl+5',
          click: () => loadDashboard('system-tester.html'),
        },
        {
          label: 'Wi-Fi LAN Hub & QR Codes',
          accelerator: 'CmdOrCtrl+6',
          click: () => loadDashboard('lan-connect.html'),
        },
        { type: 'separator' },
        { label: 'Quit', role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function ensureEmbeddedLanServer() {
  const alreadyUp = await isDevServerRunning(400);
  if (alreadyUp) return; // reuse `npm run dev` if running
  embeddedLan = createEmbeddedLanServer({
    port: 3000,
    appRoot: __dirname,
    dataDir: path.join(app.getPath('userData'), 'pos-data'),
  });
  await embeddedLan.start();
}

if (gotLock) {
  app.whenReady().then(async () => {
    await ensureEmbeddedLanServer();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    if (embeddedLan) {
      embeddedLan.stop();
      embeddedLan = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
