import { useEffect, useState } from 'react';
import { getBridge, type TDriveTestReply, type TDriveTestState } from '../lib/bridge';

/** Essai d'un unique fichier local ; la confirmation finale est native. */
export function TDriveLocalTest() {
  const [state, setState] = useState<TDriveTestState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const bridge = getBridge()?.tdriveTest;
  useEffect(() => {
    let active = true;
    if (bridge) void bridge.state().then((value) => { if (active) setState(value); }).catch(() => { if (active) setMessage('État de l’essai indisponible.'); });
    return () => { active = false; };
  }, [bridge]);
  const run = async (action: () => Promise<TDriveTestReply>, pending: string) => {
    if (busy) return;
    setBusy(true); setMessage(pending);
    try {
      const reply = await action();
      setState(reply.state);
      const result = reply.outcome;
      if (!result) setMessage(reply.message ?? '');
      else if (result.status === 'confirmed-metadata') setMessage('TDrive a confirmé un fichier du nom et de la taille attendus. Le contenu n’a pas été comparé. Le fichier original reste sur le PC.');
      else if (result.status === 'indeterminate') setMessage('Résultat indéterminé : le fichier peut déjà être arrivé ou être encore en cours. Ne relancez pas. Vérifiez la destination avant toute autre action.');
      else if (result.reason === 'destination-conflict') setMessage('Un élément de ce nom existe déjà : aucun envoi n’a été lancé. Choisissez un autre dossier ou fichier.');
      else if (result.reason === 'invalid-source') setMessage('Fichier local inaccessible ou modifié : aucun envoi n’a été lancé.');
      else setMessage('Envoi bloqué avant son lancement : vérifiez le lecteur, le service et le journal de l’essai.');
    } catch {
      setMessage('Opération interrompue. Si un envoi avait commencé, son résultat est indéterminé : ne relancez pas et vérifiez la destination.');
    } finally { setBusy(false); }
  };
  const active = state?.service === 'owned';
  const canSend = Boolean(active && state?.selectedDrive && state.file && state.journal.status === 'empty');
  if (!bridge) return null;
  return <>
    <div className="settings-row"><div className="settings-row__text">
      <div className="settings-row__label">Essai expérimental : un fichier local</div>
      <div className="settings-row__desc">Fermez TDrive graphique avant de préparer l’essai. La CLI démarrera un service ; arrêtez-le avec le bouton Terminer avant de rouvrir TDrive. Après une fermeture inattendue de BOITIER, le service peut rester actif : demandez de l’aide avant de recommencer. Choisissez un fichier sans importance de 10 Mio maximum. Aucun envoi sans confirmation finale. Un journal local conserve le nom, la destination et l’identifiant du lecteur pour éviter une relance involontaire.</div>
    </div><div className="settings-row__control">
      {!active ? <button className="btn btn--sm" disabled={busy || !state} onClick={() => void run(bridge.start, 'Démarrage du service…')}>Préparer l’essai</button>
        : <button className="btn btn--sm" disabled={busy} onClick={() => void run(bridge.stop, 'Arrêt du service…')}>Terminer et arrêter le service</button>}
    </div></div>
    {state?.journal.status === 'indeterminate' ? <div className="settings-row" role="alert"><div className="settings-row__desc">Un essai précédent a un résultat indéterminé{state.journal.target ? ` : ${state.journal.target.name} dans ${state.journal.target.folder}` : ''}. Ne relancez pas : vérifiez le lecteur TDrive. Le journal bloque tout nouvel essai.</div></div> : null}
    {state?.journal.status === 'confirmed-metadata' ? <div className="settings-row"><div className="settings-row__desc">Cet essai unique a déjà été confirmé par ses métadonnées. Le contenu n’a pas été comparé ; aucun nouvel essai n’est autorisé par ce prototype.</div></div> : null}
    {active ? <>
      <div className="settings-row"><div className="settings-row__text"><div className="settings-row__label">Lecteur TDrive</div><div className="settings-row__desc">Une liste vide ne prouve pas que la session Telegram est connectée.</div></div><div className="settings-row__control">
        <button className="btn btn--sm" disabled={busy} onClick={() => void run(bridge.refresh, 'Lecture des lecteurs…')}>Actualiser</button>
        {state.drives.map((drive) => <button className="btn btn--sm" key={drive.id} disabled={busy} onClick={() => void run(() => bridge.drive(drive.id), 'Lecture du lecteur…')}>{drive.id === state.selectedDrive ? '✓ ' : ''}{drive.title}</button>)}
      </div></div>
      {state.selectedDrive ? <div className="settings-row"><div className="settings-row__text"><div className="settings-row__label">Dossier de destination : {state.folder}</div><div className="settings-row__desc">Choisissez un dossier existant. Une collision détectée avant l’envoi bloque l’essai ; évitez toute modification simultanée de ce dossier.</div></div><div className="settings-row__control">
        {state.folder !== '/' ? <button className="btn btn--sm" disabled={busy} onClick={() => void run(bridge.up, 'Lecture du dossier parent…')}>Dossier parent</button> : null}
        {state.folders.map((folder) => <button className="btn btn--sm" key={folder.path} disabled={busy} onClick={() => void run(() => bridge.folder(folder.path), 'Lecture du dossier…')}>{folder.name}</button>)}
      </div></div> : null}
      <div className="settings-row"><div className="settings-row__text"><div className="settings-row__label">Fichier pour cet essai</div><div className="settings-row__desc">{state.file ? `${state.file.name} — ${state.file.size} octets` : 'Aucun fichier choisi.'}</div></div><div className="settings-row__control">
        <button className="btn btn--sm" disabled={busy} onClick={() => void run(bridge.file, 'Choix du fichier…')}>Choisir le fichier</button>
        <button className="btn btn--sm" disabled={busy || !canSend} onClick={() => void run(bridge.send, 'Envoi ou vérification en cours ; ne fermez pas BOITIER…')}>Vérifier et confirmer l’envoi</button>
      </div></div>
    </> : null}
    {message ? <div className="settings-row" role="status"><div className="settings-row__desc">{message}</div></div> : null}
  </>;
}
