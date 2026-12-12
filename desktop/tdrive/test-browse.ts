/** Lecteurs et dossiers : filtrage de réponses de la CLI, sans connexion réseau. */
import { validTarget } from './test-safety.ts';

type Data = Record<string, unknown>;
function record(value: unknown): Data | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Data : null;
}
function dataOf(raw: string, command: string): Data | null {
  try {
    const value = record(JSON.parse(raw));
    return value?.schema_version === 1 && value.ok === true && value.command === command ? record(value.data) : null;
  } catch { return null; }
}
function validFolder(driveId: number, folder: string): boolean {
  return validTarget({ driveId, folder, name: 'validation', size: 0 });
}

/** Rejette toute liste incomplète ou douteuse ; jamais de lien d'invitation. */
export function parseTestDrives(raw: string): { id: number; title: string }[] | null {
  const data = dataOf(raw, 'drives');
  if (!data || !Array.isArray(data.drives) || data.drives.length > 1000) return null;
  const output: { id: number; title: string }[] = [];
  const ids = new Set<number>();
  for (const value of data.drives) {
    const drive = record(value);
    if (!drive || typeof drive.id !== 'number' || !Number.isSafeInteger(drive.id) || drive.id <= 0 || ids.has(drive.id) || typeof drive.title !== 'string' || !drive.title.trim() || drive.title.length > 500 || /[\u0000-\u001f\u007f]/.test(drive.title)) return null;
    ids.add(drive.id);
    output.push({ id: drive.id, title: drive.title });
  }
  return output;
}

/** Ne retourne que les dossiers enfants directs et refuse une réponse ambiguë. */
export function parseTestFolders(raw: string, driveId: number, folder: string): { name: string; path: string }[] | null {
  if (!validFolder(driveId, folder)) return null;
  const data = dataOf(raw, 'ls');
  const drive = record(data?.drive);
  if (!data || drive?.id !== driveId || data.path !== folder || !Array.isArray(data.entries) || data.entries.length > 100_000) return null;
  const paths = new Set<string>();
  const output: { name: string; path: string }[] = [];
  for (const value of data.entries) {
    const entry = record(value);
    if (!entry || (entry.type !== 'file' && entry.type !== 'folder') || typeof entry.name !== 'string') return null;
    if (entry.type !== 'folder') continue;
    const path = `${folder === '/' ? '' : folder}/${entry.name}`;
    if (!validFolder(driveId, path) || entry.path !== path || paths.has(path)) return null;
    paths.add(path);
    output.push({ name: entry.name, path });
  }
  return output;
}
