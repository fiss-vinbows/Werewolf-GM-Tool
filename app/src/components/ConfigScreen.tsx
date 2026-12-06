import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, type RoleKey } from '../domain/types'
import { FlickLayoutSettings } from './FlickLayoutSettings'
import { useUiStore, type ThemeMode } from '../store/uiStore'
import { NumberInput, TimerMinutesField, WheelField } from './WheelField'
import { HelpNote } from './HelpNote'
import { numberOptions } from './wheelOptions'

// AI中央投票順の選択肢（未設定＋1〜14番目）。
const AI_ORDER_OPTIONS = [{ value: null, label: 'なし' }, ...numberOptions(1, 14)]

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '端末の設定に合わせる' },
  { value: 'light', label: 'ライトモード' },
  { value: 'dark', label: 'ダークモード' },
]

// ゲーム進行とは直接関係のない設定項目（役職名・メモなど）をまとめる。
// hideFlickLayout：クイックCOの配置設定を別の場所に出すとき（デスクトップ版）は、ここでは表示しない。
export function ConfigScreen({ hideFlickLayout = false }: { hideFlickLayout?: boolean } = {}) {
  const game = useGameStore((s) => s.game)
  const updateMeta = useGameStore((s) => s.updateMeta)
  const setRoleName = useGameStore((s) => s.setRoleName)
  const resetKeepingNames = useGameStore((s) => s.resetKeepingNames)
  const setDayTimerMinutes = useGameStore((s) => s.setDayTimerMinutes)
  const theme = useUiStore((s) => s.theme)
  const setTheme = useUiStore((s) => s.setTheme)
  const showVoiceLab = useUiStore((s) => s.showVoiceLab)
  const setShowVoiceLab = useUiStore((s) => s.setShowVoiceLab)
  const quickCoInBrowser = useUiStore((s) => s.quickCoInBrowser)
  const voteBoardInBrowser = useUiStore((s) => s.voteBoardInBrowser)
  const setVoteBoardInBrowser = useUiStore((s) => s.setVoteBoardInBrowser)
  const nightLikeDesktop = useUiStore((s) => s.nightLikeDesktopInBrowser)
  const setNightLikeDesktop = useUiStore((s) => s.setNightLikeDesktopInBrowser)
  const dayLikeDesktop = useUiStore((s) => s.dayLikeDesktopInBrowser)
  const setDayLikeDesktop = useUiStore((s) => s.setDayLikeDesktopInBrowser)
  const setQuickCoInBrowser = useUiStore((s) => s.setQuickCoInBrowser)
  // window.confirm はインストール済みPWAの環境で動かないことがあるため、
  // 画面内の二段階確認（もう一度押すと実行）に置き換える。
  const [confirmingReset, setConfirmingReset] = useState(false)

  return (
    <div className="screen">
      <section className="card">
        <h2>画面の配色</h2>
        <div className="row">
          {THEME_OPTIONS.map((o) => (
            <label key={o.value} className="row" style={{ margin: 0, flexDirection: 'row' }}>
              <input type="radio" name="theme" checked={theme === o.value} onChange={() => setTheme(o.value)} />
              {o.label}
            </label>
          ))}
        </div>
        <HelpNote id="config-theme" label="説明">この端末だけの設定です（ゲームの記録とは別に保存され、リセットや新規ゲームでも変わりません）。</HelpNote>
      </section>

      {!hideFlickLayout && <FlickLayoutSettings />}

      <section className="card">
        <h2>ゲーム設定</h2>
        <label>
          ルールメモ
          <input value={game.meta.ruleNote} onChange={(e) => updateMeta({ ruleNote: e.target.value })} />
        </label>
        <label>
          自由メモ
          <textarea value={game.meta.memo} onChange={(e) => updateMeta({ memo: e.target.value })} />
        </label>
        <div className="row" style={{ alignItems: 'center' }}>
          <span>通常投票でのAIの投票の順番</span>
          {(
            [
              { value: 'autonomous', label: '自律（状況で決める）' },
              { value: 'central', label: '中央固定' },
            ] as const
          ).map((o) => (
            <label key={o.value} className="row" style={{ margin: 0, flexDirection: 'row' }}>
              <input
                type="radio"
                name="aiVoteTiming"
                checked={(game.meta.aiVoteTiming ?? 'autonomous') === o.value}
                onChange={() => updateMeta({ aiVoteTiming: o.value })}
              />
              {o.label}
            </label>
          ))}
        </div>
        <HelpNote id="config-ai-vote-timing" label="説明">
          自律：AIごとに、投票先が決まっている村人陣営は早め、人狼・狂人は票の流れを見て遅め、決め手がなければランダムな番に投票します。
          順番は発表せず、その番になると「AI〇〇が投票します」と出ます。中央固定：AIは投票者の真ん中の順番にまとめて投票します（下の初期値を使用）。
        </HelpNote>
        {(game.meta.aiVoteTiming ?? 'autonomous') === 'central' && (
        <>
        <label>
          通常投票のAI中央投票順（初期値）
          <WheelField
            value={game.meta.defaultAiOrder}
            options={AI_ORDER_OPTIONS}
            unit="番目"
            title="AI中央投票順"
            onCommit={(v) => updateMeta({ defaultAiOrder: v })}
            fallback={
              <NumberInput
                key={game.meta.defaultAiOrder ?? ''}
                value={game.meta.defaultAiOrder}
                min={1}
                max={14}
                allowEmpty
                onCommit={(v) => updateMeta({ defaultAiOrder: v })}
              />
            }
          />
        </label>
        <HelpNote id="config-ai-order" label="説明">投票ラウンド開始時にAI中央投票順の初期値として入力済みの状態にします。ラウンドごとに変更も可能です。</HelpNote>
        </>
        )}
        <label>
          昼フェイズの議論タイマー（カウントダウン・分）
          <TimerMinutesField minutes={Math.round(game.dayTimer.durationMs / 60000)} onCommit={setDayTimerMinutes} />
        </label>
        <HelpNote id="config-timer" label="説明">昼フェイズ画面でも同じ設定を変更できます。タッチパネルで操作しているときは、数字をタップすると選択画面が開き、上下にスライドして選べます（数字の設定はすべて同じ操作です）。</HelpNote>
        <label className="row" style={{ alignItems: 'center' }}>
          <span>人狼／人間の表示方法（人狼・人間 ⇔ 黒・白）</span>
          <span className="toggle-with-labels">
            人狼・人間
            <span className="toggle-switch">
              <input
                type="checkbox"
                checked={game.meta.resultLabelStyle === 'black-white'}
                onChange={(e) => updateMeta({ resultLabelStyle: e.target.checked ? 'black-white' : 'wolf-human' })}
              />
              <span className="toggle-slider" />
            </span>
            黒・白
          </span>
        </label>
        <label className="row" style={{ alignItems: 'center' }}>
          <span>昼のCO操作をデスクトップ版のクイックCOにする（試用：名前を押したままずらして離す）</span>
          <span className="toggle-with-labels">
            ドラッグ
            <span className="toggle-switch">
              <input type="checkbox" checked={quickCoInBrowser} onChange={(e) => setQuickCoInBrowser(e.target.checked)} />
              <span className="toggle-slider" />
            </span>
            クイックCO
          </span>
        </label>
        <label className="row" style={{ alignItems: 'center' }}>
          <span>昼の画面をデスクトップ版に合わせる（試用：席順のCOボードとクイックCO、役職CO・結果の履歴・備考の欄をドラッグで並べ替え）</span>
          <span className="toggle-with-labels">
            従来
            <span className="toggle-switch">
              <input type="checkbox" checked={dayLikeDesktop} onChange={(e) => setDayLikeDesktop(e.target.checked)} />
              <span className="toggle-slider" />
            </span>
            デスクトップ版
          </span>
        </label>        <label className="row" style={{ alignItems: 'center' }}>
          <span>投票タブをデスクトップ版の投票ボードにする（試用：「投票」を右の名簿の投票先へドラッグ。遺言もボードで記録）</span>
          <span className="toggle-with-labels">
            従来
            <span className="toggle-switch">
              <input type="checkbox" checked={voteBoardInBrowser} onChange={(e) => setVoteBoardInBrowser(e.target.checked)} />
              <span className="toggle-slider" />
            </span>
            投票ボード
          </span>
        </label>
        <label className="row" style={{ alignItems: 'center' }}>
          <span>夜の画面をデスクトップ版に合わせる（試用：1人1行の参加者一覧と、予言・霊媒結果の表）</span>
          <span className="toggle-with-labels">
            従来
            <span className="toggle-switch">
              <input type="checkbox" checked={nightLikeDesktop} onChange={(e) => setNightLikeDesktop(e.target.checked)} />
              <span className="toggle-slider" />
            </span>
            デスクトップ版
          </span>
        </label>
        <label className="row" style={{ alignItems: 'center' }}>
          <span>妖狐を人間の人数に数えるか（15人村・人狼陣営の勝利条件）</span>
          <span className="toggle-with-labels">
            数えない
            <span className="toggle-switch">
              <input
                type="checkbox"
                checked={game.meta.foxCountsAsHuman !== false}
                onChange={(e) => updateMeta({ foxCountsAsHuman: e.target.checked })}
              />
              <span className="toggle-slider" />
            </span>
            数える
          </span>
        </label>
        <HelpNote id="config-fox" label="説明">
          人狼陣営の勝利条件「生存人狼数 ≧ 人間数」の人間数に、妖狐を含めるかどうかの設定です（15人村のみ有効）。
          妖狐が生き残っている間に勝敗が決まった場合は、どちらの設定でも妖狐の勝ちです。
        </HelpNote>
        <label className="row" style={{ alignItems: 'center' }}>
          <span>初日白（予言者への通知対象）の決め方</span>
          <span className="toggle-with-labels">
            自動抽選
            <span className="toggle-switch">
              <input
                type="checkbox"
                checked={game.meta.day1WhiteNoticeMode === 'manual'}
                onChange={(e) => updateMeta({ day1WhiteNoticeMode: e.target.checked ? 'manual' : 'auto' })}
              />
              <span className="toggle-slider" />
            </span>
            手動選択
          </span>
        </label>
        <HelpNote id="config-day1-white" label="説明">
          自動抽選：人狼全員（15人村は妖狐も）と予言者本人の登録が揃った時点で、システムが人狼・妖狐・予言者以外から自動で1人抽選します。
          手動選択：GMが「実役職の割り振り」画面で対象を直接選びます（自動抽選は行いません）。
        </HelpNote>
      </section>

      <section className="card">
        <h2>役職名の設定（同義語をこのツール内で統一表示）</h2>
        <div className="role-name-row">
          {(Object.keys(DEFAULT_ROLE_NAMES) as RoleKey[]).map((role) => (
            <label key={role}>
              {DEFAULT_ROLE_NAMES[role]}の表示名
              <input value={game.meta.roleNames[role]} onChange={(e) => setRoleName(role, e.target.value)} />
            </label>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>開発用</h2>
        <label className="row" style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={showVoiceLab} onChange={(e) => setShowVoiceLab(e.target.checked)} />
          音声入力の試作（声の聞き分けのテスト）のタブを表示する
        </label>
        <HelpNote id="config-voice-lab" label="説明">試作中の機能です。会議用マイクで声を登録し、発言者を声で聞き分けられるかを確かめます。</HelpNote>
      </section>

      <section className="card">
        <h2>登録のリセット</h2>
        <HelpNote id="config-reset" label="説明">表示名（参加者の名前）・参加人数とこの画面の設定（表示方法・役職名・ルールメモ・タイマーなど）を残し、役職・AI設定・自由メモ・進行状況などの記録を初期化します。</HelpNote>
        {!confirmingReset ? (
          <button onClick={() => setConfirmingReset(true)}>参加者の名前以外をリセット</button>
        ) : (
          <div className="row">
            <span className="hint error">本当にリセットしますか？（役職・進行中の記録は失われます）</span>
            <button
              onClick={() => {
                resetKeepingNames()
                setConfirmingReset(false)
              }}
            >
              はい、リセットする
            </button>
            <button onClick={() => setConfirmingReset(false)}>キャンセル</button>
          </div>
        )}
      </section>
    </div>
  )
}
