/**
 * Document lisible du plan des doublons, à relire AVANT tout nettoyage.
 *
 * Le nettoyage intégré agit vite ; ce document sert à décider lentement. Il
 * reprend le plan calculé par `duplicates.ts` (même nom normalisé, même
 * taille exacte) et le présente groupe par groupe : l'exemplaire « À GARDER »
 * et chaque copie « À SUPPRIMER — À VÉRIFIER », avec cloud, compte et chemin
 * complet. Deux formes :
 * - un **CSV** (séparateur `;`, UTF-8) pour Excel / LibreOffice ;
 * - un **HTML autonome** qui s'ouvre dans le navigateur (recherche, filtres),
 *   s'imprime en PDF et s'ouvre dans Word pour devenir un `.docx`.
 *
 * Module autonome (aucun import d'exécution), testé directement par Node.
 * Il ne provoque aucune suppression : ce n'est qu'une mise en forme.
 */

import type { DuplicateGroup, DuplicatePlan } from './duplicates';
import type { InventoryEntry } from './inventoryFormat';

export interface DuplicatePlanExportOptions {
  /** Vrai si l'inventaire source a été interrompu : le plan est incomplet. */
  partial?: boolean;
}

const integerFr = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const dateTimeFr = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Taille lisible (`158,1 Gio`) — même esprit que `readableBytes`. */
function readableBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const units = ['o', 'Kio', 'Mio', 'Gio', 'Tio', 'Pio'];
  const power = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** power;
  const text = value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return `${text.replace('.', ',')} ${units[power]}`;
}

function readableDate(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTimeFr.format(date);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Nom du fichier du plan : `plan-doublons-20261202-2130.html`. */
export function duplicatePlanFileName(extension: 'csv' | 'html', date = new Date()): string {
  return (
    `plan-doublons-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}.${extension}`
  );
}

/* -------------------------------------------------------------------------- */
/* CSV                                                                        */
/* -------------------------------------------------------------------------- */

function csvCell(value: string | number): string {
  let text = String(value ?? '');
  // Un texte qui commence par =, +, - ou @ serait interprété comme une formule.
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function keeperLabel(entry: InventoryEntry): string {
  return `${entry.providerName} | ${entry.accountName} | ${entry.path}`;
}

function planRows(plan: DuplicatePlan): { group: DuplicateGroup; decision: string; entry: InventoryEntry }[] {
  const rows: { group: DuplicateGroup; decision: string; entry: InventoryEntry }[] = [];
  for (const group of plan.groups) {
    rows.push({ group, decision: 'A GARDER', entry: group.keeper });
    for (const candidate of group.candidates) {
      rows.push({ group, decision: 'A SUPPRIMER - A VERIFIER', entry: candidate });
    }
  }
  return rows;
}

/** Plan complet en CSV : une ligne par fichier, l'exemplaire conservé d'abord. */
export function duplicatePlanToCsv(
  plan: DuplicatePlan,
  generatedAt = new Date(),
  options: DuplicatePlanExportOptions = {},
): string {
  const lines = [
    [
      'Groupe',
      'Décision',
      'Cloud',
      'Compte',
      'Adresse du compte',
      'Chemin complet',
      'Nom',
      'Taille (octets)',
      'Taille lisible',
      'Modifié le',
      'Exemplaire conservé du groupe',
      'Plan généré le',
      'Inventaire',
    ]
      .map(csvCell)
      .join(';'),
  ];
  for (const { group, decision, entry } of planRows(plan)) {
    lines.push(
      [
        group.id,
        decision,
        entry.providerName,
        entry.accountName,
        entry.accountEmail,
        entry.path,
        entry.name,
        entry.size,
        readableBytes(entry.size),
        readableDate(entry.modified),
        decision === 'A GARDER' ? '(cet exemplaire)' : keeperLabel(group.keeper),
        dateTimeFr.format(generatedAt),
        options.partial ? 'PARTIEL (interrompu)' : 'Complet',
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

/**
 * Plan complet en HTML autonome (aucune ressource externe) : résumé, mode
 * d'emploi prudent, puis un tableau par groupe avec cases « Vérifié » à
 * cocher à la main. Recherche et filtres intégrés ; impression propre.
 */
export function duplicatePlanToHtml(
  plan: DuplicatePlan,
  generatedAt = new Date(),
  options: DuplicatePlanExportOptions = {},
): string {
  const providers = [...new Set(planRows(plan).map((row) => row.entry.providerName))].sort();

  const groupBlocks = plan.groups
    .map((group) => {
      const rowFor = (entry: InventoryEntry, decision: 'keeper' | 'candidate') => {
        const searchText = escapeHtml(
          `${entry.providerName} ${entry.accountName} ${entry.accountEmail} ${entry.path} ${entry.name}`.toLocaleLowerCase('fr-FR'),
        );
        const badge =
          decision === 'keeper'
            ? '<span class="badge keep">À GARDER</span>'
            : '<span class="badge drop">À SUPPRIMER — À VÉRIFIER</span>';
        return `<tr class="${decision}" data-provider="${escapeHtml(entry.providerName)}" data-decision="${decision}" data-search="${searchText}">
        <td>${badge}</td>
        <td>${escapeHtml(entry.providerName)}</td>
        <td>${escapeHtml(entry.accountName)}${entry.accountEmail && entry.accountEmail !== entry.accountName ? `<br><small>${escapeHtml(entry.accountEmail)}</small>` : ''}</td>
        <td class="path">${escapeHtml(entry.path)}</td>
        <td>${escapeHtml(readableDate(entry.modified))}</td>
        <td class="check" title="À cocher après vérification">☐</td>
      </tr>`;
      };
      return `<h3>Groupe ${group.id} — ${escapeHtml(group.name)}</h3>
<p class="meta">${integerFr.format(group.candidates.length)} copie(s) · ${escapeHtml(readableBytes(group.size))} par fichier · ${escapeHtml(readableBytes(group.potentialBytes))} récupérables si toutes les copies partent</p>
<table>
  <thead><tr><th>Décision</th><th>Cloud</th><th>Compte</th><th>Chemin complet</th><th>Modifié le</th><th>Vérifié</th></tr></thead>
  <tbody>
${rowFor(group.keeper, 'keeper')}
${group.candidates.map((candidate) => rowFor(candidate, 'candidate')).join('\n')}
  </tbody>
</table>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Plan des doublons — BOITIER CLOUD MANAGER</title>
<meta name="generator" content="BOITIER CLOUD MANAGER">
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font-family: Calibri, "Segoe UI", Arial, sans-serif; color: #17202a; margin: 32px; line-height: 1.45; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  h2 { font-size: 17px; margin: 28px 0 10px; border-bottom: 2px solid #d8b36a; padding-bottom: 5px; }
  h3 { font-size: 14px; margin: 22px 0 2px; }
  .meta, small { color: #5d6d7e; }
  .meta { margin: 0 0 6px; font-size: 12px; }
  .cards { display: flex; flex-wrap: wrap; gap: 10px; margin: 16px 0 4px; }
  .card { border: 1px solid #d5dbdb; border-radius: 8px; padding: 10px 14px; min-width: 150px; background: #fbfcfc; }
  .card b { display: block; font-size: 19px; }
  .card span { color: #5d6d7e; font-size: 12px; }
  table { border-collapse: collapse; width: 100%; margin: 6px 0 14px; font-size: 12.5px; }
  th, td { border: 1px solid #ccd1d1; padding: 6px 8px; vertical-align: top; text-align: left; }
  th { background: #f2f3f4; }
  td.path { font-family: Consolas, "Courier New", monospace; font-size: 11.5px; overflow-wrap: anywhere; }
  td.check { text-align: center; font-size: 15px; }
  .badge { display: inline-block; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .badge.keep { background: #e2efda; color: #375623; }
  .badge.drop { background: #fde9e9; color: #8e2f24; }
  tr.keeper td { background: #f6faf2; }
  .note { background: #fdf6e3; border: 1px solid #ead9a0; border-radius: 8px; padding: 10px 14px; margin: 12px 0; }
  .danger { background: #fdecea; border: 1px solid #f0b7ae; border-radius: 8px; padding: 10px 14px; margin: 12px 0; }
  .toolbar { position: sticky; top: 0; background: #fff; padding: 12px 0; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; z-index: 2; }
  .toolbar input, .toolbar select { padding: 7px 9px; border: 1px solid #aeb6bf; border-radius: 6px; font: inherit; }
  .toolbar input { min-width: 280px; flex: 1; }
  ol li { margin: 4px 0; }
  @media print {
    body { margin: 14mm; }
    .toolbar { display: none; }
    tr, h3 { break-inside: avoid; }
  }
</style>
</head>
<body>
<h1>Plan des doublons à vérifier</h1>
<p class="meta">Généré par BOITIER CLOUD MANAGER le ${escapeHtml(dateTimeFr.format(generatedAt))} — document de lecture seule : il ne supprime rien.</p>

${options.partial ? '<div class="danger"><b>Inventaire partiel (interrompu) :</b> ce plan est incomplet. Un exemplaire à conserver peut manquer à l’appel — ne supprimez rien sur cette seule base, relancez un inventaire complet.</div>' : ''}

<div class="cards">
  <div class="card"><b>${integerFr.format(plan.groups.length)}</b><span>groupe(s) de doublons</span></div>
  <div class="card"><b>${integerFr.format(plan.candidateCount)}</b><span>copie(s) à vérifier</span></div>
  <div class="card"><b>${escapeHtml(readableBytes(plan.potentialBytes))}</b><span>gain potentiel</span></div>
</div>

<div class="note">
  <b>Doublons probables, pas prouvés.</b> Deux fichiers sont regroupés quand ils portent le même nom
  (casse, accents et ponctuation ignorés) et exactement la même taille. Sans empreinte de contenu,
  deux fichiers différents peuvent partager nom et taille : vérifiez avant de supprimer.
  L’exemplaire <b>À GARDER</b> suit la priorité TeraBox → Shadow Drive → Google Drive → MEGA,
  puis l’ordre de vos comptes.
</div>

<h2>Comment procéder</h2>
<ol>
  <li>Parcourez ce document groupe par groupe et cochez la case « Vérifié » quand l’exemplaire gardé et les copies vous conviennent.</li>
  <li>Dans BCM (écran Inventaire), commencez par le <b>lot de test de 10 copies</b>, puis contrôlez les corbeilles des clouds concernés.</li>
  <li>Relancez un inventaire : les copies traitées ne doivent plus apparaître. Continuez par lots, sans jamais vider les corbeilles avant la fin des contrôles.</li>
</ol>

<h2>Groupes de doublons</h2>
<div class="toolbar">
  <input id="q" type="search" placeholder="Rechercher un nom, un chemin, un compte…" aria-label="Rechercher dans le plan">
  <select id="provider" aria-label="Filtrer par cloud"><option value="">Tous les clouds</option>${providers.map((name) => `<option>${escapeHtml(name)}</option>`).join('')}</select>
  <select id="decision" aria-label="Filtrer par décision"><option value="">Gardés et copies</option><option value="keeper">À garder</option><option value="candidate">À supprimer</option></select>
  <span id="count" class="meta"></span>
</div>
${groupBlocks || '<p>Aucun doublon probable dans cet inventaire.</p>'}

<p class="meta">Astuce : Imprimer → « Enregistrer au format PDF » pour archiver ce plan ; ouvrez-le dans Word pour l’enregistrer en .docx. La version CSV du même plan s’ouvre directement dans Excel ou LibreOffice.</p>

<script>
  var q = document.getElementById('q');
  var provider = document.getElementById('provider');
  var decision = document.getElementById('decision');
  var count = document.getElementById('count');
  var rows = Array.prototype.slice.call(document.querySelectorAll('tr[data-search]'));
  function apply() {
    var term = (q.value || '').toLocaleLowerCase('fr-FR');
    var shown = 0;
    rows.forEach(function (row) {
      var ok = (!term || row.getAttribute('data-search').indexOf(term) !== -1)
        && (!provider.value || row.getAttribute('data-provider') === provider.value)
        && (!decision.value || row.getAttribute('data-decision') === decision.value);
      row.style.display = ok ? '' : 'none';
      if (ok) shown += 1;
    });
    count.textContent = shown + ' ligne(s) affichée(s)';
  }
  [q, provider, decision].forEach(function (el) { el.addEventListener('input', apply); el.addEventListener('change', apply); });
  apply();
</script>
</body>
</html>
`;
}
