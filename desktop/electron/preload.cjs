// 画面（レンダラー）に渡す安全な窓口。ファイル操作はすべてメインプロセスが行う。
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktopApi', {
  dataDir: () => ipcRenderer.invoke('desktop:data-dir'),
  readText: (rel) => ipcRenderer.invoke('desktop:read-text', rel),
  writeText: (rel, content) => ipcRenderer.invoke('desktop:write-text', rel, content),
  writeTextSync: (rel, content) => ipcRenderer.sendSync('desktop:write-text-sync', rel, content),
  remove: (rel) => ipcRenderer.invoke('desktop:remove', rel),
  openDataDir: () => ipcRenderer.invoke('desktop:open-data-dir'),
  openTextFile: (title, extensions) => ipcRenderer.invoke('desktop:open-text-file', title, extensions),
  saveTextFile: (defaultName, content, extensions) => ipcRenderer.invoke('desktop:save-text-file', defaultName, content, extensions),
})
