import assert from 'node:assert/strict';
import { readFile, stat, mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createFictionalCombinedDemo } from '../backup-prototype/vault-lab.ts';
import { writeFictionalFile, verifyFictionalFile } from '../backup-prototype/files.ts';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { createDemo, fakeSnapshot, verifyDemo } from '../backup-prototype/demo.ts';
import { localFileKey } from '../backup-prototype/windows/url-policy.ts';
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot } from '../backup-prototype/memory.ts';

assert.equal(localFileKey('file:///C:/TEMP/Nsabc.TMP/app/INDEX.HTML', true), localFileKey('file:///c:/temp/nsabc.tmp/app/index.html', true));
assert.notEqual(localFileKey('file:///C:/TEMP/OTHER/app/index.html', true), localFileKey('file:///c:/temp/nsabc.tmp/app/index.html', true));
assert.equal(localFileKey('https://example.org/index.html', true), null);
assert.equal(localFileKey('file:///C:/temp/index.html?query=1', true), null);
assert.equal(localFileKey('file:///C:/temp/index.html#fragment', true), null);
// Clé système simulée pour les essais locaux ; Electron Windows utilise DPAPI.
const simulatedKey = randomBytes(32);
const testSystem = {
  protect(text) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', simulatedKey, iv); return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]); },
  unprotect(bytes) { try { const d = createDecipheriv('aes-256-gcm', simulatedKey, bytes.subarray(0, 12)); d.setAuthTag(bytes.subarray(-16)); return Buffer.concat([d.update(bytes.subarray(12, -16)), d.final()]).toString('utf8'); } catch { return null; } },
};
// Contrôle la suppression normale du seul dossier temporaire créé, y compris
// lorsqu'un chiffrement fictif échoue au milieu de la préparation.
const isolatedTemp = await mkdtemp(join(tmpdir(), 'boitier-demo-temp-test-'));
const oldTemps = Object.fromEntries(['TEMP', 'TMP', 'TMPDIR'].map(name => [name, process.env[name]]));
let combinedDemo;
try {
  for (const name of Object.keys(oldTemps)) process.env[name] = isolatedTemp;
  combinedDemo = await createFictionalCombinedDemo(testSystem);
  assert.deepEqual(await readdir(isolatedTemp), []);
  let operations = 0;
  const failingSystem = { protect: text => ++operations === 3 ? null : testSystem.protect(text), unprotect: testSystem.unprotect };
  await assert.rejects(createFictionalCombinedDemo(failingSystem));
  assert.ok(operations >= 3);
  assert.deepEqual(await readdir(isolatedTemp), []);
} finally {
  for (const [name, value] of Object.entries(oldTemps)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  await rm(isolatedTemp, { recursive: true, force: true });
}
assert.deepEqual(verifyDemo(combinedDemo.key, combinedDemo.archive), { count: 27, favoritesCount: 4 });
assert.equal(Buffer.from(combinedDemo.archive, 'base64').includes(Buffer.from('fictif')), false);
const alteredCombined = openTestSnapshot(Buffer.from(combinedDemo.archive, 'base64'), combinedDemo.key);
alteredCombined.accounts[0].label = 'autre-donnee-inventee';
assert.throws(() => verifyDemo(combinedDemo.key, sealTestSnapshot(alteredCombined, combinedDemo.key).toString('base64')));
await assert.rejects(createFictionalCombinedDemo({ protect: () => null, unprotect: () => null }));
const demo = createDemo();
assert.deepEqual(verifyDemo(demo.key, demo.archive), { count: 27, favoritesCount: 4 });
const previous = { version: 1, accounts: [['google', 9], ['mega', 11], ['shadow', 4], ['terabox', 3]].flatMap(([provider, count]) => Array.from({ length: count }, (_, i) => ({ provider, id: `fictif-${provider}-${i + 1}`, label: `Compte fictif ${i + 1}`, credential: `donnee-fictive-${provider}-${i + 1}` }))), settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', organizeDownloads: true } };
const legacyKey = createRecoveryKey();
const legacyArchive = sealTestSnapshot(previous, legacyKey).toString('base64');
assert.deepEqual(verifyDemo(legacyKey, legacyArchive), { count: 27, favoritesCount: 0 });
const v2 = fakeSnapshot();
assert.equal(v2.version, 2);
for (const favorite of v2.favorites) assert.equal(v2.accounts.filter(account => account.provider === favorite.provider && account.id === favorite.accountId).length, 1);
const badLink = structuredClone(v2); badLink.favorites[0].accountId = 'fictif-absent';
assert.throws(() => sealTestSnapshot(badLink, legacyKey));
const duplicate = structuredClone(v2); duplicate.favorites.push(duplicate.favorites[0]);
assert.throws(() => sealTestSnapshot(duplicate, legacyKey));
const badFavorite = structuredClone(v2); badFavorite.favorites[0].label = 'un autre favori';
assert.throws(() => verifyDemo(legacyKey, sealTestSnapshot(badFavorite, legacyKey).toString('base64')));
assert.throws(() => verifyDemo(createRecoveryKey(), demo.archive));
assert.throws(() => verifyDemo(demo.key, `${demo.archive}a`));
assert.throws(() => verifyDemo(demo.key, 'A'.repeat(3_000_001)));
const foreignKey = createRecoveryKey();
const other = fakeSnapshot();
other.accounts[0].label = 'autre compte';
assert.throws(() => verifyDemo(foreignKey, sealTestSnapshot(other, foreignKey).toString('base64')));

// Parcours interface et vrai fichier fictif, dans un dossier temporaire isolé.
const root = new URL('../backup-prototype/windows/', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const renderer = await readFile(new URL('renderer.js', root), 'utf8');
const testDir = await mkdtemp(join(tmpdir(), 'BOITIER-UI-FICTIVE-'));
try {
  const forbidden = join(testDir, 'forbidden'), output = join(testDir, 'output');
  await mkdir(forbidden); await mkdir(output);
  let file;
  let calls = 0;
  const bridge = { create: async () => { calls++; return createFictionalCombinedDemo(testSystem); }, verify: async (key, archive) => {
    try { return { ok: true, ...verifyDemo(key, archive) }; } catch { return { ok: false }; }
  }, saveFile: async (key, archive) => {
    const saved = await writeFictionalFile(output, key, archive, [forbidden]);
    file = join(output, saved.name);
    return { status: 'saved', name: saved.name };
  }, readFile: async key => {
    try { return { status: 'verified', ...(await verifyFictionalFile(file, key, [forbidden])) }; }
    catch { return { status: 'invalid' }; }
  } };
  const makeDom = () => {
    const d = new JSDOM(html, { runScripts: 'outside-only', url: 'file:///fictif/index.html' });
    d.window.fictif = bridge; d.window.eval(renderer); return d;
  };
  const waitFor = async predicate => {
    for (let i = 0; i < 1000 && !predicate(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(predicate(), 'action de l’interface fictive expirée');
  };
  const dom = makeDom(), doc = dom.window.document, id = name => doc.getElementById(name);
  assert.match(html, /ne vérifie ni ne verrouille BOITIER/);
  assert.match(html, /Favoris[\s\S]*4 fictifs/);
  assert.match(html, /Google Drive principal[\s\S]*Pas encore disponible/);
  assert.equal((await readdir(output)).length, 0);
  assert.equal(id('key').type, 'password');
  assert.equal(id('toggle-key').getAttribute('aria-pressed'), 'false');
  id('toggle-key').click();
  assert.equal(id('key').type, 'text');
  assert.equal(id('toggle-key').getAttribute('aria-pressed'), 'true');
  id('toggle-key').click();
  assert.equal(id('key').type, 'password');
  id('app-open').click();
  assert.equal(id('create').disabled, true);
  id('create').click();
  assert.equal(calls, 0);
  id('app-closed').click();
  id('create').click();
  await waitFor(() => /créé en mémoire/.test(id('result').textContent));
  assert.match(id('result').textContent, /Aucun fichier de sauvegarde enregistré par cette action/);
  const savedKey = id('key').value;
  assert.ok(savedKey);
  assert.equal(id('key').type, 'password');
  id('toggle-key').click();
  assert.equal(id('key').type, 'text');
  assert.equal(id('key').value, savedKey);
  id('toggle-key').click();
  assert.equal(id('key').type, 'password');
  assert.equal((await readdir(output)).length, 0);
  id('verify').click();
  await waitFor(() => /27 comptes fictifs vérifiés/.test(id('result').textContent));
  id('key').value = createRecoveryKey();
  id('verify').click();
  await waitFor(() => /Clé incorrecte/.test(id('result').textContent));
  id('key').value = savedKey;
  id('save-file').click();
  await waitFor(() => /Fichier fictif enregistré/.test(id('save-result').textContent));
  assert.equal((await readdir(output)).length, 1);
  assert.equal(id('result').textContent, '');
  assert.match(id('save-result').textContent, /enregistré et relu/);
  const originalFile = file;
  const originalBytes = await readFile(originalFile);
  dom.window.close();
  // Une nouvelle fenêtre n'a pas d'archive en mémoire, mais relit le fichier.
  const reopened = makeDom(), doc2 = reopened.window.document;
  doc2.getElementById('key').value = createRecoveryKey();
  doc2.getElementById('read-file').click();
  await waitFor(() => /incorrecte/.test(doc2.getElementById('read-result').textContent));
  doc2.getElementById('key').value = savedKey;
  doc2.getElementById('read-file').click();
  await waitFor(() => /27 comptes fictifs relus.*4 favoris fictifs vérifiés/.test(doc2.getElementById('read-result').textContent));
  // Altère seulement une copie créée dans notre laboratoire, jamais l'original.
  const damaged = Buffer.from(originalBytes); damaged[damaged.length - 1] ^= 1;
  const damagedFile = join(output, 'BOITIER-ESSAI-FICTIF-000000000000000000000001.bcmtest');
  await writeFile(damagedFile, damaged, { flag: 'wx' });
  file = damagedFile;
  doc2.getElementById('read-file').click();
  await waitFor(() => /incorrecte ou fichier de test invalide/.test(doc2.getElementById('read-result').textContent));
  assert.deepEqual(await readFile(damagedFile), damaged);
  assert.deepEqual(await readFile(originalFile), originalBytes);
  const legacy = await writeFictionalFile(output, legacyKey, legacyArchive, [forbidden]);
  file = join(output, legacy.name);
  const legacyBefore = await readFile(file);
  doc2.getElementById('key').value = legacyKey;
  doc2.getElementById('read-file').click();
  await waitFor(() => /27 comptes fictifs relus.*0 favoris fictifs.*ancien fichier sans favoris/.test(doc2.getElementById('read-result').textContent));
  assert.deepEqual(await readFile(file), legacyBefore);
  const previousFile = await writeFictionalFile(output, demo.key, demo.archive, [forbidden]);
  file = join(output, previousFile.name);
  const previousBytes = await readFile(file);
  doc2.getElementById('key').value = demo.key;
  doc2.getElementById('read-file').click();
  await waitFor(() => /27 comptes fictifs relus.*4 favoris fictifs vérifiés/.test(doc2.getElementById('read-result').textContent));
  assert.deepEqual(await readFile(file), previousBytes);
  reopened.window.close();
} finally { await rm(testDir, { recursive: true, force: true }); }

// Lance le bundle principal avec Electron simulé, sans lire les vrais profils.
const bundle = await readFile(new URL('dist/main.cjs', root), 'utf8');
const paths = [];
const handlers = new Map();
let beforeRequest;
let permission;
let windowOptions;
let openHandler;
let navigateHandler;
let loaded;
const electron = {
  safeStorage: { isEncryptionAvailable: () => true, encryptString: testSystem.protect, decryptString: bytes => { const plain = testSystem.unprotect(bytes); if (plain === null) throw new Error('Erreur fictive'); return plain; } },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  app: { getPath: () => '/FAUX-APPDATA', setName() {}, setPath: (name, path) => paths.push([name, path]), disableHardwareAcceleration() {}, whenReady: async () => {}, on() {}, quit() {} },
  session: { defaultSession: { webRequest: { onBeforeRequest: (f) => { beforeRequest = f; } }, setPermissionRequestHandler: (f) => { permission = f; } } },
  ipcMain: { handle: (name, f) => handlers.set(name, f) },
  BrowserWindow: class {
    constructor(options) { windowOptions = options; this.webContents = { id: 7, setWindowOpenHandler: (f) => { openHandler = f; }, on: (_name, f) => { navigateHandler = f; } }; }
    isDestroyed() { return false; }
    async loadFile(p) { loaded = p; }
  },
};
const realRequire = createRequire(import.meta.url);
const mockRequire = (name) => {
  if (name === 'electron') return electron;
  if (name === 'node:fs') return { mkdtempSync: (p) => { assert.match(p, /BOITIER-ESSAI-SAUVEGARDE-/); return '/FAUX-PROFIL-ISOLE'; } };
  return realRequire(name);
};
const fakeDir = resolve('fake-prototype-window', 'dist');
runInNewContext(bundle, { require: mockRequire, __dirname: fakeDir, Buffer, console, process, URL, performance, setTimeout, clearTimeout });
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(paths, [['userData', '/FAUX-PROFIL-ISOLE'], ['sessionData', '/FAUX-PROFIL-ISOLE']]);
assert.equal(windowOptions.webPreferences.nodeIntegration, false);
assert.equal(windowOptions.webPreferences.contextIsolation, true);
assert.equal(windowOptions.webPreferences.sandbox, true);
assert.match(loaded, /index\.html$/);
for (const [url, cancel] of [['https://google.com/', true], ['http://127.0.0.1/', true], [pathToFileURL(resolve('google-accounts.enc')).href, true], ...['index.html', 'style.css', 'renderer.js'].map((name) => [pathToFileURL(join(fakeDir, name)).href, false])]) {
  let result;
  beforeRequest({ url }, (r) => { result = r.cancel; });
  assert.equal(result, cancel, url);
}
let granted = true;
permission({}, 'anything', (v) => { granted = v; });
assert.equal(granted, false);
assert.equal(openHandler().action, 'deny');
let prevented = false;
navigateHandler({ preventDefault: () => { prevented = true; } });
assert.equal(prevented, true);
assert.throws(() => handlers.get('fictif:create')({ sender: { id: 8 } }));
electron.safeStorage.isEncryptionAvailable = () => false;
assert.throws(() => handlers.get('fictif:create')({ sender: { id: 7 } }), /Chiffrement local indisponible/);
electron.safeStorage.isEncryptionAvailable = () => true;
const viaIpc = await handlers.get('fictif:create')({ sender: { id: 7 } });
assert.equal(handlers.get('fictif:verify')({ sender: { id: 7 } }, viaIpc.key, viaIpc.archive).count, 27);
assert.throws(() => handlers.get('fictif:verify')({ sender: { id: 8 } }, viaIpc.key, viaIpc.archive));
await assert.rejects(handlers.get('fictif:save-file')({ sender: { id: 8 } }, viaIpc.key, viaIpc.archive));
assert.equal((await handlers.get('fictif:save-file')({ sender: { id: 7 } }, viaIpc.key, viaIpc.archive)).status, 'cancelled');
assert.equal((await handlers.get('fictif:read-file')({ sender: { id: 7 } }, viaIpc.key)).status, 'cancelled');
await assert.rejects(handlers.get('fictif:read-file')({ sender: { id: 8 } }, viaIpc.key));
const config = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
assert.equal(config.build.appId, 'com.boitier.essaisauvegardefictive');
assert.equal(config.build.win.target[0].target, 'portable');
assert.ok(config.build.files.includes('!dist/dpapi-cross-test.cjs'));
assert.ok(config.build.files.includes('!dist/settings-test.cjs'));
assert.ok(config.build.files.includes('!dist/instance-test.cjs'));
assert.ok(config.build.files.includes('!dist/dpapi-test.cjs'), 'le test CI ne fait pas partie de la démonstration utilisateur');
for (const file of ['dist/main.cjs', 'dist/preload.cjs', 'dist/index.html', 'dist/style.css', 'dist/renderer.js', 'dist/dpapi-test.cjs', 'dist/dpapi-cross-test.cjs', 'dist/settings-test.cjs', 'dist/instance-test.cjs']) assert.ok((await stat(new URL(file, root))).isFile());
simulatedKey.fill(0);
console.log('✔ Essai isolé : archive des quatre coffres fictifs, anciens fichiers acceptés, interface et réseau bloqué');
