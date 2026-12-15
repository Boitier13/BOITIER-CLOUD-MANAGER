/** CI Windows : vrai ordre boot/main, services substitués et chemins inventés. */
import { app } from 'electron';
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { acquireFictionalDataGuard } from '../fictional-data-guard.ts';

try {
  const [mode, input] = process.argv.slice(2);
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || !['holder', 'denied', 'different', 'guard-holder', 'guard-same', 'guard-other', 'unguarded-other', 'guard-orphan', 'guard-orphan-probe'].includes(mode) || !input) throw new Error('Essai fictif interdit.');
  const info = lstatSync(input), root = realpathSync(input), temp = realpathSync(tmpdir());
  if (!info.isDirectory() || info.isSymbolicLink() || dirname(root).toLowerCase() !== temp.toLowerCase() || !/^BOITIER-INSTANCE-FICTIF-[A-Za-z0-9]{6}$/.test(basename(root)) || readFileSync(join(root, 'marqueur.txt'), 'utf8') !== 'BOITIER-INSTANCE-CI-FICTIF-v1') throw new Error('Dossier fictif invalide.');
  const otherProfile = ['different', 'guard-other', 'unguarded-other', 'guard-orphan-probe'].includes(mode);
  const profile = join(root, otherProfile ? 'profil-autre-fictif' : 'profil-fictif');
  const appData = join(root, 'appdata-fictif');
  for (const directory of [profile, appData]) {
    const details = lstatSync(directory);
    if (!details.isDirectory() || details.isSymbolicLink() || dirname(realpathSync(directory)).toLowerCase() !== root.toLowerCase()) throw new Error('Chemin fictif invalide.');
  }
  const flag = (name: string) => {
    const tempFile = join(root, `${name}.pending`);
    writeFileSync(tempFile, 'OK-FICTIF', { flag: 'wx', mode: 0o600 });
    renameSync(tempFile, join(root, name));
  };
  app.setName('BOITIER laboratoire demarrage fictif');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  const guarded = ['guard-holder', 'guard-same', 'guard-other', 'guard-orphan', 'guard-orphan-probe'].includes(mode);
  const guard = guarded ? acquireFictionalDataGuard(root) : null;
  app.on('window-all-closed', () => {});
  const stop = join(root, `stop-boot-${mode}.ok`);
  const watcher = watch(root, () => {
    if (!existsSync(stop) || readFileSync(stop, 'utf8') !== 'FIN-FICTIVE') return;
    watcher.close();
    if (app.hasSingleInstanceLock()) app.releaseSingleInstanceLock();
    if (guard) flag(`garde-${guard.release()}-${mode}.ok`);
    flag(`ferme-boot-${mode}.ok`);
    app.exit(0);
  });
  setTimeout(() => app.exit(8), 60000).unref();
  if (guarded && !guard) {
    // Refus AVANT le code de boot et son journal, sans toucher au verrou existant.
    flag(`garde-refusee-${mode}.ok`);
    watcher.close();
    app.exit(0);
  } else if (mode === 'guard-orphan') {
    flag('garde-orpheline-creee.ok');
    watcher.close();
    app.exit(73); // Aucun nettoyage : simule une sortie anormale.
  } else if (mode === 'holder' || mode === 'guard-holder') {
    app.on('second-instance', () => { try { flag(`signal-boot-${mode}.ok`); } catch { /* une seule trace */ } });
    if (!app.requestSingleInstanceLock()) throw new Error('Verrou fictif indisponible.');
    void app.whenReady().then(() => flag(`pret-boot-${mode}.ok`));
  } else {
    let first = true;
    // Utilisé uniquement par le proxy Electron injecté au build de ce test.
    (globalThis as { __bootFictif?: unknown }).__bootFictif = {
      appData,
      firstLock: (obtained: boolean) => {
        if (!first) return;
        first = false;
        const logFile = join(appData, 'BOITIER CLOUD MANAGER', 'demarrage.log');
        const log = readFileSync(logFile, 'utf8');
        if (!log.startsWith('SENTINELLE-JOURNAL-FICTIF\n') || log === 'SENTINELLE-JOURNAL-FICTIF\n') throw new Error('Journal fictif non écrit avant verrou.');
        flag(`journal-avant-verrou-${mode}.ok`);
        flag(`verrou-${obtained ? 'obtenu' : 'refuse'}-${mode}.ok`);
      },
      ready: () => flag(`when-ready-${mode}.ok`),
      quit: () => { flag(`quit-boot-${mode}.ok`); watcher.close(); if (guard) flag(`garde-${guard.release()}-${mode}.ok`); app.exit(0); },
    };
    // Seuls boot.ts, main.ts, log.ts et paths.ts sont réels dans ce bundle CI.
    // Les services sont remplacés par des stubs bloquants ; appData est fictif.
    require('../../boot.ts');
  }
} catch { app.exit(2); }
