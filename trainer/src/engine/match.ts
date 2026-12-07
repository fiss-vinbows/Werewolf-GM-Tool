// 全員AIのチャット人狼の対戦エンジン（仕様案3章①・4〜6章、段階1）。
// ルールに従って 朝 → 議論（手挙げ式・3巡）→ 投票 → 処刑・遺言 → 夜 を進め、すべてを記録する。
// ゲームの記録は GM記録ツールと同じ形（GameState）で持ち、チャットの発言はそれに追加する形で持つ。
import type { DisclosedResult } from '../../../app/src/domain/ai/coPlan'
import { seededRng } from '../../../app/src/sim/simulate'
import { canSpeakDuringVote } from '../../../app/src/domain/speech'
import { createInitialGameState } from '../../../app/src/domain/factory'
import type { CoRecord, GameState, NightRecord, PlayerId, ResultClaim, RoleKey, VoteRound, VoteRoundKind } from '../../../app/src/domain/types'
import type { Match, MatchLine, MatchPlayer, Phase, RoleKey as TrainerRole, SpeechKind } from '../domain/types'
import type { Agent, DiscussionObs, SpeechAct, SpokenAct, WolfChatAct } from './agent'
import { RuleAgent } from './ruleAgent'
import { resultsText, text } from './text'

export const PLAYER_NAMES = ['アキラ', 'ミサキ', 'ケンタ', 'ユウコ', 'ダイスケ', 'ハルカ', 'ショウ', 'ナナミ', 'リョウ', 'サクラ', 'タクミ', 'エリ', 'ジュン']

const ROLES: RoleKey[] = ['wolf', 'wolf', 'wolf', 'madman', 'seer', 'medium', 'bodyguard', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager']

// 手挙げ式の議論（仕様案5-1）。
export const DISCUSSION = {
  rounds: 3,
  // これより話したい度合いが低い人は手を挙げない（パス）。
  threshold: 0.2,
  // 1回の発言の機会で言える発言の数（確定 2-2）。
  maxActs: 2,
}

const MAX_DAYS = 20

export type MatchOptions = {
  // プレイヤーごとのAI。省略時はすべてルールAI。
  agentFor?: (playerId: PlayerId, role: RoleKey) => Agent
  maxDays?: number
}

export type MatchResult = Match & {
  // 終了時点のゲームの記録（GM記録ツールと同じ形）。
  game: GameState
}

export function runMatch(seed: number, opts: MatchOptions = {}): MatchResult {
  const rng = seededRng(seed)
  const maxDays = opts.maxDays ?? MAX_DAYS
  const g: GameState = createInitialGameState()
  g.meta.gameId = `chat-${seed}`
  const roles = shuffle(ROLES, rng)
  g.players = g.players.map((p, i) => ({ ...p, displayName: PLAYER_NAMES[i], isAi: true, actualRole: roles[i], alive: true, death: null }))
  g.phase = 'day'
  g.day = 1
  g.pauseIntervals = []
  const ids = g.players.map((p) => p.id)
  const player = (id: PlayerId) => g.players.find((p) => p.id === id)!
  const roleOf = (id: PlayerId) => player(id).actualRole!
  const alive = (id: PlayerId) => player(id).alive
  const aliveIds = () => ids.filter(alive)
  const seat = (id: PlayerId) => ids.indexOf(id)
  const nameOf = (id: PlayerId) => player(id).displayName
  const agents = new Map<PlayerId, Agent>(ids.map((id) => [id, opts.agentFor?.(id, roleOf(id)) ?? new RuleAgent()]))
  const agent = (id: PlayerId) => agents.get(id)!
  const fakeRoles = new Map<PlayerId, RoleKey>()

  // 初日白：人狼と予言者以外から抽選。
  const seerId = ids.find((id) => roleOf(id) === 'seer')!
  g.day1WhiteNotice = pick(ids.filter((id) => roleOf(id) !== 'wolf' && id !== seerId), rng)

  // ---- 記録 ----
  const lines: MatchLine[] = []
  const line = (phase: Phase, speakerId: PlayerId | null, kind: SpeechKind, body: string, extra: Partial<MatchLine> = {}) => {
    lines.push({ id: lines.length + 1, day: g.day, phase, speakerId: speakerId === null ? null : seat(speakerId), kind, text: body, ...extra })
  }
  const system = (phase: Phase, body: string) => line(phase, null, 'system', body)

  const addClaims = (speakerId: PlayerId, co: CoRecord, results: DisclosedResult[], start: number) => {
    const role = co.claimedRole
    results.forEach((r, i) => {
      const executedDay = player(r.targetId).death?.phase === 'execution' ? player(r.targetId).death!.day : g.day - 1
      const c: ResultClaim = {
        id: `c${g.eventCounter + 1}`,
        eventOrder: ++g.eventCounter,
        coId: co.id,
        kind: role === 'bodyguard' ? 'guard' : role === 'seer' ? 'seer' : 'medium',
        speakerId,
        targetId: r.targetId,
        targetDay: role === 'medium' ? executedDay : start + i + 1,
        announcedDay: g.day,
        result: r.result,
        recordedAt: '',
        retracted: false,
      }
      g.resultClaims.push(c)
    })
  }

  const activeCo = (id: PlayerId) => g.coRecords.find((c) => c.playerId === id && c.status === 'active')

  // 発言を記録し、CO・結果発表はゲームの記録にも反映する。記録したら true。
  const apply = (speakerId: PlayerId, act: SpeechAct, phase: Phase, round?: number): boolean => {
    const base = { round }
    switch (act.kind) {
      case 'co': {
        if (activeCo(speakerId)) return false
        const rec: CoRecord = {
          id: `co-${g.eventCounter + 1}`,
          eventOrder: ++g.eventCounter,
          day: g.day,
          claimedRole: act.role,
          playerId: speakerId,
          recordedAt: '',
          status: 'active',
          supersedes: null,
          note: '',
          afterVoteCount: g.phase === 'vote' ? g.voteEventCounter : null,
        }
        g.coRecords.push(rec)
        if (act.role !== roleOf(speakerId)) fakeRoles.set(speakerId, act.role)
        const body = text.co(act.role) + resultsText(act.role, act.results, nameOf)
        addClaims(speakerId, rec, act.results, 0)
        line(phase, speakerId, 'co', body, base)
        return true
      }
      case 'report': {
        const co = activeCo(speakerId)
        if (!co || act.results.length === 0) return false
        const start = g.resultClaims.filter((c) => c.speakerId === speakerId && c.coId === co.id).length
        addClaims(speakerId, co, act.results, start)
        line(phase, speakerId, 'report', resultsText(co.claimedRole, act.results, nameOf), base)
        return true
      }
      case 'suspect':
        if (!alive(act.targetId) || act.targetId === speakerId) return false
        line(phase, speakerId, 'suspect', text.suspect(nameOf(act.targetId), act.evidence), { ...base, targetId: seat(act.targetId), evidenceCount: act.evidence.length })
        return true
      case 'defend': {
        if (!alive(act.targetId)) return false
        const self = act.targetId === speakerId
        const co = activeCo(act.targetId)
        const body = self ? text.defendSelf(act.evidence) : text.trust(nameOf(act.targetId), co?.claimedRole ?? null, act.evidence)
        line(phase, speakerId, 'defend', body, { ...base, targetId: seat(act.targetId), evidenceCount: act.evidence.length })
        return true
      }
      case 'vote':
        if (!alive(act.targetId) || act.targetId === speakerId) return false
        line(phase, speakerId, 'vote', text.vote(nameOf(act.targetId)), { ...base, targetId: seat(act.targetId) })
        return true
      case 'policy':
        line(phase, speakerId, 'policy', text.policy(act.policy), base)
        return true
    }
  }

  // ---- 勝敗 ----
  const winner = (): 'village' | 'wolf' | null => {
    const w = aliveIds().filter((id) => roleOf(id) === 'wolf').length
    const o = aliveIds().length - w
    if (w === 0) return 'village'
    if (w >= o) return 'wolf'
    return null
  }
  const finish = (w: 'village' | 'wolf' | 'draw'): MatchResult => {
    g.phase = 'finished'
    g.finished = w !== 'draw'
    g.winner = w === 'draw' ? null : w
    system('result', w === 'village' ? '人狼がいなくなりました。村人陣営の勝利です。' : w === 'wolf' ? '人狼が村人と同数になりました。人狼陣営の勝利です。' : `${maxDays}日目を過ぎたため引き分けです。`)
    const players: MatchPlayer[] = g.players.map((p, i) => ({ id: i, name: p.displayName, role: p.actualRole as TrainerRole, fakeRole: fakeRoles.get(p.id) as TrainerRole | undefined }))
    return { id: `m${seed}`, seed, winner: w, days: g.day, learnedRoles: [], players, lines, game: g }
  }

  // ---- 議論 ----
  let todaysSpeech: SpokenAct[] = []
  const spokenCount = new Map<PlayerId, number>()
  const obsFor = (selfId: PlayerId, round: number, progress: number): DiscussionObs => ({
    game: g,
    selfId,
    day: g.day,
    round,
    progress,
    todaysSpeech,
    spokenToday: spokenCount.get(selfId) ?? 0,
    rng,
  })

  const discussion = () => {
    g.phase = 'day'
    g.discussionEnded = false
    todaysSpeech = []
    spokenCount.clear()
    system('discussion', `${g.day}日目の議論を始めます（手挙げ式・${DISCUSSION.rounds}巡）。`)
    for (let round = 1; round <= DISCUSSION.rounds; round++) {
      const spoken = new Set<PlayerId>()
      for (;;) {
        const n = aliveIds().length
        const progress = (round - 1 + spoken.size / n) / DISCUSSION.rounds
        let best: PlayerId | null = null
        let bestDesire = -1
        // 席の順に見て、度合いが一番高い人（同じなら席の早い人）が話す。
        for (const id of aliveIds()) {
          if (spoken.has(id)) continue
          const d = agent(id).desire(obsFor(id, round, progress))
          if (d >= DISCUSSION.threshold && d > bestDesire) {
            best = id
            bestDesire = d
          }
        }
        if (!best) break
        spoken.add(best)
        const acts = agent(best).speak(obsFor(best, round, progress)).slice(0, DISCUSSION.maxActs)
        let said = false
        for (const act of acts) {
          if (apply(best, act, 'discussion', round)) {
            todaysSpeech.push({ speakerId: best, day: g.day, round, act })
            said = true
          }
        }
        if (said) spokenCount.set(best, (spokenCount.get(best) ?? 0) + 1)
      }
    }
    g.discussionEnded = true
  }

  // ---- 投票 ----
  const runRound = (kind: VoteRoundKind, candidateIds: PlayerId[]): PlayerId[] => {
    const round: VoteRound = { id: `r${g.day}-${kind}`, day: g.day, kind, aiOrder: null, votes: [], candidateIds, executedId: null, resolved: false, nextVoteOrder: 1 }
    g.voteRounds.push(round)
    const voters = aliveIds().filter((id) => kind === 'normal' || !candidateIds.includes(id))
    const roundInput = { id: round.id, kind, candidateIds }
    const voteObs = (selfId: PlayerId) => ({ game: g, selfId, round: roundInput, todaysSpeech, rng })
    // 投票前・投票中のCO（まだ投票していない人と、決選の候補者だけが発言できる）。
    const coCheck = () => {
      for (const id of aliveIds()) {
        if (!canSpeakDuringVote(g, id)) continue
        const act = agent(id).voteTimeCo(voteObs(id))
        if (act && apply(id, act, 'vote')) todaysSpeech.push({ speakerId: id, day: g.day, round: 0, act })
      }
    }
    const cast = (voterId: PlayerId, targetId: PlayerId, speech: string) => {
      round.votes.push({ voterId, targetId, recordedAt: '', order: round.votes.length + 1, globalOrder: ++g.voteEventCounter, afterEventOrder: g.eventCounter })
      line('vote', voterId, 'ballot', speech, { targetId: seat(targetId) })
    }
    const legalTarget = (voterId: PlayerId, t: PlayerId) => t !== voterId && alive(t) && (kind === 'normal' || candidateIds.includes(t))
    const fallback = (voterId: PlayerId) => pick((kind === 'normal' ? aliveIds() : candidateIds).filter((t) => legalTarget(voterId, t)), rng)

    if (kind === 'normal') {
      system('vote', '投票に入ります（席の順に1人ずつ公開で投票）。')
      // 通常投票：席の順。開始位置は日ごとに1つずつずらす（仕様案4章）。
      const start = (g.day - 1) % voters.length
      const order = [...voters.slice(start), ...voters.slice(0, start)]
      for (const voterId of order) {
        coCheck()
        const c = agent(voterId).vote(voteObs(voterId))
        const t = legalTarget(voterId, c.targetId) ? c.targetId : fallback(voterId)
        cast(voterId, t, t === c.targetId ? c.speech : text.vote(nameOf(t)))
      }
    } else {
      system('vote', `決選投票です（${candidateIds.map(nameOf).map((x) => `${x}さん`).join('・')}、一斉に投票）。`)
      coCheck()
      // 一斉投票：全員が決めてから公開する。
      const choices = voters.map((voterId) => ({ voterId, c: agent(voterId).vote(voteObs(voterId)) }))
      for (const { voterId, c } of choices) {
        const t = legalTarget(voterId, c.targetId) ? c.targetId : fallback(voterId)
        cast(voterId, t, t === c.targetId ? c.speech : text.vote(nameOf(t)))
      }
    }
    round.resolved = true
    const counts = new Map<PlayerId, number>()
    for (const v of round.votes) counts.set(v.targetId, (counts.get(v.targetId) ?? 0) + 1)
    const max = Math.max(0, ...counts.values())
    const leaders = max > 0 ? [...counts.entries()].filter(([, c]) => c === max).map(([id]) => id) : []
    if (leaders.length === 1) round.executedId = leaders[0]
    return leaders
  }

  const vote = (): PlayerId | null => {
    g.phase = 'vote'
    let leaders = runRound('normal', aliveIds())
    if (leaders.length > 1) leaders = runRound('runoff1', leaders)
    if (leaders.length > 1) leaders = runRound('runoff2', leaders)
    return leaders.length === 1 ? leaders[0] : null
  }

  // ---- 夜 ----
  const night = () => {
    g.phase = 'night'
    const rec: NightRecord = { day: g.day, seer: null, seerSkipped: false, medium: null, mediumSkipped: false, bodyguard: null, guardSkipped: false, wolf: null }
    const nightObs = (selfId: PlayerId) => ({ game: g, selfId, rng })
    const executedToday = g.voteRounds.filter((r) => r.day === g.day && r.resolved).slice(-1)[0]?.executedId ?? null

    const seer = ids.find((id) => roleOf(id) === 'seer' && alive(id))
    if (seer) {
      let t = agent(seer).seerTarget(nightObs(seer))
      if (t === seer || !alive(t)) t = pick(aliveIds().filter((x) => x !== seer), rng)
      rec.seer = { day: g.day, targetId: t, result: roleOf(t) === 'wolf' ? 'wolf' : 'not-wolf' }
    } else rec.seerSkipped = true
    const medium = ids.find((id) => roleOf(id) === 'medium' && alive(id))
    if (medium && executedToday) rec.medium = { day: g.day, targetId: executedToday, result: roleOf(executedToday) === 'wolf' ? 'wolf' : 'not-wolf' }
    else rec.mediumSkipped = true
    const guard = ids.find((id) => roleOf(id) === 'bodyguard' && alive(id))
    let guardTarget: PlayerId | null = null
    if (guard) {
      const t = agent(guard).guardTarget(nightObs(guard))
      guardTarget = t && t !== guard && alive(t) ? t : null
    } else rec.guardSkipped = true

    // 人狼の相談（仕様案5-2）：2人以上なら1巡の相談 → 全員の希望 → 多数決（同数ならランダム）。
    const wolves = aliveIds().filter((id) => roleOf(id) === 'wolf')
    const legalAttack = (t: PlayerId) => alive(t) && roleOf(t) !== 'wolf'
    const chat: { speakerId: PlayerId; act: WolfChatAct }[] = []
    const chatObs = (selfId: PlayerId) => ({ game: g, selfId, chat, rng })
    if (wolves.length >= 2) {
      line('night-wolf', null, 'system', '人狼が襲撃先を相談します。', { secret: true })
      for (const w of shuffle(wolves, rng)) {
        const act = agent(w).wolfChat(chatObs(w))
        if (act.kind === 'pass' || !legalAttack(act.targetId)) continue
        const alternative = chat.some((c) => c.act.kind === 'attack')
        chat.push({ speakerId: w, act })
        if (act.kind === 'attack') line('night-wolf', w, 'attack', text.attack(nameOf(act.targetId), act.reason, alternative), { targetId: seat(act.targetId), secret: true, round: 1 })
        else line('night-wolf', w, 'agree', text.agree(), { targetId: seat(act.targetId), secret: true, round: 1 })
      }
    }
    const tally = new Map<PlayerId, number>()
    for (const w of wolves) {
      let t = agent(w).wolfAttackWish(chatObs(w))
      if (!legalAttack(t)) t = pick(aliveIds().filter(legalAttack), rng)
      tally.set(t, (tally.get(t) ?? 0) + 1)
    }
    const top = Math.max(...tally.values())
    const attack = pick([...tally.entries()].filter(([, c]) => c === top).map(([id]) => id), rng)
    if (wolves.length >= 2) line('night-wolf', null, 'system', `多数決で${nameOf(attack)}さんの襲撃に決まりました。`, { secret: true, targetId: seat(attack) })
    const guarded = guardTarget === attack
    if (guardTarget) rec.bodyguard = { day: g.day, targetId: guardTarget, success: guarded }
    rec.wolf = { day: g.day, targetId: attack, success: !guarded }
    g.nightRecords.push(rec)
    if (!guarded) {
      const p = player(attack)
      p.alive = false
      p.death = { day: g.day, phase: 'night', trueCause: 'wolf-attack', publicCause: '襲撃' }
    }
    return guarded ? null : attack
  }

  // ---- 1日の流れ ----
  for (;;) {
    discussion()
    const executed = vote()
    if (executed) {
      const p = player(executed)
      p.alive = false
      p.death = { day: g.day, phase: 'execution', trueCause: 'execution', publicCause: '処刑' }
      system('vote', `${nameOf(executed)}さんが処刑されました。`)
      const w = winner()
      if (w) return finish(w)
      // 遺言（g.phase は 'vote' のまま。処刑者だけが発言できる）。
      for (const act of agent(executed).lastWords(obsFor(executed, 0, 1))) apply(executed, act, 'last-words')
    } else system('vote', '処刑はありませんでした。')

    const killed = night()
    const w = winner()
    if (w) {
      if (killed) system('result', `昨夜、${nameOf(killed)}さんが襲撃されました。`)
      return finish(w)
    }
    if (g.day >= maxDays) return finish('draw')
    g.day += 1
    g.voteEventCounter = 0
    system('morning', killed ? `昨夜、${nameOf(killed)}さんが襲撃されました。` : '昨夜は誰も死亡しませんでした。')
  }
}

function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function pick<T>(xs: T[], rng: () => number): T {
  return xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))]
}
