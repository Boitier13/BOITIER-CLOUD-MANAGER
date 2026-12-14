# Prototype de sauvegarde — uniquement des données fictives

Ce module est une expérience **hors ligne et en mémoire**, sans interface, sans
accès aux fichiers, à Electron ou aux fournisseurs. Il n'est pas relié à BOITIER
et ne lit ni ne modifie aucun coffre. Le schéma est simplifié et n'est pas le
format des vrais comptes. Ne pas l'utiliser pour sauvegarder des données réelles.
Une petite fenêtre autonome expérimentale est préparée dans `windows/` ; elle
n’a aucune fonction de connexion et ne sert qu’à manipuler des données fictives.

La clé générée aléatoirement contient 256 bits ; HKDF-SHA256 et AES-256-GCM
protègent et authentifient le contenu et l'en-tête. Ce n'est pas une solution pour
une phrase choisie manuellement. Le programme ne crée aucun fichier en clair ;
cela ne garantit pas l'absence de traces dans la mémoire, le fichier d'échange ou
les diagnostics du système. Cette expérience n'a pas fait l'objet d'un audit de
sécurité et son format n'est pas une promesse de compatibilité future.

Exécuter `node desktop/test/backup-prototype.mjs` pour tester 27 comptes fictifs,
la mauvaise clé, les altérations, les entrées invalides et l'absence de
restauration implicite. La fonction de lecture retourne une copie en mémoire ;
elle n'écrit dans aucun coffre ni ne vérifie de session chez les fournisseurs.
La sauvegarde réelle, le diagnostic des coffres illisibles, la compatibilité
0.26.0, la restauration transactionnelle, les tests Windows et la distribution
portable restent à concevoir et à tester avant toute utilisation réelle.

## Fenêtre Windows fictive

`npm run backup:test` construit la fenêtre, vérifie la logique, simule l’interface
et contrôle sa configuration Electron. Le profil Chromium est créé dans un
dossier temporaire distinct, et les requêtes réseau sont bloquées. Le test
Electron simulé ne remplace pas un essai réel sur Windows. La fenêtre n'écrit
pas de fichier de sauvegarde : sa clé et son texte d'essai disparaissent à la
fermeture. Aucun coffre réel n'est lu ni modifié.

Pour construire l'exécutable Windows séparé sur un environnement adapté :
`npx electron-builder --projectDir desktop/backup-prototype/windows --win portable --x64 --publish never`
(après `npm run backup:test`). Il ne s'agit pas d'une version portable de BOITIER,
mais d'une démonstration autonome à données fictives. Le workflow dédié inclut
un autocontrôle Electron réel sous Windows avant la conservation de l'artefact.
