/**
 * Laboratoire HORS LIGNE : uniquement des données et profils synthétiques.
 * Aucun chemin ni aucune donnée extérieure ne sont acceptés par l'API publique.
 * La protection est fournie par le test ; ce module ne restaure aucune donnée réelle.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { lstat, mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Vault, type Protect, type Unprotect, type VaultData } from '../google/vault.ts';
import { MegaVault, type MegaStoredAccount } from '../mega/store.ts';
import { ShadowVault, type ShadowStoredAccount } from '../shadow/vault.ts';
import { TeraBoxVault, type TeraBoxStoredAccount } from '../terabox/vault.ts';
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot, type TestSnapshot } from './memory.ts';
import { fictionalLocalState } from './settings-lab.ts';
import type { FakeVaultObservation } from './windows/fictional-startup-policy.ts';

type FakeData = { google: VaultData; mega: MegaStoredAccount[]; shadow: ShadowStoredAccount[]; terabox: TeraBoxStoredAccount[] };
type Scenario = 'success' | 'wrong-key' | 'altered' | 'missing-terabox' | 'corrupt-google' | 'destination-occupied';
export type LabResult = { result: 'success' | 'blocked'; sourceUnchanged: boolean; destinationUntouched: boolean; distinctSystemKeys: boolean; counts: { google: number; mega: number; shadow: number; terabox: number } };
const counts = { google: 9, mega: 11, shadow: 4, terabox: 3 };
const time = '2024-01-01T00:00:00.000Z';
const filenames = ['google-accounts.enc', 'mega-sessions.enc', 'shadow-accounts.enc', 'terabox-accounts.enc'];
const identityAnomalies = ['missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite', 'google-ambiguous-email'] as const;
type FictionalIdentityAnomaly = typeof identityAnomalies[number];

/** Valeurs artificielles impossibles à confondre avec les comptes de l'utilisateur. */
function fixture(): FakeData {
  return {
    google: { version: 1, client: { clientId: 'fictif-client.invalid', clientSecret: 'fictif-secret-client' }, accounts: Array.from({ length: counts.google }, (_, i) => ({
      id: `google-fictif-${i}`, name: `Google fictif ${i}`, email: `google-fictif-${i}@example.invalid`, usedBytes: 100 + i, quotaBytes: 1000,
      status: 'connected' as const, createdAt: time, authorizedAt: time,
      tokens: { accessToken: `fictif-acces-${i}`, expiresAt: 1800000000000, refreshToken: `fictif-refresh-${i}` },
    })) },
    mega: Array.from({ length: counts.mega }, (_, i) => ({ id: `mega-fictif-${i}`, email: `mega-fictif-${i}@example.invalid`, name: `MEGA fictif ${i}`, session: { key: `fictif-cle-${i}`, sid: `fictif-sid-${i}`, name: `MEGA fictif ${i}`, user: `mega-fictif-${i}` }, addedAt: time, usedBytes: 200 + i, quotaBytes: 2000 })),
    shadow: Array.from({ length: counts.shadow }, (_, i) => ({ id: `shadow-fictif-${i}`, name: `Shadow fictif ${i}`, username: `utilisateur-fictif-${i}`, url: `https://drive.shadow.tech/remote.php/dav/files/fictif-${i}/`, token: `fictif-jeton-${i}`, usedBytes: 300 + i, quotaBytes: 3000 })),
    terabox: Array.from({ length: counts.terabox }, (_, i) => ({ id: `terabox-${10000 + i}`, name: `TeraBox fictif ${i}`, session: `fictif-session-${i}`, usedBytes: 400 + i, quotaBytes: 4000 })),
  };
}

/** Deux clés de machines fictives, ce n'est PAS l'API Windows DPAPI. */
function fakeSystem() {
  const systemKey = randomBytes(32);
  return {
    protect(plain: string): Buffer {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', systemKey, nonce);
      return Buffer.concat([nonce, cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]);
    },
    unprotect(input: Buffer): string | null {
      try {
        if (input.length < 28) return null;
        const decipher = createDecipheriv('aes-256-gcm', systemKey, input.subarray(0, 12));
        decipher.setAuthTag(input.subarray(input.length - 16));
        return Buffer.concat([decipher.update(input.subarray(12, input.length - 16)), decipher.final()]).toString('utf8');
      } catch { return null; }
    },
    clear(): void { systemKey.fill(0); },
  };
}

type LocalProtector = { protect: Protect; unprotect: Unprotect };
function vaults(dir: string, system: LocalProtector) {
  return {
    google: new Vault(dir, system.protect, system.unprotect),
    mega: new MegaVault(dir, system.protect, system.unprotect),
    shadow: new ShadowVault(dir, system.protect, system.unprotect),
    terabox: new TeraBoxVault(dir, system.protect, system.unprotect),
  };
}
async function writeVaults(dir: string, system: LocalProtector, data: FakeData): Promise<void> {
  const v = vaults(dir, system);
  await v.google.update((draft) => { draft.client = data.google.client; draft.accounts = data.google.accounts; });
  await v.mega.write(data.mega);
  await v.shadow.change(() => data.shadow);
  await v.terabox.change(() => data.terabox);
}
async function readVaults(dir: string, system: LocalProtector): Promise<FakeData> {
  const v = vaults(dir, system);
  return { google: await v.google.read(), mega: await v.mega.read(), shadow: await v.shadow.accounts(), terabox: await v.terabox.accounts() };
}
async function inventory(dir: string): Promise<{ name: string; bytes: string }[]> {
  const names = (await readdir(dir)).sort();
  return Promise.all(names.map(async (name) => ({ name, bytes: (await readFile(join(dir, name))).toString('base64') })));
}
function equal(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }

/** Le client OAuth fictif fait partie de la première fiche Google chiffrée. */
function snapshot(data: FakeData): TestSnapshot {
  return {
    version: 1,
    accounts: [
      ...data.google.accounts.map((a, i) => ({ provider: 'google' as const, id: a.id, label: a.name, credential: JSON.stringify({ account: a, ...(i === 0 ? { client: data.google.client } : {}) }) })),
      ...data.mega.map((a) => ({ provider: 'mega' as const, id: a.id, label: a.name, credential: JSON.stringify(a) })),
      ...data.shadow.map((a) => ({ provider: 'shadow' as const, id: a.id, label: a.name, credential: JSON.stringify(a) })),
      ...data.terabox.map((a) => ({ provider: 'terabox' as const, id: a.id, label: a.name, credential: JSON.stringify(a) })),
    ],
    settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', organizeDownloads: true },
  };
}
function decodeFakeSnapshot(value: TestSnapshot): FakeData {
  // Interdit tout autre contenu, même s'il a été chiffré avec une clé valide.
  if (!equal(value, snapshot(fixture()))) throw new Error('Le laboratoire accepte uniquement ses propres données fictives.');
  const result: FakeData = { google: { version: 1, accounts: [] }, mega: [], shadow: [], terabox: [] };
  for (const item of value.accounts) {
    const data: unknown = JSON.parse(item.credential);
    if (item.provider === 'google') {
      const group = data as { account: VaultData['accounts'][number]; client?: VaultData['client'] };
      result.google.accounts.push(group.account);
      if (group.client) result.google.client = group.client;
    } else if (item.provider === 'mega') result.mega.push(data as MegaStoredAccount);
    else if (item.provider === 'shadow') result.shadow.push(data as ShadowStoredAccount);
    else result.terabox.push(data as TeraBoxStoredAccount);
  }
  return result;
}

/**
 * L'appelant ne peut fournir qu'un scénario prédéfini. Aucun chemin ni donnée
 * personnelle ne peut entrer ; toute écriture est sous un mkdtemp détenu ici.
 */
export async function runFictionalVaultLab(scenario: Scenario = 'success'): Promise<LabResult> {
  if (!['success', 'wrong-key', 'altered', 'missing-terabox', 'corrupt-google', 'destination-occupied'].includes(scenario)) throw new Error('Scénario non autorisé.');
  const root = await mkdtemp(join(tmpdir(), 'boitier-labo-coffres-fictifs-'));
  const source = join(root, 'source');
  const target = join(root, 'cible');
  const a = fakeSystem();
  const b = fakeSystem();
  let sourceUnchanged = false;
  let destinationUntouched = true;
  let distinctSystemKeys = false;
  let result: LabResult['result'] = 'blocked';
  try {
    await mkdir(source); await mkdir(target);
    await writeVaults(source, a, fixture());
    if (scenario === 'corrupt-google') {
      await writeFile(join(source, filenames[0]), 'coffre-fictif-invalide');
      await writeFile(join(source, `${filenames[0]}.bak`), 'sauvegarde-fictive-invalide');
    }
    const encrypted = await Promise.all(filenames.map((name) => readFile(join(source, name))));
    distinctSystemKeys = encrypted.every((data) => b.unprotect(data) === null);
    if (scenario === 'missing-terabox') {
      // La source manque logiquement d'un compte, sans supprimer un fichier.
      const altered = fixture(); altered.terabox.pop();
      const v = vaults(source, a);
      await v.terabox.change(() => altered.terabox);
    }
    // Inclut tous les coffres et toutes leurs copies de secours fictives.
    const sourceBefore = await inventory(source);
    if (scenario === 'destination-occupied') await writeFile(join(target, 'sentinelle-fictive.txt'), 'ne pas remplacer', { flag: 'wx' });
    const targetBefore = await inventory(target);
    try {
      const data = await readVaults(source, a);
      // Les coffres Google/MEGA peuvent retourner vide en cas d'échec de lecture.
      // Ne jamais interpréter un coffre incomplet comme une sauvegarde réussie.
      if (!equal(data, fixture())) throw new Error('Coffre fictif illisible ou incomplet.');
      const key = createRecoveryKey();
      const archive = sealTestSnapshot(snapshot(data), key);
      if (scenario === 'altered') archive[archive.length - 1] ^= 1;
      const opened = openTestSnapshot(archive, scenario === 'wrong-key' ? createRecoveryKey() : key);
      const recovered = decodeFakeSnapshot(opened);
      if ((await readdir(target)).length !== 0) throw new Error('Cible fictive non vide.');
      await writeVaults(target, b, recovered);
      const reread = await readVaults(target, b);
      if (!equal(reread, fixture())) throw new Error('Relecture fictive incomplète.');
      result = 'success';
    } catch { result = 'blocked'; }
    const targetAfter = await inventory(target);
    destinationUntouched = result === 'blocked' && equal(targetBefore, targetAfter);
    sourceUnchanged = equal(sourceBefore, await inventory(source));
    return { result, sourceUnchanged, destinationUntouched, distinctSystemKeys, counts: result === 'success' ? counts : { google: 0, mega: 0, shadow: 0, terabox: 0 } };
  } finally {
    a.clear(); b.clear();
    // Uniquement le répertoire créé par mkdtemp dans cet appel ; jamais des données utilisateur.
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * Variante pour un système réel fourni par un test Electron isolé.
 * Seules les données générées ici peuvent entrer ; aucun chemin utilisateur.
 * Les deux dossiers sont ouverts sous LE MÊME utilisateur Windows : ce test
 * ne démontre pas la portabilité de DPAPI vers un autre profil Windows.
 */
export async function runFictionalSystemLab(system: LocalProtector): Promise<{ counts: typeof counts; sourceUnchanged: boolean; wrongKeyBlocked: boolean; alteredBlocked: boolean }> {
  const root = await mkdtemp(join(tmpdir(), 'boitier-labo-systeme-fictif-'));
  const source = join(root, 'source');
  const target = join(root, 'cible');
  try {
    await mkdir(source); await mkdir(target);
    const expected = fixture();
    await writeVaults(source, system, expected);
    const sourceBefore = await inventory(source);
    const encrypted = await Promise.all(filenames.map((name) => readFile(join(source, name))));
    if (encrypted.some((bytes) => bytes.includes(Buffer.from('fictif')))) throw new Error('Coffre fictif non protégé.');
    const data = await readVaults(source, system);
    if (!equal(data, expected)) throw new Error('Source fictive incomplète ou illisible.');
    const key = createRecoveryKey();
    const archive = sealTestSnapshot(snapshot(data), key);
    if (archive.includes(Buffer.from('fictif'))) throw new Error('Archive fictive non protégée.');
    const archivePath = join(root, 'archive-fictive.bin');
    await writeFile(archivePath, archive, { flag: 'wx', mode: 0o600 });
    const rereadArchive = await readFile(archivePath);
    let wrongKeyBlocked = false;
    try { openTestSnapshot(rereadArchive, createRecoveryKey()); } catch { wrongKeyBlocked = true; }
    const changed = Buffer.from(rereadArchive);
    changed[changed.length - 1] ^= 1;
    let alteredBlocked = false;
    try { openTestSnapshot(changed, key); } catch { alteredBlocked = true; }
    if (!wrongKeyBlocked || !alteredBlocked || (await readdir(target)).length !== 0) throw new Error('Contrôle de sécurité fictif échoué.');
    const recovered = decodeFakeSnapshot(openTestSnapshot(rereadArchive, key));
    await writeVaults(target, system, recovered);
    const result = await readVaults(target, system);
    if (!equal(result, expected)) throw new Error('Cible fictive incomplète ou illisible.');
    const targetEncrypted = await Promise.all(filenames.map((name) => readFile(join(target, name))));
    if (targetEncrypted.some((bytes) => bytes.includes(Buffer.from('fictif')))) throw new Error('Cible fictive non protégée.');
    const sourceUnchanged = equal(sourceBefore, await inventory(source));
    if (!sourceUnchanged) throw new Error('Source fictive modifiée.');
    return { counts, sourceUnchanged, wrongKeyBlocked, alteredBlocked };
  } finally {
    // Uniquement ce répertoire créé par mkdtemp ; jamais des fichiers utilisateur.
    await rm(root, { recursive: true, force: true });
  }
}

/** Test CI à deux identités réelles : n'accepte que son propre espace public fictif. */
async function crossProfileRoot(input: string): Promise<string> {
  if (!process.env.PUBLIC) throw new Error('Espace de test indisponible.');
  const publicRoot = await realpath(process.env.PUBLIC);
  const details = await lstat(input);
  if (!details.isDirectory() || details.isSymbolicLink()) throw new Error('Dossier de test invalide.');
  const root = await realpath(input);
  const parent = dirname(root);
  const sameParent = process.platform === 'win32' ? parent.toLowerCase() === publicRoot.toLowerCase() : parent === publicRoot;
  if (!sameParent || !/^BOITIER-DPAPI-FICTIF-[0-9a-f]{32}$/.test(basename(root))) throw new Error('Dossier de test non autorisé.');
  if (await readFile(join(root, 'marqueur-fictif.txt'), 'utf8') !== 'BOITIER-DPAPI-CI-FICTIF-v1') throw new Error('Marqueur de test absent.');
  return root;
}

/** Exige exactement le stockage inventé du laboratoire, sans repli par défaut. */
export function requireFictionalClosedStorage(raw: string | null): string {
  if (raw !== fictionalCombinedSourceState()) throw new Error('Stockage source fictif invalide.');
  return raw;
}

type FictionalCopyKind = 'complete' | 'partial' | 'truncated';
async function fictionalClosedCopyDirectory(root: string, kind: FictionalCopyKind): Promise<string> {
  if (kind !== 'complete' && kind !== 'partial' && kind !== 'truncated') throw new Error('Scénario fictif invalide.');
  const privateDir = join(root, 'copie-protegee-fictive');
  const privateInfo = await lstat(privateDir);
  const privateActual = await realpath(privateDir);
  if (!privateInfo.isDirectory() || privateInfo.isSymbolicLink() || dirname(privateActual).toLowerCase() !== root.toLowerCase()) throw new Error('Dossier fictif interdit.');
  const copy = join(privateDir, kind === 'partial' ? 'coffres-partiels-fictifs' : kind === 'truncated' ? 'coffres-tronques-fictifs' : 'coffres-copie-fictifs');
  const info = await lstat(copy);
  const actual = await realpath(copy);
  if (!info.isDirectory() || info.isSymbolicLink() || dirname(actual).toLowerCase() !== privateActual.toLowerCase()) throw new Error('Copie fictive interdite.');
  return actual;
}

/** Observe uniquement une copie de fixtures : aucune absence n'est déclarée vide. */
export async function observeFictionalClosedVaults(directory: string, system: LocalProtector, kind: FictionalCopyKind = 'complete'): Promise<FakeVaultObservation> {
  if (kind !== 'complete' && kind !== 'partial' && kind !== 'truncated') throw new Error('Scénario fictif invalide.');
  const root = await crossProfileRoot(directory);
  try {
    const copy = await fictionalClosedCopyDirectory(root, kind);
    const before = await inventory(copy);
    const data = await readExactFictionalVaultFiles(copy, system);
    if (!equal(before, await inventory(copy))) return { status: 'unknown' };
    return { status: 'invented', entries: [
      ...data.google.accounts.map(account => ({ provider: 'gdrive' as const, id: account.id, email: account.email })),
      ...data.mega.map(account => ({ provider: 'mega' as const, id: account.id, email: account.email })),
      ...data.shadow.map(account => ({ provider: 'shadow' as const, id: account.id, email: '' })),
      ...data.terabox.map(account => ({ provider: 'terabox' as const, id: account.id, email: '' })),
    ] };
  } catch { return { status: 'unknown' }; }
}

/** Reconstitue uniquement les fixtures depuis une copie fermée créée par la CI. */
export async function archiveFictionalClosedCopy(directory: string, system: LocalProtector, identity: string, raw: string | null, kind: FictionalCopyKind = 'complete'): Promise<void> {
  if (kind !== 'complete' && kind !== 'partial' && kind !== 'truncated') throw new Error('Scénario fictif invalide.');
  if (!/^S-1-(?:[0-9]+-)*[0-9]+$/.test(identity)) throw new Error('Identité fictive invalide.');
  const root = await crossProfileRoot(directory);
  const copy = await fictionalClosedCopyDirectory(root, kind);
  const checkedRaw = requireFictionalClosedStorage(raw);
  const before = await inventory(copy);
  const data = await readExactFictionalVaultFiles(copy, system);
  if (!equal(data, fixture()) || checkedRaw !== JSON.stringify(linkedFictionalState(data))) throw new Error('Copie fictive invalide.');
  const local = JSON.parse(checkedRaw) as CombinedState;
  preflightFictionalCombinedState(data, local);
  const key = createRecoveryKey();
  const archive = sealTestSnapshot(combinedSnapshot(data, local), key);
  const checked = verifyFictionalCombinedDemo(openTestSnapshot(archive, key));
  if (checked.count !== 27 || checked.favoritesCount !== 4 || !equal(before, await inventory(copy))) throw new Error('Contrôle fictif échoué.');
  await writeFile(join(root, 'archive-apres-fermeture.bin'), archive, { flag: 'wx', mode: 0o600 });
  await writeFile(join(root, 'cle-apres-fermeture.json'), JSON.stringify({ recoveryKey: key, identity }), { flag: 'wx', mode: 0o600 });
}

/**
 * Source ou destination d'un test de profils Windows. Le dossier ne peut être
 * qu'un répertoire CI fictif dédié. Aucune donnée utilisateur n'est acceptée.
 */
type FictionalLocalStorage = { read: () => Promise<string | null>; writeIfEmpty: (value: string) => Promise<boolean> };
export async function runFictionalCrossProfileLab(stage: 'source' | 'target', directory: string, system: LocalProtector, identity: string, storage: FictionalLocalStorage, anomaly: FictionalIdentityAnomaly | 'none' = 'none', checkpoint?: () => Promise<void>): Promise<void> {
  if ((stage !== 'source' && stage !== 'target') || !/^S-1-(?:[0-9]+-)*[0-9]+$/.test(identity) || (anomaly !== 'none' && !(identityAnomalies as readonly string[]).includes(anomaly)) || (stage === 'source' && anomaly !== 'none')) throw new Error('Scénario fictif invalide.');
  const root = await crossProfileRoot(directory);
  const source = join(root, 'coffres-source-fictifs');
  const target = join(root, 'coffres-cible-fictifs');
  const archivePath = join(root, 'archive-fictive.bin');
  const metadataPath = join(root, 'cle-et-identite-fictives.json');
  if (stage === 'source') {
    await mkdir(source); // Jamais de réutilisation ou de remplacement d'une source.
    const expected = fixture();
    await writeVaults(source, system, expected);
    const data = await readExactFictionalVaultFiles(source, system);
    if (!equal(data, expected)) throw new Error('Source fictive illisible.');
    // Le stockage ne peut fournir que notre état inventé exact, jamais un autre contenu.
    const raw = await storage.read();
    if (raw !== JSON.stringify(linkedFictionalState(data))) throw new Error('Stockage source non fictif.');
    const local = JSON.parse(raw) as CombinedState;
    preflightFictionalCombinedState(data, local);
    const beforeCheckpoint = await inventory(source);
    // Point d'arrêt fictif avant création de l'archive et de ses métadonnées.
    if (checkpoint) await checkpoint();
    if (await storage.read() !== raw || !isDeepStrictEqual(await inventory(source), beforeCheckpoint) || !isDeepStrictEqual(await readExactFictionalVaultFiles(source, system), data)) throw new Error('Source fictive modifiée pendant le contrôle.');
    const recoveryKey = createRecoveryKey();
    // Une archive unique transporte les coffres et le stockage fictif réellement relu.
    const archive = sealTestSnapshot(combinedSnapshot(data, local), recoveryKey);
    await writeFile(archivePath, archive, { flag: 'wx', mode: 0o600 });
    // Clé aléatoire et identité du laboratoire, jamais les données d'un utilisateur.
    await writeFile(metadataPath, JSON.stringify({ recoveryKey, identity }), { flag: 'wx', mode: 0o600 });
    if (await storage.read() !== raw) throw new Error('Stockage source fictif modifié.');
    return;
  }
  const metadataStat = await lstat(metadataPath);
  const archiveStat = await lstat(archivePath);
  if (!metadataStat.isFile() || metadataStat.isSymbolicLink() || metadataStat.size > 1024 || !archiveStat.isFile() || archiveStat.isSymbolicLink() || archiveStat.size > 2 * 1024 * 1024 + 128) throw new Error('Fichier de test invalide.');
  const metadata: unknown = JSON.parse(await readFile(metadataPath, 'utf8'));
  if (!metadata || typeof metadata !== 'object') throw new Error('Métadonnées fictives invalides.');
  const values = metadata as { recoveryKey?: unknown; identity?: unknown };
  if (typeof values.recoveryKey !== 'string' || typeof values.identity !== 'string' || !/^S-1-(?:[0-9]+-)*[0-9]+$/.test(values.identity) || values.identity === identity) throw new Error('Deux identités Windows distinctes sont requises.');
  const sourceBefore = await inventory(source);
  const encrypted = await Promise.all(filenames.map((name) => readFile(join(source, name))));
  if (!encrypted.every((data) => system.unprotect(data) === null)) throw new Error('La copie brute est lisible sous les deux identités.');
  const archive = await readFile(archivePath);
  let rejectsWrongKey = false;
  try { openTestSnapshot(archive, createRecoveryKey()); } catch { rejectsWrongKey = true; }
  const damaged = Buffer.from(archive); damaged[damaged.length - 1] ^= 1;
  let rejectsDamage = false;
  try { openTestSnapshot(damaged, values.recoveryKey); } catch { rejectsDamage = true; }
  if (!rejectsWrongKey || !rejectsDamage) throw new Error('Authentification fictive en échec.');
  const recovered = decodeCombinedSnapshot(openTestSnapshot(archive, values.recoveryKey));
  const data = recovered.data;
  const state = { ...recovered.state, settings: { ...recovered.state.settings, downloadFolder: '' } };
  // Variante de test appliquée uniquement en mémoire après validation stricte de
  // l'archive fictive, jamais à une archive ou un stockage utilisateur.
  if (anomaly !== 'none') applyFictionalIdentityAnomaly(state, anomaly);
  const preparedState = prepareFictionalGoogleState(data, state);
  if (preparedState.favorites.length !== 4 || preparedState.accounts.length !== 27) throw new Error('Réglages fictifs incomplets.');
  if (await storage.read() !== null) throw new Error('Stockage cible fictif occupé.');
  await mkdir(target); // Cible nouvelle obligatoire : jamais d'écrasement.
  const owner = JSON.stringify({ version: 1, archiveDigest: createHash('sha256').update(archive).digest('hex') });
  await writeFile(join(target, 'propriete-reprise-fictive.json'), owner, { flag: 'wx', mode: 0o600 });
  await writeVaults(target, system, data);
  const targetData = await readExactFictionalVaultFiles(target, system);
  validateFictionalLinks(targetData, preparedState);
  if (!equal(await readVaults(target, system), fixture())) throw new Error('Restauration fictive incomplète.');
  const targetEncrypted = await Promise.all(filenames.map((name) => readFile(join(target, name))));
  if (targetEncrypted.some((bytes) => bytes.includes(Buffer.from('fictif')))) throw new Error('Coffre cible fictif non protégé.');
  // Point d'arrêt CI volontaire : les coffres fictifs sont préparés, les
  // réglages ne sont pas encore écrits. Ne remplace pas un verrou réel.
  if (checkpoint) await checkpoint();
  const targetRaw = JSON.stringify(preparedState);
  if (!await storage.writeIfEmpty(targetRaw) || await storage.read() !== targetRaw) throw new Error('Stockage cible fictif non écrit.');
  validateFictionalLinks(targetData, JSON.parse(targetRaw) as CombinedState);
  if (!equal(sourceBefore, await inventory(source))) throw new Error('Source fictive modifiée.');
}

/** Vérification conservatrice : jamais de suppression ni réparation des coffres. */
async function verifiedRecoveryTarget(root: string, system: LocalProtector, archive: Buffer): Promise<FakeData> {
  const target = join(root, 'coffres-cible-fictifs');
  const dir = await lstat(target);
  if (!dir.isDirectory() || dir.isSymbolicLink()) throw new Error('Cible fictive non régulière.');
  const names = await readdir(target);
  const ownerName = 'propriete-reprise-fictive.json';
  const allowed = [...filenames, ...filenames.slice(0, 3).map(name => `${name}.bak`), ownerName];
  if (names.some(name => !allowed.includes(name)) || !names.includes(ownerName)) throw new Error('Cible fictive étrangère ou incomplète.');
  const markerPath = join(target, ownerName), info = await lstat(markerPath);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 1024) throw new Error('Marqueur fictif invalide.');
  const expected = JSON.stringify({ version: 1, archiveDigest: createHash('sha256').update(archive).digest('hex') });
  if (await readFile(markerPath, 'utf8') !== expected) throw new Error('Marqueur fictif différent.');
  for (const name of filenames.slice(0, 3)) {
    const backup = `${name}.bak`;
    if (names.includes(backup)) {
      const backupInfo = await lstat(join(target, backup)), mainInfo = await lstat(join(target, name));
      if (!mainInfo.isFile() || mainInfo.isSymbolicLink() || !backupInfo.isFile() || backupInfo.isSymbolicLink() || backupInfo.size !== mainInfo.size || !(await readFile(join(target, backup))).equals(await readFile(join(target, name)))) throw new Error('Copie fictive incohérente.');
    }
  }
  return readExactFictionalVaultFiles(target, system);
}

/**
 * Reprise limitée au seul laboratoire éphémère : cible appartenant à cette
 * archive et quatre coffres complets. Aucun remplacement ni suppression.
 */
export async function resumeFictionalCrossProfileLab(directory: string, system: LocalProtector, identity: string, storage: FictionalLocalStorage, checkpoint?: () => Promise<void>): Promise<'restored' | 'already-complete'> {
  const root = await crossProfileRoot(directory);
  const metadataPath = join(root, 'cle-et-identite-fictives.json'), archivePath = join(root, 'archive-fictive.bin');
  const metaInfo = await lstat(metadataPath), archiveInfo = await lstat(archivePath);
  if (!metaInfo.isFile() || metaInfo.isSymbolicLink() || metaInfo.size > 1024 || !archiveInfo.isFile() || archiveInfo.isSymbolicLink() || archiveInfo.size > 2 * 1024 * 1024 + 128) throw new Error('Fichiers fictifs invalides.');
  const metadata: unknown = JSON.parse(await readFile(metadataPath, 'utf8'));
  if (!metadata || typeof metadata !== 'object') throw new Error('Métadonnées fictives invalides.');
  const values = metadata as { identity?: unknown; recoveryKey?: unknown };
  if (typeof values.identity !== 'string' || !/^S-1-(?:[0-9]+-)*[0-9]+$/.test(values.identity) || !/^S-1-(?:[0-9]+-)*[0-9]+$/.test(identity) || values.identity === identity || typeof values.recoveryKey !== 'string') throw new Error('Identités fictives invalides.');
  const sourceBefore = await inventory(join(root, 'coffres-source-fictifs'));
  const archive = await readFile(archivePath);
  const recovered = decodeCombinedSnapshot(openTestSnapshot(archive, values.recoveryKey));
  const data = await verifiedRecoveryTarget(root, system, archive);
  if (!isDeepStrictEqual(data, recovered.data)) throw new Error('Coffres fictifs différents de l’archive.');
  const state = { ...recovered.state, settings: { ...recovered.state.settings, downloadFolder: '' } };
  const expected = JSON.stringify(prepareFictionalGoogleState(data, state));
  if (checkpoint) await checkpoint();
  const existing = await storage.read();
  let result: 'restored' | 'already-complete';
  if (existing === null) {
    if (!await storage.writeIfEmpty(expected)) throw new Error('Reprise fictive non écrite.');
    result = 'restored';
  } else if (existing === expected) result = 'already-complete';
  else throw new Error('Stockage cible fictif occupé.');
  if (await storage.read() !== expected) throw new Error('Relecture fictive échouée.');
  if (!equal(sourceBefore, await inventory(join(root, 'coffres-source-fictifs')))) throw new Error('Source fictive modifiée.');
  return result;
}

/** Relecture dans un nouveau processus, uniquement du répertoire CI fictif. */
export async function verifyFictionalCrossProfileTarget(directory: string, system: LocalProtector, identity: string, storage: FictionalLocalStorage): Promise<void> {
  const root = await crossProfileRoot(directory);
  const metadataPath = join(root, 'cle-et-identite-fictives.json');
  const info = await lstat(metadataPath);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 1024) throw new Error('Métadonnées fictives invalides.');
  const metadata: unknown = JSON.parse(await readFile(metadataPath, 'utf8'));
  if (!metadata || typeof metadata !== 'object') throw new Error('Métadonnées fictives invalides.');
  const sourceIdentity = (metadata as { identity?: unknown }).identity;
  if (typeof sourceIdentity !== 'string' || !/^S-1-(?:[0-9]+-)*[0-9]+$/.test(sourceIdentity) || !/^S-1-(?:[0-9]+-)*[0-9]+$/.test(identity) || sourceIdentity === identity) throw new Error('Deux identités Windows distinctes sont requises.');
  const archive = await readFile(join(root, 'archive-fictive.bin'));
  const data = await verifiedRecoveryTarget(root, system, archive);
  const expected = linkedFictionalState(data);
  expected.settings.downloadFolder = '';
  const prepared = prepareFictionalGoogleState(data, expected);
  const raw = await storage.read();
  if (raw !== JSON.stringify(prepared)) throw new Error('Relecture cible fictive échouée.');
  validateFictionalLinks(data, JSON.parse(raw) as CombinedState);
}

/**
 * Lecteur strict du laboratoire : aucun repli sur .bak, aucune liste vide par
 * défaut et aucun filtrage silencieux. Privé et limité à nos fixtures exactes.
 * Ce n'est pas encore un lecteur général de coffres utilisateur.
 */
async function readExactFictionalVaultFiles(dir: string, system: LocalProtector): Promise<FakeData> {
  const decoded: unknown[] = [];
  for (const name of filenames) {
    const path = join(dir, name);
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size === 0 || info.size > 2 * 1024 * 1024) throw new Error('Coffre fictif non régulier ou trop volumineux.');
    const encrypted = await readFile(path);
    const plain = system.unprotect(encrypted);
    if (!plain) throw new Error('Coffre fictif indéchiffrable.');
    try { decoded.push(JSON.parse(plain) as unknown); }
    catch { throw new Error('Format JSON fictif invalide.'); }
  }
  const expected = fixture();
  // Comparaison des objets décodés sans filtrage : une version, propriété,
  // autorisation, ou fiche modifiée/manquante ne peut pas être cachée.
  const wanted: unknown[] = [expected.google, { version: 1, accounts: expected.mega }, expected.shadow, expected.terabox];
  if (!isDeepStrictEqual(decoded, wanted)) throw new Error('Contenu fictif différent ou incomplet.');
  return expected;
}

type StrictScenario = 'success' | 'missing-google' | 'missing-mega' | 'missing-shadow' | 'missing-terabox' | 'bad-google-with-backup' | 'wrong-system' | 'bad-json' | 'bad-version' | 'incomplete' | 'extra-account' | 'target-occupied' | 'write-failure' | 'wrong-key' | 'altered';
export type StrictLabResult = { result: 'success' | 'blocked'; sourceUnchanged: boolean; destinationUnchanged: boolean; published: boolean; counts: typeof counts };

/**
 * Test clos : aucun chemin ni contenu externe ; source, cible et étape de
 * préparation sont tous créés dans un seul mkdtemp et supprimés ensuite.
 */
export async function runStrictFictionalVaultLab(system: LocalProtector, scenario: StrictScenario = 'success'): Promise<StrictLabResult> {
  const scenarios: StrictScenario[] = ['success', 'missing-google', 'missing-mega', 'missing-shadow', 'missing-terabox', 'bad-google-with-backup', 'wrong-system', 'bad-json', 'bad-version', 'incomplete', 'extra-account', 'target-occupied', 'write-failure', 'wrong-key', 'altered'];
  if (!scenarios.includes(scenario)) throw new Error('Scénario fictif non autorisé.');
  const root = await mkdtemp(join(tmpdir(), 'boitier-lecture-stricte-fictive-'));
  const source = join(root, 'source');
  const staging = join(root, 'preparation');
  const target = join(root, 'cible');
  const other = fakeSystem();
  try {
    await mkdir(source);
    await writeVaults(source, system, fixture());
    if (scenario.startsWith('missing-')) {
      const index = ['missing-google', 'missing-mega', 'missing-shadow', 'missing-terabox'].indexOf(scenario);
      await rm(join(source, filenames[index])); // Uniquement une fixture créée ci-dessus.
    }
    if (scenario === 'bad-google-with-backup') await writeFile(join(source, filenames[0]), 'invalide-fictif');
    if (scenario === 'bad-json' || scenario === 'bad-version' || scenario === 'incomplete' || scenario === 'extra-account') {
      const fake = fixture();
      let text: string;
      if (scenario === 'bad-json') text = '{invalide-fictif';
      else if (scenario === 'bad-version') text = JSON.stringify({ ...fake.google, version: 999 });
      else if (scenario === 'incomplete') { fake.google.accounts.pop(); text = JSON.stringify(fake.google); }
      else { fake.google.accounts.push({ ...fake.google.accounts[0] }); text = JSON.stringify(fake.google); }
      const cipher = system.protect(text);
      if (!cipher) throw new Error('Protection fictive indisponible.');
      await writeFile(join(source, filenames[0]), cipher);
    }
    if (scenario === 'target-occupied') {
      await mkdir(target);
      await writeFile(join(target, 'sentinelle-fictive.txt'), 'ne pas remplacer', { flag: 'wx' });
    }
    const sourceBefore = await inventory(source);
    const targetBefore = scenario === 'target-occupied' ? await inventory(target) : null;
    let result: StrictLabResult['result'] = 'blocked';
    let published = false;
    try {
      const sourceData = await readExactFictionalVaultFiles(source, scenario === 'wrong-system' ? other : system);
      const key = createRecoveryKey();
      const archive = sealTestSnapshot(snapshot(sourceData), key);
      if (scenario === 'altered') archive[archive.length - 1] ^= 1;
      const recovered = decodeFakeSnapshot(openTestSnapshot(archive, scenario === 'wrong-key' ? createRecoveryKey() : key));
      // Dans ce laboratoire mono-processus, on refuse une cible déjà présente.
      try { await lstat(target); throw new Error('Cible fictive occupée.'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      await mkdir(staging); // jamais dans le dossier BOITIER
      let writes = 0;
      const writer: LocalProtector = scenario === 'write-failure' ? {
        protect: (value) => ++writes === 3 ? null : system.protect(value), unprotect: system.unprotect,
      } : system;
      await writeVaults(staging, writer, recovered);
      await readExactFictionalVaultFiles(staging, system);
      if (!equal(await readVaults(staging, system), fixture())) throw new Error('Relecture fictive incomplète.');
      await rename(staging, target); // Uniquement ce laboratoire isolé, sans concurrence.
      published = true;
      result = 'success';
    } catch { result = 'blocked'; }
    let targetAfter: { name: string; bytes: string }[] | null = null;
    try { targetAfter = await inventory(target); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    return {
      result, sourceUnchanged: equal(sourceBefore, await inventory(source)),
      destinationUnchanged: equal(targetBefore, targetAfter), published,
      counts: result === 'success' ? counts : { google: 0, mega: 0, shadow: 0, terabox: 0 },
    };
  } finally {
    other.clear();
    await rm(root, { recursive: true, force: true });
  }
}

// Associations inventées : l'identifiant d'interface n'est pas celui du coffre.
type CombinedState = ReturnType<typeof fictionalLocalState>;
type LinkedAccount = CombinedState['accounts'][number] & { googleId?: string; megaId?: string; shadowId?: string; teraboxId?: string };
type CombinedScenario = 'success' | FictionalIdentityAnomaly | 'missing-vault' | 'wrong-key' | 'altered' | 'target-vault-occupied' | 'target-state-occupied' | 'write-failure' | 'state-failure';

/** Projection sans secrets du seul coffre Google fictif intégré au laboratoire. */
export function fictionalGoogleStartupAccounts() {
  return fixture().google.accounts.map(a => ({ accountId: a.id, name: a.name, email: a.email, usedBytes: a.usedBytes, quotaBytes: a.quotaBytes, status: a.status, authorizedAt: a.authorizedAt }));
}

/**
 * Laboratoire additionnel fermé : trois variantes prédéfinies du seul jeu
 * fictif, sans chemin et sans données fournies par l'appelant. Ce contrôle
 * n'est pas raccordé à une migration réelle ni à la fenêtre de démonstration.
 */
export function inspectFictionalGoogleStartup(scenario: 'legacy' | 'aligned' | 'ambiguous' = 'legacy'): { ambiguous: number; emailMismatch: number; blocked: boolean } {
  if (!['legacy', 'aligned', 'ambiguous'].includes(scenario)) throw new Error('Scénario fictif interdit.');
  const data = fixture(), state = linkedFictionalState(data);
  if (scenario === 'aligned') state.accounts[1].email = data.google.accounts[1].email;
  if (scenario === 'ambiguous') {
    state.accounts[1].email = state.accounts[0].email;
    data.google.accounts[1].email = state.accounts[0].email;
  }
  const google = state.accounts.filter(a => a.provider === 'gdrive') as LinkedAccount[];
  let ambiguous = 0, emailMismatch = 0;
  for (const account of google) {
    if (account.googleId) continue;
    if (google.some(other => other !== account && other.email === account.email)) ambiguous++;
    const vaultAccount = data.google.accounts.find(entry => entry.id === account.id);
    if (!vaultAccount || vaultAccount.email !== account.email) emailMismatch++;
  }
  return { ambiguous, emailMismatch, blocked: ambiguous > 0 || emailMismatch > 0 };
}

/**
 * Préparation expérimentale en mémoire du jeu fictif connu. Aucun chemin,
 * donnée externe, fichier ou stockage utilisateur n'est accepté ni écrit.
 * Le précontrôle refuse les anomalies avant d'ajouter l'identifiant Google
 * manquant uniquement lorsque l'association au coffre fictif est univoque.
 */
export function prepareFictionalGoogleStartup(scenario: FictionalIdentityAnomaly | 'normal' = 'normal'): string {
  if (scenario !== 'normal' && !(identityAnomalies as readonly string[]).includes(scenario)) throw new Error('Scénario fictif interdit.');
  const data = fixture(), state = linkedFictionalState(data);
  if (scenario !== 'normal') applyFictionalIdentityAnomaly(state, scenario);
  return JSON.stringify(prepareFictionalGoogleState(data, state));
}

/** Usage interne du laboratoire, après validation stricte de ses seuls coffres fictifs. */
function prepareFictionalGoogleState(data: FakeData, state: CombinedState): CombinedState {
  preflightFictionalCombinedState(data, state);
  const prepared = structuredClone(state);
  for (const base of prepared.accounts) {
    const account = base as LinkedAccount;
    if (account.provider !== 'gdrive' || account.googleId) continue;
    // validateFictionalLinks a déjà prouvé que ce repli existe et est unique.
    account.googleId = account.id;
  }
  preflightFictionalCombinedState(data, prepared);
  return prepared;
}

/** Uniquement l'état synthétique de référence, sans aucune lecture externe. */
export function fictionalCombinedSourceState(): string {
  return JSON.stringify(linkedFictionalState(fixture()));
}

function linkedFictionalState(vaultData: FakeData): CombinedState {
  const state = fictionalLocalState();
  const list = [...vaultData.google.accounts, ...vaultData.mega, ...vaultData.shadow, ...vaultData.terabox];
  const renameIds = new Map<string, string>();
  state.accounts = state.accounts.map((account, i) => {
    const id = list[i].id;
    const field = account.provider === 'gdrive' ? 'googleId' : account.provider === 'mega' ? 'megaId' : account.provider === 'shadow' ? 'shadowId' : 'teraboxId';
    // Certains anciens identifiants d'interface ne suivent aucun préfixe ;
    // d'autres comptes n'ont pas de champ fournisseur séparé et utilisent id.
    // Ces variantes sont inventées, pas déduites des comptes de l'utilisateur.
    const preservedId = [0, 9, 20, 24].includes(i);
    const fallbackId = [1, 10, 21, 25].includes(i);
    const nextId = preservedId ? `ancien-identifiant-fictif-${account.provider}-${i}`
      : fallbackId ? id : `${account.provider}-real-${id}`;
    renameIds.set(account.id, nextId);
    const email = (i === 0 || i === 9) ? 'adresse-partagee-fictive@example.invalid' : account.email;
    return fallbackId ? { ...account, id: nextId, email } : { ...account, id: nextId, email, [field]: id };
  });
  state.favorites = state.favorites.map(f => ({ ...f, accountId: renameIds.get(f.accountId)! }));
  state.downloads = state.downloads.map(d => ({ ...d, accountId: renameIds.get(d.accountId)! }));
  state.explorer.accountId = renameIds.get(state.explorer.accountId)!;
  return state;
}

/** Dégrade uniquement un état fictif déjà construit, jamais un fichier source. */
function applyFictionalIdentityAnomaly(state: CombinedState, scenario: FictionalIdentityAnomaly): void {
  if (scenario === 'missing-link') (state.accounts[0] as LinkedAccount).googleId = 'inconnu-fictif';
  if (scenario === 'duplicate-link') (state.accounts[1] as LinkedAccount).googleId = (state.accounts[0] as LinkedAccount).googleId;
  if (scenario === 'fallback-missing') state.accounts[1].id = 'identifiant-inconnu-fictif';
  if (scenario === 'duplicate-app-id') state.accounts[1].id = state.accounts[0].id;
  if (scenario === 'stolen-google-id' || scenario === 'stolen-mega-id') {
    const index = scenario === 'stolen-google-id' ? 0 : 9;
    const oldId = state.accounts[index].id;
    const newId = scenario === 'stolen-google-id' ? 'mega-real-ancien-fictif' : 'gdrive-real-ancien-fictif';
    state.accounts[index].id = newId;
    state.favorites = state.favorites.map(f => f.accountId === oldId ? { ...f, accountId: newId } : f);
    state.downloads = state.downloads.map(d => d.accountId === oldId ? { ...d, accountId: newId } : d);
    if (state.explorer.accountId === oldId) state.explorer.accountId = newId;
  }
  if (scenario === 'provider-mismatch') (state.accounts[0] as { source: string }).source = 'mega';
  if (scenario === 'orphan-favorite') state.favorites[0].accountId = 'compte-inconnu-fictif';
  // Le second compte Google utilise id comme repli et partage l’adresse du premier.
  if (scenario === 'google-ambiguous-email') state.accounts[1].email = state.accounts[0].email;
}

/** Reproduit uniquement la règle actuelle de repli d'identifiant, en laboratoire. */
function fictionalProviderId(account: LinkedAccount): string {
  if (account.provider === 'gdrive') return account.googleId ?? account.id;
  if (account.provider === 'mega') return account.megaId ?? account.id;
  if (account.provider === 'shadow') return account.shadowId ?? account.id;
  if (account.provider === 'terabox') return account.teraboxId ?? account.id;
  return '';
}

/** Association stricte par fournisseur et identifiant, jamais par adresse e-mail. */
function validateFictionalLinks(data: FakeData, state: CombinedState): void {
  const byProvider = {
    gdrive: new Set(data.google.accounts.map(a => a.id)),
    mega: new Set(data.mega.map(a => a.id)),
    shadow: new Set(data.shadow.map(a => a.id)),
    terabox: new Set(data.terabox.map(a => a.id)),
  };
  if (Object.values(byProvider).some((set, i) => set.size !== [9, 11, 4, 3][i]) || state.accounts.length !== 27) throw new Error('Identifiants fictifs de coffres incomplets.');
  const appIds = new Set<string>(), used = new Set<string>();
  for (const base of state.accounts) {
    const account = base as LinkedAccount;
    const p = account.provider;
    const id = fictionalProviderId(account);
    const source = p === 'gdrive' ? 'google' : p;
    if (!Object.hasOwn(byProvider, p) || account.source !== source || !id || !byProvider[p].has(id) || appIds.has(account.id) || used.has(`${p}:${id}`)) throw new Error('Association fictive de compte invalide.');
    appIds.add(account.id); used.add(`${p}:${id}`);
  }
  if (used.size !== 27 || state.favorites.some(f => !appIds.has(f.accountId)) || state.downloads.some(d => !appIds.has(d.accountId)) || !appIds.has(state.explorer.accountId)) throw new Error('Référence fictive sans compte.');
}

/**
 * Contrôle conservateur de ce jeu de laboratoire AVANT préparation de cible.
 * Rejette les cas connus que normalizeAccounts() modifierait au chargement.
 * Ce n'est pas une validation générale ni une correction des données réelles.
 */
function preflightFictionalCombinedState(data: FakeData, state: CombinedState): void {
  validateFictionalLinks(data, state);
  for (const base of state.accounts) {
    const account = base as LinkedAccount;
    const rewrittenByLoader = (account.provider === 'gdrive' && account.id.startsWith('mega-real-') && !!account.googleId)
      || (account.provider === 'mega' && account.id.startsWith('gdrive-real-') && !!account.megaId);
    if (rewrittenByLoader) throw new Error('Identifiant fictif modifié par le chargeur.');
  }
  // La synchronisation Google actuelle utilise l'adresse en repli lorsque le
  // champ googleId est absent. Si plusieurs comptes Google la partagent, elle
  // peut réaffecter l'identité du mauvais compte sans changer leur nombre.
  const google = state.accounts.filter(a => a.provider === 'gdrive') as LinkedAccount[];
  for (const account of google) {
    if (!account.googleId && google.some(other => other !== account && other.email === account.email)) {
      throw new Error('Adresse Google fictive ambiguë au démarrage.');
    }
  }
}

function combinedSnapshot(data: FakeData, state: CombinedState): TestSnapshot {
  preflightFictionalCombinedState(data, state);
  const originals = snapshot(data);
  const entries = originals.accounts.map((item) => {
    const appAccount = state.accounts.find((a) => {
      const account = a as LinkedAccount;
      const providerMatches = (item.provider === 'google' ? account.provider === 'gdrive' : account.provider === item.provider);
      return providerMatches && fictionalProviderId(account) === item.id;
    });
    if (!appAccount) throw new Error('Association fictive absente.');
    return { ...item, credential: JSON.stringify({ vault: JSON.parse(item.credential), app: appAccount }) };
  });
  entries.push({ provider: 'google', id: 'parametres-combines-fictifs', label: 'Réglages fictifs', credential: JSON.stringify({ favorites: state.favorites, downloads: state.downloads, settings: state.settings, explorer: state.explorer }) });
  return { version: 1, accounts: entries, settings: originals.settings };
}

function decodeCombinedSnapshot(opened: TestSnapshot): { data: FakeData; state: CombinedState } {
  // Cette comparaison interdit toute donnée externe, même munie d'une clé valide.
  if (!equal(opened, combinedSnapshot(fixture(), linkedFictionalState(fixture())))) throw new Error('Archive combinée non fictive.');
  const entries = opened.accounts.slice(0, -1);
  const items = entries.map((entry) => {
    const pair = JSON.parse(entry.credential) as { vault: unknown; app: CombinedState['accounts'][number] };
    return { item: { ...entry, credential: JSON.stringify(pair.vault) }, app: pair.app };
  });
  const data = decodeFakeSnapshot({ version: 1, accounts: items.map(e => e.item), settings: opened.settings });
  const meta = JSON.parse(opened.accounts[opened.accounts.length - 1].credential) as Omit<CombinedState, 'version' | 'accounts'>;
  const state: CombinedState = { version: 1, accounts: items.map(e => e.app), ...meta };
  preflightFictionalCombinedState(data, state);
  return { data, state };
}

/** Vérifie exclusivement l'archive combinée exacte des fixtures du laboratoire. */
export function verifyFictionalCombinedDemo(opened: TestSnapshot): { count: number; favoritesCount: number } {
  const recovered = decodeCombinedSnapshot(opened);
  return { count: recovered.state.accounts.length, favoritesCount: recovered.state.favorites.length };
}

/**
 * Démonstration utilisateur : construit les quatre coffres fictifs dans un
 * nouveau dossier temporaire, les relit puis produit une archive combinée en
 * mémoire. Aucun chemin ou donnée ne provient de l'utilisateur.
 */
export async function createFictionalCombinedDemo(system: LocalProtector): Promise<{ key: string; archive: string }> {
  const root = await mkdtemp(join(tmpdir(), 'BOITIER-COFFRES-DEMO-FICTIFS-'));
  const source = join(root, 'coffres');
  try {
    await mkdir(source);
    await writeVaults(source, system, fixture());
    const before = await inventory(source);
    const data = await readExactFictionalVaultFiles(source, system);
    const bytes = await Promise.all(filenames.map(name => readFile(join(source, name))));
    if (bytes.some(value => value.includes(Buffer.from('fictif')))) throw new Error('Protection fictive indisponible.');
    const state = linkedFictionalState(data);
    preflightFictionalCombinedState(data, state);
    const key = createRecoveryKey();
    const archive = sealTestSnapshot(combinedSnapshot(data, state), key);
    const checked = verifyFictionalCombinedDemo(openTestSnapshot(archive, key));
    if (checked.count !== 27 || checked.favoritesCount !== 4 || !equal(before, await inventory(source))) throw new Error('Vérification fictive impossible.');
    return { key, archive: archive.toString('base64') };
  } finally {
    // Ne supprime que le répertoire temporaire créé pour cet essai.
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * Reconstitue uniquement une archive combinée exactement fictive dans un
 * nouveau dossier temporaire. Les réglages sont vérifiés en mémoire, sans
 * écriture dans Chromium ni interaction avec l'application installée.
 */
export async function reconstructFictionalCombinedDemo(opened: TestSnapshot, system: LocalProtector): Promise<{ count: number; favoritesCount: number; vaultCount: number }> {
  // Avant toute création de dossier : rejet des archives autres que la fixture.
  const recovered = decodeCombinedSnapshot(opened);
  const state = { ...recovered.state, settings: { ...recovered.state.settings, downloadFolder: '' } };
  preflightFictionalCombinedState(recovered.data, state);
  const root = await mkdtemp(join(tmpdir(), 'BOITIER-RECONSTITUTION-FICTIVE-'));
  try {
    const target = join(root, 'coffres-cibles');
    await mkdir(target);
    await writeVaults(target, system, recovered.data);
    const reread = await readExactFictionalVaultFiles(target, system);
    preflightFictionalCombinedState(reread, state);
    if (!isDeepStrictEqual(reread, recovered.data) || state.accounts.length !== 27 || state.favorites.length !== 4 || state.settings.downloadFolder !== '') throw new Error('Reconstitution fictive incomplète.');
    const encrypted = await Promise.all(filenames.map(name => readFile(join(target, name))));
    if (encrypted.some(bytes => bytes.includes(Buffer.from('fictif')))) throw new Error('Protection fictive indisponible.');
    return { count: state.accounts.length, favoritesCount: state.favorites.length, vaultCount: filenames.length };
  } finally {
    // Exclusivement le répertoire temporaire créé pour cet essai.
    await rm(root, { recursive: true, force: true });
  }
}

/** Scénario fermé, seul un dossier temporaire créé par le test est manipulé. */
export async function runFictionalCombinedLab(scenario: CombinedScenario = 'success', system?: LocalProtector): Promise<{
  result: 'success' | 'blocked'; sourceUnchanged: boolean; destinationUnchanged: boolean; counts: typeof counts; matchedFavorites: number; restoredState: string | null; blockedAt: string | null; targetPrepareStarted: boolean; preparationExists: boolean;
}> {
  const allowed: CombinedScenario[] = ['success', 'missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite', 'google-ambiguous-email', 'missing-vault', 'wrong-key', 'altered', 'target-vault-occupied', 'target-state-occupied', 'write-failure', 'state-failure'];
  if (!allowed.includes(scenario)) throw new Error('Scénario fictif interdit.');
  const root = await mkdtemp(join(tmpdir(), 'boitier-combine-fictif-'));
  const source = join(root, 'source'), staging = join(root, 'preparation'), target = join(root, 'cible');
  const a = fakeSystem(), b = fakeSystem(), from = system ?? a, to = system ?? b;
  try {
    await mkdir(source);
    await writeVaults(source, from, fixture());
    if (scenario === 'missing-vault') await rm(join(source, filenames[3])); // Seulement un fichier fictif créé ici.
    const state = linkedFictionalState(fixture());
    if ((identityAnomalies as readonly string[]).includes(scenario)) applyFictionalIdentityAnomaly(state, scenario as FictionalIdentityAnomaly);
    const stateBefore = JSON.stringify(state), sourceBefore = await inventory(source);
    if (scenario === 'target-vault-occupied') { await mkdir(target); await writeFile(join(target, 'sentinelle-fictive.txt'), 'a-preserver', { flag: 'wx' }); }
    const targetBefore = scenario === 'target-vault-occupied' ? await inventory(target) : null;
    let targetState: string | null = scenario === 'target-state-occupied' ? 'etat-existant-fictif' : null;
    const targetStateBefore = targetState;
    let result: 'success' | 'blocked' = 'blocked';
    let phase = 'source';
    let targetPrepareStarted = false;
    try {
      const data = await readExactFictionalVaultFiles(source, from);
      phase = 'preflight';
      preflightFictionalCombinedState(data, state);
      phase = 'archive';
      const key = createRecoveryKey();
      const archive = sealTestSnapshot(combinedSnapshot(data, state), key);
      if (archive.includes(Buffer.from('fictif'))) throw new Error('Archive fictive non protégée.');
      if (scenario === 'altered') archive[archive.length - 1] ^= 1;
      const recovered = decodeCombinedSnapshot(openTestSnapshot(archive, scenario === 'wrong-key' ? createRecoveryKey() : key));
      // Aucun remplacement de coffre ou de réglages cibles dans ce test.
      if (targetBefore !== null || targetState !== null) throw new Error('Cible fictive occupée.');
      phase = 'preparation';
      targetPrepareStarted = true;
      await mkdir(staging);
      let n = 0;
      const writer: LocalProtector = scenario === 'write-failure' ? { protect: text => ++n === 3 ? null : to.protect(text), unprotect: to.unprotect } : to;
      await writeVaults(staging, writer, recovered.data);
      const reloaded = await readExactFictionalVaultFiles(staging, to);
      const newState = { ...recovered.state, settings: { ...recovered.state.settings, downloadFolder: '' } };
      validateFictionalLinks(reloaded, newState);
      if (scenario === 'state-failure') throw new Error('Écriture de réglages fictive interrompue.');
      const stagedState = JSON.stringify(newState);
      await rename(staging, target); // Test isolé, sans concurrent ; pas une transaction de production.
      targetState = stagedState; // Stockage local simulé en mémoire pour ce scénario.
      result = 'success';
    } catch { result = 'blocked'; }
    let targetAfter: Awaited<ReturnType<typeof inventory>> | null = null;
    try { targetAfter = await inventory(target); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    let preparationExists = false;
    try { await lstat(staging); preparationExists = true; } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    return { result, sourceUnchanged: equal(sourceBefore, await inventory(source)) && stateBefore === JSON.stringify(state), destinationUnchanged: equal(targetBefore, targetAfter) && targetStateBefore === targetState,
      counts: result === 'success' ? counts : { google: 0, mega: 0, shadow: 0, terabox: 0 }, matchedFavorites: result === 'success' ? state.favorites.length : 0,
      restoredState: result === 'success' ? targetState : null, blockedAt: result === 'success' ? null : phase, targetPrepareStarted, preparationExists };
  } finally { a.clear(); b.clear(); await rm(root, { recursive: true, force: true }); }
}

/**
 * Parcours de laboratoire sous verrou détenu par l'orchestrateur Electron.
 * Les deux stockages ne peuvent contenir que nos valeurs fictives exactes.
 * Aucune vérification de verrou de production n'est assurée par cette fonction.
 */
export async function runFictionalGuardedLab(system: LocalProtector, sourceStorage: FictionalLocalStorage, targetStorage: FictionalLocalStorage, checkpoint: () => Promise<void>): Promise<{ counts: typeof counts; matchedFavorites: number; targetState: string }> {
  const root = await mkdtemp(join(tmpdir(), 'boitier-garde-fictif-'));
  const source = join(root, 'source'), target = join(root, 'cible');
  try {
    await mkdir(source);
    await writeVaults(source, system, fixture());
    const before = await inventory(source);
    const data = await readExactFictionalVaultFiles(source, system);
    const encrypted = await Promise.all(filenames.map(name => readFile(join(source, name))));
    if (encrypted.some(bytes => bytes.includes(Buffer.from('fictif')))) throw new Error('Coffre fictif non protégé.');
    const raw = await sourceStorage.read();
    if (raw !== JSON.stringify(linkedFictionalState(data))) throw new Error('Source fictive non reconnue.');
    if (await targetStorage.read() !== null) throw new Error('Stockage cible fictif occupé.');
    await checkpoint(); // L'orchestrateur maintient le verrou et teste une concurrence fictive.
    if (await sourceStorage.read() !== raw || await targetStorage.read() !== null || !equal(before, await inventory(source))) throw new Error('État fictif modifié pendant l’essai.');
    const key = createRecoveryKey();
    const archive = sealTestSnapshot(combinedSnapshot(data, JSON.parse(raw) as CombinedState), key);
    if (archive.includes(Buffer.from('fictif'))) throw new Error('Archive fictive non protégée.');
    const archivePath = join(root, 'archive-fictive.bin');
    await writeFile(archivePath, archive, { flag: 'wx', mode: 0o600 });
    const recovered = decodeCombinedSnapshot(openTestSnapshot(await readFile(archivePath), key));
    const initialState = { ...recovered.state, settings: { ...recovered.state.settings, downloadFolder: '' } };
    const state = prepareFictionalGoogleState(recovered.data, initialState);
    await mkdir(target);
    await writeVaults(target, system, recovered.data);
    const restoredVaults = await readExactFictionalVaultFiles(target, system);
    validateFictionalLinks(restoredVaults, state);
    const restored = JSON.stringify(state);
    if (!await targetStorage.writeIfEmpty(restored) || await targetStorage.read() !== restored) throw new Error('Stockage fictif non restauré.');
    if (await sourceStorage.read() !== raw || !equal(before, await inventory(source))) throw new Error('Source fictive modifiée.');
    return { counts, matchedFavorites: state.favorites.length, targetState: restored };
  } finally {
    // Uniquement le laboratoire mkdtemp de cette invocation.
    await rm(root, { recursive: true, force: true });
  }
}
