import { useTrainerStore } from '../store'
import LineChart from './LineChart'
import { ROLE_COLORS, ROLE_KEYS, ROLE_LABELS } from '../domain/types'
import { formatDuration, formatPercent, formatTime, movingAverage, recentGain } from '../domain/stats'

export default function ProgressScreen() {
  const snap = useTrainerStore((s) => s.snapshot)
  const pct = snap.targetSec > 0 ? Math.min(100, (snap.elapsedSec / snap.targetSec) * 100) : 0
  const shown = ROLE_KEYS.filter((r) => snap.perRole[r].games > 0 || snap.activeRoles.includes(r))
  return (
    <div className="screen">
      <section className="card">
        <h2>今回の学習</h2>
        {snap.status === 'idle' ? (
          <p className="muted">学習は止まっています。「設定と開始・停止」から始められます。</p>
        ) : (
          <>
            <div className="progress-bar" aria-label="今回の進み具合"><div style={{ width: `${pct}%` }} /></div>
            <p>{formatDuration(snap.elapsedSec)} / {formatDuration(snap.targetSec)}（{pct.toFixed(0)}%）</p>
          </>
        )}
        <div className="stat-row">
          <div className="stat"><b>{snap.totalGames.toLocaleString()}</b><span>通算の対戦数</span></div>
          <div className="stat"><b>{snap.iterations.toLocaleString()}</b><span>更新回数</span></div>
          <div className="stat"><b>{snap.status === 'running' ? snap.gamesPerMin.toLocaleString() : '—'}</b><span>1分あたりの対戦数</span></div>
          <div className="stat"><b>{snap.lastSavedAt ? formatTime(snap.lastSavedAt) : '—'}</b><span>最後の保存</span></div>
        </div>
      </section>

      <section className="card">
        <h2>役職ごとの勝率（対ルールAI）</h2>
        <div className="role-grid">
          {shown.map((r) => {
            const h = snap.perRole[r].history
            const gain = recentGain(h, 5)
            return (
              <div key={r} className="role-card" style={{ borderColor: ROLE_COLORS[r] }}>
                <div className="role-head">
                  <b style={{ color: ROLE_COLORS[r] }}>{ROLE_LABELS[r]}</b>
                  {snap.activeRoles.includes(r) && <span className="chip">学習中</span>}
                </div>
                <div className="role-rate">{formatPercent(h[h.length - 1])}</div>
                <div className="muted small">
                  {gain === null ? '伸びを見るにはデータ不足' : `直近の伸び ${gain >= 0 ? '+' : ''}${(gain * 100).toFixed(1)}pt`}
                </div>
                <LineChart height={80} yMin={0.2} yMax={1} percent series={[{ label: ROLE_LABELS[r], color: ROLE_COLORS[r], values: movingAverage(h, 3) }]} />
              </div>
            )
          })}
        </div>
      </section>

      <section className="card">
        <h2>学習の損失（小さいほど安定）</h2>
        <LineChart series={[{ label: '損失', color: '#2980b9', values: snap.lossHistory }]} />
      </section>
    </div>
  )
}
