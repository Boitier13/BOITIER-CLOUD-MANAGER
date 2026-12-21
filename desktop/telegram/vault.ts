/**
 * Coffre Telegram : session MTProto, identifiants API et canal de stockage,
 * chiffrés par Windows (DPAPI). La session ne quitte jamais ce fichier.
 */
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Protect, Unprotect } from '../google/vault.ts';

export interface TelegramStorageInfo {
  channelId: string;
  accessHash: string;
  title: string;
}

export interface TelegramStoredAccount {
  /** `telegram-<id utilisateur>` — identifiant stable du compte. */
  id: string;
  userId: string;
  name: string;
  phone: string;
  username?: string;
  /** Application Telegram enregistrée sur my.telegram.org (semi-identifiant). */
  apiId: number;
  apiHash: string;
  /** StringSession GramJS sauvegardée (secret : chiffré par le coffre). */
  session: string;
  /** Canal privé de stockage créé par l'application. */
  storage: TelegramStorageInfo;
  usedBytes: number;
  quotaBytes: number;
}

export class TelegramVault {
  private readonly path: string;
  private readonly protect: Protect;
  private readonly unprotect: Unprotect;
  private data: TelegramStoredAccount[] | null = null;
  private failed = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(dir: string, protect: Protect, unprotect: Unprotect) {
    this.path = join(dir, 'telegram-accounts.enc');
    this.protect = protect;
    this.unprotect = unprotect;
  }

  private async load(): Promise<void> {
    if (this.data) return;
    if (this.failed) throw new Error('Coffre Telegram illisible : aucune modification possible.');
    let cipher: Buffer;
    try {
      cipher = await readFile(this.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.data = [];
        return;
      }
      this.failed = true;
      throw new Error('Coffre Telegram inaccessible.');
    }
    try {
      const plain = this.unprotect(cipher);
      if (!plain) throw new Error();
      const value: unknown = JSON.parse(plain);
      if (
        !Array.isArray(value) ||
        !value.every(
          (v) =>
            v &&
            typeof v.id === 'string' &&
            typeof v.userId === 'string' &&
            typeof v.session === 'string' &&
            typeof v.apiId === 'number' &&
            typeof v.apiHash === 'string' &&
            typeof v.storage?.channelId === 'string' &&
            typeof v.storage?.accessHash === 'string',
        )
      ) {
        throw new Error();
      }
      this.data = value as TelegramStoredAccount[];
    } catch {
      this.failed = true;
      throw new Error('Coffre Telegram illisible : aucune modification possible.');
    }
  }

  async accounts(): Promise<TelegramStoredAccount[]> {
    await this.queue;
    await this.load();
    return this.data!.map((account) => ({ ...account }));
  }

  async change(
    fn: (accounts: TelegramStoredAccount[]) => TelegramStoredAccount[],
  ): Promise<void> {
    const operation = this.queue.then(async () => {
      await this.load();
      const next = fn(this.data!.map((account) => ({ ...account })));
      const cipher = this.protect(JSON.stringify(next));
      if (!cipher) throw new Error('Le chiffrement Windows est indisponible : compte non enregistré.');
      await mkdir(join(this.path, '..'), { recursive: true });
      await writeFile(`${this.path}.tmp`, cipher, { mode: 0o600 });
      await rename(`${this.path}.tmp`, this.path);
      this.data = next;
      await copyFile(this.path, `${this.path}.bak`).catch(() => undefined);
    });
    this.queue = operation.catch(() => undefined);
    await operation;
  }
}
