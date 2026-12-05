// 参加者選出（13〜14人を超える参加者から、複数戦でまんべんなく参加できるように選ぶ）。
import type { SupportedPlayerCount } from './types'

// 試合ごとのルール。村の人数（11人村・13人村・14人村・15人村（妖狐あり））と、
// 妖狐を人間の人数に数えるか（15人村のみ有効）。プレイヤー登録へ反映するときに、ゲーム設定へ引き継ぐ。
export type GameRule = {
  playerCount: SupportedPlayerCount
  foxCountsAsHuman: boolean
}

export const DEFAULT_GAME_RULE: GameRule = { playerCount: 13, foxCountsAsHuman: true }

// isAi：AIプレイヤー（出席にしているAIは毎試合参加し、人間のように交代はしない）。
export type RosterMember = { id: string; name: string; present: boolean; isAi?: boolean }

// 「いつものメンバー」として名前を付けて保存した名簿（名前だけを保存する）。
// aiNames は AIプレイヤーの名前（古い保存データにはない）。
export type SavedMemberList = { id: string; name: string; names: string[]; aiNames?: string[] }

// プレイヤー登録の空き席の表示名（新規ゲームの初期値と同じ「プレイヤーN」）。
export function emptySeatName(order: number): string {
  return `プレイヤー${order}`
}

// 空き席かどうか（初期値の「プレイヤーN」のままか、名前が空）。
export function isEmptySeatName(name: string): boolean {
  return !name.trim() || /^プレイヤー\d+$/.test(name.trim())
}

// 名簿にまだない「AI番号」の名前を返す（AI1, AI2, …）。
export function nextAiName(existingNames: string[]): string {
  const used = new Set(existingNames)
  let n = 1
  while (used.has(`AI${n}`)) n++
  return `AI${n}`
}

// 改行・カンマ・読点で区切った名前を取り出す（前後の空白と空行は除き、重複は1つにまとめる）。
// テキストファイルの読み込みにも使うため、行頭のBOMや「・」「-」などの箇条書き記号も取り除く。
export function parseNames(text: string): string[] {
  const names = text
    .replace(/^﻿/, '')
    .split(/[\r\n,、，]/)
    .map((s) => s.replace(/^\s*(?:[・\-*]|\d+[.．)）])\s*/, '').trim())
    .filter((s) => s)
  return [...new Set(names)]
}

export type RosterGame = {
  id: string
  index: number // 何戦目か（1始まり）
  participantIds: string[]
  status: 'planned' | 'played'
  // この試合のルール。古い保存データにはない（その場合は既定のルールを使う）。
  rule?: GameRule
}

// 試合のルール（未設定なら既定のルール）。
export function ruleOfGame(game: RosterGame, fallback: GameRule = DEFAULT_GAME_RULE): GameRule {
  return game.rule ?? fallback
}

// 残りの試合の参加者を割り当てる。参加回数（済み＋予定）が少ない人を優先し、
// 同数なら直前の試合を休んだ人を優先、それでも同じならランダム。
export function planSchedule(input: {
  memberIds: string[]
  // 既に終了した試合（順番どおり）。回数と「直前に休んだか」の判定に使う。
  playedGames: string[][]
  remainingGames: number
  seats: number
  rng?: () => number
}): string[][] {
  const rng = input.rng ?? Math.random
  const counts = new Map(input.memberIds.map((id) => [id, 0]))
  for (const g of input.playedGames) for (const id of g) if (counts.has(id)) counts.set(id, counts.get(id)! + 1)
  let previous = new Set(input.playedGames[input.playedGames.length - 1] ?? [])
  const seats = Math.min(input.seats, input.memberIds.length)
  const result: string[][] = []
  for (let i = 0; i < input.remainingGames; i++) {
    const keyed = input.memberIds.map((id) => ({ id, count: counts.get(id)!, playedPrev: previous.has(id) ? 1 : 0, r: rng() }))
    keyed.sort((a, b) => a.count - b.count || a.playedPrev - b.playedPrev || a.r - b.r)
    const chosen = keyed.slice(0, seats).map((k) => k.id)
    // 表示を安定させるため、名簿の順に並べる。
    const chosenSet = new Set(chosen)
    const ordered = input.memberIds.filter((id) => chosenSet.has(id))
    for (const id of ordered) counts.set(id, counts.get(id)! + 1)
    result.push(ordered)
    previous = chosenSet
  }
  return result
}
