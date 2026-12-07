// 学習ツール全体で使う型。

export type RoleKey = 'wolf' | 'madman' | 'seer' | 'medium' | 'bodyguard' | 'villager'

export const ROLE_KEYS: RoleKey[] = ['wolf', 'madman', 'seer', 'medium', 'bodyguard', 'villager']

export const ROLE_LABELS: Record<RoleKey, string> = {
  wolf: '人狼',
  madman: '狂人',
  seer: '予言者',
  medium: '霊媒師',
  bodyguard: '狩人',
  villager: '村人',
}

// GMツールの配色（app/src/domain/roleColors.ts）と同じ。
export const ROLE_COLORS: Record<RoleKey, string> = {
  wolf: '#c0392b',
  madman: '#8e44ad',
  seer: '#2980b9',
  medium: '#16a085',
  bodyguard: '#d68910',
  villager: '#546e7a',
}

// 13人の標準配役。
export const ROLE_COMPOSITION: Record<RoleKey, number> = {
  wolf: 3,
  madman: 1,
  seer: 1,
  medium: 1,
  bodyguard: 1,
  villager: 6,
}

export type TrainerStatus = 'idle' | 'running' | 'saving'

// 対戦相手の選び方。
export type OpponentMode = 'rule' | 'past' | 'mix'

export const OPPONENT_LABELS: Record<OpponentMode, string> = {
  rule: '今のルールAIだけ',
  past: '過去の自分だけ',
  mix: 'ルールAIと過去の自分を混ぜる',
}

export type TrainerSettings = {
  dataDir: string
  // 今回の学習で鍛える役職。
  targetRoles: RoleKey[]
  opponent: OpponentMode
  // 1回の学習の長さ（分）。
  runMinutes: number
  // 途中経過の自動保存の間隔（分）。
  autosaveMinutes: number
  keepAwake: boolean
  notifyOnDone: boolean
}

export type RoleProgress = {
  // 対ルールAIの勝率（0〜1）の推移。1点＝1評価区間。
  history: number[]
  games: number
}

export type Snapshot = {
  status: TrainerStatus
  elapsedSec: number
  targetSec: number
  totalGames: number
  iterations: number
  gamesPerMin: number
  // 学習中の損失の推移。
  lossHistory: number[]
  perRole: Record<RoleKey, RoleProgress>
  lastSavedAt: number | null
  // 現在の学習で鍛えている役職。
  activeRoles: RoleKey[]
}

// ---- 対戦ログ ----

export type Phase = 'morning' | 'discussion' | 'vote' | 'last-words' | 'night-wolf' | 'result'

export const PHASE_LABELS: Record<Phase, string> = {
  morning: '朝',
  discussion: '議論',
  vote: '投票',
  'last-words': '遺言',
  'night-wolf': '夜の相談',
  result: '結果',
}

// 発言の型（仕様案6章・5-2）。
export type SpeechKind =
  | 'co'
  | 'report'
  | 'suspect'
  | 'defend'
  | 'vote'
  | 'policy'
  | 'ballot'
  | 'attack'
  | 'agree'
  | 'system'

export const SPEECH_LABELS: Record<SpeechKind, string> = {
  co: 'CO',
  report: '結果発表',
  suspect: '疑う',
  defend: '信じる・かばう',
  vote: '投票先の宣言',
  policy: '方針の提案',
  ballot: '投票',
  attack: '襲撃先の提案',
  agree: '賛成',
  system: '進行',
}

export type MatchPlayer = { id: number; name: string; role: RoleKey; fakeRole?: RoleKey }

export type MatchLine = {
  id: number
  day: number
  phase: Phase
  // 手挙げ式の何巡目か（議論・夜の相談のみ）。
  round?: number
  speakerId: number | null // nullは進行（GM）
  kind: SpeechKind
  text: string
  // 発言の対象の人（疑う・かばう・投票先の宣言・投票・襲撃先）。
  targetId?: number
  // 発言に付けた根拠の数（疑う・かばう）。
  evidenceCount?: number
  // 夜の相談など、人狼だけが見られる発言。
  secret?: boolean
}

export type MatchSummary = {
  id: string
  seed: number
  winner: 'village' | 'wolf' | 'draw'
  days: number
  learnedRoles: RoleKey[]
}

export type Match = MatchSummary & {
  players: MatchPlayer[]
  lines: MatchLine[]
}

// ---- 強さ比べ ----

export type VersionEntry = {
  id: string
  label: string
  savedAt: number
  totalGames: number
  // 役職ごとの対ルールAI勝率。
  winRates: Record<RoleKey, number>
}
