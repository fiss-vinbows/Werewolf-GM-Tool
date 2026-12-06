import { useUiStore } from '../store/uiStore'
import { useGameStore } from '../store/gameStore'
import { ROLE_COLORS } from '../domain/roleColors'
import { HelpNote } from './HelpNote'
import { DEFAULT_ROLE_NAMES } from '../domain/types'
import {
  DEFAULT_FLICK_CO_LAYOUT,
  FLICK_CO_ACTIONS,
  FLICK_DIRS,
  FLICK_DIR_LABELS,
  assignFlickAction,
  type FlickCoAction,
} from '../domain/flickLayout'
import type { FlickDir } from './flickDirection'

// 3×3のマス目での位置（列, 行）。中央はプレイヤー名なので選べない。
const CELL_POS: Record<FlickDir, [number, number]> = {
  nw: [1, 1],
  n: [2, 1],
  ne: [3, 1],
  w: [1, 2],
  e: [3, 2],
  sw: [1, 3],
  s: [2, 3],
  se: [3, 3],
}

const EDIT_COLOR = '#7f8c8d'

// 設定画面：クイックCOシステム（フリック入力式のCOメニュー）で、8方向それぞれに何を置くかを選ぶ。
// ほかの方向にあるものを選ぶと、2つの方向の中身が入れ替わる（同じものが2か所に並ばない）。
export function FlickLayoutSettings() {
  const layout = useUiStore((s) => s.flickCoLayout)
  const setLayout = useUiStore((s) => s.setFlickCoLayout)
  const roleNames = useGameStore((s) => s.game.meta.roleNames)

  const label = (a: FlickCoAction) => (a === 'retract' ? '撤回' : a === 'erase' ? '誤記取消' : (roleNames[a] ?? DEFAULT_ROLE_NAMES[a]))
  const color = (a: FlickCoAction | null) => (a === null ? 'transparent' : a === 'retract' || a === 'erase' ? EDIT_COLOR : ROLE_COLORS[a])
  const isDefault = FLICK_DIRS.every((d) => layout[d] === DEFAULT_FLICK_CO_LAYOUT[d])

  return (
    <section className="card">
      <h2>クイックCOの配置</h2>
      <HelpNote id="config-flick-layout" label="説明">
        クイックCOは、昼にプレイヤーの名前を押したままにすると出るメニューです。押したまま方向へずらして離すと、その方向の内容を記録します（離すと必ず閉じます）。
        ここでは8方向それぞれに何を置くかを選びます。ほかの方向にあるものを選ぶと、2つの方向の中身が入れ替わります。
        撤回・誤記取消は、その人がCOしているときだけ表示されます。人狼・狂人のCOは使う場面が限られるので、メニューでは小さく表示されます。
      </HelpNote>
      <div className="flick-settings-grid">
        <div className="flick-settings-center" style={{ gridColumn: 2, gridRow: 2 }}>
          プレイヤー名
        </div>
        {FLICK_DIRS.map((dir) => (
          <label
            key={dir}
            className="flick-settings-cell"
            style={{ gridColumn: CELL_POS[dir][0], gridRow: CELL_POS[dir][1], borderColor: color(layout[dir]) }}
          >
            <span className="flick-settings-dir">{FLICK_DIR_LABELS[dir]}</span>
            <select
              value={layout[dir] ?? ''}
              onChange={(e) => setLayout(assignFlickAction(layout, dir, e.target.value === '' ? null : (e.target.value as FlickCoAction)))}
            >
              <option value="">（なし）</option>
              {FLICK_CO_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {label(a)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <button disabled={isDefault} onClick={() => setLayout(DEFAULT_FLICK_CO_LAYOUT)}>
        初期配置に戻す
      </button>
    </section>
  )
}
