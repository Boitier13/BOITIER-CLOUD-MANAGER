/**
 * Façade du compte personnel Telegram (MTProto).
 *
 * Telegram n'a ni arborescence native ni corbeille : les dossiers sont
 * reconstruits depuis les captions des messages, et **aucune suppression**
 * n'est proposée — toute suppression Telegram serait définitive. Seules
 * l'lecture, l'envoi et le téléchargement existent ici.
 */
import { mkdir, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { log } from '../log.ts';
import { TelegramVault, type TelegramStoredAccount } from './vault.ts';
import type {
  TelegramChannelChoice,
  TelegramEntry,
  TelegramSession,
  TelegramSessionFactory,
} from './reader.ts';
import {
  ROOT_FOLDER_ID,
  decodePathId,
  fileId,
  joinDir,
  messageIdOf,
  normalizeDir,
  pathId,
} from './paths.ts';
import { DownloadManager, relativeDir, type DownloadEvent } from '../google/downloads.ts';
import type { FolderPlan } from '../google/tree.ts';
import { mimeFromName, sortRemoteFiles, type RemoteFile } from '../mega/files.ts';
import { messageLisible } from '../../src/lib/errors.ts';
import type { SourceOctets } from '../passerelle.ts';
import { formatFichier } from './tdrive.ts';

/** Titre du canal privé où l'application range les fichiers du compte. */
export const STORAGE_TITLE = 'BOITIER CLOUD MANAGER';

/** borne de sécurité de l'index local (messages documents). */
const DEFAULT_MAX_MESSAGES = 20000;
/** Limite Telegram gratuite : 2 Go par fichier (premium : 4 Go). */
const DEFAULT_MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_UPLOAD_FILES = 5000;
const MAX_UPLOAD_DEPTH = 12;
/** Espacement des toasts de progression d'envoi. */
const UPLOAD_THROTTLE_MS = 250;

/**
 * Erreur qui justifie une relance : réseau, flux interrompu, fournisseur
 * muet. Les erreurs de paramètre ou de limite (fichier vide, trop gros,
 * introuvable) ne relancent jamais — inutile de réessayer trois fois.
 */
function erreurTransitoire(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause ?? '');
  return !/vide|invalide|introuvable|2 Go|limite|trop long/i.test(message);
}

export interface TelegramUploadEvent {
  id: string;
  accountId: string;
  name: string;
  status: 'running' | 'done' | 'error';
  received: number;
  size: number;
  message?: string;
}

export interface TelegramUploadResult {
  sent: number;
  failed: number;
  skipped: number;
  totalBytes: number;
}

/**
 * Fichier à envoyer depuis une source d'octets — la passerelle
 * TeraBox → Telegram : rien ne transite par le disque local.
 */
export interface SourceUploadItem {
  /** Identifiant choisi par l'interface : sert d'identifiant d'événement. */
  id: string;
  name: string;
  size: number;
  dir: string;
  /** Ouvre la source d'octets, juste avant l'envoi de ce fichier. */
  ouvrir: () => Promise<SourceOctets>;
}

export interface TelegramServiceOptions {
  /** Fabrique de sessions : GramJS en production, faux client en tests. */
  factory: TelegramSessionFactory;
  maxMessages?: number;
  maxUploadBytes?: number;
  /** Identifiants API fournis par l'environnement (prioritaires sur la saisie). */
  envApiId?: string;
  envApiHash?: string;
  emitDownload: (event: DownloadEvent) => void;
  emitUpload: (event: TelegramUploadEvent) => void;
  fallbackDir: () => Promise<string>;
}

type CollectedFile = { path: string; name: string; size: number; dir: string };

function publicAccount(account: TelegramStoredAccount) {
  return {
    accountId: account.id,
    name: account.name,
    phone: account.phone,
    ...(account.username ? { username: account.username } : {}),
    /** Titre du canal actuellement lu par l'explorateur (choix possible). */
    channelTitle: account.storage.title,
    usedBytes: account.usedBytes,
    quotaBytes: account.quotaBytes,
    status: 'connected' as const,
  };
}

function toFile(entry: TelegramEntry): RemoteFile {
  return {
    id: fileId(entry.messageId),
    name: entry.name,
    kind: 'file',
    size: entry.size,
    modified: new Date(entry.date).toISOString(),
    mimeType: entry.mimeType || mimeFromName(entry.name),
  };
}

function normalizePhone(brut: string): string {
  const digits = String(brut ?? '').replace(/[^\d]/g, '');
  if (digits.length < 6 || digits.length > 15) {
    throw new Error('Numéro de téléphone invalide : format international attendu, ex. +225 07 00 00 00 00.');
  }
  return `+${digits}`;
}

export class TelegramService {
  private readonly vault: TelegramVault;
  private readonly options: TelegramServiceOptions;
  private readonly factory: TelegramSessionFactory;
  private readonly maxMessages: number;
  private readonly maxUploadBytes: number;
  private readonly sessions = new Map<string, TelegramSession>();
  private readonly indexes = new Map<string, TelegramEntry[]>();
  /**
   * Arborescence TDrive du canal (chemin → id `d:…`), adossée à l'index :
   * elle porte le drapeau `tdrive` et la table que l'envoi utilise pour
   * résoudre — et créer au besoin — les dossiers d'un chemin de destination.
   */
  private readonly arbos = new Map<string, { tdrive: boolean; dirs: Map<string, string> }>();
  private readonly transferAccounts = new Map<string, string>();
  private readonly transfers: DownloadManager;
  private pending?: { session: TelegramSession; apiId: number; apiHash: string; expectedId?: string };
  private uploadSequence = 0;

  constructor(vault: TelegramVault, options: TelegramServiceOptions) {
    this.vault = vault;
    this.options = options;
    this.factory = options.factory;
    this.maxMessages = options.maxMessages ?? DEFAULT_MAX_MESSAGES;
    this.maxUploadBytes = options.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
    this.transfers = new DownloadManager({ drive: '' } as never, (event) => {
      if (event.status === 'done') this.transferAccounts.delete(event.id);
      options.emitDownload(event);
    }, options.fallbackDir, {
      adapter: {
        verifySize: true,
        stallProvider: 'Telegram',
        readMeta: async (accountId, remoteFileId) => {
          const entry = await this.entryById(accountId, remoteFileId);
          return { mimeType: entry.mimeType || mimeFromName(entry.name), size: entry.size };
        },
        openMedia: (accountId, remoteFileId, signal, from) =>
          this.openMedia(accountId, remoteFileId, from ?? 0, signal),
      },
    });
  }

  /* ---------------------------------------------------------------------
   * Comptes et connexion
   * ------------------------------------------------------------------- */

  async accounts() {
    return (await this.vault.accounts()).map(publicAccount);
  }

  async beginLogin(
    apiId?: string,
    apiHash?: string,
    phone?: string,
    expectedId?: string,
  ): Promise<{ step: 'code' }> {
    await this.cancelLogin();
    const credentials = await this.resolveApi(apiId, apiHash, expectedId);
    const numero = normalizePhone(
      phone ?? (expectedId
        ? (await this.vault.accounts()).find((account) => account.id === expectedId)?.phone ?? ''
        : ''),
    );
    const session = this.factory(credentials.apiId, credentials.apiHash, '');
    try {
      await session.open();
      await session.sendCode(numero);
    } catch (cause) {
      await session.close().catch(() => undefined);
      throw cause;
    }
    this.pending = { session, ...credentials, ...(expectedId ? { expectedId } : {}) };
    return { step: 'code' };
  }

  async submitCode(code: string): Promise<
    { step: 'password' } | { step: 'ok'; account: ReturnType<typeof publicAccount> }
  > {
    const pending = this.requirePending();
    const result = await pending.session.submitCode(String(code ?? ''));
    if (result === 'password') return { step: 'password' };
    return this.finishLogin();
  }

  async submitPassword(password: string): Promise<{
    step: 'ok';
    account: ReturnType<typeof publicAccount>;
  }> {
    const pending = this.requirePending();
    await pending.session.checkPassword(String(password ?? ''));
    return this.finishLogin();
  }

  async cancelLogin(): Promise<void> {
    const pending = this.pending;
    this.pending = undefined;
    if (pending) await pending.session.close().catch(() => undefined);
  }

  async disconnect(id: string): Promise<void> {
    await this.cancelLogin();
    const session = this.sessions.get(id);
    this.sessions.delete(id);
    this.indexes.delete(id);
    this.arbos.delete(id);
    if (session) await session.close().catch(() => undefined);
    for (const [jobId, account] of this.transferAccounts) {
      if (account === id) await this.cancel(jobId);
    }
    await this.vault.change((accounts) => accounts.filter((account) => account.id !== id));
  }

  /** Ferme toutes les connexions (avant-quit). */
  async closeAll(): Promise<void> {
    await this.cancelLogin();
    const open = [...this.sessions.values()];
    this.sessions.clear();
    this.indexes.clear();
    this.arbos.clear();
    await Promise.all(open.map((session) => session.close().catch(() => undefined)));
  }

  /* ---------------------------------------------------------------------
   * Lecture : index, listage, recherche, plan
   * ------------------------------------------------------------------- */

  async usage(id: string): Promise<{ usedBytes: number; quotaBytes: number }> {
    // Le bouton « rafraîchir » rescanne le canal : la mesure devient fraîche.
    this.indexes.delete(id);
    this.arbos.delete(id);
    const entries = await this.entries(id);
    const usedBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
    await this.vault.change((accounts) =>
      accounts.map((account) => (account.id === id ? { ...account, usedBytes } : account)),
    );
    // Telegram ne publie aucun quota : 0 affiche « Quota indisponible ».
    return { usedBytes, quotaBytes: 0 };
  }

  /** Canaux du compte — proposés à l'utilisateur pour remplacer le canal lié. */
  async channels(id: string): Promise<TelegramChannelChoice[]> {
    const { session } = await this.session(id);
    return session.listChannels();
  }

  /**
   * Relie le compte à un canal choisi par l'utilisateur — typiquement un
   * canal existant déjà rempli de fichiers, au lieu du canal créé à la
   * première connexion. L'index mémorisé est jeté : le prochain listage
   * lit le nouveau canal.
   */
  async setChannel(id: string, choix: Partial<TelegramChannelChoice>): Promise<void> {
    const channelId = String(choix?.id ?? '').trim();
    const accessHash = String(choix?.accessHash ?? '').trim();
    const titre = String(choix?.title ?? '').trim() || 'Canal Telegram';
    if (!/^\d{1,20}$/.test(channelId) || !/^-?\d{1,20}$/.test(accessHash)) {
      throw new Error('Canal Telegram introuvable : réessayez.');
    }
    const compte = (await this.vault.accounts()).find((stored) => stored.id === id);
    if (!compte) throw new Error('Compte Telegram inconnu : reconnectez-le.');
    await this.vault.change((accounts) =>
      accounts.map((stored) =>
        stored.id === id
          ? { ...stored, storage: { channelId, accessHash, title: titre } }
          : stored,
      ),
    );
    this.indexes.delete(id);
    this.arbos.delete(id);
  }

  async list(id: string, folderId: string = ROOT_FOLDER_ID): Promise<RemoteFile[]> {
    const dir = decodePathId(folderId);
    const entries = await this.entries(id);
    const prefix = dir ? `${dir}/` : '';
    const folders = new Map<string, number>();
    const files: RemoteFile[] = [];
    for (const entry of entries) {
      if (entry.dir === dir) {
        files.push(toFile(entry));
        continue;
      }
      if (dir && !entry.dir.startsWith(prefix)) continue;
      const reste = dir ? entry.dir.slice(prefix.length) : entry.dir;
      const segment = reste.split('/')[0];
      if (!segment) continue;
      folders.set(segment, Math.max(folders.get(segment) ?? 0, entry.date));
    }
    const nodes: RemoteFile[] = [...folders.entries()].map(([name, date]) => ({
      id: pathId(joinDir(dir, name)),
      name,
      kind: 'folder' as const,
      size: 0,
      modified: new Date(date).toISOString(),
      mimeType: 'telegram/folder',
    }));
    return sortRemoteFiles([...nodes, ...files]);
  }

  async search(id: string, query: string): Promise<RemoteFile[]> {
    const terme = String(query ?? '').trim().toLowerCase();
    if (!terme) return [];
    const entries = await this.entries(id);
    return entries
      .filter((entry) => entry.name.toLowerCase().includes(terme))
      .sort((a, b) => b.date - a.date)
      .slice(0, 500)
      .map(toFile);
  }

  async recent(id: string, limit = 200): Promise<RemoteFile[]> {
    const entries = await this.entries(id);
    return entries
      .slice()
      .sort((a, b) => b.date - a.date)
      .slice(0, Math.max(1, Math.min(500, limit)))
      .map(toFile);
  }

  async locate(id: string, target: string): Promise<{ id: string; name: string }[]> {
    await this.session(id);
    let dir: string;
    if (String(target ?? '').startsWith('tg_')) {
      dir = decodePathId(String(target));
    } else {
      dir = (await this.entryById(id, String(target))).dir;
    }
    const segments = dir ? dir.split('/') : [];
    let acc = '';
    return segments.map((name) => {
      acc = joinDir(acc, name);
      return { id: pathId(acc), name };
    });
  }

  /** Relit un fichier précis, hors index (source fraîche). */
  async inspect(id: string, remoteFileId: string): Promise<RemoteFile> {
    const { session, account } = await this.session(id);
    const entry = await session.getMessage(account.storage, messageIdOf(remoteFileId));
    if (!entry) throw new Error('Fichier Telegram introuvable.');
    return toFile(entry);
  }

  async plan(id: string, folderId: string = ROOT_FOLDER_ID): Promise<FolderPlan> {
    const dir = decodePathId(folderId);
    const entries = await this.entries(id);
    const prefix = dir ? `${dir}/` : '';
    const result: FolderPlan = { files: [], folders: [], skipped: [], totalBytes: 0, truncated: false };
    const seenFolders = new Set<string>();
    for (const entry of entries) {
      if (dir && entry.dir !== dir && !entry.dir.startsWith(prefix)) continue;
      const relDir = dir ? (entry.dir === dir ? '' : entry.dir.slice(prefix.length)) : entry.dir;
      const parts = relDir ? relDir.split('/') : [];
      const depth = parts.length + 1;
      if (depth > 8) {
        result.truncated = true;
        continue;
      }
      let acc = '';
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        if (seenFolders.has(acc)) continue;
        if (result.folders.length >= 500) {
          result.truncated = true;
          break;
        }
        seenFolders.add(acc);
        result.folders.push(acc);
      }
      const path = parts.length ? `${relDir}/${entry.name}` : entry.name;
      if (result.files.length >= 2000) {
        result.truncated = true;
        continue;
      }
      result.files.push({
        fileId: fileId(entry.messageId),
        path,
        size: entry.size,
        mimeType: entry.mimeType || mimeFromName(entry.name),
      });
      result.totalBytes += entry.size;
    }
    return result;
  }

  async prepareFolders(base: string, paths: string[]): Promise<void> {
    if (!Array.isArray(paths) || paths.length > 501 || paths.some((p) => typeof p !== 'string' || p.length > 4000)) {
      throw new Error('Plan Telegram invalide.');
    }
    const root = base || (await this.options.fallbackDir());
    if (!root) throw new Error('Dossier de destination indisponible.');
    for (const path of paths) await mkdir(relativeDir(root, path), { recursive: true });
  }

  /* ---------------------------------------------------------------------
   * Téléchargements (file de transfert du gestionnaire Google réutilisé)
   * ------------------------------------------------------------------- */

  /**
   * Flux d'un fichier Telegram pour le lecteur local : pagination déjà
   * prise en charge par `openStream` (getMessages par morceaux).
   */
  async openMedia(
    accountId: string,
    remoteFileId: string,
    from: number,
    signal: AbortSignal,
  ): Promise<{ body: ReadableStream<Uint8Array>; size: number; start: number; resumed: boolean }> {
    const entry = await this.entryById(accountId, remoteFileId);
    const { session } = await this.session(accountId);
    const body = await session.openStream(entry, from, signal);
    const start = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
    return { body, size: entry.size, start, resumed: start > 0 };
  }

  async download(request: {
    id: string;
    accountId: string;
    fileId: string;
    name: string;
    size: number;
    dir?: string;
    subPath?: string;
  }): Promise<void> {
    await this.session(request.accountId);
    if (
      this.transferAccounts.has(request.id) &&
      this.transferAccounts.get(request.id) !== request.accountId
    ) {
      throw new Error('Transfert associé à un autre compte Telegram.');
    }
    this.transferAccounts.set(request.id, request.accountId);
    try {
      await this.transfers.start({ ...request, dir: request.dir ?? '' }, request.accountId);
    } catch (error) {
      this.transferAccounts.delete(request.id);
      throw error;
    }
  }

  pause(id: string): void {
    this.transfers?.pause(id);
  }

  async resume(id: string): Promise<boolean> {
    const account = this.transferAccounts.get(id);
    return account && this.transfers ? this.transfers.resume(id, account) : false;
  }

  async cancel(id: string): Promise<void> {
    await this.transfers?.cancel(id);
    this.transferAccounts.delete(id);
  }

  /* ---------------------------------------------------------------------
   * Envois (aucune suppression : voir l'en-tête de ce fichier)
   * ------------------------------------------------------------------- */

  async uploadFiles(id: string, folderId: string, paths: string[]): Promise<TelegramUploadResult> {
    if (!Array.isArray(paths) || !paths.length) {
      return { sent: 0, failed: 0, skipped: 0, totalBytes: 0 };
    }
    if (paths.length > 200) throw new Error('Trop de fichiers d’un coup : envoyez-en moins de 200.');
    const dir = decodePathId(folderId);
    const collected: CollectedFile[] = [];
    let skipped = 0;
    for (const path of paths) {
      const info = await stat(path).catch(() => null);
      if (!info?.isFile()) {
        skipped += 1;
        continue;
      }
      const name = basename(path).replace(/[\\/]/g, '_').trim();
      if (!name) {
        skipped += 1;
        continue;
      }
      collected.push({ path, name, size: info.size, dir });
    }
    const result = await this.sendAll(id, collected);
    return { ...result, skipped: result.skipped + skipped };
  }

  async uploadFolder(id: string, folderId: string, rootPath: string): Promise<TelegramUploadResult> {
    const dir = decodePathId(folderId);
    const racine = String(rootPath ?? '');
    const info = await stat(racine).catch(() => null);
    if (!info) throw new Error('Dossier introuvable sur cet ordinateur.');
    const rootName = basename(racine.replace(/[\\/]+$/, '')).replace(/[\\/]/g, '_').trim();
    if (!rootName) throw new Error('Nom de dossier invalide.');
    const collected: CollectedFile[] = [];
    let skipped = 0;
    const pending: { path: string; rel: string; depth: number }[] = [
      { path: racine, rel: rootName, depth: 1 },
    ];
    while (pending.length) {
      const current = pending.shift()!;
      const entries = await readdir(current.path, { withFileTypes: true }).catch(() => null);
      if (!entries) {
        skipped += 1;
        continue;
      }
      for (const entry of entries) {
        const child = join(current.path, entry.name);
        if (entry.isDirectory()) {
          if (current.depth >= MAX_UPLOAD_DEPTH) {
            skipped += 1;
            continue;
          }
          pending.push({ path: child, rel: joinDir(current.rel, entry.name), depth: current.depth + 1 });
          continue;
        }
        if (!entry.isFile()) continue; // liens et périphériques ignorés
        if (collected.length >= MAX_UPLOAD_FILES) {
          skipped += 1;
          continue;
        }
        const childInfo = await stat(child).catch(() => null);
        if (!childInfo?.isFile()) {
          skipped += 1;
          continue;
        }
        collected.push({
          path: child,
          name: entry.name.replace(/[\\/]/g, '_'),
          size: childInfo.size,
          dir: joinDir(dir, current.rel),
        });
      }
    }
    const result = await this.sendAll(id, collected);
    return { ...result, skipped: result.skipped + skipped };
  }

  /* ---------------------------------------------------------------------
   * Internes
   * ------------------------------------------------------------------- */

  /** Vrai si l'environnement fournit déjà les identifiants API. */
  async apiFromEnvironment(): Promise<boolean> {
    return Boolean(this.options.envApiId?.trim() && this.options.envApiHash?.trim());
  }

  private async resolveApi(
    apiId?: string,
    apiHash?: string,
    expectedId?: string,
  ): Promise<{ apiId: number; apiHash: string }> {
    const envId = this.options.envApiId?.trim();
    const envHash = this.options.envApiHash?.trim();
    if (envId && envHash) return { apiId: Number(envId), apiHash: envHash };
    const id = Number(String(apiId ?? '').trim());
    const hash = String(apiHash ?? '').trim();
    if (Number.isInteger(id) && id > 0 && hash.length >= 16) return { apiId: id, apiHash: hash };
    // Reconnexion : les identifiants vivent déjà dans le coffre, inutiles à re-saisir.
    if (expectedId) {
      const stored = (await this.vault.accounts()).find((account) => account.id === expectedId);
      if (stored) return { apiId: stored.apiId, apiHash: stored.apiHash };
    }
    throw new Error(
      'Renseignez l’API ID et l’API Hash de my.telegram.org (API development tools).',
    );
  }

  private requirePending() {
    if (!this.pending) throw new Error('La connexion Telegram a expiré : recommencez.');
    return this.pending;
  }

  private async finishLogin(): Promise<{
    step: 'ok';
    account: ReturnType<typeof publicAccount>;
  }> {
    const pending = this.requirePending();
    this.pending = undefined;
    // Étape courante : en cas d'échec, le journal (demarrage.log) dit
    // exactement où — indispensable pour diagnostiquer sans reproduire.
    let etape = 'finalize';
    try {
      const { identity, session } = await pending.session.finalize();
      const id = `telegram-${identity.userId}`;
      if (pending.expectedId && pending.expectedId !== id) {
        throw new Error('Ce compte Telegram ne correspond pas au compte à reconnecter.');
      }
      const existing = (await this.vault.accounts()).find((account) => account.id === id);
      etape = 'ensureStorage';
      const storage = await pending.session.ensureStorage(STORAGE_TITLE, existing?.storage);
      etape = 'enregistrement';
      const account: TelegramStoredAccount = {
        id,
        userId: identity.userId,
        name: existing?.name || identity.name,
        phone: identity.phone || existing?.phone || '',
        ...(identity.username || existing?.username
          ? { username: identity.username ?? existing?.username }
          : {}),
        apiId: pending.apiId,
        apiHash: pending.apiHash,
        session,
        storage,
        usedBytes: existing?.usedBytes ?? 0,
        quotaBytes: 0,
      };
      await this.vault.change((accounts) => [
        ...accounts.filter((stored) => stored.id !== id),
        account,
      ]);
      this.sessions.set(id, pending.session);
      this.indexes.delete(id);
      this.arbos.delete(id);
      return { step: 'ok', account: publicAccount(account) };
    } catch (cause) {
      log(
        `telegram:finishLogin · échec étape=${etape} · ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
      await pending.session.close().catch(() => undefined);
      throw cause;
    }
  }

  private async session(id: string): Promise<{
    session: TelegramSession;
    account: TelegramStoredAccount;
  }> {
    const account = (await this.vault.accounts()).find((stored) => stored.id === id);
    if (!account) throw new Error('Compte Telegram inconnu : reconnectez-le.');
    let session = this.sessions.get(id);
    if (!session) {
      session = this.factory(account.apiId, account.apiHash, account.session);
      try {
        await session.open();
        const me = await session.whoAmI();
        if (`telegram-${me.userId}` !== id) {
          throw new Error('La session Telegram ne correspond plus au compte attendu.');
        }
      } catch (cause) {
        await session.close().catch(() => undefined);
        throw cause;
      }
      this.sessions.set(id, session);
    }
    return { session, account };
  }

  /** Index local du canal : reconstruit à la demande, mis à jour à l'envoi. */
  private async entries(id: string): Promise<TelegramEntry[]> {
    const cached = this.indexes.get(id);
    if (cached) return cached;
    const { session, account } = await this.session(id);
    const { entries, truncated, dossiers, tdrive } = await session.history(
      account.storage,
      this.maxMessages,
    );
    if (truncated) {
      throw new Error(
        `Compte Telegram trop volumineux : plus de ${this.maxMessages} fichiers indexés — l’inventaire s’arrête à cette borne.`,
      );
    }
    this.indexes.set(id, entries);
    this.arbos.set(id, { tdrive, dirs: new Map(dossiers.map((d) => [d.chemin, d.id])) });
    const usedBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (usedBytes !== account.usedBytes) {
      await this.vault.change((accounts) =>
        accounts.map((stored) => (stored.id === id ? { ...stored, usedBytes } : stored)),
      );
    }
    return entries;
  }

  /**
   * Arborescence TDrive du canal, à jour pour l'envoi. L'index reste la
   * source première ; à défaut (envoi avant tout listage), le journal est
   * lu une fois. Un journal tronqué peut omettre des mkdir anciens : dans
   * ce cas le dossier manquant serait recréé — l'historique complet tient
   * dans `maxMessages` pour les canaux suivis ici.
   */
  private async arbo(id: string): Promise<{ tdrive: boolean; dirs: Map<string, string> }> {
    const cached = this.arbos.get(id);
    if (cached) return cached;
    const { session, account } = await this.session(id);
    const { dossiers, tdrive } = await session.history(account.storage, this.maxMessages);
    const arbo = { tdrive, dirs: new Map(dossiers.map((d) => [d.chemin, d.id])) };
    this.arbos.set(id, arbo);
    return arbo;
  }

  /**
   * Identifiant du dossier parent TDrive pour un chemin de destination,
     * en publiant les `mkdir` qui manquent (chaque segment n'est fondé
     * qu'une fois, puis mémorisé). Chemin vide ou canal hors protocole →
     * racine (`''`).
   */
  private async parentTDrive(
    id: string,
    arbo: { tdrive: boolean; dirs: Map<string, string> },
    chemin: string,
  ): Promise<string> {
    if (!arbo.tdrive || !chemin) return '';
    const { session, account } = await this.session(id);
    let parent = '';
    let acc = '';
    for (const segment of normalizeDir(chemin).split('/').filter(Boolean)) {
      acc = acc ? `${acc}/${segment}` : segment;
      let dossier = arbo.dirs.get(acc);
      if (!dossier) {
        dossier = await session.sendMkdir(account.storage, parent, segment);
        arbo.dirs.set(acc, dossier);
        log(`telegram mkdir · ${acc} → ${dossier}`);
      }
      parent = dossier;
    }
    return parent;
  }

  private async entryById(id: string, remoteFileId: string): Promise<TelegramEntry> {
    const messageRef = messageIdOf(remoteFileId);
    const cached = this.indexes.get(id);
    const found = cached?.find((entry) => entry.messageId === messageRef);
    if (found) return found;
    const { session, account } = await this.session(id);
    const fresh = await session.getMessage(account.storage, messageRef);
    if (!fresh) throw new Error('Fichier Telegram introuvable : il a peut-être été supprimé du compte.');
    return fresh;
  }

  private async sendAll(id: string, files: CollectedFile[]): Promise<TelegramUploadResult> {
    const result: TelegramUploadResult = { sent: 0, failed: 0, skipped: 0, totalBytes: 0 };
    if (!files.length) return result;
    const { session, account } = await this.session(id);
    // Même discipline que la passerelle : canal TDrive → journal respecté,
    // erreurs transitoires → trois tentatives.
    const arbo = await this.arbo(id);
    for (const file of files) {
      if (file.size > this.maxUploadBytes) {
        result.skipped += 1;
        continue;
      }
      const eventId = `tgu-${Date.now().toString(36)}-${(this.uploadSequence += 1)}`;
      const dir = normalizeDir(file.dir);
      let dernierEmis = 0;
      const causeFinale = await this.relancer(async () => {
        let legende: string | undefined;
        if (arbo.tdrive) {
          const parent = await this.parentTDrive(id, arbo, dir);
          legende = formatFichier(parent, file.name, file.size, Math.floor(Date.now() / 1000));
        }
        dernierEmis = 0;
        this.publish({
          id: eventId,
          accountId: id,
          name: file.name,
          status: 'running',
          received: 0,
          size: file.size,
        });
        const entry = await session.sendFile(
          account.storage,
          dir,
          file.name,
          file.path,
          file.size,
          (received) => {
            const maintenant = Date.now();
            if (maintenant - dernierEmis < UPLOAD_THROTTLE_MS) return;
            dernierEmis = maintenant;
            this.publish({
              id: eventId,
              accountId: id,
              name: file.name,
              status: 'running',
              received: Math.min(received, file.size),
              size: file.size,
            });
          },
          legende,
        );
        this.appendEntry(id, entry);
        result.sent += 1;
        result.totalBytes += file.size;
        this.publish({
          id: eventId,
          accountId: id,
          name: file.name,
          status: 'done',
          received: file.size,
          size: file.size,
        });
      });
      if (causeFinale) {
        result.failed += 1;
        this.publish({
          id: eventId,
          accountId: id,
          name: file.name,
          status: 'error',
          received: 0,
          size: file.size,
          message: messageLisible(causeFinale),
        });
      }
    }
    if (result.sent > 0) {
      const entries = this.indexes.get(id);
      if (entries) {
        const usedBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
        await this.vault.change((accounts) =>
          accounts.map((stored) => (stored.id === id ? { ...stored, usedBytes } : stored)),
        );
      }
    }
    return result;
  }

  /**
   * Envoie des fichiers lus à la volée (passerelle TeraBox → Telegram).
   *
   * Même cadence que `sendAll` : un fichier après l'autre, événements
   * `tgu-…` pour la file de transferts, index et usage du coffre mis à jour.
   * Chaque source est ouverte juste avant son envoi puis fermée, y compris
   * en cas d'échec — aucun octet n'est écrit sur le disque.
   */
  /**
   * Exécute `action` jusqu'à trois fois : les erreurs transitoires attendent
   * 1,5 s puis 3 s avant de relancer — une coupure réseau ou un fournisseur
   * muet ne doit pas coûter tout le fichier. Renvoie la cause finale, ou
   * null si l'action a réussi.
   */
  private async relancer(action: () => Promise<void>): Promise<unknown | null> {
    for (let tentative = 1; tentative <= 3; tentative += 1) {
      try {
        await action();
        return null;
      } catch (cause) {
        if (tentative >= 3 || !erreurTransitoire(cause)) return cause;
        log(
          `telegram envoi · tentative ${tentative} échouée, relance dans ${
            1500 * tentative
          } ms · ${cause instanceof Error ? cause.message : String(cause)}`,
        );
        await new Promise((ranger) => setTimeout(ranger, 1500 * tentative));
      }
    }
    return null;
  }

  async uploadFromSources(
    id: string,
    items: SourceUploadItem[],
  ): Promise<TelegramUploadResult> {
    const result: TelegramUploadResult = { sent: 0, failed: 0, skipped: 0, totalBytes: 0 };
    if (!Array.isArray(items) || !items.length) return result;
    if (items.length > 200) throw new Error('Trop de fichiers d’un coup : envoyez-en moins de 200.');
    const { session, account } = await this.session(id);
    // Canaux TDrive : le fichier doit rejoindre le journal (mkdirs puis
    // en-tête `t=f`), sinon ni TDrive ni la projection ne le placent.
    const arbo = await this.arbo(id);
    for (const item of items) {
      if (item.size > this.maxUploadBytes) {
        result.skipped += 1;
        this.publish({
          id: item.id,
          accountId: id,
          name: item.name,
          status: 'error',
          received: 0,
          size: item.size,
          message: 'Fichier trop volumineux pour Telegram (limite de 2 Go).',
        });
        continue;
      }
      const dir = normalizeDir(item.dir);
      let dernierEmis = 0;
      const causeFinale = await this.relancer(async () => {
        let legende: string | undefined;
        if (arbo.tdrive) {
          // Résolution à chaque tentative : les mkdir manquants peuvent
          // échouer au réseau comme l'envoi lui-même.
          const parent = await this.parentTDrive(id, arbo, dir);
          legende = formatFichier(parent, item.name, item.size, Math.floor(Date.now() / 1000));
        }
        dernierEmis = 0;
        this.publish({
          id: item.id,
          accountId: id,
          name: item.name,
          status: 'running',
          received: 0,
          size: item.size,
        });
        const source = await item.ouvrir();
        const entry = await session.sendFileFromSource(
          account.storage,
          dir,
          item.name,
          item.size,
          source,
          (sent) => {
            const maintenant = Date.now();
            if (maintenant - dernierEmis < UPLOAD_THROTTLE_MS) return;
            dernierEmis = maintenant;
            this.publish({
              id: item.id,
              accountId: id,
              name: item.name,
              status: 'running',
              received: Math.min(sent, item.size),
              size: item.size,
            });
          },
          legende,
        );
        this.appendEntry(id, entry);
        result.sent += 1;
        result.totalBytes += item.size;
        this.publish({
          id: item.id,
          accountId: id,
          name: item.name,
          status: 'done',
          received: item.size,
          size: item.size,
        });
      });
      if (causeFinale) {
        result.failed += 1;
        this.publish({
          id: item.id,
          accountId: id,
          name: item.name,
          status: 'error',
          received: 0,
          size: item.size,
          message: messageLisible(causeFinale),
        });
      }
    }
    if (result.sent > 0) {
      const entries = this.indexes.get(id);
      if (entries) {
        const usedBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
        await this.vault.change((accounts) =>
          accounts.map((stored) => (stored.id === id ? { ...stored, usedBytes } : stored)),
        );
      }
    }
    return result;
  }

  /** Intègre un fichier fraîchement envoyé à l'index (pas de rescan). */
  private appendEntry(id: string, entry: TelegramEntry): void {
    const cached = this.indexes.get(id);
    if (!cached) return;
    const existant = cached.findIndex((e) => e.messageId === entry.messageId);
    if (existant >= 0) cached[existant] = entry;
    else cached.push(entry);
  }

  private publish(event: TelegramUploadEvent): void {
    this.options.emitUpload(event);
  }
}
