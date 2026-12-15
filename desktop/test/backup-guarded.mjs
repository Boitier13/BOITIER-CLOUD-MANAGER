import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { fictionalCombinedSourceState, prepareFictionalGoogleStartup, runFictionalGuardedLab } from '../backup-prototype/vault-lab.ts';

const key = randomBytes(32);
const system = {
  protect(plain) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(plain, 'utf8'), c.final(), c.getAuthTag()]); },
  unprotect(bytes) { try { const d = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)); d.setAuthTag(bytes.subarray(-16)); return Buffer.concat([d.update(bytes.subarray(12, -16)), d.final()]).toString('utf8'); } catch { return null; } },
};
function storage(initial = null) {
  let value = initial;
  return { read: async () => value, writeIfEmpty: async text => { if (value !== null) return false; value = text; return true; }, change: text => { value = text; } };
}
const raw = fictionalCombinedSourceState(), source = storage(raw), target = storage();
let checkpoints = 0;
const result = await runFictionalGuardedLab(system, source, target, async () => { checkpoints++; });
assert.equal(checkpoints, 1);
assert.deepEqual(result.counts, { google: 9, mega: 11, shadow: 4, terabox: 3 });
assert.equal(result.matchedFavorites, 4);
assert.equal(await source.read(), raw);
assert.equal(await target.read(), result.targetState);
const expected = JSON.parse(prepareFictionalGoogleStartup());
expected.settings.downloadFolder = '';
assert.deepEqual(JSON.parse(result.targetState), expected);
assert.equal(JSON.parse(raw).accounts[1].googleId, undefined);
assert.equal(expected.accounts[1].googleId, expected.accounts[1].id);
const occupied = storage('sentinelle-fictive');
let called = false;
await assert.rejects(runFictionalGuardedLab(system, storage(raw), occupied, async () => { called = true; }), /occupé/);
assert.equal(called, false);
assert.equal(await occupied.read(), 'sentinelle-fictive');
const otherTarget = storage();
await assert.rejects(runFictionalGuardedLab(system, storage('non-fictif'), otherTarget, async () => {}), /non reconnue/);
assert.equal(await otherTarget.read(), null);
const changedSource = storage(raw), protectedTarget = storage();
await assert.rejects(runFictionalGuardedLab(system, changedSource, protectedTarget, async () => changedSource.change('modification-fictive')), /modifié/);
assert.equal(await protectedTarget.read(), null);
const protectedSource = storage(raw), changedTarget = storage();
await assert.rejects(runFictionalGuardedLab(system, protectedSource, changedTarget, async () => changedTarget.change('sentinelle-ajoutee')), /modifié/);
assert.equal(await changedTarget.read(), 'sentinelle-ajoutee');
assert.equal(await protectedSource.read(), raw);
const lockFailureTarget = storage();
await assert.rejects(runFictionalGuardedLab(system, storage(raw), lockFailureTarget, async () => { throw new Error('verrou-fictif-perdu'); }), /verrou-fictif-perdu/);
assert.equal(await lockFailureTarget.read(), null);
key.fill(0);
console.log('✔ Parcours fictif gardé : source et cible contrôlées, changement concurrent refusé avant restauration');
