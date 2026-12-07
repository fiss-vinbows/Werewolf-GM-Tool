import { useGameStore } from '../store/gameStore'
import { viewpointSelf } from '../domain/viewpoint'

// プレイヤー目線の記録モードで、自分が予言者のときにGMから伝えられた初日白を選ぶ部品（登録画面だけで使う）。
// 記録先はGMとしての記録と同じ game.day1WhiteNotice（自分以外の1人。未選択は null）。

// 名前の札を並べて選ぶ（もう一度押すと外す）。
export function ViewpointDay1WhitePicker() {
  const game = useGameStore((s) => s.game)
  const setDay1WhiteNotice = useGameStore((s) => s.setDay1WhiteNotice)
  const self = viewpointSelf(game)
  return (
    <div className="chip-row">
      {game.players
        .filter((p) => p.id !== self?.id)
        .map((p) => {
          const on = game.day1WhiteNotice === p.id
          return (
            <button
              key={p.id}
              className={`member-chip${on ? ' on' : ''}`}
              aria-pressed={on}
              onClick={() => setDay1WhiteNotice(on ? null : p.id)}
            >
              {p.displayName}
            </button>
          )
        })}
    </div>
  )
}
