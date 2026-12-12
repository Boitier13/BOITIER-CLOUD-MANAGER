import assert from 'node:assert/strict';
import { OwnedTDriveService } from '../tdrive/owned-service.ts';

function scenario(initial = null) {
  let pid = initial;
  let starts = 0;
  let stops = 0;
  const child = { pid: 42, exitCode: null, signalCode: null, on: () => {} };
  const deps = {
    statusPid: async () => pid,
    start: () => { starts++; pid = 42; return child; },
    stop: async () => { stops++; child.exitCode = 0; pid = null; },
    wait: async () => {},
  };
  const service = new OwnedTDriveService('fake-cli', deps);
  return { service, child, deps, setPid: (next) => { pid = next; }, calls: () => ({ starts, stops }) };
}
let s = scenario(99);
assert.equal(await s.service.start(), 'already-running');
assert.equal(await s.service.stop(), 'not-owned');
assert.deepEqual(s.calls(), { starts: 0, stops: 0 });

s = scenario();
assert.equal(await s.service.start(), 'owned');
assert.equal(await s.service.isOwnedAndRunning(), true);
assert.equal(await s.service.runExclusive(async () => 'ok'), 'ok');
let release;
const running = s.service.runExclusive(() => new Promise((resolve) => { release = resolve; }));
await new Promise((resolve) => setImmediate(resolve));
assert.equal(await s.service.stop(), 'busy');
release('done');
await running;
assert.equal(await s.service.stop(), 'stopped');
assert.deepEqual(s.calls(), { starts: 1, stops: 1 });
assert.equal(await s.service.stop(), 'not-owned');

s = scenario();
assert.equal(await s.service.start(), 'owned');
s.setPid(99); // Un autre service remplace celui observé : ne pas lui envoyer stop.
assert.equal(await s.service.stop(), 'not-owned');
assert.deepEqual(s.calls(), { starts: 1, stops: 0 });
await assert.rejects(s.service.runExclusive(async () => true));

s = scenario();
s.deps.start = () => { s.child.exitCode = 1; return s.child; };
assert.equal(await s.service.start(), 'unavailable');
assert.equal(await s.service.stop(), 'not-owned');

s = scenario();
assert.equal(await s.service.start(), 'owned');
s.deps.stop = async () => { throw Error('échec'); };
assert.equal(await s.service.stop(), 'unavailable');
assert.equal(s.child.exitCode, null); // Jamais de kill de repli.

s = scenario();
assert.equal(await s.service.start(), 'owned');
s.deps.stop = async () => { s.setPid(null); }; // statut absent ne prouve pas l'arrêt.
assert.equal(await s.service.stop(), 'unavailable');
assert.equal(s.child.exitCode, null);
console.log('✔ TDrive : service possédé uniquement, arrêt gracieux explicite et aucune fermeture forcée');
