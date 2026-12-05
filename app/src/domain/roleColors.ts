import type { RoleKey } from './types'

// 役職ごとの表示色。RoleBoard・DayScreenの両方で色分けを揃えるために共有する。
export const ROLE_COLORS: Record<RoleKey, string> = {
  wolf: '#c0392b',
  madman: '#8e44ad',
  seer: '#2980b9',
  medium: '#16a085',
  // 狩人は村人陣営なので、赤系を避けて緑にする（妖狐の山吹色とも離す）。
  bodyguard: '#5fa02f',
  // 妖狐（第三陣営）は山吹色。
  fox: '#f8b500',
  villager: '#546e7a',
}
