/**
 * 입력할 때마다 자동으로 저장하는 줄 세우기.
 * 사용 예:
 *   const autoSave = useAutoSave((view) => setView(view))
 *   autoSave.schedule('c:12', () => api.saveScore(projectId, pvId, 12, { gradeLevelId: 3 }), 0)
 *   const ok = await autoSave.flush() // 화면을 떠나기 전에 남은 저장을 끝낸다
 *
 * - 같은 key의 저장은 마지막 것만 보낸다(글자를 칠 때마다 보내지 않는다).
 * - 저장은 한 번에 하나씩 차례로 보낸다. 늦게 보낸 값이 먼저 보낸 값에 덮이지 않는다.
 * - 실패한 저장은 기억해 두었다가 retry()나 flush() 때 다시 보낸다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRunAction } from '../../hooks'

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

export interface AutoSaveState {
  status: AutoSaveStatus
  /** 마지막으로 저장에 성공한 시각 */
  savedAt: Date | null
  /** 실패했을 때 사용자에게 보여줄 문장(API가 준 문장 그대로) */
  errorMessage: string | null
}

export interface AutoSave<T> extends AutoSaveState {
  /** delayMs 뒤에 저장한다. 그 사이에 같은 key로 다시 부르면 앞의 것은 버린다. */
  schedule: (key: string, task: () => Promise<T>, delayMs?: number) => void
  /** 기다리는 저장과 실패한 저장을 지금 모두 보낸다. 전부 저장되면 true */
  flush: () => Promise<boolean>
  /** 실패한 저장을 다시 보낸다 */
  retry: () => void
}

interface Waiting<T> {
  task: () => Promise<T>
  timer: ReturnType<typeof setTimeout>
}

export function useAutoSave<T>(onSaved: (result: T) => void, onLeave?: () => void): AutoSave<T> {
  const { run } = useRunAction()
  const [state, setState] = useState<AutoSaveState>({ status: 'idle', savedAt: null, errorMessage: null })

  const waiting = useRef(new Map<string, Waiting<T>>())
  const failed = useRef(new Map<string, () => Promise<T>>())
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const active = useRef(0)
  const lastError = useRef<string | null>(null)
  const onSavedRef = useRef(onSaved)
  const onLeaveRef = useRef(onLeave)
  useEffect(() => {
    onSavedRef.current = onSaved
    onLeaveRef.current = onLeave
  })

  const send = useCallback(
    (key: string, task: () => Promise<T>): Promise<unknown> => {
      active.current += 1
      setState((prev) => (prev.status === 'saving' ? prev : { ...prev, status: 'saving' }))
      const next = chain.current.then(async () => {
        // 알림은 띄우지 않는다. 결과는 아래 고정 막대에 보여준다.
        const result = await run(task, { silentError: true, notify: false })
        if (result.ok) {
          // 저장은 차례로 보내므로, 같은 항목의 예전 실패는 이 성공으로 해결된 것이다.
          failed.current.delete(key)
          onSavedRef.current(result.data)
        } else {
          // 원인을 알 수 없는 실패는 일반 문구가 겹치지 않게 비워 두고, 화면이 다시 저장하는 방법을 안내한다.
          lastError.current = result.code === 'UNKNOWN' ? null : result.message
          // 그 사이에 같은 항목을 다시 고쳤으면 새 값이 곧 저장되므로 실패로 남기지 않는다.
          if (!waiting.current.has(key)) failed.current.set(key, task)
        }
        active.current -= 1
        if (active.current > 0) return
        if (failed.current.size > 0) {
          setState((prev) => ({ ...prev, status: 'failed', errorMessage: lastError.current }))
        } else {
          setState({ status: 'saved', savedAt: new Date(), errorMessage: null })
        }
      })
      chain.current = next
      return next
    },
    [run],
  )

  const schedule = useCallback(
    (key: string, task: () => Promise<T>, delayMs = 0) => {
      const previous = waiting.current.get(key)
      if (previous) clearTimeout(previous.timer)
      // 새로 고친 값이 실패했던 값을 대신한다.
      failed.current.delete(key)
      const timer = setTimeout(() => {
        waiting.current.delete(key)
        void send(key, task)
      }, delayMs)
      waiting.current.set(key, { task, timer })
    },
    [send],
  )

  /** 기다리는 저장과 실패한 저장을 모두 줄에 넣는다. 넣은 것이 있으면 true */
  const sendAll = useCallback((): boolean => {
    const tasks: [string, () => Promise<T>][] = []
    for (const [key, task] of failed.current) tasks.push([key, task])
    failed.current.clear()
    for (const [key, entry] of waiting.current) {
      clearTimeout(entry.timer)
      tasks.push([key, entry.task])
    }
    waiting.current.clear()
    for (const [key, task] of tasks) void send(key, task)
    return tasks.length > 0
  }, [send])

  const flush = useCallback(async (): Promise<boolean> => {
    sendAll()
    // 줄이 다 빌 때까지 기다린다(기다리는 동안 새로 들어온 것도 포함).
    let current: Promise<unknown>
    do {
      current = chain.current
      await current
    } while (current !== chain.current)
    return failed.current.size === 0
  }, [sendAll])

  const retry = useCallback(() => {
    sendAll()
  }, [sendAll])

  // 화면을 떠날 때 아직 보내지 않은 저장을 보낸다. 보낸 것이 있으면 끝난 뒤 onLeave를 부른다.
  useEffect(() => {
    return () => {
      if (!sendAll()) return
      void chain.current.then(() => onLeaveRef.current?.())
    }
  }, [sendAll])

  return useMemo(() => ({ ...state, schedule, flush, retry }), [state, schedule, flush, retry])
}
