import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runFictionalCrossProfileLab, fictionalCombinedSourceState, verifyFictionalCrossProfileTarget } from '../backup-prototype/vault-lab.ts';

function system() {
  const key = randomBytes(32);
  return {
    protect(text) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]); },
    unprotect(input) { try { const d = createDecipheriv('aes-256-gcm', key, input.subarray(0, 12)); d.setAuthTag(input.subarray(input.length - 16)); return Buffer.concat([d.update(input.subarray(12, input.length - 16)), d.final()]).toString('utf8'); } catch { return null; } },
  };
}
const fakePublic = await mkdtemp(join(tmpdir(), 'boitier-public-fictif-'));
const previousPublic = process.env.PUBLIC;
process.env.PUBLIC = fakePublic;
async function createRoot() {
  const root = join(fakePublic, `BOITIER-DPAPI-FICTIF-${randomBytes(16).toString('hex')}`);
  await mkdir(root);
  await writeFile(join(root, 'marqueur-fictif.txt'), 'BOITIER-DPAPI-CI-FICTIF-v1', { flag: 'wx' });
  return root;
}
function storage(initial = null) {
  let value = initial;
  return { read: async () => value, writeIfEmpty: async (next) => { if (value !== null) return false; value = next; return true; } };
}
try {
  const a = system(), b = system(), sidA = 'S-1-5-21-111-222-333-1001', sidB = 'S-1-5-21-111-222-333-1002';
  const root = await createRoot();
  const sourceStore = storage(fictionalCombinedSourceState()), targetStore = storage();
  await runFictionalCrossProfileLab('source', root, a, sidA, sourceStore);
  const before = await readFile(join(root, 'coffres-source-fictifs', 'google-accounts.enc'));
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidA, targetStore));
  await assert.rejects(runFictionalCrossProfileLab('target', root, a, sidB, targetStore));
  await assert.rejects(stat(join(root, 'coffres-cible-fictifs')));
  const occupiedStorage = storage('sentinelle-fictive');
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidB, occupiedStorage), /Stockage cible fictif occupé/);
  assert.equal(await occupiedStorage.read(), 'sentinelle-fictive');
  await assert.rejects(stat(join(root, 'coffres-cible-fictifs')));
  await runFictionalCrossProfileLab('target', root, b, sidB, targetStore);
  const recovered = JSON.parse(await targetStore.read());
  assert.equal(recovered.accounts.length, 27);
  assert.equal(recovered.favorites.length, 4);
  assert.equal(recovered.settings.downloadFolder, '');
  assert.equal(await sourceStore.read(), fictionalCombinedSourceState());
  await verifyFictionalCrossProfileTarget(root, b, sidB, targetStore);
  await assert.rejects(verifyFictionalCrossProfileTarget(root, a, sidA, targetStore));
  await assert.rejects(verifyFictionalCrossProfileTarget(root, b, sidB, storage()));
  await assert.rejects(verifyFictionalCrossProfileTarget(root, b, sidB, storage('etat-altere-fictif')));
  assert.deepEqual(await readFile(join(root, 'coffres-source-fictifs', 'google-accounts.enc')), before);
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidB, targetStore));
  const damagedRoot = await createRoot();
  await runFictionalCrossProfileLab('source', damagedRoot, a, sidA, storage(fictionalCombinedSourceState()));
  const file = join(damagedRoot, 'archive-fictive.bin');
  const archive = await readFile(file); archive[archive.length - 1] ^= 1;
  await writeFile(file, archive);
  await assert.rejects(runFictionalCrossProfileLab('target', damagedRoot, b, sidB, storage()));
  await assert.rejects(stat(join(damagedRoot, 'coffres-cible-fictifs')));
  const occupied = await createRoot();
  await runFictionalCrossProfileLab('source', occupied, a, sidA, storage(fictionalCombinedSourceState()));
  await mkdir(join(occupied, 'coffres-cible-fictifs'));
  await writeFile(join(occupied, 'coffres-cible-fictifs', 'original-fictif.txt'), 'intact');
  await assert.rejects(runFictionalCrossProfileLab('target', occupied, b, sidB, storage()));
  assert.equal(await readFile(join(occupied, 'coffres-cible-fictifs', 'original-fictif.txt'), 'utf8'), 'intact');
  const invalidRoot = await createRoot();
  await assert.rejects(runFictionalCrossProfileLab('source', invalidRoot, a, sidA, storage('valeur-non-fictive')));
  await assert.rejects(stat(join(invalidRoot, 'archive-fictive.bin')));
  const failedRoot = await createRoot();
  await runFictionalCrossProfileLab('source', failedRoot, a, sidA, storage(fictionalCombinedSourceState()));
  const rejectedStore = { read: async () => null, writeIfEmpty: async () => false };
  await assert.rejects(runFictionalCrossProfileLab('target', failedRoot, b, sidB, rejectedStore));
  // Une panne après écriture des coffres laisse une cible partielle, jamais annoncée réussie.
  assert.ok((await stat(join(failedRoot, 'coffres-cible-fictifs'))).isDirectory());
  await assert.rejects(runFictionalCrossProfileLab('target', failedRoot, b, sidB, storage()));
  await assert.rejects(runFictionalCrossProfileLab('source', fakePublic, a, sidA, storage(fictionalCombinedSourceState())));
  console.log('✔ Deux identités et stockages simulés : coffres et réglages combinés, cibles occupées préservées');
} finally {
  if (previousPublic === undefined) delete process.env.PUBLIC; else process.env.PUBLIC = previousPublic;
  await rm(fakePublic, { recursive: true, force: true });
}
