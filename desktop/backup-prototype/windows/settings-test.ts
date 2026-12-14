/** Essai CI : véritable localStorage Chromium, données strictement fictives. */
import { app, BrowserWindow, session, type Session } from 'electron';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRecoveryKey } from '../memory.ts';
import { FICTIONAL_STORAGE_KEY, fictionalLocalState, openFictionalLocalState, sealFictionalLocalState } from '../settings-lab.ts';
import { localFileKey } from './url-policy.ts';

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  app.exit(1);
} else {
  const profile = mkdtempSync(join(tmpdir(), 'BOITIER-REGLAGES-CHROMIUM-FICTIFS-'));
  const page = join(profile, 'page-fictive.html');
  writeFileSync(page, '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Essai fictif</title>', { flag: 'wx' });
  app.setName('BOITIER test réglages fictifs');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  void app.whenReady().then(async () => {
    const windows: BrowserWindow[] = [];
    try {
      const expectedUrl = localFileKey(pathToFileURL(page).href, true);
      if (!expectedUrl) throw new Error('Page fictive invalide.');
      const createSession = (id: string): Session => {
        const ses = session.fromPartition(`persist:boitier-reglages-fictifs-${id}`);
        ses.webRequest.onBeforeRequest((details, done) => done({ cancel: localFileKey(details.url, true) !== expectedUrl }));
        ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
        return ses;
      };
      const makeWindow = async (ses: Session) => {
        const w = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
        windows.push(w);
        w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        w.webContents.on('will-navigate', (event) => event.preventDefault());
        await w.loadFile(page);
        return w;
      };
      const get = (w: BrowserWindow): Promise<string | null> => w.webContents.executeJavaScript(`localStorage.getItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)})`) as Promise<string | null>;
      const set = async (w: BrowserWindow, text: string) => { await w.webContents.executeJavaScript(`localStorage.setItem(${JSON.stringify(FICTIONAL_STORAGE_KEY)}, ${JSON.stringify(text)})`); };
      const a = createSession('source'), b = createSession('cible'), c = createSession('occupee');
      const source = await makeWindow(a), target = await makeWindow(b), occupied = await makeWindow(c);
      if (await get(source) !== null || await get(target) !== null || await get(occupied) !== null) throw new Error('Partitions fictives non vierges.');
      const sourceRaw = JSON.stringify(fictionalLocalState());
      await set(source, sourceRaw);
      await set(occupied, 'sentinelle-fictive-a-preserver');
      await a.flushStorageData(); await c.flushStorageData();
      if (await get(source) !== sourceRaw || await get(target) !== null) throw new Error('Isolement fictif incorrect.');
      const { archive, key } = sealFictionalLocalState((await get(source))!);
      if (archive.includes(Buffer.from('fictif'))) throw new Error('Archive non chiffrée.');
      let wrong = false, altered = false, refused = false;
      try { openFictionalLocalState(archive, createRecoveryKey(), await get(target)); } catch { wrong = true; }
      const broken = Buffer.from(archive); broken[broken.length - 1] ^= 1;
      try { openFictionalLocalState(broken, key, await get(target)); } catch { altered = true; }
      try { openFictionalLocalState(archive, key, await get(occupied)); } catch { refused = true; }
      if (!wrong || !altered || !refused || await get(target) !== null || await get(occupied) !== 'sentinelle-fictive-a-preserver') throw new Error('Vérification fictive échouée.');
      const recovered = openFictionalLocalState(archive, key, await get(target));
      if (!recovered.oldDownloadPathDiscarded) throw new Error('Ancien chemin non neutralisé.');
      await set(target, recovered.raw);
      await b.flushStorageData();
      target.destroy();
      const reopened = await makeWindow(b);
      if (await get(reopened) !== recovered.raw || await get(source) !== sourceRaw) throw new Error('Relecture fictive échouée.');
      const data = JSON.parse((await get(reopened))!) as ReturnType<typeof fictionalLocalState>;
      if (data.accounts.length !== 27 || data.favorites.length !== 4 || data.downloads.length !== 2 || data.settings.downloadFolder !== '' || data.settings.concurrent !== 4 || data.settings.theme !== 'light') throw new Error('Réglages fictifs incomplets.');
      let noOverwrite = false;
      try { openFictionalLocalState(archive, key, await get(reopened)); } catch { noOverwrite = true; }
      if (!noOverwrite || await get(reopened) !== recovered.raw) throw new Error('Cible fictive remplacée.');
      windows.forEach(w => { if (!w.isDestroyed()) w.destroy(); });
      app.exit(0);
    } catch {
      windows.forEach(w => { if (!w.isDestroyed()) w.destroy(); });
      app.exit(1); // Aucun chemin, contenu ou secret dans le journal.
    }
  });
}
