// Laboratoire d'observation CI : aucun processus de l'utilisateur n'est sondé.
import assert from 'node:assert/strict';
import { fork, execFile } from 'node:child_process';
import { copyFile, lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, win32 } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const marker = 'BOITIER-OBSERVATION-FICTIVE-v1';
// La classification est volontairement limitée à une liste déjà filtrée par
// un nom connu : vide ne signifie pas absence générale de BOITIER.
function classify(records, target) {
  if (!Array.isArray(records)) return { status: 'unknown', pids: [] };
  const normalize = path => win32.normalize(path).toLowerCase();
  const pids = [];
  for (const entry of records) {
    if (!entry || !Number.isInteger(entry.ProcessId) || entry.ProcessId <= 0 || typeof entry.ExecutablePath !== 'string' || !entry.ExecutablePath) return { status: 'unknown', pids: [] };
    if (normalize(entry.ExecutablePath) === normalize(target)) pids.push(entry.ProcessId);
  }
  return { status: pids.length ? 'running' : 'no-match', pids: pids.sort((a, b) => a - b) };
}
async function checkedRoot(path) {
  const info = await lstat(path), root = await realpath(path), temp = await realpath(tmpdir());
  const norm = x => process.platform === 'win32' ? x.toLowerCase() : x;
  if (!info.isDirectory() || info.isSymbolicLink() || norm(dirname(root)) !== norm(temp) || !/^BOITIER-OBSERVATION-FICTIF-[A-Za-z0-9]{6}$/.test(basename(root)) || await readFile(join(root, 'marqueur.txt'), 'utf8') !== marker) throw new Error('Laboratoire fictif interdit');
  return root;
}
if (process.argv[2] === '--application-fictive') {
  if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw new Error('CI Windows fictive uniquement');
  await checkedRoot(process.argv[3]);
  process.on('message', message => { if (message === 'fermer-normalement') process.exit(0); });
  process.send('pret-fictif');
} else {
  const sample = 'C:\\TEST-FICTIF\\BOITIER-OBSERVE-FICTIF.exe';
  assert.deepEqual(classify([], sample), { status: 'no-match', pids: [] });
  assert.deepEqual(classify([{ ProcessId: 9, ExecutablePath: sample.toLowerCase() }], sample), { status: 'running', pids: [9] });
  assert.deepEqual(classify([{ ProcessId: 9, ExecutablePath: 'C:\\AUTRE-FICTIF\\BOITIER-OBSERVE-FICTIF.exe' }], sample), { status: 'no-match', pids: [] });
  assert.equal(classify([{ ProcessId: 9, ExecutablePath: null }], sample).status, 'unknown');
  assert.equal(classify(null, sample).status, 'unknown');
  assert.equal(classify([{ ProcessId: 0, ExecutablePath: sample }], sample).status, 'unknown');
  if (process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted') {
    const root = await mkdtemp(join(await realpath(tmpdir()), 'BOITIER-OBSERVATION-FICTIF-'));
    const children = new Set();
    try {
      await writeFile(join(root, 'marqueur.txt'), marker, { flag: 'wx' }); await checkedRoot(root);
      const executable = join(root, 'BOITIER-OBSERVE-FICTIF.exe');
      await copyFile(process.execPath, executable, 1); // COPYFILE_EXCL, copie de Node uniquement dans le labo.
      const exec = promisify(execFile);
      async function observe() {
        try {
          // Filtre CIM constant et réservé au nom de l'exécutable fictif.
          // Les résultats bruts ne sont jamais affichés ni conservés.
          const command = "$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process -Filter \"Name = 'BOITIER-OBSERVE-FICTIF.exe'\" | Select-Object ProcessId,ExecutablePath) | ConvertTo-Json -Compress";
          const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: 15000, windowsHide: true, maxBuffer: 1024 * 1024 });
          const decoded = stdout.trim() ? JSON.parse(stdout) : [];
          return classify(Array.isArray(decoded) ? decoded : [decoded], executable);
        } catch { return { status: 'unknown', pids: [] }; }
      }
      async function start() {
        const child = fork(fileURLToPath(import.meta.url), ['--application-fictive', root], { execPath: executable, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
        children.add(child);
        const ended = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (code, signal) => { children.delete(child); resolve({ code, signal }); }); });
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => { cleanup(); reject(new Error('Démarrage fictif expiré')); }, 15000);
          function cleanup() { clearTimeout(timer); child.off('message', ready); child.off('exit', exited); }
          function ready(value) { if (value === 'pret-fictif') { cleanup(); resolve(); } }
          function exited() { cleanup(); reject(new Error('Démarrage fictif échoué')); }
          child.on('message', ready); child.on('exit', exited);
        });
        return { child, ended };
      }
      async function stop(app) {
        app.child.send('fermer-normalement');
        assert.deepEqual(await app.ended, { code: 0, signal: null });
      }
      assert.equal((await observe()).status, 'no-match');
      const app = await start();
      const seen = await observe();
      assert.equal(seen.status, 'running');
      assert.ok(seen.pids.includes(app.child.pid));
      await stop(app);
      assert.equal((await observe()).status, 'no-match');
      // Début et fin entre deux instantanés : aucune détection possible avec
      // ce seul échantillonnage, alors même qu'un processus a existé.
      const before = await observe();
      const transient = await start(); await stop(transient);
      const after = await observe();
      assert.deepEqual(before, { status: 'no-match', pids: [] });
      assert.deepEqual(after, { status: 'no-match', pids: [] });
      console.log('✔ Processus fictif Windows : présent puis absent après fermeture normale');
      console.log('✔ Redémarrage bref manqué par deux instantanés : absence de correspondance ne prouve pas absence générale');
    } finally {
      await Promise.all([...children].map(child => new Promise(resolve => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        child.once('exit', resolve); if (child.connected) child.disconnect();
        setTimeout(() => { child.kill(); resolve(); }, 5000).unref();
      })));
      await rm(root, { recursive: true, force: true });
    }
  } else console.log('✔ Classification fictive : chemin différent ignoré, accès incertain refusé (observation Windows réservée à la CI)');
}
