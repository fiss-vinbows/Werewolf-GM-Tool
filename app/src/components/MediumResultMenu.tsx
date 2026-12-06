import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, type PlayerId } from '../domain/types'
import { formatWolfResult } from '../domain/resultLabel'
import { HoldListMenu, type HoldListItem } from './HoldListMenu'

// 霊媒師COの人の白丸・黒丸を押しっぱなしにしたときのメニュー。
// 霊媒の対象は処刑された人に決まっているので、処刑された日の順に並べて選ばせる。
//   例：1日目（うみ：公表済み）／2日目（くう）
// すでにこの人が結果を公表した相手は「公表済み」として選べなくする（直すときは訂正してから）。
export function MediumResultMenu({
  speakerId,
  result,
  x,
  y,
  onClose,
}: {
  speakerId: PlayerId
  result: 'wolf' | 'not-wolf'
  x: number
  y: number
  onClose: () => void
}) {
  const game = useGameStore((s) => s.game)
  const addJudgmentByDrag = useGameStore((s) => s.addJudgmentByDrag)
  const mediumName = game.meta.roleNames.medium ?? DEFAULT_ROLE_NAMES.medium

  const executed = game.players
    .filter((p) => !p.alive && p.death?.trueCause === 'execution' && p.id !== speakerId)
    .sort((a, b) => (a.death?.day ?? 0) - (b.death?.day ?? 0))
  const published = new Set(
    game.resultClaims.filter((c) => c.speakerId === speakerId && c.kind === 'medium' && !c.retracted).map((c) => c.targetId),
  )
  const items: HoldListItem[] = executed.map((p) => {
    const done = published.has(p.id)
    return {
      key: p.id,
      label: `${p.death?.day}日目（${p.displayName}${done ? '：公表済み' : ''}）`,
      disabled: done,
      onSelect: () => addJudgmentByDrag(speakerId, p.id, result, 'medium'),
    }
  })

  return (
    <HoldListMenu
      x={x}
      y={y}
      title={`${mediumName}の結果：${formatWolfResult(result, 'black-white')}`}
      items={items}
      emptyText="処刑された人はまだいません"
      onClose={onClose}
    />
  )
}
