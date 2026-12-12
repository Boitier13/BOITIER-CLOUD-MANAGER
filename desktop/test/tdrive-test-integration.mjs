import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestCliAdapter } from '../tdrive/test-cli.ts';
import { TestUploadJournal } from '../tdrive/test-journal.ts';
import { runTestAttempt } from '../tdrive/test-attempt.ts';

// Pas de CLI réelle, de Telegram, ni d'envoi réseau. Windows ne lance pas un
// script POSIX comme exécutable ; les tests à adaptateur injecté restent actifs.
if (process.platform !== 'win32') {
  const dir = await mkdtemp(join(tmpdir(), 'boitier-tdrive-integration-'));
  try {
    const local = join(dir, 'essai.txt');
    const exe = join(dir, 'tdrive.exe');
    const flag = join(dir, 'fake-remote');
    const failFlag = join(dir, 'fake-fail');
    const log = join(dir, 'fake-calls');
    const target = { driveId: 123, folder: '/essai', name: 'essai.txt', size: 4 };
    const entry = { type: 'file', name: 'essai.txt', path: '/essai/essai.txt', msg_id: 42, size: 4 };
    await writeFile(local, 'test');
    const fake = `#!/usr/bin/env node\nconst fs = require('fs');\nconst args = process.argv.slice(2);\nfs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args)+'\\n');\nconst entry = ${JSON.stringify(entry)};\nconst drive = {id:123};\nconst flag = ${JSON.stringify(flag)};\nconst envelope = (command, data) => ({schema_version:1,ok:true,command,data});\nif (args[0] === 'ls') console.log(JSON.stringify(envelope('ls', {drive,path:'/essai',entries:fs.existsSync(flag)?[entry]:[]})));\nelse if (args[0] === 'put') {fs.writeFileSync(flag, 'simulated'); if (fs.existsSync(${JSON.stringify(failFlag)})) process.exit(2); console.log(JSON.stringify(envelope('put',{drive,entry})));}\nelse process.exit(1);\n`;
    await writeFile(exe, fake);
    await chmod(exe, 0o700);
    const journal = new TestUploadJournal(dir);
    const adapter = await createTestCliAdapter(exe, local, target);
    assert.deepEqual(await runTestAttempt(target, { ...adapter, journal }), { status: 'confirmed-metadata' });
    assert.equal((await journal.state()).status, 'confirmed-metadata');
    assert.equal(await readFile(local, 'utf8'), 'test');
    const calls = (await readFile(log, 'utf8')).trim().split('\n').map(JSON.parse);
    assert.deepEqual(calls.map((args) => args[0]), ['ls', 'put', 'ls']);
    assert.ok(calls.every((args) => !args.includes('--yes')));
    assert.equal(calls[1].at(-1), '/essai/essai.txt');

    // La CLI factice simule maintenant une écriture distante suivie d'une
    // réponse perdue : l'état doit rester indéterminé et interdire un second put.
    await rm(flag);
    await writeFile(failFlag, 'fail');
    const uncertainJournal = new TestUploadJournal(join(dir, 'autre-profil'));
    assert.deepEqual(await runTestAttempt(target, { ...adapter, journal: uncertainJournal }), { status: 'indeterminate' });
    assert.equal((await uncertainJournal.state()).status, 'indeterminate');
    assert.equal((await runTestAttempt(target, { ...adapter, journal: uncertainJournal })).status, 'blocked');
    const allCalls = (await readFile(log, 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(allCalls.filter((args) => args[0] === 'put').length, 2);
    assert.equal(await readFile(local, 'utf8'), 'test');
    console.log('✔ TDrive : intégration de bout en bout avec une CLI factice locale ; aucun réseau');
  } finally { await rm(dir, { recursive: true, force: true }); }
}
