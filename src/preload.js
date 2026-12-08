'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('reminder', {
  onPlay: (callback) => ipcRenderer.on('reminder:play', (_event, data) => callback(data)),
  onStop: (callback) => ipcRenderer.on('reminder:stop', () => callback()),
  ready: () => ipcRenderer.send('reminder:ready'),
  dismiss: () => ipcRenderer.send('reminder:dismiss'),
  finished: (id) => ipcRenderer.send('reminder:finished', id),
  interactive: (value) => ipcRenderer.send('reminder:interactive', Boolean(value)),
  mediaStatus: (data) => ipcRenderer.send('reminder:media-status', data)
});
