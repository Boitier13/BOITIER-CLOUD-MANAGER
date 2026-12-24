/**
 * Catalogue des fournisseurs et modèles d'affichage.
 *
 * L'application ne présente plus de comptes fictifs : seuls les comptes
 * réellement connectés existent. La structure multi-fournisseurs est conservée
 * (identifiants, marques, quotas) afin qu'un second fournisseur puisse être
 * ajouté sans reconstruire l'interface.
 *
 * Aucune connexion réseau ici : ce fichier ne décrit que des métadonnées.
 */

/**
 * Fournisseurs reconnus par l'application.
 *
 * Deux aujourd'hui : Google Drive (OAuth) et MEGA (adresse + mot de passe).
 * Ajouter un fournisseur se fait ici, puis dans `desktop/` : l'interface ne
 * connaît que ces métadonnées et les formes de données communes.
 */
export type ProviderId = 'gdrive' | 'mega' | 'shadow' | 'terabox' | 'telegram';

export type AccountStatus = 'connected' | 'syncing' | 'expired';

export type FileType =
  | 'folder'
  | 'video'
  | 'document'
  | 'image'
  | 'archive'
  | 'audio'
  | 'subtitle'
  | 'other';

export const KB = 1024;
export const MB = 1024 * KB;
export const GB = 1024 * MB;
export const TB = 1024 * GB;

export interface Provider {
  id: ProviderId;
  name: string;
  prefix: string;
  brand: string;
  quota: number;
  domain: string;
  tagline: string;
}

export const PROVIDERS: Record<ProviderId, Provider> = {
  gdrive: {
    id: 'gdrive',
    name: 'Google Drive',
    prefix: 'DRIVE',
    brand: '#6b93e0',
    quota: 200 * GB,
    domain: 'gmail.com',
    tagline: 'Documents et partages',
  },
  terabox: {
    id: 'terabox', name: 'TeraBox', prefix: 'TERABOX', brand: '#2463eb', quota: 0,
    domain: 'terabox.com', tagline: 'Accès Web provisoire',
  },
  shadow: {
    id: 'shadow',
    name: 'Shadow Drive',
    prefix: 'SHADOW',
    brand: '#6635c7',
    quota: 0,
    domain: 'drive.shadow.tech',
    tagline: 'Stockage WebDAV',
  },
  mega: {
    id: 'mega',
    name: 'MEGA',
    prefix: 'MEGA',
    brand: '#d9272e',
    // Un compte gratuit offre 20 Go ; le quota réel est relu à la connexion,
    // cette valeur ne sert qu'avant la première mesure.
    quota: 20 * GB,
    domain: 'mega.nz',
    tagline: 'Chiffré de bout en bout',
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    prefix: 'TELEGRAM',
    // Bleu officiel du papier en vol de Telegram.
    brand: '#2AABEE',
    // Telegram ne publie aucun quota : la valeur reste nulle jusqu'à la mesure
    // locale (somme des fichiers indexés du compte).
    quota: 0,
    domain: 'telegram.org',
    tagline: 'Compte personnel MTProto',
  },
};

export const PROVIDER_IDS: ProviderId[] = ['gdrive', 'mega', 'shadow', 'terabox', 'telegram'];

export const PROVIDER_LIST: Provider[] = PROVIDER_IDS.map((id) => PROVIDERS[id]);

/** Origine du compte : toujours un fournisseur réel désormais. */
export type AccountSource = 'google' | 'mega' | 'shadow' | 'terabox' | 'telegram';

export interface Account {
  id: string;
  provider: ProviderId;
  name: string;
  email: string;
  status: AccountStatus;
  usedBytes: number;
  quotaBytes: number;
  createdAt: string;
  /** Date du dernier consentement Google (comptes réels uniquement). */
  authorizedAt?: string;
  /** Conservé pour la compatibilité de l'état stocké des versions précédentes. */
  seed: number;
  source?: AccountSource;
  /** Identifiant du compte côté Google (jamais un jeton). */
  googleId?: string;
  /** Identifiant du compte côté MEGA (handle utilisateur, jamais un secret). */
  megaId?: string;
  shadowId?: string;
  teraboxId?: string;
  shadowUrl?: string;
  /** Identifiant du compte Telegram (id utilisateur, jamais la session). */
  telegramId?: string;
  /** Photo de profil fournie par Google. */
  avatarUrl?: string;
  /** Espace utilisé provenant des autres fournisseurs (offres professionnelles). */
  usageByProvider?: Partial<Record<ProviderId, number>>;
  /** `false` : aucun catalogue fictif, les fichiers viennent du cloud réel. */
  localTree?: boolean;
}

export interface FileNode {
  id: string;
  name: string;
  type: FileType;
  size: number;
  modified: string;
  children?: FileNode[];
}

/* ----------------------------------------------------------------------------
 * Détection du type de fichier
 * ------------------------------------------------------------------------- */

const EXT_TYPES: Record<string, FileType> = {
  mkv: 'video',
  mp4: 'video',
  avi: 'video',
  mov: 'video',
  webm: 'video',
  m4v: 'video',
  // Transport stream (télévision, captures) et variantes : le format le
  // plus courant après le MP4 dans les médiathèques — sans lui, « Vidéos »
  // et le bouton Lire ne leur sont pas proposés.
  ts: 'video',
  m2ts: 'video',
  mts: 'video',
  flv: 'video',
  wmv: 'video',
  mpg: 'video',
  mpeg: 'video',
  '3gp': 'video',
  // Formats d'ancienne génération encore présents dans les médiathèques
  // (divx/rmvb = la « vieille famille AVI », asf/vob/mxf = captures).
  rmvb: 'video',
  divx: 'video',
  ogv: 'video',
  m2v: 'video',
  vob: 'video',
  mxf: 'video',
  asf: 'video',
  amv: 'video',
  '3g2': 'video',
  pdf: 'document',
  doc: 'document',
  docx: 'document',
  xls: 'document',
  xlsx: 'document',
  ppt: 'document',
  pptx: 'document',
  md: 'document',
  txt: 'document',
  csv: 'document',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  webp: 'image',
  gif: 'image',
  heic: 'image',
  svg: 'image',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  gz: 'archive',
  iso: 'archive',
  bin: 'archive',
  dmg: 'archive',
  mp3: 'audio',
  flac: 'audio',
  wav: 'audio',
  m4a: 'audio',
  srt: 'subtitle',
  vtt: 'subtitle',
  fig: 'other',
  exe: 'other',
};

/**
 * Type d'un fichier à partir des signaux fournisseur, puis du nom.
 *
 * - `category` : catégorie TeraBox (1 vidéo, 2 audio, 3 image, 4 documents) —
 *   le seul signal quand le nom n'a pas d'extension ;
 * - `mimeType` : mime réel du fournisseur (Telegram envoie le type du
 *   document) ;
 * - le nom reste le repli (MEGA, Shadow, Drive sans mime exploitable).
 */
export function typeFromProvider(
  name: string,
  mimeType?: string,
  category?: number,
): FileType {
  if (category === 1 || category === 6) return 'video';
  if (category === 2) return 'audio';
  if (category === 3) return 'image';
  if (category === 4) return 'document';
  // Certains fournisseurs n'envoient aucun mime (Shadow, fixtures) :
  // sans cette garde, un fichier sans mime fait tomber l'exploration.
  const mime = mimeType ?? '';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('image/')) return 'image';
  return detectType(name);
}

export function detectType(name: string): FileType {
  // Les noms venus des clouds traînent des espaces ou des retours ligne
  // (« film.mkv ») : sans nettoyage, l'extension rate la table et le fichier
  // tombe dans « Fichier » sans bouton Lire.
  const clean = name.trim();
  const dot = clean.lastIndexOf('.');
  if (dot === -1) return 'other';
  const ext = clean.slice(dot + 1).trim().toLowerCase();
  if (!/^[a-z0-9]+$/.test(ext)) return 'other';
  return EXT_TYPES[ext] ?? 'other';
}

/* ----------------------------------------------------------------------------
 * Aides à la création d'un compte
 * ------------------------------------------------------------------------- */
