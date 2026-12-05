// Electron のメインプロセスとのやり取り（preload.cjs が window.desktopApi として渡す）。
// ブラウザで開発用サーバーを直接開いたときは Electron がないため、localStorage を使う代わりの実装で動かす。

export type DesktopApi = {
  dataDir: () => Promise<string>
  readText: (rel: string) => Promise<string | null>
  writeText: (rel: string, content: string) => Promise<void>
  writeTextSync: (rel: string, content: string) => boolean
  remove: (rel: string) => Promise<void>
  openDataDir: () => Promise<void>
  openTextFile: (title: string, extensions: string[]) => Promise<{ name: string; content: string } | null>
  saveTextFile: (defaultName: string, content: string, extensions: string[]) => Promise<string | null>
}

declare global {
  interface Window {
    desktopApi?: DesktopApi
  }
}

const BROWSER_PREFIX = 'wolf-desktop-file:'

// 開発用：ブラウザだけで画面を確かめるための代わりの実装（ファイルの代わりに localStorage を使う）。
const browserFallback: DesktopApi = {
  dataDir: async () => '（ブラウザで開いているため、データはこのブラウザ内に保存しています）',
  readText: async (rel) => localStorage.getItem(BROWSER_PREFIX + rel),
  writeText: async (rel, content) => localStorage.setItem(BROWSER_PREFIX + rel, content),
  writeTextSync: (rel, content) => {
    localStorage.setItem(BROWSER_PREFIX + rel, content)
    return true
  },
  remove: async (rel) => localStorage.removeItem(BROWSER_PREFIX + rel),
  openDataDir: async () => {
    window.alert('ブラウザで開いているため、データフォルダはありません。')
  },
  openTextFile: (_title, extensions) =>
    new Promise((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = extensions.map((e) => `.${e}`).join(',')
      input.onchange = async () => {
        const file = input.files?.[0]
        resolve(file ? { name: file.name, content: await file.text() } : null)
      }
      input.click()
    }),
  saveTextFile: async (defaultName, content) => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = defaultName
    a.click()
    URL.revokeObjectURL(url)
    return defaultName
  },
}

export const isElectron = typeof window !== 'undefined' && !!window.desktopApi
export const desktopApi: DesktopApi = (typeof window !== 'undefined' && window.desktopApi) || browserFallback
