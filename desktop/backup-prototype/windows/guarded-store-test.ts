/** CI Windows hébergée uniquement : vrai Store sur Chromium et données fictives. */
import { app, BrowserWindow, session, type Session } from 'electron';
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fictionalCombinedSourceState, prepareFictionalGoogleStartup } from '../vault-lab.ts';
import type { FakeVaultObservation } from './fictional-startup-policy.ts';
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
      type Account = { id: string; provider: 'gdrive' | 'mega' | 'shadow' | 'terabox'; email: string; name: string; googleId?: string; megaId?: string; shadowId?: string; teraboxId?: string };
      type Sample = { accounts: Account[]; favorites: Array<{ accountId: string }>; downloads: Array<{ accountId: string }>; explorer: { accountId: string }; settings: { theme: string; textScale: number } };
      const prepared = JSON.parse(prepareFictionalGoogleStartup()) as Sample;
      const idFields = { gdrive: 'googleId', mega: 'megaId', shadow: 'shadowId', terabox: 'teraboxId' } as const;
      const invented: FakeVaultObservation = { status: 'invented', entries: prepared.accounts.map(a => ({ provider: a.provider, id: a[idFields[a.provider]] ?? a.id, email: a.email })) };
      const launch = async (w: BrowserWindow, mode: 'avec-garde' | 'sans-garde' | 'schema-garde', facts: FakeVaultObservation = { status: 'unknown' }, confirmed = false) => {
        await w.webContents.executeJavaScript(`window.__etatAttenduFictif = ${JSON.stringify(fictionalCombinedSourceState())}; window.__modeTestFictif = ${JSON.stringify(mode)}; window.__coffresFictifs = ${JSON.stringify(facts)}; window.__nouvelleInstallationConfirmee = ${JSON.stringify(confirmed)};`);
        await w.webContents.executeJavaScript(bundle);
      };
      const inspect = (w: BrowserWindow, duration: number) => w.webContents.executeJavaScript(`new Promise(resolve => setTimeout(() => resolve({ status: window.__statutFictif, state: window.__etatObserveFictif || null, raw: localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)}) }), ${duration}))`) as Promise<{ status: string; state: Sample | null; raw: string | null }>;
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
      // Les faits sur les coffres ci-dessous sont injectés par le test, pas
      // découverts sur le système. Une absence vérifiée est seulement simulée.
      phase = 15;
      const brokenFavorite = structuredClone(prepared);
      brokenFavorite.favorites[0].accountId = 'absent-fictif';
      const stolen = structuredClone(prepared);
      const oldId = stolen.accounts[0].id, stolenId = 'mega-real-identifiant-vole-fictif';
      stolen.accounts[0].id = stolenId;
      for (const item of [...stolen.favorites, ...stolen.downloads]) if (item.accountId === oldId) item.accountId = stolenId;
      if (stolen.explorer.accountId === oldId) stolen.explorer.accountId = stolenId;
      const cases: Array<{ label: string; raw: string | null; facts: FakeVaultObservation; status: 'refuse' | 'confirmation' }> = [
        { label: 'nouveau-non-confirme', raw: null, facts: { status: 'empty' }, status: 'confirmation' },
        { label: 'coffres-inconnus', raw: null, facts: { status: 'unknown' }, status: 'refuse' },
        { label: 'reglages-absents', raw: null, facts: invented, status: 'refuse' },
        { label: 'json-invalide', raw: invalid, facts: invented, status: 'refuse' },
        { label: 'json-autre', raw: '{}', facts: invented, status: 'refuse' },
        { label: 'favori-incoherent', raw: JSON.stringify(brokenFavorite), facts: invented, status: 'refuse' },
        { label: 'identifiant-vole', raw: JSON.stringify(stolen), facts: invented, status: 'refuse' },
      ];
      const pending = [];
      for (const example of cases) {
        const target = await make(`schema-${example.label}`);
        if (example.raw !== null) await set(target.w, example.raw);
        await launch(target.w, 'schema-garde', example.facts);
        pending.push({ ...target, example, result: inspect(target.w, 1500) });
      }
      for (const target of pending) {
        const result = await target.result;
        if (result.status !== target.example.status || result.state !== null || result.raw !== target.example.raw) throw new Error('Précontrôle fictif incorrect.');
        await target.ses.flushStorageData(); target.w.destroy();
        const reopened = await make(`schema-${target.example.label}`);
        if (await get(reopened.w) !== target.example.raw) throw new Error('Refus fictif non persistant.');
      }
      phase = 16;
      const variant = structuredClone(prepared);
      variant.settings.theme = 'dark'; variant.settings.textScale = 1;
      variant.accounts[0].name = 'Nom fictif modifié';
      const validVariant = await make('schema-variante');
      await set(validVariant.w, JSON.stringify(variant)); await launch(validVariant.w, 'schema-garde', invented);
      const variantResult = await inspect(validVariant.w, 1500);
      if (variantResult.status !== 'montage' || !variantResult.state || variantResult.state.accounts.length !== 27 || variantResult.state.favorites.length !== 4 || variantResult.state.accounts[0].name !== 'Nom fictif modifié' || variantResult.state.settings.theme !== 'dark') throw new Error('Variante fictive rejetée.');
      phase = 17;
      // Même partition : avant confirmation rien n'est créé ; après accord
      // fictif le vrai Store écrit son état vide. La garde ne reconnaît que
      // cette sérialisation exacte, uniquement avec l'absence injectée.
      const pendingNew = await make('schema-cycle-nouveau');
      await launch(pendingNew.w, 'schema-garde', { status: 'empty' });
      const awaiting = await inspect(pendingNew.w, 1500);
      if (awaiting.status !== 'confirmation' || awaiting.state !== null || awaiting.raw !== null) throw new Error('Confirmation fictive incorrecte.');
      await pendingNew.ses.flushStorageData(); pendingNew.w.destroy();
      const newProfile = await make('schema-cycle-nouveau');
      if (await get(newProfile.w) !== null) throw new Error('État fictif créé avant confirmation.');
      await launch(newProfile.w, 'schema-garde', { status: 'empty' }, true);
      const fresh = await inspect(newProfile.w, 1800);
      if (fresh.status !== 'montage' || !fresh.state || fresh.state.accounts.length !== 0 || fresh.state.favorites.length !== 0 || !fresh.raw) throw new Error('Premier lancement fictif échoué.');
      await newProfile.ses.flushStorageData(); newProfile.w.destroy();
      const nextProfile = await make('schema-cycle-nouveau');
      if (await get(nextProfile.w) !== fresh.raw) throw new Error('État initial fictif non persisté.');
      await launch(nextProfile.w, 'schema-garde', { status: 'empty' });
      const next = await inspect(nextProfile.w, 1500);
      if (next.status !== 'montage' || !next.state || next.state.accounts.length !== 0 || next.state.favorites.length !== 0 || next.raw !== fresh.raw) throw new Error('Relancement fictif incorrect.');
      await nextProfile.ses.flushStorageData(); nextProfile.w.destroy();
      const verifyNext = await make('schema-cycle-nouveau');
      if (await get(verifyNext.w) !== fresh.raw) throw new Error('État initial fictif modifié au relancement.');

      // Sans compte, le chargeur réel ignore aussi les réglages persistés. Une
      // variante légitime ne doit donc pas être acceptée sous cette garde.
      phase = 18;
      const modifiedInitial = JSON.parse(fresh.raw) as { settings: { theme: string; textScale: number }; favorites: unknown[] };
      modifiedInitial.settings.theme = 'light'; modifiedInitial.settings.textScale = 1.2;
      const modifiedRaw = JSON.stringify(modifiedInitial);
      const withoutGuard = await make('schema-vide-reglages-sans-garde');
      await set(withoutGuard.w, modifiedRaw); await launch(withoutGuard.w, 'sans-garde');
      const reset = await inspect(withoutGuard.w, 1500);
      if (reset.status !== 'montage' || !reset.state || reset.state.settings.theme !== 'dark' || reset.state.settings.textScale !== 1.1 || reset.raw !== fresh.raw) throw new Error('Réinitialisation fictive des réglages non reproduite.');
      const orphan = JSON.parse(fresh.raw) as { favorites: unknown[] };
      orphan.favorites.push({ accountId: 'absent-fictif', path: ['fictif'] });
      const refusedEmpty = [
        { label: 'modifie', raw: modifiedRaw, facts: { status: 'empty' } as FakeVaultObservation },
        { label: 'orphelin', raw: JSON.stringify(orphan), facts: { status: 'empty' } as FakeVaultObservation },
        { label: 'inconnu', raw: fresh.raw, facts: { status: 'unknown' } as FakeVaultObservation },
        { label: 'comptes', raw: fresh.raw, facts: invented },
      ];
      for (const example of refusedEmpty) {
        const target = await make(`schema-vide-${example.label}`);
        await set(target.w, example.raw); await launch(target.w, 'schema-garde', example.facts, true);
        const result = await inspect(target.w, 1500);
        if (result.status !== 'refuse' || result.state !== null || result.raw !== example.raw) throw new Error('État vide fictif incohérent accepté.');
        await target.ses.flushStorageData(); target.w.destroy();
        const reopened = await make(`schema-vide-${example.label}`);
        if (await get(reopened.w) !== example.raw) throw new Error('État vide fictif refusé modifié.');
      }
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
