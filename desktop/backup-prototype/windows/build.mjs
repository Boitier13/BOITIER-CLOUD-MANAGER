import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'dist');
await mkdir(out, { recursive: true });
await build({ entryPoints: [join(root, 'main.ts')], outfile: join(out, 'main.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'instance-test.ts')], outfile: join(out, 'instance-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'settings-test.ts')], outfile: join(out, 'settings-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'dpapi-test.ts')], outfile: join(out, 'dpapi-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
await build({ entryPoints: [join(root, 'dpapi-cross-test.ts')], outfile: join(out, 'dpapi-cross-test.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['electron'] });
// Uniquement pour le runner CI : vrai StoreProvider, Chromium isolé et pont fictif.
await build({ entryPoints: [join(root, 'startup-renderer-test.jsx')], outfile: join(out, 'startup-renderer-test.js'), bundle: true, platform: 'browser', format: 'iife', target: 'chrome120', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } });
for (const f of ['preload.cjs', 'index.html', 'renderer.js', 'style.css']) await copyFile(join(root, f), join(out, f));
console.log('Prototype fictif construit (aucun accès aux comptes).');
