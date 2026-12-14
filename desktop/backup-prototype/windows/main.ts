/** Application d'essai indépendante : ne charge aucun module de BOITIER. */
import { app, BrowserWindow, ipcMain, session } from 'electron';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDemo, verifyDemo } from '../demo.ts';
import { localFileKey } from './url-policy.ts';

// Avant app.ready : profil Chromium entièrement distinct, même si BOITIER est ouvert.
// Jamais de fallback vers le profil standard si la création échoue.
const profile = mkdtempSync(join(tmpdir(), 'BOITIER-ESSAI-SAUVEGARDE-'));
app.setName('BOITIER Essai Sauvegarde Fictive');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.disableHardwareAcceleration();

void app.whenReady().then(() => {
  const ses = session.defaultSession;
  // Bloque tout réseau et tout fichier local hors des trois ressources de l'essai.
  const windows = process.platform === 'win32';
  const allowed = new Set(['index.html', 'style.css', 'renderer.js'].map((f) => localFileKey(pathToFileURL(join(__dirname, f)).href, windows)));
  let blockedMainFrame = 0;
  ses.webRequest.onBeforeRequest((details, callback) => {
    const key = localFileKey(details.url, windows);
    const cancel = key === null || !allowed.has(key);
    if (cancel && details.resourceType === 'mainFrame') blockedMainFrame = details.url.toLowerCase().endsWith('/app.asar/dist/index.html') ? 9 : 7;
    callback({ cancel });
  });
  ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  const win = new BrowserWindow({
    width: 880, height: 830, minWidth: 650, minHeight: 600,
    title: 'BOITIER — Essai de sauvegarde fictive',
    backgroundColor: '#111827',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, devTools: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  const fromWindow = (senderId: number) => !win.isDestroyed() && win.webContents.id === senderId;
  ipcMain.handle('fictif:create', (event) => {
    if (!fromWindow(event.sender.id)) throw new Error('Accès refusé.');
    return createDemo();
  });
  ipcMain.handle('fictif:verify', (event, key: unknown, archive: unknown) => {
    if (!fromWindow(event.sender.id)) throw new Error('Accès refusé.');
    try { return { ok: true, ...verifyDemo(key, archive) }; }
    catch { return { ok: false }; }
  });
  const loaded = win.loadFile(join(__dirname, 'index.html'));
  // Autocontrôle Windows déclenché explicitement par la CI, jamais au démarrage normal.
  if (process.argv.includes('--fictif-smoke-test')) {
    void (async () => {
      try {
        try { await loaded; } catch { app.exit(blockedMainFrame || 8); return; }
        if (app.getPath('userData') !== profile || app.getPath('sessionData') !== profile) { app.exit(2); return; }
        const ok: unknown = await win.webContents.executeJavaScript(`(async () => {
          const sample = await window.fictif.create();
          const good = await window.fictif.verify(sample.key, sample.archive);
          const bad = await window.fictif.verify('cle-invalide', sample.archive);
          let networkBlocked = false;
          try { await fetch('https://example.invalid/'); } catch { networkBlocked = true; }
          return good.ok === true && good.count === 27 && bad.ok === false && networkBlocked;
        })()`).catch(() => { app.exit(6); return null; });
        if (ok === null) return;
        app.exit(ok === true ? 0 : 3);
      } catch { app.exit(4); }
    })();
  }
});
app.on('window-all-closed', () => app.quit());
