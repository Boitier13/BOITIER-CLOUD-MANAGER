import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Loader2,
  Play,
  Square,
  TriangleAlert,
} from 'lucide-react';
import { PROVIDERS, type Account } from '../data/catalog';
import { useStore } from '../store';
import { Checkbox } from './explorer/Bits';
import { ProviderMark } from '../components/visuals';
import { useToast } from '../components/toast';
import { getBridge, isDesktop } from '../lib/bridge';
import { isRealAccount, realAccountId } from '../lib/google';
import { formatBytes, formatDecimal } from '../lib/format';
import { useMegaAccountSync } from '../hooks/useMega';
import { useShadowAccountSync } from '../hooks/useShadow';
import { useTeraBoxSync } from '../hooks/useTeraBox';
import { collectInventory, type InventoryProgress } from '../lib/inventory';
import {
  inventoryFileName,
  inventoryToCsv,
  inventoryToHtml,
  summarizeInventory,
  type InventoryEntry,
} from '../lib/inventoryFormat';

/**
 * Écran « Inventaire » : export de la liste des dossiers et fichiers de tous
 * les clouds connectés, sans télécharger le moindre contenu.
 *
 * Deux fichiers en sortent :
 * - un **CSV** (séparateur `;`, UTF-8) qui s'ouvre directement dans Excel ou
 *   LibreOffice, et s'importe dans Word en tableau ;
 * - un **rapport HTML autonome** qui s'ouvre dans le navigateur (recherche,
 *   filtres, arborescence dépliable), s'imprime en PDF, et s'ouvre dans Word
 *   pour être enregistré en `.docx`.
 */

function downloadInBrowser(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

export function Inventory() {
  const { state } = useStore();
  const toast = useToast();

  // Les comptes des quatre fournisseurs doivent être visibles ici même si
  // l'utilisateur arrive directement sur cet écran.
  useMegaAccountSync();
  useShadowAccountSync();
  useTeraBoxSync();

  const accounts = useMemo(
    () =>
      state.accounts.filter(
        (account) => isRealAccount(account) && Boolean(realAccountId(account)),
      ),
    [state.accounts],
  );
  const eligible = useMemo(
    () => accounts.filter((account) => account.status === 'connected'),
    [accounts],
  );

  /** `null` = sélection par défaut (tous les comptes connectés). */
  const [selected, setSelected] = useState<string[] | null>(null);
  const selectedIds = useMemo(
    () => new Set(selected ?? eligible.map((account) => account.id)),
    [selected, eligible],
  );
  const [includeFolders, setIncludeFolders] = useState(true);
  const [includeFiles, setIncludeFiles] = useState(true);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<InventoryProgress | null>(null);
  const [entries, setEntries] = useState<InventoryEntry[] | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const [wasCancelled, setWasCancelled] = useState(false);
  const cancelRef = useRef(false);
  const [saving, setSaving] = useState<'csv' | 'html' | null>(null);
  const desktop = isDesktop();

  // Si la sélection par défaut est active, elle suit les comptes qui se
  // connectent après l'ouverture de l'écran ; une sélection manuelle, elle,
  // ne retient que les comptes encore présents.
  useEffect(() => {
    if (selected === null) return;
    const known = new Set(accounts.map((account) => account.id));
    if (selected.some((id) => !known.has(id))) {
      setSelected(selected.filter((id) => known.has(id)));
    }
  }, [accounts, selected]);

  const summaries = useMemo(() => (entries ? summarizeInventory(entries) : []), [entries]);
  const totals = useMemo(
    () =>
      summaries.reduce(
        (acc, item) => ({
          files: acc.files + item.files,
          folders: acc.folders + item.folders,
          errors: acc.errors + item.errors,
          bytes: acc.bytes + item.bytes,
        }),
        { files: 0, folders: 0, errors: 0, bytes: 0 },
      ),
    [summaries],
  );
  const errorRows = useMemo(
    () => (entries ?? []).filter((entry) => entry.status === 'Erreur'),
    [entries],
  );

  const toggleAccount = (account: Account) => {
    const next = new Set(selectedIds);
    if (next.has(account.id)) next.delete(account.id);
    else next.add(account.id);
    setSelected([...next]);
  };

  const startScan = async () => {
    if (!desktop) {
      toast.push('Inventaire disponible dans l’application Windows', 'warn');
      return;
    }
    const chosen = eligible.filter((account) => selectedIds.has(account.id));
    if (!chosen.length) {
      toast.push('Sélectionnez au moins un compte connecté', 'warn');
      return;
    }
    if (!includeFolders && !includeFiles) {
      toast.push('Incluez les dossiers, les fichiers, ou les deux', 'warn');
      return;
    }
    cancelRef.current = false;
    setScanning(true);
    setEntries(null);
    setWasCancelled(false);
    setProgress(null);
    try {
      const result = await collectInventory(chosen, {
        includeFolders,
        includeFiles,
        shouldCancel: () => cancelRef.current,
        onProgress: setProgress,
      });
      setEntries(result.entries);
      setGeneratedAt(new Date());
      setWasCancelled(result.cancelled);
      if (result.cancelled) {
        toast.push('Inventaire interrompu : le résultat partiel peut être exporté', 'warn');
      } else {
        const errors = result.entries.filter((entry) => entry.status === 'Erreur').length;
        toast.push(
          errors
            ? `Inventaire terminé avec ${formatDecimal(errors)} erreur(s) de lecture`
            : 'Inventaire terminé',
          errors ? 'warn' : 'ok',
        );
      }
    } catch (cause) {
      toast.push(
        cause instanceof Error ? cause.message : 'L’inventaire a échoué',
        'error',
      );
    } finally {
      setScanning(false);
      setProgress(null);
    }
  };

  const save = async (format: 'csv' | 'html') => {
    if (!entries || !generatedAt) return;
    setSaving(format);
    try {
      const content =
        format === 'csv' ? inventoryToCsv(entries, generatedAt) : inventoryToHtml(entries, generatedAt);
      const filename = inventoryFileName(format, generatedAt);
      const bridge = getBridge();
      if (bridge?.saveInventoryFile) {
        const path = await bridge.saveInventoryFile(filename, content);
        if (path) toast.push(`Inventaire enregistré : ${path}`, 'ok');
      } else {
        downloadInBrowser(filename, content, format === 'csv' ? 'text/csv' : 'text/html');
        toast.push(`Inventaire téléchargé : ${filename}`, 'ok');
      }
    } catch (cause) {
      toast.push(
        cause instanceof Error ? cause.message : 'Enregistrement de l’inventaire impossible',
        'error',
      );
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <div className="page-eyebrow">Inventaire</div>
          <h1 className="page-title">Exporter l’inventaire</h1>
          <p className="page-subtitle">
            La liste complète des dossiers et fichiers de vos clouds, compte par compte,
            avec leur chemin, leur taille et leur date de modification. Seules les
            métadonnées sont lues : <b>aucun fichier n’est téléchargé</b>.
          </p>
        </div>
        <div className="page-head__actions">
          {entries ? (
            <>
              <button
                type="button"
                className="btn"
                disabled={saving !== null}
                onClick={() => void save('csv')}
              >
                {saving === 'csv' ? <Loader2 size={14} className="spin" /> : <FileSpreadsheet size={14} />}
                CSV (Excel)
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={saving !== null}
                onClick={() => void save('html')}
              >
                {saving === 'html' ? <Loader2 size={14} className="spin" /> : <FileText size={14} />}
                Rapport HTML (PDF / Word)
              </button>
            </>
          ) : null}
        </div>
      </div>

      {!desktop ? (
        <div className="callout callout--warn" style={{ marginBottom: 12 }}>
          <TriangleAlert size={14} />
          <span>
            L’inventaire utilise les sessions chiffrées des comptes : il est disponible
            dans l’application Windows. Cet aperçu navigateur montre seulement l’écran.
          </span>
        </div>
      ) : null}

      <section className="settings-group">
        <div className="settings-group__head">
          <FolderTree size={13} />
          <span className="settings-group__title">Comptes à inventorier</span>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            disabled={scanning || !eligible.length}
            onClick={() => setSelected(eligible.map((account) => account.id))}
          >
            Tout sélectionner
          </button>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            disabled={scanning}
            onClick={() => setSelected([])}
          >
            Aucun
          </button>
        </div>

        {accounts.length === 0 ? (
          <div className="empty">
            <span className="empty__icon">
              <FolderTree size={18} />
            </span>
            <p className="empty__title">Aucun compte connecté</p>
            <p className="empty__text">
              Connectez un compte Google Drive, MEGA, Shadow Drive ou TeraBox, puis
              revenez ici : son contenu pourra être inventorié sans rien télécharger.
            </p>
          </div>
        ) : (
          accounts.map((account) => {
            const checked = selectedIds.has(account.id);
            const disabled = account.status !== 'connected';
            return (
              <div key={account.id} className="settings-row">
                <Checkbox
                  checked={checked}
                  mixed={false}
                  label={`Inclure ${account.name}`}
                  onChange={() => {
                    if (!disabled && !scanning) toggleAccount(account);
                  }}
                />
                <ProviderMark provider={account.provider} size="sm" />
                <div className="settings-row__text">
                  <div className="settings-row__label">
                    {account.name}
                    <span className="badge" style={{ marginLeft: 8 }}>
                      {PROVIDERS[account.provider].name}
                    </span>
                  </div>
                  <div className="settings-row__desc">
                    {account.email}
                    {account.quotaBytes
                      ? ` · ${formatBytes(account.usedBytes)} utilisés sur ${formatBytes(account.quotaBytes)}`
                      : ''}
                  </div>
                </div>
                <div className="settings-row__control">
                  {disabled ? (
                    <span className="badge badge--danger">Session expirée</span>
                  ) : (
                    <span className="badge badge--ok">Connecté</span>
                  )}
                </div>
              </div>
            );
          })
        )}

        <div className="settings-row">
          <div className="settings-row__text">
            <div className="settings-row__label">Contenu de l’inventaire</div>
            <div className="settings-row__desc">
              Les dossiers donnent l’arborescence ; les fichiers donnent les tailles et
              dates. Les éléments « Partagés avec moi » de Google Drive ne sont pas
              inclus : ils n’appartiennent à aucun dossier de vos comptes.
            </div>
          </div>
          <div className="settings-row__control" style={{ gap: 16 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Checkbox
                checked={includeFolders}
                mixed={false}
                label="Inclure les dossiers"
                onChange={() => !scanning && setIncludeFolders((value) => !value)}
              />
              Dossiers
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Checkbox
                checked={includeFiles}
                mixed={false}
                label="Inclure les fichiers"
                onChange={() => !scanning && setIncludeFiles((value) => !value)}
              />
              Fichiers
            </label>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-row__text">
            <div className="settings-row__desc">
              Le parcours peut durer plusieurs minutes sur un gros compte. Un dossier
              illisible est signalé dans le résultat et n’interrompt pas l’inventaire.
            </div>
          </div>
          <div className="settings-row__control">
            {scanning ? (
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => {
                  cancelRef.current = true;
                }}
              >
                <Square size={13} />
                Arrêter
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--primary"
                disabled={!desktop || !eligible.length || selectedIds.size === 0}
                onClick={() => void startScan()}
              >
                <Play size={14} />
                Lancer l’inventaire
              </button>
            )}
          </div>
        </div>
      </section>

      {scanning || progress ? (
        <section className="panel" style={{ padding: 16 }} aria-live="polite">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Loader2 size={15} className="spin" />
            <b>Lecture des métadonnées…</b>
            {progress ? (
              <span style={{ color: 'var(--text-3)' }}>
                Compte {progress.accountIndex + 1}/{progress.accountCount} ·{' '}
                {progress.providerName} · {progress.accountName}
              </span>
            ) : null}
          </div>
          {progress ? (
            <p style={{ marginTop: 8, color: 'var(--text-3)', fontSize: 13 }}>
              Dossier en cours : <span className="tnum">{progress.currentPath}</span> ·{' '}
              {formatDecimal(progress.foldersRead)} dossier(s) lu(s) ·{' '}
              {formatDecimal(progress.entriesFound)} ligne(s) ·{' '}
              {formatDecimal(progress.errors)} erreur(s)
            </p>
          ) : null}
          <div className="update-bar" style={{ maxWidth: 'none', marginTop: 12 }}>
            <span className="update-bar__fill update-bar__fill--indeterminee" />
          </div>
        </section>
      ) : null}

      {entries && generatedAt ? (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">
              Résultat
              <span className="section-title__count">
                {generatedAt.toLocaleString('fr-FR')}
              </span>
            </h2>
          </div>

          {wasCancelled ? (
            <div className="callout callout--warn" style={{ marginBottom: 12 }}>
              <TriangleAlert size={14} />
              <span>
                Inventaire interrompu par vous : ce résultat est <b>partiel</b>. Il peut
                être exporté tel quel, ou relancé pour un inventaire complet.
              </span>
            </div>
          ) : null}

          <div className="inventory-stats">
            <div className="inventory-stat">
              <b>{formatDecimal(summaries.length)}</b>
              <span>compte(s)</span>
            </div>
            <div className="inventory-stat">
              <b>{formatDecimal(totals.folders)}</b>
              <span>dossier(s)</span>
            </div>
            <div className="inventory-stat">
              <b>{formatDecimal(totals.files)}</b>
              <span>fichier(s)</span>
            </div>
            <div className="inventory-stat">
              <b>{formatBytes(totals.bytes)}</b>
              <span>taille connue</span>
            </div>
            <div className="inventory-stat">
              <b>{formatDecimal(totals.errors)}</b>
              <span>erreur(s)</span>
            </div>
          </div>

          <div className="panel inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Cloud</th>
                  <th>Compte</th>
                  <th className="num">Dossiers</th>
                  <th className="num">Fichiers</th>
                  <th className="num">Taille connue</th>
                  <th className="num">Erreurs</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((item) => (
                  <tr key={`${item.provider}-${item.accountEmail}-${item.accountName}`}>
                    <td>{item.providerName}</td>
                    <td>
                      {item.accountName}
                      {item.accountEmail && item.accountEmail !== item.accountName ? (
                        <small style={{ display: 'block', color: 'var(--text-4)' }}>
                          {item.accountEmail}
                        </small>
                      ) : null}
                    </td>
                    <td className="num">{formatDecimal(item.folders)}</td>
                    <td className="num">{formatDecimal(item.files)}</td>
                    <td className="num">{formatBytes(item.bytes)}</td>
                    <td className="num">
                      {item.errors ? (
                        <span style={{ color: 'var(--danger)' }}>{formatDecimal(item.errors)}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {errorRows.length ? (
            <div className="callout callout--warn" style={{ marginTop: 12 }}>
              <TriangleAlert size={14} />
              <span>
                <b>{formatDecimal(errorRows.length)} élément(s) n’ont pas pu être lus</b>{' '}
                (ils figurent dans l’export, avec le motif) :{' '}
                {errorRows
                  .slice(0, 3)
                  .map((entry) => `${entry.providerName} · ${entry.path}`)
                  .join(' ; ')}
                {errorRows.length > 3 ? '…' : ''}
              </span>
            </div>
          ) : null}

          <div className="panel" style={{ padding: 16, marginTop: 12 }}>
            <p style={{ fontWeight: 600, marginBottom: 6 }}>Que faire des fichiers obtenus ?</p>
            <ul style={{ color: 'var(--text-3)', fontSize: 13, lineHeight: 1.65 }}>
              <li>
                <Check size={12} style={{ verticalAlign: -1, marginRight: 5 }} />
                <b>CSV</b> : s’ouvre directement dans Excel ou LibreOffice ; dans Word,
                Insertion → Tableau → « Convertir le texte en tableau » (séparateur
                point-virgule).
              </li>
              <li>
                <Check size={12} style={{ verticalAlign: -1, marginRight: 5 }} />
                <b>Rapport HTML</b> : ouvrez-le dans le navigateur puis Imprimer →
                « Enregistrer au format PDF » ; ou ouvrez-le dans Word puis
                « Enregistrer sous » → <b>Document Word (.docx)</b>.
              </li>
            </ul>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                disabled={saving !== null}
                onClick={() => void save('csv')}
              >
                <FileSpreadsheet size={14} />
                Télécharger le CSV
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={saving !== null}
                onClick={() => void save('html')}
              >
                <FileText size={14} />
                Télécharger le rapport HTML
              </button>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
