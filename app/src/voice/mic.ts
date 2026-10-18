// マイクから音声を取り込み、発言ごとに区切って渡す（Silero VAD、@ricky0123/vad-web）。試作・段階1。
import { MicVAD } from '@ricky0123/vad-web'
import { ORT_WASM_BASE } from './speakerModel'

// 発言区切りのモデル・実行ファイルの取得先。試作の間はCDNから読み込む。版はインストール済みのものに合わせる。
const VAD_VERSION = '0.0.31'
const VAD_ASSET_BASE = `https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@${VAD_VERSION}/dist/`

export type MicHandle = { stop: () => Promise<void> }

export async function startMic(opts: {
  deviceId?: string
  // 発言が終わったとき。audio は16kHz・-1〜1、endedAt は発言の終わりの時刻（ミリ秒）。
  onSegment: (audio: Float32Array, endedAt: number) => void
  onSpeechStart?: () => void
}): Promise<MicHandle> {
  const vad = await MicVAD.new({
    model: 'v5',
    baseAssetPath: VAD_ASSET_BASE,
    onnxWASMBasePath: ORT_WASM_BASE,
    // 会話の短い間（息継ぎ）では区切らず、0.6秒の無音で1つの発言の終わりとみなす。
    redemptionMs: 600,
    preSpeechPadMs: 200,
    minSpeechMs: 300,
    startOnLoad: true,
    getStream: () =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: opts.deviceId ? { exact: opts.deviceId } : undefined,
          channelCount: 1,
          // 会議用マイクで卓全体の声を拾うため、エコー除去は切り、雑音除去・音量調整は使う。
          echoCancellation: false,
          noiseSuppression: true,
          autoGainControl: true,
        },
      }),
    onSpeechStart: () => opts.onSpeechStart?.(),
    onSpeechEnd: (audio) => opts.onSegment(audio, Date.now()),
  })
  return { stop: () => vad.destroy() }
}

export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    return all.filter((d) => d.kind === 'audioinput')
  } catch {
    return []
  }
}
