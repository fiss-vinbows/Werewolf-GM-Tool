// AIの公開情報分析（仕様5-3〜5-4-5、7章）。すべてAiViewだけを入力とし、真の配役は参照しない。
import { roleCountsFor, type PlayerId, type RoleKey } from '../types'
import type { AiView, PublicVoteRound } from './view'
import { DEFAULT_AI_PARAMS, type AiParams } from './params'

// 人狼陣営の最大人数（13人村なら人狼3＋狂人1。11人村は人狼2＋狂人1）。処刑余裕数の計算に使う（方針C-2b）。
function maxEvil(view: AiView): number {
  const counts = roleCountsFor(view.players.length)
  return counts.wolf + counts.madman
}

export function aliveIds(view: AiView): PlayerId[] {
  return view.players.filter((p) => p.alive).map((p) => p.id)
}

export function isAlive(view: AiView, id: PlayerId): boolean {
  return view.players.find((p) => p.id === id)?.alive ?? false
}

// 現在有効なCOをしている人（役職別）。
export function activeClaimants(view: AiView, role: RoleKey): PlayerId[] {
  return unique(view.coRecords.filter((c) => c.status === 'active' && c.claimedRole === role).map((c) => c.playerId))
}

// 撤回・変更済みを含め、一度でもその役職をCOした人（対抗の有無の判定用）。
export function everClaimants(view: AiView, role: RoleKey): PlayerId[] {
  return unique(view.coRecords.filter((c) => c.claimedRole === role).map((c) => c.playerId))
}

// 初日からの単独CO者（方針A・5-4-5）。1日目は暫定白、2日目以降も対抗がなければ確定白。
// どちらの段階でも投票・護衛上は「確定役職者」として扱う。
export function singleCoHolders(view: AiView): Map<PlayerId, RoleKey> {
  const result = new Map<PlayerId, RoleKey>()
  for (const role of ['seer', 'medium', 'bodyguard'] as RoleKey[]) {
    const ever = everClaimants(view, role)
    const active = activeClaimants(view, role)
    if (ever.length !== 1 || active.length !== 1) continue
    const first = view.coRecords.filter((c) => c.playerId === active[0] && c.claimedRole === role).sort((a, b) => a.eventOrder - b.eventOrder)[0]
    // 狩人は2日目以降のCOでも、対抗が出ていなければ単独CO者として守る（2026-10-08確定）。
    if (first?.day !== 1 && role !== 'bodyguard') continue
    // 自分の実役職と矛盾するCOは真扱いしない（自分が本物ならその人は騙り）。
    if (view.selfRole === role && active[0] !== view.selfId) continue
    result.set(active[0], role)
  }
  return result
}

// 初日にその役職を名乗り出た人が1人だけ（現在も有効）の単独CO者。人狼陣営のAIは、この人を投票対象にしない。
// 初日のCO者が複数、または2日目以降に対抗が出た役職は対象外。
export function day1SoleClaimants(view: AiView): Map<PlayerId, RoleKey> {
  const result = new Map<PlayerId, RoleKey>()
  for (const [id, role] of singleCoHolders(view)) {
    const first = view.coRecords.filter((c) => c.playerId === id && c.claimedRole === role).sort((x, y) => x.eventOrder - y.eventOrder)[0]
    if (first?.day === 1) result.set(id, role)
  }
  return result
}

export type SeerClaim = { speakerId: PlayerId; targetId: PlayerId; result: 'wolf' | 'not-wolf'; targetDay: number; eventOrder: number }

// 現在有効な予言者CO者による予言結果の公表。
export function seerClaims(view: AiView): SeerClaim[] {
  const seers = new Set(activeClaimants(view, 'seer'))
  return view.resultClaims
    .filter((c) => c.kind === 'seer' && seers.has(c.speakerId) && (c.result === 'wolf' || c.result === 'not-wolf'))
    .map((c) => ({ speakerId: c.speakerId, targetId: c.targetId, result: c.result as 'wolf' | 'not-wolf', targetDay: c.targetDay, eventOrder: c.eventOrder }))
}

export function mediumClaims(view: AiView): SeerClaim[] {
  const mediums = new Set(activeClaimants(view, 'medium'))
  return view.resultClaims
    .filter((c) => c.kind === 'medium' && mediums.has(c.speakerId) && (c.result === 'wolf' || c.result === 'not-wolf'))
    .map((c) => ({ speakerId: c.speakerId, targetId: c.targetId, result: c.result as 'wolf' | 'not-wolf', targetDay: c.targetDay, eventOrder: c.eventOrder }))
}

// 公開情報上の確定霊媒師（初日からの単独CO霊媒師）。
export function confirmedMedium(view: AiView): PlayerId | null {
  for (const [id, role] of singleCoHolders(view)) if (role === 'medium') return id
  return null
}

// 確定予言者：初日からの単独CO予言者、またはAI視点で真と分かった予言者（aiKnownSeerTruth）。
export function confirmedSeer(view: AiView): PlayerId | null {
  for (const [id, role] of singleCoHolders(view)) if (role === 'seer') return id
  return aiKnownSeerTruth(view).trueSeer
}

// AI自身の確実な情報から分かる予言者CO者の真偽（2026-10-05追加）。
// 村人陣営AIが「人間と知っている人」（自分自身・自分の予言の白）に黒を出した予言者CO者は、AI視点で偽物（人外）。
// 予言者COが2人以上いて、偽物を除くと1人だけ残る場合、その人をAI視点の真予言者とする。
// これはAI本人だけの推論であり、村全体の破綻（7-2）とは区別する。
export function aiKnownSeerTruth(view: AiView): { trueSeer: PlayerId | null; fakes: Map<PlayerId, string> } {
  const fakes = new Map<PlayerId, string>()
  if (view.selfRole === 'wolf' || view.selfRole === 'madman') return { trueSeer: null, fakes }
  const humans = new Set(ownKnownHumans(view))
  const seers = activeClaimants(view, 'seer').filter((id) => id !== view.selfId)
  for (const c of seerClaims(view)) {
    if (c.speakerId === view.selfId || c.result !== 'wolf' || !humans.has(c.targetId) || fakes.has(c.speakerId)) continue
    fakes.set(c.speakerId, c.targetId === view.selfId ? '自分（人間）に黒を出した偽の予言者' : `自分の予言で白の${nameOf(view, c.targetId)}に黒を出した偽の予言者`)
  }
  const remaining = seers.filter((id) => !fakes.has(id))
  const trueSeer = view.selfRole !== 'seer' && seers.length >= 2 && fakes.size > 0 && remaining.length === 1 ? remaining[0] : null
  return { trueSeer, fakes }
}

export type Breakdown = { playerId: PlayerId; reason: string }

// 7-2 の破綻条件（公開情報のみ）。AI本人だけが知る偽物判定は含めない。
export function brokenPlayers(view: AiView): Breakdown[] {
  const result: Breakdown[] = []
  const seers = activeClaimants(view, 'seer')
  const claims = seerClaims(view)
  const cMedium = confirmedMedium(view)
  const cMediumClaims = cMedium ? mediumClaims(view).filter((c) => c.speakerId === cMedium) : []
  for (const s of seers) {
    const mine = claims.filter((c) => c.speakerId === s)
    const blacks = unique(mine.filter((c) => c.result === 'wolf').map((c) => c.targetId))
    const attacked = blacks.find((t) => view.players.find((p) => p.id === t)?.death?.cause === 'attack')
    if (attacked) {
      result.push({ playerId: s, reason: `A: 黒を出した${nameOf(view, attacked)}が襲撃死` })
      continue
    }
    if (blacks.length >= 4) {
      result.push({ playerId: s, reason: `B: 異なる${blacks.length}人へ黒` })
      continue
    }
    const contradicted = blacks.find((t) => cMediumClaims.some((m) => m.targetId === t && m.result === 'not-wolf'))
    if (contradicted) {
      result.push({ playerId: s, reason: `C: 黒を出した${nameOf(view, contradicted)}に確定霊媒師が白` })
      continue
    }
    if (seers.length >= 3) {
      const whitedSeers = unique(mine.filter((c) => c.result === 'not-wolf' && seers.includes(c.targetId) && c.targetId !== s).map((c) => c.targetId))
      if (whitedSeers.length >= 2) {
        result.push({ playerId: s, reason: 'D: 予言者3COで他の予言者2人へ白' })
        continue
      }
    }
    if (mine.some((c) => c.targetDay === 1 && c.result === 'wolf')) {
      result.push({ playerId: s, reason: 'E: 初日の予言結果として黒' })
    }
  }
  return result
}

// 確定白（5-4-5）。行動上の白扱いであり、真の配役の保証ではない。
export function confirmedWhites(view: AiView): Map<PlayerId, string> {
  const result = new Map<PlayerId, string>()
  const holders = singleCoHolders(view)
  for (const [id, role] of holders) {
    // 初日は「暫定白」。投票対象外という扱いは同じ（方針A）。
    const coDay = view.coRecords.filter((c) => c.playerId === id && c.claimedRole === role).sort((a, b) => a.eventOrder - b.eventOrder)[0]?.day ?? 1
    result.set(
      id,
      coDay > 1 ? `単独${roleLabel(role)}CO（${coDay}日目から対抗なし）` : view.day <= 1 ? `初日単独${roleLabel(role)}CO（暫定白）` : `初日から単独${roleLabel(role)}CO（確定白）`,
    )
  }
  // AI視点の真予言者本人と、その白（2026-10-05追加）。
  const { trueSeer } = aiKnownSeerTruth(view)
  if (trueSeer) {
    result.set(trueSeer, 'AI視点の真予言者（対抗が自分に黒を出した偽物）')
    for (const c of seerClaims(view)) if (c.speakerId === trueSeer && c.result === 'not-wolf' && !result.has(c.targetId)) result.set(c.targetId, `AI視点の真予言者${nameOf(view, trueSeer)}の白`)
  }
  // 予言者CO者全員から白をもらった人。予言者COが1人だけなら、その人の白で満たされる（2026-10-09修正：
  // 以前は2人以上のときだけ判定しており、単独COの予言者の白が投票対象外になっていなかった）。
  const seers = activeClaimants(view, 'seer')
  if (seers.length >= 1) {
    const claims = seerClaims(view)
    for (const p of view.players) {
      if (result.has(p.id)) continue
      if (seers.every((s) => s !== p.id && claims.some((c) => c.speakerId === s && c.targetId === p.id && c.result === 'not-wolf'))) {
        result.set(p.id, seers.length === 1 ? '単独の予言者CO者から白' : '予言者CO者全員から白')
      }
    }
  }
  // 護衛成功通知のあった夜に狩人CO者が公表した護衛先。狩人CO者の主張が割れたら保留する。
  const guards = activeClaimants(view, 'bodyguard')
  for (const night of view.guardSuccessNights) {
    const claims = view.resultClaims.filter((c) => c.kind === 'guard' && guards.includes(c.speakerId) && c.announcedDay === night + 1)
    const targets = unique(claims.map((c) => c.targetId))
    if (targets.length === 1) result.set(targets[0], `${night}日目夜の護衛成功先`)
  }
  // 狩人CO者がG（護衛成功した先）として発表した人。GMから護衛成功の通知があった場合だけ白扱いにし、
  // 狩人CO者が複数いてGの主張が食い違う場合は保留する（2026-10-05追加）。
  if (view.guardSuccessNights.length > 0) {
    const gClaims = view.resultClaims.filter((c) => c.kind === 'guard' && c.result === 'guard-success' && guards.includes(c.speakerId))
    const bySpeaker = new Map<PlayerId, string>()
    for (const c of gClaims) bySpeaker.set(c.speakerId, [...new Set([...(bySpeaker.get(c.speakerId)?.split(',') ?? []), c.targetId])].sort().join(','))
    const sets = unique([...bySpeaker.values()])
    if (sets.length === 1) for (const id of sets[0].split(',')) if (!result.has(id)) result.set(id, '狩人COの護衛成功先（G）')
  }
  return result
}

// 処刑余裕数（方針C-2b）＝ floor((生存人数－1)÷2) － 推定残存人狼陣営の最大人数。
export function executionMargin(view: AiView): { margin: number; remainingEvil: number; explanation: string } {
  const alive = aliveIds(view).length
  const executed = view.players.filter((p) => p.death?.cause === 'execution').map((p) => p.id)
  const cMedium = confirmedMedium(view)
  const broken = new Set(brokenPlayers(view).map((b) => b.playerId))
  const cWolves = confirmedWolves(view)
  const { fakes } = aiKnownSeerTruth(view)
  let confirmedEvilDead = 0
  for (const id of executed) {
    const own = view.ownMediumResults.find((r) => r.targetId === id)
    const publicMedium = cMedium ? mediumClaims(view).find((c) => c.speakerId === cMedium && c.targetId === id) : undefined
    // 霊媒CO者全員が同じ処刑者に黒を出していれば、人狼の処刑を確認済みとする（C-10、2026-10-04確定）。
    const mediums = activeClaimants(view, 'medium')
    const forX = mediumClaims(view).filter((c) => c.targetId === id)
    const allMediumsBlack = mediums.length > 0 && mediums.every((m) => forX.some((c) => c.speakerId === m && c.result === 'wolf')) && forX.every((c) => c.result === 'wolf')
    const isWolf = own ? own.result === 'wolf' : publicMedium ? publicMedium.result === 'wolf' : allMediumsBlack
    // 確定予言者（AI視点の真予言者を含む）の黒で処刑された人、AI視点の偽物の処刑も人外の処刑として数える（2026-10-05追加）。
    const knownEvil = cWolves.has(id) || fakes.has(id)
    // 霊媒結果と破綻を二重加算しない。
    if (isWolf || broken.has(id) || knownEvil) confirmedEvilDead += 1
  }
  const remainingEvil = Math.max(0, maxEvil(view) - confirmedEvilDead)
  const base = Math.floor((alive - 1) / 2)
  const margin = base - remainingEvil
  return { margin, remainingEvil, explanation: `生存${alive}人 → 残り処刑${base}回 − 残存人外最大${remainingEvil}人 = 余裕${margin}` }
}

// 確定人狼（行動上）。自分の実際の結果、確定予言者の黒、予言者2COの両黒。
export function confirmedWolves(view: AiView): Map<PlayerId, string> {
  const result = new Map<PlayerId, string>()
  for (const r of view.ownSeerResults) if (r.result === 'wolf') result.set(r.targetId, '自分の予言で人狼')
  const ownWhite = new Set(ownKnownHumans(view))
  const claims = seerClaims(view)
  const cSeer = confirmedSeer(view)
  if (cSeer) {
    for (const c of claims) if (c.speakerId === cSeer && c.result === 'wolf' && !ownWhite.has(c.targetId) && !result.has(c.targetId)) result.set(c.targetId, '確定予言者の黒')
  }
  const seers = activeClaimants(view, 'seer')
  if (seers.length === 2) {
    for (const p of view.players) {
      if (seers.includes(p.id)) continue
      const both = seers.every((s) => claims.some((c) => c.speakerId === s && c.targetId === p.id && c.result === 'wolf'))
      if (both && !ownWhite.has(p.id) && !result.has(p.id)) result.set(p.id, '予言者2COの両黒')
    }
  }
  // 自分自身を人狼扱いすることはない（自分の実役職が絶対）。
  if (view.selfRole !== 'wolf') result.delete(view.selfId)
  return result
}

// 自分の実際の情報から人間と分かっている人。
export function ownKnownHumans(view: AiView): PlayerId[] {
  const ids = view.ownSeerResults.filter((r) => r.result === 'not-wolf').map((r) => r.targetId)
  if (view.selfRole !== 'wolf') ids.push(view.selfId)
  return unique(ids)
}

export type Roller = { role: 'medium' | 'seer'; targets: PlayerId[]; startedDay: number; basis: string }

// ローラーの認識（方針C-2c）。先行票の過半数が対象役職のCO者全体に入っていれば成立。
// 2日目以降に新しく始まったローラーには追従しないため、初日の投票でのみ開始を認識する。
// 初日の通常投票は自分より前の票、初日の決選投票は公開済みの全票で判定する（C-5、2026-10-04確定）。
// 対象は初日時点のCO者に、その後同じ役職をCOした人を加える。スライドで抜けた人も残す（C-6、2026-10-04確定）。
export function detectRoller(view: AiView, currentRoundId: string | undefined): Roller | null {
  for (const round of view.voteRounds.filter((r) => r.day === 1)) {
    let votes = round.votes
    if (round.kind === 'normal' && round.id !== currentRoundId) {
      // 判断中のラウンドなら公開済みの票すべて、過去のラウンドなら自分の票より前の票で判定する。
      const own = round.votes.find((v) => v.voterId === view.selfId)
      if (own) votes = round.votes.filter((v) => v.order < own.order)
    }
    if (votes.length === 0) continue
    for (const [role, minCo] of [['medium', 2], ['seer', 3]] as const) {
      const claimants = everClaimantsAsOf(view, role, 1)
      if (claimants.length < minCo) continue
      const onClaimants = votes.filter((v) => claimants.includes(v.targetId)).length
      if (onClaimants * 2 > votes.length) {
        const kind = round.kind === 'normal' ? '初日の通常投票' : '初日の決選投票'
        return {
          role,
          targets: unique([...claimants, ...activeClaimants(view, role)]),
          startedDay: 1,
          basis: `${kind}の${votes.length}票中${onClaimants}票が${roleLabel(role)}CO者へ集中`,
        }
      }
    }
  }
  return null
}

function everClaimantsAsOf(view: AiView, role: RoleKey, day: number): PlayerId[] {
  return unique(view.coRecords.filter((c) => c.claimedRole === role && c.day <= day).map((c) => c.playerId))
}

// 当該ラウンドの公開済み得票数。
export function voteCounts(round: PublicVoteRound | undefined): Map<PlayerId, number> {
  const m = new Map<PlayerId, number>()
  for (const v of round?.votes ?? []) m.set(v.targetId, (m.get(v.targetId) ?? 0) + 1)
  return m
}

// 直近の昼の最終得票数（その日の最後の確定済みラウンド）。
export function lastDayFinalCounts(view: AiView): Map<PlayerId, number> {
  const resolved = view.voteRounds.filter((r) => r.resolved)
  return voteCounts(resolved[resolved.length - 1])
}

// 投票履歴による村人らしさの評価点（5-4-4a）。点を付けるのは投票者。
// adopted: 処刑者ごとに採用する霊媒結果。
export function villageScores(
  view: AiView,
  adopted: Map<PlayerId, 'wolf' | 'not-wolf'>,
  params: AiParams = DEFAULT_AI_PARAMS,
): Map<PlayerId, number> {
  const scores = new Map<PlayerId, number>()
  const madmen = new Set(activeClaimants(view, 'madman'))
  for (const round of view.voteRounds) {
    if (!round.resolved) continue
    for (const v of round.votes) {
      const res = adopted.get(v.targetId)
      if (!res) continue // 未判定の投票先は保留
      // 投票時点で公開の破綻者だった人への投票は0点。後で人狼と分かっても加点しない（5-4-4a・C-12）。
      // 解除後の票は通常どおり評価する。
      if (brokenAtVote(view, round.day, v.afterEventOrder).has(v.targetId)) continue
      // 狂人COした人（霊媒結果は人間）への投票は0点。狂人は人狼陣営なので、投票者を疑う理由にならない（C-13、2026-10-04確定）。
      if (res === 'not-wolf' && madmen.has(v.targetId)) continue
      const delta =
        round.kind === 'normal' ? (res === 'wolf' ? params.normalWolf : params.normalHuman) : res === 'wolf' ? params.runoffWolf : params.runoffHuman
      scores.set(v.voterId, (scores.get(v.voterId) ?? 0) + delta)
    }
  }
  return scores
}

// 評価点の採用霊媒結果：自分の実結果 → 確定霊媒師の公表 → 霊媒CO者全員が一致した公表。
export function adoptedMediumResults(view: AiView, overrides?: Map<PlayerId, 'wolf' | 'not-wolf'>): Map<PlayerId, 'wolf' | 'not-wolf'> {
  const result = new Map<PlayerId, 'wolf' | 'not-wolf'>()
  const claims = mediumClaims(view)
  const cMedium = confirmedMedium(view)
  const executed = view.players.filter((p) => p.death?.cause === 'execution').map((p) => p.id)
  for (const id of executed) {
    const own = view.ownMediumResults.find((r) => r.targetId === id)
    if (own) {
      result.set(id, own.result)
      continue
    }
    if (overrides?.has(id)) {
      result.set(id, overrides.get(id)!)
      continue
    }
    const forX = claims.filter((c) => c.targetId === id)
    const fromConfirmed = forX.find((c) => c.speakerId === cMedium)
    if (fromConfirmed) {
      result.set(id, fromConfirmed.result)
      continue
    }
    const results = unique(forX.map((c) => c.result))
    if (results.length === 1) result.set(id, results[0])
  }
  return result
}

export function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)]
}

export function nameOf(view: AiView, id: PlayerId): string {
  return view.players.find((p) => p.id === id)?.displayName ?? id
}

export function roleLabel(role: RoleKey): string {
  return { villager: '村人', wolf: '人狼', madman: '狂人', seer: '予言者', medium: '霊媒師', bodyguard: '狩人', fox: '妖狐' }[role]
}

// 生存中の有効な人狼CO者を、実際のCO順（eventOrder）で並べる（11-1）。
// 撤回・死亡した人は除く。同じ人が複数回人狼COした場合は、現在有効なCOのうち最初のものを使う。
export function wolfCoOrder(view: AiView): PlayerId[] {
  const first = new Map<PlayerId, number>()
  for (const c of view.coRecords) {
    if (c.status !== 'active' || c.claimedRole !== 'wolf' || !isAlive(view, c.playerId)) continue
    first.set(c.playerId, Math.min(first.get(c.playerId) ?? Infinity, c.eventOrder))
  }
  return [...first.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id)
}

// 追従対象者の参照できる票（11-1・11-5）。
// 通常投票：判断中のラウンドで公開済みの票。決選投票：同じ日の直前ラウンドの公開済みの票。
// 参照できる票がなければnull（11-5。呼び出し側で候補内ランダムとする、2026-10-04確定）。
export function followeeVote(view: AiView, followeeId: PlayerId, roundId: string): PlayerId | null {
  const idx = view.voteRounds.findIndex((r) => r.id === roundId)
  if (idx < 0) return null
  const current = view.voteRounds[idx]
  let ref: PublicVoteRound | undefined = current
  if (current.kind !== 'normal') {
    ref = view.voteRounds
      .slice(0, idx)
      .reverse()
      .find((r) => r.day === current.day)
  }
  return ref?.votes.find((v) => v.voterId === followeeId)?.targetId ?? null
}

// COと公表結果の開始・撤回の時点（通し番号 → 日）。
function eventPoints(view: AiView): Map<number, number> {
  const points = new Map<number, number>()
  for (const c of view.coRecords) {
    points.set(c.eventOrder, c.day)
    if (c.ended) points.set(c.ended.order, c.ended.day)
  }
  for (const c of [...view.resultClaims, ...view.retractedResultClaims]) {
    points.set(c.eventOrder, c.announcedDay)
    if (c.retractedAt) points.set(c.retractedAt.order, c.retractedAt.day)
  }
  return points
}

// 時点t（通し番号）・日dayの公表内容を再現したビュー。
function snapshotAt(view: AiView, t: number, day: number): AiView {
  const allClaims = [...view.resultClaims, ...view.retractedResultClaims]
  return {
    ...view,
    day,
    // 襲撃死は翌朝に公開されるため、その時点の日より前の死亡だけを見せる。
    players: view.players.map((p) => (p.death && p.death.day >= day ? { ...p, alive: true, death: null } : p)),
    coRecords: view.coRecords
      .filter((c) => c.eventOrder <= t && !(c.ended && c.ended.order <= t))
      .map((c) => ({ ...c, status: 'active' as const })),
    resultClaims: allClaims.filter((c) => c.eventOrder <= t && !(c.retractedAt && c.retractedAt.order <= t)),
  }
}

// 破綻が解除された人（7-4）。過去のある時点の公表内容で破綻条件に当たり、
// 本人の撤回・訂正・スライドによって現在は当たらなくなった生存者。村を混乱させた履歴として扱う。
// 他人の撤回（例：確定霊媒師が白を撤回）で条件から外れた場合は対象外（2026-10-04確定）。
// COと公表結果の開始・撤回の時点を順に再現し、各時点で実際に同時に存在した主張だけで判定する。
// 撤回時点の記録がない旧データは、撤回されずに残っていたものとして扱う（従来の近似）。
export function releasedBrokenPlayers(view: AiView): Breakdown[] {
  const current = new Set(brokenPlayers(view).map((b) => b.playerId))
  const result = new Map<PlayerId, Breakdown>()
  for (const [t, day] of [...eventPoints(view).entries()].sort((a, b) => a[0] - b[0])) {
    const snapshot = snapshotAt(view, t, day)
    for (const b of brokenPlayers(snapshot)) {
      const id = b.playerId
      if (current.has(id) || result.has(id) || !isAlive(view, id)) continue
      // 現在の状態に、この時点より後に行った本人の撤回・変更だけを戻す。それで破綻するなら、
      // 解除したのは本人の撤回・訂正・スライドである。
      const own: AiView = {
        ...view,
        coRecords: view.coRecords.map((c) =>
          c.playerId === id && c.eventOrder <= t && c.status !== 'active' && (!c.ended || c.ended.order > t) ? { ...c, status: 'active' as const } : c,
        ),
        resultClaims: [
          ...view.resultClaims,
          ...view.retractedResultClaims.filter((c) => c.speakerId === id && c.eventOrder <= t && (!c.retractedAt || c.retractedAt.order > t)),
        ],
      }
      if (brokenPlayers(own).some((x) => x.playerId === id)) result.set(id, { playerId: id, reason: `解除済み（${b.reason}）` })
    }
  }
  return [...result.values()]
}

// 投票時点で公開の破綻者だった人。afterEventOrderがない旧データは、前日までの公表内容で判定する。
function brokenAtVote(view: AiView, day: number, afterEventOrder: number | undefined): Set<PlayerId> {
  let t = afterEventOrder
  if (t === undefined) {
    const before = [...eventPoints(view).entries()].filter(([, d]) => d < day).map(([o]) => o)
    if (before.length === 0) return new Set()
    t = Math.max(...before)
  }
  return new Set(brokenPlayers(snapshotAt(view, t, day)).map((b) => b.playerId))
}
