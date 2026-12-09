import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, WINNER_LABELS, hasFox, type Winner } from '../domain/types'

// プレイヤー目線の記録モードで、GMが勝敗を発表したときに押すボタン（処刑のあと・朝の発表のとき）。
// 目線モードでは役職が分からないので勝敗を自動で判定しない。押し間違いを防ぐため、もう一度押して確定する。
export function ViewpointWinnerButtons({ label, onFinish }: { label: string; onFinish: (winner: Winner) => void }) {
  const game = useGameStore((s) => s.game)
  const [pending, setPending] = useState<Winner | null>(null)
  const winners: Winner[] = hasFox(game.players.length) ? ['village', 'wolf', 'fox'] : ['village', 'wolf']
  const winnerLabel = (w: Winner) => (w === 'fox' ? `${game.meta.roleNames.fox ?? DEFAULT_ROLE_NAMES.fox}勝利` : WINNER_LABELS[w])

  return (
    <div className="row" style={{ marginTop: 8 }}>
      <span className="hint">{label}</span>
      {winners.map((w) => (
        <button
          key={w}
          onClick={() => {
            if (pending !== w) {
              setPending(w)
              return
            }
            setPending(null)
            onFinish(w)
          }}
        >
          {pending === w ? `もう一度押すと「${winnerLabel(w)}」で終了` : `${winnerLabel(w)}で終了`}
        </button>
      ))}
    </div>
  )
}
