import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { FICTIONAL_STORAGE_KEY, fictionalLocalState, sealFictionalLocalState, openFictionalLocalState } from '../backup-prototype/settings-lab.ts';
import { fictionalCombinedSourceState, fictionalGoogleStartupAccounts, inspectFictionalGoogleStartup, prepareFictionalGoogleStartup, runFictionalCombinedLab } from '../backup-prototype/vault-lab.ts';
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
const built = await build({ stdin: { contents: source + '\nexport { loadState as __fictionalTestLoadState, realAccountId as __fictionalTestRealAccountId };\n', resolveDir: resolve('src'), sourcefile: 'store.tsx', loader: 'tsx' }, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', packages: 'external', write: false, logLevel: 'silent' });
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

// Étude limitée, sans modifier src/store.tsx : même transformation que le
// bundle CI fictif. La garde séparée est indispensable avant le montage ; ce
// seul changement du chargeur n'est pas une protection des données réelles.
const emptyBranch = 'if (!accounts.length) return initial;';
assert.equal(source.split(emptyBranch).length, 2);
const patchedSource = source.replace(emptyBranch, 'if (!accounts.length) return { ...initial, settings: { ...initial.settings, ...parsed.settings } };');
const patchedBuilt = await build({ stdin: { contents: patchedSource + '\nexport { loadState as __fictionalTestLoadState };\n', resolveDir: resolve('src'), sourcefile: 'store.tsx', loader: 'tsx' }, bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', packages: 'external', write: false, logLevel: 'silent' });
const patchedModule = { exports: {} };
new Function('module', 'exports', 'require', 'localStorage', patchedBuilt.outputFiles[0].text)(patchedModule, patchedModule.exports, createRequire(import.meta.url), localStorage);
const patchedLoad = patchedModule.exports.__fictionalTestLoadState;
const emptyCustomized = { version: 1, accounts: [], favorites: [], downloads: [], settings: { theme: 'light', textScale: 1.2, downloadFolder: 'C:\\Dossier-fictif', concurrent: 5, confirmDelete: false, organizeDownloads: false }, explorer: { accountId: '', path: [] } };
stored = JSON.stringify(emptyCustomized);
assert.deepEqual(patchedLoad().settings, emptyCustomized.settings);
assert.equal(load().settings.theme, 'dark');
stored = restored.raw;
assert.deepEqual(patchedLoad(), load()); // les 27 comptes empruntent l'autre branche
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

const blockedAtPreflight = ['missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite', 'google-ambiguous-email'];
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

// Montage du vrai StoreProvider sur un DOM et un localStorage en mémoire.
// Le seul pont installé ci-dessous est un faux objet sans transport réseau ni
// accès Electron. Ceci teste la réécriture différée et la synchronisation, pas
// le démarrage complet de l'application installée.
const { JSDOM } = await import('jsdom');
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://essai-fictif.example.invalid/' });
const previousGlobals = { window: globalThis.window, document: globalThis.document, navigator: globalThis.navigator, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
globalThis.localStorage = dom.window.localStorage;
globalThis.fetch = async () => { throw new Error('Réseau interdit dans cet essai fictif'); };
const viewModule = { exports: {} };
new Function('module', 'exports', 'require', 'localStorage', 'window', 'document', built.outputFiles[0].text)(viewModule, viewModule.exports, createRequire(import.meta.url), dom.window.localStorage, dom.window, dom.window.document);
const { StoreProvider, useStore } = viewModule.exports;
const waitFor = async (predicate, label) => {
  const end = Date.now() + 5000;
  while (Date.now() < end) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 20)); }
  assert.fail(`Essai de stockage fictif expiré : ${label}`);
};
const readPersisted = () => JSON.parse(dom.window.localStorage.getItem(FICTIONAL_STORAGE_KEY) || 'null');
const synthetic = JSON.parse(combined.restoredState);
const googleInfos = synthetic.accounts.filter(a => a.provider === 'gdrive').map(a => ({
  accountId: readRealAccountId(a), name: a.name, email: a.email,
  usedBytes: a.usedBytes, quotaBytes: a.quotaBytes, status: a.status,
}));
let seenState, calls, writes = 0, roots = [];
const originalSetItem = dom.window.Storage.prototype.setItem;
dom.window.Storage.prototype.setItem = function(key, value) {
  if (key === FICTIONAL_STORAGE_KEY) writes++;
  return originalSetItem.call(this, key, value);
};
function Capture() { seenState = useStore().state; return null; }
async function mountWith(result, initial = synthetic) {
  calls = 0; seenState = null;
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem(FICTIONAL_STORAGE_KEY, typeof initial === 'string' ? initial : JSON.stringify(initial));
  writes = 0;
  dom.window.boitier = {
    google: {
      accounts: async () => { calls++; if (result === 'failure') throw new Error('Coffre fictif illisible'); return result === 'empty' ? [] : result === 'vault' ? fictionalGoogleStartupAccounts() : initial.accounts.filter(a => a.provider === 'gdrive').map(a => ({ accountId: readRealAccountId(a), name: a.name, email: a.email, usedBytes: a.usedBytes, quotaBytes: a.quotaBytes, status: a.status })); },
      onDownload: () => () => {},
    },
    setZoom: async () => {}, note: () => {},
  };
  const el = dom.window.document.getElementById('root');
  const root = createRoot(el); roots.push(root);
  root.render(React.createElement(StoreProvider, null, React.createElement(Capture)));
  await waitFor(() => calls >= 1 && !!seenState, 'montage et synchronisation');
  // Attendre la vraie écriture différée du StoreProvider au-delà de 600 ms.
  await new Promise(resolve => setTimeout(resolve, 850));
  await waitFor(() => writes > 0, 'écriture différée fictive');
  return root;
}
function assertPreserved(label) {
  const persisted = readPersisted();
  assert.ok(persisted, label);
  assert.deepEqual(persisted.accounts.map(a => a.id), synthetic.accounts.map(a => a.id), label);
  assert.deepEqual(persisted.favorites, synthetic.favorites, label);
  assert.deepEqual(persisted.settings, synthetic.settings, label);
  assert.equal(persisted.downloads.length, 2, label);
  assert.equal(persisted.downloads.find(d => d.id === 'transfert-actif-fictif').status, 'error', label);
  assert.equal(persisted.downloads.find(d => d.id === 'transfert-termine-fictif').status, 'done', label);
  assert.deepEqual(persisted.explorer.path, [], label);
  assert.equal(persisted.explorer.accountId, synthetic.explorer.accountId, label);
}
try {
  for (const result of ['normal', 'empty', 'failure']) {
    const root = await mountWith(result);
    assertPreserved(result);
    assert.equal(seenState.accounts.length, 27, result);
    // Aucun compte d'un fournisseur distinct ne doit être réécrit.
    assert.deepEqual(seenState.accounts.slice(9), synthetic.accounts.slice(9), result);
    if (result === 'normal') {
      assert.equal(calls, 1);
      for (let i = 0; i < 9; i++) assert.equal(readRealAccountId(seenState.accounts[i]), googleInfos[i].accountId);
    }
    root.unmount(); roots = roots.filter(r => r !== root);
  }
  // Lecture basée sur les véritables fiches du COFFRE FICTIF, pas celles de
  // l'état fictif. L'ancien jeu d'essai a précisément une adresse différente
  // pour un compte sans googleId : ne pas masquer cette différence en test.
  assert.deepEqual(inspectFictionalGoogleStartup(), { ambiguous: 0, emailMismatch: 1, blocked: true });
  assert.deepEqual(inspectFictionalGoogleStartup('aligned'), { ambiguous: 0, emailMismatch: 0, blocked: false });
  assert.deepEqual(inspectFictionalGoogleStartup('ambiguous'), { ambiguous: 1, emailMismatch: 0, blocked: true });
  assert.throws(() => inspectFictionalGoogleStartup('source-utilisateur'));
  const vaultRoot = await mountWith('vault');
  const extra = readPersisted();
  assert.equal(extra.accounts.length, 28);
  const missingGoogleId = readRealAccountId(synthetic.accounts[1]);
  assert.equal(extra.accounts.filter(a => a.provider === 'gdrive' && readRealAccountId(a) === missingGoogleId).length, 2);
  assert.equal(extra.favorites.length, 4);
  vaultRoot.unmount(); roots = roots.filter(r => r !== vaultRoot);
  // La variante corrigée uniquement en laboratoire rapproche les deux valeurs
  // synthétiques ; aucun fichier ou compte existant n'est modifié.
  const aligned = structuredClone(synthetic);
  aligned.accounts[1].email = fictionalGoogleStartupAccounts()[1].email;
  const alignedRoot = await mountWith('vault', aligned);
  const alignedOutput = readPersisted();
  assert.equal(alignedOutput.accounts.length, 27);
  assert.deepEqual(alignedOutput.accounts.map(a => a.id), aligned.accounts.map(a => a.id));
  assert.deepEqual(alignedOutput.favorites, aligned.favorites);
  for (const info of fictionalGoogleStartupAccounts()) assert.equal(alignedOutput.accounts.filter(a => a.provider === 'gdrive' && readRealAccountId(a) === info.accountId).length, 1);
  alignedRoot.unmount(); roots = roots.filter(r => r !== alignedRoot);
  // Autre solution de laboratoire : expliciter uniquement le lien par ID déjà
  // prouvé entre le compte applicatif et le coffre, sans toucher à l'adresse,
  // l'ID applicatif, l'archive ou aux données source fictives.
  const sourceBeforePreparation = fictionalCombinedSourceState();
  const prepared = JSON.parse(prepareFictionalGoogleStartup());
  assert.equal(fictionalCombinedSourceState(), sourceBeforePreparation);
  assert.equal(prepared.accounts[1].googleId, synthetic.accounts[1].id);
  assert.equal(prepared.accounts[1].email, synthetic.accounts[1].email);
  assert.deepEqual(prepared.accounts.map(a => a.id), synthetic.accounts.map(a => a.id));
  assert.deepEqual(prepared.favorites, synthetic.favorites);
  assert.deepEqual(prepared.settings, JSON.parse(sourceBeforePreparation).settings);
  assert.deepEqual(prepared.downloads, synthetic.downloads);
  for (const anomaly of ['missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite', 'google-ambiguous-email']) assert.throws(() => prepareFictionalGoogleStartup(anomaly), anomaly);
  assert.throws(() => prepareFictionalGoogleStartup('source-utilisateur'));
  const preparedTarget = structuredClone(prepared);
  preparedTarget.settings.downloadFolder = '';
  const preparedRoot = await mountWith('vault', preparedTarget);
  const preparedResult = readPersisted();
  assert.equal(preparedResult.accounts.length, 27);
  assert.deepEqual(preparedResult.accounts.map(a => a.id), preparedTarget.accounts.map(a => a.id));
  assert.deepEqual(preparedResult.favorites, synthetic.favorites);
  for (const info of fictionalGoogleStartupAccounts()) assert.equal(preparedResult.accounts.filter(a => a.provider === 'gdrive' && readRealAccountId(a) === info.accountId).length, 1);
  assert.equal(fictionalCombinedSourceState(), sourceBeforePreparation);
  preparedRoot.unmount(); roots = roots.filter(r => r !== preparedRoot);
  // Deux comptes Google inventés avec la même adresse et un identifiant
  // fournisseur absent : le repli par adresse peut associer le mauvais compte.
  const ambiguous = structuredClone(synthetic);
  assert.equal(ambiguous.accounts[1].googleId, undefined);
  ambiguous.accounts[1].email = ambiguous.accounts[0].email;
  const identity0 = readRealAccountId(ambiguous.accounts[0]);
  const identity1 = readRealAccountId(ambiguous.accounts[1]);
  assert.notEqual(identity0, identity1);
  const root = await mountWith('normal', ambiguous);
  const ambiguousPersisted = readPersisted();
  assert.equal(ambiguousPersisted.accounts.length, 27);
  assert.equal(readRealAccountId(ambiguousPersisted.accounts[0]), identity1);
  assert.equal(readRealAccountId(ambiguousPersisted.accounts[1]), identity1);
  assert.ok(!ambiguousPersisted.accounts.some(a => a.provider === 'gdrive' && readRealAccountId(a) === identity0));
  root.unmount(); roots = roots.filter(r => r !== root);
  // Un état corrompu provoque le retour aux réglages par défaut puis l'écriture
  // différée de cet état vide : ne pas ouvrir une cible réelle non vérifiée.
  const corruptRoot = await mountWith('empty', '{etat-fictif-corrompu');
  const replaced = readPersisted();
  assert.deepEqual(replaced.accounts, []);
  assert.deepEqual(replaced.favorites, []);
  assert.equal(replaced.settings.theme, 'dark');
  assert.ok(writes > 0);
  corruptRoot.unmount(); roots = roots.filter(r => r !== corruptRoot);
  console.log('✔ StoreProvider réel sur DOM fictif : synchronisation simulée : doublon, collision d’adresse et écriture après lecture invalide reproduits');
} finally {
  for (const root of roots) root.unmount();
  dom.window.close();
  for (const [name, value] of Object.entries(previousGlobals)) {
    if (value === undefined) delete globalThis[name];
    else Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
}
