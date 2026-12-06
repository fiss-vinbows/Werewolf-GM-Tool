import { useGameStore } from '../store/gameStore'
import { RUNOFF_NEXT_DAY_CUT_MINUTES } from '../domain/dayTimerPlan'
import { TimerMinutesField } from './WheelField'
import { LabeledToggle, SettingRow } from './SettingRow'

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
      <SettingRow
        label="日数ごとに持ち時間を決める"
        helpId="config-timer-plan"
        help="日数ごとに決めると、1日目の開始時と翌日へ進んだときに、その日の持ち時間が自動で入ります。最後の日より後は、最後の日と同じ時間です。決めないときは、前の日の時間をそのまま使います。どちらの場合も、昼の画面で今日の時間だけ変えることができます。今日の議論タイマーをまだ動かしていなければ、ここでの変更は今日の時間にもすぐ反映されます。"
      >
        <LabeledToggle
          off="しない"
          on="する"
          checked={enabled}
          onChange={(on) => setDayTimerPlan(on ? Array(INITIAL_PLAN_DAYS).fill(currentMinutes) : null)}
        />
      </SettingRow>
      {enabled && (
        <div className="day-timer-plan">
          {plan.map((m, i) => (
            <label key={i} className="day-timer-plan-row">
              <span>{i === plan.length - 1 ? `${i + 1}日目以降` : `${i + 1}日目`}</span>
              <TimerMinutesField minutes={m} onCommit={(v) => setAt(i, v)} />
            </label>
          ))}
          <span className="day-timer-plan-buttons">
            <button onClick={() => setDayTimerPlan([...plan, plan[plan.length - 1]])}>日を足す</button>
            <button disabled={plan.length <= 1} onClick={() => setDayTimerPlan(plan.slice(0, -1))}>
              最後の日を消す
            </button>
          </span>
        </div>
      )}
      <SettingRow label={`決選投票の翌日は${RUNOFF_NEXT_DAY_CUT_MINUTES}分減らす`}>
        <LabeledToggle
          off="減らさない"
          on="減らす"
          checked={!!game.meta.runoffShortensNextDay}
          onChange={setRunoffShortensNextDay}
        />
      </SettingRow>
    </>
  )
}
