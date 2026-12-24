/**
 * Canaux IPC et enregistrement des gestionnaires.
 *
 * Le renderer ne reçoit que des métadonnées : jamais de jeton, jamais de secret.
 */

import { ipcMain, shell, type BrowserWindow, dialog } from 'electron';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import type { GoogleService } from './google/service.ts';
import { isAllowedExternalUrl } from '../src/lib/driveLinks.ts';
import type { DownloadEvent } from './google/downloads.ts';
import type { UpdateState, Updater } from './updater.ts';
import type { MegaService, UploadEvent } from './mega/service.ts';
import type { MegaSession } from './mega/session.ts';
import type { ShadowService } from './shadow/service.ts';
import type { TeraBoxService } from './terabox/service.ts';
import { loginTeraBox } from './terabox/login.ts';
import type {
  TelegramService,
  TelegramUploadEvent,
  TelegramUploadResult,
} from './telegram/service.ts';
import { decodePathId } from './telegram/paths.ts';
import { composerDir, decouper } from './passerelle.ts';
import type { TransferReloadGuard } from './transfer-reload-guard.ts';
import { baseStream } from './stream.ts';
import { estAdresseDeLecture, ouvrirFluxVlc } from './vlc.ts';
import { log, logPath, sinceStart } from './log.ts';
import type { ExpectedRemoteFile } from './remote-trash.ts';
import { importerLesComptes, lireFiche, planifier } from './fiche.ts';

export const channels = {
  status: 'google:status',
  setClient: 'google:set-client',
  accounts: 'google:accounts',
  report: 'google:report',
  connect: 'google:connect',
  disconnect: 'google:disconnect',
  list: 'google:list',
  search: 'google:search',
  shared: 'google:shared',
  plan: 'google:plan',
  storage: 'google:storage',
  recent: 'google:recent',
  download: 'google:download',
  pause: 'google:pause',
  resume: 'google:resume',
  cancel: 'google:cancel',
  refresh: 'google:refresh',
  folder: 'google:folder',
  /** Chemin d'un élément (recherche multi-comptes → dossier d'origine). */
  locate: 'google:locate',
  inspect: 'google:inspect',
  trash: 'google:trash',
  chooseFolder: 'desktop:choose-folder',
  event: 'google:download-event',
  openExternal: 'desktop:open-external',
  openFolder: 'desktop:open-folder',
  openDirectory: 'desktop:open-directory',
  /** Adresse de base du serveur de lecture local (jeton de lancement). */
  streamBase: 'desktop:stream-base',
  /** Ouvre l'adresse de lecture dans VLC, sans téléchargement. */
  vlcOpen: 'desktop:vlc-open',
  /** Signal de vie : émis par l'interface dès qu'elle est interactive. */
  ready: 'desktop:renderer-ready',
  /** Facteur de zoom de la fenêtre (taille du texte choisie). */
  setZoom: 'desktop:set-zoom',
  /**
   * Signalement d'un figement (millisecondes perdues + contexte).
   * L'interface ne peut pas écrire dans le journal : elle le dit ici.
   */
  freeze: 'desktop:freeze',
  /** Aller-retour minimal : mesure la réactivité du processus principal. */
  ping: 'desktop:ping',
  note: 'desktop:note',
  /** Repère de temps du démarrage, vu depuis l'interface. */
  timing: 'desktop:timing',
  /** Ouvre le journal de démarrage dans l'éditeur du système. */
  openLog: 'desktop:open-log',
  /** Enregistrement d'un inventaire (CSV/HTML) choisi par l'utilisateur. */
  saveInventory: 'desktop:save-inventory',
  teraboxAccounts: 'terabox:accounts',
  teraboxConnect: 'terabox:connect',
  teraboxDisconnect: 'terabox:disconnect',
  teraboxList: 'terabox:list',
  teraboxLocate: 'terabox:locate',
  teraboxSearch: 'terabox:search',
  teraboxRecent: 'terabox:recent',
  teraboxUsage: 'terabox:usage',
  teraboxPlan: 'terabox:plan',
  teraboxPrepareFolders: 'terabox:prepare-folders',
  teraboxDownload: 'terabox:download',
  teraboxInspect: 'terabox:inspect',
  teraboxTrash: 'terabox:trash',
  teraboxPause: 'terabox:pause',
  teraboxResume: 'terabox:resume',
  teraboxCancel: 'terabox:cancel',
  teraboxSendToTelegram: 'terabox:send-to-telegram',
  shadowAccounts: 'shadow:accounts',
  shadowConnect: 'shadow:connect',
  shadowDisconnect: 'shadow:disconnect',
  shadowList: 'shadow:list',
  shadowLocate: 'shadow:locate',
  shadowSearch: 'shadow:search',
  shadowRecent: 'shadow:recent',
  shadowUsage: 'shadow:usage',
  shadowPlan: 'shadow:plan',
  shadowPrepareFolders: 'shadow:prepare-folders',
  shadowDownload: 'shadow:download',
  shadowInspect: 'shadow:inspect',
  shadowTrash: 'shadow:trash',
  shadowPause: 'shadow:pause',
  shadowResume: 'shadow:resume',
  shadowCancel: 'shadow:cancel',
  /* MEGA : session séparée, mêmes formes de données que Drive. */
  megaAccounts: 'mega:accounts',
  megaConnect: 'mega:connect',
  megaDisconnect: 'mega:disconnect',
  megaList: 'mega:list',
  megaSearch: 'mega:search',
  megaRecent: 'mega:recent',
  megaUsage: 'mega:usage',
  megaPlan: 'mega:plan',
  megaDownload: 'mega:download',
  megaInspect: 'mega:inspect',
  megaTrash: 'mega:trash',
  megaPause: 'mega:pause',
  megaResume: 'mega:resume',
  megaCancel: 'mega:cancel',
  /** Ouvre la boîte de dialogue puis téléverse dans le dossier courant. */
  megaUpload: 'mega:upload',
  megaUploadEvent: 'mega:upload-event',
  /* Telegram (compte personnel MTProto) : lecture, envoi, téléchargement. */
  telegramAccounts: 'telegram:accounts',
  telegramApiEnv: 'telegram:api-env',
  telegramBeginLogin: 'telegram:begin-login',
  telegramSubmitCode: 'telegram:submit-code',
  telegramSubmitPassword: 'telegram:submit-password',
  telegramCancelLogin: 'telegram:cancel-login',
  telegramDisconnect: 'telegram:disconnect',
  telegramList: 'telegram:list',
  telegramLocate: 'telegram:locate',
  telegramSearch: 'telegram:search',
  telegramRecent: 'telegram:recent',
  telegramUsage: 'telegram:usage',
  telegramChannels: 'telegram:channels',
  telegramSetChannel: 'telegram:set-channel',
  telegramPlan: 'telegram:plan',
  telegramPrepareFolders: 'telegram:prepare-folders',
  telegramDownload: 'telegram:download',
  telegramPause: 'telegram:pause',
  telegramResume: 'telegram:resume',
  telegramCancel: 'telegram:cancel',
  telegramInspect: 'telegram:inspect',
  telegramUploadFiles: 'telegram:upload-files',
  telegramUploadFolder: 'telegram:upload-folder',
  telegramUploadEvent: 'telegram:upload-event',
  /** Mises à jour : état, vérification, installation. */
  updateState: 'update:state',
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateInstall: 'update:install',
  updateEvent: 'update:event',
  /** Fiche d'import des comptes (fiche-comptes*.json). */
  ficheChoose: 'fiche:choose',
  ficheImport: 'fiche:import',
  ficheDelete: 'fiche:delete',
  ficheEvent: 'fiche:event',
} as const;



/**
 * Valide une demande de mise à la corbeille à la frontière IPC.
 *
 * L'interface est de confiance, mais un identifiant ou une taille corrompus
 * ne doivent jamais devenir une suppression : bornes strictes, aucun chemin
 * libre, et l'attente (nom/taille/date) reste celle de l'inventaire.
 */
function trashRequest(value: unknown): {
  accountId: string;
  fileId: string;
  expected: ExpectedRemoteFile;
} {
  if (!value || typeof value !== 'object') throw new Error('Demande de suppression invalide.');
  const request = value as {
    accountId?: unknown;
    fileId?: unknown;
    expected?: { name?: unknown; size?: unknown; modified?: unknown };
  };
  const accountId = String(request.accountId ?? '');
  const fileId = String(request.fileId ?? '');
  const name = String(request.expected?.name ?? '');
  const size = Number(request.expected?.size);
  const modified = String(request.expected?.modified ?? '');
  if (!accountId || accountId.length > 512) throw new Error('Compte à nettoyer invalide.');
  if (!fileId || fileId.length > 8192 || fileId === 'root') {
    throw new Error('Fichier à supprimer invalide.');
  }
  if (!name || name.length > 1024 || !Number.isSafeInteger(size) || size <= 0) {
    throw new Error('Fichier à supprimer invalide.');
  }
  if (modified && (modified.length > 64 || Number.isNaN(Date.parse(modified)))) {
    throw new Error('Date du fichier à supprimer invalide.');
  }
  return {
    accountId,
    fileId,
    expected: { name, size, ...(modified ? { modified } : {}) },
  };
}

/**
 * Valide une demande de passerelle TeraBox → Telegram à la frontière IPC.
 *
 * Chaque fichier porte son identifiant d'événement (choisi par l'interface,
 * qui affiche la ligne dans la file de transferts) et son chemin TeraBox
 * encodé — le lien sensible n'est jamais reçu ici, il est refait côté
 * processus principal au moment de l'ouverture.
 */
async function passerelleRequest(
  value: unknown,
  terabox: TeraBoxService,
  telegram: TelegramService,
): Promise<TelegramUploadResult> {
  if (!value || typeof value !== 'object') {
    throw new Error('Passerelle TeraBox → Telegram invalide.');
  }
  const request = value as {
    telegramId?: unknown;
    destinationFolderId?: unknown;
    items?: unknown;
  };
  const telegramId = String(request.telegramId ?? '');
  if (!telegramId || telegramId.length > 512) {
    throw new Error('Compte Telegram manquant pour la passerelle.');
  }
  // Destination choisie dans l'arborescence Telegram : identifiant « root »
  // (racine) ou dossier tg_… décodé en chemin réel. La composition avec le
  // chemin relatif TeraBox est pure et testée (composerDir).
  const destination = String(request.destinationFolderId ?? '');
  if (destination.length > 9000) throw new Error('Destination Telegram hors limites.');
  const destPath = !destination || destination === 'root' ? '' : decodePathId(destination);
  if (!Array.isArray(request.items) || !request.items.length || request.items.length > 4000) {
    throw new Error('Sélection invalide : de 1 à 4000 fichiers.');
  }
  const items = request.items.map((value) => {
    if (!value || typeof value !== 'object') {
      throw new Error('Fichier de la passerelle invalide.');
    }
    const item = value as {
      id?: unknown;
      accountId?: unknown;
      fileId?: unknown;
      name?: unknown;
      size?: unknown;
      dir?: unknown;
    };
    const id = String(item.id ?? '');
    const accountId = String(item.accountId ?? '');
    const fileId = String(item.fileId ?? '');
    const name = String(item.name ?? '');
    const size = Number(item.size);
    const dir = String(item.dir ?? '');
    if (!id || id.length > 200 || !accountId || accountId.length > 512) {
      throw new Error('Fichier de la passerelle invalide.');
    }
    if (!fileId || fileId.length > 8192 || fileId === 'root') {
      throw new Error('Fichier TeraBox invalide pour la passerelle.');
    }
    // Taille 0 autorisée : un dossier entier contient tôt ou tard un fichier
    // vide — c'est ce fichier-là qui échouera, pas toute la sélection.
    if (!name || name.length > 255 || !Number.isSafeInteger(size) || size < 0) {
      throw new Error('Fichier de la passerelle invalide.');
    }
    if (dir.length > 1000) throw new Error('Dossier Telegram trop long.');
    return { id, accountId, fileId, name, size, dir: composerDir(destPath, dir) };
  });
  const resultat = { sent: 0, failed: 0, skipped: 0, totalBytes: 0 };
  // Telegram refuse plus de 200 fichiers par appel : un dossier entier part
  // en plusieurs lots consécutifs (découpage testé côté pur).
  for (const lot of decouper(items, 200)) {
    const morceau = await telegram.uploadFromSources(
      telegramId,
      lot.map((item) => ({
        id: item.id,
        name: item.name,
        size: item.size,
        dir: item.dir,
        ouvrir: () => terabox.source(item.accountId, item.fileId),
      })),
    );
    resultat.sent += morceau.sent;
    resultat.failed += morceau.failed;
    resultat.skipped += morceau.skipped;
    resultat.totalBytes += morceau.totalBytes;
  }
  return resultat;
}

let registered = false;

export function registerIpc(
  win: BrowserWindow,
  service: GoogleService,
  updater: Updater,
  mega?: { session: MegaSession; service: MegaService },
  shadow?: ShadowService,
  terabox?: TeraBoxService,
  telegram?: TelegramService,
  guard?: TransferReloadGuard,
): void {
  // Une seule instance : les gestionnaires ne sont enregistrés qu'une fois,
  // même si la fenêtre est recréée.
  if (registered) return;
  registered = true;

  const handle = <T>(
    channel: string,
    fn: (...args: never[]) => Promise<T> | T,
  ): void => {
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        return await fn(...(args as never[]));
      } catch (cause) {
        // Trace brute avant remontée : c'est la seule ligne qui permet de
        // traduire plus tard une erreur que `messageLisible` ne connaît pas
        // (elle est visible dans le journal de l'application).
        log(`ipc ${channel} · ${cause instanceof Error ? cause.message : String(cause)}`);
        throw cause;
      }
    });
  };

  const guarded = <T>(id: string, launch: () => Promise<T>, pause: () => Promise<void> | void): Promise<T> =>
    guard ? guard.start(id, launch, pause) : launch();

  handle(channels.status, () => service.clientStatus());
  handle(channels.setClient, (clientId: string, clientSecret: string) =>
    service.setClient({
      clientId: String(clientId ?? '').trim(),
      ...(String(clientSecret ?? '').trim()
        ? { clientSecret: String(clientSecret).trim() }
        : {}),
    }),
  );
  handle(channels.accounts, () => service.accounts());
  handle(channels.report, () => service.report());
  handle(channels.connect, (email?: string) =>
    service.connect(email ? { email: String(email) } : undefined));
  handle(channels.disconnect, (accountId: string) => service.disconnect(String(accountId)));
  handle(channels.list, (accountId: string, folderId: string) =>
    service.list(String(accountId), String(folderId)),
  );
  handle(channels.search, (accountId: string, term: string) =>
    service.search(String(accountId), String(term)),
  );
  handle(channels.shared, (accountId: string) => service.shared(String(accountId)));
  handle(channels.plan, (accountId: string, folderId: string) =>
    service.plan(String(accountId), String(folderId)),
  );
  handle(channels.storage, (accountId: string) => service.storage(String(accountId)));
  handle(channels.recent, (accountId: string, options?: { days?: number; limit?: number }) =>
    service.recent(String(accountId), options ?? {}),
  );
  handle(
    channels.download,
    (request: {
      id: string;
      accountId: string;
      fileId: string;
      name: string;
      size: number;
      dir?: string;
      subPath?: string;
    }) => guarded(request.id, () => service.download(request), () => service.pause(request.id)),
  );
  handle(channels.pause, (id: string) => service.pause(String(id)));
  handle(channels.resume, (id: string, accountId: string) =>
    guarded(String(id), () => service.resume(String(id), String(accountId)), () => service.pause(String(id))),
  );
  handle(channels.cancel, (id: string) => service.cancel(String(id)));
  handle(channels.refresh, (accountId: string) => service.refresh(String(accountId)));
  handle(channels.folder, () => service.downloadsFolder());
  handle(channels.locate, (accountId: string, fileId: string) =>
    service.locate(accountId, fileId),
  );
  handle(channels.inspect, (accountId: string, fileId: string) =>
    service.inspect(String(accountId), String(fileId)),
  );
  handle(channels.trash, (request: unknown) => service.trash(trashRequest(request)));

  /* ------------------------------------------------------------------------
   * MEGA
   * ---------------------------------------------------------------------- */

  if (mega) {
    handle(channels.megaAccounts, () => mega.session.accounts());
    handle(
      channels.megaConnect,
      (email: string, password: string, secondFactor?: string) =>
        mega.session.connect(String(email ?? ''), String(password ?? ''), secondFactor ? String(secondFactor) : undefined),
    );
    handle(channels.megaDisconnect, (accountId: string) =>
      mega.session.disconnect(String(accountId)),
    );
    handle(channels.megaList, (accountId: string, folderId: string) =>
      mega.service.list(String(accountId), String(folderId ?? '')),
    );
    handle(channels.megaSearch, (accountId: string, term: string) =>
      mega.service.search(String(accountId), String(term ?? '')),
    );
    handle(channels.megaRecent, (accountId: string, limit?: number) =>
      mega.service.recent(String(accountId), Number(limit) || 200),
    );
    handle(channels.megaUsage, (accountId: string) => mega.service.usage(String(accountId)));
    handle(channels.megaPlan, (accountId: string, folderId: string) =>
      mega.service.plan(String(accountId), String(folderId ?? '')),
    );
    handle(channels.megaInspect, (accountId: string, fileId: string) =>
      mega.service.inspect(String(accountId), String(fileId ?? '')),
    );
    handle(channels.megaTrash, (request: unknown) => mega.service.trash(trashRequest(request)));
    handle(
      channels.megaDownload,
      (request: {
        id: string;
        accountId: string;
        fileId: string;
        name: string;
        size: number;
        dir?: string;
        subPath?: string;
      }) => guarded(request.id, () => mega.service.start({ ...request, dir: request.dir ?? '' }), () => mega.service.pause(request.id)),
    );
    handle(channels.megaPause, (id: string) => mega.service.pause(String(id)));
    handle(channels.megaResume, (id: string) => guarded(String(id), () => mega.service.resume(String(id)), () => mega.service.pause(String(id))));
    handle(channels.megaCancel, (id: string) => mega.service.cancel(String(id)));

    /**
     * Téléversement : le fichier est choisi par la boîte de dialogue du
     * système, puis lu et envoyé par le processus principal. L'interface ne
     * touche jamais au disque, et n'obtient aucun chemin au-delà du nom.
     */
    handle(channels.megaUpload, async (accountId: string, folderId: string) => {
      const options = {
        title: 'Fichier à envoyer sur MEGA',
        properties: ['openFile', 'multiSelections'] as const,
      };
      const resultat = win
        ? await dialog.showOpenDialog(win, { ...options, properties: [...options.properties] })
        : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
      if (resultat.canceled || !resultat.filePaths.length) return { sent: 0 };
      for (const chemin of resultat.filePaths) {
        await mega.service.upload(String(accountId), String(folderId ?? ''), chemin);
      }
      return { sent: resultat.filePaths.length };
    });
  }

  if (terabox) {
    handle(channels.teraboxAccounts, () => terabox.accounts());
    handle(channels.teraboxConnect, async (name: string, expectedId?: string) => {
      const secret = await loginTeraBox(win);
      return terabox.connect(secret, String(name ?? ''), expectedId ? String(expectedId) : undefined);
    });
    handle(channels.teraboxDisconnect, (id: string) => terabox.disconnect(String(id)));
    handle(channels.teraboxList, (id: string, folder: string) => terabox.list(String(id), String(folder ?? 'root')));
    handle(channels.teraboxLocate, (id: string, file: string) => terabox.locate(String(id), String(file)));
    handle(channels.teraboxSearch, (id: string, term: string) => terabox.search(String(id), String(term ?? '')));
    handle(channels.teraboxRecent, (id: string, limit?: number) => terabox.recent(String(id), limit));
    handle(channels.teraboxUsage, (id: string) => terabox.usage(String(id)));
    handle(channels.teraboxPlan, (id: string, folder: string) => terabox.plan(String(id), String(folder ?? 'root')));
    handle(channels.teraboxInspect, (id: string, file: string) => terabox.inspect(String(id), String(file ?? '')));
    handle(channels.teraboxTrash, (request: unknown) => terabox.trash(trashRequest(request)));
    handle(channels.teraboxPrepareFolders, (base: string, paths: string[]) => terabox.prepareFolders(String(base ?? ''), paths));
    handle(channels.teraboxDownload, (request: Parameters<TeraBoxService['download']>[0]) => guarded(request.id, () => terabox.download(request), () => terabox.pause(request.id)));
    handle(channels.teraboxPause, (id: string) => terabox.pause(String(id)));
    handle(channels.teraboxResume, (id: string) => guarded(String(id), () => terabox.resume(String(id)), () => terabox.pause(String(id))));
    handle(channels.teraboxCancel, (id: string) => terabox.cancel(String(id)));
  }

  // Passerelle TeraBox → Telegram : les deux services doivent être présents.
  if (terabox && telegram) {
    handle(channels.teraboxSendToTelegram, (request: unknown) =>
      passerelleRequest(request, terabox, telegram),
    );
  }

  if (shadow) {
    handle(channels.shadowAccounts, () => shadow.accounts());
    handle(channels.shadowConnect, (username: string, token: string, url: string, expectedId?: string) =>
      shadow.connect(String(username ?? ''), String(token ?? ''), String(url ?? ''), expectedId ? String(expectedId) : undefined));
    handle(channels.shadowDisconnect, (id: string) => shadow.disconnect(String(id)));
    handle(channels.shadowList, (id: string, folder: string) => shadow.list(String(id), String(folder ?? 'root')));
    handle(channels.shadowLocate, (id: string, file: string) => shadow.locate(String(id), String(file)));
    handle(channels.shadowSearch, (id: string, term: string) => shadow.search(String(id), String(term ?? '')));
    handle(channels.shadowRecent, (id: string, limit?: number) => shadow.recent(String(id), limit));
    handle(channels.shadowUsage, (id: string) => shadow.usage(String(id)));
    handle(channels.shadowPlan, (id: string, folder: string) => shadow.plan(String(id), String(folder ?? 'root')));
    handle(channels.shadowInspect, (id: string, file: string) => shadow.inspect(String(id), String(file ?? '')));
    handle(channels.shadowTrash, (request: unknown) => shadow.trash(trashRequest(request)));
    handle(channels.shadowPrepareFolders, (base: string, paths: string[]) => shadow.prepareFolders(String(base ?? ''), paths));
    handle(channels.shadowDownload, (request: Parameters<ShadowService['download']>[0]) => guarded(request.id, () => shadow.download(request), () => shadow.pause(request.id)));
    handle(channels.shadowPause, (id: string) => shadow.pause(String(id)));
    handle(channels.shadowResume, (id: string) => guarded(String(id), () => shadow.resume(String(id)), () => shadow.pause(String(id))));
    handle(channels.shadowCancel, (id: string) => shadow.cancel(String(id)));
  }

  if (telegram) {
    handle(channels.telegramAccounts, () => telegram.accounts());
    handle(channels.telegramApiEnv, () => telegram.apiFromEnvironment());
    handle(
      channels.telegramBeginLogin,
      (apiId?: string, apiHash?: string, phone?: string, expectedId?: string) =>
        telegram.beginLogin(
          apiId === undefined || apiId === null ? undefined : String(apiId),
          apiHash === undefined || apiHash === null ? undefined : String(apiHash),
          phone === undefined || phone === null ? undefined : String(phone),
          expectedId ? String(expectedId) : undefined,
        ),
    );
    handle(channels.telegramSubmitCode, (code: string) => telegram.submitCode(String(code ?? '')));
    handle(channels.telegramSubmitPassword, (password: string) =>
      telegram.submitPassword(String(password ?? '')),
    );
    handle(channels.telegramCancelLogin, () => telegram.cancelLogin());
    handle(channels.telegramDisconnect, (id: string) => telegram.disconnect(String(id)));
    handle(channels.telegramList, (id: string, folder: string) =>
      telegram.list(String(id), String(folder ?? 'root')),
    );
    handle(channels.telegramLocate, (id: string, file: string) =>
      telegram.locate(String(id), String(file)),
    );
    handle(channels.telegramSearch, (id: string, term: string) =>
      telegram.search(String(id), String(term ?? '')),
    );
    handle(channels.telegramRecent, (id: string, limit?: number) => telegram.recent(String(id), limit));
    handle(channels.telegramUsage, (id: string) => telegram.usage(String(id)));
    handle(channels.telegramChannels, (id: string) => telegram.channels(String(id)));
    handle(channels.telegramSetChannel, (id: string, choix: Parameters<TelegramService['setChannel']>[1]) =>
      telegram.setChannel(String(id), choix ?? {}),
    );
    handle(channels.telegramPlan, (id: string, folder: string) =>
      telegram.plan(String(id), String(folder ?? 'root')),
    );
    handle(channels.telegramInspect, (id: string, file: string) =>
      telegram.inspect(String(id), String(file ?? '')),
    );
    handle(channels.telegramPrepareFolders, (base: string, paths: string[]) =>
      telegram.prepareFolders(String(base ?? ''), paths),
    );
    handle(channels.telegramDownload, (request: Parameters<TelegramService['download']>[0]) =>
      guarded(request.id, () => telegram.download(request), () => telegram.pause(request.id)),
    );
    handle(channels.telegramPause, (id: string) => telegram.pause(String(id)));
    handle(channels.telegramResume, (id: string) =>
      guarded(String(id), () => telegram.resume(String(id)), () => telegram.pause(String(id))),
    );
    handle(channels.telegramCancel, (id: string) => telegram.cancel(String(id)));
    handle(channels.telegramUploadFiles, async (id: string, folder: string) => {
      const options = {
        title: 'Fichiers à envoyer sur Telegram',
        properties: ['openFile', 'multiSelections'] as const,
      };
      const resultat = win
        ? await dialog.showOpenDialog(win, { ...options, properties: [...options.properties] })
        : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
      if (resultat.canceled || !resultat.filePaths.length) {
        return { sent: 0, failed: 0, skipped: 0, totalBytes: 0 };
      }
      return telegram.uploadFiles(String(id), String(folder ?? 'root'), resultat.filePaths);
    });
    handle(channels.telegramUploadFolder, async (id: string, folder: string) => {
      const options = {
        title: 'Dossier à envoyer sur Telegram (arborescence conservée)',
        properties: ['openDirectory'] as const,
      };
      const resultat = win
        ? await dialog.showOpenDialog(win, { ...options, properties: [...options.properties] })
        : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
      if (resultat.canceled || !resultat.filePaths.length) {
        return { sent: 0, failed: 0, skipped: 0, totalBytes: 0 };
      }
      return telegram.uploadFolder(String(id), String(folder ?? 'root'), resultat.filePaths[0]);
    });
  }

  // Mises à jour. `state` est une lecture sans effet de bord ; `check` et
  // `install` sont les deux seules actions, et l'installation exige qu'une
  // version ait été préalablement téléchargée.
  // Figement signalé par l'interface : une ligne de journal, pas de correction.
  // Le contexte (écran, processus principal) évite d'avoir à deviner d'où vient
  // le blocage quand il n'existe aucun moyen de reproduire sur une autre machine.
  ipcMain.on(channels.freeze, (_event, retard: number, contexte?: string) => {
    const perdu = Math.round(Number(retard) || 0);
    if (perdu < 400) return;
    const ou = typeof contexte === 'string' && contexte.trim() ? ` — ${contexte}` : '';
    log(`figement ${(perdu / 1000).toFixed(1)} s${ou}`);
  });

  // Repères de démarrage vus depuis l'interface : bundle exécuté, premier
  // rendu, polices prêtes, peinture. Sans eux, « c'est lent au démarrage » ne
  // se découpe en rien et on corrige à l'aveugle.
  ipcMain.on(channels.timing, (_event, libelle: unknown) => {
    const texte = String(libelle ?? '').slice(0, 80).trim();
    if (!texte) return;
    log(`interface : ${texte} · +${sinceStart()} ms`);
  });

  // Notes de l'interface vers le journal.
  //
  // Une synchronisation qui échoue était invisible : le compte manquait à
  // l'écran sans la moindre trace, et il fallait deviner. Ces quelques lignes
  // rendent l'échec lisible. Elles sont bornées : un journal illisible ne sert
  // à rien.
  let notesEmises = 0;
  ipcMain.on(channels.note, (_event, message: unknown) => {
    if (notesEmises >= 40) return;
    const texte = String(message ?? '')
      .replace(/\s+/g, ' ')
      .slice(0, 160)
      .trim();
    if (!texte) return;
    notesEmises += 1;
    log(`interface : ${texte}`);
  });

  // Réactivité du processus principal : l'interface mesure l'aller-retour.
  handle(channels.ping, () => true);

  handle(channels.openLog, async () => {
    const chemin = logPath();
    if (!chemin) return null;
    await shell.openPath(chemin);
    return chemin;
  });

  /**
   * Enregistre l'inventaire généré par l'écran du même nom.
   *
   * Le contenu vient de l'interface (des métadonnées déjà affichables), mais
   * l'écriture reste bornée : seuls `.csv` et `.html` sont acceptés, la taille
   * est plafonnée, et c'est l'utilisateur qui choisit l'emplacement dans la
   * boîte de dialogue du système. Rien n'est écrit sans ce choix.
   */
  handle(channels.saveInventory, async (suggestedName: string, content: string) => {
    if (typeof content !== 'string') throw new Error('Inventaire invalide.');
    if (Buffer.byteLength(content, 'utf8') > 128 * 1024 * 1024) {
      throw new Error('Inventaire trop volumineux pour être enregistré.');
    }
    const cleaned = basename(String(suggestedName ?? '')).replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
    const extension = extname(cleaned).toLowerCase();
    if (extension !== '.csv' && extension !== '.html' && extension !== '.htm') {
      throw new Error('Seuls les inventaires CSV et HTML peuvent être enregistrés.');
    }
    const options = {
      title: 'Enregistrer l’inventaire des clouds',
      defaultPath: cleaned || `inventaire-clouds${extension}`,
      filters: [
        extension === '.csv'
          ? { name: 'Inventaire CSV (Excel)', extensions: ['csv'] }
          : { name: 'Rapport HTML (PDF / Word)', extensions: ['html', 'htm'] },
      ],
    };
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return null;
    await writeFile(result.filePath, content, 'utf8');
    return result.filePath;
  });

  handle(channels.updateState, () => updater.snapshot());
  handle(channels.updateCheck, () => updater.check());
  handle(channels.updateDownload, () => updater.download());
  handle(channels.updateInstall, () => updater.install());

  /* ------------------------------------------------------------------
   * Fiche de comptes (fiche-comptes*.json) : choix, import en rafale,
   * suppression. Le chemin choisi vit ici, en mémoire : le renderer ne
   * peut pas nommer lui-même un fichier à lire ou à effacer.
   * ---------------------------------------------------------------- */
  let ficheChemins: string | null = null;
  let ficheEnCours = false;

  handle(channels.ficheChoose, async () => {
    const choix = await dialog.showOpenDialog(win, {
      title: 'Choisir la fiche de comptes',
      filters: [{ name: 'Fiche JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    const chemin = choix.canceled || !choix.filePaths[0] ? null : choix.filePaths[0];
    if (!chemin) return { annule: true as const };
    let texte: string;
    try {
      texte = await readFile(chemin, 'utf8');
    } catch {
      return { erreur: 'Fichier illisible.' };
    }
    const { entrees, erreurs } = lireFiche(texte);
    if (erreurs.length) return { erreur: erreurs.join('  ·  ') };
    ficheChemins = chemin;
    return {
      chemin,
      lignes: planifier(entrees),
      telegramApi: {
        ...(entrees.telegram.apiId ? { apiId: entrees.telegram.apiId } : {}),
        ...(entrees.telegram.apiHash ? { apiHash: entrees.telegram.apiHash } : {}),
      },
    };
  });

  handle(channels.ficheImport, async () => {
    if (!ficheChemins) return { erreur: 'Aucune fiche choisie.' };
    if (ficheEnCours) return { erreur: 'Un import est déjà en cours.' };
    ficheEnCours = true;
    try {
      let texte: string;
      try {
        texte = await readFile(ficheChemins, 'utf8');
      } catch {
        return { erreur: 'Fichier illisible.' };
      }
      const { entrees, erreurs } = lireFiche(texte);
      if (erreurs.length) return { erreur: erreurs.join('  ·  ') };
      const lignes = await importerLesComptes(entrees, {
        mega,
        shadow,
        google: service,
        terabox,
        ouvrirTeraBox: () => loginTeraBox(win),
        pousser: (ligne) => {
          if (!win.isDestroyed()) win.webContents.send(channels.ficheEvent, ligne);
        },
      });
      return { lignes };
    } catch (cause) {
      return { erreur: cause instanceof Error ? cause.message : 'Import impossible.' };
    } finally {
      ficheEnCours = false;
    }
  });

  handle(channels.ficheDelete, async () => {
    // Seul le fichier choisi par la boîte de dialogue ci-dessus est visé,
    // et il doit rester un .json : aucune suppression au gré du renderer.
    if (!ficheChemins || !ficheChemins.endsWith('.json')) return false;
    try {
      await rm(ficheChemins, { force: true });
      ficheChemins = null;
      return true;
    } catch {
      return false;
    }
  });

  /**
   * Choix du dossier de destination par la boîte de dialogue du système.
   *
   * La liste de dossiers était écrite en dur dans l'interface (`D:\Médias\…`),
   * chemins inventés qui ne valaient pour aucune machine.
   */
  handle(channels.chooseFolder, async () => {
    const current = await service.downloadsFolder().catch(() => '');
    const options = {
      title: 'Dossier de destination des téléchargements',
      properties: ['openDirectory', 'createDirectory'] as const,
      ...(current ? { defaultPath: current } : {}),
    };
    const result = win
      ? await dialog.showOpenDialog(win, { ...options, properties: [...options.properties] })
      : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });

  // Seuls les liens de configuration Google et de Google Drive partent vers le
  // navigateur. Tout le reste est refusé.
  handle(channels.openExternal, async (url: string) => {
    const target = String(url);
    if (!isAllowedExternalUrl(target)) return false;
    await shell.openExternal(target);
    return true;
  });
  // Ouvre un dossier dans l'explorateur (pas seulement le sélectionner).
  // Taille du texte : zoom natif de la fenêtre, conservé par l'interface.
  handle(channels.setZoom, (factor: number) => {
    if (!win) return false;
    const value = Math.min(2, Math.max(0.8, Number(factor) || 1));
    win.webContents.setZoomFactor(value);
    return true;
  });

  handle(channels.openDirectory, async (path: string) => {
    const target = String(path ?? '').trim();
    if (!target) return false;
    const failure = await shell.openPath(target);
    return failure === '';
  });
  // Lecture : base du serveur local (jeton inclus). L'interface n'en fera
  // qu'une requête par session de lecture ; sans serveur, elle l'annonce.
  handle(channels.streamBase, () => baseStream());
  handle(channels.vlcOpen, async (url: string) => {
    const adresse = String(url);
    if (!estAdresseDeLecture(adresse)) {
      log('vlc · adresse de lecture refusée');
      return { trouve: false };
    }
    const trouve = await ouvrirFluxVlc(adresse);
    // Jamais l'adresse complète : elle contient le jeton de lancement.
    log(trouve ? 'vlc · flux ouvert' : 'vlc · introuvable ou démarrage refusé');
    return { trouve };
  });
  handle(channels.openFolder, async (path: string) => {
    const target = String(path);
    if (target) await shell.showItemInFolder(target);
  });

}

/** Diffuse un événement de transfert vers l'interface. */
export function emitDownload(win: BrowserWindow, event: DownloadEvent): void {
  win.webContents.send(channels.event, { kind: 'download', event });
}

/** Diffuse la progression d'un téléversement MEGA vers la fenêtre. */
export function emitUpload(win: BrowserWindow, event: UploadEvent): void {
  if (win.isDestroyed()) return;
  win.webContents.send(channels.megaUploadEvent, event);
}

/** Diffuse la progression d'un téléversement Telegram vers la fenêtre. */
export function emitTelegramUpload(win: BrowserWindow, event: TelegramUploadEvent): void {
  if (win.isDestroyed()) return;
  win.webContents.send(channels.telegramUploadEvent, event);
}

/** Diffuse l'état des mises à jour vers la fenêtre. */
export function emitUpdate(win: BrowserWindow, state: UpdateState): void {
  if (win.isDestroyed()) return;
  win.webContents.send(channels.updateEvent, state);
}
