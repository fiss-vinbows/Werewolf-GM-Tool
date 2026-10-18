// 音声の試作（段階1）のデータを、その端末のブラウザ内（IndexedDB）に保存する。
// 仕様案 5-2・12-5：声のデータは端末の中だけに置き、書き出しには含めない。許諾を得た録音だけを保存する。
// ・enroll：声の登録用の録音（話者ごと）。モデルを変えても登録し直さずに済むよう、音声のまま残す。
// ・segments：判定テスト中の発言ごとの録音と、GMが付けた正解（発言者ボタン）。

const DB_NAME = 'wolf-voice'
const DB_VERSION = 1

export type EnrollClip = { id: string; speaker: string; createdAt: string; audio: Float32Array }

export type SegmentRecord = {
  id: string
  sessionId: string
  createdAt: string
  durationSec: number
  audio: Float32Array
  truth: string | null // GMが発言者ボタンで指定した正解（なければnull）
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('enroll')) db.createObjectStore('enroll', { keyPath: 'id' }).createIndex('speaker', 'speaker')
      if (!db.objectStoreNames.contains('segments')) db.createObjectStore('segments', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(store: 'enroll' | 'segments', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode)
    const req = fn(t.objectStore(store))
    t.oncomplete = () => {
      db.close()
      resolve(req ? req.result : undefined)
    }
    t.onerror = () => {
      db.close()
      reject(t.error)
    }
  })
}

export const voiceDb = {
  addEnroll: (clip: EnrollClip) => tx('enroll', 'readwrite', (s) => s.put(clip)),
  listEnroll: async () => ((await tx('enroll', 'readonly', (s) => s.getAll())) ?? []) as EnrollClip[],
  // 話者の登録用の録音をすべて消す（登録し直すとき）。
  clearEnroll: async (speaker: string) => {
    const clips = (await voiceDb.listEnroll()).filter((c) => c.speaker === speaker)
    await tx('enroll', 'readwrite', (s) => {
      for (const c of clips) s.delete(c.id)
    })
  },
  addSegment: (seg: SegmentRecord) => tx('segments', 'readwrite', (s) => s.put(seg)),
  listSegments: async () => ((await tx('segments', 'readonly', (s) => s.getAll())) ?? []) as SegmentRecord[],
  setTruth: async (id: string, truth: string | null) => {
    const all = await voiceDb.listSegments()
    const seg = all.find((x) => x.id === id)
    if (seg) await voiceDb.addSegment({ ...seg, truth })
  },
  clearSegments: () => tx('segments', 'readwrite', (s) => s.clear()),
  clearAll: async () => {
    await tx('enroll', 'readwrite', (s) => s.clear())
    await tx('segments', 'readwrite', (s) => s.clear())
  },
}
