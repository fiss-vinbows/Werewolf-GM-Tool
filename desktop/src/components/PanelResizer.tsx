import { useDesktopUiStore, PLAYER_PANEL_WIDTH } from '../desktopUiStore'

// 参加者欄と中央の欄の間のつまみ。左右にドラッグすると参加者欄の幅が変わる。ダブルクリックで元の幅に戻す。
export function PanelResizer() {
  const width = useDesktopUiStore((s) => s.playerPanelWidth)
  const setWidth = useDesktopUiStore((s) => s.setPlayerPanelWidth)

  function startDrag(e: React.PointerEvent) {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = width
    document.body.classList.add('dt-resizing')
    const move = (ev: PointerEvent) => setWidth(startWidth + ev.clientX - startX)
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
      aria-valuenow={width}
      aria-valuemin={PLAYER_PANEL_WIDTH.min}
      aria-valuemax={PLAYER_PANEL_WIDTH.max}
      title="ドラッグで参加者欄の幅を変える（ダブルクリックで元に戻す）"
      onPointerDown={startDrag}
      onDoubleClick={() => setWidth(PLAYER_PANEL_WIDTH.default)}
    />
  )
}
