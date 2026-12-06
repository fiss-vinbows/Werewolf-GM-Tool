import { useRef, useState, type ReactNode } from 'react'
import { insertIndexAt, moveKey } from './sortOrder'

// 欄（カード）を、右上のつまみ（⠿）のドラッグで自由に並べ替える。
// 並び順そのものは呼び出し側が持つ（表示設定として保存するなど）。
export function SortableSections<K extends string>({
  order,
  sections,
  onReorder,
}: {
  order: K[]
  sections: Record<K, { title: string; node: ReactNode }>
  onReorder: (order: K[]) => void
}) {
  const boxes = useRef(new Map<K, HTMLDivElement>())
  // ドラッグ中の欄と、差し込む位置（並べ替える前の並びで数えた位置）。
  const [drag, setDrag] = useState<{ key: K; insert: number } | null>(null)

  function startDrag(e: React.PointerEvent, key: K) {
    if (e.button !== 0) return
    e.preventDefault()
    // 欄の上下の中央の位置から差し込む位置を決める。スクロールしても合うよう、毎回測り直す
    // （ドラッグ中の目印は枠の影で示すので、欄の位置は動かない）。
    const at = (y: number) =>
      insertIndexAt(
        order.map((k) => {
          const r = boxes.current.get(k)?.getBoundingClientRect()
          return r ? r.top + r.height / 2 : 0
        }),
        y,
      )
    setDrag({ key, insert: at(e.clientY) })
    document.body.classList.add('sorting-sections')

    const move = (ev: PointerEvent) => setDrag((d) => (d ? { ...d, insert: at(ev.clientY) } : d))
    const end = (ev: PointerEvent | null) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key2)
      document.body.classList.remove('sorting-sections')
      setDrag(null)
      if (!ev) return
      const next = moveKey(order, key, at(ev.clientY))
      if (next.join() !== order.join()) onReorder(next)
    }
    const up = (ev: PointerEvent) => end(ev)
    const cancel = () => end(null)
    // Esc で並べ替えをやめる。
    const key2 = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') end(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key2)
  }

  return (
    <>
      {order.map((k, i) => (
        <div
          key={k}
          ref={(el) => {
            if (el) boxes.current.set(k, el)
            else boxes.current.delete(k)
          }}
          className={`sortable-section${drag?.key === k ? ' dragging' : ''}${drag && drag.insert === i ? ' drop-before' : ''}${
            drag && i === order.length - 1 && drag.insert === order.length ? ' drop-after' : ''
          }`}
        >
          <span
            className="sortable-handle"
            role="button"
            aria-label={`「${sections[k].title}」の欄をドラッグして並べ替える`}
            title="ドラッグして欄を並べ替える"
            onPointerDown={(e) => startDrag(e, k)}
          >
            ⠿
          </span>
          {sections[k].node}
        </div>
      ))}
    </>
  )
}
