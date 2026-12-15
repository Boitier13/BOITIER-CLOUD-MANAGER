/** Test GitHub Windows uniquement : identités OS distinctes et données fictives. */
import { app, BrowserWindow, safeStorage, session, type Session } from 'electron';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, watch, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fictionalCombinedSourceState, fictionalGoogleStartupAccounts, prepareFictionalGoogleStartup, runFictionalCrossProfileLab, resumeFictionalCrossProfileLab, verifyFictionalCrossProfileTarget } from '../vault-lab.ts';
import { FICTIONAL_STORAGE_KEY } from '../settings-lab.ts';
import { localFileKey } from './url-policy.ts';

try {
  const stage = process.argv[2];
  const directory = process.argv[3];
  const probePhase = process.argv[4];
  const isProbe = stage === 'probe-busy' || stage === 'probe-free';
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || (stage !== 'source' && stage !== 'target' && stage !== 'verify-source' && stage !== 'verify-target' && stage !== 'resume-target' && !isProbe) || !directory || !process.env.PUBLIC || (isProbe && probePhase !== 'source' && probePhase !== 'target' && probePhase !== 'resume-target')) throw new Error('Scénario CI invalide.');
  const root = realpathSync(directory);
  const publicRoot = realpathSync(process.env.PUBLIC);
  if (dirname(root).toLowerCase() !== publicRoot.toLowerCase() || !/^BOITIER-DPAPI-FICTIF-[0-9a-f]{32}$/.test(basename(root)) || readFileSync(join(root, 'marqueur-fictif.txt'), 'utf8') !== 'BOITIER-DPAPI-CI-FICTIF-v1') throw new Error('Dossier CI non autorisé.');
  const output = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  const identity = output.match(/S-1-(?:[0-9]+-)*[0-9]+/)?.[0];
  if (!identity) throw new Error('Identité Windows introuvable.');
  const targetProfile = stage === 'target' || stage === 'verify-target' || stage === 'resume-target' || (isProbe && probePhase !== 'source');
  const profile = join(root, targetProfile ? 'electron-cible-fictif' : 'electron-source-fictif');
  if (stage === 'verify-source' || stage === 'verify-target' || stage === 'resume-target' || isProbe) {
    const info = lstatSync(profile);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Profil fictif invalide.');
    if (stage === 'verify-source') {
      const meta = JSON.parse(readFileSync(join(root, 'cle-et-identite-fictives.json'), 'utf8')) as { identity?: unknown };
      if (meta.identity !== identity) throw new Error('Identité source incorrecte.');
    }
  } else mkdirSync(profile); // Pas de partage ni de réutilisation pour une nouvelle source/cible.
  const page = join(root, 'page-stockage-fictif.html');
  const markup = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Essai fictif</title>';
  if (stage === 'source') writeFileSync(page, markup, { flag: 'wx' });
  else if (readFileSync(page, 'utf8') !== markup) throw new Error('Page fictive invalide.');
  const mark = (name: string) => {
    const target = join(root, name), pending = join(root, `${name}.pending`);
    writeFileSync(pending, 'OK-FICTIF', { flag: 'wx' });
    renameSync(pending, target);
  };
  app.setName('BOITIER test deux profils fictifs');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  // Tous ces processus partagent le nom et le profil cible fictifs ; ils ne
  // prennent jamais le verrou du BOITIER installé ou d'un autre profil.
  const needsLock = stage === 'source' || stage === 'verify-source' || stage === 'target' || stage === 'resume-target' || stage === 'verify-target' || isProbe;
  if (stage === 'source' || stage === 'target' || stage === 'resume-target') {
    app.on('second-instance', () => {
      try { mark(`signal-verrou-${stage}.ok`); } catch { /* un seul marqueur fictif */ }
    });
  }
  const acquired = needsLock && app.requestSingleInstanceLock();
  if (isProbe) {
    if ((stage === 'probe-busy' && acquired) || (stage === 'probe-free' && !acquired)) { if (acquired) app.releaseSingleInstanceLock(); app.exit(7); }
    else {
      mark(`verification-${stage}-${probePhase}.ok`);
      if (acquired) app.releaseSingleInstanceLock();
      app.exit(0);
    }
  } else {
  if (needsLock && !acquired) throw new Error('Verrou fictif occupé.');
  // La fenêtre fictive est détruite puis rouverte : ne pas quitter entre les deux.
  app.on('window-all-closed', () => {});
  void app.whenReady().then(async () => {
    const windows: BrowserWindow[] = [];
    let phase = 1;
    try {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('DPAPI indisponible.');
      if (needsLock && !app.hasSingleInstanceLock()) throw new Error('Verrou fictif perdu.');
      const checkpoint = async () => {
        if ((stage !== 'source' && stage !== 'target' && stage !== 'resume-target') || !app.hasSingleInstanceLock()) throw new Error('Verrou fictif perdu.');
        await new Promise<void>((resolveWait, reject) => {
          const proceed = join(root, `continuer-verrou-${stage}.ok`);
          const timer = setTimeout(() => { watcher.close(); reject(new Error('Attente fictive expirée.')); }, 90000);
          const watcher = watch(root, () => {
            if (!existsSync(proceed) || readFileSync(proceed, 'utf8') !== 'CONTINUER-FICTIF') return;
            watcher.close(); clearTimeout(timer); resolveWait();
          });
          mark(`pret-verrou-${stage}.ok`);
        });
        if (!app.hasSingleInstanceLock()) throw new Error('Verrou fictif perdu.');
      };
      const allowed = localFileKey(pathToFileURL(page).href, true);
      if (!allowed) throw new Error('Page fictive invalide.');
      const configure = (ses: Session) => {
        ses.webRequest.onBeforeRequest((details, done) => done({ cancel: localFileKey(details.url, true) !== allowed }));
        ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
      };
      const createWindow = async (ses: Session) => {
        const w = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
        windows.push(w);
        w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        w.webContents.on('will-navigate', event => event.preventDefault());
        await w.loadFile(page);
        return w;
      };
      const adapter = (win: BrowserWindow, ses: Session) => ({
        read: (): Promise<string | null> => win.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)})`) as Promise<string | null>,
        writeIfEmpty: async (raw: string): Promise<boolean> => {
          const result: unknown = await win.webContents.executeJavaScript(`(() => { const key = ${JSON.stringify(FICTIONAL_STORAGE_KEY)}, value = ${JSON.stringify(raw)}; if (localStorage.getItem(key) !== null) return false; localStorage.setItem(key, value); return localStorage.getItem(key) === value; })()`);
          await ses.flushStorageData();
          return result === true;
        },
      });
      const sys = {
        protect: (plain: string) => safeStorage.encryptString(plain),
        unprotect: (cipher: Buffer) => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
      };
      const ses = session.defaultSession;
      configure(ses);
      phase = 2;
      let window = await createWindow(ses);
      let store = adapter(window, ses);
      if (stage === 'verify-target') {
        await verifyFictionalCrossProfileTarget(root, sys, identity, store);
      } else if (stage === 'verify-source') {
        if (await store.read() !== fictionalCombinedSourceState()) throw new Error('Stockage source fictif modifié.');
      } else if (stage === 'source') {
        const sample = fictionalCombinedSourceState();
        if (!await store.writeIfEmpty(sample) || await store.read() !== sample) throw new Error('Stockage source fictif indisponible.');
        window.destroy();
        window = await createWindow(ses);
        store = adapter(window, ses);
        if (await store.read() !== sample) throw new Error('Relecture source fictive échouée.');
        await runFictionalCrossProfileLab('source', root, sys, identity, store, 'none', checkpoint);
        if (await store.read() !== sample) throw new Error('Stockage source fictif modifié.');
      } else if (stage === 'target') {
        if (await store.read() !== null) throw new Error('Stockage cible fictif non vierge.');
        // Une partition séparée représente une cible déjà occupée : elle reste inchangée.
        phase = 3;
        const occupiedSession = session.fromPartition('persist:occupee-fictive');
        configure(occupiedSession);
        const occupied = await createWindow(occupiedSession);
        const occupiedStore = adapter(occupied, occupiedSession);
        const sentinel = 'sentinelle-fictive';
        phase = 4;
        if (!await occupiedStore.writeIfEmpty(sentinel)) throw new Error('Sentinelle fictive indisponible.');
        phase = 5;
        let blocked = false;
        try { await runFictionalCrossProfileLab('target', root, sys, identity, occupiedStore); }
        catch (error) {
          const message = error instanceof Error ? error.message : '';
          const fsCode = (error as NodeJS.ErrnoException)?.code;
          blocked = message === 'Stockage cible fictif occupé.';
          if (!blocked) phase = fsCode === 'EACCES' || fsCode === 'EPERM' ? 10
            : fsCode === 'ENOENT' ? 11
            : message === 'Deux identités Windows distinctes sont requises.' ? 12
            : message === 'La copie brute est lisible sous les deux identités.' ? 13
            : message === 'Authentification fictive en échec.' ? 14
            : message === 'Archive combinée non fictive.' ? 15
            : message === 'Réglages fictifs incomplets.' ? 16 : 17;
        }
        if (!blocked) throw new Error('Refus occupé fictif manquant.');
        phase = 18;
        if (await occupiedStore.read() !== sentinel) throw new Error('Sentinelle fictive modifiée.');
        phase = 19;
        if (existsSync(join(root, 'coffres-cible-fictifs'))) throw new Error('Cible fictive créée.');
        // Même précontrôle que le laboratoire, mais sous la seconde identité
        // Windows avec le stockage Chromium cible réellement ouvert. L'anomalie
        // est injectée en mémoire APRES lecture stricte de l'archive fictive.
        const sourceDir = join(root, 'coffres-source-fictifs');
        const digestSources = () => {
          const names = readdirSync(sourceDir).sort();
          const files = names.map(name => `${name}:${createHash('sha256').update(readFileSync(join(sourceDir, name))).digest('hex')}`);
          for (const name of ['archive-fictive.bin', 'cle-et-identite-fictives.json']) files.push(`${name}:${createHash('sha256').update(readFileSync(join(root, name))).digest('hex')}`);
          return files.join(',');
        };
        const beforeAnomalies = digestSources();
        let targetWrites = 0;
        const countedStore = { read: store.read, writeIfEmpty: async (raw: string) => { targetWrites++; return store.writeIfEmpty(raw); } };
        const anomalies = ['missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite', 'google-ambiguous-email'] as const;
        for (const [index, anomaly] of anomalies.entries()) {
          phase = 30 + index;
          const expected = anomaly === 'google-ambiguous-email' ? 'Adresse Google fictive ambiguë au démarrage.' : anomaly.startsWith('stolen-') ? 'Identifiant fictif modifié par le chargeur.' : anomaly === 'orphan-favorite' ? 'Référence fictive sans compte.' : 'Association fictive de compte invalide.';
          let blocked = false;
          try { await runFictionalCrossProfileLab('target', root, sys, identity, countedStore, anomaly); }
          catch (error) { blocked = error instanceof Error && error.message === expected; }
          if (!blocked || targetWrites !== 0 || await store.read() !== null || await occupiedStore.read() !== sentinel || existsSync(join(root, 'coffres-cible-fictifs')) || digestSources() !== beforeAnomalies) throw new Error('Précontrôle fictif incomplet.');
        }
        // Échec simulé après les coffres et avant l'écriture du stockage.
        phase = 6;
        const refusedWrite = { read: store.read, writeIfEmpty: async (_raw: string) => false };
        let failedAsExpected = false;
        try { await runFictionalCrossProfileLab('target', root, sys, identity, refusedWrite, 'none', checkpoint); }
        catch (error) { failedAsExpected = error instanceof Error && error.message === 'Stockage cible fictif non écrit.'; }
        if (!failedAsExpected || await store.read() !== null || !existsSync(join(root, 'coffres-cible-fictifs', 'propriete-reprise-fictive.json'))) throw new Error('Panne fictive non obtenue.');
        if (await occupiedStore.read() !== sentinel) throw new Error('Sentinelle fictive modifiée.');
      } else {
        // Nouveau processus Windows sous le même deuxième utilisateur : reprise.
        phase = 20;
        if (await store.read() !== null) throw new Error('Stockage cible fictif non vierge.');
        const targetDir = join(root, 'coffres-cible-fictifs');
        const digest = () => readdirSync(targetDir).sort().map(name => `${name}:${createHash('sha256').update(readFileSync(join(targetDir, name))).digest('hex')}`).join(',');
        const before = digest();
        if (await resumeFictionalCrossProfileLab(root, sys, identity, store, checkpoint) !== 'restored') throw new Error('Reprise fictive non réalisée.');
        const restored = await store.read();
        if (!restored || digest() !== before) throw new Error('Coffres fictifs modifiés.');
        const expectedState = JSON.parse(prepareFictionalGoogleStartup()) as { settings: { downloadFolder: string } };
        expectedState.settings.downloadFolder = '';
        if (restored !== JSON.stringify(expectedState)) throw new Error('Préparation fictive différente.');
        const data = JSON.parse(restored) as { accounts: unknown[]; favorites: unknown[]; settings: { downloadFolder: string; theme: string } };
        if (data.accounts.length !== 27 || data.favorites.length !== 4 || data.settings.downloadFolder !== '' || data.settings.theme !== 'light') throw new Error('Réglages fictifs incomplets.');
        // Les identifiants non préfixés et ceux sans champ fournisseur distinct
        // doivent rester strictement les mêmes après le changement d'identité.
        const source = JSON.parse(fictionalCombinedSourceState()) as { accounts: Array<{ id: string; email: string }>; favorites: unknown[] };
        const accounts = data.accounts as Array<{ id: string; email: string }>;
        if (accounts.some((a, i) => a.id !== source.accounts[i].id) || JSON.stringify(data.favorites) !== JSON.stringify(source.favorites) || accounts[0].email !== accounts[9].email) throw new Error('Identifiants fictifs modifiés.');

        phase = 21;
        if (await resumeFictionalCrossProfileLab(root, sys, identity, store) !== 'already-complete' || digest() !== before || await store.read() !== restored) throw new Error('Reprise fictive non idempotente.');
        let repeatedBlocked = false;
        try { await runFictionalCrossProfileLab('target', root, sys, identity, store); } catch (error) { repeatedBlocked = error instanceof Error && error.message === 'Stockage cible fictif occupé.'; }
        if (!repeatedBlocked || await store.read() !== restored || digest() !== before) throw new Error('Répétition fictive non protégée.');
        const occupiedSession = session.fromPartition('persist:occupee-fictive');
        configure(occupiedSession);
        const occupied = await createWindow(occupiedSession);
        const occupiedStore = adapter(occupied, occupiedSession);
        if (await occupiedStore.read() !== 'sentinelle-fictive') throw new Error('Sentinelle fictive modifiée.');
        phase = 22;
        window.destroy();
        window = await createWindow(ses);
        store = adapter(window, ses);
        if (await store.read() !== restored) throw new Error('Relecture cible fictive échouée.');
        // Une copie du stockage cible vérifié est démarrée dans une autre
        // partition Chromium, jamais dans le stockage reconstitué lui-même.
        // Le pont Google est un objet local inventé ; aucune connexion réseau.
        phase = 23;
        await verifyFictionalCrossProfileTarget(root, sys, identity, store);
        const startupSession = session.fromPartition('persist:demarrage-copie-fictive');
        configure(startupSession);
        const startupWindow = await createWindow(startupSession);
        const startupStore = adapter(startupWindow, startupSession);
        if (!await startupStore.writeIfEmpty(restored)) throw new Error('Copie de démarrage fictive occupée.');
        const infos = fictionalGoogleStartupAccounts();
        await startupWindow.webContents.executeJavaScript(`window.__infosGoogleFictifs = ${JSON.stringify(infos)};`);
        const startupCodePath = join(root, 'test-demarrage-fictif.js');
        const startupInfo = lstatSync(startupCodePath);
        if (!startupInfo.isFile() || startupInfo.isSymbolicLink() || startupInfo.size <= 0 || startupInfo.size > 5 * 1024 * 1024) throw new Error('Composant fictif invalide.');
        await startupWindow.webContents.executeJavaScript(readFileSync(startupCodePath, 'utf8'));
        const result: unknown = await startupWindow.webContents.executeJavaScript(`(async () => {
          const deadline = Date.now() + 15000;
          while (Date.now() < deadline) {
            const state = window.__etatFictif;
            const text = localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)});
            let saved = null; try { saved = JSON.parse(text); } catch {}
            if (window.__appelsFictifs > 0 && state && state.accounts[0]?.email === window.__infosGoogleFictifs[0].email && saved && saved.accounts[0]?.email === window.__infosGoogleFictifs[0].email) {
              let blocked = false; try { await fetch('https://example.invalid/'); } catch { blocked = true; }
              return { state, saved, calls: window.__appelsFictifs, blocked };
            }
            await new Promise(resolve => setTimeout(resolve, 30));
          }
          return null;
        })()`);
        type StartupAccount = { id: string; provider: string; googleId?: string };
        type StartupState = { accounts: StartupAccount[]; favorites: unknown[]; settings: unknown; downloads: Array<{ id: string; status: string }> };
        const observed = result as { state?: StartupState; saved?: StartupState; calls?: number; blocked?: boolean } | null;
        const expected = JSON.parse(restored) as StartupState;
        if (!observed?.state || !observed.saved || !observed.calls || !observed.blocked) throw new Error('Démarrage fictif incomplet.');
        for (const actual of [observed.state, observed.saved]) {
          if (actual.accounts.length !== 27 || JSON.stringify(actual.accounts.map(a => a.id)) !== JSON.stringify(expected.accounts.map(a => a.id)) || JSON.stringify(actual.favorites) !== JSON.stringify(expected.favorites) || JSON.stringify(actual.settings) !== JSON.stringify(expected.settings)) throw new Error('Associations fictives perdues.');
          if (actual.downloads.find(d => d.id === 'transfert-actif-fictif')?.status !== 'error') throw new Error('Transfert fictif non interrompu.');
          for (const info of infos) if (actual.accounts.filter(a => a.provider === 'gdrive' && a.googleId === info.accountId).length !== 1) throw new Error('Identité fictive incorrecte.');
        }
        await startupSession.flushStorageData();
        // Fermer puis rouvrir la partition copiée : contrôler aussi la
        // persistance réelle après synchronisation, pas seulement la mémoire.
        const syncedRaw = await startupStore.read();
        if (!syncedRaw) throw new Error('État synchronisé fictif absent.');
        startupWindow.destroy();
        const reopenedStartup = await createWindow(startupSession);
        const reopenedStore = adapter(reopenedStartup, startupSession);
        if (await reopenedStore.read() !== syncedRaw) throw new Error('Relecture synchronisée fictive échouée.');
        if (digest() !== before || await store.read() !== restored) throw new Error('Cible fictive modifiée pendant le démarrage.');
      }
      if (needsLock && !app.hasSingleInstanceLock()) throw new Error('Verrou fictif perdu.');
      windows.forEach(w => { if (!w.isDestroyed()) w.destroy(); });
      // Une sortie Electron prématurée de code zéro ne suffit pas à valider le test.
      writeFileSync(join(root, `verification-${stage}.ok`), 'OK-FICTIF', { flag: 'wx' });
      if (needsLock) app.releaseSingleInstanceLock();
      // La source doit terminer normalement Chromium avant la copie isolée.
      if (stage === 'source') app.quit(); else app.exit(0);
    } catch (error) {
      windows.forEach(w => { if (!w.isDestroyed()) w.destroy(); });
      // Codes bornés : jamais de chemin, identifiant ou secret dans le journal.
      const message = error instanceof Error ? error.message : '';
      const code = message === 'Deux identités Windows distinctes sont requises.' ? 10
        : message === 'La copie brute est lisible sous les deux identités.' ? 11
        : message === 'Restauration fictive incomplète.' ? 12
        : message === 'Coffre cible fictif non protégé.' ? 13
        : message === 'Source fictive modifiée.' ? 14
        : message === 'Stockage source fictif modifié.' ? 15
        : message === 'Relecture cible fictive échouée.' ? 16
        : stage === 'source' ? 4 : stage === 'target' || stage === 'resume-target' ? 40 + phase : 6;
      app.exit(code);
    }
  });
  }
} catch { app.exit(2); }
