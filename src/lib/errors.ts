/**
 * Messages d'erreur destinés à l'écran.
 *
 * Une erreur remontée par le processus principal arrive encapsulée par
 * Electron : `Error invoking remote method 'mega:list': Error: EBLOCKED (-16):
 * User blocked`. Affiché tel quel sous le titre « Google Drive est
 * injoignable », cela ne dit rien à personne et se trompe même de
 * fournisseur. Ce module traduit, une fois pour toutes.
 */

/** Préfixe ajouté par Electron autour de toute erreur IPC. */
const PREFIXE_IPC = /^Error invoking remote method '[^']*':\s*/;
/** Préfixe `Error: ` éventuellement empilé plusieurs fois. */
const PREFIXE_ERREUR = /^Error:\s*/;

/** Codes MEGA écrits en clair dans le texte, quand `code` manque. */
const CODES_MEGA: { motif: RegExp; message: string }[] = [
  {
    motif: /EBLOCKED|\(-16\)/,
    message:
      'MEGA indique que ce compte est bloqué : patientez avant de réessayer. Si le blocage persiste, contactez l’assistance MEGA.',
  },
  { motif: /ESID|\(-15\)/, message: 'Session MEGA expirée : reconnectez ce compte.' },
  { motif: /EOVERQUOTA|\(-17\)/, message: 'Quota de transfert MEGA épuisé pour aujourd’hui.' },
  { motif: /ETOOMANY|\(-6\)|\(-19\)/, message: 'Trop de connexions simultanées vers MEGA : réessayez dans un instant.' },
  { motif: /EMFAREQUIRED|\(-26\)/, message: 'MEGA demande un code de vérification en deux étapes.' },
  { motif: /EAGAIN|ERATELIMIT|ETEMPUNAVAIL|\(-3\)|\(-4\)|\(-18\)/, message: 'MEGA est momentanément indisponible : réessayez dans un instant.' },
  { motif: /ENOENT|\(-9\)/, message: 'Élément introuvable dans ce compte : il a peut-être été déplacé ou supprimé.' },
];

/** Erreurs Telegram (MTProto / GramJS), écrites en clair par la couche RPC. */
const CODES_TELEGRAM: { motif: RegExp; message: string }[] = [
  {
    motif: /PHONE_CODE_INVALID|PHONE_CODE_EMPTY/,
    message: 'Code de connexion incorrect : vérifiez les chiffres reçus sur Telegram.',
  },
  {
    motif: /PHONE_CODE_EXPIRED/,
    message: 'Code expiré : demandez-en un nouveau depuis la fenêtre de connexion.',
  },
  {
    motif: /PHONE_CODE_HASH_INVALID|PHONE_CODE_HASH_EMPTY/,
    message: 'Code obsolète : la demande n’est plus valide, recommencez la connexion.',
  },
  {
    motif: /SESSION_PASSWORD_NEEDED/,
    message: 'Ce compte exige un mot de passe à deux facteurs.',
  },
  {
    motif: /PASSWORD_HASH_INVALID/,
    message: 'Mot de passe à deux facteurs incorrect.',
  },
  {
    motif: /PHONE_NUMBER_INVALID|PHONE_NUMBER_BANNED/,
    message: 'Numéro de téléphone invalide pour Telegram.',
  },
  {
    motif: /CDN Not supported|son CDN/,
    message: 'Telegram sert ce fichier par son CDN : transfert non pris en charge pour l’instant.',
  },
  {
    motif: /API_ID_INVALID|API_HASH_INVALID/,
    message: 'API ID ou API Hash refusés : vérifiez les valeurs de my.telegram.org.',
  },
  {
    motif: /AUTH_KEY_UNREGISTERED|SESSION_REVOKED|SESSION_EXPIRED/,
    message: 'Session Telegram expirée : reconnectez ce compte.',
  },
  {
    motif: /USER_DEACTIVATED|USER_DEACTIVATED_BAN/,
    message: 'Compte Telegram désactivé ou banni : impossible de le lire.',
  },
  {
    motif: /CHANNEL_PRIVATE|CHAT_ID_INVALID|CHAT_NOT_FOUND/,
    message: 'Canal de stockage introuvable : reconnectez ce compte Telegram.',
  },
  {
    motif: /FILE_REFERENCE_EXPIRED|FILEREF_UPGRADE_NEEDED/,
    message: 'Référence de fichier expirée côté Telegram : réessayez, la lecture se resynchronise.',
  },
];

/** Erreurs réseau, reconnaissables à leur formulation. */
const RESEAU =
  /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED|network|offline|internet|timeout|timed out|socket|not connected|connection closed/i;

/**
 * Nettoie et traduit une erreur avant affichage.
 *
 * Le texte d'origine est conservé quand il est déjà en français et lisible ;
 * sinon une phrase courte est renvoyée. Jamais de `EBLOCKED (-16)` à l'écran.
 */
export function messageLisible(cause: unknown): string {
  const brut =
    typeof cause === 'string' ? cause : ((cause as Error | null)?.message ?? '').toString();
  let texte = brut.trim();
  // Electron empile les préfixes ; deux passes suffisent, on en fait trois.
  for (let passe = 0; passe < 3; passe += 1) {
    texte = texte.replace(PREFIXE_IPC, '').replace(PREFIXE_ERREUR, '');
  }

  // Le délai de Telegram est porté par le code lui-même : on le restitue.
  const flood = /FLOOD_WAIT_(\d+)/.exec(texte);
  if (flood) {
    return `Telegram impose d’attendre ${flood[1]} s avant de réessayer.`;
  }
  for (const { motif, message } of CODES_MEGA) {
    if (motif.test(texte)) return message;
  }
  for (const { motif, message } of CODES_TELEGRAM) {
    if (motif.test(texte)) return message;
  }
  if (RESEAU.test(texte)) {
    return 'Le réseau ne répond pas : vérifiez la connexion, puis réessayez.';
  }
  // Message déjà rédigé par l'application (français, ponctué).
  if (/[àâçéèêëîïôûùüÿœ]/i.test(texte) || /^(le|la|les|un|une|ce|cette|trop|session|quota|adresse|accès|compte|dossier|élément)\b/i.test(texte)) {
    return texte;
  }
  // Dernier recours : une erreur technique n'a pas sa place telle quelle.
  return 'Le fournisseur n’a pas répondu : réessayez dans un instant.';
}
