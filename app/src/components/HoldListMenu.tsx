import { useEffect, useRef, useState } from 'react'

// 押しっぱなしの間だけ出る、縦に並んだ選択メニュー（クイックCOシステムと同じ操作）。
//  ・押したまま選びたい行へずらして離す → その行を選ぶ
//  ・選べない行の上・メニューの外で離す／Esc キー → 何も選ばずに閉じる
export type HoldListItem = {
  key: string
  label: string
  // 選べない行（すでに記録済みなど）。表示だけする。
  disabled?: boolean
  onSelect: () => void
}

const MENU_WIDTH = 220

export function HoldListMenu({
  x,
  y,
  title,
  items,
  emptyText,
  onClose,
}: {
  // 押した位置（画面上の座標）。メニューはこの右下に出す。
  x: number
  y: number
  title: string
  items: HoldListItem[]
  // 選択肢がないときに出す文。
  emptyText?: string
  onClose: () => void
}) {
  const [hover, setHover] = useState<string | null>(null)
  // 押している間に記録が増えても、最新の選択肢・閉じる処理を使う。
  const itemsRef = useRef(items)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    itemsRef.current = items
    onCloseRef.current = onClose
  })

  useEffect(() => {
    const resolve = (e: PointerEvent): HoldListItem | undefined => {
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-holditem]') as HTMLElement | null
      const item = itemsRef.current.find((i) => i.key === el?.dataset.holditem)
      return item && !item.disabled ? item : undefined
    }
    const move = (e: PointerEvent) => setHover(resolve(e)?.key ?? null)
    const up = (e: PointerEvent) => {
      const item = resolve(e)
      onCloseRef.current()
      item?.onSelect()
    }
    const cancel = () => onCloseRef.current()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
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
  }, [])

  // 押した位置のすぐ右下に出す（押した指・マウスの下にはかぶせない）。画面の端では内側に寄せる。
  const height = 34 + Math.max(1, items.length) * 32
  const left = Math.min(x + 12, window.innerWidth - MENU_WIDTH - 4)
  const top = Math.min(y - 12, window.innerHeight - height - 4)

  return (
    <div className="hold-menu" style={{ left, top, width: MENU_WIDTH }} role="menu">
      <div className="hold-menu-title">{title}</div>
      {items.map((item) => (
        <div
          key={item.key}
          role="menuitem"
          aria-disabled={item.disabled}
          data-holditem={item.key}
          className={`hold-menu-item${item.disabled ? ' disabled' : ''}${hover === item.key ? ' hover' : ''}`}
        >
          {item.label}
        </div>
      ))}
      {items.length === 0 && <div className="hold-menu-empty">{emptyText ?? '選べるものがありません'}</div>}
    </div>
  )
}
