// プレイヤー目線の記録モード（デスクトップ版）。
// GMではなく参加者の1人として遊びながら、その人に分かることだけを記録する。
//  ・自分の実役職だけを登録する（人狼なら仲間の人狼も分かる）。ほかの人の実役職は登録しない。
//  ・夜は、自分の役職の行動（襲撃先・予言先・護衛先）をメモとして残し、朝にGMが発表した死亡者を入力する。
//    予言者・霊媒師は、夜にGMから受け取った結果（人狼か人間か）もメモに残せる。予言者は初日白（day1WhiteNotice）も記録する。
//    昼に公表した結果は、これまでどおりCOボードで記録する。
//  ・役職が分からないので、勝敗は自動で判定しない（「勝敗・終了」でGMの発表を入力する）。AIプレイヤーは使えない。
//  ・GMとしての進行（議論タイマーなど）は使わない。投票は、処刑者だけを記録するか、票も1つずつ記録するかを選べる。
import { roleCountsFor, type GameState, type Player, type PlayerId, type RoleKey } from './types'

export type ViewpointNoteKind = 'wolf' | 'seer' | 'medium' | 'guard'

// 自分の夜の行動のメモ。judge は予言・霊媒の結果（GMから受け取った、人狼か人間か）。
export type ViewpointNote = {
  day: number
  kind: ViewpointNoteKind
  targetId: PlayerId
  judge?: ViewpointJudge
}

// GMから受け取る結果（予言・霊媒とも、人狼か人間かだけ）。
export type ViewpointJudge = 'wolf' | 'not-wolf'

// 自分の能力で分かったこと（その人についての最新の結果。初日白は人間）。なければ null。
export function viewpointKnowledge(
  game: Pick<GameState, 'meta' | 'viewpointNotes' | 'day1WhiteNotice'>,
  playerId: PlayerId,
): ViewpointJudge | null {
  if (!game.meta.viewpoint) return null
  const notes = (game.viewpointNotes ?? []).filter((n) => n.targetId === playerId && n.judge)
  const last = notes.sort((a, b) => a.day - b.day).at(-1)?.judge
  if (last) return last
  return game.day1WhiteNotice === playerId ? 'not-wolf' : null
}

// 自分が予言者か（初日白を記録できるか）。
export function isViewpointSeer(game: Pick<GameState, 'meta' | 'players'>): boolean {
  return viewpointSelf(game)?.actualRole === 'seer'
}

// 目線モードの設定。playerId は「自分」（登録画面で選ぶまでは null）。
// detailedVote：投票で票を1つずつ記録する（GMと同じ投票ボード）。省略・false なら処刑者だけを記録する。
export type Viewpoint = {
  playerId: PlayerId | null
  detailedVote?: boolean
}

export function isViewpointMode(game: Pick<GameState, 'meta'>): boolean {
  return !!game.meta.viewpoint
}

export function viewpointSelf(game: Pick<GameState, 'meta' | 'players'>): Player | undefined {
  const id = game.meta.viewpoint?.playerId
  return id ? game.players.find((p) => p.id === id) : undefined
}

// 目線モードで、投票を処刑者だけの記録にしているか。
export function isViewpointSimpleVote(game: Pick<GameState, 'meta'>): boolean {
  return !!game.meta.viewpoint && !game.meta.viewpoint.detailedVote
}

// 自分の役職でとる夜の行動の種類（なければ null）。霊媒はその日の処刑者が対象なので選ぶ必要はない。
export function viewpointNoteKind(role: RoleKey | null | undefined): ViewpointNoteKind | null {
  if (role === 'wolf') return 'wolf'
  if (role === 'seer') return 'seer'
  if (role === 'medium') return 'medium'
  if (role === 'bodyguard') return 'guard'
  return null
}

// 登録を完了できるか。できなければ理由を返す。
export function viewpointSetupProblem(game: Pick<GameState, 'meta' | 'players'>): string | null {
  const self = viewpointSelf(game)
  if (!self) return '「自分」を選んでください。'
  if (!self.actualRole) return '自分の役職を選んでください。'
  if (game.players.some((p) => p.isAi)) return 'AIプレイヤーがいる間は、プレイヤー目線で記録できません。'
  if (self.actualRole === 'wolf') {
    const need = roleCountsFor(game.players.length).wolf - 1
    const mates = game.players.filter((p) => p.id !== self.id && p.actualRole === 'wolf').length
    if (mates !== need) return `仲間の人狼を${need}人選んでください（今は${mates}人）。`
  }
  return null
}
