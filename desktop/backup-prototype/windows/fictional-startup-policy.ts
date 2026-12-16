/**
 * Expérience fermée : observations de coffres FABRIQUÉES par le harnais CI.
 * Ce n'est ni un lecteur réel ni une validation exhaustive ; ne pas utiliser
 * pour décider du lancement ou de la restauration d'une installation réelle.
 */
type Provider = 'gdrive' | 'mega' | 'shadow' | 'terabox';
export type FakeVaultObservation =
  | { status: 'unknown' }
  | { status: 'empty' }
  | { status: 'invented'; entries: Array<{ provider: Provider; id: string; email: string }> };
export type FakeDecision = 'block' | 'ask-new' | 'start-new' | 'start-existing';
const sources: Record<Provider, string> = { gdrive: 'google', mega: 'mega', shadow: 'shadow', terabox: 'terabox' };
const fields: Record<Provider, string> = { gdrive: 'googleId', mega: 'megaId', shadow: 'shadowId', terabox: 'teraboxId' };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 4000;
const path = (v: unknown): boolean => Array.isArray(v) && v.length <= 100 && v.every(x => text(x));

// Seule la sérialisation exacte actuellement produite par le Store sur le
// premier démarrage est acceptée avec l'absence fictive injectée. Le chargeur
// réel réinitialise tous les réglages lorsqu'il n'y a aucun compte : accepter
// des variantes (même valides) pourrait donc les écraser. Une évolution de ce
// format doit bloquer par défaut jusqu'à nouvel examen.
const emptyInitialFixture = JSON.stringify({
  version: 1, accounts: [], favorites: [], downloads: [],
  settings: { theme: 'dark', textScale: 1.1, downloadFolder: '', concurrent: 3, confirmDelete: true, organizeDownloads: true },
  explorer: { accountId: '', path: [] },
});

export function decideFictionalStartup(raw: string | null, observation: FakeVaultObservation, confirmNew: boolean): FakeDecision {
  // Cette preuve d'absence n'existe que dans le harnais ; une observation
  // inconnue ou non reconnue est toujours bloquante.
  if (!record(observation) || !['unknown', 'empty', 'invented'].includes(String(observation.status)) || observation.status === 'unknown') return 'block';
  if (raw === null) {
    if (observation.status !== 'empty') return 'block';
    return confirmNew === true ? 'start-new' : 'ask-new';
  }
  if (observation.status === 'empty') return raw === emptyInitialFixture ? 'start-existing' : 'block';
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2 * 1024 * 1024 || observation.status !== 'invented' || !Array.isArray(observation.entries)) return 'block';
  let obj: unknown;
  try { obj = JSON.parse(raw); } catch { return 'block'; }
  if (!record(obj) || obj.version !== 1 || !Array.isArray(obj.accounts) || obj.accounts.length === 0 || obj.accounts.length > 1000 || !Array.isArray(obj.favorites) || !Array.isArray(obj.downloads) || !record(obj.settings) || !record(obj.explorer)) return 'block';
  const s = obj.settings;
  if (!['dark', 'light'].includes(String(s.theme)) || typeof s.textScale !== 'number' || !Number.isFinite(s.textScale) || s.textScale < 0.5 || s.textScale > 3 || typeof s.downloadFolder !== 'string' || s.downloadFolder.length > 4000 || !Number.isInteger(s.concurrent) || (s.concurrent as number) < 1 || (s.concurrent as number) > 32 || typeof s.confirmDelete !== 'boolean' || typeof s.organizeDownloads !== 'boolean') return 'block';
  const expected = new Map<string, string>();
  for (const entry of observation.entries) {
    if (!record(entry) || !Object.hasOwn(sources, String(entry.provider)) || !text(entry.id) || typeof entry.email !== 'string') return 'block';
    const key = JSON.stringify([entry.provider, entry.id]);
    if (expected.has(key)) return 'block';
    expected.set(key, entry.email);
  }
  const appIds = new Set<string>(), used = new Set<string>();
  for (const value of obj.accounts) {
    if (!record(value) || !text(value.id) || !Object.hasOwn(sources, String(value.provider))) return 'block';
    const provider = value.provider as Provider;
    if (value.source !== sources[provider] || !text(value.email) || !text(value.name)) return 'block';
    const explicit = value[fields[provider]];
    if (explicit !== undefined && !text(explicit)) return 'block';
    const id = (explicit as string | undefined) ?? value.id;
    const key = JSON.stringify([provider, id]);
    if (!expected.has(key) || used.has(key) || appIds.has(value.id)) return 'block';
    // Le vrai normaliseur réécrit ces formes et peut casser des références.
    if ((provider === 'gdrive' && value.id.startsWith('mega-real-') && explicit) || (provider === 'mega' && value.id.startsWith('gdrive-real-') && explicit)) return 'block';
    if (provider === 'gdrive' && !explicit && (expected.get(key) !== value.email || obj.accounts.some(other => other !== value && record(other) && other.provider === 'gdrive' && other.email === value.email))) return 'block';
    used.add(key); appIds.add(value.id);
  }
  if (used.size !== expected.size) return 'block';
  if (obj.favorites.some(f => !record(f) || !text(f.accountId) || !appIds.has(f.accountId) || !path(f.path))) return 'block';
  if (obj.downloads.some(d => !record(d) || !text(d.accountId) || !appIds.has(d.accountId))) return 'block';
  if (!text(obj.explorer.accountId) || !appIds.has(obj.explorer.accountId) || !path(obj.explorer.path)) return 'block';
  return 'start-existing';
}
