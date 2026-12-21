import { useEffect, useState } from 'react';
import { Hash, TriangleAlert } from 'lucide-react';
import { Modal } from './Modal';
import { getBridge, type TelegramChannelChoice } from '../lib/bridge';
import { messageLisible } from '../lib/errors';

interface TelegramChannelDialogProps {
  /** Identifiant côté fournisseur (`telegram-…`). */
  accountId: string;
  onClose: () => void;
  /** Appelé après le choix : titre du canal désormais lié. */
  onChosen: (titre: string) => void;
}

/**
 * Choix du canal Telegram lu par l'explorateur.
 *
 * À la première connexion, le compte est lié à un canal créé
 * automatiquement. Ce dialogue propose les canaux réels du compte — dont
 * ceux déjà remplis de fichiers — et bascule le coffre dessus ; l'index
 * mémoire est jeté côté service et l'écran se resynchronise.
 */
export function TelegramChannelDialog({
  accountId,
  onClose,
  onChosen,
}: TelegramChannelDialogProps) {
  const [canaux, setCanaux] = useState<TelegramChannelChoice[]>([]);
  const [courant, setCourant] = useState('');
  const [choisi, setChoisi] = useState('');
  const [erreur, setErreur] = useState('');
  const [pret, setPret] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let vivant = true;
    const pont = getBridge()?.telegram;
    if (!pont) {
      setErreur('Telegram est disponible dans l’application Windows.');
      return;
    }
    void Promise.all([pont.channels(accountId), pont.accounts()])
      .then(([liste, comptes]) => {
        if (!vivant) return;
        const titreCourant =
          comptes.find((info) => info.accountId === accountId)?.channelTitle ?? '';
        setCanaux(liste);
        setCourant(titreCourant);
        setChoisi(liste.find((canal) => canal.title === titreCourant)?.id ?? liste[0]?.id ?? '');
        setPret(true);
      })
      .catch((cause) => {
        if (vivant) {
          setErreur(messageLisible(cause) || 'Impossible de lister vos canaux Telegram.');
        }
      });
    return () => {
      vivant = false;
    };
  }, [accountId]);

  async function utiliser() {
    const canal = canaux.find((item) => item.id === choisi);
    if (!canal) return;
    setEnvoi(true);
    setErreur('');
    try {
      await getBridge()?.telegram?.setChannel(accountId, canal);
      onChosen(canal.title);
    } catch (cause) {
      setErreur(messageLisible(cause) || 'Choix du canal impossible.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Modal
      title="Choisir le canal Telegram"
      description="Les fichiers de ce canal s’afficheront dans l’explorateur, comme vos autres clouds."
      icon={<Hash size={16} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--sm" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void utiliser()}
            disabled={!pret || !choisi || envoi}
          >
            {envoi ? 'Connexion…' : 'Utiliser ce canal'}
          </button>
        </>
      }
    >
      {erreur ? (
        <p className="dialog__error" role="alert">
          <TriangleAlert size={13} /> {erreur}
        </p>
      ) : null}
      {!pret && !erreur ? <p className="modal__desc">Lecture de vos canaux…</p> : null}
      {pret && canaux.length ? (
        <div className="field">
          <label className="field__label" htmlFor="tg-canal">
            Canal à utiliser ({canaux.length} trouvé{canaux.length > 1 ? 's' : ''})
          </label>
          <select
            id="tg-canal"
            className="input"
            value={choisi}
            onChange={(event) => setChoisi(event.target.value)}
          >
            {canaux.map((canal) => (
              <option key={canal.id} value={canal.id}>
                {canal.title}
                {canal.title === courant ? ' (actuel)' : ''}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {pret && !canaux.length && !erreur ? (
        <p className="modal__desc">Aucun canal trouvé sur ce compte.</p>
      ) : null}
    </Modal>
  );
}
