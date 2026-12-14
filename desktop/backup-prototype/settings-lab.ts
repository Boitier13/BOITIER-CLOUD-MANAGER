/**
 * Réglages BOITIER exclusivement inventés. Ce module n'ouvre aucun profil,
 * fichier, stockage Chromium ou chemin de l'utilisateur.
 */
import { createRecoveryKey, openTestSnapshot, sealTestSnapshot, type TestSnapshot } from './memory.ts';

export const FICTIONAL_STORAGE_KEY = 'boitier-cloud-manager:v1';
const time = '2024-01-01T00:00:00.000Z';
const groups = [['gdrive', 'google', 9], ['mega', 'mega', 11], ['shadow', 'shadow', 4], ['terabox', 'terabox', 3]] as const;

export function fictionalLocalState() {
  const accounts = groups.flatMap(([provider, source, count]) => Array.from({ length: count }, (_, i) => ({
    id: `${provider}-real-fictif-${i}`, provider, source, name: `Compte fictif ${provider} ${i}`,
    email: `fictif-${provider}-${i}@example.invalid`, status: 'connected', usedBytes: 0, quotaBytes: 1000,
    createdAt: time, seed: i, localTree: false,
  })));
  return {
    version: 1, accounts,
    favorites: [0, 9, 20, 24].map(i => ({ accountId: accounts[i].id, path: ['Dossier fictif', `Fichier fictif ${i}`], addedAt: time })),
    downloads: [
      { id: 'transfert-termine-fictif', name: 'archive-fictive.txt', type: 'document', size: 100, received: 100, speed: 0, baseSpeed: 1, status: 'done', provider: 'gdrive', accountId: accounts[0].id, accountName: accounts[0].name, path: ['Dossier fictif'], addedAt: time, completedAt: time },
      { id: 'transfert-actif-fictif', name: 'encours-fictif.txt', type: 'document', size: 100, received: 20, speed: 1, baseSpeed: 1, status: 'active', provider: 'mega', accountId: accounts[9].id, accountName: accounts[9].name, path: ['Dossier fictif'], addedAt: time },
    ],
    settings: { theme: 'light', textScale: 1.2, downloadFolder: 'Z:\\DOSSIER-FICTIF-ANCIEN-PC\\Telechargements', concurrent: 4, confirmDelete: false, organizeDownloads: true },
    explorer: { accountId: accounts[0].id, path: ['Dossier fictif'] },
  };
}
type FictionalState = ReturnType<typeof fictionalLocalState>;
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function snapshot(data: FictionalState): TestSnapshot {
  return {
    version: 1,
    accounts: [
      ...data.accounts.map(a => ({ provider: a.source, id: a.id, label: a.name, credential: JSON.stringify(a) })),
      { provider: 'google' as const, id: 'etat-fictif-boitier', label: 'Réglages fictifs', credential: JSON.stringify({ favorites: data.favorites, downloads: data.downloads, settings: data.settings, explorer: data.explorer }) },
    ],
    settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', organizeDownloads: true },
  };
}

/** Accepte exactement l'unique état fictif prévu, sans chemin ni accès externe. */
export function sealFictionalLocalState(raw: string): { key: string; archive: Buffer } {
  if (typeof raw !== 'string' || raw.length > 200000) throw new Error('État fictif invalide.');
  let state: unknown;
  try { state = JSON.parse(raw) as unknown; } catch { throw new Error('État fictif illisible.'); }
  if (!equal(state, fictionalLocalState())) throw new Error('Seul l’état fictif du laboratoire est autorisé.');
  const key = createRecoveryKey();
  return { key, archive: sealTestSnapshot(snapshot(state as FictionalState), key) };
}

/** Pas de remplacement : un stockage cible, même vide en apparence, est refusé. */
export function openFictionalLocalState(archive: Buffer, key: string, existing: string | null): { raw: string; oldDownloadPathDiscarded: boolean } {
  const opened = openTestSnapshot(archive, key);
  if (!equal(opened, snapshot(fictionalLocalState()))) throw new Error('Archive fictive non reconnue.');
  if (existing !== null) throw new Error('Stockage cible fictif déjà occupé.');
  const accounts = opened.accounts.slice(0, -1).map(a => JSON.parse(a.credential) as FictionalState['accounts'][number]);
  const meta = JSON.parse(opened.accounts[opened.accounts.length - 1].credential) as Omit<FictionalState, 'accounts' | 'version'>;
  const oldDownloadPathDiscarded = meta.settings.downloadFolder !== '';
  // Ne jamais faire confiance au chemin d'une ancienne machine dans ce test.
  return { raw: JSON.stringify({ version: 1, accounts, ...meta, settings: { ...meta.settings, downloadFolder: '' } }), oldDownloadPathDiscarded };
}
