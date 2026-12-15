/** CI Windows : uniquement des processus Electron et profils inventés. */
import { app } from 'electron';
import { existsSync, lstatSync, readFileSync, realpathSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

try {
  const [mode, input, phase] = process.argv.slice(2);
  const modes = ['holder', 'probe-busy', 'probe-free', 'other-profile', 'outsider'];
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !modes.includes(mode) || !input || !['application', 'maintenance', 'final'].includes(phase)) throw new Error('Essai CI invalide.');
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
    if (mode === 'holder') {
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
    } else if (!acquired) app.exit(4);
    else {
      // Uniquement ce processus fictif ; la fermeture est demandée par son parent CI.
      app.on('window-all-closed', () => {});
      void app.whenReady().then(() => {
        // Electron Windows peut ne pas recevoir le stdin du processus parent.
        // Surveille uniquement un marqueur créé par l'orchestrateur de test.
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
