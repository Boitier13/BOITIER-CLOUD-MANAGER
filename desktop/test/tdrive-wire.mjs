/**
 * Écriture TDrive : notre application doit publier des opérations
 * strictement compatibles avec le wire Go de TDrive
 * (backend/projection/wire.go + backend/services/file/upload.go) —
 * sinon ni TDrive ni notre projection ne placent les fichiers envoyés.
 */
import assert from 'node:assert/strict';
import {
  echapperNom,
  formatFichier,
  formatMkdir,
  nouveauIdDossier,
} from '../telegram/tdrive.ts';

/* --- Échappement des noms (contrepartie exacte de url.QueryEscape) ------- */

assert.equal(echapperNom('simple.txt'), 'simple.txt');
assert.equal(echapperNom('avec espace'), 'avec+espace');
assert.equal(echapperNom('déjà français'), 'd%C3%A9j%C3%A0+fran%C3%A7ais');
assert.equal(echapperNom("l'ami (lui) !"), 'l%27ami+%28lui%29+%21');
// Go échappe tout sauf alphanumériques et -_.~ : `*` devient %2A alors
// qu'encodeURIComponent le laisse passer — d'où la substitution manuelle.
assert.equal(echapperNom('a*b_c-d.e'), 'a%2Ab_c-d.e');
assert.equal(echapperNom('déjà-vu_1.0~'), 'd%C3%A9j%C3%A0-vu_1.0~');
// Symétrie : le décodeur du journal (decoderNom) doit retrouver le nom.
const nom = 'Saison 1 : l’été (2026) & l’hiver *';

/* --- mkdir ---------------------------------------------------------------- */

const obj = nouveauIdDossier();
assert.ok(obj.startsWith('d:'), 'identifiant de dossier TDrive');
assert.equal(obj.length, 'd:'.length + 36, 'uuid v4 complet');
assert.notEqual(nouveauIdDossier(), obj, 'deux dossiers, deux id');

const mkdir = formatMkdir(obj, '', 'BOITIER_CLOUD');
assert.equal(mkdir, `TDX1|t=mkdir|obj=${obj}|p=|n=BOITIER_CLOUD`);
assert.ok(mkdir.startsWith('TDX1|t=mkdir|'), 'en-tête lisible par TDrive');

const imbrique = formatMkdir(obj, 'd:parent-1', 'Série');
assert.equal(imbrique, `TDX1|t=mkdir|obj=${obj}|p=d:parent-1|n=S%C3%A9rie`);

/* --- Fichier t=f ---------------------------------------------------------- */

const legende = formatFichier('', 'film.mkv', 1048576, 1766544000);
assert.equal(legende, 'TDX1|t=f|p=|n=film.mkv|sz=1048576|ts=1766544000\nTDrive: film.mkv');
assert.equal(legende.split('\n').length, 2, 'en-tête puis ligne lisible');
assert.equal(legende.split('\n')[1], 'TDrive: film.mkv', 'fidèle au wire Go');

// `sz` et `ts` ne s'écrivent que s'ils sont positifs (appendFileAttrs).
assert.equal(formatFichier('d:x', 'n.txt', 0, 0), 'TDX1|t=f|p=d:x|n=n.txt\nTDrive: n.txt');
assert.ok(
  formatFichier('d:x', nom, 42, 1700000000).startsWith(
    `TDX1|t=f|p=d:x|n=${echapperNom(nom)}|sz=42|ts=1700000000`,
  ),
  'nom complexe échappé comme Go',
);

// La première ligne est seule lue par la projection : le reste n'est que
// confort humain.
assert.ok(legende.startsWith('TDX1|t=f|'), 'première ligne = en-tête');

console.log('tdrive-écriture : format wire compatible TDrive — contrôles verts');
