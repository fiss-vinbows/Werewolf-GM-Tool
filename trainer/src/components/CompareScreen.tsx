import { useState } from 'react'
import { backend, useTrainerStore } from '../store'
import { ROLE_COLORS, ROLE_KEYS, ROLE_LABELS, type RoleKey } from '../domain/types'
import { formatPercent, formatTime } from '../domain/stats'

export default function CompareScreen() {
  useTrainerStore((s) => s.snapshot.status) // 学習が終わると版が増える
  const versions = backend.listVersions()
  const [role, setRole] = useState<RoleKey | 'all'>('all')
  const roles = role === 'all' ? ROLE_KEYS : [role]
  const base = versions[0]
  return (
    <div className="screen">
      <section className="card">
        <h2>AIの強さ比べ</h2>
        <p className="muted small">各版を、同じ条件のルールAIと対戦させた勝率です。上の版ほど古い版です。</p>
        <label className="field inline">役職
          <select value={role} onChange={(e) => setRole(e.target.value as RoleKey | 'all')}>
            <option value="all">すべて</option>
            {ROLE_KEYS.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </label>
        <table className="compare-table">
          <thead>
            <tr>
              <th>版</th><th>保存日時</th><th>通算対戦</th>
              {roles.map((r) => <th key={r} style={{ color: ROLE_COLORS[r] }}>{ROLE_LABELS[r]}</th>)}
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id}>
                <td>{v.label}</td>
                <td>{formatTime(v.savedAt)}</td>
                <td>{v.totalGames.toLocaleString()}</td>
                {roles.map((r) => {
                  const diff = v.winRates[r] - base.winRates[r]
                  return (
                    <td key={r}>
                      <div className="bar-cell">
                        <div className="bar" style={{ width: `${v.winRates[r] * 100}%`, background: ROLE_COLORS[r] }} />
                        <span>{formatPercent(v.winRates[r])}{v.id !== base.id && <small className={diff >= 0 ? 'up' : 'down'}> {diff >= 0 ? '+' : ''}{(diff * 100).toFixed(1)}</small>}</span>
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
