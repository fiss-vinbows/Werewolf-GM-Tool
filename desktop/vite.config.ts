import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// 画面に表示するバージョンとビルド日（package.json の version を使う）。
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string }
const buildDate = new Date().toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })

// GM記録ツール本体（../app/src）の記録ロジック・ストア・画面部品をコピーせずに読み込む。
const APP_SRC = fileURLToPath(new URL('../app/src', import.meta.url))

// Electron の窓が dist/index.html をファイルとして読み込むため、相対パスでビルドする。
// 開発用サーバーは GM記録ツール（5173）・学習ツール（5174）と重ならないよう 5175 を使う。
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  plugins: [react()],
  resolve: {
    alias: { '@app': APP_SRC },
    // app/src のファイルが app/node_modules の React・zustand を別に読み込むと、
    // フックやストアが2重になって動かないため、このアプリのものに1本化する。
    dedupe: ['react', 'react-dom', 'zustand'],
  },
  server: {
    port: 5175,
    strictPort: true,
    fs: { allow: ['..'] },
  },
})
