/**
 * Façade indépendante du protocole Web non officiel.
 *
 * Lecture et téléchargement dominent ; la seule écriture est la mise à la
 * corbeille d'un fichier précis, revérifiée avant et après l'appel.
 */
import { TeraBoxVault, type TeraBoxStoredAccount } from './vault.ts';
import { TeraBoxWebClient } from './web-client.ts';
import type { TeraBoxEntry, TeraBoxReader, WebReaderFactory } from './provider.ts';
import { sourceSequentielle, type FluxBrut, type SourceOctets } from '../passerelle.ts';
import { mkdir } from 'node:fs/promises';
import { DownloadManager, relativeDir, type DownloadEvent } from '../google/downloads.ts';
import type { FolderPlan } from '../google/tree.ts';
import { mimeFromName, sortRemoteFiles, type RemoteFile } from '../mega/files.ts';
import {
  assertExpectedRemoteFile,
  type ExpectedRemoteFile,
} from '../remote-trash.ts';

function publicAccount(account: TeraBoxStoredAccount) {
  return { accountId: account.id, name: account.name, usedBytes: account.usedBytes, quotaBytes: account.quotaBytes, status: 'connected' as const };
}
function pathId(path: string): string { return `tb_${Buffer.from(path).toString('base64url')}`; }
function decodePath(id: string): string {
  if (!id || id === 'root') return '/';
  if (!/^tb_[A-Za-z0-9_-]{1,6000}$/.test(id)) throw new Error('Identifiant TeraBox invalide.');
  const path = Buffer.from(id.slice(3), 'base64url').toString('utf8');
  if (pathId(path) !== id || !path.startsWith('/') || path.split('/').some((s) => s === '.' || s === '..') || path.includes('\0')) throw new Error('Chemin TeraBox invalide.');
  return path;
}
function toFile(f: TeraBoxEntry): RemoteFile {
  return {
    id: pathId(f.path),
    name: f.name,
    kind: f.directory ? 'folder' : 'file',
    size: f.size,
    modified: f.modified,
    mimeType: f.directory ? 'terabox/folder' : mimeFromName(f.name),
    ...(f.category !== undefined ? { category: f.category } : {}),
  };
}
export class TeraBoxService {
  private readonly vault: TeraBoxVault;
  private readonly createWebReader: WebReaderFactory;
  private readonly transfers?: DownloadManager;
  private readonly fallbackDir?: () => Promise<string>;
  private readonly transferAccounts = new Map<string, string>();
  constructor(vault: TeraBoxVault, transport: typeof fetch = fetch, createWebReader?: WebReaderFactory,
    transferOptions?: { emit: (event: DownloadEvent) => void; fallbackDir: () => Promise<string> }) {
    this.vault = vault;
    this.createWebReader = createWebReader ?? ((session) => new TeraBoxWebClient(session, transport));
    this.fallbackDir = transferOptions?.fallbackDir;
    if (transferOptions) {
      this.transfers = new DownloadManager({ drive: '' } as never, (event) => {
        if (event.status === 'done') this.transferAccounts.delete(event.id);
        transferOptions.emit(event);
      }, transferOptions.fallbackDir, { adapter: {
        verifySize: true, stallProvider: 'TeraBox',
        readMeta: async (accountId, fileId) => {
          const reader = await this.client(accountId);
          if (!reader.fileMeta) throw new Error('Téléchargement TeraBox indisponible.');
          const meta = await reader.fileMeta(decodePath(fileId));
          return { mimeType: mimeFromName(meta.name), size: meta.size };
        },
        openMedia: (accountId, fileId, signal, from) =>
          this.openMedia(accountId, fileId, from ?? 0, signal),
      } });
    }
  }
  private async client(id: string): Promise<TeraBoxReader> {
    const account = (await this.vault.accounts()).find((a) => a.id === id);
    if (!account) throw new Error('Compte TeraBox inconnu : reconnectez-le.');
    const client = this.createWebReader(account.session);
    if (`terabox-${await client.identity()}` !== id) throw new Error('La session TeraBox ne correspond plus au compte attendu.');
    return client;
  }
  /** La session ne traverse pas les sorties publiques du service. */
  async connect(session: string, name: string, expectedId?: string) {
    name = name.trim();
    if (!name || name.length > 100) throw new Error('Indiquez un nom pour le compte TeraBox.');
    const client = this.createWebReader(session);
    const id = `terabox-${await client.identity()}`;
    if (expectedId && expectedId !== id) throw new Error('Ce compte TeraBox ne correspond pas au compte à reconnecter.');
    const quota = await client.quota();
    const account: TeraBoxStoredAccount = { id, name, session, ...quota };
    await this.vault.change((accounts) => [...accounts.filter((a) => a.id !== id), account]);
    return publicAccount(account);
  }
  async accounts() { return (await this.vault.accounts()).map(publicAccount); }
  async disconnect(id: string) {
    await this.vault.change((accounts) => accounts.filter((a) => a.id !== id));
    for (const [jobId, account] of this.transferAccounts) if (account === id) this.cancel(jobId);
  }
  async usage(id: string) {
    const client = await this.client(id); const quota = await client.quota();
    await this.vault.change((accounts) => accounts.map((a) => a.id === id ? { ...a, ...quota } : a));
    return quota;
  }
  async list(id: string, folder = 'root'): Promise<RemoteFile[]> {
    const client = await this.client(id);
    return sortRemoteFiles((await client.list(decodePath(folder))).map(toFile));
  }
  async search(id: string, query: string): Promise<RemoteFile[]> {
    const client = await this.client(id);
    return sortRemoteFiles((await client.search(query)).map(toFile));
  }
  async locate(id: string, fileId: string): Promise<{ id: string; name: string }[]> {
    // Verify account even though resolving the encoded path is local.
    await this.client(id);
    const segments = decodePath(fileId).split('/').filter(Boolean);
    segments.pop();
    let path = '';
    return segments.map((name) => { path += `/${name}`; return { id: pathId(path), name }; });
  }
  /** Relit un fichier précis en relisant son dossier parent. */
  async inspect(id: string, fileId: string): Promise<RemoteFile> {
    const client = await this.client(id);
    const path = decodePath(fileId);
    if (path === '/') throw new Error('Fichier TeraBox introuvable.');
    const parent = path.slice(0, path.lastIndexOf('/')) || '/';
    const found = (await client.list(parent)).find((entry) => entry.path === path);
    if (!found || found.directory) throw new Error('Fichier TeraBox introuvable.');
    return toFile(found);
  }

  /**
   * Met un fichier à la corbeille TeraBox, après double relecture.
   *
   * L'API Web étant non officielle, un refus ou une réponse ambiguë arrête le
   * lot pour ce compte plutôt que de continuer à l'aveugle.
   */
  async trash(request: {
    accountId: string;
    fileId: string;
    expected: ExpectedRemoteFile;
  }): Promise<{ trashed: true; name: string }> {
    const client = await this.client(request.accountId);
    if (!client.trash) throw new Error('Mise à la corbeille TeraBox indisponible.');
    const path = decodePath(request.fileId);
    const before = await this.inspect(request.accountId, request.fileId);
    assertExpectedRemoteFile(before, request.expected, 'TeraBox');
    await client.trash(path);
    try {
      await this.inspect(request.accountId, request.fileId);
      throw new Error('TeraBox n’a pas confirmé la mise à la corbeille.');
    } catch (cause) {
      if (cause instanceof Error && /introuvable/.test(cause.message)) {
        return { trashed: true, name: before.name };
      }
      throw cause;
    }
  }

  async recent(id: string, limit = 200): Promise<RemoteFile[]> {
    const client = await this.client(id); const pending = ['/']; const files: RemoteFile[] = [];
    let folders = 0;
    while (pending.length) {
      if (++folders > 200) throw new Error('Compte TeraBox trop volumineux pour lire les récents.');
      for (const entry of await client.list(pending.shift()!)) {
        if (entry.directory) pending.push(entry.path); else files.push(toFile(entry));
        if (pending.length + files.length > 5000) throw new Error('Compte TeraBox trop volumineux pour lire les récents.');
      }
    }
    return files.sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, Math.max(1, Math.min(500, limit)));
  }
  async prepareFolders(base: string, paths: string[]): Promise<void> {
    if (!Array.isArray(paths) || paths.length > 501 || paths.some((p) => typeof p !== 'string' || p.length > 4000)) throw new Error('Plan TeraBox invalide.');
    const root = base || await this.fallbackDir?.();
    if (!root) throw new Error('Dossier de destination indisponible.');
    for (const path of paths) await mkdir(relativeDir(root, path), { recursive: true });
  }
  /**
   * Ouvre le flux d'un fichier pour le lecteur local (et la reprise de
   * téléchargement) : plage `Range` quand le CDN l'accepte, sinon fichier
   * complet depuis le début — jamais de corps tronqué présenté comme tel.
   */
  async openMedia(
    accountId: string,
    fileId: string,
    from: number,
    signal: AbortSignal,
  ): Promise<{ body: ReadableStream<Uint8Array>; size: number; start: number; resumed: boolean }> {
    const reader = await this.client(accountId);
    if (!reader.fileMeta || !reader.openContent) throw new Error('Lecture TeraBox indisponible.');
    const meta = await reader.fileMeta(decodePath(fileId));
    const depart = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
    const response = await reader.openContent(meta.url, meta.size, meta.name, signal, depart);
    if (!response.body) throw new Error('Lecture TeraBox : fichier vide.');
    const partiel = response.status === 206;
    return { body: response.body, size: meta.size, start: partiel ? depart : 0, resumed: partiel };
  }

  async download(request: { id: string; accountId: string; fileId: string; name: string; size: number; dir?: string; subPath?: string }) {
    if (!this.transfers) throw new Error('Téléchargement TeraBox indisponible.');
    await this.client(request.accountId);
    if (this.transferAccounts.has(request.id) && this.transferAccounts.get(request.id) !== request.accountId) throw new Error('Transfert associé à un autre compte TeraBox.');
    this.transferAccounts.set(request.id, request.accountId);
    try { await this.transfers.start({ ...request, dir: request.dir ?? '' }, request.accountId); }
    catch (error) { this.transferAccounts.delete(request.id); throw error; }
  }
  pause(id: string) { this.transfers?.pause(id); }
  async resume(id: string) { const account = this.transferAccounts.get(id); return account && this.transfers ? this.transfers.resume(id, account) : false; }
  async cancel(id: string) { await this.transfers?.cancel(id); this.transferAccounts.delete(id); }

  /**
   * Source d'octets pour la passerelle Telegram : le lien TeraBox est ouvert
   * une fois, lu strictement dans l'ordre, jamais écrit sur le disque.
   *
   * Le lien sensible reste dans le processus principal ; en cas de coupure en
   * cours de flux, la seule reprise propre est de relancer l'envoi (aucune
   * plage HTTP n'est promise par ce service).
   */
  async source(accountId: string, fileId: string): Promise<SourceOctets> {
    const reader = await this.client(accountId);
    if (!reader.fileMeta || !reader.openContent) {
      throw new Error('Passerelle TeraBox indisponible pour ce compte.');
    }
    const meta = await reader.fileMeta(decodePath(fileId));
    const controleur = new AbortController();
    const ouvrir = async (): Promise<FluxBrut> => {
      const reponse = await reader.openContent!(
        meta.url,
        meta.size,
        meta.name,
        controleur.signal,
      );
      if (!reponse.body) throw new Error('TeraBox a renvoyé un fichier vide.');
      const lecteur = reponse.body.getReader();
      return {
        async suivant() {
          try {
            const { done, value } = await lecteur.read();
            return done ? null : value;
          } catch {
            if (controleur.signal.aborted) {
              throw new Error('Envoi TeraBox interrompu.');
            }
            throw new Error('Flux TeraBox interrompu : relancez l’envoi.');
          }
        },
        fermer() {
          void lecteur.cancel().catch(() => undefined);
        },
      };
    };
    const interne = sourceSequentielle(ouvrir);
    return {
      lire: (offset, longueur) => interne.lire(offset, longueur),
      fermer: () => {
        controleur.abort();
        interne.fermer();
      },
    };
  }

  async plan(id: string, folderId: string): Promise<FolderPlan> {
    const client = await this.client(id);
    const pending = [{ path: decodePath(folderId), relative: '', depth: 0 }];
    const result: FolderPlan = { files: [], folders: [], skipped: [], totalBytes: 0, truncated: false };
    while (pending.length) {
      const folder = pending.shift()!;
      for (const f of await client.list(folder.path)) {
        const path = folder.relative ? `${folder.relative}/${f.name}` : f.name;
        if (f.directory) {
          if (folder.depth >= 7 || result.folders.length >= 500) { result.truncated = true; continue; }
          result.folders.push(path); pending.push({ path: f.path, relative: path, depth: folder.depth + 1 });
        } else {
          if (result.files.length >= 2000) { result.truncated = true; continue; }
          result.files.push({ fileId: pathId(f.path), path, size: f.size, mimeType: mimeFromName(f.name) });
          result.totalBytes += f.size;
        }
      }
      if (result.files.length >= 2000 && pending.length) { result.truncated = true; break; }
    }
    return result;
  }
}
