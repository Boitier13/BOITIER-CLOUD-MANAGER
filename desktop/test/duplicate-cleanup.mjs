/**
 * Vérifie le plan et l'exécution du nettoyage des doublons, sans aucun cloud
 * réel : les fournisseurs sont remplacés par des fonctions locales.
 *
 * Les points contrôlés sont ceux qui protègent l'utilisateur :
 * - priorité TeraBox → Shadow Drive → Google Drive → MEGA ;
 * - un même fichier distant vu deux fois n'est jamais proposé ;
 * - un exemplaire conservé ou une copie qui a changé depuis l'inventaire
 *   bloque la suppression ;
 * - le rapport CSV garde la trace de chaque décision.
 */

import assert from 'node:assert/strict';
import {
  buildDuplicatePlan,
  normalizeDuplicateName,
} from '../../src/lib/duplicates.ts';
import {
  duplicateCleanupReportToCsv,
  executeDuplicateCleanup,
} from '../../src/lib/duplicateCleanup.ts';
import { MegaService } from '../mega/service.ts';

const entry = ({
  provider,
  providerName,
  email,
  path,
  remoteId,
  size = 100,
  modified = '2026-01-01T00:00:00.000Z',
}) => ({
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
  modified,
  mimeType: 'video/mp4',
  status: 'OK',
  message: '',
});

assert.equal(normalizeDuplicateName("L'Été (2026) — Final.MP4"), 'l ete 2026 final mp4');

const tera = entry({
  provider: 'terabox', providerName: 'TeraBox', email: 'boitierfirst8@gmail.com',
  path: '/DISQUE DUR 2/Film (Final).mp4', remoteId: 'tb-keeper',
});
const shadow = entry({
  provider: 'shadow', providerName: 'Shadow Drive', email: 'boitier.first7-3384',
  path: '/FILMS/Film Final.mp4', remoteId: 'shadow-copy',
});
const google = entry({
  provider: 'gdrive', providerName: 'Google Drive', email: 'boitierecup@gmail.com',
  path: '/films/film-final.mp4', remoteId: 'google-copy',
});
const mega = entry({
  provider: 'mega', providerName: 'MEGA', email: 'boitierfirst7@gmail.com',
  path: '/FILMS/FILM FINAL.mp4', remoteId: 'mega-copy',
});
const repeatedView = entry({
  provider: 'shadow', providerName: 'Shadow Drive', email: 'boitier.first7-3384',
  path: '/AUTRE/Film Final.mp4', remoteId: 'shadow-copy',
});

const plan = buildDuplicatePlan([mega, google, repeatedView, shadow, tera]);
assert.equal(plan.groups.length, 1, 'le même identifiant distant vu deux fois est exclu');
assert.equal(plan.groups[0].keeper.remoteId, 'tb-keeper', 'TeraBox est conservé en priorité');
assert.deepEqual(
  plan.groups[0].candidates.map((candidate) => candidate.provider),
  ['mega', 'gdrive'],
  'les copies sont traitées des fournisseurs les moins prioritaires vers les plus prioritaires',
);
assert.equal(plan.potentialBytes, 200);

const [first] = plan.candidates;
assert.ok(first);

const actualById = new Map(
  [tera, shadow, google, mega].map((item) => [
    item.remoteId,
    {
      id: item.remoteId,
      name: item.name,
      kind: 'file',
      mimeType: item.mimeType,
      size: item.size,
      modified: item.modified,
    },
  ]),
);
const trashed = [];
const successful = await executeDuplicateCleanup(plan.candidates.slice(0, 1), {
  delayMs: 0,
  inspect: async (_accountId, fileId) => {
    const actual = actualById.get(fileId);
    if (!actual) throw new Error('introuvable');
    return actual;
  },
  trash: async (request) => {
    trashed.push(request);
    return { trashed: true, name: request.expected.name };
  },
});
assert.equal(successful.results[0].status, 'trashed');
assert.equal(trashed[0].fileId, 'mega-copy');
assert.equal(trashed[0].expected.size, 100);

const changedCandidate = await executeDuplicateCleanup(plan.candidates.slice(0, 1), {
  delayMs: 0,
  inspect: async (_accountId, fileId) => {
    const actual = { ...actualById.get(fileId) };
    if (fileId === 'mega-copy') actual.size = 101;
    return actual;
  },
  trash: async () => { throw new Error('ne doit pas être appelé'); },
});
assert.equal(changedCandidate.results[0].status, 'skipped');
assert.match(changedCandidate.results[0].message, /taille a changé/);

const changedKeeper = await executeDuplicateCleanup(plan.candidates.slice(0, 1), {
  delayMs: 0,
  inspect: async (_accountId, fileId) => {
    const actual = { ...actualById.get(fileId) };
    if (fileId === 'tb-keeper') actual.modified = '2026-02-01T00:00:00.000Z';
    return actual;
  },
  trash: async () => { throw new Error('ne doit pas être appelé'); },
});
assert.equal(changedKeeper.results[0].status, 'error');
assert.match(changedKeeper.results[0].message, /Exemplaire à conserver non confirmé/);

const report = duplicateCleanupReportToCsv(successful.results, new Date('2026-03-04T05:06:07Z'));
assert.match(report, /Mis à la corbeille/);
assert.match(report, /FILM FINAL\.mp4/);
assert.match(report, /TeraBox/);

/* --- MEGA : delete(false), jamais delete(true) --------------------------- */
let permanentArgument;
const megaNode = {
  nodeId: 'mega-node',
  name: 'Copie.mp4',
  size: 42,
  directory: false,
  timestamp: 1767225600,
  parent: { nodeId: 'root' },
  delete: async (permanent) => { permanentArgument = permanent; },
};
const megaStorage = {
  files: { 'mega-node': megaNode },
  root: { nodeId: 'root' },
  trash: { nodeId: 'trash' },
};
const megaService = new MegaService({
  session: {
    retenir() {},
    relacher() {},
    storage: async () => megaStorage,
    mesurer: async () => ({ usedBytes: 0, quotaBytes: 0 }),
  },
  emitDownload() {},
  emitUpload() {},
  fallbackDir: async () => '',
});
const megaResult = await megaService.trash({
  accountId: 'mega-account',
  fileId: 'mega-node',
  expected: { name: 'Copie.mp4', size: 42, modified: '2026-01-01T00:00:00.000Z' },
});
assert.equal(megaResult.trashed, true);
assert.equal(permanentArgument, false, 'MEGA doit utiliser la corbeille, pas la suppression définitive');

console.log('✔ doublons : priorités, exclusions, revérifications, rapport et corbeille MEGA vérifiés');
