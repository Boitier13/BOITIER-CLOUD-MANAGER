import assert from 'node:assert/strict';
import { runFictionalVaultLab } from '../backup-prototype/vault-lab.ts';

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
console.log('✔ Coffres fictifs proches de BOITIER : 27 comptes, deux profils simulés, sauvegarde et relecture isolées');
console.log('✔ Mauvaise clé, altération, coffre incomplet/illisible et cible occupée : refus sans modification de cible');
