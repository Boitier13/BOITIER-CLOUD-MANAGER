import assert from 'node:assert/strict';
import { inspectTDrive } from '../tdrive/diagnostic.ts';

const envelope = (command, data) => JSON.stringify({ schema_version: 1, ok: true, command, data });
const commands = ['version', 'commands', 'status', 'drives', 'ls', 'mkdir', 'put'];
const calls = [];
const responses = {
  version: envelope('version', { version: 'v2.4.0', protocol: 3 }),
  commands: envelope('commands', { commands: commands.map((name) => ({ name })) }),
  status: envelope('status', { active_channel_id: 123, vault_available: true, vault_configured: true, vault_unlocked: false, vault_hint: 'secret-do-not-expose', current_path: '/private-path' }),
};
const run = async (_path, cmd) => { calls.push(cmd); return responses[cmd]; };
const active = await inspectTDrive('/selected/tdrive.exe', run);
assert.deepEqual(calls, ['version', 'commands', 'status']);
assert.deepEqual(active, { cli: 'compatible', version: 'v2.4.0', daemon: 'responding', driveSelected: true, vault: 'locked' });
assert.ok(!JSON.stringify(active).includes('secret-do-not-expose'));
assert.ok(!JSON.stringify(active).includes('private-path'));

calls.length = 0;
assert.equal((await inspectTDrive('/selected/other.exe', run)).cli, 'unavailable');
assert.deepEqual(calls, []);
const offline = await inspectTDrive('/selected/tdrive.exe', async (p, cmd) => {
  if (cmd === 'status') throw Error('auth token should never appear');
  return run(p, cmd);
});
assert.equal(offline.cli, 'compatible');
assert.equal(offline.daemon, 'unavailable');
assert.equal(offline.driveSelected, null);
assert.equal(offline.vault, 'unknown');
assert.ok(!JSON.stringify(offline).includes('auth token'));

calls.length = 0;
const unknown = await inspectTDrive('/selected/tdrive.exe', async (_p, cmd) => {
  calls.push(cmd); return envelope('version', { version: 'v9.0.0', protocol: 3 });
});
assert.equal(unknown.cli, 'incompatible');
assert.deepEqual(calls, ['version']);
const badSchema = await inspectTDrive('/selected/tdrive.exe', async () => '{"schema_version":2,"ok":true}');
assert.equal(badSchema.cli, 'unavailable');
const incomplete = await inspectTDrive('/selected/tdrive.exe', async (_p, cmd) => cmd === 'version' ? responses.version : envelope('commands', { commands: [] }));
assert.equal(incomplete.cli, 'incompatible');
const malformed = await inspectTDrive('/selected/tdrive.exe', async (_p, cmd) => cmd === 'status' ? envelope('status', { active_channel_id: 0 }) : responses[cmd]);
assert.equal(malformed.daemon, 'unavailable');
assert.equal(malformed.driveSelected, null);
console.log('✔ TDrive : diagnostic isolé, hors ligne, sorties sensibles filtrées et échecs prudents');

// Intégration sans Telegram : un exécutable de test reçoit les seuls arguments
// permis. Sur Windows, les scripts POSIX ne sont pas des exécutables natifs.
if (process.platform !== 'win32') {
  const { mkdtemp, writeFile, chmod, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'tdrive-diagnostic-'));
  try {
    const exe = join(dir, 'tdrive.exe');
    const output = join(dir, 'args.log');
    const payload = JSON.stringify(responses);
    await writeFile(exe, `#!/usr/bin/env node\nconst fs = require('fs'); fs.appendFileSync(${JSON.stringify(output)}, JSON.stringify(process.argv.slice(2))+'\\n'); const data=${payload}; if (data[process.argv[2]]) console.log(data[process.argv[2]]); else process.exit(2);\n`);
    await chmod(exe, 0o700);
    const result = await inspectTDrive(exe);
    assert.equal(result.cli, 'compatible');
    assert.equal(result.daemon, 'responding');
    assert.deepEqual((await readFile(output, 'utf8')).trim().split('\n').map(JSON.parse), [
      ['version', '--json'], ['commands', '--json'], ['status', '--json', '--non-interactive', '--timeout', '3s'],
    ]);
    console.log('✔ TDrive : sélection locale et appels strictement limités au diagnostic');
  } finally { await rm(dir, { recursive: true, force: true }); }
}
