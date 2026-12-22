/**
 * Fiche d'import des comptes : validation du fichier, plan de connexion,
 * et import en rafale (un échec n'arrête jamais les autres).
 */
import assert from 'node:assert/strict';
import { DeuxEtapesRequises } from '../mega/session.ts';
import { importerLesComptes, lireFiche, planifier } from '../fiche.ts';

const FICHE_VALIDE = {
  version: 1,
  mega: [
    { email: 'ok@exemple.com', motDePasse: 'secret1' },
    { email: '2fa@exemple.com', motDePasse: 'secret2' },
    { email: 'faux@exemple.com', motDePasse: 'secret3' },
  ],
  terabox: [{ email: 'tera@exemple.com', motDePasse: 'secret4' }],
  shadowDrive: [
    {
      nom: 'Shadow principal',
      url: 'https://drive.shadow.tech/remote.php/dav/files/moi/',
      utilisateur: 'moi@ombre.fr',
      jeton: 'jeton-1',
    },
  ],
  google: { emails: ['bon@gmail.com', 'mauvais@gmail.com'] },
  telegram: {
    apiId: 123456,
    apiHash: '0123456789abcdef',
    comptes: [{ telephone: '+2250700000001' }],
  },
};

/* --- Lecture et validation ------------------------------------------------ */

{
  const { entrees, erreurs } = lireFiche(JSON.stringify(FICHE_VALIDE));
  assert.deepEqual(erreurs, [], 'fiche valide sans erreur');
  assert.equal(entrees.mega.length, 3);
  assert.equal(entrees.terabox.length, 1);
  assert.equal(entrees.shadow[0].nom, 'Shadow principal');
  assert.deepEqual(entrees.google.emails, ['bon@gmail.com', 'mauvais@gmail.com']);
  assert.equal(entrees.telegram.apiId, '123456');
  assert.equal(entrees.telegram.comptes[0].telephone, '+2250700000001');
}

{
  // Toutes les erreurs d'un coup, avec leur chemin : correction en un regard.
  const { erreurs } = lireFiche(
    JSON.stringify({
      version: 2,
      mega: [
        { email: 'pas-un-email', motDePasse: 'x' },
        { email: 'ok@x.cd', motDePasse: '' },
      ],
      google: { emails: ['invalide'] },
    }),
  );
  assert.ok(erreurs.some((e) => e.includes('version')), 'version signalée');
  assert.ok(erreurs.some((e) => e.includes('mega[0].email')), 'chemin mega[0].email');
  assert.ok(erreurs.some((e) => e.includes('mega[1].motDePasse')), 'mot de passe manquant');
  assert.ok(erreurs.some((e) => e.includes('google.emails[0]')), 'adresse Google invalide');
}

{
  // Les valeurs d'exemple du modèle (REMPLACER…) bloquent la lecture :
  // mieux vaut une erreur claire qu'une tentative de connexion ratée.
  const { erreurs } = lireFiche(
    JSON.stringify({
      version: 1,
      mega: [{ email: 'REMPLACER@exemple.com', motDePasse: 'REMPLACER' }],
      shadowDrive: [
        {
          nom: 'S',
          url: 'https://drive.shadow.tech/remote.php/dav/files/x/',
          utilisateur: 'REMPLACER@x.fr',
          jeton: 'REMPLACER',
        },
      ],
    }),
  );
  assert.ok(
    erreurs.some((e) => e.includes('mega[0]') && e.includes('exemple non remplacé')),
    'placeholder MEGA repéré',
  );
  assert.ok(
    erreurs.some((e) => e.includes('shadowDrive[0].utilisateur')),
    'placeholder Shadow repéré',
  );
}

assert.ok(
  lireFiche('{ pas du json').erreurs[0].includes('JSON'),
  'JSON cassé signalé en français',
);

{
  // UTF-8 BOM : accepté (Notepad++/VS Code peuvent en écrire un).
  const { erreurs } = lireFiche('\uFEFF' + JSON.stringify(FICHE_VALIDE));
  assert.deepEqual(erreurs, [], 'BOM toléré');
}

{
  // UTF-16 lu en utf8 : pleins de NUL — message explicite, pas un JSON
  // « invalide » sans explication.
  const utf16 = Buffer.from('{"version":1}', 'utf16le').toString('utf8');
  const { erreurs } = lireFiche(utf16);
  assert.ok(erreurs[0].includes('UTF-8'), 'UTF-16 signalé clairement');
}

{
  // L'erreur JSON indique la ligne : correction sans devinette.
  const { erreurs } = lireFiche('{bad}');
  assert.ok(/ligne \d+/.test(erreurs[0]), `ligne affichée : ${erreurs[0]}`);
}
assert.ok(
  lireFiche('{"version":1}').erreurs.some((e) => e.includes('aucun compte')),
  'fiche vide signalée',
);
assert.ok(
  lireFiche('[]').erreurs[0].includes('objet JSON'),
  'tableau refusé (objet attendu)',
);

/* --- Plan ----------------------------------------------------------------- */

{
  const { entrees, erreurs } = lireFiche(JSON.stringify(FICHE_VALIDE));
  assert.equal(erreurs.length, 0);
  const plan = planifier(entrees);
  // Automatisés d'abord (MEGA, Shadow, Google), fenêtres ensuite (TeraBox),
  // dialogue humain en dernier (Telegram).
  assert.deepEqual(
    plan.map((ligne) => ligne.fournisseur),
    ['mega', 'mega', 'mega', 'shadow', 'google', 'google', 'terabox', 'telegram'],
  );
  assert.ok(plan.every((ligne) => ligne.statut === 'attente'));
  assert.equal(new Set(plan.map((ligne) => ligne.id)).size, plan.length, 'ids uniques');
}

/* --- Import en rafale ------------------------------------------------------ */

{
  const { entrees } = lireFiche(JSON.stringify(FICHE_VALIDE));
  const pousses = [];
  const appels = { mega: [], google: [], terabox: 0 };
  const lignes = await importerLesComptes(entrees, {
    mega: {
      session: {
        connect: async (email) => {
          appels.mega.push(email);
          if (email === '2fa@exemple.com') throw new DeuxEtapesRequises();
          if (email === 'faux@exemple.com') {
            throw new Error('adresse ou mot de passe MEGA incorrect');
          }
          return { accountId: 'mega-1' };
        },
      },
    },
    shadow: {
      connect: async (utilisateur, jeton, url) => {
        assert.equal(utilisateur, 'moi@ombre.fr');
        assert.equal(jeton, 'jeton-1');
        assert.ok(url.startsWith('https://drive.shadow.tech/'));
        return {};
      },
    },
    google: {
      connect: async (options) => ({
        email: options.email === 'mauvais@gmail.com' ? 'autre@gmail.com' : options.email,
      }),
    },
    terabox: {
      connect: async (secret, nom) => {
        assert.equal(secret, 'secret-fenetre');
        assert.equal(nom, 'tera@exemple.com');
        appels.terabox += 1;
        return {};
      },
    },
    ouvrirTeraBox: async () => 'secret-fenetre',
    pousser: (ligne) => pousses.push({ ...ligne }),
  });

  const parId = new Map(lignes.map((ligne) => [ligne.id, ligne]));
  const parLibelle = (libelle) =>
    lignes.find((ligne) => ligne.libelle === libelle);

  // Succès de base, détail en français.
  assert.equal(parLibelle('ok@exemple.com').statut, 'ok');
  assert.match(parLibelle('ok@exemple.com').detail, /session enregistrée/);
  assert.equal(parLibelle('Shadow principal').statut, 'ok');
  assert.match(parLibelle('Shadow principal').detail, /jeton accepté/);
  assert.equal(parLibelle('bon@gmail.com').statut, 'ok');
  assert.equal(parLibelle('tera@exemple.com').statut, 'ok');
  assert.equal(appels.terabox, 1, 'une fenêtre TeraBox par compte');

  // Échec MEGA isolé : le message arrive, les autres continuent.
  assert.equal(parLibelle('faux@exemple.com').statut, 'echec');
  assert.match(parLibelle('faux@exemple.com').detail, /mot de passe/i);

  // Deux étapes MEGA : conseil explicite plutôt que brut.
  assert.equal(parLibelle('2fa@exemple.com').statut, 'echec');
  assert.match(parLibelle('2fa@exemple.com').detail, /deux facteurs/);

  // Google : le compte autorisé doit être celui de la fiche.
  assert.equal(parLibelle('mauvais@gmail.com').statut, 'echec');
  assert.match(parLibelle('mauvais@gmail.com').detail, /autre@gmail\.com au lieu de/);

  // Telegram n'est jamais touché ici : son code passe par le dialogue.
  assert.equal(parLibelle('+2250700000001').statut, 'attente');

  // L'écran a été prévenu à chaque étape (encours puis résultat).
  assert.ok(pousses.some((ligne) => ligne.statut === 'encours'));
  assert.equal(
    pousses.filter((ligne) => ligne.statut === 'encours').length,
    7,
    '7 tentatives (tout sauf Telegram)',
  );
  assert.equal(parId.size, 8, '8 lignes au total');
}

/* --- Services indisponibles ---------------------------------------------- */

{
  const { entrees } = lireFiche(
    JSON.stringify({ version: 1, mega: [{ email: 'a@b.cd', motDePasse: 'x' }] }),
  );
  const lignes = await importerLesComptes(entrees, {
    ouvrirTeraBox: async () => '',
    pousser: () => undefined,
  });
  assert.equal(lignes[0].statut, 'echec');
  assert.match(lignes[0].detail, /MEGA indisponible/);
}

console.log('✔ Fiche de comptes : validation, plan, import en rafale, pannes isolées');
