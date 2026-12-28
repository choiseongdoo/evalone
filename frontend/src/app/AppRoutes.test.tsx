import { cleanup, render, screen, within } from '@testing-library/react'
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
  mustChangePassword: false,
}
const EVALUATOR: SessionUser = { ...ADMIN, id: 11, loginId: 'eval1', name: '위원1', role: 'EVALUATOR', evaluatorType: 'INTERNAL' }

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
  it('로그인하지 않았으면 로그인 화면을 보여주고 SSO 버튼은 비활성이다', async () => {
    renderApp('/admin')
    expect(await screen.findByRole('heading', { name: '로그인' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '아이디' })).toBeInTheDocument()
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('type', 'password')
    const sso = screen.getByRole('button', { name: '통합 로그인(SSO)' })
    expect(sso).toBeDisabled()
    expect(sso).toHaveAccessibleDescription('향후 UWIN·SSO 연계 예정')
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
      '관리자 계정',
      '접속·변경 기록',
    ])
    expect(within(nav).getByRole('link', { name: '대시보드' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('관리자1 님')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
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
