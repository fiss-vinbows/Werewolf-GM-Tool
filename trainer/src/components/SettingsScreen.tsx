import { useState } from 'react'
import { useTrainerStore } from '../store'
import { electronApi } from '../api'
import { MAX_AUTOSAVE_MINUTES, MAX_RUN_MINUTES, MIN_AUTOSAVE_MINUTES, MIN_RUN_MINUTES, startBlocker } from '../domain/settings'
import { OPPONENT_LABELS, ROLE_COLORS, ROLE_KEYS, ROLE_LABELS, type OpponentMode, type RoleKey } from '../domain/types'

export default function SettingsScreen() {
  const settings = useTrainerStore((s) => s.settings)
  const update = useTrainerStore((s) => s.updateSettings)
  const start = useTrainerStore((s) => s.start)
  const stop = useTrainerStore((s) => s.stop)
  const status = useTrainerStore((s) => s.snapshot.status)
  const [error, setError] = useState<string | null>(null)
  const locked = status !== 'idle'
  const blocker = startBlocker(settings)

  const toggleRole = (r: RoleKey) => {
    const has = settings.targetRoles.includes(r)
    update({ targetRoles: has ? settings.targetRoles.filter((x) => x !== r) : [...settings.targetRoles, r] })
  }
  const pickDir = async () => {
    const dir = await electronApi?.pickDataDir()
    if (dir) update({ dataDir: dir })
  }

  return (
    <div className="screen">
      <section className="card">
        <h2>開始・停止</h2>
        <div className="btn-row">
          <button className="btn primary" disabled={locked || !!blocker} onClick={() => setError(start())}>学習を始める</button>
          <button className="btn danger" disabled={status !== 'running'} onClick={() => void stop()}>保存して止める</button>
        </div>
        {blocker && !locked && <p className="warn">{blocker}</p>}
        {error && <p className="warn">{error}</p>}
        {locked && <p className="muted">学習中は設定を変えられません。</p>}
        <p className="muted small">アプリの閉じるボタンを押した時も、学習中なら確認してから途中経過を保存して終了します。</p>
      </section>

      <section className="card">
        <h2>鍛える役職</h2>
        <div className="chip-row">
          {ROLE_KEYS.map((r) => (
            <label key={r} className={settings.targetRoles.includes(r) ? 'role-toggle on' : 'role-toggle'} style={{ borderColor: ROLE_COLORS[r] }}>
              <input type="checkbox" disabled={locked} checked={settings.targetRoles.includes(r)} onChange={() => toggleRole(r)} />
              {ROLE_LABELS[r]}
            </label>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>対戦相手</h2>
        {(Object.keys(OPPONENT_LABELS) as OpponentMode[]).map((m) => (
          <label key={m} className="radio">
            <input type="radio" name="opponent" disabled={locked} checked={settings.opponent === m} onChange={() => update({ opponent: m })} />
            {OPPONENT_LABELS[m]}
          </label>
        ))}
      </section>

      <section className="card">
        <h2>時間と保存</h2>
        <label className="field">1回の学習の長さ（分）
          <input type="number" disabled={locked} min={MIN_RUN_MINUTES} max={MAX_RUN_MINUTES} value={settings.runMinutes} onChange={(e) => update({ runMinutes: Number(e.target.value) })} />
        </label>
        <label className="field">途中経過の自動保存（分ごと）
          <input type="number" disabled={locked} min={MIN_AUTOSAVE_MINUTES} max={MAX_AUTOSAVE_MINUTES} value={settings.autosaveMinutes} onChange={(e) => update({ autosaveMinutes: Number(e.target.value) })} />
        </label>
        <label className="field">保存先フォルダ
          <span className="path-row">
            <input type="text" disabled={locked} value={settings.dataDir} onChange={(e) => update({ dataDir: e.target.value })} placeholder="例：C:\Users\…\WerewolfAiTrainer" />
            {electronApi && <button className="btn" disabled={locked} onClick={() => void pickDir()}>選ぶ…</button>}
          </span>
        </label>
        <label className="check"><input type="checkbox" checked={settings.keepAwake} onChange={(e) => update({ keepAwake: e.target.checked })} />学習中はパソコンをスリープさせない</label>
        <label className="check"><input type="checkbox" checked={settings.notifyOnDone} onChange={(e) => update({ notifyOnDone: e.target.checked })} />学習が終わったら通知する</label>
      </section>
    </div>
  )
}
