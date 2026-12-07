import { describe, expect, it } from 'vitest'
import { runMatch } from './match'

const SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i)
// 1試合0.1秒ほどかかるので、試合を同じ種で作り直さないよう1回だけ作る。
const MATCHES = SEEDS.map((s) => runMatch(s))

describe('チャット人狼の対戦エンジン', () => {
  it('どの試合も最後まで進み、勝敗が付く', () => {
    for (const m of MATCHES) {
      expect(['village', 'wolf', 'draw']).toContain(m.winner)
      expect(m.game.phase).toBe('finished')
      const wolves = m.game.players.filter((p) => p.alive && p.actualRole === 'wolf').length
      const others = m.game.players.filter((p) => p.alive && p.actualRole !== 'wolf').length
      if (m.winner === 'village') expect(wolves).toBe(0)
      if (m.winner === 'wolf') expect(wolves).toBeGreaterThanOrEqual(others)
    }
  })

  it('同じ種なら同じ試合になる', () => {
    const a = runMatch(7)
    const b = runMatch(7)
    expect(b.lines.map((l) => l.text)).toEqual(a.lines.map((l) => l.text))
  })

  it('死んだ人は議論で話さない（遺言を除く）', () => {
    for (const m of MATCHES) {
      for (const l of m.lines) {
        if (l.speakerId === null || l.phase === 'last-words') continue
        const d = m.game.players[l.speakerId].death
        if (!d) continue
        // 処刑はその日の投票の後、襲撃はその日の夜の後に死亡するので、翌日以降は話さない。
        expect(l.day > d.day, `${l.day}日目 ${l.text}`).toBe(false)
      }
    }
  })

  it('1回の発言の機会では最大2つまで、1巡で1人1回まで話す', () => {
    for (const m of MATCHES) {
      const perRound = new Map<string, number[]>()
      for (const l of m.lines) {
        if (l.phase !== 'discussion' || l.speakerId === null) continue
        const key = `${l.day}-${l.round}`
        perRound.set(key, [...(perRound.get(key) ?? []), l.speakerId])
      }
      for (const speakers of perRound.values()) {
        // 同じ人の発言は連続した1回の機会にまとまっている。
        const runs: number[] = []
        speakers.forEach((id, i) => {
          if (i === 0 || speakers[i - 1] !== id) runs.push(id)
        })
        expect(new Set(runs).size).toBe(runs.length)
        const counts = new Map<number, number>()
        for (const id of speakers) counts.set(id, (counts.get(id) ?? 0) + 1)
        for (const c of counts.values()) expect(c).toBeLessThanOrEqual(2)
      }
    }
  })

  it('人狼は仲間を襲撃しない・夜の相談は秘密の発言', () => {
    for (const m of MATCHES) {
      for (const n of m.game.nightRecords) {
        const t = m.game.players.find((p) => p.id === n.wolf?.targetId)
        expect(t?.actualRole).not.toBe('wolf')
      }
      for (const l of m.lines.filter((x) => x.phase === 'night-wolf')) expect(l.secret).toBe(true)
    }
  })

  it('CO・結果発表はゲームの記録（GameState）にも残る', () => {
    const m = runMatch(1001)
    const coLines = m.lines.filter((l) => l.kind === 'co').length
    expect(m.game.coRecords.length).toBe(coLines)
    expect(m.lines.some((l) => l.kind === 'co')).toBe(true)
  })
})
