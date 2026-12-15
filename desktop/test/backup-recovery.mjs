/** Test fermé : processus interrompus et relancés, fichiers et clés fictifs. */
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault } from '../google/vault.ts';
import { MegaVault } from '../mega/store.ts';
import { ShadowVault } from '../shadow/vault.ts';
import { TeraBoxVault } from '../terabox/vault.ts';
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot } from '../backup-prototype/memory.ts';

const NAMES = ['google-accounts.enc', 'mega-sessions.enc', 'shadow-accounts.enc', 'terabox-accounts.enc'];
const marker = 'BOITIER-REPRISE-UNIQUEMENT-FICTIVE-v1';
const fakeTime = '2024-01-01T00:00:00.000Z';
const expected = {
  google: { version: 1, accounts: Array.from({ length: 9 }, (_, i) => ({ id: `g-fictif-${i}`, name: `Google fictif ${i}`, email: `g${i}@example.invalid`, usedBytes: 0, quotaBytes: 0, status: 'connected', createdAt: fakeTime, tokens: { accessToken: `fictif-acces-${i}`, expiresAt: 1800000000000, refreshToken: `fictif-refresh-${i}` } })) },
  mega: Array.from({ length: 11 }, (_, i) => ({ id: `m-fictif-${i}`, email: `m${i}@example.invalid`, name: `MEGA fictif ${i}`, session: { key: `fictif-cle-${i}`, sid: `fictif-sid-${i}`, name: `MEGA fictif ${i}`, user: `fictif-${i}` }, addedAt: fakeTime })),
  shadow: Array.from({ length: 4 }, (_, i) => ({ id: `s-fictif-${i}`, name: `Shadow fictif ${i}`, username: `fictif-${i}`, url: `https://example.invalid/${i}`, token: `fictif-jeton-${i}`, usedBytes: 0, quotaBytes: 0 })),
  terabox: Array.from({ length: 3 }, (_, i) => ({ id: `terabox-${10000 + i}`, name: `TeraBox fictif ${i}`, session: `fictif-session-${i}`, usedBytes: 0, quotaBytes: 0 })),
};
const jsonEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function fakeSystem(key) {
  return {
    protect(text) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
      return Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
    },
    unprotect(buf) {
      try { const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12)); decipher.setAuthTag(buf.subarray(-16)); return Buffer.concat([decipher.update(buf.subarray(12, -16)), decipher.final()]).toString('utf8'); }
      catch { return null; }
    },
  };
}
function vaults(dir, sys) {
  return [new Vault(dir, sys.protect, sys.unprotect), new MegaVault(dir, sys.protect, sys.unprotect), new ShadowVault(dir, sys.protect, sys.unprotect), new TeraBoxVault(dir, sys.protect, sys.unprotect)];
}
async function writeOne(v, index, data = expected) {
  if (index === 0) await v[0].update((draft) => { draft.accounts = data.google.accounts; });
  else if (index === 1) await v[1].write(data.mega);
  else if (index === 2) await v[2].change(() => data.shadow);
  else await v[3].change(() => data.terabox);
}
function toSnapshot(data) {
  return {
    version: 1,
    accounts: [['google', data.google.accounts], ['mega', data.mega], ['shadow', data.shadow], ['terabox', data.terabox]].flatMap(([provider, accounts]) => accounts.map(a => ({ provider, id: a.id, label: a.name, credential: JSON.stringify(a) }))),
    settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', organizeDownloads: true },
  };
}
function fromSnapshot(value) {
  if (!jsonEqual(value, toSnapshot(expected))) throw new Error('Archive non fictive ou incomplète');
  const data = { google: { version: 1, accounts: [] }, mega: [], shadow: [], terabox: [] };
  for (const entry of value.accounts) {
    const account = JSON.parse(entry.credential);
    if (entry.provider === 'google') data.google.accounts.push(account);
    else data[entry.provider].push(account);
  }
  return data;
}
async function strictRead(dir, sys, owned = false) {
  const rootInfo = await lstat(dir);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('Dossier fictif invalide');
  const wanted = [expected.google, { version: 1, accounts: expected.mega }, expected.shadow, expected.terabox];
  const entries = await readdir(dir);
  const allowed = [...NAMES, ...NAMES.slice(0, 3).map(name => `${name}.bak`), ...(owned ? ['proprietaire-fictif.json'] : [])];
  if (entries.some(name => !allowed.includes(name))) throw new Error('Fichier fictif inattendu');
  const decoded = [];
  for (let i = 0; i < NAMES.length; i++) {
    const path = join(dir, NAMES[i]), info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size === 0 || info.size > 2097152) throw new Error('Coffre fictif invalide');
    const plain = sys.unprotect(await readFile(path));
    if (!plain) throw new Error('Contenu fictif invalide');
    const parsed = JSON.parse(plain);
    if (!jsonEqual(parsed, wanted[i])) throw new Error('Contenu fictif invalide');
    decoded.push(parsed);
    const backup = `${NAMES[i]}.bak`;
    if (entries.includes(backup)) {
      const infoBackup = await lstat(join(dir, backup));
      if (!infoBackup.isFile() || infoBackup.isSymbolicLink() || infoBackup.size !== info.size || !(await readFile(join(dir, backup))).equals(await readFile(path))) throw new Error('Copie fictive invalide');
    }
  }
  return { google: decoded[0], mega: decoded[1].accounts, shadow: decoded[2], terabox: decoded[3] };
}
async function inventory(dir) {
  try { const files = (await readdir(dir)).sort(); return await Promise.all(files.map(async name => [name, (await readFile(join(dir, name))).toString('base64')])); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
async function checkedRoot(input) {
  const stat = await lstat(input), root = await realpath(input), tmp = await realpath(tmpdir());
  const same = process.platform === 'win32' ? dirname(root).toLowerCase() === tmp.toLowerCase() : dirname(root) === tmp;
  if (!stat.isDirectory() || stat.isSymbolicLink() || !same || !/^BOITIER-REPRISE-FICTIVE-[A-Za-z0-9]{6}$/.test(basename(root)) || await readFile(join(root, 'marqueur.txt'), 'utf8') !== marker) throw new Error('Laboratoire non autorisé');
  return root;
}
function checkpoint(selected, current) { if (selected === current) process.exit(73); }

/** Relance dans un nouveau processus ; ne reprend pas de dossier partiel. */
async function worker(input, selected, badKey) {
  const root = await checkedRoot(input);
  const key = Buffer.from(await readFile(join(root, 'cle-systeme-fictive.txt'), 'utf8'), 'hex');
  if (key.length !== 32) throw new Error('Clé fictive invalide');
  const sys = fakeSystem(key);
  const recoveryKey = badKey ? createRecoveryKey() : await readFile(join(root, 'cle-archive-fictive.txt'), 'utf8');
  try {
    const archive = await readFile(join(root, 'archive-fictive.bin'));
    const restored = fromSnapshot(openTestSnapshot(archive, recoveryKey));
    checkpoint(selected, 'archive');
    const target = join(root, 'cible');
    let exists = false;
    try { await lstat(target); exists = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (exists) { await strictRead(target, sys); return; } // Pas d'écriture en cas de répétition.
    const stage = await mkdtemp(join(root, 'preparation-'));
    const v = vaults(stage, sys);
    for (let i = 0; i < 4; i++) {
      await writeOne(v, i, restored);
      if (i === 0) {
        checkpoint(selected, 'premier-coffre');
        if (selected === 'fichier-temporaire') {
          await writeFile(join(stage, 'mega-sessions.enc.tmp'), 'ecriture-incomplete-fictive', { flag: 'wx' });
          process.exit(73);
        }
      }
    }
    checkpoint(selected, 'quatre-coffres');
    await strictRead(stage, sys);
    checkpoint(selected, 'verification');
    // Contexte de test mono-processus : aucun concurrent ni crash machine simulé.
    await rename(stage, target);
    checkpoint(selected, 'publication');
  } finally { key.fill(0); }
}

/**
 * Exclusivité entre participants coopérants du laboratoire uniquement.
 * Un verrou laissé par une sortie brutale n'est jamais supprimé par une reprise.
 */
async function lockedWorker(input, mode) {
  const root = await checkedRoot(input), lock = join(root, 'verrou-fictif.lock');
  let handle;
  try { handle = await open(lock, 'wx', 0o600); }
  catch (e) { if (e.code === 'EEXIST') return 'busy'; throw e; }
  const token = randomBytes(32).toString('hex');
  let initialized = false;
  try {
    try { await handle.writeFile(token); await handle.sync(); initialized = true; }
    finally { await handle.close(); }
    if (mode === 'abrupt') process.exit(73); // Laisse le verrou comme preuve d'incertitude.
    if (mode === 'hold') {
      if (!process.send) throw new Error('Coordination fictive indisponible');
      process.send({ event: 'verrou-acquis' });
      const [message] = await once(process, 'message');
      if (message !== 'continuer') throw new Error('Coordination fictive invalide');
    }
    const key = Buffer.from(await readFile(join(root, 'cle-systeme-fictive.txt'), 'utf8'), 'hex');
    if (key.length !== 32) throw new Error('Clé fictive invalide');
    try {
      const sys = fakeSystem(key), source = join(root, 'source'), target = join(root, 'cible');
      const sourceBefore = await inventory(source);
      await strictRead(source, sys);
      const archive = await readFile(join(root, 'archive-fictive.bin'));
      const recoveryKey = await readFile(join(root, 'cle-archive-fictive.txt'), 'utf8');
      const opened = openTestSnapshot(archive, recoveryKey), restored = fromSnapshot(opened);
      const ownerText = JSON.stringify({ version: 1, digest: createHash('sha256').update(archive).digest('hex') });
      const stateText = JSON.stringify(opened.settings), stateFile = join(root, 'stockage-cible-fictif.json');
      const stateValue = async () => {
        try { const info = await lstat(stateFile); if (!info.isFile() || info.isSymbolicLink() || info.size > 4096) throw new Error('Stockage fictif invalide'); return await readFile(stateFile, 'utf8'); }
        catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      };
      const verifyTarget = async () => {
        const dirInfo = await lstat(target);
        if (!dirInfo.isDirectory() || dirInfo.isSymbolicLink()) throw new Error('Cible fictive invalide');
        const mark = join(target, 'proprietaire-fictif.json'), info = await lstat(mark);
        if (!info.isFile() || info.isSymbolicLink() || info.size > 1024 || await readFile(mark, 'utf8') !== ownerText) throw new Error('Cible fictive étrangère');
        await strictRead(target, sys, true);
      };
      let targetExists = false;
      try { await lstat(target); targetExists = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const previousState = await stateValue();
      if (previousState !== null && previousState !== stateText) throw new Error('Stockage fictif occupé');
      if (!targetExists && previousState !== null) throw new Error('Cible fictive absente');
      if (targetExists) {
        await verifyTarget(); // Ne jamais réparer ni remplacer une cible inconnue.
      } else {
        const staging = await mkdtemp(join(root, 'preparation-verrouillee-'));
        const v = vaults(staging, sys);
        for (let i = 0; i < 4; i++) {
          await writeOne(v, i, restored);
          if (i === 0 && mode === 'partial') {
            await writeFile(join(staging, 'mega-sessions.enc.tmp'), 'incomplet-fictif', { flag: 'wx' });
            return 'partial'; // Le dossier partiel est conservé, pas réutilisé.
          }
        }
        await strictRead(staging, sys);
        await writeFile(join(staging, 'proprietaire-fictif.json'), ownerText, { flag: 'wx', mode: 0o600 });
        await strictRead(staging, sys, true);
        await rename(staging, target); // Exclusivité uniquement entre nos participants coopérants.
        if (mode === 'apres-publication') process.exit(73);
      }
      if (previousState === null) await writeFile(stateFile, stateText, { flag: 'wx', mode: 0o600 });
      if (await stateValue() !== stateText) throw new Error('Stockage fictif illisible');
      await verifyTarget();
      if (!jsonEqual(sourceBefore, await inventory(source))) throw new Error('Source fictive modifiée');
      return 'success';
    } finally { key.fill(0); }
  } finally {
    // Aucun autre participant du test ne déplace ou ne remplace ce verrou.
    // Une sortie brutale saute ce bloc : verrou conservé pour examen.
    if (initialized && await readFile(lock, 'utf8').catch(() => null) === token) await rm(lock);
  }
}

function deadline(promise, milliseconds = 30000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Essai fictif expiré')), milliseconds); })]).finally(() => clearTimeout(timer));
}
async function concurrencyScenarios() {
  const start = (root, mode) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--locked-worker', root, mode], { timeout: 30000, stdio: 'pipe', windowsHide: true });
  // Interruption dans un coffre : nouvelle préparation, aucune suppression de l'ancienne.
  {
    const lab = await exercise();
    try {
      assert.equal(start(lab.root, 'partial').status, 76);
      const partials = (await readdir(lab.root)).filter(name => name.startsWith('preparation-verrouillee-'));
      assert.equal(partials.length, 1);
      const before = await inventory(join(lab.root, partials[0]));
      assert.ok(before.some(([name]) => name === 'mega-sessions.enc.tmp'));
      assert.equal(await inventory(join(lab.root, 'cible')), null);
      assert.equal(start(lab.root, 'normal').status, 0);
      assert.deepEqual(await inventory(join(lab.root, partials[0])), before);
      const targetBefore = await inventory(join(lab.root, 'cible'));
      assert.ok(targetBefore);
      const stateBefore = await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8');
      assert.deepEqual(JSON.parse(stateBefore), toSnapshot(expected).settings);
      assert.equal(start(lab.root, 'normal').status, 0);
      assert.deepEqual(await inventory(join(lab.root, 'cible')), targetBefore);
      assert.equal(await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8'), stateBefore);
      assert.deepEqual(await inventory(lab.source), lab.sourceBefore);
    } finally { await rm(lab.root, { recursive: true, force: true }); }
  }
  // Deux processus vraiment simultanés ; le premier garde le verrou pendant le second.
  {
    const lab = await exercise();
    let first;
    try {
      first = fork(fileURLToPath(import.meta.url), ['--locked-worker', lab.root, 'hold'], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
      const exit = once(first, 'exit');
      const [message] = await deadline(once(first, 'message'));
      assert.deepEqual(message, { event: 'verrou-acquis' });
      const before = (await readdir(lab.root)).sort();
      assert.equal(start(lab.root, 'normal').status, 75);
      assert.deepEqual((await readdir(lab.root)).sort(), before);
      assert.equal(await inventory(join(lab.root, 'cible')), null);
      first.send('continuer');
      const [code] = await deadline(exit); assert.equal(code, 0);
      const target = await inventory(join(lab.root, 'cible')); assert.ok(target);
      const stateBefore = await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8');
      assert.deepEqual(JSON.parse(stateBefore), toSnapshot(expected).settings);
      assert.equal(start(lab.root, 'normal').status, 0);
      assert.deepEqual(await inventory(join(lab.root, 'cible')), target);
      assert.equal(await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8'), stateBefore);
      assert.deepEqual(await inventory(lab.source), lab.sourceBefore);
    } finally {
      if (first && first.exitCode === null && first.signalCode === null) { const exited = once(first, 'exit'); first.kill(); await deadline(exited).catch(() => {}); }
      await rm(lab.root, { recursive: true, force: true });
    }
  }
  // Verrou orphelin après arrêt brutal : on conserve et on bloque, pas de forçage.
  for (const mode of ['abrupt', 'apres-publication']) {
    const lab = await exercise();
    try {
      assert.equal(start(lab.root, mode).status, 73);
      const lockBefore = await readFile(join(lab.root, 'verrou-fictif.lock'), 'utf8');
      const targetBefore = await inventory(join(lab.root, 'cible'));
      const stateBefore = await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; });
      assert.equal(start(lab.root, 'normal').status, 75);
      assert.equal(await readFile(join(lab.root, 'verrou-fictif.lock'), 'utf8'), lockBefore);
      assert.deepEqual(await inventory(join(lab.root, 'cible')), targetBefore);
      assert.equal(await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; }), stateBefore);
      assert.deepEqual(await inventory(lab.source), lab.sourceBefore);
    } finally { await rm(lab.root, { recursive: true, force: true }); }
  }
  // Cibles préexistantes inconnues : aucun écrasement.
  for (const occupied of ['coffres', 'coffres-incomplets', 'dossier-vide', 'stockage', 'stockage-identique']) {
    const lab = await exercise();
    try {
      const isVault = occupied === 'coffres' || occupied === 'coffres-incomplets' || occupied === 'dossier-vide';
      if (isVault) {
        await mkdir(join(lab.root, 'cible'));
        if (occupied === 'coffres') await writeFile(join(lab.root, 'cible', 'sentinelle-fictive.txt'), 'intact');
        if (occupied === 'coffres-incomplets') await writeFile(join(lab.root, 'cible', 'google-accounts.enc.tmp'), 'incomplet-fictif');
      } else await writeFile(join(lab.root, 'stockage-cible-fictif.json'), occupied === 'stockage' ? 'sentinelle-fictive' : JSON.stringify(toSnapshot(expected).settings));
      const before = isVault ? await inventory(join(lab.root, 'cible')) : await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8');
      assert.equal(start(lab.root, 'normal').status, 1);
      assert.deepEqual(isVault ? await inventory(join(lab.root, 'cible')) : await readFile(join(lab.root, 'stockage-cible-fictif.json'), 'utf8'), before, occupied);
      assert.deepEqual(await inventory(lab.source), lab.sourceBefore);
    } finally { await rm(lab.root, { recursive: true, force: true }); }
  }
  console.log('✔ Préparation incomplète conservée ; reprise fictive dans un nouveau dossier');
  console.log('✔ Deux processus concurrents : un seul participant actif ; verrou orphelin conservé et refusé');
}

async function exercise() {
  const root = await mkdtemp(join(tmpdir(), 'BOITIER-REPRISE-FICTIVE-'));
  try {
    await writeFile(join(root, 'marqueur.txt'), marker, { flag: 'wx' });
    const systemKey = randomBytes(32), sys = fakeSystem(systemKey), key = createRecoveryKey();
    await writeFile(join(root, 'cle-systeme-fictive.txt'), systemKey.toString('hex'), { flag: 'wx', mode: 0o600 });
    await writeFile(join(root, 'cle-archive-fictive.txt'), key, { flag: 'wx', mode: 0o600 });
    const source = join(root, 'source'); await mkdir(source);
    const v = vaults(source, sys);
    for (let i = 0; i < 4; i++) await writeOne(v, i);
    const sourceData = await strictRead(source, sys);
    const sourceBefore = await inventory(source);
    // Le contenu de l'archive est strictement fictif : aucun autre contenu accepté.
    const archive = sealTestSnapshot(toSnapshot(sourceData), key);
    await writeFile(join(root, 'archive-fictive.bin'), archive, { flag: 'wx', mode: 0o600 });
    systemKey.fill(0);
    const start = (stage, wrong = false) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', root, stage, wrong ? 'wrong' : 'correct'], { timeout: 30000, stdio: 'pipe', windowsHide: true });
    return { root, source, sourceBefore, archive, start };
  } catch (e) { await rm(root, { recursive: true, force: true }); throw e; }
}
async function run() {
  for (const stage of ['archive', 'premier-coffre', 'fichier-temporaire', 'quatre-coffres', 'verification', 'publication']) {
    const lab = await exercise();
    try {
      const interrupted = lab.start(stage);
      assert.equal(interrupted.status, 73, `interruption ${stage}`);
      if (stage === 'fichier-temporaire') {
        const interruptedAgain = lab.start('premier-coffre');
        assert.equal(interruptedAgain.status, 73, 'deuxième interruption');
      }
      const abandoned = (await readdir(lab.root)).filter(name => name.startsWith('preparation-'));
      if (stage === 'fichier-temporaire') assert.equal(abandoned.length, 2);
      const abandonedBefore = await Promise.all(abandoned.map(name => inventory(join(lab.root, name))));
      const beforeRetry = await inventory(join(lab.root, 'cible'));
      if (stage === 'publication') assert.ok(beforeRetry); else assert.equal(beforeRetry, null);
      const resumed = lab.start('aucune'); assert.equal(resumed.status, 0, `reprise ${stage}`);
      const first = await inventory(join(lab.root, 'cible')); assert.ok(first);
      if (stage === 'publication') assert.deepEqual(first, beforeRetry);
      const repeated = lab.start('aucune'); assert.equal(repeated.status, 0, `deuxième reprise ${stage}`);
      assert.deepEqual(await inventory(join(lab.root, 'cible')), first);
      assert.deepEqual(await inventory(lab.source), lab.sourceBefore);
      assert.deepEqual(await Promise.all(abandoned.map(name => inventory(join(lab.root, name)))), abandonedBefore);
    } finally { await rm(lab.root, { recursive: true, force: true }); }
  }
  for (const scenario of ['cle-incorrecte', 'archive-tronquee', 'archive-modifiee', 'cible-occupee', 'cible-incomplete', 'cible-avec-fichier-inattendu']) {
    const lab = await exercise();
    try {
      const target = join(lab.root, 'cible');
      if (scenario === 'archive-tronquee') await writeFile(join(lab.root, 'archive-fictive.bin'), lab.archive.subarray(0, 15));
      if (scenario === 'archive-modifiee') { const damaged = Buffer.from(lab.archive); damaged[damaged.length - 1] ^= 1; await writeFile(join(lab.root, 'archive-fictive.bin'), damaged); }
      if (scenario === 'cible-occupee' || scenario === 'cible-incomplete') {
        await mkdir(target); await writeFile(join(target, 'sentinelle-fictive.txt'), 'intact', { flag: 'wx' });
        if (scenario === 'cible-incomplete') await writeFile(join(target, NAMES[0]), 'incomplet-fictif', { flag: 'wx' });
      }
      if (scenario === 'cible-avec-fichier-inattendu') {
        assert.equal(lab.start('aucune').status, 0);
        await writeFile(join(target, 'sentinelle-fictive.txt'), 'intact', { flag: 'wx' });
      }
      const targetBefore = await inventory(target);
      const rejected = lab.start('aucune', scenario === 'cle-incorrecte');
      assert.equal(rejected.status, 1, `refus ${scenario}`);
      assert.deepEqual(await inventory(target), targetBefore, scenario);
      assert.deepEqual(await inventory(lab.source), lab.sourceBefore, scenario);
    } finally { await rm(lab.root, { recursive: true, force: true }); }
  }
  console.log('✔ Reprise fictive : six points d’interruption de processus, relance et répétition sans écrasement');
  console.log('✔ Archive tronquée ou modifiée, mauvaise clé, cible occupée ou incomplète : refus et fichiers préservés');
  await concurrencyScenarios();
}
if (process.argv[2] === '--locked-worker') {
  try { const result = await lockedWorker(process.argv[3], process.argv[4]); process.exitCode = result === 'busy' ? 75 : result === 'partial' ? 76 : 0; }
  catch { process.exitCode = 1; }
} else if (process.argv[2] === '--worker') {
  try { await worker(process.argv[3], process.argv[4], process.argv[5] === 'wrong'); }
  catch { process.exitCode = 1; } // Aucun contenu de coffre ni clé dans les journaux.
} else await run();
