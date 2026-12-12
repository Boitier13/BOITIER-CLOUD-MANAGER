/** Orchestration de l'essai unique ; les adaptateurs concrets ne sont pas encore raccordés. */
import { checkTestDestination, validTarget, type TestTarget } from './test-safety.ts';
import type { TestUploadJournal } from './test-journal.ts';

export type AttemptResult =
  | { status: 'blocked'; reason: 'invalid-source' | 'destination-conflict' | 'destination-unavailable' | 'journal' | 'service' }
  | { status: 'indeterminate' }
  | { status: 'confirmed-metadata' };

export type TestAttemptDependencies = {
  journal: Pick<TestUploadJournal, 'begin' | 'confirm'>;
  /** Revalide le fichier sélectionné avant l'essai. */
  sourceUnchanged: () => Promise<boolean>;
  /** Réponse brute de ls. Jamais journalisée. */
  listDestination: () => Promise<string>;
  /** Envoi unique ; cet adaptateur doit imposer le même fichier et la même cible. */
  putOnce: () => Promise<string>;
};

/** Ne relance jamais. Après l'intention durable, toute erreur reste indéterminée. */
export async function runTestAttempt(target: TestTarget, deps: TestAttemptDependencies): Promise<AttemptResult> {
  target = { ...target };
  if (!validTarget(target)) return { status: 'blocked', reason: 'destination-unavailable' };
  try {
    if (!await deps.sourceUnchanged()) return { status: 'blocked', reason: 'invalid-source' };
  } catch { return { status: 'blocked', reason: 'invalid-source' }; }

  let before: string;
  try { before = await deps.listDestination(); }
  catch { return { status: 'blocked', reason: 'destination-unavailable' }; }
  const check = checkTestDestination(before, target);
  if (check !== 'free') return { status: 'blocked', reason: check === 'conflict' ? 'destination-conflict' : 'destination-unavailable' };
  // La consultation distante peut durer : recontrôler le fichier juste avant l'intention.
  try {
    if (!await deps.sourceUnchanged()) return { status: 'blocked', reason: 'invalid-source' };
  } catch { return { status: 'blocked', reason: 'invalid-source' }; }

  let id: string;
  try { id = await deps.journal.begin(target); }
  catch { return { status: 'blocked', reason: 'journal' }; }

  try {
    // Toute erreur après l'intention est indéterminée, même si la CLI paraît avoir échoué.
    const receipt = await deps.putOnce();
    const after = await deps.listDestination();
    await deps.journal.confirm(id, receipt, after);
    return { status: 'confirmed-metadata' };
  } catch { return { status: 'indeterminate' }; }
}
