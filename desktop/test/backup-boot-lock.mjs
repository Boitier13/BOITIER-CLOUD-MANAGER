/** Test simulé du bundle CI : uniquement chemins fictifs et pont Electron factice. */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const code = await readFile(new URL('../backup-prototype/windows/dist/boot-lock-test.cjs', import.meta.url), 'utf8');
const root = await mkdtemp(join(tmpdir(), 'BOITIER-INSTANCE-FICTIF-'));
const realRequire = createRequire(import.meta.url);
try {
  await writeFile(join(root, 'marqueur.txt'), 'BOITIER-INSTANCE-CI-FICTIF-v1', { flag: 'wx' });
  await mkdir(join(root, 'profil-fictif')); await mkdir(join(root, 'profil-autre-fictif'));
  const appData = join(root, 'appdata-fictif'), data = join(appData, 'BOITIER CLOUD MANAGER');
  await mkdir(appData); await mkdir(data);
  const log = join(data, 'demarrage.log');
  await writeFile(log, 'SENTINELLE-JOURNAL-FICTIF\n', { flag: 'wx' });
  let lockCalls = 0, exitCode = null;
  const app = {
    setName() {}, setPath() {}, disableHardwareAcceleration() {}, on() {},
    setAppUserModelId() {}, getVersion: () => '0.0-fictif', isPackaged: false,
    requestSingleInstanceLock() { lockCalls++; return false; },
    exit(code) { exitCode = code; },
  };
  const fakeProcess = {
    argv: ['node', 'test-fictif', 'denied', root], platform: 'win32',
    env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' },
    versions: { electron: 'fictif' }, on() {},
  };
  const fakeRequire = name => {
    if (name === 'electron') return { app };
    if (!['node:crypto', 'node:fs', 'node:os', 'node:path'].includes(name)) throw new Error(`Import interdit : ${name}`);
    return realRequire(name);
  };
  const fakeTimer = (fn, delay) => {
    if (delay !== 60000) queueMicrotask(fn);
    return { unref() {} };
  };
  runInNewContext(code, { require: fakeRequire, process: fakeProcess, __dirname: root, Buffer, performance, setTimeout: fakeTimer, clearTimeout, console });
  for (let i = 0; i < 100 && exitCode === null; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(exitCode, 0);
  assert.equal(lockCalls, 6);
  assert.equal(await readFile(join(root, 'journal-avant-verrou-denied.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(await readFile(join(root, 'verrou-refuse-denied.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(await readFile(join(root, 'quit-boot-denied.ok'), 'utf8'), 'OK-FICTIF');
  const afterDenied = await readFile(log, 'utf8');
  assert.match(afterDenied, /^SENTINELLE-JOURNAL-FICTIF\n.+/s);
  let otherExit = null, otherLocks = 0;
  const otherApp = {
    ...app,
    requestSingleInstanceLock() { otherLocks++; return true; },
    hasSingleInstanceLock: () => true, releaseSingleInstanceLock() {},
    exit(code) { otherExit = code; },
  };
  const otherRequire = name => name === 'electron' ? { app: otherApp } : fakeRequire(name);
  const otherProcess = { ...fakeProcess, argv: ['node', 'test-fictif', 'different', root] };
  runInNewContext(code, { require: otherRequire, process: otherProcess, __dirname: root, Buffer, performance, setTimeout: fakeTimer, clearTimeout, console });
  for (let i = 0; i < 100; i++) {
    try { if (await readFile(join(root, 'when-ready-different.ok'), 'utf8') === 'OK-FICTIF') break; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(otherLocks, 1);
  assert.equal(await readFile(join(root, 'verrou-obtenu-different.ok'), 'utf8'), 'OK-FICTIF');
  assert.equal(await readFile(join(root, 'when-ready-different.ok'), 'utf8'), 'OK-FICTIF');
  assert.ok((await readFile(log, 'utf8')).length > afterDenied.length);
  await writeFile(join(root, 'stop-boot-different.ok'), 'FIN-FICTIVE', { flag: 'wx' });
  for (let i = 0; i < 100 && otherExit === null; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(otherExit, 0);
  console.log('✔ Démarrage réel isolé avec Electron simulé : journal avant refus et accès avec profil distinct');
} finally { await rm(root, { recursive: true, force: true }); }
