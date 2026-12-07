import { useMemo, useState } from 'react'
import { backend, useTrainerStore } from '../store'
import { PHASE_LABELS, ROLE_COLORS, ROLE_LABELS, SPEECH_LABELS, type Phase, type SpeechKind } from '../domain/types'

type View = 'player' | 'gm'

export default function LogScreen() {
  // 学習中は新しい対戦が増えるので、更新のたびに読み直す。
  useTrainerStore((s) => s.snapshot.totalGames)
  const matches = backend.listMatches()
  const [selected, setSelected] = useState<string>(matches[0]?.id ?? '')
  const [view, setView] = useState<View>('player')
  const [phase, setPhase] = useState<Phase | 'all'>('all')
  const [kind, setKind] = useState<SpeechKind | 'all'>('all')
  const match = useMemo(() => (selected ? backend.getMatch(selected) : null), [selected])

  // 参加者の目線では、人狼だけが見られる発言（夜の相談）を出さない。
  const lines = match?.lines.filter((l) => (view === 'gm' || !l.secret) && (phase === 'all' || l.phase === phase) && (kind === 'all' || l.kind === kind)) ?? []
  const groups: { key: string; title: string; items: typeof lines }[] = []
  for (const l of lines) {
    const key = `${l.day}-${l.phase}`
    let g = groups[groups.length - 1]
    if (!g || g.key !== key) {
      g = { key, title: `${l.day}日目 ${PHASE_LABELS[l.phase]}`, items: [] }
      groups.push(g)
    }
    g.items.push(l)
  }

  return (
    <div className="screen log-screen">
      <aside className="card match-list">
        <h2>対戦</h2>
        {matches.map((m) => (
          <button key={m.id} className={m.id === selected ? 'match-item active' : 'match-item'} onClick={() => setSelected(m.id)}>
            <span>#{m.seed}</span>
            <span className={m.winner === 'village' ? 'win-village' : 'win-wolf'}>{m.winner === 'village' ? '村人勝ち' : m.winner === 'wolf' ? '人狼勝ち' : '引き分け'}</span>
          </button>
        ))}
      </aside>
      <section className="card chat-pane">
        <div className="filter-row">
          <label>見え方
            <select value={view} onChange={(e) => setView(e.target.value as View)}>
              <option value="player">参加者の目線（役職と夜の相談は伏せる）</option>
              <option value="gm">GMの目線（役職を見せる）</option>
            </select>
          </label>
          <label>場面
            <select value={phase} onChange={(e) => setPhase(e.target.value as Phase | 'all')}>
              <option value="all">すべて</option>
              {(Object.keys(PHASE_LABELS) as Phase[]).map((p) => <option key={p} value={p}>{PHASE_LABELS[p]}</option>)}
            </select>
          </label>
          <label>発言の型
            <select value={kind} onChange={(e) => setKind(e.target.value as SpeechKind | 'all')}>
              <option value="all">すべて</option>
              {(Object.keys(SPEECH_LABELS) as SpeechKind[]).map((k) => <option key={k} value={k}>{SPEECH_LABELS[k]}</option>)}
            </select>
          </label>
        </div>
        {match && view === 'gm' && (
          <div className="roster">
            {match.players.map((p) => (
              <span key={p.id} className="roster-item" style={{ borderColor: ROLE_COLORS[p.role] }}>
                {p.name}<small>{ROLE_LABELS[p.role]}{p.fakeRole ? `（${ROLE_LABELS[p.fakeRole]}騙り）` : ''}</small>
              </span>
            ))}
          </div>
        )}
        <div className="chat">
          {!match && <p className="muted">対戦を選んでください。</p>}
          {groups.map((g) => (
            <div key={g.key}>
              <div className="chat-divider">{g.title}</div>
              {g.items.map((l) => {
                const p = l.speakerId === null ? null : match!.players[l.speakerId]
                return (
                  <div key={l.id} className={p ? 'bubble' : 'bubble system'}>
                    {p && (
                      <div className="bubble-name" style={view === 'gm' ? { color: ROLE_COLORS[p.role] } : undefined}>
                        {p.name}{view === 'gm' && <small> {ROLE_LABELS[p.role]}</small>}
                      </div>
                    )}
                    <div className="bubble-text">{l.text}</div>
                    <div className="bubble-meta">{SPEECH_LABELS[l.kind]}{l.round ? `・${l.round}巡目` : ''}</div>
                  </div>
                )
              })}
            </div>
          ))}
          {match && lines.length === 0 && <p className="muted">条件に合う発言がありません。</p>}
        </div>
      </section>
    </div>
  )
}
