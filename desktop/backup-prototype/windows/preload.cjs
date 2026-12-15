const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fictif', Object.freeze({
  create: () => ipcRenderer.invoke('fictif:create'),
  verify: (key, archive) => ipcRenderer.invoke('fictif:verify', key, archive),
  saveFile: (key, archive) => ipcRenderer.invoke('fictif:save-file', key, archive),
  readFile: (key) => ipcRenderer.invoke('fictif:read-file', key),
  reconstructFile: (key) => ipcRenderer.invoke('fictif:reconstruct-file', key),
}));
