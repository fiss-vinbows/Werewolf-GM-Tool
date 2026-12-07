// プレイヤーAI（エージェント）と対戦エンジンの境目（仕様案3章②・7章）。
// エンジンは各場面で「観測」を渡し、エージェントは「行動」を返す。
// ルールAI（ruleAgent.ts）と、後で作る学習AIを差し替えられるようにする。
import type { DisclosedResult } from '../../../app/src/domain/ai/coPlan'
import type { Rng } from '../../../app/src/domain/ai/vote'
import type { GameState, PlayerId, RoleKey, VoteRoundKind } from '../../../app/src/domain/types'

// 議論の1つの発言（仕様案6章の「型＋対象＋根拠」）。
export type SpeechAct =
  // CO。results は COと同時に開示する結果（本物は実結果、騙りは偽の結果）。
  | { kind: 'co'; role: RoleKey; results: DisclosedResult[] }
  // CO済みの人が新しい結果を発表する。
  | { kind: 'report'; results: DisclosedResult[] }
  | { kind: 'suspect'; targetId: PlayerId; evidence: string[] }
  | { kind: 'defend'; targetId: PlayerId; evidence: string[] }
  | { kind: 'vote'; targetId: PlayerId }
  | { kind: 'policy'; policy: Policy }

export type Policy = 'mediumRoller' | 'seerRoller' | 'gray'

// 議論中の発言（エンジンが記録したもの）。エージェントが議論の流れを読むために使う。
export type SpokenAct = { speakerId: PlayerId; day: number; round: number; act: SpeechAct }

// 議論の場面でエージェントが受け取る情報。
// game は全情報を持つが、エージェントは buildAiView を通した情報だけを判断に使う決まり。
export type DiscussionObs = {
  game: GameState
  selfId: PlayerId
  day: number
  round: number // 1〜3
  // 議論の進み具合（0〜1）。
  progress: number
  // その日の議論での発言（自分のものを含む）。
  todaysSpeech: SpokenAct[]
  // その日に自分が発言した回数。
  spokenToday: number
  rng: Rng
}

export type VoteObs = {
  game: GameState
  selfId: PlayerId
  round: { id: string; kind: VoteRoundKind; candidateIds: PlayerId[] }
  todaysSpeech: SpokenAct[]
  rng: Rng
}

export type VoteChoice = { targetId: PlayerId; speech: string; reasons: string[] }

// 人狼の夜の相談（仕様案5-2）。
export type WolfChatAct =
  | { kind: 'attack'; targetId: PlayerId; reason: string }
  | { kind: 'agree'; targetId: PlayerId }
  | { kind: 'pass' }

export type WolfChatObs = {
  game: GameState
  selfId: PlayerId
  // これまでの相談の発言。
  chat: { speakerId: PlayerId; act: WolfChatAct }[]
  rng: Rng
}

export type NightObs = { game: GameState; selfId: PlayerId; rng: Rng }

export interface Agent {
  // 話したい度合い（0〜1）。しきい値より低ければパス。
  desire(obs: DiscussionObs): number
  // 1回の発言の機会での発言（最大2つ。空ならパス）。
  speak(obs: DiscussionObs): SpeechAct[]
  // 投票の直前・投票中のCO（回避COなど）。COしないなら null。
  voteTimeCo(obs: VoteObs): SpeechAct | null
  vote(obs: VoteObs): VoteChoice
  // 遺言（処刑された人だけ）。
  lastWords(obs: DiscussionObs): SpeechAct[]
  wolfChat(obs: WolfChatObs): WolfChatAct
  // 相談のあとの襲撃先の希望。
  wolfAttackWish(obs: WolfChatObs): PlayerId
  seerTarget(obs: NightObs): PlayerId
  guardTarget(obs: NightObs): PlayerId | null
}
