// クイックCOシステム（フリック入力式のCOメニュー）で、8方向それぞれに何を置くか（設定で変更できる）。
import type { FlickDir } from '../components/flickDirection'
import type { RoleKey } from './types'

// 置けるもの：COする役職、撤回、誤記取消。null は何も置かない。
export type FlickCoAction = Exclude<RoleKey, 'fox'> | 'retract' | 'erase'
export type FlickCoLayout = Record<FlickDir, FlickCoAction | null>

export const FLICK_DIRS: FlickDir[] = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se']

export const FLICK_DIR_LABELS: Record<FlickDir, string> = {
  nw: '左上',
  n: '上',
  ne: '右上',
  w: '左',
  e: '右',
  sw: '左下',
  s: '下',
  se: '右下',
}

export const FLICK_CO_ACTIONS: FlickCoAction[] = ['wolf', 'madman', 'seer', 'medium', 'bodyguard', 'villager', 'retract', 'erase']

// 初期配置：よく使う予言者・霊媒師・狩人・村人を上下左右に置く。
export const DEFAULT_FLICK_CO_LAYOUT: FlickCoLayout = {
  nw: 'wolf',
  n: 'seer',
  ne: 'madman',
  w: 'villager',
  e: 'medium',
  sw: 'retract',
  s: 'bodyguard',
  se: 'erase',
}

// dir に action を置く。同じものがほかの方向にあれば、その方向には dir に元々あったものを移す（入れ替え）。
export function assignFlickAction(layout: FlickCoLayout, dir: FlickDir, action: FlickCoAction | null): FlickCoLayout {
  const next = { ...layout }
  const previous = next[dir]
  if (action !== null) {
    for (const d of FLICK_DIRS) {
      if (d !== dir && next[d] === action) next[d] = previous
    }
  }
  next[dir] = action
  return next
}

// 保存データが古い・壊れているときに備え、足りない方向は初期配置で補い、知らない値は外す。
export function normalizeFlickLayout(layout: Partial<Record<string, unknown>> | null | undefined): FlickCoLayout {
  const result = { ...DEFAULT_FLICK_CO_LAYOUT }
  if (!layout) return result
  for (const d of FLICK_DIRS) {
    if (!(d in layout)) continue
    const v = layout[d]
    result[d] = v === null ? null : FLICK_CO_ACTIONS.includes(v as FlickCoAction) ? (v as FlickCoAction) : result[d]
  }
  return result
}
