// 人狼AI 学習ツール：Electron のメインプロセス。
// 役割：窓の表示、二重起動の防止、閉じる時の確認と途中経過の保存、スリープ防止、完了通知。
const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, powerSaveBlocker } = require('electron')
const path = require('path')

const isDev = !app.isPackaged && process.env.TRAINER_DEV_URL
let win = null
let running = false // 学習中かどうか（画面側から通知される）
let forceClose = false
let blockerId = null

// 二重起動を防ぐ（学習中に2つ目を開いてデータを壊さないため）。
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: '人狼AI 学習ツール',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  Menu.setApplicationMenu(null)
  if (isDev) win.loadURL(process.env.TRAINER_DEV_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))

  // 閉じる操作：学習中なら確認してから、途中経過を保存して終了する。
  win.on('close', async (e) => {
    if (forceClose || !running) return
    e.preventDefault()
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['保存して止める', '続ける'],
      defaultId: 1,
      cancelId: 1,
      title: '学習中です',
      message: '学習の途中です。ここまでの経過を保存して止めますか？',
      detail: '保存した経過から、あとで続きを再開できます。',
    })
    if (response !== 0) return
    win.webContents.send('trainer:stop-and-save')
    // 画面側の保存完了を待つ（最大15秒）。
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 15000)
      ipcMain.once('trainer:saved', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    forceClose = true
    win.close()
  })
  win.on('closed', () => {
    win = null
  })
}

ipcMain.on('trainer:set-running', (_e, value) => {
  running = !!value
})

// 学習中はスリープさせない。
ipcMain.handle('trainer:keep-awake', (_e, on) => {
  if (on && blockerId === null) blockerId = powerSaveBlocker.start('prevent-app-suspension')
  if (!on && blockerId !== null) {
    powerSaveBlocker.stop(blockerId)
    blockerId = null
  }
  return blockerId !== null
})

ipcMain.handle('trainer:notify', (_e, title, body) => {
  if (Notification.isSupported()) new Notification({ title, body }).show()
})

ipcMain.handle('trainer:default-data-dir', () => path.join(app.getPath('documents'), 'WerewolfAiTrainer'))

ipcMain.handle('trainer:pick-data-dir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: '保存先フォルダを選ぶ' })
  return r.canceled ? null : r.filePaths[0]
})

app.whenReady().then(createWindow)
app.on('window-all-closed', () => app.quit())
