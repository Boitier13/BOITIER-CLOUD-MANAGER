/**
 * Pont vers le processus principal d'Electron.
 *
 * L'application reste consultable dans un navigateur : `window.boitier` est alors
 * absent, et l'interface affiche un état vide plutôt que des données inventées.
 * Aucun jeton ne transite par ce pont : il ne transporte que des métadonnées.
 */

/**
 * État du coffre chiffré des autorisations Google.
 *
 * Sert à répondre à une question qu'aucune capture d'écran ne peut trancher :
 * les comptes sont-ils réellement absents du disque, ou seulement de
 * l'affichage ? Aucun jeton n'y figure.
 */
export type GoogleVaultReport = {
  file: string;
  existe: boolean;
  octets: number;
  modifie: string | null;
  illisible: boolean;
  voisins: { nom: string; octets: number; modifie: string | null }[];
  comptes: {
    email: string;
    statut: string;
    expireLe: string | null;
    rafraichissement: boolean;
    autoriseLe: string | null;
  }[];
};

export type GoogleAccountInfo = {
  accountId: string;
  name: string;
  email: string;
  picture?: string;
  usedBytes: number;
  quotaBytes: number;
  status: 'connected' | 'expired';
  /** Date du dernier consentement Google (absente = autorisation antérieure). */
  authorizedAt?: string;
  /** Le compte était déjà connecté : la connexion l'a mis à jour. */
  alreadyConnected?: boolean;
};

export type GoogleFile = {
  id: string;
  name: string;
  kind: 'folder' | 'file';
  /** Type natif Drive (distingue les documents Google des fichiers binaires). */
  mimeType: string;
  size: number;
  modified: string;
  parentId?: string;
  /** Catégorie fournisseur quand elle existe (TeraBox : 1 vidéo, 2 audio…). */
  category?: number;
};

/** Compte MEGA tel que le processus principal le décrit. */
export type MegaAccountInfo = {
  accountId: string;
  name: string;
  email: string;
  usedBytes: number;
  quotaBytes: number;
  status: 'connected' | 'expired';
};

export type TeraBoxAccountInfo = {
  accountId: string; name: string; usedBytes: number; quotaBytes: number;
  status: 'connected' | 'expired';
};

export type ShadowAccountInfo = {
  accountId: string;
  name: string;
  username: string;
  url: string;
  usedBytes: number;
  quotaBytes: number;
  status: 'connected' | 'expired';
};

/** Progression d'un téléversement MEGA. */
export type MegaUploadEvent = {
  id: string;
  accountId: string;
  name: string;
  status: 'running' | 'paused' | 'done' | 'error' | 'queued';
  received: number;
  size: number;
  message?: string;
};

/** Compte Telegram tel que le processus principal le décrit (jamais la session). */
export type TelegramAccountInfo = {
  accountId: string;
  name: string;
  phone: string;
  username?: string;
  /** Titre du canal lu par l'explorateur (le compte en possède un). */
  channelTitle?: string;
  usedBytes: number;
  quotaBytes: number;
  status: 'connected' | 'expired';
};

/** Canal Telegram proposé lors du choix du canal de stockage. */
export type TelegramChannelChoice = {
  id: string;
  accessHash: string;
  title: string;
  date: number;
};

/** Étape rendue par la connexion Telegram (code, puis mot de passe 2FA si besoin). */
export type TelegramLoginStep =
  | { step: 'code' }
  | { step: 'password'; hint?: string }
  | { step: 'ok'; account: TelegramAccountInfo };

/** Progression d'un téléversement Telegram (même forme que MEGA). */
export type TelegramUploadEvent = {
  id: string;
  accountId: string;
  name: string;
  status: 'running' | 'done' | 'error';
  received: number;
  size: number;
  message?: string;
};

/** Bilan d'un envoi de fichiers ou d'un dossier vers Telegram. */
export type TelegramUploadResult = {
  sent: number;
  failed: number;
  skipped: number;
  totalBytes: number;
};

/** Plan de téléchargement d'un dossier entier (métadonnées seules). */
export type GoogleFolderPlan = {
  files: { fileId: string; path: string; size: number; mimeType: string }[];
  folders: string[];
  /** Documents Google natifs dont le format d’export n’est pas pris en charge. */
  skipped: string[];
  /** La limite de sécurité a été atteinte : le lot est incomplet. */
  truncated: boolean;
  totalBytes: number;
};

/** Répartition du stockage d'un compte Google. */
export type GoogleStorageCategory = {
  id: 'document' | 'image' | 'video' | 'audio' | 'archive' | 'other';
  bytes: number;
  count: number;
  /** Somme incomplète : le plafond de pages a été atteint. */
  partial: boolean;
};

export type GoogleStorageUsage = {
  usedBytes: number;
  quotaBytes: number;
  /** Drive + Gmail + Photos moins Drive ; `null` si Google ne distingue pas. */
  emailBytes: number | null;
  categories: GoogleStorageCategory[];
  partial: boolean;
};

export type GoogleDownloadRequest = {
  id: string;
  accountId: string;
  fileId: string;
  name: string;
  size: number;
  dir?: string;
  /** Sous-dossier de `dir`, pour un téléchargement de dossier entier. */
  subPath?: string;
};

/** Ce que l'inventaire a vu d'un fichier : la suppression doit retrouver ceci, à l'octet près. */
export type RemoteFileExpectation = {
  name: string;
  size: number;
  /** Date ISO vue pendant l'inventaire ; vide si le fournisseur ne la donne pas. */
  modified?: string;
};

/** Demande de mise à la corbeille d'un seul fichier, revérifiée côté processus principal. */
export type RemoteFileTrashRequest = {
  accountId: string;
  fileId: string;
  expected: RemoteFileExpectation;
};

export type RemoteFileTrashResult = {
  /** Le fichier a quitté son emplacement d'origine pour la corbeille du service. */
  trashed: true;
  name: string;
};

export type GoogleDownloadEvent = {
  id: string;
  status: 'running' | 'paused' | 'done' | 'error';
  received: number;
  size: number;
  speed: number;
  /** Emplacement réel du fichier une fois terminé. */
  path?: string;
  message?: string;
};

/* ----------------------------------------------------------------------------
 * Mises à jour
 * ------------------------------------------------------------------------- */

export type UpdateStatus =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  version?: string;
  percent?: number;
  message?: string;
  checkedAt?: string;
}

export type GoogleClientStatus = {
  configured: boolean;
  source: 'env' | 'store' | 'none';
  clientId?: string;
};

export interface BoitierBridge {
  platform: string;
  /**
   * Signale à la fenêtre que l'interface est interactive. Absent dans un
   * navigateur : le pont entier l'est aussi.
   */
  ready?: () => Promise<unknown>;
  /** Applique le facteur de zoom de la fenêtre (taille du texte). */
  setZoom?: (factor: number) => Promise<unknown>;
  /**
   * Signale un figement de l'interface (millisecondes perdues). Écrit une
   * ligne dans le journal de démarrage : c'est le seul moyen de savoir *quand*
   * l'application s'est bloquée, et pendant combien de temps.
   */
  reportFreeze?: (retard: number, contexte?: string) => void;
  /** Repère de temps du démarrage (libellé libre), écrit dans le journal. */
  reportTiming?: (libelle: string) => void;
  /** Aller-retour minimal vers le processus principal (mesure de réactivité). */
  ping?: () => Promise<boolean>;
  /** Écrit une ligne de diagnostic dans le journal de démarrage (borné). */
  note?: (message: string) => void;
  /** Ouvre le journal de démarrage ; renvoie son chemin, ou `null`. */
  openLog?: () => Promise<string | null>;
  /**
   * Lecture locale : adresse de base du serveur de flux (127.0.0.1, jeton
   * de lancement inclus). `null` quand le serveur est absent — le lecteur
   * l'annonce alors au lieu d'échouer sur une adresse invalide.
   */
  stream?: { base(): Promise<string | null> };
  /**
   * Ouvre l'adresse de lecture dans VLC, sans téléchargement. Renvoie
   * `{ trouve: false }` quand VLC est absent ou l'adresse refusée —
   * l'interface le dit alors au lieu de faire croire à une lecture.
   */
  vlc?: { ouvrir(url: string): Promise<{ trouve: boolean }> };
  /**
   * Enregistre un inventaire (CSV ou HTML) via la boîte de dialogue du
   * système. Renvoie le chemin choisi, ou `null` si l'utilisateur a annulé.
   * Absent dans un navigateur : l'écran retombe sur un téléchargement Blob.
   */
  saveInventoryFile?: (suggestedName: string, content: string) => Promise<string | null>;
  /** Mises à jour automatiques (absent dans un navigateur). */
  updater?: {
    state(): Promise<UpdateState>;
    check(): Promise<UpdateState>;
    /** Télécharge la version trouvée (jamais automatiquement). */
    download(): Promise<UpdateState>;
    /** `true` si l'installation a été lancée, `false` si aucune version n'est prête. */
    install(): Promise<boolean>;
    /** Abonnement aux changements d'état ; renvoie la fonction de désabonnement. */
    onChange(listener: (state: UpdateState) => void): () => void;
  };
  google: {
    status(): Promise<GoogleClientStatus>;
    setClient(clientId: string, clientSecret: string): Promise<GoogleClientStatus>;
    accounts(): Promise<GoogleAccountInfo[]>;
    /** État du coffre chiffré : comptes réellement enregistrés (sans jetons). */
    report(): Promise<GoogleVaultReport>;
    /** `email` (optionnel) : compte présélectionné (login_hint de la fiche). */
    connect(email?: string): Promise<GoogleAccountInfo>;
    disconnect(accountId: string): Promise<void>;
    list(accountId: string, folderId: string): Promise<GoogleFile[]>;
    search(accountId: string, term: string): Promise<GoogleFile[]>;
    /** Fichiers partagés avec ce compte, hors de ses propres dossiers. */
    shared(accountId: string): Promise<GoogleFile[]>;
    /** Parcourt un dossier et renvoie le plan de téléchargement, sans rien écrire. */
    plan(accountId: string, folderId: string): Promise<GoogleFolderPlan>;
    /** Quota exact + répartition mesurée par catégorie (bornée, parfois partielle). */
    storage(accountId: string): Promise<GoogleStorageUsage>;
    /**
     * Derniers fichiers **modifiés** (Google ne transmet pas les dates
     * d'ouverture). `days` borne la fenêtre, `limit` le volume.
     */
    recent(
      accountId: string,
      options?: { days?: number; limit?: number },
    ): Promise<GoogleFile[]>;
    download(request: GoogleDownloadRequest): Promise<void>;
    pause(id: string): Promise<void>;
    resume(id: string, accountId: string): Promise<boolean>;
    cancel(id: string): Promise<void>;
    refresh(accountId: string): Promise<GoogleAccountInfo | null>;
    /** Dossier du système utilisé par défaut (peut manquer côté aperçu). */
    folder?(): Promise<string>;
    /** Chemin d'un élément, de la racine du compte à son dossier parent. */
    locate?(accountId: string, fileId: string): Promise<{ id: string; name: string }[]>;
    /** Relit un fichier précis avant un nettoyage de doublons. */
    inspect?(accountId: string, fileId: string): Promise<GoogleFile>;
    /** Met un fichier précis à la corbeille Drive (jamais de suppression définitive). */
    trash?(request: RemoteFileTrashRequest): Promise<RemoteFileTrashResult>;
    /** Boîte de dialogue du système : dossier de destination choisi. */
    chooseFolder?(): Promise<string | null>;
    onDownload(listener: (event: GoogleDownloadEvent) => void): () => void;
    /** Révèle un fichier dans l'explorateur Windows. */
    openFolder?(path: string): Promise<void>;
    openExternal?(url: string): Promise<boolean>;
    /** Ouvre un dossier dans l'explorateur de fichiers. */
    openDirectory?(path: string): Promise<boolean>;
  };
  terabox?: {
    accounts(): Promise<TeraBoxAccountInfo[]>;
    connect(name: string, expectedId?: string): Promise<TeraBoxAccountInfo>;
    disconnect(accountId: string): Promise<void>;
    list(accountId: string, folderId: string): Promise<GoogleFile[]>;
    locate(accountId: string, fileId: string): Promise<{ id: string; name: string }[]>;
    search(accountId: string, term: string): Promise<GoogleFile[]>;
    recent(accountId: string, limit?: number): Promise<GoogleFile[]>;
    usage(accountId: string): Promise<{ usedBytes: number; quotaBytes: number }>;
    plan(accountId: string, folderId: string): Promise<GoogleFolderPlan>;
    prepareFolders(base: string, paths: string[]): Promise<void>;
    download(request: GoogleDownloadRequest): Promise<void>;
    pause(id: string): Promise<void>;
    resume(id: string): Promise<boolean>;
    cancel(id: string): Promise<void>;
    inspect?(accountId: string, fileId: string): Promise<GoogleFile>;
    trash?(request: RemoteFileTrashRequest): Promise<RemoteFileTrashResult>;
    /**
     * Passerelle TeraBox → Telegram : les octets partent de TeraBox vers
     * Telegram sans jamais transiter par le disque local. Chaque `item.id`
     * devient l'identifiant de sa ligne dans la file de transferts.
     */
    sendToTelegram(request: {
      telegramId: string;
      /**
       * Dossier Telegram de destination choisi dans l'arborescence avant
       * l'envoi : « root » ou identifiant tg_…. Chaque item garde son chemin
       * relatif TeraBox ; le processus principal compose le chemin final.
       */
      destinationFolderId: string;
      items: {
        id: string;
        accountId: string;
        fileId: string;
        name: string;
        size: number;
        /** Chemin relatif TeraBox (dossier sélectionné + sous-dossiers). */
        dir: string;
      }[];
    }): Promise<TelegramUploadResult>;
  };
  shadow?: {
    accounts(): Promise<ShadowAccountInfo[]>;
    connect(username: string, token: string, url: string, expectedId?: string): Promise<ShadowAccountInfo>;
    locate(accountId: string, fileId: string): Promise<{ id: string; name: string }[]>;
    prepareFolders(base: string, paths: string[]): Promise<void>;
    disconnect(accountId: string): Promise<void>;
    list(accountId: string, folderId: string): Promise<GoogleFile[]>;
    search(accountId: string, term: string): Promise<GoogleFile[]>;
    recent(accountId: string, limit?: number): Promise<GoogleFile[]>;
    usage(accountId: string): Promise<{ usedBytes: number; quotaBytes: number }>;
    plan(accountId: string, folderId: string): Promise<GoogleFolderPlan>;
    download(request: GoogleDownloadRequest): Promise<void>;
    pause(id: string): Promise<void>;
    resume(id: string): Promise<boolean>;
    cancel(id: string): Promise<void>;
    inspect?(accountId: string, fileId: string): Promise<GoogleFile>;
    trash?(request: RemoteFileTrashRequest): Promise<RemoteFileTrashResult>;
  };
  /**
   * MEGA : même forme de données que Google, session distincte.
   * Le mot de passe sert à ouvrir la session et n'est jamais conservé.
   */
  mega?: {
    accounts(): Promise<MegaAccountInfo[]>;
    connect(
      email: string,
      password: string,
      secondFactor?: string,
    ): Promise<MegaAccountInfo>;
    disconnect(accountId: string): Promise<void>;
    list(accountId: string, folderId: string): Promise<GoogleFile[]>;
    search(accountId: string, term: string): Promise<GoogleFile[]>;
    recent(accountId: string, limit?: number): Promise<GoogleFile[]>;
    usage(accountId: string): Promise<{ usedBytes: number; quotaBytes: number }>;
    /** Parcours d'un dossier : plan de téléchargement, sans rien écrire. */
    plan(accountId: string, folderId: string): Promise<GoogleFolderPlan>;
    download(request: GoogleDownloadRequest): Promise<void>;
    pause(id: string): Promise<void>;
    resume(id: string): Promise<boolean>;
    cancel(id: string): Promise<void>;
    upload(accountId: string, folderId: string): Promise<{ sent: number }>;
    inspect?(accountId: string, fileId: string): Promise<GoogleFile>;
    trash?(request: RemoteFileTrashRequest): Promise<RemoteFileTrashResult>;
    onUpload(listener: (event: MegaUploadEvent) => void): () => void;
  };
  /**
   * Telegram (compte personnel, MTProto) : lecture, envoi et téléchargement.
   *
   * Pas de `trash` : Telegram n'a pas de corbeille, toute suppression y serait
   * définitive — l'application ne propose donc aucune suppression côté Telegram.
   */
  telegram?: {
    accounts(): Promise<TelegramAccountInfo[]>;
    /** Vrai si l'environnement fournit déjà l'API ID / Hash (champs masqués). */
    apiEnv?(): Promise<boolean>;
    beginLogin(
      apiId?: string,
      apiHash?: string,
      phone?: string,
      expectedId?: string,
    ): Promise<TelegramLoginStep>;
    submitCode(code: string): Promise<TelegramLoginStep>;
    submitPassword(password: string): Promise<TelegramLoginStep>;
    cancelLogin(): Promise<void>;
    disconnect(accountId: string): Promise<void>;
    list(accountId: string, folderId: string): Promise<GoogleFile[]>;
    locate(accountId: string, fileId: string): Promise<{ id: string; name: string }[]>;
    search(accountId: string, term: string): Promise<GoogleFile[]>;
    recent(accountId: string, limit?: number): Promise<GoogleFile[]>;
    usage(accountId: string): Promise<{ usedBytes: number; quotaBytes: number }>;
    plan(accountId: string, folderId: string): Promise<GoogleFolderPlan>;
    prepareFolders(base: string, paths: string[]): Promise<void>;
    download(request: GoogleDownloadRequest): Promise<void>;
    pause(id: string): Promise<void>;
    resume(id: string): Promise<boolean>;
    cancel(id: string): Promise<void>;
    inspect(accountId: string, fileId: string): Promise<GoogleFile>;
    /** Liste les canaux du compte (choix du canal de stockage). */
    channels(accountId: string): Promise<TelegramChannelChoice[]>;
    /** Relie le compte au canal choisi : ses fichiers remplissent l'explorateur. */
    setChannel(accountId: string, choix: TelegramChannelChoice): Promise<void>;
    /** Ouvre la sélection de fichiers (processus principal), puis téléverse. */
    uploadFiles(accountId: string, folderId: string): Promise<TelegramUploadResult>;
    /** Ouvre la sélection de dossier (processus principal), puis téléverse l'arborescence. */
    uploadFolder(accountId: string, folderId: string): Promise<TelegramUploadResult>;
    onUpload(listener: (event: TelegramUploadEvent) => void): () => void;
  };
  /**
   * Fiche d'import des comptes (`fiche-comptes*.json`) : choix du fichier,
   * import en rafale avec rapport ligne à ligne, suppression du fichier
   * choisi. Le chemin reste côté processus principal — l'écran ne peut pas
   * nommer lui-même un fichier à lire ou à effacer.
   */
  fiche?: {
    /** Boîte de dialogue du système puis validation de la fiche. */
    choisir(): Promise<FicheChoix>;
    /** Connecte les comptes un à un ; les mises à jour arrivent par onLigne. */
    importer(): Promise<{ erreur?: string; lignes?: FicheLigne[] }>;
    /** Supprime la dernière fiche choisie (jamais un chemin venu de l'écran). */
    supprimer(): Promise<boolean>;
    onLigne(listener: (ligne: FicheLigne) => void): () => void;
  };
}

/** Une ligne du rapport d'import de fiche. */
export type FicheLigne = {
  id: string;
  fournisseur: 'mega' | 'terabox' | 'shadow' | 'google' | 'telegram';
  libelle: string;
  statut: 'attente' | 'encours' | 'ok' | 'echec';
  detail?: string;
};

/** Résultat de la boîte de dialogue de choix de fiche. */
export type FicheChoix =
  | { annule: true }
  | { erreur: string }
  | {
      chemin: string;
      lignes: FicheLigne[];
      telegramApi: { apiId?: string; apiHash?: string };
    };

declare global {
  interface Window {
    boitier?: BoitierBridge;
  }
}

/** Renvoie le pont Electron, ou `null` dans un navigateur. */
export function getBridge(): BoitierBridge | null {
  if (typeof window === 'undefined') return null;
  return window.boitier ?? null;
}

/** Vrai lorsque l'application tourne dans sa fenêtre Windows (Electron). */
export function isDesktop(): boolean {
  return getBridge() !== null;
}

/**
 * Annonce que l'interface est montée et répond aux clics.
 *
 * Le processus principal attend ce signal : sans lui, il recharge la fenêtre
 * une fois puis affiche un message, plutôt que de laisser un cadre inerte.
 * L'appel est sans effet dans un navigateur et ne lève jamais.
 */
/**
 * Écrit un repère de temps dans le journal de démarrage.
 *
 * Utile pour découper le temps de lancement vu depuis l'interface : bundle
 * exécuté, premier rendu, polices prêtes. Sans effet hors application, et
 * jamais bloquant — un repère manquant ne doit rien casser.
 */
export function reportTiming(libelle: string): void {
  const bridge = getBridge();
  if (!bridge?.reportTiming) return;
  try {
    bridge.reportTiming(libelle);
  } catch {
    /* purement diagnostique */
  }
}

export function signalReady(): void {
  const bridge = getBridge();
  if (!bridge?.ready) return;
  try {
    void Promise.resolve(bridge.ready()).catch(() => undefined);
  } catch {
    /* le signal est un confort de diagnostic : jamais bloquant */
  }
}
