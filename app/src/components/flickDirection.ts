// フリック入力式のメニュー（FlickMenu）で、押した位置からのずらし方を8方向に直す。

export type FlickDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

// 角度（右が0度・下向きが正）を8方向に分ける順番。
const DIR_BY_SECTOR: FlickDir[] = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne']

// これより短いずらし方は「ずらしていない（クリック）」とみなす。
export const FLICK_THRESHOLD_PX = 24

// 指・マウスを離した（または今いる）位置で、どの選択肢を選ぶことになるかを決める。
//  overDir  … 指・マウスの真下にある選択肢の方向（なければ null）
//  angleDir … 押した位置からの向き（flickDirection の結果）
// 真下に選択肢があればそれを選ぶ。なければ向きで選ぶが、小さく表示した選択肢（人狼・狂人のCOなど）は
// 向きだけでは選ばない（表示された範囲に乗せたときだけ選ぶ。押し間違いを減らすため）。
export function pickFlickDir(
  overDir: FlickDir | null,
  angleDir: FlickDir | null,
  items: { dir: FlickDir; small?: boolean }[],
): FlickDir | null {
  if (overDir && items.some((i) => i.dir === overDir)) return overDir
  const byAngle = angleDir ? items.find((i) => i.dir === angleDir) : undefined
  return byAngle && !byAngle.small ? byAngle.dir : null
}

// 押した位置からのずれ（dx, dy）を方向に直す。ずれが小さければ null。
export function flickDirection(dx: number, dy: number): FlickDir | null {
  if (Math.hypot(dx, dy) < FLICK_THRESHOLD_PX) return null
  const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4))
  return DIR_BY_SECTOR[((sector % 8) + 8) % 8]
}
