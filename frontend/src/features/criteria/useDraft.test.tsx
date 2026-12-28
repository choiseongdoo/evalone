import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useDraft } from './useDraft'

interface Value {
  name: string
}

function setup(initial: Value) {
  return renderHook(({ saved }) => useDraft<Value>(saved), { initialProps: { saved: initial } })
}

describe('useDraft', () => {
  it('고치지 않았으면 저장된 값이 바뀔 때 따라간다', () => {
    const { result, rerender } = setup({ name: 'A' })
    rerender({ saved: { name: 'B' } })
    expect(result.current).toMatchObject({ value: { name: 'B' }, dirty: false, conflict: false })
  })

  it('고치는 중에 다른 관리자가 저장하면 내 입력을 남기고 알린다. 되돌리면 저장된 새 값이 된다', () => {
    const { result, rerender } = setup({ name: 'A' })
    act(() => result.current.set({ name: '내 입력' }))
    rerender({ saved: { name: '남의 값' } })
    expect(result.current).toMatchObject({ value: { name: '내 입력' }, base: { name: '남의 값' }, dirty: true, conflict: true })
    act(() => result.current.reset())
    expect(result.current).toMatchObject({ value: { name: '남의 값' }, dirty: false, conflict: false })
  })

  it('다른 관리자가 저장한 값이 내 입력과 같으면 알리지 않는다', () => {
    const { result, rerender } = setup({ name: 'A' })
    act(() => result.current.set({ name: 'B' }))
    rerender({ saved: { name: 'B' } })
    expect(result.current).toMatchObject({ dirty: false, conflict: false })
  })

  it('저장된 값이 그대로면 다시 읽어도 입력이 남는다', () => {
    const { result, rerender } = setup({ name: 'A' })
    act(() => result.current.set({ name: '내 입력' }))
    rerender({ saved: { name: 'A' } })
    expect(result.current).toMatchObject({ value: { name: '내 입력' }, dirty: true, conflict: false })
  })

  it('내가 저장한 뒤에는 서버가 다듬은 값이어도 다른 관리자의 저장으로 보지 않는다', () => {
    const { result, rerender } = setup({ name: 'A' })
    const sent = { name: ' 내 입력 ' }
    act(() => result.current.set(sent))
    act(() => result.current.commit(sent, { name: '내 입력' }))
    // 아직 다시 읽기 전에도 저장된 것으로 본다.
    expect(result.current).toMatchObject({ value: { name: '내 입력' }, dirty: false, conflict: false })
    rerender({ saved: { name: '내 입력' } })
    expect(result.current).toMatchObject({ value: { name: '내 입력' }, dirty: false, conflict: false })
  })

  it('저장하는 동안 더 고친 내용은 남고, 다시 읽어도 다른 관리자의 저장으로 보지 않는다', () => {
    const { result, rerender } = setup({ name: 'A' })
    const sent = { name: 'B' }
    act(() => result.current.set(sent))
    act(() => result.current.set({ name: 'BC' }))
    act(() => result.current.commit(sent, { name: 'B' }))
    expect(result.current).toMatchObject({ value: { name: 'BC' }, dirty: true })
    rerender({ saved: { name: 'B' } })
    expect(result.current).toMatchObject({ value: { name: 'BC' }, dirty: true, conflict: false })
  })

  it('다른 관리자의 저장을 알린 뒤 그대로 저장하면 알림이 풀린다', () => {
    const { result, rerender } = setup({ name: 'A' })
    const mine = { name: '내 입력' }
    act(() => result.current.set(mine))
    rerender({ saved: { name: '남의 값' } })
    act(() => result.current.commit(mine, mine))
    rerender({ saved: mine })
    expect(result.current).toMatchObject({ value: mine, dirty: false, conflict: false })
  })
})
