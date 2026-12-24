import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderOpen,
  Home,
  Loader2,
  Send,
  TriangleAlert,
} from 'lucide-react';
import { Modal } from './Modal';
import { getBridge, type GoogleFile } from '../lib/bridge';
import { realAccountId } from '../lib/google';
import type { Account } from '../data/catalog';

export type TelegramDestination = {
  accountId: string;
  /** Identifiant Telegram du dossier choisi (« root » = racine). */
  folderId: string;
  /** Chemin lisible, pour les toasts et la file de transferts. */
  label: string;
};

type Etape = { id: string; name: string };

/**
 * Choix du dossier Telegram qui recevra une sélection TeraBox (fichiers
 * ou dossiers entiers). Navigation niveau par niveau dans l'arborescence
 * Telegram existante — un dossier Telegram « vide » n'existe pas tant que
 * rien n'y a été envoyé : on navigue dans ce qui existe, la racine reste
 * toujours disponible. La pile d'étapes porte les identifiants : « Remonter »
 * est un pop, sans relecture depuis la racine.
 */
export function TelegramDestinationDialog({
  comptes,
  onClose,
  onConfirm,
}: {
  comptes: Account[];
  onClose: () => void;
  onConfirm: (choix: TelegramDestination) => void;
}) {
  const bridge = useMemo(() => getBridge(), []);
  // Identifiant côté FOURNISSEUR (« telegram-… ») : le service Telegram ne
  // connaît pas l'id du store (« telegram-real-… »), qui sert seulement à
  // l'interface — sans cela, `telegram:list` répond « Compte inconnu ».
  const [accountId, setAccountId] = useState(
    () => (comptes[0] ? realAccountId(comptes[0]) ?? comptes[0].id : ''),
  );
  const [pile, setPile] = useState<Etape[]>([]);
  const [dossiers, setDossiers] = useState<GoogleFile[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const courant = pile.length ? pile[pile.length - 1].id : 'root';

  useEffect(() => {
    if (!bridge?.telegram) {
      setErreur('La version Windows de l’application est requise.');
      return;
    }
    let vivant = true;
    setDossiers(null);
    setErreur(null);
    bridge.telegram
      .list(accountId, courant)
      .then((fichiers) => {
        if (!vivant) return;
        setDossiers(
          fichiers
            .filter((fichier) => fichier.kind === 'folder')
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      })
      .catch((cause: Error) => {
        if (vivant) setErreur(cause.message || 'Dossiers Telegram illisibles.');
      });
    return () => {
      vivant = false;
    };
  }, [bridge, accountId, courant]);

  const label = pile.length ? pile.map((etape) => etape.name).join(' / ') : 'Racine';
  const enChargement = dossiers === null && !erreur;

  return (
    <Modal
      title="Destination Telegram"
      description="Choisissez le dossier Telegram qui recevra la sélection. L’arborescence des dossiers envoyés est conservée à l’intérieur."
      icon={<FolderOpen size={16} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--sm" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            disabled={enChargement || !accountId}
            data-autofocus
            onClick={() => onConfirm({ accountId, folderId: courant, label })}
          >
            <Send size={12} />
            Envoyer dans « {label} »
          </button>
        </>
      }
    >
      {comptes.length > 1 ? (
        <label className="field" style={{ marginBottom: 10 }}>
          <span className="field__label">Compte Telegram</span>
          <select
            className="select"
            value={accountId}
            onChange={(event) => {
              setAccountId(event.target.value);
              setPile([]);
            }}
          >
            {comptes.map((compte) => (
              <option key={compte.id} value={realAccountId(compte) ?? compte.id}>
                {compte.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="tgdest">
        <div className="tgdest__barre">
          <button
            type="button"
            className="btn btn--sm"
            title="Racine de la boîte Telegram"
            disabled={pile.length === 0}
            onClick={() => setPile([])}
          >
            <Home size={12} />
            Racine
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={pile.length === 0}
            onClick={() => setPile((etat) => etat.slice(0, -1))}
          >
            <ChevronLeft size={12} />
            Remonter
          </button>
          <span className="tgdest__crumb" title={label}>
            {label}
          </span>
        </div>

        {enChargement ? (
          <div className="tgdest__vide">
            <Loader2 size={14} className="spin" />
            <span>Lecture des dossiers Telegram…</span>
          </div>
        ) : erreur ? (
          <div className="tgdest__vide tgdest__vide--erreur">
            <TriangleAlert size={16} />
            <span>{erreur}</span>
          </div>
        ) : dossiers && dossiers.length > 0 ? (
          <ul className="tgdest__liste">
            {dossiers.map((dossier) => (
              <li key={dossier.id}>
                <button
                  type="button"
                  className="tgdest__ligne"
                  onClick={() =>
                    setPile((etat) => [...etat, { id: dossier.id, name: dossier.name }])
                  }
                >
                  <Folder size={13} />
                  <span className="tgdest__nom">{dossier.name}</span>
                  <ChevronRight size={13} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="tgdest__vide">
            <Folder size={16} />
            <span>
              Aucun sous-dossier ici — les fichiers partiront dans « {label} ».
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
}
