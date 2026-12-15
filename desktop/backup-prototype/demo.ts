/** Scénario entièrement inventé : aucune lecture, écriture ou connexion cloud. */
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot, type TestSnapshot } from './memory.ts';
import { verifyFictionalCombinedDemo } from './vault-lab.ts';

const counts = [['google', 9], ['mega', 11], ['shadow', 4], ['terabox', 3]] as const;
export function fakeLegacySnapshot(): TestSnapshot {
  return {
    version: 1,
    accounts: counts.flatMap(([provider, count]) => Array.from({ length: count }, (_, i) => ({
      provider, id: `fictif-${provider}-${i + 1}`, label: `Compte fictif ${i + 1}`, credential: `donnee-fictive-${provider}-${i + 1}`,
    }))),
    settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', organizeDownloads: true },
  };
}
// Anciens fichiers simples : ces deux jeux restent lisibles.
export function fakeSnapshot(): TestSnapshot {
  const previous = fakeLegacySnapshot();
  return {
    version: 2,
    accounts: previous.accounts,
    settings: previous.settings,
    favorites: counts.map(([provider]) => ({ provider, accountId: `fictif-${provider}-1`, itemId: `element-fictif-${provider}`, label: `Favori fictif ${provider}` })),
  };
}
export function createDemo(): { key: string; archive: string } {
  const key = createRecoveryKey();
  return { key, archive: sealTestSnapshot(fakeSnapshot(), key).toString('base64') };
}
export function verifyDemo(key: unknown, archive: unknown): { count: number; favoritesCount: number } {
  if (typeof key !== 'string' || typeof archive !== 'string' || archive.length > 3000000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(archive)) throw new Error('Essai invalide.');
  const bytes = Buffer.from(archive, 'base64');
  const result = openTestSnapshot(bytes, key);
  // Même une archive valide ne peut introduire de vrais comptes dans cet essai.
  const expected = result.version === 1 ? fakeLegacySnapshot() : fakeSnapshot();
  if (JSON.stringify(result) === JSON.stringify(expected)) return { count: result.accounts.length, favoritesCount: result.version === 2 ? result.favorites.length : 0 };
  // Accepte uniquement le jeu combiné exact ; aucune donnée externe ou réelle.
  try { return verifyFictionalCombinedDemo(result); }
  catch { throw new Error('Seules les données fictives de cet essai sont acceptées.'); }
}
