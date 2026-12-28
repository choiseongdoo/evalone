/**
 * 표의 칸별 편집값. 저장된 값 위에 사용자가 고친 것만 덧씌워 들고 있는다.
 * - 칸 하나에 값이 여럿이면(점수와 근거) 고친 값만 남기고, 고치지 않은 값은 새로 읽은 값을 따라간다.
 * - 고치는 중에 같은 칸을 다른 관리자가 저장했으면 입력을 남기고 conflicts로 알린다.
 * - 여러 칸을 차례로 저장하다 일부만 성공해도 저장된 칸은 저장한 값을, 남은 칸은 입력을 보여준다.
 *
 * 사용 예:
 *   const edits = useEdits(view, bidRows)            // bidRows(view): 칸의 열쇠 → 저장된 값
 *   edits.get(key).bidPrice; edits.set(key, { bidPrice }); edits.clear([key])
 *   edits.begin(keys)                                // 저장하기 직전
 *   edits.finish(saved); notifyDataChanged()         // 끝났을 때(실패해도). saved는 저장에 성공한 칸의 저장된 값
 */
import { useCallback, useState } from 'react'

export interface Edits<T extends object> {
  /** 화면에 보일 값: 저장된 값에 고친 값을 덧씌운 것 */
  get: (key: string) => T
  /** 지금 알고 있는 저장된 값. 방금 저장한 칸은 다시 읽기 전에도 저장한 값이다. */
  stored: (key: string) => T
  has: (key: string) => boolean
  /** 저장된 값과 같아지면 편집 목록에서 빠진다. */
  set: (key: string, change: Partial<T>) => void
  /** 고친 것을 버린다. */
  clear: (keys: string[]) => void
  begin: (keys: string[]) => void
  finish: (saved: Record<string, T>) => void
  /** 고친 칸의 열쇠 */
  keys: string[]
  /** 고친 칸 가운데 그사이 다른 관리자가 저장한 칸의 열쇠 */
  conflicts: string[]
}

interface State<S, T> {
  /** 마지막으로 본 자료. 다시 읽을 때마다 새 객체가 온다. */
  source: S
  stored: Record<string, T>
  edits: Record<string, Partial<T>>
  /** 저장 중인 칸과 보낸 값 */
  sending: Record<string, T>
  conflicts: string[]
}

function fieldsOf<T extends object>(row: Partial<T>): (keyof T)[] {
  return Object.keys(row) as (keyof T)[]
}

/** 고친 값에서 base와 같은 것을 뺀다. 남는 것이 없으면 null */
function without<T extends object>(edit: Partial<T>, base: T): Partial<T> | null {
  const rest: Partial<T> = {}
  for (const field of fieldsOf<T>(edit)) if (edit[field] !== base[field]) rest[field] = edit[field]
  return fieldsOf<T>(rest).length > 0 ? rest : null
}

/** 새로 읽은 자료에 맞춘다. */
function follow<S, T extends object>(state: State<S, T>, source: S, saved: Record<string, T>): State<S, T> {
  const next: State<S, T> = { ...state, source, stored: { ...saved }, edits: {}, conflicts: [] }
  // 저장 중인 칸은 내가 보낸 값이 읽힌 것인지 알 수 없으므로 finish까지 그대로 둔다.
  for (const key of Object.keys(state.sending)) next.stored[key] = state.stored[key]
  for (const [key, edit] of Object.entries(state.edits)) {
    if (!Object.hasOwn(next.stored, key)) continue
    const before = state.stored[key]
    const now = next.stored[key]
    const rest = Object.hasOwn(state.sending, key) ? edit : without(edit, now)
    if (rest === null) continue
    next.edits[key] = rest
    if (state.conflicts.includes(key) || fieldsOf<T>(now).some((field) => now[field] !== before[field])) next.conflicts.push(key)
  }
  return next
}

/** source: 읽은 자료(다시 읽을 때만 바뀌는 객체), rowsOf: 그 자료에서 칸마다 저장된 값을 꺼내는 함수 */
export function useEdits<S, T extends object>(source: S, rowsOf: (source: S) => Record<string, T>): Edits<T> {
  const [held, setState] = useState<State<S, T>>(() => ({ source, stored: rowsOf(source), edits: {}, sending: {}, conflicts: [] }))

  // 다시 읽었으면 맞춘다(렌더 중 상태 맞춤).
  let state = held
  if (state.source !== source) {
    state = follow(state, source, rowsOf(source))
    setState(state)
  }

  const get = useCallback((key: string): T => ({ ...state.stored[key], ...state.edits[key] }), [state])
  const stored = useCallback((key: string): T => state.stored[key], [state])
  const has = useCallback((key: string): boolean => Object.hasOwn(state.edits, key), [state])

  const clear = useCallback((keys: string[]) => {
    setState((current) => ({
      ...current,
      edits: Object.fromEntries(Object.entries(current.edits).filter(([key]) => !keys.includes(key))),
      conflicts: current.conflicts.filter((key) => !keys.includes(key)),
    }))
  }, [])

  const set = useCallback((key: string, change: Partial<T>) => {
    setState((current) => {
      const { [key]: before, ...edits } = current.edits
      const edit: Partial<T> = { ...before, ...change }
      // 저장하는 동안 원래 값으로 되돌린 것도 고친 것이다. 곧 저장된 값이 바뀐다.
      const rest = Object.hasOwn(current.sending, key) ? edit : without(edit, current.stored[key])
      if (rest !== null) return { ...current, edits: { ...edits, [key]: rest } }
      return { ...current, edits, conflicts: current.conflicts.filter((row) => row !== key) }
    })
  }, [])

  const begin = useCallback((keys: string[]) => {
    setState((current) => ({
      ...current,
      sending: Object.fromEntries(keys.map((key) => [key, { ...current.stored[key], ...current.edits[key] }])),
    }))
  }, [])

  const finish = useCallback((saved: Record<string, T>) => {
    setState((current) => {
      const next: State<S, T> = { ...current, stored: { ...current.stored, ...saved }, edits: { ...current.edits }, sending: {} }
      for (const [key, sent] of Object.entries(current.sending)) {
        let edit: Partial<T> | null = current.edits[key] ?? null
        // 보낸 값 그대로면 저장된 것이고, 그사이 더 고쳤으면 남긴다.
        if (edit !== null && Object.hasOwn(saved, key)) edit = without(edit, sent)
        if (edit !== null) edit = without(edit, next.stored[key])
        if (edit === null) delete next.edits[key]
        else next.edits[key] = edit
      }
      next.conflicts = current.conflicts.filter((key) => Object.hasOwn(next.edits, key) && !Object.hasOwn(saved, key))
      return next
    })
  }, [])

  return { get, stored, has, set, clear, begin, finish, keys: Object.keys(state.edits), conflicts: state.conflicts }
}
