import { useEffect, useState } from 'react'
import { useGameStore } from '@app/store/gameStore'
import { exportGameJson, exportGameText } from '@app/domain/export'
import { exportResultCsv } from '@app/domain/exportCsv'
import { desktopApi, isElectron } from '../platform'
import { parseGameJson } from '../importGame'
import { flushPendingWrites } from '../storage'

// 記録ファイルの画面：データフォルダの場所、ブラウザ版の記録の読み込み、書き出し。
export function DataScreen() {
  const game = useGameStore((s) => s.game)
  const [dataDir, setDataDir] = useState('')
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  // 読み込むと今の試合が置き換わるので、画面内で二段階に確認する。
  const [pendingImport, setPendingImport] = useState<{ name: string; game: ReturnType<typeof parseGameJson> } | null>(null)

  useEffect(() => {
    void desktopApi.dataDir().then(setDataDir)
  }, [])

  async function pickFile() {
    setMessage(null)
    const file = await desktopApi.openTextFile('読み込む記録（JSON）を選ぶ', ['json'])
    if (!file) return
    const result = parseGameJson(file.content)
    if (!result.ok) {
      setMessage({ text: `${file.name}：${result.error}`, error: true })
      return
    }
    setPendingImport({ name: file.name, game: result })
  }

  function applyImport() {
    if (!pendingImport?.game.ok) return
    // 置き換える前に、今の試合の記録をファイルに書き終えておく。
    flushPendingWrites()
    useGameStore.setState({ game: pendingImport.game.game })
    setMessage({ text: `${pendingImport.name} を読み込みました。` })
    setPendingImport(null)
  }

  async function save(ext: 'json' | 'txt' | 'csv') {
    const content = ext === 'json' ? exportGameJson(game) : ext === 'txt' ? exportGameText(game) : exportResultCsv(game)
    const saved = await desktopApi.saveTextFile(`${game.meta.gameId}.${ext}`, content, [ext])
    if (saved) setMessage({ text: `書き出しました：${saved}` })
  }

  return (
    <div className="screen">
      <section className="card">
        <h2>データフォルダ</h2>
        <p className="hint">
          記録は操作のたびに自動で保存されます。進行中の状態は <code>autosave</code>、試合ごとの記録（登録が終わった試合）は{' '}
          <code>games</code> フォルダに入ります。
        </p>
        <p>
          <code>{dataDir}</code>
        </p>
        {isElectron && <button onClick={() => void desktopApi.openDataDir()}>データフォルダを開く</button>}
      </section>

      <section className="card">
        <h2>記録の読み込み</h2>
        <p className="hint">
          ブラウザ版の「分析・再現用JSONを書き出す」で作ったファイルや、<code>games</code> フォルダの記録を読み込んで続きを記録できます。
          今の試合は置き換わります（登録が終わった試合なら <code>games</code> に残っています）。
        </p>
        {!pendingImport ? (
          <button onClick={() => void pickFile()}>JSONファイルを選ぶ</button>
        ) : (
          <div className="row">
            <span className="hint error">{pendingImport.name} で今の試合を置き換えますか？</span>
            <button onClick={applyImport}>はい、読み込む</button>
            <button onClick={() => setPendingImport(null)}>キャンセル</button>
          </div>
        )}
      </section>

      <section className="card">
        <h2>書き出し</h2>
        <div className="row">
          <button onClick={() => void save('json')}>分析・再現用JSON</button>
          <button onClick={() => void save('txt')}>人が読めるテキスト</button>
          <button onClick={() => void save('csv')}>スプレッドシート用CSV</button>
        </div>
      </section>

      {message && <p className={message.error ? 'hint error' : 'hint'}>{message.text}</p>}
    </div>
  )
}
