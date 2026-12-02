import { TransferQueue } from './transferQueue';
/**
 * Aiguillage entre fournisseurs côté interface.
 *
 * Le reste de l'application ne sait pas — et ne doit pas savoir — si un compte
 * vient de Google ou de MEGA : elle parle de dossiers, de fichiers et de
 * transferts. Ce module est le seul endroit qui décide quel pont appeler.
 *
 * Les comptes MEGA sont reconnus à leur identifiant d'application
 * (`mega-real-…`) : il est créé par l'application, il ne dépend donc pas d'un
 * identifiant propre au fournisseur.
 */

import type { Account, ProviderId } from '../data/catalog';
import {
  getBridge,
  type GoogleDownloadRequest,
  type GoogleFile,
  type GoogleFolderPlan,
  type MegaAccountInfo,
  type MegaUploadEvent,
  type RemoteFileTrashRequest,
  type RemoteFileTrashResult,
} from './bridge';

/**
 * Fournisseur de chaque compte, indexé par identifiant côté fournisseur.
 *
 * L'identifiant d'un compte MEGA est un handle opaque : impossible d'en déduire
 * le fournisseur. Le registre est rempli depuis l'état de l'application — c'est
 * le seul moyen fiable de router un appel alors que l'explorateur ne manipule,
 * partout ailleurs, qu'un identifiant de compte.
 */
const fournisseurs = new Map<string, ProviderId>();

/** Tient le registre à jour (appelé quand la liste des comptes change). */
export function registerAccountProviders(accounts: Account[]): void {
  fournisseurs.clear();
  for (const account of accounts) {
    const identifiant = account.provider === 'mega' ? (account.megaId ?? account.id) : account.provider === 'shadow' ? (account.shadowId ?? account.id) : account.provider === 'terabox' ? (account.teraboxId ?? account.id) : (account.googleId ?? account.id);
    fournisseurs.set(identifiant, account.provider);
    fournisseurs.set(account.id, account.provider);
  }
}

/** Fournisseur d'un compte, par son identifiant côté fournisseur. */
export function providerOf(accountId: string): ProviderId {
  const connu = fournisseurs.get(accountId);
  if (connu) return connu;
  // Repli : les identifiants d'application MEGA commencent par « mega ».
  return accountId.startsWith('mega') ? 'mega' : accountId.startsWith('shadow') ? 'shadow' : accountId.startsWith('terabox') ? 'terabox' : 'gdrive';
}

/** Vrai si le pont MEGA est disponible (application Windows). */
export function hasMega(): boolean {
  return Boolean(getBridge()?.mega);
}

/** Contenu d'un dossier, quel que soit le fournisseur. */
export async function listFolder(accountId: string, folderId: string): Promise<GoogleFile[]> {
  const bridge = getBridge();
  if (!bridge) return [];
  if (providerOf(accountId) === 'terabox') {
    if (!bridge.terabox) throw new Error('TeraBox indisponible.');
    return bridge.terabox.list(accountId, folderId);
  }
  if (providerOf(accountId) === 'shadow') {
    if (!bridge.shadow) throw new Error('Shadow Drive n’est disponible que dans l’application Windows.');
    return bridge.shadow.list(accountId, folderId);
  }
  if (providerOf(accountId) === 'mega') {
    if (!bridge.mega) throw new Error('MEGA n’est disponible que dans l’application Windows.');
    // « root » est l'alias racine de Google ; MEGA désigne sa racine par vide.
    return bridge.mega.list(accountId, folderId === 'root' ? '' : folderId);
  }
  return bridge.google.list(accountId, folderId);
}

/** Recherche par nom dans un compte. */
export async function searchAccount(accountId: string, term: string): Promise<GoogleFile[]> {
  const bridge = getBridge();
  if (!bridge) return [];
  if (providerOf(accountId) === 'terabox') {
    if (!bridge.terabox) throw new Error('TeraBox indisponible.');
    return bridge.terabox.search(accountId, term);
  }
  if (providerOf(accountId) === 'shadow') {
    if (!bridge.shadow) throw new Error('Shadow Drive indisponible.');
    return bridge.shadow.search(accountId, term);
  }
  if (providerOf(accountId) === 'mega') {
    if (!bridge.mega) return [];
    return bridge.mega.search(accountId, term);
  }
  return bridge.google.search(accountId, term);
}

/** Derniers fichiers modifiés d'un compte. */
export async function recentAccount(
  accountId: string,
  options?: { days?: number; limit?: number },
): Promise<GoogleFile[]> {
  const bridge = getBridge();
  if (!bridge) return [];
  if (providerOf(accountId) === 'terabox') {
    if (!bridge.terabox) throw new Error('TeraBox indisponible.');
    return bridge.terabox.recent(accountId, options?.limit);
  }
  if (providerOf(accountId) === 'shadow') {
    if (!bridge.shadow) throw new Error('Shadow Drive indisponible.');
    return bridge.shadow.recent(accountId, options?.limit);
  }
  if (providerOf(accountId) === 'mega') {
    if (!bridge.mega) return [];
    return bridge.mega.recent(accountId, options?.limit ?? 200);
  }
  return bridge.google.recent(accountId, options);
}

/**
 * Éléments partagés avec le compte.
 *
 * MEGA n'expose pas d'équivalent au « partagé avec moi » de Drive : la liste
 * est vide plutôt qu'en erreur, pour ne pas afficher un échec là où il n'y a
 * simplement rien à montrer.
 */
export async function sharedAccount(accountId: string): Promise<GoogleFile[]> {
  const bridge = getBridge();
  if (!bridge) return [];
  if (providerOf(accountId) !== 'gdrive') return [];
  return bridge.google.shared(accountId);
}

/** Parcours d'un dossier : plan de téléchargement, sans rien écrire. */
export async function planFolder(
  accountId: string,
  folderId: string,
): Promise<GoogleFolderPlan> {
  const bridge = getBridge();
  if (!bridge) throw new Error('Le parcours d’un dossier demande la version Windows.');
  if (providerOf(accountId) === 'terabox') {
    if (!bridge.terabox) throw new Error('TeraBox indisponible.');
    return bridge.terabox.plan(accountId, folderId);
  }
  if (providerOf(accountId) === 'shadow') {
    if (!bridge.shadow) throw new Error('Shadow Drive indisponible.');
    return bridge.shadow.plan(accountId, folderId);
  }
  if (providerOf(accountId) === 'mega') {
    if (!bridge.mega) throw new Error('MEGA n’est disponible que dans l’application Windows.');
    return bridge.mega.plan(accountId, folderId === 'root' ? '' : folderId);
  }
  return bridge.google.plan(accountId, folderId);
}

/** Relit un fichier précis, quel que soit le fournisseur. */
export async function inspectAccountFile(accountId: string, fileId: string): Promise<GoogleFile> {
  const bridge = getBridge();
  if (!bridge) throw new Error('La vérification demande l’application Windows.');
  const provider = providerOf(accountId);
  if (provider === 'terabox') {
    if (!bridge.terabox?.inspect) throw new Error('Vérification TeraBox indisponible.');
    return bridge.terabox.inspect(accountId, fileId);
  }
  if (provider === 'shadow') {
    if (!bridge.shadow?.inspect) throw new Error('Vérification Shadow Drive indisponible.');
    return bridge.shadow.inspect(accountId, fileId);
  }
  if (provider === 'mega') {
    if (!bridge.mega?.inspect) throw new Error('Vérification MEGA indisponible.');
    return bridge.mega.inspect(accountId, fileId === 'root' ? '' : fileId);
  }
  if (!bridge.google.inspect) throw new Error('Vérification Google Drive indisponible.');
  return bridge.google.inspect(accountId, fileId);
}

/**
 * Met un seul fichier à la corbeille de son fournisseur.
 *
 * Aucun fournisseur n'est appelé en suppression définitive depuis ici : les
 * services du processus principal ne connaissent que la corbeille.
 */
export async function trashAccountFile(
  request: RemoteFileTrashRequest,
): Promise<RemoteFileTrashResult> {
  const bridge = getBridge();
  if (!bridge) throw new Error('Le nettoyage demande l’application Windows.');
  const provider = providerOf(request.accountId);
  if (provider === 'terabox') {
    if (!bridge.terabox?.trash) throw new Error('Mise à la corbeille TeraBox indisponible.');
    return bridge.terabox.trash(request);
  }
  if (provider === 'shadow') {
    if (!bridge.shadow?.trash) throw new Error('Mise à la corbeille Shadow Drive indisponible.');
    return bridge.shadow.trash(request);
  }
  if (provider === 'mega') {
    if (!bridge.mega?.trash) throw new Error('Mise à la corbeille MEGA indisponible.');
    return bridge.mega.trash(request);
  }
  if (!bridge.google.trash) throw new Error('Mise à la corbeille Google Drive indisponible.');
  return bridge.google.trash(request);
}

/** Lance un téléchargement réel (le processus principal écrit sur le disque). */
async function startTransfer(
  request: GoogleDownloadRequest & { provider?: ProviderId },
): Promise<void> {
  const bridge = getBridge();
  if (!bridge) return;
  if ((request.provider ?? providerOf(request.accountId)) === 'terabox') {
    if (!bridge.terabox) throw new Error('TeraBox indisponible.');
    return bridge.terabox.download(request);
  }
  if ((request.provider ?? providerOf(request.accountId)) === 'shadow') {
    if (!bridge.shadow) throw new Error('Shadow Drive indisponible.');
    return bridge.shadow.download(request);
  }
  if ((request.provider ?? providerOf(request.accountId)) === 'mega') {
    if (!bridge.mega) throw new Error('MEGA n’est disponible que dans l’application Windows.');
    return bridge.mega.download(request);
  }
  return bridge.google.download(request);
}

async function pauseRaw(provider: ProviderId, id: string): Promise<void> {
  const bridge = getBridge();
  if (!bridge) return;
  if (provider === 'terabox') return bridge.terabox?.pause(id);
  if (provider === 'shadow') return bridge.shadow?.pause(id);
  if (provider === 'mega') return bridge.mega?.pause(id);
  return bridge.google.pause(id);
}

async function resumeRaw(
  provider: ProviderId,
  id: string,
  remoteAccount?: string,
): Promise<boolean | void> {
  const bridge = getBridge();
  if (!bridge) return false;
  if (provider === 'terabox') return bridge.terabox?.resume(id);
  if (provider === 'shadow') return bridge.shadow?.resume(id);
  if (provider === 'mega') return bridge.mega?.resume(id);
  return bridge.google.resume(id, remoteAccount ?? '');
}

async function cancelRaw(provider: ProviderId, id: string): Promise<void> {
  const bridge = getBridge();
  if (!bridge) return;
  if (provider === 'terabox') return bridge.terabox?.cancel(id);
  if (provider === 'shadow') return bridge.shadow?.cancel(id);
  if (provider === 'mega') return bridge.mega?.cancel(id);
  return bridge.google.cancel(id);
}

const queue = new TransferQueue({ start: startTransfer, pause: pauseRaw, resume: resumeRaw, cancel: cancelRaw });
export const downloadAccount = async (request: GoogleDownloadRequest & { provider?: ProviderId }) => queue.add({ ...request, provider: request.provider ?? providerOf(request.accountId) });
export const pauseTransfer = async (_provider: ProviderId, id: string) => queue.pause(id);
export const resumeTransfer = async (_provider: ProviderId, id: string, _account?: string) => queue.resume(id);
export const cancelTransfer = async (_provider: ProviderId, id: string) => queue.cancel(id);
export const setTransferLimit = (limit: number) => queue.setLimit(limit);
export const onTransferEvent = (listener: Parameters<TransferQueue['subscribe']>[0]) => queue.subscribe(listener);
export const observeTransferEvent = (event: Parameters<TransferQueue['observe']>[0]) => queue.observe(event);

/** Comptes MEGA connus du processus principal (aucune requête réseau). */
export async function megaAccounts(): Promise<MegaAccountInfo[]> {
  const bridge = getBridge();
  if (!bridge?.mega) return [];
  try {
    return await bridge.mega.accounts();
  } catch {
    return [];
  }
}

/** Ouvre la boîte de dialogue d'envoi, puis téléverse vers MEGA. */
export async function uploadToMega(
  accountId: string,
  folderId: string,
): Promise<{ sent: number }> {
  const bridge = getBridge();
  if (!bridge?.mega) throw new Error('MEGA n’est disponible que dans l’application Windows.');
  return bridge.mega.upload(accountId, folderId);
}

/** Suit la progression des téléversements MEGA. */
export function onMegaUpload(listener: (event: MegaUploadEvent) => void): () => void {
  const bridge = getBridge();
  // Un pont incomplet ne doit jamais emporter l'interface : une méthode absente
  // signifie « aucun événement à suivre », pas « écran interrompu ».
  if (typeof bridge?.mega?.onUpload !== 'function') return () => undefined;
  return bridge.mega.onUpload(listener);
}
