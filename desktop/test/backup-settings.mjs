import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { FICTIONAL_STORAGE_KEY, fictionalLocalState, sealFictionalLocalState, openFictionalLocalState } from '../backup-prototype/settings-lab.ts';
import { fictionalCombinedSourceState, runFictionalCombinedLab } from '../backup-prototype/vault-lab.ts';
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
const combinedSource = JSON.parse(fictionalCombinedSourceState());
assert.deepEqual(combinedLoaded.accounts.map(a => a.id), combinedSource.accounts.map(a => a.id));
assert.deepEqual(combinedLoaded.favorites, combinedSource.favorites);
assert.equal(combinedLoaded.accounts[0].email, combinedLoaded.accounts[9].email);
for (const [i, account] of combinedLoaded.accounts.entries()) {
  const actualId = readRealAccountId(account);
  const original = combinedSource.accounts[i];
  assert.equal(actualId, readRealAccountId(original));
  assert.ok(actualId.includes('fictif') || /^terabox-1000[0-2]$/.test(actualId));
  if ([0, 9, 20, 24].includes(i)) assert.match(account.id, /^ancien-identifiant-fictif-/);
  if ([1, 10, 21, 25].includes(i)) assert.equal(account.id, actualId);
}
assert.deepEqual(combinedLoaded.favorites.map(f => combinedLoaded.accounts.find(a => a.id === f.accountId).provider), ['gdrive', 'mega', 'shadow', 'terabox']);
// Un état fictif incohérent permet d'observer le vrai chargeur, sans y toucher :
// une normalisation peut changer l'identifiant et écarter le favori non réécrit.
const stolen = JSON.parse(combined.restoredState);
const previousId = stolen.accounts[0].id;
const stolenId = `mega-real-identifiant-vole-fictif`;
stolen.accounts[0].id = stolenId;
stolen.favorites = stolen.favorites.map(f => f.accountId === previousId ? { ...f, accountId: stolenId } : f);
stored = JSON.stringify(stolen);
const normalized = load();
assert.equal(normalized.accounts.length, 27);
assert.equal(normalized.accounts[0].id, `gdrive-real-${stolen.accounts[0].googleId}`);
assert.equal(normalized.favorites.length, 3);
assert.ok(!normalized.favorites.some(f => f.accountId === stolenId));
const stolenMega = JSON.parse(combined.restoredState);
const oldMegaId = stolenMega.accounts[9].id;
const badMegaId = 'gdrive-real-identifiant-vole-fictif';
stolenMega.accounts[9].id = badMegaId;
stolenMega.favorites = stolenMega.favorites.map(f => f.accountId === oldMegaId ? { ...f, accountId: badMegaId } : f);
stored = JSON.stringify(stolenMega);
const normalizedMega = load();
assert.equal(normalizedMega.accounts.length, 27);
assert.equal(normalizedMega.accounts[9].id, `mega-real-${stolenMega.accounts[9].megaId}`);
assert.equal(normalizedMega.favorites.length, 3);
// Un doublon d'identifiant applicatif peut quant à lui faire perdre un compte.
const duplicateId = JSON.parse(combined.restoredState);
duplicateId.accounts[1].id = duplicateId.accounts[0].id;
stored = JSON.stringify(duplicateId);
assert.equal(load().accounts.length, 26);

const blockedAtPreflight = ['missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite'];
for (const scenario of [...blockedAtPreflight, 'missing-vault', 'wrong-key', 'altered', 'target-vault-occupied', 'target-state-occupied', 'write-failure', 'state-failure']) {
  const blocked = await runFictionalCombinedLab(scenario);
  assert.equal(blocked.result, 'blocked', scenario);
  assert.equal(blocked.sourceUnchanged, true, scenario);
  assert.equal(blocked.destinationUnchanged, true, scenario);
  assert.equal(blocked.restoredState, null, scenario);
  assert.equal(blocked.matchedFavorites, 0, scenario);
  if (blockedAtPreflight.includes(scenario)) {
    assert.equal(blocked.blockedAt, 'preflight', scenario);
    assert.equal(blocked.targetPrepareStarted, false, scenario);
    assert.equal(blocked.preparationExists, false, scenario);
  }
}
assert.equal(combined.blockedAt, null);
assert.equal(combined.targetPrepareStarted, true);
assert.equal(combined.preparationExists, false); // la préparation fictive a été publiée

await assert.rejects(runFictionalCombinedLab('../source-utilisateur'));
console.log('✔ Contrôle préalable fictif : liens ambigus et identifiants réécrits refusés avant préparation cible');
console.log('✔ Archive combinée : 27 comptes fictifs, identifiants conservés malgré variantes et adresse partagée, erreurs bloquées');
console.log('✔ Réglages fictifs et références : archive chiffrée, cible occupée refusée, ancien chemin remis au dossier système');
console.log('✔ Chargeur BOITIER actuel : 27 comptes fictifs ; normalisation et doublon fictifs peuvent perdre des références');
