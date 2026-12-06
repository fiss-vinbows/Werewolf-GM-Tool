import type { GameState, PlayerId } from './types'

// そのプレイヤーが今、発言（CO・結果公表・撤回）できるか。
// 生存者に加え、その日に処刑された人は夜フェイズに進むまでの遺言の間だけ発言できる。
export function canSpeak(game: GameState, playerId: PlayerId): boolean {
  const p = game.players.find((x) => x.id === playerId)
  if (!p) return false
  if (p.alive) return true
  return isGivingLastWords(game, playerId)
}

// 遺言の時間中か（当日の処刑者で、まだ夜フェイズに進んでいない）。
export function isGivingLastWords(game: GameState, playerId: PlayerId): boolean {
  const p = game.players.find((x) => x.id === playerId)
  return !!p && !p.alive && p.death?.trueCause === 'execution' && p.death.day === game.day && game.phase === 'vote'
}

// 投票中に、今日の最新の投票ラウンドですでに投票したか（投票した人はそのラウンドの間は発言できない）。
// 決選投票のラウンドに移れば、まだ投票していない扱いに戻る。
export function hasVotedThisRound(game: GameState, playerId: PlayerId): boolean {
  if (game.phase !== 'vote') return false
  const round = [...game.voteRounds].reverse().find((r) => r.day === game.day)
  return !!round?.votes.some((v) => v.voterId === playerId)
}

// 投票中に発言（CO・撤回・結果の開示）できるか。投票済みの人は発言できない。
// ただし処刑された人は、投票済みでも遺言の間は発言できる。
export function canSpeakDuringVote(game: GameState, playerId: PlayerId): boolean {
  if (!canSpeak(game, playerId)) return false
  return isGivingLastWords(game, playerId) || !hasVotedThisRound(game, playerId)
}
