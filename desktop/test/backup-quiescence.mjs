// Essai autonome uniquement : processus contrôlés et données inventées.
// Ni inspection des processus de l'utilisateur, ni Chromium, ni VSS, ni DPAPI.
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { fork } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot } from '../backup-prototype/memory.ts';

const marker = 'BOITIER-REPOS-LABORATOIRE-v1';
const providers = { google: 9, mega: 11, shadow: 4, terabox: 3 };
const files = [...Object.keys(providers).map(p => `${p}.enc`), 'reglages.json'].sort();
const digest = data => createHash('sha256').update(data).digest('hex');
function encrypt(plain, key) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]);
}
function decrypt(bytes, key) {
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8');
}
async function validateRoot(path) {
  const info = await lstat(path), root = await realpath(path), temp = await realpath(tmpdir());
  const norm = x => process.platform === 'win32' ? x.toLowerCase() : x;
  if (!info.isDirectory() || info.isSymbolicLink() || norm(dirname(root)) !== norm(temp) || !/^BOITIER-REPOS-FICTIF-[A-Za-z0-9]{6}$/.test(basename(root)) || await readFile(join(root, 'marqueur.txt'), 'utf8') !== marker) throw new Error('Laboratoire interdit');
  return root;
}
if (process.argv[2] === '--application-fictive') {
  const root = await validateRoot(process.argv[3]);
  process.on('message', async ({ id, action, key }) => {
    try {
      if (action === 'initialize') {
        const protector = Buffer.from(key, 'base64');
        for (const [provider, count] of Object.entries(providers)) {
          const accounts = Array.from({ length: count }, (_, i) => ({ provider, id: `${provider}-${i}`, label: `Compte fictif ${i}`, credential: `secret-fictif-${provider}-${i}` }));
          await writeFile(join(root, 'source', `${provider}.enc`), encrypt(JSON.stringify(accounts), protector), { flag: 'wx' });
        }
        protector.fill(0);
        await writeFile(join(root, 'source', 'reglages.json'), JSON.stringify({ finalized: false }));
      } else if (action === 'close-normally') {
        // Une écriture en attente est vidée à la fermeture normale simulée.
        const favorites = Object.keys(providers).map(provider => ({ provider, accountId: `${provider}-0`, itemId: `fichier-${provider}`, label: `Favori ${provider}` }));
        await writeFile(join(root, 'source', 'reglages.json'), JSON.stringify({ finalized: true, favorites, settings: { theme: 'dark', textScale: 1, downloadFolder: 'CHEMIN-FICTIF', organizeDownloads: true } }));
        process.send({ id, result: 'ok' }, () => process.exit(0)); return;
      } else if (action === 'exit') { process.send({ id, result: 'ok' }, () => process.exit(0)); return; }
      else throw new Error('Commande fictive interdite');
      process.send({ id, result: 'ok' });
    } catch (e) { process.send({ id, error: String(e) }); }
  });
} else {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'BOITIER-REPOS-FICTIF-'));
  const children = new Set(), protector = randomBytes(32);
  let epoch = 0, observationError = false;
  await writeFile(join(root, 'marqueur.txt'), marker, { flag: 'wx' }); await validateRoot(root);
  await mkdir(join(root, 'source')); await mkdir(join(root, 'copies'));
  function startFictionalApplication() {
    epoch++; // L'orchestrateur connaît uniquement les processus qu'il a lancés.
    const child = fork(fileURLToPath(import.meta.url), ['--application-fictive', root], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    children.add(child);
    const ended = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (code, signal) => { children.delete(child); resolve({ code, signal }); }); });
    let sequence = 0;
    const send = (action, key) => new Promise((resolve, reject) => {
      const id = ++sequence, timer = setTimeout(() => { cleanup(); reject(new Error('Application fictive expirée')); }, 10000);
      function cleanup() { clearTimeout(timer); child.off('message', response); child.off('exit', exited); }
      function response(message) { if (message.id !== id) return; cleanup(); message.error ? reject(new Error(message.error)) : resolve(message.result); }
      function exited() { cleanup(); reject(new Error('Application fictive arrêtée')); }
      child.on('message', response); child.on('exit', exited); child.send({ id, action, key });
    });
    return { child, ended, send };
  }
  function checkIdle(expectedEpoch) {
    if (observationError || children.size || epoch !== expectedEpoch) throw new Error('Activité ou observation incertaine');
  }
  async function inventory(dir) {
    const list = (await readdir(dir)).sort();
    if (JSON.stringify(list) !== JSON.stringify(files)) throw new Error('Inventaire fictif invalide');
    const result = {};
    for (const name of files) result[name] = digest(await readFile(join(dir, name)));
    return result;
  }
  // Les contrôles ne voient que les processus du laboratoire : pas une sonde OS.
  async function capture(name, hook = async () => {}) {
    const startEpoch = epoch; checkIdle(startEpoch);
    const source = join(root, 'source'), before = await inventory(source);
    await hook('avant-copie'); checkIdle(startEpoch);
    const copy = join(root, 'copies', name); await mkdir(copy);
    for (const file of files) {
      await writeFile(join(copy, file), await readFile(join(source, file)), { flag: 'wx' });
      await hook(`copie-${file}`); checkIdle(startEpoch);
    }
    const copied = await inventory(copy), after = await inventory(source);
    if (JSON.stringify(before) !== JSON.stringify(copied) || JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Source fictive modifiée');
    const accounts = [];
    for (const provider of Object.keys(providers)) {
      const data = JSON.parse(decrypt(await readFile(join(copy, `${provider}.enc`)), protector));
      if (data.length !== providers[provider] || data.some((item, i) => item.provider !== provider || item.id !== `${provider}-${i}` || item.credential !== `secret-fictif-${provider}-${i}`)) throw new Error('Coffre fictif invalide');
      accounts.push(...data);
    }
    const state = JSON.parse(await readFile(join(copy, 'reglages.json'), 'utf8'));
    if (state.finalized !== true || !Array.isArray(state.favorites) || state.favorites.length !== 4) throw new Error('Réglages fictifs incomplets');
    const snapshot = { version: 2, accounts, favorites: state.favorites, settings: state.settings };
    const key = createRecoveryKey(), archive = sealTestSnapshot(snapshot, key);
    const reopened = openTestSnapshot(archive, key);
    assert.deepEqual(reopened, snapshot);
    await hook('avant-publication'); checkIdle(startEpoch);
    const path = join(root, `archive-${name}.bcmtest`);
    await writeFile(path, archive, { flag: 'wx' });
    const actual = await readFile(path);
    assert.deepEqual(openTestSnapshot(actual, key), snapshot);
    assert.throws(() => openTestSnapshot(actual, createRecoveryKey()));
    const altered = Buffer.from(actual); altered[altered.length - 1] ^= 1;
    assert.throws(() => openTestSnapshot(altered, key));
    return { snapshot, path, before };
  }
  try {
    const app = startFictionalApplication();
    await app.send('initialize', protector.toString('base64'));
    const runningBefore = await inventory(join(root, 'source'));
    await assert.rejects(capture('application-ouverte'), /incertaine/);
    assert.deepEqual(await inventory(join(root, 'source')), runningBefore);
    assert.equal(app.child.exitCode, null); // Aucun arrêt forcé.
    await app.send('close-normally'); assert.deepEqual(await app.ended, { code: 0, signal: null });
    assert.notDeepEqual(await inventory(join(root, 'source')), runningBefore);
    const closedBefore = await inventory(join(root, 'source'));
    const ok = await capture('fermee');
    assert.deepEqual(await inventory(join(root, 'source')), closedBefore);
    assert.equal(ok.snapshot.accounts.length, 27); assert.equal(ok.snapshot.favorites.length, 4);
    assert.equal(ok.snapshot.settings.downloadFolder, 'CHEMIN-FICTIF');
    assert.equal((await readFile(ok.path)).includes(Buffer.from('secret-fictif')), false);
    // Reconstitution dans une cible fictive neuve et avec une autre clé locale.
    const target = join(root, 'cible-neuve'), newProtector = randomBytes(32);
    await mkdir(target);
    try {
      for (const provider of Object.keys(providers)) {
        const entries = ok.snapshot.accounts.filter(a => a.provider === provider);
        await writeFile(join(target, `${provider}.enc`), encrypt(JSON.stringify(entries), newProtector), { flag: 'wx' });
        assert.deepEqual(JSON.parse(decrypt(await readFile(join(target, `${provider}.enc`)), newProtector)), entries);
      }
      await writeFile(join(target, 'reglages.json'), JSON.stringify({ favorites: ok.snapshot.favorites, settings: ok.snapshot.settings }), { flag: 'wx' });
      const restored = JSON.parse(await readFile(join(target, 'reglages.json'), 'utf8'));
      assert.deepEqual(restored.favorites, ok.snapshot.favorites);
      assert.deepEqual(restored.settings, ok.snapshot.settings);
      assert.deepEqual(await inventory(join(root, 'source')), closedBefore);
    } finally { newProtector.fill(0); }
    // Redémarrage observé puis arrêt avant la vérification suivante : epoch le retient.
    await assert.rejects(capture('redemarrage', async phase => {
      if (phase === `copie-${files[0]}`) { const restart = startFictionalApplication(); await restart.send('exit'); await restart.ended; }
    }), /incertaine/);
    // Erreur de surveillance : refus plutôt que supposer que BOITIER est fermé.
    await assert.rejects(capture('incertain', async phase => { if (phase === 'avant-publication') observationError = true; }), /incertaine/);
    observationError = false;
    await assert.rejects(capture('modification', async phase => {
      if (phase === `copie-${files[0]}`) await writeFile(join(root, 'source', 'reglages.json'), 'modification-fictive');
    }), /modifiée/);
    assert.equal(await readFile(join(root, 'source', 'reglages.json'), 'utf8'), 'modification-fictive');
    const top = await readdir(root);
    assert.ok(!top.some(n => ['archive-application-ouverte.bcmtest', 'archive-redemarrage.bcmtest', 'archive-incertain.bcmtest', 'archive-modification.bcmtest'].includes(n)));
    console.log('✔ Repos fictif : arrêt normal, copie isolée, archive relue et cible neuve (27 comptes, 4 favoris)');
    console.log('✔ Ouverture, redémarrage connu, incertitude et modification détectés ; aucune source réparée');
    console.log('✔ Surveillance limitée aux processus lancés par ce test : ni détection Windows générale, ni VSS, ni Chromium/DPAPI');
  } finally {
    await Promise.all([...children].map(child => new Promise(resolve => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once('exit', resolve); if (child.connected) child.disconnect();
      setTimeout(() => { child.kill(); resolve(); }, 5000).unref();
    })));
    protector.fill(0); await rm(root, { recursive: true, force: true });
  }
}
