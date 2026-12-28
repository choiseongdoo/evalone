/**
 * 표의 칸별 편집값. 저장된 값 위에 사용자가 고친 칸만 덧씌워 들고 있는다.
 * 자료를 다시 불러와도(다른 칸 저장, 다른 탭의 변경) 아직 저장하지 않은 칸은 그대로 남고,
 * 여러 칸을 차례로 저장하다 중간에 실패해도 남은 칸의 입력이 사라지지 않는다.
 *
 * 사용 예:
 *   const edits = useEdits<number | null>()
 *   const value = edits.get(key, saved)
 *   edits.set(key, next, saved)   // 저장된 값과 같아지면 편집 목록에서 빠진다
 *   edits.clear([key])            // 저장에 성공한 칸
 */
import { useCallback, useState } from 'react'

export interface Edits<T> {
  /** 고친 칸이면 고친 값, 아니면 저장된 값 */
  get: (key: string, saved: T) => T
  has: (key: string) => boolean
  set: (key: string, value: T, saved: T) => void
  clear: (keys: string[]) => void
  /** 고친 칸의 열쇠 */
  keys: string[]
}

export function useEdits<T>(): Edits<T> {
  const [edits, setEdits] = useState<Record<string, T>>({})

  const get = useCallback((key: string, saved: T): T => (Object.hasOwn(edits, key) ? edits[key] : saved), [edits])
  const has = useCallback((key: string): boolean => Object.hasOwn(edits, key), [edits])

  const set = useCallback((key: string, value: T, saved: T) => {
    setEdits((current) => {
      const next = { ...current }
      if (JSON.stringify(value) === JSON.stringify(saved)) delete next[key]
      else next[key] = value
      return next
    })
  }, [])

  const clear = useCallback((keys: string[]) => {
    setEdits((current) => {
      const next = { ...current }
      for (const key of keys) delete next[key]
      return next
    })
  }, [])

  return { get, has, set, clear, keys: Object.keys(edits) }
}
