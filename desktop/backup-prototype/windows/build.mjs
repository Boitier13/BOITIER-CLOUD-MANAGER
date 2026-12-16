import { build } from 'esbuild';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'dist');
await mkdir(out, { recursive: true });
await build({ entryPoints: [join(root, 'main.ts')], outfile: join(out, 'main.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'instance-test.ts')], outfile: join(out, 'instance-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
// Exécute le vrai ordre boot/main uniquement en CI, avec appData fictif,
// services interdits et whenReady neutralisé : jamais l'application installée.
const bootIsolation = {
  name: 'fictional-boot-isolation',
  setup(b) {
    b.onResolve({ filter: /.*/ }, args => {
      const importer = args.importer.replaceAll('\\', '/');
      if ((importer.endsWith('/desktop/boot.ts') || importer.endsWith('/desktop/main.ts')) && args.path === 'electron') return { path: 'electron-proxy', namespace: 'fictional-boot' };
      if (importer.endsWith('/desktop/main.ts') && !['electron', 'node:path', './paths.ts', './log.ts'].includes(args.path)) return { path: 'services-interdits', namespace: 'fictional-boot' };
      return null;
    });
    b.onLoad({ filter: /^electron-proxy$/, namespace: 'fictional-boot' }, () => ({ contents: `
      import { app as realApp } from 'electron';
      const context = globalThis.__bootFictif;
      if (!context || typeof context.appData !== 'string') throw new Error('Contexte fictif obligatoire.');
      export const app = new Proxy(realApp, { get(target, property) {
        if (property === 'getPath') return name => { if (name !== 'appData') throw new Error('Chemin interdit.'); return context.appData; };
        if (property === 'requestSingleInstanceLock') return () => { const result = target.requestSingleInstanceLock(); context.firstLock(result); return result; };
        if (property === 'whenReady') return () => { context.ready(); return new Promise(() => {}); };
        if (property === 'quit') return () => context.quit();
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }});
      export const dialog = { showErrorBox() { throw new Error('Dialogue interdit.'); } };
      export class BrowserWindow { static getAllWindows() { return []; } constructor() { throw new Error('Fenêtre interdite.'); } }
      export const ipcMain = {}, Menu = {}, Notification = {}, safeStorage = {}, shell = {};
    `, loader: 'js' }));
    b.onLoad({ filter: /^services-interdits$/, namespace: 'fictional-boot' }, () => ({ contents: `
      const forbidden = () => { throw new Error('Service interdit en CI fictive.'); };
      class Forbidden { constructor() { forbidden(); } }
      export class TransferReloadGuard {}
      export const registerIpc = forbidden, emitDownload = forbidden, emitUpdate = forbidden, emitUpload = forbidden, channels = {};
      export const MegaVault = Forbidden, MegaSession = Forbidden, MegaService = Forbidden, ShadowService = Forbidden, ShadowVault = Forbidden, TeraBoxVault = Forbidden, TeraBoxService = Forbidden;
      export const traceMiseAJour = forbidden, Updater = Forbidden, loadEnvFile = forbidden, readGoogleConfig = forbidden, defaultDownloadDir = forbidden;
      export const Vault = Forbidden, GoogleService = Forbidden, endpointsFromEnv = forbidden;
    `, loader: 'js' }));
  },
};
await build({ entryPoints: [join(root, 'boot-lock-test.ts')], outfile: join(out, 'boot-lock-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'], define: { 'process.env.BOITIER_TERABOX_TEST_BUILD': '"0"' }, plugins: [bootIsolation] });
await build({ entryPoints: [join(root, 'guarded-store-test.ts')], outfile: join(out, 'guarded-store-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'guarded-store-renderer.jsx')], outfile: join(out, 'guarded-store-renderer.js'), bundle: true, platform: 'browser', format: 'iife', target: 'chrome120', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } });
// Prototype CI uniquement : modifier EN MÉMOIRE une branche du chargeur. Le
// vrai fichier store.tsx et les fonctions de cloud restent intacts. Refuser de
// construire si la ligne attendue évolue ou apparaît plusieurs fois.
const fictionalEmptyStore = {
  name: 'fictional-empty-store',
  setup(b) {
    b.onLoad({ filter: /[/\\]src[/\\]store\.tsx$/ }, async args => {
      const source = await readFile(args.path, 'utf8');
      const original = 'if (!accounts.length) return initial;';
      if (source.split(original).length !== 2) throw new Error('Chargeur fictif modifié : réexamen nécessaire.');
      return { contents: source.replace(original, 'if (!accounts.length) return { ...initial, settings: { ...initial.settings, ...parsed.settings } };'), loader: 'tsx', resolveDir: dirname(args.path) };
    });
  },
};
await build({ entryPoints: [join(root, 'empty-settings-renderer.jsx')], outfile: join(out, 'empty-settings-renderer.js'), bundle: true, platform: 'browser', format: 'iife', target: 'chrome120', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, plugins: [fictionalEmptyStore] });

await build({ entryPoints: [join(root, 'settings-test.ts')], outfile: join(out, 'settings-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'dpapi-test.ts')], outfile: join(out, 'dpapi-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'closed-copy-test.ts')], outfile: join(out, 'closed-copy-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'dpapi-cross-test.ts')], outfile: join(out, 'dpapi-cross-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
// Uniquement pour le runner CI : vrai StoreProvider, Chromium isolé et pont fictif.
await build({ entryPoints: [join(root, 'startup-renderer-test.jsx')], outfile: join(out, 'startup-renderer-test.js'), bundle: true, platform: 'browser', format: 'iife', target: 'chrome120', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } });
for (const f of ['preload.cjs', 'index.html', 'renderer.js', 'style.css']) await copyFile(join(root, f), join(out, f));
console.log('Prototype fictif construit (aucun accès aux comptes).');
