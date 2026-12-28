/**
 * 서버에서 읽은 값을 바탕으로 한 편집값(draft).
 * 저장된 값이 달라지면(내 저장, 다른 사업에서 복사, 다른 탭의 변경) 편집값을 새 값으로 되돌리고,
 * 저장된 값이 그대로면(다른 구역만 저장한 경우) 편집 중인 내용을 그대로 둔다.
 *
 * 사용 예: const grades = useDraft(savedGrades); grades.set(next); grades.dirty; grades.reset()
 */
import { useCallback, useState } from 'react'

export interface Draft<T> {
  value: T
  set: (next: T | ((current: T) => T)) => void
  /** 저장된 값과 다르면 true */
  dirty: boolean
  /** 저장된 값으로 되돌린다 */
  reset: () => void
}

export function useDraft<T>(saved: T): Draft<T> {
  const savedSignature = JSON.stringify(saved)
  const [state, setState] = useState({ signature: savedSignature, value: saved })

  // 저장된 값이 바뀌면 편집값을 버리고 새 값에서 다시 시작한다(렌더 중 상태 맞춤).
  if (state.signature !== savedSignature) setState({ signature: savedSignature, value: saved })
  const value = state.signature === savedSignature ? state.value : saved

  const set = useCallback((next: T | ((current: T) => T)) => {
    setState((current) => ({
      signature: current.signature,
      value: typeof next === 'function' ? (next as (current: T) => T)(current.value) : next,
    }))
  }, [])

  const reset = useCallback(() => {
    setState((current) => ({ signature: current.signature, value: JSON.parse(current.signature) as T }))
  }, [])

  return { value, set, dirty: JSON.stringify(value) !== savedSignature, reset }
}
