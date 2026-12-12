import { useState } from 'react';
import { getBridge, type TDriveDiagnostic } from '../lib/bridge';
import { TDriveLocalTest } from './TDriveLocalTest';

/** Diagnostic et essai local expérimental, avec confirmation séparée. */
export function TDriveDiagnosticPanel() {
  const [result, setResult] = useState<TDriveDiagnostic | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inspect = async () => {
    const diagnostic = getBridge()?.tdriveDiagnostic;
    if (!diagnostic || busy) return;
    setBusy(true); setError('');
    try {
      const next = await diagnostic();
      if (next) setResult(next);
    } catch {
      setError('Diagnostic impossible. Aucun transfert n’a été lancé.');
    } finally { setBusy(false); }
  };
  return (
    <section className="settings-group">
      <div className="settings-group__head"><span className="settings-group__title">TDrive — diagnostic expérimental</span></div>
      <div className="settings-row">
        <div className="settings-row__text">
          <div className="settings-row__label">Vérifier la CLI TDrive</div>
          <div className="settings-row__desc">Choisissez le fichier tdrive.exe de la CLI officielle v2.4.0, extrait séparément. La vérification exécute ce fichier : choisissez uniquement une source fiable. Aucun transfert ni connexion n’est lancé.</div>
        </div>
        <div className="settings-row__control"><button className="btn btn--sm" type="button" onClick={() => void inspect()} disabled={busy || !getBridge()?.tdriveDiagnostic}>{busy ? 'Vérification…' : 'Choisir et vérifier'}</button></div>
      </div>
      <TDriveLocalTest />
      {error ? <div className="settings-row" role="alert">{error}</div> : null}
      {result ? <div className="settings-row" role="status"><div className="settings-row__text">
        <div className="settings-row__label">{result.cli === 'compatible' ? `CLI reconnue : ${result.version}` : result.cli === 'incompatible' ? 'CLI non compatible avec ce prototype' : 'CLI non reconnue ou inaccessible'}</div>
        <div className="settings-row__desc">
          {result.cli === 'compatible' ? (result.daemon === 'responding' ? `Service CLI existant : répond. Lecteur actif : ${result.driveSelected ? 'oui' : 'non'}. Coffre : ${{ unavailable: 'indisponible', 'not-configured': 'non configuré', locked: 'verrouillé', unlocked: 'déverrouillé', unknown: 'inconnu' }[result.vault]}.` : 'Service CLI existant : non joignable. Ce résultat ne prouve pas que la CLI est mal configurée.') : 'Sélectionnez la CLI officielle v2.4.0, et non l’application graphique.'}
          {' '}Connexion Telegram et état de la fenêtre TDrive : non vérifiés. Aucun service n’a été démarré.
        </div>
      </div></div> : null}
    </section>
  );
}
