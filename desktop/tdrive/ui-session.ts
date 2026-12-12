/** Parcours local expérimental. Les chemins locaux restent dans le processus principal. */
import { execFile } from 'node:child_process';
import { inspectTDrive } from './diagnostic.ts';
import { inspectLocalTestFile, type LocalTestInspection } from './local-test.ts';
import { parseTestDrives, parseTestFolders } from './test-browse.ts';
import { TestUploadJournal, type JournalState } from './test-journal.ts';
import { OwnedTDriveService } from './owned-service.ts';
import { runOwnedTestAttempt } from './owned-attempt.ts';
import { validTarget, type TestTarget } from './test-safety.ts';
import type { AttemptResult } from './test-attempt.ts';

type Drive = { id: number; title: string };
type Folder = { name: string; path: string };
type FileInfo = Extract<LocalTestInspection, { status: 'ready' }>;
export type SessionState = {
  service: 'inactive' | 'owned';
  drives: Drive[];
  selectedDrive: number | null;
  folder: string;
  folders: Folder[];
  file: FileInfo | null;
  journal: JournalState;
};
export type SessionDependencies = {
  inspect: typeof inspectTDrive;
  newService: (path: string) => OwnedTDriveService;
  command: (path: string, args: string[]) => Promise<string>;
  send: typeof runOwnedTestAttempt;
};
const dependencies: SessionDependencies = {
  inspect: inspectTDrive,
  newService: (path) => new OwnedTDriveService(path),
  command: (path, args) => new Promise((resolve, reject) => {
    execFile(path, args, { timeout: 40000, maxBuffer: 2 * 1024 * 1024, windowsHide: true, shell: false }, (error, stdout) => {
      if (error) reject(new Error('CLI inaccessible')); else resolve(stdout);
    });
  }),
  send: runOwnedTestAttempt,
};

export class TDriveTestSession {
  private exe: string | null = null;
  private service: OwnedTDriveService | null = null;
  private drives: Drive[] = [];
  private selectedDrive: number | null = null;
  private folder = '/';
  private folders: Folder[] = [];
  private file: FileInfo | null = null;
  private localPath: string | null = null;
  private readonly journal: TestUploadJournal;
  private readonly deps: SessionDependencies;
  constructor(dataDir: string, deps: SessionDependencies = dependencies) {
    this.journal = new TestUploadJournal(dataDir);
    this.deps = deps;
  }
  async state(): Promise<SessionState> {
    return { service: this.service ? 'owned' : 'inactive', drives: [...this.drives], selectedDrive: this.selectedDrive, folder: this.folder, folders: [...this.folders], file: this.file, journal: await this.journal.state() };
  }
  async start(path: string): Promise<void> {
    if (this.service) throw new Error('Service déjà actif');
    const diagnostic = await this.deps.inspect(path);
    if (diagnostic.cli !== 'compatible') throw new Error('CLI incompatible');
    const service = this.deps.newService(path);
    const started = await service.start();
    // Un processus lent peut devenir prêt après le délai : conserver sa référence
    // pour que l'utilisateur puisse demander plus tard un arrêt gracieux.
    if (started === 'owned' || service.hasUnresolvedProcess()) { this.exe = path; this.service = service; }
    if (started !== 'owned') throw new Error(started === 'already-running' ? 'Un autre service TDrive est actif' : 'Service non démarré ; fermez TDrive graphique');
    // Garder la possibilité d'arrêter le service même si la liste échoue.
    await this.refreshDrives();
  }
  private async execute(args: string[]): Promise<string> {
    const exe = this.exe, service = this.service;
    if (!exe || !service) throw new Error('Service non démarré');
    return service.runExclusive(async () => {
      if (!await service.isOwnedAndRunning()) throw new Error('Service indisponible');
      const raw = await this.deps.command(exe, args);
      if (!await service.isOwnedAndRunning()) throw new Error('Service indisponible');
      return raw;
    });
  }
  async refreshDrives(): Promise<void> {
    const raw = await this.execute(['drives', '--json', '--non-interactive', '--timeout', '30s']);
    const drives = parseTestDrives(raw);
    if (!drives) throw new Error('Liste de lecteurs inaccessible');
    this.drives = drives; this.selectedDrive = null; this.folder = '/'; this.folders = [];
  }
  private async fetchFolder(driveId: number, folder: string): Promise<Folder[]> {
    const raw = await this.execute(['ls', '--json', '--non-interactive', '--drive-id', String(driveId), '--timeout', '30s', folder]);
    const folders = parseTestFolders(raw, driveId, folder);
    if (!folders) throw new Error('Dossier inaccessible');
    return folders;
  }
  async selectDrive(id: number): Promise<void> {
    if (!this.drives.some((drive) => drive.id === id)) throw new Error('Lecteur inconnu');
    const folders = await this.fetchFolder(id, '/');
    this.selectedDrive = id; this.folder = '/'; this.folders = folders;
  }
  async openFolder(path: string): Promise<void> {
    if (!this.selectedDrive || !this.folders.some((folder) => folder.path === path)) throw new Error('Dossier inconnu');
    const folders = await this.fetchFolder(this.selectedDrive, path);
    this.folder = path; this.folders = folders;
  }
  async up(): Promise<void> {
    if (!this.selectedDrive || this.folder === '/') throw new Error('Dossier parent indisponible');
    const idx = this.folder.lastIndexOf('/');
    const folder = idx <= 0 ? '/' : this.folder.slice(0, idx);
    const folders = await this.fetchFolder(this.selectedDrive, folder);
    this.folder = folder; this.folders = folders;
  }
  async chooseLocal(path: string): Promise<LocalTestInspection> {
    const result = await inspectLocalTestFile(path);
    this.file = result.status === 'ready' ? result : null;
    this.localPath = result.status === 'ready' ? path : null;
    return result;
  }
  async summary(): Promise<{ drive: string; folder: string; file: string; size: number } | null> {
    const drive = this.drives.find((d) => d.id === this.selectedDrive);
    if (!this.exe || !this.service || !drive || !this.localPath || !this.file || (await this.journal.state()).status !== 'empty') return null;
    const target: TestTarget = { driveId: drive.id, folder: this.folder, name: this.file.name, size: this.file.size };
    if (!validTarget(target)) return null;
    return { drive: drive.title, folder: this.folder, file: this.file.name, size: this.file.size };
  }
  /** Réservé à l'appel IPC après confirmation native explicite. */
  async sendConfirmed(): Promise<AttemptResult> {
    if (!await this.summary() || !this.exe || !this.service || !this.selectedDrive || !this.localPath || !this.file) return { status: 'blocked', reason: 'journal' };
    const target: TestTarget = { driveId: this.selectedDrive, folder: this.folder, name: this.file.name, size: this.file.size };
    return this.deps.send(this.exe, this.localPath, target, { service: this.service, journal: this.journal });
  }
  async stop(): Promise<void> {
    if (!this.service) return;
    const result = await this.service.stop();
    if (result !== 'stopped') throw new Error('Arrêt non confirmé ; aucun processus n’a été fermé de force');
    this.service = null; this.exe = null; this.drives = []; this.selectedDrive = null; this.folder = '/'; this.folders = [];
  }
}
