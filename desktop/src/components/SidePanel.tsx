import { useEffect, useMemo, useRef, useState } from 'react'
import { useGameStore } from '@app/store/gameStore'
import { AiLogScreen } from '@app/components/AiLogScreen'
import { HistoryScreen } from '@app/components/HistoryScreen'
import { buildTimeline } from '../timeline'

type SideTab = 'timeline' | 'ailog' | 'history'

const SIDE_TABS: { key: SideTab; label: string }[] = [
  { key: 'timeline', label: '記録' },
  { key: 'ailog', label: 'AI記録' },
  { key: 'history', label: '訂正' },
]

// 右の欄：時系列の記録・AIの判断理由・誤記訂正を切り替えて表示する。
export function SidePanel() {
  const [selected, setTab] = useState<SideTab>('timeline')
  // プレイヤー目線の記録モードではAIプレイヤーを使わないので、AI記録の欄は出さない。
  const viewpoint = useGameStore((s) => !!s.game.meta.viewpoint)
  const tabs = viewpoint ? SIDE_TABS.filter((t) => t.key !== 'ailog') : SIDE_TABS
  const tab = tabs.some((t) => t.key === selected) ? selected : 'timeline'
  return (
    <aside className="dt-panel dt-side">
      <nav className="dt-subtabs">
        {tabs.map((t) => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </nav>
      <div className="dt-side-body">
        {tab === 'timeline' && <Timeline />}
        {tab === 'ailog' && <AiLogScreen />}
        {tab === 'history' && <HistoryScreen />}
      </div>
    </aside>
  )
}

function Timeline() {
  const game = useGameStore((s) => s.game)
  const entries = useMemo(() => buildTimeline(game), [game])
  const endRef = useRef<HTMLDivElement>(null)

  // 新しい記録が増えたら一番下（最新）を見せる。
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [entries.length])

  if (entries.length === 0) return <p className="hint">まだ記録はありません。</p>

  const days = [...new Set(entries.map((e) => e.day))]
  return (
    <div className="dt-timeline">
      {days.map((day) => (
        <section key={day}>
          <h3>{day}日目</h3>
          <ul>
            {entries
              .filter((e) => e.day === day)
              .map((e, i) => (
                <li key={i} className={`dt-tl dt-tl-${e.kind}${e.inactive ? ' dt-tl-inactive' : ''}`}>
                  {e.text}
                </li>
              ))}
          </ul>
        </section>
      ))}
      <div ref={endRef} />
    </div>
  )
}
