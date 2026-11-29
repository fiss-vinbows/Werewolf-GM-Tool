import { describe, expect, it } from 'vitest'
import { createInitialGameState } from './factory'
import type { ResultClaim } from './types'
import { receivedSeerResults } from './receivedResults'

let order = 0
function claim(kind: ResultClaim['kind'], speakerId: string, targetId: string, result: ResultClaim['result'], retracted = false): ResultClaim {
  order++
  return { id: `c${order}`, eventOrder: order, coId: '', kind, speakerId, targetId, targetDay: 1, announcedDay: 2, result, recordedAt: '', retracted }
}

describe('receivedSeerResults（もらった色）', () => {
  it('予言者CO者からの白・黒を発表順に返し、撤回済み・霊媒・護衛は含めない', () => {
    const g = createInitialGameState()
    g.resultClaims = [
      claim('seer', 'p2', 'p5', 'wolf'),
      claim('medium', 'p3', 'p5', 'not-wolf'),
      claim('guard', 'p4', 'p5', 'guarded'),
      claim('seer', 'p1', 'p5', 'not-wolf'),
      claim('seer', 'p6', 'p5', 'wolf', true),
      claim('seer', 'p1', 'p7', 'wolf'),
    ]
    expect(receivedSeerResults(g, 'p5').map((r) => [r.speakerId, r.result])).toEqual([
      ['p2', 'wolf'],
      ['p1', 'not-wolf'],
    ])
    expect(receivedSeerResults(g, 'p5')[0].speakerName).toBe('プレイヤー2')
    expect(receivedSeerResults(g, 'p8')).toEqual([])
  })
})
