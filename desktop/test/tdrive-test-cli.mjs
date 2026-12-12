import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestCliAdapter } from '../tdrive/test-cli.ts';

const dir = await mkdtemp(join(tmpdir(), 'boitier-tdrive-cli-'));
try {
  const local = join(dir, 'essai.txt');
  const exe = join(dir, 'tdrive.exe');
  const target = { driveId: 123, folder: '/mes essais', name: 'essai.txt', size: 4 };
  await writeFile(local, 'test');
  const calls = [];
  // Aucun exécutable réel : on vérifie uniquement les arguments construits.
  const fake = async (...args) => { calls.push(args); return '{}'; };
  const adapter = await createTestCliAdapter(exe, local, target, fake);
  assert.equal(await adapter.sourceUnchanged(), true);
  await adapter.listDestination();
  await adapter.putOnce();
  assert.deepEqual(calls, [
    [exe, ['ls', '--json', '--non-interactive', '--drive-id', '123', '--timeout', '30s', '/mes essais'], 40_000],
    [exe, ['put', '--json', '--non-interactive', '--drive-id', '123', '--timeout', '10m', local, '/mes essais/essai.txt'], 620_000],
  ]);
  assert.ok(!calls.flat(3).includes('--yes'));
  await writeFile(local, 'test modifié');
  assert.equal(await adapter.sourceUnchanged(), false);
  await assert.rejects(createTestCliAdapter(exe, local, target, fake));
  await assert.rejects(createTestCliAdapter(join(dir, 'inconnu.exe'), local, target, fake));
  await assert.rejects(createTestCliAdapter(exe, local, { ...target, folder: '/test/../ailleurs' }, fake));
  assert.equal(calls.length, 2);
  console.log('✔ TDrive : arguments sans shell, cible fixe, fichier recontrôlé ; aucun exécutable lancé');
} finally { await rm(dir, { recursive: true, force: true }); }
