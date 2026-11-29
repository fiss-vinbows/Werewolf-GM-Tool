import { useGameStore } from '../store/gameStore'
import type { PlayerId } from '../domain/types'
import { formatWolfResult } from '../domain/resultLabel'
import { ROLE_COLORS } from '../domain/roleColors'
import { receivedSeerResults, type ReceivedSeerResult } from '../domain/receivedResults'

// 名前の右側に、予言者CO者からもらった色を昼フェイズと同じ白〇／黒〇で並べて表示する。
// 丸の縁は、その結果を出した人の真の役職の色（真の予言者か偽物かをGMが見分けるため）。
// 誰からの結果かは、丸に指を置く・マウスを乗せると出る説明（title）で確認できる。
export function SeerMarks({ playerId }: { playerId: PlayerId }) {
  const game = useGameStore((s) => s.game)
  const results = receivedSeerResults(game, playerId)
  if (results.length === 0) return null
  const label = (r: ReceivedSeerResult) => `${r.speakerName}の予言で${formatWolfResult(r.result, game.meta.resultLabelStyle)}`
  return (
    <span className="seer-marks" aria-label={results.map(label).join('、')}>
      {results.map((r, i) => {
        const speaker = game.players.find((p) => p.id === r.speakerId)
        return (
          <span
            key={i}
            className={`seer-mark judge-history-dot ${r.result === 'wolf' ? 'judge-dot-black' : 'judge-dot-white'}`}
            style={{ borderColor: ROLE_COLORS[speaker?.actualRole ?? 'villager'] }}
            title={`${label(r)}（縁の色は${r.speakerName}の真の役職）`}
          />
        )
      })}
    </span>
  )
}
