import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemo, fakeSnapshot } from '../backup-prototype/demo.ts';
import { sealTestSnapshot } from '../backup-prototype/memory.ts';
import { writeFictionalFile, verifyFictionalFile } from '../backup-prototype/files.ts';

const root = await mkdtemp(join(tmpdir(), 'boitier-fichier-fictif-tests-'));
try {
  const target = join(root, 'destination');
  const protectedDir = join(root, 'appdata-fictif');
  await mkdir(target); await mkdir(protectedDir);
  const original = join(target, 'original-a-preserver.txt');
  await writeFile(original, 'ne pas toucher');
  const { key, archive } = createDemo();
  const first = await writeFictionalFile(target, key, archive, [protectedDir]);
  const second = await writeFictionalFile(target, key, archive, [protectedDir]);
  assert.match(first.name, /^BOITIER-ESSAI-FICTIF-[0-9a-f]{24}\.bcmtest$/);
  assert.notEqual(first.name, second.name);
  const file = join(target, first.name);
  const raw = await readFile(file);
  assert.ok(!raw.includes(Buffer.from('donnee-fictive')));
  assert.equal((await verifyFictionalFile(file, key, [protectedDir])).count, 27);
  await assert.rejects(verifyFictionalFile(file, 'mauvaise-cle', [protectedDir]));
  assert.deepEqual(await readFile(file), raw, 'lecture et erreur ne modifient pas le fichier');
  await assert.rejects(verifyFictionalFile(original, key, [protectedDir]));
  await assert.rejects(writeFictionalFile(protectedDir, key, archive, [protectedDir]));
  await assert.rejects(writeFictionalFile(target, key, archive, []));
  await assert.rejects(writeFictionalFile(target, 'mauvaise-cle', archive, [protectedDir]));
  const alien = fakeSnapshot(); alien.accounts[0].credential = 'autre-donnee';
  await assert.rejects(writeFictionalFile(target, key, sealTestSnapshot(alien, key).toString('base64'), [protectedDir]));
  const altered = Buffer.from(raw); altered[altered.length - 1] ^= 1;
  const alteredFile = join(target, 'BOITIER-ESSAI-FICTIF-111111111111111111111111.bcmtest');
  await writeFile(alteredFile, altered);
  await assert.rejects(verifyFictionalFile(alteredFile, key, [protectedDir]));
  const tooLarge = join(target, 'BOITIER-ESSAI-FICTIF-222222222222222222222222.bcmtest');
  await writeFile(tooLarge, Buffer.alloc(3 * 1024 * 1024));
  await assert.rejects(verifyFictionalFile(tooLarge, key, [protectedDir]));
  // Windows exige souvent un privilège spécial pour créer des liens ; test là où possible.
  if (process.platform !== 'win32') {
    const alias = join(root, 'vers-appdata');
    await symlink(protectedDir, alias, 'dir');
    await assert.rejects(writeFictionalFile(alias, key, archive, [protectedDir]));
    const linkedFile = join(target, 'BOITIER-ESSAI-FICTIF-333333333333333333333333.bcmtest');
    await symlink(file, linkedFile, 'file');
    await assert.rejects(verifyFictionalFile(linkedFile, key, [protectedDir]));
  }
  assert.equal(await readFile(original, 'utf8'), 'ne pas toucher');
  assert.deepEqual(await readFile(file), raw);
  console.log('✔ Fichier fictif : création sans remplacement, relecture, rejet clé erronée et protection AppData');
} finally { await rm(root, { recursive: true, force: true }); }
