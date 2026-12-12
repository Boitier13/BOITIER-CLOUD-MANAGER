/** Diagnostic expérimental TDrive v2.4.0. Aucun transfert ni démarrage de service. */
import { execFile } from 'node:child_process';
import { basename } from 'node:path';

export type Diagnostic = {
  cli: 'compatible' | 'incompatible' | 'unavailable';
  version?: string;
  daemon: 'responding' | 'unavailable' | 'not-checked';
  driveSelected: boolean | null;
  vault: 'unavailable' | 'not-configured' | 'locked' | 'unlocked' | 'unknown';
};
type Command = 'version' | 'commands' | 'status';
type Run = (path: string, command: Command) => Promise<string>;

/** Aucun shell, aucun argument arbitraire et aucune sortie brute dans les journaux. */
export const runDiagnosticCommand: Run = (path, command) => new Promise((resolve, reject) => {
  const args = command === 'status' ? [command, '--json', '--non-interactive', '--timeout', '3s'] : [command, '--json'];
  execFile(path, args, { timeout: 6000, maxBuffer: 128 * 1024, windowsHide: true, shell: false }, (error, stdout) => {
    if (error) { reject(new Error('Commande indisponible')); return; }
    resolve(stdout);
  });
});

function dataOf(raw: string, command: Command): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const obj = value as Record<string, unknown>;
    if (obj.schema_version !== 1 || obj.ok !== true || obj.command !== command || !obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) return null;
    return obj.data as Record<string, unknown>;
  } catch { return null; }
}

/** Le chemin est choisi par l'utilisateur ; le nom seul ne prouve pas l'origine du binaire. */
export async function inspectTDrive(path: string, run: Run = runDiagnosticCommand): Promise<Diagnostic> {
  const empty: Diagnostic = { cli: 'unavailable', daemon: 'not-checked', driveSelected: null, vault: 'unknown' };
  if (basename(path).toLowerCase() !== 'tdrive.exe') return empty;
  try {
    const versionData = dataOf(await run(path, 'version'), 'version');
    if (!versionData || typeof versionData.version !== 'string') return empty;
    // Nous ne déduisons rien sur les versions non étudiées.
    const version = versionData.version;
    if (version !== 'v2.4.0' && version !== '2.4.0') return { ...empty, cli: 'incompatible' };
    if (versionData.protocol !== 3) return { ...empty, cli: 'incompatible', version };
    const manifest = dataOf(await run(path, 'commands'), 'commands');
    const entries = manifest?.commands;
    if (!Array.isArray(entries) || !['version', 'commands', 'status', 'drives', 'ls', 'mkdir', 'put'].every((name) => entries.some((e: unknown) => e && typeof e === 'object' && (e as Record<string, unknown>).name === name))) {
      return { ...empty, cli: 'incompatible', version };
    }
    const found: Diagnostic = { ...empty, cli: 'compatible', version, daemon: 'unavailable' };
    try {
      const status = dataOf(await run(path, 'status'), 'status');
      if (!status || typeof status.active_channel_id !== 'number' || !Number.isSafeInteger(status.active_channel_id) || typeof status.vault_available !== 'boolean' || typeof status.vault_configured !== 'boolean' || typeof status.vault_unlocked !== 'boolean') return found;
      const vault = !status.vault_available ? 'unavailable' : !status.vault_configured ? 'not-configured' : status.vault_unlocked ? 'unlocked' : 'locked';
      return { ...found, daemon: 'responding', driveSelected: status.active_channel_id !== 0, vault };
    } catch { return found; }
  } catch { return empty; }
}
