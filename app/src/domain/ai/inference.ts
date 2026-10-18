// AIの推理（2026-10-18追加）：公開情報と自分の情報から、各プレイヤーが人狼である確率を計算する。
// 人狼3人と狂人1人の組み合わせ（13人なら約2千通り）をすべて数え上げ、それぞれが記録と
// どれだけ食い違わないかで重みを付けて合計する。真の配役は参照せず、AiViewだけを入力とする。
//
// 重みの付け方（ルール）：
// ・本物の予言者・霊媒師の結果は正しい。村人陣営の人は役職を騙らない（＝同じ役職を名乗る村人陣営は1人まで）。
// ・襲撃で死亡した人は人狼ではない。自分の予言・霊媒の結果は正しい。
// ・人狼は仲間に投票しにくい（身内切りは少ない）。人狼の偽予言者は仲間に黒を出しにくい。
// ・人狼CO・狂人COした人は人狼陣営の可能性が高い。
// ・本物の予言者・霊媒師は普通は名乗り出る（名乗り出ずに対抗だけがいる形は起きにくい）。
// 自分が人狼のときは仲間が分かっているので、狂人が誰か・役職CO者の誰が本物かだけを推理する。
// 例：人狼だと分かっている処刑者に投票したAさんへ予言者CO者Bが黒を出した場合、
//     「Aが人狼」の組み合わせは身内切りの分だけ重みが下がり、「Bが本物」はAが人狼でないと成り立たないため、
//     Bが偽物（人狼陣営）である確率が上がる。
import type { PlayerId, RoleKey } from '../types'
import type { AiView } from './view'
import { activeClaimants } from './analysis'
import { DEFAULT_AI_PARAMS, type AiParams } from './params'

// 記録と完全に矛盾する組み合わせに掛ける重み。GMの入力ミスや例外的な騙りでも計算が止まらないよう、0ではなく十分小さい値にする。
const CONTRADICTION = 1e-4

export type Inference = {
  pWolf: Map<PlayerId, number> // 人狼である確率
  pMadman: Map<PlayerId, number> // 狂人である確率
  // 名乗り出ている役職が本物である確率（予言者・霊媒師・狩人のCO者のみ）。
  pTrueClaim: Map<PlayerId, number>
  combinations: number
}

const ROLES_WITH_RESULTS = ['seer', 'medium'] as const
const CLAIMABLE_ROLES = ['seer', 'medium', 'bodyguard'] as const

// 同じ AiView に対しては結果を使い回す（乱数を変えて何度も判断するときのため）。
const cache = new WeakMap<AiView, WeakMap<AiParams, Inference>>()

export function inferRoles(view: AiView, params: AiParams = DEFAULT_AI_PARAMS): Inference {
  let byParams = cache.get(view)
  if (!byParams) {
    byParams = new WeakMap()
    cache.set(view, byParams)
  }
  const hit = byParams.get(params)
  if (hit) return hit
  const result = compute(view, params)
  byParams.set(params, result)
  return result
}

function compute(view: AiView, params: AiParams): Inference {
  const self = view.selfId
  const others = view.players.map((p) => p.id).filter((id) => id !== self)
  const index = new Map(others.map((id, i) => [id, i]))
  const n = others.length
  const idx = (id: PlayerId) => index.get(id) ?? -1

  // ---- 組み合わせによらない情報を先にまとめる ----
  // 襲撃で死亡した人（人狼ではない）。
  const attacked = view.players.filter((p) => p.death?.cause === 'attack' && p.id !== self).map((p) => idx(p.id))
  // 人狼CO・狂人COした人（人狼陣営の可能性が高い）。
  const evilClaimers = [...activeClaimants(view, 'wolf'), ...activeClaimants(view, 'madman')].map(idx).filter((i) => i >= 0)
  // 自分の予言・霊媒の結果（確実な情報）。
  const ownResults = [...view.ownSeerResults, ...view.ownMediumResults].map((r) => ({ t: idx(r.targetId), wolf: r.result === 'wolf' })).filter((r) => r.t >= 0)
  // 役職ごとの名乗り出ている人（自分を除く）と、その人の公表結果。
  const claimants = new Map<RoleKey, number[]>()
  for (const role of CLAIMABLE_ROLES) claimants.set(role, activeClaimants(view, role).map(idx).filter((i) => i >= 0))
  const resultsBySpeaker = new Map<number, { t: number; wolf: boolean }[]>()
  for (const c of view.resultClaims) {
    if (c.kind === 'guard' || (c.result !== 'wolf' && c.result !== 'not-wolf')) continue
    const s = idx(c.speakerId)
    const t = c.targetId === self ? -2 : idx(c.targetId) // -2：自分が対象
    if (s < 0) continue
    const list = resultsBySpeaker.get(s) ?? []
    list.push({ t, wolf: c.result === 'wolf' })
    resultsBySpeaker.set(s, list)
  }
  // 投票：誰が誰に何票入れたか（人狼同士の投票の数を素早く数えるため）。
  const pairVotes = Array.from({ length: n }, () => new Array<number>(n).fill(0))
  for (const r of view.voteRounds) {
    for (const v of r.votes) {
      const a = idx(v.voterId)
      const b = idx(v.targetId)
      if (a >= 0 && b >= 0) pairVotes[a][b] += 1
    }
  }

  // 自分の役職。村人陣営なら人狼3人を全員の中から選ぶ。人狼なら仲間を知っているので、
  // 人狼の組み合わせは1通りに決まり、狂人と役職の真偽だけを推理する（襲撃先の判断用）。
  const selfRole = view.selfRole
  const selfIsWolf = selfRole === 'wolf'
  const wolfSets: number[][] = []
  if (selfIsWolf) {
    wolfSets.push(view.wolfMateIds.map(idx).filter((i) => i >= 0))
  } else {
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) wolfSets.push([a, b, c])
  }

  const pWolf = new Array<number>(n).fill(0)
  const pMad = new Array<number>(n).fill(0)
  const pTrue = new Array<number>(n).fill(0)
  let total = 0
  let combinations = 0
  const isWolf = new Array<boolean>(n).fill(false)

  for (const wolves of wolfSets) {
    for (const i of wolves) isWolf[i] = true
    // 人狼の組み合わせだけで決まる重み。
    let wBase = 1
    for (const i of attacked) if (isWolf[i]) wBase *= CONTRADICTION
    for (const r of ownResults) if (r.wolf !== isWolf[r.t]) wBase *= CONTRADICTION
    // 人狼同士の投票（身内切り）。
    let mateVotes = 0
    for (const x of wolves) for (const y of wolves) if (x !== y) mateVotes += pairVotes[x][y]
    if (mateVotes > 0) wBase *= Math.pow(params.wolfOnWolfVote, mateVotes)

    for (let m = 0; m < n; m++) {
      if (isWolf[m]) continue
      combinations++
      const evil = (i: number) => isWolf[i] || i === m
      let w = wBase
      for (const i of evilClaimers) if (!evil(i)) w *= params.villageEvilClaim

      // 役職ごとに「本物」を決める：名乗っている人のうち村人陣営の人。
      const trueHolder = new Map<RoleKey, number>()
      for (const role of CLAIMABLE_ROLES) {
        const cl = claimants.get(role)!
        const village = cl.filter((i) => !evil(i))
        if (selfRole === role) {
          // 自分が本物なので、同じ役職を名乗る村人陣営はいない。
          for (let k = 0; k < village.length; k++) w *= CONTRADICTION
          continue
        }
        if (village.length > 1) w *= Math.pow(CONTRADICTION, village.length - 1)
        if (village.length >= 1) trueHolder.set(role, village[0])
        else if (role !== 'bodyguard' && cl.length > 0) w *= params.hiddenTrueRole
      }

      // 公表結果の検証。
      for (const role of ROLES_WITH_RESULTS) {
        const holder = trueHolder.get(role)
        for (const s of claimants.get(role)!) {
          const results = resultsBySpeaker.get(s)
          if (!results) continue
          if (s === holder) {
            // 本物の結果は正しい（自分が対象のときは、自分の実役職で判定する）。
            for (const r of results) {
              const targetWolf = r.t === -2 ? selfIsWolf : isWolf[r.t]
              if (r.wolf !== targetWolf) w *= CONTRADICTION
            }
          } else if (isWolf[s]) {
            // 人狼の騙りは仲間に黒を出しにくい。
            for (const r of results) if (r.wolf && (r.t === -2 ? selfIsWolf : r.t >= 0 && isWolf[r.t])) w *= params.fakeBlackOnMate
          }
        }
      }

      if (w <= 0) continue
      total += w
      for (const i of wolves) pWolf[i] += w
      pMad[m] += w
      for (const [, h] of trueHolder) pTrue[h] += w
    }
    for (const i of wolves) isWolf[i] = false
  }

  const toMap = (arr: number[]) => new Map(others.map((id, i) => [id, total > 0 ? arr[i] / total : 0]))
  const trueMap = new Map<PlayerId, number>()
  for (const role of CLAIMABLE_ROLES) for (const i of claimants.get(role)!) trueMap.set(others[i], total > 0 ? pTrue[i] / total : 0)
  return { pWolf: toMap(pWolf), pMadman: toMap(pMad), pTrueClaim: trueMap, combinations }
}
