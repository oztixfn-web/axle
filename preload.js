const { contextBridge, ipcRenderer } = require('electron');
const OK = ['os','sys:info','sys:live','tweaks:list','tweak:apply','tweak:revert','presets:list','revert:all','log','fn:info','fn:backup','fn:restore','clean:scan','clean:run','net:ping','net:flush','app:version','app:update','app:openData'];
contextBridge.exposeInMainWorld('api', { call: (c, a) => OK.includes(c) ? ipcRenderer.invoke(c, a) : Promise.reject(new Error('Blocked channel')) });
