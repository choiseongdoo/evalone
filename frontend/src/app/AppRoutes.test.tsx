import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../api/contract'
import { App } from './App'

const state = vi.hoisted(() => ({ user: null as unknown }))

// 화면이 부르는 그 밖의 API는 응답이 오지 않는 것으로 둔다(틀만 시험한다).
vi.mock('../api', async () => {
  const contract = await vi.importActual<typeof import('../api/contract')>('../api/contract')
  const known: Record<string, unknown> = {
    me: () => Promise.resolve(state.user),
    onDataChanged: () => () => {},
  }
  const api = new Proxy(known, {
    get: (target, key: string) => target[key] ?? (() => new Promise(() => {})),
  })
  return { ...contract, api, demo: { accounts: [], scenarios: [], reset: () => Promise.resolve() } }
})

const ADMIN: SessionUser = {
  id: 1,
  loginId: 'admin',
  name: '관리자1',
  role: 'ADMIN',
  evaluatorType: null,
  departmentId: null,
  departmentName: null,
  mustChangePassword: false,
}
const EVALUATOR: SessionUser = { ...ADMIN, id: 11, loginId: 'eval1', name: '위원1', role: 'EVALUATOR', evaluatorType: 'INTERNAL' }

const DEPT_ADMIN: SessionUser = {
  ...ADMIN,
  id: 21,
  loginId: 'dept1',
  name: '부서관리자1',
  role: 'DEPT_ADMIN',
  departmentId: 2,
  departmentName: '정보전산원',
}

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  state.user = null
})
afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.scope
})

describe('앱 틀', () => {
  it('로그인하지 않았으면 시스템 이름과 부제가 있는 로그인 화면을 보여준다', async () => {
    renderApp('/admin')
    expect(await screen.findByRole('heading', { name: '로그인' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '아이디' })).toBeInTheDocument()
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('type', 'password')
    expect(screen.getByRole('heading', { name: '심사ONE' })).toBeInTheDocument()
    expect(screen.getByText('울산대학교 제안서 평가시스템')).toBeInTheDocument()
    expect(screen.queryByText(/SSO|통합 로그인/)).not.toBeInTheDocument()
    expect(screen.getByText('프로토타입 전용')).toBeInTheDocument()
  })

  it('관리자에게는 왼쪽 메뉴(1차 메뉴)를 보여준다', async () => {
    state.user = ADMIN
    renderApp('/admin')
    const nav = await screen.findByRole('navigation', { name: '관리자 메뉴' })
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(labels).toEqual([
      '대시보드',
      '평가사업',
      '평가위원 관리',
      '업체 관리',
      '서약서 양식',
      '가격 산식 보관함',
      '변경요청 승인',
      '부서',
      '관리자 계정',
      '접속·변경 기록',
    ])
    expect(within(nav).getByRole('link', { name: '대시보드' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('관리자1 님')).toBeInTheDocument()
    expect(screen.getByText('전체관리자')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
  })

  it('부서관리자에게는 시스템 관리 메뉴가 없고, 위쪽 막대에 역할과 부서명을 보여준다', async () => {
    state.user = DEPT_ADMIN
    renderApp('/admin')
    const nav = await screen.findByRole('navigation', { name: '관리자 메뉴' })
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(labels).toEqual([
      '대시보드',
      '평가사업',
      '평가위원 관리',
      '업체 관리',
      '서약서 양식',
      '가격 산식 보관함',
      '변경요청 승인',
    ])
    expect(within(nav).queryByText('시스템 관리')).not.toBeInTheDocument()
    expect(screen.getByText('부서관리자1 님')).toBeInTheDocument()
    expect(screen.getByText('부서관리자 · 정보전산원')).toBeInTheDocument()
  })

  it.each(['/admin/departments', '/admin/accounts', '/admin/audit-logs'])(
    '부서관리자가 %s 로 들어오면 관리자 첫 화면으로 보낸다',
    async (path) => {
      state.user = DEPT_ADMIN
      renderApp(path)
      await screen.findByRole('navigation', { name: '관리자 메뉴' })
      await waitFor(() => expect(screen.getByRole('link', { name: '대시보드' })).toHaveAttribute('aria-current', 'page'))
      expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('대시보드')
    },
  )

  it('전체관리자는 부서 화면에 들어간다', async () => {
    state.user = ADMIN
    renderApp('/admin/departments')
    expect(await screen.findByRole('heading', { name: '부서', level: 1 })).toBeInTheDocument()
  })

  it('평가위원에게는 메뉴 없이 이름, 비밀번호 변경, 로그아웃만 보여주고 큰 글씨 토큰을 쓴다', async () => {
    state.user = EVALUATOR
    renderApp('/eval')
    expect(await screen.findByText('위원1 님')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '관리자 메뉴' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '비밀번호 변경' })).toHaveAttribute('href', '/password')
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
    expect(document.documentElement.dataset.scope).toBe('eval')
  })

  it('평가위원이 관리자 주소로 들어오면 평가위원 화면으로 보낸다', async () => {
    state.user = EVALUATOR
    renderApp('/admin/audit-logs')
    expect(await screen.findByText('위원1 님')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '관리자 메뉴' })).not.toBeInTheDocument()
  })
})
