/**
 * Ouverture d'un flux de lecture dans VLC : candidats d'installation et
 * contrôle d'adresse. VLC ne doit recevoir QUE l'adresse locale du
 * serveur de lecture (127.0.0.1 + jeton) — jamais un hôte inventé.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { candidatsVlc, estAdresseDeLecture } from '../vlc.ts';

// — Emplacements Windows (installateur standard + PATH) ————————————————
const win = candidatsVlc(
  { ProgramFiles: 'C:\\PF', 'ProgramFiles(x86)': 'C:\\PF86', LOCALAPPDATA: 'C:\\LA', PATH: 'C:\\tools' },
  'win32',
);
assert.ok(win.includes(join('C:\\PF', 'VideoLAN', 'VLC', 'vlc.exe')));
assert.ok(win.includes(join('C:\\PF86', 'VideoLAN', 'VLC', 'vlc.exe')));
assert.ok(win.includes(join('C:\\LA', 'Programs', 'VideoLAN', 'VLC', 'vlc.exe')));
assert.ok(win.includes(join('C:\\tools', 'vlc.exe')));

// — Linux et macOS ————————————————————————————————————————————————
// Toujours join() côté attendu : le test tourne aussi sur le runner
// Windows de la release, où join produit des « \ ».
const nix = candidatsVlc({ PATH: '/opt/bin' }, 'linux');
assert.ok(nix.includes(join('/usr/bin', 'vlc')));
assert.ok(nix.includes(join('/opt/bin', 'vlc')));
const mac = candidatsVlc({}, 'darwin');
assert.ok(mac.includes(join('/Applications/VLC.app/Contents/MacOS', 'vlc')));

// — Adresse de lecture : localhost uniquement ————————————————————————
const jeton = 'eyJhbGciOiJub25lIn0.abc123';
assert.ok(estAdresseDeLecture(`http://127.0.0.1:55962/${jeton}/terabox/compte/fichier?name=x.mp4`));
assert.ok(estAdresseDeLecture('http://127.0.0.1:8080/abc'));
// Refus de tout ce qui n'est pas le serveur local de lecture :
assert.equal(estAdresseDeLecture('http://evil.example.com/abc'), false);
assert.equal(estAdresseDeLecture('https://127.0.0.1:8080/abc'), false);
assert.equal(estAdresseDeLecture('http://192.168.1.10:8080/abc'), false);
assert.equal(estAdresseDeLecture('file:///C:/Windows/System32/calc.exe'), false);
assert.equal(estAdresseDeLecture('vlc://http://127.0.0.1:1/x'), false);
assert.equal(estAdresseDeLecture(''), false);

console.log('✔ VLC : emplacements, PATH et adresse locale uniquement');
