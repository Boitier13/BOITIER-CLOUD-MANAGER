import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runFictionalCrossProfileLab } from '../backup-prototype/vault-lab.ts';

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
try {
  const a = system(), b = system(), sidA = 'S-1-5-21-111-222-333-1001', sidB = 'S-1-5-21-111-222-333-1002';
  const root = await createRoot();
  await runFictionalCrossProfileLab('source', root, a, sidA);
  const before = await readFile(join(root, 'coffres-source-fictifs', 'google-accounts.enc'));
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidA));
  await assert.rejects(runFictionalCrossProfileLab('target', root, a, sidB));
  await assert.rejects(stat(join(root, 'coffres-cible-fictifs')));
  await runFictionalCrossProfileLab('target', root, b, sidB);
  assert.deepEqual(await readFile(join(root, 'coffres-source-fictifs', 'google-accounts.enc')), before);
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidB));
  const damagedRoot = await createRoot();
  await runFictionalCrossProfileLab('source', damagedRoot, a, sidA);
  const file = join(damagedRoot, 'archive-fictive.bin');
  const archive = await readFile(file); archive[archive.length - 1] ^= 1;
  await writeFile(file, archive);
  await assert.rejects(runFictionalCrossProfileLab('target', damagedRoot, b, sidB));
  await assert.rejects(stat(join(damagedRoot, 'coffres-cible-fictifs')));
  const occupied = await createRoot();
  await runFictionalCrossProfileLab('source', occupied, a, sidA);
  await mkdir(join(occupied, 'coffres-cible-fictifs'));
  await writeFile(join(occupied, 'coffres-cible-fictifs', 'original-fictif.txt'), 'intact');
  await assert.rejects(runFictionalCrossProfileLab('target', occupied, b, sidB));
  assert.equal(await readFile(join(occupied, 'coffres-cible-fictifs', 'original-fictif.txt'), 'utf8'), 'intact');
  await assert.rejects(runFictionalCrossProfileLab('source', fakePublic, a, sidA));
  console.log('✔ Deux identités simulées : coffre brut refusé, archive protégée transférée, cible existante préservée');
} finally {
  if (previousPublic === undefined) delete process.env.PUBLIC; else process.env.PUBLIC = previousPublic;
  await rm(fakePublic, { recursive: true, force: true });
}
