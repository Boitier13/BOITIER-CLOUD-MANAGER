/**
 * Type des fichiers affiché en colonne « TYPE » : c'est lui qui décide si la
 * ligne propose le bouton Lire. Trois couches, testées ici parce que leur
 * défaillance a fait deux fois le tour des rapports d'anomalies :
 * 1. le nom nettoyé (espace / retour ligne après l'extension),
 * 2. la catégorie TeraBox (fichier sans extension dans le nom),
 * 3. le mime réel du fournisseur (Telegram envoie le type du document).
 */
import assert from 'node:assert/strict';
import { detectType, typeFromProvider } from '../../src/data/catalog.ts';

// — 1. Nom nettoyé ————————————————————————————————————————————————
assert.equal(detectType('Black Clover - Saison 1 - Episode 1.mkv '), 'video');
assert.equal(detectType('film.ts\r'), 'video');
assert.equal(detectType('EPISODE.TS'), 'video'); // casse indifférente
assert.equal(detectType('capture.flv'), 'video');
assert.equal(detectType('ancien.avi'), 'video');
assert.equal(detectType('old.rmvb'), 'video');
assert.equal(detectType('sans-extension'), 'other');
assert.equal(detectType('notes.txt'), 'document');
assert.equal(detectType('archive.7z'), 'archive');

// Marqueur de doublon APRÈS l'extension (« ._2 ») : l'extension réelle
// doit être lue quand même — c'est le cas Black Clover.
assert.equal(detectType('Black Clover - Saison 1 - Episode 1.mkv._2'), 'video');
assert.equal(detectType('film.ts._2 '), 'video');
assert.equal(detectType('capture.flv._12'), 'video');
assert.equal(detectType('ancien.avi._2'), 'video');
assert.equal(detectType('sans ext._2'), 'other');

// — 2. Catégorie TeraBox ——————————————————————————————————————————
const SANS_EXT = 'Black Clover - Saison 1 - Episode 1';
const OCTET = 'application/octet-stream';
assert.equal(typeFromProvider(SANS_EXT, OCTET, 1), 'video');
assert.equal(typeFromProvider(SANS_EXT, OCTET, 2), 'audio');
assert.equal(typeFromProvider(SANS_EXT, OCTET, 3), 'image');
assert.equal(typeFromProvider(SANS_EXT, OCTET, 4), 'document');
assert.equal(typeFromProvider(SANS_EXT, OCTET), 'other'); // ni cat. ni ext.
assert.equal(typeFromProvider('notes.txt', OCTET), 'document');

// — 3. Mime réel du fournisseur ———————————————————————————————————
assert.equal(typeFromProvider(SANS_EXT, 'video/x-matroska'), 'video');
assert.equal(typeFromProvider('photo', 'image/jpeg'), 'image');
assert.equal(typeFromProvider('son', 'audio/mp3'), 'audio');

// — Fournisseur sans mime (Shadow, fixtures) : ne doit pas planter ————
assert.equal(typeFromProvider('preuve.txt', undefined), 'document');
assert.equal(typeFromProvider(SANS_EXT, undefined), 'other');

// — La catégorie l'emporte sur un nom trompeur ————————————————————————
assert.equal(typeFromProvider('notes.txt', OCTET, 1), 'video');

console.log('✔ typage des fichiers : nom nettoyé, catégorie TeraBox, mime réel');
