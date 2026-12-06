import type { GameMeta, GameState } from './types'

// 日数ごとの議論タイマーの持ち時間（設定画面であらかじめ決めておく）。
//  dayTimerPlan … 1日目から順の持ち時間（分）。最後の日より後は、最後の日と同じ時間にする。
//                 未設定・空なら使わない（前の日の時間をそのまま引き継ぐ、従来どおり）。
//  runoffShortensNextDay … 決選投票があった日の翌日は、持ち時間を1分減らす。

// 決選投票の翌日に減らす時間（分）。
export const RUNOFF_NEXT_DAY_CUT_MINUTES = 1

// その日に決選投票があったか。
export function hadRunoff(game: GameState, day: number): boolean {
  return game.voteRounds.some((r) => r.day === day && r.kind !== 'normal')
}

// 設定した日数ごとの持ち時間（分）。未設定なら null。
export function plannedMinutesForDay(meta: Pick<GameMeta, 'dayTimerPlan'>, day: number): number | null {
  const plan = meta.dayTimerPlan
  if (!plan || plan.length === 0) return null
  return plan[Math.min(Math.max(day, 1), plan.length) - 1]
}

// その日の持ち時間（ミリ秒）と、その内訳。
// 日数ごとの設定がなければ fallbackBaseMs（前の日の、短縮をかける前の時間）を使い、決選投票の翌日の短縮だけをかける。
// baseMs は短縮をかける前の時間（翌日へ引き継ぐ元。短縮が日ごとに積み重ならないようにする）。
export function dayTimerFor(
  game: GameState,
  day: number,
  fallbackBaseMs: number,
): { ms: number; baseMs: number; plannedMinutes: number | null; runoffCut: boolean } {
  const plannedMinutes = plannedMinutesForDay(game.meta, day)
  const runoffCut = !!game.meta.runoffShortensNextDay && day > 1 && hadRunoff(game, day - 1)
  const baseMs = plannedMinutes != null ? plannedMinutes * 60000 : fallbackBaseMs
  const ms = Math.max(0, baseMs - (runoffCut ? RUNOFF_NEXT_DAY_CUT_MINUTES * 60000 : 0))
  return { ms, baseMs, plannedMinutes, runoffCut }
}

// 議論タイマーを、その日の持ち時間に合わせて止めた状態で用意する。
export function plannedDayTimer(game: GameState, day: number): GameState['dayTimer'] {
  const { ms, baseMs } = dayTimerFor(game, day, game.dayTimer.baseMs ?? game.dayTimer.durationMs)
  return { running: false, startedAt: null, durationMs: ms, remainingMs: ms, baseMs }
}

// 議論タイマーをまだ動かしていないか（開始前で、時間も減っていない）。設定を変えたときに今日の時間へ反映してよいかの判断に使う。
export function dayTimerUntouched(game: GameState): boolean {
  const t = game.dayTimer
  return game.phase === 'day' && !t.running && t.remainingMs === t.durationMs
}
