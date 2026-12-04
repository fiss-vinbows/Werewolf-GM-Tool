// 画面確認用のサンプル対戦を作る（実際の学習結果ではない）。
import { ROLE_COMPOSITION, ROLE_KEYS, type Match, type MatchLine, type MatchPlayer, type RoleKey, type SpeechKind } from '../domain/types'
import { makeRng, shuffle } from './prng'

const NAMES = ['アキラ', 'ミサキ', 'ケンタ', 'ユウコ', 'ダイスケ', 'ハルカ', 'ショウ', 'ナナミ', 'リョウ', 'サクラ', 'タクミ', 'エリ', 'ジュン']

export function generateMatch(seed: number, learnedRoles: RoleKey[]): Match {
  const rng = makeRng(seed)
  const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)]
  const roles: RoleKey[] = ROLE_KEYS.flatMap((r) => Array<RoleKey>(ROLE_COMPOSITION[r]).fill(r))
  const shuffled = shuffle(roles, rng)
  const players: MatchPlayer[] = NAMES.map((name, id) => ({ id, name, role: shuffled[id] }))
  const nm = (id: number) => players[id].name
  const ids = (r: RoleKey) => players.filter((p) => p.role === r).map((p) => p.id)

  const lines: MatchLine[] = []
  let nextId = 1
  const say = (day: number, phase: MatchLine['phase'], speakerId: number | null, kind: SpeechKind, text: string, round?: number) => {
    lines.push({ id: nextId++, day, phase, speakerId, kind, text, round })
  }

  const seer = ids('seer')[0]
  const medium = ids('medium')[0]
  const guard = ids('bodyguard')[0]
  const madman = ids('madman')[0]
  const wolves = ids('wolf')
  const others = (ex: number[]) => players.map((p) => p.id).filter((i) => !ex.includes(i))

  // 騙りCO：狂人か人狼が予言者を騙ることがある。
  const faker = rng() < 0.7 ? madman : wolves[0]
  players[faker].fakeRole = 'seer'

  say(1, 'discussion', null, 'system', '1日目の議論を始めます（手挙げ式・3巡）。')
  const seerTarget = pick(others([seer]))
  const fakeTarget = pick(others([faker]))
  say(1, 'discussion', seer, 'co', `${nm(seer)}です。予言者COします。`, 1)
  say(1, 'discussion', seer, 'report', `${nm(seerTarget)}さんを占って、人間でした。`, 1)
  say(1, 'discussion', faker, 'co', `${nm(faker)}です。私も予言者COします。`, 1)
  say(1, 'discussion', faker, 'report', `${nm(fakeTarget)}さんを占って、人狼でした。`, 1)
  say(1, 'discussion', medium, 'co', `${nm(medium)}です。霊媒師COします。`, 2)
  say(1, 'discussion', pick(others([seer, faker])), 'suspect', `予言者が2人出ました。${nm(faker)}さんが怪しいと思います。`, 2)
  say(1, 'discussion', pick(others([faker])), 'agree', `${nm(seer)}さんの結果を信じたいです。`, 2)
  say(1, 'discussion', fakeTarget, 'defend', `私は人狼ではありません。${nm(faker)}さんの結果はおかしいです。`, 3)
  say(1, 'discussion', guard, 'suspect', `${nm(faker)}さんに投票するのがよさそうです。`, 3)

  const voteTarget = rng() < 0.65 ? faker : fakeTarget
  say(1, 'vote', null, 'system', '投票に入ります。')
  for (const id of shuffle(players.map((p) => p.id), rng).slice(0, 4)) {
    say(1, 'vote', id, 'vote', `${nm(voteTarget === id ? pick(others([id])) : voteTarget)}さんに入れます。`)
  }
  say(1, 'result', null, 'system', `${nm(voteTarget)}さんが処刑されました。`)
  const executedWolf = players[voteTarget].role === 'wolf'
  say(1, 'result', medium, 'report', `霊媒結果：${nm(voteTarget)}さんは${executedWolf ? '人狼' : '人間'}でした。`)

  // 夜の相談（初日の前は無し）。
  say(1, 'night-wolf', null, 'system', '夜になりました。人狼が襲撃先を相談します。')
  const target = pick(others([...wolves, voteTarget]))
  for (const w of wolves.filter((i) => i !== voteTarget)) {
    say(1, 'night-wolf', w, 'attack', `${nm(rng() < 0.7 ? target : pick(others(wolves)))}さんを襲撃したいです。`)
  }
  say(1, 'night-wolf', null, 'system', `多数決で${nm(target)}さんの襲撃が決まりました。`)

  const protectedTonight = rng() < 0.2
  say(2, 'result', null, 'system', protectedTonight ? '昨夜は誰も襲撃されませんでした。' : `昨夜、${nm(target)}さんが襲撃されました。`)
  say(2, 'discussion', null, 'system', '2日目の議論を始めます。', 1)
  say(2, 'discussion', seer, 'report', `${nm(pick(others([seer, target])))}さんを占って、人間でした。`, 1)
  say(2, 'discussion', pick(others([target, voteTarget])), 'suspect', `まだ${nm(faker)}さんの発言に違和感があります。`, 2)
  say(2, 'discussion', guard, 'defend', `${nm(seer)}さんは本物だと思います。`, 3)

  const villageWins = rng() < 0.55
  say(2, 'result', null, 'system', villageWins ? '人狼を全員処刑しました。村人陣営の勝利です。' : '人狼が村人と同数になりました。人狼陣営の勝利です。')

  return {
    id: `m${seed}`,
    seed,
    winner: villageWins ? 'village' : 'wolf',
    days: 2,
    learnedRoles,
    players,
    lines,
  }
}
