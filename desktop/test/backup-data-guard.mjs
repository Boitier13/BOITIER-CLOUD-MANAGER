import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireFictionalDataGuard } from '../backup-prototype/fictional-data-guard.ts';

const root = await mkdtemp(join(tmpdir(), 'BOITIER-INSTANCE-FICTIF-'));
try {
  await writeFile(join(root, 'marqueur.txt'), 'BOITIER-INSTANCE-CI-FICTIF-v1', { flag: 'wx' });
  await mkdir(join(root, 'appdata-fictif'));
  const file = join(root, 'appdata-fictif', 'verrou-donnees-fictif.lock');
  const owned = acquireFictionalDataGuard(root);
  assert.ok(owned);
  const before = await readFile(file);
  assert.equal(before.length, 64);
  assert.equal(acquireFictionalDataGuard(root), null);
  assert.deepEqual(await readFile(file), before);
  assert.equal(owned.release(), 'released');
  assert.equal(owned.release(), 'changed');
  const orphan = acquireFictionalDataGuard(root);
  assert.ok(orphan);
  const orphanBytes = await readFile(file);
  assert.equal(acquireFictionalDataGuard(root), null);
  assert.deepEqual(await readFile(file), orphanBytes);
  // Un autre programme fictif change le verrou : on ne le supprime pas.
  await writeFile(file, 'verrou-remplace-fictif');
  assert.equal(orphan.release(), 'changed');
  assert.equal(await readFile(file, 'utf8'), 'verrou-remplace-fictif');
  assert.equal(acquireFictionalDataGuard(root), null);
  assert.throws(() => acquireFictionalDataGuard(tmpdir()));
  console.log('✔ Verrou de dossier fictif : exclusivité coopérative, incertitude et remplacement préservés');
} finally { await rm(root, { recursive: true, force: true }); }
