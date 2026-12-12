/**
 * Exécution contrôlée du nettoyage des doublons.
 *
 * Ce module ne fait confiance ni au plan affiché ni à l'ancienneté de
 * l'inventaire : avant chaque mise à la corbeille, il relit l'exemplaire à
 * conserver et la copie candidate chez le fournisseur, puis compare le nom,
 * la taille et la date à ce que l'inventaire avait vu. Au moindre écart, la
 * copie est ignorée et le motif est consigné dans le rapport.
 */

import type {
  GoogleFile,
  RemoteFileExpectation,
  RemoteFileTrashRequest,
  RemoteFileTrashResult,
} from './bridge';
import type { DuplicateCandidate } from './duplicates';
import type { InventoryEntry } from './inventoryFormat';

export type DuplicateCleanupStatus = 'trashed' | 'skipped' | 'error';

export interface DuplicateCleanupResult {
  candidateId: string;
  groupId: number;
  status: DuplicateCleanupStatus;
  message: string;
  candidate: InventoryEntry;
  keeper: InventoryEntry;
}

export interface DuplicateCleanupProgress {
  /** Nombre d'éléments déjà traités. */
  current: number;
  total: number;
  item: DuplicateCandidate;
  phase: 'checking' | 'done';
  result?: DuplicateCleanupResult;
}

export interface DuplicateCleanupOptions {
  shouldCancel?: () => boolean;
  onProgress?: (progress: DuplicateCleanupProgress) => void;
  inspect: (accountId: string, fileId: string) => Promise<GoogleFile>;
  trash: (request: RemoteFileTrashRequest) => Promise<RemoteFileTrashResult>;
  /** Pause entre deux suppressions réussies : les fournisseurs sanctionnent les rafales. */
  delayMs?: number;
}

export function expectationOf(entry: InventoryEntry): RemoteFileExpectation {
  return {
    name: entry.name,
    size: entry.size,
    ...(entry.modified ? { modified: entry.modified } : {}),
  };
}

function sameInstant(a?: string, b?: string): boolean {
  if (!a || !b) return true;
  const left = Date.parse(a);
  const right = Date.parse(b);
  if (Number.isNaN(left) || Number.isNaN(right)) return a === b;
  return Math.abs(left - right) < 1000;
}

/** Renvoie `null` si le fichier relu correspond à l'inventaire, sinon le motif d'écart. */
export function expectationMismatch(actual: GoogleFile, expected: InventoryEntry): string | null {
  if (actual.kind !== 'file') return 'l’élément relu n’est plus un fichier';
  if (actual.name !== expected.name) {
    return `le nom a changé (« ${actual.name} » au lieu de « ${expected.name} »)`;
  }
  if (Number(actual.size) !== expected.size) {
    return `la taille a changé (${Number(actual.size)} au lieu de ${expected.size} octets)`;
  }
  if (!sameInstant(actual.modified, expected.modified)) {
    return 'la date de modification a changé depuis l’inventaire';
  }
  return null;
}

function remoteKey(entry: InventoryEntry): string {
  return `${entry.provider}\0${entry.remoteAccountId ?? ''}\0${entry.remoteId ?? ''}`;
}

function delay(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function messageOf(cause: unknown): string {
  return cause instanceof Error && cause.message
    ? cause.message
    : 'le fournisseur a refusé l’opération sans explication';
}

/**
 * Traite les candidats un par un, dans l'ordre du plan.
 *
 * Après trois échecs consécutifs sur le même compte, ses copies restantes
 * sont ignorées pour ce lot : une session expirée ou une vérification de
 * sécurité ne doit pas transformer le nettoyage en rafale d'erreurs.
 */
export async function executeDuplicateCleanup(
  items: DuplicateCandidate[],
  options: DuplicateCleanupOptions,
): Promise<{ results: DuplicateCleanupResult[]; cancelled: boolean }> {
  const { inspect, trash } = options;
  const results: DuplicateCleanupResult[] = [];
  const keeperChecks = new Map<string, Promise<GoogleFile>>();
  const accountFailures = new Map<string, number>();
  let cancelled = false;

  const inspectKeeper = (keeper: InventoryEntry): Promise<GoogleFile> => {
    const key = remoteKey(keeper);
    let pending = keeperChecks.get(key);
    if (!pending) {
      pending = inspect(keeper.remoteAccountId as string, keeper.remoteId as string);
      keeperChecks.set(key, pending);
    }
    return pending;
  };

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index] as DuplicateCandidate;
    if (options.shouldCancel?.()) {
      cancelled = true;
      break;
    }

    options.onProgress?.({ current: index, total: items.length, item, phase: 'checking' });
    const { candidate, keeper } = item;
    const accountKey = `${candidate.provider}\0${candidate.remoteAccountId ?? ''}`;
    let result: DuplicateCleanupResult;

    if ((accountFailures.get(accountKey) ?? 0) >= 3) {
      result = {
        candidateId: item.id,
        groupId: item.groupId,
        status: 'skipped',
        message: 'Compte suspendu pour ce lot après trois échecs consécutifs.',
        candidate,
        keeper,
      };
    } else if (remoteKey(candidate) === remoteKey(keeper)) {
      result = {
        candidateId: item.id,
        groupId: item.groupId,
        status: 'skipped',
        message: 'La copie et l’exemplaire conservé désignent le même fichier distant.',
        candidate,
        keeper,
      };
    } else {
      try {
        const kept = await inspectKeeper(keeper);
        const keeperMismatch = expectationMismatch(kept, keeper);
        if (keeperMismatch) {
          throw new Error(`Exemplaire à conserver non confirmé : ${keeperMismatch}.`);
        }
        if (kept.size !== candidate.size) {
          throw new Error('L’exemplaire relu ne correspond plus au groupe de doublons.');
        }

        const actual = await inspect(
          candidate.remoteAccountId as string,
          candidate.remoteId as string,
        );
        const mismatch = expectationMismatch(actual, candidate);
        if (mismatch) {
          result = {
            candidateId: item.id,
            groupId: item.groupId,
            status: 'skipped',
            message: `Copie ignorée : ${mismatch}.`,
            candidate,
            keeper,
          };
        } else {
          await trash({
            accountId: candidate.remoteAccountId as string,
            fileId: candidate.remoteId as string,
            expected: expectationOf(candidate),
          });
          result = {
            candidateId: item.id,
            groupId: item.groupId,
            status: 'trashed',
            message: 'Fichier mis à la corbeille du service.',
            candidate,
            keeper,
          };
        }
      } catch (cause) {
        result = {
          candidateId: item.id,
          groupId: item.groupId,
          status: 'error',
          message: messageOf(cause),
          candidate,
          keeper,
        };
      }
    }

    if (result.status === 'error') {
      accountFailures.set(accountKey, (accountFailures.get(accountKey) ?? 0) + 1);
    } else if (result.status === 'trashed') {
      accountFailures.set(accountKey, 0);
    }
    results.push(result);
    options.onProgress?.({
      current: index + 1,
      total: items.length,
      item,
      phase: 'done',
      result,
    });

    if (result.status === 'trashed' && index < items.length - 1) {
      await delay(options.delayMs ?? 120);
    }
  }

  return { results, cancelled };
}

function csvCell(value: string | number): string {
  let text = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rapport CSV du lot : une ligne par copie traitée, avec l'exemplaire conservé en regard. */
export function duplicateCleanupReportToCsv(
  results: DuplicateCleanupResult[],
  generatedAt = new Date(),
): string {
  const lines = [
    [
      'Date du traitement',
      'Groupe',
      'Résultat',
      'Cloud',
      'Compte',
      'Adresse du compte',
      'Chemin traité',
      'Nom',
      'Taille (octets)',
      'Exemplaire conservé',
      'Message',
    ]
      .map(csvCell)
      .join(';'),
  ];
  for (const result of results) {
    lines.push(
      [
        generatedAt.toISOString(),
        result.groupId,
        result.status === 'trashed'
          ? 'Mis à la corbeille'
          : result.status === 'skipped'
            ? 'Ignoré'
            : 'Échec',
        result.candidate.providerName,
        result.candidate.accountName,
        result.candidate.accountEmail,
        result.candidate.path,
        result.candidate.name,
        result.candidate.size,
        `${result.keeper.providerName} | ${result.keeper.accountName} | ${result.keeper.path}`,
        result.message,
      ]
        .map(csvCell)
        .join(';'),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
