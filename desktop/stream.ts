/**
 * Serveur de lecture local : transporte les octets d'un fichier cloud vers
 * le lecteur de l'interface, **en plages HTTP** (206) pour permettre le saut.
 *
 * Pourquoi un serveur plutôt qu'un schéma Electron : `<video>` et la
 * bibliothèque de dé-muxage TS émettent des requêtes `Range` et des
 * pré-volages CORS — un vrai serveur HTTP local sur 127.0.0.1 répond
 * exactement comme le ferait un CDN, sans particularité de schéma
 * privilégié à déboguer sur la machine de l'utilisateur.
 *
 * Sécurité :
 *   - lien sur 127.0.0.1 uniquement (jamais exposé sur le réseau) ;
 *   - jeton aléatoire par lancement dans le chemin (une autre application
 *     locale ne peut pas deviner l'adresse) ;
 *   - le fournisseur, le compte et le fichier ne sont ouverts que par les
 *     services du processus principal : aucune session, aucun jeton ne
 *     transite par l'URL ni par le renderer.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import type { ProviderId } from '../src/data/catalog.ts';
import { log } from './log.ts';

/** Fichier ouvert : corps (web ou Node), taille totale connue, départ réel. */
export interface FluxStream {
  body: ReadableStream<Uint8Array> | NodeJS.ReadableStream;
  size?: number;
  start: number;
  resumed: boolean;
}

export type OuvreurStream = (
  provider: ProviderId,
  accountId: string,
  fileId: string,
  from: number,
  signal: AbortSignal,
) => Promise<FluxStream>;

export interface ServeurStream {
  /** Adresse de base, jeton inclus : `http://127.0.0.1:port/jeton`. */
  base(): string;
  close(): Promise<void>;
}

/** Fournisseurs acceptés dans le chemin — tout autre est refusé. */
const FOURNISSEURS: readonly string[] = ['gdrive', 'mega', 'shadow', 'terabox', 'telegram'];

/** Type MIME déduit du nom affiché (le lecteur natif en a besoin). */
function mimeDuNom(nom: string): string {
  const point = nom.lastIndexOf('.');
  const ext = point >= 0 ? nom.slice(point + 1).toLowerCase() : '';
  switch (ext) {
    case 'mp4':
    case 'm4v':
      return 'video/mp4';
    case 'mov':
      return 'video/quicktime';
    case 'webm':
      return 'video/webm';
    case 'ts':
    case 'm2ts':
    case 'mts':
      return 'video/mp2t';
    case 'mkv':
      return 'video/x-matroska';
    case 'avi':
      return 'video/x-msvideo';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Plage demandée par le client : en-tête `Range: bytes=N-M` en priorité,
 * puis paramètre `?from=` (le dé-muxage TS l'utilise). Le bornage `M`
 * compte : l'analyse de signature du lecteur demande `bytes=0-1023`, et
 * sans le fin on renverrait le fichier entier (des minutes d'attente sur
 * un gros fichier, pour1 Ko utile). Un suffixe (`bytes=-N`) ou une
 * demande malformée est ignorée (plage complète, conforme RFC).
 */
function plageDemandee(
  req: IncomingMessage,
  url: URL,
): { depart: number; fin: number | null } {
  const entete = req.headers.range;
  if (typeof entete === 'string') {
    const plage = /^bytes=(\d+)-(\d*)$/.exec(entete.trim());
    if (plage) {
      const depart = Number(plage[1]);
      const brut = plage[2] === '' ? null : Number(plage[2]);
      const fin =
        brut !== null && Number.isFinite(brut) && brut >= depart ? brut : null;
      return { depart, fin };
    }
  }
  const brut = Number(url.searchParams.get('from') ?? 0);
  return {
    depart: Number.isFinite(brut) && brut > 0 ? Math.floor(brut) : 0,
    fin: null,
  };
}

function cors(res: ServerResponse): void {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET, HEAD, OPTIONS');
  res.setHeader('access-control-allow-headers', 'Range');
  res.setHeader('access-control-expose-headers', 'Content-Range, Content-Length, Accept-Ranges');
  res.setHeader('access-control-max-age', '86400');
}

function estWebStream(corps: unknown): corps is ReadableStream<Uint8Array> {
  return typeof (corps as ReadableStream<Uint8Array> | undefined)?.getReader === 'function';
}

/** Ferme un corps qu'on ne consomme pas (annulation ou lecture HEAD). */
function arreterCorps(corps: FluxStream['body']): void {
  if (estWebStream(corps)) {
    void corps.cancel().catch(() => undefined);
    return;
  }
  (corps as NodeJS.ReadableStream & { destroy?(): void }).destroy?.();
}

/** Écrit le corps avec retour d'annulation à la déconnexion du client. */
async function pump(res: ServerResponse, corps: FluxStream['body']): Promise<void> {
  if (estWebStream(corps)) {
    const lecteur = corps.getReader();
    try {
      for (;;) {
        const { value, done } = await lecteur.read();
        if (done) break;
        if (value) {
          if (!res.write(value)) await once(res, 'drain');
        }
      }
      res.end();
    } catch (cause) {
      lecteur.cancel().catch(() => undefined);
      res.destroy(cause instanceof Error ? cause : undefined);
    }
    return;
  }
  const flux = corps as NodeJS.ReadableStream;
  await new Promise<void>((resolve) => {
    flux.pipe(res);
    flux.on('error', () => { res.destroy(); resolve(); });
    res.on('close', () => { arreterCorps(flux); resolve(); });
    res.on('finish', resolve);
  });
}

/**
 * Pompe exactement `octets` octets puis referme la source : une plage
 * bornée ne doit jamais tirer le fichier entier derrière elle.
 */
async function pumpBorne(
  res: ServerResponse,
  corps: FluxStream['body'],
  octets: number,
): Promise<void> {
  if (estWebStream(corps)) {
    const lecteur = corps.getReader();
    let restant = octets;
    try {
      while (restant > 0) {
        const { value, done } = await lecteur.read();
        if (done) break;
        if (!value?.length) continue;
        const morceau = value.length <= restant ? value : value.subarray(0, restant);
        restant -= morceau.length;
        if (!res.write(morceau)) await once(res, 'drain');
      }
      // Coupe la source : sur un fichier de353 Mo, laisser la connexion
      // ouverte épuiserait le fournisseur pour1 Ko demandé.
      lecteur.cancel().catch(() => undefined);
      res.end();
    } catch (cause) {
      lecteur.cancel().catch(() => undefined);
      res.destroy(cause instanceof Error ? cause : undefined);
    }
    return;
  }
  const flux = corps as NodeJS.ReadableStream;
  try {
    let restant = octets;
    for await (const morceauBrut of flux as AsyncIterable<unknown>) {
      if (restant <= 0) break;
      const morceau =
        morceauBrut instanceof Uint8Array
          ? Buffer.from(morceauBrut)
          : Buffer.from(String(morceauBrut));
      const pris = morceau.length <= restant ? morceau : morceau.subarray(0, restant);
      restant -= pris.length;
      if (!res.write(pris)) await once(res, 'drain');
    }
    res.end();
  } catch (cause) {
    res.destroy(cause instanceof Error ? cause : undefined);
  } finally {
    arreterCorps(flux);
  }
}

/**
 * Crée et démarre le serveur (port éphémère,127.0.0.1).
 * `ouvrir` est fourni par le processus principal et route vers le service
 * du fournisseur concerné — ce module ne connaît aucune session.
 */
export async function createStreamServer(ouvrir: OuvreurStream): Promise<ServeurStream> {
  const jeton = randomBytes(18).toString('base64url');
  const serveur: Server = createServer((req, res) => {
    void traite(req, res);
  });

  async function traite(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const aborteur = new AbortController();
    // Fermeture du client avant la fin du corps : on annule l'ouverture
    // côté fournisseur pour ne pas lire un fichier pour rien.
    res.on('close', () => { if (!res.writableEnded) aborteur.abort(); });
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      cors(res);
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.end();
        return;
      }
      // /<jeton>/<fournisseur>/<compte encodé>/<fichier encodé>
      // — le découpage commence par la chaîne vide du slash initial.
      const segments = url.pathname.split('/');
      const [, jetonVue, fournisseur, compteEnc, fichierEnc] = segments;
      if (
        jetonVue !== jeton ||
        !fournisseur || !FOURNISSEURS.includes(fournisseur) ||
        !compteEnc || !fichierEnc ||
        segments.length !== 5
      ) {
        res.statusCode = 404;
        res.end('Adresse de lecture inconnue.');
        return;
      }
      const compte = decodeURIComponent(compteEnc);
      const fichier = decodeURIComponent(fichierEnc);
      const nom = url.searchParams.get('name') ?? fichier;
      const { depart, fin } = plageDemandee(req, url);

      let flux: FluxStream;
      try {
        flux = await ouvrir(fournisseur as ProviderId, compte, fichier, depart, aborteur.signal);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        log(`lecture · ${fournisseur}/${compte} · ${message}`);
        res.statusCode = 404;
        res.end('Fichier indisponible pour la lecture.');
        return;
      }
      if (aborteur.signal.aborted) {
        arreterCorps(flux.body);
        res.end();
        return;
      }

      const taille = typeof flux.size === 'number' && flux.size > 0 ? flux.size : 0;
      res.setHeader('accept-ranges', 'bytes');
      res.setHeader('content-type', mimeDuNom(nom));
      // Une ligne par requête (rares : une ouverture, puis les sauts) : sans
      // elle, un lecteur en échec laisse un journal muet.
      res.on('close', () =>
        log(
          `lecture · ${fournisseur} · GET depuis ${depart} o · ${res.statusCode} · ${fichier.slice(0, 40)}`,
        ),
      );

      const plageHonoree = flux.start === depart;
      if (fin !== null && plageHonoree && taille > 0) {
        // Plage BORNÉE (« bytes=0-1023 » : l'analyse de signature du
        // lecteur) : quelques octets seulement. Renvoyer le fichier
        // entier ferait patienter l'analyse des minutes sur un gros
        // fichier — et épuiserait la session du fournisseur pour1 Ko lu.
        if (depart >= taille) {
          res.statusCode = 416;
          res.setHeader('content-range', `bytes */${taille}`);
          arreterCorps(flux.body);
          res.end();
          return;
        }
        const derniere = Math.min(fin, taille - 1);
        res.statusCode = 206;
        res.setHeader('content-range', `bytes ${depart}-${derniere}/${taille}`);
        res.setHeader('content-length', String(derniere - depart + 1));
        if (req.method === 'HEAD') {
          arreterCorps(flux.body);
          res.end();
          return;
        }
        await pumpBorne(res, flux.body, derniere - depart + 1);
        return;
      }
      if (depart > 0 && plageHonoree) {
        // Plage honorée :206 + Content-Range (jusqu'à la fin du fichier).
        // La taille est connue dans tous les services ; sans elle, `*`
        // reste conforme.
        res.statusCode = 206;
        const derniere = taille > 0 ? String(taille - 1) : '*';
        res.setHeader('content-range', `bytes ${depart}-${derniere}/${taille > 0 ? String(taille) : '*'}`);
        if (taille > 0) res.setHeader('content-length', String(taille - depart));
      } else {
        //200 complet (demande simple, ou plage refusée par le fournisseur).
        res.statusCode = 200;
        if (depart > 0) log(`lecture · ${fournisseur} · plage ${depart} o refusée, fichier complet`);
        // Taille déclarée : indispensable aux MP4 dont l'index (moov) est en
        // fin de fichier — sans elle, Chromium ignore où sauter, affiche
        // 0:00 et peut déclarer le fichier illisible.
        if (taille > 0 && flux.start === 0) res.setHeader('content-length', String(taille));
      }

      if (req.method === 'HEAD') {
        arreterCorps(flux.body);
        res.end();
        return;
      }
      await pump(res, flux.body);
    } catch (cause) {
      log(`lecture · erreur ${cause instanceof Error ? cause.message : String(cause)}`);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  }

  serveur.listen(0, '127.0.0.1');
  await once(serveur, 'listening');
  const adresse = serveur.address();
  if (!adresse || typeof adresse === 'string') throw new Error('Serveur de lecture local indisponible.');
  log(`lecture locale ·127.0.0.1:${adresse.port}`);
  return {
    base: () => `http://127.0.0.1:${adresse.port}/${jeton}`,
    close: () =>
      new Promise<void>((resolve) => {
        serveur.closeAllConnections?.();
        serveur.close(() => resolve());
      }),
  };
}

/* État du lancement courant : démarré par `main.ts`, interrogé par l'IPC. */
let enCours: Promise<ServeurStream> | null = null;

export function demarrerStream(ouvrir: OuvreurStream): void {
  if (enCours) return;
  enCours = createStreamServer(ouvrir);
}

export async function baseStream(): Promise<string | null> {
  if (!enCours) return null;
  try {
    return (await enCours).base();
  } catch {
    return null;
  }
}

export function fermerStream(): void {
  const promesse = enCours;
  enCours = null;
  void promesse
    ?.then((serveur) => serveur.close())
    .catch(() => undefined);
}
