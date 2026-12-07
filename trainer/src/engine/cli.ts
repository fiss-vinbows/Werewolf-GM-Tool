// 対戦エンジンをコマンドで回す（例：npm run match -- --games 300 --seed 1）。
// --follow で村人陣営が宣言どおりに投票する。--show N を付けると、N番目の試合をチャットとして書き出す（GMの目線）。
// 出力：村人陣営の勝率・平均日数・1試合の時間・発言の型ごとの数（今のシミュレーターとの比較用）。
import { ROLE_LABELS, SPEECH_LABELS, type SpeechKind } from '../domain/types'
import { runMatch, type MatchOptions } from './match'
import { RuleAgent } from './ruleAgent'

const args = process.argv.slice(2)
const arg = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : def
}
const games = Number(arg('games', '100'))
const seed = Number(arg('seed', '1'))
const show = args.includes('--show') ? Number(arg('show', '0')) : null
// --follow：村人陣営のルールAIが、議論で宣言した投票先に入れる。
const opts: MatchOptions = args.includes('--follow') ? { agentFor: () => new RuleAgent(undefined, undefined, { followDeclaration: true }) } : {}

if (show !== null) {
  const m = runMatch(seed * 1_000_003 + show, opts)
  console.log(m.players.map((p) => `${p.name}=${ROLE_LABELS[p.role]}${p.fakeRole ? `(${ROLE_LABELS[p.fakeRole]}騙り)` : ''}`).join(' '))
  let head = ''
  for (const l of m.lines) {
    const h = `${l.day}日目 ${l.phase}`
    if (h !== head) {
      console.log(`\n■ ${h}`)
      head = h
    }
    const who = l.speakerId === null ? '［進行］' : `${m.players[l.speakerId].name}(${ROLE_LABELS[m.players[l.speakerId].role]})`
    console.log(`${l.secret ? '（秘）' : ''}${l.round ? `[${l.round}巡] ` : ''}${who}：${l.text}`)
  }
  process.exit(0)
}

const t0 = Date.now()
const total = { village: 0, wolf: 0, draw: 0, days: 0 }
const kinds = new Map<SpeechKind, number>()
for (let i = 0; i < games; i++) {
  const m = runMatch(seed * 1_000_003 + i, opts)
  total[m.winner] += 1
  total.days += m.days
  for (const l of m.lines) kinds.set(l.kind, (kinds.get(l.kind) ?? 0) + 1)
}
const ms = Date.now() - t0
const pct = (n: number) => `${((n / games) * 100).toFixed(1)}%`
console.log(`試合数 ${games}  村人陣営 ${pct(total.village)}  人狼陣営 ${pct(total.wolf)}  引き分け ${pct(total.draw)}`)
console.log(`平均日数 ${(total.days / games).toFixed(2)}  1試合 ${(ms / games).toFixed(1)}ms`)
console.log(
  '1試合あたりの発言: ' +
    [...kinds.entries()]
      .filter(([k]) => k !== 'system')
      .map(([k, n]) => `${SPEECH_LABELS[k]} ${(n / games).toFixed(1)}`)
      .join('、'),
)
