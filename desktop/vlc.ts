/**
 * Lecture d'un flux local dans VLC, sans téléchargement.
 *
 * VLC ouvre l'adresse du serveur de lecture (jeton dans le chemin) et
 * décode lui-même les conteneurs que Chromium refuse (AVI, MKV…) et les
 * codecs qu'il ne connaît pas (H.265 en TS, AC3…) : aucun octet n'est
 * écrit sur le disque, la lecture démarre immédiatement.
 *
 * Aucune session de fournisseur ne transite ici — seulement l'adresse
 * locale, déjà en possession du processus principal.
 */
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

/**
 * Emplacements de VLC : installateur standard (Program Files), puis PATH.
 * Pur et testable : aucune lecture du disque ici.
 */
export function candidatsVlc(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const exe = platform === 'win32' ? 'vlc.exe' : 'vlc';
  const dossiers: string[] = [];
  if (platform === 'win32') {
    dossiers.push(
      join(env.ProgramFiles ?? 'C:\\Program Files', 'VideoLAN', 'VLC'),
      join(env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'VideoLAN', 'VLC'),
    );
    if (env.LOCALAPPDATA) {
      dossiers.push(join(env.LOCALAPPDATA, 'Programs', 'VideoLAN', 'VLC'));
    }
  } else if (platform === 'darwin') {
    dossiers.push('/Applications/VLC.app/Contents/MacOS');
  } else {
    dossiers.push('/usr/bin', '/usr/local/bin', '/snap/bin');
  }
  // Séparateur de la plateforme VISÉE : sur Windows, le PATH se coupe au
  // « ; » (le « : » de « C:\ » n'est pas un séparateur) — ce qui permet
  // aussi de tester la cible Windows depuis un autre système.
  const separateur = platform === 'win32' ? ';' : delimiter;
  const cheminSysteme = env.PATH ?? env.Path ?? '';
  for (const dossier of cheminSysteme.split(separateur)) {
    if (dossier) dossiers.push(dossier);
  }
  return dossiers.map((dossier) => join(dossier, exe));
}

/**
 * Adresse de lecture locale uniquement : le serveur de flux est sur
 * 127.0.0.1 avec un jeton dans le chemin. Refuse tout autre hôte — VLC
 * ne doit jamais recevoir une adresse inventée par l'interface.
 */
export function estAdresseDeLecture(url: string): boolean {
  return /^http:\/\/127\.0\.0\.1:\d{1,5}\/\S+$/.test(url);
}

/** Premier emplacement de VLC réellement présent, ou `null`. */
export async function trouverVlc(): Promise<string | null> {
  for (const chemin of candidatsVlc()) {
    try {
      await access(chemin, constants.F_OK);
      return chemin;
    } catch {
      /* candidat suivant */
    }
  }
  return null;
}

/**
 * Lance VLC sur l'adresse de lecture. `false` = adresse refusée, VLC
 * absent, ou démarrage impossible — l'interface le dit alors au lieu de
 * faire croire à une lecture.
 */
export async function ouvrirFluxVlc(url: string): Promise<boolean> {
  if (!estAdresseDeLecture(url)) return false;
  const vlc = await trouverVlc();
  if (!vlc) return false;
  return await new Promise<boolean>((resoudre) => {
    const enfant = spawn(vlc, [url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    enfant.once('spawn', () => {
      enfant.unref();
      resoudre(true);
    });
    enfant.once('error', () => resoudre(false));
  });
}
