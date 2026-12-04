// 表示用の数値まわりの計算。

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}時間${pad(m)}分${pad(sec)}秒` : `${m}分${pad(sec)}秒`
}

export function formatPercent(rate: number, digits = 1): string {
  return `${(rate * 100).toFixed(digits)}%`
}

// 移動平均（窓幅 w。先頭は手前の分だけで平均）。
export function movingAverage(values: number[], w: number): number[] {
  if (w <= 1) return [...values]
  return values.map((_, i) => {
    const from = Math.max(0, i - w + 1)
    const part = values.slice(from, i + 1)
    return part.reduce((a, b) => a + b, 0) / part.length
  })
}

// 末尾 n 点の平均から、その前 n 点の平均を引いた伸び（点が足りなければ null）。
export function recentGain(values: number[], n: number): number | null {
  if (values.length < n * 2) return null
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  return avg(values.slice(-n)) - avg(values.slice(-n * 2, -n))
}

export function formatTime(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
