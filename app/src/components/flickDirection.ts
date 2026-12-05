// フリック入力式のメニュー（FlickMenu）で、押した位置からのずらし方を8方向に直す。

export type FlickDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

// 角度（右が0度・下向きが正）を8方向に分ける順番。
const DIR_BY_SECTOR: FlickDir[] = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne']

// これより短いずらし方は「ずらしていない（クリック）」とみなす。
export const FLICK_THRESHOLD_PX = 24

// 押した位置からのずれ（dx, dy）を方向に直す。ずれが小さければ null。
export function flickDirection(dx: number, dy: number): FlickDir | null {
  if (Math.hypot(dx, dy) < FLICK_THRESHOLD_PX) return null
  const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4))
  return DIR_BY_SECTOR[((sector % 8) + 8) % 8]
}
