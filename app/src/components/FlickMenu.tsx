import { useEffect, useRef, useState } from 'react'
import { flickDirection, type FlickDir } from './flickDirection'

// スマートフォンのフリック入力のような選択メニュー。
// 押した位置を中心に、周りの8方向に選択肢を出す。
//  ・押したまま選びたい方向へずらして離す（フリック）→ その方向の選択肢を選ぶ
//  ・ずらさずに離す（クリック・タップ）→ メニューが開いたままになるので、選択肢をクリックして選ぶ
//  ・中央・メニューの外を押す、または Esc キー → 何も選ばずに閉じる

export type FlickItem = {
  dir: FlickDir
  label: string
  color?: string
  onSelect: () => void
}

// 方向ごとの、3×3のマス目の中の位置（列, 行）。
const GRID: Record<FlickDir, [number, number]> = {
  nw: [1, 1],
  n: [2, 1],
  ne: [3, 1],
  w: [1, 2],
  e: [3, 2],
  sw: [1, 3],
  s: [2, 3],
  se: [3, 3],
}

const CELL = 72 // 1マスの大きさ（px）

export function FlickMenu({
  x,
  y,
  centerLabel,
  items,
  onClose,
}: {
  // 押した位置（画面上の座標）。メニューはここを中心に出す。
  x: number
  y: number
  centerLabel: string
  items: FlickItem[]
  onClose: () => void
}) {
  const [hover, setHover] = useState<FlickDir | null>(null)
  // true：押したまま（フリック中）。false：離したあと、クリックで選ぶ状態。
  const [pressing, setPressing] = useState(true)
  const itemsRef = useRef(items)
  itemsRef.current = items

  const pick = (dir: FlickDir | null) => {
    const item = dir ? itemsRef.current.find((i) => i.dir === dir) : undefined
    onClose()
    item?.onSelect()
  }

  // 押したままの間は、指・マウスの動きで方向を決める。
  useEffect(() => {
    if (!pressing) return
    const move = (e: PointerEvent) => setHover(flickDirection(e.clientX - x, e.clientY - y))
    const up = (e: PointerEvent) => {
      const dir = flickDirection(e.clientX - x, e.clientY - y)
      if (dir) pick(dir)
      else {
        setPressing(false)
        setHover(null)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', onClose)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', onClose)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pressing, x, y])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  // 画面の端で切れないよう、中心を画面の内側に寄せる。
  const half = CELL * 1.5
  const cx = Math.min(Math.max(x, half + 4), window.innerWidth - half - 4)
  const cy = Math.min(Math.max(y, half + 4), window.innerHeight - half - 4)

  return (
    <>
      {!pressing && <div className="menu-backdrop" onClick={onClose} />}
      <div
        className={`flick-menu${pressing ? ' flick-pressing' : ''}`}
        style={{ left: cx - half, top: cy - half, gridTemplateColumns: `repeat(3, ${CELL}px)`, gridAutoRows: `${CELL}px` }}
        role="menu"
      >
        <div className="flick-center" style={{ gridColumn: 2, gridRow: 2 }} onClick={onClose} title="閉じる">
          {centerLabel}
        </div>
        {items.map((item) => (
          <button
            key={item.dir}
            role="menuitem"
            className={`flick-item${hover === item.dir ? ' flick-hover' : ''}`}
            style={{ gridColumn: GRID[item.dir][0], gridRow: GRID[item.dir][1], ['--flick-color' as string]: item.color ?? '#6a5acd' }}
            onClick={() => pick(item.dir)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </>
  )
}
