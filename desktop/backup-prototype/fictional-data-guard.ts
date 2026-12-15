/**
 * Expérience coopérative FICTIVE uniquement. Aucun chemin de production accepté.
 * Les versions qui n'emploient pas ce protocole ne sont pas protégées.
 */
import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export function acquireFictionalDataGuard(input: string): null | { release: () => 'released' | 'changed' } {
  const info = lstatSync(input), root = realpathSync(input), temp = realpathSync(tmpdir());
  const same = (a: string, b: string) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  if (!info.isDirectory() || info.isSymbolicLink() || !same(dirname(root), temp) || !/^BOITIER-INSTANCE-FICTIF-[A-Za-z0-9]{6}$/.test(basename(root)) || readFileSync(join(root, 'marqueur.txt'), 'utf8') !== 'BOITIER-INSTANCE-CI-FICTIF-v1') throw new Error('Laboratoire fictif interdit.');
  const appData = join(root, 'appdata-fictif'), appInfo = lstatSync(appData);
  if (!appInfo.isDirectory() || appInfo.isSymbolicLink() || !same(dirname(realpathSync(appData)), root)) throw new Error('Dossier fictif interdit.');
  const path = join(appData, 'verrou-donnees-fictif.lock');
  let handle: number;
  try { handle = openSync(path, 'wx', 0o600); }
  catch (cause) { if ((cause as NodeJS.ErrnoException).code === 'EEXIST') return null; throw cause; }
  const token = randomBytes(32).toString('hex');
  try { writeFileSync(handle, token); fsyncSync(handle); }
  finally { closeSync(handle); } // En cas d'échec, garder le verrou pour examen.
  let finished = false;
  return {
    release() {
      if (finished) return 'changed';
      finished = true;
      try {
        const lock = lstatSync(path);
        if (!lock.isFile() || lock.isSymbolicLink() || lock.size !== token.length || readFileSync(path, 'utf8') !== token) return 'changed';
        // Ce protocole ne protège pas contre un processus qui remplace le
        // fichier entre contrôle et suppression. Jamais pour des données réelles.
        unlinkSync(path);
        return 'released';
      } catch { return 'changed'; }
    },
  };
}
