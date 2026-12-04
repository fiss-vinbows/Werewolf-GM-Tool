// 依存ライブラリなしの簡単な折れ線グラフ。
type Series = { label: string; color: string; values: number[] }

export default function LineChart({ series, height = 180, yMin, yMax, percent = false }: { series: Series[]; height?: number; yMin?: number; yMax?: number; percent?: boolean }) {
  const W = 600
  const pad = { l: 40, r: 8, t: 8, b: 18 }
  const all = series.flatMap((s) => s.values)
  if (all.length === 0) return <div className="muted">まだデータがありません。</div>
  const lo = yMin ?? Math.min(...all)
  const hi = yMax ?? Math.max(...all)
  const span = hi - lo || 1
  const maxLen = Math.max(...series.map((s) => s.values.length))
  const x = (i: number) => pad.l + (maxLen <= 1 ? 0 : (i / (maxLen - 1)) * (W - pad.l - pad.r))
  const y = (v: number) => pad.t + (1 - (v - lo) / span) * (height - pad.t - pad.b)
  const fmt = (v: number) => (percent ? `${Math.round(v * 100)}%` : v.toFixed(2))
  const ticks = [0, 0.5, 1].map((t) => lo + span * t)
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="line-chart" role="img" aria-label={series.map((s) => s.label).join('、')}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
          <text x={pad.l - 4} y={y(t) + 4} textAnchor="end" className="axis">{fmt(t)}</text>
        </g>
      ))}
      {series.map((s) => (
        <polyline key={s.label} fill="none" stroke={s.color} strokeWidth={2} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
      ))}
    </svg>
  )
}
