import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useEdits } from './useEdits'

interface Cell {
  score: number | null
  basis: string
}
type Rows = Record<string, Cell>

const SAVED: Rows = { a: { score: 1, basis: '가' }, b: { score: 2, basis: '나' } }

function setup() {
  const { result, rerender } = renderHook(({ rows }) => useEdits(rows, (source) => source), { initialProps: { rows: SAVED } })
  return { edits: () => result.current, read: (change: Rows) => rerender({ rows: { ...SAVED, ...change } }) }
}

describe('useEdits', () => {
  it('고친 값만 남기고, 원래 값으로 되돌리면 편집 목록에서 뺀다', () => {
    const { edits } = setup()
    act(() => edits().set('a', { basis: '내 근거' }))
    expect(edits().get('a')).toEqual({ score: 1, basis: '내 근거' })
    expect(edits().keys).toEqual(['a'])
    act(() => edits().set('a', { basis: '가' }))
    expect(edits().keys).toEqual([])
  })

  it('저장 중에 내가 보낸 값이 먼저 읽혀도 다른 관리자의 저장으로 보지 않는다', () => {
    const { edits, read } = setup()
    act(() => edits().set('a', { basis: ' 보낸 근거 ' }))
    act(() => edits().begin(['a']))
    act(() => edits().set('a', { basis: '더 고친 근거' }))
    read({ a: { score: 1, basis: '보낸 근거' } })
    expect(edits()).toMatchObject({ keys: ['a'], conflicts: [] })
    act(() => edits().finish({ a: { score: 1, basis: '보낸 근거' } }))
    read({ a: { score: 1, basis: '보낸 근거' } })
    expect(edits().get('a').basis).toBe('더 고친 근거')
    expect(edits()).toMatchObject({ keys: ['a'], conflicts: [] })
  })

  it('저장에 실패한 사이 다른 관리자가 저장했으면 다시 읽을 때 알린다', () => {
    const { edits, read } = setup()
    act(() => edits().set('a', { basis: '내 근거' }))
    act(() => edits().begin(['a']))
    read({ a: { score: 5, basis: '남의 근거' } })
    act(() => edits().finish({}))
    read({ a: { score: 5, basis: '남의 근거' } })
    expect(edits().get('a')).toEqual({ score: 5, basis: '내 근거' })
    expect(edits().conflicts).toEqual(['a'])
  })

  it('저장한 뒤 다른 관리자가 저장 전 값으로 되돌렸으면 그 값을 따라간다', () => {
    const { edits, read } = setup()
    act(() => edits().set('a', { score: 9 }))
    act(() => edits().begin(['a']))
    act(() => edits().finish({ a: { score: 9, basis: '가' } }))
    expect(edits().get('a').score).toBe(9)
    read({})
    expect(edits().get('a').score).toBe(1)
  })

  it('다른 관리자가 저장한 값이 내 입력과 같으면 고친 것으로 세지 않는다', () => {
    const { edits, read } = setup()
    act(() => edits().set('a', { score: 9 }))
    read({ a: { score: 9, basis: '남의 근거' } })
    expect(edits()).toMatchObject({ keys: [], conflicts: [] })
    expect(edits().get('a')).toEqual({ score: 9, basis: '남의 근거' })
  })
})
