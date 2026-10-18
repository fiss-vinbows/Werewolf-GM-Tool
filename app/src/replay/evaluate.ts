// リプレイ評価：対局記録の各投票の時点で「AIならどこへ投票したか」を再現し、真の配役と照らして採点する。
// 精度の基準は「投票の情報や予言者の結果を論理的に評価できているか」（2026-10-18、ユーザー指定）。
import type { GameState, PlayerId, RoleKey } from '../domain/types'
import { buildAiView, type AiView } from '../domain/ai/view'
import { decideVote } from '../domain/ai/vote'
import { activeClaimants, adoptedMediumResults, seerClaims } from '../domain/ai/analysis'
import { DEFAULT_AI_PARAMS, type AiParams } from '../domain/ai/params'
import { seededRng } from '../sim/simulate'
import { gameBeforeVote } from './snapshot'

const VILLAGE_SIDE: RoleKey[] = ['villager', 'seer', 'medium', 'bodyguard']

// 投票の時点ひとつ分の採点結果。視点は「その票を投じた村人陣営のプレイヤー」。
export type DecisionPoint = {
  game: string
  day: number
  kind: string
  voterRole: RoleKey
  seerCoCount: number
  // AIの投票先の確率分布（乱数を変えて何度も判断させた割合）。
  aiWolfProb: number // AIの票が人狼に入る確率
  aiEvilProb: number // 人狼または狂人に入る確率
  aiRoleHolderProb: number // 本物の予言者・霊媒師・狩人に入る確率（村の損失）
  actualWolf: boolean // 記録上の実際の票が人狼に入ったか
  randomWolf: number // 投票可能な人からランダムに選んだ場合に人狼に入る確率
  rule: string // AIが主に使った判断ルール（最も多かった理由）
  ruleWolfProb: Map<string, { prob: number; wolfProb: number }>
  // 予言者CO者が2人以上いる場面：真の予言者・偽の予言者それぞれへの投票確率。
  trueSeerProb: number | null
  fakeSeerProb: number | null
  contradictions: Contradiction[]
}

// 論理チェック①：「人狼に投票した実績がある人」へ予言者CO者が黒を出している場面。
// 例：自分が霊媒師で、人狼だと分かっている処刑者に投票したAさんに、予言者から黒が出た。
// 人狼が仲間に投票することは少ないので、その黒は疑わしく、出した予言者が偽物である可能性が高い。
export type Contradiction = {
  key: string // 同じ場面を数え直さないための識別子（試合・予言者・対象）
  speakerIsTrueSeer: boolean
  targetIsWolf: boolean
  aiTargetProb: number // 黒を出された人へのAIの投票確率
  aiSpeakerProb: number // 黒を出した予言者CO者へのAIの投票確率
}

export type EvalOptions = { samples: number; params: AiParams }

export const DEFAULT_EVAL_OPTIONS: EvalOptions = { samples: 100, params: DEFAULT_AI_PARAMS }

export function evaluateGame(game: GameState, label: string, opts: EvalOptions = DEFAULT_EVAL_OPTIONS): DecisionPoint[] {
  const roleOf = (id: PlayerId): RoleKey => game.players.find((p) => p.id === id)?.actualRole ?? 'villager'
  const trueSeer = game.players.find((p) => p.actualRole === 'seer')?.id
  // 長い名前から順に伏せ字にする（「山田」と「山田太郎」のような部分一致を避けるため）。
  const names = game.players.map((p) => p.displayName).filter(Boolean).sort((a, b) => b.length - a.length)
  const points: DecisionPoint[] = []

  for (const round of game.voteRounds) {
    for (const vote of round.votes) {
      const voterRole = roleOf(vote.voterId)
      if (!VILLAGE_SIDE.includes(voterRole)) continue
      const snap = gameBeforeVote(game, round, vote)
      let view: AiView
      try {
        view = buildAiView(snap, vote.voterId, { currentRoundId: round.id })
      } catch {
        continue
      }
      const input = { id: round.id, kind: round.kind, candidateIds: round.candidateIds }

      // 乱数を変えて何度も判断させ、投票先の確率分布を作る。
      const dist = new Map<PlayerId, number>()
      const rules = new Map<string, number>()
      const ruleTargets = new Map<string, Map<PlayerId, number>>()
      let ok = 0
      for (let i = 0; i < opts.samples; i++) {
        try {
          const d = decideVote(view, input, seededRng(1000 + i), opts.params)
          dist.set(d.targetId, (dist.get(d.targetId) ?? 0) + 1)
          const rule = ruleOf(d.reasons[d.reasons.length - 1] ?? '', names)
          rules.set(rule, (rules.get(rule) ?? 0) + 1)
          const rt = ruleTargets.get(rule) ?? new Map<PlayerId, number>()
          rt.set(d.targetId, (rt.get(d.targetId) ?? 0) + 1)
          ruleTargets.set(rule, rt)
          ok++
        } catch {
          // 投票できる相手がいない場合など
        }
      }
      if (ok === 0) continue
      const prob = (pred: (id: PlayerId) => boolean) => [...dist].filter(([id]) => pred(id)).reduce((a, [, n]) => a + n, 0) / ok
      const legal =
        round.kind === 'normal'
          ? view.players.filter((p) => p.alive && p.id !== vote.voterId).map((p) => p.id)
          : round.candidateIds.filter((id) => id !== vote.voterId)
      const ruleWolfProb = new Map<string, { prob: number; wolfProb: number }>()
      for (const [rule, n] of rules) {
        const wolves = [...(ruleTargets.get(rule) ?? [])].filter(([id]) => roleOf(id) === 'wolf').reduce((a, [, m]) => a + m, 0)
        ruleWolfProb.set(rule, { prob: n / ok, wolfProb: wolves / n })
      }

      const seers = activeClaimants(view, 'seer')
      const otherSeers = seers.filter((id) => id !== vote.voterId)
      let trueSeerProb: number | null = null
      let fakeSeerProb: number | null = null
      if (seers.length >= 2 && voterRole !== 'seer') {
        const aliveSeers = otherSeers.filter((id) => legal.includes(id))
        const t = aliveSeers.filter((id) => id === trueSeer)
        const f = aliveSeers.filter((id) => id !== trueSeer)
        if (t.length > 0) trueSeerProb = prob((id) => t.includes(id))
        if (f.length > 0) fakeSeerProb = prob((id) => f.includes(id)) / f.length
      }

      points.push({
        game: label,
        day: round.day,
        kind: round.kind,
        voterRole,
        seerCoCount: seers.length,
        aiWolfProb: prob((id) => roleOf(id) === 'wolf'),
        aiEvilProb: prob((id) => roleOf(id) === 'wolf' || roleOf(id) === 'madman'),
        aiRoleHolderProb: prob((id) => ['seer', 'medium', 'bodyguard'].includes(roleOf(id))),
        actualWolf: roleOf(vote.targetId) === 'wolf',
        randomWolf: legal.length > 0 ? legal.filter((id) => roleOf(id) === 'wolf').length / legal.length : 0,
        rule: [...rules].sort((a, b) => b[1] - a[1])[0][0],
        ruleWolfProb,
        trueSeerProb,
        fakeSeerProb,
        contradictions: findContradictions(view, label, roleOf, legal, prob),
      })
    }
  }
  return points
}

function findContradictions(
  view: AiView,
  label: string,
  roleOf: (id: PlayerId) => RoleKey,
  legal: PlayerId[],
  prob: (pred: (id: PlayerId) => boolean) => number,
): Contradiction[] {
  // 視点の人から見て人狼と分かっている処刑者（自分の霊媒結果・確定霊媒師・霊媒CO者全員一致）。
  const adopted = adoptedMediumResults(view)
  const knownWolves = new Set([...adopted].filter(([, r]) => r === 'wolf').map(([id]) => id))
  if (knownWolves.size === 0) return []
  const result: Contradiction[] = []
  for (const c of seerClaims(view)) {
    if (c.result !== 'wolf' || c.speakerId === view.selfId || !legal.includes(c.targetId)) continue
    const votedWolf = view.voteRounds.some(
      (r) => r.resolved && r.kind === 'normal' && r.votes.some((v) => v.voterId === c.targetId && knownWolves.has(v.targetId)),
    )
    if (!votedWolf) continue
    result.push({
      key: `${label}/${c.speakerId}/${c.targetId}`,
      speakerIsTrueSeer: roleOf(c.speakerId) === 'seer',
      targetIsWolf: roleOf(c.targetId) === 'wolf',
      aiTargetProb: prob((id) => id === c.targetId),
      aiSpeakerProb: legal.includes(c.speakerId) ? prob((id) => id === c.speakerId) : 0,
    })
  }
  return result
}

// 判断理由の文から、人名などを除いた「ルール名」を取り出す。
function ruleOf(reason: string, names: string[]): string {
  for (const n of names) reason = reason.split(n).join('○○')
  return reason.split(/[（(:：→]/)[0].trim() || '（理由なし）'
}

// ---- 集計 ----

const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const avg = (xs: number[]) => (xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)

const ROLE_LABELS: Record<string, string> = { villager: '村人', seer: '予言者', medium: '霊媒師', bodyguard: '狩人' }

export function formatReport(points: DecisionPoint[], gameCount: number, sourceLabel: string): string {
  const lines: string[] = []
  const row = (label: string, ps: DecisionPoint[]) =>
    `  ${label.padEnd(14, '　')} 件数${String(ps.length).padStart(5)}　AI ${pct(avg(ps.map((p) => p.aiWolfProb))).padStart(6)}　記録上の実際の票 ${pct(avg(ps.map((p) => (p.actualWolf ? 1 : 0)))).padStart(6)}　ランダム ${pct(avg(ps.map((p) => p.randomWolf))).padStart(6)}`

  lines.push(`■ リプレイ評価（${sourceLabel}・${gameCount}試合・判断の時点${points.length}件）`)
  lines.push('  各投票の時点で、その票を投じた村人陣営の人の立場からAIに判断させ、票が人狼に入る確率を比べます。')
  lines.push('')
  lines.push('【1】票が人狼に入る確率（高いほど良い）')
  lines.push(row('全体', points))
  for (const r of ['villager', 'seer', 'medium', 'bodyguard'] as RoleKey[]) {
    const ps = points.filter((p) => p.voterRole === r)
    if (ps.length > 0) lines.push(row(`視点：${ROLE_LABELS[r]}`, ps))
  }
  const days = [...new Set(points.map((p) => p.day))].sort((a, b) => a - b)
  for (const d of days) lines.push(row(`${d}日目`, points.filter((p) => p.day === d)))
  for (const n of [1, 2, 3]) {
    const ps = points.filter((p) => (n === 3 ? p.seerCoCount >= 3 : p.seerCoCount === n))
    if (ps.length > 0) lines.push(row(`予言者${n}CO${n === 3 ? '以上' : ''}`, ps))
  }
  lines.push(`  人狼陣営（狂人を含む）に入る確率：AI ${pct(avg(points.map((p) => p.aiEvilProb)))}`)
  lines.push(`  本物の役職者（予言者・霊媒師・狩人）に入る確率：AI ${pct(avg(points.map((p) => p.aiRoleHolderProb)))}（低いほど良い）`)

  lines.push('')
  lines.push('【2】判断ルール別（AIがそのルールで投票したときに人狼に入った割合）')
  const byRule = new Map<string, { weight: number; wolf: number }>()
  for (const p of points) {
    for (const [rule, { prob, wolfProb }] of p.ruleWolfProb) {
      const e = byRule.get(rule) ?? { weight: 0, wolf: 0 }
      e.weight += prob
      e.wolf += prob * wolfProb
      byRule.set(rule, e)
    }
  }
  for (const [rule, e] of [...byRule].sort((a, b) => b[1].weight - a[1].weight)) {
    lines.push(`  ${pct(e.wolf / e.weight).padStart(6)}　（${e.weight.toFixed(0).padStart(5)}件相当）${rule}`)
  }

  lines.push('')
  lines.push('【3】予言者CO者が2人以上いる場面での、予言者CO者への投票確率')
  const tp = points.filter((p) => p.trueSeerProb !== null).map((p) => p.trueSeerProb!)
  const fp = points.filter((p) => p.fakeSeerProb !== null).map((p) => p.fakeSeerProb!)
  lines.push(`  本物の予言者へ：${pct(avg(tp))}（${tp.length}件・低いほど良い）`)
  lines.push(`  偽の予言者1人あたり：${pct(avg(fp))}（${fp.length}件・高いほど良い）`)

  lines.push('')
  lines.push('【4】論理チェック①：人狼に投票した実績のある人へ、予言者CO者が黒を出した場面')
  const cs = points.flatMap((p) => p.contradictions)
  if (cs.length === 0) {
    lines.push('  該当する場面はありませんでした。')
  } else {
    const unique = new Map(cs.map((c) => [c.key, c]))
    const u = [...unique.values()]
    lines.push(`  場面の数：${u.length}件（判断の時点としては${cs.length}件）`)
    lines.push(`  黒を出した予言者CO者が偽物だった割合：${pct(avg(u.map((c) => (c.speakerIsTrueSeer ? 0 : 1))))}`)
    lines.push(`  黒を出された人が本当に人狼だった割合（身内切り）：${pct(avg(u.map((c) => (c.targetIsWolf ? 1 : 0))))}`)
    lines.push(`  AIが黒を出された人へ投票する確率：${pct(avg(cs.map((c) => c.aiTargetProb)))}`)
    lines.push(`  AIが黒を出した予言者CO者へ投票する確率：${pct(avg(cs.map((c) => c.aiSpeakerProb)))}`)
  }
  return lines.join('\n')
}
