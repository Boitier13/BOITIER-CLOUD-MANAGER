// Laboratoire autonome : uniquement deux petits fichiers synthétiques temporaires.
// Ce test d'observation ne protège ni ne lit l'installation BOITIER.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fork } from 'node:child_process';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile, unlink, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const marker = 'LABORATOIRE-STABILITE-FICTIF-v1';
const names = ['alpha.txt', 'beta.txt'];
const hash = b => createHash('sha256').update(b).digest('hex');
async function validate(root) {
  const info = await lstat(root), resolved = await realpath(root), temp = await realpath(tmpdir());
  const normalize = s => process.platform === 'win32' ? s.toLowerCase() : s;
  if (!info.isDirectory() || info.isSymbolicLink() || normalize(dirname(resolved)) !== normalize(temp) ||
      !/^BOITIER-STABILITE-FICTIF-[A-Za-z0-9]{6}$/.test(basename(resolved)) ||
      await readFile(join(resolved, 'marqueur.txt'), 'utf8') !== marker) throw new Error('Laboratoire fictif interdit');
  return resolved;
}
if (process.argv[2] === '--ecrivain-fictif') {
  const root = await validate(process.argv[3]);
  process.on('message', async ({ id, operation, name, value }) => {
    try {
      if (![...names, 'extra.txt'].includes(name)) throw new Error('Nom interdit');
      if (operation === 'write' && ['0', '1'].includes(value)) await writeFile(join(root, name), value);
      else if (operation === 'delete') await unlink(join(root, name));
      else throw new Error('Opération interdite');
      process.send({ id, ok: true });
    } catch (e) { process.send({ id, error: String(e) }); }
  });
} else {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'BOITIER-STABILITE-FICTIF-'));
  await writeFile(join(root, 'marqueur.txt'), marker, { flag: 'wx' });
  await validate(root);
  const writer = fork(fileURLToPath(import.meta.url), ['--ecrivain-fictif', root], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  let next = 0;
  function update(operation, name, value) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      const timeout = setTimeout(() => { cleanup(); reject(new Error('Écrivain fictif expiré')); }, 10000);
      function cleanup() { clearTimeout(timeout); writer.off('message', response); writer.off('exit', exited); }
      function exited() { cleanup(); reject(new Error('Écrivain fictif arrêté')); }
      function response(message) { if (message.id !== id) return; cleanup(); message.ok ? resolve() : reject(new Error(message.error)); }
      writer.on('message', response); writer.on('exit', exited);
      writer.send({ id, operation, name, value });
    });
  }
  const set = (name, value) => update('write', name, value);
  // Trois observations séparées : avant, copie en mémoire, après. Comparer aussi
  // la copie elle-même, et l'inventaire, pas seulement taille ou horodatage.
  async function observe({ beforeRead = async () => {}, afterLastRead = async () => {} } = {}) {
    const rounds = [];
    for (let pass = 0; pass < 3; pass++) {
      const inventory = (await readdir(root)).filter(n => n !== 'marqueur.txt').sort();
      if (inventory.some(n => !names.includes(n))) throw new Error('Inventaire modifié');
      const files = {};
      for (const name of inventory) {
        await beforeRead(pass, name);
        const data = await readFile(join(root, name));
        files[name] = { data, digest: hash(data) };
      }
      rounds.push({ inventory, files });
    }
    await afterLastRead();
    const signature = round => JSON.stringify([round.inventory, round.inventory.map(n => round.files[n].digest)]);
    if (rounds.some(round => signature(round) !== signature(rounds[0]))) throw new Error('Source modifiée');
    if (JSON.stringify(rounds[0].inventory) !== JSON.stringify(names)) throw new Error('Inventaire incomplet');
    return Object.fromEntries(names.map(n => [n, rounds[1].files[n].data.toString()]));
  }
  try {
    await set('alpha.txt', '0'); await set('beta.txt', '0');
    assert.deepEqual(await observe(), { 'alpha.txt': '0', 'beta.txt': '0' });
    // Changement de même taille avant la copie : le contenu, pas la taille, compte.
    await assert.rejects(observe({ beforeRead: async (pass, name) => { if (pass === 1 && name === 'alpha.txt') await set(name, '1'); } }), /modifiée/);
    assert.equal(await readFile(join(root, 'alpha.txt'), 'utf8'), '1');
    await set('alpha.txt', '0');
    // Une modification temporaire pendant la copie est aussi détectée,
    // même si les observations avant et après revoient la valeur initiale.
    await assert.rejects(observe({ beforeRead: async (pass, name) => {
      if (name === 'alpha.txt' && pass === 1) await set(name, '1');
      if (name === 'alpha.txt' && pass === 2) await set(name, '0');
    } }), /modifiée/);
    assert.equal(await readFile(join(root, 'alpha.txt'), 'utf8'), '0');
    await assert.rejects(observe({ beforeRead: async (pass, name) => { if (pass === 1 && name === 'alpha.txt') await set('extra.txt', '1'); } }), /Inventaire modifié/);
    assert.equal(await readFile(join(root, 'extra.txt'), 'utf8'), '1');
    await update('delete', 'extra.txt');
    await assert.rejects(observe({ beforeRead: async (pass, name) => { if (pass === 1 && name === 'alpha.txt') await update('delete', 'beta.txt'); } }), /ENOENT|modifiée|incomplet/);
    await set('beta.txt', '0');
    // Modification après la dernière lecture : les trois contrôles acceptent
    // l'ancienne copie, alors que la source a déjà changé au retour.
    const stale = await observe({ afterLastRead: async () => set('alpha.txt', '1') });
    assert.equal(stale['alpha.txt'], '0');
    assert.equal(await readFile(join(root, 'alpha.txt'), 'utf8'), '1');
    // ABA synchronisé : chaque lecture voit 0, mais l'état (0,0) n'existe
    // jamais. L'écrivain passe par (1,1) entre (0,1) et (1,0).
    await set('beta.txt', '1'); await set('alpha.txt', '0');
    const fabricated = await observe({ beforeRead: async (_pass, name) => {
      if (name === 'alpha.txt') { await set('beta.txt', '1'); await set('alpha.txt', '0'); }
      else { await set('alpha.txt', '1'); await set('beta.txt', '0'); }
      const a = await readFile(join(root, 'alpha.txt'), 'utf8'), b = await readFile(join(root, 'beta.txt'), 'utf8');
      assert.notDeepEqual([a, b], ['0', '0']);
    } });
    assert.deepEqual(fabricated, { 'alpha.txt': '0', 'beta.txt': '0' });
    console.log('✔ Stabilité fictive multiprocessus : changements et inventaire détectés sans modifier les sources');
    console.log('✔ Limites reproduites : modification après contrôle et état composite inexistant malgré trois lectures identiques');
  } finally {
    writer.disconnect();
    if (writer.exitCode === null) await new Promise(resolve => { writer.once('exit', resolve); setTimeout(() => { writer.kill(); resolve(); }, 5000).unref(); });
    await rm(root, { recursive: true, force: true });
  }
}
