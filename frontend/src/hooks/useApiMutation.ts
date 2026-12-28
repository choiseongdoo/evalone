/**
 * 사용 예:
 *   const save = useApiMutation((input: VendorInput) => api.createVendor(input), { successMessage: '등록했습니다.' })
 *   const result = await save.mutate(input)   // save.pending, save.checks, save.error
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CheckItem } from '../api/contract'
import { useRunAction } from './useRunAction'
import type { ActionResult, RunActionOptions } from './useRunAction'

export interface ApiMutation<A extends unknown[], T> {
  /** 실행한다. 예외를 던지지 않고 결과를 돌려준다. */
  mutate: (...args: A) => Promise<ActionResult<T>>
  pending: boolean
  /** 마지막 실행이 CHECK_FAILED였으면 통과하지 못한 점검 항목 */
  checks: CheckItem[]
  /** 마지막 실행이 실패했으면 그 문장 */
  error: string | null
  /** checks와 error를 지운다 */
  reset: () => void
}

/** 한 가지 동작을 묶어 두고 여러 번 실행할 때 쓴다. 동작이 여러 가지면 useRunAction이 편하다. */
export function useApiMutation<A extends unknown[], T>(
  fn: (...args: A) => Promise<T>,
  options?: RunActionOptions,
): ApiMutation<A, T> {
  const { run, pending } = useRunAction()
  const [checks, setChecks] = useState<CheckItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const fnRef = useRef(fn)
  const optionsRef = useRef(options)
  useEffect(() => {
    fnRef.current = fn
    optionsRef.current = options
  })

  const mutate = useCallback(
    async (...args: A): Promise<ActionResult<T>> => {
      const result = await run(() => fnRef.current(...args), optionsRef.current)
      if (result.ok) {
        setChecks([])
        setError(null)
      } else {
        setChecks(result.checks)
        setError(result.message)
      }
      return result
    },
    [run],
  )

  const reset = useCallback(() => {
    setChecks([])
    setError(null)
  }, [])

  return { mutate, pending, checks, error, reset }
}
