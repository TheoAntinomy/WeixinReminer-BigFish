'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('appearance', {
  get: () => ipcRenderer.invoke('settings:get'),
  update: (patch) => ipcRenderer.invoke('settings:update', patch),
  reset: () => ipcRenderer.invoke('settings:reset'),
  preview: (file) => ipcRenderer.send('settings:preview', file),
  onChange: (callback) => ipcRenderer.on('settings:changed', (_event, settings) => callback(settings)),
  onSaveError: (callback) => ipcRenderer.on('settings:save-error', callback)
});
