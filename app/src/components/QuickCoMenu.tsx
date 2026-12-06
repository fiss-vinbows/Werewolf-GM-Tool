import { FlickMenu, type FlickItem } from './FlickMenu'
import type { FlickDir } from './flickDirection'
import { useUiStore } from '../store/uiStore'
import type { FlickCoAction } from '../domain/flickLayout'
import { useGameStore } from '../store/gameStore'
import { ROLE_COLORS } from '../domain/roleColors'
import { DEFAULT_ROLE_NAMES, type PlayerId, type RoleKey } from '../domain/types'
import { canSpeak, isGivingLastWords } from '../domain/speech'
import { undisclosedTrueResults } from '../domain/ai/coPlan'

// 撤回・誤記取消の選択肢の色（役職の色と見分けるため灰色にする）。
const FLICK_EDIT_COLOR = '#7f8c8d'

// クイックCOシステムのメニュー（昼のCOボードと、デスクトップ版の投票ボードで共通）。
// 名前を押した位置に出し、押したまま選んだ方向のCO・撤回・誤記取消を記録する。
//  duringVote … 投票中のCOとして記録する（何票目の後のCOかを残す。処刑された人の遺言中なら「遺言」と記録する）。
export function QuickCoMenu({
  playerId,
  x,
  y,
  duringVote = false,
  onClose,
}: {
  playerId: PlayerId
  x: number
  y: number
  duringVote?: boolean
  onClose: () => void
}) {
  const game = useGameStore((s) => s.game)
  const addCoRecord = useGameStore((s) => s.addCoRecord)
  const changeCoRecord = useGameStore((s) => s.changeCoRecord)
  const retractCoRecord = useGameStore((s) => s.retractCoRecord)
  const eraseCoRecord = useGameStore((s) => s.eraseCoRecord)
  const discloseTrueResults = useGameStore((s) => s.discloseTrueResults)
  // 配置は設定画面で変更できる（表示設定として保存）。
  const flickLayout = useUiStore((s) => s.flickCoLayout)

  const p = game.players.find((pl) => pl.id === playerId)
  if (!p) return null
  const activeCo = game.coRecords.find((c) => c.playerId === p.id && c.status === 'active')
  const speakable = canSpeak(game, p.id) // 死亡したプレイヤーは新たにCOしない（遺言中を除く）。
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]

  function recordCo(role: RoleKey) {
    if (!p || !canSpeak(game, p.id)) return
    const existing = game.coRecords.find((c) => c.playerId === p.id && c.status === 'active')
    if (existing?.claimedRole === role) return
    // 投票中は「何票目の後か」、遺言中は「遺言」を添える（ブラウザ版の投票画面と同じ記録の形）。
    const extra = !duringVote ? {} : isGivingLastWords(game, p.id) ? { note: '遺言' } : { afterVoteCount: game.voteEventCounter }
    if (existing) {
      changeCoRecord({ previousCoId: existing.id, playerId: p.id, claimedRole: role, day: game.day, ...extra })
    } else {
      addCoRecord({ playerId: p.id, claimedRole: role, day: game.day, ...extra })
    }
  }

  const items: FlickItem[] = []
  for (const [dir, action] of Object.entries(flickLayout) as [FlickDir, FlickCoAction | null][]) {
    if (action === null) continue
    if (action === 'retract') {
      if (activeCo && speakable) items.push({ dir, label: '撤回', color: FLICK_EDIT_COLOR, onSelect: () => retractCoRecord(activeCo.id) })
    } else if (action === 'erase') {
      if (activeCo) items.push({ dir, label: '誤記取消', color: FLICK_EDIT_COLOR, onSelect: () => eraseCoRecord(activeCo.id) })
    } else if ((action === 'seer' || action === 'medium') && speakable && activeCo?.claimedRole === action) {
      // 真の予言者・霊媒師だけ：その役職でCO中は、この方向（今COしている役職なので本来は空く）を
      // 「まだ公表していない正しい結果をまとめて開示」に使う。騙りには出さない。
      const role = action
      const pending = undisclosedTrueResults(game, p.id, role)
      if (pending.length > 0) {
        items.push({
          dir,
          label: `結果開示（${pending.length}）`,
          color: ROLE_COLORS[role],
          onSelect: () => discloseTrueResults(p.id, role),
        })
      }
    } else if (speakable && activeCo?.claimedRole !== action) {
      // 今COしている役職は選んでも何も起きないので出さない。
      // 人狼・狂人のCOは特定の状況でしか使わないので小さく出す（押し間違いを減らす）。
      const small = action === 'wolf' || action === 'madman'
      items.push({ dir, label: roleName(action), color: ROLE_COLORS[action], small, onSelect: () => recordCo(action) })
    }
  }
  return <FlickMenu x={x} y={y} centerLabel={p.displayName} items={items} onClose={onClose} />
}
