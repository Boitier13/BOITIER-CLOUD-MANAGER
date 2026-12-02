/**
 * Garde-fou commun des mises à la corbeille.
 *
 * L'interface transmet ce que l'inventaire avait vu (nom, taille, date) ; le
 * processus principal relit le fichier et refuse d'agir si l'élément a changé
 * entre-temps. Un chemin seul ne suffit jamais : deux fichiers peuvent porter
 * le même nom, et un fichier peut avoir été remplacé depuis l'inventaire.
 */

export interface ExpectedRemoteFile {
  name: string;
  size: number;
  modified?: string;
}

export interface ActualRemoteFile {
  name: string;
  kind: 'folder' | 'file';
  size: number;
  modified: string;
}

function sameInstant(actual: string, expected?: string): boolean {
  if (!expected) return true;
  const left = Date.parse(actual);
  const right = Date.parse(expected);
  if (Number.isNaN(left) || Number.isNaN(right)) return actual === expected;
  return Math.abs(left - right) < 1000;
}

/** Lève si le fichier relu ne correspond plus à celui de l'inventaire. */
export function assertExpectedRemoteFile(
  actual: ActualRemoteFile,
  expected: ExpectedRemoteFile,
  provider: string,
): void {
  if (actual.kind !== 'file') {
    throw new Error(`${provider} : l’élément désigné n’est plus un fichier, suppression annulée.`);
  }
  if (typeof expected?.name !== 'string' || !expected.name) {
    throw new Error(`${provider} : fichier à supprimer mal désigné, suppression annulée.`);
  }
  if (!Number.isSafeInteger(expected.size) || expected.size <= 0) {
    throw new Error(`${provider} : taille du fichier invalide, suppression annulée.`);
  }
  if (actual.name !== expected.name) {
    throw new Error(
      `${provider} : le fichier a changé de nom depuis l’inventaire (« ${actual.name} »), suppression annulée.`,
    );
  }
  if (actual.size !== expected.size) {
    throw new Error(`${provider} : la taille du fichier a changé depuis l’inventaire, suppression annulée.`);
  }
  if (!sameInstant(actual.modified, expected.modified)) {
    throw new Error(`${provider} : la date du fichier a changé depuis l’inventaire, suppression annulée.`);
  }
}
