import { create } from 'zustand'
import { DemoBackend } from './demo/demoBackend'
import { electronApi, type Backend } from './api'
import { defaultSettings, normalizeSettings, startBlocker } from './domain/settings'
import type { Snapshot, TrainerSettings } from './domain/types'

export type Screen = 'progress' | 'log' | 'settings' | 'compare'

const SETTINGS_KEY = 'trainer.settings.v1'

export const backend: Backend = new DemoBackend()

function loadSettings(): TrainerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    return normalizeSettings(raw ? JSON.parse(raw) : null)
  } catch {
    return defaultSettings()
  }
}

type State = {
  screen: Screen
  settings: TrainerSettings
  snapshot: Snapshot
  setScreen: (s: Screen) => void
  updateSettings: (patch: Partial<TrainerSettings>) => void
  start: () => string | null
  stop: () => Promise<void>
}

export const useTrainerStore = create<State>((set, get) => ({
  screen: 'progress',
  settings: loadSettings(),
  snapshot: backend.getSnapshot(),
  setScreen: (screen) => set({ screen }),
  updateSettings: (patch) => {
    const settings = normalizeSettings({ ...get().settings, ...patch })
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    set({ settings })
  },
  start: () => {
    const { settings } = get()
    const blocker = startBlocker(settings)
    if (blocker) return blocker
    backend.start(settings)
    return null
  },
  stop: () => backend.stopAndSave(),
}))

// バックエンドの更新を画面へ反映し、Electron側へ状態を伝える。
let prevStatus = backend.getSnapshot().status
backend.subscribe(() => {
  const snapshot = backend.getSnapshot()
  useTrainerStore.setState({ snapshot })
  if (snapshot.status !== prevStatus) {
    prevStatus = snapshot.status
    const running = snapshot.status !== 'idle'
    electronApi?.setRunning(running)
    electronApi?.keepAwake(running && useTrainerStore.getState().settings.keepAwake)
  }
})

// 閉じる確認で「保存して止める」が選ばれたら、保存してから知らせる。
electronApi?.onStopAndSave(async () => {
  await backend.stopAndSave()
  electronApi?.notifySaved()
})

// 保存先の既定値（Electronのみ）。
// ブラウザで開いた時（画面確認用）は仮の保存先を入れる。
const dirPromise = electronApi ? electronApi.defaultDataDir() : Promise.resolve('（ブラウザ確認用・保存されません）')
void dirPromise.then((dir) => {
  const s = useTrainerStore.getState().settings
  if (!s.dataDir) useTrainerStore.getState().updateSettings({ dataDir: dir })
})
