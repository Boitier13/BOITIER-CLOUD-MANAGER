/** Fichiers de démonstration uniquement. Aucun adaptateur des vrais coffres. */
import { randomBytes } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { verifyDemo } from './demo.ts';

const FILE_NAME = /^BOITIER-ESSAI-FICTIF-[0-9a-f]{24}\.bcmtest$/;
const MAX_BYTES = 2 * 1024 * 1024 + 128;

function within(root: string, target: string): boolean {
  const from = process.platform === 'win32' ? root.toLowerCase() : root;
  const to = process.platform === 'win32' ? target.toLowerCase() : target;
  const diff = relative(from, to);
  return diff === '' || (diff !== '..' && !diff.startsWith(`..${sep}`) && !isAbsolute(diff));
}

/** Refuse les répertoires d'application même lorsqu'un lien pointe vers eux. */
async function safeDirectory(directory: string, forbiddenRoots: string[]): Promise<string> {
  if (!isAbsolute(directory) || forbiddenRoots.length === 0) throw new Error('Dossier non autorisé.');
  const actual = await realpath(directory);
  const roots = await Promise.all(forbiddenRoots.map((root) => realpath(root)));
  if (roots.some((root) => within(root, actual))) throw new Error('Dossier réservé aux applications : choisissez un autre emplacement.');
  return actual;
}

/** Vérifie AVANT de créer, puis crée un seul fichier nouveau sans remplacement. */
export async function writeFictionalFile(directory: string, key: string, archive: string, forbiddenRoots: string[]): Promise<{ name: string }> {
  verifyDemo(key, archive); // rejette également toute archive contenant d'autres données
  const folder = await safeDirectory(directory, forbiddenRoots);
  const name = `BOITIER-ESSAI-FICTIF-${randomBytes(12).toString('hex')}.bcmtest`;
  const file = join(folder, name);
  const bytes = Buffer.from(archive, 'base64');
  const handle = await open(file, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  // Relecture et vérification indépendantes ; un échec n'est jamais annoncé comme succès.
  await verifyFictionalFile(file, key, forbiddenRoots);
  return { name };
}

/** Lit un fichier d'essai validé ; le contenu reste dans le processus principal. */
export async function readFictionalFileArchive(file: string, key: string, forbiddenRoots: string[]): Promise<string> {
  if (!isAbsolute(file) || !FILE_NAME.test(basename(file))) throw new Error('Ce fichier ne porte pas le nom attendu pour un essai fictif.');
  const folder = await safeDirectory(dirname(file), forbiddenRoots);
  const resolved = join(folder, basename(file));
  const details = await lstat(resolved);
  if (!details.isFile() || details.isSymbolicLink() || details.size <= 0 || details.size > MAX_BYTES) throw new Error('Fichier fictif invalide.');
  const handle = await open(resolved, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0 || info.size > MAX_BYTES || info.size !== details.size) throw new Error('Fichier fictif invalide.');
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error('Fichier fictif incomplet.');
      offset += bytesRead;
    }
    const archive = bytes.toString('base64');
    verifyDemo(key, archive);
    return archive;
  } finally { await handle.close(); }
}

/** N'ouvre que les fichiers portant le nom et le format précis de cet essai. */
export async function verifyFictionalFile(file: string, key: string, forbiddenRoots: string[]): Promise<{ count: number; favoritesCount: number }> {
  const archive = await readFictionalFileArchive(file, key, forbiddenRoots);
  return verifyDemo(key, archive);
}
