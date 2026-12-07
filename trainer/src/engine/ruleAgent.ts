// ルールAI：GM記録ツールの今のAI（投票 vote-rule・夜 night-rule・CO計画）に、議論の発言の簡単な規則を足したもの。
// 学習AIの比較相手（基準）と、模倣学習の手本になる（仕様案3章②）。
//
// 議論の発言の規則（段階1）：
//  ・CO・結果発表がある人が最も話したい。次に、疑われてまだ反論していない人。
//  ・疑いたい人（今投票するなら入れる人）がいれば、根拠（公開情報だけ）を付けて疑う。
//  ・3巡目は投票先の宣言をしやすくする。
//  ・霊媒師が2人以上COしていれば、霊媒師ローラーを提案することがある。
//  ・その日に話した回数が多いほど、話したい度合いを下げる。
// 判断はすべて buildAiView を通した情報（AIが知ってよい情報）だけで行う。
import { activeClaimants, aliveIds } from '../../../app/src/domain/ai/analysis'
import { claimResultsFor, pendingAiCoProposals, pendingAiResultNotices } from '../../../app/src/domain/ai/coPlan'
import { inferRoles } from '../../../app/src/domain/ai/inference'
import { decideGuardTarget, decideSeerTarget, decideWolfAttack, type GuardMode } from '../../../app/src/domain/ai/night'
import { DEFAULT_AI_PARAMS, type AiParams } from '../../../app/src/domain/ai/params'
import { publicEvidence } from '../../../app/src/domain/ai/speechEvidence'
import { buildAiView, type AiView } from '../../../app/src/domain/ai/view'
import { decideVote } from '../../../app/src/domain/ai/vote'
import type { GameState, PlayerId, RoleKey } from '../../../app/src/domain/types'
import type { Agent, DiscussionObs, NightObs, SpeechAct, VoteChoice, VoteObs, WolfChatAct, WolfChatObs } from './agent'

// 話したい度合いの目安（仕様案5-1：CO・結果発表＞疑われた＞疑いたい人がいる＞何もない）。
export const RULE_DESIRE = {
  coOrReport: 0.95,
  accused: 0.75,
  voteDeclare: 0.6,
  suspectWithEvidence: 0.5,
  suspectPlain: 0.3,
  noise: 0.15,
  // その日に1回話すごとに下げる量。
  perSpoken: 0.15,
}

const MAX_EVIDENCE = 2
// 決め手のない投票の発言（vote.ts の say.random・say.inference・say.scores・say.plain）。
const WEAK_VOTE_PHRASES = ['決め手はありませんが', '一番人狼らしいと思います', 'これまでの投票の流れを見て']
// 霊媒師ローラーを提案する確率（1回の発言の機会あたり）。
const ROLLER_PROPOSAL_RATE = 0.4
// 本物らしい役職CO者をかばう確率と、そのしきい値。
const TRUST_RATE = 0.3
const TRUST_THRESHOLD = 0.75

export type RuleAgentOptions = {
  // 村人陣営が、決め手のない投票のとき議論で宣言した投票先に入れるか。
  // 既定は入れない（GM記録ツールのAIと同じ投票にして、今のシミュレーターと勝率をそろえるため）。
  // 入れると村人陣営の勝率が上がる（2026-12-07、300試合で82％→88％）。
  followDeclaration?: boolean
}

type Suspicion = { targetId: PlayerId; evidence: string[] }

export class RuleAgent implements Agent {
  private prevGuardMode: GuardMode | null = null
  private viewKey = ''
  private viewValue: AiView | null = null
  private suspicionKey = ''
  private suspicionValue: Suspicion | null = null
  private wishKey = ''
  private wishValue: { targetId: PlayerId; reason: string } | null = null
  private readonly params: AiParams
  private readonly wolfParams: AiParams

  private readonly options: RuleAgentOptions

  constructor(params: AiParams = DEFAULT_AI_PARAMS, wolfParams: AiParams = params, options: RuleAgentOptions = {}) {
    this.params = params
    this.wolfParams = wolfParams
    this.options = options
  }

  private paramsFor(game: GameState, selfId: PlayerId): AiParams {
    const role = roleOf(game, selfId)
    return role === 'wolf' || role === 'madman' ? this.wolfParams : this.params
  }

  // ---- 議論 ----

  desire(obs: DiscussionObs): number {
    const { rng } = obs
    let d: number
    if (this.plannedCo(obs) || this.pendingReport(obs)) d = RULE_DESIRE.coOrReport
    else if (accusersOf(obs).length > 0) d = RULE_DESIRE.accused
    else if (obs.round === 3 && !declaredToday(obs)) d = RULE_DESIRE.voteDeclare
    else {
      // 推理の計算は重いので、ここでは最後に考えた疑い先（局面が変わっていれば少し古い）で見積もる。
      const s = this.suspicionValue
      d = s && s.evidence.length > 0 ? RULE_DESIRE.suspectWithEvidence : RULE_DESIRE.suspectPlain
    }
    return clamp01(d + rng() * RULE_DESIRE.noise - obs.spokenToday * RULE_DESIRE.perSpoken)
  }

  speak(obs: DiscussionObs): SpeechAct[] {
    const co = this.plannedCo(obs)
    if (co) return [co]
    const report = this.pendingReport(obs)
    if (report) return [report]

    const acts: SpeechAct[] = []
    const view = this.viewFor(obs.game, obs.selfId)
    const accusers = accusersOf(obs)
    if (accusers.length > 0) {
      acts.push({ kind: 'defend', targetId: obs.selfId, evidence: ownWhiteEvidence(view) })
      // 疑ってきた人を、根拠があれば疑い返す。
      const back = accusers.find((id) => publicEvidence(view, id).length > 0)
      if (back) acts.push({ kind: 'suspect', targetId: back, evidence: evidenceTexts(view, back) })
      return acts
    }

    if (obs.rng() < ROLLER_PROPOSAL_RATE && this.rollerUseful(view, obs)) acts.push({ kind: 'policy', policy: 'mediumRoller' })

    const s = this.suspicion(obs)
    if (s) {
      const already = obs.todaysSpeech.some((x) => x.speakerId === obs.selfId && x.act.kind === 'suspect' && x.act.targetId === s.targetId)
      if (obs.round === 3 && !declaredToday(obs)) acts.push({ kind: 'vote', targetId: s.targetId })
      else if (!already) acts.push({ kind: 'suspect', targetId: s.targetId, evidence: s.evidence })
    }
    if (acts.length < 2 && obs.rng() < TRUST_RATE) {
      const t = this.trustTarget(view)
      if (t) acts.push(t)
    }
    return acts.slice(0, 2)
  }

  lastWords(obs: DiscussionObs): SpeechAct[] {
    const { game, selfId } = obs
    const role = roleOf(game, selfId)
    const coed = game.coRecords.some((c) => c.playerId === selfId)
    // 名乗り出ていない本物の役職者は、遺言でCOして結果を残す。
    if (!coed && (role === 'seer' || role === 'medium' || role === 'bodyguard')) {
      return [{ kind: 'co', role, results: claimResultsFor(game, selfId, role) }]
    }
    const report = this.pendingReport(obs)
    return report ? [report] : []
  }

  // 今COすべきか（GM記録ツールのCO計画をそのまま使う）。回避COは投票中だけ。
  private plannedCo(obs: DiscussionObs): SpeechAct | null {
    const p = pendingAiCoProposals(obs.game, 'day', obs.progress).find((x) => x.aiId === obs.selfId && x.kind !== 'avoid')
    return p ? { kind: 'co', role: p.role, results: claimResultsFor(obs.game, obs.selfId, p.role) } : null
  }

  private pendingReport(obs: DiscussionObs): SpeechAct | null {
    const n = pendingAiResultNotices(obs.game).find((x) => x.aiId === obs.selfId)
    return n ? { kind: 'report', results: n.results } : null
  }

  // 局面（CO・結果・投票）が変わるまでは同じ AiView を使う（推理の結果が使い回される）。
  private viewFor(game: GameState, selfId: PlayerId): AiView {
    const key = stateKey(game)
    if (key !== this.viewKey || !this.viewValue) {
      this.viewKey = key
      this.viewValue = buildAiView(game, selfId)
    }
    return this.viewValue
  }

  // 今投票するなら入れる人と、その根拠。局面が変わるまでは同じ答えを使う。
  private suspicion(obs: DiscussionObs): Suspicion | null {
    const { game, selfId } = obs
    const key = stateKey(game)
    if (key === this.suspicionKey) return this.suspicionValue
    this.suspicionKey = key
    const view = this.viewFor(game, selfId)
    const legal = aliveIds(view).filter((id) => id !== selfId)
    let value: Suspicion | null = null
    if (legal.length > 0) {
      try {
        const d = decideVote(view, { id: `talk-${game.day}`, kind: 'normal', candidateIds: legal }, obs.rng, this.paramsFor(game, selfId))
        value = { targetId: d.targetId, evidence: evidenceTexts(view, d.targetId) }
      } catch {
        value = null
      }
    }
    this.suspicionValue = value
    return value
  }

  // 霊媒師が2人以上COしていて、まだ誰も処刑されておらず、今日まだ誰も提案していない。
  private rollerUseful(view: AiView, obs: DiscussionObs): boolean {
    if (view.selfRole === 'medium') return false
    const mediums = activeClaimants(view, 'medium')
    if (mediums.length < 2 || mediums.includes(view.selfId)) return false
    if (mediums.some((id) => view.players.find((p) => p.id === id)?.death?.cause === 'execution')) return false
    return !obs.todaysSpeech.some((x) => x.act.kind === 'policy')
  }

  // 本物らしい予言者・霊媒師CO者をかばう。人狼は名乗り出ている仲間をかばう。狂人はかばわない。
  private trustTarget(view: AiView): SpeechAct | null {
    if (view.selfRole === 'madman') return null
    const claimants = (['seer', 'medium'] as const).flatMap((r) => activeClaimants(view, r).map((id) => ({ id, r })))
    const alive = claimants.filter((c) => c.id !== view.selfId && view.players.find((p) => p.id === c.id)?.alive)
    if (view.selfRole === 'wolf') {
      const mate = alive.find((c) => view.wolfMateIds.includes(c.id))
      return mate ? { kind: 'defend', targetId: mate.id, evidence: soleEvidence(view, mate.r) } : null
    }
    const inf = inferRoles(view, this.params)
    const best = alive.map((c) => ({ ...c, p: inf.pTrueClaim.get(c.id) ?? 0 })).sort((a, b) => b.p - a.p)[0]
    if (!best || best.p < TRUST_THRESHOLD) return null
    return { kind: 'defend', targetId: best.id, evidence: soleEvidence(view, best.r) }
  }

  // ---- 投票 ----

  voteTimeCo(obs: VoteObs): SpeechAct | null {
    const p = pendingAiCoProposals(obs.game, 'vote').find((x) => x.aiId === obs.selfId)
    return p ? { kind: 'co', role: p.role, results: claimResultsFor(obs.game, obs.selfId, p.role) } : null
  }

  vote(obs: VoteObs): VoteChoice {
    const view = buildAiView(obs.game, obs.selfId, { currentRoundId: obs.round.id })
    const d = decideVote(view, obs.round, obs.rng, this.paramsFor(obs.game, obs.selfId))
    // 決め手のない投票（ランダム・推理や票の流れによる確率的な選び方）なら、議論で宣言した投票先に入れる。
    const declared = declaredTarget(obs)
    const weak = WEAK_VOTE_PHRASES.some((w) => d.speech.includes(w))
    const legal = obs.round.kind === 'normal' ? view.players.some((p) => p.id === declared && p.alive) : !!declared && obs.round.candidateIds.includes(declared)
    const villageSide = view.selfRole !== 'wolf' && view.selfRole !== 'madman'
    if (this.options.followDeclaration && villageSide && declared && declared !== d.targetId && weak && legal && declared !== obs.selfId) {
      const name = view.players.find((p) => p.id === declared)?.displayName ?? declared
      return { targetId: declared, speech: `宣言どおり、${name}さんに投票します。`, reasons: [...d.reasons, '議論で宣言した投票先に合わせる'] }
    }
    return { targetId: d.targetId, speech: d.speech, reasons: d.reasons }
  }

  // ---- 夜 ----

  private wish(obs: WolfChatObs): { targetId: PlayerId; reason: string } {
    const key = `${obs.game.day}`
    if (key === this.wishKey && this.wishValue) return this.wishValue
    const d = decideWolfAttack(buildAiView(obs.game, obs.selfId), obs.rng, this.wolfParams)
    this.wishKey = key
    this.wishValue = { targetId: d.targetId, reason: attackReason(d.reasons[d.reasons.length - 1] ?? '') }
    return this.wishValue
  }

  wolfChat(obs: WolfChatObs): WolfChatAct {
    const mine = this.wish(obs)
    const proposals = obs.chat.filter((c) => c.act.kind === 'attack')
    const last = proposals[proposals.length - 1]
    if (!last || last.act.kind !== 'attack') return { kind: 'attack', ...mine }
    if (last.act.targetId === mine.targetId) return { kind: 'agree', targetId: mine.targetId }
    // 違う案なら、半分くらいは自分の案を出す。そうでなければ合わせる。
    if (obs.rng() < 0.5) return { kind: 'attack', ...mine }
    return { kind: 'agree', targetId: last.act.targetId }
  }

  wolfAttackWish(obs: WolfChatObs): PlayerId {
    const mine = obs.chat.filter((c) => c.speakerId === obs.selfId).slice(-1)[0]
    if (mine && mine.act.kind === 'agree') return mine.act.targetId
    return this.wish(obs).targetId
  }

  seerTarget(obs: NightObs): PlayerId {
    return decideSeerTarget(buildAiView(obs.game, obs.selfId), obs.rng, this.params).targetId
  }

  guardTarget(obs: NightObs): PlayerId | null {
    try {
      const d = decideGuardTarget(buildAiView(obs.game, obs.selfId), this.prevGuardMode, obs.rng, this.params)
      this.prevGuardMode = d.mode
      return d.targetId
    } catch {
      this.prevGuardMode = null
      return null
    }
  }
}

// ---- 補助 ----

function roleOf(game: GameState, id: PlayerId): RoleKey | null {
  return game.players.find((p) => p.id === id)?.actualRole ?? null
}

function stateKey(game: GameState): string {
  return `${game.day}|${game.phase}|${game.eventCounter}|${game.voteEventCounter}|${game.voteRounds.length}`
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x))
}

function evidenceTexts(view: AiView, targetId: PlayerId): string[] {
  return publicEvidence(view, targetId)
    .slice(0, MAX_EVIDENCE)
    .map((e) => e.text)
}

// 自分が最後に話した後に、自分を疑った人（反論していない疑い）。
// 根拠のない疑いが1人からだけなら、反論するほどではないとして数えない。
function accusersOf(obs: DiscussionObs): PlayerId[] {
  let lastMine = -1
  obs.todaysSpeech.forEach((s, i) => {
    if (s.speakerId === obs.selfId) lastMine = i
  })
  const acc = obs.todaysSpeech
    .slice(lastMine + 1)
    .flatMap((s) => (s.act.kind === 'suspect' && s.act.targetId === obs.selfId && s.speakerId !== obs.selfId ? [{ id: s.speakerId, evidence: s.act.evidence.length }] : []))
  const ids = [...new Set(acc.map((a) => a.id))]
  if (ids.length >= 2 || acc.some((a) => a.evidence > 0)) return ids
  return []
}

// その日に宣言した投票先（最後の宣言）。
function declaredTarget(obs: { todaysSpeech: DiscussionObs['todaysSpeech']; selfId: PlayerId }): PlayerId | null {
  const mine = obs.todaysSpeech.filter((s) => s.speakerId === obs.selfId && s.act.kind === 'vote')
  const last = mine[mine.length - 1]
  return last && last.act.kind === 'vote' ? last.act.targetId : null
}

function declaredToday(obs: DiscussionObs): boolean {
  return declaredTarget(obs) !== null
}

// 自分が予言者CO者から人間判定をもらっていれば、それを弁明の根拠にする。
function ownWhiteEvidence(view: AiView): string[] {
  const from = view.resultClaims.filter((c) => c.kind === 'seer' && c.targetId === view.selfId && c.result === 'not-wolf').map((c) => c.speakerId)
  if (from.length === 0) return []
  const names = [...new Set(from)].map((id) => `${view.players.find((p) => p.id === id)?.displayName ?? id}さん`)
  return [`${names.join('と')}から人間判定をもらっています。`]
}

function soleEvidence(view: AiView, role: 'seer' | 'medium'): string[] {
  return activeClaimants(view, role).length === 1 ? ['対抗が出ていません。'] : []
}

// 襲撃判断の理由（GM用の文）を、人狼同士の相談の言い方に直す。
function attackReason(reason: string): string {
  if (reason.includes('狩人CO')) return '狩人らしいので。'
  if (reason.includes('確定役職者') || reason.includes('本物らしい')) return '本物の役職者らしいので。'
  if (reason.includes('確定白')) return '白が出ていて信用されているので。'
  if (reason.includes('得票が少ない')) return '疑われていないので、村に残すと厄介です。'
  return ''
}
