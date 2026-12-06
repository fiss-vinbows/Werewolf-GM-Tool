import type { GameState, Player } from './types'

// 画面の表示上、生存者として見せるか（薄暗くしない・死亡の印を出さない・生存数に数える）。
// その夜に死亡した人（人狼の襲撃・呪殺）は、狩人の護衛の成否に関係なく、昼フェイズに戻るまで生存者として見せる
// （夜の途中で暗くすると、護衛成功で生き返ったことや襲撃先が画面から分かってしまうため。2026-12-06）。
// 進行の判定（投票・夜の対象・勝敗）には使わず、表示だけに使う。
export function isShownAlive(game: GameState, p: Player): boolean {
  if (p.alive) return true
  return game.phase === 'night' && p.death?.phase === 'night' && p.death.day === game.day
}
