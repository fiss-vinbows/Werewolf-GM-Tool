import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { numberOptions, type WheelOption } from './wheelOptions'

const ITEM_HEIGHT = 34 // ドラムの1行の高さ（px）
const VISIBLE_ROWS = 5 // 見えている行数（中央の行が選択中）

// タッチパネルで操作しているか。主な入力がタッチの端末を初期値にし、
// その後は実際に触った入力（指かマウスか）に合わせて切り替える（タッチ対応ノートPCなど向け）。
// タブを移っても判定が初期値に戻らないよう、アプリ全体で1つの値を共有する。
let touchMode = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
const touchListeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      const next = e.pointerType === 'touch' ? true : e.pointerType === 'mouse' ? false : touchMode
      if (next === touchMode) return
      touchMode = next
      touchListeners.forEach((fn) => fn())
    },
    { capture: true },
  )
}

function useTouchMode(): boolean {
  return useSyncExternalStore(
    (fn) => {
      touchListeners.add(fn)
      return () => touchListeners.delete(fn)
    },
    () => touchMode,
  )
}

type WheelFieldProps = {
  value: number | null
  options: WheelOption[]
  onCommit: (value: number | null) => void
  unit?: string // 数字の後ろに付ける単位（分・人・戦など）
  title?: string // 選択画面の見出し
  fallback: ReactNode // マウス・キーボード操作時に表示する従来の入力欄
  // 数字の表示の代わりに出す中身と見た目（議論タイマーの残り時間の表示を、そのまま設定のボタンにするときに使う）。
  display?: ReactNode
  displayClassName?: string
  displayTitle?: string
  disabled?: boolean
}

// 数字の設定欄。タッチ操作のときは設定された数字だけを表示し、タップすると
// iPhoneのアラーム設定のように上下にスライド（回転）して選ぶ画面を開く。
// マウス・キーボードのときは fallback（従来の入力欄）をそのまま表示する。
export function WheelField(props: WheelFieldProps) {
  const touch = useTouchMode()
  return touch ? <WheelPicker {...props} /> : <>{props.fallback}</>
}

function indexOfValue(options: WheelOption[], value: number | null): number {
  const i = options.findIndex((o) => o.value === value)
  return i >= 0 ? i : 0
}

function WheelPicker({ value, options, onCommit, unit = '', title = '数字を選ぶ', display, displayClassName, displayTitle, disabled }: WheelFieldProps) {
  const current = indexOfValue(options, value)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(current)
  const currentLabel = options[current]?.label ?? ''

  // 選択画面を開いている間は後ろのページを固定する（iPhoneではドラムを回すと
  // ページ全体まで一緒にスクロールしてしまうため）。閉じたら元の位置に戻す。
  useEffect(() => {
    if (!open) return
    const y = window.scrollY
    const body = document.body.style
    const saved = { position: body.position, top: body.top, left: body.left, right: body.right, overflow: body.overflow }
    Object.assign(body, { position: 'fixed', top: `-${y}px`, left: '0', right: '0', overflow: 'hidden' })
    return () => {
      Object.assign(body, saved)
      window.scrollTo(0, y)
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        className={displayClassName ?? 'wheel-display'}
        title={displayTitle}
        disabled={disabled}
        onClick={(e) => {
          // label の中に置かれても、ほかの要素へクリックが伝わらないようにする。
          e.preventDefault()
          setDraft(current)
          setOpen(true)
        }}
      >
        {display ?? (
          <>
            {currentLabel}
            {options[current]?.value != null && unit}
          </>
        )}
      </button>
      {/* 選択画面は body 直下に出す（label の中に置くと、画面内のタップが数字表示のボタンへ伝わるため）。 */}
      {open &&
        createPortal(
          <div className="wheel-sheet-backdrop" onClick={() => setOpen(false)}>
            <div className="wheel-sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
              <div className="wheel-sheet-actions">
                <button type="button" onClick={() => setOpen(false)}>
                  キャンセル
                </button>
                <b>{title}</b>
                <button
                  type="button"
                  className="wheel-sheet-ok"
                  onClick={() => {
                    if (draft !== current) onCommit(options[draft].value)
                    setOpen(false)
                  }}
                >
                  決定
                </button>
              </div>
              <Wheel options={options} index={draft} onChange={setDraft} unit={unit} />
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

function Wheel({ options, index, onChange, unit }: { options: WheelOption[]; index: number; onChange: (index: number) => void; unit: string }) {
  const ref = useRef<HTMLDivElement>(null)

  // 開いたときに、今の値の位置までスクロールしておく。
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = index * ITEM_HEIGHT
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleScroll() {
    const el = ref.current
    if (!el) return
    const i = Math.max(0, Math.min(options.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT)))
    if (i !== index) onChange(i)
  }

  return (
    <div className="wheel" style={{ height: ITEM_HEIGHT * VISIBLE_ROWS }}>
      <div className="wheel-band" style={{ top: ITEM_HEIGHT * 2, height: ITEM_HEIGHT }} />
      <div
        ref={ref}
        className="wheel-scroll"
        role="listbox"
        onScroll={handleScroll}
        style={{ paddingTop: ITEM_HEIGHT * 2, paddingBottom: ITEM_HEIGHT * 2 }}
      >
        {options.map((o, i) => (
          <div
            key={o.label}
            role="option"
            aria-selected={i === index}
            className={`wheel-item${i === index ? ' selected' : ''}`}
            style={{ height: ITEM_HEIGHT }}
            onClick={() => ref.current?.scrollTo({ top: i * ITEM_HEIGHT, behavior: 'smooth' })}
          >
            {o.label}
          </div>
        ))}
      </div>
      {unit && <span className="wheel-unit">{unit}</span>}
    </div>
  )
}

// フォーカスを外した時点で確定する数値入力（マウス・キーボード用の従来の入力欄）。
// key に値を渡して使うと、別の画面で値が変わったときに作り直して表示を合わせられる。
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  allowEmpty = false,
}: {
  value: number | null
  onCommit: (value: number | null) => void
  min: number
  max: number
  allowEmpty?: boolean
}) {
  const [text, setText] = useState(value == null ? '' : String(value))
  return (
    <input
      type="number"
      min={min}
      max={max}
      style={{ width: 70 }}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text === '' && allowEmpty) return onCommit(null)
        onCommit(Math.max(min, Math.min(max, Number(text) || min)))
      }}
    />
  )
}

const TIMER_MINUTE_OPTIONS = numberOptions(0, 60)

// 議論タイマーの時間（分）の設定欄。設定画面と昼画面で共通に使う。
export function TimerMinutesField({ minutes, onCommit }: { minutes: number; onCommit: (minutes: number) => void }) {
  return (
    <WheelField
      value={minutes}
      options={TIMER_MINUTE_OPTIONS}
      unit="分"
      title="議論タイマー"
      onCommit={(v) => onCommit(v ?? 0)}
      fallback={<NumberInput key={minutes} value={minutes} min={0} max={60} onCommit={(v) => onCommit(v ?? 0)} />}
    />
  )
}

/**
 * 議論タイマーの残り時間の表示。止まっているときに押すと、持ち時間（分）を変えられる（残り時間設定と兼用）。
 * タッチ操作では上下にスライドして選ぶ画面を開き、マウス操作ではその場で数字を入力する。
 */
export function TimerDisplayField({
  text,
  minutes,
  zero,
  editable,
  onCommit,
}: {
  text: string // 表示する残り時間（例 8:00）
  minutes: number // 今の持ち時間（分）
  zero: boolean // 残り0（赤で示す）
  editable: boolean // 動いている間は変えられない
  onCommit: (minutes: number) => void
}) {
  const touch = useTouchMode()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(String(minutes))
  const className = `timer-display timer-display-button${zero ? ' timer-zero' : ''}`
  const title = editable ? '押すと持ち時間（分）を変えます' : '動いている間は変えられません（一時停止すると変えられます）'
  if (touch) {
    return (
      <WheelPicker
        value={minutes}
        options={TIMER_MINUTE_OPTIONS}
        unit="分"
        title="議論タイマー"
        onCommit={(v) => onCommit(v ?? 0)}
        fallback={null}
        display={text}
        displayClassName={className}
        displayTitle={title}
        disabled={!editable}
      />
    )
  }
  if (editing && editable) {
    const commit = () => {
      setEditing(false)
      if (draft.trim() === '') return
      const v = Math.max(0, Math.min(60, Math.round(Number(draft) || 0)))
      if (v !== minutes) onCommit(v)
    }
    return (
      <span className="timer-display-edit">
        <input
          type="number"
          min={0}
          max={60}
          autoFocus
          value={draft}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              setDraft(String(minutes))
              setEditing(false)
            }
          }}
        />
        分
      </span>
    )
  }
  return (
    <button
      type="button"
      className={className}
      title={title}
      disabled={!editable}
      onClick={() => {
        setDraft(String(minutes))
        setEditing(true)
      }}
    >
      {text}
    </button>
  )
}
