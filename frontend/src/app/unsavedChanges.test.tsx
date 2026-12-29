/** 저장하지 않은 변경이 있을 때의 이동 확인과, 고치는 중에 다른 관리자가 저장했을 때의 알림. 실제 라우터와 mock API로 돌린다. */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { lazy, Suspense, useState } from 'react'
import { createMemoryRouter, Route, RouterProvider, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '../api/contract'
import { ApiError } from '../api/contract'
import { notifyDataChanged, notifyUnauthenticated } from '../hooks/events'
import { discardUnsavedChanges, useUnsavedChanges } from '../hooks/useUnsavedChanges'
import type { DemoScenarioKey } from '../mock'
import { openBrowser } from '../mock/testkit'
import type { TestBrowser } from '../mock/testkit'
import { UiProviders } from '../ui/UiProviders'
import { appRoutes } from './router'
import { UnsavedChangesGuard } from './UnsavedChangesGuard'

const holder = vi.hoisted(() => ({ api: null as unknown }))
vi.mock('../api', async () => {
  const contract = await vi.importActual<typeof import('../api/contract')>('../api/contract')
  const api = new Proxy({}, { get: (_, key) => (holder.api as Record<PropertyKey, unknown>)[key] })
  return { ...contract, api, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

vi.setConfig({ testTimeout: 30_000 })
afterEach(cleanup)

const WAIT = { timeout: 10_000 }

async function open(path: string, scenario: DemoScenarioKey = 'READY') {
  const browser: TestBrowser = await openBrowser(scenario)
  const api: Api = await browser.as('admin1')
  holder.api = api
  const router = createMemoryRouter(appRoutes, { initialEntries: ['/admin/projects', path], initialIndex: 1 })
  render(<RouterProvider router={router} />)
  return { api, browser, user: userEvent.setup(), path: () => router.state.location.pathname, back: () => act(() => router.navigate(-1)) }
}

/** 새로고침·닫기에서 브라우저가 확인을 묻는지 */
function asksOnUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

const leaveDialog = () => screen.queryByRole('dialog', { name: '화면 이동' })
const tab = (name: string) => within(screen.getByRole('navigation', { name: '사업 상세 메뉴' })).getByRole('link', { name })

describe('화면을 떠날 때의 확인', () => {
  it('기본정보를 고치고 탭을 누르면 묻고, 계속 편집하면 입력이 남는다', async () => {
    const { user, path } = await open('/admin/projects/1/info')
    const place = await screen.findByLabelText('평가 장소', undefined, WAIT)
    expect(asksOnUnload()).toBe(false)
    await user.type(place, ' 저장안함')
    expect(asksOnUnload()).toBe(true)

    await user.click(tab('평가기준'))
    expect(leaveDialog()).toHaveTextContent('저장하지 않은 내용이 사라집니다. 이동할까요?')
    await user.click(screen.getByRole('button', { name: '계속 편집' }))
    expect(path()).toBe('/admin/projects/1/info')
    expect((place as HTMLInputElement).value).toMatch(/저장안함$/)

    await user.click(tab('평가기준'))
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    await waitFor(() => expect(path()).toBe('/admin/projects/1/criteria'))
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(asksOnUnload()).toBe(false)
  })

  it('뒤로가기와 왼쪽 메뉴에서도 묻는다', async () => {
    const { user, path, back } = await open('/admin/projects/1/info')
    await user.type(await screen.findByLabelText('평가 장소', undefined, WAIT), '!')
    await back()
    expect(leaveDialog()).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '계속 편집' }))
    expect(path()).toBe('/admin/projects/1/info')
    await user.click(screen.getByRole('link', { name: '업체 관리' }))
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    await waitFor(() => expect(path()).toBe('/admin/vendors'))
  })

  it('저장하거나 되돌린 뒤에는 묻지 않는다', async () => {
    const { user, path } = await open('/admin/projects/1/info')
    const place = await screen.findByLabelText('평가 장소', undefined, WAIT)
    await user.type(place, ' 2층')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('기본정보를 저장했습니다.')
    // 사업 정보를 다시 읽기 전이라도 바로 옮길 수 있다.
    expect(asksOnUnload()).toBe(false)
    await user.type(place, ' 끝')
    await user.click(screen.getByRole('button', { name: '되돌리기' }))
    await user.click(tab('평가기준'))
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(path()).toBe('/admin/projects/1/criteria')
  })

  it('새 사업을 등록하면 묻지 않고 그 사업으로 가고, 적다가 취소하면 묻는다', async () => {
    const { user, path } = await open('/admin/projects/new')
    await user.type(await screen.findByLabelText(/^사업번호/, undefined, WAIT), '2027-900')
    await user.type(screen.getByLabelText(/^사업명/), '시험 사업')
    await user.click(screen.getByRole('link', { name: '취소' }))
    expect(leaveDialog()).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '계속 편집' }))
    await user.selectOptions(screen.getByLabelText(/^발주부서/), screen.getAllByRole('option')[1])
    await user.click(screen.getByRole('button', { name: '사업 등록' }))
    await waitFor(() => expect(path()).toMatch(/^\/admin\/projects\/\d+\/info$/))
    expect(leaveDialog()).not.toBeInTheDocument()
  })

  it.each([
    ['평가항목', '사업 이해도 배점', '평가항목 저장'],
    ['평가등급', '수 등급 비율', '평가등급 저장'],
    ['집계 방식', /^사업 총점/, '집계 방식 저장'],
  ])('평가기준의 %s 카드를 고치면 묻고, 저장하면 곧바로 묻지 않는다', async (_, label, save) => {
    const { user } = await open('/admin/projects/1/criteria')
    const input = await screen.findByLabelText(label, undefined, WAIT)
    await user.clear(input)
    await user.type(input, '95')
    expect(asksOnUnload()).toBe(true)
    await user.click(screen.getByRole('button', { name: save }))
    await screen.findByText(/저장했습니다\.$/)
    expect(asksOnUnload()).toBe(false)
  })

  it('정량점수와 입찰가격을 고치면 묻고, 저장하면 묻지 않는다', async () => {
    const { user, api } = await open('/admin/projects/1/base-scores')
    const view = await api.getBaseScores(1)
    const vendor = view.vendors[0].vendorName
    await user.type(await screen.findByLabelText(`${vendor} ${view.quantCriteria[0].name} 산정 근거`, undefined, WAIT), '근거')
    expect(asksOnUnload()).toBe(true)
    await user.click(screen.getByRole('button', { name: '정량점수 저장' }))
    await waitFor(() => expect(asksOnUnload()).toBe(false))
    await user.type(screen.getByLabelText(`${vendor} 입찰가격`), '1')
    expect(asksOnUnload()).toBe(true)
  })

  it('안내 메일을 쓰다가 탭을 옮기면 묻는다', async () => {
    const { user } = await open('/admin/projects/1/evaluators', 'IN_PROGRESS')
    await user.click(await screen.findByRole('button', { name: '안내 메일 쓰기' }, WAIT))
    await user.type(await screen.findByRole('textbox', { name: /^본문/ }), '추가')
    await user.click(tab('기본정보'))
    expect(leaveDialog()).toBeInTheDocument()
  })

  it('산식 편집 창에서는 확인이 한 번만 뜬다', async () => {
    const { user, path, back } = await open('/admin/price-formulas')
    await user.click((await screen.findAllByRole('button', { name: '새 산식 등록' }, WAIT))[0])
    await user.type(screen.getByLabelText(/^산식 이름/), '시험 산식')
    // 닫기 확인이 떠 있을 때 뒤로가기를 눌러도 창은 하나다.
    await user.click(screen.getByRole('button', { name: '취소' }))
    expect(screen.getByRole('dialog', { name: '편집 닫기' })).toBeInTheDocument()
    await back()
    expect(leaveDialog()).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '편집 닫기' })).not.toBeInTheDocument()
    await user.click(within(leaveDialog() as HTMLElement).getByRole('button', { name: '계속 편집' }))
    // 편집 창을 닫으면 이동 확인은 따로 뜨지 않는다.
    await user.click(screen.getByRole('button', { name: '취소' }))
    await user.click(screen.getByRole('button', { name: '저장하지 않고 닫기' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(path()).toBe('/admin/price-formulas')
    expect(asksOnUnload()).toBe(false)
  })

  it('로그아웃하면 묻지 않고 로그인 화면으로 간다', async () => {
    const { user, path } = await open('/admin/projects/1/info')
    await user.type(await screen.findByLabelText('평가 장소', undefined, WAIT), '!')
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(path()).toBe('/login'))
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(asksOnUnload()).toBe(false)
  })

  it('로그인이 풀리면 묻지 않고 로그인 화면으로 간다', async () => {
    const { user, path } = await open('/admin/projects/1/info')
    await user.type(await screen.findByLabelText('평가 장소', undefined, WAIT), '!')
    act(() => notifyUnauthenticated())
    await waitFor(() => expect(path()).toBe('/login'))
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(asksOnUnload()).toBe(false)
  })

  it('확인 창이 떠 있는 동안 로그인이 풀리면 창도 닫힌다', async () => {
    const { user, path } = await open('/admin/projects/1/info')
    await user.type(await screen.findByLabelText('평가 장소', undefined, WAIT), '!')
    await user.click(tab('평가기준'))
    expect(leaveDialog()).toBeInTheDocument()
    act(() => notifyUnauthenticated())
    await waitFor(() => expect(path()).toBe('/login'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('이동 확인이 떠 있는 동안', () => {
  /** 저장 요청을 붙들어 둔다. 돌려준 함수를 부르면 이어 간다. failAt번째 요청은 실패한다. */
  function hold(api: Api, method: 'saveQuantScore' | 'createProject', failAt?: number) {
    let finish = () => {}
    const waiting = new Promise<void>((resolve) => {
      finish = resolve
    })
    let count = 0
    const call = api[method] as (...args: unknown[]) => Promise<unknown>
    holder.api = {
      ...api,
      [method]: async (...args: unknown[]) => {
        await waiting
        count += 1
        if (count === failAt) throw new ApiError('CONFLICT', '저장하지 못했습니다(시험).')
        return call(...args)
      },
    }
    return () => act(async () => finish())
  }

  async function openQuant(failAt?: number) {
    const opened = await open('/admin/projects/1/base-scores')
    const view = await opened.api.getBaseScores(1)
    const finish = hold(opened.api, 'saveQuantScore', failAt)
    for (const vendor of view.vendors.slice(0, 2)) {
      const name = `${vendor.vendorName} ${view.quantCriteria[0].name} 산정 근거`
      await opened.user.type(await screen.findByLabelText(name, undefined, WAIT), '!')
    }
    await opened.user.click(screen.getByRole('button', { name: '정량점수 저장' }))
    await opened.user.click(tab('기본정보'))
    expect(leaveDialog()).toBeInTheDocument()
    return { ...opened, finish }
  }

  it('변경이 모두 저장되면 창을 닫고 가려던 곳으로 간다', async () => {
    const { path, finish } = await openQuant()
    await finish()
    await waitFor(() => expect(path()).toBe('/admin/projects/1/info'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('정량점수 2건을 저장했습니다.')).toBeInTheDocument()
  })

  it('일부만 저장되면 창이 남고, 계속 편집할 수 있다', async () => {
    const { user, path, finish } = await openQuant(2)
    await finish()
    await screen.findByText('저장하지 못했습니다(시험).')
    expect(leaveDialog()).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '계속 편집' }))
    expect(path()).toBe('/admin/projects/1/base-scores')
    expect(screen.getByText('저장하지 않은 칸 1개')).toBeInTheDocument()
  })

  it('뒤로가기로 뜬 확인도 저장되면 뒤로 간다', async () => {
    const { user, path, back, finish } = await openQuant()
    await user.click(screen.getByRole('button', { name: '계속 편집' }))
    await back()
    expect(leaveDialog()).toBeInTheDocument()
    await finish()
    await waitFor(() => expect(path()).toBe('/admin/projects'))
    expect(leaveDialog()).not.toBeInTheDocument()
  })

  it('새 사업이 등록되면 등록한 사업이 아니라 가려던 곳으로 간다', async () => {
    const { user, path, api } = await open('/admin/projects/new')
    const finish = hold(api, 'createProject')
    await user.type(await screen.findByLabelText(/^사업번호/, undefined, WAIT), '2027-901')
    await user.type(screen.getByLabelText(/^사업명/), '시험 사업')
    await user.selectOptions(screen.getByLabelText(/^발주부서/), screen.getAllByRole('option')[1])
    await user.click(screen.getByRole('button', { name: '사업 등록' }))
    await user.click(screen.getByRole('link', { name: '업체 관리' }))
    expect(leaveDialog()).toBeInTheDocument()
    await finish()
    await screen.findByText(/^사업을 등록했습니다/)
    await waitFor(() => expect(path()).toBe('/admin/vendors'))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(path()).toBe('/admin/vendors')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('새 사업을 등록하는 중에 저장하지 않고 이동하면, 등록이 끝나도 새 사업으로 끌려가지 않는다', async () => {
    const { user, path, api } = await open('/admin/projects/new')
    const finish = hold(api, 'createProject')
    await user.type(await screen.findByLabelText(/^사업번호/, undefined, WAIT), '2027-902')
    await user.type(screen.getByLabelText(/^사업명/), '시험 사업')
    await user.selectOptions(screen.getByLabelText(/^발주부서/), screen.getAllByRole('option')[1])
    await user.click(screen.getByRole('button', { name: '사업 등록' }))
    await user.click(screen.getByRole('link', { name: '업체 관리' }))
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    await waitFor(() => expect(path()).toBe('/admin/vendors'))
    await finish()
    await screen.findByText(/^사업을 등록했습니다/)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(path()).toBe('/admin/vendors')
  })

  it('막힌 이동이 다른 이동으로 바뀌면 답하지 않은 창을 남기지 않는다', async () => {
    const { user, path } = await open('/admin/projects/1/info')
    await user.type(await screen.findByLabelText('평가 장소', undefined, WAIT), '!')
    await user.click(tab('평가기준'))
    expect(leaveDialog()).toBeInTheDocument()
    // 저장이 끝난 화면이 스스로 다른 곳으로 옮기는 경우
    act(() => discardUnsavedChanges())
    await user.click(screen.getByRole('link', { name: '업체 관리', hidden: true }))
    await waitFor(() => expect(path()).toBe('/admin/vendors'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('다음 화면을 불러오느라 앞 화면이 남아 있어도 이미 떠난 것으로 본다', () => {
    const before = window.location.pathname
    const { result } = renderHook(() => useUnsavedChanges(false))
    expect(result.current.release()).toBe(false)
    window.history.pushState(null, '', '/elsewhere')
    expect(result.current.release()).toBe(true)
    window.history.pushState(null, '', before)
  })

  it('다른 창에서 로그아웃해 화면이 사라지면 창을 닫고 로그인 화면으로 간다', async () => {
    const { user, path, api } = await open('/admin/projects/1/info')
    await user.type(await screen.findByLabelText('평가 장소', undefined, WAIT), '!')
    await user.click(tab('평가기준'))
    expect(leaveDialog()).toBeInTheDocument()
    await act(() => api.logout())
    await waitFor(() => expect(path()).toBe('/login'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('이동을 확인받은 뒤 다음 화면을 아직 불러오는 중이면', () => {
  const NeverLoads = lazy(() => new Promise<never>(() => undefined))
  function Form() {
    const [text, setText] = useState('')
    useUnsavedChanges(text !== '')
    return <input aria-label="입력" value={text} onChange={(event) => setText(event.target.value)} />
  }

  it('한 번 더 묻지 않지만, 원래 화면으로 돌아오면 남아 있는 입력을 다시 지킨다', async () => {
    const element = (
      <UiProviders>
        <Suspense fallback="불러오는 중">
          <Routes>
            <Route path="form" element={<Form />} />
            <Route path="*" element={<NeverLoads />} />
          </Routes>
        </Suspense>
        <UnsavedChangesGuard />
      </UiProviders>
    )
    const router = createMemoryRouter([{ path: '*', element }], { initialEntries: ['/form'] })
    render(<RouterProvider router={router} />)
    const user = userEvent.setup()
    const go = (path: string) => act(() => router.navigate(path))
    await user.type(screen.getByLabelText('입력'), '글')

    await go('/next')
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/next'))
    expect(screen.getByLabelText('입력')).toHaveValue('글')
    await go('/other')
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/other')

    await go('/form')
    expect(screen.getByLabelText('입력')).toHaveValue('글')
    expect(asksOnUnload()).toBe(true)
    await go('/next')
    expect(leaveDialog()).toBeInTheDocument()
  })
})

const CONFLICT = '고치는 동안 다른 관리자가 이 내용을 저장했습니다'

describe('고치는 중에 다른 관리자가 저장하면', () => {
  it('기본정보: 내 입력을 남기고 알린다. 불러오면 저장된 내용이 나온다', async () => {
    const { user, browser } = await open('/admin/projects/1/info')
    const place = await screen.findByLabelText('평가 장소', undefined, WAIT)
    await user.clear(place)
    await user.type(place, '내 입력')
    const other = await browser.as('dept1')
    const { project } = await other.getProject(1)
    await other.updateProject(1, { ...project, evalPlace: '다른 관리자의 장소' })
    expect(await screen.findByText(CONFLICT)).toBeInTheDocument()
    expect(place).toHaveValue('내 입력')
    await user.click(screen.getByRole('button', { name: '저장된 내용 불러오기' }))
    expect(place).toHaveValue('다른 관리자의 장소')
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument()
  })

  it('평가항목: 내 입력을 남기고 알리고, 고치지 않은 카드는 저장된 값을 따라간다', async () => {
    const { user, browser } = await open('/admin/projects/1/criteria')
    const note = await screen.findByLabelText('사업 이해도 평가 착안사항', undefined, WAIT)
    await user.clear(note)
    await user.type(note, '내 착안사항')
    const other = await browser.as('dept1')
    const bundle = await other.getCriteria(1)
    const roots = bundle.criteria.filter((row) => row.parentId === null)
    await other.saveCriteria(
      1,
      roots.map((root) => ({
        ...root,
        name: root === roots[0] ? '새 부문 이름' : root.name,
        children: bundle.criteria.filter((row) => row.parentId === root.id),
      })),
    )
    expect(await screen.findByText(CONFLICT)).toBeInTheDocument()
    // 구역이 길어 안내가 화면 밖에 있을 수 있으므로 알림으로도 한 번 알린다.
    expect(await screen.findByText(/고치던 구역 위쪽의 안내를 확인하세요/)).toBeInTheDocument()
    expect(note).toHaveValue('내 착안사항')
    await other.saveSettings(1, { ...bundle.project, totalScore: 120 })
    await waitFor(() => expect(screen.getByLabelText(/^사업 총점/)).toHaveValue('120'))
    // 고치던 카드에만 알린다.
    expect(screen.getAllByText(CONFLICT)).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: '저장된 내용 불러오기' }))
    expect(note).not.toHaveValue('내 착안사항')
    expect(screen.getByLabelText('1번째 평가부문 이름')).toHaveValue('새 부문 이름')
  })

  it('등급별 점수표: 적던 점수를 남기고 알린다', async () => {
    const { user, browser, api } = await open('/admin/projects/1/info')
    await screen.findByLabelText('평가 장소', undefined, WAIT)
    const bundle = await api.getCriteria(1)
    const save = (target: Api, rate: number) =>
      target.saveGradeLevels(1, {
        mode: 'SCORE',
        levels: bundle.gradeLevels.map(({ id, label, ratio }) => ({ id, label, ratio })),
        scores: bundle.criteria
          .filter((row) => row.scoringMethod === 'GRADE')
          .map((row) => ({ criterionId: row.id, scores: bundle.gradeLevels.map((_, index) => (row.maxScore ?? 0) - index * rate) })),
      })
    await save(api, 1)
    await user.click(tab('평가기준'))
    const cell = await screen.findByLabelText('추진 전략 우 등급 점수', undefined, WAIT)
    await user.clear(cell)
    await user.type(cell, '8.75')
    await save(await browser.as('dept1'), 0.5)
    expect(await screen.findByText(CONFLICT)).toBeInTheDocument()
    expect(cell).toHaveValue('8.75')
    await user.click(screen.getByRole('button', { name: '저장된 내용 불러오기' }))
    expect(screen.getByLabelText('추진 전략 우 등급 점수')).toHaveValue('9.5')
    expect(screen.queryByText('저장하지 않은 변경')).not.toBeInTheDocument()
  })

  it('내가 저장한 뒤 다시 읽을 때는 새 항목의 번호가 바뀌어도 알리지 않는다', async () => {
    const { user, api } = await open('/admin/projects/1/criteria')
    await user.click((await screen.findAllByRole('button', { name: '+ 세부항목' }, WAIT))[0])
    await user.type(screen.getAllByLabelText(/3번째 세부항목 이름$/)[0], ' 새 문항 ')
    await user.type(screen.getByLabelText('새 문항 배점'), '5')
    await user.click(screen.getByRole('button', { name: '평가항목 저장' }))
    await screen.findByText('평가항목을 저장했습니다.')
    const seen: boolean[] = []
    const watch = setInterval(() => seen.push(screen.queryByText(CONFLICT) !== null), 5)
    act(() => notifyDataChanged())
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
    clearInterval(watch)
    expect(seen).not.toContain(true)
    expect(asksOnUnload()).toBe(false)
    expect((await api.getCriteria(1)).criteria.some((row) => row.name === '새 문항')).toBe(true)
  })

  it('다른 사업에서 복사하면 고치던 내용을 버리고 복사한 값으로 바뀐다', async () => {
    const { user, api } = await open('/admin/projects/1/info')
    await screen.findByLabelText('평가 장소', undefined, WAIT)
    const { project } = await api.getProject(1)
    const source = await api.createProject({ ...project, code: 'SRC-1', name: '원본 사업' })
    await api.saveSettings(source.id, { ...project, totalScore: 77 })
    await user.click(tab('평가기준'))
    const total = await screen.findByLabelText(/^사업 총점/, undefined, WAIT)
    await user.clear(total)
    await user.type(total, '50')
    await user.click(screen.getByRole('button', { name: '다른 사업에서 복사' }))
    const modal = screen.getByRole('dialog')
    await user.selectOptions(await within(modal).findByRole('combobox'), String(source.id))
    await user.click(within(modal).getByRole('button', { name: '복사' }))
    await user.click(within(screen.getByRole('dialog', { name: '평가기준 복사' })).getByRole('button', { name: '복사' }))
    await waitFor(() => expect(screen.getByLabelText(/^사업 총점/)).toHaveValue('77'))
    expect(screen.queryByText(CONFLICT)).not.toBeInTheDocument()
    expect(asksOnUnload()).toBe(false)
  })
})
