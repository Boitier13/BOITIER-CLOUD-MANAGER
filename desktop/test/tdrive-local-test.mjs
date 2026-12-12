import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, truncate, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { inspectLocalTestFile, LOCAL_TEST_LIMIT } from '../tdrive/local-test.ts';

const dir = await mkdtemp(join(tmpdir(), 'boitier-tdrive-test-'));
try {
  const file = join(dir, 'essai.txt');
  await writeFile(file, 'bonjour');
  assert.deepEqual(await inspectLocalTestFile(file), { status: 'ready', name: 'essai.txt', size: 7 });
  assert.deepEqual(await inspectLocalTestFile(dir), { status: 'not-file' });
  assert.deepEqual(await inspectLocalTestFile(join(dir, 'absent')), { status: 'unavailable' });
  await truncate(file, LOCAL_TEST_LIMIT);
  assert.equal((await inspectLocalTestFile(file)).status, 'ready');
  await truncate(file, LOCAL_TEST_LIMIT + 1);
  assert.deepEqual(await inspectLocalTestFile(file), { status: 'too-large' });
  if (process.platform !== 'win32') {
    const link = join(dir, 'link');
    await symlink(file, link);
    assert.deepEqual(await inspectLocalTestFile(link), { status: 'not-file' });
  }
  console.log('✔ TDrive : fichier local sans lecture ni envoi, taille bornée, chemin non exposé');
} finally { await rm(dir, { recursive: true, force: true }); }
