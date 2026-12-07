// 学習エンジンの代わりに、それらしい数字を動かすデモ。
// 対戦ログだけは本物の対戦エンジン（engine/match.ts、ルールAI同士）で作る。
import type { Backend } from '../api'
import { ROLE_KEYS, type Match, type MatchSummary, type RoleKey, type RoleProgress, type Snapshot, type TrainerSettings, type VersionEntry } from '../domain/types'
import { runMatch } from '../engine/match'
import { makeRng } from './prng'

// 実時間1秒でデモ上の何秒が進むか。
const TIME_SCALE = 60
const TICK_MS = 500
const POINT_SEC = 60 // 勝率を1点記録する間隔（デモ上の秒）

const BASE_RATES: Record<RoleKey, number> = { wolf: 0.34, madman: 0.36, seer: 0.41, medium: 0.4, bodyguard: 0.39, villager: 0.43 }

function emptyProgress(): Record<RoleKey, RoleProgress> {
  const o = {} as Record<RoleKey, RoleProgress>
  for (const r of ROLE_KEYS) o[r] = { history: [BASE_RATES[r]], games: 0 }
  return o
}

export class DemoBackend implements Backend {
  private snap: Snapshot = {
    status: 'idle',
    elapsedSec: 0,
    targetSec: 0,
    totalGames: 0,
    iterations: 0,
    gamesPerMin: 0,
    lossHistory: [],
    perRole: emptyProgress(),
    lastSavedAt: null,
    activeRoles: [],
  }
  private listeners = new Set<() => void>()
  private timer: ReturnType<typeof setInterval> | null = null
  private settings: TrainerSettings | null = null
  private rng = makeRng(20261204)
  private versions: VersionEntry[] = []
  private matches: MatchSummary[] = []
  private nextPointAt = POINT_SEC
  private lastAutoSave = 0

  constructor() {
    // 過去の学習版（強さ比べの見本）。
    const now = Date.now()
    const mk = (id: string, label: string, daysAgo: number, games: number, gain: number): VersionEntry => {
      const winRates = {} as Record<RoleKey, number>
      for (const r of ROLE_KEYS) winRates[r] = Math.min(0.9, BASE_RATES[r] + gain * (r === 'wolf' ? 1.2 : 0.8))
      return { id, label, savedAt: now - daysAgo * 86400000, totalGames: games, winRates }
    }
    this.versions = [mk('v0', 'ルールAI（基準）', 30, 0, 0), mk('v1', '第1回の学習', 5, 24000, 0.08), mk('v2', '第2回の学習', 2, 51000, 0.14)]
    for (const r of ROLE_KEYS) this.snap.perRole[r] = { history: [BASE_RATES[r], this.versions[2].winRates[r]], games: 51000 }
    this.snap.totalGames = 51000
    this.snap.iterations = 510
    this.snap.lastSavedAt = now - 2 * 86400000
    for (let i = 0; i < 6; i++) this.matches.push(this.mkSummary(i))
  }

  // 作った対戦は使い回す（1試合0.1秒ほどかかるため）。
  private matchCache = new Map<string, Match>()

  private runAndCache(seed: number): Match {
    const id = `m${seed}`
    const hit = this.matchCache.get(id)
    if (hit) return hit
    const { game: _game, ...m } = runMatch(seed)
    this.matchCache.set(id, m)
    // 古い対戦は捨てる（一覧に残る30件＋α）。
    if (this.matchCache.size > 40) this.matchCache.delete(this.matchCache.keys().next().value!)
    return m
  }

  private mkSummary(i: number): MatchSummary {
    const m = this.runAndCache(1000 + i)
    return { id: m.id, seed: m.seed, winner: m.winner, days: m.days, learnedRoles: m.learnedRoles }
  }

  getSnapshot(): Snapshot {
    return this.snap
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private emit() {
    this.snap = { ...this.snap }
    this.listeners.forEach((l) => l())
  }

  start(settings: TrainerSettings): void {
    if (this.snap.status !== 'idle') return
    this.settings = settings
    this.nextPointAt = POINT_SEC
    this.lastAutoSave = 0
    this.snap = { ...this.snap, status: 'running', elapsedSec: 0, targetSec: settings.runMinutes * 60, activeRoles: settings.targetRoles, lossHistory: [1.2] }
    this.timer = setInterval(() => this.tick(), TICK_MS)
    this.emit()
  }

  private tick() {
    const s = this.snap
    if (s.status !== 'running' || !this.settings) return
    const dt = (TICK_MS / 1000) * TIME_SCALE
    const elapsed = Math.min(s.targetSec, s.elapsedSec + dt)
    const gpm = 4200 + Math.round(this.rng() * 300)
    const games = Math.round((gpm / 60) * dt)
    const perRole = { ...s.perRole }
    let lossHistory = s.lossHistory
    let iterations = s.iterations
    while (this.nextPointAt <= elapsed) {
      this.nextPointAt += POINT_SEC
      iterations += 1
      for (const r of s.activeRoles) {
        const h = perRole[r].history
        const last = h[h.length - 1]
        // 伸びは徐々に鈍る。
        const gain = Math.max(0, 0.9 - last) * 0.012
        const next = Math.min(0.92, Math.max(0.05, last + gain + (this.rng() - 0.5) * 0.012))
        perRole[r] = { history: [...h, next], games: perRole[r].games }
      }
      const l = lossHistory[lossHistory.length - 1]
      lossHistory = [...lossHistory, Math.max(0.05, l * 0.985 + (this.rng() - 0.5) * 0.02)]
    }
    for (const r of s.activeRoles) perRole[r] = { ...perRole[r], games: perRole[r].games + Math.round(games / s.activeRoles.length) }
    this.snap = { ...s, elapsedSec: elapsed, totalGames: s.totalGames + games, iterations, gamesPerMin: gpm, perRole, lossHistory }
    // 新しい対戦ログを時々足す。
    if (this.rng() < 0.15) {
      this.matches = [this.mkSummary(2000 + Math.floor(this.rng() * 100000)), ...this.matches].slice(0, 30)
    }
    if (elapsed - this.lastAutoSave >= this.settings.autosaveMinutes * 60) this.saveNow()
    if (elapsed >= s.targetSec) {
      this.finish()
      return
    }
    this.emit()
  }

  saveNow(): void {
    this.lastAutoSave = this.snap.elapsedSec
    this.snap = { ...this.snap, lastSavedAt: Date.now() }
    this.emit()
  }

  private finish() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    const wr = {} as Record<RoleKey, number>
    for (const r of ROLE_KEYS) {
      const h = this.snap.perRole[r].history
      wr[r] = h[h.length - 1]
    }
    const n = this.versions.length
    this.versions = [...this.versions, { id: `v${n}`, label: `第${n}回の学習`, savedAt: Date.now(), totalGames: this.snap.totalGames, winRates: wr }]
    this.snap = { ...this.snap, status: 'idle', lastSavedAt: Date.now() }
    this.emit()
    if (this.settings?.notifyOnDone) {
      window.trainerApi?.notify('学習が終わりました', `第${n}回の学習が完了しました。`)
    }
  }

  async stopAndSave(): Promise<void> {
    if (this.snap.status !== 'running') return
    this.snap = { ...this.snap, status: 'saving' }
    this.emit()
    await new Promise((r) => setTimeout(r, 600))
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.snap = { ...this.snap, status: 'idle', lastSavedAt: Date.now() }
    this.emit()
  }

  listMatches(): MatchSummary[] {
    return this.matches
  }

  getMatch(id: string): Match {
    return this.runAndCache(Number(id.slice(1)))
  }

  listVersions(): VersionEntry[] {
    return this.versions
  }
}
