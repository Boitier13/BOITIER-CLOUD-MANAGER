// CI uniquement : Store modifié lors du build, garde fictive avant montage.
import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { StoreProvider, useStore } from '../../../src/store.tsx';
import { allowFictionalEmptySettings } from './empty-settings-lab.ts';

const raw = localStorage.getItem('boitier-cloud-manager:v1');
if (!allowFictionalEmptySettings(raw, window.__coffresFictifs)) {
  window.__statutVideFictif = 'refuse';
} else {
  function Capture() {
    const { state } = useStore();
    useEffect(() => { window.__etatVideFictif = state; }, [state]);
    return null;
  }
  window.__statutVideFictif = 'montage';
  const container = document.createElement('div');
  document.body.appendChild(container);
  createRoot(container).render(<StoreProvider><Capture /></StoreProvider>);
}
