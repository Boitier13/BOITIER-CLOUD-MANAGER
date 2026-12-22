/**
 * Fiche d'import des comptes (`fiche-comptes*.json`) : lecture, validation
 * et connexion en rafale.
 *
 * La fiche est un **moyen d'entrée, jamais un stockage** : après l'import,
 * les sessions vivent dans les coffres chiffrés (DPAPI) et le fichier peut
 * être supprimé par l'utilisateur. Ce module ne lit ni ne supprime aucun
 * fichier lui-même — c'est le frontière IPC qui choisit le chemin.
 *
 * Une erreur sur un compte n'arrête jamais les autres : chaque ligne porte
 * son propre statut (`ok` / `echec` + raison en français).
 */
import { DeuxEtapesRequises } from './mega/session.ts';

export type FournisseurFiche = 'mega' | 'terabox' | 'shadow' | 'google' | 'telegram';

/** Une ligne du rapport d'import, telle que l'écran l'affiche. */
export interface LigneRapportFiche {
  /** Identifiant stable (fournisseur + rang) : l'écran met à jour par id. */
  id: string;
  fournisseur: FournisseurFiche;
  libelle: string;
  statut: 'attente' | 'encours' | 'ok' | 'echec';
  detail?: string;
}

/** Contenu validé de la fiche. */
export interface EntreesFiche {
  mega: { email: string; motDePasse: string }[];
  terabox: { email: string; motDePasse: string }[];
  shadow: { nom: string; url: string; utilisateur: string; jeton: string }[];
  google: { emails: string[] };
  telegram: {
    apiId?: string;
    apiHash?: string;
    comptes: { telephone: string }[];
  };
}

function entreesVides(): EntreesFiche {
  return { mega: [], terabox: [], shadow: [], google: { emails: [] }, telegram: { comptes: [] } };
}

function chaine(valeur: unknown): string | null {
  return typeof valeur === 'string' && valeur.trim() ? valeur.trim() : null;
}

function estEmail(valeur: string): boolean {
  return valeur.length >= 5 && valeur.length <= 320 && valeur.includes('@');
}

function messageDe(cause: unknown): string {
  const brut = cause instanceof Error ? cause.message : String(cause);
  const propre = brut.replace(/\s+/g, ' ').trim();
  return (propre || 'Erreur inconnue.').slice(0, 300);
}

/**
 * Localise l'erreur JSON : ligne/colonne quand V8 donne la position,
 * sinon un extrait du message — jamais un « invalide » sans explication.
 */
function detailJson(cause: unknown, texte: string): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  const position = /at position (\d+)/.exec(message);
  if (position) {
    const index = Number(position[1]);
    const avant = texte.slice(0, index);
    const ligne = avant.split('\n').length;
    const colonne = index - avant.lastIndexOf('\n');
    return `(erreur à la ligne ${ligne}, colonne ${colonne})`;
  }
  const propre = message.replace(/\s+/g, ' ').trim();
  return `(${propre.slice(0, 160)})`;
}

/**
 * Lit et valide une fiche. Renvoie toutes les erreurs d'un coup (chemins
 * du type `mega[0].email`) : l'utilisateur corrige d'un seul regard, sans
 * import à moitié fait.
 */
export function lireFiche(texte: string): { entrees: EntreesFiche; erreurs: string[] } {
  const erreurs: string[] = [];
  // UTF-8 BOM : accepté (certains éditeurs de Windows en écrivent un).
  // NUL en masse = UTF-16 : illisible tel quel, on le dit explicitement
  // plutôt que de renvoyer un JSON « invalide » incompréhensible.
  if (texte.charCodeAt(0) === 0xfeff) texte = texte.slice(1);
  if (texte.includes(String.fromCharCode(0))) {
    return {
      entrees: entreesVides(),
      erreurs: ['Encodage non pris en charge (UTF-16 ?) : réenregistrez le fichier en UTF-8.'],
    };
  }
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch (cause) {
    return {
      entrees: entreesVides(),
      erreurs: [`Le fichier n’est pas un JSON valide. ${detailJson(cause, texte)}`],
    };
  }
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) {
    return { entrees: entreesVides(), erreurs: ['La fiche doit être un objet JSON.'] };
  }
  const objet = brut as Record<string, unknown>;
  if (objet.version !== 1) {
    erreurs.push('version : la version 1 de la fiche est attendue.');
  }

  const liste = <T>(
    cle: string,
    lireEntree: (item: Record<string, unknown>, chemin: string) => T | null,
  ): T[] => {
    const valeur = objet[cle];
    if (valeur === undefined) return [];
    if (!Array.isArray(valeur)) {
      erreurs.push(`${cle} : une liste est attendue.`);
      return [];
    }
    const sortie: T[] = [];
    valeur.forEach((item, rang) => {
      const chemin = `${cle}[${rang}]`;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        erreurs.push(`${chemin} : un objet est attendu.`);
        return;
      }
      const lu = lireEntree(item as Record<string, unknown>, chemin);
      if (lu !== null) sortie.push(lu);
    });
    return sortie;
  };

  const entrees: EntreesFiche = {
    mega: liste('mega', (item, chemin) => {
      const email = chaine(item.email);
      const motDePasse = chaine(item.motDePasse);
      if (email?.startsWith('REMPLACER') || motDePasse === 'REMPLACER') {
        erreurs.push(`${chemin} : exemple non remplacé dans la fiche.`);
        return null;
      }
      if (!email || !estEmail(email)) {
        erreurs.push(`${chemin}.email : adresse invalide.`);
        return null;
      }
      if (!motDePasse) {
        erreurs.push(`${chemin}.motDePasse : mot de passe manquant.`);
        return null;
      }
      return { email, motDePasse };
    }),
    terabox: liste('terabox', (item, chemin) => {
      const email = chaine(item.email);
      const motDePasse = chaine(item.motDePasse);
      if (email?.startsWith('REMPLACER') || motDePasse === 'REMPLACER') {
        erreurs.push(`${chemin} : exemple non remplacé dans la fiche.`);
        return null;
      }
      if (!email || !estEmail(email)) {
        erreurs.push(`${chemin}.email : adresse invalide.`);
        return null;
      }
      if (!motDePasse) {
        erreurs.push(`${chemin}.motDePasse : mot de passe manquant.`);
        return null;
      }
      return { email, motDePasse };
    }),
    shadow: liste('shadowDrive', (item, chemin) => {
      const nom = chaine(item.nom);
      const url = chaine(item.url);
      const utilisateur = chaine(item.utilisateur);
      const jeton = chaine(item.jeton);
      if (!nom) {
        erreurs.push(`${chemin}.nom : nom manquant.`);
        return null;
      }
      if (!url || !url.startsWith('https://')) {
        erreurs.push(`${chemin}.url : une adresse HTTPS est attendue.`);
        return null;
      }
      if (!utilisateur || utilisateur.startsWith('REMPLACER')) {
        erreurs.push(`${chemin}.utilisateur : identifiant manquant ou exemple non remplacé.`);
        return null;
      }
      if (!jeton || jeton.startsWith('REMPLACER')) {
        erreurs.push(`${chemin}.jeton : jeton WebDAV manquant ou exemple non remplacé.`);
        return null;
      }
      return { nom, url, utilisateur, jeton };
    }),
    google: { emails: [] },
    telegram: { comptes: [] },
  };

  // Google : liste d'adresses (le consentement reste navigateur).
  const google = objet.google;
  if (google !== undefined) {
    if (!google || typeof google !== 'object' || Array.isArray(google)) {
      erreurs.push('google : un objet est attendu.');
    } else {
      const emails = (google as Record<string, unknown>).emails;
      if (emails !== undefined) {
        if (!Array.isArray(emails)) {
          erreurs.push('google.emails : une liste est attendue.');
        } else {
          emails.forEach((adresse, rang) => {
            const texte = chaine(adresse);
            if (!texte || !estEmail(texte)) {
              erreurs.push(`google.emails[${rang}] : adresse invalide.`);
              return;
            }
            entrees.google.emails.push(texte);
          });
        }
      }
    }
  }

  // Telegram : identifiants API (my.telegram.org) + numéros.
  const telegram = objet.telegram;
  if (telegram !== undefined) {
    if (!telegram || typeof telegram !== 'object' || Array.isArray(telegram)) {
      erreurs.push('telegram : un objet est attendu.');
    } else {
      const champ = telegram as Record<string, unknown>;
      if (champ.apiId !== undefined && champ.apiId !== null) {
        const apiId = typeof champ.apiId === 'number' ? String(champ.apiId) : chaine(champ.apiId);
        if (!apiId || !/^\d{1,20}$/.test(apiId) || apiId === '0') {
          erreurs.push('telegram.apiId : identifiant numérique attendu (my.telegram.org).');
        } else {
          entrees.telegram.apiId = apiId;
        }
      }
      if (champ.apiHash !== undefined && champ.apiHash !== null) {
        const apiHash = chaine(champ.apiHash);
        if (!apiHash || apiHash.startsWith('REMPLACER')) {
          erreurs.push('telegram.apiHash : valeur manquante (my.telegram.org).');
        } else {
          entrees.telegram.apiHash = apiHash;
        }
      }
      if (champ.comptes !== undefined) {
        if (!Array.isArray(champ.comptes)) {
          erreurs.push('telegram.comptes : une liste est attendue.');
        } else {
          champ.comptes.forEach((item, rang) => {
            const chemin = `telegram.comptes[${rang}]`;
            if (!item || typeof item !== 'object' || Array.isArray(item)) {
              erreurs.push(`${chemin} : un objet est attendu.`);
              return;
            }
            const telephone = chaine((item as Record<string, unknown>).telephone);
            if (!telephone || telephone.length < 6) {
              erreurs.push(`${chemin}.telephone : numéro manquant.`);
              return;
            }
            entrees.telegram.comptes.push({ telephone });
          });
        }
      }
    }
  }

  const total =
    entrees.mega.length +
    entrees.terabox.length +
    entrees.shadow.length +
    entrees.google.emails.length +
    entrees.telegram.comptes.length;
  if (total === 0 && erreurs.length === 0) {
    erreurs.push('La fiche ne contient aucun compte.');
  }
  return { entrees, erreurs };
}

/** Ordre d'exécution : automatisés d'abord, fenêtres manuelles ensuite. */
export function planifier(entrees: EntreesFiche): LigneRapportFiche[] {
  const lignes: LigneRapportFiche[] = [];
  const pousser = (fournisseur: FournisseurFiche, libelle: string): void => {
    lignes.push({
      id: `${fournisseur}-${lignes.filter((l) => l.fournisseur === fournisseur).length}`,
      fournisseur,
      libelle,
      statut: 'attente',
    });
  };
  entrees.mega.forEach((compte) => pousser('mega', compte.email));
  entrees.shadow.forEach((compte) => pousser('shadow', compte.nom));
  entrees.google.emails.forEach((email) => pousser('google', email));
  entrees.terabox.forEach((compte) => pousser('terabox', compte.email));
  entrees.telegram.comptes.forEach((compte) => pousser('telegram', compte.telephone));
  return lignes;
}

/** Services nécessaires à l'import — injectés (testables sans réseau). */
export interface ContexteImportFiche {
  mega?: { session: { connect(email: string, motDePasse: string): Promise<unknown> } };
  shadow?: { connect(utilisateur: string, jeton: string, url: string): Promise<unknown> };
  google?: { connect(options?: { email?: string }): Promise<{ email: string }> };
  terabox?: { connect(secret: string, nom: string): Promise<unknown> };
  /** Ouvre la fenêtre de connexion TeraBox ; rejette si l'utilisateur ferme. */
  ouvrirTeraBox: () => Promise<string>;
  /** Chaque changement de statut part immédiatement vers l'écran. */
  pousser: (ligne: LigneRapportFiche) => void;
}

/**
 * Connecte les comptes de la fiche, un à un. Telegram reste `attente` :
 * son code exige le dialogue de l'interface (une passe par numéro).
 */
export async function importerLesComptes(
  entrees: EntreesFiche,
  contexte: ContexteImportFiche,
): Promise<LigneRapportFiche[]> {
  const lignes = planifier(entrees);
  const parId = new Map(lignes.map((ligne) => [ligne.id, ligne]));

  const maj = (id: string, statut: LigneRapportFiche['statut'], detail?: string): void => {
    const ligne = parId.get(id);
    if (!ligne) return;
    ligne.statut = statut;
    if (detail !== undefined) ligne.detail = detail;
    contexte.pousser({ ...ligne });
  };

  const tels = new Map<string, { email: string; motDePasse: string }>();
  entrees.mega.forEach((compte, rang) => tels.set(`mega-${rang}`, compte));
  const ombres = new Map<string, (typeof entrees.shadow)[number]>();
  entrees.shadow.forEach((compte, rang) => ombres.set(`shadow-${rang}`, compte));
  const googles = new Map<string, string>();
  entrees.google.emails.forEach((email, rang) => googles.set(`google-${rang}`, email));
  const teras = new Map<string, (typeof entrees.terabox)[number]>();
  entrees.terabox.forEach((compte, rang) => teras.set(`terabox-${rang}`, compte));

  for (const ligne of lignes) {
    if (ligne.fournisseur === 'telegram') continue; // dialogue dédié, côté écran
    maj(ligne.id, 'encours');
    try {
      if (ligne.fournisseur === 'mega') {
        const compte = tels.get(ligne.id);
        if (!contexte.mega || !compte) throw new Error('MEGA indisponible.');
        await contexte.mega.session.connect(compte.email, compte.motDePasse);
        maj(ligne.id, 'ok', 'session enregistrée (chiffrée)');
      } else if (ligne.fournisseur === 'shadow') {
        const compte = ombres.get(ligne.id);
        if (!contexte.shadow || !compte) throw new Error('Shadow Drive indisponible.');
        await contexte.shadow.connect(compte.utilisateur, compte.jeton, compte.url);
        maj(ligne.id, 'ok', 'jeton accepté');
      } else if (ligne.fournisseur === 'google') {
        const email = googles.get(ligne.id);
        if (!contexte.google || !email) throw new Error('Google indisponible.');
        const compte = await contexte.google.connect({ email });
        if (compte.email.toLowerCase() !== email.toLowerCase()) {
          throw new Error(
            `Google a autorisé ${compte.email} au lieu de ${email} — relancez l’import pour ce compte.`,
          );
        }
        maj(ligne.id, 'ok', 'autorisation reçue (valable jusqu’à révocation)');
      } else if (ligne.fournisseur === 'terabox') {
        const compte = teras.get(ligne.id);
        if (!contexte.terabox || !compte) throw new Error('TeraBox indisponible.');
        // La connexion se fait dans la fenêtre TeraBox : le mot de passe de
        // la fiche sert de repère, l'authentification reste dans la fenêtre.
        const secret = await contexte.ouvrirTeraBox();
        await contexte.terabox.connect(secret, compte.email);
        maj(ligne.id, 'ok', 'session enregistrée (chiffrée)');
      }
    } catch (cause) {
      if (cause instanceof DeuxEtapesRequises) {
        maj(
          ligne.id,
          'echec',
          'MEGA demande un code à deux facteurs : connectez ce compte depuis Clouds.',
        );
      } else {
        maj(ligne.id, 'echec', messageDe(cause));
      }
    }
  }
  return lignes;
}
