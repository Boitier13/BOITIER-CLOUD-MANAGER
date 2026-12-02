import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  FolderTree,
  ListChecks,
  Loader2,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { PROVIDERS, type Account } from '../data/catalog';
import { useStore } from '../store';
import { Checkbox } from './explorer/Bits';
import { ProviderMark } from '../components/visuals';
import { useToast } from '../components/toast';
import { getBridge, isDesktop } from '../lib/bridge';
import { isRealAccount, realAccountId } from '../lib/google';
import { inspectAccountFile, trashAccountFile } from '../lib/cloud';
import { formatBytes, formatDate, formatDecimal } from '../lib/format';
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
import { Modal } from '../components/Modal';
import {
  buildDuplicatePlan,
  type DuplicateCandidate,
} from '../lib/duplicates';
import {
  duplicateCleanupReportToCsv,
  executeDuplicateCleanup,
  type DuplicateCleanupProgress,
  type DuplicateCleanupResult,
} from '../lib/duplicateCleanup';
import {
  duplicatePlanFileName,
  duplicatePlanToCsv,
  duplicatePlanToHtml,
} from '../lib/duplicatePlanFormat';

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
 *
 * Après un inventaire complet, l'écran propose aussi un nettoyage des
 * doublons probables : un exemplaire est conservé selon la priorité
 * TeraBox → Shadow Drive → Google Drive → MEGA, et les copies choisies sont
 * mises à la corbeille une par une, après relecture de leurs métadonnées.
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

  /* Nettoyage des doublons : sélection, exécution et rapport. */
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [cleanupResults, setCleanupResults] = useState<DuplicateCleanupResult[]>([]);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const [cleanupProgress, setCleanupProgress] = useState<DuplicateCleanupProgress | null>(null);
  const [cleanupCancelled, setCleanupCancelled] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState(false);
  const [visibleGroups, setVisibleGroups] = useState(100);
  const [savingPlan, setSavingPlan] = useState<'csv' | 'html' | null>(null);
  const [savingCleanupReport, setSavingCleanupReport] = useState(false);
  const cleanupCancelRef = useRef(false);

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

  const duplicatePlan = useMemo(
    () => (entries ? buildDuplicatePlan(entries) : null),
    [entries],
  );
  const cleanupByCandidate = useMemo(
    () => new Map(cleanupResults.map((result) => [result.candidateId, result])),
    [cleanupResults],
  );
  /** Retrouve le candidat d'une copie affichée sans recherche répétée dans le plan. */
  const candidateByEntry = useMemo(
    () =>
      new Map(
        (duplicatePlan?.candidates ?? []).map((item) => [item.candidate, item] as const),
      ),
    [duplicatePlan],
  );
  const selectedCandidates = useMemo(
    () =>
      (duplicatePlan?.candidates ?? []).filter(
        (item) =>
          selectedCandidateIds.has(item.id) &&
          cleanupByCandidate.get(item.id)?.status !== 'trashed',
      ),
    [duplicatePlan, selectedCandidateIds, cleanupByCandidate],
  );
  const selectedBytes = useMemo(
    () => selectedCandidates.reduce((total, item) => total + item.candidate.size, 0),
    [selectedCandidates],
  );
  const cleanupCounts = useMemo(
    () => ({
      trashed: cleanupResults.filter((result) => result.status === 'trashed').length,
      skipped: cleanupResults.filter((result) => result.status === 'skipped').length,
      errors: cleanupResults.filter((result) => result.status === 'error').length,
      bytes: cleanupResults
        .filter((result) => result.status === 'trashed')
        .reduce((total, result) => total + result.candidate.size, 0),
    }),
    [cleanupResults],
  );
  const selectedByProvider = useMemo(() => {
    const counts = new Map<
      string,
      { provider: string; name: string; count: number; bytes: number }
    >();
    for (const item of selectedCandidates) {
      const current = counts.get(item.candidate.provider) ?? {
        provider: item.candidate.provider,
        name: item.candidate.providerName,
        count: 0,
        bytes: 0,
      };
      current.count += 1;
      current.bytes += item.candidate.size;
      counts.set(item.candidate.provider, current);
    }
    return [...counts.values()];
  }, [selectedCandidates]);

  const toggleAccount = (account: Account) => {
    const next = new Set(selectedIds);
    if (next.has(account.id)) next.delete(account.id);
    else next.add(account.id);
    setSelected([...next]);
  };

  const selectCandidateBatch = (count: number | 'all') => {
    if (!duplicatePlan || cleanupRunning) return;
    const available = duplicatePlan.candidates.filter(
      (item) => cleanupByCandidate.get(item.id)?.status !== 'trashed',
    );
    const chosen = count === 'all' ? available : available.slice(0, count);
    setSelectedCandidateIds(new Set(chosen.map((item) => item.id)));
  };

  const toggleCandidate = (item: DuplicateCandidate) => {
    if (cleanupRunning || cleanupByCandidate.get(item.id)?.status === 'trashed') return;
    setSelectedCandidateIds((current) => {
      const next = new Set(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const runCleanup = async () => {
    if (!selectedCandidates.length || cleanupRunning || wasCancelled) return;
    setConfirmCleanup(false);
    cleanupCancelRef.current = false;
    setCleanupRunning(true);
    setCleanupProgress(null);
    setCleanupCancelled(false);
    try {
      const outcome = await executeDuplicateCleanup(selectedCandidates, {
        inspect: inspectAccountFile,
        trash: trashAccountFile,
        shouldCancel: () => cleanupCancelRef.current,
        onProgress: (progress) => {
          setCleanupProgress(progress);
          if (progress.result) {
            const result = progress.result;
            setCleanupResults((current) => {
              const merged = new Map(
                current.map((item) => [item.candidateId, item]),
              );
              merged.set(result.candidateId, result);
              return [...merged.values()];
            });
          }
        },
      });
      setCleanupResults((current) => {
        const merged = new Map(current.map((result) => [result.candidateId, result]));
        for (const result of outcome.results) merged.set(result.candidateId, result);
        return [...merged.values()];
      });
      const trashed = new Set(
        outcome.results
          .filter((result) => result.status === 'trashed')
          .map((result) => result.candidateId),
      );
      if (trashed.size) {
        setSelectedCandidateIds(
          (current) => new Set([...current].filter((id) => !trashed.has(id))),
        );
      }
      setCleanupCancelled(outcome.cancelled);
      const errors = outcome.results.filter((result) => result.status === 'error').length;
      const skipped = outcome.results.filter((result) => result.status === 'skipped').length;
      if (outcome.cancelled) {
        toast.push('Nettoyage arrêté : le rapport conserve le détail du lot', 'warn');
      } else if (errors || skipped) {
        toast.push(
          `Nettoyage terminé : ${formatDecimal(trashed.size)} à la corbeille, ${formatDecimal(skipped)} ignorée(s), ${formatDecimal(errors)} échec(s)`,
          'warn',
        );
      } else {
        toast.push(`${formatDecimal(trashed.size)} copie(s) mise(s) à la corbeille`, 'ok');
      }
    } catch (cause) {
      toast.push(
        cause instanceof Error ? cause.message : 'Le nettoyage des doublons a échoué',
        'error',
      );
    } finally {
      setCleanupRunning(false);
      setCleanupProgress(null);
    }
  };

  /**
   * Exporte le plan complet des doublons (pas seulement la sélection) dans un
   * document à relire avant toute suppression : HTML lisible ou CSV Excel.
   */
  const saveDuplicatePlan = async (format: 'csv' | 'html') => {
    if (!duplicatePlan || !duplicatePlan.candidateCount) return;
    setSavingPlan(format);
    try {
      const at = generatedAt ?? new Date();
      const options = { partial: wasCancelled };
      const content =
        format === 'csv'
          ? duplicatePlanToCsv(duplicatePlan, at, options)
          : duplicatePlanToHtml(duplicatePlan, at, options);
      const filename = duplicatePlanFileName(format, new Date());
      const bridge = getBridge();
      if (bridge?.saveInventoryFile) {
        const path = await bridge.saveInventoryFile(filename, content);
        if (path) toast.push(`Plan des doublons enregistré : ${path}`, 'ok');
      } else {
        downloadInBrowser(filename, content, format === 'csv' ? 'text/csv' : 'text/html');
        toast.push(`Plan des doublons téléchargé : ${filename}`, 'ok');
      }
    } catch (cause) {
      toast.push(
        cause instanceof Error ? cause.message : 'Enregistrement du plan impossible',
        'error',
      );
    } finally {
      setSavingPlan(null);
    }
  };

  const saveCleanupReport = async () => {
    if (!cleanupResults.length) return;
    setSavingCleanupReport(true);
    try {
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, '0');
      const filename =
        `rapport-nettoyage-doublons-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
        `-${pad(now.getHours())}${pad(now.getMinutes())}.csv`;
      const content = duplicateCleanupReportToCsv(cleanupResults, now);
      const bridge = getBridge();
      if (bridge?.saveInventoryFile) {
        const path = await bridge.saveInventoryFile(filename, content);
        if (path) toast.push(`Rapport de nettoyage enregistré : ${path}`, 'ok');
      } else {
        downloadInBrowser(filename, content, 'text/csv');
        toast.push(`Rapport téléchargé : ${filename}`, 'ok');
      }
    } catch (cause) {
      toast.push(
        cause instanceof Error ? cause.message : 'Enregistrement du rapport impossible',
        'error',
      );
    } finally {
      setSavingCleanupReport(false);
    }
  };

  const startScan = async () => {
    if (cleanupRunning) {
      toast.push('Arrêtez d’abord le nettoyage des doublons en cours', 'warn');
      return;
    }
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
    cleanupCancelRef.current = true;
    setScanning(true);
    setEntries(null);
    setWasCancelled(false);
    setProgress(null);
    setSelectedCandidateIds(new Set());
    setCleanupResults([]);
    setCleanupProgress(null);
    setCleanupCancelled(false);
    setVisibleGroups(100);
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
      if (!result.cancelled) {
        // Premier lot prudent par défaut : dix copies, pas davantage. Le plan
        // complet reste visible et peut être sélectionné ensuite.
        const plan = buildDuplicatePlan(result.entries);
        setSelectedCandidateIds(
          new Set(plan.candidates.slice(0, 10).map((item) => item.id)),
        );
      }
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
            métadonnées sont lues : <b>aucun fichier n’est téléchargé</b>. Après un
            inventaire complet, les doublons probables peuvent être envoyés à la
            corbeille par petits lots contrôlés.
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

          {duplicatePlan ? (
            <section className="settings-group duplicate-cleanup">
              <div className="settings-group__head">
                <ListChecks size={13} />
                <span className="settings-group__title">Nettoyage des doublons</span>
                <span className="badge">Corbeille uniquement</span>
              </div>

              <div style={{ padding: 16 }}>
                <p style={{ color: 'var(--text-3)', fontSize: 13, lineHeight: 1.6 }}>
                  Doublons <b>probables</b> : même nom normalisé et même taille exacte.
                  L’exemplaire conservé suit la priorité <b>TeraBox → Shadow Drive →
                  Google Drive → MEGA</b>, puis l’ordre de comptes que vous avez indiqué.
                  Avant chaque envoi à la corbeille, BCM relit la copie et l’exemplaire
                  conservé ; si le nom, la taille ou la date ont changé, la copie est
                  ignorée. BCM ne vide jamais les corbeilles.
                </p>

                {duplicatePlan.candidateCount > 0 ? (
                  <div className="duplicate-controls">
                    <span style={{ color: 'var(--text-3)', fontSize: 13 }}>
                      Pour décider à tête reposée, exportez d’abord ce plan dans un
                      document lisible (tous les groupes, pas seulement la sélection) :
                    </span>
                    <span style={{ flex: 1 }} />
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={savingPlan !== null}
                      onClick={() => void saveDuplicatePlan('csv')}
                    >
                      {savingPlan === 'csv' ? <Loader2 size={13} className="spin" /> : <FileSpreadsheet size={13} />}
                      Plan CSV (Excel)
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm btn--primary"
                      disabled={savingPlan !== null}
                      onClick={() => void saveDuplicatePlan('html')}
                    >
                      {savingPlan === 'html' ? <Loader2 size={13} className="spin" /> : <FileText size={13} />}
                      Plan lisible (HTML)
                    </button>
                  </div>
                ) : null}

                {wasCancelled ? (
                  <div className="callout callout--warn" style={{ marginTop: 12 }}>
                    <TriangleAlert size={14} />
                    <span>
                      Nettoyage désactivé sur un inventaire partiel : relancez un
                      inventaire complet avant de supprimer quoi que ce soit.
                    </span>
                  </div>
                ) : duplicatePlan.candidateCount === 0 ? (
                  <div className="callout" style={{ marginTop: 12 }}>
                    <CheckCircle2 size={14} />
                    <span>Aucun doublon probable exploitable dans cet inventaire.</span>
                  </div>
                ) : (
                  <>
                    <div className="inventory-stats" style={{ marginTop: 14 }}>
                      <div className="inventory-stat">
                        <b>{formatDecimal(duplicatePlan.groups.length)}</b>
                        <span>groupe(s)</span>
                      </div>
                      <div className="inventory-stat">
                        <b>{formatDecimal(duplicatePlan.candidateCount)}</b>
                        <span>copie(s) repérée(s)</span>
                      </div>
                      <div className="inventory-stat">
                        <b>{formatBytes(duplicatePlan.potentialBytes)}</b>
                        <span>gain potentiel</span>
                      </div>
                      <div className="inventory-stat">
                        <b>{formatDecimal(selectedCandidates.length)}</b>
                        <span>copie(s) sélectionnée(s)</span>
                      </div>
                      <div className="inventory-stat">
                        <b>{formatBytes(selectedBytes)}</b>
                        <span>lot sélectionné</span>
                      </div>
                    </div>

                    <div className="duplicate-controls">
                      <span style={{ color: 'var(--text-3)', fontSize: 13 }}>
                        Commencez par le lot de test de 10 copies, contrôlez les
                        corbeilles des clouds, puis continuez par lots.
                      </span>
                      <span style={{ flex: 1 }} />
                      <button type="button" className="btn btn--sm" disabled={cleanupRunning} onClick={() => selectCandidateBatch(10)}>
                        Test : 10
                      </button>
                      <button type="button" className="btn btn--sm" disabled={cleanupRunning} onClick={() => selectCandidateBatch(50)}>
                        Lot : 50
                      </button>
                      <button type="button" className="btn btn--sm" disabled={cleanupRunning} onClick={() => selectCandidateBatch('all')}>
                        Tout sélectionner
                      </button>
                      <button type="button" className="btn btn--sm btn--ghost" disabled={cleanupRunning} onClick={() => setSelectedCandidateIds(new Set())}>
                        Aucune
                      </button>
                      {cleanupRunning ? (
                        <button
                          type="button"
                          className="btn btn--danger"
                          onClick={() => { cleanupCancelRef.current = true; }}
                        >
                          <Square size={13} /> Arrêter
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--danger"
                          disabled={!selectedCandidates.length}
                          onClick={() => setConfirmCleanup(true)}
                        >
                          <Trash2 size={14} /> Mettre à la corbeille…
                        </button>
                      )}
                    </div>

                    {cleanupRunning || cleanupProgress ? (
                      <div className="duplicate-progress" aria-live="polite">
                        <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
                          {cleanupRunning ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
                          <b>
                            {cleanupProgress
                              ? `${formatDecimal(cleanupProgress.current)} / ${formatDecimal(cleanupProgress.total)} copie(s) traitée(s)`
                              : 'Nettoyage des doublons'}
                          </b>
                          {cleanupProgress ? (
                            <span style={{ color: 'var(--text-3)', minWidth: 0 }}>
                              {cleanupProgress.item.candidate.providerName} · {cleanupProgress.item.candidate.path}
                            </span>
                          ) : null}
                        </div>
                        <div className="update-bar" style={{ maxWidth: 'none', marginTop: 10 }}>
                          <span
                            className="update-bar__fill"
                            style={{
                              width: cleanupProgress?.total
                                ? `${Math.min(100, (cleanupProgress.current / cleanupProgress.total) * 100)}%`
                                : '0%',
                            }}
                          />
                        </div>
                      </div>
                    ) : null}

                    {cleanupCancelled ? (
                      <div className="callout callout--warn" style={{ marginTop: 12 }}>
                        <TriangleAlert size={14} />
                        <span>Nettoyage arrêté par vous : seules les copies déjà confirmées par les clouds sont à la corbeille.</span>
                      </div>
                    ) : null}

                    <div className="duplicate-groups">
                      {duplicatePlan.groups.slice(0, visibleGroups).map((group) => (
                        <div className="duplicate-group" key={group.id}>
                          <div className="duplicate-group__head">
                            <span className="badge">Groupe {group.id}</span>
                            <b title={group.name}>{group.name}</b>
                            <span>{formatBytes(group.size)} par fichier</span>
                            <span style={{ flex: 1 }} />
                            <span>{formatBytes(group.potentialBytes)} récupérables</span>
                          </div>

                          <div className="duplicate-entry duplicate-entry--keeper">
                            <span className="badge badge--ok"><ShieldCheck size={11} /> À garder</span>
                            <div className="duplicate-entry__main">
                              <span className="duplicate-entry__path" title={group.keeper.path}>{group.keeper.path}</span>
                              <span className="duplicate-entry__meta">
                                {group.keeper.providerName} · {group.keeper.accountName}
                                {group.keeper.accountEmail && group.keeper.accountEmail !== group.keeper.accountName ? ` · ${group.keeper.accountEmail}` : ''}
                                {group.keeper.modified ? ` · modifié le ${formatDate(group.keeper.modified)}` : ''}
                              </span>
                            </div>
                          </div>

                          {group.candidates.map((candidate) => {
                            const item = candidateByEntry.get(candidate);
                            if (!item) return null;
                            const result = cleanupByCandidate.get(item.id);
                            const trashed = result?.status === 'trashed';
                            return (
                              <div className="duplicate-entry" key={item.id}>
                                <Checkbox
                                  checked={selectedCandidateIds.has(item.id)}
                                  mixed={false}
                                  label={`Sélectionner ${candidate.path}`}
                                  onChange={() => toggleCandidate(item)}
                                />
                                <span className="badge badge--warn">À la corbeille</span>
                                <div className="duplicate-entry__main">
                                  <span className="duplicate-entry__path" title={candidate.path}>{candidate.path}</span>
                                  <span className="duplicate-entry__meta">
                                    {candidate.providerName} · {candidate.accountName}
                                    {candidate.accountEmail && candidate.accountEmail !== candidate.accountName ? ` · ${candidate.accountEmail}` : ''}
                                    {candidate.modified ? ` · modifié le ${formatDate(candidate.modified)}` : ''}
                                  </span>
                                  {result && result.status !== 'trashed' ? (
                                    <span className="duplicate-entry__message">{result.message}</span>
                                  ) : null}
                                </div>
                                {result ? (
                                  <span className={`badge ${trashed ? 'badge--ok' : result.status === 'skipped' ? 'badge--warn' : 'badge--danger'}`}>
                                    {trashed ? <CheckCircle2 size={11} /> : result.status === 'skipped' ? <TriangleAlert size={11} /> : <XCircle size={11} />}
                                    {trashed ? 'À la corbeille' : result.status === 'skipped' ? 'Ignorée' : 'Échec'}
                                  </span>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    {visibleGroups < duplicatePlan.groups.length ? (
                      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
                        <button type="button" className="btn" onClick={() => setVisibleGroups((value) => value + 100)}>
                          Afficher 100 groupes de plus ({formatDecimal(duplicatePlan.groups.length - visibleGroups)} restants)
                        </button>
                      </div>
                    ) : null}

                    {cleanupResults.length ? (
                      <div className="duplicate-results">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <b>Résultat du nettoyage</b>
                          <span className="badge badge--ok">{formatDecimal(cleanupCounts.trashed)} à la corbeille · {formatBytes(cleanupCounts.bytes)}</span>
                          <span className="badge badge--warn">{formatDecimal(cleanupCounts.skipped)} ignorée(s)</span>
                          <span className="badge badge--danger">{formatDecimal(cleanupCounts.errors)} échec(s)</span>
                          <span style={{ flex: 1 }} />
                          <button type="button" className="btn btn--sm" disabled={savingCleanupReport} onClick={() => void saveCleanupReport()}>
                            {savingCleanupReport ? <Loader2 size={13} className="spin" /> : <FileSpreadsheet size={13} />}
                            Rapport CSV
                          </button>
                        </div>
                        <p style={{ color: 'var(--text-3)', fontSize: 13, lineHeight: 1.55, marginTop: 8 }}>
                          Contrôlez les corbeilles des clouds concernés, puis relancez un
                          inventaire : les copies traitées ne doivent plus apparaître.
                          Ne videz les corbeilles qu’après ce contrôle.
                        </p>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </section>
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

      {confirmCleanup ? (
        <Modal
          title="Mettre ces copies à la corbeille ?"
          description="Chaque fichier sera relu chez son fournisseur juste avant l’opération. Si ses métadonnées ont changé, il sera ignoré."
          icon={<Trash2 size={16} />}
          onClose={() => setConfirmCleanup(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setConfirmCleanup(false)}>
                Annuler
              </button>
              <button type="button" className="btn btn--danger" onClick={() => void runCleanup()}>
                <Trash2 size={14} />
                Mettre {formatDecimal(selectedCandidates.length)} fichier(s) à la corbeille
              </button>
            </>
          }
        >
          <div className="folder-plan">
            <ShieldCheck size={16} />
            <span>
              <b>{formatDecimal(selectedCandidates.length)} copie(s)</b> ·{' '}
              {formatBytes(selectedBytes)} · corbeille uniquement, aucune suppression
              définitive et aucun vidage de corbeille par BCM.
            </span>
          </div>
          <div className="folder-plan__tree">
            {selectedByProvider.map((item) => (
              <div className="folder-plan__entry" key={item.provider}>
                {item.name} : {formatDecimal(item.count)} fichier(s) · {formatBytes(item.bytes)}
              </div>
            ))}
          </div>
          <div className="callout callout--warn">
            <TriangleAlert size={14} />
            <span>
              Les doublons sont probables (même nom normalisé et même taille), pas
              prouvés par le contenu.
              {selectedByProvider.some((item) => item.provider === 'gdrive') ? (
                <>
                  {' '}
                  Google Drive peut demander de reconnecter le compte pour autoriser
                  cette nouvelle action.
                </>
              ) : null}
              {selectedByProvider.some((item) => item.provider === 'shadow') ? (
                <>
                  {' '}
                  Shadow Drive : la suppression WebDAV rejoint la corbeille du
                  serveur uniquement si l’application « fichiers supprimés » y est
                  active — contrôlez cette corbeille juste après le lot de test,
                  avant tout lot suivant.
                </>
              ) : null}
              {selectedByProvider.some((item) => item.provider === 'terabox') ? (
                <>
                  {' '}
                  TeraBox utilise son interface Web non officielle et peut exiger
                  une vérification sur son site.
                </>
              ) : null}
            </span>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
