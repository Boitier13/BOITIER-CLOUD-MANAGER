/** Raccordement interne, lancé uniquement après confirmation native. */
import { runTestAttempt, type AttemptResult } from './test-attempt.ts';
import { createTestCliAdapter } from './test-cli.ts';
import type { TestUploadJournal } from './test-journal.ts';
import type { TestTarget } from './test-safety.ts';
import type { OwnedTDriveService } from './owned-service.ts';

type Adapter = Awaited<ReturnType<typeof createTestCliAdapter>>;
type Dependencies = {
  journal: TestUploadJournal;
  service: OwnedTDriveService;
  /** Injection pour les tests ; en production utilise l'adaptateur sans shell. */
  createAdapter?: (executable: string, localPath: string, target: TestTarget) => Promise<Adapter>;
};

/** Les chemins doivent provenir du processus principal et la CLI avoir été vérifiée. */
export async function runOwnedTestAttempt(executable: string, localPath: string, target: TestTarget, deps: Dependencies): Promise<AttemptResult> {
  // Geler la cible pour que toutes les commandes utilisent exactement la même.
  const fixedTarget = Object.freeze({ ...target });
  let adapter: Adapter;
  try { adapter = await (deps.createAdapter ?? createTestCliAdapter)(executable, localPath, fixedTarget); }
  catch { return { status: 'blocked', reason: 'invalid-source' }; }
  try {
    return await deps.service.runExclusive(async () => {
      const requireOwned = async () => {
        if (!await deps.service.isOwnedAndRunning()) throw new Error('Service indisponible');
      };
      return runTestAttempt(fixedTarget, {
        journal: deps.journal,
        sourceUnchanged: adapter.sourceUnchanged,
        listDestination: async () => { await requireOwned(); return adapter.listDestination(); },
        putOnce: async () => { await requireOwned(); return adapter.putOnce(); },
      });
    });
  } catch {
    // Une exception inattendue après l'intention ne doit pas masquer un envoi possible.
    return (await deps.journal.state()).status === 'empty' ? { status: 'blocked', reason: 'service' } : { status: 'indeterminate' };
  }
}
