/**
 * Mise en forme de l'inventaire des clouds.
 *
 * Ce module est volontairement autonome (aucun import d'exécution) : il peut
 * être testé directement par Node, sans navigateur ni pont Electron. Il ne
 * connaît que des métadonnées déjà collectées — jamais de jetons, jamais le
 * contenu des fichiers.
 */

export type InventoryEntryKind = 'folder' | 'file' | 'error';

export interface InventoryEntry {
  provider: string;
  providerName: string;
  accountName: string;
  accountEmail: string;
  /**
   * Identifiants distants (jamais des secrets) : ils permettent au nettoyage
   * des doublons de retrouver exactement le fichier vu pendant l'inventaire,
   * au lieu de se fier seulement à un chemin qui peut avoir changé.
   */
  remoteId?: string;
  remoteAccountId?: string;
  /** Chemin complet dans le compte : `/Documents/Factures/2026.pdf`. */
  path: string;
  /** Chemin du dossier parent (`/` pour un élément à la racine). */
  parentPath: string;
  name: string;
  kind: InventoryEntryKind;
  /** Taille en octets ; 0 pour un dossier ou une taille inconnue. */
  size: number;
  /** Date ISO 8601 de dernière modification, ou chaîne vide si inconnue. */
  modified: string;
  mimeType: string;
  status: 'OK' | 'Erreur';
  /** Motif, pour une ligne en erreur (dossier inaccessible, limite atteinte…). */
  message: string;
}

export interface InventoryAccountSummary {
  provider: string;
  providerName: string;
  accountName: string;
  accountEmail: string;
  entries: number;
  files: number;
  folders: number;
  errors: number;
  bytes: number;
}

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
const integerFr = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const dateTimeFr = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Tri stable et lisible : fournisseur, compte, puis chemin complet. */
export function sortInventoryEntries(entries: InventoryEntry[]): InventoryEntry[] {
  return [...entries].sort(
    (a, b) =>
      collator.compare(a.providerName, b.providerName) ||
      collator.compare(a.accountEmail || a.accountName, b.accountEmail || b.accountName) ||
      collator.compare(a.path, b.path) ||
      collator.compare(a.name, b.name),
  );
}

/** Totaux par compte, dans le même ordre que l'inventaire trié. */
export function summarizeInventory(entries: InventoryEntry[]): InventoryAccountSummary[] {
  const byAccount = new Map<string, InventoryAccountSummary>();
  for (const entry of sortInventoryEntries(entries)) {
    const key = `${entry.provider}\0${entry.accountEmail}\0${entry.accountName}`;
    let summary = byAccount.get(key);
    if (!summary) {
      summary = {
        provider: entry.provider,
        providerName: entry.providerName,
        accountName: entry.accountName,
        accountEmail: entry.accountEmail,
        entries: 0,
        files: 0,
        folders: 0,
        errors: 0,
        bytes: 0,
      };
      byAccount.set(key, summary);
    }
    summary.entries += 1;
    if (entry.kind === 'file' && entry.status === 'OK') {
      summary.files += 1;
      summary.bytes += Math.max(0, entry.size || 0);
    } else if (entry.kind === 'folder' && entry.status === 'OK') {
      summary.folders += 1;
    }
    if (entry.status === 'Erreur') summary.errors += 1;
  }
  return [...byAccount.values()];
}

export function readableBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 100 ? 0 : 1;
  return `${value.toLocaleString('fr-FR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} ${units[unit]}`;
}

export function readableDate(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateTimeFr.format(date);
}

export function fileExtension(name: string, kind: InventoryEntryKind): string {
  if (kind !== 'file') return '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLocaleLowerCase('fr-FR') : '';
}

export function inventoryFileName(extension: 'csv' | 'html', date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `inventaire-clouds-${stamp}.${extension}`;
}

/* -------------------------------------------------------------------------- */
/* CSV                                                                        */
/* -------------------------------------------------------------------------- */

const CSV_HEADERS = [
  'Cloud',
  'Compte',
  'Adresse du compte',
  'Chemin complet',
  'Dossier parent',
  'Nom',
  'Type',
  'Extension',
  'Taille (octets)',
  'Taille lisible',
  'Date de modification (ISO 8601)',
  'Date de modification',
  'Type MIME',
  'Statut',
  'Message',
] as const;

/**
 * Neutralise l'injection de formule : une cellule qui commence par `=`, `+`,
 * `-` ou `@` serait exécutée par Excel/LibreOffice à l'ouverture du CSV. Un
 * nom de fichier malveillant ne doit pas devenir une formule.
 */
function csvCell(value: string | number): string {
  let text = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * CSV UTF-8 (avec BOM) à séparateur point-virgule : Excel et LibreOffice en
 * français l'ouvrent directement en colonnes. Le même fichier s'importe dans
 * Word (Insertion → Tableau → Convertir le texte) si besoin.
 */
export function inventoryToCsv(entries: InventoryEntry[], generatedAt = new Date()): string {
  const lines = [CSV_HEADERS.map(csvCell).join(';')];
  // Une ligne de commentaire commencerait par `#` et casserait l'import dans
  // certains tableurs : la date de génération est portée par le nom de fichier
  // et par le rapport HTML, pas par une ligne hors tableau.
  void generatedAt;
  for (const entry of sortInventoryEntries(entries)) {
    lines.push(
      [
        entry.providerName,
        entry.accountName,
        entry.accountEmail,
        entry.path,
        entry.parentPath,
        entry.name,
        entry.kind === 'folder' ? 'Dossier' : entry.kind === 'error' ? 'Erreur' : 'Fichier',
        fileExtension(entry.name, entry.kind),
        entry.kind === 'file' ? Math.max(0, Math.round(entry.size || 0)) : '',
        entry.kind === 'file' ? readableBytes(entry.size) : '',
        entry.modified,
        readableDate(entry.modified),
        entry.mimeType,
        entry.status,
        entry.message,
        entry.remoteId ?? '',
        entry.remoteAccountId ?? '',
      ]
        .map(csvCell)
        .join(';'),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/* -------------------------------------------------------------------------- */
/* HTML autonome                                                              */
/* -------------------------------------------------------------------------- */

function escapeHtml(value: string | number): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface TreeNode {
  name: string;
  kind: InventoryEntryKind;
  path: string;
  children: Map<string, TreeNode>;
}

/**
 * Arborescence dépliable reconstruite depuis les chemins complets.
 * Les lignes en erreur restent dans le tableau (avec leur motif) mais ne
 * créent pas de faux dossiers dans l'arbre.
 */
function buildTree(entries: InventoryEntry[]): { label: string; root: TreeNode }[] {
  const accounts = new Map<string, { label: string; root: TreeNode }>();
  for (const entry of entries) {
    if (entry.status !== 'OK') continue;
    const key = `${entry.provider}\0${entry.accountEmail}\0${entry.accountName}`;
    let account = accounts.get(key);
    if (!account) {
      account = {
        label: `${entry.providerName} — ${entry.accountName}${entry.accountEmail && entry.accountEmail !== entry.accountName ? ` (${entry.accountEmail})` : ''}`,
        root: { name: '/', kind: 'folder', path: '/', children: new Map() },
      };
      accounts.set(key, account);
    }
    const segments = entry.path.split('/').filter(Boolean);
    let node = account.root;
    segments.forEach((segment, index) => {
      let child = node.children.get(segment);
      if (!child) {
        child = {
          name: segment,
          kind: index === segments.length - 1 ? entry.kind : 'folder',
          path: `/${segments.slice(0, index + 1).join('/')}`,
          children: new Map(),
        };
        node.children.set(segment, child);
      }
      node = child;
    });
  }
  return [...accounts.values()];
}

function renderTree(node: TreeNode, depth: number): string {
  const children = [...node.children.values()].sort(
    (a, b) =>
      (a.kind === 'folder' ? 0 : 1) - (b.kind === 'folder' ? 0 : 1) ||
      collator.compare(a.name, b.name),
  );
  if (!children.length) return '';
  const items = children
    .map((child) => {
      if (child.kind === 'folder') {
        return `<li class="dir"><details${depth === 0 ? ' open' : ''}><summary>📁 ${escapeHtml(child.name)}</summary>${renderTree(child, depth + 1)}</details></li>`;
      }
      return `<li class="file">📄 ${escapeHtml(child.name)}</li>`;
    })
    .join('');
  return `<ul>${items}</ul>`;
}

/**
 * Rapport HTML autonome (aucune ressource externe) :
 * - il s'ouvre dans n'importe quel navigateur, avec recherche et filtres ;
 * - **Imprimer → Enregistrer au format PDF** produit le PDF ;
 * - il s'ouvre aussi dans **Word** (Fichier → Ouvrir), qui le convertit en
 *   document éditable, enregistrable ensuite en `.docx`.
 */
export function inventoryToHtml(entries: InventoryEntry[], generatedAt = new Date()): string {
  const sorted = sortInventoryEntries(entries);
  const summaries = summarizeInventory(sorted);
  const totals = summaries.reduce(
    (acc, item) => ({
      files: acc.files + item.files,
      folders: acc.folders + item.folders,
      errors: acc.errors + item.errors,
      bytes: acc.bytes + item.bytes,
    }),
    { files: 0, folders: 0, errors: 0, bytes: 0 },
  );
  const providers = [...new Set(sorted.map((entry) => entry.providerName))].sort((a, b) =>
    collator.compare(a, b),
  );

  const summaryRows = summaries
    .map(
      (item) => `<tr>
        <td>${escapeHtml(item.providerName)}</td>
        <td>${escapeHtml(item.accountName)}${item.accountEmail && item.accountEmail !== item.accountName ? `<br><small>${escapeHtml(item.accountEmail)}</small>` : ''}</td>
        <td class="num">${integerFr.format(item.folders)}</td>
        <td class="num">${integerFr.format(item.files)}</td>
        <td class="num">${escapeHtml(readableBytes(item.bytes))}</td>
        <td class="num">${item.errors ? `<span class="err">${integerFr.format(item.errors)} erreur(s)</span>` : '—'}</td>
      </tr>`,
    )
    .join('\n');

  const bodyRows = sorted
    .map((entry) => {
      const searchText = escapeHtml(
        `${entry.providerName} ${entry.accountName} ${entry.accountEmail} ${entry.path} ${entry.name} ${entry.mimeType} ${entry.message}`.toLocaleLowerCase('fr-FR'),
      );
      return `<tr data-provider="${escapeHtml(entry.providerName)}" data-kind="${entry.kind}" data-status="${entry.status}" data-search="${searchText}">
        <td>${escapeHtml(entry.providerName)}</td>
        <td>${escapeHtml(entry.accountName)}</td>
        <td class="path">${escapeHtml(entry.path)}</td>
        <td>${entry.kind === 'folder' ? 'Dossier' : entry.kind === 'error' ? 'Erreur' : 'Fichier'}</td>
        <td class="num">${entry.kind === 'file' ? escapeHtml(readableBytes(entry.size)) : ''}</td>
        <td>${escapeHtml(readableDate(entry.modified))}</td>
        <td>${entry.status === 'Erreur' ? `<span class="err">Erreur</span>` : 'OK'}</td>
        <td>${escapeHtml(entry.message)}</td>
      </tr>`;
    })
    .join('\n');

  const trees = buildTree(sorted)
    .map(
      (account) =>
        `<details class="account-tree" open><summary>${escapeHtml(account.label)}</summary>${renderTree(account.root, 0)}</details>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Inventaire des clouds — BOITIER CLOUD MANAGER</title>
<meta name="generator" content="BOITIER CLOUD MANAGER">
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font-family: Calibri, "Segoe UI", Arial, sans-serif; color: #17202a; margin: 32px; line-height: 1.45; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  h2 { font-size: 17px; margin: 28px 0 10px; border-bottom: 2px solid #d8b36a; padding-bottom: 5px; }
  .meta, small { color: #5d6d7e; }
  .cards { display: flex; flex-wrap: wrap; gap: 10px; margin: 16px 0 4px; }
  .card { border: 1px solid #d5dbdb; border-radius: 8px; padding: 10px 14px; min-width: 150px; background: #fbfcfc; }
  .card b { display: block; font-size: 19px; }
  .card span { color: #5d6d7e; font-size: 12px; }
  table { border-collapse: collapse; width: 100%; margin: 10px 0 18px; font-size: 12.5px; }
  th, td { border: 1px solid #ccd1d1; padding: 6px 8px; vertical-align: top; text-align: left; }
  th { background: #f2f3f4; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  td.path { font-family: Consolas, "Courier New", monospace; font-size: 11.5px; overflow-wrap: anywhere; }
  .err { color: #b03a2e; font-weight: 600; }
  .toolbar { position: sticky; top: 0; background: #fff; padding: 12px 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; z-index: 2; }
  .toolbar input, .toolbar select { padding: 7px 9px; border: 1px solid #aeb6bf; border-radius: 6px; font: inherit; }
  .toolbar input { min-width: 280px; flex: 1; }
  .account-tree { border: 1px solid #d5dbdb; border-radius: 8px; padding: 10px 14px; margin: 8px 0; }
  .account-tree > summary { font-weight: 700; cursor: pointer; }
  ul { list-style: none; margin: 4px 0 4px 18px; padding-left: 14px; border-left: 1px dotted #aeb6bf; }
  li { margin: 3px 0; }
  summary { cursor: pointer; }
  .note { background: #fdf6e3; border: 1px solid #ead9a0; border-radius: 8px; padding: 10px 14px; }
  @media print {
    body { margin: 14mm; }
    .toolbar { display: none; }
    .account-tree, table { break-inside: auto; }
    tr { break-inside: avoid; }
  }
</style>
</head>
<body>
<h1>Inventaire des clouds</h1>
<p class="meta">Généré par BOITIER CLOUD MANAGER le ${escapeHtml(dateTimeFr.format(generatedAt))} — métadonnées uniquement, aucun contenu de fichier n'a été téléchargé.</p>

<div class="cards">
  <div class="card"><b>${integerFr.format(summaries.length)}</b><span>compte(s)</span></div>
  <div class="card"><b>${integerFr.format(totals.folders)}</b><span>dossier(s)</span></div>
  <div class="card"><b>${integerFr.format(totals.files)}</b><span>fichier(s)</span></div>
  <div class="card"><b>${escapeHtml(readableBytes(totals.bytes))}</b><span>taille totale connue</span></div>
  <div class="card"><b>${integerFr.format(totals.errors)}</b><span>erreur(s) de lecture</span></div>
</div>

<h2>Résumé par compte</h2>
<table>
  <thead><tr><th>Cloud</th><th>Compte</th><th class="num">Dossiers</th><th class="num">Fichiers</th><th class="num">Taille connue</th><th class="num">Erreurs</th></tr></thead>
  <tbody>${summaryRows || '<tr><td colspan="6">Aucun compte inventorié.</td></tr>'}</tbody>
</table>

<h2>Arborescence</h2>
${trees || '<p>Aucun élément lisible.</p>'}

<h2>Inventaire détaillé</h2>
<div class="toolbar">
  <input id="q" type="search" placeholder="Rechercher un nom, un chemin, un type…" aria-label="Rechercher dans l'inventaire">
  <select id="provider" aria-label="Filtrer par cloud"><option value="">Tous les clouds</option>${providers.map((name) => `<option>${escapeHtml(name)}</option>`).join('')}</select>
  <select id="kind" aria-label="Filtrer par type"><option value="">Dossiers et fichiers</option><option value="folder">Dossiers</option><option value="file">Fichiers</option><option value="error">Erreurs</option></select>
  <span id="count" class="meta"></span>
</div>
<table id="inventory">
  <thead><tr><th>Cloud</th><th>Compte</th><th>Chemin complet</th><th>Type</th><th class="num">Taille</th><th>Modifié le</th><th>Statut</th><th>Message</th></tr></thead>
  <tbody>${bodyRows || '<tr><td colspan="8">Aucun élément.</td></tr>'}</tbody>
</table>

<p class="note"><strong>Convertir ce rapport :</strong> pour un PDF, ouvrez-le dans un navigateur puis Imprimer → « Enregistrer au format PDF ». Pour un document Word, ouvrez-le dans Word (Fichier → Ouvrir) puis « Enregistrer sous » → Document Word (.docx). Le fichier CSV fourni par l'application s'ouvre directement dans Excel ou LibreOffice.</p>

<script>
(function () {
  var q = document.getElementById('q');
  var provider = document.getElementById('provider');
  var kind = document.getElementById('kind');
  var count = document.getElementById('count');
  var rows = Array.prototype.slice.call(document.querySelectorAll('#inventory tbody tr'));
  function apply() {
    var term = (q.value || '').toLocaleLowerCase('fr-FR');
    var visible = 0;
    rows.forEach(function (row) {
      var ok = (!term || (row.getAttribute('data-search') || '').indexOf(term) !== -1)
        && (!provider.value || row.getAttribute('data-provider') === provider.value)
        && (!kind.value || row.getAttribute('data-kind') === kind.value);
      row.style.display = ok ? '' : 'none';
      if (ok) visible += 1;
    });
    count.textContent = visible + ' ligne(s) affichée(s) sur ' + rows.length;
  }
  [q, provider, kind].forEach(function (el) { el.addEventListener('input', apply); el.addEventListener('change', apply); });
  apply();
})();
</script>
</body>
</html>
`;
}
