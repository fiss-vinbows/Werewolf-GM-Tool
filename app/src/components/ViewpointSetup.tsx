import { useGameStore } from '../store/gameStore'
import { ROLE_COLORS } from '../domain/roleColors'
import { DEFAULT_ROLE_NAMES, roleConfirmOrderFor, roleCountsFor, type RoleKey } from '../domain/types'
import { viewpointSelf, viewpointSetupProblem } from '../domain/viewpoint'
import { ViewpointDay1WhitePicker } from './ViewpointDay1White'

// プレイヤー登録画面（プレイヤー目線の記録モード）：「自分」と自分の役職を選ぶ。人狼なら仲間の人狼も選ぶ。
// ほかの人の役職は分からないので登録しない（domain/viewpoint.ts）。
export function ViewpointSetup({ onRegistered }: { onRegistered?: () => void }) {
  const game = useGameStore((s) => s.game)
  const setViewpointSelf = useGameStore((s) => s.setViewpointSelf)
  const setViewpointRole = useGameStore((s) => s.setViewpointRole)
  const toggleViewpointWolfMate = useGameStore((s) => s.toggleViewpointWolfMate)
  const completeRegistration = useGameStore((s) => s.completeRegistration)

  const roleName = (r: RoleKey) => game.meta.roleNames[r] ?? DEFAULT_ROLE_NAMES[r]
  const self = viewpointSelf(game)
  const roles = [...roleConfirmOrderFor(game.players.length), 'villager' as RoleKey]
  const mateCount = roleCountsFor(game.players.length).wolf - 1
  const problem = viewpointSetupProblem(game)

  return (
    <section className="card">
      <h2>自分と自分の役職</h2>
      <p className="hint">
        プレイヤー目線の記録では、自分の役職だけを登録します（人狼なら仲間の人狼も分かるので選びます）。ほかの人の役職は表示されません。
      </p>

      <h3>自分</h3>
      <div className="chip-row">
        {game.players.map((p) => (
          <button
            key={p.id}
            className={`member-chip${self?.id === p.id ? ' on' : ''}`}
            aria-pressed={self?.id === p.id}
            onClick={() => setViewpointSelf(self?.id === p.id ? null : p.id)}
          >
            {p.displayName}
          </button>
        ))}
      </div>

      {self && (
        <>
          <h3>自分の役職</h3>
          <div className="chip-row">
            {roles.map((r) => (
              <button
                key={r}
                className={`viewpoint-role${self.actualRole === r ? ' on' : ''}`}
                style={{ ['--role-color' as string]: ROLE_COLORS[r] }}
                aria-pressed={self.actualRole === r}
                onClick={() => setViewpointRole(self.actualRole === r ? null : r)}
              >
                {roleName(r)}
              </button>
            ))}
          </div>
        </>
      )}

      {self?.actualRole === 'wolf' && (
        <>
          <h3>
            仲間の{roleName('wolf')}（{mateCount}人）
          </h3>
          <div className="chip-row">
            {game.players
              .filter((p) => p.id !== self.id)
              .map((p) => (
                <button
                  key={p.id}
                  className={`member-chip${p.actualRole === 'wolf' ? ' on' : ''}`}
                  aria-pressed={p.actualRole === 'wolf'}
                  onClick={() => toggleViewpointWolfMate(p.id)}
                >
                  {p.displayName}
                </button>
              ))}
          </div>
        </>
      )}

      {self?.actualRole === 'seer' && (
        <>
          <h3>初日白</h3>
          <p className="hint">GMから伝えられた初日白（人間と分かっている人）を選びます。あとから1日目の昼の画面でも選べます。</p>
          <ViewpointDay1WhitePicker />
        </>
      )}

      <div className="row" style={{ marginTop: 12 }}>
        <button
          disabled={!!problem}
          onClick={() => {
            if (completeRegistration()) onRegistered?.()
          }}
        >
          登録を完了して1日目へ進む
        </button>
        {problem && <span className="hint">{problem}</span>}
      </div>
    </section>
  )
}
