// AIが投票時に話す「根拠」の文を、公開情報だけから組み立てる。
// 自分の役職で知った非公開情報（自分の予言・霊媒の実結果、仲間の人狼）は使わない。
import type { PlayerId } from '../types'
import { activeClaimants, adoptedMediumResults, nameOf, seerClaims } from './analysis'
import type { AiView } from './view'

export type EvidenceKind = 'seerBlack' | 'blackOnHuman' | 'whiteOnWolf' | 'missedWolf' | 'votedHuman'
export type Evidence = { kind: EvidenceKind; text: string }

// 優先度の高い順（予言の黒 → 予言者CO者の結果が霊媒と矛盾 → 霊媒で人狼の人に投票していない → 霊媒で人間の人へ投票）。
const PRIORITY: EvidenceKind[] = ['seerBlack', 'blackOnHuman', 'whiteOnWolf', 'missedWolf', 'votedHuman']

export function publicEvidence(view: AiView, targetId: PlayerId): Evidence[] {
  const who = (id: PlayerId) => (id === view.selfId ? '私' : `${nameOf(view, id)}さん`)
  const t = who(targetId)
  // 霊媒結果は公表された内容だけで判断する（霊媒師AIでも自分の実結果は使わない）。
  const adopted = adoptedMediumResults({ ...view, ownMediumResults: [] })
  const madmen = new Set(activeClaimants(view, 'madman'))
  const result: Evidence[] = []

  // 1. 予言者CO者から人狼判定をもらっている。
  const blackFrom = seerClaims(view).filter((c) => c.targetId === targetId && c.result === 'wolf')
  if (blackFrom.length > 0) {
    result.push({ kind: 'seerBlack', text: `${t}には${blackFrom.map((c) => who(c.speakerId)).join('と')}から人狼判定が出ています。` })
  }

  // 2. 予言者CO者として出した結果が、霊媒結果と食い違っている。
  for (const c of seerClaims(view).filter((x) => x.speakerId === targetId)) {
    const medium = adopted.get(c.targetId)
    if (c.result === 'wolf' && medium === 'not-wolf') {
      result.push({ kind: 'blackOnHuman', text: `${t}が人狼判定を出した${who(c.targetId)}は、霊媒で人間でした。` })
    } else if (c.result === 'not-wolf' && medium === 'wolf') {
      result.push({ kind: 'whiteOnWolf', text: `${t}が人間判定を出した${who(c.targetId)}は、霊媒で人狼でした。` })
    }
  }

  // 3・4. 処刑された人の霊媒結果と、その日の投票先を照らし合わせる。
  const executed = view.players.filter((p) => p.death?.cause === 'execution' && p.id !== targetId)
  for (const x of executed) {
    const medium = adopted.get(x.id)
    if (!medium) continue
    const rounds = view.voteRounds
      .filter((r) => r.resolved && r.day === x.death!.day && (r.kind === 'normal' || r.candidateIds.includes(x.id)))
      // 処刑が決まったラウンドを先に見る。
      .sort((a, b) => Number(b.executedId === x.id) - Number(a.executedId === x.id))
    if (medium === 'wolf') {
      for (const r of rounds) {
        const v = r.votes.find((vv) => vv.voterId === targetId)
        if (v && v.targetId !== x.id) {
          result.push({
            kind: 'missedWolf',
            text: `${t}は${r.day}日目、霊媒で人狼と出た${who(x.id)}ではなく、${who(v.targetId)}に投票していました。`,
          })
          break
        }
      }
    } else if (!madmen.has(x.id)) {
      // 狂人COした人は人狼陣営なので、投票しても疑う理由にしない（評価点と同じ扱い）。
      const decisive = rounds.find((r) => r.executedId === x.id)
      if (decisive?.votes.some((vv) => vv.voterId === targetId && vv.targetId === x.id)) {
        result.push({ kind: 'votedHuman', text: `${t}は${decisive.day}日目、霊媒で人間と出た${who(x.id)}に投票していました。` })
      }
    }
  }

  return result.sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind))
}
