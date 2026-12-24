/**
 * Projection TDrive : reconstruction de l'arborescence d'un canal géré
 * par TDrive (github.com/jeetrex17/TDrive).
 *
 * TDrive range les fichiers d'un canal Telegram en rejouant un journal
 * d'opérations écrit dans les légendes : un en-tête `TDX1|t=…|…` sur la
 * première ligne (format de `backend/projection/wire.go` + `types.go`,
 * 17 types d'opérations, journal ordonné par id de message). Le message
 * document porte le fichier (`t=f`) ou ses morceaux (`t=part`) ; les
 * messages texte portent mkdir, rename, move, trash, manifest, etc.
 *
 * Module pur : aucune dépendance réseau ni GramJS — les lignes du canal
 * lui sont fournies déjà extraites, il rend des entrées d'explorateur.
 */
import { randomUUID } from 'node:crypto';
import type { TelegramEntry, TelegramPart } from './reader.ts';
import { extFromMime, nomFichier } from './paths.ts';

/** En-tête TDX1 décodé : type d'opération + champs bruts. */
export interface EnTeteTDrive {
  type: string;
  kv: Record<string, string>;
}

/** Corps document d'un message (extrait du média, hors légende). */
export interface CorpsDocument {
  docId: string;
  accessHash: string;
  fileReference: Buffer;
  dcId: number;
  size: number;
  mimeType: string;
  nomAttribut: string;
}

/** Une ligne du canal, déjà extraite, dans l'ordre chronologique. */
export interface LigneCanal {
  msgId: number;
  /** Date du message (millisecondes epoch). */
  date: number;
  /** Légende complète (première ligne = en-tête éventuel). */
  texte: string;
  doc: CorpsDocument | null;
  /** En-tête TDrive pré-décodé (`lireEnTeteTDrive(texte)`). */
  enTete: EnTeteTDrive | null;
}

/**
 * Lit l'en-tête TDX1 d'une légende (première ligne seulement), ou null.
 *
 * Tolérance au pipe manquant juste après `TDX1` (certains rendus de
 * capture l'avalent) : l'essentiel reste `t=…` lisible.
 */
export function lireEnTeteTDrive(caption: unknown): EnTeteTDrive | null {
  const texte = typeof caption === 'string' ? caption : '';
  const ligne = (texte.split('\n')[0] ?? '').trim();
  if (!ligne.startsWith('TDX1')) return null;
  const entete = ligne.startsWith('TDX1|') ? ligne : `TDX1|${ligne.slice(4)}`;
  const segments = entete.split('|');
  if (segments[0] !== 'TDX1') return null;
  const kv: Record<string, string> = {};
  for (const segment of segments.slice(1)) {
    const eq = segment.indexOf('=');
    // En-tête illisible : on ignore la ligne (retombe sur la légende brute).
    if (eq <= 0) return null;
    kv[segment.slice(0, eq)] = segment.slice(eq + 1);
  }
  if (!kv.t) return null;
  return { type: kv.t, kv };
}

/** `n=…` est encodé avec l'équivalent de `url.QueryEscape` de Go. */
function decoderNom(raw: string | undefined): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

function nombre(kv: Record<string, string>, cle: string): number {
  const valeur = Number(kv[cle]);
  return Number.isFinite(valeur) && valeur >= 0 ? valeur : 0;
}

interface EtatDossier {
  parent: string;
  nom: string;
  mort: boolean;
}

interface EtatFichier {
  /** Identité logique : id du message t=f / manifest / fcommit. */
  msgId: number;
  parent: string;
  nom: string;
  taille: number;
  /** Secondes (champ `ts` du wire). */
  ts: number;
  /** Date du message porteur (ms) — repli quand `ts` est absent. */
  dateMs: number;
  mort: boolean;
  /** Message document du corps (champ `cmid`), si distinct. */
  corpsMsgId: number;
  corps: CorpsDocument | null;
  /** Groupe de morceaux (`u=`) pour les fichiers > 2 Go. */
  uuid: string;
  pc: number;
  /** Morceaux résolus (ordonnés) quand le fichier est multi-messages. */
  morceaux?: MorceauClasse[];
}

interface MorceauClasse extends TelegramPart {
  pix: number;
}

/**
 * Rejoue le journal TDrive des lignes fournies (ordre chronologique
 * ascendant attendu) et rend les entrées d'explorateur des fichiers
 * vivants, plus l'ensemble des ids de message réclamés par la
 * projection (pour ne pas les compter deux fois en lecture libre).
 */
export function projeterTDrive(lignes: LigneCanal[]): {
  entrees: TelegramEntry[];
  reclames: Set<number>;
  /** Dossiers vivants du journal : identifiant `d:…` + chemin (« » = racine). */
  dossiers: { id: string; chemin: string }[];
} {
  const ordre = [...lignes].sort((a, b) => a.msgId - b.msgId);
  const dossiers = new Map<string, EtatDossier>();
  const fichiers = new Map<string, EtatFichier>();
  const morceauxParUuid = new Map<string, MorceauClasse[]>();
  const docsParMsg = new Map<number, CorpsDocument>();
  for (const ligne of ordre) {
    if (ligne.doc) docsParMsg.set(ligne.msgId, ligne.doc);
  }

  const etatFichier = (cle: string, msgId: number, dateMs: number): EtatFichier => {
    const existant = fichiers.get(cle);
    if (existant) return existant;
    const neuf: EtatFichier = {
      msgId,
      parent: '',
      nom: '',
      taille: 0,
      ts: 0,
      dateMs,
      mort: false,
      corpsMsgId: 0,
      corps: null,
      uuid: '',
      pc: 0,
    };
    fichiers.set(cle, neuf);
    return neuf;
  };

  for (const ligne of ordre) {
    const enTete = ligne.enTete ?? lireEnTeteTDrive(ligne.texte);
    if (!enTete) continue;
    const { type, kv } = enTete;
    // Racine = parent vide (RootParent du wire Go).
    const parent = kv.p ?? '';
    const nom = decoderNom(kv.n);
    const cible = kv.obj ?? '';
    switch (type) {
      case 'f': {
        // Le message document EST le fichier : son id devient la clé.
        const f = etatFichier(`f:${ligne.msgId}`, ligne.msgId, ligne.date);
        f.parent = parent;
        f.nom = nom || ligne.doc?.nomAttribut || '';
        f.taille = nombre(kv, 'sz') || ligne.doc?.size || 0;
        f.ts = nombre(kv, 'ts');
        f.corps = ligne.doc;
        break;
      }
      case 'mkdir':
      case 'dcommit': {
        if (cible.startsWith('d:')) {
          dossiers.set(cible, { parent, nom, mort: false });
        }
        break;
      }
      case 'rename': {
        const dossier = dossiers.get(cible);
        if (dossier) {
          if (nom) dossier.nom = nom;
          break;
        }
        const fichier = fichiers.get(cible);
        if (fichier && nom) fichier.nom = nom;
        break;
      }
      case 'move': {
        const dossier = dossiers.get(cible);
        if (dossier) {
          dossier.parent = parent;
          break;
        }
        const fichier = fichiers.get(cible);
        if (fichier) fichier.parent = parent;
        break;
      }
      case 'rmdir':
      case 'tomb':
      case 'trash': {
        const dossier = cible.startsWith('d:') ? dossiers.get(cible) : undefined;
        if (dossier) {
          dossier.mort = true;
          break;
        }
        const fichier = fichiers.get(cible);
        if (fichier) fichier.mort = true;
        break;
      }
      case 'untrash': {
        const dossier = cible.startsWith('d:') ? dossiers.get(cible) : undefined;
        if (dossier) {
          dossier.mort = false;
          dossier.parent = parent;
          if (nom) dossier.nom = nom;
          break;
        }
        const fichier = fichiers.get(cible);
        if (fichier) {
          fichier.mort = false;
          fichier.parent = parent;
          if (nom) fichier.nom = nom;
        }
        break;
      }
      case 'harddel': {
        fichiers.delete(cible);
        dossiers.delete(cible);
        break;
      }
      case 'meta': {
        if (!cible.startsWith('f:')) break;
        const f = etatFichier(cible, Number(cible.slice(2)) || 0, ligne.date);
        if (parent) f.parent = parent;
        if (nom) f.nom = nom;
        if (nombre(kv, 'sz')) f.taille = nombre(kv, 'sz');
        if (nombre(kv, 'ts')) f.ts = nombre(kv, 'ts');
        break;
      }
      case 'part': {
        const u = kv.u;
        // Un morceau sans corps document ne peut être lu : hors journal.
        if (!u || !ligne.doc) break;
        const liste = morceauxParUuid.get(u) ?? [];
        liste.push({
          messageId: ligne.msgId,
          docId: ligne.doc.docId,
          docAccessHash: ligne.doc.accessHash,
          fileReference: ligne.doc.fileReference,
          dcId: ligne.doc.dcId,
          size: nombre(kv, 'sz') || ligne.doc.size,
          pix: nombre(kv, 'pix'),
        });
        morceauxParUuid.set(u, liste);
        break;
      }
      case 'manifest': {
        const f = etatFichier(`f:${ligne.msgId}`, ligne.msgId, ligne.date);
        if (parent) f.parent = parent;
        if (nom) f.nom = nom;
        f.taille = nombre(kv, 'sz');
        f.ts = nombre(kv, 'ts') || f.ts;
        f.uuid = kv.u ?? '';
        f.pc = nombre(kv, 'pc');
        break;
      }
      case 'fcommit': {
        const f = etatFichier(`f:${ligne.msgId}`, ligne.msgId, ligne.date);
        f.parent = parent;
        if (nom) f.nom = nom;
        f.taille = nombre(kv, 'sz') || f.taille;
        f.ts = nombre(kv, 'ts') || f.ts;
        if (kv.cmid) {
          f.corpsMsgId = nombre(kv, 'cmid');
        } else {
          f.uuid = kv.u ?? '';
          f.pc = nombre(kv, 'pc');
        }
        break;
      }
      case 'freplace': {
        if (!cible.startsWith('f:')) break;
        const f = etatFichier(cible, Number(cible.slice(2)) || 0, ligne.date);
        if (nombre(kv, 'sz')) f.taille = nombre(kv, 'sz');
        if (kv.cmid) {
          f.corpsMsgId = nombre(kv, 'cmid');
          f.uuid = '';
          f.pc = 0;
          f.corps = null;
        } else if (kv.u) {
          f.uuid = kv.u;
          f.pc = nombre(kv, 'pc');
          f.corpsMsgId = 0;
          f.corps = null;
        }
        break;
      }
      case 'relocate': {
        const dossier = cible.startsWith('d:') ? dossiers.get(cible) : undefined;
        if (dossier) {
          dossier.parent = parent;
          if (nom) dossier.nom = nom;
          if (nombre(kv, 'del')) dossier.mort = true;
          break;
        }
        const fichier = fichiers.get(cible);
        if (fichier) {
          fichier.parent = parent;
          if (nom) fichier.nom = nom;
          if (nombre(kv, 'del')) fichier.mort = true;
        }
        break;
      }
      case 'encfg':
      default:
        // Chiffrement du lecteur / opération inconnue : sans effet sur
        // l'arborescence affichée.
        break;
    }
  }

  // Résolutions post-journal : corps par `cmid`, morceaux par `u`.
  const reclames = new Set<number>();
  for (const f of fichiers.values()) {
    if (f.msgId) reclames.add(f.msgId);
    if (f.corpsMsgId) {
      reclames.add(f.corpsMsgId);
      if (!f.corps) f.corps = docsParMsg.get(f.corpsMsgId) ?? null;
    }
    if (f.uuid) {
      const morceaux = (morceauxParUuid.get(f.uuid) ?? []).sort((a, b) => a.pix - b.pix);
      if (morceaux.length) {
        f.morceaux = morceaux;
        if (!f.corps) f.corps = docsParMsg.get(morceaux[0].messageId) ?? null;
        if (!f.taille) f.taille = morceaux.reduce((somme, m) => somme + m.size, 0);
        for (const m of morceaux) reclames.add(m.messageId);
      }
    }
  }

  // Chemins : montée récursive jusqu'à la racine, avec garde anti-cycles.
  const cacheChemin = new Map<string, string | null>();
  const enCours = new Set<string>();
  const cheminVers = (parent: string): string | null => {
    if (parent === '') return '';
    const memo = cacheChemin.get(parent);
    if (memo !== undefined) return memo;
    if (enCours.has(parent)) {
      cacheChemin.set(parent, null);
      return null;
    }
    const dossier = dossiers.get(parent);
    // Dossier absent (historique tronqué) ou supprimé : le fichier vit
    // hors de l'arborescence visible, comme dans TDrive.
    if (!dossier || dossier.mort) {
      cacheChemin.set(parent, null);
      return null;
    }
    enCours.add(parent);
    const reste = cheminVers(dossier.parent);
    enCours.delete(parent);
    const resultat =
      reste === null ? null : reste ? `${reste}/${dossier.nom}` : dossier.nom;
    cacheChemin.set(parent, resultat);
    return resultat;
  };

  const entrees: TelegramEntry[] = [];
  for (const f of fichiers.values()) {
    if (f.mort) continue;
    const dir = cheminVers(f.parent);
    if (dir === null) continue;
    const morceaux = f.morceaux;
    const premier = morceaux?.[0] ?? null;
    const corps = f.corps;
    const docId = corps?.docId ?? premier?.docId ?? '';
    const accessHash = corps?.accessHash ?? premier?.docAccessHash ?? '';
    const fileReference = corps?.fileReference ?? premier?.fileReference ?? Buffer.alloc(0);
    const dcId = corps?.dcId ?? premier?.dcId ?? 2;
    const mimeType = corps?.mimeType ?? 'application/octet-stream';
    const fallback = `fichier-${f.msgId}${extFromMime(mimeType)}`;
    entrees.push({
      messageId: f.msgId,
      docId,
      docAccessHash: accessHash,
      fileReference,
      dcId,
      name: nomFichier(f.nom, fallback),
      dir,
      size: f.taille || corps?.size || premier?.size || 0,
      mimeType,
      date: f.ts ? f.ts * 1000 : f.dateMs,
      ...(morceaux?.length ? { morceaux } : {}),
    });
  }
  // Dossiers encore vivants, chemin résolu : c'est la table de résolution
  // que l'envoi utilise pour placer un fichier sous le bon parent `d:…`.
  const dossiersVivants: { id: string; chemin: string }[] = [];
  for (const [id, dossier] of dossiers) {
    if (dossier.mort) continue;
    const chemin = cheminVers(id);
    if (chemin === null) continue;
    dossiersVivants.push({ id, chemin });
  }
  return { entrees, reclames, dossiers: dossiersVivants };
}

/**
 * Lecture libre d'une ligne : vrai pour un document du canal qui n'appartient
 * pas au journal TDrive (envoi depuis notre application, légende-chemin).
 * Les en-têtes TDX1 et les ids réclamés par la projection sont exclus.
 */
export function estLectureLibre(ligne: LigneCanal, reclames: Set<number>): boolean {
  return Boolean(ligne.doc) && !ligne.enTete && !reclames.has(ligne.msgId);
}

/* -------------------------------------------------------------------------- */
/* Écriture : notre application rejoint le protocole TDrive.                  */
/* -------------------------------------------------------------------------- */

/**
 * Échappe un nom comme `url.QueryEscape` de Go — la contrepartie exacte de
 * `decoderNom` : `+` pour l'espace, `%XX` pour tout le reste, y compris
 * `!'()*` que `encodeURIComponent` laisse passer.
 */
export function echapperNom(nom: string): string {
  return encodeURIComponent(nom)
    .replace(/[!'()*]/g, (car) => `%${car.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+');
}

/** Identifiant de dossier à la manière de TDrive : `d:` + uuid v4. */
export function nouveauIdDossier(): string {
  return `d:${randomUUID()}`;
}

/** Opération `mkdir` formatée : le message texte qui fonde un dossier. */
export function formatMkdir(obj: string, parent: string, nom: string): string {
  return `TDX1|t=mkdir|obj=${obj}|p=${parent}|n=${echapperNom(nom)}`;
}

/**
 * Légende du message document `t=f` : en-tête du journal (première ligne,
 * seule ligne que la projection lit), puis la ligne lisible de TDrive
 * (`TDrive: <nom>`) — fidèle au wire Go (`backend/services/file/upload.go`).
 * `sz` et `ts` ne sont écrits que s'ils sont positifs, comme `appendFileAttrs`.
 */
export function formatFichier(
  parent: string,
  nom: string,
  taille: number,
  ts: number,
): string {
  let enTete = `TDX1|t=f|p=${parent}|n=${echapperNom(nom)}`;
  if (taille > 0) enTete += `|sz=${Math.floor(taille)}`;
  if (ts > 0) enTete += `|ts=${Math.floor(ts)}`;
  return `${enTete}\nTDrive: ${nom}`;
}
