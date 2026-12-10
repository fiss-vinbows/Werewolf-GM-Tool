import { FlickMenu, type FlickItem } from './FlickMenu'
import type { FlickDir } from './flickDirection'
import { useUiStore } from '../store/uiStore'
import type { FlickCoAction } from '../domain/flickLayout'
import { useGameStore } from '../store/gameStore'
import { ROLE_COLORS } from '../domain/roleColors'
import { DEFAULT_ROLE_NAMES, type PlayerId, type RoleKey } from '../domain/types'
import { canSpeak, canSpeakDuringVote, isGivingLastWords } from '../domain/speech'
import { undisclosedTrueResults } from '../domain/ai/coPlan'

// 撤回・誤記取消の選択肢の色（役職の色と見分けるため灰色にする）。
const FLICK_EDIT_COLOR = '#7f8c8d'

// 「推奨襲撃先」を置く方向の優先順（空いている最初の方向に置く）。COしていない人は撤回の方向（左下）が空く。
const SUGGEST_DIR_ORDER: FlickDir[] = ['sw', 'se', 's', 'w', 'e', 'n', 'nw', 'ne']

// クイックCOシステムのメニュー（昼のCOボードと、デスクトップ版の投票ボードで共通）。
// 名前を押した位置に出し、押したまま選んだ方向のCO・撤回・誤記取消を記録する（設定「2回タップ」なら、選択肢をタップして記録する）。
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
  const addAttackSuggestion = useGameStore((s) => s.addAttackSuggestion)
  const removeAttackSuggestion = useGameStore((s) => s.removeAttackSuggestion)
  // 配置は設定画面で変更できる（表示設定として保存）。
  const flickLayout = useUiStore((s) => s.flickCoLayout)
  const tap = useUiStore((s) => s.quickInputMode) === 'tap'

  const p = game.players.find((pl) => pl.id === playerId)
  if (!p) return null
  const activeCo = game.coRecords.find((c) => c.playerId === p.id && c.status === 'active')
  // 死亡したプレイヤーは新たにCOしない（遺言中を除く）。投票中は、投票済みの人も発言できないので、誤記取消だけを出す。
  const speakable = duringVote ? canSpeakDuringVote(game, p.id) : canSpeak(game, p.id)
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]

  function recordCo(role: RoleKey) {
    if (!p || !speakable) return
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
    } else if (action === 'evil') {
      // 人狼・狂人のCOは、1つの方向に上下2段（それぞれ半分の高さ）で出す。今COしている役職の段は出さない。
      if (speakable) {
        if (activeCo?.claimedRole !== 'wolf')
          items.push({ dir, half: 'top', label: roleName('wolf'), color: ROLE_COLORS.wolf, onSelect: () => recordCo('wolf') })
        if (activeCo?.claimedRole !== 'madman')
          items.push({ dir, half: 'bottom', label: roleName('madman'), color: ROLE_COLORS.madman, onSelect: () => recordCo('madman') })
      }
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
      items.push({ dir, label: roleName(action), color: ROLE_COLORS[action], onSelect: () => recordCo(action) })
    }
  }
  // 遺言で人狼・狂人をCOした処刑者がいるときは、生存者のメニューの空いている方向に
  // 「推奨襲撃先」（その処刑者が仲間に勧めた襲撃先として記録）を出す。記録済みなら「推奨取消」にする。
  // 「推奨襲撃先」は1行だとマスに入りきらず「先」がはみ出すので、「推奨／襲撃先」の2行にする。
  const lastWords = duringVote ? game.players.find((x) => isGivingLastWords(game, x.id)) : undefined
  const lastWordsCo = lastWords && game.coRecords.find((c) => c.playerId === lastWords.id && c.status === 'active')
  if (lastWords && p.alive && (lastWordsCo?.claimedRole === 'wolf' || lastWordsCo?.claimedRole === 'madman')) {
    const used = new Set(items.map((i) => i.dir))
    const dir = SUGGEST_DIR_ORDER.find((d) => !used.has(d))
    const existing = (game.attackSuggestions ?? []).find((a) => a.speakerId === lastWords.id && a.day === game.day && a.targetId === p.id)
    if (dir) {
      items.push(
        existing
          ? { dir, label: '推奨取消', color: FLICK_EDIT_COLOR, onSelect: () => removeAttackSuggestion(existing.id) }
          : { dir, label: '推奨\n襲撃先', color: ROLE_COLORS.wolf, onSelect: () => addAttackSuggestion(lastWords.id, p.id) },
      )
    }
  }
  return <FlickMenu x={x} y={y} centerLabel={p.displayName} items={items} tap={tap} onClose={onClose} />
}
