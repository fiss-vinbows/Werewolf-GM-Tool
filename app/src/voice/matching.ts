// 声の特徴（埋め込みベクトル）どうしを比べて、発言者を決める（試作・段階1）。
// 方針（仕様案 2-2・7章）：自信がなければ「聞き逃し」として破棄する。

export type Vector = Float32Array

export function normalize(v: Vector): Vector {
  let s = 0
  for (const x of v) s += x * x
  const n = Math.sqrt(s) || 1
  return Float32Array.from(v, (x) => x / n)
}

// コサイン類似度（-1〜1、1に近いほど似ている）。
export function cosine(a: Vector, b: Vector): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return dot / (Math.sqrt(na * nb) || 1)
}

// 複数の声の特徴をまとめて、その人の代表の特徴にする（正規化してから平均）。
export function centroid(vs: Vector[]): Vector | null {
  if (vs.length === 0) return null
  const sum = new Float32Array(vs[0].length)
  for (const v of vs) {
    const n = normalize(v)
    for (let i = 0; i < n.length; i++) sum[i] += n[i]
  }
  return normalize(sum)
}

export type Thresholds = {
  minSimilarity: number // 最も近い人の類似度がこれ未満なら破棄
  minMargin: number // 1番目と2番目の類似度の差がこれ未満なら破棄
  minDurationSec: number // 発言がこれより短ければ破棄
}

export const DEFAULT_THRESHOLDS: Thresholds = { minSimilarity: 0.5, minMargin: 0.08, minDurationSec: 1.5 }

export type Ranked = { speaker: string; similarity: number }

export type Decision = {
  ranked: Ranked[] // 類似度の高い順
  speaker: string | null // 採用した発言者（破棄ならnull）
  dropReason: string | null
}

export function decideSpeaker(embedding: Vector, prints: Map<string, Vector>, durationSec: number, th: Thresholds): Decision {
  const ranked = [...prints].map(([speaker, p]) => ({ speaker, similarity: cosine(embedding, p) })).sort((a, b) => b.similarity - a.similarity)
  return decideFromRanked(ranked, durationSec, th)
}

// 類似度の一覧から採用・破棄を決める（基準値を変えて再判定するときは、類似度を計算し直さずにこれだけ呼ぶ）。
export function decideFromRanked(ranked: Ranked[], durationSec: number, th: Thresholds): Decision {
  if (ranked.length === 0) return { ranked, speaker: null, dropReason: '声の登録がありません' }
  if (durationSec < th.minDurationSec) return { ranked, speaker: null, dropReason: `短い発言（${durationSec.toFixed(1)}秒）` }
  const [first, second] = ranked
  if (first.similarity < th.minSimilarity) return { ranked, speaker: null, dropReason: `類似度が低い（${first.similarity.toFixed(2)}）` }
  if (second && first.similarity - second.similarity < th.minMargin) {
    return { ranked, speaker: null, dropReason: `2番目と僅差（${(first.similarity - second.similarity).toFixed(2)}）` }
  }
  return { ranked, speaker: first.speaker, dropReason: null }
}

// 判定の成績。GMが正解（発言者ボタン）を付けた発言だけで集計する。
export type Score = {
  labeled: number // 正解の付いた発言数
  accepted: number // そのうち採用した数
  correct: number // 採用して正解だった数
  top1Correct: number // 破棄も含め、最も近い人が正解だった数（基準値によらない聞き分けの力）
}

export function scoreDecisions(items: { decision: Decision; truth: string | null }[]): Score {
  const s: Score = { labeled: 0, accepted: 0, correct: 0, top1Correct: 0 }
  for (const { decision, truth } of items) {
    if (!truth) continue
    s.labeled++
    if (decision.ranked[0]?.speaker === truth) s.top1Correct++
    if (decision.speaker) {
      s.accepted++
      if (decision.speaker === truth) s.correct++
    }
  }
  return s
}
