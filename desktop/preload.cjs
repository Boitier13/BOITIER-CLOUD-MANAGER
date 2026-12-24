/**
 * Preload (CommonJS) : seul pont entre l'interface et le processus principal.
 * Le rendu n'obtient aucun accès à Node, au système de fichiers ou aux jetons.
 */

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('boitier', {
  platform: process.platform,
  /**
   * Signale au processus principal que l'interface est interactive.
   * Sans ce signal, la fenêtre peut afficher un cadre inerte (cas observé au
   * premier lancement après une mise à jour) : le processus principal recharge
   * alors une fois, puis prévient l'utilisateur.
   */
  ready: () => invoke('desktop:renderer-ready'),
  /**
   * Mises à jour : lecture d'état, vérification à la demande, installation.
   * L'installation n'est possible qu'après un téléchargement complet — le
   * processus principal refuse tout le reste.
   */
  updater: {
    state: () => invoke('update:state'),
    check: () => invoke('update:check'),
    // Le téléchargement est une intention distincte de l'installation.
    download: () => invoke('update:download'),
    install: () => invoke('update:install'),
    onChange: (listener) => {
      const handler = (_event, state) => listener(state);
      ipcRenderer.on('update:event', handler);
      return () => ipcRenderer.removeListener('update:event', handler);
    },
  },
  setZoom: (factor) => invoke('desktop:set-zoom', factor),
  /**
   * Signale un figement de l'interface, en millisecondes. Purement
   * diagnostique : le processus principal l'écrit dans le journal de démarrage.
   */
  reportFreeze: (retard, contexte) => ipcRenderer.send('desktop:freeze', retard, contexte),
  /** Repère de temps (démarrage) : écrit dans le journal par le processus principal. */
  reportTiming: (libelle) => ipcRenderer.send('desktop:timing', libelle),
  /** Aller-retour minimal : l'interface mesure la réactivité du processus principal. */
  ping: () => invoke('desktop:ping'),
  note: (message) => ipcRenderer.send('desktop:note', message),
  /** Ouvre le journal de démarrage : plus besoin de retrouver le chemin à la main. */
  openLog: () => invoke('desktop:open-log'),
  /**
   * Lecture locale : adresse de base du serveur de flux (127.0.0.1, jeton
   * de lancement). L'interface construit l'URL du fichier ; le processus
   * principal ouvre lui-même la session du fournisseur.
   */
  stream: {
    base: () => invoke('desktop:stream-base'),
  },
  /**
   * Ouvre l'adresse de lecture dans VLC, sans téléchargement — la voie des
   * conteneurs et codecs que Chromium refuse (AVI, MKV, H.265 en TS…).
   */
  vlc: {
    ouvrir: (url) => invoke('desktop:vlc-open', url),
  },
  /** Enregistre un inventaire CSV/HTML via la boîte de dialogue du système. */
  saveInventoryFile: (suggestedName, content) =>
    invoke('desktop:save-inventory', suggestedName, content),
  google: {
    status: () => invoke('google:status'),
    setClient: (clientId, clientSecret) => invoke('google:set-client', clientId, clientSecret),
    accounts: () => invoke('google:accounts'),
    report: () => invoke('google:report'),
    // `email` (optionnel) = login_hint pour l'import de fiche.
    connect: (email) => invoke('google:connect', email),
    disconnect: (accountId) => invoke('google:disconnect', accountId),
    list: (accountId, folderId) => invoke('google:list', accountId, folderId),
    search: (accountId, term) => invoke('google:search', accountId, term),
    shared: (accountId) => invoke('google:shared', accountId),
    plan: (accountId, folderId) => invoke('google:plan', accountId, folderId),
    storage: (accountId) => invoke('google:storage', accountId),
    recent: (accountId, options) => invoke('google:recent', accountId, options),
    download: (request) => invoke('google:download', request),
    pause: (id) => invoke('google:pause', id),
    resume: (id, accountId) => invoke('google:resume', id, accountId),
    cancel: (id) => invoke('google:cancel', id),
    refresh: (accountId) => invoke('google:refresh', accountId),
    folder: () => invoke('google:folder'),
    locate: (accountId, fileId) => invoke('google:locate', accountId, fileId),
    inspect: (accountId, fileId) => invoke('google:inspect', accountId, fileId),
    trash: (request) => invoke('google:trash', request),
    chooseFolder: () => invoke('desktop:choose-folder'),
    openFolder: (path) => invoke('desktop:open-folder', path),
    openDirectory: (path) => invoke('desktop:open-directory', path),
    openExternal: (url) => invoke('desktop:open-external', url),
    onDownload: (listener) => {
      const handler = (_event, payload) => {
        if (payload?.kind === 'download') listener(payload.event);
      };
      ipcRenderer.on('google:download-event', handler);
      return () => ipcRenderer.removeListener('google:download-event', handler);
    },
  },
  /**
   * MEGA. Même forme de données que Google côté fichiers, mais une session
   * distincte : MEGA n'a pas d'OAuth, l'ouverture se fait par adresse et mot de
   * passe, et le mot de passe n'est jamais conservé.
   */
  terabox: {
    accounts: () => invoke('terabox:accounts'),
    connect: (name, expectedId) => invoke('terabox:connect', name, expectedId),
    disconnect: (id) => invoke('terabox:disconnect', id),
    list: (id, folder) => invoke('terabox:list', id, folder),
    locate: (id, file) => invoke('terabox:locate', id, file),
    search: (id, term) => invoke('terabox:search', id, term),
    recent: (id, limit) => invoke('terabox:recent', id, limit),
    usage: (id) => invoke('terabox:usage', id),
    plan: (id, folder) => invoke('terabox:plan', id, folder),
    sendToTelegram: (request) => invoke('terabox:send-to-telegram', request),
    prepareFolders: (base, paths) => invoke('terabox:prepare-folders', base, paths),
    download: (request) => invoke('terabox:download', request),
    inspect: (id, file) => invoke('terabox:inspect', id, file),
    trash: (request) => invoke('terabox:trash', request),
    pause: (id) => invoke('terabox:pause', id),
    resume: (id) => invoke('terabox:resume', id),
    cancel: (id) => invoke('terabox:cancel', id),
  },
  shadow: {
    accounts: () => invoke('shadow:accounts'),
    connect: (username, token, url, expectedId) => invoke('shadow:connect', username, token, url, expectedId),
    disconnect: (id) => invoke('shadow:disconnect', id),
    list: (id, folder) => invoke('shadow:list', id, folder),
    locate: (id, file) => invoke('shadow:locate', id, file),
    search: (id, term) => invoke('shadow:search', id, term),
    recent: (id, limit) => invoke('shadow:recent', id, limit),
    usage: (id) => invoke('shadow:usage', id),
    plan: (id, folder) => invoke('shadow:plan', id, folder),
    prepareFolders: (base, paths) => invoke('shadow:prepare-folders', base, paths),
    download: (request) => invoke('shadow:download', request),
    inspect: (id, file) => invoke('shadow:inspect', id, file),
    trash: (request) => invoke('shadow:trash', request),
    pause: (id) => invoke('shadow:pause', id),
    resume: (id) => invoke('shadow:resume', id),
    cancel: (id) => invoke('shadow:cancel', id),
  },
  mega: {
    accounts: () => invoke('mega:accounts'),
    connect: (email, password, secondFactor) =>
      invoke('mega:connect', email, password, secondFactor),
    disconnect: (accountId) => invoke('mega:disconnect', accountId),
    list: (accountId, folderId) => invoke('mega:list', accountId, folderId),
    search: (accountId, term) => invoke('mega:search', accountId, term),
    recent: (accountId, limit) => invoke('mega:recent', accountId, limit),
    usage: (accountId) => invoke('mega:usage', accountId),
    plan: (accountId, folderId) => invoke('mega:plan', accountId, folderId),
    download: (request) => invoke('mega:download', request),
    pause: (id) => invoke('mega:pause', id),
    resume: (id) => invoke('mega:resume', id),
    cancel: (id) => invoke('mega:cancel', id),
    /** Ouvre la boîte de dialogue du système, puis téléverse les fichiers choisis. */
    upload: (accountId, folderId) => invoke('mega:upload', accountId, folderId),
    inspect: (accountId, fileId) => invoke('mega:inspect', accountId, fileId),
    trash: (request) => invoke('mega:trash', request),
    onUpload: (listener) => {
      const handler = (_event, event) => listener(event);
      ipcRenderer.on('mega:upload-event', handler);
      return () => ipcRenderer.removeListener('mega:upload-event', handler);
    },
  },
  /* Telegram : compte personnel MTProto — pas de corbeille, donc pas de trash. */
  telegram: {
    accounts: () => invoke('telegram:accounts'),
    /** Vrai si TELEGRAM_API_ID / TELEGRAM_API_HASH sont fournis par l'environnement. */
    apiEnv: () => invoke('telegram:api-env'),
    beginLogin: (apiId, apiHash, phone, expectedId) =>
      invoke('telegram:begin-login', apiId, apiHash, phone, expectedId),
    submitCode: (code) => invoke('telegram:submit-code', code),
    submitPassword: (password) => invoke('telegram:submit-password', password),
    cancelLogin: () => invoke('telegram:cancel-login'),
    disconnect: (accountId) => invoke('telegram:disconnect', accountId),
    list: (accountId, folderId) => invoke('telegram:list', accountId, folderId),
    locate: (accountId, fileId) => invoke('telegram:locate', accountId, fileId),
    search: (accountId, term) => invoke('telegram:search', accountId, term),
    recent: (accountId, limit) => invoke('telegram:recent', accountId, limit),
    usage: (accountId) => invoke('telegram:usage', accountId),
    channels: (accountId) => invoke('telegram:channels', accountId),
    setChannel: (accountId, choix) => invoke('telegram:set-channel', accountId, choix),
    plan: (accountId, folderId) => invoke('telegram:plan', accountId, folderId),
    prepareFolders: (base, paths) => invoke('telegram:prepare-folders', base, paths),
    download: (request) => invoke('telegram:download', request),
    pause: (id) => invoke('telegram:pause', id),
    resume: (id) => invoke('telegram:resume', id),
    cancel: (id) => invoke('telegram:cancel', id),
    inspect: (accountId, fileId) => invoke('telegram:inspect', accountId, fileId),
    /** Ouvre la boîte de dialogue du système, puis téléverse les fichiers choisis. */
    uploadFiles: (accountId, folderId) => invoke('telegram:upload-files', accountId, folderId),
    /** Ouvre la sélection de dossier, puis téléverse l'arborescence entière. */
    uploadFolder: (accountId, folderId) => invoke('telegram:upload-folder', accountId, folderId),
    onUpload: (listener) => {
      const handler = (_event, event) => listener(event);
      ipcRenderer.on('telegram:upload-event', handler);
      return () => ipcRenderer.removeListener('telegram:upload-event', handler);
    },
  },
  /* Fiche de comptes : choix du fichier, import en rafale, suppression. */
  fiche: {
    choisir: () => invoke('fiche:choose'),
    importer: () => invoke('fiche:import'),
    supprimer: () => invoke('fiche:delete'),
    onLigne: (listener) => {
      const handler = (_event, ligne) => listener(ligne);
      ipcRenderer.on('fiche:event', handler);
      return () => ipcRenderer.removeListener('fiche:event', handler);
    },
  },
});
