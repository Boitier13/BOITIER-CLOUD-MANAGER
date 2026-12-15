/** CI Windows hébergée uniquement : vrai Store sur Chromium et données fictives. */
import { app, BrowserWindow, session, type Session } from 'electron';
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fictionalCombinedSourceState } from '../vault-lab.ts';
import { FICTIONAL_STORAGE_KEY } from '../settings-lab.ts';
import { localFileKey } from './url-policy.ts';

let initialPhase = 20;
try {
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !process.argv[2]) throw new Error('Runner fictif requis.');
  initialPhase = 21;
  const input = process.argv[2], rootInfo = lstatSync(input), root = realpathSync(input), temp = realpathSync(tmpdir());
  initialPhase = 27;
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('Dossier fictif interdit.');
  initialPhase = 28;
  if (dirname(root).toLowerCase() !== temp.toLowerCase()) throw new Error('Parent fictif interdit.');
  initialPhase = 29;
  if (!/^BOITIER-STORE-FICTIF-[A-Za-z0-9]{6}$/.test(basename(root))) throw new Error('Nom fictif interdit.');
  initialPhase = 30;
  if (readFileSync(join(root, 'marqueur.txt'), 'utf8') !== 'BOITIER-STORE-CI-FICTIF-v1') throw new Error('Marqueur fictif interdit.');
  initialPhase = 23;
  const profile = join(root, 'profil-fictif'), page = join(root, 'page-fictive.html');
  mkdirSync(profile);
  writeFileSync(page, '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Store fictif</title>', { flag: 'wx' });
  initialPhase = 24;
  const bundle = readFileSync(join(__dirname, 'guarded-store-renderer.js'), 'utf8');
  if (bundle.length < 1000 || bundle.length > 5 * 1024 * 1024) throw new Error('Bundle fictif invalide.');
  initialPhase = 25;
  app.setName('BOITIER essai Store fictif'); app.setPath('userData', profile); app.setPath('sessionData', profile); app.disableHardwareAcceleration();
  app.on('window-all-closed', () => {});
  initialPhase = 26;
  void app.whenReady().then(async () => {
    const windows: BrowserWindow[] = [];
    let phase = 10;
    try {
      const allowed = localFileKey(pathToFileURL(page).href, true);
      if (!allowed) throw new Error('Page fictive invalide.');
      const make = async (label: string) => {
        const ses: Session = session.fromPartition(`persist:store-fictif-${label}`);
        ses.webRequest.onBeforeRequest((details, done) => done({ cancel: localFileKey(details.url, true) !== allowed }));
        ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
        const w = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
        windows.push(w); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        w.webContents.on('will-navigate', event => event.preventDefault());
        await w.loadFile(page);
        return { w, ses };
      };
      const get = (w: BrowserWindow) => w.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)})`) as Promise<string | null>;
      const set = (w: BrowserWindow, raw: string) => w.webContents.executeJavaScript(`localStorage.setItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)}, ${JSON.stringify(raw)})`) as Promise<void>;
      const launch = async (w: BrowserWindow, mode: 'avec-garde' | 'sans-garde') => {
        await w.webContents.executeJavaScript(`window.__etatAttenduFictif = ${JSON.stringify(fictionalCombinedSourceState())}; window.__modeTestFictif = ${JSON.stringify(mode)};`);
        await w.webContents.executeJavaScript(bundle);
      };
      const inspect = (w: BrowserWindow, duration: number) => w.webContents.executeJavaScript(`new Promise(resolve => setTimeout(() => resolve({ status: window.__statutFictif, state: window.__etatObserveFictif || null, raw: localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)}) }), ${duration}))`) as Promise<{ status: string; state: { accounts: unknown[]; favorites: unknown[] } | null; raw: string | null }>;
      const invalid = '{stockage-fictif-invalide';
      // Référence : le vrai Store monté sur JSON illisible réécrit un état vide.
      phase = 11;
      const unsafe = await make('sans-garde');
      await set(unsafe.w, invalid); await launch(unsafe.w, 'sans-garde');
      const rewritten = await inspect(unsafe.w, 1800);
      if (rewritten.status !== 'montage' || !rewritten.state || rewritten.raw === invalid || !rewritten.raw) throw new Error('Réécriture fictive non reproduite.');
      const defaults = JSON.parse(rewritten.raw) as { accounts?: unknown[]; favorites?: unknown[] };
      if (!Array.isArray(defaults.accounts) || defaults.accounts.length !== 0 || !Array.isArray(defaults.favorites) || defaults.favorites.length !== 0) throw new Error('État vide fictif inattendu.');
      // Le contrôle ne reconnaît qu'une fixture, et refuse ces trois valeurs.
      phase = 12;
      for (const [label, value] of [['invalide', invalid], ['absent', null], ['autre-json', '{}']] as const) {
        const guarded = await make(label);
        if (value !== null) await set(guarded.w, value);
        if (await get(guarded.w) !== value) throw new Error('Initialisation fictive échouée.');
        await launch(guarded.w, 'avec-garde');
        const observed = await inspect(guarded.w, 1500);
        if (observed.status !== 'refuse' || observed.state !== null || observed.raw !== value) throw new Error('Refus fictif non préservé.');
        await guarded.ses.flushStorageData(); guarded.w.destroy();
        const reopened = await make(label);
        if (await get(reopened.w) !== value) throw new Error('Relecture fictive modifiée.');
      }
      // Contrôle positif : la fixture connue n'est pas systématiquement refusée.
      phase = 13;
      const good = await make('valide');
      await set(good.w, fictionalCombinedSourceState()); await launch(good.w, 'avec-garde');
      const accepted = await inspect(good.w, 1500);
      if (accepted.status !== 'montage' || !accepted.state || accepted.state.accounts.length !== 27 || accepted.state.favorites.length !== 4) throw new Error('Fixture fictive non chargée.');
      phase = 14;
      windows.forEach(w => { if (!w.isDestroyed()) w.destroy(); });
      writeFileSync(join(root, 'verification-store.ok'), 'OK-FICTIF', { flag: 'wx' });
      app.quit();
    } catch {
      windows.forEach(w => { if (!w.isDestroyed()) w.destroy(); });
      app.exit(phase);
    }
  });
} catch { app.exit(initialPhase); }
