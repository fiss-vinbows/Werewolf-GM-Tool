import { useEffect, useMemo, useRef, useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { createEmbedder, fetchModel, isModelCached, SPEAKER_MODELS, storeModelFile, type SpeakerEmbedder } from '../voice/speakerModel'
import { listMicrophones, startMic, type MicHandle } from '../voice/mic'
import { centroid, decideFromRanked, cosine, DEFAULT_THRESHOLDS, scoreDecisions, type Ranked, type Thresholds, type Vector } from '../voice/matching'
import { voiceDb, type EnrollClip, type SegmentRecord } from '../voice/voiceDb'

// 音声入力の試作（段階1、仕様案 12章）：声の登録 → 発言ごとの話者判定 → 正解率・処理速度の確認。
// 開発用の画面で、設定タブの「開発用：音声入力の試作を表示」をオンにしたときだけ表示する。

const GM = 'GM'
const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '－')
const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

type Judged = { seg: SegmentRecord; ranked: Ranked[]; ms: number | null }

export function VoiceLabScreen() {
  const game = useGameStore((s) => s.game)
  const speakers = useMemo(() => [GM, ...game.players.map((p) => p.displayName)], [game.players])

  const [consent, setConsent] = useState(false)
  const [modelId, setModelId] = useState(SPEAKER_MODELS[0].id)
  const def = SPEAKER_MODELS.find((m) => m.id === modelId)!
  const [embedder, setEmbedder] = useState<SpeakerEmbedder | null>(null)
  const [modelStatus, setModelStatus] = useState('')
  const [cached, setCached] = useState(false)
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [micId, setMicId] = useState('')

  const [clips, setClips] = useState<EnrollClip[]>([])
  const [prints, setPrints] = useState<Map<string, Vector>>(new Map())
  const [enrolling, setEnrolling] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const micRef = useRef<MicHandle | null>(null)

  // 発言者ボタン：GMが「いま話している人」を押す。押した時刻の履歴から、発言の途中で誰が選ばれていたかを決める。
  const [current, setCurrent] = useState<string | null>(null)
  const tapsRef = useRef<{ at: number; speaker: string | null }[]>([])
  const [judged, setJudged] = useState<Judged[]>([])
  const [th, setTh] = useState<Thresholds>(DEFAULT_THRESHOLDS)
  const [message, setMessage] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [savedCount, setSavedCount] = useState(0)

  // 処理を1つずつ順番に行う（重い計算が重ならないように）。
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const enqueue = (fn: () => Promise<void>) => {
    queueRef.current = queueRef.current.then(fn).catch((e) => setMessage(`エラー：${e instanceof Error ? e.message : String(e)}`))
  }
  // コールバックの中から最新の状態を参照するための入れ物。
  const live = useRef({ embedder, prints, enrolling, consent })
  live.current = { embedder, prints, enrolling, consent }

  useEffect(() => {
    listMicrophones().then(setMics)
    voiceDb.listEnroll().then(setClips)
    voiceDb.listSegments().then((s) => setSavedCount(s.length))
    return () => {
      micRef.current?.stop()
    }
  }, [])
  useEffect(() => {
    setEmbedder(null)
    isModelCached(def).then(setCached)
  }, [def])

  // 登録の録音とモデルが揃ったら、話者ごとの代表の声の特徴を計算し直す。
  useEffect(() => {
    if (!embedder) return
    enqueue(async () => {
      const next = new Map<string, Vector>()
      for (const sp of speakers) {
        const mine = clips.filter((c) => c.speaker === sp)
        if (mine.length === 0) continue
        const vs: Vector[] = []
        for (const c of mine) vs.push(await embedder.embed(c.audio))
        const c = centroid(vs)
        if (c) next.set(sp, c)
      }
      setPrints(next)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedder, clips, speakers])

  async function loadModel() {
    try {
      setModelStatus('読み込み中…')
      const bytes = await fetchModel(def, (mb) => setModelStatus(`取得中… ${mb.toFixed(1)} / 約${def.sizeMb}MB`))
      setCached(true)
      const e = await createEmbedder(def, bytes)
      setEmbedder(e)
      setModelStatus('準備できました')
    } catch (e) {
      setModelStatus(`読み込めませんでした：${e instanceof Error ? e.message : String(e)}（ファイルから読み込むこともできます）`)
    }
  }

  async function loadModelFile(file: File) {
    try {
      const bytes = await storeModelFile(def, file)
      setCached(true)
      setEmbedder(await createEmbedder(def, bytes))
      setModelStatus('ファイルから読み込みました')
    } catch (e) {
      setModelStatus(`読み込めませんでした：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  function speakerAt(t: number): string | null {
    let s: string | null = null
    for (const tap of tapsRef.current) if (tap.at <= t) s = tap.speaker
    return s
  }

  function handleSegment(audio: Float32Array, endedAt: number) {
    setSpeaking(false)
    const { enrolling: who, consent: ok } = live.current
    if (!ok) return
    const durationSec = audio.length / 16000
    if (who) {
      const clip: EnrollClip = { id: newId(), speaker: who, createdAt: new Date().toISOString(), audio }
      voiceDb.addEnroll(clip).then(() => setClips((cs) => [...cs, clip]))
      return
    }
    // 発言の真ん中の時刻に選ばれていた人を正解とする（押すのが少し遅れても拾えるように）。
    const truth = speakerAt(endedAt - (durationSec * 1000) / 2)
    const seg: SegmentRecord = { id: newId(), sessionId: 'live', createdAt: new Date().toISOString(), durationSec, audio, truth }
    voiceDb.addSegment(seg).then(() => setSavedCount((n) => n + 1))
    enqueue(async () => {
      const { embedder: e, prints: p } = live.current
      if (!e) return
      const t0 = performance.now()
      const emb = await e.embed(audio)
      const ms = performance.now() - t0
      const ranked = [...p].map(([speaker, v]) => ({ speaker, similarity: cosine(emb, v) })).sort((a, b) => b.similarity - a.similarity)
      setJudged((js) => [{ seg, ranked, ms }, ...js])
    })
  }

  async function startListening(enrollFor: string | null) {
    if (micRef.current) await micRef.current.stop()
    setEnrolling(enrollFor)
    live.current.enrolling = enrollFor
    try {
      micRef.current = await startMic({ deviceId: micId || undefined, onSegment: handleSegment, onSpeechStart: () => setSpeaking(true) })
      setListening(true)
      setMessage('')
      listMicrophones().then(setMics) // 許可の後はマイクの名前が取れる
    } catch (e) {
      setMessage(`マイクを開始できませんでした：${e instanceof Error ? e.message : String(e)}`)
      setEnrolling(null)
    }
  }

  async function stopListening() {
    await micRef.current?.stop()
    micRef.current = null
    setListening(false)
    setEnrolling(null)
    setSpeaking(false)
  }

  function tap(sp: string | null) {
    setCurrent(sp)
    tapsRef.current.push({ at: Date.now(), speaker: sp })
  }

  // 保存した録音を、今のモデル・登録で判定し直す（基準値やモデルを変えて比べるため）。
  function rejudgeSaved() {
    enqueue(async () => {
      const e = live.current.embedder
      if (!e) return
      const segs = (await voiceDb.listSegments()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      const out: Judged[] = []
      for (const seg of segs) {
        const t0 = performance.now()
        const emb = await e.embed(seg.audio)
        const ms = performance.now() - t0
        const ranked = [...live.current.prints].map(([speaker, v]) => ({ speaker, similarity: cosine(emb, v) })).sort((a, b) => b.similarity - a.similarity)
        out.push({ seg, ranked, ms })
        setMessage(`再判定中… ${out.length} / ${segs.length}`)
      }
      setJudged(out)
      setMessage(`保存した録音 ${segs.length}件を判定し直しました`)
    })
  }

  async function setTruth(j: Judged, truth: string | null) {
    await voiceDb.setTruth(j.seg.id, truth)
    setJudged((js) => js.map((x) => (x.seg.id === j.seg.id ? { ...x, seg: { ...x.seg, truth } } : x)))
  }

  const decisions = judged.map((j) => ({ j, decision: decideFromRanked(j.ranked, j.seg.durationSec, th) }))
  const score = scoreDecisions(decisions.map(({ j, decision }) => ({ decision, truth: j.seg.truth })))
  const speed = (() => {
    const xs = judged.filter((j) => j.ms != null)
    const audioSec = xs.reduce((a, j) => a + j.seg.durationSec, 0)
    const procSec = xs.reduce((a, j) => a + (j.ms ?? 0) / 1000, 0)
    return audioSec > 0 ? procSec / audioSec : NaN
  })()
  const enrolledSec = (sp: string) => clips.filter((c) => c.speaker === sp).reduce((a, c) => a + c.audio.length / 16000, 0)

  return (
    <div className="screen">
      <section className="card">
        <h2>音声入力の試作（段階1・開発用）</h2>
        <p className="hint">
          声の登録と、発言ごとの話者の聞き分けを試す画面です。音声は外部へ送らず、このPCのブラウザ内だけで処理・保存します。
          モデルと発言区切りの部品は、初回だけネットから取得します。
        </p>
        <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          参加者全員（GMを含む）から、声の登録と録音の保存について許諾を得た
        </label>
        {!consent && <p className="hint error">許諾の確認がないと録音できません。</p>}
      </section>

      <section className="card">
        <h2>1. モデルとマイク</h2>
        <label>
          話者識別モデル
          <select value={modelId} onChange={(e) => setModelId(e.target.value)} disabled={listening}>
            {SPEAKER_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}（約{m.sizeMb}MB）
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <button onClick={loadModel} disabled={!!embedder}>
            {embedder ? '読み込み済み' : cached ? '読み込む（保存済み）' : `取得して読み込む（約${def.sizeMb}MB）`}
          </button>
          <label style={{ margin: 0 }}>
            ファイルから読み込む
            <input type="file" accept=".onnx" onChange={(e) => e.target.files?.[0] && loadModelFile(e.target.files[0])} />
          </label>
          <span className="hint">{modelStatus}</span>
        </div>
        <label>
          マイク
          <select value={micId} onChange={(e) => setMicId(e.target.value)} disabled={listening}>
            <option value="">既定のマイク</option>
            {mics.map((m) => (
              <option key={m.deviceId} value={m.deviceId}>
                {m.label || `マイク（${m.deviceId.slice(0, 6)}）`}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="card">
        <h2>2. 声の登録（自己紹介）</h2>
        <p className="hint">「録音」を押してから本人に10〜20秒話してもらい、「止める」を押します。足りなければもう一度録音すると追加されます。</p>
        <table>
          <thead>
            <tr>
              <th>話者</th>
              <th>登録した長さ</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {speakers.map((sp) => (
              <tr key={sp}>
                <td>{sp}</td>
                <td>
                  {enrolledSec(sp).toFixed(1)}秒{enrolledSec(sp) > 0 && enrolledSec(sp) < 10 ? '（短め）' : ''}
                  {prints.has(sp) ? '' : enrolledSec(sp) > 0 && embedder ? '（計算中）' : ''}
                </td>
                <td>
                  <div className="row" style={{ margin: 0 }}>
                    {enrolling === sp ? (
                      <button onClick={stopListening}>止める{speaking ? '（声あり）' : ''}</button>
                    ) : (
                      <button disabled={!consent || (listening && enrolling !== sp)} onClick={() => startListening(sp)}>
                        録音
                      </button>
                    )}
                    <button
                      disabled={enrolledSec(sp) === 0 || listening}
                      onClick={async () => {
                        await voiceDb.clearEnroll(sp)
                        setClips((cs) => cs.filter((c) => c.speaker !== sp))
                      }}
                    >
                      消去
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>3. 聞き分けのテスト</h2>
        <div className="row">
          {listening && !enrolling ? (
            <button onClick={stopListening}>停止</button>
          ) : (
            <button disabled={!consent || !embedder || prints.size === 0 || listening} onClick={() => startListening(null)}>
              開始
            </button>
          )}
          {listening && !enrolling && <span className="hint">{speaking ? '発言を検出中…' : '待機中'}</span>}
          {!embedder && <span className="hint">先にモデルを読み込んでください。</span>}
        </div>
        <p className="hint">発言者ボタン：いま話している人を押してください（正解の記録と、聞き分けが難しいときの代わりに使います）。</p>
        <div className="row voice-speaker-buttons">
          {speakers.map((sp) => (
            <button key={sp} className={current === sp ? 'active' : ''} onClick={() => tap(sp)}>
              {sp}
            </button>
          ))}
          <button className={current === null ? 'active' : ''} onClick={() => tap(null)}>
            指定なし
          </button>
        </div>

        <div className="row">
          <label>
            類似度の下限
            <input type="number" step={0.01} value={th.minSimilarity} onChange={(e) => setTh({ ...th, minSimilarity: Number(e.target.value) })} style={{ width: 80 }} />
          </label>
          <label>
            2番目との差の下限
            <input type="number" step={0.01} value={th.minMargin} onChange={(e) => setTh({ ...th, minMargin: Number(e.target.value) })} style={{ width: 80 }} />
          </label>
          <label>
            最短の長さ（秒）
            <input type="number" step={0.1} value={th.minDurationSec} onChange={(e) => setTh({ ...th, minDurationSec: Number(e.target.value) })} style={{ width: 80 }} />
          </label>
        </div>
        <p>
          正解の付いた発言 {score.labeled}件：採用 {score.accepted}件（{pct(score.accepted / score.labeled)}）・
          採用した中の正解率 <b>{pct(score.correct / score.accepted)}</b>・
          聞き逃し（破棄）{pct(1 - score.accepted / score.labeled)}・
          最も近い人が正解だった割合 {pct(score.top1Correct / score.labeled)}
        </p>
        <p className="hint">処理の速さ：発言1秒あたり {Number.isFinite(speed) ? `${speed.toFixed(3)}秒` : '－'}（1未満なら発言に追いつけます）</p>
        {message && <p className="hint">{message}</p>}

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>時刻</th>
                <th>長さ</th>
                <th>判定</th>
                <th>上位3人（類似度）</th>
                <th>正解（発言者ボタン）</th>
                <th>処理</th>
              </tr>
            </thead>
            <tbody>
              {decisions.slice(0, 200).map(({ j, decision }) => {
                const ok = j.seg.truth && decision.speaker ? decision.speaker === j.seg.truth : null
                return (
                  <tr key={j.seg.id}>
                    <td>{new Date(j.seg.createdAt).toLocaleTimeString()}</td>
                    <td>{j.seg.durationSec.toFixed(1)}秒</td>
                    <td style={{ color: ok === false ? '#e05252' : undefined }}>
                      {decision.speaker ?? `破棄：${decision.dropReason}`}
                      {ok === true ? ' ✓' : ok === false ? ' ✗' : ''}
                    </td>
                    <td>{j.ranked.slice(0, 3).map((r) => `${r.speaker} ${r.similarity.toFixed(2)}`).join('、')}</td>
                    <td>
                      <select value={j.seg.truth ?? ''} onChange={(e) => setTruth(j, e.target.value || null)}>
                        <option value="">（なし）</option>
                        {speakers.map((sp) => (
                          <option key={sp} value={sp}>
                            {sp}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{j.ms != null ? `${j.ms.toFixed(0)}ms` : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>4. 保存した録音</h2>
        <p>
          判定テストの録音 {savedCount}件・声の登録の録音 {clips.length}件（このPCのブラウザ内に保存）
        </p>
        <div className="row">
          <button disabled={!embedder || savedCount === 0} onClick={rejudgeSaved}>
            保存した録音を今のモデル・登録で判定し直す
          </button>
          {!confirmClear ? (
            <button onClick={() => setConfirmClear(true)}>録音と声の登録をすべて削除</button>
          ) : (
            <>
              <span className="hint error">本当に削除しますか？</span>
              <button
                onClick={async () => {
                  await voiceDb.clearAll()
                  setClips([])
                  setJudged([])
                  setSavedCount(0)
                  setPrints(new Map())
                  setConfirmClear(false)
                }}
              >
                削除する
              </button>
              <button onClick={() => setConfirmClear(false)}>キャンセル</button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
