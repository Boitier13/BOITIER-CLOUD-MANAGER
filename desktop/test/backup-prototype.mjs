import assert from 'node:assert/strict';
import { createRecoveryKey, sealTestSnapshot, openTestSnapshot } from '../backup-prototype/memory.ts';

// Toutes les valeurs sont fictives. Aucun accès réseau ou fichier de compte.
const snapshot = {
  version: 1,
  accounts: ['google', 'shadow', 'mega', 'terabox'].map((provider, i) => ({
    provider, id: `fake-${i}`, label: `Fictif ${i}`, credential: `marqueur-secret-fictif-${i}`,
  })),
  settings: { theme: 'dark', textScale: 1.1, downloadFolder: 'X:\\Fictif', organizeDownloads: true },
};
// Même répartition que l'installation de l'utilisateur, avec des données inventées.
const counts = { google: 9, mega: 11, shadow: 4, terabox: 3 };
const largeSnapshot = { ...snapshot, accounts: Object.entries(counts).flatMap(([provider, count]) =>
  Array.from({ length: count }, (_, i) => ({ provider, id: `faux-${provider}-${i}`, label: `Fictif ${i}`, credential: `faux-jeton-${i}` }))) };
const original = structuredClone(snapshot);
const key = createRecoveryKey();
const otherKey = createRecoveryKey();
assert.match(key, /^[A-Za-z0-9_-]{43}$/);
assert.notEqual(key, otherKey);
const sealed = sealTestSnapshot(snapshot, key);
assert.ok(!sealed.includes(Buffer.from('marqueur-secret-fictif')));
assert.ok(!sealed.includes(Buffer.from('Fictif')));
assert.deepEqual(openTestSnapshot(sealed, key), snapshot);
assert.equal(largeSnapshot.accounts.length, 27);
assert.deepEqual(openTestSnapshot(sealTestSnapshot(largeSnapshot, key), key), largeSnapshot);
assert.notDeepEqual(sealed, sealTestSnapshot(snapshot, key));
assert.deepEqual(snapshot, original, 'la sauvegarde ne modifie pas la source');
assert.throws(() => openTestSnapshot(sealed, otherKey), /Clé incorrecte ou sauvegarde de test invalide/);
for (const invalid of ['', 'un mot de passe', `${key}=`, 'A'.repeat(42) + 'B']) {
  assert.throws(() => sealTestSnapshot(snapshot, invalid));
  assert.throws(() => openTestSnapshot(sealed, invalid));
}
for (const index of [0, 8, 24, 36, sealed.length - 1]) {
  const altered = Buffer.from(sealed);
  altered[index] ^= 1;
  assert.throws(() => openTestSnapshot(altered, key), 'toute modification doit être rejetée');
}
for (const bad of [Buffer.alloc(0), sealed.subarray(0, 40), sealed.subarray(0, sealed.length - 1), Buffer.concat([sealed, Buffer.from([0])]), Buffer.alloc(3 * 1024 * 1024)]) {
  assert.throws(() => openTestSnapshot(bad, key));
}
assert.throws(() => sealTestSnapshot({ ...snapshot, version: 2 }, key));
assert.throws(() => sealTestSnapshot({ ...snapshot, accounts: [...snapshot.accounts, snapshot.accounts[0]] }, key));
assert.throws(() => sealTestSnapshot({ ...snapshot, settings: { ...snapshot.settings, textScale: NaN } }, key));
assert.throws(() => sealTestSnapshot({ ...snapshot, accounts: [{ ...snapshot.accounts[0], provider: 'inconnu' }] }, key));
assert.throws(() => sealTestSnapshot({ ...snapshot, accounts: [{ ...snapshot.accounts[0], credential: 'x'.repeat(4097) }] }, key));
const isolatedTarget = { accounts: [{ id: 'existant-fictif' }] };
const before = structuredClone(isolatedTarget);
const recovered = openTestSnapshot(sealed, key);
assert.equal(recovered.accounts.length, 4);
recovered.accounts[0].label = 'modifié';
assert.deepEqual(isolatedTarget, before, 'aucune restauration implicite ni écriture dans une cible');
assert.deepEqual(snapshot, original);
console.log('✔ Prototype en mémoire : 4 fournisseurs fictifs, chiffrement, intégrité et absence de restauration implicite');
