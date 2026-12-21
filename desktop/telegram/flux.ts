/**
 * Pipeline de téléchargement par morceaux.
 *
 * Au lieu d'attendre chaque réponse Telegram avant d'émettre la suivante
 * (aller-retour payé après chaque morceau), le pipeline tient plusieurs
 * requêtes en vol : le temps de trajet vers le centre de données est
 * amorti sur la fenêtre entière.
 *
 * Règles MTProto (core.telegram.org/api/files) : sans le drapeau
 * `precise`, chaque requête doit tenir dans un bloc d'1 Mo du fichier
 * — les offsets sont donc alignés sur la taille d'un morceau (512 Ko
 * ou 1 Mo, diviseurs de 1 Mo). Une reprise à un octet quelconque est
 * recalée vers le bas ; les octets déjà reçus sont retirés du premier
 * morceau livré.
 */

export interface PipelineMorceauxOptions {
  /**
   * Lit un morceau à l'offset absolu. Un morceau plus court que
   * `morceau` (ou vide) marque la fin du fichier.
   */
  lire: (offset: number) => Promise<Uint8Array>;
  /** Premier octet utile (reprise : les octets avant sont sautés). */
  debut: number;
  /** Taille des morceaux : diviseur de 1 Mo (512 Ko ou 1 Mo). */
  morceau: number;
  /** Requêtes maximum en vol. */
  fenetre: number;
  /** Taille totale du fichier, si connue — évite toute requête au-delà. */
  taille?: number;
  signal: AbortSignal;
}

const ERREUR_ARRET = 'ERR_STREAM_PREMATURE_CLOSE';

/** Attend `promesse`, ou l'abort du signal (rejet immédiat). */
function attendre(signal: AbortSignal, promesse: Promise<Uint8Array>): Promise<Uint8Array> {
  if (signal.aborted) return Promise.reject(new Error(ERREUR_ARRET));
  return new Promise<Uint8Array>((resolve, reject) => {
    const surAbort = (): void => reject(new Error(ERREUR_ARRET));
    signal.addEventListener('abort', surAbort, { once: true });
    promesse.then(
      (valeur) => {
        signal.removeEventListener('abort', surAbort);
        resolve(valeur);
      },
      (cause) => {
        signal.removeEventListener('abort', surAbort);
        reject(cause);
      },
    );
  });
}

/**
 * Construit le flux continu d'un fichier, morceau par morceau, avec
 * `fenetre` requêtes en vol et livraison strictement dans l'ordre.
 */
export function pipelineMorceaux(options: PipelineMorceauxOptions): ReadableStream<Uint8Array> {
  const { lire, debut, morceau, fenetre, signal } = options;
  const depart = Math.max(0, Math.floor(debut / morceau) * morceau);
  const arret = options.taille && options.taille > 0 ? options.taille : Infinity;
  let aRetirer = Math.max(0, debut) - depart;
  let prochainOffset = depart;
  let fini = false;
  const enVol: Promise<Uint8Array>[] = [];

  // Tant qu'il reste des octets à promettre, on remplit la fenêtre.
  const demarrer = (): void => {
    while (!fini && prochainOffset < arret && enVol.length < fenetre) {
      const offset = prochainOffset;
      prochainOffset += morceau;
      const requete = lire(offset);
      // Requête potentiellement jamais consommée (fin de fichier atteinte
      // avant elle) : le rejet ne doit jamais rester sans gestionnaire.
      requete.catch(() => undefined);
      enVol.push(requete);
    }
  };

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      if (signal.aborted) {
        controller.error(new Error(ERREUR_ARRET));
        return;
      }
      try {
        if (!fini) demarrer();
        if (!enVol.length) {
          // Plus rien à demander (taille atteinte) : fin du fichier.
          fini = true;
          controller.close();
          return;
        }
        // Livraison dans l'ordre : on attend toujours la tête de file,
        // même si un morceau suivant est déjà arrivé.
        const buffer = await attendre(signal, enVol[0]);
        enVol.shift();
        if (signal.aborted) {
          controller.error(new Error(ERREUR_ARRET));
          return;
        }
        const court = buffer.length < morceau;
        let utile = buffer;
        if (aRetirer > 0) {
          const saut = Math.min(aRetirer, buffer.length);
          utile = buffer.subarray(saut);
          aRetirer = 0;
        }
        if (utile.length) controller.enqueue(utile);
        if (court) {
          fini = true;
          controller.close();
        }
      } catch (cause) {
        controller.error(cause);
      }
    },
    cancel: () => {
      // Les requêtes en vol restantes ont déjà leur gestionnaire de
      // rejet : rien à libérer, le signal d'abort couvre l'arrêt.
      fini = true;
    },
  });
}
