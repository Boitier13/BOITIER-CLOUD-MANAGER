/** Lecture CI Windows UNIQUEMENT des copies de profils et coffres inventés. */
import { app, BrowserWindow, safeStorage, session } from 'electron';
import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { archiveFictionalClosedCopy, requireFictionalClosedStorage } from '../vault-lab.ts';
import { FICTIONAL_STORAGE_KEY } from '../settings-lab.ts';
import { localFileKey } from './url-policy.ts';

try {
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !process.env.PUBLIC || !process.argv[2]) throw new Error('CI fictive requise.');
  const root = realpathSync(process.argv[2]), publicRoot = realpathSync(process.env.PUBLIC);
  if (dirname(root).toLowerCase() !== publicRoot.toLowerCase() || !/^BOITIER-DPAPI-FICTIF-[0-9a-f]{32}$/.test(basename(root)) || readFileSync(join(root, 'marqueur-fictif.txt'), 'utf8') !== 'BOITIER-DPAPI-CI-FICTIF-v1') throw new Error('Dossier fictif interdit.');
  const privateDir = join(root, 'copie-protegee-fictive'), privateInfo = lstatSync(privateDir);
  if (!privateInfo.isDirectory() || privateInfo.isSymbolicLink() || dirname(realpathSync(privateDir)).toLowerCase() !== root.toLowerCase()) throw new Error('Dossier fictif interdit.');
  const mode = process.argv[3] || 'normal';
  if (!['normal', 'interruption-fictive', 'copie-partielle', 'refus-partiel', 'copie-tronquee', 'refus-tronque', 'alterer-stockage', 'refus-stockage', 'refus-stockage-relecture'].includes(mode)) throw new Error('Scenario fictif interdit.');
  const alteredStorage = mode === 'alterer-stockage' || mode === 'refus-stockage' || mode === 'refus-stockage-relecture';
  const profile = join(privateDir, alteredStorage ? 'electron-stockage-altere-fictif' : 'electron-copie-fictif'), info = lstatSync(profile);
  if (!info.isDirectory() || info.isSymbolicLink() || dirname(realpathSync(profile)).toLowerCase() !== realpathSync(privateDir).toLowerCase()) throw new Error('Profil fictif interdit.');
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
      const readStorage = () => window!.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)})`) as Promise<string | null>;
      const raw = await readStorage();
      const damaged = '{stockage-fictif-invalide';
      if (mode === 'refus-stockage' || mode === 'refus-stockage-relecture') {
        let refused = false;
        try { requireFictionalClosedStorage(raw); }
        catch (error) { refused = error instanceof Error && error.message === 'Stockage source fictif invalide.'; }
        if (!refused || raw !== damaged || await readStorage() !== damaged) throw new Error('Stockage altéré non préservé.');
        window.destroy();
        writeFileSync(join(root, `verification-${mode}.ok`), 'OK-FICTIF', { flag: 'wx' });
        app.quit();
        return;
      }
      requireFictionalClosedStorage(raw);
      if (mode === 'alterer-stockage') {
        await window.webContents.executeJavaScript(`localStorage.setItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)}, ${JSON.stringify(damaged)})`);
        await session.defaultSession.flushStorageData();
        if (await readStorage() !== damaged) throw new Error('Altération fictive absente.');
        window.destroy();
        writeFileSync(join(root, 'verification-alteration-stockage.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.quit();
        return;
      }
      if (mode === 'copie-partielle') {
        // Copier un seul coffre fictif puis sortir avant toute archive.
        const source = join(root, 'coffres-source-fictifs'), sourceInfo = lstatSync(source);
        if (!sourceInfo.isDirectory() || sourceInfo.isSymbolicLink() || dirname(realpathSync(source)).toLowerCase() !== root.toLowerCase()) throw new Error('Source fictive interdite.');
        const file = join(source, 'google-accounts.enc'), fileInfo = lstatSync(file);
        if (!fileInfo.isFile() || fileInfo.isSymbolicLink() || fileInfo.size <= 0 || fileInfo.size > 2 * 1024 * 1024) throw new Error('Coffre fictif interdit.');
        const partial = join(privateDir, 'coffres-partiels-fictifs');
        mkdirSync(partial);
        copyFileSync(file, join(partial, 'google-accounts.enc'), constants.COPYFILE_EXCL);
        writeFileSync(join(root, 'verification-copie-partielle.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.exit(74);
        return;
      }
      if (mode === 'copie-tronquee') {
        // Trois coffres intacts, puis une moitié du quatrième : troncature simulée.
        const source = join(root, 'coffres-source-fictifs'), sourceInfo = lstatSync(source);
        if (!sourceInfo.isDirectory() || sourceInfo.isSymbolicLink() || dirname(realpathSync(source)).toLowerCase() !== root.toLowerCase()) throw new Error('Source fictive interdite.');
        const truncated = join(privateDir, 'coffres-tronques-fictifs');
        mkdirSync(truncated);
        for (const name of ['mega-sessions.enc', 'shadow-accounts.enc', 'terabox-accounts.enc', 'google-accounts.enc']) {
          const file = join(source, name), fileInfo = lstatSync(file);
          if (!fileInfo.isFile() || fileInfo.isSymbolicLink() || fileInfo.size < 64 || fileInfo.size > 2 * 1024 * 1024) throw new Error('Coffre fictif interdit.');
          if (name === 'google-accounts.enc') {
            const bytes = readFileSync(file);
            writeFileSync(join(truncated, name), bytes.subarray(0, Math.floor(bytes.length / 2)), { flag: 'wx' });
          } else copyFileSync(file, join(truncated, name), constants.COPYFILE_EXCL);
        }
        writeFileSync(join(root, 'verification-copie-tronquee.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.exit(75);
        return;
      }
      if (mode === 'interruption-fictive') {
        // Quitte sans nettoyage de la copie : aucune archive n'est encore créée.
        writeFileSync(join(root, 'verification-interruption-copie.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.exit(73);
        return;
      }
      const system = { protect: (plain: string) => safeStorage.encryptString(plain), unprotect: (cipher: Buffer) => { try { return safeStorage.decryptString(cipher); } catch { return null; } } };
      if (mode === 'refus-tronque') {
        let refused = false;
        try { await archiveFictionalClosedCopy(root, system, identity, raw, 'truncated'); }
        catch (error) { refused = error instanceof Error && error.message === 'Coffre fictif indéchiffrable.'; }
        if (!refused) throw new Error('Coffre tronqué non refusé.');
        window.destroy();
        writeFileSync(join(root, 'verification-refus-tronque.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.quit();
        return;
      }
      if (mode === 'refus-partiel') {
        let refused = false;
        try { await archiveFictionalClosedCopy(root, system, identity, raw, 'partial'); }
        catch (error) { refused = (error as NodeJS.ErrnoException).code === 'ENOENT'; }
        if (!refused) throw new Error('Copie partielle non refusée.');
        window.destroy();
        writeFileSync(join(root, 'verification-refus-partiel.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.quit();
        return;
      }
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
