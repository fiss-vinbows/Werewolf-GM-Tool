// 左の参加者一覧の並べ方：番号順（席順）か、実役職の順か。
import { ROLE_LAYOUT_ROWS, type Player, type RoleKey } from '@app/domain/types'

export type PlayerSortMode = 'seat' | 'role'

// 役職の順はCOボードの色分けと同じ（人狼・狂人 → 予言者・霊媒師・狩人 → 妖狐・村人）。役職が未確定の人は最後。
const ROLE_RANK: Record<RoleKey, number> = Object.fromEntries(ROLE_LAYOUT_ROWS.flat().map((r, i) => [r, i])) as Record<RoleKey, number>

export function comparePlayers(mode: PlayerSortMode): (a: Player, b: Player) => number {
  const bySeat = (a: Player, b: Player) => a.registrationOrder - b.registrationOrder
  if (mode === 'seat') return bySeat
  const rank = (p: Player) => (p.actualRole ? ROLE_RANK[p.actualRole] : Number.MAX_SAFE_INTEGER)
  return (a, b) => rank(a) - rank(b) || bySeat(a, b)
}
