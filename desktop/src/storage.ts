// 記録の保存先を、ブラウザ内（localStorage）からPCのデータフォルダのファイルに切り替える。
//  autosave/<ストア名>.json … 進行中の状態（誤終了・停電からの復旧用）
//  games/<ゲームID>.json    … 試合ごとの記録（登録が終わった試合だけ。新しい試合を始めても残る）
import { createJSONStorage, type StateStorage } from 'zustand/middleware'
import { useGameStore } from '@app/store/gameStore'
import { useRosterStore } from '@app/store/rosterStore'
import { useUiStore } from '@app/store/uiStore'
import type { GameState } from '@app/domain/types'
import { desktopApi } from './platform'
import { useDesktopUiStore } from './desktopUiStore'

const WRITE_DELAY_MS = 400

// 操作のたびに書き込むとディスクへの負担が大きいため、少し待ってまとめて書く。
const pending = new Map<string, string>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

function scheduleWrite(rel: string, content: string) {
  pending.set(rel, content)
  const old = timers.get(rel)
  if (old) clearTimeout(old)
  timers.set(
    rel,
    setTimeout(() => {
      timers.delete(rel)
      const latest = pending.get(rel)
      pending.delete(rel)
      if (latest !== undefined) void desktopApi.writeText(rel, latest).catch((e) => console.error('保存に失敗しました', rel, e))
    }, WRITE_DELAY_MS),
  )
}

// 窓を閉じる直前に、まだ書いていない内容を同期で書き込む。
export function flushPendingWrites() {
  for (const [rel, content] of pending) desktopApi.writeTextSync(rel, content)
  pending.clear()
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
}

const autosavePath = (name: string) => `autosave/${name}.json`

const fileStateStorage: StateStorage = {
  getItem: (name) => desktopApi.readText(autosavePath(name)),
  setItem: (name, value) => scheduleWrite(autosavePath(name), value),
  removeItem: (name) => desktopApi.remove(autosavePath(name)),
}

// 試合ごとの記録のファイル名。ゲームIDは英数字とハイフンだけだが、念のため使えない文字を置き換える。
export function gameArchivePath(game: GameState): string {
  return `games/${game.meta.gameId.replace(/[^A-Za-z0-9_-]/g, '_')}.json`
}

// 試合として残す価値があるか（プレイヤー登録が終わって昼以降に進んだ試合だけを残す）。
export function shouldArchive(game: GameState): boolean {
  return game.phase !== 'setup' || game.finished
}

// 試合ごとの記録の中身。「1つ戻る」用の控え（history）は大きいので除く。
export function archiveContent(game: GameState): string {
  return JSON.stringify({ ...game, history: [] }, null, 2)
}

// 4つのストア（試合・参加者名簿・表示設定・デスクトップ版の表示設定）の保存先をファイルに切り替え、ファイルから読み直す。
// ファイルがまだない初回は、今の状態をそのまま使う。
export async function setupFilePersistence() {
  const storage = createJSONStorage(() => fileStateStorage)
  for (const store of [useGameStore, useRosterStore, useUiStore, useDesktopUiStore]) {
    // ストアごとに状態の型が違うが、保存先の差し替えだけなので型を緩めて扱う。
    const p = store.persist as unknown as { setOptions: (o: { storage: typeof storage }) => void; rehydrate: () => Promise<void> }
    p.setOptions({ storage })
    await p.rehydrate()
  }

  // 試合ごとの記録を書く。
  let lastArchived = ''
  const archive = (game: GameState) => {
    if (!shouldArchive(game)) return
    const content = archiveContent(game)
    if (content === lastArchived) return
    lastArchived = content
    scheduleWrite(gameArchivePath(game), content)
  }
  archive(useGameStore.getState().game)
  useGameStore.subscribe((s) => archive(s.game))

  window.addEventListener('beforeunload', flushPendingWrites)
}
