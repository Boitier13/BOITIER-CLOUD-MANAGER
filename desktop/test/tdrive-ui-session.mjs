import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TDriveTestSession } from '../tdrive/ui-session.ts';
import { OwnedTDriveService } from '../tdrive/owned-service.ts';

const dir = await mkdtemp(join(tmpdir(), 'boitier-tdrive-ui-'));
const json = (command, data) => JSON.stringify({ schema_version: 1, ok: true, command, data });
try {
  let pid = null;
  let sent = 0;
  const calls = [];
  const child = { pid: 42, exitCode: null, signalCode: null, on: () => {} };
  const service = new OwnedTDriveService('fake', { statusPid: async () => pid, start: () => { pid = 42; return child; }, stop: async () => { pid = null; child.exitCode = 0; }, wait: async () => {} });
  const session = new TDriveTestSession(dir, {
    inspect: async () => ({ cli: 'compatible', daemon: 'unavailable', driveSelected: null, vault: 'unknown' }),
    newService: () => service,
    command: async (_exe, args) => {
      calls.push(args);
      if (args[0] === 'drives') return json('drives', { drives: [{ id: 5, title: 'Lecteur test', invite_link: 'secret' }] });
      if (args[0] === 'ls') {
        const path = args.at(-1);
        return json('ls', { drive: { id: 5 }, path, entries: path === '/' ? [{ type: 'folder', name: 'Dossier', path: '/Dossier' }] : [] });
      }
      throw Error('commande interdite');
    },
    send: async (_exe, _local, target) => { sent++; assert.deepEqual(target, { driveId: 5, folder: '/Dossier', name: 'essai.txt', size: 4 }); return { status: 'indeterminate' }; },
  });
  await session.start('fake');
  assert.equal(sent, 0);
  assert.deepEqual((await session.state()).drives, [{ id: 5, title: 'Lecteur test' }]);
  await assert.rejects(session.selectDrive(6));
  await session.selectDrive(5);
  await assert.rejects(session.openFolder('/non-autorise'));
  await session.openFolder('/Dossier');
  const file = join(dir, 'essai.txt');
  await writeFile(file, 'test');
  await session.chooseLocal(file);
  assert.deepEqual(await session.summary(), { drive: 'Lecteur test', folder: '/Dossier', file: 'essai.txt', size: 4 });
  assert.ok(!JSON.stringify(await session.state()).includes(dir));
  assert.equal(sent, 0);
  assert.deepEqual(await session.sendConfirmed(), { status: 'indeterminate' });
  assert.equal(sent, 1);
  await session.up();
  assert.equal((await session.state()).folder, '/');
  await session.stop();
  assert.equal((await session.state()).service, 'inactive');
  assert.ok(calls.every((args) => args[0] !== 'put'));
  console.log('✔ TDrive : choix contrôlé du lecteur, dossier et fichier ; aucun envoi réel');
} finally { await rm(dir, { recursive: true, force: true }); }
