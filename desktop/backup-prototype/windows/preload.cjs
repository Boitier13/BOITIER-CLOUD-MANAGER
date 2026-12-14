const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fictif', Object.freeze({
  create: () => ipcRenderer.invoke('fictif:create'),
  verify: (key, archive) => ipcRenderer.invoke('fictif:verify', key, archive),
}));
