// AIの夜行動（仕様5-2・方針C-3・5-4-1・5-4-2）。ルールベースの純関数。
import type { PlayerId } from '../types'
import { activeClaimants, confirmedWhites, everClaimants, lastDayFinalCounts, nameOf, singleCoHolders } from './analysis'
import type { Rng } from './vote'
import type { AiView } from './view'
import { inferRoles, type Inference } from './inference'
import { DEFAULT_AI_PARAMS, type AiParams } from './params'

// night-rule-5（2026-12-06）：予言者COが3人以上で2人以上処刑された後は、確定霊媒師の護衛を重く選ぶ。
export const AI_NIGHT_POLICY_VERSION = 'night-rule-5'

export type NightDecisionResult = { targetId: PlayerId; reasons: string[] }

// 狩人AIの護衛方針。other=予言者・霊媒師以外の通常護衛、solid=堅実（役職者→確定白→低得票者）、throwaway=捨て護衛。
export type GuardMode = 'seer' | 'medium' | 'other' | 'solid' | 'throwaway'
export type GuardDecisionResult = NightDecisionResult & { mode: GuardMode }

const SPECIAL_ROLES = ['seer', 'medium', 'bodyguard'] as const

function aliveOthers(view: AiView): PlayerId[] {
  return view.players.filter((p) => p.alive && p.id !== view.selfId).map((p) => p.id)
}

function pickRandom(rng: Rng, ids: PlayerId[]): PlayerId {
  return ids[Math.min(ids.length - 1, Math.floor(rng() * ids.length))]
}

// 重みに比例してランダムに選ぶ。
function weightedPick(rng: Rng, ids: PlayerId[], weight: (id: PlayerId) => number): PlayerId {
  const ws = ids.map((id) => Math.max(weight(id), 1e-9))
  let r = rng() * ws.reduce((a, b) => a + b, 0)
  for (let i = 0; i < ids.length; i++) {
    r -= ws[i]
    if (r < 0) return ids[i]
  }
  return ids[ids.length - 1]
}

const pct = (x: number | undefined) => `${Math.round((x ?? 0) * 100)}%`
// 人狼陣営（人狼または狂人）である確率。
const pEvil = (inf: Inference, id: PlayerId) => (inf.pWolf.get(id) ?? 0) + (inf.pMadman.get(id) ?? 0)

// 直近の昼の最終得票数が最少（low）／最多（high）の人。同数ならランダム。
function pickByVotes(view: AiView, rng: Rng, ids: PlayerId[], which: 'low' | 'high'): PlayerId {
  const counts = lastDayFinalCounts(view)
  const values = ids.map((id) => counts.get(id) ?? 0)
  const target = which === 'low' ? Math.min(...values) : Math.max(...values)
  return pickRandom(
    rng,
    ids.filter((_, i) => values[i] === target),
  )
}

// 予言対象の選択（方針C-3）。役職CO者と予言済みの人を除いてランダム。
// 推理あり（night-rule-4）：通常候補のうち、人狼確率が50％に近い（白か黒かまだ分からない）人ほど選ばれやすくする。
// 人狼らしさがほぼ決まっている人を占っても新しい情報が少ないため。
export function decideSeerTarget(view: AiView, rng: Rng = Math.random, params: AiParams = DEFAULT_AI_PARAMS): NightDecisionResult {
  const reasons: string[] = []
  const others = aliveOthers(view)
  if (others.length === 0) throw new Error('予言可能な対象がいません')
  const seen = new Set(view.ownSeerResults.map((r) => r.targetId))
  // 役職CO者に加え、自分で人狼・狂人を名乗った人も予言する必要が薄いので除外する（B-7、2026-10-04確定）。
  const coHolders = new Set([...SPECIAL_ROLES, 'wolf' as const, 'madman' as const].flatMap((r) => activeClaimants(view, r)))
  const normal = others.filter((id) => !seen.has(id) && !coHolders.has(id))
  if (normal.length > 0 && params.inference) {
    const inf = inferRoles(view, params)
    const unknown = (id: PlayerId) => {
      const p = inf.pWolf.get(id) ?? 0
      return 4 * p * (1 - p) // 50％で最大1、0％・100％で0
    }
    const ranked = [...normal].sort((a, b) => unknown(b) - unknown(a))
    reasons.push(`役職CO者・人狼CO者・狂人CO者・予言済みを除く${normal.length}人から、推理で白黒が分からない人を優先`)
    reasons.push(`推理（人狼確率）: ${ranked.slice(0, 5).map((id) => `${nameOf(view, id)} ${pct(inf.pWolf.get(id))}`).join('、')}`)
    const t = weightedPick(rng, normal, (id) => Math.pow(unknown(id), params.pickSharpness / 2))
    reasons.push(`→ ${nameOf(view, t)}`)
    return { targetId: t, reasons }
  }
  if (normal.length > 0) {
    reasons.push(`役職CO者・人狼CO者・狂人CO者・予言済みを除く${normal.length}人からランダム`)
    const t = pickRandom(rng, normal)
    reasons.push(`→ ${nameOf(view, t)}`)
    return { targetId: t, reasons }
  }
  const unseenCo = others.filter((id) => !seen.has(id))
  if (unseenCo.length > 0) {
    reasons.push('通常候補がいないため、未予言の役職CO者からランダム')
    const t = pickRandom(rng, unseenCo)
    reasons.push(`→ ${nameOf(view, t)}`)
    return { targetId: t, reasons }
  }
  reasons.push('未予言の生存者がいないため、再予言（最後の選択肢）')
  const t = pickRandom(rng, others)
  reasons.push(`→ ${nameOf(view, t)}`)
  return { targetId: t, reasons }
}

// 狩人AIの護衛（5-4-1）。prevMode は前夜の自分の護衛方針（AI本人の記憶）。
// 推理あり（night-rule-4）：予言者・霊媒師の区分では本物らしい人を、その他・得票による選択では
// 人狼陣営らしくない人を選びやすくする（偽物や人狼を守っても意味がないため）。
export function decideGuardTarget(view: AiView, prevMode: GuardMode | null, rng: Rng = Math.random, params: AiParams = DEFAULT_AI_PARAMS): GuardDecisionResult {
  const reasons: string[] = []
  const inf = params.inference ? inferRoles(view, params) : null
  // 人狼陣営らしくない人ほど選ばれやすい重み（推理なしなら均等）。
  const villageLike = (id: PlayerId) => (inf ? Math.pow(Math.max(0, 1 - pEvil(inf, id)), params.pickSharpness) : 1)
  // 得票で選ぶ場面でも、人狼陣営らしい人（50％以上）はできるだけ外す。
  const notEvil = (ids: PlayerId[]) => {
    if (!inf) return ids
    const kept = ids.filter((id) => pEvil(inf, id) < 0.5)
    return kept.length > 0 ? kept : ids
  }
  const prev = [...view.ownGuardHistory].sort((a, b) => b.day - a.day)[0]
  const prevNight = prev && prev.day === view.day - 1 ? prev : undefined
  const legal = aliveOthers(view).filter((id) => id !== prevNight?.targetId)
  if (legal.length === 0) throw new Error('護衛可能な対象がいません')
  if (prevNight) reasons.push(`前夜の護衛先${nameOf(view, prevNight.targetId)}は連続護衛禁止`)

  const solid = (why: string): GuardDecisionResult => {
    reasons.push(why)
    const holders = [...singleCoHolders(view).keys()].filter((id) => legal.includes(id))
    if (holders.length > 0) return done(pickRandom(rng, holders), 'solid', '確定役職者を護衛')
    const whites = [...confirmedWhites(view).keys()].filter((id) => legal.includes(id))
    if (whites.length > 0) return done(pickRandom(rng, whites), 'solid', '確定白を護衛')
    return done(pickByVotes(view, rng, notEvil(legal), 'low'), 'solid', `役職者・確定白に護衛可能な人がいないため、直近の最終得票が少ない人を護衛${inf ? '（推理で人狼陣営らしい人は除く）' : ''}`)
  }
  const throwaway = (why: string): GuardDecisionResult => {
    reasons.push(why)
    return done(pickByVotes(view, rng, notEvil(legal), 'high'), 'throwaway', `捨て護衛：直近の最終得票が多い人を護衛${inf ? '（推理で人狼陣営らしい人は除く）' : ''}`)
  }
  const done = (targetId: PlayerId, mode: GuardMode, why: string): GuardDecisionResult => {
    reasons.push(`${why} → ${nameOf(view, targetId)}`)
    return { targetId, mode, reasons }
  }

  // 捨て護衛の翌夜は成功・失敗を問わず役職者を優先し、連続の捨て護衛はしない。
  if (prevMode === 'throwaway') return solid('前夜は捨て護衛だったため、堅実に護衛')
  // 「その他」の翌夜は、確定役職者を守る方針と捨て護衛を各50％。
  if (prevMode === 'other') return rng() < 0.5 ? solid('前夜が「その他」のため50％抽選 → 堅実') : throwaway('前夜が「その他」のため50％抽選 → 捨て護衛')
  // 「その他」の翌夜以外でも、護衛成功の翌夜は堅実と捨て護衛を各50％（C-15、2026-10-04確定）。
  if (prevNight?.success) return rng() < 0.5 ? solid('前夜に護衛成功したため50％抽選 → 堅実') : throwaway('前夜に護衛成功したため50％抽選 → 捨て護衛')

  // 通常：予言者・霊媒師・その他の区分を等確率で選ぶ（候補がいない区分は除外）。
  // ただし予言者COが3人以上出ていて、そのうち2人以上が処刑された後は、残りの予言者COは偽物の見込みが高く、
  // 確定霊媒師の結果が頼りになるので、確定霊媒師を護衛できるなら霊媒師の区分を重くする（2026-12-06）。
  const seers = activeClaimants(view, 'seer').filter((id) => legal.includes(id))
  const mediums = activeClaimants(view, 'medium').filter((id) => legal.includes(id))
  const others = legal.filter((id) => !seers.includes(id) && !mediums.includes(id))
  const categories: [GuardMode, PlayerId[], string][] = (
    [
      ['seer', seers, '予言者'],
      ['medium', mediums, '霊媒師'],
      ['other', others, 'その他'],
    ] as [GuardMode, PlayerId[], string][]
  ).filter(([, ids]) => ids.length > 0)
  const seerClaimants = everClaimants(view, 'seer')
  const executedSeers = seerClaimants.filter((id) => view.players.find((p) => p.id === id)?.death?.cause === 'execution')
  const confirmedMedium = [...singleCoHolders(view)].some(([id, role]) => role === 'medium' && mediums.includes(id))
  const mediumWeight =
    seerClaimants.length >= 3 && executedSeers.length >= 2 && confirmedMedium ? Math.max(1, params.confirmedMediumGuardWeight) : 1
  const weights = categories.map(([m]) => (m === 'medium' ? mediumWeight : 1))
  const total = weights.reduce((a, b) => a + b, 0)
  let r = rng() * total
  let picked = categories.length - 1
  for (let i = 0; i < categories.length; i++) {
    r -= weights[i]
    if (r < 0) {
      picked = i
      break
    }
  }
  const [mode, ids, label] = categories[picked]
  reasons.push(
    mediumWeight > 1
      ? `区分抽選（${categories.map((c) => c[2]).join('・')}。予言者CO${seerClaimants.length}人のうち${executedSeers.length}人が処刑済みのため、確定霊媒師の区分を${mediumWeight}倍）→ ${label}`
      : `区分抽選（${categories.map((c) => c[2]).join('・')}から等確率）→ ${label}`,
  )
  if (inf) {
    if (mode === 'seer' || mode === 'medium') {
      reasons.push(`推理（本物である確率）: ${ids.map((id) => `${nameOf(view, id)} ${pct(inf.pTrueClaim.get(id))}`).join('、')}`)
      return done(weightedPick(rng, ids, (id) => Math.pow(inf.pTrueClaim.get(id) ?? 0, params.pickSharpness)), mode, `${label}区分から本物らしい人を護衛`)
    }
    return done(weightedPick(rng, ids, villageLike), mode, `${label}区分から人狼陣営らしくない人を護衛`)
  }
  return done(pickRandom(rng, ids), mode, `${label}区分からランダム`)
}

// 人狼AIの襲撃（5-4-2）。人間の仲間が生きている間は仲間の決定に従うため、ここはAIが自分で決める場合のみ使う。
// 推理あり（night-rule-4）：人狼は仲間を知っているので、対抗が出ている予言者・霊媒師のうち本物らしい人を狙い、
// 得票で選ぶ場面では狂人らしい人を避ける。
export function decideWolfAttack(view: AiView, rng: Rng = Math.random, params: AiParams = DEFAULT_AI_PARAMS): NightDecisionResult {
  const reasons: string[] = []
  const wolves = new Set([view.selfId, ...view.wolfMateIds])
  const legal = view.players.filter((p) => p.alive && !wolves.has(p.id)).map((p) => p.id)
  if (legal.length === 0) throw new Error('襲撃可能な対象がいません')
  const aliveCount = view.players.filter((p) => p.alive).length
  const done = (targetId: PlayerId, why: string): NightDecisionResult => {
    reasons.push(`${why} → ${nameOf(view, targetId)}`)
    return { targetId, reasons }
  }
  const guards = activeClaimants(view, 'bodyguard').filter((id) => legal.includes(id))
  if (guards.length > 0 && aliveCount % 2 === 0) return done(pickRandom(rng, guards), `生存${aliveCount}人（偶数）のため狩人CO者を最優先`)
  const holders = [...singleCoHolders(view).keys()].filter((id) => legal.includes(id))
  const holdersWithGuards = [...new Set([...holders, ...guards])]
  if (holdersWithGuards.length > 0) return done(pickRandom(rng, holdersWithGuards), '確定役職者を襲撃')
  const inf = params.inference ? inferRoles(view, params) : null
  if (inf && params.attackLikelyTrue) {
    // 予言者・霊媒師CO者のうち、推理で本物である確率が50％以上の人。
    const likelyTrue = (['seer', 'medium'] as const).flatMap((r) => activeClaimants(view, r)).filter((id) => legal.includes(id) && (inf.pTrueClaim.get(id) ?? 0) >= 0.5)
    if (likelyTrue.length > 0) {
      reasons.push(`推理（本物である確率）: ${likelyTrue.map((id) => `${nameOf(view, id)} ${pct(inf.pTrueClaim.get(id))}`).join('、')}`)
      return done(weightedPick(rng, likelyTrue, (id) => Math.pow(inf.pTrueClaim.get(id) ?? 0, params.pickSharpness)), '本物らしい役職CO者を襲撃')
    }
  }
  const whites = [...confirmedWhites(view).keys()].filter((id) => legal.includes(id))
  if (whites.length > 0) return done(pickRandom(rng, whites), '確定白を襲撃')
  // 狂人らしい人（50％以上）は仲間なので、できるだけ襲撃しない。
  const pool = inf ? legal.filter((id) => (inf.pMadman.get(id) ?? 0) < 0.5) : legal
  return done(
    pickByVotes(view, rng, pool.length > 0 ? pool : legal, 'low'),
    `直近の最終得票が少ない（疑われていなそうな）人を襲撃${inf ? '（推理で狂人らしい人は除く）' : ''}`,
  )
}
