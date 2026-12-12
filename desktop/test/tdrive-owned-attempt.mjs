import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OwnedTDriveService } from '../tdrive/owned-service.ts';
import { TestUploadJournal } from '../tdrive/test-journal.ts';
import { runOwnedTestAttempt } from '../tdrive/owned-attempt.ts';

const root = await mkdtemp(join(tmpdir(), 'boitier-owned-attempt-'));
const target = { driveId: 1, folder: '/', name: 'essai.txt', size: 4 };
const entry = { type: 'file', name: target.name, path: '/essai.txt', size: 4, msg_id: 55 };
const json = (command, data) => JSON.stringify({ schema_version: 1, ok: true, command, data });
const listing = (entries) => json('ls', { drive: { id: 1 }, path: '/', entries });
const receipt = json('put', { drive: { id: 1 }, entry });
try {
  let pid = null;
  let calls = [];
  const child = { pid: 42, exitCode: null, signalCode: null, on: () => {} };
  const service = new OwnedTDriveService('fake', { statusPid: async () => pid, start: () => { pid = 42; return child; }, stop: async () => { pid = null; child.exitCode = 0; }, wait: async () => {} });
  assert.equal(await service.start(), 'owned');
  let listCount = 0;
  const factory = async () => ({
    sourceUnchanged: async () => true,
    listDestination: async () => { calls.push('ls'); return listing(++listCount === 1 ? [] : [entry]); },
    putOnce: async () => { calls.push('put'); return receipt; },
  });
  let journal = new TestUploadJournal(join(root, 'ok'));
  assert.deepEqual(await runOwnedTestAttempt('fake', 'fake', target, { journal, service, createAdapter: factory }), { status: 'confirmed-metadata' });
  assert.deepEqual(calls, ['ls', 'put', 'ls']);

  calls = [];
  journal = new TestUploadJournal(join(root, 'lost'));
  const lostFactory = async () => ({
    sourceUnchanged: async () => true,
    listDestination: async () => { calls.push('ls'); pid = 99; return listing([]); },
    putOnce: async () => { calls.push('put'); return receipt; },
  });
  assert.deepEqual(await runOwnedTestAttempt('fake', 'fake', target, { journal, service, createAdapter: lostFactory }), { status: 'indeterminate' });
  assert.deepEqual(calls, ['ls']);
  assert.equal((await journal.state()).status, 'indeterminate');
  assert.equal(await service.stop(), 'not-owned');

  journal = new TestUploadJournal(join(root, 'foreign'));
  assert.deepEqual(await runOwnedTestAttempt('fake', 'fake', target, { journal, service, createAdapter: factory }), { status: 'blocked', reason: 'service' });
  assert.equal((await journal.state()).status, 'empty');
  console.log('✔ TDrive : raccordement isolé au service possédé, perte du service traitée sans envoi');
} finally { await rm(root, { recursive: true, force: true }); }
