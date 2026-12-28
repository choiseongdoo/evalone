/** 평가위원의 관리 부서를 바꿀 때의 안내와 새 임시 비밀번호 창(A-12). */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../../app/App'
import { openBrowser } from '../../../mock/testkit'

const holder = vi.hoisted(() => ({ api: null as unknown }))
vi.mock('../../../api', async () => {
  const contract = await vi.importActual<typeof import('../../../api/contract')>('../../../api/contract')
  const api = new Proxy({}, { get: (_, key) => (holder.api as Record<PropertyKey, unknown>)[key] })
  return { ...contract, api, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

vi.setConfig({ testTimeout: 20_000 })
afterEach(cleanup)

const NOTICE = /지금 비밀번호는 더 쓸 수 없고/

/** 전체관리자로 평가위원 관리를 열고, 총무처 구매팀(부서 1) 위원의 수정 창을 연다. */
async function openEdit() {
  const user = userEvent.setup()
  const browser = await openBrowser('READY')
  const admin = await browser.as('admin1')
  await admin.createUser({
    loginId: 'mover', name: '옮길위원', role: 'EVALUATOR', evaluatorType: 'INTERNAL', departmentId: 1,
    affiliation: null, position: null, phone: null, email: null,
  })
  holder.api = admin
  render(
    <MemoryRouter initialEntries={['/admin/evaluators']}>
      <App />
    </MemoryRouter>,
  )
  const table = await screen.findByRole('table', { name: '평가위원 계정' }, { timeout: 10_000 })
  await user.click(within(within(table).getByRole('row', { name: /옮길위원/ })).getByRole('button', { name: '수정' }))
  return { user, browser, form: screen.getByRole('dialog', { name: '평가위원 정보 수정' }) }
}

it('관리 부서를 바꾸면 저장 전에 알리고, 저장한 뒤 새 임시 비밀번호를 한 번 보여준다', async () => {
  const { user, browser, form } = await openEdit()
  const select = within(form).getByRole('combobox', { name: /관리 부서/ })
  expect(within(form).queryByText(NOTICE)).not.toBeInTheDocument()
  await user.selectOptions(select, 'COMMON')
  expect(within(form).getByText(NOTICE)).toBeInTheDocument()
  // 원래 부서로 되돌리면 안내도 사라진다.
  await user.selectOptions(select, '1')
  expect(within(form).queryByText(NOTICE)).not.toBeInTheDocument()

  await user.selectOptions(select, 'COMMON')
  await user.click(within(form).getByRole('button', { name: '저장' }))
  const dialog = await screen.findByRole('dialog', { name: '비밀번호를 초기화했습니다' })
  expect(dialog).toHaveTextContent('mover')
  const password = within(dialog).getByTestId('temp-password').textContent ?? ''
  expect((await browser.tab().login('mover', password)).mustChangePassword).toBe(true)
  await user.click(within(dialog).getByRole('button', { name: '전달했습니다(닫기)' }))
  expect(screen.queryByText(password)).not.toBeInTheDocument()
})

it('관리 부서를 그대로 두고 저장하면 임시 비밀번호 창이 나오지 않는다', async () => {
  const { user, browser, form } = await openEdit()
  await user.type(within(form).getByRole('textbox', { name: /직위/ }), '교수')
  await user.click(within(form).getByRole('button', { name: '저장' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(browser.db().users.find((row) => row.loginId === 'mover')?.position).toBe('교수')
})
