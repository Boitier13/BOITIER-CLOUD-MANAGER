/** Test CI Windows hors interface, uniquement des coffres inventés. */
import { app, safeStorage } from 'electron';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runFictionalSystemLab } from '../vault-lab.ts';

// Profil Electron créé pour cet essai avant app.ready, distinct de BOITIER.
const profile = mkdtempSync(join(tmpdir(), 'BOITIER-TEST-DPAPI-FICTIF-'));
app.setName('BOITIER test DPAPI fictif');
app.setPath('userData', profile);
app.setPath('sessionData', profile);

void app.whenReady().then(async () => {
  try {
    if (process.platform !== 'win32' || !safeStorage.isEncryptionAvailable()) throw new Error('Chiffrement Windows indisponible.');
    const result = await runFictionalSystemLab({
      protect: (plain) => safeStorage.encryptString(plain),
      unprotect: (cipher) => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
    });
    if (!result.sourceUnchanged || !result.wrongKeyBlocked || !result.alteredBlocked ||
      result.counts.google !== 9 || result.counts.mega !== 11 || result.counts.shadow !== 4 || result.counts.terabox !== 3) throw new Error('Contrôle fictif incomplet.');
    app.exit(0);
  } catch {
    // Aucune valeur de coffre, clé ou texte brut dans les journaux.
    app.exit(1);
  }
});
