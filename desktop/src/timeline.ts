// 右の「記録」欄に出す時系列の一覧を、ゲームの記録（GameState）から作る。
// GM専用の画面なので、夜の行動（襲撃・予言・護衛の実際の結果）も含める。
import { DEFAULT_ROLE_NAMES, type GameState, type PlayerId, type RoleKey, type VoteRound } from '@app/domain/types'
import { formatWolfResult } from '@app/domain/resultLabel'

export type TimelineKind = 'co' | 'result' | 'vote' | 'night' | 'death'

export type TimelineEntry = {
  day: number
  // 同じ日の中での並び順（小さいほど先）。
  order: number
  kind: TimelineKind
  text: string
  // 撤回・変更されたものなど、今は有効でない記録。
  inactive?: boolean
}

const ROUND_LABELS: Record<VoteRound['kind'], string> = {
  normal: '通常投票',
  runoff1: '決選投票',
  runoff2: '再決選投票',
}

// 日の終わり（夜）に並べるための大きな番号。
const NIGHT_ORDER = Number.MAX_SAFE_INTEGER

export function buildTimeline(game: GameState): TimelineEntry[] {
  const name = (id: PlayerId | null | undefined) => game.players.find((p) => p.id === id)?.displayName ?? '（不明）'
  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const style = game.meta.resultLabelStyle
  const entries: TimelineEntry[] = []

  for (const co of game.coRecords) {
    const note = co.status === 'retracted' ? '（撤回）' : co.status === 'changed' ? '（変更）' : ''
    entries.push({
      day: co.day,
      order: co.eventOrder,
      kind: 'co',
      text: `${name(co.playerId)}が${roleName(co.claimedRole)}CO${note}`,
      inactive: co.status !== 'active',
    })
  }

  for (const c of game.resultClaims) {
    const result =
      c.result === 'guarded' ? '護衛' : c.result === 'guard-success' ? '護衛成功' : formatWolfResult(c.result, style)
    const kindLabel = c.kind === 'seer' ? '予言' : c.kind === 'medium' ? '霊媒' : '護衛'
    entries.push({
      day: c.announcedDay,
      order: c.eventOrder,
      kind: 'result',
      text: `${name(c.speakerId)}の${kindLabel}結果：${name(c.targetId)}は${result}（${c.targetDay}日目）${c.retracted ? '（撤回）' : ''}`,
      inactive: c.retracted,
    })
  }

  for (const round of game.voteRounds) {
    if (round.votes.length === 0 && !round.resolved) continue
    // 投票は、その投票の時点までに記録されたCO・結果の後に並べる。
    const after = Math.max(0, ...round.votes.map((v) => v.afterEventOrder ?? 0))
    const tally = new Map<PlayerId, PlayerId[]>()
    for (const v of [...round.votes].sort((a, b) => a.order - b.order)) {
      tally.set(v.targetId, [...(tally.get(v.targetId) ?? []), v.voterId])
    }
    const parts = [...tally.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([target, voters]) => `${name(target)}に${voters.length}票（${voters.map(name).join('・')}）`)
    // 処刑者だけを記録したラウンド（プレイヤー目線）は、票の内訳を出さない。
    let text = round.executionOnly ? '処刑の発表' : `${ROUND_LABELS[round.kind]}：${parts.length > 0 ? parts.join('、') : '票なし'}`
    if (round.resolved) text += round.executedId ? ` → ${name(round.executedId)}を処刑` : ' → 処刑なし'
    entries.push({ day: round.day, order: after + 0.5, kind: 'vote', text })
  }

  // 遺言での推奨襲撃先（人狼・狂人COした処刑者が仲間へ勧めた襲撃先）。
  for (const a of game.attackSuggestions ?? []) {
    entries.push({
      day: a.day,
      order: a.eventOrder,
      kind: 'result',
      text: `${name(a.speakerId)}（${roleName(a.claimedRole)}CO）の遺言：推奨襲撃先は${name(a.targetId)}`,
    })
  }

  for (const n of game.nightRecords) {
    const parts: string[] = []
    if (n.wolf) parts.push(`襲撃：${name(n.wolf.targetId)}${n.wolf.success ? '' : '（失敗）'}`)
    if (n.seer) parts.push(`予言：${name(n.seer.targetId)}は${formatWolfResult(n.seer.result, style)}`)
    if (n.medium) parts.push(`霊媒：${name(n.medium.targetId)}は${formatWolfResult(n.medium.result, style)}`)
    if (n.bodyguard) parts.push(`護衛：${name(n.bodyguard.targetId)}${n.bodyguard.success ? '（成功）' : ''}`)
    if (parts.length > 0) entries.push({ day: n.day, order: NIGHT_ORDER, kind: 'night', text: `夜　${parts.join('／')}` })
  }

  // プレイヤー目線の記録モード：自分の夜の行動のメモと、GMから受け取った結果。
  const NOTE_LABELS = { wolf: '襲撃先', seer: '予言先', medium: '霊媒', guard: '護衛先' } as const
  const notesByDay = new Map<number, string[]>()
  for (const n of game.viewpointNotes ?? []) {
    const result = n.judge ? `は${formatWolfResult(n.judge, style)}` : ''
    notesByDay.set(n.day, [...(notesByDay.get(n.day) ?? []), `${NOTE_LABELS[n.kind]}：${name(n.targetId)}${result}`])
  }
  // 自分が予言者のときにGMから伝えられた初日白（1日目の最初に出す）。
  if (game.meta.viewpoint && game.day1WhiteNotice) {
    entries.push({ day: 1, order: -1, kind: 'result', text: `初日白（自分への通知）：${name(game.day1WhiteNotice)}は${formatWolfResult('not-wolf', style)}` })
  }
  for (const [day, parts] of notesByDay) {
    entries.push({ day, order: NIGHT_ORDER, kind: 'night', text: `夜　自分のメモ　${parts.join('／')}` })
  }

  // 呪殺など、投票・襲撃以外の死亡。
  for (const p of game.players) {
    if (!p.death || p.death.trueCause === 'execution' || p.death.trueCause === 'wolf-attack') continue
    const cause = p.death.trueCause === 'curse' ? '呪殺' : (p.death.publicCause ?? '死亡')
    entries.push({ day: p.death.day, order: NIGHT_ORDER, kind: 'death', text: `${name(p.id)}が${cause}` })
  }

  return entries.sort((a, b) => a.day - b.day || a.order - b.order)
}
