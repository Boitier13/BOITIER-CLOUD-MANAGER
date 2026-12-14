# Prototype de sauvegarde — uniquement des données fictives

Ce prototype autonome est hors ligne et n'est pas relié à BOITIER. Il ne lit ni
ne modifie les vrais coffres, ne se connecte à aucun fournisseur et ne restaure
aucun compte réel. Le schéma simplifié n'est pas le format des vrais comptes.
Ne pas l'utiliser pour sauvegarder des données réelles.

La clé générée aléatoirement contient 256 bits ; HKDF-SHA256 et AES-256-GCM
protègent et authentifient le contenu et l'en-tête. Ce n'est pas une solution pour
une phrase choisie manuellement. Le programme ne crée aucun fichier en clair ;
cela ne garantit pas l'absence de traces dans la mémoire, le fichier d'échange ou
les diagnostics du système. Cette expérience n'a pas fait l'objet d'un audit de
sécurité et son format n'est pas une promesse de compatibilité future.

## Fenêtre Windows et fichier de test

L'utilisateur peut choisir un dossier via la boîte de dialogue native. Le
prototype vérifie d'abord que le contenu est exactement celui de l'essai, puis
crée un fichier chiffré au nom aléatoire `BOITIER-ESSAI-FICTIF-*.bcmtest` en
mode exclusif : aucun fichier existant ne peut être remplacé. Il relit et vérifie
ce fichier avant d'annoncer le succès. La lecture ultérieure passe par une boîte
de dialogue et accepte uniquement les noms et contenus précis du prototype.
Les dossiers situés dans AppData ou dans le profil du prototype sont refusés,
y compris après résolution des liens. En cas d'échec d'écriture, un fichier
partiel fictif peut subsister ; il n'est pas supprimé automatiquement.

La clé fictive reste uniquement dans la fenêtre ; elle n'est pas enregistrée dans
le fichier. L'utilisateur doit la conserver lui-même s'il veut tester une
relecture après fermeture. Une éventuelle synchronisation du dossier choisi est
indépendante de l'application. Aucun serveur n'est contacté par le prototype.

`npm run backup:test` vérifie 27 comptes fictifs, les erreurs de clé et les
altérations, l'écriture exclusive, les répertoires interdits, l'interface simulée
et sa configuration Electron. Le profil Chromium est créé dans un dossier
temporaire distinct. Le workflow dédié teste aussi la création et la relecture
sur Windows, depuis l'exécutable décompressé puis depuis le fichier portable.

Pour construire l'exécutable Windows séparé sur un environnement adapté :
`npx electron-builder --projectDir desktop/backup-prototype/windows --win portable --x64 --publish never`
(après `npm run backup:test`). Ce n'est pas une version portable complète de
BOITIER, mais une démonstration à données fictives. La sauvegarde réelle, la
compatibilité 0.26.0, la restauration transactionnelle et l'audit restent à
concevoir et à tester avant toute utilisation réelle.
