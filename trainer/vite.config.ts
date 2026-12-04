import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'

// 画面に表示するバージョン（package.json の version を使う）。
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string }

// Electron の窓が dist/ を独自スキーム app:// で読み込むため、相対パスでビルドする。
// 開発用サーバーは GM記録ツール（5173）と重ならないよう 5174 を使う。
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react()],
  server: {
    port: 5174,
    // GM記録ツールのルール定義（../app/src/domain）を読み込むため、1つ上のフォルダも許可する。
    fs: { allow: ['..'] },
  },
})
