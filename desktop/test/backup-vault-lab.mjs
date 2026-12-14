import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { runFictionalVaultLab, runFictionalSystemLab, runStrictFictionalVaultLab } from '../backup-prototype/vault-lab.ts';

const result = await runFictionalVaultLab();
assert.equal(result.result, 'success');
assert.deepEqual(result.counts, { google: 9, mega: 11, shadow: 4, terabox: 3 });
assert.equal(result.sourceUnchanged, true);
assert.equal(result.distinctSystemKeys, true);
for (const scenario of ['wrong-key', 'altered', 'missing-terabox', 'corrupt-google', 'destination-occupied']) {
  const blocked = await runFictionalVaultLab(scenario);
  assert.equal(blocked.result, 'blocked', scenario);
  assert.equal(blocked.sourceUnchanged, true, scenario);
  assert.equal(blocked.destinationUntouched, true, scenario);
  assert.equal(blocked.distinctSystemKeys, true, scenario);
  assert.deepEqual(blocked.counts, { google: 0, mega: 0, shadow: 0, terabox: 0 }, scenario);
}
await assert.rejects(runFictionalVaultLab('../source-utilisateur'));
// Tests Node : protection locale simulée. La CI exerce ensuite réellement DPAPI.
const localKey = randomBytes(32);
const localSystem = {
  protect(text) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', localKey, nonce);
    return Buffer.concat([nonce, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  },
  unprotect(bytes) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', localKey, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(bytes.length - 16));
      return Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString('utf8');
    } catch { return null; }
  },
};
const systemResult = await runFictionalSystemLab(localSystem);
assert.deepEqual(systemResult.counts, { google: 9, mega: 11, shadow: 4, terabox: 3 });
assert.equal(systemResult.sourceUnchanged, true);
assert.equal(systemResult.wrongKeyBlocked, true);
assert.equal(systemResult.alteredBlocked, true);
await assert.rejects(runFictionalSystemLab({ protect: () => null, unprotect: () => null }));
await assert.rejects(runFictionalSystemLab({ protect: localSystem.protect, unprotect: () => null }));
const strictSuccess = await runStrictFictionalVaultLab(localSystem);
assert.equal(strictSuccess.result, 'success');
assert.equal(strictSuccess.sourceUnchanged, true);
assert.equal(strictSuccess.published, true);
assert.deepEqual(strictSuccess.counts, { google: 9, mega: 11, shadow: 4, terabox: 3 });
for (const scenario of ['missing-google', 'missing-mega', 'missing-shadow', 'missing-terabox', 'bad-google-with-backup', 'wrong-system', 'bad-json', 'bad-version', 'incomplete', 'extra-account', 'target-occupied', 'write-failure', 'wrong-key', 'altered']) {
  const value = await runStrictFictionalVaultLab(localSystem, scenario);
  assert.equal(value.result, 'blocked', scenario);
  assert.equal(value.sourceUnchanged, true, scenario);
  assert.equal(value.destinationUnchanged, true, scenario);
  assert.equal(value.published, false, scenario);
  assert.deepEqual(value.counts, { google: 0, mega: 0, shadow: 0, terabox: 0 }, scenario);
}
await assert.rejects(runStrictFictionalVaultLab(localSystem, '../source-utilisateur'));
console.log('✔ Lecture stricte et préparation isolée : aucune publication après erreurs, même en présence d’une sauvegarde ou d’une écriture interrompue');
localKey.fill(0);
console.log('✔ Coffres fictifs proches de BOITIER : 27 comptes, deux profils simulés, sauvegarde et relecture isolées');
console.log('✔ Mauvaise clé, altération, coffre incomplet/illisible et cible occupée : refus sans modification de cible');
