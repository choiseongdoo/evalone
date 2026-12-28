import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/contract'
import { UiProviders } from '../ui/UiProviders'
import { notifyDataChanged, onUnauthenticated } from './events'
import { useApiMutation } from './useApiMutation'
import { useApiQuery } from './useApiQuery'
import { useRunAction } from './useRunAction'

const mockApi = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    listeners,
    onDataChanged: vi.fn((listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }),
  }
})

vi.mock('../api', async () => {
  const contract = await vi.importActual<typeof import('../api/contract')>('../api/contract')
  return { ...contract, api: mockApi, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

function wrapper({ children }: { children: ReactNode }) {
  return <UiProviders>{children}</UiProviders>
}

beforeEach(() => {
  mockApi.listeners.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useApiQuery', () => {
  it('자료를 불러와 data에 담는다', async () => {
    const fn = vi.fn().mockResolvedValue(['A업체'])
    const { result } = renderHook(() => useApiQuery(fn, []))
    expect(result.current.loading).toBe(true)
    expect(result.current.data).toBeUndefined()
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.data).toEqual(['A업체'])
    expect(result.current.error).toBeNull()
  })

  it('실패하면 error에 담고, 로그인이 풀렸으면 알린다', async () => {
    const onUnauth = vi.fn()
    const off = onUnauthenticated(onUnauth)
    const fn = vi.fn().mockRejectedValue(new ApiError('UNAUTHENTICATED', '로그인이 필요합니다.'))
    const { result } = renderHook(() => useApiQuery(fn, []))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error?.message).toBe('로그인이 필요합니다.')
    expect(result.current.data).toBeUndefined()
    expect(onUnauth).toHaveBeenCalledTimes(1)
    off()
  })

  it('deps가 바뀌면 새로 불러온다', async () => {
    const fn = vi.fn((id: number) => Promise.resolve(`사업 ${id}`))
    const { result, rerender } = renderHook(({ id }) => useApiQuery(() => fn(id), [id]), {
      initialProps: { id: 1 },
    })
    await waitFor(() => expect(result.current.data).toBe('사업 1'))
    rerender({ id: 2 })
    await waitFor(() => expect(result.current.data).toBe('사업 2'))
  })

  it('자료가 바뀌었다는 알림(다른 탭, 같은 탭)을 받으면 보던 자료를 둔 채 다시 불러온다', async () => {
    let count = 0
    const fn = vi.fn(() => Promise.resolve(++count))
    const { result } = renderHook(() => useApiQuery(fn, []))
    await waitFor(() => expect(result.current.data).toBe(1))

    act(() => mockApi.listeners.forEach((listener) => listener()))
    expect(result.current.loading).toBe(false)
    await waitFor(() => expect(result.current.data).toBe(2))

    act(() => notifyDataChanged())
    await waitFor(() => expect(result.current.data).toBe(3))
  })

  it('저장하기 전에 읽기 시작한 응답은 저장한 뒤에 도착해도 쓰지 않는다', async () => {
    const answers: ((value: string) => void)[] = []
    const fn = vi.fn(() => new Promise<string>((resolve) => answers.push(resolve)))
    const { result } = renderHook(() => useApiQuery(fn, []))
    await act(async () => answers[0]('처음'))
    act(() => mockApi.listeners.forEach((listener) => listener()))
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2))
    await act(async () => {
      notifyDataChanged()
      answers[1]('저장 전 값')
    })
    expect(result.current.data).toBe('처음')
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(3))
    await act(async () => answers[2]('저장한 값'))
    expect(result.current).toMatchObject({ data: '저장한 값', loading: false })
  })

  it('reload로 다시 불러온다', async () => {
    let count = 0
    const fn = vi.fn(() => Promise.resolve(++count))
    const { result } = renderHook(() => useApiQuery(fn, [], { watch: false }))
    await waitFor(() => expect(result.current.data).toBe(1))
    await act(() => result.current.reload())
    expect(result.current.data).toBe(2)
    expect(mockApi.listeners.size).toBe(0)
  })

  it('pollMs마다 다시 불러온다', async () => {
    vi.useFakeTimers()
    let count = 0
    const fn = vi.fn(() => Promise.resolve(++count))
    const { result } = renderHook(() => useApiQuery(fn, [], { pollMs: 10000 }))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.data).toBe(1)
    await act(() => vi.advanceTimersByTimeAsync(10100))
    expect(result.current.data).toBe(2)
    await act(() => vi.advanceTimersByTimeAsync(10000))
    expect(result.current.data).toBe(3)
  })

  it('enabled가 false면 불러오지 않는다', () => {
    const fn = vi.fn().mockResolvedValue(1)
    const { result } = renderHook(() => useApiQuery(fn, [], { enabled: false }))
    expect(fn).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
  })
})

describe('useRunAction', () => {
  it('성공하면 결과를 돌려주고 알림을 띄우고 자료 변경을 알린다', async () => {
    const { result } = renderHook(() => useRunAction(), { wrapper })
    const reloaded = vi.fn().mockResolvedValue('x')
    renderHook(() => useApiQuery(reloaded, []))
    await waitFor(() => expect(reloaded).toHaveBeenCalledTimes(1))

    let outcome: Awaited<ReturnType<typeof result.current.run<string>>> | undefined
    await act(async () => {
      outcome = await result.current.run(() => Promise.resolve('저장됨'), { successMessage: '저장했습니다.' })
    })
    expect(outcome).toEqual({ ok: true, data: '저장됨' })
    expect(screen.getByRole('status')).toHaveTextContent('저장했습니다.')
    await waitFor(() => expect(reloaded).toHaveBeenCalledTimes(2))
    expect(result.current.pending).toBe(false)
  })

  it('CHECK_FAILED면 예외를 던지지 않고 점검 항목을 돌려주며 오류 알림을 띄운다', async () => {
    const checks = [{ key: 'total', ok: false, message: '배점 합계가 사업 총점과 다릅니다.', target: { tab: 'criteria' } }]
    const { result } = renderHook(() => useRunAction(), { wrapper })
    let outcome: Awaited<ReturnType<typeof result.current.run<void>>> | undefined
    await act(async () => {
      outcome = await result.current.run(() =>
        Promise.reject(new ApiError('CHECK_FAILED', '개시 전 점검을 통과하지 못했습니다.', checks)),
      )
    })
    expect(outcome?.ok).toBe(false)
    if (outcome && !outcome.ok) {
      expect(outcome.code).toBe('CHECK_FAILED')
      expect(outcome.checks).toEqual(checks)
    }
    expect(screen.getByRole('alert')).toHaveTextContent('개시 전 점검을 통과하지 못했습니다.')
  })

  it('알 수 없는 오류는 일반 문구로 알린다', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => useRunAction(), { wrapper })
    let outcome: Awaited<ReturnType<typeof result.current.run<void>>> | undefined
    await act(async () => {
      outcome = await result.current.run(() => Promise.reject(new TypeError('x is undefined')))
    })
    expect(outcome && !outcome.ok && outcome.code).toBe('UNKNOWN')
    expect(screen.getByRole('alert')).toHaveTextContent('처리하지 못했습니다.')
    spy.mockRestore()
  })

  it('silentError면 알림을 띄우지 않는다', async () => {
    const { result } = renderHook(() => useRunAction(), { wrapper })
    await act(async () => {
      await result.current.run(() => Promise.reject(new ApiError('VALIDATION', '사유를 입력해 주세요.')), {
        silentError: true,
      })
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('useApiMutation', () => {
  it('인자를 넘겨 실행하고 실패한 점검 항목을 들고 있는다', async () => {
    const checks = [{ key: 'missing', ok: false, message: 'B업체의 2번 항목이 비어 있습니다.' }]
    const fn = vi
      .fn<(projectId: number) => Promise<string>>()
      .mockRejectedValueOnce(new ApiError('CHECK_FAILED', '빠진 항목이 있습니다.', checks))
      .mockResolvedValueOnce('제출됨')

    function Probe() {
      const submit = useApiMutation(fn, { silentError: true })
      return (
        <div>
          <button type="button" onClick={() => void submit.mutate(7)}>
            제출
          </button>
          <output data-testid="checks">{submit.checks.map((item) => item.message).join('|')}</output>
          <output data-testid="error">{submit.error ?? ''}</output>
        </div>
      )
    }
    render(<Probe />, { wrapper })

    await act(async () => screen.getByRole('button', { name: '제출' }).click())
    await waitFor(() => expect(screen.getByTestId('checks')).toHaveTextContent('B업체의 2번 항목이 비어 있습니다.'))
    expect(screen.getByTestId('error')).toHaveTextContent('빠진 항목이 있습니다.')
    expect(fn).toHaveBeenLastCalledWith(7)

    await act(async () => screen.getByRole('button', { name: '제출' }).click())
    await waitFor(() => expect(screen.getByTestId('checks')).toBeEmptyDOMElement())
    expect(screen.getByTestId('error')).toBeEmptyDOMElement()
  })
})
