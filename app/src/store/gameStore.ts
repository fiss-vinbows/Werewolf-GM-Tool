import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { createInitialGameState, createInitialPlayers, newEventId } from '../domain/factory'
import { dayTimerUntouched, plannedDayTimer } from '../domain/dayTimerPlan'
import { SUPPORTED_PLAYER_COUNTS, foxCountsAsHuman, roleCountsFor, type SupportedPlayerCount, type Winner } from '../domain/types'
import { validateRoleAssignment } from '../domain/roleValidation'
import { emptySeatName } from '../domain/roster'
import { viewpointSetupProblem, type ViewpointNote, type ViewpointJudge, type ViewpointNoteKind } from '../domain/viewpoint'
import { claimResultsFor, pendingAiResultNotices, undisclosedTrueResults } from '../domain/ai/coPlan'
import { buildAiView } from '../domain/ai/view'
import { canSpeak, isGivingLastWords } from '../domain/speech'
import { AI_VOTE_POLICY_VERSION, autonomousVoteSlots, centralVoteOrder, decideVote, decideVoteTiming } from '../domain/ai/vote'
import { AI_NIGHT_POLICY_VERSION, decideGuardTarget, decideSeerTarget, decideWolfAttack } from '../domain/ai/night'
import type {
  AiNightActionKind,
  AiNightDecision,
  AiVoteDecision,
  AiVoteTiming,
  AttackSuggestion,
  CoRecord,
  CoStatus,
  GamePhase,
  GameState,
  NightRecord,
  Player,
  PlayerId,
  ResultClaim,
  ResultClaimKind,
  RoleKey,
  Vote,
  VoteRound,
  VoteRoundKind,
} from '../domain/types'

const MAX_HISTORY = 30

function cloneState(state: GameState): GameState {
  // structuredClone が使えない古い環境向けのフォールバックとしてJSON経由でも複製する。
  return typeof structuredClone === 'function'
    ? structuredClone(state)
    : (JSON.parse(JSON.stringify(state)) as GameState)
}

// 新しい状態を作る。設定画面の項目（表示方法・役職名・ルールメモ・タイマーなど）は試合の記録ではないため引き継ぐ。
// プレイヤー目線：朝にGMが発表した、夜に死亡した人を記録した参加者一覧（死因は分からないので「夜に死亡」）。
function withViewpointNightDeaths(g: GameState, deadIds: PlayerId[]): Player[] {
  return g.players.map((p) =>
    deadIds.includes(p.id) && p.alive
      ? { ...p, alive: false, death: { day: g.day, phase: 'night' as const, trueCause: 'other' as const, publicCause: '夜に死亡' } }
      : p,
  )
}

function createStateKeepingSettings(prev: GameState): GameState {
  const fresh = createInitialGameState()
  const m = prev.meta
  fresh.meta = {
    ...fresh.meta,
    ruleNote: m.ruleNote,
    roleNames: m.roleNames,
    defaultAiOrder: m.defaultAiOrder,
    aiVoteTiming: m.aiVoteTiming,
    defaultTimerSeconds: m.defaultTimerSeconds,
    resultLabelStyle: m.resultLabelStyle,
    day1WhiteNoticeMode: m.day1WhiteNoticeMode,
    foxCountsAsHuman: m.foxCountsAsHuman,
    dayTimerPlan: m.dayTimerPlan,
    runoffShortensNextDay: m.runoffShortensNextDay,
    // プレイヤー目線の記録モードは引き継ぐ（「自分」と役職は試合ごとに選び直す）。
    viewpoint: m.viewpoint ? { ...m.viewpoint, playerId: null } : m.viewpoint,
  }
  // 短縮をかける前の時間を引き継ぐ（新しい試合の1日目には決選投票の短縮はかからない）。
  const durationMs = prev.dayTimer.baseMs ?? prev.dayTimer.durationMs
  fresh.dayTimer = { ...fresh.dayTimer, durationMs, remainingMs: durationMs, baseMs: durationMs }
  return fresh
}

// その夜の処理がどこまで終わったか（0:未入力 1:襲撃 2:予言 3:霊媒 4:護衛まで終了）。
function nightLevel(g: GameState): number {
  const n = g.nightRecords.find((r) => r.day === g.day)
  if (!n?.wolf) return 0
  if (!n.seer && !n.seerSkipped) return 1
  if (!n.medium && !n.mediumSkipped) return 2
  if (!n.bodyguard && !n.guardSkipped) return 3
  return 4
}

// その段階まで戻したとき、夜画面が次の処理を自動で記録してしまうか（霊媒は常に自動、
// 予言者・狩人は前日までに死亡していれば自動スキップ）。自動で進む段階には戻しても意味がない。
function nightStepAutoAdvances(g: GameState, level: number): boolean {
  if (level === 2) return true
  const role = level === 1 ? 'seer' : level === 3 ? 'bodyguard' : null
  if (!role) return false
  const p = g.players.find((pl) => pl.actualRole === role)
  if (!p || p.alive) return false
  // 今夜の襲撃で仮に死亡表示になっているだけなら、まだ行動できる。
  const wolfTarget = g.nightRecords.find((r) => r.day === g.day)?.wolf?.targetId
  return !(p.death?.trueCause === 'wolf-attack' && p.death.day === g.day && wolfTarget === p.id)
}

function nextEventOrder(state: GameState): number {
  return state.eventCounter + 1
}

function nextVoteEventOrder(state: GameState): number {
  return state.voteEventCounter + 1
}

// 開いたままの一時停止区間があれば閉じる（次の日へ進む等のタイミングで取りこぼさないため）。
function closeOpenPause(intervals: GameState['pauseIntervals'], nowIso: string): GameState['pauseIntervals'] {
  if (intervals.length === 0 || intervals[intervals.length - 1].end !== null) return intervals
  return intervals.map((iv, i) => (i === intervals.length - 1 ? { ...iv, end: nowIso } : iv))
}

// 開いたままの一時停止区間がなければ開始する（タイマーが止まっている間は必ず一時停止区間として
// 記録し、CO・公表結果の「経過時間」表示がタイマーの動きとズレないようにする）。
function openPauseIfNeeded(intervals: GameState['pauseIntervals'], nowIso: string): GameState['pauseIntervals'] {
  if (intervals.length > 0 && intervals[intervals.length - 1].end === null) return intervals
  return [...intervals, { start: nowIso, end: null }]
}

function ensureNightRecord(state: GameState, day: number): NightRecord {
  let record = state.nightRecords.find((n) => n.day === day)
  if (!record) {
    record = {
      day,
      seer: null,
      seerSkipped: false,
      medium: null,
      mediumSkipped: false,
      bodyguard: null,
      guardSkipped: false,
      wolf: null,
    }
    state.nightRecords.push(record)
  }
  return record
}

// 勝敗条件（人狼全滅で村人陣営勝利／生存人狼数が人間数以上で人狼陣営勝利）を満たしたら自動確定する。
// 人間数は人狼以外の生存者数（狂人を含む）。妖狐は設定（foxCountsAsHuman）で人間数に含めるかを切り替える。
// 妖狐は第三陣営で、どちらの勝利条件を満たした場面でも妖狐が生存していれば妖狐の勝ち。
export function computeWinner(players: Player[], countFoxAsHuman = true): Winner | null {
  const aliveWolves = players.filter((p) => p.alive && p.actualRole === 'wolf').length
  const foxAlive = players.some((p) => p.alive && p.actualRole === 'fox')
  const humans = players.filter((p) => p.alive && p.actualRole !== 'wolf' && (countFoxAsHuman || p.actualRole !== 'fox')).length
  if (aliveWolves === 0) return foxAlive ? 'fox' : 'village'
  if (aliveWolves >= humans) return foxAlive ? 'fox' : 'wolf'
  return null
}

// 試合ごとのルールをゲーム設定へ反映する（ルールの指定がなければそのまま）。
function withRule(meta: GameState['meta'], rule?: { foxCountsAsHuman: boolean }): GameState['meta'] {
  return rule ? { ...meta, foxCountsAsHuman: rule.foxCountsAsHuman, updatedAt: new Date().toISOString() } : meta
}

// 翌日の昼へ進めた状態。ゲーム全体の投票通し番号・議論終了フラグは日をまたぐとリセットする。
// 翌日の議論タイマーはまだ開始していないので、一時停止区間として記録し続ける
// （夜フェイズの処理時間がCO・公表結果の「経過時間」に混ざらないようにする）。
function nextDayState(g: GameState): GameState {
  const now = new Date().toISOString()
  return {
    ...g,
    day: g.day + 1,
    phase: 'day',
    voteEventCounter: 0,
    discussionEnded: false,
    // 日数ごとの持ち時間・決選投票の翌日の短縮をかけた時間にする（設定がなければ前の日の時間を引き継ぐ）。
    dayTimer: plannedDayTimer(g, g.day + 1),
    pauseIntervals: openPauseIfNeeded(g.pauseIntervals, now),
  }
}

function applyAutoWin(g: GameState): GameState {
  // プレイヤー目線の記録モードでは役職が分からないので、自動では判定しない（GMの発表を「勝敗・終了」で入力する）。
  if (g.finished || g.meta.viewpoint) return g
  const winner = computeWinner(g.players, foxCountsAsHuman(g.meta))
  if (!winner) return g
  return { ...g, finished: true, winner, phase: 'finished' }
}

type GameStore = {
  game: GameState
  // ラベル付きで「1つ戻る」用スナップショットを積む。
  pushHistory: (label: string) => void
  undo: () => void
  // 夜の行動を、GMが入力した手順単位で1つ戻す（自動で記録される霊媒・スキップは飛ばして、その前の入力まで戻す）。
  undoNightStep: () => void
  // keepPlayers：参加人数・表示名・AIかどうかを次の試合に引き継ぐ。
  resetGame: (options?: { keepPlayers?: boolean }) => void

  updateMeta: (patch: Partial<GameState['meta']>) => void
  setRoleName: (role: RoleKey, name: string) => void

  // 参加人数（11/13/14/15）を変更する。登録完了前（setupフェーズ）のみ有効。
  setPlayerCount: (count: SupportedPlayerCount) => void
  setPlayerName: (id: PlayerId, name: string) => void
  // 参加者選出タブで選んだ名前を、AI以外の席へ順に反映する（登録完了前のみ）。人数も合わせる。
  // 参加者選出の結果をプレイヤー登録に反映する。replaceAi が true なら AI席も entries のとおりに置き換え、
  // false なら（名簿にAIがいない従来の使い方）今のAI席を残して人間の席だけに名前を入れる。
  // rule を渡すと、試合ごとのルール（妖狐を人間に数えるか）もゲーム設定へ反映する。
  applyParticipants: (entries: { name: string; isAi: boolean }[], replaceAi: boolean, rule?: { foxCountsAsHuman: boolean }) => boolean
  // 1つの席の名前とAIかどうかをまとめて設定する（プレイヤー登録のタップ選択用）。
  setPlayerSeat: (id: PlayerId, seat: { displayName: string; isAi: boolean }) => void
  // すべての席を空き（「プレイヤーN」・人間）に戻す。
  clearPlayerSeats: () => void
  setPlayerIsAi: (id: PlayerId, isAi: boolean) => void
  setActualRole: (id: PlayerId, role: RoleKey | null) => void
  // 初日白（予言者への通知対象）を手動で設定する。day1WhiteNoticeMode: 'manual'のときにGMが使う。
  setDay1WhiteNotice: (id: PlayerId | null) => void
  fillUnassignedAsVillager: () => void
  completeRegistration: () => boolean
  setPlayerDeath: (
    id: PlayerId,
    death: { day: number; phase: GamePhase; trueCause: 'execution' | 'wolf-attack' | 'other'; publicCause: string | null } | null,
  ) => void

  setPhase: (phase: GamePhase) => void
  // 日数はGMが手入力せず、夜フェイズの完了操作からのみ自動で進める（入力ミス防止）。
  advanceToNextDay: () => void
  // 議論終了（タイマー0 or 切り上げ）を記録する。投票タブの解禁に使う。
  endDiscussion: () => void

  addCoRecord: (input: {
    playerId: PlayerId
    claimedRole: RoleKey
    day: number
    note?: string
    afterVoteCount?: number | null
    // 予言者・霊媒師AIのCO時に、持っている（騙りなら適当な）結果をすべて公表結果として記録する。
    discloseResults?: boolean
  }) => void
  retractCoRecord: (coId: string) => void
  // CO済みAIの新しい結果（前日の夜・処刑の分）をまとめて公表結果として記録する。
  discloseAiResults: (playerId: PlayerId) => void
  // その役職でCOしている真の予言者・霊媒師の、まだ公表していない正しい結果をまとめて公表結果として記録する
  // （クイックCOの「結果開示」）。
  discloseTrueResults: (playerId: PlayerId, role: 'seer' | 'medium') => void
  // 誤記取り消し：GMの入力ミスとして記録自体を消す（本当に起きたCO撤回とは区別する、4-7）。
  eraseCoRecord: (coId: string) => void
  changeCoRecord: (input: {
    previousCoId: string
    playerId: PlayerId
    claimedRole: RoleKey
    day: number
    note?: string
    afterVoteCount?: number | null
  }) => void

  addResultClaim: (input: {
    coId: string
    kind: ResultClaimKind
    speakerId: PlayerId
    targetId: PlayerId
    targetDay: number
    announcedDay: number
    result: 'wolf' | 'not-wolf' | 'guarded' | 'guard-success'
  }) => void
  retractResultClaim: (id: string) => void
  // 遺言で人狼・狂人COした人の推奨襲撃先を記録する（遺言中で、人狼・狂人をCOしているときだけ）。同じ相手は重ねない。
  addAttackSuggestion: (speakerId: PlayerId, targetId: PlayerId) => void
  // 推奨襲撃先の記録を消す（入力ミスの取り消し）。
  removeAttackSuggestion: (id: string) => void
  eraseResultClaim: (id: string) => void
  // 予言者・霊媒師・狩人COのアイコンドラッグ操作から呼ぶ。対象日は色を付けた（主張した）順番で数える。
  addJudgmentByDrag: (
    speakerId: PlayerId,
    targetId: PlayerId,
    result: 'wolf' | 'not-wolf' | 'guarded' | 'guard-success',
    kind: 'seer' | 'medium' | 'bodyguard',
  ) => void

  startVoteRound: (input: { day: number; kind: VoteRoundKind; aiOrder: number | null; candidateIds: PlayerId[] }) => string
  castVote: (roundId: string, vote: { voterId: PlayerId; targetId: PlayerId }) => void
  removeVote: (roundId: string, voterId: PlayerId) => void
  // 決選投票の時短用：まだ投票していない対象者全員を一括でtargetIdへ投票させる。
  castRemainingVotes: (roundId: string, eligibleVoterIds: PlayerId[], targetId: PlayerId) => void
  // 得票を集計して確定する。最多得票が1人なら処刑を確定し、同数なら自動的に次の決選投票ラウンドを開始する
  // （決選2回目も同数なら処刑者なしで確定し、3回目は行わない）。
  finalizeVoteRound: (roundId: string) => void
  // AIの投票先を判断して表示する（未発表）。すでに有効な判断があれば何もしない。
  decideAiVote: (roundId: string, aiId: PlayerId) => void
  // 未発表のAI判断を破棄して、現時点の情報で判断し直す。
  redecideAiVote: (roundId: string, aiId: PlayerId) => void
  // GMが口頭発表した後に押す。AI票を確定して集計に加える（二重押下では重複しない）。
  announceAiVote: (roundId: string, aiId: PlayerId) => void
  // AIの夜行動を判断して保存する（同じ夜・同じ行動の判断があれば何もしない）。
  decideAiNightAction: (kind: AiNightActionKind, aiId: PlayerId) => void

  // 予言・霊媒の判定結果はGMが入力せず、真の役職からシステムが自動判定する。
  setSeerAction: (input: { day: number; targetId: PlayerId }) => void
  // 真の予言者がすでに死亡している場合に自動でスキップ済みにする。
  skipSeerAction: (day: number) => void
  setMediumAction: (input: { day: number; targetId: PlayerId }) => void
  // その日に処刑者がいない等、霊媒対象が存在しない場合に自動でスキップ済みにする。
  skipMediumAction: (day: number) => void
  // 護衛成功／襲撃成功も、護衛先と襲撃先の一致からシステムが自動判定する。
  setBodyguardAction: (input: { day: number; targetId: PlayerId }) => void
  // 真の狩人がすでに死亡している場合に自動でスキップ済みにする。
  skipGuardAction: (day: number) => void
  setWolfAction: (input: { day: number; targetId: PlayerId }) => void

  finishGame: (winner: Winner) => void

  // プレイヤー目線の記録モード（domain/viewpoint.ts）。登録完了前だけ切り替え・設定できる。
  setViewpointMode: (on: boolean) => void
  setViewpointSelf: (playerId: PlayerId | null) => void
  // 自分の役職を決める（仲間の人狼の選択は消える）。
  setViewpointRole: (role: RoleKey | null) => void
  // 自分が人狼のとき、仲間の人狼を選ぶ・外す。
  toggleViewpointWolfMate: (playerId: PlayerId) => void
  // 自分の夜の行動のメモ（targetId が null なら消す）。
  setViewpointNote: (day: number, kind: ViewpointNoteKind, targetId: PlayerId | null) => void
  // 自分の夜の行動に、GMから受け取った結果（人狼か人間か）を付ける（null なら結果だけ消す）。メモがなければ作る。
  setViewpointNoteResult: (day: number, kind: ViewpointNoteKind, targetId: PlayerId, judge: ViewpointJudge | null) => void
  // 朝にGMが発表した、夜に死亡した人を記録して、翌日へ進む。
  finishViewpointNight: (deadIds: PlayerId[]) => void
  // 朝にGMが発表した死亡者を記録し、GMが発表した勝敗で終了する（襲撃で決着したとき。翌日へは進まない）。
  finishViewpointNightWithWinner: (deadIds: PlayerId[], winner: Winner) => void
  // 投票の記録のしかた（true：票も1つずつ記録する／false：処刑者だけを記録する）。
  setViewpointDetailedVote: (detailed: boolean) => void
  // 処刑者だけを記録する（null なら処刑なし）。今日のまだ確定していない投票は、この記録に置き換える。
  recordViewpointExecution: (executedId: PlayerId | null) => void

  // 参加者の表示名だけを残し、それ以外の登録・進行記録をすべて初期化する。
  resetKeepingNames: () => void

  // 昼フェイズの議論タイマー（カウントダウン）。
  startDayTimer: () => void
  pauseDayTimer: () => void
  resetDayTimer: () => void
  // 残り時間（分）を設定し、タイマーを停止してその時間にリセットする。
  setDayTimerMinutes: (minutes: number) => void
  // 日数ごとの議論タイマーの持ち時間（分、1日目から順）。null・空なら使わない。
  setDayTimerPlan: (plan: number[] | null) => void
  // 決選投票があった日の翌日は、持ち時間を1分減らすか。
  setRunoffShortensNextDay: (on: boolean) => void
}

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      game: createInitialGameState(),

      pushHistory: (label) =>
        set((s) => {
          // スナップショットに履歴自身を含めると再帰的に肥大化するため、履歴を除いた状態だけを保存する。
          const { history: _omit, ...withoutHistory } = s.game
          const snapshot = JSON.stringify(withoutHistory)
          const history = [...s.game.history, { label, timestamp: new Date().toISOString(), snapshot }]
          if (history.length > MAX_HISTORY) history.shift()
          return { game: { ...s.game, history } }
        }),

      undo: () =>
        set((s) => {
          const history = [...s.game.history]
          const last = history.pop()
          if (!last) return s
          const restored = JSON.parse(last.snapshot) as Omit<GameState, 'history'>
          // 復元後の履歴は、戻った時点までのものに揃える（今回の操作分を消費）。
          return { game: { ...restored, history } }
        }),

      undoNightStep: () =>
        set((s) => {
          const level = nightLevel(s.game)
          if (s.game.phase !== 'night' || level === 0) return s
          let target = level - 1
          while (target > 0 && nightStepAutoAdvances(s.game, target)) target--
          // AIの判断など途中の記録もまとめて戻し、目標の段階になるまで履歴をさかのぼる。
          const history = [...s.game.history]
          let g: GameState = s.game
          while (nightLevel(g) > target) {
            const last = history.pop()
            if (!last) return s
            g = { ...(JSON.parse(last.snapshot) as Omit<GameState, 'history'>), history }
          }
          return { game: { ...g, history } }
        }),

      resetGame: (options) =>
        set((s) => {
          const fresh = createStateKeepingSettings(s.game)
          if (options?.keepPlayers) {
            // 参加人数・席順・表示名・AIかどうかを残す（役職・生死などの記録は初期化）。
            const count = s.game.meta.playerCount
            fresh.meta.playerCount = count
            fresh.players = createInitialPlayers(count).map((p, i) => {
              const prev = s.game.players[i]
              return prev ? { ...p, displayName: prev.displayName, isAi: prev.isAi } : p
            })
          }
          return { game: fresh }
        }),

      updateMeta: (patch) =>
        set((s) => ({
          game: { ...s.game, meta: { ...s.game.meta, ...patch, updatedAt: new Date().toISOString() } },
        })),


      setRoleName: (role, name) =>
        set((s) => ({
          game: {
            ...s.game,
            meta: { ...s.game.meta, roleNames: { ...s.game.meta.roleNames, [role]: name }, updatedAt: new Date().toISOString() },
          },
        })),

      setPlayerCount: (count) => {
        if (get().game.phase !== 'setup') return
        get().pushHistory('参加人数の変更')
        set((s) => {
          const current = s.game.players
          const players =
            count > current.length
              ? [
                  ...current,
                  ...Array.from({ length: count - current.length }, (_, i) => {
                    const order = current.length + i + 1
                    return {
                      id: `p${order}`,
                      displayName: `プレイヤー${order}`,
                      registrationOrder: order,
                      isAi: false,
                      actualRole: null,
                      alive: true,
                      death: null,
                    } as Player
                  }),
                ]
              : current.slice(0, count)
          // 人狼の人数や妖狐の有無が変わる人数変更（11人村・15人村との行き来）では、登録済みの実役職が
          // 新しい配役と合わなくなるため、すべて未確認に戻す。13⇔14人は村人が増減するだけなのでそのまま残す。
          const before = roleCountsFor(current.length)
          const after = roleCountsFor(count)
          const compositionChanged = before.wolf !== after.wolf || before.fox !== after.fox
          const finalPlayers = compositionChanged ? players.map((p) => ({ ...p, actualRole: null })) : players
          const day1WhiteNotice = compositionChanged ? null : s.game.day1WhiteNotice
          return { game: { ...s.game, players: finalPlayers, day1WhiteNotice, meta: { ...s.game.meta, playerCount: count } } }
        })
      },

      setPlayerName: (id, name) => {
        get().pushHistory('表示名の変更')
        set((s) => ({
          game: { ...s.game, players: s.game.players.map((p) => (p.id === id ? { ...p, displayName: name } : p)) },
        }))
      },

      applyParticipants: (entries, replaceAi, rule) => {
        const g0 = get().game
        if (g0.phase !== 'setup') return false
        const names = entries.filter((e) => !e.isAi).map((e) => e.name)
        if (!replaceAi) {
          const aiCount = g0.players.filter((p) => p.isAi).length
          const total = names.length + aiCount
          if (!(SUPPORTED_PLAYER_COUNTS as readonly number[]).includes(total)) return false
          if (total !== g0.meta.playerCount) get().setPlayerCount(total as SupportedPlayerCount)
          get().pushHistory('参加者の反映')
          set((s) => {
            let i = 0
            const players = s.game.players.map((p) => (p.isAi ? p : { ...p, displayName: names[i++] ?? p.displayName }))
            return { game: { ...s.game, players, meta: withRule(s.game.meta, rule) } }
          })
          return true
        }
        // 人間を先、AIを後ろの席に並べる。
        const ordered = [...entries.filter((e) => !e.isAi), ...entries.filter((e) => e.isAi)]
        const total = ordered.length
        if (!(SUPPORTED_PLAYER_COUNTS as readonly number[]).includes(total)) return false
        if (total !== g0.meta.playerCount) get().setPlayerCount(total as SupportedPlayerCount)
        get().pushHistory('参加者の反映')
        set((s) => {
          const players = s.game.players.map((p, i) => ({ ...p, displayName: ordered[i].name, isAi: ordered[i].isAi }))
          return { game: { ...s.game, players, meta: withRule(s.game.meta, rule) } }
        })
        return true
      },

      clearPlayerSeats: () => {
        get().pushHistory('参加者をすべて外す')
        set((s) => ({
          game: { ...s.game, players: s.game.players.map((p) => ({ ...p, displayName: emptySeatName(p.registrationOrder), isAi: false })) },
        }))
      },

      setPlayerSeat: (id, seat) => {
        get().pushHistory('参加者の選択')
        set((s) => ({
          game: { ...s.game, players: s.game.players.map((p) => (p.id === id ? { ...p, displayName: seat.displayName, isAi: seat.isAi } : p)) },
        }))
      },

      setPlayerIsAi: (id, isAi) => {
        get().pushHistory('AI設定の変更')
        set((s) => ({
          game: { ...s.game, players: s.game.players.map((p) => (p.id === id ? { ...p, isAi } : p)) },
        }))
      },

      setActualRole: (id, role) => {
        get().pushHistory('実役職の登録')
        set((s) => {
          const players = s.game.players.map((p) => (p.id === id ? { ...p, actualRole: role } : p))
          const wolves = players.filter((p) => p.actualRole === 'wolf')
          const seer = players.find((p) => p.actualRole === 'seer')
          // 初日白：人狼全員（妖狐のいる村は妖狐も）と予言者本人の登録が揃った時点で、人狼・妖狐と予言者本人を除く参加者から
          // 一度だけ抽選する（3章）。条件が崩れたら（訂正等）取り消し、揃い直したら再抽選する。
          // 手動モード（day1WhiteNoticeMode: 'manual'）ではGMが選ぶため、自動抽選・自動取消は行わない。
          const required = roleCountsFor(players.length)
          const foxes = players.filter((p) => p.actualRole === 'fox')
          const conditionMet = wolves.length === required.wolf && foxes.length === required.fox && !!seer
          let day1WhiteNotice = s.game.day1WhiteNotice
          if (s.game.meta.day1WhiteNoticeMode !== 'manual') {
            if (!conditionMet) {
              day1WhiteNotice = null
            } else if (!day1WhiteNotice || !players.some((p) => p.id === day1WhiteNotice)) {
              const candidates = players.filter((p) => p.actualRole !== 'wolf' && p.actualRole !== 'fox' && p.id !== seer!.id)
              const pick = candidates[Math.floor(Math.random() * candidates.length)]
              day1WhiteNotice = pick ? pick.id : null
            }
          }
          return { game: { ...s.game, players, day1WhiteNotice } }
        })
      },

      setDay1WhiteNotice: (id) => {
        get().pushHistory('初日白の手動設定')
        set((s) => ({ game: { ...s.game, day1WhiteNotice: id } }))
      },

      setPlayerDeath: (id, death) => {
        get().pushHistory('生死・死因の記録')
        set((s) => {
          const players = s.game.players.map((p) => (p.id === id ? { ...p, alive: death === null, death } : p))
          return { game: applyAutoWin({ ...s.game, players }) }
        })
      },

      fillUnassignedAsVillager: () => {
        get().pushHistory('未確認を村人に一括設定')
        set((s) => ({
          game: {
            ...s.game,
            players: s.game.players.map((p) => (p.actualRole ? p : { ...p, actualRole: 'villager' })),
          },
        }))
      },

      completeRegistration: () => {
        // プレイヤー目線の記録モード：自分（と仲間の人狼）の役職だけで始める。ほかの人の役職は未確定のまま。
        if (get().game.meta.viewpoint) {
          if (viewpointSetupProblem(get().game)) return false
          get().pushHistory('登録完了・1日目開始')
          // 初日白は、自分が予言者のときにGMから伝えられたもの（登録画面で選んだもの）だけを残す。
          set((s) => {
            const seer = s.game.players.find((p) => p.id === s.game.meta.viewpoint?.playerId)?.actualRole === 'seer'
            const day1WhiteNotice = seer ? s.game.day1WhiteNotice : null
            return { game: { ...s.game, day: 1, phase: 'day', day1WhiteNotice, dayTimer: plannedDayTimer(s.game, 1) } }
          })
          return true
        }
        const projectedPlayers = get().game.players.map((p) => (p.actualRole ? p : { ...p, actualRole: 'villager' as RoleKey }))
        if (!validateRoleAssignment(projectedPlayers).valid) return false
        get().pushHistory('登録完了・1日目開始')
        set((s) => ({
          game: {
            ...s.game,
            players: projectedPlayers,
            day: 1,
            phase: 'day',
            // 日数ごとの持ち時間を設定していれば、1日目の時間にする。
            dayTimer: plannedDayTimer(s.game, 1),
          },
        }))
        return true
      },

      setPhase: (phase) => set((s) => ({ game: { ...s.game, phase } })),

      advanceToNextDay: () => {
        get().pushHistory('翌日へ進行')
        // ゲーム全体の投票通し番号・議論終了フラグは日をまたぐとリセットする。
        // 翌日の議論タイマーはまだ開始していないので、一時停止区間として記録し続ける
        // （夜フェイズの処理時間がCO・公表結果の「経過時間」に混ざらないようにする）。
        set((s) => ({ game: nextDayState(s.game) }))
      },

      // 議論タイマーが0になった、または「議論を切り上げる」ボタンが押されたときに呼ぶ。
      // これがtrueになるまで投票タブへは移動できない（誤操作防止）。
      endDiscussion: () => {
        set((s) => (s.game.discussionEnded ? s : { game: { ...s.game, discussionEnded: true } }))
      },

      addCoRecord: ({ playerId, claimedRole, day, note, afterVoteCount, discloseResults }) => {
        get().pushHistory('CO記録の追加')
        set((s) => {
          const g = cloneState(s.game)
          const record: CoRecord = {
            id: newEventId('co'),
            eventOrder: nextEventOrder(g),
            day,
            claimedRole,
            playerId,
            recordedAt: new Date().toISOString(),
            status: 'active',
            supersedes: null,
            note: note ?? '',
            afterVoteCount: afterVoteCount ?? null,
          }
          g.coRecords.push(record)
          g.eventCounter += 1
          if (discloseResults && (claimedRole === 'seer' || claimedRole === 'medium' || claimedRole === 'bodyguard')) {
            // 狩人の護衛先は公表結果の種類 'guard' として残す（4-3）。
            const kind: ResultClaimKind = claimedRole === 'bodyguard' ? 'guard' : claimedRole
            claimResultsFor(g, playerId, claimedRole).forEach((r, i) => {
              g.resultClaims.push({
                id: newEventId('claim'),
                eventOrder: nextEventOrder(g),
                coId: record.id,
                kind,
                speakerId: playerId,
                targetId: r.targetId,
                targetDay: i + 1,
                announcedDay: g.day,
                result: r.result,
                recordedAt: new Date().toISOString(),
                retracted: false,
              })
              g.eventCounter += 1
            })
          }
          return { game: g }
        })
      },

      discloseAiResults: (playerId) => {
        const n = pendingAiResultNotices(get().game).find((x) => x.aiId === playerId)
        if (!n) return
        get().pushHistory('AIの結果開示')
        set((s) => {
          const g = cloneState(s.game)
          n.results.forEach((r, i) => {
            g.resultClaims.push({
              id: newEventId('claim'),
              eventOrder: nextEventOrder(g),
              coId: n.coId,
              kind: n.role,
              speakerId: playerId,
              targetId: r.targetId,
              targetDay: n.startIndex + i + 1,
              announcedDay: g.day,
              result: r.result,
              recordedAt: new Date().toISOString(),
              retracted: false,
            })
            g.eventCounter += 1
          })
          return { game: g }
        })
      },

      discloseTrueResults: (playerId, role) => {
        const g0 = get().game
        if (!canSpeak(g0, playerId)) return
        const results = undisclosedTrueResults(g0, playerId, role)
        if (results.length === 0) return
        get().pushHistory(role === 'seer' ? '予言者の正しい結果の開示' : '霊媒師の正しい結果の開示')
        set((s) => {
          const g = cloneState(s.game)
          const co = g.coRecords.find((c) => c.playerId === playerId && c.status === 'active' && c.claimedRole === role)
          if (!co) return { game: s.game }
          // 対象日は、ドラッグでの色付けと同じく公表した順番で数える。
          let order = g.resultClaims.filter((c) => c.speakerId === playerId && c.kind === role).length
          for (const r of results) {
            order += 1
            g.resultClaims.push({
              id: newEventId('claim'),
              eventOrder: nextEventOrder(g),
              coId: co.id,
              kind: role,
              speakerId: playerId,
              targetId: r.targetId,
              targetDay: order,
              announcedDay: g.day,
              result: r.result,
              recordedAt: new Date().toISOString(),
              retracted: false,
            })
            g.eventCounter += 1
          }
          return { game: g }
        })
      },

      retractCoRecord: (coId) => {
        const s = get().game
        const record = s.coRecords.find((c) => c.id === coId)
        if (!record || !canSpeak(s, record.playerId)) return // 死亡したプレイヤーは発言できないため撤回できない（遺言中を除く）。
        get().pushHistory('COの撤回')
        set((s2) => {
          const ended = { order: nextEventOrder(s2.game), day: s2.game.day }
          return {
            game: {
              ...s2.game,
              coRecords: s2.game.coRecords.map((c) => (c.id === coId ? { ...c, status: 'retracted' as CoStatus, ended } : c)),
              eventCounter: s2.game.eventCounter + 1,
            },
          }
        })
      },

      eraseCoRecord: (coId) => {
        get().pushHistory('CO記録の誤記取り消し')
        set((s) => ({ game: { ...s.game, coRecords: s.game.coRecords.filter((c) => c.id !== coId) } }))
      },

      changeCoRecord: ({ previousCoId, playerId, claimedRole, day, note, afterVoteCount }) => {
        get().pushHistory('COの変更（スライド）')
        set((s) => {
          const g = cloneState(s.game)
          // 変更前のCOは、新しいCOと同じ時点で終了したものとして記録する（7-4）。
          const order = nextEventOrder(g)
          g.coRecords = g.coRecords.map((c) => (c.id === previousCoId ? { ...c, status: 'changed' as CoStatus, ended: { order, day } } : c))
          const record: CoRecord = {
            id: newEventId('co'),
            eventOrder: order,
            day,
            claimedRole,
            playerId,
            recordedAt: new Date().toISOString(),
            status: 'active',
            supersedes: previousCoId,
            note: note ?? '',
            afterVoteCount: afterVoteCount ?? null,
          }
          g.coRecords.push(record)
          g.eventCounter += 1
          return { game: g }
        })
      },

      addResultClaim: (input) => {
        get().pushHistory('公表結果の追加')
        set((s) => {
          const g = cloneState(s.game)
          const claim: ResultClaim = {
            id: newEventId('claim'),
            eventOrder: nextEventOrder(g),
            ...input,
            recordedAt: new Date().toISOString(),
            retracted: false,
          }
          g.resultClaims.push(claim)
          g.eventCounter += 1
          return { game: g }
        })
      },

      retractResultClaim: (id) => {
        const s = get().game
        const claim = s.resultClaims.find((c) => c.id === id)
        if (!claim || !canSpeak(s, claim.speakerId)) return // 死亡したプレイヤーは発言できないため撤回できない（遺言中を除く）。
        get().pushHistory('公表結果の訂正')
        set((s2) => {
          const retractedAt = { order: nextEventOrder(s2.game), day: s2.game.day }
          return {
            game: {
              ...s2.game,
              resultClaims: s2.game.resultClaims.map((c) => (c.id === id ? { ...c, retracted: true, retractedAt } : c)),
              eventCounter: s2.game.eventCounter + 1,
            },
          }
        })
      },

      addAttackSuggestion: (speakerId, targetId) => {
        const s = get().game
        const co = s.coRecords.find((c) => c.playerId === speakerId && c.status === 'active')
        if (!co || (co.claimedRole !== 'wolf' && co.claimedRole !== 'madman')) return
        if (!isGivingLastWords(s, speakerId) || speakerId === targetId) return
        if (!s.players.find((p) => p.id === targetId)?.alive) return
        if (s.attackSuggestions?.some((a) => a.speakerId === speakerId && a.targetId === targetId && a.day === s.day)) return
        get().pushHistory('推奨襲撃先の記録')
        set((s2) => {
          const g = cloneState(s2.game)
          const suggestion: AttackSuggestion = {
            id: newEventId('suggest'),
            eventOrder: nextEventOrder(g),
            day: g.day,
            speakerId,
            claimedRole: co.claimedRole as 'wolf' | 'madman',
            targetId,
            recordedAt: new Date().toISOString(),
          }
          g.attackSuggestions = [...(g.attackSuggestions ?? []), suggestion]
          g.eventCounter += 1
          return { game: g }
        })
      },

      removeAttackSuggestion: (id) => {
        get().pushHistory('推奨襲撃先の取り消し')
        set((s) => ({ game: { ...s.game, attackSuggestions: (s.game.attackSuggestions ?? []).filter((a) => a.id !== id) } }))
      },

      eraseResultClaim: (id) => {
        get().pushHistory('公表結果の誤記取り消し')
        set((s) => ({ game: { ...s.game, resultClaims: s.game.resultClaims.filter((c) => c.id !== id) } }))
      },

      addJudgmentByDrag: (speakerId, targetId, result, kind) => {
        const label = kind === 'seer' ? '予言結果の色付け' : kind === 'medium' ? '霊媒結果の色付け' : '護衛先の主張の記録'
        get().pushHistory(label)
        set((s) => {
          const g = cloneState(s.game)
          const co = g.coRecords.find((c) => c.playerId === speakerId && c.status === 'active' && c.claimedRole === kind)
          if (!co) return { game: s.game }
          // ResultClaimKind上は狩人の主張も 'guard' として保存する（4-3）。
          const claimKind: ResultClaimKind = kind === 'bodyguard' ? 'guard' : kind
          // 対象日は実際の日付ではなく、色を付けた（主張した）順番で数える（ユーザー指定の簡略運用）。
          const order = g.resultClaims.filter((c) => c.speakerId === speakerId && c.kind === claimKind).length + 1
          const claim: ResultClaim = {
            id: newEventId('claim'),
            eventOrder: nextEventOrder(g),
            coId: co.id,
            kind: claimKind,
            speakerId,
            targetId,
            targetDay: order,
            announcedDay: g.day,
            result,
            recordedAt: new Date().toISOString(),
            retracted: false,
          }
          g.resultClaims.push(claim)
          g.eventCounter += 1
          return { game: g }
        })
      },

      startVoteRound: ({ day, kind, aiOrder, candidateIds }) => {
        get().pushHistory('投票ラウンド開始')
        const id = newEventId('round')
        set((s) => {
          const alive = s.game.players.filter((p) => p.alive)
          const hasAi = alive.some((p) => p.isAi)
          let aiTiming: AiVoteTiming[] | undefined
          if (kind === 'normal' && hasAi && (s.game.meta.aiVoteTiming ?? 'autonomous') === 'autonomous') {
            // 自律：各AIが自分の状況で早め・遅めを決め、何番目に投票するかをラウンド開始時に1度だけ決めて保存する。
            // 順番は発表しない（GM専用の記録）。
            aiOrder = null
            const ais = alive.filter((p) => p.isAi).sort((a, b) => a.registrationOrder - b.registrationOrder)
            const plans = ais.map((p) => ({ aiId: p.id, ...decideVoteTiming(buildAiView(s.game, p.id)) }))
            const slots = autonomousVoteSlots(plans, alive.length)
            aiTiming = plans.map((pl) => ({ aiId: pl.aiId, slot: slots.get(pl.aiId)!, reason: pl.reason }))
          } else if (kind === 'normal' && aiOrder === null && hasAi) {
            // 中央固定：初期値がなければ中央順をラウンド開始時に1度だけ抽選して保存する（方針D）。
            aiOrder = centralVoteOrder(alive.length)
          }
          const round: VoteRound = {
            id,
            day,
            kind,
            aiOrder,
            votes: [],
            candidateIds,
            executedId: null,
            resolved: false,
            nextVoteOrder: 1,
            ...(aiTiming ? { aiTiming } : {}),
          }
          return { game: { ...s.game, voteRounds: [...s.game.voteRounds, round] } }
        })
        return id
      },

      castVote: (roundId, vote) => {
        get().pushHistory('投票の入力')
        set((s) => {
          const g = cloneState(s.game)
          g.voteRounds = g.voteRounds.map((r) => {
            if (r.id !== roundId) return r
            const newVote: Vote = {
              ...vote,
              recordedAt: new Date().toISOString(),
              order: r.nextVoteOrder,
              globalOrder: nextVoteEventOrder(g),
              afterEventOrder: g.eventCounter,
            }
            g.voteEventCounter += 1
            return {
              ...r,
              votes: [...r.votes.filter((v) => v.voterId !== vote.voterId), newVote],
              nextVoteOrder: r.nextVoteOrder + 1,
            }
          })
          return { game: g }
        })
      },

      removeVote: (roundId, voterId) => {
        get().pushHistory('投票の取り消し')
        set((s) => {
          const g = cloneState(s.game)
          const round = g.voteRounds.find((r) => r.id === roundId)
          if (!round) return { game: s.game }
          const removed = round.votes.find((v) => v.voterId === voterId)
          round.votes = round.votes.filter((v) => v.voterId !== voterId)
          // AI票を取り消した場合は、判断を「表示済み・未発表」へ戻す（発表後の訂正として履歴に残る）。
          round.aiDecisions = round.aiDecisions?.map((d) => (d.aiId === voterId && d.status === 'announced' ? { ...d, status: 'shown' } : d))
          if (removed) {
            // 直近の投票を訂正のために取り消した場合は、番号を巻き戻して欠番のまま増え続けないようにする。
            if (removed.order === round.nextVoteOrder - 1) round.nextVoteOrder -= 1
            if (removed.globalOrder === g.voteEventCounter) g.voteEventCounter -= 1
          }
          return { game: g }
        })
      },

      castRemainingVotes: (roundId, eligibleVoterIds, targetId) => {
        get().pushHistory('残り全員を一括投票')
        set((s) => {
          const g = cloneState(s.game)
          g.voteRounds = g.voteRounds.map((r) => {
            if (r.id !== roundId) return r
            const alreadyVoted = new Set(r.votes.map((v) => v.voterId))
            let order = r.nextVoteOrder
            const additions: Vote[] = eligibleVoterIds
              .filter((id) => !alreadyVoted.has(id))
              .map((voterId) => {
                const globalOrder = nextVoteEventOrder(g)
                g.voteEventCounter += 1
                return { voterId, targetId, recordedAt: new Date().toISOString(), order: order++, globalOrder }
              })
            return { ...r, votes: [...r.votes, ...additions], nextVoteOrder: order }
          })
          return { game: g }
        })
      },

      finalizeVoteRound: (roundId) => {
        get().pushHistory('投票結果の確定')
        set((s) => {
          const g = cloneState(s.game)
          const round = g.voteRounds.find((r) => r.id === roundId)
          if (!round || round.resolved) return { game: s.game }

          const targets = round.kind === 'normal' ? g.players.filter((p) => p.alive).map((p) => p.id) : round.candidateIds
          const counts = targets.map((id) => ({ id, count: round.votes.filter((v) => v.targetId === id).length }))
          const maxCount = Math.max(0, ...counts.map((c) => c.count))
          const leaders = counts.filter((c) => c.count === maxCount && maxCount > 0).map((c) => c.id)

          if (leaders.length === 1) {
            // 最多得票が1人に決まった：処刑を確定する。
            const executedId = leaders[0]
            round.executedId = executedId
            round.resolved = true
            g.players = g.players.map((p) =>
              p.id === executedId ? { ...p, alive: false, death: { day: round.day, phase: 'execution', trueCause: 'execution', publicCause: '処刑' } } : p,
            )
            return { game: applyAutoWin(g) }
          }

          // 投票なし、または同数。
          round.executedId = null
          round.resolved = true
          if (leaders.length <= 1 || round.kind === 'runoff2') {
            // 投票なし、または決選2回目の同数：処刑者なしで確定する（3回目の決選は行わない）。
            return { game: g }
          }
          // 同数のため自動的に次の決選投票ラウンドへ進む。候補は同数最多の人だけに絞る（仕様4-4-1、2026-10-04確定）。
          const nextKind: VoteRoundKind = round.kind === 'normal' ? 'runoff1' : 'runoff2'
          const nextRound: VoteRound = {
            id: newEventId('round'),
            day: round.day,
            kind: nextKind,
            aiOrder: null,
            votes: [],
            candidateIds: leaders,
            executedId: null,
            resolved: false,
            nextVoteOrder: 1,
          }
          g.voteRounds.push(nextRound)
          return { game: g }
        })
      },

      decideAiVote: (roundId, aiId) => {
        const g0 = get().game
        const round0 = g0.voteRounds.find((r) => r.id === roundId)
        if (!round0 || round0.resolved) return
        if (round0.aiDecisions?.some((d) => d.aiId === aiId && d.status !== 'superseded')) return
        get().pushHistory('AIの投票判断')
        set((s) => {
          const g = cloneState(s.game)
          const round = g.voteRounds.find((r) => r.id === roundId)!
          const view = buildAiView(g, aiId, { currentRoundId: roundId })
          const result = decideVote(view, { id: round.id, kind: round.kind, candidateIds: round.candidateIds })
          const decision: AiVoteDecision = {
            id: newEventId('aivote'),
            aiId,
            targetId: result.targetId,
            reasons: result.reasons,
            speech: result.speech,
            policyVersion: AI_VOTE_POLICY_VERSION,
            decidedAt: new Date().toISOString(),
            visibleVoteCount: view.voteRounds.find((r) => r.id === roundId)?.votes.length ?? 0,
            status: 'shown',
          }
          round.aiDecisions = [...(round.aiDecisions ?? []), decision]
          return { game: g }
        })
      },

      redecideAiVote: (roundId, aiId) => {
        const round0 = get().game.voteRounds.find((r) => r.id === roundId)
        const current = round0?.aiDecisions?.find((d) => d.aiId === aiId && d.status !== 'superseded')
        if (!round0 || round0.resolved || current?.status === 'announced') return
        set((s) => {
          const g = cloneState(s.game)
          const round = g.voteRounds.find((r) => r.id === roundId)!
          round.aiDecisions = round.aiDecisions?.map((d) => (d.aiId === aiId && d.status === 'shown' ? { ...d, status: 'superseded' } : d))
          return { game: g }
        })
        get().decideAiVote(roundId, aiId)
      },

      announceAiVote: (roundId, aiId) => {
        const round = get().game.voteRounds.find((r) => r.id === roundId)
        const decision = round?.aiDecisions?.find((d) => d.aiId === aiId && d.status === 'shown')
        if (!round || round.resolved || !decision) return
        if (round.votes.some((v) => v.voterId === aiId)) return
        get().castVote(roundId, { voterId: aiId, targetId: decision.targetId })
        set((s) => {
          const g = cloneState(s.game)
          const r = g.voteRounds.find((x) => x.id === roundId)!
          r.aiDecisions = r.aiDecisions?.map((d) => (d.id === decision.id ? { ...d, status: 'announced' } : d))
          return { game: g }
        })
      },

      decideAiNightAction: (kind, aiId) => {
        const g0 = get().game
        if (g0.aiNightDecisions?.some((d) => d.day === g0.day && d.kind === kind)) return
        get().pushHistory('AIの夜行動の判断')
        set((s) => {
          const g = cloneState(s.game)
          const view = buildAiView(g, aiId)
          let result: { targetId: PlayerId; reasons: string[]; mode?: AiNightDecision['guardMode'] }
          if (kind === 'seer') result = decideSeerTarget(view)
          else if (kind === 'wolf') result = decideWolfAttack(view)
          else {
            const prev = g.aiNightDecisions?.find((d) => d.kind === 'guard' && d.aiId === aiId && d.day === g.day - 1)
            result = decideGuardTarget(view, prev?.guardMode ?? null)
          }
          const decision: AiNightDecision = {
            id: newEventId('ainight'),
            day: g.day,
            aiId,
            kind,
            targetId: result.targetId,
            guardMode: result.mode,
            reasons: result.reasons,
            policyVersion: AI_NIGHT_POLICY_VERSION,
            decidedAt: new Date().toISOString(),
          }
          g.aiNightDecisions = [...(g.aiNightDecisions ?? []), decision]
          return { game: g }
        })
      },

      setSeerAction: ({ day, targetId }) => {
        get().pushHistory('予言結果の記録')
        set((s) => {
          const g = cloneState(s.game)
          const record = ensureNightRecord(g, day)
          const target = g.players.find((p) => p.id === targetId)
          const result: 'wolf' | 'not-wolf' = target?.actualRole === 'wolf' ? 'wolf' : 'not-wolf'
          record.seer = { day, targetId, result }
          record.seerSkipped = false
          // 妖狐は予言されると死亡する（呪殺）。結果は人間判定。参加者には襲撃死と同じ「襲撃」として見せる
          // （襲撃で死なない妖狐が死んだことで、妖狐の存在が分からないようにするため）。
          if (target?.actualRole === 'fox' && target.alive) {
            g.players = g.players.map((p) =>
              p.id === targetId ? { ...p, alive: false, death: { day, phase: 'night', trueCause: 'curse', publicCause: '襲撃' } } : p,
            )
          }
          return { game: g }
        })
      },

      skipSeerAction: (day) => {
        set((s) => {
          const g = cloneState(s.game)
          const record = ensureNightRecord(g, day)
          if (record.seer || record.seerSkipped) return { game: s.game }
          record.seerSkipped = true
          return { game: g }
        })
      },

      setMediumAction: ({ day, targetId }) => {
        get().pushHistory('霊媒結果の記録')
        set((s) => {
          const g = cloneState(s.game)
          const record = ensureNightRecord(g, day)
          const target = g.players.find((p) => p.id === targetId)
          const result: 'wolf' | 'not-wolf' = target?.actualRole === 'wolf' ? 'wolf' : 'not-wolf'
          record.medium = { day, targetId, result }
          record.mediumSkipped = false
          return { game: g }
        })
      },

      skipMediumAction: (day) => {
        set((s) => {
          const g = cloneState(s.game)
          const record = ensureNightRecord(g, day)
          if (record.medium || record.mediumSkipped) return { game: s.game }
          record.mediumSkipped = true
          return { game: g }
        })
      },

      // 人狼→予言者→霊媒師→狩人の順で処理する（狩人は人狼の襲撃先が決まっていないと判定できない）。
      setBodyguardAction: ({ day, targetId }) => {
        get().pushHistory('護衛行動の記録')
        set((s) => {
          const g = cloneState(s.game)
          const record = ensureNightRecord(g, day)
          if (!record.wolf) return { game: s.game }
          const success = record.wolf.targetId === targetId
          record.bodyguard = { day, targetId, success }
          record.guardSkipped = false
          // 襲撃先が妖狐なら、護衛の成否にかかわらず襲撃は失敗のまま（妖狐は襲撃で死なない）。
          const attackedFox = g.players.find((p) => p.id === record.wolf!.targetId)?.actualRole === 'fox'
          if (success) {
            // 護衛成功：襲撃を無効化し、仮に反映していた襲撃死を取り消す（呪殺された妖狐は蘇生しない）。
            record.wolf.success = false
            g.players = g.players.map((p) => (p.id === targetId && p.death?.trueCause === 'wolf-attack' ? { ...p, alive: true, death: null } : p))
          } else {
            record.wolf.success = !attackedFox
          }
          return { game: applyAutoWin(g) }
        })
      },

      skipGuardAction: (day) => {
        set((s) => {
          const g = cloneState(s.game)
          const record = ensureNightRecord(g, day)
          if (record.bodyguard || record.guardSkipped) return { game: s.game }
          record.guardSkipped = true
          // 狩人がいない（死亡している）ため護衛による蘇生はない。ここで夜の死亡が確定するので勝敗を判定する。
          return { game: applyAutoWin(g) }
        })
      },

      // 人狼の襲撃先を記録する。成否は狩人の護衛判定が終わるまでの仮の結果（護衛成功時に自動で取り消す）。
      setWolfAction: ({ day, targetId }) => {
        get().pushHistory('襲撃行動の記録')
        set((s) => {
          const g = cloneState(s.game)
          const record = ensureNightRecord(g, day)
          // 妖狐は人狼に襲撃されても死亡しない（襲撃は失敗する）。
          const targetIsFox = g.players.find((p) => p.id === targetId)?.actualRole === 'fox'
          record.wolf = { day, targetId, success: !targetIsFox }
          if (!targetIsFox) {
            g.players = g.players.map((p) =>
              p.id === targetId ? { ...p, alive: false, death: { day, phase: 'night', trueCause: 'wolf-attack', publicCause: '襲撃' } } : p,
            )
          }
          // 護衛によって蘇生される可能性があるため、勝敗判定は狩人の護衛処理の確定後に行う。
          return { game: g }
        })
      },

      setViewpointMode: (on) => {
        if (get().game.phase !== 'setup') return
        get().pushHistory(on ? 'プレイヤー目線の記録にする' : 'GMとしての記録にする')
        set((s) => ({
          game: {
            ...s.game,
            // 切り替えたら、実役職の割り振りはやり直す。
            meta: { ...s.game.meta, viewpoint: on ? { playerId: null } : null },
            players: s.game.players.map((p) => ({ ...p, actualRole: null })),
            day1WhiteNotice: null,
          },
        }))
      },

      setViewpointSelf: (playerId) => {
        if (get().game.phase !== 'setup' || !get().game.meta.viewpoint) return
        get().pushHistory('自分の選択')
        set((s) => ({
          game: {
            ...s.game,
            meta: { ...s.game.meta, viewpoint: { ...s.game.meta.viewpoint, playerId } },
            // 自分を選び直したら、役職（と初日白）も選び直す。
            players: s.game.players.map((p) => ({ ...p, actualRole: null })),
            day1WhiteNotice: null,
          },
        }))
      },

      setViewpointRole: (role) => {
        const selfId = get().game.meta.viewpoint?.playerId
        if (get().game.phase !== 'setup' || !selfId) return
        get().pushHistory('自分の役職の選択')
        set((s) => ({
          // 役職を選び直したら、仲間の人狼と初日白の選択は消える。
          game: { ...s.game, players: s.game.players.map((p) => ({ ...p, actualRole: p.id === selfId ? role : null })), day1WhiteNotice: null },
        }))
      },

      toggleViewpointWolfMate: (playerId) => {
        const g = get().game
        const selfId = g.meta.viewpoint?.playerId
        const self = g.players.find((p) => p.id === selfId)
        if (g.phase !== 'setup' || !self || self.actualRole !== 'wolf' || playerId === self.id) return
        get().pushHistory('仲間の人狼の選択')
        set((s) => ({
          game: {
            ...s.game,
            players: s.game.players.map((p) => (p.id === playerId ? { ...p, actualRole: p.actualRole === 'wolf' ? null : 'wolf' } : p)),
          },
        }))
      },

      setViewpointNote: (day, kind, targetId) => {
        get().pushHistory('自分の夜の行動のメモ')
        set((s) => {
          const notes = s.game.viewpointNotes ?? []
          const prev = notes.find((n) => n.day === day && n.kind === kind)
          const others = notes.filter((n) => n !== prev)
          // 対象が同じなら受け取った結果は残し、対象を変えたら結果は消す。
          const next = targetId ? (prev?.targetId === targetId ? prev : { day, kind, targetId }) : null
          return { game: { ...s.game, viewpointNotes: next ? [...others, next] : others } }
        })
      },

      setViewpointNoteResult: (day, kind, targetId, judge) => {
        get().pushHistory('自分の能力の結果のメモ')
        set((s) => {
          const notes = s.game.viewpointNotes ?? []
          const others = notes.filter((n) => !(n.day === day && n.kind === kind))
          const next: ViewpointNote = judge ? { day, kind, targetId, judge } : { day, kind, targetId }
          return { game: { ...s.game, viewpointNotes: [...others, next] } }
        })
      },

      finishViewpointNight: (deadIds) => {
        get().pushHistory('朝の発表・翌日へ進行')
        set((s) => ({ game: nextDayState({ ...s.game, players: withViewpointNightDeaths(s.game, deadIds) }) }))
      },

      finishViewpointNightWithWinner: (deadIds, winner) => {
        get().pushHistory('朝の発表・ゲーム終了')
        set((s) => ({
          game: { ...s.game, players: withViewpointNightDeaths(s.game, deadIds), finished: true, winner, phase: 'finished' },
        }))
      },

      setViewpointDetailedVote: (detailed) => {
        const vp = get().game.meta.viewpoint
        if (!vp || !!vp.detailedVote === detailed) return
        get().pushHistory(detailed ? '投票の票も記録する' : '投票は処刑者だけを記録する')
        set((s) => ({ game: { ...s.game, meta: { ...s.game.meta, viewpoint: { ...vp, detailedVote: detailed } } } }))
      },

      recordViewpointExecution: (executedId) => {
        const g0 = get().game
        if (!g0.meta.viewpoint || g0.finished) return
        if (executedId && !g0.players.some((p) => p.id === executedId && p.alive)) return
        get().pushHistory('処刑の記録')
        set((s) => {
          const g = cloneState(s.game)
          const day = g.day
          // 今日のまだ確定していないラウンド（票を記録しかけたもの・決選投票）は、処刑者だけの記録に置き換える。
          const pending = g.voteRounds.find((r) => r.day === day && !r.resolved)
          g.voteRounds = g.voteRounds.filter((r) => !(r.day === day && !r.resolved))
          g.voteRounds.push({
            id: newEventId('round'),
            day,
            kind: pending?.kind ?? 'normal',
            aiOrder: null,
            votes: [],
            candidateIds: pending?.candidateIds ?? g.players.filter((p) => p.alive).map((p) => p.id),
            executedId,
            resolved: true,
            nextVoteOrder: 1,
            executionOnly: true,
          })
          if (executedId) {
            g.players = g.players.map((p) =>
              p.id === executedId ? { ...p, alive: false, death: { day, phase: 'execution', trueCause: 'execution', publicCause: '処刑' } } : p,
            )
          }
          return { game: g }
        })
      },

      finishGame: (winner) => {
        get().pushHistory('ゲーム終了')
        set((s) => ({ game: { ...s.game, finished: true, winner, phase: 'finished' } }))
      },

      resetKeepingNames: () => {
        set((s) => {
          // 設定に加えて、参加人数と表示名も残す。
          const fresh = createStateKeepingSettings(s.game)
          const count = s.game.meta.playerCount
          fresh.meta.playerCount = count
          fresh.players = createInitialPlayers(count).map((p, i) => ({
            ...p,
            displayName: s.game.players[i]?.displayName ?? p.displayName,
          }))
          return { game: fresh }
        })
      },

      // タイマーの開始・一時停止・リセット・時間設定は進行の巻き戻し対象にしない（UI用の補助機能のため）。
      // 一時停止していた期間はCO・公表結果の「経過時間」表示から差し引く（タイマーを止めている間は進めない）。
      startDayTimer: () => {
        set((s) => {
          if (s.game.dayTimer.running || s.game.dayTimer.remainingMs <= 0) return s
          const now = new Date().toISOString()
          return {
            game: {
              ...s.game,
              dayTimer: { ...s.game.dayTimer, running: true, startedAt: now },
              pauseIntervals: closeOpenPause(s.game.pauseIntervals, now),
            },
          }
        })
      },

      pauseDayTimer: () => {
        set((s) => {
          const t = s.game.dayTimer
          if (!t.running || !t.startedAt) return s
          const now = new Date().toISOString()
          const elapsed = Date.now() - new Date(t.startedAt).getTime()
          const remainingMs = Math.max(0, t.remainingMs - elapsed)
          return {
            game: {
              ...s.game,
              dayTimer: { ...t, running: false, startedAt: null, remainingMs },
              pauseIntervals: [...s.game.pauseIntervals, { start: now, end: null }],
            },
          }
        })
      },

      resetDayTimer: () => {
        set((s) => ({
          game: {
            ...s.game,
            dayTimer: { ...s.game.dayTimer, running: false, startedAt: null, remainingMs: s.game.dayTimer.durationMs },
            // リセット後はタイマーが止まった状態になるので、一時停止区間として記録する。
            pauseIntervals: openPauseIfNeeded(s.game.pauseIntervals, new Date().toISOString()),
          },
        }))
      },

      setDayTimerMinutes: (minutes) => {
        const ms = Math.max(0, Math.round(minutes * 60 * 1000))
        set((s) => ({
          game: {
            ...s.game,
            // 手で決めた時間は、翌日へ引き継ぐ元の時間にもする。
            dayTimer: { running: false, startedAt: null, durationMs: ms, remainingMs: ms, baseMs: ms },
            pauseIntervals: openPauseIfNeeded(s.game.pauseIntervals, new Date().toISOString()),
          },
        }))
      },

      setDayTimerPlan: (plan) => {
        set((s) => {
          const meta = { ...s.game.meta, dayTimerPlan: plan && plan.length > 0 ? plan.map((m) => Math.max(0, Math.round(m))) : undefined }
          const game = { ...s.game, meta }
          // 今日の議論タイマーをまだ動かしていなければ、今日の時間にもすぐ反映する。
          return { game: dayTimerUntouched(s.game) ? { ...game, dayTimer: plannedDayTimer(game, game.day) } : game }
        })
      },

      setRunoffShortensNextDay: (on) => {
        set((s) => {
          const game = { ...s.game, meta: { ...s.game.meta, runoffShortensNextDay: on } }
          return { game: dayTimerUntouched(s.game) ? { ...game, dayTimer: plannedDayTimer(game, game.day) } : game }
        })
      },
    }),
    {
      name: 'wolf-gm-tool-autosave',
      // 誤終了・再読み込みからの自動復旧のみを目的とする（4-7）。
      partialize: (state) => ({ game: state.game }),
    },
  ),
)
