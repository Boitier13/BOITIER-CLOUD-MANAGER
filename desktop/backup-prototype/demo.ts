/** Scénario entièrement inventé : aucune lecture, écriture ou connexion cloud. */
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot, type TestSnapshot } from './memory.ts';

const counts = [['google', 9], ['mega', 11], ['shadow', 4], ['terabox', 3]] as const;
export function fakeSnapshot(): TestSnapshot {
  return {
    version: 1,
    accounts: counts.flatMap(([provider, count]) => Array.from({ length: count }, (_, i) => ({
      provider, id: `fictif-${provider}-${i + 1}`, label: `Compte fictif ${i + 1}`, credential: `donnee-fictive-${provider}-${i + 1}`,
    }))),
    settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', organizeDownloads: true },
  };
}
export function createDemo(): { key: string; archive: string } {
  const key = createRecoveryKey();
  return { key, archive: sealTestSnapshot(fakeSnapshot(), key).toString('base64') };
}
export function verifyDemo(key: unknown, archive: unknown): { count: number } {
  if (typeof key !== 'string' || typeof archive !== 'string' || archive.length > 3000000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(archive)) throw new Error('Essai invalide.');
  const bytes = Buffer.from(archive, 'base64');
  const result = openTestSnapshot(bytes, key);
  // Même une archive valide ne peut introduire de vrais comptes dans cet essai.
  if (JSON.stringify(result) !== JSON.stringify(fakeSnapshot())) throw new Error('Seules les données fictives de cet essai sont acceptées.');
  return { count: result.accounts.length };
}
