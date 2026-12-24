/**
 * Contrat du lecteur Telegram.
 *
 * Le service ne connaît que cette interface : le client GramJS réel et le
 * faux client des tests l'implètent à l'identique. Pas de `trash` ici —
 * Telegram n'a pas de corbeille, toute suppression y serait définitive.
 */

import type { SourceOctets } from '../passerelle.ts';

/** Canal privé de stockage (créé à la connexion, chiffré dans le coffre). */
export interface TelegramStorage {
  channelId: string;
  accessHash: string;
  title: string;
}

export interface TelegramIdentity {
  userId: string;
  name: string;
  phone: string;
  username?: string;
}

/** Un fichier du compte : le message document, normalisé. */
/** Corps lisible d'un morceau de fichier volumineux (> 2 Go, TDrive). */
export interface TelegramPart {
  messageId: number;
  docId: string;
  docAccessHash: string;
  fileReference: Buffer;
  dcId: number;
  size: number;
}

export interface TelegramEntry {
  /** Id du message — sert d'identifiant fichier pour l'interface. */
  messageId: number;
  /** Id / accessHash / fileReference du document (localisation d'origine). */
  docId: string;
  docAccessHash: string;
  fileReference: Buffer;
  dcId: number;
  /** Nom de fichier (attribut du document, jamais le caption). */
  name: string;
  /** Dossier parent = caption du message, normalisé ('' = racine). */
  dir: string;
  size: number;
  mimeType: string;
  /** Date d'envoi (millisecondes epoch). */
  date: number;
  /**
   * Fichier volumineux TDrive (plusieurs messages) : morceaux à lire à
   * la suite pour reconstituer le contenu.Absent = fichier en un seul message.
   */
  morceaux?: TelegramPart[];
}

/** Canal Telegram proposé lors du choix du canal de stockage. */
export interface TelegramChannelChoice {
  /** Identifiant du canal (chiffres, sans préfixe). */
  id: string;
  /** Hash d'accès — indispensable pour lire les messages du canal. */
  accessHash: string;
  /** Titre affiché du canal. */
  title: string;
  /** Dernière activité (date Telegram, secondes) — sert au tri. */
  date: number;
}

export interface TelegramSession {
  /** Ouvre la connexion MTProto ; vérifie l'autorisation si une session est chargée. */
  open(): Promise<void>;
  whoAmI(): Promise<TelegramIdentity>;
  /** Envoie le code de connexion au numéro ; mémorise l'état intermédiaire. */
  sendCode(phone: string): Promise<void>;
  /** Valide le code reçu ; `'password'` si le compte exige un mot de passe 2FA. */
  submitCode(code: string): Promise<'ok' | 'password'>;
  /** Valide le mot de passe à deux facteurs. */
  checkPassword(password: string): Promise<'ok'>;
  /** Identité finale + session serialisée (après code ou mot de passe). */
  finalize(): Promise<{ identity: TelegramIdentity; session: string }>;
  /** Trouve le canal de stockage par son titre (ou valide `existing`), ou le crée. */
  ensureStorage(title: string, existing?: TelegramStorage): Promise<TelegramStorage>;
  /** Liste les canaux du compte — proposés à l'utilisateur pour le choix du canal. */
  listChannels(): Promise<TelegramChannelChoice[]>;
  /** Liste complète des messages documents, paginée, bornée à `limit`. */
  history(
    storage: TelegramStorage,
    limit: number,
  ): Promise<{
    entries: TelegramEntry[];
    truncated: boolean;
    /** Dossiers vivants du journal TDrive (id `d:…` + chemin), vides hors TDrive. */
    dossiers: { id: string; chemin: string }[];
    /** true si le canal suit le protocole TDrive (en-têtes TDX1 détectés). */
    tdrive: boolean;
  }>;
  /** Relit un message précis (hors cache). */
  getMessage(storage: TelegramStorage, messageId: number): Promise<TelegramEntry | null>;
  /** Téléverse un fichier dans `dir` et renvoie l'entrée publiée. */
  sendFile(
    storage: TelegramStorage,
    dir: string,
    name: string,
    localPath: string,
    size: number,
    onProgress: (received: number) => void,
    /** Légende alternative (en-tête TDrive) — défaut : `dir`. */
    legende?: string,
  ): Promise<TelegramEntry>;
  /**
   * Téléverse un fichier lu à la volée : les morceaux viennent de `source`
   * (aucun disque local), dans l'ordre, puis le message est publié.
   */
  sendFileFromSource(
    storage: TelegramStorage,
    dir: string,
    name: string,
    size: number,
    source: SourceOctets,
    onProgress: (sent: number) => void,
    /** Légende alternative (en-tête TDrive) — défaut : `dir`. */
    legende?: string,
  ): Promise<TelegramEntry>;
  /** Publie une opération `mkdir` du journal TDrive, renvoie l'id `d:…` créée. */
  sendMkdir(storage: TelegramStorage, parent: string, nom: string): Promise<string>;
  /**
   * Flux de lecture par morceaux à partir de l'octet `from` : la reprise
   * après pause repart exactement là où le fichier s'était arrêté.
   */
  openStream(
    entry: TelegramEntry,
    from: number,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;
  close(): Promise<void>;
}

/** Fabrique de sessions : le service l'injecte (GramJS en production, faux en tests). */
export type TelegramSessionFactory = (
  apiId: number,
  apiHash: string,
  session: string,
) => TelegramSession;
