/** Orchestrateur GitHub hébergé : ne lance que le binaire d'essai isolé. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw new Error('Uniquement sur un runner Windows GitHub hébergé et éphémère.');
const root = await mkdtemp(join(tmpdir(), 'BOITIER-INSTANCE-FICTIF-'));
const exe = resolve('node_modules/electron/dist/electron.exe');
const script = resolve('desktop/backup-prototype/windows/dist/instance-test.cjs');
const children = new Set();
let phase = 'preparation';
let lastExit = null;
const timeout = (promise, ms = 45000) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Essai instance fictive expiré')), ms); })]).finally(() => clearTimeout(timer));
};
function start(mode, phase) {
  const child = spawn(exe, [script, mode, root, phase], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  children.add(child);
  const ended = new Promise((resolveExit, reject) => {
    child.once('error', error => { children.delete(child); reject(error); });
    child.once('exit', (code, signal) => { children.delete(child); resolveExit({ code, signal }); });
  });
  return { child, ended };
}
async function exists(path) { try { await access(path); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } }
async function waitFor(name, process) {
  const file = join(root, name);
  if (await exists(file)) return;
  let watcher;
  let settled = false;
  const ready = new Promise((resolveReady, reject) => {
    const test = () => { void exists(file).then(ok => { if (ok && !settled) { settled = true; resolveReady(); } }, reject); };
    watcher = watch(root, test);
    process.ended.then(() => { void exists(file).then(ok => { if (!ok && !settled) { settled = true; reject(new Error('Processus fictif terminé trop tôt')); } else if (ok && !settled) { settled = true; resolveReady(); } }, reject); }, reject);
    test();
  });
  try { await timeout(ready); } finally { watcher?.close(); }
}
async function expectExit(process, code = 0) { const result = await timeout(process.ended); lastExit = result; assert.deepEqual(result, { code, signal: null }); }
async function probe(mode, phase) { const process = start(mode, phase); await expectExit(process); assert.equal(await readFile(join(root, `${mode === 'probe-busy' ? 'refus' : mode}-${phase}.ok`), 'utf8'), 'OK-FICTIF'); }
async function stop(process, phase) {
  assert.equal(process.child.exitCode, null);
  await writeFile(join(root, `stop-${phase}.ok`), 'FIN-FICTIVE', { flag: 'wx' });
  await expectExit(process);
  assert.equal(await readFile(join(root, `ferme-${phase}.ok`), 'utf8'), 'OK-FICTIF');
}
try {
  await writeFile(join(root, 'marqueur.txt'), 'BOITIER-INSTANCE-CI-FICTIF-v1', { flag: 'wx' });
  await mkdir(join(root, 'profil-fictif')); await mkdir(join(root, 'profil-autre-fictif'));
  await writeFile(join(root, 'page-operation-fictive.html'), '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Essai fictif</title>', { flag: 'wx' });
  const vault = join(root, 'coffre-fictif.bin'), settings = join(root, 'reglages-fictifs.json');
  await writeFile(vault, 'COFFRE-FICTIF-NE-PAS-MODIFIER', { flag: 'wx' });
  await writeFile(settings, 'REGLAGES-FICTIFS-NE-PAS-MODIFIER', { flag: 'wx' });
  const vaultBefore = await readFile(vault), settingsBefore = await readFile(settings);
  // Une application fictive détient le verrou : le second processus est refusé.
  phase = 'demarrage-application';
  const application = start('holder', 'application');
  await waitFor('pret-application.ok', application);
  phase = 'refus-application';
  await probe('probe-busy', 'application');
  phase = 'signal-application';
  await waitFor('signal-application.ok', application);
  assert.equal(application.child.exitCode, null); // On ne l'a pas fermée.
  // Même nom mais autre profil : son propre verrou ne protège pas le premier.
  phase = 'profil-different';
  await probe('other-profile', 'application');
  phase = 'fermeture-application';
  await stop(application, 'application');
  phase = 'verrou-libere';
  await probe('probe-free', 'application');
  // Le mainteneur fictif conserve le verrou pendant son opération : une autre
  // instance fictive qui respecte le même protocole ne peut pas démarrer.
  phase = 'demarrage-maintenance';
  const maintenance = start('holder', 'maintenance');
  await waitFor('pret-maintenance.ok', maintenance);
  phase = 'refus-maintenance';
  await probe('probe-busy', 'maintenance');
  phase = 'signal-maintenance';
  await waitFor('signal-maintenance.ok', maintenance);
  // Un programme qui ignore le protocole peut écrire son propre fichier de test.
  phase = 'hors-protocole';
  const outsider = start('outsider', 'maintenance');
  await expectExit(outsider);
  assert.equal(await readFile(join(root, 'hors-protocole-maintenance.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(maintenance.child.exitCode, null);
  phase = 'fermeture-maintenance';
  await stop(maintenance, 'maintenance');
  phase = 'verrou-final';
  await probe('probe-free', 'final');
  // Lorsque l'application fictive détient le verrou, le parcours de sauvegarde
  // est refusé avant la création de ses fenêtres et coffres fictifs.
  phase = 'operation-application-ouverte';
  const blocker = start('holder', 'operation-bloquee');
  await waitFor('pret-operation-bloquee.ok', blocker);
  const blockedOperation = start('operation', 'operation-bloquee');
  await expectExit(blockedOperation);
  assert.equal(await readFile(join(root, 'operation-refusee-operation-bloquee.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(await exists(join(root, 'operation-debut-operation-bloquee.ok')), false);
  assert.equal(await exists(join(root, 'operation-pret-operation-bloquee.ok')), false);
  await waitFor('signal-operation-bloquee.ok', blocker);
  assert.equal(blocker.child.exitCode, null);
  assert.deepEqual(await readFile(vault), vaultBefore);
  assert.deepEqual(await readFile(settings), settingsBefore);
  await stop(blocker, 'operation-bloquee');
  // Une fois le verrou acquis, la sauvegarde fictive est suspendue avec ses
  // coffres source prêts ; un lancement coopérant est refusé pendant ce temps.
  phase = 'operation-sous-verrou';
  const operation = start('operation', 'operation-active');
  await waitFor('operation-pret-operation-active.ok', operation);
  await probe('probe-busy', 'operation-active');
  await waitFor('signal-operation-active.ok', operation);
  assert.equal(operation.child.exitCode, null);
  await writeFile(join(root, 'continuer-operation-active.ok'), 'CONTINUER-FICTIF', { flag: 'wx' });
  await expectExit(operation);
  assert.equal(await readFile(join(root, 'operation-terminee-operation-active.ok'), 'utf8'), 'OK-FICTIF');
  await probe('probe-free', 'operation-fin');
  assert.deepEqual(await readFile(vault), vaultBefore);
  assert.deepEqual(await readFile(settings), settingsBefore);
  console.log('✔ Instances Electron fictives : verrou occupé détecté, signal observé, pas de fermeture forcée');
  console.log('✔ Verrou maintenu contre un participant coopérant ; profil distinct et programme hors protocole restent indépendants');
  console.log('✔ Sauvegarde fictive refusée quand le verrou est occupé, puis coffres et Chromium fictifs restaurés sous verrou');
} catch {
  console.log(`::error::Étape fictive : ${phase}`);
  if (lastExit && Number.isInteger(lastExit.code)) console.log(`::error::Dernier code fictif : ${lastExit.code}`);
  process.exitCode = 1;
} finally {
  // Uniquement nos processus et notre dossier de laboratoire.
  const remaining = [...children];
  const exits = remaining.map(child => new Promise(resolveExit => {
    if (child.exitCode !== null || child.signalCode !== null) resolveExit();
    else child.once('exit', resolveExit);
  }));
  for (const child of remaining) child.kill();
  await timeout(Promise.allSettled(exits)).catch(() => {});
  await rm(root, { recursive: true, force: true });
}
