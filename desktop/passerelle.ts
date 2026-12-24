/**
 * Passerelle TeraBox → Telegram : lecture d'octets à la volée.
 *
 * Le fichier ne transite jamais par le disque : les octets lus chez TeraBox
 * sont poussés dans l'envoi Telegram morceau par morceau. La source est
 * *séquentielle* — l'envoi GramJS lit les morceaux dans l'ordre — ce qui
 * tient en une seule connexion HTTP, sans plage ni reprise exotique.
 */
import { normalizeDir } from './telegram/paths.ts';

/**
 * Chemin Telegram final d'un fichier : dossier de destination choisi dans
 * l'interface + chemin relatif côté TeraBox (« Applications/Saison1 »).
 *
 * Les deux bouts passent par `normalizeDir` : segments vides, `.` et `..`
 * retirés — une destination ou un nom de dossier ne doit jamais faire
 * remonter l'envoi hors du dossier choisi.
 */
export function composerDir(destination: string, relatif: string): string {
  const base = normalizeDir(destination);
  const suite = normalizeDir(relatif);
  return base && suite ? `${base}/${suite}` : base || suite;
}

/**
 * Découpe une sélection en lots bornés : Telegram refuse plus de 200 fichiers
 * par appel, et un envoi de dossier entier dépasse largement cette limite.
 */
export function decouper<T>(items: T[], taille = 200): T[][] {
  const lot = Math.max(1, Math.floor(taille));
  const lots: T[][] = [];
  for (let index = 0; index < items.length; index += lot) {
    lots.push(items.slice(index, index + lot));
  }
  return lots;
}

/** Flux brut ouvert chez le fournisseur : lecture dans l'ordre uniquement. */
export interface FluxBrut {
  /** Prochain paquet d'octets, ou `null` si le flux est terminé. */
  suivant(): Promise<Uint8Array | null>;
  /** Ferme le flux du côté fournisseur (idempotent). */
  fermer(): void;
}

/** Source d'octets lue par offset absolu : l'entrée de l'envoi Telegram. */
export interface SourceOctets {
  /** Renvoie exactement `longueur` octets à partir de `offset`. */
  lire(offset: number, longueur: number): Promise<Buffer>;
  /** Ferme la source (idempotent). */
  fermer(): void;
}

/**
 * Enchaîne un flux séquentiel en lectures par offset.
 *
 * L'envoi demande les morceaux dans l'ordre : le premier appel ouvre le
 * flux, les suivants consomment la suite. Un offset qui n'est pas la suite
 * exacte est refusé — inventer des octets produirait un fichier corrompu
 * chez Telegram, et sans plage HTTP (206) impossible à rattraper. Une erreur
 * en cours de lecture empoisonne la source : la position du flux n'est plus
 * fiable, seule une relance propre peut reprendre.
 */
export function sourceSequentielle(
  ouvrir: () => Promise<FluxBrut>,
): SourceOctets {
  let flux: FluxBrut | null = null;
  let curseur = 0;
  let tampon = new Uint8Array(0);
  let ferme = false;
  let echec = false;

  const remplir = async (): Promise<boolean> => {
    if (!flux) flux = await ouvrir();
    const paquet = await flux.suivant();
    if (!paquet) return false;
    const joint = new Uint8Array(tampon.length + paquet.length);
    joint.set(tampon, 0);
    joint.set(paquet, tampon.length);
    tampon = joint;
    return true;
  };

  return {
    async lire(offset: number, longueur: number): Promise<Buffer> {
      if (ferme) throw new Error('Source TeraBox fermée.');
      if (echec) {
        throw new Error('Source TeraBox en échec : relancez l’envoi.');
      }
      if (
        !Number.isInteger(offset) ||
        offset < 0 ||
        !Number.isInteger(longueur) ||
        longueur <= 0
      ) {
        throw new Error('Lecture TeraBox invalide.');
      }
      if (offset !== curseur) {
        throw new Error(
          'Lecture TeraBox hors séquence : le flux est continu, aucune reprise par plage.',
        );
      }
      try {
        const morceaux: Buffer[] = [];
        let servis = 0;
        while (servis < longueur) {
          if (!tampon.length && !(await remplir())) {
            throw new Error(
              'Flux TeraBox interrompu avant la fin du fichier : relancez l’envoi.',
            );
          }
          const prise = Math.min(longueur - servis, tampon.length);
          morceaux.push(Buffer.from(tampon.subarray(0, prise)));
          tampon = tampon.subarray(prise);
          servis += prise;
        }
        curseur += servis;
        return Buffer.concat(morceaux);
      } catch (cause) {
        echec = true;
        throw cause;
      }
    },
    fermer() {
      ferme = true;
      flux?.fermer();
      flux = null;
      tampon = new Uint8Array(0);
    },
  };
}
