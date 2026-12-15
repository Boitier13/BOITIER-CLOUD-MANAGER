/** CI Windows : uniquement des processus Electron et profils inventés. */
import { app, BrowserWindow, safeStorage, session, type Session } from 'electron';
import { existsSync, lstatSync, readFileSync, realpathSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fictionalCombinedSourceState, prepareFictionalGoogleStartup, runFictionalGuardedLab } from '../vault-lab.ts';
import { FICTIONAL_STORAGE_KEY } from '../settings-lab.ts';
import { localFileKey } from './url-policy.ts';

try {
  const [mode, input, phase] = process.argv.slice(2);
  const modes = ['holder', 'probe-busy', 'probe-free', 'other-profile', 'outsider', 'operation'];
  const phases = ['application', 'maintenance', 'final', 'operation-bloquee', 'operation-active', 'operation-fin'];
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !modes.includes(mode) || !input || !phases.includes(phase)) throw new Error('Essai CI invalide.');
  const info = lstatSync(input), root = realpathSync(input), temp = realpathSync(tmpdir());
  if (!info.isDirectory() || info.isSymbolicLink() || dirname(root).toLowerCase() !== temp.toLowerCase() || !/^BOITIER-INSTANCE-FICTIF-[A-Za-z0-9]{6}$/.test(basename(root)) || readFileSync(join(root, 'marqueur.txt'), 'utf8') !== 'BOITIER-INSTANCE-CI-FICTIF-v1') throw new Error('Laboratoire fictif invalide.');
  const flag = (name: string) => writeFileSync(join(root, name), 'OK-FICTIF', { flag: 'wx', mode: 0o600 });
  const profile = join(root, mode === 'other-profile' ? 'profil-autre-fictif' : 'profil-fictif');
  const profileInfo = lstatSync(profile);
  if (!profileInfo.isDirectory() || profileInfo.isSymbolicLink()) throw new Error('Profil fictif invalide.');
  app.setName('BOITIER laboratoire instance fictive');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  if (mode === 'outsider') {
    // Démontre qu'un programme hors protocole peut toucher son propre fichier fictif.
    flag(`hors-protocole-${phase}.ok`);
    app.exit(0);
  } else {
    if (mode === 'holder' || mode === 'operation') {
      app.on('second-instance', () => {
        try { flag(`signal-${phase}.ok`); } catch { /* un seul marqueur fictif */ }
      });
    }
    const acquired = app.requestSingleInstanceLock();
    if (mode === 'probe-busy') {
      if (acquired) { app.releaseSingleInstanceLock(); app.exit(2); }
      else { flag(`refus-${phase}.ok`); app.exit(0); }
    } else if (mode === 'probe-free' || mode === 'other-profile') {
      if (!acquired) app.exit(3);
      else { flag(`${mode}-${phase}.ok`); app.releaseSingleInstanceLock(); app.exit(0); }
    } else if (mode === 'operation' && !acquired) {
      // Refus avant création des fenêtres ou des coffres du laboratoire.
      flag(`operation-refusee-${phase}.ok`);
      app.exit(0);
    } else if (!acquired) app.exit(4);
    else if (mode === 'operation') {
      flag(`operation-debut-${phase}.ok`);
      app.on('window-all-closed', () => {});
      let step = 0;
      void app.whenReady().then(async () => {
        const windows: BrowserWindow[] = [];
        try {
          step = 1;
          if (!safeStorage.isEncryptionAvailable() || !app.hasSingleInstanceLock()) throw new Error('Protection indisponible.');
          const page = join(root, 'page-operation-fictive.html');
          const pageInfo = lstatSync(page);
          const markup = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Essai fictif</title>';
          if (!pageInfo.isFile() || pageInfo.isSymbolicLink() || readFileSync(page, 'utf8') !== markup) throw new Error('Page fictive invalide.');
          const allowed = localFileKey(pathToFileURL(page).href, true);
          if (!allowed) throw new Error('Page fictive invalide.');
          const makeWindow = async (name: string) => {
            const ses = session.fromPartition(`persist:operation-fictive-${name}`);
            ses.webRequest.onBeforeRequest((details, done) => done({ cancel: localFileKey(details.url, true) !== allowed }));
            ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
            const win = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
            windows.push(win);
            win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
            win.webContents.on('will-navigate', event => event.preventDefault());
            await win.loadFile(page);
            return { win, ses };
          };
          const storage = (win: BrowserWindow, ses: Session) => ({
            read: (): Promise<string | null> => win.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)})`) as Promise<string | null>,
            writeIfEmpty: async (raw: string): Promise<boolean> => {
              const result: unknown = await win.webContents.executeJavaScript(`(() => { const key = ${JSON.stringify(FICTIONAL_STORAGE_KEY)}, value = ${JSON.stringify(raw)}; if (localStorage.getItem(key) !== null) return false; localStorage.setItem(key, value); return localStorage.getItem(key) === value; })()`);
              await ses.flushStorageData();
              return result === true;
            },
          });
          step = 2;
          const source = await makeWindow('source');
          let target = await makeWindow('cible');
          const sourceStore = storage(source.win, source.ses);
          let targetStore = storage(target.win, target.ses);
          const raw = fictionalCombinedSourceState();
          if (!await sourceStore.writeIfEmpty(raw) || await targetStore.read() !== null) throw new Error('Stockage fictif non vierge.');
          const sys = {
            protect: (plain: string) => safeStorage.encryptString(plain),
            unprotect: (cipher: Buffer) => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
          };
          step = 3;
          const result = await runFictionalGuardedLab(sys, sourceStore, targetStore, async () => {
            if (!app.hasSingleInstanceLock()) throw new Error('Verrou fictif perdu.');
            await new Promise<void>((resolveWait, reject) => {
              const continueFile = join(root, `continuer-${phase}.ok`);
              const timer = setTimeout(() => { watcher.close(); reject(new Error('Essai fictif expiré.')); }, 45000);
              const watcher = watch(root, () => {
                if (!existsSync(continueFile) || readFileSync(continueFile, 'utf8') !== 'CONTINUER-FICTIF') return;
                watcher.close(); clearTimeout(timer); resolveWait();
              });
              flag(`operation-pret-${phase}.ok`);
            });
            if (!app.hasSingleInstanceLock()) throw new Error('Verrou fictif perdu.');
          });
          step = 4;
          if (!app.hasSingleInstanceLock() || result.counts.google !== 9 || result.counts.mega !== 11 || result.counts.shadow !== 4 || result.counts.terabox !== 3 || result.matchedFavorites !== 4 || await sourceStore.read() !== raw || await targetStore.read() !== result.targetState) throw new Error('Résultat fictif incomplet.');
          const expected = JSON.parse(prepareFictionalGoogleStartup()) as { settings: { downloadFolder: string } };
          expected.settings.downloadFolder = '';
          if (result.targetState !== JSON.stringify(expected)) throw new Error('Préparation fictive différente.');
          target.win.destroy();
          target = await makeWindow('cible');
          targetStore = storage(target.win, target.ses);
          if (await targetStore.read() !== result.targetState) throw new Error('Relecture fictive échouée.');
          windows.forEach(win => { if (!win.isDestroyed()) win.destroy(); });
          flag(`operation-terminee-${phase}.ok`);
          app.releaseSingleInstanceLock();
          app.exit(0);
        } catch {
          windows.forEach(win => { if (!win.isDestroyed()) win.destroy(); });
          app.exit(20 + step);
        }
      }).catch(() => app.exit(29));
    } else {
      // Uniquement ce processus fictif ; la fermeture est demandée par son parent CI.
      app.on('window-all-closed', () => {});
      void app.whenReady().then(() => {
        const stopFile = join(root, `stop-${phase}.ok`);
        const watcher = watch(root, () => {
          if (!existsSync(stopFile) || readFileSync(stopFile, 'utf8') !== 'FIN-FICTIVE') return;
          watcher.close();
          flag(`ferme-${phase}.ok`);
          app.releaseSingleInstanceLock();
          app.quit();
        });
        flag(`pret-${phase}.ok`);
        setTimeout(() => app.exit(5), 60000).unref();
      }).catch(() => app.exit(6));
    }
  }
} catch { app.exit(1); }
