'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const listen = (channel, callback) => ipcRenderer.on(channel, (_event, data) => callback(data));
contextBridge.exposeInMainWorld('reminder', {
  onPlay: (callback) => listen('reminder:play', callback),
  onStop: (callback) => listen('reminder:stop', callback),
  onAppearance: (callback) => listen('reminder:appearance', callback),
  ready: () => ipcRenderer.send('reminder:ready'),
  dismiss: () => ipcRenderer.send('reminder:dismiss'),
  finished: (id) => ipcRenderer.send('reminder:finished', id),
  interactive: (value) => ipcRenderer.send('reminder:interactive', Boolean(value)),
  drag: (action) => ipcRenderer.send('reminder:drag', action),
  resize: (field, delta) => ipcRenderer.send('reminder:resize', { field, delta }),
  openSettings: () => ipcRenderer.send('reminder:settings'),
  mediaStatus: (data) => ipcRenderer.send('reminder:media-status', data)
});
