import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TelegramVault } from '../telegram/vault.ts';
import { TelegramService } from '../telegram/service.ts';
import { pipelineMorceaux } from '../telegram/flux.ts';
import {
  ROOT_FOLDER_ID,
  decodePathId,
  dirFromCaption,
  fileId,
  joinDir,
  messageIdOf,
  normalizeDir,
  pathId,
} from '../telegram/paths.ts';
import {
  estLectureLibre,
  lireEnTeteTDrive,
  projeterTDrive,
} from '../telegram/tdrive.ts';
import { buildDuplicatePlan } from '../../src/lib/duplicates.ts';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate, label, tries = 400) {
  for (let i = 0; i < tries; i += 1) {
    if (predicate()) return;
    await sleep(10);
  }
  throw new Error(`échec : ${label}`);
}

/** Octets déterministes : la taille définit le contenu, pour vérifications exactes. */
function bytesFor(size) {
  const buffer = Buffer.alloc(size);
  for (let i = 0; i < size; i += 1) buffer[i] = i % 251;
  return buffer;
}

/* --------------------------------------------------------------------------
 * Faux client : même contrat que GramSession, sans réseau ni GramJS.
 * ------------------------------------------------------------------------ */

let messageSeq = 100;

function makeEntry({ name, dir = '', size, date = Date.now(), docId }) {
  messageSeq += 1;
  return {
    messageId: messageSeq,
    docId: docId ?? String(1000 + messageSeq),
    docAccessHash: '4242',
    fileReference: Buffer.alloc(0),
    dcId: 2,
    name,
    dir,
    size,
    mimeType: name.endsWith('.mkv') ? 'video/x-matroska' : 'application/octet-stream',
    date,
  };
}

class FakeSession {
  constructor(apiId, apiHash, session, shared) {
    this.apiId = apiId;
    this.apiHash = apiHash;
    this.sessionString = session;
    this.shared = shared;
    this.authorized = Boolean(session);
    this.calls = { sendCode: 0, history: 0, scans: 0, existing: 0, streamFroms: [] };
    this.pendingPhone = '';
    this.gate = null;
    this.blocked = false;
    this.closed = false;
  }

  async open() {
    if (this.sessionString && !this.authorized) {
      throw new Error('Session Telegram expirée : reconnectez ce compte.');
    }
  }

  async whoAmI() {
    return {
      userId: '4242',
      name: 'Alice Test',
      phone: this.pendingPhone || '+2250700000000',
      username: 'alice',
    };
  }

  async sendCode(phone) {
    this.calls.sendCode += 1;
    this.pendingPhone = phone;
  }

  async submitCode(code) {
    if (code === '00000') {
      const error = new Error('PHONE_CODE_INVALID');
      error.errorMessage = 'PHONE_CODE_INVALID';
      throw error;
    }
    if (code === '11111') return 'password';
    this.authorized = true;
    return 'ok';
  }

  async checkPassword(password) {
    if (password !== 'secret-2fa') throw new Error('PASSWORD_HASH_INVALID');
    this.authorized = true;
    return 'ok';
  }

  async finalize() {
    this.shared.sessionCount = (this.shared.sessionCount ?? 0) + 1;
    this.sessionString = `fake-session-${this.shared.sessionCount}`;
    return { identity: await this.whoAmI(), session: this.sessionString };
  }

  async ensureStorage(title, existing) {
    if (existing) {
      this.calls.existing += 1;
      return existing;
    }
    this.calls.scans += 1;
    if (!this.shared.storage) {
      this.shared.storage = { channelId: '777', accessHash: '999', title };
    }
    return this.shared.storage;
  }

  async listChannels() {
    this.calls.channels = (this.calls.channels ?? 0) + 1;
    return this.shared.channels ?? [];
  }

  async history(_storage, limit) {
    this.calls.history += 1;
    const all = this.shared.messages;
    const entries = all.slice(0, limit);
    // Canal fictif « classique » : ni journal TDrive ni dossiers `d:…` —
    // l'envoi doit donc rester en légende-chemin (mode antérieur).
    return { entries, truncated: all.length > limit, dossiers: [], tdrive: false };
  }

  async getMessage(_storage, messageId) {
    return this.shared.messages.find((entry) => entry.messageId === messageId) ?? null;
  }

  async sendFile(_storage, dir, name, localPath, size, onProgress) {
    const content = await readFile(localPath);
    assert.equal(content.length, size, 'la taille annoncée doit correspondre au fichier lu');
    onProgress(Math.floor(size / 2));
    onProgress(size);
    const entry = makeEntry({ name, dir, size });
    this.shared.messages.push(entry);
    return entry;
  }

  armGate(at) {
    let release;
    const promise = new Promise((resolve) => {
      release = resolve;
    });
    this.gate = { at, released: false, promise };
    this.blocked = false;
    return {
      release: () => {
        this.gate.released = true;
        release();
      },
    };
  }

  async openStream(entry, from, signal) {
    this.calls.streamFroms.push(from);
    if (entry.docId === '9999') {
      throw new Error(
        'Telegram sert ce fichier par son CDN : transfert non pris en charge pour l’instant.',
      );
    }
    const bytes = bytesFor(entry.size);
    let offset = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
    const gate = this.gate;
    const arret = (controller) => {
      // Même signature qu'un fetch interrompu : le gestionnaire distingue
      // une pause (reprise possible) d'un échec réseau.
      const erreur = new Error('The operation was aborted');
      erreur.name = 'AbortError';
      controller.error(erreur);
    };
    return new ReadableStream({
      pull: async (controller) => {
        if (signal.aborted) {
          arret(controller);
          return;
        }
        if (gate && !gate.released && offset >= gate.at) {
          this.blocked = true;
          await gate.promise;
        }
        if (signal.aborted) {
          arret(controller);
          return;
        }
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        const chunk = bytes.subarray(offset, Math.min(offset + 256, bytes.length));
        offset += chunk.length;
        controller.enqueue(new Uint8Array(chunk));
        await sleep(1);
      },
    });
  }

  async close() {
    this.closed = true;
  }
}

/* --------------------------------------------------------------------------
 * Scénario
 * ------------------------------------------------------------------------ */

const dir = await mkdtemp(join(tmpdir(), 'telegram-test-'));
// Chiffrement factice : le test vérifie le passage par `protect`, pas DPAPI.
const protect = (plain) => Buffer.from(plain, 'utf8').map((byte) => byte ^ 0x5a);
const unprotect = (cipher) => Buffer.from(cipher).map((byte) => byte ^ 0x5a).toString('utf8');

// Chemins et identifiants (pur).
assert.equal(normalizeDir('  ../..//Serie\\Saison 1/ '), 'Serie/Saison 1');
assert.equal(normalizeDir('a/../b'), 'a/b');
assert.equal(joinDir('Serie', 'Saison 1'), 'Serie/Saison 1');
assert.equal(decodePathId(pathId('Serie/Saison 1')), 'Serie/Saison 1');
assert.equal(decodePathId(ROOT_FOLDER_ID), '');
assert.throws(() => decodePathId('autre_prefixe'), /invalide/);
assert.throws(() => decodePathId('tg_..'), /invalide/);
assert.equal(messageIdOf(fileId(1234)), 1234);
assert.throws(() => messageIdOf('tgf_abc'), /invalide/);
assert.throws(() => fileId(-1), /invalide/);

// Légendes : seul un chemin décrit une arborescence ; le reste (titre
// copié-collé, lien, texte multi-lignes) va à la racine, pas dans un
// dossier illisible.
assert.equal(dirFromCaption('Serie/Saison 1'), 'Serie/Saison 1');
assert.equal(dirFromCaption('Vacances 2026'), '');
assert.equal(dirFromCaption('TDX1t=f|p=d:abc\nTDrive: House of Cards…'), '');
assert.equal(dirFromCaption(undefined), '');

/* --------------------------------------------------------------------------
 * Journal TDrive : le rangement de TDrive (github.com/jeetrex17/TDrive)
 * se rejoue depuis les en-têtes TDX1 des légendes du canal.
 * ------------------------------------------------------------------------ */
const docTdrive = (id, size = 100, nom = 'x.mp4') => ({
  docId: String(id),
  accessHash: '42',
  fileReference: Buffer.alloc(0),
  dcId: 2,
  size,
  mimeType: 'video/mp4',
  nomAttribut: nom,
});
const ligneTdrive = (msgId, texte, doc = null) => ({
  msgId,
  date: 1766000000000 + msgId,
  texte,
  doc,
  enTete: lireEnTeteTDrive(texte),
});

// En-tête réel : légende d'un épisode du canal BOITIER_CLOUD.
const legendeEpisode =
  'TDX1|t=f|p=d:f62a4fd4-c161-4f41-8b6e-c10e3bdec8f7|n=House+of+Cards++Saison+6+%C3%A9pisode+6+VF+et+VOSTFR+en+Streaming.mp4|sz=105765378|ts=1797824302\n' +
  'TDrive: House of Cards - Saison 6 Épisode 6 VF et VOSTFR en Streaming.mp4';
const entete = lireEnTeteTDrive(legendeEpisode);
assert.equal(entete.type, 'f');
assert.equal(entete.kv.p, 'd:f62a4fd4-c161-4f41-8b6e-c10e3bdec8f7');
// Champs encore encodés (url.QueryEscape) — le décodage a lieu à la projection.
assert.equal(
  entete.kv.n,
  'House+of+Cards++Saison+6+%C3%A9pisode+6+VF+et+VOSTFR+en+Streaming.mp4',
);
assert.equal(entete.kv.sz, '105765378');
// Tolérance : pipe avalé après TDX1 (certains rendus de capture).
assert.equal(lireEnTeteTDrive('TDX1t=f|n=Titre.mp4').type, 'f');
assert.equal(lireEnTeteTDrive('texte libre'), null);

// L'épisode réel, projeté dans SON dossier (UUID TDrive) : nom décodé,
// chemin monté.
const episode = projeterTDrive([
  ligneTdrive(1, 'TDX1|t=mkdir|obj=d:f62a4fd4-c161-4f41-8b6e-c10e3bdec8f7|p=|n=SERIES'),
  ligneTdrive(2, legendeEpisode, docTdrive(202, 105765378, 'episode.mp4')),
]);
assert.equal(episode.entrees.length, 1);
assert.equal(
  episode.entrees[0].name,
  'House of Cards  Saison 6 épisode 6 VF et VOSTFR en Streaming.mp4',
);
assert.equal(episode.entrees[0].dir, 'SERIES');
assert.equal(episode.entrees[0].size, 105765378);
assert.equal(episode.entrees[0].date, 1797824302 * 1000);

// Arborescence : mkdir → fichier → rename → move → suppression.
const journal = [
  ligneTdrive(1, 'TDX1|t=mkdir|obj=d:1|p=|n=SERIES'),
  ligneTdrive(2, 'TDX1|t=mkdir|obj=d:2|p=d:1|n=Saison+6'),
  ligneTdrive(10, 'TDX1|t=f|p=d:2|n=E01.mkv|sz=1000|ts=1700000100', docTdrive(111, 1000, 'E01.mkv')),
  ligneTdrive(11, 'TDX1|t=mkdir|obj=d:3|p=|n=FILMS'),
  ligneTdrive(12, 'TDX1|t=f|p=d:3|n=film.mkv|sz=2000|ts=1700000200', docTdrive(122, 2000, 'film.mkv')),
  ligneTdrive(20, 'TDX1|t=rename|obj=f:10|n=E01+final.mkv'),
  ligneTdrive(21, 'TDX1|t=move|obj=f:10|p=d:3'),
  ligneTdrive(22, 'TDX1|t=tomb|obj=f:12'),
];
const projete = projeterTDrive(journal);
const parNom = new Map(projete.entrees.map((e) => [e.name, e]));
assert.deepEqual([...parNom.keys()].sort(), ['E01 final.mkv']);
assert.equal(parNom.get('E01 final.mkv').dir, 'FILMS');
assert.equal(parNom.get('E01 final.mkv').size, 1000);
assert.equal(parNom.get('E01 final.mkv').date, 1700000100 * 1000);

// Fichier > 2 Go : deux morceaux + manifest → UNE entrée, taille sommée.
const groupe = projeterTDrive([
  ligneTdrive(30, 'TDX1|t=part|u=uuid-1|pix=0|sz=2000000000', docTdrive(301, 2000000000, 'part0')),
  ligneTdrive(31, 'TDX1|t=part|u=uuid-1|pix=1|sz=500000000', docTdrive(302, 500000000, 'part1')),
  ligneTdrive(32, 'TDX1|t=manifest|u=uuid-1|p=|n=grand+film.mkv|pc=2|ts=1700000300'),
]);
assert.equal(groupe.entrees.length, 1);
const grand = groupe.entrees[0];
assert.equal(grand.messageId, 32);
assert.equal(grand.name, 'grand film.mkv');
assert.equal(grand.size, 2500000000);
assert.deepEqual(grand.morceaux.map((m) => m.messageId), [30, 31]);
assert.equal(grand.docId, '301');
assert.ok(groupe.reclames.has(30) && groupe.reclames.has(31));

// Copie TDrive : `meta` réclame un document sans en-tête — projeté une
// seule fois, jamais compté deux fois en lecture libre.
const copie = [
  ligneTdrive(39, 'TDX1|t=mkdir|obj=d:1|p=|n=SERIES'),
  ligneTdrive(401, 'ancien caption libre du document copié', docTdrive(401, 500, 'copie.mkv')),
  ligneTdrive(402, 'TDX1|t=meta|obj=f:401|p=d:1|n=copy+finale.mkv|sz=500'),
];
const projetéCopie = projeterTDrive(copie);
assert.equal(projetéCopie.entrees.length, 1);
assert.equal(projetéCopie.entrees[0].dir, 'SERIES');
assert.equal(projetéCopie.entrees[0].name, 'copy finale.mkv');
assert.ok(projetéCopie.reclames.has(401));
assert.ok(estLectureLibre(copie[1], projetéCopie.reclames) === false);
assert.ok(estLectureLibre(ligneTdrive(70, 'Serie/Saison 1', docTdrive(701)), new Set()));

// Corbeille TDrive : trash masque le sous-arbre, untrash le ramène.
const corbeille = [
  ligneTdrive(50, 'TDX1|t=mkdir|obj=d:5|p=|n=PP'),
  ligneTdrive(51, 'TDX1|t=f|p=d:5|n=pic.jpg|sz=10|ts=1700000500', docTdrive(511, 10, 'pic.jpg')),
  ligneTdrive(52, 'TDX1|t=trash|obj=d:5|rev=1|del=1700000600|purge=1703600000'),
];
assert.equal(projeterTDrive(corbeille).entrees.length, 0);
corbeille.push(ligneTdrive(53, 'TDX1|t=untrash|obj=d:5|p=|n=PP|rev=2'));
const ramene = projeterTDrive(corbeille);
assert.equal(ramene.entrees.length, 1);
assert.equal(ramene.entrees[0].dir, 'PP');

// Garde anti-cycles : un journal abîmé ne fait pas planter la lecture.
const cycle = [
  ligneTdrive(60, 'TDX1|t=mkdir|obj=d:a|p=d:b|n=A'),
  ligneTdrive(61, 'TDX1|t=mkdir|obj=d:b|p=d:a|n=B'),
  ligneTdrive(62, 'TDX1|t=f|p=d:a|n=piege.mkv|sz=1|ts=1700000700', docTdrive(621, 1, 'piege.mkv')),
];
assert.equal(projeterTDrive(cycle).entrees.length, 0);

const shared = { messages: [], storage: null };
const made = [];
const factory = (apiId, apiHash, session) => {
  const instance = new FakeSession(apiId, apiHash, session, shared);
  made.push(instance);
  return instance;
};
const uploads = [];
const downloads = [];
const options = () => ({
  factory,
  emitUpload: (event) => uploads.push(event),
  emitDownload: (event) => downloads.push(event),
  fallbackDir: async () => dir,
});

const vault = new TelegramVault(dir, protect, unprotect);
const service = new TelegramService(vault, options());

// Saisies refusées avant tout envoi de code.
await assert.rejects(
  service.beginLogin(undefined, undefined, '+225 07 00 00 00 00'),
  /my\.telegram\.org/,
);
await assert.rejects(service.beginLogin('123', 'a'.repeat(32), 'abc'), /Numéro de téléphone/);

// Connexion en trois temps : code erroné, 2FA, succès.
assert.deepEqual(await service.beginLogin('123', 'a'.repeat(32), '+225 07 00 00 00 00'), {
  step: 'code',
});
await assert.rejects(service.submitCode('00000'), /PHONE_CODE_INVALID/);
assert.deepEqual(await service.submitCode('11111'), { step: 'password' });
await assert.rejects(service.submitPassword('mauvais'), /PASSWORD_HASH_INVALID/);
const connexion = await service.submitPassword('secret-2fa');
assert.equal(connexion.step, 'ok');
assert.equal(connexion.account.accountId, 'telegram-4242');
assert.equal(connexion.account.phone, '+2250700000000');

// Le coffre est chiffré : ni session, ni API Hash en clair.
const comptes = await service.accounts();
assert.equal(comptes.length, 1);
assert.equal(JSON.stringify(comptes).includes('fake-session'), false);
assert.equal(JSON.stringify(comptes).includes('a'.repeat(32)), false);
const coffre = await readFile(join(dir, 'telegram-accounts.enc'));
assert.equal(coffre.includes(Buffer.from('fake-session')), false);
assert.equal(coffre.includes(Buffer.from('a'.repeat(32))), false);

// Reprise de session : un second service lit le même coffre.
const restauree = new TelegramService(new TelegramVault(dir, protect, unprotect), options());
assert.equal((await restauree.accounts()).length, 1);

// Bibliothèque : un film à la racine, une série à deux saisons.
const film = makeEntry({ name: 'film-1.mkv', dir: '', size: 1000, date: Date.now() - 5000 });
const e01s1 = makeEntry({ name: 'E01.mkv', dir: 'Serie/Saison 1', size: 2000, date: Date.now() - 4000 });
const e02s1 = makeEntry({ name: 'E02.mkv', dir: 'Serie/Saison 1', size: 3000, date: Date.now() - 3000 });
const e01s2 = makeEntry({ name: 'E01.mkv', dir: 'Serie/Saison 2', size: 4000, date: Date.now() - 2000 });
const cdn = makeEntry({ name: 'cdn-film.mkv', dir: 'Serie', size: 512, docId: '9999' });
shared.messages.push(film, e01s1, e02s1, e01s2, cdn);
const compte = 'telegram-4242';

// Index unique pour plusieurs lectures. La session du service restauré est
// créée au premier accès : on la capture pour piloter la suite du test.
const racine = await restauree.list(compte, ROOT_FOLDER_ID);
const scanneur = made.at(-1);
assert.deepEqual(racine.map((f) => `${f.kind}:${f.name}`).sort(), [
  'file:film-1.mkv',
  'folder:Serie',
]);
const serie = await restauree.list(compte, pathId('Serie'));
assert.deepEqual(serie.map((f) => f.name).sort(), ['Saison 1', 'Saison 2', 'cdn-film.mkv']);
const saison1 = await restauree.list(compte, pathId('Serie/Saison 1'));
assert.deepEqual(saison1.map((f) => f.name), ['E01.mkv', 'E02.mkv']);
assert.equal(scanneur.calls.history, 1, 'un seul scan pour plusieurs listages');
await restauree.list(compte, ROOT_FOLDER_ID);
assert.equal(scanneur.calls.history, 1, 'le cache évite un second scan');

// Recherche, récents, localisation, plan, inspection.
const trouves = await restauree.search(compte, 'e01');
assert.equal(trouves.length, 2);
const recents = await restauree.recent(compte, 3);
assert.deepEqual(recents.map((f) => f.name), ['cdn-film.mkv', 'E01.mkv', 'E02.mkv']);
const trail = await restauree.locate(compte, fileId(e01s1.messageId));
assert.deepEqual(trail.map((s) => s.name), ['Serie', 'Saison 1']);
assert.deepEqual(trail.map((s) => s.id), [pathId('Serie'), pathId('Serie/Saison 1')]);
const plan = await restauree.plan(compte, ROOT_FOLDER_ID);
assert.deepEqual(
  plan.files.map((f) => f.path).sort(),
  ['Serie/Saison 1/E01.mkv', 'Serie/Saison 1/E02.mkv', 'Serie/Saison 2/E01.mkv', 'Serie/cdn-film.mkv', 'film-1.mkv'],
);
assert.deepEqual(plan.folders.sort(), ['Serie', 'Serie/Saison 1', 'Serie/Saison 2']);
assert.equal(plan.totalBytes, 1000 + 2000 + 3000 + 4000 + 512);
const relu = await restauree.inspect(compte, fileId(e02s1.messageId));
assert.equal(relu.name, 'E02.mkv');
assert.equal(relu.size, 3000);

// Usage : mesure locale, aucun quota annoncé.
const mesure = await restauree.usage(compte);
assert.equal(mesure.quotaBytes, 0);
assert.equal(mesure.usedBytes, 1000 + 2000 + 3000 + 4000 + 512);
assert.equal(scanneur.calls.history, 2, 'le rafraîchissement rescanne le canal');

// Envoi de fichiers choisis (caption = dossier courant).
const envoiDir = await mkdtemp(join(tmpdir(), 'tg-envoi-'));
const fichierA = join(envoiDir, 'bonus.mkv');
await writeFile(fichierA, Buffer.alloc(64, 7));
const resultatA = await restauree.uploadFiles(compte, pathId('Serie/Saison 2'), [fichierA]);
assert.deepEqual(
  { sent: resultatA.sent, failed: resultatA.failed, skipped: resultatA.skipped },
  { sent: 1, failed: 0, skipped: 0 },
);
assert.ok(uploads.some((e) => e.status === 'done' && e.name === 'bonus.mkv'));
const dansSaison2 = await restauree.list(compte, pathId('Serie/Saison 2'));
assert.deepEqual(dansSaison2.map((f) => f.name).sort(), ['E01.mkv', 'bonus.mkv']);

// Envoi d'un dossier : l'arborescence série/saison/épisode part telle quelle.
const arbo = join(envoiDir, 'NouvelleSerie');
await mkdir(join(arbo, 'Saison 1'), { recursive: true });
await writeFile(join(arbo, 'Saison 1', 'E01.mkv'), Buffer.alloc(32, 1));
await writeFile(join(arbo, 'Saison 1', 'E02.mkv'), Buffer.alloc(32, 2));
await writeFile(join(arbo, 'README.txt'), 'notes');
const resultatB = await restauree.uploadFolder(compte, ROOT_FOLDER_ID, arbo);
assert.equal(resultatB.sent, 3);
assert.equal(resultatB.failed, 0);
const nouvelle = await restauree.list(compte, pathId('NouvelleSerie/Saison 1'));
assert.deepEqual(nouvelle.map((f) => f.name), ['E01.mkv', 'E02.mkv']);

// Choix du canal : l'utilisateur branche un canal existant déjà rempli
// de fichiers (à la place du canal créé à la première connexion).
shared.channels = [
  { id: '5953926086', accessHash: '-99887766', title: 'BOITIER_CLOUD', date: 1766300000 },
];
const canaux = await restauree.channels(compte);
assert.deepEqual(canaux.map((c) => c.title), ['BOITIER_CLOUD']);
await assert.rejects(
  restauree.setChannel(compte, { id: 'pas-un-id', accessHash: '1', title: 'x' }),
  /introuvable/,
);
const avantScan = scanneur.calls.history;
await restauree.setChannel(compte, canaux[0]);
assert.equal((await restauree.accounts())[0].channelTitle, 'BOITIER_CLOUD');
await restauree.list(compte, ROOT_FOLDER_ID);
assert.ok(
  scanneur.calls.history > avantScan,
  'le changement de canal jette l’index et rescanne',
);

// Limite de taille : un fichier au-dessus du plafond est ignoré, pas envoyé.
const petitService = new TelegramService(new TelegramVault(dir, protect, unprotect), {
  ...options(),
  maxUploadBytes: 4,
});
const gros = join(envoiDir, 'gros.mkv');
await writeFile(gros, Buffer.alloc(32, 9));
const resultatC = await petitService.uploadFiles(compte, ROOT_FOLDER_ID, [gros]);
assert.deepEqual(
  { sent: resultatC.sent, skipped: resultatC.skipped },
  { sent: 0, skipped: 1 },
);

// Téléchargement simple : le fichier arrive intact sous Téléchargements/Telegram.
const session = scanneur;
await restauree.download({
  id: 'dl-2',
  accountId: compte,
  fileId: fileId(film.messageId),
  name: 'film-1.mkv',
  size: 1000,
  subPath: 'Telegram/Film',
});
await waitFor(() => downloads.some((e) => e.id === 'dl-2' && e.status === 'done'), 'fin dl-2');
const reluSimple = await readFile(join(dir, 'Telegram', 'Film', 'film-1.mkv'));
assert.deepEqual([...reluSimple], [...bytesFor(1000)]);

// Reprise réelle : le flux se bloque à 1024 o, on met en pause, puis on reprend.
const grosFilm = makeEntry({ name: 'film-pause.mkv', dir: '', size: 4096 });
shared.messages.push(grosFilm);
const gate = session.armGate(1024);
await restauree.download({
  id: 'dl-reprise',
  accountId: compte,
  fileId: fileId(grosFilm.messageId),
  name: 'film-pause.mkv',
  size: 4096,
  subPath: 'Telegram/Film',
});
await waitFor(() => session.blocked, 'flux bloqué à 1024 o');
assert.equal(session.calls.streamFroms.at(-1), 0, 'premier appel à partir de zéro');
restauree.pause('dl-reprise');
gate.release();
await waitFor(
  () => downloads.some((e) => e.id === 'dl-reprise' && e.status === 'paused'),
  'pause annoncée',
);
const repris = await restauree.resume('dl-reprise');
assert.equal(repris, true);
await waitFor(
  () => downloads.some((e) => e.id === 'dl-reprise' && e.status === 'done'),
  'reprise terminée',
);
assert.equal(session.calls.streamFroms.at(-1), 1024, 'la reprise repart à l’octet 1024');
const reluDisque = await readFile(join(dir, 'Telegram', 'Film', 'film-pause.mkv'));
assert.equal(reluDisque.length, 4096);
for (let i = 0; i < 4096; i += 1) {
  if (reluDisque[i] !== i % 251) throw new Error(`octet ${i} corrompu après reprise`);
}

// Fichier servi par le CDN : échec lisible, pas un crash.
await restauree.download({
  id: 'dl-cdn',
  accountId: compte,
  fileId: fileId(cdn.messageId),
  name: 'cdn-film.mkv',
  size: 512,
  subPath: 'Telegram/Film',
});
await waitFor(() => downloads.some((e) => e.id === 'dl-cdn' && e.status === 'error'), 'erreur CDN');
const echecCdn = downloads.find((e) => e.id === 'dl-cdn' && e.status === 'error');
assert.match(String(echecCdn.message ?? ''), /CDN/);

// Reconnexion : les identifiants API viennent du coffre, le canal est réutilisé.
const reconnexion = await service.beginLogin(undefined, undefined, undefined, compte);
assert.deepEqual(reconnexion, { step: 'code' });
const sessionReconnexion = made.at(-1);
const reconnecte = await service.submitCode('12345');
assert.equal(reconnecte.step, 'ok');
assert.equal(sessionReconnexion.calls.existing, 1, 'le canal déjà créé est réutilisé');
assert.equal((await service.accounts()).length, 1);

// Un autre compte attendu : refus avant d’écraser quoi que ce soit.
const autre = await service.beginLogin(
  '123',
  'a'.repeat(32),
  '+225 07 00 00 00 01',
  'telegram-9999',
);
assert.deepEqual(autre, { step: 'code' });
await assert.rejects(service.submitCode('12345'), /ne correspond pas/);
assert.equal((await service.accounts())[0].accountId, 'telegram-4242');

// Annulation : l'état intermédiaire disparaît, le code suivant est refusé.
await service.beginLogin(undefined, undefined, undefined, compte);
await service.cancelLogin();
await assert.rejects(service.submitCode('12345'), /expiré/);

// Plafond d'index : au-delà, l'inventaire s'arrête au lieu de mentir.
const borne = new TelegramService(new TelegramVault(dir, protect, unprotect), {
  ...options(),
  maxMessages: 2,
});
await assert.rejects(borne.list(compte, ROOT_FOLDER_ID), /trop volumineux/);

// Pas de corbeille, et hors plan de doublons : aucune suppression proposée.
assert.equal('trash' in restauree, false);
const entree = (provider, remoteId) => ({
  provider,
  providerName: provider,
  accountName: 'Compte',
  accountEmail: 'compte@test.ci',
  remoteId,
  remoteAccountId: `acc-${provider}`,
  path: '/film-1.mkv',
  parentPath: '/',
  name: 'film-1.mkv',
  kind: 'file',
  size: 1000,
  modified: '',
  mimeType: 'video/x-matroska',
  status: 'OK',
  message: '',
});
const planTelegramSeul = buildDuplicatePlan([
  entree('telegram', fileId(film.messageId)),
  entree('terabox', 'tb_1'),
]);
assert.equal(planTelegramSeul.groups.length, 0, 'Telegram n’ouvre aucun groupe de doublons');
const planAvec = buildDuplicatePlan([
  entree('telegram', fileId(film.messageId)),
  entree('terabox', 'tb_1'),
  entree('gdrive', 'g_1'),
]);
assert.equal(planAvec.groups.length, 1, 'les autres fournisseurs restent concernés');
assert.equal(planAvec.groups[0].candidates.length, 1);
assert.equal(planAvec.groups[0].keeper.provider, 'terabox');

// Identifiants API fournis par l'environnement : les champs de saisie disparaissent.
const envService = new TelegramService(new TelegramVault(dir, protect, unprotect), {
  ...options(),
  envApiId: '424242',
  envApiHash: 'env-hash-value-0123456789',
});
assert.equal(await envService.apiFromEnvironment(), true);
assert.equal(await service.apiFromEnvironment(), false);
assert.deepEqual(await envService.beginLogin(undefined, undefined, '+225 07 00 00 00 02'), {
  step: 'code',
});
await envService.cancelLogin();

// Déconnexion : le compte sort du coffre, la session est fermée.
await restauree.disconnect(compte);
assert.equal((await restauree.accounts()).length, 0);
assert.equal(scanneur.closed, true, 'la connexion MTPROTO est refermée');
await assert.rejects(restauree.list(compte, ROOT_FOLDER_ID), /reconnectez/);

await rm(dir, { recursive: true, force: true });
await rm(envoiDir, { recursive: true, force: true });

// Le schéma TL de GramJS exige `title:string about:string` sur createChannel
// (aucun flag) : sans `about`, la sérialisation plante sur `undefined.constructor`
// (« Cannot read properties of undefined (reading 'constructor') »), la session
// se ferme et le canal n'est jamais créé — régression v0.27.3.
const gramjsSource = await readFile(new URL('../telegram/gramjs.ts', import.meta.url), 'utf8');
assert.match(
  gramjsSource,
  /CreateChannel\(\{\s*title,\s*broadcast: true,\s*about: ''\s*\}\)/,
  'CreateChannel doit transmettre about (champ obligatoire du schéma TL)',
);

// Le choix du canal doit être câblé de bout en bout (IPC + pont) : un
// handler absent se traduirait par « canal inconnu » à l'exécution.
const apiSource = await readFile(new URL('../api.ts', import.meta.url), 'utf8');
assert.match(apiSource, /handle\(channels\.telegramChannels,/);
assert.match(apiSource, /handle\(channels\.telegramSetChannel,/);
const preloadSource = await readFile(new URL('../preload.cjs', import.meta.url), 'utf8');
assert.match(preloadSource, /invoke\('telegram:channels'/);
assert.match(preloadSource, /invoke\('telegram:set-channel'/);

/* --------------------------------------------------------------------------
 * Pipeline de téléchargement : plusieurs requêtes en vol, livraison dans
 * l'ordre, reprise alignée sur les blocs d'1 Mo (core.telegram.org/api/files).
 * ------------------------------------------------------------------------ */
const MEGA = 1024 * 1024;
const collecter = async (flux) => {
  const morceaux = [];
  for await (const morceau of flux) morceaux.push(Buffer.from(morceau));
  return Buffer.concat(morceaux);
};
const fauxFichier = (longueur) => {
  const buffer = Buffer.alloc(longueur);
  for (let i = 0; i < longueur; i += 1) buffer[i] = i % 251;
  return buffer;
};
const signalNeuf = () => new AbortController().signal;

// 1. Lecture complète : ordre respecté malgré des réponses désordonnées,
//    fenêtre respectée, aucune requête au-delà de la taille connue.
{
  const fichier = fauxFichier(3 * MEGA + MEGA / 2);
  const delais = { 0: 50, [MEGA]: 30, [2 * MEGA]: 10, [3 * MEGA]: 5 };
  const appels = [];
  let enVol = 0;
  let maxEnVol = 0;
  const lire = async (offset) => {
    appels.push(offset);
    enVol += 1;
    maxEnVol = Math.max(maxEnVol, enVol);
    await new Promise((r) => setTimeout(r, delais[offset] ?? 0));
    enVol -= 1;
    return fichier.subarray(offset, Math.min(offset + MEGA, fichier.length));
  };
  const obtenu = await collecter(
    pipelineMorceaux({
      lire,
      debut: 0,
      morceau: MEGA,
      fenetre: 4,
      taille: fichier.length,
      signal: signalNeuf(),
    }),
  );
  assert.equal(Buffer.compare(obtenu, fichier), 0, 'contenu intact, dans l’ordre');
  assert.deepEqual(appels, [0, MEGA, 2 * MEGA, 3 * MEGA], 'offsets alignés, rien au-delà');
  assert.ok(maxEnVol >= 2, 'plus d’une requête en vol (pipelining effectif)');
  assert.ok(maxEnVol <= 4, 'fenêtre jamais dépassée');
}

// 2. Reprise à un octet non aligné : requête recalée vers le bas, tête
//    retirée — le flux commence exactement à l'octet demandé.
{
  const fichier = fauxFichier(3 * MEGA + 1234);
  const debut = MEGA + 500000;
  const appels = [];
  const lire = async (offset) => {
    appels.push(offset);
    await new Promise((r) => setTimeout(r, 5));
    return fichier.subarray(offset, Math.min(offset + MEGA, fichier.length));
  };
  const obtenu = await collecter(
    pipelineMorceaux({
      lire,
      debut,
      morceau: MEGA,
      fenetre: 4,
      taille: fichier.length,
      signal: signalNeuf(),
    }),
  );
  assert.equal(Buffer.compare(obtenu, fichier.subarray(debut)), 0, 'reprise exacte');
  assert.equal(appels[0], MEGA, 'offset de reprise aligné sur le bloc d’1 Mo');
}

// 3. Taille inconnue : fin détectée au morceau court ; les requêtes
//    au-delà de la fin, rejetées, ne doivent jamais devenir des rejets
//    non traités (le test échouerait sinon).
{
  const fichier = fauxFichier(MEGA + 1000);
  const lire = async (offset) => {
    if (offset >= fichier.length) throw new Error('OFFSET_INVALID');
    await new Promise((r) => setTimeout(r, 2));
    return fichier.subarray(offset, Math.min(offset + MEGA, fichier.length));
  };
  const obtenu = await collecter(
    pipelineMorceaux({ lire, debut: 0, morceau: MEGA, fenetre: 4, signal: signalNeuf() }),
  );
  assert.equal(Buffer.compare(obtenu, fichier), 0);
  await new Promise((r) => setTimeout(r, 30));
}

// 4. Erreur réseau : rejeté à la lecture, pas de sortie silencieuse.
{
  const lire = async () => {
    throw new Error('réseau indisponible');
  };
  await assert.rejects(
    collecter(pipelineMorceaux({ lire, debut: 0, morceau: MEGA, fenetre: 2, signal: signalNeuf() })),
    /réseau indisponible/,
  );
}

// 5. Abort pendant une requête : le flux se ferme immédiatement en erreur.
{
  const controleur = new AbortController();
  const lire = () => new Promise(() => {});
  const flux = pipelineMorceaux({
    lire,
    debut: 0,
    morceau: MEGA,
    fenetre: 2,
    signal: controleur.signal,
  });
  const lecture = collecter(flux);
  setTimeout(() => controleur.abort(), 10);
  await assert.rejects(lecture, /ERR_STREAM_PREMATURE_CLOSE/);
}

console.log('✔ Telegram : connexion, arborescence, envoi, reprise, aucune suppression');
