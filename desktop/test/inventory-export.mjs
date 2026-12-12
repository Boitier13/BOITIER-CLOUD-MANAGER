/**
 * Vérifie la mise en forme de l'inventaire (module pur, sans navigateur).
 *
 * Ce qui est contrôlé ici casserait silencieusement à l'usage :
 * - un CSV qu'Excel ouvre en une seule colonne, ou sans accents ;
 * - un nom de fichier qui devient une formule Excel (`=…`) ;
 * - un nom contenant `<script>` qui casse le rapport HTML ;
 * - un résumé par compte qui compte les erreurs comme des fichiers.
 *
 * Lancement : node desktop/test/inventory-export.mjs
 */

import assert from 'node:assert/strict';
import {
  inventoryFileName,
  inventoryToCsv,
  inventoryToHtml,
  summarizeInventory,
} from '../../src/lib/inventoryFormat.ts';

const entries = [
  {
    provider: 'gdrive', providerName: 'Google Drive',
    accountName: 'Boitier', accountEmail: 'boitier@example.com',
    path: '/', parentPath: '', name: '(Racine)', kind: 'folder',
    size: 0, modified: '', mimeType: '', status: 'OK', message: 'Racine du compte',
  },
  {
    provider: 'gdrive', providerName: 'Google Drive',
    accountName: 'Boitier', accountEmail: 'boitier@example.com',
    path: '/Documents/Rapport; "final".pdf', parentPath: '/Documents',
    name: 'Rapport; "final".pdf', kind: 'file',
    size: 2048, modified: '2026-01-02T03:04:05.000Z',
    mimeType: 'application/pdf', status: 'OK', message: '',
  },
  {
    provider: 'gdrive', providerName: 'Google Drive',
    accountName: 'Boitier', accountEmail: 'boitier@example.com',
    path: '/=cmd|<script>alert(1)</script>.xlsx', parentPath: '/',
    name: '=cmd|<script>alert(1)</script>.xlsx', kind: 'file',
    size: 10, modified: '', mimeType: '', status: 'OK', message: '',
  },
  {
    provider: 'mega', providerName: 'MEGA',
    accountName: 'Archives', accountEmail: 'archives@example.com',
    path: '/Privé', parentPath: '/', name: 'Privé', kind: 'error',
    size: 0, modified: '', mimeType: '', status: 'Erreur',
    message: 'Dossier illisible : accès refusé',
  },
];

/* --- CSV ------------------------------------------------------------------ */
const csv = inventoryToCsv(entries, new Date('2026-02-03T04:05:06'));
assert.ok(csv.startsWith('\uFEFF'), 'le CSV commence par le BOM UTF-8 (accents dans Excel)');
const lines = csv.trimEnd().split('\r\n');
assert.equal(lines.length, 1 + entries.length, 'une ligne d’en-tête + une ligne par élément');
assert.ok(
  lines[0].startsWith('\uFEFFCloud;Compte;Adresse du compte;Chemin complet;'),
  'en-têtes français séparés par des points-virgules',
);
assert.ok(
  lines.some((line) => line.includes('"/Documents/Rapport; ""final"".pdf"')),
  'les guillemets et points-virgules des noms sont échappés',
);
assert.ok(
  lines.some((line) => line.includes("'=cmd|")),
  'un nom commençant par = est neutralisé (pas une formule Excel)',
);

/* --- HTML ------------------------------------------------------------------ */
const html = inventoryToHtml(entries, new Date('2026-02-03T04:05:06'));
assert.match(html, /<!doctype html>/i);
assert.match(html, /Arborescence/);
assert.match(html, /<details class="account-tree" open>/);
assert.match(html, /Rapport; &quot;final&quot;\.pdf/);
assert.ok(!html.includes('<script>alert(1)</script>'), 'les noms de fichiers sont échappés dans le HTML');
assert.match(html, /id="q"/, 'le rapport HTML a sa recherche intégrée');
assert.match(html, /Enregistrer au format PDF/);
assert.match(html, /Document Word \(\.docx\)/);

/* --- Résumé ---------------------------------------------------------------- */
const summaries = summarizeInventory(entries);
assert.equal(summaries.length, 2);
const google = summaries.find((item) => item.provider === 'gdrive');
const mega = summaries.find((item) => item.provider === 'mega');
assert.deepEqual(
  { files: google.files, folders: google.folders, errors: google.errors, bytes: google.bytes },
  { files: 2, folders: 1, errors: 0, bytes: 2058 },
);
assert.equal(mega.errors, 1, 'une erreur est comptée comme erreur, pas comme fichier');
assert.equal(mega.files, 0);

/* --- Nom de fichier --------------------------------------------------------- */
assert.equal(
  inventoryFileName('csv', new Date('2026-02-03T04:05:06')),
  'inventaire-clouds-20260203-0405.csv',
);

console.log('✔ inventaire : CSV, HTML, résumé et nom de fichier conformes');
