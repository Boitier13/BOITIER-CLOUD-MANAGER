/** Test GitHub Windows uniquement : identités OS distinctes et données fictives. */
import { app, safeStorage } from 'electron';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { runFictionalCrossProfileLab } from '../vault-lab.ts';

try {
  const stage = process.argv[2];
  const directory = process.argv[3];
  if (process.platform !== 'win32' || (stage !== 'source' && stage !== 'target') || !directory || !process.env.PUBLIC) throw new Error('Scénario CI invalide.');
  const root = realpathSync(directory);
  const publicRoot = realpathSync(process.env.PUBLIC);
  if (dirname(root).toLowerCase() !== publicRoot.toLowerCase() || !/^BOITIER-DPAPI-FICTIF-[0-9a-f]{32}$/.test(basename(root)) || readFileSync(join(root, 'marqueur-fictif.txt'), 'utf8') !== 'BOITIER-DPAPI-CI-FICTIF-v1') throw new Error('Dossier CI non autorisé.');
  const output = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  const identity = output.match(/S-1-(?:[0-9]+-)*[0-9]+/)?.[0];
  if (!identity) throw new Error('Identité Windows introuvable.');
  const profile = join(root, stage === 'source' ? 'electron-source-fictif' : 'electron-cible-fictif');
  mkdirSync(profile); // pas de partage ni de réutilisation du profil Electron.
  app.setName('BOITIER test deux profils fictifs');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  void app.whenReady().then(async () => {
    try {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('DPAPI indisponible.');
      await runFictionalCrossProfileLab(stage, root, {
        protect: (plain) => safeStorage.encryptString(plain),
        unprotect: (cipher) => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
      }, identity);
      app.exit(0);
    } catch (error) {
      // Codes bornés : jamais de chemin, identifiant ou secret dans le journal.
      const message = error instanceof Error ? error.message : '';
      const code = message === 'Deux identités Windows distinctes sont requises.' ? 10
        : message === 'La copie brute est lisible sous les deux identités.' ? 11
        : message === 'Restauration fictive incomplète.' ? 12
        : message === 'Coffre cible fictif non protégé.' ? 13
        : message === 'Source fictive modifiée.' ? 14
        : stage === 'source' ? 4 : 5;
      app.exit(code);
    }
  });
} catch { app.exit(2); }
