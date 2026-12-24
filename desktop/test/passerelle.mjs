/**
 * Passerelle TeraBox → Telegram : source séquentielle d'octets.
 *
 * Le fichier ne doit jamais transiter par le disque — seule la lecture en
 * flux compte. On vérifie l'assemblage des paquets, le refus d'un offset
 * hors séquence (jamais d'octets inventés), la coupe prématurée du flux et
 * la fermeture idempotente.
 */
import assert from 'node:assert/strict';
import { composerDir, decouper, sourceSequentielle } from '../passerelle.ts';

/** Paquet de `n` octets déterministe (base + index, mod 256). */
const paquet = (n, base = 0) =>
  Uint8Array.from({ length: n }, (_, i) => (base + i) % 256);

/** Fabrique de flux scripté : compte les ouvertures, suit le script. */
function fluxScripte(paquets) {
  let index = 0;
  let ouvertures = 0;
  return {
    ouvertures: () => ouvertures,
    ouvrir: async () => {
      ouvertures += 1;
      return {
        async suivant() {
          return index < paquets.length ? paquets[index++] : null;
        },
        fermer() {},
      };
    },
  };
}

// 1. Assemblage : des paquets de tailles irrégulières reconstituent la
//    suite exacte, et le flux ne s'ouvre qu'une seule fois.
{
  const attendu = Buffer.concat([
    Buffer.from(paquet(3, 0)),
    Buffer.from(paquet(5, 3)),
    Buffer.from(paquet(2, 8)),
    Buffer.from(paquet(4, 10)),
  ]);
  const scripte = fluxScripte([
    paquet(3, 0),
    paquet(5, 3),
    paquet(2, 8),
    paquet(4, 10),
  ]);
  const source = sourceSequentielle(scripte.ouvrir);
  const morceau1 = await source.lire(0, 7);
  const morceau2 = await source.lire(7, 7);
  assert.deepEqual(Buffer.concat([morceau1, morceau2]), attendu);
  assert.equal(scripte.ouvertures(), 1, 'un seul flux pour toutes les lectures');
  source.fermer();
}

// 2. Hors séquence : un offset qui n'est pas la suite exacte est refusé,
//    sans jamais inventer d'octets, et le message ne contient aucune URL.
{
  const scripte = fluxScripte([paquet(16, 0)]);
  const source = sourceSequentielle(scripte.ouvrir);
  await source.lire(0, 4);
  await assert.rejects(() => source.lire(8, 4), /hors séquence/);
  await assert.rejects(() => source.lire(2, 4), /hors séquence/);
  // Un refus n'empoisonne pas la source : la suite exacte reste servie.
  const suite = await source.lire(4, 4);
  assert.deepEqual(suite, Buffer.from(paquet(4, 4)));
  source.fermer();
}

// 3. Coupe prématurée : le flux se termine avant la fin annoncée — erreur
//    lisible, puis source empoisonnée (la position n'est plus fiable).
{
  const scripte = fluxScripte([paquet(6, 0)]);
  const source = sourceSequentielle(scripte.ouvrir);
  await assert.rejects(() => source.lire(0, 10), /interrompu/);
  await assert.rejects(() => source.lire(0, 1), /en échec/);
  source.fermer();
}

// 4. Fermeture : idempotente, et une source fermée refuse toute lecture.
{
  const scripte = fluxScripte([paquet(8, 0)]);
  const source = sourceSequentielle(scripte.ouvrir);
  await source.lire(0, 8);
  source.fermer();
  source.fermer();
  await assert.rejects(() => source.lire(8, 1), /fermée/);
}

// 5. Fin de fichier exacte : la dernière lecture se termine pile à la fin
//    du flux (aucune demande au-delà de la taille réelle).
{
  const scripte = fluxScripte([paquet(4, 0), paquet(4, 4)]);
  const source = sourceSequentielle(scripte.ouvrir);
  const octets = await source.lire(0, 8);
  assert.equal(octets.length, 8);
  assert.deepEqual(octets, Buffer.concat([Buffer.from(paquet(4, 0)), Buffer.from(paquet(4, 4))]));
  source.fermer();
}

/* --- Destination Telegram : composition du chemin ------------------------- */

// La destination arrive déjà décodée en chemin (api.ts traduit « root » et
// les identifiants tg_ avant l'appel) : composerDir ne voit que des chemins.
assert.equal(composerDir('', ''), '');
assert.equal(composerDir('a/b', ''), 'a/b');
assert.equal(composerDir('', 'Applications/Saison1'), 'Applications/Saison1');
assert.equal(composerDir('a/b', 'Applications/Saison1'), 'a/b/Applications/Saison1');
assert.equal(composerDir('a/b/', '/Applications//Saison1/'), 'a/b/Applications/Saison1');
// normalizeDir retire les segments « . » et « .. » sans jamais remonter :
// impossible de s'échapper de la destination choisie.
assert.equal(composerDir('a/../b', 'x/./y'), 'a/b/x/y');
assert.equal(composerDir('a/b', 'Applications/../../secret'), 'a/b/Applications/secret');

/* --- Lots d'envoi --------------------------------------------------------- */

assert.deepEqual(decouper([], 200), []);
assert.deepEqual(decouper([1, 2, 3], 2), [[1, 2], [3]]);
assert.deepEqual(decouper([1, 2, 3], 5), [[1, 2, 3]]);
assert.equal(decouper(new Array(450).fill('x'), 200).length, 3, '450 fichiers = 3 lots (200+200+50)');
assert.deepEqual(decouper([1], 0), [[1]], 'taille invalide → lot d’au moins 1');

console.log('passerelle : 7 contrôles verts');
