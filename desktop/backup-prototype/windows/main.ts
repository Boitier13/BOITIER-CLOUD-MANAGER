/** Application d'essai indépendante : accès aux seuls coffres et données fictifs. */
import { app, BrowserWindow, dialog, ipcMain, safeStorage, session } from 'electron';
import { mkdtempSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDemo, fakeLegacySnapshot, verifyDemo } from '../demo.ts';
import { createFictionalCombinedDemo, reconstructFictionalCombinedDemo, verifyFictionalCombinedDemo } from '../vault-lab.ts';
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot } from '../memory.ts';
import { readFictionalFileArchive, verifyFictionalFile, writeFictionalFile } from '../files.ts';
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
    width: 1120, height: 850, minWidth: 650, minHeight: 600,
    title: 'BOITIER — Essai de sauvegarde fictive',
    backgroundColor: '#f5f7fb',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, devTools: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  const fromWindow = (senderId: number) => !win.isDestroyed() && win.webContents.id === senderId;
  ipcMain.handle('fictif:create', (event) => {
    if (!fromWindow(event.sender.id)) throw new Error('Accès refusé.');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Chiffrement local indisponible pour les coffres fictifs.');
    return createFictionalCombinedDemo({
      protect: plain => safeStorage.encryptString(plain),
      unprotect: cipher => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
    });
  });
  ipcMain.handle('fictif:verify', (event, key: unknown, archive: unknown) => {
    if (!fromWindow(event.sender.id)) throw new Error('Accès refusé.');
    try { return { ok: true, ...verifyDemo(key, archive) }; }
    catch { return { ok: false }; }
  });
  // Aucun chemin ne vient du renderer : l'utilisateur choisit par dialogue natif.
  // Interdire tout AppData, pas seulement le profil du prototype.
  const forbiddenRoots = [app.getPath('appData'), profile];
  ipcMain.handle('fictif:save-file', async (event, key: unknown, archive: unknown) => {
    if (!fromWindow(event.sender.id)) throw new Error('Accès refusé.');
    if (typeof key !== 'string' || typeof archive !== 'string') return { status: 'invalid' };
    try {
      verifyDemo(key, archive);
      const choice = await dialog.showOpenDialog(win, { title: 'Choisir un dossier pour le fichier fictif', properties: ['openDirectory', 'createDirectory'] });
      if (choice.canceled || choice.filePaths.length !== 1) return { status: 'cancelled' };
      const saved = await writeFictionalFile(choice.filePaths[0], key, archive, forbiddenRoots);
      return { status: 'saved', name: saved.name };
    } catch { return { status: 'error' }; }
  });
  ipcMain.handle('fictif:read-file', async (event, key: unknown) => {
    if (!fromWindow(event.sender.id)) throw new Error('Accès refusé.');
    if (typeof key !== 'string' || key.length !== 43) return { status: 'invalid' };
    const choice = await dialog.showOpenDialog(win, { title: 'Choisir un fichier de cet essai fictif', properties: ['openFile'], filters: [{ name: 'Sauvegarde fictive BOITIER', extensions: ['bcmtest'] }] });
    if (choice.canceled || choice.filePaths.length !== 1) return { status: 'cancelled' };
    try {
      const checked = await verifyFictionalFile(choice.filePaths[0], key, forbiddenRoots);
      return { status: 'verified', count: checked.count, favoritesCount: checked.favoritesCount };
    } catch { return { status: 'invalid' }; }
  });
  // Le chemin vient uniquement d'un dialogue natif ; aucune cible réelle.
  ipcMain.handle('fictif:reconstruct-file', async (event, key: unknown) => {
    if (!fromWindow(event.sender.id)) throw new Error('Accès refusé.');
    if (typeof key !== 'string' || key.length !== 43) return { status: 'invalid' };
    const choice = await dialog.showOpenDialog(win, { title: 'Choisir un fichier combiné fictif', properties: ['openFile'], filters: [{ name: 'Sauvegarde fictive BOITIER', extensions: ['bcmtest'] }] });
    if (choice.canceled || choice.filePaths.length !== 1) return { status: 'cancelled' };
    let opened;
    try {
      const archive = await readFictionalFileArchive(choice.filePaths[0], key, forbiddenRoots);
      opened = openTestSnapshot(Buffer.from(archive, 'base64'), key);
    } catch { return { status: 'invalid' }; }
    // Les anciens fichiers restent lisibles mais ne représentent pas quatre coffres.
    try { verifyFictionalCombinedDemo(opened); }
    catch { return { status: 'unsupported' }; }
    if (!safeStorage.isEncryptionAvailable()) return { status: 'unavailable' };
    try {
      const result = await reconstructFictionalCombinedDemo(opened, {
        protect: plain => safeStorage.encryptString(plain),
        unprotect: cipher => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
      });
      return { status: 'reconstructed', ...result };
    } catch { return { status: 'error' }; }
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
          const get = id => document.getElementById(id);
          const keyInitiallyHidden = get('key').type === 'password';
          get('toggle-key').click();
          const keyRevealed = get('key').type === 'text' && get('toggle-key').getAttribute('aria-pressed') === 'true';
          get('toggle-key').click();
          const keyHiddenAgain = get('key').type === 'password' && get('toggle-key').getAttribute('aria-pressed') === 'false';
          get('app-open').click();
          const blocked = get('create').disabled;
          get('app-closed').click();
          get('create').click();
          for (let i = 0; i < 600 && !get('key').value; i++) await new Promise(resolve => setTimeout(resolve, 50));
          const uiCreated = !!get('key').value && get('key').type === 'password' && get('result').textContent.includes('créé en mémoire');
          get('verify').click();
          for (let i = 0; i < 100 && !get('result').textContent.includes('27 comptes fictifs vérifiés'); i++) await new Promise(resolve => setTimeout(resolve, 50));
          const uiVerified = get('result').textContent.includes('27 comptes fictifs vérifiés');
          return good.ok === true && good.count === 27 && good.favoritesCount === 4 && bad.ok === false && networkBlocked && keyInitiallyHidden && keyRevealed && keyHiddenAgain && blocked && uiCreated && uiVerified;
        })()`).catch(() => { app.exit(6); return null; });
        if (ok === null) return;
        if (ok !== true) { app.exit(3); return; }
        const smokeDir = await mkdtemp(join(tmpdir(), 'BOITIER-ESSAI-FICHIER-CI-'));
        try {
          const sample = await createFictionalCombinedDemo({
            protect: plain => safeStorage.encryptString(plain),
            unprotect: cipher => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
          });
          const saved = await writeFictionalFile(smokeDir, sample.key, sample.archive, forbiddenRoots);
          const checked = await verifyFictionalFile(join(smokeDir, saved.name), sample.key, forbiddenRoots);
          if (checked.count !== 27 || checked.favoritesCount !== 4) { app.exit(10); return; }
          const fileArchive = await readFictionalFileArchive(join(smokeDir, saved.name), sample.key, forbiddenRoots);
          const opened = openTestSnapshot(Buffer.from(fileArchive, 'base64'), sample.key);
          const restored = await reconstructFictionalCombinedDemo(opened, {
            protect: plain => safeStorage.encryptString(plain),
            unprotect: cipher => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
          });
          if (restored.count !== 27 || restored.favoritesCount !== 4 || restored.vaultCount !== 4) { app.exit(14); return; }
          const previousSample = createDemo();
          const previous = await writeFictionalFile(smokeDir, previousSample.key, previousSample.archive, forbiddenRoots);
          const previousResult = await verifyFictionalFile(join(smokeDir, previous.name), previousSample.key, forbiddenRoots);
          if (previousResult.count !== 27 || previousResult.favoritesCount !== 4) { app.exit(13); return; }
          // Compatibilité avec un fichier fictif issu du prototype précédent.
          const legacyKey = createRecoveryKey();
          const legacyArchive = sealTestSnapshot(fakeLegacySnapshot(), legacyKey).toString('base64');
          const legacy = await writeFictionalFile(smokeDir, legacyKey, legacyArchive, forbiddenRoots);
          const oldResult = await verifyFictionalFile(join(smokeDir, legacy.name), legacyKey, forbiddenRoots);
          if (oldResult.count !== 27 || oldResult.favoritesCount !== 0) { app.exit(12); return; }
          let rejects = false;
          try { await verifyFictionalFile(join(smokeDir, saved.name), 'cle-fausse', forbiddenRoots); } catch { rejects = true; }
          if (!rejects) { app.exit(11); return; }
        } finally { await rm(smokeDir, { recursive: true, force: true }); }
        app.exit(0);
      } catch { app.exit(4); }
    })();
  }
});
app.on('window-all-closed', () => app.quit());
