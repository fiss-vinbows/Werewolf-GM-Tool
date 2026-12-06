import { useGameStore } from '../store/gameStore'
import { RUNOFF_NEXT_DAY_CUT_MINUTES } from '../domain/dayTimerPlan'
import { TimerMinutesField } from './WheelField'
import { HelpNote } from './HelpNote'

// 最初に「日数ごとに決める」をオンにしたときに用意する日数。
const INITIAL_PLAN_DAYS = 3

// 設定画面：日数ごとの議論タイマーの持ち時間と、決選投票の翌日の短縮（ブラウザ版・デスクトップ版共通）。
export function DayTimerPlanSettings() {
  const game = useGameStore((s) => s.game)
  const setDayTimerPlan = useGameStore((s) => s.setDayTimerPlan)
  const setRunoffShortensNextDay = useGameStore((s) => s.setRunoffShortensNextDay)
  const plan = game.meta.dayTimerPlan ?? []
  const enabled = plan.length > 0
  // 今の議論タイマーの時間（短縮をかける前）。日数ごとの設定を始めるときの初期値にする。
  const currentMinutes = Math.round((game.dayTimer.baseMs ?? game.dayTimer.durationMs) / 60000)

  const setAt = (i: number, minutes: number) => setDayTimerPlan(plan.map((m, j) => (j === i ? minutes : m)))

  return (
    <>
      <label className="row" style={{ alignItems: 'center' }}>
        <span>日数ごとに議論タイマーの持ち時間を決める</span>
        <span className="toggle-with-labels">
          しない
          <span className="toggle-switch">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setDayTimerPlan(e.target.checked ? Array(INITIAL_PLAN_DAYS).fill(currentMinutes) : null)}
            />
            <span className="toggle-slider" />
          </span>
          する
        </span>
      </label>
      {enabled && (
        <div className="day-timer-plan">
          {plan.map((m, i) => (
            <label key={i} className="day-timer-plan-row">
              <span>{i === plan.length - 1 ? `${i + 1}日目以降` : `${i + 1}日目`}</span>
              <TimerMinutesField minutes={m} onCommit={(v) => setAt(i, v)} />
            </label>
          ))}
          <div className="day-timer-plan-buttons">
            <button onClick={() => setDayTimerPlan([...plan, plan[plan.length - 1]])}>日を足す</button>
            <button disabled={plan.length <= 1} onClick={() => setDayTimerPlan(plan.slice(0, -1))}>
              最後の日を消す
            </button>
          </div>
        </div>
      )}
      <label className="row" style={{ alignItems: 'center' }}>
        <span>決選投票があった日の翌日は、持ち時間を{RUNOFF_NEXT_DAY_CUT_MINUTES}分減らす</span>
        <span className="toggle-with-labels">
          減らさない
          <span className="toggle-switch">
            <input
              type="checkbox"
              checked={!!game.meta.runoffShortensNextDay}
              onChange={(e) => setRunoffShortensNextDay(e.target.checked)}
            />
            <span className="toggle-slider" />
          </span>
          減らす
        </span>
      </label>
      <HelpNote id="config-timer-plan" label="説明">
        日数ごとに決めると、翌日へ進んだときにその日の持ち時間が自動で入ります。最後の日より後は、最後の日と同じ時間です。
        決めないときは、前の日の時間をそのまま使います。どちらの場合も、昼の画面で今日の時間だけ変えることができます。
        今日の議論タイマーをまだ動かしていなければ、ここでの変更は今日の時間にもすぐ反映されます。
      </HelpNote>
    </>
  )
}
