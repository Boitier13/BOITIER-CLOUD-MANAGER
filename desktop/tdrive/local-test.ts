/** Préparation hors ligne d'un petit fichier de test. Aucun contenu n'est lu ni envoyé. */
import { lstat } from 'node:fs/promises';
import { basename } from 'node:path';

// Limite volontaire pour le premier essai, pas la limite générale du projet.
export const LOCAL_TEST_LIMIT = 10 * 1024 * 1024;
export type LocalTestInspection =
  | { status: 'ready'; name: string; size: number }
  | { status: 'not-file' | 'too-large' | 'unavailable' };

/** Le chemin est choisi par une boîte native ; il ne traverse pas le pont. */
export async function inspectLocalTestFile(path: string): Promise<LocalTestInspection> {
  try {
    // lstat refuse aussi les liens symboliques, pour cet essai initial.
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) return { status: 'not-file' };
    if (!Number.isSafeInteger(info.size) || info.size < 0) return { status: 'unavailable' };
    if (info.size > LOCAL_TEST_LIMIT) return { status: 'too-large' };
    return { status: 'ready', name: basename(path), size: info.size };
  } catch {
    return { status: 'unavailable' };
  }
}
