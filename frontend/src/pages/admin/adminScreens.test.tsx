/** 관리자 화면의 버튼 기준과 배정·등록 안내. 앱 전체를 메모리 저장소로 도는 mock API에 붙여 본다. */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '../../api/contract'
import { App } from '../../app/App'
import { openBrowser } from '../../mock/testkit'

const holder = vi.hoisted(() => ({ api: null as unknown }))
vi.mock('../../api', async () => {
  const contract = await vi.importActual<typeof import('../../api/contract')>('../../api/contract')
  const api = new Proxy({}, { get: (_, key) => (holder.api as Record<PropertyKey, unknown>)[key] })
  return { ...contract, api, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

vi.setConfig({ testTimeout: 20_000 })
afterEach(cleanup)

function open(api: Api, path: string) {
  holder.api = api
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const filled = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('.ui-button--primary')).map((node) => node.textContent ?? '')

describe('버튼 기준(DESIGN.md 6)', () => {
  it('준비 중인 사업의 기본정보에서 주요 버튼은 [평가 개시] 하나다', async () => {
    open(await (await openBrowser('READY')).as('admin1'), '/admin/projects/1/info')
    await screen.findByRole('button', { name: '평가 개시' }, { timeout: 10_000 })
    expect(filled(screen.getByRole('main'))).toEqual(['평가 개시'])
  })

  it('평가중인 사업의 기본정보에서 주요 버튼은 [저장] 하나다', async () => {
    open(await (await openBrowser('IN_PROGRESS')).as('admin1'), '/admin/projects/1/info')
    await screen.findByRole('button', { name: '개시 취소' }, { timeout: 10_000 })
    expect(filled(screen.getByRole('main'))).toEqual(['저장'])
  })

  it.each([
    ['vendors', '참가업체'],
    ['evaluators', '배정된 평가위원'],
  ])('%s 탭의 [제외]는 danger다', async (tab, caption) => {
    open(await (await openBrowser('READY')).as('admin1'), `/admin/projects/1/${tab}`)
    const table = await screen.findByRole('table', { name: caption }, { timeout: 10_000 })
    const buttons = within(table)
      .getAllByRole('button')
      .filter((button) => button.textContent === '제외')
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) expect(button).toHaveClass('ui-button--danger')
  })
})

describe('사용 중지된 부서의 부서관리자', () => {
  it('평가위원 등록을 막고 이유를 알린다. 목록과 수정은 그대로 쓴다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const dept = await browser.as('dept1')
    const departmentId = (await dept.me())?.departmentId
    const department = (await admin.listDepartments()).find((row) => row.id === departmentId)
    await admin.updateDepartment(department?.id ?? 0, { name: department?.name ?? '', isActive: false })

    open(dept, '/admin/evaluators')
    expect(await screen.findByText('소속 부서가 사용 중지되어 새 평가위원을 등록할 수 없습니다', undefined, { timeout: 10_000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '평가위원 등록' })).toBeDisabled()
    expect(screen.getByRole('table', { name: '평가위원 계정' })).toBeInTheDocument()
  })

  it('사용 중인 부서면 안내 없이 등록할 수 있다', async () => {
    open(await (await openBrowser('READY')).as('dept1'), '/admin/evaluators')
    await screen.findByRole('table', { name: '평가위원 계정' }, { timeout: 10_000 })
    expect(screen.getByRole('button', { name: '평가위원 등록' })).toBeEnabled()
    expect(screen.queryByText(/사용 중지되어/)).not.toBeInTheDocument()
  })
})

describe('배정할 위원의 범위', () => {
  it('전체관리자에게도 공용 위원과 발주부서 위원만 나온다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const own = (await admin.getProject(1)).project.departmentId
    const other = await admin.createDepartment({ name: '시험부서' })
    const base = { role: 'EVALUATOR' as const, evaluatorType: 'INTERNAL' as const, affiliation: null, position: null, phone: null, email: null }
    await admin.createUser({ ...base, loginId: 'pool-x', name: '공용후보', departmentId: null })
    await admin.createUser({ ...base, loginId: 'own-x', name: '발주부서후보', departmentId: own })
    await admin.createUser({ ...base, loginId: 'other-x', name: '다른부서후보', departmentId: other.id })

    open(admin, '/admin/projects/1/evaluators')
    const select = await screen.findByRole('combobox', { name: /배정할 평가위원/ }, { timeout: 10_000 })
    await waitFor(() => expect(select).toHaveTextContent('공용후보'))
    expect(select).toHaveTextContent('발주부서후보')
    expect(select).not.toHaveTextContent('다른부서후보')
    expect(screen.getByText(/공용 위원과 발주부서\(.+\) 위원만 나옵니다/)).toBeInTheDocument()
  })

  it('배정된 위원 때문에 발주부서를 바꿀 수 없으면 이유가 입력란 아래에 남는다', async () => {
    const user = userEvent.setup()
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const other = await admin.createDepartment({ name: '시험부서' })
    const { project } = await admin.getProject(1)
    const { user: evaluator } = await admin.createUser({
      role: 'EVALUATOR', evaluatorType: 'INTERNAL', affiliation: null, position: null, phone: null, email: null,
      loginId: 'own-x', name: '발주부서위원', departmentId: project.departmentId,
    })
    await admin.assignEvaluator(1, evaluator.id)

    open(admin, '/admin/projects/1/info')
    const select = await screen.findByRole('combobox', { name: /^발주부서/ }, { timeout: 10_000 })
    await user.selectOptions(select, String(other.id))
    await user.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(select).toHaveAccessibleDescription(/발주부서위원/))
    expect(select).toBeInvalid()
    // 다시 고르면 오류가 풀린다.
    await user.selectOptions(select, String(project.departmentId))
    expect(select).toBeValid()
  })

  it('위원의 관리 부서를 고칠 때 바꿀 수 없는 경우를 알린다', async () => {
    const user = userEvent.setup()
    open(await (await openBrowser('READY')).as('admin1'), '/admin/evaluators')
    const table = await screen.findByRole('table', { name: '평가위원 계정' }, { timeout: 10_000 })
    await user.click(within(table).getAllByRole('button', { name: '수정' })[0])
    expect(within(screen.getByRole('dialog')).getByText(/다른 부서 사업에 배정된 기록이 있으면/)).toBeInTheDocument()
  })
})
