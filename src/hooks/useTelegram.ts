import { useCallback, useEffect } from 'react';
import type { Account } from '../data/catalog';
import { getBridge, type TelegramAccountInfo } from '../lib/bridge';
import { messageLisible } from '../lib/errors';
import { useStore } from '../store';

export function toAccount(info: TelegramAccountInfo, existing?: Account): Account {
  return {
    id: existing?.id ?? `telegram-real-${info.accountId}`,
    provider: 'telegram',
    source: 'telegram',
    telegramId: info.accountId,
    name: existing?.name ?? info.name,
    // Le numéro tient lieu d'adresse : c'est lui qui identifie le compte.
    email: info.phone,
    status: info.status,
    usedBytes: info.usedBytes,
    quotaBytes: info.quotaBytes,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    seed: existing?.seed ?? 0,
    localTree: false,
  };
}

/** Comptes Telegram déjà connus du processus principal (sessions restaurées). */
export function useTelegramSync(): void {
  const { state, dispatch } = useStore();
  useEffect(() => {
    const telegram = getBridge()?.telegram;
    if (!telegram) return;
    let alive = true;
    void telegram
      .accounts()
      .then((accounts) => {
        if (!alive) return;
        dispatch({
          type: 'account/addMany',
          accounts: accounts.map((info) =>
            toAccount(
              info,
              state.accounts.find(
                (a) => a.provider === 'telegram' && a.telegramId === info.accountId,
              ),
            ),
          ),
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
}

export type TelegramStepResult =
  | { ok: true; password?: boolean }
  | { ok: false; error: string };

/**
 * Connexion Telegram en trois temps : envoi du code, validation du code,
 * mot de passe 2FA si Telegram l'exige. Chaque succès met le compte à jour
 * dans l'état de l'application.
 */
export function useTelegramConnect() {
  const { state, dispatch } = useStore();
  const appliquer = useCallback(
    (info: TelegramAccountInfo) => {
      const existing = state.accounts.find(
        (a) => a.provider === 'telegram' && a.telegramId === info.accountId,
      );
      dispatch({ type: 'account/upsert', account: toAccount(info, existing) });
    },
    [dispatch, state.accounts],
  );
  const begin = useCallback(
    async (apiId: string, apiHash: string, phone: string, expectedId?: string): Promise<TelegramStepResult> => {
      const telegram = getBridge()?.telegram;
      if (!telegram) return { ok: false, error: 'Telegram est disponible dans l’application Windows.' };
      try {
        const step = await telegram.beginLogin(
          apiId.trim() || undefined,
          apiHash.trim() || undefined,
          phone.trim(),
          expectedId,
        );
        return { ok: true, ...(step.step === 'password' ? { password: true } : {}) };
      } catch (cause) {
        return { ok: false, error: messageLisible(cause) };
      }
    },
    [],
  );
  const code = useCallback(
    async (value: string): Promise<TelegramStepResult> => {
      const telegram = getBridge()?.telegram;
      if (!telegram) return { ok: false, error: 'Telegram est disponible dans l’application Windows.' };
      try {
        const step = await telegram.submitCode(value);
        if (step.step === 'ok') appliquer(step.account);
        return { ok: true, ...(step.step === 'password' ? { password: true } : {}) };
      } catch (cause) {
        return { ok: false, error: messageLisible(cause) };
      }
    },
    [appliquer],
  );
  const password = useCallback(
    async (value: string): Promise<TelegramStepResult> => {
      const telegram = getBridge()?.telegram;
      if (!telegram) return { ok: false, error: 'Telegram est disponible dans l’application Windows.' };
      try {
        const step = await telegram.submitPassword(value);
        if (step.step === 'ok') appliquer(step.account);
        return { ok: true };
      } catch (cause) {
        return { ok: false, error: messageLisible(cause) };
      }
    },
    [appliquer],
  );
  const annuler = useCallback(async (): Promise<void> => {
    await getBridge()?.telegram?.cancelLogin().catch(() => undefined);
  }, []);
  return { begin, code, password, annuler };
}
