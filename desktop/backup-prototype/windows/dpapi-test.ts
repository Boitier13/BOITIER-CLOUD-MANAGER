/** Test CI Windows hors interface, uniquement des coffres inventés. */
import { app, safeStorage } from 'electron';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runFictionalSystemLab, runStrictFictionalVaultLab, runFictionalCombinedLab } from '../vault-lab.ts';

// Profil Electron créé pour cet essai avant app.ready, distinct de BOITIER.
const profile = mkdtempSync(join(tmpdir(), 'BOITIER-TEST-DPAPI-FICTIF-'));
app.setName('BOITIER test DPAPI fictif');
app.setPath('userData', profile);
app.setPath('sessionData', profile);

void app.whenReady().then(async () => {
  try {
    if (process.platform !== 'win32' || !safeStorage.isEncryptionAvailable()) throw new Error('Chiffrement Windows indisponible.');
    const system = {
      protect: (plain: string) => safeStorage.encryptString(plain),
      unprotect: (cipher: Buffer) => { try { return safeStorage.decryptString(cipher); } catch { return null; } },
    };
    const result = await runFictionalSystemLab(system);
    for (const scenario of ['success', 'bad-google-with-backup', 'incomplete', 'target-occupied', 'write-failure'] as const) {
      const strict = await runStrictFictionalVaultLab(system, scenario);
      if (!strict.sourceUnchanged || strict.result !== (scenario === 'success' ? 'success' : 'blocked') ||
        (scenario !== 'success' && (!strict.destinationUnchanged || strict.published))) throw new Error('Lecture stricte fictive échouée.');
    }
    const preflightCases = ['missing-link', 'duplicate-link', 'fallback-missing', 'duplicate-app-id', 'stolen-google-id', 'stolen-mega-id', 'provider-mismatch', 'orphan-favorite'] as const;
    for (const scenario of ['success', ...preflightCases, 'missing-vault', 'wrong-key', 'altered', 'target-vault-occupied', 'target-state-occupied', 'write-failure', 'state-failure'] as const) {
      const combined = await runFictionalCombinedLab(scenario, system);
      if (!combined.sourceUnchanged || combined.result !== (scenario === 'success' ? 'success' : 'blocked') ||
        (scenario === 'success' && combined.matchedFavorites !== 4) ||
        (scenario !== 'success' && (!combined.destinationUnchanged || combined.restoredState !== null)) ||
        ((preflightCases as readonly string[]).includes(scenario) && (combined.blockedAt !== 'preflight' || combined.targetPrepareStarted || combined.preparationExists))) throw new Error('Contrôle combiné fictif échoué.');
    }
    if (!result.sourceUnchanged || !result.wrongKeyBlocked || !result.alteredBlocked ||
      result.counts.google !== 9 || result.counts.mega !== 11 || result.counts.shadow !== 4 || result.counts.terabox !== 3) throw new Error('Contrôle fictif incomplet.');
    app.exit(0);
  } catch {
    // Aucune valeur de coffre, clé ou texte brut dans les journaux.
    app.exit(1);
  }
});
