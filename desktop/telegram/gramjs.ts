/**
 * Session Telegram réelle (GramJS / MTProto).
 *
 * Une instance = une connexion pour un compte. L'interface ne voit jamais la
 * session : elle transite du coffre chiffré vers ce client, et inversement.
 */
import bigInt from 'big-integer';
import { Api, TelegramClient } from 'telegram';
// Chemins de fichiers explicites : le paquet telegram n'expose pas de
// « exports », et la résolution NodeNext refuse les index de dossier.
import { StringSession } from 'telegram/sessions/index.js';
import { computeCheck } from 'telegram/Password.js';
import { CustomFile } from 'telegram/client/uploads.js';
import { FileMigrateError } from 'telegram/errors/index.js';
import type {
  TelegramChannelChoice,
  TelegramEntry,
  TelegramIdentity,
  TelegramPart,
  TelegramSession,
  TelegramStorage,
} from './reader.ts';
import { dirFromCaption, extFromMime, nomFichier } from './paths.ts';
import { estLectureLibre, lireEnTeteTDrive, projeterTDrive } from './tdrive.ts';
import type { CorpsDocument, LigneCanal } from './tdrive.ts';

/** Part de 512 Ko : maximum accepté par upload.getFile. */
const PART_SIZE = 512 * 1024;
/** Nombre de messages lus par page d'historique. */
const PAGE_SIZE = 100;
/** Délai de respiration entre deux pages (anti FloodWait). */
const PAGE_PAUSE_MS = 40;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value && typeof (value as { toJSNumber?: () => number }).toJSNumber === 'function') {
    return (value as { toJSNumber: () => number }).toJSNumber();
  }
  return Number(String(value)) || 0;
}

function dateToMs(raw: unknown): number {
  if (raw instanceof Date) return raw.getTime();
  const seconds = Number(raw);
  // Les dates TL sont en secondes ; les millisecondes déjà converties passent telles quelles.
  return seconds > 1e12 ? seconds : Math.round(seconds * 1000);
}

/** Corps document d'un message ; null pour tout le reste du canal. */
function corpsDe(msg: Api.Message): CorpsDocument | null {
  const media = msg.media;
  if (!(media instanceof Api.MessageMediaDocument)) return null;
  const doc = media.document;
  if (!(doc instanceof Api.Document)) return null;
  const attribute = doc.attributes.find(
    (a): a is Api.DocumentAttributeFilename => a instanceof Api.DocumentAttributeFilename,
  );
  return {
    docId: String(doc.id),
    accessHash: String(doc.accessHash),
    fileReference: Buffer.from(doc.fileReference ?? []),
    dcId: Number(doc.dcId) || 2,
    size: toNumber(doc.size),
    mimeType: String(doc.mimeType ?? 'application/octet-stream'),
    nomAttribut: (attribute?.fileName ?? '').trim(),
  };
}

/** Un message document hors journal TDrive devient une entrée. */
function entryFromMessage(msg: Api.Message): TelegramEntry | null {
  const doc = corpsDe(msg);
  if (!doc) return null;
  const fallback = `fichier-${msg.id}${extFromMime(doc.mimeType)}`;
  return {
    messageId: msg.id,
    docId: doc.docId,
    docAccessHash: doc.accessHash,
    fileReference: doc.fileReference,
    dcId: doc.dcId,
    name: nomFichier(doc.nomAttribut, fallback),
    dir: dirFromCaption(msg.message),
    size: doc.size,
    mimeType: doc.mimeType,
    date: dateToMs(msg.date),
  };
}

export class GramSession implements TelegramSession {
  private readonly client: TelegramClient;
  private readonly apiId: number;
  private readonly apiHash: string;
  private readonly persistent: boolean;
  private phone = '';
  private phoneCodeHash = '';

  constructor(apiId: number, apiHash: string, session: string) {
    this.apiId = apiId;
    this.apiHash = apiHash;
    this.persistent = Boolean(session);
    this.client = new TelegramClient(new StringSession(session), apiId, apiHash, {
      connectionRetries: 5,
    });
  }

  async open(): Promise<void> {
    await this.client.connect();
    if (this.persistent && !(await this.client.checkAuthorization())) {
      await this.close();
      throw new Error('Session Telegram expirée : reconnectez ce compte.');
    }
  }

  async whoAmI(): Promise<TelegramIdentity> {
    const me = await this.client.getMe();
    const prenom = String(me.firstName ?? '').trim();
    const nom = String(me.lastName ?? '').trim();
    const username = me.username ? String(me.username) : undefined;
    const phone = String(me.phone ?? this.phone ?? '');
    const name = [prenom, nom].filter(Boolean).join(' ') || username || phone || 'Compte Telegram';
    return { userId: String(me.id), name, phone, username };
  }

  /** Canaux du compte, du plus récent au plus ancien (choix du canal de stockage). */
  async listChannels(): Promise<TelegramChannelChoice[]> {
    if (!this.client.connected) await this.client.connect();
    const canaux: TelegramChannelChoice[] = [];
    for await (const dialog of this.client.iterDialogs({ limit: 400 })) {
      const entity = dialog.entity;
      if (!(entity instanceof Api.Channel)) continue;
      canaux.push({
        id: String(entity.id),
        accessHash: String(entity.accessHash ?? '0'),
        title: String(entity.title ?? 'Canal sans titre'),
        date: Number(dialog.date ?? entity.date ?? 0),
      });
    }
    canaux.sort((a, b) => b.date - a.date);
    return canaux;
  }

  async sendCode(phone: string): Promise<void> {
    const result = await this.client.sendCode({ apiId: this.apiId, apiHash: this.apiHash }, phone);
    this.phone = phone;
    this.phoneCodeHash = String(result?.phoneCodeHash ?? '');
    if (!this.phoneCodeHash) throw new Error('Telegram n’a pas transmis de code : réessayez.');
  }

  async submitCode(code: string): Promise<'ok' | 'password'> {
    if (!this.phone || !this.phoneCodeHash) {
      throw new Error('La demande de code a expiré : recommencez la connexion.');
    }
    // Saisie du code longue : la socket MTProto peut avoir été coupée entre
    // l'envoi et la validation. `connect()` est idempotent.
    if (!this.client.connected) await this.client.connect();
    try {
      const result = await this.client.invoke(
        new Api.auth.SignIn({
          phoneNumber: this.phone,
          phoneCodeHash: this.phoneCodeHash,
          phoneCode: code.trim(),
        }),
      );
      if (result instanceof Api.auth.AuthorizationSignUpRequired) {
        throw new Error('Aucun compte Telegram pour ce numéro.');
      }
      return 'ok';
    } catch (cause) {
      if ((cause as { errorMessage?: string })?.errorMessage === 'SESSION_PASSWORD_NEEDED') {
        return 'password';
      }
      throw cause;
    }
  }

  async checkPassword(password: string): Promise<'ok'> {
    if (!this.client.connected) await this.client.connect();
    const challenge = await this.client.invoke(new Api.account.GetPassword());
    const proof = await computeCheck(challenge, password);
    await this.client.invoke(new Api.auth.CheckPassword({ password: proof }));
    return 'ok';
  }

  async finalize(): Promise<{ identity: TelegramIdentity; session: string }> {
    const identity = await this.whoAmI();
    const session = (this.client.session as StringSession).save();
    return { identity, session };
  }

  async ensureStorage(title: string, existing?: TelegramStorage): Promise<TelegramStorage> {
    if (existing) {
      try {
        await this.client.getMessages(this.channelEntity(existing), { limit: 1 });
        return existing;
      } catch {
        // Canal perdu ou accessHash périmé : on retombe sur la recherche.
      }
    }
    for await (const dialog of this.client.iterDialogs({ limit: 400 })) {
      const entity = dialog.entity;
      if (entity instanceof Api.Channel && String(entity.title ?? '') === title) {
        return {
          channelId: String(entity.id),
          accessHash: String(entity.accessHash ?? '0'),
          title,
        };
      }
    }
    // `about` est obligatoire dans le schéma TL (`title:string about:string`,
    // sans flag) : sans lui, GramJS sérialise `undefined` et plante sur
    // `undefined.constructor` — le canal n'était jamais créé (correctif 0.27.3).
    const created = await this.client.invoke(
      new Api.channels.CreateChannel({ title, broadcast: true, about: '' }),
    );
    if (!('chats' in created)) throw new Error('Création du canal Telegram impossible.');
    const channel = created.chats.find((chat): chat is Api.Channel => chat instanceof Api.Channel);
    if (!channel) throw new Error('Création du canal Telegram impossible.');
    return { channelId: String(channel.id), accessHash: String(channel.accessHash), title };
  }

  async history(
    storage: TelegramStorage,
    limit: number,
  ): Promise<{ entries: TelegramEntry[]; truncated: boolean }> {
    const entity = this.channelEntity(storage);
    let offsetId = 0;
    let scanned = 0;
    const messageBound = Math.max(limit * 3, 3000);
    const messages: Api.Message[] = [];
    // Canal TDrive : le journal doit être lu en entier (les mkdir anciens
    // fondent les chemins). Canal classique : arrêt dès `limit` documents,
    // comme avant.
    let canalTdrive = false;
    let documents = 0;
    while (scanned < messageBound) {
      const page = await this.client.getMessages(entity, {
        limit: PAGE_SIZE,
        ...(offsetId ? { offsetId } : {}),
      });
      if (!page.length) break;
      for (const msg of page) {
        scanned += 1;
        messages.push(msg);
        if (!canalTdrive && lireEnTeteTDrive(msg.message)) canalTdrive = true;
        if (msg.media instanceof Api.MessageMediaDocument) documents += 1;
      }
      // Hors TDrive, l'arrêt reste celui d'avant : `limit` documents.
      // Un en-tête TDX1 plus bas rendrait le journal incomplet — on préfère
      // alors le lire en entier (canal réellement géré par TDrive).
      if (!canalTdrive && documents >= limit) break;
      const derniere = page[page.length - 1];
      if (!derniere || page.length < PAGE_SIZE) break;
      offsetId = derniere.id;
      await sleep(PAGE_PAUSE_MS);
    }
    // Les pages arrivent du plus récent au plus ancien : le journal TDrive
    // se rejoue dans l'ordre chronologique ascendant.
    messages.reverse();
    const lignes: LigneCanal[] = messages.map((msg) => ({
      msgId: msg.id,
      date: dateToMs(msg.date),
      texte: typeof msg.message === 'string' ? msg.message : '',
      doc: corpsDe(msg),
      enTete: lireEnTeteTDrive(msg.message),
    }));
    const { entrees, reclames } = projeterTDrive(lignes);
    const entries = [...entrees];
    for (let i = 0; i < messages.length && entries.length < limit; i += 1) {
      if (!estLectureLibre(lignes[i], reclames)) continue;
      const entry = entryFromMessage(messages[i]);
      if (entry) entries.push(entry);
    }
    return { entries, truncated: entries.length >= limit };
  }

  async getMessage(storage: TelegramStorage, messageId: number): Promise<TelegramEntry | null> {
    const page = await this.client.getMessages(this.channelEntity(storage), { ids: messageId });
    const msg = page[0];
    if (!msg) return null;
    return entryFromMessage(msg);
  }

  async sendFile(
    storage: TelegramStorage,
    dir: string,
    name: string,
    localPath: string,
    size: number,
    onProgress: (received: number) => void,
  ): Promise<TelegramEntry> {
    const message = await this.client.sendFile(this.channelEntity(storage), {
      // CustomFile lit le disque par morceaux : un film de 1,5 Go ne passe
      // jamais en mémoire.
      file: new CustomFile(name, size, localPath),
      caption: dir,
      forceDocument: true,
      workers: 4,
      progressCallback: (received) => onProgress(toNumber(received)),
    });
    const entry = entryFromMessage(message);
    if (!entry) throw new Error('Telegram a publié le message sans fichier.');
    return { ...entry, name, dir };
  }

  async openStream(
    entry: TelegramEntry,
    from: number,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>> {
    // Fichier volumineux TDrive : les morceaux se lisent à la suite,
    // l'offset continu saute d'un message à l'autre.
    if (entry.morceaux?.length) {
      return this.fluxEnChaines(entry.morceaux, from, signal);
    }
    return this.fluxMorceau(entry, from, signal);
  }

  /** Flux d'un seul corps document, reprise à l'octet `from`. */
  private fluxMorceau(
    corps: { docId: string; docAccessHash: string; fileReference: Buffer; dcId: number },
    from: number,
    signal: AbortSignal,
  ): ReadableStream<Uint8Array> {
    const client = this.client;
    const location = new Api.InputDocumentFileLocation({
      id: bigInt(corps.docId),
      accessHash: bigInt(corps.docAccessHash),
      fileReference: corps.fileReference,
      thumbSize: '',
    });
    let offset = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
    let sender: Awaited<ReturnType<TelegramClient['getSender']>> | null = null;
    let timedOut = false;
    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        if (signal.aborted) {
          controller.error(new Error('ERR_STREAM_PREMATURE_CLOSE'));
          return;
        }
        try {
          sender = await client.getSender(sender ? sender.dcId : corps.dcId);
          const result = await client.invokeWithSender(
            new Api.upload.GetFile({ location, offset: bigInt(offset), limit: PART_SIZE }),
            sender,
          );
          if (result instanceof Api.upload.FileCdnRedirect) {
            throw new Error(
              'Telegram sert ce fichier par son CDN : transfert non pris en charge pour l’instant.',
            );
          }
          timedOut = false;
          const bytes = Buffer.from(result.bytes);
          controller.enqueue(new Uint8Array(bytes));
          offset += bytes.length;
          if (bytes.length < PART_SIZE) controller.close();
        } catch (cause) {
          const erreur = cause as { errorMessage?: string };
          // Timeout isolé : le pull suivant reprend au même offset.
          if (erreur?.errorMessage === 'TIMEOUT' && !timedOut && !signal.aborted) {
            timedOut = true;
            return;
          }
          // Le fichier vit sur un autre DC : on change de route, même offset.
          if (cause instanceof FileMigrateError && !signal.aborted) {
            sender = await client.getSender(cause.newDc);
            return;
          }
          controller.error(cause);
        }
      },
    });
  }

  /** Enchaîne les morceaux d'un fichier > 2 Go en un flux continu. */
  private fluxEnChaines(
    morceaux: TelegramPart[],
    from: number,
    signal: AbortSignal,
  ): ReadableStream<Uint8Array> {
    let index = 0;
    let debut = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
    // Sauter les morceaux entièrement situés avant l'offset demandé.
    for (const morceau of morceaux) {
      if (debut >= morceau.size) debut -= morceau.size;
      else break;
      index += 1;
    }
    let lecteur: ReadableStreamDefaultReader<Uint8Array> | null = null;
    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        if (signal.aborted) {
          controller.error(new Error('ERR_STREAM_PREMATURE_CLOSE'));
          return;
        }
        try {
          while (true) {
            if (!lecteur) {
              if (index >= morceaux.length) {
                controller.close();
                return;
              }
              lecteur = this.fluxMorceau(morceaux[index], debut, signal).getReader();
              debut = 0;
            }
            const { value, done } = await lecteur.read();
            if (done) {
              lecteur = null;
              index += 1;
              continue;
            }
            if (value) controller.enqueue(value);
            return;
          }
        } catch (cause) {
          controller.error(cause);
        }
      },
      cancel: (raison) => {
        lecteur?.cancel(raison).catch(() => undefined);
      },
    });
  }

  async close(): Promise<void> {
    try {
      await this.client.disconnect();
    } catch {
      /* déjà fermée */
    }
  }

  private channelEntity(storage: TelegramStorage): Api.InputChannel {
    return new Api.InputChannel({
      channelId: bigInt(storage.channelId),
      accessHash: bigInt(storage.accessHash),
    });
  }
}
