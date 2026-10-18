// 話者識別モデル（声の特徴を数値のベクトルにする）を読み込んで動かす（試作・段階1）。
// モデルは初回だけ取得してブラウザ内（Cache Storage）に保存し、以後はオフラインで使う。
import * as ort from 'onnxruntime-web/wasm'
import { computeFbank, FBANK_DIM } from './fbank'
import { normalize, type Vector } from './matching'

// onnxruntime-web の実行ファイル（wasm）の取得先。試作の間はCDNから読み込む
// （本番でオフライン対応するときは、アプリと一緒に配布する）。版はインストール済みのものに合わせる。
export const ORT_VERSION = '1.30.0'
export const ORT_WASM_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`

export type SpeakerModelDef = {
  id: string
  label: string
  url: string
  sizeMb: number
  inputName: string
  outputName: string
  normalizeSamples: boolean
  globalMean: boolean
}

// 候補のモデル（sherpa-onnx が配布しているONNX版）。どちらも約16kHz・80次元の特徴量を入力にする。
export const SPEAKER_MODELS: SpeakerModelDef[] = [
  {
    id: 'campplus',
    label: 'CAM++（3D-Speaker・中国語＋英語で学習・192次元）',
    url: 'https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/main/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx',
    sizeMb: 28,
    inputName: 'x',
    outputName: 'embedding',
    normalizeSamples: true,
    globalMean: true,
  },
  {
    id: 'resnet34',
    label: 'ResNet34（WeSpeaker・中国語で学習・256次元）',
    url: 'https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/main/wespeaker_zh_cnceleb_resnet34.onnx',
    sizeMb: 27,
    inputName: 'feats',
    outputName: 'embs',
    normalizeSamples: false,
    globalMean: false,
  },
]

export type SpeakerEmbedder = {
  def: SpeakerModelDef
  embed: (audio: Float32Array) => Promise<Vector>
}

export async function createEmbedder(def: SpeakerModelDef, modelBytes: ArrayBuffer | Uint8Array, opts: { threads?: number } = {}): Promise<SpeakerEmbedder> {
  if (typeof window !== 'undefined') ort.env.wasm.wasmPaths = ORT_WASM_BASE
  if (opts.threads) ort.env.wasm.numThreads = opts.threads
  const session = await ort.InferenceSession.create(modelBytes instanceof Uint8Array ? modelBytes : new Uint8Array(modelBytes))
  return {
    def,
    embed: async (audio) => {
      const { data, frames } = computeFbank(audio, { normalizeSamples: def.normalizeSamples, globalMean: def.globalMean })
      if (frames === 0) throw new Error('音声が短すぎます')
      const input = new ort.Tensor('float32', data, [1, frames, FBANK_DIM])
      const out = await session.run({ [def.inputName]: input })
      return normalize(out[def.outputName].data as Float32Array)
    },
  }
}

const CACHE_NAME = 'wolf-voice-models'

// モデルを取得する。保存済みならそれを使い、なければネットから取得して保存する。
export async function fetchModel(def: SpeakerModelDef, onProgress?: (loadedMb: number) => void): Promise<ArrayBuffer> {
  const cache = await caches.open(CACHE_NAME)
  const hit = await cache.match(def.url)
  if (hit) return hit.arrayBuffer()
  const res = await fetch(def.url)
  if (!res.ok || !res.body) throw new Error(`モデルを取得できませんでした（${res.status}）`)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    onProgress?.(loaded / 1e6)
  }
  const buf = new Uint8Array(loaded)
  let off = 0
  for (const c of chunks) {
    buf.set(c, off)
    off += c.length
  }
  await cache.put(def.url, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }))
  return buf.buffer
}

// 手元のファイル（ネットにつながらない場合に、別途入手したモデル）を保存して使う。
export async function storeModelFile(def: SpeakerModelDef, file: File): Promise<ArrayBuffer> {
  const buf = await file.arrayBuffer()
  const cache = await caches.open(CACHE_NAME)
  await cache.put(def.url, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }))
  return buf
}

export async function isModelCached(def: SpeakerModelDef): Promise<boolean> {
  try {
    const cache = await caches.open(CACHE_NAME)
    return !!(await cache.match(def.url))
  } catch {
    return false
  }
}
