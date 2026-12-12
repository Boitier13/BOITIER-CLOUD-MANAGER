/** Contrôles purs de l'essai local : ne démarre aucune CLI et n'envoie rien. */
import { LOCAL_TEST_LIMIT } from './local-test.ts';

type ObjectData = Record<string, unknown>;
export type TestTarget = { driveId: number; folder: string; name: string; size: number };
export type DestinationCheck = 'free' | 'conflict' | 'unavailable';
export type TestOutcome = 'confirmed-metadata' | 'indeterminate';

function record(value: unknown): ObjectData | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectData : null;
}
function envelope(raw: string, command: string): ObjectData | null {
  try {
    const obj = record(JSON.parse(raw));
    return obj?.schema_version === 1 && obj.ok === true && obj.command === command ? record(obj.data) : null;
  } catch { return null; }
}
function validSegment(value: string): boolean {
  return value.length > 0 && value !== '.' && value !== '..' && value.trim() === value && !/[\\/\u0000-\u001f\u007f]/.test(value);
}
export function validTarget(target: TestTarget): boolean {
  if (!target || typeof target.name !== 'string' || typeof target.folder !== 'string') return false;
  if (!Number.isSafeInteger(target.driveId) || target.driveId <= 0 || !validSegment(target.name)) return false;
  if (!Number.isSafeInteger(target.size) || target.size < 0 || target.size > LOCAL_TEST_LIMIT) return false;
  if (target.folder === '/') return true;
  if (!target.folder.startsWith('/') || target.folder.endsWith('/')) return false;
  return target.folder.slice(1).split('/').every(validSegment);
}
function driveMatches(value: unknown, target: TestTarget): boolean {
  return record(value)?.id === target.driveId;
}
function targetPath(target: TestTarget): string {
  return `${target.folder === '/' ? '' : target.folder}/${target.name}`;
}
function entriesFor(raw: string, target: TestTarget): ObjectData[] | null {
  if (!validTarget(target)) return null;
  const data = envelope(raw, 'ls');
  if (!data || !driveMatches(data.drive, target) || data.path !== target.folder || !Array.isArray(data.entries)) return null;
  const entries = data.entries.map(record);
  // Un listing inattendu ne prouve jamais que le nom est libre.
  if (entries.some((entry) => !entry || typeof entry.name !== 'string' || !validSegment(entry.name) || (entry.type !== 'file' && entry.type !== 'folder'))) return null;
  return entries as ObjectData[];
}

/** Liste strictement validée. Cette vérification n'est pas atomique avec l'envoi. */
export function checkTestDestination(raw: string, target: TestTarget): DestinationCheck {
  const entries = entriesFor(raw, target);
  if (!entries) return 'unavailable';
  return entries.some((entry) => entry.name === target.name) ? 'conflict' : 'free';
}

/** Retourne seulement une confirmation de métadonnées, jamais une preuve du contenu. */
export function assessTestUpload(putRaw: string, listingRaw: string, target: TestTarget): TestOutcome {
  const data = envelope(putRaw, 'put');
  const sent = record(data?.entry);
  const entries = entriesFor(listingRaw, target);
  if (!data || !sent || !entries || !driveMatches(data.drive, target) || sent.type !== 'file' || sent.path !== targetPath(target) || sent.name !== target.name) return 'indeterminate';
  if (!Number.isSafeInteger(sent.msg_id) || (sent.msg_id as number) <= 0 || (sent.size === undefined ? 0 : sent.size) !== target.size) return 'indeterminate';
  const matches = entries.filter((entry) => entry.name === target.name);
  if (matches.length !== 1) return 'indeterminate';
  const found = matches[0];
  if (found.type !== 'file' || found.path !== targetPath(target) || found.msg_id !== sent.msg_id || (found.size === undefined ? 0 : found.size) !== target.size) return 'indeterminate';
  return 'confirmed-metadata';
}
