// Modèle de publication coopérative, limité à des fichiers fictifs temporaires.
// Ce n'est ni une sauvegarde réelle, ni un protocole prêt pour la production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fork } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, writeFile, unlink, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const marker = 'BOITIER-GENERATIONS-FICTIVES-v1';
const files = ['google.json', 'mega.json', 'reglages.json', 'shadow.json', 'terabox.json'];
const digest = data => createHash('sha256').update(data).digest('hex');
function contents(version) {
  const result = {};
  for (const [name, count] of [['google', 9], ['mega', 11], ['shadow', 4], ['terabox', 3]]) {
    result[`${name}.json`] = JSON.stringify({ generation: version, ids: Array.from({ length: count }, (_, i) => `${name}-${i}`) });
  }
  result['reglages.json'] = JSON.stringify({ generation: version, favorites: ['google-0', 'mega-0', 'shadow-0', 'terabox-0'] });
  return result;
}
async function validateRoot(root) {
  const info = await lstat(root), real = await realpath(root), temp = await realpath(tmpdir());
  const norm = s => process.platform === 'win32' ? s.toLowerCase() : s;
  if (!info.isDirectory() || info.isSymbolicLink() || norm(dirname(real)) !== norm(temp) || !/^BOITIER-GENERATION-FICTIF-[A-Za-z0-9]{6}$/.test(basename(real)) || await readFile(join(real, 'marqueur.txt'), 'utf8') !== marker) throw new Error('Laboratoire interdit');
  return real;
}
// Le lecteur ne suit qu'un pointeur, puis charge des fichiers annoncés immuables.
async function readGeneration(root, afterManifest = async () => {}) {
  const manifest = JSON.parse(await readFile(join(root, 'courante.json'), 'utf8'));
  if (!/^generation-[12]$/.test(manifest.generation) || JSON.stringify(Object.keys(manifest.hashes).sort()) !== JSON.stringify(files)) throw new Error('Manifeste invalide');
  await afterManifest();
  const found = {};
  for (const name of files) {
    const bytes = await readFile(join(root, manifest.generation, name));
    if (digest(bytes) !== manifest.hashes[name]) throw new Error('Empreinte invalide');
    found[name] = JSON.parse(bytes);
    if (found[name].generation !== manifest.generation) throw new Error('Générations mélangées');
  }
  const ids = files.filter(n => n !== 'reglages.json').flatMap(n => found[n].ids);
  if (ids.length !== 27 || new Set(ids).size !== 27 || found['reglages.json'].favorites.length !== 4 || !found['reglages.json'].favorites.every(id => ids.includes(id))) throw new Error('Références fictives invalides');
  return manifest.generation;
}
async function createInitial(root) {
  const generation = 'generation-1', data = contents(generation), hashes = {};
  await mkdir(join(root, generation));
  for (const name of files) { await writeFile(join(root, generation, name), data[name], { flag: 'wx' }); hashes[name] = digest(data[name]); }
  await writeFile(join(root, 'courante.json'), JSON.stringify({ generation, hashes }), { flag: 'wx' });
}
if (process.argv[2] === '--ecrivain-fictif') {
  const root = await validateRoot(process.argv[3]);
  const generation = 'generation-2', data = contents(generation), hashes = {};
  let lock = false, nextFile = 0, stage = 'initial';
  process.on('message', async ({ id, action }) => {
    try {
      if (action === 'lock') {
        try { await writeFile(join(root, 'verrou.lock'), 'detenteur-fictif', { flag: 'wx' }); lock = true; stage = 'locked'; }
        catch (e) { if (e.code === 'EEXIST') { process.send({ id, result: 'occupied' }); return; } throw e; }
      } else if (action === 'begin' && lock && stage === 'locked') {
        await mkdir(join(root, 'preparation-2')); stage = 'writing';
      } else if (action === 'write' && lock && stage === 'writing' && nextFile < files.length) {
        const name = files[nextFile++]; await writeFile(join(root, 'preparation-2', name), data[name], { flag: 'wx' }); hashes[name] = digest(data[name]);
      } else if (action === 'prepare' && lock && stage === 'writing' && nextFile === files.length) {
        await rename(join(root, 'preparation-2'), join(root, generation));
        await writeFile(join(root, 'pointeur-preparation.json'), JSON.stringify({ generation, hashes }), { flag: 'wx' }); stage = 'prepared';
      } else if (action === 'publish' && lock && stage === 'prepared') {
        await rename(join(root, 'pointeur-preparation.json'), join(root, 'courante.json')); stage = 'published';
      } else if (action === 'release' && lock && stage === 'published') {
        await unlink(join(root, 'verrou.lock')); lock = false; stage = 'released';
      } else if (action === 'exit-unclean') {
        process.send({ id, result: 'exit' }, () => process.exit(71)); return;
      } else throw new Error('Étape fictive interdite');
      process.send({ id, result: 'ok' });
    } catch (e) { process.send({ id, error: String(e) }); }
  });
} else {
  const roots = [], children = new Set();
  async function setup() {
    const root = await mkdtemp(join(await realpath(tmpdir()), 'BOITIER-GENERATION-FICTIF-'));
    roots.push(root); await writeFile(join(root, 'marqueur.txt'), marker, { flag: 'wx' }); await validateRoot(root); await createInitial(root); return root;
  }
  function start(root) {
    const child = fork(fileURLToPath(import.meta.url), ['--ecrivain-fictif', root], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    children.add(child); child.on('exit', () => children.delete(child));
    let sequence = 0;
    const send = action => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { cleanup(); reject(new Error('Écrivain fictif expiré')); }, 10000);
      function cleanup() { clearTimeout(timer); child.off('message', response); child.off('exit', exited); }
      function exited() { cleanup(); reject(new Error('Écrivain fictif arrêté')); }
      function response(message) { if (message.id !== id) return; cleanup(); message.error ? reject(new Error(message.error)) : resolve(message.result); }
      child.on('message', response); child.on('exit', exited); child.send({ id, action });
    });
    return { child, send };
  }
  const steps = ['begin', ...files.map(() => 'write'), 'prepare', 'publish'];
  try {
    const root = await setup(), first = start(root), rival = start(root);
    assert.equal(await first.send('lock'), 'ok');
    assert.equal(await rival.send('lock'), 'occupied');
    for (const step of steps) {
      assert.equal(await readGeneration(root), 'generation-1');
      if (step === 'publish') {
        // Le lecteur a déjà pris l'ancien pointeur quand l'écrivain publie.
        assert.equal(await readGeneration(root, () => first.send('publish')), 'generation-1');
      } else await first.send(step);
      assert.equal(await readGeneration(root), step === 'publish' ? 'generation-2' : 'generation-1');
    }
    assert.equal(await readGeneration(root), 'generation-2');
    assert.equal((await readdir(join(root, 'generation-1'))).length, 5); // ancienne génération conservée
    await first.send('release');
    assert.equal(await rival.send('lock'), 'ok');
    // Le rival libère rien : sortie sans nettoyage, verrou conservé.
    await rival.send('exit-unclean');
    const third = start(root);
    assert.equal(await third.send('lock'), 'occupied');
    assert.equal(await readGeneration(root), 'generation-2');
    assert.equal(await readFile(join(root, 'verrou.lock'), 'utf8'), 'detenteur-fictif');
    // Deux sorties sans nettoyage : avant et après publication du pointeur.
    for (let cut = 0; cut < steps.length; cut++) {
      const isolated = await setup(), writer = start(isolated);
      await writer.send('lock');
      for (const step of steps.slice(0, cut + 1)) await writer.send(step);
      await writer.send('exit-unclean');
      assert.equal(await readGeneration(isolated), steps[cut] === 'publish' ? 'generation-2' : 'generation-1');
      const probe = start(isolated);
      assert.equal(await probe.send('lock'), 'occupied');
      assert.equal(await readFile(join(isolated, 'verrou.lock'), 'utf8'), 'detenteur-fictif');
    }
    // Un acteur non coopérant altère un fichier déjà publié : refuser, ne pas réparer.
    await writeFile(join(root, 'generation-2', 'mega.json'), 'altération-fictive');
    await assert.rejects(readGeneration(root), /Empreinte invalide/);
    assert.equal(await readFile(join(root, 'generation-2', 'mega.json'), 'utf8'), 'altération-fictive');
    console.log('✔ Générations fictives multiprocessus : ancien ou nouvel ensemble complet, interruption et concurrence coopérante');
    console.log('✔ Verrou orphelin conservé et altération publiée refusée ; aucune garantie contre les acteurs non coopérants');
  } finally {
    await Promise.all([...children].map(child => new Promise(resolve => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once('exit', resolve); if (child.connected) child.disconnect();
      setTimeout(() => { child.kill(); resolve(); }, 5000).unref();
    })));
    for (const root of roots) await rm(root, { recursive: true, force: true });
  }
}
