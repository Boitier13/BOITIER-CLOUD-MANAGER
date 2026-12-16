/**
 * Garde d'un Store MODIFIÉ en mémoire, dans le laboratoire CI seulement.
 * L'observation d'absence est injectée et ne prouve rien pour BOITIER réel.
 * Elle n'autorise que des réglages v1 stricts, sans comptes ni références.
 */
import type { FakeVaultObservation } from './fictional-startup-policy.ts';

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export function allowFictionalEmptySettings(raw: unknown, facts: FakeVaultObservation): boolean {
  if (!record(facts) || facts.status !== 'empty' || typeof raw !== 'string' || raw.length > 10000) return false;
  let state: unknown;
  try { state = JSON.parse(raw); } catch { return false; }
  if (!record(state) || state.version !== 1 || !Array.isArray(state.accounts) || state.accounts.length !== 0 || !Array.isArray(state.favorites) || state.favorites.length !== 0 || !Array.isArray(state.downloads) || state.downloads.length !== 0 || !record(state.settings) || !record(state.explorer) || state.explorer.accountId !== '' || !Array.isArray(state.explorer.path) || state.explorer.path.length !== 0) return false;
  const s = state.settings;
  if (!['dark', 'light'].includes(String(s.theme)) || typeof s.theme !== 'string' || typeof s.textScale !== 'number' || !Number.isFinite(s.textScale) || s.textScale < 0.5 || s.textScale > 3 || typeof s.downloadFolder !== 'string' || s.downloadFolder.length > 4000 || s.downloadFolder.includes('\0') || !Number.isInteger(s.concurrent) || (s.concurrent as number) < 1 || (s.concurrent as number) > 32 || typeof s.confirmDelete !== 'boolean' || typeof s.organizeDownloads !== 'boolean') return false;
  // Comparaison exacte : champs manquants/en trop, doublons JSON, ordre ou
  // encodage différents sont refusés au lieu d'être normalisés et réécrits.
  return raw === JSON.stringify({ version: 1, accounts: [], favorites: [], downloads: [], settings: { theme: s.theme, textScale: s.textScale, downloadFolder: s.downloadFolder, concurrent: s.concurrent, confirmDelete: s.confirmDelete, organizeDownloads: s.organizeDownloads }, explorer: { accountId: '', path: [] } });
}
