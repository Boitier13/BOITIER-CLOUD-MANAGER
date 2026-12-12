/** Journal de sécurité de l'essai local. Aucun appel réseau ou à la CLI. */
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assessTestUpload, validTarget, type TestTarget } from './test-safety.ts';

type Intent = { schema: 1; id: string; target: TestTarget; startedAt: string };
export type JournalState =
  | { status: 'empty' }
  | { status: 'indeterminate'; target?: TestTarget }
  | { status: 'confirmed-metadata'; target: TestTarget };

// Écriture exclusive : une intention précédente, même tronquée, bloque tout nouvel essai.
async function writeOnce(path: string, data: string): Promise<void> {
  const file = await open(path, 'wx', 0o600);
  try { await file.writeFile(data, 'utf8'); await file.sync(); }
  finally { await file.close(); }
}
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function parseIntent(raw: string): Intent | null {
  try {
    if (raw.length > 16_384) return null;
    const value = object(JSON.parse(raw));
    const target = object(value?.target);
    if (!value || value.schema !== 1 || typeof value.id !== 'string' || !/^[0-9a-f-]{36}$/.test(value.id) || typeof value.startedAt !== 'string' || !target || typeof target.driveId !== 'number' || typeof target.folder !== 'string' || typeof target.name !== 'string' || typeof target.size !== 'number') return null;
    const parsed: TestTarget = { driveId: target.driveId, folder: target.folder, name: target.name, size: target.size };
    return validTarget(parsed) ? { schema: 1, id: value.id, target: parsed, startedAt: value.startedAt } : null;
  } catch { return null; }
}
function isMissing(error: unknown): boolean {
  return object(error)?.code === 'ENOENT';
}

/** Une instance est prévue par profil utilisateur ; aucun effacement automatique. */
export class TestUploadJournal {
  private readonly dir: string;
  private readonly intentPath: string;
  private readonly receiptPath: string;
  constructor(dataDir: string) {
    this.dir = join(dataDir, 'tdrive-local-test');
    this.intentPath = join(this.dir, 'intent.json');
    this.receiptPath = join(this.dir, 'confirmed.json');
  }

  /** À appeler impérativement avant toute commande put. Ne contient aucun secret ni chemin local. */
  async begin(target: TestTarget): Promise<string> {
    if (!validTarget(target)) throw new Error('Cible invalide');
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const id = randomUUID();
    const intent: Intent = { schema: 1, id, target: { ...target }, startedAt: new Date().toISOString() };
    // N'autorise jamais un ancien résultat orphelin à confirmer une nouvelle intention.
    try { await readFile(this.receiptPath); throw new Error('Résultat préexistant'); }
    catch (error) { if (!isMissing(error)) throw new Error('Journal existant ou inaccessible'); }
    try { await writeOnce(this.intentPath, JSON.stringify(intent)); }
    catch { throw new Error('Journal existant ou inaccessible'); }
    return id;
  }

  /** Ne confirme qu'après validation des deux réponses ; ne les enregistre jamais. */
  async confirm(id: string, putRaw: string, listingRaw: string): Promise<void> {
    let raw: string;
    try { raw = await readFile(this.intentPath, 'utf8'); }
    catch { throw new Error('Journal inaccessible'); }
    const intent = parseIntent(raw);
    if (!intent || intent.id !== id) throw new Error('Intention incohérente');
    if (assessTestUpload(putRaw, listingRaw, intent.target) !== 'confirmed-metadata') throw new Error('Résultat indéterminé');
    try { await writeOnce(this.receiptPath, JSON.stringify({ schema: 1, id, outcome: 'confirmed-metadata' })); }
    catch { throw new Error('Confirmation impossible'); }
  }

  async state(): Promise<JournalState> {
    let raw: string;
    try { raw = await readFile(this.intentPath, 'utf8'); }
    catch (error) {
      if (!isMissing(error)) return { status: 'indeterminate' };
      // Un résultat sans intention n'autorise pas un nouvel essai.
      try { await readFile(this.receiptPath); return { status: 'indeterminate' }; }
      catch (receiptError) { return isMissing(receiptError) ? { status: 'empty' } : { status: 'indeterminate' }; }
    }
    const intent = parseIntent(raw);
    if (!intent) return { status: 'indeterminate' };
    const uncertain: JournalState = { status: 'indeterminate', target: intent.target };
    try {
      const resultRaw = await readFile(this.receiptPath, 'utf8');
      if (resultRaw.length > 1024) return uncertain;
      const receipt = object(JSON.parse(resultRaw));
      if (receipt?.schema === 1 && receipt.id === intent.id && receipt.outcome === 'confirmed-metadata') return { status: 'confirmed-metadata', target: intent.target };
      return uncertain;
    } catch { return uncertain; }
  }
}
