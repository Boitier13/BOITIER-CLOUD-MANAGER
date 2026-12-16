// Lance uniquement l'essai Electron fictif sur le runner Windows hébergé.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw new Error('Runner Windows fictif obligatoire.');
const root = await mkdtemp(join(tmpdir(), 'BOITIER-STORE-FICTIF-'));
let child;
try {
  await writeFile(join(root, 'marqueur.txt'), 'BOITIER-STORE-CI-FICTIF-v1', { flag: 'wx' });
  const exe = resolve('node_modules/electron/dist/electron.exe');
  const test = resolve('desktop/backup-prototype/windows/dist/guarded-store-test.cjs');
  child = spawn(exe, [test, root], { stdio: 'ignore', windowsHide: true });
  const result = await new Promise((resolveExit, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('Store fictif expiré.')); }, 90000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', (code, signal) => { clearTimeout(timer); resolveExit({ code, signal }); });
  });
  if (result.code !== 0 || result.signal !== null) console.log(`::error::Code du scénario fictif : ${Number.isInteger(result.code) ? result.code : 'interrompu'}`);
  assert.deepEqual(result, { code: 0, signal: null });
  assert.equal(await readFile(join(root, 'verification-store.ok'), 'utf8'), 'OK-FICTIF');
  console.log('✔ Chromium fictif : le vrai Store réécrit l’état invalide sans contrôle ; garde de fixture bloque sans écriture');
  console.log('✔ Fixture connue chargée : 27 comptes et 4 favoris ; contrôle non utilisable pour des données réelles');
  console.log('✔ Premier lancement fictif confirmé et état initial exact relancé ; variantes susceptibles de perdre leurs réglages refusées');
  console.log('✔ Store modifié en mémoire et gardé : réglages fictifs sans compte conservés après relancement, anomalies refusées');
} finally {
  if (child && child.exitCode === null && child.signalCode === null) child.kill();
  await rm(root, { recursive: true, force: true });
}
