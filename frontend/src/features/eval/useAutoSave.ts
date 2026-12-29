/**
 * 평가 화면이 저장 줄(saveLine)을 쓰는 훅. 입력할 때마다 자동으로 저장한다.
 * 사용 예:
 *   const autoSave = useAutoSave(saveLine, String(projectVendorId), view.resetAt)
 *   autoSave.schedule('c:12', { score: 8.5 }, (patch) => api.saveScore(projectId, pvId, 12, patch), 600)
 *   const ok = await autoSave.flush() // 다음 화면으로 가기 전에 남은 저장을 끝낸다
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { AutoSaveState, SaveLine, SavePatch } from './saveLine'

export interface AutoSave<T> extends AutoSaveState {
  /** 실패한 뒤 아직 저장에 성공하지 못한 값이 있는지. 다시 보내는 중에도 true */
  hasFailed: boolean
  /** delayMs 뒤에 patch를 저장한다. 같은 key로 아직 저장하지 못한 patch가 있으면 그 위에 덮어 합친다. */
  schedule: <P extends object>(key: string, patch: P, send: (patch: P) => Promise<T>, delayMs?: number) => void
  /** 아직 보내지 않은 값을 버린다. fields를 주면 그 값만 버리고 나머지는 저장한다. */
  cancel: (key: string, fields?: string[]) => void
  /** 이 key에 끝나지 않았거나 실패한 저장이 있으면 그 값. 없으면 null */
  unsaved: (key: string) => SavePatch | null
  /** 기다리는 저장을 지금 보낸다. 실패한 저장은 건드리지 않는다. */
  sendWaiting: () => void
  /** 기다리는 저장과 실패한 저장을 지금 모두 보낸다. 전부 저장되면 true */
  flush: () => Promise<boolean>
}

export function useAutoSave<T>(line: SaveLine<T>, scope: string, resetAt: string | null): AutoSave<T> {
  useSyncExternalStore(line.subscribe, line.version)
  useEffect(() => line.enter(scope), [line, scope])

  const actions = useMemo<Omit<AutoSave<T>, keyof AutoSaveState | 'hasFailed'>>(
    () => ({
      schedule: (key, patch, send, delayMs = 0) =>
        line.schedule({ scope, key, patch: patch as SavePatch, send: send as unknown as (patch: SavePatch) => Promise<T>, resetAt }, delayMs),
      cancel: (key, fields) => line.cancel(scope, key, fields),
      unsaved: (key) => line.unsaved(scope, key),
      sendWaiting: () => line.sendWaiting(scope),
      flush: () => line.flush(scope),
    }),
    [line, scope, resetAt],
  )
  return { ...line.stateOf(scope), hasFailed: line.hasFailed(scope), ...actions }
}
