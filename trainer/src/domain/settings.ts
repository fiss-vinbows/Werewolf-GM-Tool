import { ROLE_KEYS, type RoleKey, type TrainerSettings } from './types'

export const MIN_RUN_MINUTES = 5
export const MAX_RUN_MINUTES = 180
export const MIN_AUTOSAVE_MINUTES = 1
export const MAX_AUTOSAVE_MINUTES = 60

export function defaultSettings(dataDir = ''): TrainerSettings {
  return {
    dataDir,
    targetRoles: ['wolf'],
    opponent: 'mix',
    runMinutes: 45,
    autosaveMinutes: 5,
    keepAwake: true,
    notifyOnDone: true,
  }
}

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo
  return Math.min(hi, Math.max(lo, Math.round(n)))
}

// 保存データや入力値を、安全な設定値に整える。
export function normalizeSettings(raw: Partial<TrainerSettings> | null | undefined, fallbackDir = ''): TrainerSettings {
  const d = defaultSettings(fallbackDir)
  if (!raw) return d
  const roles = Array.isArray(raw.targetRoles)
    ? ROLE_KEYS.filter((r) => (raw.targetRoles as RoleKey[]).includes(r))
    : d.targetRoles
  return {
    dataDir: typeof raw.dataDir === 'string' && raw.dataDir ? raw.dataDir : d.dataDir,
    targetRoles: roles.length > 0 ? roles : d.targetRoles,
    opponent: raw.opponent === 'rule' || raw.opponent === 'past' || raw.opponent === 'mix' ? raw.opponent : d.opponent,
    runMinutes: clamp(raw.runMinutes ?? d.runMinutes, MIN_RUN_MINUTES, MAX_RUN_MINUTES),
    autosaveMinutes: clamp(raw.autosaveMinutes ?? d.autosaveMinutes, MIN_AUTOSAVE_MINUTES, MAX_AUTOSAVE_MINUTES),
    keepAwake: raw.keepAwake ?? d.keepAwake,
    notifyOnDone: raw.notifyOnDone ?? d.notifyOnDone,
  }
}

// 開始できない理由（なければnull）。
export function startBlocker(s: TrainerSettings): string | null {
  if (!s.dataDir) return '保存先フォルダを選んでください。'
  if (s.targetRoles.length === 0) return '鍛える役職を1つ以上選んでください。'
  return null
}
