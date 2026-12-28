/**
 * 서버에서 읽은 값을 바탕으로 한 편집값(draft).
 * - 고치지 않았으면 저장된 값을 그대로 따라간다.
 * - 고치는 중에 저장된 값이 바뀌면(다른 관리자나 다른 창의 저장) 내 입력을 남기고 conflict로 알린다.
 *   화면은 DraftConflictNotice로 저장된 내용을 불러올지(reset) 고르게 한다.
 * - 내가 저장했으면 commit을 불러, 이어서 다시 읽은 값을 다른 관리자의 저장과 구분한다.
 *
 * 사용 예:
 *   const grades = useDraft(savedGrades); grades.set(next); grades.dirty; grades.reset()
 *   const result = await run(() => api.save(value)); if (result.ok) grades.commit(value, toDraft(result.data))
 */
import { useCallback, useState } from 'react'

export interface Draft<T> {
  value: T
  set: (next: T | ((current: T) => T)) => void
  /** 지금 알고 있는 저장된 값 */
  base: T
  /** 저장된 값과 다르면 true */
  dirty: boolean
  /** 고치는 동안 다른 곳에서 저장했으면 true. reset이나 commit을 부르면 풀린다. */
  conflict: boolean
  /** 저장된 값으로 되돌린다 */
  reset: () => void
  /** 저장에 성공했을 때. sent는 보낸 편집값, stored는 저장된 값이다. 그사이 더 고친 내용은 남는다. */
  commit: (sent: T, stored: T) => void
}

interface State<T> {
  /** 마지막으로 본 saved */
  seen: string
  base: T
  value: T
  conflict: boolean
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** same: 두 값을 같은 내용으로 볼지. 기본은 JSON이 같을 때 */
export function useDraft<T>(saved: T, same: (a: T, b: T) => boolean = sameJson): Draft<T> {
  const savedSignature = JSON.stringify(saved)
  const [stored, setState] = useState<State<T>>({ seen: savedSignature, base: saved, value: saved, conflict: false })

  // 저장된 값이 바뀌었으면 맞춘다(렌더 중 상태 맞춤).
  let state = stored
  if (state.seen !== savedSignature) {
    const follow = same(state.value, state.base) || same(state.value, saved)
    state = {
      seen: savedSignature,
      base: saved,
      value: follow ? saved : state.value,
      conflict: !follow && (state.conflict || !same(saved, state.base)),
    }
    setState(state)
  }

  const set = useCallback((next: T | ((current: T) => T)) => {
    setState((current) => ({
      ...current,
      value: typeof next === 'function' ? (next as (current: T) => T)(current.value) : next,
    }))
  }, [])

  const reset = useCallback(() => {
    setState((current) => ({ ...current, value: current.base, conflict: false }))
  }, [])

  const commit = useCallback((sent: T, next: T) => {
    setState((current) => ({
      ...current,
      base: next,
      value: sameJson(current.value, sent) ? next : current.value,
      conflict: false,
    }))
  }, [])

  const dirty = !same(state.value, state.base)
  return { value: state.value, set, base: state.base, dirty, conflict: state.conflict && dirty, reset, commit }
}
