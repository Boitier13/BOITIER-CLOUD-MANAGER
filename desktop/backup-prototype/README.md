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

## Laboratoire des coffres fictifs (hors interface)

`node desktop/test/backup-vault-lab.mjs` utilise les classes de coffres du dépôt
avec 9 comptes Google, 11 MEGA, 4 Shadow et 3 TeraBox inventés, générés dans un
répertoire temporaire propre au test. Les structures comprennent notamment un
client et des jetons Google fictifs, des sessions MEGA fictives, des jetons
Shadow fictifs et des sessions TeraBox fictives. Les noms de domaine et valeurs
sont de démonstration ; aucun réseau n'est utilisé.

Deux clés locales indépendantes simulent deux machines : elles ne sont **pas**
Windows DPAPI. Le laboratoire construit une archive chiffrée, vérifie son
contenu fictif avant d'écrire dans une cible temporaire vide et compare les
coffres relus, y compris les données d'autorisation fictives. Des scénarios de
clé incorrecte, archive modifiée, coffre incomplet ou illisible et cible occupée
sont rejetés avant écriture de la cible. Les fichiers sources et leurs copies de
secours sont comparés avant et après. Seul le répertoire temporaire créé par le
test est supprimé à la fin.

Ce scénario autonome reste distinct de la fenêtre de démonstration. La fenêtre
réutilise maintenant les mêmes classes pour construire ses propres coffres
inventés temporaires, sans accéder à l'application réelle. Ce laboratoire ne vérifie
ni les sessions chez les fournisseurs, ni toutes les options réelles,
ni une restauration atomique sur les vrais coffres. Il n'accepte aucun chemin
ou contenu utilisateur et ne constitue pas une sauvegarde utilisable en pratique.

## Essai DPAPI Windows réel (CI)

Le point d'entrée `windows/dpapi-test.ts` ne s'exécute que sous Windows lorsque
`safeStorage.isEncryptionAvailable()` est vrai. Il crée un profil Electron de
laboratoire dans le répertoire temporaire et fournit `safeStorage.encryptString`
et `safeStorage.decryptString` au laboratoire pour protéger les quatre coffres
fictifs sources et cibles. Une archive fictive chiffrée séparément est écrite et
relue dans un dossier temporaire ; les erreurs de clé et de modification sont
refusées avant écriture des coffres cibles. Les sources et leurs copies fictives
sont comparées avant/après. Aucun chemin ni aucune donnée réels ne sont acceptés.

Le test utilise un seul utilisateur Windows, deux dossiers fictifs distincts et
un compte CI isolé : ce n'est pas un test de changement de profil Windows, de
réinstallation ni de validité des sessions chez les fournisseurs. `npm run
backup:test` compile cet exécutable de test ; le workflow GitHub Windows l'exécute
avec Electron. Le fichier de test n'est pas inclus dans la démonstration portable
utilisateur. Les tests Node locaux emploient toujours un chiffrement simulé.

## Essai à deux utilisateurs Windows distincts (CI éphémère)

Le test `cross-profile-ci.ps1` ne s'exécute que sur un runner Windows hébergé
par GitHub. Il crée un compte Windows local temporaire non administrateur et un
répertoire de travail fictif à accès restreint. Son mot de passe aléatoire ne
sert qu'à cet essai, ne doit pas être affiché et n'est jamais demandé à
l'utilisateur. L'identité source chiffre quatre coffres fictifs via DPAPI,
crée une archive protégée ; la seconde identité vérifie que les coffres bruts
ne se déchiffrent pas, puis importe l'archive dans une cible vide sous sa propre
protection DPAPI. Les SID sont contrôlés comme distincts et les sources fictives
sont comparées avant/après. Le script supprime le compte et le dossier de test
qu'il vient de créer. Le runner est jetable ; le test ne s'exécute pas sur le PC
réel et ne vérifie pas les sessions auprès des fournisseurs.

## Lecture stricte et préparation isolée (données fictives)

Le laboratoire lit directement les quatre fichiers créés par ses propres
classes BOITIER, en lecture seule. Il refuse les fichiers absents, vides,
non réguliers, trop volumineux, indéchiffrables ou JSON invalide et compare
l'intégralité de leur contenu déchiffré aux données inventées attendues. Aucun
filtrage de comptes, valeur vide par défaut ou repli automatique sur un `.bak`
n'est accepté : un fichier principal illisible bloque même si sa copie existe.
Il n'accepte aucun chemin utilisateur ni contenu réel.

Après vérification de l'archive fictive, les coffres sont créés dans un dossier
intermédiaire temporaire et relus avant publication vers une cible de test
absente. Les essais couvrent les quatre fichiers manquants, données incomplètes,
version incorrecte, doublon, mauvaise clé, archive altérée, cible occupée et
échec pendant l'écriture. Ils vérifient que les sources et la cible préexistante
restent inchangées et qu'aucune cible n'est publiée en cas de refus testé. Le
contrôle est répété sous DPAPI Windows ; la lecture stricte est aussi employée
par le test entre les deux utilisateurs Windows CI.

C'est un test fermé, mono-processus, pas une restauration transactionnelle
réelle : il ne gère pas encore la concurrence, les pannes brutales, la reprise,
les réglages Chromium, les différentes versions et variations légitimes de
coffres, ni les vrais chemins. Il ne prouve pas que tous les comptes réels sont
lisibles ou utilisables, et ne doit pas être utilisé pour migrer des données.

## Interruptions et reprise en laboratoire

`desktop/test/backup-recovery.mjs` utilise les classes des quatre coffres et 27
comptes inventés dans un dossier temporaire créé pour chaque essai. Les données
sources déchiffrées et strictement vérifiées alimentent une archive fictive
chiffrée ; un processus distinct ouvre cette archive et prépare les quatre
coffres de destination. Seules les données inventées exactement attendues
sont acceptées. La protection locale est simulée, pas DPAPI ; les clés de test
sont stockées dans le dossier temporaire uniquement pour permettre les relances.

Le processus de restauration s'arrête brutalement à six points : après contrôle
de l'archive, après le premier coffre, avec un fichier temporaire incomplet,
après les quatre coffres, après vérification, et après publication de la cible.
Un nouveau processus recommence à partir de l'archive, sans réutiliser ni
modifier les dossiers partiels. Si la cible existe déjà, elle est vérifiée et
n'est jamais réécrite. Les essais répètent aussi une interruption et une reprise,
contrôlent la source et les dossiers partiels, et refusent une mauvaise clé,
une archive tronquée ou altérée et une cible occupée ou incomplète.

Ces simulations testent la sortie d'un processus, pas une coupure de courant,
un crash du système ou les garanties de persistance du disque. Le scénario est
mono-processus (pas de compétition simultanée entre restaurations), ne gère pas
le verrouillage de BOITIER, et ne constitue ni une reprise de production ni une
restauration transactionnelle. Les dossiers partiels restent dans le laboratoire
jusqu'à sa suppression de fin de test ; il n'y a ici aucune logique de suppression
des dossiers réels. Les réglages sont fictifs et les sessions ne sont pas testées
auprès des fournisseurs.

## Réglages, favoris et historique fictifs

L'analyse du code actuel montre que `boitier-cloud-manager:v1` contient les
métadonnées des comptes, les favoris, les transferts, les réglages et un état
d'explorateur. Les réglages comprennent notamment le thème, l'agrandissement,
le dossier de téléchargement, le nombre de transferts simultanés et deux
options. Ce stockage ne contient pas à lui seul les autorisations des coffres.
L'indicateur de connexion provisoire utilise séparément `sessionStorage` et
n'est pas sauvegardé par cet essai.

Le laboratoire crée exclusivement un état inventé avec 27 métadonnées de comptes,
quatre favoris, deux entrées de transferts et les réglages. Il les place dans
une archive chiffrée de test puis les relit. Il refuse tout autre contenu, une
clé incorrecte, une archive modifiée et une valeur déjà présente pour la clé
cible. Le chemin de téléchargement fictif de l'ancien ordinateur est remis à
vide à la restauration expérimentale : l'application pourra ainsi utiliser le
répertoire système ; le choix définitif d'un vrai dossier reste à concevoir.

Le test compile aussi en mémoire une copie du chargeur actuel de BOITIER avec
un faux `localStorage` : il vérifie les références aux comptes et observe que
les transferts actifs sont marqués interrompus. Il met en évidence une limite
importante du code actuel : si aucun compte reconnu n'est présent, le chargeur
revient à l'état initial, réglages inclus. Les favoris associés à un compte
absent sont écartés, et le chemin courant de l'explorateur est réinitialisé.
Ce comportement n'est pas modifié par le laboratoire.

Sous Windows CI, un profil Electron temporaire et des partitions Chromium
séparées hébergent un vrai `localStorage`, jamais celui de l'installation. La
source et une cible occupée sont préservées, une cible vierge est restaurée,
puis relue après fermeture et réouverture de sa fenêtre. Les ressources réseau
sont bloquées et le point d'entrée de test n'est pas dans le portable distribué.
Cela ne teste pas le redémarrage complet du système, l'ensemble de BOITIER ni
une restauration réelle ou transactionnelle. Ces données et le format de
l'archive sont réservés à l'expérience ; aucune connexion cloud n'est vérifiée.

## Essai combiné : coffres et réglages inventés

Le laboratoire associe désormais les quatre types de coffres et l'état local
fictif dans **une même archive chiffrée**. Il construit 27 correspondances
entre les identifiants des coffres et ceux de l'interface : ce sont deux types
d'identifiants différents. Chaque lien est vérifié par fournisseur et par
identifiant exact, jamais seulement par adresse e-mail. Quatre favoris fictifs,
un par fournisseur, référencent ces comptes ; les réglages et deux entrées de
transfert sont aussi présents dans cette archive de laboratoire.

Après déchiffrement, les coffres sont recréés dans un dossier temporaire et
relus, et les correspondances sont à nouveau vérifiées. Le chemin de
`téléchargement` inventé de l'ancien poste est remis à vide dans l'état cible.
Un test appelle en mémoire le chargeur de BOITIER actuel et vérifie que les
27 comptes et les quatre favoris fictifs y restent associés. Un lien manquant,
un doublon, un fournisseur incohérent, un favori orphelin, un coffre absent,
une archive modifiée, une mauvaise clé, une cible occupée ou un échec simulé
d'écriture bloquent l'essai sans modifier sa source ni publier sa cible.

Le laboratoire combiné mono-profil ci-dessus simule l'état local en mémoire et
utilise DPAPI réel dans le test Windows. Le parcours CI à deux identités, décrit
ci-dessous, utilise désormais des stockages Chromium fictifs séparés. Ni la
concurrence, ni une transaction atomique entre coffres et Chromium, ni la reprise
après coupure, ni le fonctionnement des vraies sessions auprès des fournisseurs
ne sont démontrés. Ce n'est pas un outil de sauvegarde ou de migration réelle.

## Parcours combiné entre deux profils et deux stockages Chromium fictifs

Sur le runner Windows temporaire, la source inscrit l'état fictif exact dans son
propre `localStorage`, le relit et l'associe aux quatre coffres fictifs dans une
archive chiffrée. La seconde identité utilise un profil Electron entièrement
séparé ; elle refuse les coffres bruts source, ouvre l'archive, recrée les
coffres avec son DPAPI et enregistre les réglages dans son propre `localStorage`.
Le chemin de téléchargement fictif ancien est remplacé par le choix système.
Les comptes et favoris sont reliés aux coffres par leurs identifiants fictifs.

Une partition fictive occupée et une seconde tentative sont refusées sans
remplacement ; les coffres déjà écrits et la valeur occupée sont comparés. Après
fermeture du processus cible, un nouveau processus sous la même seconde identité
relit les quatre coffres et le stockage ; un autre processus sous l'identité
source vérifie que le stockage source est inchangé. Les fichiers de coffre source
sont comparés avant/après. Réseau et accès aux vrais profils sont interdits.

**La restauration n'est pas transactionnelle.** Le laboratoire écrit d'abord
les coffres puis le stockage. Il simule un refus d'écriture des réglages, termine
le processus cible, puis tente une reprise depuis un nouveau processus de la même
identité Windows. Il ne reprend que si les quatre coffres sont complets et
lisibles, que le marqueur fictif correspond à l'archive authentifiée et que les
liens de comptes concordent. Il ne modifie ni ne supprime les coffres existants.
Si le stockage est vide, il y écrit l'état fictif ; s'il contient déjà l'état
attendu, il ne le réécrit pas. Tout autre contenu est conservé et bloque la
reprise. La source et les coffres cibles sont comparés avant/après.

Les tests simulés couvrent aussi un acquittement perdu après écriture, un marqueur
absent ou altéré, des coffres incomplets ou abîmés, une copie altérée, un fichier
temporaire ou inattendu, une archive modifiée, une mauvaise clé, une mauvaise
identité et une cible occupée. Dans ces cas incertains, le laboratoire s'arrête
sans supprimer ni écraser. Un marqueur créé pour cet essai fermé n'est pas une
preuve de propriété ou une garantie de sécurité applicable aux données réelles.

Ce scénario ne couvre pas toutes les interruptions : par exemple un crash avant
la création complète du marqueur ou pendant l'écriture d'un coffre reste bloqué
pour examen, sans réparation automatique. Il ne teste ni l'application BOITIER
complète, ni une panne de courant, ni la concurrence, ni des comptes ou sessions
réels. Les clés de l'essai sont fictives et ne constituent pas une solution de
conservation de clé pour l'utilisateur.

## Coffres incomplets et accès concurrents fictifs

Un scénario supplémentaire de `backup-recovery.mjs` conserve une préparation
incomplète (y compris un `.tmp` fictif), puis recommence depuis l'archive dans
un **nouveau** dossier de préparation. Il vérifie les quatre coffres avant leur
publication et ne modifie pas le dossier partiel. Si une cible inconnue ou
incomplète existe déjà, ou si le stockage de destination est occupé sans cible
correspondante, l'essai s'arrête sans la remplacer. Une cible complète portant
le marqueur exact de l'archive fictive peut être relue sans réécriture.

Deux processus Node distincts sont lancés simultanément : le premier garde un
fichier-verrou créé en mode exclusif pendant que le second tente de démarrer.
Le second est refusé sans modifier la cible ; le premier peut ensuite terminer.
Le test provoque aussi une sortie brutale avec le verrou présent, avant ou après
publication : une nouvelle tentative refuse de continuer et laisse le verrou et
les fichiers en place. **Aucun déverrouillage automatique d'un verrou orphelin
n'est tenté** : son état doit être considéré comme incertain.

Ce laboratoire utilise une protection système simulée et un fichier fictif pour
simuler les réglages, pas `localStorage` Chromium. Sur la CI Windows, les deux
processus tournent sous la même identité sur un système de fichiers réel. Le
fichier-verrou est un protocole entre ces seuls processus coopérants ; il ne
protège pas contre un autre programme qui l'ignore ou le remplace. Les marqueurs,
le contrôle puis la suppression du verrou par son propriétaire, et la publication
du dossier ne sont pas conçus pour des adversaires ou toutes les courses réelles.
Aucun traitement automatique d'un verrou orphelin ni restauration atomique de
production ne sont démontrés. Les seuls dossiers supprimés en fin d'essai sont
les répertoires temporaires fictifs créés pour cet essai.

## Étude d'une application déjà ouverte

Le BOITIER actuel demande `app.requestSingleInstanceLock()` au démarrage. Si
une autre instance détient ce verrou, Electron lui envoie un événement
`second-instance` ; BOITIER tente alors de remettre sa fenêtre au premier plan.
Le journal est ouvert avant cette demande. Les coffres sont placés dans le
répertoire calculé par `resolveDataDir`, tandis que le verrou Electron dépend du
profil et de l'identité d'application : il ne faut pas supposer que toutes les
versions, installations ou autres programmes partagent le même verrou.

L'essai CI `backup-instance-ci.mjs` utilise seulement des exécutables Electron
fictifs et des profils créés dans un répertoire temporaire. Il démarre un
processus fictif qui détient le verrou, demande le même verrou dans un second
processus et vérifie le refus ainsi que la réception du signal. Il teste aussi
qu'un processus de maintenance fictif peut conserver le verrou durant une
opération pendant qu'un autre participant coopérant est refusé. Les processus
de test sont arrêtés par leur propre orchestrateur ; jamais une vraie application.

Le laboratoire teste en outre un profil différent et un programme fictif qui
ignore le protocole : un simple verrou d'instance ne garantit pas que personne
d'autre ne touche aux fichiers. Une vérification ponctuelle « application
fermée » ne garantit pas non plus qu'elle ne sera pas démarrée ensuite. Demander
le véritable verrou Electron peut créer des fichiers de profil et provoquer un
signal à l'instance déjà ouverte ; ce n'est donc **pas** une lecture passive.
Aucun de ces tests n'interroge ou ne lance l'installation réelle de BOITIER.

Ce test ne fournit pas encore de mécanisme de production : il reste à étudier la
coordination des versions existantes, de tous les chemins et des processus qui
ne coopèrent pas, la fermeture normale et l'absence de course entre vérification
et restauration. Ne pas fermer de force BOITIER ; en cas d'incertitude, ne rien
modifier. Le point d'entrée de ce test n'est pas inclus dans le portable fictif.

## Parcours fictif sous verrou d'instance Electron

Le point d'entrée CI `instance-test.ts` relie maintenant le verrou Electron au
parcours combiné fictif. Si une application fictive utilisant le même profil
possède le verrou, l'opération est refusée avant la création de ses fenêtres et
coffres de laboratoire. Le processus déjà ouvert reçoit le signal d'Electron ;
il n'est pas fermé de force. Les fichiers témoins fictifs sont comparés avant et
après ce refus.

Une fois le verrou disponible, l'opération fictive le conserve pendant qu'elle
prépare les quatre coffres via DPAPI et lit les réglages depuis un `localStorage`
Chromium isolé. Au point de contrôle, une autre instance coopérante tente de
démarrer et est refusée. L'opération poursuit : elle chiffre une archive unique,
la relit, recrée les coffres dans un répertoire temporaire séparé et écrit les
réglages dans une autre partition Chromium fictive. Les 27 comptes, quatre
favoris, les correspondances et la source fictive sont vérifiés. La cible est
relue après fermeture et réouverture de sa fenêtre ; le verrou est ensuite rendu.

Les tests Node vérifient aussi qu'un stockage cible occupé, une source non
reconnue ou un changement fictif pendant le point de contrôle est refusé. Ce
scénario ne traite que des processus coopérants partageant le même profil
Electron fictif et s'exécute sous une seule identité Windows ; il ne prouve pas
la sécurité face aux autres profils, programmes ou versions installées. Ce n'est
pas une restauration transactionnelle, un test de réinstallation ni une garantie
sur les sessions réelles. Il n'est pas relié à BOITIER ni inclus dans le
portable fictif ; aucun compte réel ou fichier personnel n'est accepté.

## Maquette séparée du parcours de sauvegarde

`mockup/index.html` présente une interface autonome, distincte de l'application
fictive Electron. Elle permet de choisir des éléments et une destination
**envisagée**, puis de simuler les deux états « ouvert » et « fermé ». Ces
états sont choisis à la main : ils ne détectent pas BOITIER et ne demandent
aucun verrou. Le bouton ne crée aucune archive, ne vérifie aucun compte et ne
contacte aucun service ; il affiche uniquement le résultat de la simulation.
La maquette n'accepte pas de secrets et n'utilise ni stockage navigateur ni
réseau applicatif. Elle ne fait pas partie du portable existant.

Pour la consulter localement, ouvrir `mockup/index.html` dans un navigateur ou
servir exclusivement ce dossier via un serveur statique local. Les contrôles
sont testés par `desktop/test/backup-mockup.mjs` et `npm run backup:test`.

## Interface validée reliée à l'essai Electron

L'application Windows fictive utilise désormais une présentation proche de la
maquette, reliée aux opérations `create`, `verify`, `saveFile` et `readFile`
déjà isolées. L'état ouvert/fermé est toujours **simulé** dans l'interface :
il bloque les boutons localement mais ne détecte ni ne verrouille BOITIER. Le
parcours Electron sous verrou du laboratoire reste un test CI distinct.

Le fichier actuel de cet essai contient les exemples strictement inventés des
quatre coffres, de 27 comptes, des réglages et de quatre favoris. Chaque favori
référence un compte fictif existant et la validation compare le contenu au jeu
exact prévu. Le choix du contenu reste indisponible.
Google Drive est affiché comme indisponible et aucun service cloud n'est
contacté. Une clé fictive aléatoire apparaît à chaque création ; le fichier
chiffré n'est écrit qu'après choix d'un dossier et la clé doit être conservée
séparément pour sa relecture. Chaque création génère une nouvelle clé. Les tests
exercent aussi une nouvelle fenêtre avec la clé du fichier précédent, et une
mauvaise clé. Cet essai ne restaure aucun compte et n'est pas destiné aux données
réelles ; une synchronisation du dossier choisi peut copier le fichier.


## Compatibilité du fichier fictif précédent

L'ancien format simple version 2 inclut quatre favoris fictifs, chacun relié à
l'un des comptes inventés. Le prototype actuel accepte ce format ainsi que
le format version 1 exact,
créé par l'ancien prototype : elle affiche zéro favori et n'ajoute ni ne modifie
rien dans le fichier existant. Les anciennes versions ne savent pas lire le nouvel essai combiné. Créer un nouvel essai produit une nouvelle clé fictive : la clé
de l'ancien fichier doit être conservée séparément si l'on souhaite le relire.
Ces fichiers et la clé sont uniquement des données de test ; ce n'est pas une
restauration ni une compatibilité garantie avec les données réelles de BOITIER.


## Masquage de la clé fictive et relecture en cas d'erreur

La clé fictive est masquée à l'écran par défaut, même après une nouvelle
création ; l'utilisateur peut l'afficher temporairement et la masquer à
nouveau. Aucun bouton ne la copie automatiquement. Le masquage limite seulement
l'exposition visuelle : il ne protège pas la mémoire, le presse-papiers, les
captures d'écran prises lorsqu'elle est affichée ou l'ordinateur lui-même.
Ce prototype ne doit jamais recevoir de clé ou donnée réelle.

Le test de fenêtre essaie une mauvaise clé et une copie de fichier fictif
altérée dans un dossier temporaire, puis vérifie que la copie et l'original du
laboratoire sont inchangés. L'état affiché distingue la création en mémoire de
l'enregistrement effectif et efface l'ancien résultat lorsque celui-ci réussit.
Aucun fichier utilisateur n'est impliqué dans ces essais automatisés.

## Variantes d'identifiants fictifs et chargeur actuel

Le laboratoire combiné utilise désormais plusieurs variantes inventées pour
chaque fournisseur : un identifiant d'interface sans préfixe reconstruit et un
compte sans champ d'identifiant fournisseur distinct, où le repli utilise
l'identifiant de l'interface. Deux comptes de fournisseurs différents reçoivent
intentionnellement la même adresse inventée. Les 27 correspondances sont établies
par fournisseur et identifiant, pas par adresse. Les références et identifiants
sont comparés avant/après ; les doublons et liens inconnus sont refusés. Le test
Windows à deux identités et sa reprise utilisent aussi ce jeu fictif.

Le vrai chargeur actuel est compilé et exécuté en mémoire sur ces seules valeurs
fictives. Des essais distincts injectent un identifiant incohérent : le chargeur
peut le normaliser sans modifier la référence d'un favori, qui est alors écarté.
Un doublon d'identifiant fictif fait aussi disparaître un compte au chargement.
Ce sont des cas provoqués en laboratoire, pas un diagnostic des comptes de
l'utilisateur. Avant une migration réelle, il faudra traiter explicitement ces
cas et bien d'autres, sans modifier ni supprimer de données à l'aveugle. Le
laboratoire reste strictement limité à ses valeurs inventées et ne fournit pas de
lecteur général des comptes réels.

## Contrôle préalable de références uniquement fictives

Le parcours combiné de laboratoire effectue maintenant un contrôle avant de
chiffrer l'archive et avant de créer le dossier de préparation cible. Il refuse
les liens coffre/compte absents ou en double, les identifiants applicatifs en
double, les fournisseurs incohérents et les références fictives orphelines.
Il refuse aussi les deux formes connues d'identifiant Google ou MEGA que le
chargeur actuel réécrirait au chargement. Il ne corrige pas ces valeurs.

Les tests comparent, pour les deux cas d'identifiants réécrits et le doublon, le
comportement du vrai chargeur compilé en mémoire avec le refus du laboratoire.
Ils vérifient indépendamment l'absence de dossier de préparation, l'absence de
publication et l'état inchangé de la source et de la cible fictives. Le même
jeu de scénarios est exécuté avec `safeStorage` sous Windows. Pour ces scénarios
précis, le stockage cible est simulé en mémoire ; ce n'est pas un test d'écriture
Chromium concurrente ou une transaction générale.

Les règles du contrôle reproduisent seulement des comportements actuellement
connus et peuvent devenir obsolètes si le chargeur change. Elles n'acceptent que
les fixtures inventées de ce laboratoire et ne démontrent pas qu'une sauvegarde
réelle serait sûre. Aucun compte ni répertoire utilisateur n'est lu ou modifié.

## Contrôle préalable sous deux identités avec Chromium fictif

Le test CI entre deux identités Windows exécute aussi le précontrôle pour huit
anomalies d'identifiants ou de liens. Pour chaque cas, il déchiffre d'abord
l'archive fictive valide et strictement reconnue, puis introduit l'anomalie
**uniquement dans sa copie en mémoire**. Il attend le refus précis avant la
création des coffres cibles et compte les tentatives d'écriture du stockage
Chromium cible, qui doit rester vide. Les coffres source, l'archive et les
métadonnées fictives sont comparés avant/après ; une autre partition déjà occupée
conserve sa sentinelle fictive. Les processus ultérieurs vérifient la source et
la reprise fictives comme auparavant.

Ces essais ne produisent pas une archive malformée persistante : ils simulent
un état incohérent en mémoire après le déchiffrement. Ils utilisent des comptes
inventés, des profils et deux identités Windows temporaires sur un runner GitHub,
pas une réinstallation Windows réelle ni les données de l'utilisateur. La
validation de ce seul jeu de cas ne garantit ni une restauration générale ni
l'absence de conflit avec une application existante.


## Archive combinée dans la fenêtre fictive

La version 0.1.3 de la fenêtre crée quatre coffres **inventés** dans un nouveau
répertoire temporaire isolé avec `safeStorage` (DPAPI sous Windows), relit ces
coffres, associe les 27 comptes et réglages fictifs, puis construit et vérifie
l'archive combinée chiffrée en mémoire. Le répertoire de travail est normalement
supprimé après l'opération, y compris en cas d'erreur gérée. Une interruption
brutale peut laisser des fichiers temporaires fictifs ; Windows peut conserver
d'autres traces techniques. Aucun chemin ou contenu de compte n'est fourni par
l'utilisateur. Le fichier final `.bcmtest` n'est créé que si l'utilisateur
choisit un dossier, et il ne remplace jamais un fichier existant.

La vérification n'accepte que les trois jeux fictifs exacts : les deux anciens
formats simples ou l'archive combinée de laboratoire. Les anciens fichiers
restent lisibles avec leur clé respective, sans conversion ni modification ;
les versions antérieures de la fenêtre ne lisent pas le nouveau format combiné.
La fenêtre vérifie le contenu et peut reconstituer les coffres fictifs seulement
dans un dossier temporaire séparé ; elle n'installe rien dans BOITIER. Elle ne
lit pas le vrai stockage Chromium, ne teste pas deux identités Windows et son bouton ouvert/fermé
ne vérifie ni ne verrouille BOITIER. Le parcours complet à deux identités reste
un essai CI distinct. Aucun fournisseur n'est contacté et la version n'est pas
une solution de sauvegarde utilisable pour des comptes ou réglages réels.


## Reconstitution fictive déclenchée dans la fenêtre

La version 0.1.4 permet de sélectionner un fichier combiné fictif via un dialogue
natif et de reconstituer ses quatre coffres dans un nouveau répertoire temporaire
isolé. Le fichier et la clé sont vérifiés avant la création de ce répertoire ;
seule la fixture combinée exacte est acceptée. Après relecture stricte des quatre
coffres protégés par `safeStorage` (DPAPI sous Windows), les associations et les
réglages fictifs sont vérifiés **en mémoire**, puis le répertoire temporaire est
normalement supprimé. L'interface ne reçoit que les nombres vérifiés. Aucun état
n'est écrit dans le Chromium de BOITIER, aucun fournisseur n'est contacté et
aucun chemin de cible utilisateur n'est accepté.

Les fichiers fictifs simples antérieurs restent lisibles mais sont refusés pour
cette reconstitution car ils ne contiennent pas les quatre coffres. Les tests
couvrent également mauvaise clé, archive altérée, données étrangères, échec de
chiffrement, refus AppData, suppression normale du répertoire temporaire et
préservation du fichier source ; une interruption brutale peut laisser des
fichiers de test temporaires. Ce parcours ne démontre pas une migration réelle,
une réinstallation Windows ou une restauration transactionnelle.

## Synchronisation au démarrage : limites importantes avant les vraies données

Le vrai `StoreProvider` est monté en test sur un DOM en mémoire avec un pont
Google simulé, sans Electron ni réseau. L'état combiné inventé est chargé puis
sa réécriture différée est observée. Les essais vérifient les identifiants et
références, pas seulement le nombre de comptes. En réponse simulée normale,
vide ou en échec, le jeu fictif conserve les 27 comptes et les favoris.

Deux problèmes distincts sont reproduits avec des comptes Google inventés :

- Avec deux adresses Google identiques et un compte sans champ `googleId`, le
  repli par adresse peut attribuer l'identité du second au premier tout en
  conservant 27 comptes à l'écran. Le précontrôle fictif combiné bloque ce cas
  dans ses scénarios ; il ne diagnostique ni ne modifie l'application installée.
- La fixture combinée historique elle-même contient un compte sans `googleId`
  dont l'adresse dans l'état diffère de celle du coffre fictif. En alimentant
  la synchronisation avec une projection **du coffre fictif** plutôt qu'avec
  les adresses de l'état, le StoreProvider ajoute un doublon : 28 comptes. Un
  contrôle additionnel purement fictif identifie ce cas et celui des adresses
  ambiguës ; la variante alignée en mémoire repasse à 27 comptes distincts.

Le contrôle de la différence d'adresse demeure un **essai séparé**, pas une
protection raccordée au prototype graphique. Les parcours maintiennent leur
fixture historique afin de continuer à accepter les
archives 0.1.3 et 0.1.4 ; une vérification de 27 comptes dans la fenêtre ne
prouve donc pas la conservation des associations au démarrage de BOITIER.
Aucune correction automatique n'est appliquée aux fichiers fictifs existants.

Enfin, lorsque le stockage fictif est corrompu, le vrai StoreProvider revient à
l'état par défaut puis peut réécrire cet état après son délai habituel. Ce test
ne démontre pas que le stockage de l'utilisateur est corrompu. Il souligne
qu'il ne faut pas ouvrir une cible non vérifiée ou compter sur le chargement
pour valider une restauration.

Ces constats restent des **blocages avant une migration réelle** : prévoir une
validation des associations coffre/état et du résultat après synchronisation,
un refus avant toute écriture lorsqu'il y a ambiguïté, et une méthode sûre de
verrouillage et de préservation des sources. Le test n'ouvre pas l'application
Windows complète, ne consulte pas les services, et ne prouve pas la validité
d'une session réelle ni l'absence d'autres incompatibilités.

### Essai de préparation des liens avant synchronisation

Un essai séparé prépare en mémoire une copie du seul jeu inventé : après un
contrôle d'unicité des associations avec les coffres fictifs, il ajoute le champ
`googleId` manquant en utilisant l'identifiant du compte fictif déjà lié. Il ne
modifie ni le fichier, ni l'adresse, ni l'identifiant applicatif, ni les favoris
fictifs d'origine. Les neuf anomalies de référence, y compris l'adresse ambiguë,
sont refusées avant cette préparation ; aucun chemin n'est accepté.

Le vrai StoreProvider monté sur DOM simulé, avec les informations projetées du
coffre fictif, conserve alors 27 comptes et une seule association par identifiant
Google. Les anciennes archives fictives restent inchangées et lisibles. Cet
essai ne modifie pas BOITIER et **n'est pas branché à la fenêtre**. Il ne
prouve pas qu'une telle transformation serait sûre
pour d'autres jeux, ni qu'elle conviendrait aux comptes réels : une validation,
un verrou et une stratégie de reprise restent à concevoir et tester.


### Parcours fictifs à deux profils et sous verrou

La préparation fictive est maintenant aussi exercée dans le laboratoire à
deux identités Windows, y compris la reprise après échec et la relecture dans
un nouveau processus. La source, l'archive et les identifiants applicatifs
fictifs ne changent pas ; le champ manquant est ajouté uniquement à la copie
cible. Les neuf anomalies restent bloquées avant la création de la cible.

Une copie de cet état cible est ensuite chargée dans une **autre partition**
Chromium fictive avec le vrai `StoreProvider`. Les informations Google viennent
de la fixture correspondant au coffre cible strictement vérifié ; le pont est
simulé et le réseau bloqué. Après synchronisation et écriture différée, les 27
identifiants applicatifs, les quatre favoris et les associations Google sont
vérifiés, puis relus après fermeture et réouverture de la copie, ainsi que la
préservation de l'état cible initial. Ce n'est pas le lancement complet de BOITIER ni un test des fournisseurs.

Le laboratoire gardé applique lui aussi la préparation à sa cible inventée.
L'essai Windows à deux identités maintient maintenant aussi le verrou Electron
du **profil source fictif** avant la création de l'archive, puis celui du
**profil cible fictif** pendant la préparation et la reprise. À chacun des trois
points, un autre processus coopérant sous la même identité et le même profil
tente le verrou : il est refusé, sans fermer l'opération. Les empreintes des
coffres fictifs présents restent identiques, ainsi que celles de l'archive et
des métadonnées lorsqu'elles existent ; côté source aucune archive ni cible
ne sont créées avant la continuation. Après chaque opération, une nouvelle
sonde peut prendre le verrou. Le test continue ensuite avec la relecture
Chromium et la synchronisation simulée. Un test local distinct modifie
volontairement un coffre source fictif à ce point d'arrêt : la création de
l'archive est refusée et le fichier modifié n'est pas effacé.
L'échec des réglages est injecté volontairement : ce n'est pas une coupure
brutale de Windows.

Ce verrou concerne uniquement les participants utilisant le même profil et le
même protocole : un profil différent ou un programme qui l'ignore peut accéder
aux données en dehors de cette protection. Le chemin et l'ordre de démarrage du
vrai BOITIER posent encore des questions. Ni ces essais ni le prototype
graphique ne constituent une migration réelle ou une garantie de sessions
valides ; la fenêtre ne détecte ni ne verrouille BOITIER installé.

## Ordre de démarrage BOITIER face au verrou : essai isolé

Un nouveau bundle **réservé à la CI**, exclu du portable, reprend les fichiers
`boot.ts`, `main.ts`, `log.ts` et `paths.ts` actuels. Les services, fenêtres et
accès fournisseurs y sont remplacés par des stubs interdits ; `whenReady` est
neutralisé. Le chemin `appData` est redirigé vers un dossier temporaire fictif,
et les profils Electron sont également inventés. Le vrai programme installé
n'est ni lancé ni sondé.

Sur le runner Windows, un processus fictif conserve le verrou Electron. Une
exécution isolée du code de démarrage, avec le même profil, écrit d'abord dans
son journal fictif, puis voit le verrou refusé et s'arrête après ses tentatives.
Le coffre témoin fictif reste identique. Ce résultat montre que le refus du
verrou **n'empêche pas toute écriture préalable**, même sans ouvrir de fenêtre.

Un second cas donne volontairement au code de démarrage un autre profil
Electron mais le même `appData` fictif. Il obtient son propre verrou et écrit
dans le même journal fictif alors que le premier verrou est détenu. Ce montage
est construit pour l'essai ; il ne prouve pas que le PC utilisateur présente
cette configuration. Le résultat interdit simplement de supposer qu'un verrou
Electron protège par lui-même tous les accès possibles à un même dossier.

Les tests locaux contrôlent aussi les six tentatives et l'ordre des opérations
avec un Electron simulé. Ils vérifient que le bundle CI n'importe aucun module
réseau ou fournisseur et que son point d'entrée est exclu du portable. Ces
constats ne fournissent pas encore de protocole sûr pour une sauvegarde réelle :
il faut traiter le journal écrit avant verrou, les chemins réellement utilisés,
les applications ou versions non coopérantes et les modifications concurrentes,
sans fermer BOITIER de force ni présumer de l'état de ses données.

## Verrou coopératif du dossier : expérience fictive

Le harnais de démarrage CI essaie maintenant de créer un fichier exclusif dans
l'AppData temporaire fictif **avant** d'exécuter `init_boot()` et donc avant son
journal. Il n'accepte que le laboratoire temporaire marqué pour ce test ; ce
code n'est pas intégré à BOITIER ni au portable de démonstration.

Dans l'essai Windows multiprocessus, un participant garde ce fichier. Deux
candidats coopérants, utilisant respectivement le même profil Electron et un
autre profil Electron, sont refusés avant le journal ; le journal, le coffre
témoin et le verrou sont inchangés. Après libération normale, un candidat peut
continuer. Une sortie sans nettoyage laisse un verrou orphelin que le candidat
suivant refuse et conserve. Cette sortie est simulée par `app.exit` sans appeler
la libération : ce n'est pas une coupure électrique ni un arrêt forcé réel.
Les profils de ce scénario sont des profils Electron distincts sous le même
compte Windows, pas deux sessions Windows distinctes.

La limite est également reproduite : un processus fictif avec un autre profil
Electron qui ignore ce protocole démarre et écrit dans le même journal pendant
que le verrou est détenu. Une ancienne version de BOITIER ou tout autre
programme ignorant le protocole pourrait de même le contourner. En outre, la
libération vérifie un jeton avant suppression mais un remplacement concurrent
entre vérification et suppression reste possible. Ce verrou expérimental ne
constitue donc **pas** une protection utilisable pour des données réelles et ne
prouve pas que BOITIER installé est arrêté ou que ses fichiers sont stables.
Résultat CI Windows : [49631453783](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49631453783).

## Vérification de stabilité : limites démontrées

`desktop/test/backup-stability.mjs` crée uniquement un laboratoire temporaire
marqué, deux fichiers inventés et un processus écrivain séparé. Trois passages
comparent l'inventaire et les empreintes du contenu avant la copie en mémoire,
de la copie elle-même et après celle-ci. Aucun fichier d'archive n'est créé et
aucun code de sauvegarde réelle n'est modifié.

Ces contrôles refusent les exemples testés de modification de même taille,
de modification temporaire pendant la copie même si le contenu est rétabli,
d'ajout et de suppression d'un fichier. Ils ne réparent ni ne suppriment les
changements constatés dans le laboratoire pendant les vérifications ; son
répertoire temporaire est nettoyé à la fin du test.

Deux contre-exemples déterministes illustrent les limites, y compris sur
Windows :

- une écriture après la dernière lecture peut rendre la copie déjà ancienne
  au moment où le contrôle l'accepte ;
- un écrivain synchronisé modifie alternativement les deux fichiers entre les
  lectures. Chacun des trois passages observe les mêmes valeurs, mais leur
  combinaison n'a jamais existé simultanément dans la séquence de l'essai.

Ainsi, empreintes et inventaires réduisent certains risques mais ne constituent
pas une photographie atomique, ne prouvent ni la cohérence applicative ni la
fermeture de BOITIER et ne détectent pas tous les écrivains. Les scénarios sont
synthétiques : ils ne prédisent pas la fréquence de ce problème sur le PC de
l'utilisateur. Il faudrait étudier une mise au repos fiable ou une méthode de
capture cohérente adaptée aux différents stockages ; aucun dispositif de ce
laboratoire n'autorise à lui seul l'accès à des données réelles. Tests Windows :
[49636141362](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49636141362).

## Publication coopérative par générations : modèle de laboratoire

`desktop/test/backup-generation.mjs` explore une autre stratégie, en dehors du
portable et de BOITIER : cinq petits fichiers fictifs représentent les quatre
coffres et les réglages (27 identifiants inventés, quatre favoris). Un écrivain
coopérant prépare une nouvelle génération séparée, puis remplace un petit
manifeste qui la désigne. L'ancienne génération reste disponible au lecteur.
Les empreintes du manifeste et les références des favoris sont vérifiées.

Dans les essais multiprocessus locaux et sur le runner Windows :

- un lecteur voit l'ancienne génération pendant les écritures partielles puis
  la nouvelle après publication ; s'il a déjà lu l'ancien manifeste au moment
  de la publication, il peut terminer avec l'ancienne génération conservée ;
- une sortie simulée sans nettoyage à chacune des étapes laisse l'ancienne ou
  la nouvelle génération lisible selon le moment de publication ; le verrou
  orphelin est conservé et refuse un autre écrivain coopérant ;
- un second écrivain coopérant est refusé pendant l'opération ; l'altération
  testée d'un fichier publié est détectée et ce fichier n'est pas réparé.

**Limites importantes :** les fichiers d'entrée sont inventés directement
sous une forme déjà cohérente. Cette expérience ne résout pas leur capture
cohérente depuis les vrais coffres et le stockage Chromium, ni la mise au repos
de BOITIER. Les anciennes versions et autres programmes ne respectent pas
forcément le protocole ou l'immuabilité des générations. Les empreintes non
chiffrées ne sont pas une protection contre un acteur qui modifie aussi le
manifeste. Les sorties sans nettoyage sont des `process.exit`, pas une panne
électrique ; aucune garantie de durabilité, de `fsync`, de comportement sur
réseau ou de remplacement atomique dans tous les environnements n'est établie.
Ce modèle n'est ni un format de sauvegarde réel ni un dispositif de production.
[Résultat CI Windows 49638256995](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49638256995).

## Parcours de fermeture et copie : simulation multiprocessus

`desktop/test/backup-quiescence.mjs` enchaîne un parcours fermé sur des
fichiers et processus inventés uniquement. L'application fictive termine une
écriture de réglages lors de sa fermeture normale ; le test attend sa sortie
avant de copier quatre coffres synthétiques et les réglages dans un dossier
séparé. Il relit les copies, vérifie leur inventaire, les chiffre dans une
archive fictive authentifiée et la relit. Il reconstitue ensuite 27 comptes et
quatre favoris dans une cible neuve avec une autre clé locale simulée, sans
modifier la source.

Le parcours refuse une application fictive encore ouverte, un redémarrage connu
même s'il s'arrête avant le contrôle suivant, une erreur de surveillance simulée
et une modification des fichiers pendant la copie. Aucune archive n'est créée
dans ces scénarios de refus ; les modifications injectées ne sont ni effacées
ni réparées pendant la vérification. Les dossiers temporaires de test créés
par le laboratoire sont nettoyés à la fin.

Cette simulation ne connaît que les processus qu'elle lance elle-même. Elle ne
recherche pas les processus Windows réels et ne peut pas détecter un programme
non suivi ou empêcher un démarrage entre deux contrôles. La copie est une copie
ordinaire, **pas une capture VSS**. Les coffres utilisent une clé AES de test en
mémoire et les réglages sont un fichier JSON de test : ce parcours n'utilise ni
DPAPI ni stockage Chromium, contrairement à d'autres essais séparés décrits
plus haut. Les copies de réglages fictifs sont écrites en clair dans le dossier
temporaire ; aucun choix de stockage temporaire pour les vraies données n'est
ainsi validé. Les interruptions électriques, la confidentialité en mémoire et
les autres sessions Windows ne sont pas couvertes. Ce test ne constitue donc
pas encore le parcours complet utilisable sur l'installation réelle.

Tests locaux et [CI Windows 49652835416](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49652835416)
réussis ; aucun accès à l'installation ou aux comptes de l'utilisateur.

## Après fermeture fictive : copies Chromium et coffres DPAPI réunies

L'essai CI à deux identités Windows comporte désormais un passage supplémentaire
après la création des données source fictives. Le processus Electron source
vide son stockage, ferme ses fenêtres et demande une sortie normale ; la CI
attend sa fin avant de copier son profil Chromium et les quatre coffres protégés
par `safeStorage`/DPAPI vers des dossiers fictifs séparés. Les empreintes des
fichiers source sont contrôlées avant et après copie et lecture de la copie.

Un nouveau processus Electron, sous l'identité Windows source, utilise uniquement
le profil copié et la même page locale fictive, avec réseau bloqué. Il relit le
`localStorage` de cette copie et déchiffre les copies des quatre coffres. Les
fixtures attendues et les liens sont vérifiés, puis une archive combinée est
créée à partir de ces copies. C'est cette archive **créée après fermeture** qui
alimente la suite du scénario à deux identités : mauvais déchiffrement des
coffres bruts sous l'autre identité, préparation de cible, reprise après échec
de réglages injecté, relecture et démarrage du vrai StoreProvider sur une autre
partition fictive. Les 27 identifiants, quatre favoris et réglages sont vérifiés
selon les contrôles de ce scénario.

Les essais locaux refusent aussi une copie dont les réglages ne sont pas la
fixture attendue, une clé système incorrecte et une archive déjà présente.
Le nouveau composant Electron de lecture de copie est réservé à la CI et exclu
du portable. Les données, clés et profils de cet essai sont synthétiques ;
l'archive et sa clé fictive sont stockées dans le répertoire jetable de CI,
ce qui ne constitue pas une politique de stockage pour des secrets réels.

**Portée limitée :** la CI pilote et attend elle-même le processus fictif ;
elle ne recherche pas les instances de BOITIER de l'utilisateur, ne garantit
pas l'absence de redémarrage ou d'autre écrivain, et ne prend pas de capture
VSS. Les contrôles d'empreinte ne garantissent pas une photographie atomique.
Aucun échec forcé de Windows ni coupure électrique n'est testé ici. Les copies
Chromium peuvent être modifiées par Electron et peuvent contenir des données
sensibles sur une installation réelle : leur protection et leur nettoyage après
interruption restent à concevoir et vérifier avant tout essai réel. Ce résultat
ne garantit pas non plus la validité future des sessions auprès des fournisseurs.
[CI Windows 49656657743](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49656657743).

## Observation Windows d'un processus fictif

`desktop/test/backup-process-observation.mjs` effectue une expérience de
classification de processus. Sur le seul runner Windows GitHub hébergé, il
crée un dossier temporaire marqué et une copie de l'exécutable Node portant un
nom de test distinct ; il lance uniquement cette application inventée. Une
requête Windows CIM filtrée sur ce nom fixe compare le chemin du processus à
celui du laboratoire. Aucun résultat brut n'est affiché ni sauvegardé. Le test
ne recherche pas l'installation ni les processus de l'utilisateur.

La CI observe le processus fictif en marche puis ne le trouve plus après sa
fermeture normale. La classification refuse comme incertain un chemin manquant,
un résultat mal formé ou une erreur de requête ; un autre chemin n'est pas
assimilé au processus du laboratoire. Un autre scénario démarre et ferme le même
processus entièrement entre deux observations : les deux instantanés ne montrent
aucune correspondance, bien que le processus ait existé.

Ces résultats ne constituent pas un détecteur général : la requête utilise un
nom unique inventé et ne teste pas les variantes de noms ou chemins d'anciennes
versions, les sessions Windows distinctes, les autorisations limitées dans tous
les contextes ou les processus qui démarrent après la dernière observation.
L'absence de correspondance ne prouve ni que BOITIER est fermé ni qu'aucun
programme n'écrit ses fichiers. Le code de cette expérience est indépendant du
parcours de capture et n'est pas livré dans le portable fictif.
[CI Windows 49658676495](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49658676495).

## Restrictions Windows sur une copie fictive interrompue

La CI Windows crée deux identités locales distinctes et un dossier temporaire
réservé à l'expérience. Avant d'y écrire le fichier de réglages inventé, elle
coupe l'héritage des permissions du sous-dossier et accorde l'accès à l'identité
source, à SYSTEM et aux administrateurs. La seconde identité est vérifiée non
administratrice. Un témoin accessible confirme qu'elle peut bien lire dans la
partie publique du laboratoire ; elle ne peut toutefois pas lister le dossier
privé avant la copie ni lire le fichier inventé après sa création.

Un processus fictif écrit ce fichier et termine avec un code d'erreur sans le
nettoyer. Le test vérifie que la copie reste lisible par l'identité source et
que la seconde identité ne peut toujours ni lister le dossier ni lire le
fichier. Le laboratoire et le compte Windows fictif sont ensuite supprimés par
le nettoyage de CI. La sortie est volontairement simulée : ce n'est ni un
arrêt forcé du système ni une panne électrique.

Cette ACL limite les accès testés, mais **ne chiffre pas** le contenu et ne
protège pas contre l'identité source, SYSTEM, un administrateur ou un programme
qui possède leurs droits. Une copie peut rester sur disque après interruption ;
sa suppression ne prouve pas son effacement physique, notamment sur SSD,
sauvegardes ou supports synchronisés. L'essai est séparé de la copie Chromium et
n'est pas intégré au portable ; il ne valide pas les permissions, héritages ou
comportements de tous les systèmes de fichiers. Il reste à concevoir une
stratégie de données temporaires et de reprise adaptée avant toute utilisation
réelle. [CI Windows 49661661217](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49661661217).

## Copies Chromium fictives dans le dossier restreint

L'essai CI à deux identités place maintenant les copies du profil Chromium et
des quatre coffres fictifs dans un sous-dossier dont l'ACL est configurée avant
la copie, avec héritage coupé. La seconde identité, vérifiée non
administratrice, est refusée lorsqu'elle tente de lister le sous-dossier puis
de lire directement le coffre Google fictif copié et le fichier `CURRENT` du
stockage Chromium copié. Ces deux fichiers précis sont sondés ; ce n'est pas
une vérification exhaustive de chaque fichier et de chaque identité possibles.

Après ouverture du profil copié et lecture des réglages fictifs, le processus
sort volontairement par `app.exit(73)` sans nettoyage, avant création de la
nouvelle archive. Les copies restent en place et les mêmes sondes sous l'autre
identité sont refusées. Un nouveau processus sous l'identité source relit alors
la copie, crée l'archive et la suite du scénario reconstitue les données sous la
seconde identité : 27 comptes et quatre favoris fictifs vérifiés. Les empreintes
des fichiers source restent identiques dans les contrôles effectués.

La restriction ne chiffre pas les copies, n'empêche pas l'accès de la même
identité ou d'un administrateur, et ne garantit pas l'effacement physique. La
sortie simulée n'est ni une coupure de courant ni une panne Windows ; une vraie
interruption pourrait laisser des fichiers temporaires. Le laboratoire pilote
ses propres processus, sans détection générale des applications installées ni
capture VSS. L'archive et la clé fictives restent des fixtures CI, pas un
protocole de stockage des secrets réels. Aucune donnée utilisateur n'est lue.
[CI Windows 49664756944](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49664756944).

## Copie partielle des coffres et nouvelle tentative fictive

Dans le scénario Windows à deux identités, un processus dédié copie maintenant
un seul coffre fictif, puis sort volontairement avec le code 74 avant de copier
les trois autres. La sortie intervient **entre deux fichiers**, pas au milieu
d'une écriture ni lors d'une panne électrique. Le profil Chromium copié et le
coffre partiel se trouvent dans le dossier fictif à ACL restreinte.

Un nouveau processus tente explicitement de produire une archive à partir de
cette copie partielle : la lecture stricte refuse le coffre manquant et aucune
nouvelle archive n'est publiée. Le fichier déjà copié est conservé et son
empreinte est vérifiée ; une sonde sous la seconde identité non administratrice
ne peut pas le lire. Une copie complète séparée est ensuite créée sans remplacer
la copie partielle. Le parcours continue avec l'interruption de lecture simulée,
la reprise, l'archive créée depuis la copie complète et la reconstitution des
27 comptes et quatre favoris fictifs sous l'autre identité. La source et la
copie partielle restent inchangées dans les contrôles effectués ; tout le
laboratoire de CI est supprimé à la fin.

Cet essai n'établit pas la sécurité d'une reprise après coupure de courant,
la détection de tous les processus, ni la possibilité de récupérer des sessions
réelles. Il ne lit aucune installation utilisateur. Les copies du laboratoire
ne sont pas chiffrées par l'ACL et la seconde identité n'est que l'une des
identités testées. [CI Windows 49669206318](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49669206318).

## Coffre fictif tronqué pendant une copie simulée

Le scénario Windows ajoute une autre préparation distincte : trois coffres
fictifs complets et la première moitié du coffre Google fictif protégé par
DPAPI. Cette moitié est écrite volontairement puis le processus sort avec le
code 75 ; c'est une **troncature simulée**, pas une coupure réelle au milieu
d'une écriture. La seconde identité Windows non administratrice ne peut pas
lire le fichier tronqué dans le dossier à ACL restreinte.

La tentative de construire une archive depuis cette préparation est refusée
par le lecteur strict lorsque le coffre tronqué ne peut être déchiffré. Les
empreintes des quatre fichiers tronqués/préservés et celles de la source sont
vérifiées ; aucune archive n'est publiée à cette étape. La préparation partielle
et la préparation tronquée restent en place pendant qu'une troisième copie
complète séparée est utilisée pour la suite. Le scénario vérifie ensuite la
reconstitution des 27 comptes et quatre favoris fictifs sous l'autre identité.
Le laboratoire jetable est nettoyé en fin de CI.

L'expérience couvre cette troncature précise, pas toutes les corruptions ni une
panne système, et ne prouve pas la cohérence ou la protection de données
réelles. La restriction d'accès ne chiffre pas les fichiers. Aucun compte ni
fichier utilisateur n'a été consulté. [CI Windows 49671645877](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49671645877).

## Réglages fictifs illisibles dans une copie Chromium

Sur le runner Windows, le parcours à deux identités fabrique une deuxième copie
isolée du profil Chromium fictif, dans le dossier à accès restreint. Il remplace
volontairement la valeur de ses réglages `localStorage` par une chaîne JSON
invalide, puis ferme normalement ce profil. Deux nouveaux processus Electron
rouvrent successivement cette copie : chacun refuse la valeur inattendue avant
de produire une archive et constate que la valeur illisible n'a pas été
remplacée par des réglages par défaut. Les empreintes de la source fictive sont
inchangées dans les contrôles effectués ; la seconde identité non
administratrice ne peut pas lire le fichier Chromium précis testé.

La suite utilise l'autre copie, non altérée, et vérifie la reconstitution des
27 comptes et quatre favoris fictifs. Des tests locaux refusent également une
valeur absente et un JSON valide mais différent des fixtures exactes. Cette
validation est **volontairement spécifique aux fixtures**, pas un validateur
général des données BOITIER. L'essai altère la valeur stockée, pas les fichiers
internes de la base Chromium ; Chromium peut lui-même modifier les fichiers de
la copie quand il l'ouvre. Le vrai StoreProvider n'est pas lancé sur cette copie
altérée. Le risque déjà observé de réécriture par défaut dans le vrai chargeur
n'est donc pas corrigé par ce test, et aucune intervention sur l'installation
utilisateur n'a eu lieu. [CI Windows 49673857243](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49673857243).

## Vrai StoreProvider et contrôle préalable fictif dans Chromium

Un bundle CI supplémentaire monte le `StoreProvider` actuel dans des partitions
Chromium isolées, sans pont fournisseur et avec le réseau bloqué. Dans une
partition de référence, une valeur `localStorage` fictive contenant un JSON
invalide est fournie au vrai Store : après son montage, le test observe son
remplacement par un état vide. Cela confirme dans Chromium le risque déjà
observé séparément en DOM simulé ; ni l'application installée ni ses données ne
sont utilisées.

Dans trois autres partitions fictives, un contrôle placé **avant le montage**
refuse respectivement le JSON invalide, une valeur absente et un JSON différent
de la fixture attendue. Le Store n'est alors pas monté, la valeur est inchangée
après attente puis relecture après fermeture de la fenêtre. Un contrôle positif
monte le vrai Store sur la fixture exacte et observe 27 comptes et quatre favoris.
Les bundles de ce test sont exclus du portable ; le code du vrai Store n'a pas
été modifié.

Cette garde compare simplement à une fixture inventée : elle ne peut pas être
utilisée sur les réglages réels et refuserait notamment une première installation
sans valeur sauvegardée. Elle ne résout ni les variations légitimes de format,
ni les réparations, ni les modifications concurrentes, ni les erreurs propres
au stockage Chromium. Un dispositif réel exigerait une conception et des tests
spécifiques sans écraser les données en cas d'incertitude. Les premières CI de
ce test échouaient dans la validation du chemin temporaire ; l'utilisation du
même montage que les essais existants a permis la réussite complète.
[CI Windows 49677452632](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49677452632).

## Précontrôle fictif : premier démarrage ou état existant

L'expérience CI comporte maintenant un second précontrôle plus souple que la
comparaison à une chaîne exacte. Ses observations de coffres sont **entièrement
inventées et injectées par le test** : aucun fichier, processus ou compte réel
n'est sondé. Il distingue notamment :

- réglages absents et coffres fictifs déclarés vides : demande de confirmation,
  puis possibilité de premier démarrage seulement si la confirmation est
  simulée ;
- réglages absents alors que des comptes fictifs existent, ou état des coffres
  inconnu : blocage sans montage du vrai Store ;
- état fictif existant : contrôles expérimentaux de forme, d'identifiants et de
  références avant montage ; une variante de nom, thème et taille de texte est
  acceptée, sans exiger que la valeur soit identique à la fixture initiale.

Dans Chromium Windows isolé, le vrai Store est monté sur cette variante et
conserve les 27 comptes et quatre favoris vérifiés. Les cas fictifs refusés
incluent JSON illisible, favori orphelin et identifiant dont le normaliseur
changerait la forme. Leurs valeurs restent inchangées après attente et
réouverture. Les tests locaux couvrent d'autres anomalies, comme des comptes ou
liens dupliqués, des champs incohérents et des identités Google ambiguës.

**Ce n'est pas une validation des données réelles** : le harnais suppose les
observations de coffres et la confirmation, sans démontrer comment les obtenir
sûrement. Les formats historiques légitimes ne sont pas tous connus ; des
situations valables peuvent être bloquées et d'autres anomalies peuvent échapper
à ces règles. Le vrai Store et l'application installée ne sont pas modifiés et
la garde reste exclue du portable. La synchronisation fournisseur réelle, les
écritures concurrentes et l'état des sessions après réinstallation ne sont pas
validés. [CI Windows 49678983870](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49678983870).

## Précontrôle relié aux copies de coffres fictifs

Une expérience supplémentaire remplace, dans ce scénario uniquement, les
identités directement injectées par la lecture des quatre coffres fictifs copiés
et protégés par Windows. Dans la CI Windows, la copie complète est déchiffrée et
fournit les 27 identités inventées au précontrôle. Avec les réglages fictifs
préparés, le vrai Store est monté dans Chromium isolé et conserve les 27
identifiants et quatre favoris testés. La fixture historique incohérente reste
bloquée avant montage.

Deux copies volontairement dégradées sont aussi examinées : l'une ne contient
qu'un coffre, l'autre contient les quatre fichiers mais le coffre Google est
tronqué. Leur état est déclaré **inconnu**, jamais vide, et le précontrôle bloque
le montage. Les valeurs de réglages refusées restent inchangées après fermeture
et réouverture de leur partition fictive. Le stockage fictif copié servant de
source reste inchangé. Les tests locaux couvrent également le refus avec une
identité de déchiffrement fictive incorrecte.

Ce lecteur ne reconnaît que les fixtures et chemins du laboratoire : il ne
constitue pas une détection générale des coffres BOITIER ni une validation des
formats réels. Les copies incomplète et tronquée ont été fabriquées pour le test,
pas produites par une panne ou une coupure électrique. La garde n'est intégrée
ni au portable de démonstration ni à BOITIER installé ; la synchronisation et
la validité des sessions auprès des fournisseurs restent non vérifiées.
[CI Windows 49680774959](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49680774959).

## Cycle de premier démarrage fictif et limite de relancement

Dans une partition Chromium isolée et vide, le test suppose à nouveau des
coffres fictifs vides : cette observation reste **injectée**, et non prouvée par
le lecteur. Avant confirmation fictive, le Store n'est pas monté et aucun
réglage n'est créé, y compris après réouverture. Après confirmation, le vrai
Store est monté et écrit ses réglages initiaux vides. Lors du lancement suivant,
la garde expérimentale refuse cependant ces réglages initiaux, même avec la
confirmation : elle n'accepte pas encore les états existants sans comptes. Le
refus préserve ces réglages après une nouvelle réouverture. C'est une **limite
fonctionnelle constatée**, pas une solution de premier démarrage complète.

Autre scénario Windows : en l'absence des réglages fictifs, la confirmation ne
permet pas de démarrer si la copie fictive contient 27 identités, ou si elle est
partielle ou tronquée et donc d'état inconnu. Le Store n'est pas monté et la
valeur reste absente après réouverture. Les essais locaux couvrent aussi une
identité de déchiffrement incorrecte. Il faudra étudier séparément comment
reconnaître sans risque un état vide existant et comment établir une absence
fiable ; la confirmation seule ne prouve pas l'absence de données.

Ces essais ne détectent ni ne modifient une installation réelle. Aucun
fournisseur n'est contacté et la garde n'est pas intégrée à BOITIER ou au
portable fictif. [CI Windows 49682529862](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49682529862).

## Relancement fictif limité à l'état initial exact

L'expérience précédente a été prolongée : si et seulement si le harnais injecte
l'observation « coffres vides » et si les réglages correspondent **exactement**
à la sérialisation initiale actuellement produite par le Store, la garde fictive
accepte leur relancement sans nouvelle confirmation. Le cycle complet a réussi
avec le vrai Store dans une partition Chromium isolée ; la valeur initiale est
identique après réouverture. Un état de coffres inconnu ou contenant des comptes
reste bloqué, même avec confirmation.

La restriction est volontaire. Un autre essai Chromium confirme que, sans
compte reconnu, le chargeur actuel revient aux réglages par défaut : des réglages
fictifs personnalisés sont donc perdus si le Store est monté sans garde. La garde
refuse cette variante et les cas incohérents testés, en laissant les valeurs
inchangées après réouverture. Les tests locaux refusent aussi des modifications
de format, d'autres réglages et des références orphelines.

Cette solution ne prend pas en charge les réglages personnalisés sans compte ;
elle peut bloquer des états valides, même simplement sérialisés différemment.
L'observation « vide » reste supposée par le test et ne prouve pas l'absence de
vraies données. Une évolution du Store, une écriture concurrente ou une erreur de
stockage exigeraient d'autres contrôles. Ni le Store de production, ni BOITIER
installé, ni le portable ne sont modifiés par cette garde expérimentale.
[CI Windows 49687210978](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49687210978).

## Réglages personnalisés sans compte : essai d'un chargeur modifié

Pour étudier le problème précédent sans changer BOITIER, le build de test crée
en mémoire un bundle du Store dont seule la branche de chargement sans compte
est modifiée pour conserver les réglages enregistrés. Une garde **distincte**
contrôle avant montage une forme v1 très limitée : aucune entrée de compte,
favori ou téléchargement, explorateur vide, réglages valides et sérialisation
attendue. Le harnais injecte l'observation fictive « coffres vides ».

Dans Chromium isolé sous Windows, l'essai conserve des valeurs inventées pour le
thème, l'agrandissement, le dossier, la concurrence et les options de suppression et de rangement,
puis les retrouve après fermeture et nouveau montage. Les scénarios testés avec
coffres inconnus ou contenant des identités, favori orphelin, réglage invalide
ou réglages absents sont refusés avant montage et les valeurs persistent sans
changement. Un test local compare aussi les deux chargeurs sur la fixture de
27 comptes : ils produisent le même état pour cette fixture. Ce n'est pas un
test complet de toutes les synchronisations ou données historiques.

Il s'agit d'une **piste expérimentale**, pas d'une correction livrée : le
fichier `src/store.tsx` n'est pas modifié et le bundle transformé est exclu du
portable. La garde peut refuser des états légitimes, l'absence de coffres n'est
pas réellement établie et rien ne protège contre une modification entre le
contrôle et le chargement. Sans la garde spécifique, la transformation seule ne
constitue pas une protection. Aucun compte réel ni réseau fournisseur n'a été
utilisé. [CI Windows 49689225671](https://github.com/Boitier13/BOITIER-CLOUD-MANAGER/actions/runs/49689225671).
