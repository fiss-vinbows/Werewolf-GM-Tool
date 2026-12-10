import { useState } from 'react'
import { useGameStore } from '../store/gameStore'
import { DEFAULT_ROLE_NAMES, type RoleKey } from '../domain/types'
import { FlickLayoutSettings } from './FlickLayoutSettings'
import { useUiStore, type ThemeMode } from '../store/uiStore'
import { NumberInput, TimerMinutesField, WheelField } from './WheelField'
import { DayTimerPlanSettings } from './DayTimerPlanSettings'
import { LabeledToggle, SettingRow } from './SettingRow'
import { numberOptions } from './wheelOptions'

// AI中央投票順の選択肢（未設定＋1〜14番目）。
const AI_ORDER_OPTIONS = [{ value: null, label: 'なし' }, ...numberOptions(1, 14)]

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '端末に合わせる' },
  { value: 'light', label: 'ライト' },
  { value: 'dark', label: 'ダーク' },
]

const AI_VOTE_TIMING_OPTIONS = [
  { value: 'autonomous', label: '自律' },
  { value: 'central', label: '中央固定' },
] as const

// ゲーム進行とは直接関係のない設定項目（表示・進行のきまり・役職名など）をまとめる。
// 1項目を1行（左に項目名、右に操作）にし、幅があればカードを2列に並べて、無駄な空きを減らす。
// hideFlickLayout：クイックCOの配置設定を別の場所に出すとき（デスクトップ版）は、ここでは表示しない。
// hideBrowserLayout：ブラウザ版の画面の形の切り替え（デスクトップ版に合わせる）を出さない（デスクトップ版）。
export function ConfigScreen({
  hideFlickLayout = false,
  hideBrowserLayout = false,
}: { hideFlickLayout?: boolean; hideBrowserLayout?: boolean } = {}) {
  const game = useGameStore((s) => s.game)
  const updateMeta = useGameStore((s) => s.updateMeta)
  const setRoleName = useGameStore((s) => s.setRoleName)
  const resetKeepingNames = useGameStore((s) => s.resetKeepingNames)
  const setDayTimerMinutes = useGameStore((s) => s.setDayTimerMinutes)
  const theme = useUiStore((s) => s.theme)
  const setTheme = useUiStore((s) => s.setTheme)
  const showVoiceLab = useUiStore((s) => s.showVoiceLab)
  const setShowVoiceLab = useUiStore((s) => s.setShowVoiceLab)
  const quickInputMode = useUiStore((s) => s.quickInputMode)
  const setQuickInputMode = useUiStore((s) => s.setQuickInputMode)
  const voteBoardInBrowser = useUiStore((s) => s.voteBoardInBrowser)
  const setVoteBoardInBrowser = useUiStore((s) => s.setVoteBoardInBrowser)
  const nightLikeDesktop = useUiStore((s) => s.nightLikeDesktopInBrowser)
  const setNightLikeDesktop = useUiStore((s) => s.setNightLikeDesktopInBrowser)
  const dayLikeDesktop = useUiStore((s) => s.dayLikeDesktopInBrowser)
  const setDayLikeDesktop = useUiStore((s) => s.setDayLikeDesktopInBrowser)
  // window.confirm はインストール済みPWAの環境で動かないことがあるため、
  // 画面内の二段階確認（もう一度押すと実行）に置き換える。
  const [confirmingReset, setConfirmingReset] = useState(false)
  const aiVoteTiming = game.meta.aiVoteTiming ?? 'autonomous'

  return (
    <div className="config-screen">
      <section className="card">
        <h2>表示</h2>
        <SettingRow label="画面の配色" helpId="config-theme" help="この端末だけの設定です（ゲームの記録とは別に保存され、リセットや新規ゲームでも変わりません）。">
          <span className="setting-choices">
            {THEME_OPTIONS.map((o) => (
              <label key={o.value} className="setting-choice">
                <input type="radio" name="theme" checked={theme === o.value} onChange={() => setTheme(o.value)} />
                {o.label}
              </label>
            ))}
          </span>
        </SettingRow>
        <SettingRow label="人狼／人間の表記">
          <LabeledToggle
            off="人狼・人間"
            on="黒・白"
            checked={game.meta.resultLabelStyle === 'black-white'}
            onChange={(on) => updateMeta({ resultLabelStyle: on ? 'black-white' : 'wolf-human' })}
          />
        </SettingRow>
        <SettingRow
          label="クイックCO・投票の操作"
          helpId="config-quick-input"
          help="フリック：名前や「投票」を押したまま、選ぶ方向・投票先へずらして離します。2回タップ：名前をタップして出たメニューの役職をタップ、投票は「投票」をタップしてから投票先の行をタップします。結果の白丸・黒丸は、どちらの設定でも押したまま動かします。従来の投票画面は、ドラッグだけです。"
        >
          <LabeledToggle off="フリック" on="2回タップ" checked={quickInputMode === 'tap'} onChange={(on) => setQuickInputMode(on ? 'tap' : 'flick')} />
        </SettingRow>
        {!hideBrowserLayout && (
          <>
            <SettingRow
              label="昼の画面の形"
              helpId="config-day-like-desktop"
              help="標準はデスクトップ版の形です。COボードの行を詰め、役職CO・公表結果の履歴の欄をドラッグで並べ替えられるようにします。"
            >
              <LabeledToggle off="従来" on="デスクトップ版" checked={dayLikeDesktop} onChange={setDayLikeDesktop} />
            </SettingRow>
            <SettingRow
              label="投票の画面の形"
              helpId="config-vote-board"
              help="標準はデスクトップ版と同じ投票ボードです。「投票」と右の名簿の投票先で記録します。遺言のCO・推奨襲撃先もボードのクイックCOで記録します。"
            >
              <LabeledToggle off="従来" on="投票ボード" checked={voteBoardInBrowser} onChange={setVoteBoardInBrowser} />
            </SettingRow>
            <SettingRow
              label="夜の画面をデスクトップ版の形に"
              helpId="config-night-like-desktop"
              help="試用：1人1行の参加者一覧と、予言・霊媒結果の表にします。"
            >
              <LabeledToggle off="従来" on="デスクトップ版" checked={nightLikeDesktop} onChange={setNightLikeDesktop} />
            </SettingRow>
          </>
        )}
      </section>

      <section className="card">
        <h2>進行のきまり</h2>
        <SettingRow
          label="議論タイマー（分）"
          helpId="config-timer"
          help="昼フェイズ画面でも同じ設定を変更できます。タッチパネルで操作しているときは、数字をタップすると選択画面が開き、上下にスライドして選べます（数字の設定はすべて同じ操作です）。"
        >
          <TimerMinutesField minutes={Math.round(game.dayTimer.durationMs / 60000)} onCommit={setDayTimerMinutes} />
        </SettingRow>
        <DayTimerPlanSettings />
        <SettingRow
          label="初日白の決め方"
          helpId="config-day1-white"
          help="自動抽選：人狼全員（15人村は妖狐も）と予言者本人の登録が揃った時点で、システムが人狼・妖狐・予言者以外から自動で1人抽選します。手動選択：GMが「実役職の割り振り」画面で対象を直接選びます（自動抽選は行いません）。"
        >
          <LabeledToggle
            off="自動抽選"
            on="手動選択"
            checked={game.meta.day1WhiteNoticeMode === 'manual'}
            onChange={(on) => updateMeta({ day1WhiteNoticeMode: on ? 'manual' : 'auto' })}
          />
        </SettingRow>
        <SettingRow
          label="AIの投票の順番（通常投票）"
          helpId="config-ai-vote-timing"
          help="自律：AIごとに、投票先が決まっている村人陣営は早め、人狼・狂人は票の流れを見て遅め、決め手がなければランダムな番に投票します。順番は発表せず、その番になると「AI〇〇が投票します」と出ます。中央固定：AIは投票者の真ん中の順番にまとめて投票します（下の初期値を使用）。"
        >
          <span className="setting-choices">
            {AI_VOTE_TIMING_OPTIONS.map((o) => (
              <label key={o.value} className="setting-choice">
                <input type="radio" name="aiVoteTiming" checked={aiVoteTiming === o.value} onChange={() => updateMeta({ aiVoteTiming: o.value })} />
                {o.label}
              </label>
            ))}
          </span>
        </SettingRow>
        {aiVoteTiming === 'central' && (
          <SettingRow
            label="AI中央投票順（初期値）"
            helpId="config-ai-order"
            help="投票ラウンド開始時にAI中央投票順の初期値として入力済みの状態にします。ラウンドごとに変更も可能です。"
          >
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
          </SettingRow>
        )}
        <SettingRow
          label="妖狐を人間の人数に数える（15人村）"
          helpId="config-fox"
          help="人狼陣営の勝利条件「生存人狼数 ≧ 人間数」の人間数に、妖狐を含めるかどうかの設定です（15人村のみ有効）。妖狐が生き残っている間に勝敗が決まった場合は、どちらの設定でも妖狐の勝ちです。"
        >
          <LabeledToggle
            off="数えない"
            on="数える"
            checked={game.meta.foxCountsAsHuman !== false}
            onChange={(on) => updateMeta({ foxCountsAsHuman: on })}
          />
        </SettingRow>
      </section>

      <section className="card">
        <h2>ルールメモ・役職名</h2>
        <label>
          ルールメモ
          <input value={game.meta.ruleNote} onChange={(e) => updateMeta({ ruleNote: e.target.value })} />
        </label>
        <div className="setting-subhead">役職の表示名（同義語をこのツール内で統一表示）</div>
        <div className="role-name-grid">
          {(Object.keys(DEFAULT_ROLE_NAMES) as RoleKey[]).map((role) => (
            <label key={role}>
              {DEFAULT_ROLE_NAMES[role]}
              <input value={game.meta.roleNames[role]} onChange={(e) => setRoleName(role, e.target.value)} />
            </label>
          ))}
        </div>
      </section>

      {!hideFlickLayout && <FlickLayoutSettings />}

      <section className="card">
        <h2>その他</h2>
        <SettingRow
          label="音声入力の試作のタブ（開発用）"
          helpId="config-voice-lab"
          help="試作中の機能です。会議用マイクで声を登録し、発言者を声で聞き分けられるかを確かめます。"
        >
          <LabeledToggle off="出さない" on="出す" checked={showVoiceLab} onChange={setShowVoiceLab} />
        </SettingRow>
        <SettingRow
          label="登録のリセット"
          helpId="config-reset"
          help="表示名（参加者の名前）・参加人数とこの画面の設定（表示方法・役職名・ルールメモ・タイマーなど）を残し、役職・AI設定・備考・進行状況などの記録を初期化します。"
        >
          {!confirmingReset ? (
            <button onClick={() => setConfirmingReset(true)}>参加者の名前以外をリセット</button>
          ) : (
            <span className="setting-choices">
              <span className="hint error">本当にリセットしますか？</span>
              <button
                onClick={() => {
                  resetKeepingNames()
                  setConfirmingReset(false)
                }}
              >
                はい、リセットする
              </button>
              <button onClick={() => setConfirmingReset(false)}>キャンセル</button>
            </span>
          )}
        </SettingRow>
      </section>
    </div>
  )
}
