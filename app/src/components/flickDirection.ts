// フリック入力式のメニュー（FlickMenu）で、押した位置からのずらし方を8方向に直す。

export type FlickDir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

// 角度（右が0度・下向きが正）を8方向に分ける順番。
const DIR_BY_SECTOR: FlickDir[] = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne']

// これより短いずらし方は「ずらしていない（クリック）」とみなす。
export const FLICK_THRESHOLD_PX = 24

// 選択肢の識別子。1つの方向に上下2段で置く選択肢（人狼・狂人のCO）は、方向に段を付けて見分ける。
export type FlickHalf = 'top' | 'bottom'
export function flickItemId(item: { dir: FlickDir; half?: FlickHalf }): string {
  return item.half ? `${item.dir}-${item.half}` : item.dir
}

// 指・マウスを離した（または今いる）位置で、どの選択肢を選ぶことになるか（選択肢の識別子）を決める。
//  overId   … 指・マウスの真下にある選択肢の識別子（なければ null）
//  angleDir … 押した位置からの向き（flickDirection の結果）
// 真下に選択肢があればそれを選ぶ。なければ向きで選ぶが、小さく表示した選択肢・2段の選択肢（人狼・狂人のCO）は
// 向きだけでは選ばない（表示された範囲に乗せたときだけ選ぶ。押し間違いを減らすため）。
export function pickFlickDir(
  overId: string | null,
  angleDir: FlickDir | null,
  items: { dir: FlickDir; half?: FlickHalf; small?: boolean }[],
): string | null {
  if (overId && items.some((i) => flickItemId(i) === overId)) return overId
  const byAngle = angleDir ? items.find((i) => i.dir === angleDir && !i.half) : undefined
  return byAngle && !byAngle.small ? flickItemId(byAngle) : null
}

// 押した位置からのずれ（dx, dy）を方向に直す。ずれが小さければ null。
export function flickDirection(dx: number, dy: number): FlickDir | null {
  if (Math.hypot(dx, dy) < FLICK_THRESHOLD_PX) return null
  const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4))
  return DIR_BY_SECTOR[((sector % 8) + 8) % 8]
}
