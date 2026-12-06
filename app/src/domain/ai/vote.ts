// AIの投票先決定（仕様5-3・5-4・7-3・4-4-2）。ルールベースの純関数。
import type { PlayerId, VoteRoundKind } from '../types'
import {
  activeClaimants,
  aiKnownSeerTruth,
  adoptedMediumResults,
  brokenPlayers,
  confirmedWhites,
  confirmedWolves,
  detectRoller,
  executionMargin,
  followeeVote,
  isAlive,
  mediumClaims,
  releasedBrokenPlayers,
  nameOf,
  ownKnownHumans,
  roleLabel,
  seerClaims,
  singleCoHolders,
  day1SoleClaimants,
  unique,
  villageScores,
  voteCounts,
  wolfCoOrder,
} from './analysis'
import type { AiView } from './view'
import { inferRoles } from './inference'
import { publicEvidence } from './speechEvidence'
import { DEFAULT_AI_PARAMS, type AiParams } from './params'

// 判断方式の版。方針を変えたら上げる（判断履歴の振り返り用）。
export const AI_VOTE_POLICY_VERSION = 'vote-rule-17'

// 0以上1未満の乱数を返す関数。テストでは固定値を注入する。
export type Rng = () => number

export type VoteDecisionResult = {
  targetId: PlayerId
  reasons: string[]
  // AIが投票時に口に出す発言（GMが読み上げる想定）。公開してよい内容だけで組み立て、
  // 人狼・狂人AIの仲間や自分の役職など非公開情報は含めない。
  speech: string
}

// 発言文の組み立て。引数は「〇〇さん」の形にした投票先の名前。
type SpeechOf = (target: string) => string

const say = {
  plain: (t: string) => `${t}に投票します。`,
  random: (t: string) => `決め手はありませんが、${t}に投票します。`,
  forced: (t: string) => `入れたい人はいませんが、選ぶなら${t}です。${t}に投票します。`,
  wolfCoAlign: (t: string) => `人狼COしている${t}に票を合わせます。票が割れないようにしましょう。`,
  wolfCo: (t: string) => `人狼COした${t}に投票します。`,
  wolfCoMost: (t: string) => `票が割れないよう、人狼COした人のうち票の多い${t}に合わせます。`,
  madCo: (t: string) => `狂人COした${t}に票が入っているので、重ねます。`,
  sureWolf: (t: string) => `${t}は人狼だと確信しています。${t}に投票します。`,
  confirmedWolf: (t: string) => `${t}は人狼で確定しているので、${t}に投票します。`,
  broken: (t: string) => `${t}の予言結果は破綻しているので、${t}に投票します。`,
  fakeSeer: (t: string) => `${t}の予言結果はおかしいと思います。${t}に投票します。`,
  roller: (role: string) => (t: string) => `${role}ローラー中なので、${t}に投票します。`,
  rollerReleased: (t: string) => `ローラーを進めます。票の多い${t}に投票します。`,
  seerBlack: (t: string) => `予言者から人狼判定が出ている${t}に投票します。`,
  seerPair: (t: string) => `もう余裕がないので、人狼判定を出した人か出された人のどちらかを処刑したいです。${t}に投票します。`,
  mediumPair: (t: string) => `霊媒師のどちらかが偽物なので、決め打ちで${t}に投票します。`,
  mediumBlack: (t: string) => `霊媒結果が割れていて、黒を出した${t}が怪しいと思います。${t}に投票します。`,
  scores: (t: string) => `これまでの投票の流れを見て、${t}が怪しいと思います。${t}に投票します。`,
  inference: (t: string) => `これまでの結果と投票の流れから、${t}が一番人狼らしいと思います。${t}に投票します。`,
}

export type VoteRoundInput = { id: string; kind: VoteRoundKind; candidateIds: PlayerId[] }

function previousRoundOfDay(view: AiView, roundId: string) {
  const idx = view.voteRounds.findIndex((r) => r.id === roundId)
  if (idx < 0) return undefined
  const day = view.voteRounds[idx].day
  return view.voteRounds
    .slice(0, idx)
    .reverse()
    .find((r) => r.day === day)
}

export function decideVote(view: AiView, round: VoteRoundInput, rng: Rng = Math.random, params: AiParams = DEFAULT_AI_PARAMS): VoteDecisionResult {
  const reasons: string[] = []
  const legal =
    round.kind === 'normal'
      ? view.players.filter((p) => p.alive && p.id !== view.selfId).map((p) => p.id)
      : round.candidateIds.filter((id) => id !== view.selfId && isAlive(view, id))
  if (legal.length === 0) throw new Error('投票可能な対象がいません')
  // 決選投票では当該ラウンドの票が見えないため、同じ日の直前ラウンドの公開済み得票を
  // 「先行票」の代わりに使う（C-7、2026-10-04確定）。
  const counts = voteCounts(round.kind === 'normal' ? view.voteRounds.find((r) => r.id === round.id) : previousRoundOfDay(view, round.id))
  if (round.kind !== 'normal') reasons.push('決選のため、先行票の代わりに直前ラウンドの公開済み得票を使用')
  const ctx: Ctx = { view, round, legal, counts, rng, reasons, params }

  const { margin, explanation } = executionMargin(view)
  reasons.push(`処刑余裕数: ${explanation}`)

  switch (view.selfRole) {
    case 'wolf':
      return decideWolf(ctx)
    case 'madman':
      return decideMadman(ctx)
    default:
      return decideVillageSide(ctx, margin)
  }
}

type Ctx = {
  view: AiView
  round: VoteRoundInput
  legal: PlayerId[]
  counts: Map<PlayerId, number>
  rng: Rng
  reasons: string[]
  params: AiParams
}

function decideVillageSide(ctx: Ctx, margin: number): VoteDecisionResult {
  const { view, legal, reasons } = ctx
  const ownHumans = new Set(ownKnownHumans(view))
  const whites = confirmedWhites(view)
  const wolves = confirmedWolves(view)
  const ownWolfIds = new Set(view.ownSeerResults.filter((r) => r.result === 'wolf').map((r) => r.targetId))

  // 投票対象外：自分の実際の人間結果、確定白（自分の人狼結果が優先）。
  const excluded = new Map<PlayerId, string>()
  for (const id of ownHumans) excluded.set(id, id === view.selfId ? '自分' : '自分の予言で人間')
  for (const [id, why] of whites) if (!ownWolfIds.has(id)) excluded.set(id, why)
  // 真の予言者・霊媒師AIは、対抗の騙りを基本的に放置する（方針B・5-4-4）。
  if (view.selfRole === 'seer' || view.selfRole === 'medium') {
    for (const id of activeClaimants(view, view.selfRole)) if (id !== view.selfId && !ownWolfIds.has(id)) excluded.set(id, `${roleLabel(view.selfRole)}の騙り（放置）`)
  }
  const allowed = legal.filter((id) => !excluded.has(id))
  const excludedHere = legal.filter((id) => excluded.has(id))
  if (excludedHere.length > 0) reasons.push(`投票対象外: ${excludedHere.map((id) => `${nameOf(view, id)}（${excluded.get(id)}）`).join('、')}`)

  if (allowed.length === 0) return forcedVillage(ctx)

  // 0. 人狼CO者に先行票があれば、確定人狼より優先して合わせる（票を散らさないため、2026-10-04確定）。
  // 先行票がなければ、下の確定人狼 → 人狼CO者… の本来の順に従う。
  {
    const wolfCos = wolfCoOrder(view).filter((id) => allowed.includes(id) && (ctx.counts.get(id) ?? 0) > 0)
    if (wolfCos.length > 0) {
      const max = Math.max(...wolfCos.map((id) => ctx.counts.get(id) ?? 0))
      const t = wolfCos.find((id) => (ctx.counts.get(id) ?? 0) === max)!
      return pick(ctx, t, '人狼CO者に先行票があるため、票を散らさないよう合わせる（11-6）', say.wolfCoAlign)
    }
  }

  // 1. 確定人狼（自分の人狼結果を最優先。途中得票0でも投票する）。
  const ownWolfTargets = allowed.filter((id) => ownWolfIds.has(id))
  if (ownWolfTargets.length > 0) return pick(ctx, pickMost(ctx, ownWolfTargets), '自分の予言で人狼と判定した相手へ継続投票（方針C）', say.sureWolf)
  const cwTargets = allowed.filter((id) => wolves.has(id))
  if (cwTargets.length > 0) {
    const t = pickMost(ctx, cwTargets)
    return pick(ctx, t, `確定人狼扱い（${wolves.get(t)}）へ投票`, say.confirmedWolf)
  }

  // 1b. パワープレイへの対応（11-6）。村人陣営AI全員（村人・予言者・霊媒師・狩人）に適用する。
  // 優先順位は「確定人狼の次・破綻者の前」（2026-10-04確定）。
  // 方針：村人陣営が負けないことを最優先し、票を合わせて勝率を下げないようにする。
  // 人間の票が散って合わせ先がない場合は、本来の条件に従う。
  {
    const pp = decideVillagerAgainstPp(ctx, allowed)
    if (pp) return pp
  }

  // 2. 破綻者（死票を避けるため既得票者を優先）。
  const broken = brokenPlayers(view).filter((b) => allowed.includes(b.playerId))
  if (broken.length > 0) {
    const withVotes = broken.filter((b) => (ctx.counts.get(b.playerId) ?? 0) > 0).map((b) => b.playerId)
    if (withVotes.length > 0) {
      const t = pickMost(ctx, withVotes)
      return pick(ctx, t, `破綻者へ投票（${broken.find((b) => b.playerId === t)!.reason}）`, say.broken)
    }
    reasons.push(`破綻者（${broken.map((b) => nameOf(view, b.playerId)).join('、')}）は全員0票のため、破綻者以外も含めてランダム（7-3）`)
    return pick(ctx, pickRandom(ctx, allowed), 'ランダム投票', say.random)
  }

  // 2b. AI視点の偽の予言者（人外確定）。自分の確実な情報なので、先行票がなくても投票する（2026-10-05追加）。
  const { fakes } = aiKnownSeerTruth(view)
  const fakeTargets = allowed.filter((id) => fakes.has(id))
  if (fakeTargets.length > 0) {
    const t = pickMost(ctx, fakeTargets)
    return pick(ctx, t, `AI視点で人外確定（${fakes.get(t)}）へ投票`, say.fakeSeer)
  }

  // 3. 初日から継続中のローラーと、解除済みの破綻者（7-4）。
  // 両方いれば当該ラウンドの個人別得票が多い人へ投票し、同数ならランダム。
  const released = releasedBrokenPlayers(view).filter((b) => allowed.includes(b.playerId))
  const releasedIds = released.map((b) => b.playerId)
  if (released.length > 0) reasons.push(`解除済みの破綻者: ${released.map((b) => `${nameOf(view, b.playerId)}（${b.reason}）`).join('、')}`)
  const roller = detectRoller(view, ctx.round.id)
  const rollerTargets = roller ? roller.targets.filter((id) => allowed.includes(id)) : []
  if (rollerTargets.length > 0) {
    reasons.push(`${roleLabel(roller!.role)}ローラーを認識（${roller!.basis}）`)
    const pool = unique([...rollerTargets, ...releasedIds])
    const t = pickMost(ctx, pool)
    return pick(
      ctx,
      t,
      releasedIds.length > 0 ? 'ローラー対象と解除済みの破綻者のうち票の多い人へ重ねる（7-4）' : 'ローラー対象のうち票の多い人へ重ねる',
      rollerTargets.includes(t) ? say.roller(roleLabel(roller!.role)) : say.rollerReleased,
    )
  }
  // ローラーがない場合は先行票に重ねず、下の重み付きランダムで選ばれやすさを2倍にする（2026-10-04確定）。

  // 4〜6の代わりに、推理（人狼である確率）で投票先を決める（2026-10-18、vote-rule-16）。
  if (ctx.params.inference) return decideByInference(ctx, allowed, new Set(releasedIds))

  // 4. 予言者2CO以上の片黒。
  const seers = activeClaimants(view, 'seer')
  if (seers.length >= 2) {
    const blacks = seerClaims(view).filter((c) => c.result === 'wolf' && isAlive(view, c.targetId) && !ownHumans.has(c.targetId) && !fakes.has(c.speakerId))
    if (margin > 0) {
      const targets = unique(blacks.map((c) => c.targetId)).filter((id) => allowed.includes(id))
      if (targets.length > 0) {
        const t = pickMost(ctx, targets)
        return pick(ctx, t, `予言者CO者の人狼判定に従う（余裕あり）: ${nameOf(view, t)}`, say.seerBlack)
      }
    } else {
      const pair = unique(blacks.flatMap((c) => [c.speakerId, c.targetId])).filter((id) => allowed.includes(id))
      if (pair.length > 0) return pick(ctx, pickRandom(ctx, pair), '余裕なしのため、人狼判定を出した人と出された人からランダム', say.seerPair)
    }
  }

  // 5. 霊媒師2COで結果が割れた場合（方針C-2a）。
  let overrides: Map<PlayerId, 'wolf' | 'not-wolf'> | undefined
  const mediums = activeClaimants(view, 'medium')
  if (mediums.length === 2 && view.selfRole !== 'medium') {
    const claims = mediumClaims(view)
    // 結果が割れた処刑者が複数いる場合は、すべての割れを平等に扱う（C-2、2026-10-04確定）。
    const splits = findMediumSplits(claims, mediums)
    if (splits.length > 0) {
      const mediumPair = mediums.filter((id) => allowed.includes(id))
      if (margin <= 0 && mediumPair.length > 0) return pick(ctx, pickRandom(ctx, mediumPair), '余裕なしのため霊媒師CO者2人からランダム（決め打ち）', say.mediumPair)
      const blackSpeakers = unique(splits.map((x) => x.blackSpeaker)).filter((id) => allowed.includes(id) && (ctx.counts.get(id) ?? 0) > 0)
      if (blackSpeakers.length > 0) {
        const t = pickMost(ctx, blackSpeakers)
        return pick(ctx, t, `霊媒結果が割れ、黒を出した${nameOf(view, t)}に先行票があるため重ねる`, say.mediumBlack)
      }
      overrides = new Map(splits.map((x) => [x.executedId, 'not-wolf' as const]))
      reasons.push(`霊媒結果が割れたため、人間結果を基に評価（${splits.map((x) => `${nameOf(view, x.executedId)}は${nameOf(view, x.whiteSpeaker)}の結果`).join('、')}）`)
    }
  }

  // 6. 投票履歴による評価点で重み付きランダム（低いほど選ばれやすい）。
  const scores = villageScores(view, adoptedMediumResults(view, overrides), ctx.params)
  const scored = allowed.filter((id) => scores.has(id))
  if (scored.length > 0) reasons.push(`評価点: ${allowed.map((id) => `${nameOf(view, id)} ${scores.get(id) ?? 0}`).join('、')}`)
  // 解除済みの破綻者は、村を混乱させた履歴として選ばれやすさを2倍にする（7-4、2026-10-04確定）。
  const releasedSet = new Set(releasedIds)
  const t = weightedPick(ctx, allowed, (id) => Math.pow(2, -(scores.get(id) ?? 0) / ctx.params.weightScale) * (releasedSet.has(id) ? 2 : 1))
  return pick(ctx, t, scored.length > 0 ? '評価点による重み付きランダム' : 'ランダム投票', scored.length > 0 ? say.scores : say.random)
}

// 推理による投票：人狼である確率（狂人である確率も少し加える）が高い人ほど選ばれやすくする。
// 予言者の片黒・霊媒結果の割れ・投票履歴は、すべて推理の中でまとめて評価される。
function decideByInference(ctx: Ctx, allowed: PlayerId[], released: Set<PlayerId>): VoteDecisionResult {
  const { view, params, reasons } = ctx
  const inf = inferRoles(view, params)
  // 本物の役職者を処刑すると村の情報源を失うため、本物である確率の分だけ点数を下げる。
  const score = (id: PlayerId) =>
    (inf.pWolf.get(id) ?? 0) + params.madmanWeight * (inf.pMadman.get(id) ?? 0) - params.trueRoleKeep * (inf.pTrueClaim.get(id) ?? 0)
  const ranked = [...allowed].sort((a, b) => score(b) - score(a))
  reasons.push(`推理（人狼確率）: ${ranked.slice(0, 5).map((id) => `${nameOf(view, id)} ${Math.round((inf.pWolf.get(id) ?? 0) * 100)}%`).join('、')}`)
  const claims = [...inf.pTrueClaim].filter(([id]) => id !== view.selfId)
  if (claims.length > 0) reasons.push(`役職CO者が本物である確率: ${claims.map(([id, p]) => `${nameOf(view, id)} ${Math.round(p * 100)}%`).join('、')}`)
  // 解除済みの破綻者は選ばれやすさ2倍（7-4）。すでに票が入っている人は票を散らさないよう少し選ばれやすくする。
  const t = weightedPick(ctx, allowed, (id) => {
    const s = Math.max(score(id), 1e-6)
    return Math.pow(s, params.pickSharpness) * ((ctx.counts.get(id) ?? 0) > 0 ? params.votedBonus : 1) * (released.has(id) ? 2 : 1)
  })
  return pick(ctx, t, '推理で人狼の可能性が高い人へ投票', say.inference)
}

// 決選投票で全員が投票対象外になった場合、または通常投票で候補が0人の場合（4-4-2・5-5）。
function forcedVillage(ctx: Ctx): VoteDecisionResult {
  const holders = singleCoHolders(ctx.view)
  const nonHolders = ctx.legal.filter((id) => !holders.has(id))
  const pool = nonHolders.length > 0 ? nonHolders : ctx.legal
  ctx.reasons.push('投票可能な候補が全員投票対象外のため、例外として除外を解除')
  if (nonHolders.length > 0 && nonHolders.length < ctx.legal.length) ctx.reasons.push('役職者を保護し、役職者でない候補を選ぶ')
  return pick(ctx, pickRandom(ctx, pool), 'ランダム投票（強制）', say.forced)
}

function decideWolf(ctx: Ctx): VoteDecisionResult {
  const { view } = ctx
  const mates = new Set(view.wolfMateIds)
  let allowed = ctx.legal.filter((id) => !mates.has(id))

  // 仲間の人狼が人狼COしていれば、パワープレイとしてその仲間の票に合わせる（11-4・11-5）。
  // 複数の仲間が人狼COした場合は、最初にCOした仲間を追従する（2026-10-04確定）。
  const followee = wolfCoOrder(view).find((id) => mates.has(id))
  if (followee) {
    ctx.reasons.push(`仲間の${nameOf(view, followee)}が人狼CO（パワープレイの可能性が高い）`)
    const target = followeeVote(view, followee, ctx.round.id)
    // 仲間が別の仲間に投票していても追従する（通常の仲間保護の例外）。
    if (target && ctx.legal.includes(target)) return pick(ctx, target, `人狼COした仲間${nameOf(view, followee)}の投票先に追従`, say.plain)
    ctx.reasons.push(target ? '追従先が今回の候補にいないため、候補内からランダム' : `${nameOf(view, followee)}の投票を認識できないため、仲間を除いてランダム`)
  }

  if (allowed.length === 0) {
    ctx.reasons.push('候補が全員仲間の人狼のため、決選の強制投票として例外的に投票')
    return pick(ctx, pickRandom(ctx, ctx.legal), 'ランダム投票（強制）', say.forced)
  }
  if (allowed.length < ctx.legal.length) ctx.reasons.push('仲間の人狼を投票対象外')
  // 初日に1人しかCOしていない役職の単独CO者には投票しない（候補が全員そうなら例外として解除）。
  allowed = excludeSoleClaimants(ctx, allowed)
  // 仲間以外の破綻者に先行票があれば重ね、村の投票にまぎれる（C-8、2026-10-04確定）。
  const broken = brokenPlayers(view).filter((b) => allowed.includes(b.playerId) && (ctx.counts.get(b.playerId) ?? 0) > 0)
  if (broken.length > 0) {
    const t = pickMost(ctx, broken.map((b) => b.playerId))
    return pick(ctx, t, `仲間以外の破綻者（${broken.find((b) => b.playerId === t)!.reason}）に先行票があるため重ねる（C-8）`, say.broken)
  }
  const roll = joinRoller(ctx, allowed)
  if (roll) return roll
  return pick(ctx, pickRandom(ctx, allowed), followee ? 'ランダム投票（11-4）' : 'ランダム投票（方針C-2）', say.random)
}

// 人狼AIの投票先から、初日の単独CO者を除く。除くと候補が空になる場合は除外しない。
function excludeSoleClaimants(ctx: Ctx, allowed: PlayerId[]): PlayerId[] {
  const sole = day1SoleClaimants(ctx.view)
  const rest = allowed.filter((id) => !sole.has(id))
  if (rest.length === allowed.length) return allowed
  const names = allowed.filter((id) => sole.has(id)).map((id) => `${nameOf(ctx.view, id)}（${roleLabel(sole.get(id)!)}）`)
  if (rest.length === 0) {
    ctx.reasons.push(`候補が全員初日の単独CO者のため、例外として除外を解除: ${names.join('、')}`)
    return allowed
  }
  ctx.reasons.push(`初日の単独CO者は投票対象外: ${names.join('、')}`)
  return rest
}

// 狂人AIの人狼扱い（5-4-3）。
function decideMadman(ctx: Ctx): VoteDecisionResult {
  const { view } = ctx
  const treated = new Map<PlayerId, string>()
  const seers = activeClaimants(view, 'seer')
  for (const c of seerClaims(view)) {
    if (c.targetId === view.selfId && c.result === 'wolf') treated.set(c.speakerId, '自分（狂人）に人狼結果を出した予言者CO者')
    if (c.result === 'not-wolf' && seers.includes(c.targetId) && c.targetId !== c.speakerId) treated.set(c.speakerId, '別の予言者CO者に人間結果を出した予言者CO者')
  }
  for (const b of brokenPlayers(view)) if (!treated.has(b.playerId)) treated.set(b.playerId, `破綻者（${b.reason}）`)
  // 初日に1人しかCOしていない役職の単独CO者には投票しない。
  for (const [id, role] of day1SoleClaimants(view)) if (!treated.has(id)) treated.set(id, `初日の${roleLabel(role)}単独CO者`)

  // パワープレイの追従モード（11-2・11-5）。生存する有効な人狼CO者がいる限り、最初にCOした人に合わせる。
  const wolfCos = wolfCoOrder(view)
  if (wolfCos.length > 0) {
    const followee = wolfCos[0]
    ctx.reasons.push(`追従モード: 最初の人狼CO者${nameOf(view, followee)}を信用`)
    const target = followeeVote(view, followee, ctx.round.id)
    // 人狼CO者・人狼扱いの人への票でも追従する。追従先が自分なら下のランダムへ。
    if (target && target !== view.selfId && ctx.legal.includes(target)) return pick(ctx, target, `${nameOf(view, followee)}の投票先に追従`, say.plain)
    ctx.reasons.push(
      target === view.selfId
        ? '追従先が自分のため、人狼CO者・人狼扱いの人を除いてランダム'
        : target
          ? '追従先が今回の候補にいないため、候補内からランダム'
          : `${nameOf(view, followee)}の投票を認識できないため、人狼CO者・人狼扱いの人を除いてランダム`,
    )
    for (const id of wolfCos) if (!treated.has(id)) treated.set(id, '人狼CO者')
  }

  const allowed = ctx.legal.filter((id) => !treated.has(id))
  const excludedHere = ctx.legal.filter((id) => treated.has(id))
  if (excludedHere.length > 0) ctx.reasons.push(`人狼扱いで投票対象外: ${excludedHere.map((id) => `${nameOf(view, id)}（${treated.get(id)}）`).join('、')}`)
  if (allowed.length === 0) {
    ctx.reasons.push('候補が全員人狼扱いのため、例外として除外を解除')
    return pick(ctx, pickRandom(ctx, ctx.legal), 'ランダム投票（強制）', say.forced)
  }
  const roll = joinRoller(ctx, allowed)
  if (roll) return roll
  return pick(ctx, pickRandom(ctx, allowed), 'ランダム投票（5-4-3）', say.random)
}

// 村人AIの人狼CO・狂人COへの対応（11-6）。裏読みはせず、該当がなければnullを返して通常判断へ。
function decideVillagerAgainstPp(ctx: Ctx, allowed: PlayerId[]): VoteDecisionResult | null {
  const { view } = ctx
  // 人狼CO者には投票する。票が散ると負ける恐れがあるため、複数いれば当該ラウンドで
  // 票の多い人に合わせる。同数（全員0票を含む）なら最初にCOした人（2026-10-04確定）。
  const wolfCos = wolfCoOrder(view).filter((id) => allowed.includes(id))
  if (wolfCos.length > 0) {
    const max = Math.max(...wolfCos.map((id) => ctx.counts.get(id) ?? 0))
    const t = wolfCos.find((id) => (ctx.counts.get(id) ?? 0) === max)!
    return pick(ctx, t, wolfCos.length > 1 ? '人狼CO者のうち票の多い人へ合わせる（同数なら最初にCOした人）（11-6）' : '人狼CO者へ投票（11-6）', wolfCos.length > 1 ? say.wolfCoMost : say.wolfCo)
  }
  // 狂人CO者：自分より前の票が1票以上あれば重ね、なければランダム。
  const madCos = activeClaimants(view, 'madman').filter((id) => allowed.includes(id))
  if (madCos.length === 0) return null
  const withVotes = madCos.filter((id) => (ctx.counts.get(id) ?? 0) > 0)
  if (withVotes.length > 0) return pick(ctx, pickMost(ctx, withVotes), '狂人CO者に先行票があるため重ねる（11-6）', say.madCo)
  ctx.reasons.push(`狂人CO者（${madCos.map((id) => nameOf(view, id)).join('、')}）に先行票がないため、ランダム（11-6）`)
  return pick(ctx, pickRandom(ctx, allowed), 'ランダム投票', say.random)
}

function findMediumSplits(claims: ReturnType<typeof mediumClaims>, mediums: PlayerId[]): { executedId: PlayerId; blackSpeaker: PlayerId; whiteSpeaker: PlayerId }[] {
  const [a, b] = mediums
  const result: { executedId: PlayerId; blackSpeaker: PlayerId; whiteSpeaker: PlayerId }[] = []
  for (const ca of claims.filter((c) => c.speakerId === a)) {
    const cb = claims.find((c) => c.speakerId === b && c.targetId === ca.targetId)
    if (!cb || cb.result === ca.result || result.some((x) => x.executedId === ca.targetId)) continue
    result.push(ca.result === 'wolf' ? { executedId: ca.targetId, blackSpeaker: a, whiteSpeaker: b } : { executedId: ca.targetId, blackSpeaker: b, whiteSpeaker: a })
  }
  return result
}

// 人狼AI・狂人AIのローラー参加（C-4、2026-10-04確定）。除外する人を除いたローラー対象のうち票の多い人へ重ねる。
function joinRoller(ctx: Ctx, allowed: PlayerId[]): VoteDecisionResult | null {
  const roller = detectRoller(ctx.view, ctx.round.id)
  if (!roller) return null
  const targets = roller.targets.filter((id) => allowed.includes(id))
  if (targets.length === 0) return null
  ctx.reasons.push(`${roleLabel(roller.role)}ローラーを認識（${roller.basis}）`)
  return pick(ctx, pickMost(ctx, targets), 'ローラー対象のうち票の多い人へ重ねる（C-4）', say.roller(roleLabel(roller.role)))
}

// 発言に足す根拠の最大数（長くなりすぎないようにする）。
const MAX_EVIDENCE = 2

function pick(ctx: Ctx, targetId: PlayerId, reason: string, speech: SpeechOf): VoteDecisionResult {
  ctx.reasons.push(`${reason} → ${nameOf(ctx.view, targetId)}`)
  return { targetId, reasons: ctx.reasons, speech: composeSpeech(ctx.view, targetId, speech) }
}

// 投票理由の文に、公開情報から分かる具体的な根拠（予言・霊媒の結果、過去の投票先）を足す。
// 決め手のないランダム投票でも根拠があれば「決め手はありませんが」を外して根拠を述べる。
function composeSpeech(view: AiView, targetId: PlayerId, speech: SpeechOf): string {
  const t = `${nameOf(view, targetId)}さん`
  // 投票理由の文ですでに言っている根拠は繰り返さない。
  const covered = speech === say.seerBlack || speech === say.seerPair ? new Set(['seerBlack']) : new Set<string>()
  const evidence = publicEvidence(view, targetId)
    .filter((e) => !covered.has(e.kind))
    .slice(0, MAX_EVIDENCE)
  if (evidence.length === 0) return speech(t)
  const reasons = evidence.map((e) => e.text).join('')
  // 理由の文がない投票（ランダム）は、根拠を先に述べてから「〜に投票します。」で締める。
  if (speech === say.random || speech === say.plain) return reasons + say.plain(t)
  return speech(t) + reasons
}

function pickRandom(ctx: Ctx, ids: PlayerId[]): PlayerId {
  return ids[Math.min(ids.length - 1, Math.floor(ctx.rng() * ids.length))]
}

// 現時点の得票が最も多い人。同数ならランダム。
function pickMost(ctx: Ctx, ids: PlayerId[]): PlayerId {
  const max = Math.max(...ids.map((id) => ctx.counts.get(id) ?? 0))
  return pickRandom(
    ctx,
    ids.filter((id) => (ctx.counts.get(id) ?? 0) === max),
  )
}

function weightedPick(ctx: Ctx, ids: PlayerId[], weight: (id: PlayerId) => number): PlayerId {
  const ws = ids.map(weight)
  const total = ws.reduce((a, b) => a + b, 0)
  let r = ctx.rng() * total
  for (let i = 0; i < ids.length; i++) {
    r -= ws[i]
    if (r < 0) return ids[i]
  }
  return ids[ids.length - 1]
}

// 通常投票のAI中央順（方針D）。奇数なら(N+1)/2番目、偶数ならN/2かN/2+1番目をランダムに1度だけ抽選。
export function centralVoteOrder(voterCount: number, rng: Rng = Math.random): number {
  if (voterCount <= 0) return 1
  if (voterCount % 2 === 1) return (voterCount + 1) / 2
  return voterCount / 2 + (rng() < 0.5 ? 0 : 1)
}

// ---- 通常投票でのAIの投票の順番（自律、2026-12-06） ----
// 設定で「自律」のとき、AIは中央順ではなく、自分の状況で何番目に投票するかを決める。
// 投票の順番は事前に発表しない（その番になったら「AI〇〇が投票します」と出すだけ）。

// 早めに投票する／遅めに投票する／決め手なし（全体からランダム）。
export type VoteTimingTendency = 'early' | 'late' | 'free'

export type VoteTimingPlan = { tendency: VoteTimingTendency; reason: string }

// その日の通常投票を始める時点の情報で、早めか遅めかを決める。
export function decideVoteTiming(view: AiView): VoteTimingPlan {
  // 人狼・狂人は、仲間や周りの票の流れを見てから合わせたいので遅めに入れる。
  if (view.selfRole === 'wolf') return { tendency: 'late', reason: '人狼：仲間や周りの票の流れを見てから投票したい' }
  if (view.selfRole === 'madman') return { tendency: 'late', reason: '狂人：票の流れを見て人狼に合わせたい' }
  // 村人陣営：投票先がもう決まっているなら、早めに入れて票を集める。
  const wolves = [...confirmedWolves(view).entries()].filter(([id]) => isAlive(view, id))
  if (wolves.length > 0) {
    const [id, why] = wolves[0]
    return { tendency: 'early', reason: `投票先が決まっている（${nameOf(view, id)}：${why}）` }
  }
  const wolfCo = wolfCoOrder(view).filter((id) => id !== view.selfId)
  if (wolfCo.length > 0) return { tendency: 'early', reason: `投票先が決まっている（人狼COの${nameOf(view, wolfCo[0])}）` }
  return { tendency: 'free', reason: '決め手がないので、順番はランダム' }
}

// 各AIの投票する番（1〜voterCount）を決める。早めは前から3分の1、遅めは後ろから3分の1の中でランダム。
// 2人のAIが同じ番になったら、近い空いている番へずらす（同じ範囲の中を優先）。
export function autonomousVoteSlots(
  plans: { aiId: PlayerId; tendency: VoteTimingTendency }[],
  voterCount: number,
  rng: Rng = Math.random,
): Map<PlayerId, number> {
  const result = new Map<PlayerId, number>()
  if (voterCount <= 0) return result
  const third = Math.max(1, Math.ceil(voterCount / 3))
  const used = new Set<number>()
  for (const { aiId, tendency } of plans) {
    const [lo, hi] = tendency === 'early' ? [1, third] : tendency === 'late' ? [voterCount - third + 1, voterCount] : [1, voterCount]
    let slot = lo + Math.floor(rng() * (hi - lo + 1))
    if (used.has(slot)) {
      // 空いている番のうち、範囲の中で一番近いもの。範囲がいっぱいなら全体で一番近いもの。
      const free = (from: number, to: number) => {
        const xs: number[] = []
        for (let s = from; s <= to; s++) if (!used.has(s)) xs.push(s)
        return xs
      }
      const cand = free(lo, hi).length > 0 ? free(lo, hi) : free(1, voterCount)
      if (cand.length > 0) slot = cand.reduce((best, s) => (Math.abs(s - slot) < Math.abs(best - slot) ? s : best))
    }
    used.add(slot)
    result.set(aiId, slot)
  }
  return result
}
