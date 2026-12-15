// Test CI uniquement : StoreProvider réel dans Chromium isolé, avec pont fictif.
// Ce fichier est exclu du portable ; aucune donnée ou service réel n'est utilisé.
import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { StoreProvider, useStore } from '../../../src/store.tsx';

const infos = window.__infosGoogleFictifs;
if (!Array.isArray(infos) || infos.length !== 9 || infos.some(info => !/^google-fictif-[0-8]$/.test(info.accountId))) throw new Error('Données de test fictives requises.');
window.__appelsFictifs = 0;
window.boitier = Object.freeze({
  google: Object.freeze({
    accounts: async () => { window.__appelsFictifs++; return structuredClone(infos); },
    onDownload: () => () => {},
  }),
  setZoom: async () => {},
  note: () => {},
});
function Capture() {
  const { state } = useStore();
  useEffect(() => { window.__etatFictif = state; }, [state]);
  return null;
}
const container = document.createElement('div');
document.body.appendChild(container);
createRoot(container).render(<StoreProvider><Capture /></StoreProvider>);
