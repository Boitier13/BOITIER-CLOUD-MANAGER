import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { FICTIONAL_STORAGE_KEY, fictionalLocalState, sealFictionalLocalState, openFictionalLocalState } from '../backup-prototype/settings-lab.ts';
import { runFictionalCombinedLab } from '../backup-prototype/vault-lab.ts';
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot } from '../backup-prototype/memory.ts';

const fixture = fictionalLocalState(), raw = JSON.stringify(fixture);
const { key, archive } = sealFictionalLocalState(raw);
assert.equal(archive.includes(Buffer.from('fictif')), false);
const restored = openFictionalLocalState(archive, key, null);
assert.equal(restored.oldDownloadPathDiscarded, true);
const data = JSON.parse(restored.raw);
assert.equal(data.accounts.length, 27);
assert.equal(data.favorites.length, 4);
assert.equal(data.downloads.length, 2);
assert.equal(data.settings.downloadFolder, '');
assert.deepEqual({ ...data.settings, downloadFolder: fixture.settings.downloadFolder }, fixture.settings);
assert.deepEqual(data.accounts, fixture.accounts);
assert.deepEqual(data.favorites, fixture.favorites);
assert.throws(() => sealFictionalLocalState('{invalid'));
const unexpected = structuredClone(fixture); unexpected.settings.theme = 'dark';
assert.throws(() => sealFictionalLocalState(JSON.stringify(unexpected)));
assert.throws(() => openFictionalLocalState(archive, createRecoveryKey(), null));
const damaged = Buffer.from(archive); damaged[damaged.length - 1] ^= 1;
assert.throws(() => openFictionalLocalState(damaged, key, null));
const foreign = openTestSnapshot(archive, key); foreign.accounts[0].label = 'valeur-non-fictive';
assert.throws(() => openFictionalLocalState(sealTestSnapshot(foreign, key), key, null));
for (const occupied of ['', '{}', 'valeur-fictive-a-preserver']) assert.throws(() => openFictionalLocalState(archive, key, occupied));

// Compile une copie en mémoire de l'actuel chargeur BOITIER, sans modifier
// l'application ni ouvrir son stockage. Seules des valeurs inventées entrent.
const source = await readFile(new URL('../../src/store.tsx', import.meta.url), 'utf8');
const built = await build({ stdin: { contents: source + '\nexport { loadState as __fictionalTestLoadState, realAccountId as __fictionalTestRealAccountId };\n', resolveDir: resolve('src'), sourcefile: 'store.tsx', loader: 'tsx' }, bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, logLevel: 'silent' });
const module = { exports: {} };
let stored = restored.raw;
const localStorage = { getItem: k => { assert.equal(k, FICTIONAL_STORAGE_KEY); return stored; } };
new Function('module', 'exports', 'require', 'localStorage', built.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url), localStorage);
const load = module.exports.__fictionalTestLoadState;
const loaded = load();
assert.equal(loaded.accounts.length, 27);
assert.equal(loaded.favorites.length, 4);
assert.equal(loaded.settings.theme, 'light');
assert.equal(loaded.settings.textScale, 1.2);
assert.equal(loaded.settings.concurrent, 4);
assert.equal(loaded.settings.confirmDelete, false);
assert.equal(loaded.settings.downloadFolder, '');
assert.equal(loaded.downloads.length, 2);
assert.equal(loaded.downloads.find(x => x.id === 'transfert-actif-fictif').status, 'error');
assert.equal(loaded.downloads.find(x => x.id === 'transfert-termine-fictif').status, 'done');
assert.deepEqual(loaded.explorer.path, []);
// Le vrai chargeur actuel écarte les favoris dont l'identifiant n'est pas présent.
const missingAccount = JSON.parse(restored.raw);
missingAccount.accounts = missingAccount.accounts.filter(a => a.id !== fixture.favorites[0].accountId);
stored = JSON.stringify(missingAccount);
assert.equal(load().favorites.length, 3);
// Sans compte reconnu, le chargeur actuel revient à l'état initial, réglages compris.
missingAccount.accounts = [];
stored = JSON.stringify(missingAccount);
const empty = load();
assert.equal(empty.accounts.length, 0);
assert.equal(empty.settings.theme, 'dark');
assert.equal(empty.favorites.length, 0);
// Coffres et état sont réunis dans la même archive fictive, puis relus par le
// chargeur actuel. L'identifiant de l'interface et celui du coffre sont distincts.
const combined = await runFictionalCombinedLab();
assert.equal(combined.result, 'success');
assert.equal(combined.sourceUnchanged, true);
assert.deepEqual(combined.counts, { google: 9, mega: 11, shadow: 4, terabox: 3 });
assert.equal(combined.matchedFavorites, 4);
stored = combined.restoredState;
const combinedLoaded = load();
assert.equal(combinedLoaded.accounts.length, 27);
assert.equal(combinedLoaded.favorites.length, 4);
assert.equal(combinedLoaded.settings.theme, 'light');
assert.equal(combinedLoaded.settings.downloadFolder, '');
assert.equal(combinedLoaded.downloads.find(x => x.id === 'transfert-actif-fictif').status, 'error');
const readRealAccountId = module.exports.__fictionalTestRealAccountId;
for (const account of combinedLoaded.accounts) {
  const actualId = readRealAccountId(account);
  assert.equal(account.id, `${account.provider}-real-${actualId}`);
  assert.ok(actualId.includes('fictif') || /^terabox-1000[0-2]$/.test(actualId));
}
assert.deepEqual(combinedLoaded.favorites.map(f => combinedLoaded.accounts.find(a => a.id === f.accountId).provider), ['gdrive', 'mega', 'shadow', 'terabox']);
for (const scenario of ['missing-link', 'duplicate-link', 'provider-mismatch', 'orphan-favorite', 'missing-vault', 'wrong-key', 'altered', 'target-vault-occupied', 'target-state-occupied', 'write-failure', 'state-failure']) {
  const blocked = await runFictionalCombinedLab(scenario);
  assert.equal(blocked.result, 'blocked', scenario);
  assert.equal(blocked.sourceUnchanged, true, scenario);
  assert.equal(blocked.destinationUnchanged, true, scenario);
  assert.equal(blocked.restoredState, null, scenario);
  assert.equal(blocked.matchedFavorites, 0, scenario);
}
await assert.rejects(runFictionalCombinedLab('../source-utilisateur'));
console.log('✔ Archive combinée : 27 coffres et états fictifs associés, quatre favoris conservés et erreurs bloquées');
console.log('✔ Réglages fictifs et références : archive chiffrée, cible occupée refusée, ancien chemin remis au dossier système');
console.log('✔ Chargeur BOITIER actuel : 27 comptes fictifs, favoris dépendants des identifiants, transfert actif interrompu');
