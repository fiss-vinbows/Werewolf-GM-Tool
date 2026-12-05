// 人狼GM記録ツール デスクトップ版：Electron のメインプロセス。
// 役割：窓の表示、二重起動の防止、データフォルダへの読み書き、ファイルの読み込み・書き出しの窓口。
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const devUrl = !app.isPackaged ? process.env.DESKTOP_DEV_URL : undefined
let win = null

// 記録の置き場所（ドキュメント\WerewolfGMDesktop）。Git やアプリ本体とは別に、個人のPC内だけに置く。
const DATA_DIR = path.join(app.getPath('documents'), 'WerewolfGMDesktop')

// 画面から渡された相対パスを、データフォルダの中の絶対パスに直す。フォルダの外を指していたら拒否する。
function resolveInData(rel) {
  const full = path.normalize(path.join(DATA_DIR, String(rel)))
  if (full !== DATA_DIR && !full.startsWith(DATA_DIR + path.sep)) throw new Error(`データフォルダの外は使えません: ${rel}`)
  return full
}

// 書き込み中に強制終了しても前のファイルが壊れないよう、一時ファイルに書いてから置き換える。
function writeAtomic(full, content) {
  fs.mkdirSync(path.dirname(full), { recursive: true })
  const tmp = `${full}.tmp`
  fs.writeFileSync(tmp, content, 'utf-8')
  fs.renameSync(tmp, full)
}

// 二重起動すると同じ記録ファイルを2つの窓で書き換えてしまうため、1つに限る。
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
    width: 1600,
    height: 960,
    minWidth: 1200,
    minHeight: 720,
    title: '人狼GM記録ツール デスクトップ版',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  // 外部リンク（情報画面など）は既定のブラウザで開く。
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  win.on('closed', () => {
    win = null
  })
}

ipcMain.handle('desktop:data-dir', () => DATA_DIR)

ipcMain.handle('desktop:read-text', (_e, rel) => {
  const full = resolveInData(rel)
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf-8') : null
})

ipcMain.handle('desktop:write-text', (_e, rel, content) => {
  writeAtomic(resolveInData(rel), content)
})

// 窓を閉じる直前の保存用（非同期だと書き終わる前に窓が閉じてしまうため同期で受ける）。
ipcMain.on('desktop:write-text-sync', (e, rel, content) => {
  try {
    writeAtomic(resolveInData(rel), content)
    e.returnValue = true
  } catch {
    e.returnValue = false
  }
})

ipcMain.handle('desktop:remove', (_e, rel) => {
  const full = resolveInData(rel)
  if (fs.existsSync(full)) fs.rmSync(full)
})

ipcMain.handle('desktop:open-data-dir', async () => {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  await shell.openPath(DATA_DIR)
})

// ブラウザ版で書き出したJSONなど、PC内のファイルを1つ選んで読み込む。
ipcMain.handle('desktop:open-text-file', async (_e, title, extensions) => {
  const r = await dialog.showOpenDialog(win, {
    title,
    properties: ['openFile'],
    filters: [{ name: '記録ファイル', extensions }],
  })
  if (r.canceled || r.filePaths.length === 0) return null
  const file = r.filePaths[0]
  return { name: path.basename(file), content: fs.readFileSync(file, 'utf-8') }
})

// 書き出し：保存先を選んでもらって書き込む。保存したパス（キャンセル時は null）を返す。
ipcMain.handle('desktop:save-text-file', async (_e, defaultName, content, extensions) => {
  const r = await dialog.showSaveDialog(win, {
    title: '書き出し先を選ぶ',
    defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: extensions.join('・').toUpperCase(), extensions }],
  })
  if (r.canceled || !r.filePath) return null
  fs.writeFileSync(r.filePath, content, 'utf-8')
  return r.filePath
})

app.whenReady().then(() => {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: '表示',
        submenu: [
          { role: 'reload', label: '再読み込み' },
          { role: 'togglefullscreen', label: '全画面' },
          { type: 'separator' },
          { role: 'resetZoom', label: '拡大率をリセット' },
          { role: 'zoomIn', label: '拡大' },
          { role: 'zoomOut', label: '縮小' },
          { type: 'separator' },
          { role: 'toggleDevTools', label: '開発者ツール' },
        ],
      },
    ]),
  )
  createWindow()
})
app.on('window-all-closed', () => app.quit())
