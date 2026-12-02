/**
 * Collecte de l'inventaire : parcours récursif des métadonnées, en lecture
 * seule, via les sessions déjà ouvertes par l'application.
 *
 * Aucun contenu de fichier n'est téléchargé : seuls les listages de dossiers
 * existants (`listFolder`, déjà utilisé par l'explorateur) sont chaînés. Un
 * dossier inaccessible produit une ligne d'erreur et le parcours continue
 * avec le reste du compte, puis avec les autres comptes.
 */

import { PROVIDERS, type Account } from '../data/catalog';
import type { GoogleFile } from './bridge';
import { listFolder } from './cloud';
import { messageLisible } from './errors';
import { isRealAccount, realAccountId } from './google';
import {
  sortInventoryEntries,
  type InventoryEntry,
} from './inventoryFormat';

export type { InventoryEntry } from './inventoryFormat';

export interface InventoryProgress {
  accountIndex: number;
  accountCount: number;
  accountName: string;
  providerName: string;
  /** Dossier en cours de lecture (`/` = racine du compte). */
  currentPath: string;
  foldersRead: number;
  entriesFound: number;
  files: number;
  folders: number;
  errors: number;
}

export interface CollectInventoryOptions {
  includeFolders: boolean;
  includeFiles: boolean;
  onProgress?: (progress: InventoryProgress) => void;
  /** Renvoyé par l'écran : vaut `true` quand l'utilisateur annule. */
  shouldCancel?: () => boolean;
}

/** Garde-fous : au-delà, l'inventaire signale une limite au lieu de boucler. */
export const MAX_INVENTORY_ENTRIES = 200_000;
export const MAX_INVENTORY_DEPTH = 50;

interface PendingFolder {
  folderId: string;
  path: string;
  depth: number;
  /** Identifiants des dossiers ancêtres : garde-fou contre les cycles. */
  ancestors: ReadonlySet<string>;
}

function joinRemotePath(parent: string, name: string): string {
  return parent === '/' ? `/${name}` : `${parent}/${name}`;
}

function errorEntry(
  account: Account,
  path: string,
  message: string,
  remoteAccountId = '',
): InventoryEntry {
  const provider = PROVIDERS[account.provider];
  return {
    provider: account.provider,
    providerName: provider.name,
    accountName: account.name,
    accountEmail: account.email,
    remoteId: '',
    remoteAccountId,
    path,
    parentPath: path === '/' ? '' : path.slice(0, path.lastIndexOf('/')) || '/',
    name: path === '/' ? '(Racine)' : (path.split('/').filter(Boolean).pop() ?? path),
    kind: 'error',
    size: 0,
    modified: '',
    mimeType: '',
    status: 'Erreur',
    message,
  };
}

function toEntry(
  account: Account,
  file: GoogleFile,
  path: string,
  remoteAccountId: string,
): InventoryEntry {
  const provider = PROVIDERS[account.provider];
  const parentPath = path.slice(0, path.lastIndexOf('/')) || '/';
  return {
    provider: account.provider,
    providerName: provider.name,
    accountName: account.name,
    accountEmail: account.email,
    remoteId: file.id,
    remoteAccountId,
    path,
    parentPath,
    name: file.name,
    kind: file.kind,
    size: file.kind === 'file' ? Math.max(0, Number(file.size) || 0) : 0,
    modified: typeof file.modified === 'string' ? file.modified : '',
    mimeType: file.mimeType ?? '',
    status: 'OK',
    message: '',
  };
}

/**
 * Inventorie les comptes donnés, l'un après l'autre.
 *
 * Les comptes sont parcourus séquentiellement, dossier par dossier : les
 * fournisseurs (Google notamment) sanctionnent les rafales, et un export
 * d'inventaire n'a pas besoin d'aller vite — il doit aller au bout.
 */
export async function collectInventory(
  accounts: Account[],
  options: CollectInventoryOptions,
): Promise<{ entries: InventoryEntry[]; cancelled: boolean }> {
  const entries: InventoryEntry[] = [];
  let cancelled = false;
  // Compteurs entretenus à chaque ajout : republier la progression ne doit
  // pas relire tout l'inventaire (ce serait quadratique sur un gros compte).
  const counts = { files: 0, folders: 0, errors: 0 };
  const add = (entry: InventoryEntry): InventoryEntry => {
    entries.push(entry);
    if (entry.status === 'Erreur') counts.errors += 1;
    else if (entry.kind === 'file') counts.files += 1;
    else if (entry.kind === 'folder') counts.folders += 1;
    return entry;
  };

  const publish = (
    account: Account,
    accountIndex: number,
    currentPath: string,
    foldersRead: number,
  ) => {
    options.onProgress?.({
      accountIndex,
      accountCount: accounts.length,
      accountName: account.name,
      providerName: PROVIDERS[account.provider].name,
      currentPath,
      foldersRead,
      entriesFound: entries.length,
      files: counts.files,
      folders: counts.folders,
      errors: counts.errors,
    });
  };

  for (let accountIndex = 0; accountIndex < accounts.length; accountIndex += 1) {
    const account = accounts[accountIndex];
    if (options.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    if (!isRealAccount(account)) {
      add(errorEntry(account, '/', 'Compte non relié à un fournisseur : inventaire impossible.'));
      continue;
    }
    const remoteId = realAccountId(account);
    if (!remoteId) {
      add(errorEntry(account, '/', 'Identifiant du compte introuvable : reconnectez le compte.'));
      continue;
    }

    if (options.includeFolders) {
      add({
        provider: account.provider,
        providerName: PROVIDERS[account.provider].name,
        accountName: account.name,
        accountEmail: account.email,
        remoteId: 'root',
        remoteAccountId: remoteId,
        path: '/',
        parentPath: '',
        name: '(Racine)',
        kind: 'folder',
        size: 0,
        modified: '',
        mimeType: '',
        status: 'OK',
        message: 'Racine du compte',
      });
    }

    const pending: PendingFolder[] = [
      { folderId: 'root', path: '/', depth: 0, ancestors: new Set(['root']) },
    ];
    let foldersRead = 0;
    let accountStopped = false;
    // Pointeur de lecture plutôt que `shift()` : retirer la tête d'un grand
    // tableau à chaque dossier rendrait le parcours quadratique.
    let pendingIndex = 0;

    while (pendingIndex < pending.length && !accountStopped) {
      if (options.shouldCancel?.()) {
        cancelled = true;
        break;
      }
      const folder = pending[pendingIndex] as PendingFolder;
      pendingIndex += 1;
      publish(account, accountIndex, folder.path, foldersRead);

      let children: GoogleFile[];
      try {
        children = await listFolder(remoteId, folder.folderId);
      } catch (cause) {
        add(
          errorEntry(
            account,
            folder.path,
            `Dossier illisible : ${messageLisible(cause) || 'le fournisseur a refusé la lecture.'}`,
            remoteId,
          ),
        );
        foldersRead += 1;
        continue;
      }
      foldersRead += 1;

      const ordered = [...children].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' });
      });

      for (const child of ordered) {
        if (entries.length >= MAX_INVENTORY_ENTRIES) {
          add(
            errorEntry(
              account,
              folder.path,
              `Limite de sécurité atteinte (${MAX_INVENTORY_ENTRIES} lignes) : inventaire interrompu pour ce compte.`,
              remoteId,
            ),
          );
          accountStopped = true;
          break;
        }
        const childPath = joinRemotePath(folder.path, child.name || 'Sans nom');
        if (child.kind === 'folder') {
          if (options.includeFolders) add(toEntry(account, child, childPath, remoteId));
          if (folder.ancestors.has(child.id)) {
            // Cycle (dossier partagé qui se contient lui-même) : on le signale
            // sur la ligne du dossier plutôt que de tourner indéfiniment.
            const row = entries[entries.length - 1];
            if (options.includeFolders && row && row.path === childPath) {
              row.status = 'Erreur';
              row.message = 'Dossier déjà présent parmi ses ancêtres : parcours arrêté ici pour éviter une boucle.';
              counts.folders -= 1;
              counts.errors += 1;
            }
            continue;
          }
          if (folder.depth + 1 > MAX_INVENTORY_DEPTH) {
            add(
              errorEntry(account, childPath, `Profondeur maximale (${MAX_INVENTORY_DEPTH}) atteinte : sous-dossiers non parcourus.`, remoteId),
            );
            continue;
          }
          pending.push({
            folderId: child.id,
            path: childPath,
            depth: folder.depth + 1,
            ancestors: new Set([...folder.ancestors, child.id]),
          });
        } else if (options.includeFiles) {
          add(toEntry(account, child, childPath, remoteId));
        }
      }
      publish(account, accountIndex, folder.path, foldersRead);
    }
    if (cancelled) break;
  }

  return { entries: sortInventoryEntries(entries), cancelled };
}
