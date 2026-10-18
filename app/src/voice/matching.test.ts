import { describe, expect, it } from 'vitest'
import { centroid, cosine, decideFromRanked, scoreDecisions, DEFAULT_THRESHOLDS } from './matching'
import { computeFbank } from './fbank'

describe('音声：話者の判定', () => {
  const ranked = (a: number, b: number) => [
    { speaker: 'A', similarity: a },
    { speaker: 'B', similarity: b },
  ]
  it('自信があるときだけ採用し、短い・低い・僅差は聞き逃しとして破棄する', () => {
    expect(decideFromRanked(ranked(0.9, 0.4), 3, DEFAULT_THRESHOLDS).speaker).toBe('A')
    expect(decideFromRanked(ranked(0.9, 0.4), 1, DEFAULT_THRESHOLDS).dropReason).toContain('短い')
    expect(decideFromRanked(ranked(0.4, 0.2), 3, DEFAULT_THRESHOLDS).dropReason).toContain('類似度が低い')
    expect(decideFromRanked(ranked(0.8, 0.77), 3, DEFAULT_THRESHOLDS).dropReason).toContain('僅差')
  })
  it('成績は正解の付いた発言だけで数える', () => {
    const s = scoreDecisions([
      { decision: decideFromRanked(ranked(0.9, 0.4), 3, DEFAULT_THRESHOLDS), truth: 'A' },
      { decision: decideFromRanked(ranked(0.9, 0.4), 3, DEFAULT_THRESHOLDS), truth: 'B' },
      { decision: decideFromRanked(ranked(0.9, 0.4), 1, DEFAULT_THRESHOLDS), truth: 'A' },
      { decision: decideFromRanked(ranked(0.9, 0.4), 3, DEFAULT_THRESHOLDS), truth: null },
    ])
    expect(s).toEqual({ labeled: 3, accepted: 2, correct: 1, top1Correct: 2 })
  })
  it('代表の特徴は正規化した平均', () => {
    const c = centroid([Float32Array.from([1, 0]), Float32Array.from([0, 2])])!
    expect(cosine(c, Float32Array.from([1, 1]))).toBeCloseTo(1)
  })
})

describe('音声：特徴量', () => {
  it('1秒の音声は98フレーム×80次元になり、平均を引くと各次元の平均は0', () => {
    const audio = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 10) * 0.3 + Math.sin(i / 3) * 0.1)
    const { data, frames } = computeFbank(audio, { normalizeSamples: true, globalMean: true })
    expect(frames).toBe(98)
    expect(data.length).toBe(98 * 80)
    let s = 0
    for (let t = 0; t < frames; t++) s += data[t * 80 + 10]
    expect(Math.abs(s / frames)).toBeLessThan(1e-4)
  })
})
