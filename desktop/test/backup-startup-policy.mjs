import assert from 'node:assert/strict';
import { decideFictionalStartup } from '../backup-prototype/windows/fictional-startup-policy.ts';
import { allowFictionalEmptySettings } from '../backup-prototype/windows/empty-settings-lab.ts';
import { prepareFictionalGoogleStartup } from '../backup-prototype/vault-lab.ts';

const prepared = JSON.parse(prepareFictionalGoogleStartup());
const keys = { gdrive: 'googleId', mega: 'megaId', shadow: 'shadowId', terabox: 'teraboxId' };
const observation = { status: 'invented', entries: prepared.accounts.map(a => ({ provider: a.provider, id: a[keys[a.provider]] ?? a.id, email: a.email })) };
const decide = (state, facts = observation, confirmed = false) => decideFictionalStartup(state === null ? null : typeof state === 'string' ? state : JSON.stringify(state), facts, confirmed);
assert.equal(decide(prepared), 'start-existing');
const variation = structuredClone(prepared);
variation.settings.theme = 'dark'; variation.settings.textScale = 1; variation.accounts[0].name = 'Nom fictif modifié';
assert.equal(decide(variation), 'start-existing');
assert.equal(decide(null, { status: 'empty' }), 'ask-new');
assert.equal(decide(null, { status: 'empty' }, true), 'start-new');
assert.equal(decide(null), 'block');
assert.equal(decide(null, { status: 'unknown' }, true), 'block');
assert.equal(decide(prepared, { status: 'empty' }, true), 'block');
// Unique état vide admis : celui qui est actuellement écrit au premier
// lancement. Toute variation, même un réglage légitime, reste bloquée car le
// vrai Store réinitialise les réglages lorsqu'il ne trouve aucun compte.
const firstState = { version: 1, accounts: [], favorites: [], downloads: [], settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', concurrent: 3, confirmDelete: true, organizeDownloads: true }, explorer: { accountId: '', path: [] } };
assert.equal(decide(firstState, { status: 'empty' }), 'start-existing');
assert.equal(decide(firstState, { status: 'empty' }, true), 'start-existing');
assert.equal(decide(firstState, { status: 'unknown' }, true), 'block');
assert.equal(decide(firstState, observation, true), 'block');
assert.equal(decide(firstState, { status: 'invented', entries: [] }, true), 'block');
for (const change of [
  s => { s.settings.theme = 'light'; },
  s => { s.settings.textScale = 1.2; },
  s => { s.settings.downloadFolder = 'C:\\fictif'; },
  s => { s.favorites.push({ accountId: 'fictif', path: ['fictif'] }); },
  s => { s.downloads.push({ accountId: 'fictif' }); },
  s => { s.explorer.accountId = 'fictif'; },
  s => { s.explorer.path.push('fictif'); },
  s => { s.accounts.push({ id: 'fictif' }); },
  s => { s.version = 2; },
  s => { s.settings.inconnu = 'fictif'; },
  s => { delete s.settings.confirmDelete; },
]) {
  const altered = structuredClone(firstState); change(altered);
  const before = JSON.stringify(altered);
  assert.equal(decide(altered, { status: 'empty' }, true), 'block');
  assert.equal(JSON.stringify(altered), before);
}
assert.equal(decide(JSON.stringify(firstState, null, 2), { status: 'empty' }), 'block');
assert.equal(decide('{"version":2,' + JSON.stringify(firstState).slice(1), { status: 'empty' }), 'block');

// Garde distincte du Store original : uniquement pour le Store transformé en
// mémoire, jamais utilisée pour autoriser le vrai Store non modifié.
const customized = structuredClone(firstState);
Object.assign(customized.settings, { theme: 'light', textScale: 1.2, downloadFolder: 'C:\\Dossier-fictif', concurrent: 5, confirmDelete: false, organizeDownloads: false });
assert.equal(allowFictionalEmptySettings(JSON.stringify(firstState), { status: 'empty' }), true);
assert.equal(allowFictionalEmptySettings(JSON.stringify(customized), { status: 'empty' }), true);
for (const facts of [{ status: 'unknown' }, observation, { status: 'invented', entries: [] }, null]) assert.equal(allowFictionalEmptySettings(JSON.stringify(customized), facts), false);
for (const mutate of [
  s => { s.accounts.push({ id: 'fictif' }); },
  s => { s.favorites.push({ accountId: 'fictif', path: [] }); },
  s => { s.downloads.push({ accountId: 'fictif' }); },
  s => { s.explorer.accountId = 'fictif'; },
  s => { s.explorer.path = ['fictif']; },
  s => { s.settings.theme = 'inconnu'; },
  s => { s.settings.textScale = 4; },
  s => { s.settings.concurrent = 0; },
  s => { s.settings.downloadFolder = 'fictif\0'; },
  s => { s.settings.extra = 'fictif'; },
  s => { delete s.settings.confirmDelete; },
  s => { s.extra = 'fictif'; },
  s => { s.version = 2; },
]) {
  const changed = structuredClone(customized); mutate(changed);
  const before = JSON.stringify(changed);
  assert.equal(allowFictionalEmptySettings(before, { status: 'empty' }), false);
  assert.equal(JSON.stringify(changed), before);
}
for (const raw of [null, '', '{}', '{invalide', JSON.stringify(customized, null, 2), '{"version":2,' + JSON.stringify(customized).slice(1)]) assert.equal(allowFictionalEmptySettings(raw, { status: 'empty' }), false);


assert.equal(decide('{invalide'), 'block');
assert.equal(decide('{}'), 'block');
assert.equal(decide('', observation, true), 'block');
assert.equal(decide(prepared, { status: 'unknown' }), 'block');
const mutations = [
  s => { s.version = 77; },
  s => { s.accounts = []; },
  s => { s.settings.theme = 'unknown'; },
  s => { s.settings.concurrent = 0; },
  s => { s.favorites[0].accountId = 'introuvable-fictif'; },
  s => { s.downloads[0].accountId = 'introuvable-fictif'; },
  s => { s.explorer.accountId = 'introuvable-fictif'; },
  s => { s.accounts[0].source = 'mega'; },
  s => { s.accounts[1].id = s.accounts[0].id; },
  s => { s.accounts[1].googleId = s.accounts[0].googleId; },
  s => { s.accounts[0].googleId = 'absent-fictif'; },
  s => { const old = s.accounts[0].id, id = 'mega-real-identifiant-fictif'; s.accounts[0].id = id; for (const f of s.favorites) if (f.accountId === old) f.accountId = id; for (const d of s.downloads) if (d.accountId === old) d.accountId = id; if (s.explorer.accountId === old) s.explorer.accountId = id; },
  s => { delete s.accounts[1].googleId; s.accounts[1].email = s.accounts[0].email; },
  s => { delete s.accounts[1].googleId; s.accounts[1].email = 'adresse-incoherente@example.invalid'; },
];
for (const [i, mutate] of mutations.entries()) {
  const altered = structuredClone(prepared); mutate(altered);
  const before = JSON.stringify(altered);
  assert.equal(decide(altered), 'block', `mutation fictive ${i}`);
  assert.equal(JSON.stringify(altered), before);
}
const less = structuredClone(observation); less.entries.pop();
assert.equal(decide(prepared, less), 'block');
const duplicate = structuredClone(observation); duplicate.entries.push(duplicate.entries[0]);
assert.equal(decide(prepared, duplicate), 'block');
console.log('✔ Précontrôle fictif par structure : première utilisation confirmée, variantes et anomalies distinctes, aucun accès disque');
