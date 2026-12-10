import { useEffect, useRef, useState } from 'react'
import { flickDirection, flickItemId, pickFlickDir, type FlickDir, type FlickHalf } from './flickDirection'
import { suppressTextSelection } from './touchScroll'

// クイックCOシステムの選択メニュー（スマートフォンのフリック入力のような操作）。
// 押した位置を中心に、周りの8方向に選択肢を出す。
//  ・押したまま選びたい方向へずらして離す → その方向の選択肢を選ぶ
//  ・ずらさずに離す／選択肢のない方向で離す／Esc キー → 何も選ばずに閉じる
// 押しっぱなしの間だけ選べる（離したら必ず閉じる）。うっかりクリックしただけで記録されないようにするため。
//
// tap（設定「2回タップ」）のときは、開いたままにして、選択肢をタップして選ぶ。
// 中央・メニューの外をタップするか Esc キーで、何も選ばずに閉じる。

export type FlickItem = {
  dir: FlickDir
  label: string
  color?: string
  // 特定の状況でしか使わない選択肢（人狼・狂人のCOなど）は小さく表示する。
  small?: boolean
  // 1つの方向に上下2段で置くときの段（人狼・狂人のCO）。それぞれマスの半分の高さで出す。
  half?: FlickHalf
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
  tap = false,
  onClose,
}: {
  // 押した位置（画面上の座標）。メニューはここを中心に出す。
  x: number
  y: number
  centerLabel: string
  items: FlickItem[]
  tap?: boolean
  onClose: () => void
}) {
  const [hover, setHover] = useState<string | null>(null)
  // 押している間に記録が増えても最新の選択肢・閉じる処理を使うよう、描画後に控えておく。
  const itemsRef = useRef(items)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    itemsRef.current = items
    onCloseRef.current = onClose
  })

  // 開いている間は、テキストの範囲選択と長押しのメニューを出さない（スマートフォン）。
  useEffect(() => suppressTextSelection(), [])

  useEffect(() => {
    // 選択肢の上にあればその方向。画面の端でメニューが内側へずれて表示されることがあるため、
    // 見た目の位置を優先し、選択肢の上でなければ押した位置からの向きで決める。
    // ただし小さく表示した選択肢は、表示された範囲に乗せたときだけ選ぶ（pickFlickDir）。
    const resolve = (e: PointerEvent): string | null => {
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-flickid]') as HTMLElement | null
      const over = el?.dataset.flickid ?? null
      return pickFlickDir(over, flickDirection(e.clientX - x, e.clientY - y), itemsRef.current)
    }
    const cancel = () => onCloseRef.current()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    if (tap) {
      window.addEventListener('keydown', key)
      return () => window.removeEventListener('keydown', key)
    }
    const move = (e: PointerEvent) => setHover(resolve(e))
    const up = (e: PointerEvent) => {
      const id = resolve(e)
      const item = id ? itemsRef.current.find((i) => flickItemId(i) === id) : undefined
      onCloseRef.current()
      item?.onSelect()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
    }
  }, [x, y, tap])

  // 画面の端で切れないよう、中心を画面の内側に寄せる。
  const half = CELL * 1.5
  const cx = Math.min(Math.max(x, half + 4), window.innerWidth - half - 4)
  const cy = Math.min(Math.max(y, half + 4), window.innerHeight - half - 4)

  const menu = (
    <div
      className={`flick-menu${tap ? ' flick-menu-tap' : ''}`}
      style={{ left: cx - half, top: cy - half, gridTemplateColumns: `repeat(3, ${CELL}px)`, gridAutoRows: `${CELL}px` }}
      role="menu"
    >
      <div className="flick-center" style={{ gridColumn: 2, gridRow: 2 }} onClick={tap ? onClose : undefined}>
        {centerLabel}
      </div>
      {items.map((item) => (
        <div
          key={flickItemId(item)}
          role="menuitem"
          onClick={
            tap
              ? () => {
                  onClose()
                  item.onSelect()
                }
              : undefined
          }
          data-flickid={flickItemId(item)}
          className={`flick-item${item.half ? ` flick-item-half flick-item-${item.half}` : item.small ? ' flick-item-small' : ''}${
            hover === flickItemId(item) ? ' flick-hover' : ''
          }`}
          style={{ gridColumn: GRID[item.dir][0], gridRow: GRID[item.dir][1], ['--flick-color' as string]: item.color ?? '#6a5acd' }}
        >
          {item.label}
        </div>
      ))}
    </div>
  )
  if (!tap) return menu
  return (
    <>
      <div className="menu-backdrop" onClick={onClose} />
      {menu}
    </>
  )
}
