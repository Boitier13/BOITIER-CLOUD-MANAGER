/** Lecture CI Windows UNIQUEMENT des copies de profils et coffres inventés. */
import { app, BrowserWindow, safeStorage, session } from 'electron';
import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { archiveFictionalClosedCopy, observeFictionalClosedVaults, prepareFictionalGoogleStartup, requireFictionalClosedStorage } from '../vault-lab.ts';
import { decideFictionalStartup, type FakeVaultObservation } from './fictional-startup-policy.ts';
import { FICTIONAL_STORAGE_KEY } from '../settings-lab.ts';
import { localFileKey } from './url-policy.ts';

try {
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !process.env.PUBLIC || !process.argv[2]) throw new Error('CI fictive requise.');
  const root = realpathSync(process.argv[2]), publicRoot = realpathSync(process.env.PUBLIC);
  if (dirname(root).toLowerCase() !== publicRoot.toLowerCase() || !/^BOITIER-DPAPI-FICTIF-[0-9a-f]{32}$/.test(basename(root)) || readFileSync(join(root, 'marqueur-fictif.txt'), 'utf8') !== 'BOITIER-DPAPI-CI-FICTIF-v1') throw new Error('Dossier fictif interdit.');
  const privateDir = join(root, 'copie-protegee-fictive'), privateInfo = lstatSync(privateDir);
  if (!privateInfo.isDirectory() || privateInfo.isSymbolicLink() || dirname(realpathSync(privateDir)).toLowerCase() !== root.toLowerCase()) throw new Error('Dossier fictif interdit.');
  const mode = process.argv[3] || 'normal';
  if (!['normal', 'interruption-fictive', 'copie-partielle', 'refus-partiel', 'copie-tronquee', 'refus-tronque', 'alterer-stockage', 'refus-stockage', 'refus-stockage-relecture', 'observation-coffres'].includes(mode)) throw new Error('Scenario fictif interdit.');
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
    let failureCode = 1;
    const observationWindows: BrowserWindow[] = [];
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
      if (mode === 'observation-coffres') {
        failureCode = 10;
        const complete = await observeFictionalClosedVaults(root, system, 'complete');
        const partial = await observeFictionalClosedVaults(root, system, 'partial');
        const truncated = await observeFictionalClosedVaults(root, system, 'truncated');
        if (complete.status !== 'invented' || complete.entries.length !== 27 || partial.status !== 'unknown' || truncated.status !== 'unknown') throw new Error('Observations fictives incorrectes.');
        const prepared = prepareFictionalGoogleStartup();
        if (decideFictionalStartup(raw, complete, false) !== 'block' || decideFictionalStartup(prepared, complete, false) !== 'start-existing' || decideFictionalStartup(prepared, partial, false) !== 'block' || decideFictionalStartup(prepared, truncated, false) !== 'block' || [complete, partial, truncated].some(facts => decideFictionalStartup(null, facts, true) !== 'block')) throw new Error('Décision fictive incorrecte.');
        const bundle = readFileSync(join(root, 'garde-store-fictive.js'), 'utf8');
        if (bundle.length < 1000 || bundle.length > 5 * 1024 * 1024) throw new Error('Bundle fictif invalide.');
        type Case = { label: string; value: string | null; facts: FakeVaultObservation; expected: 'montage' | 'refuse'; confirmed?: boolean };
        const cases: Case[] = [
          { label: 'historique', value: raw!, facts: complete, expected: 'refuse' },
          { label: 'incomplet', value: prepared, facts: partial, expected: 'refuse' },
          { label: 'tronque', value: prepared, facts: truncated, expected: 'refuse' },
          { label: 'prepare', value: prepared, facts: complete, expected: 'montage' },
          // Une confirmation ne transforme pas une copie manquante, illisible ou
          // contenant des comptes en preuve de premier démarrage.
          { label: 'absent-complet', value: null, facts: complete, expected: 'refuse', confirmed: true },
          { label: 'absent-incomplet', value: null, facts: partial, expected: 'refuse', confirmed: true },
          { label: 'absent-tronque', value: null, facts: truncated, expected: 'refuse', confirmed: true },
        ];
        failureCode = 11;
        for (const example of cases) {
          const ses = session.fromPartition(`persist:observation-coffres-fictifs-${example.label}`);
          ses.webRequest.onBeforeRequest((details, done) => done({ cancel: localFileKey(details.url, true) !== allowed }));
          ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
          const create = async () => {
            const w = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
            observationWindows.push(w);
            w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
            w.webContents.on('will-navigate', event => event.preventDefault());
            await w.loadFile(page);
            return w;
          };
          const target = await create();
          await target.webContents.executeJavaScript(`${example.value === null ? '' : `localStorage.setItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)}, ${JSON.stringify(example.value)});`} window.__etatAttenduFictif = ${JSON.stringify(raw)}; window.__modeTestFictif = 'schema-garde'; window.__coffresFictifs = ${JSON.stringify(example.facts)}; window.__nouvelleInstallationConfirmee = ${example.confirmed === true};`);
          await target.webContents.executeJavaScript(bundle);
          const result = await target.webContents.executeJavaScript(`new Promise(resolve => setTimeout(() => resolve({ status: window.__statutFictif, state: window.__etatObserveFictif || null, raw: localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)}) }), 1500))`) as { status: string; state: { accounts: Array<{ id: string }>; favorites: unknown[] } | null; raw: string | null };
          if (result.status !== example.expected) throw new Error('Précontrôle fictif incorrect.');
          if (example.expected === 'refuse') {
            if (result.state !== null || result.raw !== example.value) throw new Error('Refus fictif modifié.');
          } else {
            const expected = JSON.parse(prepared) as { accounts: Array<{ id: string }>; favorites: unknown[] };
            if (!result.state || result.state.accounts.length !== 27 || result.state.favorites.length !== 4 || JSON.stringify(result.state.accounts.map(a => a.id)) !== JSON.stringify(expected.accounts.map(a => a.id)) || JSON.stringify(result.state.favorites) !== JSON.stringify(expected.favorites)) throw new Error('Associations fictives modifiées.');
          }
          await ses.flushStorageData(); target.destroy();
          const reopened = await create();
          const persisted = await reopened.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)})`) as string | null;
          if (example.expected === 'refuse' && persisted !== example.value) throw new Error('Refus fictif non persistant.');
          if (example.expected === 'montage' && persisted !== result.raw) throw new Error('Relecture fictive incohérente.');
          reopened.destroy();
        }
        failureCode = 12;
        if (await readStorage() !== raw) throw new Error('Stockage copié fictif modifié.');
        window.destroy();
        writeFileSync(join(root, 'verification-observation-coffres.ok'), 'OK-FICTIF', { flag: 'wx' });
        app.quit();
        return;
      }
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
      for (const w of observationWindows) if (!w.isDestroyed()) w.destroy();
      if (window && !window.isDestroyed()) window.destroy();
      app.exit(failureCode);
    }
  });
} catch { app.exit(2); }
