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
import { Download, ExternalLink, Play, TriangleAlert } from 'lucide-react';
import { Modal } from './Modal';
import { getBridge } from '../lib/bridge';
import { formatBytes } from '../lib/format';
import {
  extensionPropre,
  natureDesOctets,
  natureParExtension,
  type NatureLecture,
  type ProviderId,
} from '../data/catalog';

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

export function VideoPlayer({ cible, onTelecharger, onTelechargerEtOuvrir, onClose }: Props) {
  // Extension nettoyée (les clouds ajoutent « ._2 » APRÈS l'extension) ;
  // si le nom ne dit rien, on ouvre le flux une fois pour deviner le
  // conteneur sur sa signature (voir mediaNature.ts).
  const ext = extensionPropre(cible.name);
  const natureConnue: NatureLecture | null = natureParExtension(ext);
  const [natureDevinee, setNatureDevinee] = useState<NatureLecture | null>(null);
  const nature: NatureLecture | null = natureConnue ?? natureDevinee;

  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [pret, setPret] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [codec, setCodec] = useState<string | null>(null);
  const [essai, setEssai] = useState(0);

  /* Adresse du flux : base du serveur local, puis identifiants du fichier. */
  const adresseFlux = async (): Promise<string | null> => {
    const base = await getBridge()?.stream?.base?.();
    if (!base) return null;
    const suffixe = essai > 0 ? `&r=${essai}` : '';
    return (
      `${base}/${cible.provider}/${encodeURIComponent(cible.accountId)}/${encodeURIComponent(cible.fileId)}` +
      `?name=${encodeURIComponent(cible.name)}${suffixe}`
    );
  };

  /* Nom muet (pas d'extension exploitable) : les premiers octets du flux
     disent le conteneur — un seul appel d'1 Ko, puis le bon moteur. */
  useEffect(() => {
    if (natureConnue !== null) {
      setNatureDevinee(null);
      return;
    }
    let vivant = true;
    setNatureDevinee(null);
    void (async () => {
      try {
        const adresse = await adresseFlux();
        if (!vivant) return;
        if (!adresse) {
          setNatureDevinee('autre');
          return;
        }
        const reponse = await fetch(adresse, { headers: { Range: 'bytes=0-1023' } });
        if (!vivant) return;
        if (!reponse.ok && reponse.status !== 206) {
          setNatureDevinee('autre');
          return;
        }
        // Lecture BORNÉE : même si un serveur renvoyait plus que demandé,
        // on s'arrête à la première signature utile et on ferme la
        // connexion — l'analyse ne doit jamais télécharger le fichier.
        const lecteur = reponse.body?.getReader();
        let octets = new Uint8Array(0);
        if (lecteur) {
          const morceaux: Uint8Array[] = [];
          let total = 0;
          while (total < 512) {
            const lu = await lecteur.read();
            if (lu.done) break;
            if (lu.value?.length) {
              morceaux.push(lu.value);
              total += lu.value.length;
            }
          }
          void lecteur.cancel();
          octets = new Uint8Array(total);
          let pos = 0;
          for (const morceau of morceaux) {
            octets.set(morceau, pos);
            pos += morceau.length;
          }
        } else {
          octets = new Uint8Array(await reponse.arrayBuffer());
        }
        if (!vivant) return;
        setNatureDevinee(natureDesOctets(octets));
      } catch {
        if (vivant) setNatureDevinee('autre');
      }
    })();
    return () => { vivant = false; };
  }, [cible, natureConnue]);

  useEffect(() => {
    let vivant = true;
    setSrc(null);
    setPret(false);
    setErreur(null);
    setCodec(null);
    if (nature !== 'natif' && nature !== 'ts') return () => { vivant = false; };
    void (async () => {
      try {
        const adresse = await adresseFlux();
        if (!vivant) return;
        if (!adresse) {
          setErreur('Lecture indisponible : serveur local absent. Réessayez dans un instant.');
          return;
        }
        setSrc(adresse);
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
    const surInfo = (metadonnees: { audioCodec?: string; videoCodec?: string }): void => {
      if (metadonnees?.audioCodec) setCodec(metadonnees.audioCodec);
      // Trace au journal : le codec explique un refus de décodage, et le
      // prochain rapport d'anomalie le montrera sans devinettes.
      getBridge()?.note?.(
        `lecture · mpegts · codec vidéo ${metadonnees.videoCodec ?? 'inconnu'} · audio ${metadonnees.audioCodec ?? 'inconnu'}`,
      );
    };
    const surEchec = (type: string): void => {
      const reseau = type === mpegts.ErrorTypes.NETWORK_ERROR;
      getBridge()?.note?.(`lecture · mpegts · erreur ${reseau ? 'réseau' : 'média'}`);
      if (reseau) {
        setErreur('Flux interrompu — vérifiez la connexion, puis réessayez.');
      } else {
        setErreur(
          'Codec non pris en charge par le lecteur intégré (H.265, AC3…) — « Ouvrir dans VLC » les lit.',
        );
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

  /**
   * Échec du lecteur : on interroge soi-même le flux (plage de tête puis
   * de queue) pour dire *pourquoi* — transport en panne, ou codec que ce
   * PC ne sait pas décoder (H.265/HEVC, AV1 : VLC les lit, Chromium non
   * sur une machine sans carte dédiée).
   */
  const surErreurVideo = async (): Promise<void> => {
    const video = videoRef.current;
    if (!video?.error) return;
    const code = video.error.code;
    getBridge()?.note?.(`lecture · vidéo · erreur ${code}`);
    let detail = '';
    if (src) {
      try {
        const tete = await fetch(src, { headers: { Range: 'bytes=0-65535' } });
        if (!tete.ok && tete.status !== 206) {
          detail = `Le serveur de lecture répond ${tete.status}.`;
        } else {
          const total = Number(/\/(\d+)$/.exec(tete.headers.get('content-range') ?? '')?.[1] ?? 0);
          const morceaux = [new Uint8Array(await tete.arrayBuffer())];
          if (total > 65536) {
            const pied = await fetch(src, { headers: { Range: `bytes=${total - 65536}-` } });
            if (pied.ok || pied.status === 206) morceaux.push(new Uint8Array(await pied.arrayBuffer()));
          }
          let brut = morceaux[0];
          if (morceaux.length > 1) {
            brut = new Uint8Array(morceaux[0].length + morceaux[1].length);
            brut.set(morceaux[0], 0);
            brut.set(morceaux[1], morceaux[0].length);
          }
          // Un seul octet = un caractère : les quatre caractères du codec
          // (hvc1, av01…) se cherchent tels quels dans les octets bruts.
          const texte = new TextDecoder('latin1').decode(brut);
          if (/hvc1|hev1/.test(texte)) {
            detail = 'Codec H.265/HEVC détecté : ce PC ne sait pas le décoder — le lecteur système (VLC, Films et TV) le lira après téléchargement.';
          } else if (/av01/.test(texte)) {
            detail = 'Codec AV1 détecté : ce PC ne sait pas le décoder — le lecteur système le lira après téléchargement.';
          }
        }
      } catch {
        detail = 'Serveur de lecture injoignable depuis le lecteur.';
      }
    }
    if (!detail) {
      detail =
        code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
          ? 'Format ou codec non pris en charge par le lecteur intégré.'
          : 'Le flux n’a pas pu être lu — réessayez.';
    }
    setErreur(`${detail} (erreur ${code})`);
  };

  const relancer = (): void => {
    setErreur(null);
    setPret(false);
    setEssai((n) => n + 1);
  };

  /* VLC reçoit l'adresse locale du flux : il décode les conteneurs et
     codecs que Chromium refuse, sans écrire un octet sur le disque. */
  const [noteVlc, setNoteVlc] = useState<string | null>(null);
  const ouvrirDansVlc = async (): Promise<void> => {
    setNoteVlc(null);
    try {
      const adresse = await adresseFlux();
      if (!adresse) {
        setNoteVlc('Serveur de lecture absent : réessayez dans un instant.');
        return;
      }
      const resultat = await getBridge()?.vlc?.ouvrir?.(adresse);
      if (!resultat?.trouve) {
        setNoteVlc(
          'VLC introuvable sur ce PC. Installez-le depuis videoLAN.org — ou utilisez « Télécharger et ouvrir ».',
        );
      }
    } catch {
      setNoteVlc('Ouvrir dans VLC a échoué — réessayez.');
    }
  };

  /* Chromium ne décoderait ni MP2 ni (toujours) AC3 : avertissement avant
     le silence, avec la sortie système sous la main. */
  const sonRisque = Boolean(codec && /mp2|ac3/i.test(codec));
  const sortieSysteme = nature === 'autre' || sonRisque || Boolean(erreur);

  const pied = (
    <>
      {sortieSysteme ? (
        <>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => void ouvrirDansVlc()}>
            <ExternalLink size={13} />
            Ouvrir dans VLC
          </button>
          <button type="button" className="btn btn--sm" onClick={onTelechargerEtOuvrir}>
            <Download size={13} />
            Télécharger et ouvrir
          </button>
        </>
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
    nature === null ? (
      <p className="player__etat">Analyse du format…</p>
    ) : nature === 'autre' ? (
      <div className="player__vide">
        <p className="player__vide-titre">
          {ext ? `Lecture non intégrée pour .${ext}` : 'Lecture non intégrée'}
        </p>
        <p className="player__texte">
          « Ouvrir dans VLC » lit ce flux directement, sans téléchargement (VLC doit être
          installé). Sinon, téléchargez-le : il s’ouvrira dans le lecteur de Windows
          (VLC, Films et TV…). Le lecteur intégré, lui, lit les MP4, WebM et TS.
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
      {noteVlc ? (
        <div className="player__note player__note--erreur">
          <TriangleAlert size={14} />
          <span>{noteVlc}</span>
        </div>
      ) : null}
    </Modal>
  );
}
