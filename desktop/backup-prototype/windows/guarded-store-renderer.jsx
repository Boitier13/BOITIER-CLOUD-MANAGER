// CI seulement : compare un montage réel à un contrôle fermé sur UNE fixture.
// Aucune protection générale ni modification du StoreProvider de production.
import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { StoreProvider, useStore } from '../../../src/store.tsx';

const key = 'boitier-cloud-manager:v1';
const expected = window.__etatAttenduFictif;
const mode = window.__modeTestFictif;
if (typeof expected !== 'string' || !['sans-garde', 'avec-garde'].includes(mode)) throw new Error('Test fictif requis.');
const raw = localStorage.getItem(key);
window.__statutFictif = 'verification';
if (mode === 'avec-garde' && raw !== expected) {
  // Ne pas monter le Store réel ni écrire quoi que ce soit pour cette fixture.
  window.__statutFictif = 'refuse';
} else {
  function Capture() {
    const { state } = useStore();
    useEffect(() => { window.__etatObserveFictif = state; }, [state]);
    return null;
  }
  const container = document.createElement('div');
  document.body.appendChild(container);
  window.__statutFictif = 'montage';
  createRoot(container).render(<StoreProvider><Capture /></StoreProvider>);
}
