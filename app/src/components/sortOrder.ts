// 並べ替え（SortableSections）で使う、並び順の計算。

// key を insertIndex の位置（並べ替える前の並びで数えた「この欄の前」の位置。末尾は list.length）へ動かす。
export function moveKey<K>(list: K[], key: K, insertIndex: number): K[] {
  const from = list.indexOf(key)
  if (from < 0) return list
  const rest = list.filter((k) => k !== key)
  // 自分より後ろへ動かすときは、自分を抜いた分だけ位置が1つ前にずれる。
  const to = Math.max(0, Math.min(rest.length, insertIndex > from ? insertIndex - 1 : insertIndex))
  return [...rest.slice(0, to), key, ...rest.slice(to)]
}

// 欄の上下の中央の位置（mids）と指・マウスの高さ（y）から、どこに差し込むか（0〜mids.length）を決める。
export function insertIndexAt(mids: number[], y: number): number {
  const i = mids.findIndex((m) => y < m)
  return i < 0 ? mids.length : i
}
