// AIプレイヤーの役職CO提案（GMへの通知用）。
// AIは自分では発言できないため、COする意思をGMへ通知し、GMが「発言」ボタンで記録して口頭で伝える。
//
// 方針：
//  ・真の予言者・霊媒師は潜伏せずCOするが、COする日と日の中での時期にランダム性を持たせる（normal）。
//  ・狩人は潜伏するが、他者が狩人COしたら（遅れる場合もあるが）対抗COする（counter）。
//  ・真の予言者・霊媒師も、他者が同じ役職をCOしたら予定日を待たず対抗COする。人狼・狂人も上限の範囲で対抗して騙る。
//  ・投票が自分に集まったら、狩人は狩人COで、人狼・狂人は役職を騙って回避COする（avoid、即時）。
//  ・人狼・狂人は、状況が揃えば1〜3日目のどこかで予言者・霊媒師を騙る（fake）。騙らない場合もある。
//    騙りで出られるのは、予言者は3人目まで、霊媒師は2人目まで（霊媒師の3人目は本物のみ）。
//  ・村人はCOしない（村騙りは禁止。PP回避の人狼COは別扱い）。
//
// ランダム性は「ゲームID＋AI＋用途」から決まる擬似乱数で、再描画・1つ戻る・再読込でも結果が変わらない。
import { canSpeak } from '../speech'
import type { GameState, Player, PlayerId, RoleKey, VoteRound } from '../types'

export type AiCoKind = 'normal' | 'counter' | 'fake' | 'avoid'
// 提案を出す画面。昼：議論中／投票：投票画面。
export type AiCoContext = 'day' | 'vote'

export type AiCoProposal = {
  aiId: PlayerId
  role: RoleKey
  kind: AiCoKind
  // GM向けの理由表示。
  reason: string
}

// 回避COを検討する得票数（通常投票で自分への票がこの数以上、かつ最多）。
const AVOID_VOTE_THRESHOLD = 2
// 騙りCOを新たに始める最終日。
const LAST_FAKE_DAY = 3
// 騙りで出てよい順番の上限（その役職の現在のCO者がこの人数未満のときだけ騙れる）。
// 予言者は3人目まで、霊媒師は2人目まで（3人目の霊媒師COは本物の霊媒師のときだけ）。
const FAKE_LIMIT: Partial<Record<RoleKey, number>> = { seer: 3, medium: 2 }

// その役職を今から騙ってよいか（上限未満か）。
function canFake(game: GameState, role: RoleKey, selfId: PlayerId): boolean {
  const limit = FAKE_LIMIT[role]
  return limit === undefined || activeClaimants(game, role, selfId).length < limit
}

// 日の中でのCO時期。opening=昼画面を開いてすぐ、mid=議論がある程度進んでから、vote=投票中。
type Slot = { kind: 'opening' } | { kind: 'mid'; threshold: number } | { kind: 'vote' }

// 提案の内部表現。timingがnullなら即時（回避COなど）。
type Candidate = { proposal: AiCoProposal; slot: Slot | null }

// ---- 擬似乱数（ゲームID＋AI＋用途で固定） ----
function roll(game: GameState, aiId: PlayerId, salt: string): number {
  let h = 2166136261
  for (const ch of `${game.meta.gameId}|${aiId}|${salt}`) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 16777619)
  }
  h += 0x6d2b79f5
  let t = Math.imul(h ^ (h >>> 15), 1 | h)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// 確率の配列から日を選ぶ（例：[0.55, 0.3, 0.15] → 1日目55%・2日目30%・3日目15%）。
function pickDay(r: number, weights: number[]): number {
  let acc = 0
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i]
    if (r < acc) return i + 1
  }
  return weights.length
}

// 日の中での時期。開口一番45%・議論の途中35%・投票中20%。
function pickSlot(game: GameState, aiId: PlayerId, salt: string): Slot {
  const r = roll(game, aiId, `${salt}|slot`)
  if (r < 0.45) return { kind: 'opening' }
  if (r < 0.8) return { kind: 'mid', threshold: 0.2 + roll(game, aiId, `${salt}|thr`) * 0.5 }
  return { kind: 'vote' }
}

function slotReady(slot: Slot | null, context: AiCoContext, elapsedRatio: number, discussionEnded: boolean): boolean {
  if (!slot) return true
  if (context === 'vote') return true // 取り逃した場合も、投票画面では必ず通知する。
  if (slot.kind === 'opening') return true
  if (slot.kind === 'mid') return discussionEnded || elapsedRatio >= slot.threshold
  return false
}

// ---- 公開情報の集計 ----
// 現在有効なCO者（本人以外）。
function activeClaimants(game: GameState, role: RoleKey, excludeId: PlayerId): PlayerId[] {
  const ids = new Set(game.coRecords.filter((c) => c.status === 'active' && c.claimedRole === role && c.playerId !== excludeId).map((c) => c.playerId))
  return [...ids]
}

// 騙る役職の選択（回避CO用）：現在のCO者が最も少ない役職（同数なら 狩人 → 霊媒師 → 予言者）。
function pickFakeRole(game: GameState, selfId: PlayerId): RoleKey {
  const order: RoleKey[] = ['bodyguard', 'medium', 'seer'].filter((r) => canFake(game, r as RoleKey, selfId)) as RoleKey[]
  if (order.length === 0) return 'bodyguard'
  return order.map((r) => ({ r, n: activeClaimants(game, r, selfId).length })).sort((a, b) => a.n - b.n)[0].r
}

// 進行中の投票で、自分に票が集まっている（または決選の候補になった）かを判定する。
function avoidReason(game: GameState, selfId: PlayerId): string | null {
  const round: VoteRound | undefined = game.voteRounds.filter((r) => r.day === game.day && !r.resolved).slice(-1)[0]
  if (!round) return null
  if (round.kind !== 'normal') return round.candidateIds.includes(selfId) ? '決選投票の候補になったため' : null
  const counts = new Map<PlayerId, number>()
  for (const v of round.votes) counts.set(v.targetId, (counts.get(v.targetId) ?? 0) + 1)
  const mine = counts.get(selfId) ?? 0
  const max = Math.max(0, ...counts.values())
  return mine >= AVOID_VOTE_THRESHOLD && mine >= max ? `自分に${mine}票集まっているため` : null
}

// ---- 提案の生成 ----
// 未COで、今COを提案すべきAIの一覧（1人につき最大1件）。
// 一度でもCO記録（撤回・変更を含む）があるAIには再提案しない。
// elapsedRatio：議論タイマーの経過割合（0〜1）。昼画面で「議論の途中」のCOを出すタイミングの判定に使う。
export function pendingAiCoProposals(game: GameState, context: AiCoContext, elapsedRatio = 0): AiCoProposal[] {
  const result: AiCoProposal[] = []
  for (const p of game.players) {
    if (!p.isAi || !p.actualRole || p.actualRole === 'villager' || p.actualRole === 'fox') continue
    if (!canSpeak(game, p.id)) continue
    if (game.coRecords.some((c) => c.playerId === p.id)) continue
    const cand = propose(game, p.id, p.actualRole)
    if (!cand) continue
    // 回避COは投票中の反応なので投票画面のみ。
    if (cand.proposal.kind === 'avoid' && context !== 'vote') continue
    if (slotReady(cand.slot, context, elapsedRatio, game.discussionEnded)) result.push(cand.proposal)
  }
  return result
}

function propose(game: GameState, aiId: PlayerId, role: RoleKey): Candidate | null {
  const day = game.day
  // 1. 投票が集まった場合の回避CO（役職がある全員・即時）。生存者のみ（遺言中は意味がない）。
  const alive = game.players.find((p) => p.id === aiId)?.alive
  const avoid = alive ? avoidReason(game, aiId) : null
  if (avoid) {
    if (role === 'bodyguard' || role === 'seer' || role === 'medium') {
      return { proposal: { aiId, role, kind: 'avoid', reason: `${avoid}、回避COします。` }, slot: null }
    }
    const fake = pickFakeRole(game, aiId)
    return { proposal: { aiId, role: fake, kind: 'avoid', reason: `${avoid}、役職を騙って回避COします（騙り）。` }, slot: null }
  }

  // 2. 真の予言者・霊媒師：COする日を1〜3日目から抽選（55%/30%/15%）。時期も日ごとに抽選。
  //    2日目以降のCOを選んだ場合、それまでは潜伏する（潜伏中に死亡して不明のまま終わることもある）。
  if (role === 'seer' || role === 'medium') {
    // 他のプレイヤーが同じ役職をCOしていたら、予定日を待たずに対抗COする。
    const rivals = game.coRecords.filter((c) => c.status === 'active' && c.claimedRole === role && c.playerId !== aiId)
    if (rivals.length > 0) {
      const firstDay = Math.min(...rivals.map((c) => c.day))
      const delay = roll(game, aiId, 'trueCounterDelay') < 0.75 ? 0 : 1
      if (day >= firstDay + delay) {
        const reason = delay === 0 ? '他のプレイヤーが同じ役職をCOしたため、対抗COします。' : '他のプレイヤーのCOを1日様子見したうえで、対抗COします。'
        return { proposal: { aiId, role, kind: 'counter', reason }, slot: pickSlot(game, aiId, `trueCounter|${day}`) }
      }
    }
    const coDay = pickDay(roll(game, aiId, 'coDay'), [0.55, 0.3, 0.15])
    if (day < coDay) return null
    const late = day > coDay
    const reason =
      day === 1 ? '初日にCOします。' : late ? `当初の予定（${coDay}日目）を過ぎましたが、まだCOしていないためCOします。` : `${day}日目まで潜伏していましたが、COします。`
    return { proposal: { aiId, role, kind: 'normal', reason }, slot: pickSlot(game, aiId, `normal|${day}`) }
  }

  // 3. 狩人：他者が狩人COしたら対抗CO。すぐ対抗するか、1日様子を見てから対抗するかは抽選（65%/35%）。
  if (role === 'bodyguard') {
    const others = game.coRecords.filter((c) => c.status === 'active' && c.claimedRole === 'bodyguard' && c.playerId !== aiId)
    if (others.length === 0) return null
    const firstDay = Math.min(...others.map((c) => c.day))
    const delay = roll(game, aiId, 'counterDelay') < 0.65 ? 0 : 1
    if (day < firstDay + delay) return null
    const reason = delay === 0 ? '他のプレイヤーが狩人COしたため、対抗COします。' : '他のプレイヤーの狩人COを1日様子見したうえで、対抗COします。'
    return { proposal: { aiId, role, kind: 'counter', reason }, slot: pickSlot(game, aiId, `counter|${day}`) }
  }

  // 4-0. 人狼・狂人の騙りの対抗CO：予言者・霊媒師COが出たら、上限の範囲内で対抗して騙る（人狼60%・狂人70%）。
  //      COを見てすぐ、または1日様子見してから出る。
  if (role === 'wolf' || role === 'madman') {
    const order: RoleKey[] = roll(game, aiId, 'fakePref') < 0.5 ? ['seer', 'medium'] : ['medium', 'seer']
    for (const r of order) {
      const rivals = game.coRecords.filter((c) => c.status === 'active' && c.claimedRole === r && c.playerId !== aiId)
      if (rivals.length === 0 || !canFake(game, r, aiId)) continue
      if (roll(game, aiId, `counterFake|${r}`) >= (role === 'madman' ? 0.7 : 0.6)) continue
      const firstDay = Math.min(...rivals.map((c) => c.day))
      const delay = roll(game, aiId, `counterFakeDelay|${r}`) < 0.7 ? 0 : 1
      if (day < firstDay + delay) continue
      const label = r === 'seer' ? '予言者' : '霊媒師'
      return {
        proposal: { aiId, role: r, kind: 'counter', reason: `${label}COが${rivals.length}人いるため、対抗して${label}を騙ります（騙り）。` },
        slot: pickSlot(game, aiId, `fakeCounter|${day}`),
      }
    }
  }

  // 4. 人狼・狂人の騙りCO：騙るかどうか、騙り始める日（1〜3日目）、時期を抽選。状況が揃わなければ騙らない。
  if (day > LAST_FAKE_DAY) return null
  const willFake = roll(game, aiId, 'willFake') < (role === 'madman' ? 0.8 : 0.5)
  if (!willFake) return null
  const fakeDay = pickDay(roll(game, aiId, 'fakeDay'), [0.5, 0.35, 0.15])
  if (day < fakeDay) return null
  const slot = pickSlot(game, aiId, `fake|${day}`)
  // 騙る役職の好み（予言者を優先する確率）。
  const prefs: RoleKey[] = roll(game, aiId, 'fakePref') < (role === 'madman' ? 0.65 : 0.5) ? ['seer', 'medium'] : ['medium', 'seer']
  const label = (r: RoleKey) => (r === 'seer' ? '予言者' : '霊媒師')
  if (role === 'madman') {
    // 狂人：上限（予言者3人・霊媒師2人）に達していない役職を騙る（人狼側の割れを作る）。
    for (const r of prefs) {
      if (canFake(game, r, aiId)) {
        const n = activeClaimants(game, r, aiId).length
        return { proposal: { aiId, role: r, kind: 'fake', reason: `${label(r)}COが${n}人のため、${n + 1}人目として${label(r)}を騙ります（騙り）。` }, slot }
      }
    }
    return null
  }
  // 人狼：すでにCO者がいる予言者・霊媒師に対抗して騙る（単独COが確定白扱いになるのを防ぐ）。上限まで。
  for (const r of prefs) {
    const n = activeClaimants(game, r, aiId).length
    if (n >= 1 && canFake(game, r, aiId)) {
      return { proposal: { aiId, role: r, kind: 'fake', reason: `${label(r)}COが${n}人いるため、${n + 1}人目として対抗して騙ります（騙り）。` }, slot }
    }
  }
  return null
}

// 予言・霊媒は白（not-wolf）／黒（wolf）、狩人は護衛した（guarded、○）／護衛に成功した（guard-success、G）。
export type DisclosedResult = { targetId: PlayerId; result: 'wolf' | 'not-wolf' | 'guarded' | 'guard-success' }

// AIが予言者・霊媒師・狩人としてCOするときに開示する結果の一覧（順番どおり）。
//  ・真の狩人：初日の夜からの護衛先をすべて（護衛に成功した夜はG、それ以外は○）（2026-12-06）。
//    他の人の狩人COへの対抗COでも回避COでも、COしたときにまとめて公表する。騙りの狩人COでは何も開示しない。
//  ・真の予言者：初日白＋翌日以降に確定した各夜の結果。真の霊媒師：確定済みの各霊媒結果。
//  ・騙り（人狼・狂人）：同じ件数だけ、ゲームIDとAIから決まる擬似乱数で作った適当な結果。
//    予言者騙りの1件目は初日白なのでかならず白（黒は破綻）。人狼は仲間に黒を出さない（白は出すことがある）。
//    村側に黒を出すこともある。狂人は誰が人狼か知らないので当て推量（初日白以外）。
export function claimResultsFor(game: GameState, playerId: PlayerId, claimedRole: RoleKey): DisclosedResult[] {
  const me = game.players.find((x) => x.id === playerId)
  const nights = [...game.nightRecords].filter((n) => n.day < game.day).sort((a, b) => a.day - b.day)
  if (claimedRole === 'bodyguard') {
    if (me?.actualRole !== 'bodyguard') return []
    return nights
      .filter((n) => n.bodyguard)
      .map((n) => ({ targetId: n.bodyguard!.targetId, result: n.bodyguard!.success ? ('guard-success' as const) : ('guarded' as const) }))
  }
  if (!me || !me.actualRole || (claimedRole !== 'seer' && claimedRole !== 'medium')) return []

  // 真の役職：持っている結果をそのまま開示する。
  if (me.actualRole === claimedRole) {
    const list: DisclosedResult[] = []
    if (claimedRole === 'seer') {
      if (game.day1WhiteNotice) list.push({ targetId: game.day1WhiteNotice, result: 'not-wolf' })
      for (const n of nights) if (n.seer) list.push({ targetId: n.seer.targetId, result: n.seer.result })
    } else {
      for (const n of nights) if (n.medium) list.push({ targetId: n.medium.targetId, result: n.medium.result })
    }
    return list
  }
  if (me.actualRole !== 'wolf' && me.actualRole !== 'madman') return []

  // 騙り：結果の色を決める。
  //  ・人狼は仲間に黒を出さない（相当なレアケースでしか行わないため、現状は出さない。2026-12-06）。
  //  ・初日の結果は初日白（ルール上かならず白）なので、ここでは決めずに呼び出し側で白にする。
  const colorOf = (targetId: PlayerId, salt: string): 'wolf' | 'not-wolf' => {
    const target = game.players.find((x) => x.id === targetId)
    const r = roll(game, playerId, `fakeColor|${salt}`)
    if (me.actualRole === 'madman') return r < 0.3 ? 'wolf' : 'not-wolf'
    return target?.actualRole === 'wolf' ? 'not-wolf' : r < 0.3 ? 'wolf' : 'not-wolf'
  }

  const list: DisclosedResult[] = []
  if (claimedRole === 'seer') {
    // 初日の1件＋確定済みの夜の数だけ、生存者を優先して対象を選ぶ。
    const count = 1 + Math.max(0, game.day - 1)
    const used = new Set<PlayerId>()
    for (let i = 0; i < count; i++) {
      // 翌日以降も結果が変わらないよう、その夜の時点で生きていた人から選ぶ（生死は夜ごとに固定された記録から判定）。
      const base = game.players.filter((x) => x.id !== playerId && !used.has(x.id))
      const deadAt = (x: Player) => !!x.death && ((x.death.phase === 'execution' && x.death.day <= i) || (x.death.phase !== 'execution' && x.death.day < i))
      const alive = base.filter((x) => !deadAt(x))
      const cands = (alive.length > 0 ? alive : base).sort((a, b) => roll(game, playerId, `fakeTarget|${i}|${a.id}`) - roll(game, playerId, `fakeTarget|${i}|${b.id}`))
      const target = cands[0]
      if (!target) break
      used.add(target.id)
      // 1件目は初日白（ルール上かならず白。黒を出すと破綻になる）。2件目以降は夜の結果として色を決める。
      list.push({ targetId: target.id, result: i === 0 ? 'not-wolf' : colorOf(target.id, `seer|${i}|${target.id}`) })
    }
  } else {
    // 霊媒師：確定済みの日の処刑者について結果を出す。
    const days = new Set(nights.map((n) => n.day))
    for (let d = 1; d < game.day; d++) days.add(d)
    for (const d of [...days].sort((a, b) => a - b)) {
      const last = game.voteRounds.filter((r) => r.day === d && r.resolved).slice(-1)[0]
      if (!last?.executedId) continue
      list.push({ targetId: last.executedId, result: colorOf(last.executedId, `medium|${d}`) })
    }
  }
  return list
}

// 真の予言者・霊媒師（人間・AIとも）がまだ公表していない正しい結果
// （予言者：初日白＋確定済みの各夜、霊媒師：確定済みの各霊媒）。クイックCOの「結果開示」で使う。
// 同じ相手・同じ色の公表結果（取り消していないもの）がすでにあれば済みとみなす。
// その役職でCOしていない人・その役職の本物でない人は空。
export function undisclosedTrueResults(game: GameState, playerId: PlayerId, role: 'seer' | 'medium'): DisclosedResult[] {
  const me = game.players.find((x) => x.id === playerId)
  if (me?.actualRole !== role) return []
  const co = game.coRecords.find((c) => c.playerId === playerId && c.status === 'active')
  if (co?.claimedRole !== role) return []
  const done = game.resultClaims.filter((c) => c.speakerId === playerId && c.kind === role && !c.retracted)
  return claimResultsFor(game, playerId, role).filter((r) => !done.some((c) => c.targetId === r.targetId && c.result === r.result))
}

// すでにCO済みのAI（予言者・霊媒師）が、新たに開示すべき結果（前日の夜・処刑の分）。
// 議論が始まったらすぐ、GMが口頭で伝える。
export type AiResultNotice = { aiId: PlayerId; role: 'seer' | 'medium'; coId: string; startIndex: number; results: DisclosedResult[] }

export function pendingAiResultNotices(game: GameState): AiResultNotice[] {
  const out: AiResultNotice[] = []
  for (const p of game.players) {
    if (!p.isAi || !canSpeak(game, p.id)) continue
    const co = game.coRecords.find((c) => c.playerId === p.id && c.status === 'active' && (c.claimedRole === 'seer' || c.claimedRole === 'medium'))
    if (!co) continue
    const role = co.claimedRole as 'seer' | 'medium'
    const done = game.resultClaims.filter((c) => c.speakerId === p.id && c.kind === role).length
    const all = claimResultsFor(game, p.id, role)
    if (all.length > done) out.push({ aiId: p.id, role, coId: co.id, startIndex: done, results: all.slice(done) })
  }
  return out
}
