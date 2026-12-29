/**
 * 사용 예:
 *   const { run, pending } = useRunAction()
 *   const result = await run(() => api.openProject(id), { successMessage: '평가를 개시했습니다.' })
 *   if (!result.ok && result.code === 'CHECK_FAILED') setChecks(result.checks)
 */
import { useCallback, useState } from 'react'
import { ApiError } from '../api/contract'
import type { ApiErrorCode, CheckItem } from '../api/contract'
import { useToast } from '../ui/Toast'
import { notifyDataChanged, notifyUnauthenticated } from './events'

export type ActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false
      /** ApiError가 아니면 'UNKNOWN' */
      code: ApiErrorCode | 'UNKNOWN'
      /** 사용자에게 보여준(보여줄) 문장 */
      message: string
      /** CHECK_FAILED일 때 통과하지 못한 점검 항목. 그 밖에는 빈 배열 */
      checks: CheckItem[]
      error: Error
    }

export interface RunActionOptions<T = unknown> {
  /** 성공하면 띄울 알림. 결과의 값을 넣으려면 함수로 준다. */
  successMessage?: string | ((data: T) => string)
  /** true면 실패해도 알림을 띄우지 않는다(화면이 직접 오류를 보여줄 때) */
  silentError?: boolean
  /** false면 성공해도 자료 변경을 알리지 않는다(자동 저장처럼 잦은 동작). 기본 true */
  notify?: boolean
}

const UNKNOWN_MESSAGE = '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'

/** 예외를 ActionResult의 실패 모양으로 바꾼다. 화면에서 직접 try/catch할 때도 쓸 수 있다. */
export function toActionFailure(e: unknown): Extract<ActionResult<never>, { ok: false }> {
  if (e instanceof ApiError) {
    return { ok: false, code: e.code, message: e.message || UNKNOWN_MESSAGE, checks: e.details ?? [], error: e }
  }
  const error = e instanceof Error ? e : new Error(String(e))
  return { ok: false, code: 'UNKNOWN', message: UNKNOWN_MESSAGE, checks: [], error }
}

/**
 * 저장, 삭제, 확정 같은 동작을 실행한다. 예외를 던지지 않고 결과로 돌려준다.
 * - 실패하면 ApiError의 문장을 알림으로 보여준다. CHECK_FAILED면 checks에 점검 항목이 담긴다.
 * - 성공하면 열려 있는 useApiQuery가 다시 불러오도록 알린다.
 */
export function useRunAction(): {
  run: <T>(fn: () => Promise<T>, options?: RunActionOptions<T>) => Promise<ActionResult<T>>
  /** 실행 중인 동작이 있으면 true */
  pending: boolean
} {
  const toast = useToast()
  const [pendingCount, setPendingCount] = useState(0)

  const run = useCallback(
    async <T>(fn: () => Promise<T>, options: RunActionOptions<T> = {}): Promise<ActionResult<T>> => {
      setPendingCount((n) => n + 1)
      try {
        const data = await fn()
        const { successMessage } = options
        if (successMessage) toast.success(typeof successMessage === 'function' ? successMessage(data) : successMessage)
        if (options.notify !== false) notifyDataChanged()
        return { ok: true, data }
      } catch (e) {
        const failure = toActionFailure(e)
        if (failure.code === 'UNKNOWN') console.error(e)
        if (failure.code === 'UNAUTHENTICATED') notifyUnauthenticated()
        if (!options.silentError) toast.error(failure.message)
        return failure
      } finally {
        setPendingCount((n) => Math.max(0, n - 1))
      }
    },
    [toast],
  )

  return { run, pending: pendingCount > 0 }
}
