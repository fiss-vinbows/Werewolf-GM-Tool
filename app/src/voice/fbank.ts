// 音声の特徴量（Kaldi方式のメルフィルタバンク、80次元）を計算する。
// 話者識別モデル（3D-Speaker の CAM++、WeSpeaker の ResNet34）は、この特徴量を入力に使う。
// 設定は sherpa-onnx（kaldi-native-fbank）の既定値に合わせる：
// 16kHz・フレーム長25ms・シフト10ms・ディザなし・プリエンファシス0.97・直流成分の除去・
// Poveyの窓・FFT 512点・80個のメルフィルタ（20Hz〜8kHz）・パワースペクトル・対数。

const SAMPLE_RATE = 16000
const FRAME_LENGTH = 400 // 25ms
const FRAME_SHIFT = 160 // 10ms
const FFT_SIZE = 512
const NUM_BINS = 80
const LOW_FREQ = 20
const HIGH_FREQ = SAMPLE_RATE / 2
const PREEMPH = 0.97
const EPS = 1.1920928955078125e-7 // float の最小の刻み（log(0) を避ける）

const mel = (f: number) => 1127 * Math.log(1 + f / 700)

// Poveyの窓（ハニング窓の0.85乗）。
const WINDOW = Float64Array.from({ length: FRAME_LENGTH }, (_, i) => Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME_LENGTH - 1)), 0.85))

// メルフィルタ：各フィルタごとに、FFTのどの周波数ビンにどれだけの重みを掛けるか。
const MEL_FILTERS: { start: number; weights: Float64Array }[] = (() => {
  const numFftBins = FFT_SIZE / 2
  const binWidth = SAMPLE_RATE / FFT_SIZE
  const melLow = mel(LOW_FREQ)
  const melHigh = mel(HIGH_FREQ)
  const delta = (melHigh - melLow) / (NUM_BINS + 1)
  const filters: { start: number; weights: Float64Array }[] = []
  for (let b = 0; b < NUM_BINS; b++) {
    const left = melLow + b * delta
    const center = left + delta
    const right = center + delta
    let start = -1
    const ws: number[] = []
    for (let i = 0; i < numFftBins; i++) {
      const m = mel(binWidth * i)
      if (m > left && m < right) {
        if (start < 0) start = i
        ws.push(m <= center ? (m - left) / (center - left) : (right - m) / (right - center))
      } else if (start >= 0) {
        break
      }
    }
    filters.push({ start: Math.max(0, start), weights: Float64Array.from(ws) })
  }
  return filters
})()

// 実数FFT（長さ FFT_SIZE、基数2）。re・im を書き換える。
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k]
        const ai = im[i + k]
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr
        re[i + k] = ar + br
        im[i + k] = ai + bi
        re[i + k + len / 2] = ar - br
        im[i + k + len / 2] = ai - bi
        const ncr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = ncr
      }
    }
  }
}

export type FbankOptions = {
  // true：音声を -1〜1 のまま使う。false：16ビット整数の大きさ（×32768）に直してから計算する。
  normalizeSamples: boolean
  // true：時間方向の平均を各次元から引く（話者識別モデルの学習時の前処理に合わせる）。
  globalMean: boolean
}

// 16kHz・-1〜1 の音声から、フレーム数×80 の特徴量を作る（行優先で並べた配列と、フレーム数を返す）。
export function computeFbank(audio: Float32Array, opts: FbankOptions): { data: Float32Array; frames: number } {
  const scale = opts.normalizeSamples ? 1 : 32768
  const frames = audio.length < FRAME_LENGTH ? 0 : 1 + Math.floor((audio.length - FRAME_LENGTH) / FRAME_SHIFT)
  const out = new Float32Array(frames * NUM_BINS)
  const re = new Float64Array(FFT_SIZE)
  const im = new Float64Array(FFT_SIZE)
  const frame = new Float64Array(FRAME_LENGTH)
  for (let t = 0; t < frames; t++) {
    const off = t * FRAME_SHIFT
    let mean = 0
    for (let i = 0; i < FRAME_LENGTH; i++) {
      frame[i] = audio[off + i] * scale
      mean += frame[i]
    }
    mean /= FRAME_LENGTH
    for (let i = 0; i < FRAME_LENGTH; i++) frame[i] -= mean
    for (let i = FRAME_LENGTH - 1; i > 0; i--) frame[i] -= PREEMPH * frame[i - 1]
    frame[0] -= PREEMPH * frame[0]
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < FRAME_LENGTH; i++) re[i] = frame[i] * WINDOW[i]
    fft(re, im)
    for (let b = 0; b < NUM_BINS; b++) {
      const { start, weights } = MEL_FILTERS[b]
      let e = 0
      for (let k = 0; k < weights.length; k++) {
        const r = re[start + k]
        const m = im[start + k]
        e += weights[k] * (r * r + m * m)
      }
      out[t * NUM_BINS + b] = Math.log(Math.max(e, EPS))
    }
  }
  if (opts.globalMean && frames > 0) {
    for (let b = 0; b < NUM_BINS; b++) {
      let s = 0
      for (let t = 0; t < frames; t++) s += out[t * NUM_BINS + b]
      const m = s / frames
      for (let t = 0; t < frames; t++) out[t * NUM_BINS + b] -= m
    }
  }
  return { data: out, frames }
}

export const FBANK_DIM = NUM_BINS
