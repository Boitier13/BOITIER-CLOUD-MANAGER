/** CI Windows : ordre boot/main réel, services bloqués et données inventées. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw new Error('Uniquement sur un runner Windows GitHub hébergé et éphémère.');
const root = await mkdtemp(join(tmpdir(), 'BOITIER-INSTANCE-FICTIF-'));
const exe = resolve('node_modules/electron/dist/electron.exe');
const script = resolve('desktop/backup-prototype/windows/dist/boot-lock-test.cjs');
const children = new Set();
let phase = 'preparation', lastExit = null;
const timeout = (promise, ms = 45000) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Essai fictif expiré')), ms); })]).finally(() => clearTimeout(timer));
};
function start(mode) {
  const child = spawn(exe, [script, mode, root], { stdio: 'ignore', windowsHide: true });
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
  let watcher;
  let settled = false;
  const ready = new Promise((resolveReady, reject) => {
    const test = () => { void exists(file).then(ok => { if (ok && !settled) { settled = true; resolveReady(); } }, reject); };
    watcher = watch(root, test);
    process.ended.then(() => { void exists(file).then(ok => { if (!settled) { settled = true; ok ? resolveReady() : reject(new Error('Processus fictif terminé trop tôt')); } }, reject); }, reject);
    test();
  });
  try { await timeout(ready); } finally { watcher?.close(); }
  assert.equal(await readFile(file, 'utf8'), 'OK-FICTIF');
}
async function expectExit(process, code = 0) { const result = await timeout(process.ended); lastExit = result; assert.deepEqual(result, { code, signal: null }); }
async function stop(process, mode) {
  assert.equal(process.child.exitCode, null);
  await writeFile(join(root, `stop-boot-${mode}.ok`), 'FIN-FICTIVE', { flag: 'wx' });
  await expectExit(process);
  assert.equal(await readFile(join(root, `ferme-boot-${mode}.ok`), 'utf8'), 'OK-FICTIF');
}
try {
  await writeFile(join(root, 'marqueur.txt'), 'BOITIER-INSTANCE-CI-FICTIF-v1', { flag: 'wx' });
  await mkdir(join(root, 'profil-fictif')); await mkdir(join(root, 'profil-autre-fictif'));
  const appData = join(root, 'appdata-fictif'), dataDir = join(appData, 'BOITIER CLOUD MANAGER');
  await mkdir(appData); await mkdir(dataDir);
  const log = join(dataDir, 'demarrage.log'), vault = join(dataDir, 'google-accounts.enc');
  const sentinel = 'SENTINELLE-JOURNAL-FICTIF\n', vaultBytes = Buffer.from('COFFRE-FICTIF-NE-PAS-MODIFIER');
  await writeFile(log, sentinel, { flag: 'wx' });
  await writeFile(vault, vaultBytes, { flag: 'wx' });
  phase = 'verrou-maintenance';
  const holder = start('holder');
  await waitFor('pret-boot-holder.ok', holder);
  phase = 'demarrage-refuse';
  const denied = start('denied');
  await waitFor('journal-avant-verrou-denied.ok', denied);
  await waitFor('verrou-refuse-denied.ok', denied);
  await waitFor('signal-boot-holder.ok', holder);
  await expectExit(denied); // Le vrai code réessaie avant de quitter.
  assert.equal(await readFile(join(root, 'quit-boot-denied.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(await exists(join(root, 'when-ready-denied.ok')), false);
  assert.equal(holder.child.exitCode, null);
  const afterDenied = await readFile(log, 'utf8');
  assert.ok(afterDenied.startsWith(sentinel) && afterDenied.length > sentinel.length);
  assert.deepEqual(await readFile(vault), vaultBytes);
  phase = 'meme-appdata-autre-profil';
  const different = start('different');
  await waitFor('journal-avant-verrou-different.ok', different);
  await waitFor('verrou-obtenu-different.ok', different);
  await waitFor('when-ready-different.ok', different);
  assert.equal(holder.child.exitCode, null);
  assert.ok((await readFile(log, 'utf8')).length > afterDenied.length);
  assert.deepEqual(await readFile(vault), vaultBytes);
  await stop(different, 'different');
  await stop(holder, 'holder');
  phase = 'protocole-dossier-cooperant';
  const maintenance = start('guard-holder');
  await waitFor('pret-boot-guard-holder.ok', maintenance);
  const guardFile = join(appData, 'verrou-donnees-fictif.lock');
  const guardBefore = await readFile(guardFile), logBefore = await readFile(log);
  for (const mode of ['guard-same', 'guard-other']) {
    const candidate = start(mode);
    await waitFor(`garde-refusee-${mode}.ok`, candidate);
    await expectExit(candidate);
    assert.equal(await exists(join(root, `journal-avant-verrou-${mode}.ok`)), false);
    assert.equal(await exists(join(root, `when-ready-${mode}.ok`)), false);
    assert.deepEqual(await readFile(log), logBefore);
    assert.deepEqual(await readFile(guardFile), guardBefore);
    assert.deepEqual(await readFile(vault), vaultBytes);
    assert.equal(maintenance.child.exitCode, null);
  }
  // Une version qui n'applique pas le protocole peut toujours démarrer avec
  // un autre profil et écrire son journal dans le même AppData fictif.
  phase = 'version-fictive-non-cooperante';
  const oldVersion = start('unguarded-other');
  await waitFor('verrou-obtenu-unguarded-other.ok', oldVersion);
  await waitFor('when-ready-unguarded-other.ok', oldVersion);
  assert.ok((await readFile(log)).length > logBefore.length);
  assert.deepEqual(await readFile(guardFile), guardBefore);
  assert.deepEqual(await readFile(vault), vaultBytes);
  await stop(oldVersion, 'unguarded-other');
  await stop(maintenance, 'guard-holder');
  assert.equal(await readFile(join(root, 'garde-released-guard-holder.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(await exists(guardFile), false);
  phase = 'reprise-cooperante';
  const resumed = start('guard-other');
  await waitFor('verrou-obtenu-guard-other.ok', resumed);
  await waitFor('when-ready-guard-other.ok', resumed);
  await stop(resumed, 'guard-other');
  assert.equal(await readFile(join(root, 'garde-released-guard-other.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(await exists(guardFile), false);
  phase = 'verrou-orphelin-fictif';
  const orphan = start('guard-orphan');
  await waitFor('garde-orpheline-creee.ok', orphan);
  await expectExit(orphan, 73);
  const orphanBefore = await readFile(guardFile), logAtOrphan = await readFile(log);
  const refused = start('guard-orphan-probe');
  await waitFor('garde-refusee-guard-orphan-probe.ok', refused);
  await expectExit(refused);
  assert.deepEqual(await readFile(guardFile), orphanBefore);
  assert.deepEqual(await readFile(log), logAtOrphan);
  assert.deepEqual(await readFile(vault), vaultBytes);
  console.log('✔ Ordre boot/main isolé : journal avant refus ; profil distinct accède au même AppData fictif');
  console.log('✔ Verrou de dossier fictif : refus avant journal pour deux profils coopérants, reprise et verrou orphelin conservé');
  console.log('✔ Une version fictive non coopérante contourne ce verrou : aucune protection de BOITIER installé démontrée');
} catch {
  console.log(`::error::Étape fictive : ${phase}`);
  if (lastExit && Number.isInteger(lastExit.code)) console.log(`::error::Dernier code fictif : ${lastExit.code}`);
  process.exitCode = 1;
} finally {
  const remaining = [...children];
  const exits = remaining.map(child => new Promise(resolveExit => {
    if (child.exitCode !== null || child.signalCode !== null) resolveExit();
    else child.once('exit', resolveExit);
  }));
  for (const child of remaining) child.kill();
  await timeout(Promise.allSettled(exits)).catch(() => {});
  await rm(root, { recursive: true, force: true });
}
