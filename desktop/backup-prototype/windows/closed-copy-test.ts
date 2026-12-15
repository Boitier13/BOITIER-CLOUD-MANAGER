/** Lecture CI Windows UNIQUEMENT des copies de profils et coffres inventés. */
import { app, BrowserWindow, safeStorage, session } from 'electron';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { archiveFictionalClosedCopy, fictionalCombinedSourceState } from '../vault-lab.ts';
import { FICTIONAL_STORAGE_KEY } from '../settings-lab.ts';
import { localFileKey } from './url-policy.ts';

try {
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !process.env.PUBLIC || !process.argv[2]) throw new Error('CI fictive requise.');
  const root = realpathSync(process.argv[2]), publicRoot = realpathSync(process.env.PUBLIC);
  if (dirname(root).toLowerCase() !== publicRoot.toLowerCase() || !/^BOITIER-DPAPI-FICTIF-[0-9a-f]{32}$/.test(basename(root)) || readFileSync(join(root, 'marqueur-fictif.txt'), 'utf8') !== 'BOITIER-DPAPI-CI-FICTIF-v1') throw new Error('Dossier fictif interdit.');
  const privateDir = join(root, 'copie-protegee-fictive'), privateInfo = lstatSync(privateDir);
  if (!privateInfo.isDirectory() || privateInfo.isSymbolicLink() || dirname(realpathSync(privateDir)).toLowerCase() !== root.toLowerCase()) throw new Error('Dossier fictif interdit.');
  const profile = join(privateDir, 'electron-copie-fictif'), info = lstatSync(profile);
  if (!info.isDirectory() || info.isSymbolicLink() || dirname(realpathSync(profile)).toLowerCase() !== realpathSync(privateDir).toLowerCase()) throw new Error('Profil fictif interdit.');
  const interruption = process.argv[3] === 'interruption-fictive';
  if (process.argv[3] && !interruption) throw new Error('Scenario fictif interdit.');
  const identity = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', timeout: 10000, windowsHide: true }).match(/S-1-(?:[0-9]+-)*[0-9]+/)?.[0];
  const previous = JSON.parse(readFileSync(join(root, 'cle-et-identite-fictives.json'), 'utf8')) as { identity?: unknown };
  if (!identity || previous.identity !== identity) throw new Error('Identité source incorrecte.');
  const page = join(root, 'page-stockage-fictif.html');
  if (readFileSync(page, 'utf8') !== '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Essai fictif</title>') throw new Error('Page fictive invalide.');
  app.setName('BOITIER copie fictive fermee');
  app.setPath('userData', profile); app.setPath('sessionData', profile); app.disableHardwareAcceleration();
  app.on('window-all-closed', () => {});
  void app.whenReady().then(async () => {
    let window: BrowserWindow | undefined;
    try {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Protection Windows indisponible.');
      const allowed = localFileKey(pathToFileURL(page).href, true);
      if (!allowed) throw new Error('URL fictive invalide.');
      session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: localFileKey(details.url, true) !== allowed }));
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, done) => done(false));
      window = new BrowserWindow({ show: false, webPreferences: { session: session.defaultSession, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      await window.loadFile(page);
      const raw = await window.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)})`) as string | null;
      if (raw !== fictionalCombinedSourceState()) throw new Error('Stockage fictif invalide.');
      if (interruption) {
        // Quitte sans nettoyage de la copie : aucune archive n'est encore créée.
        writeFileSync(join(root, 'verification-interruption-copie.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.exit(73);
        return;
      }
      const system = { protect: (plain: string) => safeStorage.encryptString(plain), unprotect: (cipher: Buffer) => { try { return safeStorage.decryptString(cipher); } catch { return null; } } };
      await archiveFictionalClosedCopy(root, system, identity, raw);
      window.destroy();
      writeFileSync(join(root, 'verification-copie-fermee.ok'), 'OK-FICTIF', { flag: 'wx' });
      app.quit();
    } catch {
      if (window && !window.isDestroyed()) window.destroy();
      app.exit(1);
    }
  });
} catch { app.exit(2); }
