/**
 * Vérifie le document lisible du plan des doublons (CSV + HTML), sans aucun
 * cloud réel : c'est ce document que l'utilisateur relit avant de supprimer.
 *
 * Points contrôlés :
 * - l'exemplaire conservé est marqué « A GARDER », chaque copie « A
 *   SUPPRIMER - A VERIFIER », avec cloud, compte et chemin complet ;
 * - le CSV est un tableau Excel propre (BOM, point-virgule, échappements) ;
 * - le HTML est autonome, échappe les noms dangereux et signale un
 *   inventaire partiel.
 */

import assert from 'node:assert/strict';
import { buildDuplicatePlan } from '../../src/lib/duplicates.ts';
import {
  duplicatePlanFileName,
  duplicatePlanToCsv,
  duplicatePlanToHtml,
} from '../../src/lib/duplicatePlanFormat.ts';

const entry = ({ provider, providerName, email, path, remoteId, size = 100 }) => ({
  provider,
  providerName,
  accountName: email,
  accountEmail: email,
  remoteId,
  remoteAccountId: `${provider}-${email}`,
  path,
  parentPath: path.slice(0, path.lastIndexOf('/')) || '/',
  name: path.split('/').pop(),
  kind: 'file',
  size,
  modified: '2026-01-01T00:00:00.000Z',
  mimeType: 'video/mp4',
  status: 'OK',
  message: '',
});

const plan = buildDuplicatePlan([
  entry({ provider: 'terabox', providerName: 'TeraBox', email: 'boitierfirst7@gmail.com', path: '/Films/Film Final.mp4', remoteId: 'tera-1' }),
  entry({ provider: 'mega', providerName: 'MEGA', email: 'boitierfirst8@gmail.com', path: '/Copies/film-final.mp4', remoteId: 'mega-1' }),
  entry({ provider: 'gdrive', providerName: 'Google Drive', email: 'boitierecup@gmail.com', path: '/Divers/Film final.mp4', remoteId: 'g-1' }),
]);
assert.equal(plan.groups.length, 1);
assert.equal(plan.candidateCount, 2);

/* --- CSV ----------------------------------------------------------------- */
const csv = duplicatePlanToCsv(plan, new Date('2026-12-02T21:30:00'));
assert.ok(csv.startsWith('\uFEFF'), 'BOM UTF-8 pour Excel');
const lines = csv.trimEnd().split('\r\n');
assert.equal(lines.length, 4, 'en-tête + gardé + 2 copies');
assert.ok(lines[0].includes('Décision') && lines[0].includes('Chemin complet'));
const keeperLine = lines.find((line) => line.includes('A GARDER'));
const dropLines = lines.filter((line) => line.includes('A SUPPRIMER - A VERIFIER'));
assert.ok(keeperLine?.includes('TeraBox') && keeperLine.includes('/Films/Film Final.mp4'));
assert.equal(dropLines.length, 2);
assert.ok(dropLines.every((line) => line.includes('/Films/Film Final.mp4')), 'chaque copie désigne l’exemplaire conservé');
assert.ok(dropLines.some((line) => line.includes('MEGA') && line.includes('/Copies/film-final.mp4')));

/* --- HTML ---------------------------------------------------------------- */
const html = duplicatePlanToHtml(plan, new Date('2026-12-02T21:30:00'));
assert.ok(html.startsWith('<!doctype html>'));
assert.ok(html.includes('À GARDER') && html.includes('À SUPPRIMER — À VÉRIFIER'));
assert.ok(html.includes('Groupe 1') && html.includes('/Copies/film-final.mp4'));
assert.ok(html.includes('Doublons probables, pas prouvés'));
assert.ok(html.includes('lot de test de 10 copies'));
assert.ok(!html.includes('Inventaire partiel'), 'pas d’alerte sur un inventaire complet');
assert.ok(
  duplicatePlanToHtml(plan, new Date(), { partial: true }).includes('Inventaire partiel'),
  'un inventaire interrompu est signalé dans le document',
);

/* Échappement : un nom hostile ne doit pas devenir du HTML actif. */
const hostile = buildDuplicatePlan([
  entry({ provider: 'terabox', providerName: 'TeraBox', email: 'a@example.com', path: '/x/<script>alert(1)</script>.mp4', remoteId: 'h1' }),
  entry({ provider: 'mega', providerName: 'MEGA', email: 'b@example.com', path: '/y/<script>alert(1)</script>.mp4', remoteId: 'h2' }),
]);
const hostileHtml = duplicatePlanToHtml(hostile, new Date());
assert.ok(!hostileHtml.includes('<script>alert(1)</script>'), 'nom de fichier échappé');
assert.ok(hostileHtml.includes('&lt;script&gt;'));

/* --- Nom de fichier -------------------------------------------------------- */
assert.equal(
  duplicatePlanFileName('html', new Date('2026-12-02T21:05:00')),
  'plan-doublons-20261202-2105.html',
);
assert.equal(
  duplicatePlanFileName('csv', new Date('2026-12-02T21:05:00')),
  'plan-doublons-20261202-2105.csv',
);

console.log('Plan des doublons : CSV et HTML lisibles vérifiés.');
