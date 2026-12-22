import { useEffect, useState } from 'react';
import { KeyRound, LockKeyhole, Send, TriangleAlert } from 'lucide-react';
import type { Account } from '../data/catalog';
import { getBridge } from '../lib/bridge';
import { useTelegramConnect } from '../hooks/useTelegram';
import { Modal } from './Modal';

type Etape = 'identifiants' | 'code' | 'motdepasse';

/**
 * Connexion d'un compte personnel Telegram (MTProto) en trois temps.
 *
 * Les identifiants API viennent de my.telegram.org ; la session et les
 * identifiants restent chiffrés par Windows, jamais affichés après saisie.
 * En reconnexion, tout cela est déjà au coffre : seul le numéro (et plus tard
 * le code) est demandé.
 */
export function TelegramDialog({
  onClose,
  onConnected,
  reconnect,
  fiche,
}: {
  onClose: () => void;
  onConnected: () => void;
  reconnect?: Account;
  /** Prédéfini par la fiche d'import : numéro et identifiants API. */
  fiche?: { apiId?: string; apiHash?: string; telephone?: string };
}) {
  const { begin, code, password, annuler } = useTelegramConnect();
  const [etape, setEtape] = useState<Etape>('identifiants');
  const [apiId, setApiId] = useState(fiche?.apiId ?? '');
  const [apiHash, setApiHash] = useState(fiche?.apiHash ?? '');
  const [phone, setPhone] = useState(fiche?.telephone ?? reconnect?.email ?? '');
  const [codeSaisi, setCodeSaisi] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [apiEnv, setApiEnv] = useState(false);

  useEffect(() => {
    let alive = true;
    void getBridge()
      ?.telegram?.apiEnv?.()
      .then((configured) => {
        if (alive) setApiEnv(Boolean(configured));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const identifiantsPret =
    apiEnv || Boolean(apiId.trim() && apiHash.trim().length >= 16);
  const pret =
    !busy &&
    (etape === 'identifiants'
      ? identifiantsPret && phone.trim().length >= 6
      : etape === 'code'
        ? codeSaisi.trim().length >= 4
        : motDePasse.length > 0);

  // `telegramId` est déjà l'identifiant côté fournisseur (`telegram-…`).
  const expectedId = reconnect?.telegramId;

  const soumettre = async () => {
    if (!pret) return;
    setBusy(true);
    setError('');
    try {
      if (etape === 'identifiants') {
        const result = await begin(apiId, apiHash, phone, expectedId);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (result.password) {
          setEtape('motdepasse');
        } else {
          setEtape('code');
        }
        return;
      }
      if (etape === 'code') {
        const result = await code(codeSaisi);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (result.password) {
          setEtape('motdepasse');
        } else {
          onConnected();
        }
        return;
      }
      const result = await password(motDePasse);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onConnected();
    } finally {
      setBusy(false);
    }
  };

  const fermer = () => {
    void annuler();
    onClose();
  };

  const titre =
    reconnect
      ? `Reconnecter ${reconnect.name}`
      : etape === 'code'
        ? 'Code Telegram'
        : etape === 'motdepasse'
          ? 'Mot de passe à deux facteurs'
          : 'Connecter Telegram';

  return (
    <Modal
      title={titre}
      description={
        etape === 'identifiants'
          ? reconnect
            ? 'Entrez votre numéro : Telegram enverra un code de vérification.'
            : 'Créez une application sur my.telegram.org (API development tools) pour récupérer l’API ID et l’API Hash, puis entrez votre numéro au format international.'
          : etape === 'code'
            ? 'Le code arrive par SMS ou dans l’application Telegram (« Telegram » → Messages de service).'
            : 'Ce compte utilise un mot de passe à deux facteurs : entrez-le pour terminer la connexion.'
      }
      icon={etape === 'identifiants' ? <Send size={16} /> : <LockKeyhole size={16} />}
      onClose={fermer}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={fermer} disabled={busy}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void soumettre()}
            disabled={!pret}
          >
            {busy
              ? 'Connexion…'
              : etape === 'identifiants'
                ? 'Recevoir le code'
                : etape === 'code'
                  ? 'Se connecter'
                  : 'Déverrouiller'}
          </button>
        </>
      }
    >
      {etape === 'identifiants' && !reconnect && !apiEnv ? (
        <>
          <div className="field">
            <label className="field__label" htmlFor="tg-api-id">
              API ID (my.telegram.org)
            </label>
            <input
              id="tg-api-id"
              className="input"
              inputMode="numeric"
              autoComplete="off"
              value={apiId}
              onChange={(event) => setApiId(event.target.value)}
              placeholder="12345678"
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="tg-api-hash">
              API Hash (my.telegram.org)
            </label>
            <input
              id="tg-api-hash"
              className="input"
              autoComplete="off"
              spellCheck={false}
              value={apiHash}
              onChange={(event) => setApiHash(event.target.value)}
              placeholder="32 caractères hexadécimaux"
            />
          </div>
        </>
      ) : null}
      {etape === 'identifiants' ? (
        <div className="field">
          <label className="field__label" htmlFor="tg-phone">
            Numéro de téléphone
          </label>
          <input
            id="tg-phone"
            className="input"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+225 07 00 00 00 00"
            onKeyDown={(event) => {
              if (event.key === 'Enter') void soumettre();
            }}
          />
        </div>
      ) : null}
      {etape === 'code' ? (
        <div className="field">
          <label className="field__label" htmlFor="tg-code">
            Code de vérification
          </label>
          <input
            id="tg-code"
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={codeSaisi}
            onChange={(event) => setCodeSaisi(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void soumettre();
            }}
          />
        </div>
      ) : null}
      {etape === 'motdepasse' ? (
        <div className="field">
          <label className="field__label" htmlFor="tg-password">
            Mot de passe à deux facteurs
          </label>
          <input
            id="tg-password"
            className="input"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={motDePasse}
            onChange={(event) => setMotDePasse(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void soumettre();
            }}
          />
        </div>
      ) : null}
      {error ? (
        <p className="dialog__error" role="alert">
          <TriangleAlert size={13} /> {error}
        </p>
      ) : null}
      {etape === 'identifiants' && !reconnect ? (
        <p className="dialog__hint">
          <KeyRound size={12} /> API ID et API Hash : my.telegram.org → API development tools.
          Ils restent chiffrés par Windows avec la session, comme les autres comptes.
        </p>
      ) : null}
      {etape === 'motdepasse' ? (
        <p className="dialog__hint">
          <LockKeyhole size={12} /> Le mot de passe sert uniquement à ouvrir la session : il
          n’est jamais enregistré.
        </p>
      ) : null}
    </Modal>
  );
}
