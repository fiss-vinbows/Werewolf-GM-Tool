import { useDesktopUiStore, PLAYER_PANEL_WIDTH } from '../desktopUiStore'

// 参加者欄と中央の欄の間のつまみ。左右にドラッグすると参加者欄の幅が変わる。ダブルクリックで元の幅に戻す。
// minWidth：今の画面で参加者欄に必要な最小の幅（投票中など）。これより狭くは表示しない。
export function PanelResizer({ minWidth = PLAYER_PANEL_WIDTH.min }: { minWidth?: number }) {
  const width = useDesktopUiStore((s) => s.playerPanelWidth)
  const setWidth = useDesktopUiStore((s) => s.setPlayerPanelWidth)

  function startDrag(e: React.PointerEvent) {
    e.preventDefault()
    const startX = e.clientX
    // 表示している幅（最小の幅で広げているときはその幅）から動かし始める。
    const startWidth = Math.max(width, minWidth)
    document.body.classList.add('dt-resizing')
    const move = (ev: PointerEvent) => setWidth(Math.max(minWidth, startWidth + ev.clientX - startX))
    const up = () => {
      document.body.classList.remove('dt-resizing')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <div
      className="dt-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={Math.max(width, minWidth)}
      aria-valuemin={minWidth}
      aria-valuemax={PLAYER_PANEL_WIDTH.max}
      title="ドラッグで参加者欄の幅を変える（ダブルクリックで元に戻す）"
      onPointerDown={startDrag}
      onDoubleClick={() => setWidth(PLAYER_PANEL_WIDTH.default)}
    />
  )
}
