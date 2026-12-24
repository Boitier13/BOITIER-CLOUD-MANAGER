/** Contrat de lecture indépendant du protocole TeraBox.
 * Une future API officielle devra implémenter ce contrat, mais ses
 * identifiants et ses permissions seront vérifiés séparément : aucune
 * équivalence de compte ou de chemin n'est supposée ici.
 */
export interface TeraBoxEntry {
  path: string;
  name: string;
  directory: boolean;
  size: number;
  modified: string;
  /** Catégorie TeraBox de l'API (1 vidéo, 2 audio, 3 image, 4 documents). */
  category?: number;
}

export interface TeraBoxReader {
  identity(): Promise<string>;
  quota(): Promise<{ usedBytes: number; quotaBytes: number }>;
  list(path: string): Promise<TeraBoxEntry[]>;
  search(query: string): Promise<TeraBoxEntry[]>;
  fileMeta?(path: string): Promise<{ path: string; name: string; size: number; url: string }>;
  /**
   * Flux du fichier. `from > 0` demande une plage `Range` au CDN (réponse
   *206) ; si le CDN l'ignore, la réponse reste200 complète et l'appelant
   * reprend depuis zéro.
   */
  openContent?(url: string, size: number, fileName: string, signal: AbortSignal, from?: number): Promise<Response>;
  /** Met un fichier à la corbeille TeraBox ; absent chez un lecteur en lecture seule. */
  trash?(path: string): Promise<void>;
}

/** Fabrique pour la méthode provisoire ; un futur flux officiel utilisera
 * une fabrique et des secrets distincts. Ne jamais lui donner un cookie Web. */
export type WebReaderFactory = (session: string) => TeraBoxReader;
