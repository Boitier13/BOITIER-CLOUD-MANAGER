import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTestAttempt } from '../tdrive/test-attempt.ts';
import { TestUploadJournal } from '../tdrive/test-journal.ts';

const root = await mkdtemp(join(tmpdir(), 'boitier-tdrive-attempt-'));
const target = { driveId: 7, folder: '/essai', name: 'fichier.txt', size: 4 };
const json = (command, data) => JSON.stringify({ schema_version: 1, ok: true, command, data });
const entry = { type: 'file', name: target.name, path: '/essai/fichier.txt', size: 4, msg_id: 42 };
const folder = (entries) => json('ls', { drive: { id: 7 }, path: '/essai', entries });
const receipt = json('put', { drive: { id: 7 }, entry });
try {
  let count = 0;
  const scenario = (name, options = {}) => {
    const journal = new TestUploadJournal(join(root, name));
    const calls = [];
    const deps = {
      journal,
      sourceUnchanged: async () => { calls.push('source'); return options.source !== false; },
      listDestination: async () => {
        calls.push('ls');
        if (options.noListing) throw Error('pas de réseau');
        return calls.filter((x) => x === 'ls').length === 1 ? (options.before ?? folder([])) : (options.after ?? folder([entry]));
      },
      putOnce: async () => { calls.push('put'); count++; if (options.failure) throw Error('réponse perdue'); return options.receipt ?? receipt; },
    };
    return { journal, calls, deps };
  };
  let s = scenario('valid');
  assert.deepEqual(await runTestAttempt(target, s.deps), { status: 'confirmed-metadata' });
  assert.deepEqual(s.calls, ['source', 'ls', 'source', 'put', 'ls']);
  assert.equal((await s.journal.state()).status, 'confirmed-metadata');
  assert.equal((await runTestAttempt(target, s.deps)).status, 'blocked');
  assert.equal(s.calls.filter((x) => x === 'put').length, 1);

  s = scenario('source', { source: false });
  assert.deepEqual(await runTestAttempt(target, s.deps), { status: 'blocked', reason: 'invalid-source' });
  assert.deepEqual(s.calls, ['source']);
  assert.equal((await s.journal.state()).status, 'empty');

  s = scenario('collision', { before: folder([entry]) });
  assert.deepEqual(await runTestAttempt(target, s.deps), { status: 'blocked', reason: 'destination-conflict' });
  assert.equal((await s.journal.state()).status, 'empty');
  assert.ok(!s.calls.includes('put'));

  s = scenario('ls-failed', { noListing: true });
  assert.deepEqual(await runTestAttempt(target, s.deps), { status: 'blocked', reason: 'destination-unavailable' });
  assert.ok(!s.calls.includes('put'));

  for (const [name, options] of [['lost', { failure: true }], ['unmatched', { after: folder([]) }], ['bad-receipt', { receipt: '{}' }]]) {
    s = scenario(name, options);
    assert.deepEqual(await runTestAttempt(target, s.deps), { status: 'indeterminate' });
    assert.equal((await s.journal.state()).status, 'indeterminate');
    assert.equal((await runTestAttempt(target, s.deps)).status, 'blocked');
    assert.equal(s.calls.filter((x) => x === 'put').length, 1);
  }
  assert.ok(count >= 4);
  console.log('✔ TDrive : un seul envoi simulé, arrêt sur collision et aucun nouvel essai après état incertain');
} finally { await rm(root, { recursive: true, force: true }); }
