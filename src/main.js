const path = require('path');
const { app, BrowserWindow, desktopCapturer, ipcMain, Menu, shell, session } = require('electron');

let controlWindow;
let viewerWindow;

function normalizeUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    return { ok: false, reason: 'Enter a URL.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Invalid URL format.' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, reason: 'Only http/https URLs are allowed.' };
  }

  const allowlist = process.env.ALLOWED_HOSTS
    ? process.env.ALLOWED_HOSTS.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
    : [];

  if (allowlist.length > 0 && !allowlist.includes(parsed.hostname.toLowerCase())) {
    return { ok: false, reason: 'URL host is not in the allowlist.' };
  }

  return { ok: true, url: parsed.toString() };
}

function isSafeHttpUrl(target) {
  try {
    const url = new URL(target);
    return ['http:', 'https:'].includes(url.protocol);
  } catch {
    return false;
  }
}

function configureContentGuards(win) {
  win.setContentProtection(true);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeHttpUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isSafeHttpUrl(navigationUrl)) {
      event.preventDefault();
    }
  });
}

function createControlWindow() {
  controlWindow = new BrowserWindow({
    width: 760,
    height: 480,
    title: 'Protected URL Viewer',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false
    }
  });

  controlWindow.setContentProtection(true);

  controlWindow.loadFile(path.join(__dirname, 'renderer.html'));

  controlWindow.on('closed', () => {
    controlWindow = null;
  });
}

function createOrUpdateViewerWindow(url) {
  if (!viewerWindow || viewerWindow.isDestroyed()) {
    viewerWindow = new BrowserWindow({
      width: 1280,
      height: 820,
      title: 'Protected Viewer',
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: false
      }
    });

    configureContentGuards(viewerWindow);

    viewerWindow.on('closed', () => {
      viewerWindow = null;
    });
  }

  viewerWindow.loadURL(url);
  viewerWindow.show();
  viewerWindow.focus();
}

function isSecureOrigin(origin) {
  return typeof origin === 'string' && (origin.startsWith('https://') || origin.startsWith('file://'));
}

function configurePermissions() {
  const mediaPermissions = new Set(['media', 'audioCapture', 'videoCapture', 'display-capture']);

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return mediaPermissions.has(permission) && isSecureOrigin(requestingOrigin);
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const origin = details.requestingOrigin || details.securityOrigin || '';
    const isAllowed = mediaPermissions.has(permission) && isSecureOrigin(origin);
    callback(isAllowed);
  });

  // Allow getDisplayMedia() for meeting apps. On macOS this still requires user-granted
  // Screen Recording permission for Electron in System Settings.
  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({
          types: ['screen', 'window']
        });

        if (!sources.length) {
          callback({});
          return;
        }

        callback({
          video: sources[0],
          audio: 'loopback'
        });
      } catch {
        callback({});
      }
    },
    {
      useSystemPicker: true
    }
  );
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  configurePermissions();
  createControlWindow();

  ipcMain.handle('open-url', (_event, rawUrl) => {
    const normalized = normalizeUrl(rawUrl);

    if (!normalized.ok) {
      return normalized;
    }

    createOrUpdateViewerWindow(normalized.url);

    if (controlWindow && !controlWindow.isDestroyed()) {
      controlWindow.hide();
    }

    return {
      ok: true,
      url: normalized.url,
      message:
        'Viewer opened. Launcher was hidden and both windows are set to best-effort content protection.'
    };
  });

  app.on('activate', () => {
    if (!controlWindow || controlWindow.isDestroyed()) {
      createControlWindow();
      return;
    }

    if (!controlWindow.isVisible()) {
      controlWindow.show();
      controlWindow.focus();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
