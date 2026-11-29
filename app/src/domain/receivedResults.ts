import type { GameState, PlayerId } from './types'

export type ReceivedSeerResult = { speakerId: PlayerId; speakerName: string; result: 'wolf' | 'not-wolf'; targetDay: number }

// その人が予言者CO者から受けた結果（撤回済みは除く）を、発表の順に返す。
export function receivedSeerResults(game: GameState, playerId: PlayerId): ReceivedSeerResult[] {
  return game.resultClaims
    .filter((c) => c.kind === 'seer' && c.targetId === playerId && !c.retracted && (c.result === 'wolf' || c.result === 'not-wolf'))
    .sort((a, b) => a.eventOrder - b.eventOrder)
    .map((c) => ({
      speakerId: c.speakerId,
      speakerName: game.players.find((p) => p.id === c.speakerId)?.displayName ?? c.speakerId,
      result: c.result as 'wolf' | 'not-wolf',
      targetDay: c.targetDay,
    }))
}
