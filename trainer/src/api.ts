// 画面と学習エンジンの間の窓口。
// いまはデモ実装だけ。あとで本物の学習エンジンに差し替える。
import type { Match, MatchSummary, Snapshot, TrainerSettings, VersionEntry } from './domain/types'

export interface Backend {
  getSnapshot(): Snapshot
  subscribe(cb: () => void): () => void
  start(settings: TrainerSettings): void
  // 止めて、途中経過を保存する。
  stopAndSave(): Promise<void>
  listMatches(): MatchSummary[]
  getMatch(id: string): Match
  listVersions(): VersionEntry[]
  // 手元で今すぐ保存する。
  saveNow(): void
}

// Electron の窓口（ブラウザで開いた時は無い）。
export type TrainerApi = {
  setRunning(v: boolean): void
  keepAwake(on: boolean): Promise<boolean>
  notify(title: string, body: string): Promise<void>
  defaultDataDir(): Promise<string>
  pickDataDir(): Promise<string | null>
  onStopAndSave(cb: () => void): () => void
  notifySaved(): void
}

declare global {
  interface Window {
    trainerApi?: TrainerApi
  }
}

export const electronApi: TrainerApi | undefined = typeof window !== 'undefined' ? window.trainerApi : undefined
