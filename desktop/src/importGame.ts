// ブラウザ版の「分析・再現用JSONを書き出す」で作ったファイル（またはこのアプリの games\ の記録）を読み込む。
import type { GameState } from '@app/domain/types'

export type ImportResult = { ok: true; game: GameState } | { ok: false; error: string }

export function parseGameJson(text: string): ImportResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'JSONとして読めませんでした。' }
  }
  const g = data as Partial<GameState> | null
  if (!g || typeof g !== 'object') return { ok: false, error: '記録の形式が違います。' }
  if (!g.meta || typeof g.meta.gameId !== 'string') return { ok: false, error: 'ゲームIDがありません（GM記録ツールの記録ではないようです）。' }
  if (!Array.isArray(g.players) || g.players.length === 0) return { ok: false, error: '参加者の記録がありません。' }
  for (const key of ['coRecords', 'resultClaims', 'voteRounds', 'nightRecords'] as const) {
    if (!Array.isArray(g[key])) return { ok: false, error: `記録の一部（${key}）がありません。` }
  }
  // 「1つ戻る」の控えは読み込んだ時点から作り直す（別の端末の控えを持ち込まない）。
  return { ok: true, game: { ...(g as GameState), history: [] } }
}
