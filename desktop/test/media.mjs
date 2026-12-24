/**
 * Nature de lecture : le nom d'un fichier cloud ment (doublon « ._2 » après
 * l'extension, pas d'extension du tout) — le bloc « nature de lecture » de
 * catalog.ts nettoie le nom, puis, à défaut, devine le conteneur sur les
 * premiers octets du flux.
 */
import assert from 'node:assert/strict';
import {
  extensionPropre,
  natureDesOctets,
  natureParExtension,
  nomSansDoublon,
} from '../../src/data/catalog.ts';

// — Doublons posés APRÈS l'extension ————————————————————————————————
assert.equal(nomSansDoublon('Épisode 1.mp4._2'), 'Épisode 1.mp4');
assert.equal(nomSansDoublon('Épisode 1.mp4'), 'Épisode 1.mp4');
assert.equal(nomSansDoublon('sans ext._2'), 'sans ext');
assert.equal(nomSansDoublon('archive._12'), 'archive');
assert.equal(nomSansDoublon('v2._2bis'), 'v2._2bis'); // pas un doublon

// — Extension propre ————————————————————————————————————————————————
assert.equal(extensionPropre('Black Clover - Episode 1.mkv._2 '), 'mkv');
assert.equal(extensionPropre('film.TS'), 'ts');
assert.equal(extensionPropre('sans ext._2'), '');
assert.equal(extensionPropre('film.mp4'), 'mp4');

// — Décision par extension ———————————————————————————————————————————
assert.equal(natureParExtension('mp4'), 'natif');
assert.equal(natureParExtension('webm'), 'natif');
assert.equal(natureParExtension('ts'), 'ts');
assert.equal(natureParExtension('flv'), 'ts');
// Extension connue mais non lisible ici : panneau système d'emblée,
// sans la moindre requête (le correctif des minutes d'« Analyse… »).
assert.equal(natureParExtension('mkv'), 'autre');
assert.equal(natureParExtension('avi'), 'autre');
assert.equal(natureParExtension('rmvb'), 'autre');
// Le nom ne dit rien : c'est la signature des octets qui décidera.
assert.equal(natureParExtension(''), null);
assert.equal(natureParExtension('_2'), null);
assert.equal(natureParExtension('xyz'), null);

// — Signature des octets (nom muet) ——————————————————————————————————
const octets = (jeu) => Uint8Array.from(jeu);
const latin1 = (texte) => new TextEncoder().encode(texte);

// ISO BMFF : boîte « ftyp » à l'octet 4.
const ftyp = octets([0, 0, 0, 24, ...latin1('ftyp'), 0, 0, 0, 0]);
assert.equal(natureDesOctets(ftyp), 'natif');

// EBML : WebM lisible en natif, Matroska non.
assert.equal(
  natureDesOctets(octets([0x1a, 0x45, 0xdf, 0xa3, ...latin1('webm')])),
  'natif',
);
assert.equal(
  natureDesOctets(octets([0x1a, 0x45, 0xdf, 0xa3, ...latin1('matroska')])),
  'autre',
);

// FLV : mpegts.js.
assert.equal(natureDesOctets(octets([0x46, 0x4c, 0x56, 1])), 'ts');

// Transport stream : synchro 0x47 en tête…
const ts = octets([0x47, 0, 0, 0]);
assert.equal(natureDesOctets(ts), 'ts');
// …ou décalée sur les frontières de paquets de 188 octets.
const tsDecale = new Uint8Array(400);
tsDecale[188] = 0x47;
tsDecale[376] = 0x47;
assert.equal(natureDesOctets(tsDecale), 'ts');

// AVI (RIFF) et fichier vide : lecture système.
const avi = octets([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20]);
assert.equal(natureDesOctets(avi), 'autre');
assert.equal(natureDesOctets(new Uint8Array(0)), 'autre');

console.log('✔ nature de lecture : doublons ._2, extension propre, signatures de conteneur');
