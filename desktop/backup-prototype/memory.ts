/**
 * Prototype de sauvegarde, uniquement en mémoire et sans intégration BOITIER.
 *
 * Le format de données est volontairement simplifié : ce n'est PAS un adaptateur
 * des vrais coffres. Ne pas l'utiliser pour conserver des données réelles.
 * Aucune lecture/écriture disque, accès réseau, Electron ou journalisation ici.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export type TestProvider = 'google' | 'shadow' | 'mega' | 'terabox';
interface TestSnapshotContents {
  accounts: { provider: TestProvider; id: string; label: string; credential: string }[];
  settings: { theme: 'dark' | 'light'; textScale: number; downloadFolder: string; organizeDownloads: boolean };
}
export type TestSnapshot = TestSnapshotContents & (
  | { version: 1 }
  | { version: 2; favorites: { provider: TestProvider; accountId: string; itemId: string; label: string }[] }
);

// En-tête authentifié : signature + version + sel HKDF + nonce AES-GCM.
const MAGIC = Buffer.from('BCMTEST1', 'ascii');
const SALT_SIZE = 16;
const NONCE_SIZE = 12;
const TAG_SIZE = 16;
const HEADER_SIZE = MAGIC.length + SALT_SIZE + NONCE_SIZE;
const MAX_PLAINTEXT = 2 * 1024 * 1024;
const MAX_ARCHIVE = HEADER_SIZE + TAG_SIZE + MAX_PLAINTEXT;
const CONTEXT = Buffer.from('BOITIER prototype backup v1', 'utf8');

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, expected: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}
function boundedString(value: unknown, max: number, empty = false): value is string {
  return typeof value === 'string' && value.length <= max && (empty || value.length > 0);
}

/** Vérification stricte avant chiffrement et après déchiffrement. */
function validateSnapshot(value: unknown): asserts value is TestSnapshot {
  if (!record(value) || !((value.version === 1 && keys(value, ['version', 'accounts', 'settings'])) || (value.version === 2 && keys(value, ['version', 'accounts', 'settings', 'favorites']))) || !Array.isArray(value.accounts) || value.accounts.length > 1000) throw new Error('Données de test invalides.');
  const seen = new Set<string>();
  for (const account of value.accounts) {
    if (!record(account) || !keys(account, ['provider', 'id', 'label', 'credential']) ||
      !['google', 'shadow', 'mega', 'terabox'].includes(String(account.provider)) ||
      !boundedString(account.id, 200) || !boundedString(account.label, 200) || !boundedString(account.credential, 4096)) throw new Error('Compte de test invalide.');
    const identity = JSON.stringify([account.provider, account.id]);
    if (seen.has(identity)) throw new Error('Compte de test en double.');
    seen.add(identity);
  }
  if (value.version === 2) {
    if (!Array.isArray(value.favorites) || value.favorites.length > 1000) throw new Error('Favoris de test invalides.');
    const favorites = new Set<string>();
    for (const favorite of value.favorites) {
      if (!record(favorite) || !keys(favorite, ['provider', 'accountId', 'itemId', 'label']) ||
        !['google', 'shadow', 'mega', 'terabox'].includes(String(favorite.provider)) ||
        !boundedString(favorite.accountId, 200) || !boundedString(favorite.itemId, 200) || !boundedString(favorite.label, 200) ||
        !seen.has(JSON.stringify([favorite.provider, favorite.accountId]))) throw new Error('Favori de test invalide.');
      const identity = JSON.stringify([favorite.provider, favorite.accountId, favorite.itemId]);
      if (favorites.has(identity)) throw new Error('Favori de test en double.');
      favorites.add(identity);
    }
  }
  const s = value.settings;
  if (!record(s) || !keys(s, ['theme', 'textScale', 'downloadFolder', 'organizeDownloads']) ||
    (s.theme !== 'dark' && s.theme !== 'light') || typeof s.textScale !== 'number' || !Number.isFinite(s.textScale) || s.textScale < 0.5 || s.textScale > 3 ||
    !boundedString(s.downloadFolder, 4000, true) || typeof s.organizeDownloads !== 'boolean') throw new Error('Réglages de test invalides.');
}

/** Clé de récupération aléatoire de 256 bits, encodée pour sa conservation. */
export function createRecoveryKey(): string {
  return randomBytes(32).toString('base64url');
}
function deriveKey(recoveryKey: string, salt: Buffer): Buffer {
  // Ce format accepte une clé aléatoire, PAS une phrase choisie par l'utilisateur.
  if (typeof recoveryKey !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(recoveryKey)) throw new Error('Clé de récupération invalide.');
  const key = Buffer.from(recoveryKey, 'base64url');
  if (key.length !== 32 || key.toString('base64url') !== recoveryKey) throw new Error('Clé de récupération invalide.');
  try {
    return Buffer.from(hkdfSync('sha256', key, salt, CONTEXT, 32));
  } finally {
    key.fill(0);
  }
}

/** Retourne uniquement des octets chiffrés ; ne sauvegarde rien sur le disque. */
export function sealTestSnapshot(snapshot: TestSnapshot, recoveryKey: string): Buffer {
  validateSnapshot(snapshot);
  const plaintext = Buffer.from(JSON.stringify(snapshot), 'utf8');
  if (plaintext.length > MAX_PLAINTEXT) { plaintext.fill(0); throw new Error('Données de test trop volumineuses.'); }
  const salt = randomBytes(SALT_SIZE);
  const nonce = randomBytes(NONCE_SIZE);
  const header = Buffer.concat([MAGIC, salt, nonce]);
  let key: Buffer | undefined;
  try {
    key = deriveKey(recoveryKey, salt);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(header);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([header, cipher.getAuthTag(), ciphertext]);
  } finally {
    key?.fill(0);
    plaintext.fill(0);
  }
}

/** Vérifie l'authenticité et la structure avant de retourner une copie en mémoire. */
export function openTestSnapshot(archive: Buffer, recoveryKey: string): TestSnapshot {
  if (!Buffer.isBuffer(archive) || archive.length <= HEADER_SIZE + TAG_SIZE || archive.length > MAX_ARCHIVE || !archive.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Sauvegarde de test invalide.');
  const header = archive.subarray(0, HEADER_SIZE);
  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_SIZE);
  const nonce = header.subarray(MAGIC.length + SALT_SIZE);
  const tag = archive.subarray(HEADER_SIZE, HEADER_SIZE + TAG_SIZE);
  let key: Buffer | undefined;
  let plaintext: Buffer | undefined;
  try {
    key = deriveKey(recoveryKey, salt);
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(archive.subarray(HEADER_SIZE + TAG_SIZE)), decipher.final()]);
    const value: unknown = JSON.parse(plaintext.toString('utf8'));
    validateSnapshot(value);
    return value;
  } catch {
    // Ne jamais renvoyer du contenu de sauvegarde ou des secrets dans l'erreur.
    throw new Error('Clé incorrecte ou sauvegarde de test invalide.');
  } finally {
    key?.fill(0);
    plaintext?.fill(0);
  }
}
