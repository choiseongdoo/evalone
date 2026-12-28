/**
 * 사용 예: const q = useApiQuery(() => api.getProgress(projectId), [projectId], { pollMs: 10000 })
 *          q.data, q.error, q.loading, q.reload()
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { ApiError } from '../api/contract'
import { notifyUnauthenticated, onLocalDataChanged } from './events'

export interface ApiQueryOptions {
  /** 주면 이 간격(ms)으로 다시 불러온다. 화면이 가려져 있는 동안은 쉰다. */
  pollMs?: number
  /** false면 불러오지 않는다(필요한 값이 아직 없을 때). 기본 true */
  enabled?: boolean
  /** false면 자료 변경 알림(api.onDataChanged)에 반응하지 않는다. 기본 true */
  watch?: boolean
}

export interface ApiQueryResult<T> {
  /** 아직 못 불러왔으면 undefined. 다시 불러오는 동안에는 이전 값을 그대로 둔다. */
  data: T | undefined
  /** 마지막 시도가 실패했으면 그 오류(ApiError일 수 있다) */
  error: Error | null
  /** 처음 불러오는 중(또는 deps가 바뀌어 새로 불러오는 중) */
  loading: boolean
  /** 화면을 비우지 않고 다시 불러온다. 끝나면 resolve된다. */
  reload: () => Promise<void>
}

interface State<T> {
  data: T | undefined
  error: Error | null
  loading: boolean
}

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e))
}

/** 자료 변경 알림이 잇달아 와도 한 번만 다시 불러오도록 모으는 시간 */
const COALESCE_MS = 30

/**
 * API에서 자료를 읽는다. deps가 바뀌면 새로 읽고, 자료가 바뀌었다는 알림
 * (다른 탭 포함: api.onDataChanged, 같은 탭: useRunAction의 성공)이나 pollMs마다 조용히 다시 읽는다.
 */
export function useApiQuery<T>(
  fn: () => Promise<T>,
  deps: readonly unknown[],
  options: ApiQueryOptions = {},
): ApiQueryResult<T> {
  const { pollMs, enabled = true, watch = true } = options
  const [state, setState] = useState<State<T>>({ data: undefined, error: null, loading: enabled })
  const fnRef = useRef(fn)
  const seq = useRef(0)

  // 항상 최신 fn을 부른다(아래 effect들보다 먼저 선언해 먼저 실행되게 한다).
  useEffect(() => {
    fnRef.current = fn
  })

  const run = useCallback(async (silent: boolean): Promise<void> => {
    const mine = ++seq.current
    if (!silent) setState({ data: undefined, error: null, loading: true })
    try {
      const data = await fnRef.current()
      if (mine !== seq.current) return
      setState({ data, error: null, loading: false })
    } catch (e) {
      if (mine !== seq.current) return
      const error = toError(e)
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') notifyUnauthenticated()
      // 조용히 다시 읽다가 실패하면 보던 자료는 남겨 둔다.
      setState((prev) => ({ data: silent ? prev.data : undefined, error, loading: false }))
    }
  }, [])

  useEffect(() => {
    if (!enabled) {
      seq.current += 1
      setState({ data: undefined, error: null, loading: false })
      return
    }
    void run(false)
    return () => {
      // 늦게 도착한 응답을 버린다.
      seq.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled, run])

  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      if (timer !== null) return
      timer = setTimeout(() => {
        timer = null
        void run(true)
      }, COALESCE_MS)
    }
    const unsubscribers: (() => void)[] = []
    if (watch) {
      unsubscribers.push(api.onDataChanged(schedule))
      unsubscribers.push(
        onLocalDataChanged(() => {
          // 저장하기 전에 읽기 시작한 응답이 늦게 도착해 옛 값으로 되돌리지 않게 버린다.
          seq.current += 1
          schedule()
        }),
      )
    }
    let interval: ReturnType<typeof setInterval> | null = null
    if (pollMs !== undefined && pollMs > 0) {
      interval = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return
        schedule()
      }, pollMs)
    }
    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe())
      if (interval !== null) clearInterval(interval)
      if (timer !== null) clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled, watch, pollMs, run])

  const reload = useCallback(() => run(true), [run])

  return { data: state.data, error: state.error, loading: state.loading, reload }
}
