/**
 * Lecteur de vidéos cloud : ouvre le flux **directement depuis le cloud**,
 * sans télécharger ni écrire un octet sur le disque.
 *
 * Moteurs, choisis pour rester léger sur une machine sans carte dédiée
 * (Dell OptiPlex 780, décodage logiciel) :
 *
 *   - MP4 / MOV / M4V / WebM : lecteur natif de Chromium (H.264 logiciel,
 *     optimisé SSE) — rien à installer, rien à charger ;
 *   - TS : mpegts.js dé-muxe le transport stream en fMP4 (~272 Ko de
 *     bibliothèque, ~10 Mo de mémoire), Chromium décode ensuite avec le
 *     même décodeur — pas de ffmpeg, pas de wasm ;
 *   - autres conteneurs (MKV, AVI…) : téléchargement puis ouverture dans
 *     le lecteur système, qui les connaît.
 *
 * Les octets transitent par le serveur local de lecture (127.0.0.1, jeton)
 * : les plages `Range` rendent le saut possible, et aucune session de
 * fournisseur ne quitte le processus principal.
 */
import { useEffect, useRef, useState } from 'react';
// Import statique assumé : un découpage en chunk ferait émettre
// `import.meta` dans le bundle, que la vérification d'interface lit en
// script classique. Les272 Ko de la bibliothèque pèsent peu.
import mpegts from 'mpegts.js';
import { Download, Play, TriangleAlert } from 'lucide-react';
import { Modal } from './Modal';
import { getBridge } from '../lib/bridge';
import { formatBytes } from '../lib/format';
import type { ProviderId } from '../data/catalog';

export interface CibleLecture {
  name: string;
  size: number;
  provider: ProviderId;
  accountId: string;
  fileId: string;
}

interface Props {
  cible: CibleLecture;
  /** Met le fichier en file de téléchargement (le lecteur reste ouvert). */
  onTelecharger: () => void;
  /** Télécharge puis ouvre dans le lecteur système (conteneurs non lus). */
  onTelechargerEtOuvrir: () => void;
  onClose: () => void;
}

const NATIFS = new Set(['mp4', 'm4v', 'mov', 'webm']);
const TRANSPORT = new Set(['ts', 'm2ts', 'mts']);

function extension(nom: string): string {
  const point = nom.lastIndexOf('.');
  return point >= 0 ? nom.slice(point + 1).toLowerCase() : '';
}

export function VideoPlayer({ cible, onTelecharger, onTelechargerEtOuvrir, onClose }: Props) {
  const ext = extension(cible.name);
  const nature: 'natif' | 'ts' | 'autre' = NATIFS.has(ext)
    ? 'natif'
    : TRANSPORT.has(ext)
      ? 'ts'
      : 'autre';

  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [pret, setPret] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [codec, setCodec] = useState<string | null>(null);
  const [essai, setEssai] = useState(0);

  /* Adresse du flux : base du serveur local, puis identifiants du fichier. */
  useEffect(() => {
    let vivant = true;
    setSrc(null);
    setPret(false);
    setErreur(null);
    setCodec(null);
    if (nature === 'autre') return () => { vivant = false; };
    void (async () => {
      try {
        const base = await getBridge()?.stream?.base?.();
        if (!vivant) return;
        if (!base) {
          setErreur('Lecture indisponible : serveur local absent. Réessayez dans un instant.');
          return;
        }
        const suffixe = essai > 0 ? `&r=${essai}` : '';
        setSrc(
          `${base}/${cible.provider}/${encodeURIComponent(cible.accountId)}/${encodeURIComponent(cible.fileId)}` +
            `?name=${encodeURIComponent(cible.name)}${suffixe}`,
        );
      } catch {
        if (vivant) setErreur('Lecture indisponible : le processus principal ne répond pas.');
      }
    })();
    return () => { vivant = false; };
  }, [cible, nature, essai]);

  /* TS : dé-muxage vers MSE puis lecture par l'élément natif. */
  useEffect(() => {
    if (nature !== 'ts' || !src) return;
    const video = videoRef.current;
    if (!video) return;
    let joueur: ReturnType<typeof mpegts.createPlayer>;
    try {
      joueur = mpegts.createPlayer({ type: 'mpegts', url: src, isLive: false });
    } catch {
      setErreur('Démarrage de la lecture impossible pour ce fichier.');
      return;
    }
    const surInfo = (metadonnees: { audioCodec?: string }): void => {
      if (metadonnees?.audioCodec) setCodec(metadonnees.audioCodec);
    };
    const surEchec = (type: string): void => {
      if (type === mpegts.ErrorTypes.NETWORK_ERROR) {
        setErreur('Flux interrompu — vérifiez la connexion, puis réessayez.');
      } else {
        setErreur('Ce fichier n’a pas pu être décodé par le lecteur.');
      }
    };
    joueur.on(mpegts.Events.MEDIA_INFO, surInfo);
    joueur.on(mpegts.Events.ERROR, surEchec);
    joueur.attachMediaElement(video);
    joueur.load();
    const promesse = joueur.play();
    if (promesse) void promesse.catch(() => undefined);
    return () => {
      joueur.off(mpegts.Events.MEDIA_INFO, surInfo);
      joueur.off(mpegts.Events.ERROR, surEchec);
      joueur.destroy();
    };
  }, [src, nature]);

  const surCanPlay = (): void => setPret(true);

  const surErreurVideo = (): void => {
    const video = videoRef.current;
    if (!video?.error) return;
    if (video.error.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
      setErreur('Ce fichier ne peut pas être lu par le lecteur intégré.');
    } else {
      setErreur('Le flux n’a pas pu être lu — réessayez.');
    }
  };

  const relancer = (): void => {
    setErreur(null);
    setPret(false);
    setEssai((n) => n + 1);
  };

  /* Chromium ne décoderait ni MP2 ni (toujours) AC3 : avertissement avant
     le silence, avec la sortie système sous la main. */
  const sonRisque = Boolean(codec && /mp2|ac3/i.test(codec));
  const sortieSysteme = nature === 'autre' || sonRisque || Boolean(erreur);

  const pied = (
    <>
      {sortieSysteme ? (
        <button type="button" className="btn btn--primary btn--sm" onClick={onTelechargerEtOuvrir}>
          <Download size={13} />
          Télécharger et ouvrir
        </button>
      ) : (
        <button type="button" className="btn btn--sm" onClick={onTelecharger}>
          <Download size={13} />
          Télécharger
        </button>
      )}
      {erreur && nature !== 'autre' ? (
        <button type="button" className="btn btn--sm" onClick={relancer}>
          Réessayer
        </button>
      ) : null}
      <button type="button" className="btn btn--sm" onClick={onClose}>
        Fermer
      </button>
    </>
  );

  const corps =
    nature === 'autre' ? (
      <div className="player__vide">
        <p className="player__vide-titre">Lecture non intégrée pour .{ext}</p>
        <p className="player__texte">
          Le lecteur intégré lit les MP4, WebM et TS. Pour ce fichier, téléchargez-le : il
          s’ouvrira automatiquement dans le lecteur de Windows (VLC, Films et TV…).
        </p>
      </div>
    ) : (
      <>
        <video
          ref={videoRef}
          className="player__video"
          controls
          autoPlay
          {...(nature === 'natif' && src ? { src } : {})}
          onCanPlay={surCanPlay}
          onError={surErreurVideo}
        />
        {!pret && !erreur ? <p className="player__etat">Ouverture du flux…</p> : null}
        {erreur ? (
          <div className="player__note player__note--erreur">
            <TriangleAlert size={14} />
            <span>{erreur}</span>
          </div>
        ) : null}
        {sonRisque ? (
          <div className="player__note">
            <TriangleAlert size={14} />
            <span>
              Son «&nbsp;{codec}&nbsp;» : Chromium peut ne pas le décoder — la vidéo risque
              d’être muette. Téléchargez-la pour l’ouvrir dans le lecteur système.
            </span>
          </div>
        ) : null}
      </>
    );

  return (
    <Modal
      title="Lecture"
      description={`${cible.name} · ${formatBytes(cible.size)}`}
      icon={<Play size={15} />}
      onClose={onClose}
      footer={pied}
      size="large"
    >
      {corps}
    </Modal>
  );
}
