import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestUploadJournal } from '../tdrive/test-journal.ts';

const root = await mkdtemp(join(tmpdir(), 'boitier-tdrive-journal-'));
const target = { driveId: 7, folder: '/essai', name: 'fichier.txt', size: 4 };
const json = (command, data) => JSON.stringify({ schema_version: 1, ok: true, command, data });
const entry = { type: 'file', name: target.name, path: '/essai/fichier.txt', size: 4, msg_id: 42 };
const put = json('put', { drive: { id: 7 }, entry, secret: 'ne-pas-enregistrer' });
const listing = json('ls', { drive: { id: 7 }, path: '/essai', entries: [entry] });
try {
  const j = new TestUploadJournal(root);
  assert.deepEqual(await j.state(), { status: 'empty' });
  const [a, b] = await Promise.allSettled([j.begin(target), j.begin(target)]);
  assert.equal([a, b].filter((v) => v.status === 'fulfilled').length, 1);
  const id = (a.status === 'fulfilled' ? a : b).value;
  assert.deepEqual(await new TestUploadJournal(root).state(), { status: 'indeterminate', target });
  await assert.rejects(j.begin(target));
  await assert.rejects(j.confirm(id, '', listing));
  await assert.rejects(j.confirm(id, put, ''));
  await assert.rejects(j.confirm('incorrect', put, listing));
  assert.deepEqual(await j.state(), { status: 'indeterminate', target });
  await j.confirm(id, put, listing);
  assert.deepEqual(await new TestUploadJournal(root).state(), { status: 'confirmed-metadata', target });
  await assert.rejects(j.begin(target));
  const receipt = await readFile(join(root, 'tdrive-local-test', 'confirmed.json'), 'utf8');
  assert.ok(!receipt.includes('ne-pas-enregistrer'));
  const intent = await readFile(join(root, 'tdrive-local-test', 'intent.json'), 'utf8');
  assert.ok(!intent.includes('ne-pas-enregistrer'));

  const broken = join(root, 'broken');
  await mkdir(join(broken, 'tdrive-local-test'), { recursive: true });
  await writeFile(join(broken, 'tdrive-local-test', 'intent.json'), '{');
  const j2 = new TestUploadJournal(broken);
  assert.deepEqual(await j2.state(), { status: 'indeterminate' });
  await assert.rejects(j2.begin(target));

  const orphan = join(root, 'orphan');
  await mkdir(join(orphan, 'tdrive-local-test'), { recursive: true });
  await writeFile(join(orphan, 'tdrive-local-test', 'confirmed.json'), '{}');
  const j3 = new TestUploadJournal(orphan);
  assert.deepEqual(await j3.state(), { status: 'indeterminate' });
  await assert.rejects(j3.begin(target));
  console.log('✔ TDrive : journal exclusif, interruptions et résultats incomplets bloquent toute nouvelle tentative');
} finally { await rm(root, { recursive: true, force: true }); }
