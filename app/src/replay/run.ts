// リプレイ評価の実行（AIの精度の確認用。アプリ本体からは使わない）。
//   実戦の記録：npm run replay -- --dir ../input/replays
//     （保存・終了タブの「JSONで書き出し」のファイルをフォルダに入れておく）
//   シミュレーションの対局：npm run replay -- --sim 50
// --samples：1つの時点でAIに判断させる回数（多いほど正確・遅い。既定100）
// --params：AIの調整値をJSONで上書きする（比較用）
// --out：結果をテキストファイルにも書き出す
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GameState } from '../domain/types'
import { DEFAULT_AI_PARAMS } from '../domain/ai/params'
import { FAKE_PATTERNS, seededRng, simulateGame } from '../sim/simulate'
import { evaluateGame, formatReport, type DecisionPoint } from './evaluate'

const args = process.argv.slice(2)
const arg = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : def
}
const samples = Number(arg('samples', '100'))
// --params：AIの調整値を上書きする（例：--params '{"inference":false}' で従来の判断）。
const opts = { samples, params: { ...DEFAULT_AI_PARAMS, ...JSON.parse(arg('params', '{}')) } }

const games: { label: string; game: GameState }[] = []
let source = ''
const dir = arg('dir', '')
if (dir) {
  source = `実戦の記録（${dir}）`
  for (const f of readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json'))) {
    const raw = JSON.parse(readFileSync(join(dir, f), 'utf-8'))
    // 書き出したJSON（GameStateそのもの）と、ブラウザの自動保存の形（state.game）の両方を読む。
    const game: GameState | undefined = raw?.voteRounds ? raw : raw?.state?.game
    if (!game?.voteRounds) {
      console.warn(`読み込めませんでした（対局記録ではありません）: ${f}`)
      continue
    }
    if (game.players.some((p) => !p.actualRole)) {
      console.warn(`実役職が未登録の人がいるため除外しました: ${f}`)
      continue
    }
    games.push({ label: f, game })
  }
} else {
  const n = Number(arg('sim', '30'))
  source = 'シミュレーションの対局（全員AI）'
  for (let i = 0; i < n; i++) {
    const r = simulateGame(DEFAULT_AI_PARAMS, FAKE_PATTERNS[i % FAKE_PATTERNS.length], seededRng(500_000 + i))
    games.push({ label: `sim${i + 1}-${r.pattern}`, game: r.game })
  }
}

const t0 = Date.now()
const points: DecisionPoint[] = []
for (const g of games) points.push(...evaluateGame(g.game, g.label, opts))
const report = formatReport(points, games.length, source) + `
調整値: ${JSON.stringify(opts.params)}` + `\n\n（計算時間 ${((Date.now() - t0) / 1000).toFixed(1)}秒・1時点あたり${samples}回判断）`
console.log(report)
const out = arg('out', '')
if (out) writeFileSync(out, report, 'utf-8')
