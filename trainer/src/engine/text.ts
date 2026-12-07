// 発言の文章のテンプレート（仕様案6章。口調はGM記録ツールのAIの投票時の発言と同じ）。
import type { DisclosedResult } from '../../../app/src/domain/ai/coPlan'
import type { RoleKey } from '../../../app/src/domain/types'
import type { Policy } from './agent'

export const ROLE_NAME: Record<RoleKey, string> = {
  villager: '村人',
  wolf: '人狼',
  madman: '狂人',
  seer: '予言者',
  medium: '霊媒師',
  bodyguard: '狩人',
  fox: '妖狐',
}

export type NameOf = (id: string) => string

const san = (name: string) => `${name}さん`

function resultWord(r: DisclosedResult['result']): string {
  if (r === 'wolf') return '人狼'
  if (r === 'not-wolf') return '人間'
  if (r === 'guard-success') return '護衛成功'
  return '護衛'
}

export function resultsText(role: RoleKey, results: DisclosedResult[], nameOf: NameOf): string {
  if (results.length === 0) return ''
  if (role === 'bodyguard') {
    const list = results.map((r, i) => `${i + 1}日目の夜は${san(nameOf(r.targetId))}${r.result === 'guard-success' ? '（護衛成功）' : ''}`)
    return `護衛先は、${list.join('、')}でした。`
  }
  const head = role === 'seer' ? '予言結果です。' : '霊媒結果です。'
  return head + results.map((r) => `${san(nameOf(r.targetId))}は${resultWord(r.result)}`).join('、') + 'でした。'
}

export const text = {
  co: (role: RoleKey) => `${ROLE_NAME[role]}COします。`,
  suspect: (name: string, evidence: string[]) =>
    evidence.length > 0 ? `${san(name)}が怪しいです。${evidence.join('')}` : `${san(name)}が気になります。決め手はまだありません。`,
  defendSelf: (evidence: string[]) => `私は人狼ではありません。${evidence.join('')}`,
  trust: (name: string, role: RoleKey | null, evidence: string[]) =>
    (role ? `${san(name)}は本物の${ROLE_NAME[role]}だと思います。` : `${san(name)}は人間だと思います。`) + evidence.join(''),
  vote: (name: string) => `今日は${san(name)}に投票します。`,
  policy: (p: Policy) =>
    p === 'mediumRoller' ? '霊媒師ローラーを進めましょう。' : p === 'seerRoller' ? '予言者ローラーを進めましょう。' : 'グレーから処刑しましょう。',
  attack: (name: string, reason: string, alternative: boolean) =>
    alternative ? `それより${san(name)}を襲撃したいです。${reason}` : `今夜は${san(name)}を襲撃しましょう。${reason}`,
  agree: () => 'それでいきましょう。',
}
