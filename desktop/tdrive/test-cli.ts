/** Adaptateur CLI interne de l'essai unique. */
import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { LOCAL_TEST_LIMIT } from './local-test.ts';
import { validTarget, type TestTarget } from './test-safety.ts';

type Snapshot = { path: string; name: string; size: number; mtimeMs: number; ctimeMs: number; dev: number; ino: number };
type Exec = (executable: string, args: string[], timeoutMs: number) => Promise<string>;

/** Exécute sans shell et ne transmet jamais stderr ou les détails d'erreur au renderer. */
const exec: Exec = (executable, args, timeoutMs) => new Promise((resolve, reject) => {
  execFile(executable, args, { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true, shell: false }, (error, stdout) => {
    if (error) reject(new Error('Commande TDrive indisponible'));
    else resolve(stdout);
  });
});

async function snapshot(path: string): Promise<Snapshot> {
  if (!isAbsolute(path)) throw new Error('Fichier inaccessible');
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || !Number.isSafeInteger(info.size) || info.size < 0 || info.size > LOCAL_TEST_LIMIT) throw new Error('Fichier non admissible');
  return { path, name: basename(path), size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs, dev: info.dev, ino: info.ino };
}

/** Chemins détenus par le processus principal après sélection native, jamais par le renderer. */
export async function createTestCliAdapter(executable: string, localPath: string, target: TestTarget, execute: Exec = exec) {
  target = { ...target };
  if (!isAbsolute(executable) || basename(executable).toLowerCase() !== 'tdrive.exe' || !validTarget(target)) throw new Error('Cible invalide');
  const source = await snapshot(localPath);
  if (source.name !== target.name || source.size !== target.size) throw new Error('Fichier modifié');
  const destination = `${target.folder === '/' ? '' : target.folder}/${target.name}`;
  const common = ['--json', '--non-interactive', '--drive-id', String(target.driveId)];
  return {
    sourceUnchanged: async (): Promise<boolean> => {
      try {
        const now = await snapshot(source.path);
        return now.name === source.name && now.size === source.size && now.mtimeMs === source.mtimeMs && now.ctimeMs === source.ctimeMs && now.dev === source.dev && now.ino === source.ino;
      } catch { return false; }
    },
    listDestination: () => execute(executable, ['ls', ...common, '--timeout', '30s', target.folder], 40_000),
    // Un éventuel timeout ou une erreur après démarrage ne prouvent pas l'absence d'envoi.
    putOnce: () => execute(executable, ['put', ...common, '--timeout', '10m', source.path, destination], 620_000),
  };
}
