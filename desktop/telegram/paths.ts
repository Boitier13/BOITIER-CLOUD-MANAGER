/**
 * Chemins Telegram : Telegram n'a pas d'arborescence native — le dossier d'un
 * fichier est le *caption* de son message. Ces helpers construisent et
 * valident ces chemins, une seule fois pour tout le sous-système.
 */

/** Alias racine reconnu par l'interface (convention Google). */
export const ROOT_FOLDER_ID = 'root';

/** Préfixe des identifiants de dossier (`tg_<base64url du chemin>`). */
const PATH_PREFIX = 'tg_';

/**
 * Normalise un dossier : séparateurs `\/` unifiés, segments vides, `.` et
 * `..` retirés, nuls interdits. Une caption malformée ne doit jamais sortir
 * du racine du compte.
 */
export function normalizeDir(dir: string): string {
  return String(dir ?? '')
    .split(/[\\/]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment && segment !== '.' && segment !== '..' && !segment.includes('\0'))
    .join('/');
}

/**
 * Dossier reconstruit d'une légende de message **hors journal TDrive**
 * (les légendes `TDX1|…` sont rejouées par `tdrive.ts`).
 *
 * Seul un **chemin** (« Serie/Saison 1 ») décrit une arborescence. Une
 * légende libre — titre de fichier copié-collé, lien, texte multi-lignes
 * (tel que produit par un outil d'envoi) — n'en est pas un : elle va à la
 * racine plutôt que de fabriquer un dossier illisible.
 */
export function dirFromCaption(caption: unknown): string {
  const texte = typeof caption === 'string' ? caption : '';
  return texte.includes('/') ? normalizeDir(texte) : '';
}

/**
 * Nom de fichier sûr pour l'arborescence : vide → repli (jamais de nom
 * fantôme), anti-slash (un « / » casserait la reconstruction), borné à
 * 255 caractères.
 */
export function nomFichier(brut: unknown, fallback: string): string {
  const base = String(brut ?? '').trim() || fallback;
  return base.replace(/[\\/]/g, '_').slice(0, 255);
}

/** Raccole un segment à un dossier parent normalisé. */
export function joinDir(base: string, part: string): string {
  const normalized = normalizeDir(part);
  if (!normalized) return normalizeDir(base);
  return normalizeDir(base ? `${base}/${normalized}` : normalized);
}

/** Identifiant de dossier pour l'interface (round-trip vérifié à la lecture). */
export function pathId(dir: string): string {
  return `${PATH_PREFIX}${Buffer.from(normalizeDir(dir), 'utf8').toString('base64url')}`;
}

/**
 * Décode un identifiant de dossier ; lève si le texte décodé n'est pas un
 * chemin normalisé (contournement tenté depuis l'interface).
 */
export function decodePathId(id: string): string {
  if (!id || id === ROOT_FOLDER_ID) return '';
  if (typeof id !== 'string' || id.length > 9000 || !id.startsWith(PATH_PREFIX)) {
    throw new Error('Identifiant Telegram invalide.');
  }
  const path = Buffer.from(id.slice(PATH_PREFIX.length), 'base64url').toString('utf8');
  if (pathId(path) !== id || path.includes('\0')) throw new Error('Chemin Telegram invalide.');
  return path;
}

/** Identifiant d'un fichier Telegram : `tgf_<id de message>`. */
export function fileId(messageId: number): string {
  if (!Number.isInteger(messageId) || messageId <= 0) throw new Error('Message Telegram invalide.');
  return `tgf_${messageId}`;
}

/** Id de message inverse de `fileId`. */
export function messageIdOf(id: string): number {
  const match = /^tgf_(\d{1,12})$/.exec(String(id ?? ''));
  if (!match) throw new Error('Fichier Telegram invalide.');
  return Number(match[1]);
}

/** Extension minimale déduite du type MIME (nom de message sans nom de fichier). */
export function extFromMime(mime: string): string {
  const table: Record<string, string> = {
    'video/x-matroska': '.mkv',
    'video/mp4': '.mp4',
    'video/quicktime': '.mov',
    'video/webm': '.webm',
    'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a',
    'application/pdf': '.pdf',
    'application/zip': '.zip',
    'application/x-rar-compressed': '.rar',
    'application/x-7z-compressed': '.7z',
    'text/plain': '.txt',
    'image/jpeg': '.jpg',
    'image/png': '.png',
  };
  return table[String(mime ?? '').toLowerCase()] ?? '';
}
