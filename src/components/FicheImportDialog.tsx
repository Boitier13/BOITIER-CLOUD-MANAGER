import { useEffect, useState } from 'react';
import { Check, Clock, FileUp, RefreshCw, Trash2, TriangleAlert, X } from 'lucide-react';
import type { Account } from '../data/catalog';
import { useStore } from '../store';
import { getBridge, type FicheLigne } from '../lib/bridge';
import { syncGoogleAccounts } from '../lib/google';
import { toMegaAccount } from '../hooks/useMega';
import { toAccount as toShadowAccount } from '../hooks/useShadow';
import { toAccount as toTeraBoxAccount } from '../hooks/useTeraBox';
import { toAccount as toTelegramAccount } from '../hooks/useTelegram';
import { Modal } from './Modal';
import { TelegramDialog } from './TelegramDialog';
import { useToast } from './toast';

type Phase = 'choix' | 'confirmation' | 'import' | 'telegram' | 'rapport';

const LIBELLES: Record<FicheLigne['fournisseur'], string> = {
  mega: 'MEGA',
  terabox: 'TeraBox',
  shadow: 'Shadow Drive',
  google: 'Google Drive',
  telegram: 'Telegram',
};

const ORDRE: FicheLigne['fournisseur'][] = ['mega', 'shadow', 'google', 'terabox', 'telegram'];

function Statut({ statut }: { statut: FicheLigne['statut'] }) {
  if (statut === 'ok') return <Check size={13} className="fiche-statut fiche-statut--ok" />;
  if (statut === 'echec') return <X size={13} className="fiche-statut fiche-statut--echec" />;
  if (statut === 'encours')
    return <RefreshCw size={13} className="fiche-statut fiche-statut--encours spin" />;
  return <Clock size={13} className="fiche-statut fiche-statut--attente" />;
}

/**
 * Import d'une fiche de comptes (`fiche-comptes*.json`) : choix, contrôle,
 * connexion en rafale avec rapport ligne à ligne, puis suppression proposée.
 *
 * Telegram reste interactif (code par numéro) : ses lignes ouvrent le
 * dialogue de connexion habituel, numéro prédéfini par la fiche.
 */
export function FicheImportDialog({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('choix');
  const [chemin, setChemin] = useState('');
  const [lignes, setLignes] = useState<FicheLigne[]>([]);
  const [erreur, setErreur] = useState('');
  const [telegramApi, setTelegramApi] = useState<{ apiId?: string; apiHash?: string }>({});
  const [telegramIndex, setTelegramIndex] = useState(0);
  const [suppression, setSuppression] = useState<'pas' | 'encours' | 'fait' | 'echec'>('pas');

  const telegramLignes = lignes.filter((ligne) => ligne.fournisseur === 'telegram');
  const enCours = phase === 'import' || phase === 'telegram';
  // Pendant l'import, la fenêtre reste ouverte : fermer au milieu
  // laisserait un rapport inachevé.
  const fermer = (): void => {
    if (!enCours) onClose();
  };

  const majLigne = (
    id: string,
    statut: FicheLigne['statut'],
    detail?: string,
  ): void => {
    setLignes((courantes) =>
      courantes.map((ligne) =>
        ligne.id === id
          ? { ...ligne, statut, ...(detail !== undefined ? { detail } : {}) }
          : ligne,
      ),
    );
  };

  // Les changements de statut du processus principal arrivent en direct.
  useEffect(() => {
    const bridge = getBridge();
    if (!bridge?.fiche || phase !== 'import') return;
    const stop = bridge.fiche.onLigne((ligne) =>
      setLignes((courantes) =>
        courantes.map((existante) => (existante.id === ligne.id ? ligne : existante)),
      ),
    );
    return stop;
  }, [phase]);

  /**
   * Après l'import, les comptes créés côté processus principal doivent
   * apparaître à l'écran : on relit chaque coffre et on synchronise Google.
   */
  const rafraichirComptes = async (): Promise<void> => {
    const bridge = getBridge();
    if (!bridge) return;
    const lot: Account[] = [];
    try {
      if (bridge.mega) {
        const comptes = await bridge.mega.accounts();
        lot.push(
          ...comptes.map((info) =>
            toMegaAccount(
              info,
              state.accounts.find(
                (a) => a.provider === 'mega' && a.megaId === info.accountId,
              ),
            ),
          ),
        );
      }
      if (bridge.shadow) {
        const comptes = await bridge.shadow.accounts();
        lot.push(
          ...comptes.map((info) =>
            toShadowAccount(
              info,
              state.accounts.find(
                (a) => a.provider === 'shadow' && a.shadowId === info.accountId,
              ),
            ),
          ),
        );
      }
      if (bridge.terabox) {
        const comptes = await bridge.terabox.accounts();
        lot.push(
          ...comptes.map((info) =>
            toTeraBoxAccount(
              info,
              state.accounts.find(
                (a) => a.provider === 'terabox' && a.teraboxId === info.accountId,
              ),
            ),
          ),
        );
      }
      if (bridge.telegram) {
        const comptes = await bridge.telegram.accounts();
        lot.push(
          ...comptes.map((info) =>
            toTelegramAccount(
              info,
              state.accounts.find(
                (a) => a.provider === 'telegram' && a.telegramId === info.accountId,
              ),
            ),
          ),
        );
      }
    } catch {
      /* un service indisponible ne gâche pas l'import des autres */
    }
    if (lot.length) dispatch({ type: 'account/addMany', accounts: lot });
    try {
      await syncGoogleAccounts(state.accounts, dispatch);
    } catch {
      /* Google hors pont (navigation dans un navigateur) */
    }
  };

  const choisir = async (): Promise<void> => {
    const bridge = getBridge();
    if (!bridge?.fiche) {
      setErreur('La fiche s’importe depuis l’application Windows.');
      return;
    }
    setErreur('');
    const resultat = await bridge.fiche.choisir();
    if ('erreur' in resultat) {
      setErreur(resultat.erreur);
      return;
    }
    if ('chemin' in resultat) {
      setChemin(resultat.chemin);
      setLignes(resultat.lignes);
      setTelegramApi(resultat.telegramApi);
      setPhase('confirmation');
    }
    // annulé : on reste sur l'étape de choix
  };

  const lancer = async (): Promise<void> => {
    const bridge = getBridge();
    if (!bridge?.fiche) return;
    setErreur('');
    setPhase('import');
    try {
      const resultat = await bridge.fiche.importer();
      if (resultat.erreur) {
        setErreur(resultat.erreur);
        setPhase('confirmation');
        return;
      }
      const finales = resultat.lignes ?? [];
      setLignes(finales);
      if (finales.some((ligne) => ligne.fournisseur === 'telegram')) {
        setTelegramIndex(0);
        setPhase('telegram');
      } else {
        setPhase('rapport');
        void rafraichirComptes();
      }
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : 'Import impossible.');
      setPhase('confirmation');
    }
  };

  const avancerTelegram = (): void => {
    if (telegramIndex + 1 >= telegramLignes.length) {
      setPhase('rapport');
      void rafraichirComptes();
    } else {
      setTelegramIndex((index) => index + 1);
    }
  };

  const supprimerLaFiche = async (): Promise<void> => {
    const bridge = getBridge();
    if (!bridge?.fiche) return;
    setSuppression('encours');
    const ok = await bridge.fiche.supprimer();
    setSuppression(ok ? 'fait' : 'echec');
    if (ok) toast.push('Fiche supprimée du disque', 'ok');
  };

  const totaux = ORDRE.map((fournisseur) => ({
    fournisseur,
    nombre: lignes.filter((ligne) => ligne.fournisseur === fournisseur).length,
  })).filter((total) => total.nombre > 0);
  const reussis = lignes.filter((ligne) => ligne.statut === 'ok').length;
  const echecs = lignes.filter((ligne) => ligne.statut === 'echec').length;
  const nomFichier = chemin.split(/[\\/]/).pop() ?? chemin;
  const telegramActif = phase === 'telegram' ? telegramLignes[telegramIndex] : null;

  const liste = (
    <div className="fiche-lignes">
      {lignes.map((ligne) => (
        <div key={ligne.id} className="fiche-ligne">
          <Statut statut={ligne.statut} />
          <span className="fiche-ligne__fournisseur">{LIBELLES[ligne.fournisseur]}</span>
          <span className="fiche-ligne__libelle">{ligne.libelle}</span>
          {ligne.detail ? (
            <span className="fiche-ligne__detail">{ligne.detail}</span>
          ) : null}
        </div>
      ))}
    </div>
  );

  const rappel = (
    <div className="callout callout--warn">
      <TriangleAlert size={13} />
      <span>
        Les mots de passe servent une seule fois : l’application n’en garde que des
        sessions chiffrées par Windows. Supprimez la fiche une fois l’import terminé —
        jamais dans un dossier synchronisé (OneDrive, Dropbox…).
      </span>
    </div>
  );

  return (
    <>
      <Modal
        title={
          phase === 'confirmation'
            ? 'Contrôler la fiche'
            : phase === 'rapport'
              ? 'Rapport d’import'
              : 'Importer une fiche de comptes'
        }
        description={
          phase === 'choix'
            ? 'Le fichier fiche-comptes.json liste les comptes à connecter en rafale.'
            : phase === 'confirmation'
              ? `${nomFichier} · ${lignes.length} compte${lignes.length > 1 ? 's' : ''} à connecter`
              : undefined
        }
        icon={<FileUp size={15} />}
        onClose={fermer}
        footer={
          phase === 'choix' ? (
            <>
              <button type="button" className="btn btn--ghost" onClick={fermer}>
                Fermer
              </button>
              <button
                type="button"
                className="btn btn--primary"
                data-autofocus
                onClick={() => void choisir()}
              >
                Choisir la fiche…
              </button>
            </>
          ) : phase === 'confirmation' ? (
            <>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setPhase('choix');
                  setErreur('');
                }}
              >
                Retour
              </button>
              <button
                type="button"
                className="btn btn--primary"
                data-autofocus
                onClick={() => void lancer()}
              >
                Lancer l’import
              </button>
            </>
          ) : phase === 'rapport' ? (
            <>
              <button
                type="button"
                className={`btn ${suppression === 'fait' ? 'btn--ghost' : 'btn--danger'}`}
                disabled={suppression === 'encours' || suppression === 'fait'}
                onClick={() => void supprimerLaFiche()}
              >
                <Trash2 size={12} />
                {suppression === 'encours'
                  ? 'Suppression…'
                  : suppression === 'fait'
                    ? 'Fiche supprimée'
                    : suppression === 'echec'
                      ? 'Réessayer la suppression'
                      : 'Supprimer la fiche'}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                data-autofocus
                onClick={onClose}
              >
                Fermer
              </button>
            </>
          ) : null
        }
      >
        {phase === 'choix' ? (
          <div className="fiche-choix">
            <p className="fiche-choix__texte">
              Le fichier est lu et contrôlé avant toute connexion : champs manquants,
              version, adresses. Rien n’est modifié tant que vous n’avez pas lancé
              l’import.
            </p>
            {erreur ? (
              <div className="callout callout--danger">
                <X size={13} />
                <span>{erreur}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        {phase === 'confirmation' ? (
          <div className="fiche-choix">
            <div className="fiche-totaux">
              {totaux.map((total) => (
                <div key={total.fournisseur} className="fiche-totaux__ligne">
                  <span>{LIBELLES[total.fournisseur]}</span>
                  <span>{total.nombre}</span>
                </div>
              ))}
            </div>
            {rappel}
            {erreur ? (
              <div className="callout callout--danger">
                <X size={13} />
                <span>{erreur}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        {phase === 'import' || phase === 'telegram' || phase === 'rapport'
          ? liste
          : null}

        {phase === 'telegram' ? (
          <div className="fiche-choix__texte" style={{ marginTop: 10 }}>
            Telegram : saisissez le code reçu pour le numéro affiché — un compte à la
            fois.
          </div>
        ) : null}

        {phase === 'rapport' ? (
          <div className="fiche-choix" style={{ marginTop: 12 }}>
            <div
              className={`callout ${echecs ? 'callout--warn' : 'callout--ok'}`}
            >
              {echecs ? <TriangleAlert size={13} /> : <Check size={13} />}
              <span>
                {reussis} compte{reussis > 1 ? 's' : ''} connecté
                {reussis > 1 ? 's' : ''}
                {echecs ? ` · ${echecs} en échec (raison indiquée ci-dessus)` : ''}
                {suppression === 'echec'
                  ? ' · la suppression de la fiche a échoué, supprimez-la à la main'
                  : ''}
              </span>
            </div>
          </div>
        ) : null}
      </Modal>

      {telegramActif ? (
        <TelegramDialog
          key={telegramActif.id}
          fiche={{
            apiId: telegramApi.apiId,
            apiHash: telegramApi.apiHash,
            telephone: telegramActif.libelle,
          }}
          onClose={() => {
            majLigne(telegramActif.id, 'echec', 'connexion interrompue');
            avancerTelegram();
          }}
          onConnected={() => {
            majLigne(telegramActif.id, 'ok', 'session enregistrée (chiffrée)');
            avancerTelegram();
          }}
        />
      ) : null}
    </>
  );
}
