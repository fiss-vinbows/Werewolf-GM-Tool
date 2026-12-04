// 画面（レンダラー）に渡す安全な窓口。
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('trainerApi', {
  setRunning: (v) => ipcRenderer.send('trainer:set-running', v),
  keepAwake: (on) => ipcRenderer.invoke('trainer:keep-awake', on),
  notify: (title, body) => ipcRenderer.invoke('trainer:notify', title, body),
  defaultDataDir: () => ipcRenderer.invoke('trainer:default-data-dir'),
  pickDataDir: () => ipcRenderer.invoke('trainer:pick-data-dir'),
  // 閉じる確認で「保存して止める」が選ばれた時に呼ばれる。保存が終わったら notifySaved を呼ぶ。
  onStopAndSave: (cb) => {
    const handler = () => cb()
    ipcRenderer.on('trainer:stop-and-save', handler)
    return () => ipcRenderer.removeListener('trainer:stop-and-save', handler)
  },
  notifySaved: () => ipcRenderer.send('trainer:saved'),
})
