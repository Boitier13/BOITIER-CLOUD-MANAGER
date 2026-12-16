import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, stat, cp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runFictionalCrossProfileLab, archiveFictionalClosedCopy, observeFictionalClosedVaults, requireFictionalClosedStorage, verifyFictionalCombinedDemo, fictionalCombinedSourceState, prepareFictionalGoogleStartup, verifyFictionalCrossProfileTarget, resumeFictionalCrossProfileLab } from '../backup-prototype/vault-lab.ts';
import { createRecoveryKey, openTestSnapshot } from '../backup-prototype/memory.ts';
import { decideFictionalStartup } from '../backup-prototype/windows/fictional-startup-policy.ts';

function system() {
  const key = randomBytes(32);
  return {
    protect(text) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]); },
    unprotect(input) { try { const d = createDecipheriv('aes-256-gcm', key, input.subarray(0, 12)); d.setAuthTag(input.subarray(input.length - 16)); return Buffer.concat([d.update(input.subarray(12, input.length - 16)), d.final()]).toString('utf8'); } catch { return null; } },
  };
}
const fakePublic = await mkdtemp(join(tmpdir(), 'boitier-public-fictif-'));
const previousPublic = process.env.PUBLIC;
process.env.PUBLIC = fakePublic;
async function createRoot() {
  const root = join(fakePublic, `BOITIER-DPAPI-FICTIF-${randomBytes(16).toString('hex')}`);
  await mkdir(root);
  await writeFile(join(root, 'marqueur-fictif.txt'), 'BOITIER-DPAPI-CI-FICTIF-v1', { flag: 'wx' });
  return root;
}
function storage(initial = null) {
  let value = initial;
  return { read: async () => value, writeIfEmpty: async (next) => { if (value !== null) return false; value = next; return true; } };
}
try {
  const a = system(), b = system(), sidA = 'S-1-5-21-111-222-333-1001', sidB = 'S-1-5-21-111-222-333-1002';
  const root = await createRoot();
  const sourceStore = storage(fictionalCombinedSourceState()), targetStore = storage();
  let sourceCheckpoints = 0;
  await runFictionalCrossProfileLab('source', root, a, sidA, sourceStore, 'none', async () => {
    sourceCheckpoints++;
    assert.equal(await sourceStore.read(), fictionalCombinedSourceState());
    await assert.rejects(stat(join(root, 'archive-fictive.bin')), { code: 'ENOENT' });
    await assert.rejects(stat(join(root, 'coffres-cible-fictifs')), { code: 'ENOENT' });
  });
  assert.equal(sourceCheckpoints, 1);
  await mkdir(join(root, 'copie-protegee-fictive'));
  const partial = join(root, 'copie-protegee-fictive', 'coffres-partiels-fictifs');
  await mkdir(partial);
  const single = await readFile(join(root, 'coffres-source-fictifs', 'google-accounts.enc'));
  await writeFile(join(partial, 'google-accounts.enc'), single, { flag: 'wx' });
  assert.deepEqual(await observeFictionalClosedVaults(root, a, 'partial'), { status: 'unknown' });
  await assert.rejects(archiveFictionalClosedCopy(root, a, sidA, fictionalCombinedSourceState(), 'partial'), { code: 'ENOENT' });
  assert.deepEqual(await readdir(partial), ['google-accounts.enc']);
  assert.deepEqual(await readFile(join(partial, 'google-accounts.enc')), single);
  await assert.rejects(stat(join(root, 'archive-apres-fermeture.bin')), { code: 'ENOENT' });
  const truncated = join(root, 'copie-protegee-fictive', 'coffres-tronques-fictifs');
  await cp(join(root, 'coffres-source-fictifs'), truncated, { recursive: true, errorOnExist: true, force: false });
  const half = single.subarray(0, Math.floor(single.length / 2));
  await writeFile(join(truncated, 'google-accounts.enc'), half);
  assert.deepEqual(await observeFictionalClosedVaults(root, a, 'truncated'), { status: 'unknown' });
  await assert.rejects(archiveFictionalClosedCopy(root, a, sidA, fictionalCombinedSourceState(), 'truncated'), /Coffre fictif indéchiffrable/);
  assert.deepEqual(await readFile(join(truncated, 'google-accounts.enc')), half);
  await assert.rejects(stat(join(root, 'archive-apres-fermeture.bin')), { code: 'ENOENT' });
  await cp(join(root, 'coffres-source-fictifs'), join(root, 'copie-protegee-fictive', 'coffres-copie-fictifs'), { recursive: true, errorOnExist: true, force: false });
  const observed = await observeFictionalClosedVaults(root, a);
  assert.equal(observed.status, 'invented');
  assert.equal(observed.entries.length, 27);
  assert.deepEqual(await observeFictionalClosedVaults(root, b), { status: 'unknown' });
  assert.equal(decideFictionalStartup(fictionalCombinedSourceState(), observed, false), 'block');
  assert.equal(decideFictionalStartup(prepareFictionalGoogleStartup(), observed, false), 'start-existing');
  assert.equal(decideFictionalStartup(prepareFictionalGoogleStartup(), await observeFictionalClosedVaults(root, a, 'partial'), false), 'block');
  assert.equal(decideFictionalStartup(prepareFictionalGoogleStartup(), await observeFictionalClosedVaults(root, a, 'truncated'), false), 'block');
  for (const facts of [observed, await observeFictionalClosedVaults(root, a, 'partial'), await observeFictionalClosedVaults(root, a, 'truncated'), await observeFictionalClosedVaults(root, b)]) {
    assert.equal(decideFictionalStartup(null, facts, true), 'block');
  }
  await assert.rejects(observeFictionalClosedVaults(root, a, 'externe'), /Scénario fictif invalide/);
  for (const raw of [null, '{stockage-fictif-invalide', '{}']) {
    assert.throws(() => requireFictionalClosedStorage(raw), /Stockage source fictif invalide/);
    await assert.rejects(archiveFictionalClosedCopy(root, a, sidA, raw), /Stockage source fictif invalide/);
  }
  assert.equal(requireFictionalClosedStorage(fictionalCombinedSourceState()), fictionalCombinedSourceState());
  await assert.rejects(stat(join(root, 'archive-apres-fermeture.bin')), { code: 'ENOENT' });
  await assert.rejects(archiveFictionalClosedCopy(root, b, sidA, fictionalCombinedSourceState()));
  await assert.rejects(stat(join(root, 'archive-apres-fermeture.bin')), { code: 'ENOENT' });
  await archiveFictionalClosedCopy(root, a, sidA, fictionalCombinedSourceState());
  const closedMeta = JSON.parse(await readFile(join(root, 'cle-apres-fermeture.json'), 'utf8'));
  assert.equal(closedMeta.identity, sidA);
  const closedArchive = await readFile(join(root, 'archive-apres-fermeture.bin'));
  assert.deepEqual(verifyFictionalCombinedDemo(openTestSnapshot(closedArchive, closedMeta.recoveryKey)), { count: 27, favoritesCount: 4 });
  await assert.rejects(archiveFictionalClosedCopy(root, a, sidA, fictionalCombinedSourceState()), { code: 'EEXIST' });
  assert.deepEqual(await readFile(join(root, 'archive-apres-fermeture.bin')), closedArchive);
  const before = await readFile(join(root, 'coffres-source-fictifs', 'google-accounts.enc'));
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidA, targetStore));
  await assert.rejects(runFictionalCrossProfileLab('target', root, a, sidB, targetStore));
  await assert.rejects(stat(join(root, 'coffres-cible-fictifs')));
  // Une archive fictive valide est décodée, puis dégradée en mémoire seulement.
  // Aucun dossier cible ni réglage cible ne doit être écrit pour chaque anomalie.
  const sourceDir = join(root, 'coffres-source-fictifs');
  const sourceSnapshot = async () => Promise.all((await readdir(sourceDir)).sort().map(async name => [name, (await readFile(join(sourceDir, name))).toString('base64')]));
  const sourceBeforeAnomalies = await sourceSnapshot();
  const archiveBeforeAnomalies = await readFile(join(root, 'archive-fictive.bin'));
  const metaBeforeAnomalies = await readFile(join(root, 'cle-et-identite-fictives.json'));
  let attemptedWrites = 0;
  const countedTarget = { read: targetStore.read, writeIfEmpty: async value => { attemptedWrites++; return targetStore.writeIfEmpty(value); } };
  const anomalyNames = ['missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite', 'google-ambiguous-email'];
  for (const anomaly of anomalyNames) {
    const message = anomaly === 'google-ambiguous-email' ? /Adresse Google fictive ambiguë au démarrage/ : anomaly.startsWith('stolen-') ? /Identifiant fictif modifié par le chargeur/ : anomaly === 'orphan-favorite' ? /Référence fictive sans compte/ : /Association fictive de compte invalide/;
    await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidB, countedTarget, anomaly), message, anomaly);
    assert.equal(attemptedWrites, 0, anomaly);
    assert.equal(await targetStore.read(), null, anomaly);
    await assert.rejects(stat(join(root, 'coffres-cible-fictifs')), { code: 'ENOENT' });
    assert.deepEqual(await sourceSnapshot(), sourceBeforeAnomalies, anomaly);
    assert.deepEqual(await readFile(join(root, 'archive-fictive.bin')), archiveBeforeAnomalies, anomaly);
    assert.deepEqual(await readFile(join(root, 'cle-et-identite-fictives.json')), metaBeforeAnomalies, anomaly);
    assert.equal(await sourceStore.read(), fictionalCombinedSourceState(), anomaly);
  }
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidB, countedTarget, 'non-autorise'), /Scénario fictif invalide/);
  const sourceBlockedRoot = await createRoot(), sourceBlockedStorage = storage(fictionalCombinedSourceState());
  await assert.rejects(runFictionalCrossProfileLab('source', sourceBlockedRoot, a, sidA, sourceBlockedStorage, 'none', async () => { throw new Error('verrou-fictif-perdu'); }), /verrou-fictif-perdu/);
  assert.equal(await sourceBlockedStorage.read(), fictionalCombinedSourceState());
  await assert.rejects(stat(join(sourceBlockedRoot, 'archive-fictive.bin')), { code: 'ENOENT' });
  await assert.rejects(stat(join(sourceBlockedRoot, 'cle-et-identite-fictives.json')), { code: 'ENOENT' });
  const changedSourceRoot = await createRoot();
  const changedSourceStore = storage(fictionalCombinedSourceState());
  const sourceCoffre = join(changedSourceRoot, 'coffres-source-fictifs', 'google-accounts.enc');
  const tampered = Buffer.from('coffre-altere-par-concurrent-fictif');
  await assert.rejects(runFictionalCrossProfileLab('source', changedSourceRoot, a, sidA, changedSourceStore, 'none', async () => {
    await writeFile(sourceCoffre, tampered);
  }), /Source fictive modifiée pendant le contrôle/);
  assert.deepEqual(await readFile(sourceCoffre), tampered);
  assert.equal(await changedSourceStore.read(), fictionalCombinedSourceState());
  await assert.rejects(stat(join(changedSourceRoot, 'archive-fictive.bin')), { code: 'ENOENT' });
  const invalidStageRoot = await createRoot();
  await assert.rejects(runFictionalCrossProfileLab('source', invalidStageRoot, a, sidA, sourceStore, 'missing-link'), /Scénario fictif invalide/);
  await assert.rejects(stat(join(invalidStageRoot, 'coffres-source-fictifs')), { code: 'ENOENT' });
  const occupiedStorage = storage('sentinelle-fictive');
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidB, occupiedStorage), /Stockage cible fictif occupé/);
  assert.equal(await occupiedStorage.read(), 'sentinelle-fictive');
  await assert.rejects(stat(join(root, 'coffres-cible-fictifs')));
  let targetCheckpoints = 0;
  await runFictionalCrossProfileLab('target', root, b, sidB, targetStore, 'none', async () => {
    targetCheckpoints++;
    assert.equal(await targetStore.read(), null);
    assert.deepEqual(await sourceSnapshot(), sourceBeforeAnomalies);
    assert.deepEqual(await readFile(join(root, 'archive-fictive.bin')), archiveBeforeAnomalies);
  });
  assert.equal(targetCheckpoints, 1);
  const recovered = JSON.parse(await targetStore.read());
  assert.equal(recovered.accounts.length, 27);
  assert.equal(recovered.favorites.length, 4);
  assert.equal(recovered.settings.downloadFolder, '');
  const expected = JSON.parse(prepareFictionalGoogleStartup());
  expected.settings.downloadFolder = '';
  assert.deepEqual(recovered, expected);
  assert.equal(recovered.accounts[1].googleId, recovered.accounts[1].id);
  assert.equal(JSON.parse(fictionalCombinedSourceState()).accounts[1].googleId, undefined);
  assert.equal(await sourceStore.read(), fictionalCombinedSourceState());
  await verifyFictionalCrossProfileTarget(root, b, sidB, targetStore);
  await assert.rejects(verifyFictionalCrossProfileTarget(root, a, sidA, targetStore));
  await assert.rejects(verifyFictionalCrossProfileTarget(root, b, sidB, storage()));
  await assert.rejects(verifyFictionalCrossProfileTarget(root, b, sidB, storage('etat-altere-fictif')));
  assert.deepEqual(await readFile(join(root, 'coffres-source-fictifs', 'google-accounts.enc')), before);
  await assert.rejects(runFictionalCrossProfileLab('target', root, b, sidB, targetStore));
  const damagedRoot = await createRoot();
  await runFictionalCrossProfileLab('source', damagedRoot, a, sidA, storage(fictionalCombinedSourceState()));
  const file = join(damagedRoot, 'archive-fictive.bin');
  const archive = await readFile(file); archive[archive.length - 1] ^= 1;
  await writeFile(file, archive);
  await assert.rejects(runFictionalCrossProfileLab('target', damagedRoot, b, sidB, storage()));
  await assert.rejects(stat(join(damagedRoot, 'coffres-cible-fictifs')));
  const occupied = await createRoot();
  await runFictionalCrossProfileLab('source', occupied, a, sidA, storage(fictionalCombinedSourceState()));
  await mkdir(join(occupied, 'coffres-cible-fictifs'));
  await writeFile(join(occupied, 'coffres-cible-fictifs', 'original-fictif.txt'), 'intact');
  await assert.rejects(runFictionalCrossProfileLab('target', occupied, b, sidB, storage()));
  assert.equal(await readFile(join(occupied, 'coffres-cible-fictifs', 'original-fictif.txt'), 'utf8'), 'intact');
  const invalidRoot = await createRoot();
  await assert.rejects(runFictionalCrossProfileLab('source', invalidRoot, a, sidA, storage('valeur-non-fictive')));
  await assert.rejects(stat(join(invalidRoot, 'archive-fictive.bin')));
  const failedRoot = await createRoot();
  await runFictionalCrossProfileLab('source', failedRoot, a, sidA, storage(fictionalCombinedSourceState()));
  const rejectedStore = { read: async () => null, writeIfEmpty: async () => false };
  await assert.rejects(runFictionalCrossProfileLab('target', failedRoot, b, sidB, rejectedStore));
  // Une panne après écriture des coffres laisse une cible partielle, jamais annoncée réussie.
  assert.ok((await stat(join(failedRoot, 'coffres-cible-fictifs'))).isDirectory());
  await assert.rejects(runFictionalCrossProfileLab('target', failedRoot, b, sidB, storage()));
  const capture = async dir => Promise.all((await readdir(dir)).sort().map(async name => [name, (await readFile(join(dir, name))).toString('base64')]));
  const failedTarget = join(failedRoot, 'coffres-cible-fictifs');
  const snapshotBefore = await capture(failedTarget), sourceBefore = await capture(join(failedRoot, 'coffres-source-fictifs'));
  const retryStore = storage();
  let resumeCheckpoints = 0;
  assert.equal(await resumeFictionalCrossProfileLab(failedRoot, b, sidB, retryStore, async () => {
    resumeCheckpoints++;
    assert.equal(await retryStore.read(), null);
    assert.deepEqual(await capture(failedTarget), snapshotBefore);
  }), 'restored');
  assert.equal(resumeCheckpoints, 1);
  assert.deepEqual(JSON.parse(await retryStore.read()), expected);
  assert.equal(await resumeFictionalCrossProfileLab(failedRoot, b, sidB, retryStore), 'already-complete');
  assert.deepEqual(await capture(failedTarget), snapshotBefore);
  assert.deepEqual(await capture(join(failedRoot, 'coffres-source-fictifs')), sourceBefore);
  await verifyFictionalCrossProfileTarget(failedRoot, b, sidB, retryStore);
  // L'écriture a pu réussir alors que son acquittement a échoué : aucune réécriture.
  const checkpointRoot = await createRoot(), checkpointStore = storage();
  await runFictionalCrossProfileLab('source', checkpointRoot, a, sidA, storage(fictionalCombinedSourceState()));
  await assert.rejects(runFictionalCrossProfileLab('target', checkpointRoot, b, sidB, checkpointStore, 'none', async () => { throw new Error('verrou-fictif-perdu'); }), /verrou-fictif-perdu/);
  assert.equal(await checkpointStore.read(), null);
  const beforeCheckpointResume = await capture(join(checkpointRoot, 'coffres-cible-fictifs'));
  await assert.rejects(resumeFictionalCrossProfileLab(checkpointRoot, b, sidB, checkpointStore, async () => { throw new Error('verrou-fictif-perdu'); }), /verrou-fictif-perdu/);
  assert.equal(await checkpointStore.read(), null);
  assert.deepEqual(await capture(join(checkpointRoot, 'coffres-cible-fictifs')), beforeCheckpointResume);
  assert.equal(await resumeFictionalCrossProfileLab(checkpointRoot, b, sidB, checkpointStore), 'restored');
  const ackRoot = await createRoot(), ackStore = storage();
  await runFictionalCrossProfileLab('source', ackRoot, a, sidA, storage(fictionalCombinedSourceState()));
  const ackLost = { read: ackStore.read, writeIfEmpty: async value => { await ackStore.writeIfEmpty(value); throw new Error('acquittement-fictif-perdu'); } };
  await assert.rejects(runFictionalCrossProfileLab('target', ackRoot, b, sidB, ackLost), /acquittement-fictif-perdu/);
  const beforeAckResume = await capture(join(ackRoot, 'coffres-cible-fictifs'));
  assert.equal(await resumeFictionalCrossProfileLab(ackRoot, b, sidB, ackStore), 'already-complete');
  assert.deepEqual(await capture(join(ackRoot, 'coffres-cible-fictifs')), beforeAckResume);
  for (const scenario of ['marqueur-absent', 'marqueur-modifie', 'coffre-manquant', 'coffre-altere', 'copie-alteree', 'fichier-temporaire', 'fichier-inattendu', 'archive-alteree', 'mauvaise-cle', 'identite-source', 'systeme-invalide', 'stockage-occupe']) {
    const scenarioRoot = await createRoot();
    await runFictionalCrossProfileLab('source', scenarioRoot, a, sidA, storage(fictionalCombinedSourceState()));
    await assert.rejects(runFictionalCrossProfileLab('target', scenarioRoot, b, sidB, rejectedStore));
    const dir = join(scenarioRoot, 'coffres-cible-fictifs');
    const marker = join(dir, 'propriete-reprise-fictive.json');
    if (scenario === 'marqueur-absent') await rm(marker);
    if (scenario === 'marqueur-modifie') await writeFile(marker, 'marqueur-invalide-fictif');
    if (scenario === 'coffre-manquant') await rm(join(dir, 'terabox-accounts.enc'));
    if (scenario === 'coffre-altere') await writeFile(join(dir, 'terabox-accounts.enc'), 'coffre-invalide-fictif');
    if (scenario === 'copie-alteree') await writeFile(join(dir, 'google-accounts.enc.bak'), 'copie-invalide-fictive');
    if (scenario === 'fichier-temporaire') await writeFile(join(dir, 'mega-sessions.enc.tmp'), 'incomplet-fictif', { flag: 'wx' });
    if (scenario === 'mauvaise-cle') { const file = join(scenarioRoot, 'cle-et-identite-fictives.json'), meta = JSON.parse(await readFile(file, 'utf8')); meta.recoveryKey = createRecoveryKey(); await writeFile(file, JSON.stringify(meta)); }
    if (scenario === 'fichier-inattendu') await writeFile(join(dir, 'sentinelle-fictive.txt'), 'intact', { flag: 'wx' });
    if (scenario === 'archive-alteree') { const file = join(scenarioRoot, 'archive-fictive.bin'), bytes = await readFile(file); bytes[bytes.length - 1] ^= 1; await writeFile(file, bytes); }
    const beforeTarget = await capture(dir), beforeSource = await capture(join(scenarioRoot, 'coffres-source-fictifs'));
    const existing = scenario === 'stockage-occupe' ? storage('sentinelle-fictive') : storage();
    await assert.rejects(resumeFictionalCrossProfileLab(scenarioRoot, scenario === 'systeme-invalide' ? a : b, scenario === 'identite-source' ? sidA : sidB, existing), undefined, scenario);
    assert.deepEqual(await capture(dir), beforeTarget, scenario);
    assert.deepEqual(await capture(join(scenarioRoot, 'coffres-source-fictifs')), beforeSource, scenario);
    assert.equal(await existing.read(), scenario === 'stockage-occupe' ? 'sentinelle-fictive' : null, scenario);
  }
  await assert.rejects(resumeFictionalCrossProfileLab(occupied, b, sidB, storage()));
  assert.equal(await readFile(join(occupied, 'coffres-cible-fictifs', 'original-fictif.txt'), 'utf8'), 'intact');
  console.log('✔ Reprise limitée : échec d’écriture, acquittement perdu, répétition et refus sans suppression');
  await assert.rejects(runFictionalCrossProfileLab('source', fakePublic, a, sidA, storage(fictionalCombinedSourceState())));
  console.log('✔ Deux identités simulées : neuf anomalies en mémoire bloquées avant écriture ; source, archive et cible préservées');
  console.log('✔ Deux identités et stockages simulés : coffres et réglages combinés, cibles occupées préservées');
} finally {
  if (previousPublic === undefined) delete process.env.PUBLIC; else process.env.PUBLIC = previousPublic;
  await rm(fakePublic, { recursive: true, force: true });
}
