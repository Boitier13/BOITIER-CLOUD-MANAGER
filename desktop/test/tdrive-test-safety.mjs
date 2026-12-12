import assert from 'node:assert/strict';
import { assessTestUpload, checkTestDestination, validTarget } from '../tdrive/test-safety.ts';

const json = (command, data) => JSON.stringify({ schema_version: 1, ok: true, command, data });
const target = { driveId: 7, folder: '/essai', name: 'fichier.txt', size: 4 };
const folder = (entries, overrides = {}) => json('ls', { drive: { id: 7 }, path: '/essai', entries, ...overrides });
const entry = { type: 'file', name: 'fichier.txt', path: '/essai/fichier.txt', size: 4, msg_id: 42 };
const receipt = json('put', { drive: { id: 7 }, entry });

assert.equal(validTarget(target), true);
for (const invalid of [
  { ...target, folder: '../x' }, { ...target, folder: '/essai/../secret' },
  { ...target, folder: '//essai' }, { ...target, folder: '/essai/' },
  { ...target, name: '../autre' }, { ...target, name: 'fichier\\autre' },
  { ...target, name: ' fichier' }, { ...target, name: '\nsecret' },
  { ...target, size: 10 * 1024 * 1024 + 1 }, { ...target, size: -1 },
  { ...target, driveId: 0 }, { ...target, driveId: Number.MAX_SAFE_INTEGER + 1 },
]) assert.equal(validTarget(invalid), false);
assert.equal(checkTestDestination(folder([]), target), 'free');
assert.equal(checkTestDestination(folder([entry]), target), 'conflict');
assert.equal(checkTestDestination(folder([{ type: 'folder', name: target.name }]), target), 'conflict');
for (const malformed of ['{}', '{', folder(null), folder([{ type: 'unknown', name: 'x' }]), folder([{}]), folder([], { path: '/' }), folder([], { drive: { id: 8 } })]) {
  assert.equal(checkTestDestination(malformed, target), 'unavailable');
}
assert.equal(assessTestUpload(receipt, folder([entry]), target), 'confirmed-metadata');
for (const [put, listing] of [
  ['', folder([entry])], // réponse perdue : la présence seule ne prouve pas l'origine
  [receipt, ''], [receipt, folder([])], [receipt, folder([entry, entry])],
  [receipt, folder([{ ...entry, msg_id: 43 }])], [receipt, folder([{ ...entry, size: 3 }])],
  [json('put', { drive: { id: 8 }, entry }), folder([entry])],
  [json('put', { drive: { id: 7 }, entry: { ...entry, path: '/autre' } }), folder([entry])],
  [json('put', { drive: { id: 7 }, entry: { ...entry, msg_id: 0 } }), folder([entry])],
  [json('put', { drive: { id: 7 }, entry: { ...entry, size: 3 } }), folder([entry])],
]) assert.equal(assessTestUpload(put, listing, target), 'indeterminate');
const empty = { ...target, size: 0 };
const emptyEntry = { ...entry }; delete emptyEntry.size;
assert.equal(assessTestUpload(json('put', { drive: { id: 7 }, entry: emptyEntry }), folder([emptyEntry]), empty), 'confirmed-metadata');
console.log('✔ TDrive : collision, réponse perdue et contrôle de métadonnées traités prudemment hors ligne');
