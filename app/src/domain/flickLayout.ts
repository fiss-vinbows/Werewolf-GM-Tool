// クイックCOシステム（フリック入力式のCOメニュー）で、8方向それぞれに何を置くか（設定で変更できる）。
import type { FlickDir } from '../components/flickDirection'
import type { RoleKey } from './types'

// 置けるもの：COする役職、撤回、誤記取消。null は何も置かない。
// 人狼・狂人のCOは使う場面が限られるので、1つの方向に上下2段（それぞれ半分の高さ）でまとめて置く（'evil'）。
export type FlickCoAction = Exclude<RoleKey, 'fox' | 'wolf' | 'madman'> | 'evil' | 'retract' | 'erase'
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

export const FLICK_CO_ACTIONS: FlickCoAction[] = ['evil', 'seer', 'medium', 'bodyguard', 'villager', 'retract', 'erase']

// 初期配置：右利きを想定する。
//  ・右手の指（親指）は、上・左・左上へは動かしやすく、指や手で隠れないので選んだものが見える。
//    ここに、よく使う予言者（上）・霊媒師（左）と、次に使う狩人（左上）を置く。
//  ・村人（左下）・撤回（右上）・誤記取消（右）は、その次に動かしやすい方向に置く。
//  ・右下は指を内側へ曲げる動きで、手の下に隠れるので、うっかり動かしにくい。
//    使う場面が限られ、誤操作を避けたい人狼・狂人（2段。段の上に乗せないと選ばれない）を置く。
//  ・下は空けておき、遺言のときの「推奨襲撃先」などに使う。
export const DEFAULT_FLICK_CO_LAYOUT: FlickCoLayout = {
  nw: 'bodyguard',
  n: 'seer',
  ne: 'retract',
  w: 'medium',
  e: 'erase',
  sw: 'villager',
  s: null,
  se: 'evil',
}

// 左右を入れ替えた配置（左上⇔右上、左⇔右、左下⇔右下。上・下はそのまま）。
const MIRROR_DIR: Record<FlickDir, FlickDir> = { nw: 'ne', n: 'n', ne: 'nw', w: 'e', e: 'w', sw: 'se', s: 's', se: 'sw' }
export function mirrorFlickLayout(layout: FlickCoLayout): FlickCoLayout {
  const next = { ...layout }
  for (const d of FLICK_DIRS) next[MIRROR_DIR[d]] = layout[d]
  return next
}

// 左手で操作する人向けの初期配置：右手向けの初期配置の左右を入れ替えたもの。
// （予言者は上、霊媒師は右、人狼・狂人は左下＝左手の陰に入って動かしにくい方向）
export const LEFT_HANDED_FLICK_CO_LAYOUT: FlickCoLayout = mirrorFlickLayout(DEFAULT_FLICK_CO_LAYOUT)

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
  // 人狼・狂人を別々の方向に置いていた古い配置は、最初に出てきた方向を2段の「人狼／狂人」にし、もう一方は空ける。
  let evilPlaced = false
  const explicit = new Set<FlickDir>()
  for (const d of FLICK_DIRS) {
    if (!(d in layout)) continue
    let v = layout[d]
    if (v === 'wolf' || v === 'madman') v = evilPlaced ? null : 'evil'
    if (v === 'evil') {
      if (evilPlaced) v = null
      evilPlaced = true
    }
    if (v === null || FLICK_CO_ACTIONS.includes(v as FlickCoAction)) {
      result[d] = v as FlickCoAction | null
      explicit.add(d)
    }
  }
  // 保存されていた配置を優先し、補った初期配置と同じものが2か所に並ばないようにする。
  const used = new Set(FLICK_DIRS.filter((d) => explicit.has(d)).map((d) => result[d]))
  for (const d of FLICK_DIRS) {
    if (explicit.has(d)) continue
    const v = result[d]
    if (v === null) continue
    if (used.has(v)) result[d] = null
    else used.add(v)
  }
  return result
}
