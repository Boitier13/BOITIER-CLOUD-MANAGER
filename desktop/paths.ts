/**
 * Emplacements de l'application à l'exécution.
 *
 * Module volontairement pur : il ne dépend pas d'Electron et peut donc être
 * vérifié automatiquement, y compris dans le bundle empaqueté.
 *
 * Les deux dispositions coïncident volontairement : l'installeur conserve
 * l'arborescence du dépôt dans `app.asar`.
 *
 *   développement  : <repo>/desktop/dist/main.cjs            → <repo>/dist/
 *   application    : app.asar/desktop/dist/main.cjs          → app.asar/dist/
 *
 * `BOITIER_RENDERER_DIR` force le dossier de l'interface (tests, dépannage).
 */

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function resolveRendererDir(baseDir: string): string {
  const forced = process.env.BOITIER_RENDERER_DIR;
  if (forced) return resolve(forced);
  return resolve(baseDir, '..', '..', 'dist');
}

export function resolvePreload(baseDir: string): string {
  return join(baseDir, 'preload.cjs');
}

/** Activé uniquement à la compilation de l'installeur expérimental. */
export function isTeraBoxTestBuild(): boolean {
  return process.env.BOITIER_TERABOX_TEST_BUILD === '1';
}

/** Dossier de travail des données (coffre chiffré, caches). */
export function resolveDataDir(appData: string): string {
  return join(appData, isTeraBoxTestBuild() ? 'BOITIER CLOUD MANAGER - TEST TERABOX' : 'BOITIER CLOUD MANAGER');
}

/**
 * Dossier `userData` d'Electron, figé sur la clé de chiffrement.
 *
 * `safeStorage` (OSCrypt) range sa clé dans `<userData>/Local State` : si le
 * dossier change, plus rien ne se déchiffre — ni les coffres, ni rien d'autre.
 * Or ce dossier dérive de `app.name`, donc de `productName` du package.json :
 * l'ajout de « productName » dans la 0.29.0 a déplacé la clé du jour au
 * lendemain et rendu tous les coffres illisibles, sans qu'un seul fichier
 * chiffré ait bougé (électron/electron#39733, #55978).
 *
 * On choisit donc le premier dossier connu qui contient déjà un `Local State`
 * (l'ancien d'abord : lui détient la clé des coffres), sinon le nom
 * historique — stable quoi qu'il arrive aux noms d'affichage.
 */
export function resolveUserDataDir(
  appData: string,
  existe: (chemin: string) => boolean = existsSync,
): string {
  const connus = ['boitier-cloud-manager', 'BOITIER CLOUD MANAGER', 'Boitier Cloud Manager'];
  const avecCle = connus.find((nom) => existe(join(appData, nom, 'Local State')));
  return join(appData, avecCle ?? connus[0]);
}
