// スマートフォンで、押して動かす操作（投票のドラッグ・クイックCO・結果の丸）と画面のスクロールを両立させるための補助。
// 対象の要素は CSS で touch-action: pan-y にしておき、スクロールを止めるかどうかは指の動きを見て決める。

/** 指で押したままにして操作を始めるまでの時間（ミリ秒）。 */
export const TOUCH_HOLD_MS = 250
/** これより大きく動いたら、押したままではなくスクロールとみなす（px）。 */
const MOVE_SLOP_PX = 10

/**
 * テキストの範囲選択と、長押しのメニュー（コピー等）を出さないようにする。戻すための関数を返す。
 * スマートフォンで名前を押し続けたときに、文字が選択されてしまうのを防ぐ。
 */
export function suppressTextSelection(): () => void {
  const prevent = (ev: Event) => ev.preventDefault()
  document.getSelection()?.removeAllRanges()
  document.documentElement.classList.add('no-text-select')
  document.addEventListener('selectstart', prevent)
  document.addEventListener('contextmenu', prevent)
  return () => {
    document.documentElement.classList.remove('no-text-select')
    document.removeEventListener('selectstart', prevent)
    document.removeEventListener('contextmenu', prevent)
  }
}

/** 指を離すまで、画面のスクロールとテキストの範囲選択を止める。 */
function blockScrollUntilRelease(): void {
  const restoreSelection = suppressTextSelection()
  const prevent = (ev: TouchEvent) => {
    if (ev.cancelable) ev.preventDefault()
  }
  const done = () => {
    restoreSelection()
    window.removeEventListener('touchmove', prevent)
    window.removeEventListener('touchend', done)
    window.removeEventListener('touchcancel', done)
  }
  window.addEventListener('touchmove', prevent, { passive: false })
  window.addEventListener('touchend', done)
  window.addEventListener('touchcancel', done)
}

/**
 * マウスならすぐに、指なら少し押したままにしてから start を呼ぶ。
 * 押したままにする前に指が動いたら何もしない（そのままスクロールになる）。
 * 方向のあるメニュー（上下にも動かす）や、上下の行へ運ぶ操作に使う。
 */
export function startAfterHold(e: React.PointerEvent, start: (x: number, y: number) => void): void {
  if (e.pointerType !== 'touch') {
    start(e.clientX, e.clientY)
    return
  }
  const id = e.pointerId
  const x0 = e.clientX
  const y0 = e.clientY
  let x = x0
  let y = y0
  const cleanup = () => {
    window.clearTimeout(timer)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    x = ev.clientX
    y = ev.clientY
    if (Math.hypot(x - x0, y - y0) > MOVE_SLOP_PX) cleanup()
  }
  const stop = (ev: PointerEvent) => {
    if (ev.pointerId === id) cleanup()
  }
  const timer = window.setTimeout(() => {
    cleanup()
    blockScrollUntilRelease()
    // 押したままになったことを指に伝える（対応している端末だけ）。
    navigator.vibrate?.(10)
    start(x, y)
  }, TOUCH_HOLD_MS)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

/**
 * 指で押してすぐ動かす操作のために、最初の動きの向きでスクロールかどうかを決める。
 * 横向きに動き始めたら、指を離すまでスクロールを止める（操作を続ける）。
 * 縦向きならスクロールに任せる（ブラウザーが pointercancel を出すので、操作側はそこで取りやめる）。
 */
export function lockScrollIfHorizontal(e: React.PointerEvent): void {
  if (e.pointerType !== 'touch') return
  // 押した位置から、最初にどちらへ動いたかを見る。
  const x0 = e.clientX
  const y0 = e.clientY
  let decided = false
  const first = (ev: TouchEvent) => {
    const t = ev.touches[0]
    if (!t) return
    if (decided) {
      if (ev.cancelable) ev.preventDefault()
      return
    }
    const dx = Math.abs(t.clientX - x0)
    const dy = Math.abs(t.clientY - y0)
    // まだ動いていなければ、次の動きで決める（ここで止めると、縦の場合もスクロールできなくなる）。
    if (dx === 0 && dy === 0) return
    if (dx >= dy) {
      decided = true
      if (ev.cancelable) ev.preventDefault()
    } else {
      done()
    }
  }
  const done = () => {
    window.removeEventListener('touchmove', first)
    window.removeEventListener('touchend', done)
    window.removeEventListener('touchcancel', done)
  }
  window.addEventListener('touchmove', first, { passive: false })
  window.addEventListener('touchend', done)
  window.addEventListener('touchcancel', done)
}
