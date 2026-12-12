import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OwnedTDriveService } from '../tdrive/owned-service.ts';

// Simulation locale seulement ; les scripts POSIX ne sont pas des .exe Windows.
if (process.platform !== 'win32') {
  const dir = await mkdtemp(join(tmpdir(), 'boitier-tdrive-service-'));
  const exe = join(dir, 'tdrive.exe');
  const pidFile = join(dir, 'fake.pid');
  const stopFile = join(dir, 'fake.stop');
  try {
    const script = `#!/usr/bin/env node\nconst fs=require('fs'); const args=process.argv.slice(2); const pidFile=${JSON.stringify(pidFile)}, stopFile=${JSON.stringify(stopFile)};\nif(args[0]==='daemon'&&args[1]==='start'){fs.writeFileSync(pidFile,String(process.pid)); const timer=setInterval(()=>{if(fs.existsSync(stopFile)){clearInterval(timer);process.exit(0)}},25);setTimeout(()=>process.exit(0),6000)}\nelse if(args[0]==='status'){if(!fs.existsSync(pidFile)||fs.existsSync(stopFile))process.exit(1);console.log(JSON.stringify({schema_version:1,ok:true,command:'status',data:{pid:Number(fs.readFileSync(pidFile,'utf8'))}}))}\nelse if(args[0]==='daemon'&&args[1]==='stop'){fs.writeFileSync(stopFile,'stop')}\nelse process.exit(1);\n`;
    await writeFile(exe, script);
    await chmod(exe, 0o700);
    const service = new OwnedTDriveService(exe);
    assert.equal(await service.start(), 'owned');
    assert.equal(await service.isOwnedAndRunning(), true);
    assert.equal(await service.stop(), 'stopped');
    assert.equal(await service.isOwnedAndRunning(), false);
    console.log('✔ TDrive : démarrage et arrêt gracieux avec processus local factice ; aucun réseau');
  } finally { await rm(dir, { recursive: true, force: true }); }
}
