/**
 * Serveur de lecture local : plages HTTP (206), MIME, jeton, CORS, deux
 * sorties de corps (web et Node). Aucun réseau sortant — tout est local.
 */
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createStreamServer } from '../stream.ts';

const FICHIER = Buffer.from('0123456789ABCDEF'); // 16 octets
function web(données) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(données));
      controller.close();
    },
  });
}

const appels = [];
const ouvrir = async (provider, compte, fichier, from, signal) => {
  appels.push({ provider, compte, fichier, from, aborde: signal.aborted });
  if (fichier === 'ignorer') {
    // Le fournisseur répond complet malgré la demande de plage.
    return { body: web(FICHIER), size: 16, start: 0, resumed: false };
  }
  if (fichier === 'node-stream') {
    return { body: Readable.from([FICHIER]), size: 16, start: 0, resumed: false };
  }
  if (fichier === 'absent') throw new Error('fichier introuvable');
  return {
    body: web(FICHIER.subarray(from)),
    size: 16,
    start: from,
    resumed: from > 0,
  };
};

const serveur = await createStreamServer(ouvrir);
const base = serveur.base();
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9_-]+$/);
const jeton = base.slice(base.lastIndexOf('/') + 1);

//1. Pré-volage CORS : le dé-muxage TS envoie un en-tête `Range`.
let reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`, {
  method: 'OPTIONS',
  headers: { Range: 'bytes=4-' },
});
assert.equal(reponse.status, 204);
assert.equal(reponse.headers.get('access-control-allow-headers'), 'Range');
assert.equal(reponse.headers.get('access-control-allow-origin'), '*');

//2. Sans plage :200 complet, type MIME déduit du nom affiché.
reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`);
assert.equal(reponse.status, 200);
assert.equal(reponse.headers.get('content-type'), 'video/mp4');
assert.equal(reponse.headers.get('accept-ranges'), 'bytes');
assert.equal(await reponse.text(), '0123456789ABCDEF');

//3. Plage honorée :206 + Content-Range exact + corps tranché.
reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`, {
  headers: { Range: 'bytes=4-' },
});
assert.equal(reponse.status, 206);
assert.equal(reponse.headers.get('content-range'), 'bytes 4-15/16');
assert.equal(reponse.headers.get('content-length'), '12');
assert.equal(await reponse.text(), '456789ABCDEF');

//4. Paramètre `from` (voie du dé-muxage TS sans en-tête).
reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.ts&from=6`);
assert.equal(reponse.status, 206);
assert.equal(reponse.headers.get('content-range'), 'bytes 6-15/16');
assert.equal(reponse.headers.get('content-type'), 'video/mp2t');
assert.equal(await reponse.text(), '6789ABCDEF');

//5. Fournisseur qui ignore la plage :200 complet — jamais un206 de façade.
reponse = await fetch(`${base}/gdrive/compte/ignorer?name=film.mp4`, {
  headers: { Range: 'bytes=4-' },
});
assert.equal(reponse.status, 200);
assert.equal(await reponse.text(), '0123456789ABCDEF');

//6. Corps Node (MEGA livre un Readable) : pipé à l'identique.
reponse = await fetch(`${base}/mega/compte/node-stream?name=serie.mkv`);
assert.equal(reponse.status, 200);
assert.equal(reponse.headers.get('content-type'), 'video/x-matroska');
assert.equal(await reponse.text(), '0123456789ABCDEF');

//7. Mauvais jeton et fournisseur inconnu :404, aucune ouverture côté services.
const avant = appels.length;
reponse = await fetch(
  `${base.replace(jeton, 'jeton-faux')}/gdrive/compte/fichier?name=film.mp4`,
);
assert.equal(reponse.status, 404);
reponse = await fetch(`${base}/inconnu/compte/fichier?name=film.mp4`);
assert.equal(reponse.status, 404);
assert.equal(appels.length, avant);

//8. Fichier absent chez le fournisseur :404 sobre, sans détail interne.
reponse = await fetch(`${base}/gdrive/compte/absent?name=x.mp4`);
assert.equal(reponse.status, 404);
assert.equal(await reponse.text(), 'Fichier indisponible pour la lecture.');
assert.equal(appels.at(-1).fichier, 'absent');

//9. HEAD : mêmes en-têtes, aucun corps.
reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`, {
  method: 'HEAD',
  headers: { Range: 'bytes=4-' },
});
assert.equal(reponse.status, 206);
assert.equal(reponse.headers.get('content-range'), 'bytes 4-15/16');
assert.equal(await reponse.text(), '');

//10. Le signal d'annulation est transmis, non déclenché à l'ouverture.
assert.ok(appels.length > 0);
assert.ok(appels.every((appel) => appel.aborde === false));

//11. Plage BORNÉE (analyse de signature du lecteur) : quelques octets
// seulement — le correctif des minutes d'« Analyse… » sur les gros
// fichiers, où le fichier entier partait dans le tube.
reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`, {
  headers: { Range: 'bytes=0-3' },
});
assert.equal(reponse.status, 206);
assert.equal(reponse.headers.get('content-range'), 'bytes 0-3/16');
assert.equal(reponse.headers.get('content-length'), '4');
assert.equal(Buffer.from(await reponse.arrayBuffer()).toString(), '0123');

reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`, {
  headers: { Range: 'bytes=4-7' },
});
assert.equal(reponse.status, 206);
assert.equal(reponse.headers.get('content-range'), 'bytes 4-7/16');
assert.equal(Buffer.from(await reponse.arrayBuffer()).toString(), '4567');

// Fin au-delà de la taille : tronquée à la fin réelle.
reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`, {
  headers: { Range: 'bytes=12-99' },
});
assert.equal(reponse.status, 206);
assert.equal(reponse.headers.get('content-range'), 'bytes 12-15/16');
assert.equal(reponse.headers.get('content-length'), '4');
assert.equal(Buffer.from(await reponse.arrayBuffer()).toString(), 'CDEF');

// Début au-delà de la fin :416, jamais un fichier complet.
reponse = await fetch(`${base}/gdrive/compte/fichier?name=film.mp4`, {
  headers: { Range: 'bytes=16-20' },
});
assert.equal(reponse.status, 416);
assert.equal(reponse.headers.get('content-range'), 'bytes */16');

// Corps Node (l'autre sortie du serveur) : même bornage.
reponse = await fetch(`${base}/gdrive/compte/node-stream?name=film.mp4`, {
  headers: { Range: 'bytes=0-3' },
});
assert.equal(reponse.status, 206);
assert.equal(Buffer.from(await reponse.arrayBuffer()).toString(), '0123');

await serveur.close();
console.log(
  '✔ serveur de lecture : plages206, MIME, jeton, CORS, corps web et Node, HEAD',
);
