'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const CALLS = ['init', 'settings', 'warmUp', 'list', 'read', 'readIfExists', 'write', 'create', 'mkdir', 'rename', 'trash', 'reveal',
  'pickFolder', 'pickFile', 'testsGet', 'testsSet', 'run', 'console', 'closeConsole', 'stop', 'theme'];
const EVENTS = ['run-event', 'open-file', 'flush', 'focus'];
const api = {
  on: (name, fn) => { if (EVENTS.includes(name)) ipcRenderer.on(name, (_e, v) => fn(v)); },
  flushed: () => ipcRenderer.send('flushed'),
  pathOf: (file) => webUtils.getPathForFile(file),
};
for (const c of CALLS)
  api[c] = async (...a) => {
    const r = await ipcRenderer.invoke(c, ...a);
    if (r.error) throw new Error(r.error);
    return r.ok;
  };
contextBridge.exposeInMainWorld('api', api);
