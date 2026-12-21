/**
 * Plan de nettoyage des doublons probables.
 *
 * Le critère est volontairement explicite : même nom normalisé et même taille
 * exacte. L'inventaire ne contient pas d'empreinte de contenu, donc ce module
 * ne prétend jamais qu'un fichier est identique à coup sûr. Il choisit un
 * exemplaire à conserver et marque les autres comme candidats à la corbeille ;
 * l'exécution revérifie ensuite chaque fichier chez le fournisseur.
 */

import type { InventoryEntry } from './inventoryFormat';

export interface DuplicateGroup {
  id: number;
  /** Nom affiché (celui de l'exemplaire conservé). */
  name: string;
  size: number;
  keeper: InventoryEntry;
  candidates: InventoryEntry[];
  /** Espace récupérable si toutes les copies candidates partent. */
  potentialBytes: number;
}

export interface DuplicateCandidate {
  id: string;
  groupId: number;
  keeper: InventoryEntry;
  candidate: InventoryEntry;
}

export interface DuplicatePlan {
  groups: DuplicateGroup[];
  candidates: DuplicateCandidate[];
  candidateCount: number;
  potentialBytes: number;
}

/**
 * Ordre de conservation demandé pour les comptes, du plus prioritaire au
 * moins prioritaire. La comparaison utilise la partie locale normalisée :
 * elle reconnaît aussi les identifiants Shadow Drive du type
 * `boitier.first7-3384`, rattachés à `boitierfirst7`.
 */
export const ACCOUNT_PRIORITY_EMAILS = [
  'boitierecup@gmail.com',
  'boitierfirst7@gmail.com',
  'boitierfirst8@gmail.com',
  'boitierfirst82@gmail.com',
  'saturninyoukpo8@gmail.com',
  'saturninyoukpo13@gmail.com',
  'saturninyoukpo82@gmail.com',
  'firstboitier1@gmail.com',
  'firstboitier2@gmail.com',
  'firstboitier3@gmail.com',
  'firstboitier1+2@gmail.com',
  'firstboitier1+3@gmail.com',
  'firstboitier1+4@gmail.com',
  'firstboitier1+5@gmail.com',
] as const;

const PROVIDER_RANK: Record<string, number> = {
  terabox: 0,
  shadow: 1,
  gdrive: 2,
  mega: 3,
};

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Nom comparable : casse, accents, ponctuation et espaces ignorés. */
export function normalizeDuplicateName(name: string): string {
  return stripAccents(name)
    .toLocaleLowerCase('fr-FR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function accountPriorityKey(value: string): string {
  let local = stripAccents(value.trim().toLocaleLowerCase('fr-FR'));
  if (local.includes('@')) local = local.split('@')[0] ?? local;
  // Les identifiants Shadow Drive portent souvent un suffixe numérique
  // (`boitier.first7-3384`) qui ne fait pas partie du nom du compte.
  local = local.replace(/-\d+$/, '');
  const plus = local.indexOf('+');
  const base = (plus >= 0 ? local.slice(0, plus) : local).replace(/[^a-z0-9]/g, '');
  const suffix = plus >= 0 ? local.slice(plus + 1).replace(/[^a-z0-9]/g, '') : '';
  return suffix ? `${base}+${suffix}` : base;
}

const ACCOUNT_RANK = new Map(
  ACCOUNT_PRIORITY_EMAILS.map((email, index) => [accountPriorityKey(email), index]),
);

/** Rang du compte dans l'ordre demandé ; les comptes inconnus passent après. */
export function accountPriorityRank(entry: InventoryEntry): number {
  const key = accountPriorityKey(entry.accountEmail || entry.accountName || '');
  return ACCOUNT_RANK.get(key) ?? ACCOUNT_PRIORITY_EMAILS.length + 100;
}

export function providerPriorityRank(provider: string): number {
  return PROVIDER_RANK[provider] ?? 99;
}

function temporaryPenalty(path: string): number {
  return /(^|\/)(provisoire|temporaire|temporary|temp|tmp)(\/|\s|-|_)/i.test(path) ? 1 : 0;
}

function compareKeeper(a: InventoryEntry, b: InventoryEntry): number {
  return (
    providerPriorityRank(a.provider) - providerPriorityRank(b.provider) ||
    accountPriorityRank(a) - accountPriorityRank(b) ||
    temporaryPenalty(a.path) - temporaryPenalty(b.path) ||
    a.path.split('/').length - b.path.split('/').length ||
    a.path.length - b.path.length ||
    collator.compare(a.path, b.path)
  );
}

function compareCandidate(a: InventoryEntry, b: InventoryEntry): number {
  // On traite d'abord les copies des fournisseurs les moins prioritaires :
  // si l'utilisateur arrête après le lot de test, les exemplaires restants
  // sont ceux qu'il préfère conserver.
  return (
    providerPriorityRank(b.provider) - providerPriorityRank(a.provider) ||
    accountPriorityRank(b) - accountPriorityRank(a) ||
    collator.compare(a.path, b.path)
  );
}

function physicalKey(entry: InventoryEntry): string {
  return `${entry.provider}\0${entry.remoteAccountId ?? ''}\0${entry.remoteId ?? ''}`;
}

function eligible(entry: InventoryEntry): boolean {
  // Telegram n'a pas de corbeille : rien de ce compte ne peut être mis à la
  // corbeille, et rien n'y serait conservable à la place d'ailleurs. Les
  // fichiers Telegram restent hors plan — aucune suppression proposée.
  if (entry.provider === 'telegram') return false;
  return (
    entry.kind === 'file' &&
    entry.status === 'OK' &&
    entry.size > 0 &&
    Boolean(entry.remoteId) &&
    Boolean(entry.remoteAccountId)
  );
}

/**
 * Construit le plan à partir d'un inventaire complet.
 *
 * Un même identifiant distant vu plusieurs fois (dossier partagé qui boucle,
 * fichier monté à deux endroits) est exclu : « supprimer » l'une des vues
 * supprimerait le fichier lui-même, y compris l'exemplaire à conserver.
 */
export function buildDuplicatePlan(entries: InventoryEntry[]): DuplicatePlan {
  const physicalCounts = new Map<string, number>();
  for (const entry of entries) {
    if (!eligible(entry)) continue;
    const key = physicalKey(entry);
    physicalCounts.set(key, (physicalCounts.get(key) ?? 0) + 1);
  }

  const bySignature = new Map<string, InventoryEntry[]>();
  for (const entry of entries) {
    if (!eligible(entry) || physicalCounts.get(physicalKey(entry)) !== 1) continue;
    const key = `${normalizeDuplicateName(entry.name)}\0${entry.size}`;
    const group = bySignature.get(key);
    if (group) group.push(entry);
    else bySignature.set(key, [entry]);
  }

  const groups: DuplicateGroup[] = [];
  for (const members of bySignature.values()) {
    if (members.length < 2) continue;
    const ordered = [...members].sort(compareKeeper);
    const keeper = ordered[0] as InventoryEntry;
    const candidates = ordered.slice(1).sort(compareCandidate);
    groups.push({
      id: 0,
      name: keeper.name,
      size: keeper.size,
      keeper,
      candidates,
      potentialBytes: keeper.size * candidates.length,
    });
  }

  groups.sort(
    (a, b) =>
      b.potentialBytes - a.potentialBytes ||
      b.size - a.size ||
      collator.compare(a.name, b.name),
  );
  groups.forEach((group, index) => {
    group.id = index + 1;
  });

  const candidates: DuplicateCandidate[] = groups.flatMap((group) =>
    group.candidates.map((candidate, index) => ({
      id: `${group.id}:${index + 1}`,
      groupId: group.id,
      keeper: group.keeper,
      candidate,
    })),
  );

  return {
    groups,
    candidates,
    candidateCount: candidates.length,
    potentialBytes: groups.reduce((total, group) => total + group.potentialBytes, 0),
  };
}
