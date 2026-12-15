import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { createDemo, fakeSnapshot, verifyDemo } from '../backup-prototype/demo.ts';
import { localFileKey } from '../backup-prototype/windows/url-policy.ts';
import { createRecoveryKey, sealTestSnapshot } from '../backup-prototype/memory.ts';

assert.equal(localFileKey('file:///C:/TEMP/Nsabc.TMP/app/INDEX.HTML', true), localFileKey('file:///c:/temp/nsabc.tmp/app/index.html', true));
assert.notEqual(localFileKey('file:///C:/TEMP/OTHER/app/index.html', true), localFileKey('file:///c:/temp/nsabc.tmp/app/index.html', true));
assert.equal(localFileKey('https://example.org/index.html', true), null);
assert.equal(localFileKey('file:///C:/temp/index.html?query=1', true), null);
assert.equal(localFileKey('file:///C:/temp/index.html#fragment', true), null);
const demo = createDemo();
assert.equal(verifyDemo(demo.key, demo.archive).count, 27);
assert.throws(() => verifyDemo(createRecoveryKey(), demo.archive));
assert.throws(() => verifyDemo(demo.key, `${demo.archive}a`));
assert.throws(() => verifyDemo(demo.key, 'A'.repeat(3_000_001)));
const foreignKey = createRecoveryKey();
const other = fakeSnapshot();
other.accounts[0].label = 'autre compte';
assert.throws(() => verifyDemo(foreignKey, sealTestSnapshot(other, foreignKey).toString('base64')));

// Vérifie le parcours de la fenêtre dans un DOM isolé, sans Electron ni réseau.
const root = new URL('../backup-prototype/windows/', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const renderer = await readFile(new URL('renderer.js', root), 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'file:///fictif/index.html' });
dom.window.fictif = { create: async () => createDemo(), verify: async (key, archive) => {
  try { return { ok: true, ...verifyDemo(key, archive) }; } catch { return { ok: false }; }
}, saveFile: async () => ({status: 'saved', name: 'fichier-fictif.bcmtest'}), readFile: async () => ({status: 'verified', count: 27}) };
dom.window.eval(renderer);
dom.window.document.querySelector('#create').click();
await new Promise((resolve) => setImmediate(resolve));
assert.ok(dom.window.document.querySelector('#key').value);
assert.ok(dom.window.document.querySelector('#archive').value);
dom.window.document.querySelector('#verify').click();
await new Promise((resolve) => setImmediate(resolve));
assert.match(dom.window.document.querySelector('#result').textContent, /27 comptes fictifs vérifiés/);
dom.window.document.querySelector('#save-file').click();
await new Promise((resolve) => setImmediate(resolve));
assert.match(dom.window.document.querySelector('#save-result').textContent, /Fichier fictif enregistré/);
dom.window.document.querySelector('#read-file').click();
await new Promise((resolve) => setImmediate(resolve));
assert.match(dom.window.document.querySelector('#read-result').textContent, /27 comptes fictifs relus/);
dom.window.document.querySelector('#key').value = createRecoveryKey();
dom.window.document.querySelector('#verify').click();
await new Promise((resolve) => setImmediate(resolve));
assert.match(dom.window.document.querySelector('#result').textContent, /Clé incorrecte/);
dom.window.close();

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
runInNewContext(bundle, { require: mockRequire, __dirname: fakeDir, Buffer, console, process, URL });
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
const viaIpc = handlers.get('fictif:create')({ sender: { id: 7 } });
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
console.log('✔ Essai isolé : 27 comptes fictifs, interface, profil séparé, réseau bloqué et aucune restauration réelle');
