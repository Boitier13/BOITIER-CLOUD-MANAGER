/** Gestion prudente d'un service TDrive lancé par BOITIER. */
import { execFile, spawn } from 'node:child_process';
import { runDiagnosticCommand } from './diagnostic.ts';

type Child = { pid?: number; exitCode: number | null; signalCode: NodeJS.Signals | null; on: (event: 'error', cb: (err: Error) => void) => unknown };
type Dependencies = {
  statusPid: (exe: string) => Promise<number | null>;
  start: (exe: string) => Child;
  stop: (exe: string) => Promise<void>;
  wait: () => Promise<void>;
};

export async function tdriveStatusPid(exe: string): Promise<number | null> {
  try {
    const obj: unknown = JSON.parse(await runDiagnosticCommand(exe, 'status'));
    if (!obj || typeof obj !== 'object') return null;
    const value = obj as Record<string, unknown>;
    if (value.schema_version !== 1 || value.ok !== true || value.command !== 'status' || !value.data || typeof value.data !== 'object' || Array.isArray(value.data)) return null;
    const pid = (value.data as Record<string, unknown>).pid;
    return typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0 ? pid : null;
  } catch { return null; }
}
const realDependencies: Dependencies = {
  statusPid: tdriveStatusPid,
  start: (exe) => spawn(exe, ['daemon', 'start'], { stdio: 'ignore', windowsHide: true, shell: false }),
  stop: (exe) => new Promise((resolve, reject) => {
    execFile(exe, ['daemon', 'stop', '--timeout', '5s'], { timeout: 8000, windowsHide: true, shell: false }, (error) => error ? reject(new Error('Arrêt indisponible')) : resolve());
  }),
  wait: () => new Promise((resolve) => setTimeout(resolve, 400)),
};

export type ServiceStart = 'owned' | 'already-running' | 'unavailable' | 'busy';
export type ServiceStop = 'stopped' | 'not-owned' | 'unavailable' | 'busy';

/** Pas de kill, pas de réinitialisation ; la GUI est protégée par le verrou TDrive. */
export class OwnedTDriveService {
  private child: Child | null = null;
  private operation = false;
  private readonly exe: string;
  private readonly deps: Dependencies;
  constructor(exe: string, deps: Dependencies = realDependencies) {
    this.exe = exe;
    this.deps = deps;
  }

  async start(): Promise<ServiceStart> {
    if (this.operation) return 'busy';
    this.operation = true;
    try {
      // Ne jamais s'approprier ni arrêter un service existant d'origine inconnue.
      if (await this.deps.statusPid(this.exe)) return 'already-running';
      let child: Child;
      try { child = this.deps.start(this.exe); } catch { return 'unavailable'; }
      // Garder la référence même si le démarrage est lent : ne pas perdre la
      // possibilité de demander un arrêt gracieux quand le service répondra.
      this.child = child;
      let failed = false;
      child.on('error', () => { failed = true; });
      if (!child.pid) return 'unavailable';
      for (let i = 0; i < 15; i++) {
        if (failed || child.exitCode !== null || child.signalCode !== null) return 'unavailable';
        const pid = await this.deps.statusPid(this.exe);
        if (pid === child.pid) { this.child = child; return 'owned'; }
        if (pid !== null) return 'already-running';
        await this.deps.wait();
      }
      // Un démarrage lent peut encore aboutir : ne jamais le tuer ni le considérer comme possédé.
      return 'unavailable';
    } finally { this.operation = false; }
  }

  hasUnresolvedProcess(): boolean {
    return Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  async isOwnedAndRunning(): Promise<boolean> {
    const child = this.child;
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return false;
    return (await this.deps.statusPid(this.exe)) === child.pid;
  }

  /** Sérialise les opérations BOITIER et refuse d'utiliser un service non possédé. */
  async runExclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.operation) throw new Error('Service occupé');
    this.operation = true;
    try {
      if (!await this.isOwnedAndRunning()) throw new Error('Service non possédé');
      return await work();
    } finally { this.operation = false; }
  }

  /** Arrêt gracieux uniquement à la demande explicite et si le PID est toujours le nôtre. */
  async stop(): Promise<ServiceStop> {
    if (this.operation) return 'busy';
    this.operation = true;
    try {
      if (!await this.isOwnedAndRunning()) return 'not-owned';
      try { await this.deps.stop(this.exe); }
      catch { return 'unavailable'; }
      // Une commande acceptée ne suffit pas à prouver que le verrou est libéré.
      for (let i = 0; i < 15; i++) {
        if (this.child && (this.child.exitCode !== null || this.child.signalCode !== null)) { this.child = null; return 'stopped'; }
        await this.deps.wait();
      }
      return 'unavailable';
    } finally { this.operation = false; }
  }
}
