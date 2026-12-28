import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../api/contract'
import { useAuth } from './authContext'
import { AuthProvider } from './AuthProvider'
import { GuestOnly, RequireAuth, RequireRole, RoleHome } from './guards'

const mockApi = vi.hoisted(() => ({
  me: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  changePassword: vi.fn(),
  onDataChanged: vi.fn(() => () => {}),
}))

// src/api는 불러오는 순간 mock 구현을 만들기 때문에, 시험에서는 필요한 함수만 가진 가짜로 바꾼다.
vi.mock('../api', async () => {
  const contract = await vi.importActual<typeof import('../api/contract')>('../api/contract')
  return { ...contract, api: mockApi, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

const ADMIN: SessionUser = {
  id: 1,
  loginId: 'admin',
  name: '관리자1',
  role: 'ADMIN',
  evaluatorType: null,
  mustChangePassword: false,
}
const EVALUATOR: SessionUser = {
  id: 11,
  loginId: 'eval1',
  name: '위원1',
  role: 'EVALUATOR',
  evaluatorType: 'EXTERNAL',
  mustChangePassword: false,
}

function Where() {
  const location = useLocation()
  return <div data-testid="where">{location.pathname}</div>
}

function LoginStub() {
  const { login } = useAuth()
  return (
    <div>
      <h1>로그인 화면</h1>
      <button type="button" onClick={() => void login('admin', 'pw')}>
        로그인
      </button>
    </div>
  )
}

function renderAt(path: string, state?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <AuthProvider>
        <Where />
        <Routes>
          <Route path="/" element={<RoleHome />} />
          <Route element={<GuestOnly />}>
            <Route path="/login" element={<LoginStub />} />
          </Route>
          <Route element={<RequireAuth />}>
            <Route path="/password" element={<h1>비밀번호 변경 화면</h1>} />
          </Route>
          <Route path="/admin" element={<RequireRole role="ADMIN" />}>
            <Route index element={<h1>관리자 첫 화면</h1>} />
            <Route path="projects" element={<h1>사업 목록 화면</h1>} />
          </Route>
          <Route path="/eval" element={<RequireRole role="EVALUATOR" />}>
            <Route index element={<h1>내 평가 화면</h1>} />
            <Route path="projects/:id/review" element={<h1>확인·제출 화면</h1>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockApi.me.mockReset()
  mockApi.login.mockReset()
  mockApi.logout.mockReset()
  mockApi.changePassword.mockReset()
})
afterEach(cleanup)

describe('역할 가드', () => {
  it('로그인 상태를 확인하는 동안에는 화면을 보여주지 않는다', () => {
    mockApi.me.mockReturnValue(new Promise(() => {}))
    renderAt('/admin')
    expect(screen.getByRole('status')).toHaveTextContent('로그인 상태를 확인하는 중입니다')
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })

  it('로그인하지 않았으면 로그인 화면으로 보낸다', async () => {
    mockApi.me.mockResolvedValue(null)
    renderAt('/admin/projects')
    expect(await screen.findByRole('heading', { name: '로그인 화면' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/login')
  })

  it('로그인 상태 확인이 실패해도 로그인 화면으로 보낸다', async () => {
    mockApi.me.mockRejectedValue(new Error('network'))
    renderAt('/eval')
    expect(await screen.findByRole('heading', { name: '로그인 화면' })).toBeInTheDocument()
  })

  it('관리자는 관리자 화면에 들어간다', async () => {
    mockApi.me.mockResolvedValue(ADMIN)
    renderAt('/admin/projects')
    expect(await screen.findByRole('heading', { name: '사업 목록 화면' })).toBeInTheDocument()
  })

  it('관리자가 평가위원 화면에 가면 관리자 화면으로 보낸다', async () => {
    mockApi.me.mockResolvedValue(ADMIN)
    renderAt('/eval/projects/1/review')
    expect(await screen.findByRole('heading', { name: '관리자 첫 화면' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/admin')
    expect(screen.queryByRole('heading', { name: '확인·제출 화면' })).not.toBeInTheDocument()
  })

  it('평가위원이 관리자 화면에 가면 평가위원 화면으로 보낸다', async () => {
    mockApi.me.mockResolvedValue(EVALUATOR)
    renderAt('/admin/projects')
    expect(await screen.findByRole('heading', { name: '내 평가 화면' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/eval')
    expect(screen.queryByRole('heading', { name: '사업 목록 화면' })).not.toBeInTheDocument()
  })

  it('비밀번호를 바꿔야 하는 계정은 어느 화면에 가도 비밀번호 변경으로 보낸다', async () => {
    mockApi.me.mockResolvedValue({ ...EVALUATOR, mustChangePassword: true })
    renderAt('/eval')
    expect(await screen.findByRole('heading', { name: '비밀번호 변경 화면' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/password')
  })

  it('첫 주소(/)는 역할에 맞는 화면군으로 보낸다', async () => {
    mockApi.me.mockResolvedValue(EVALUATOR)
    renderAt('/')
    expect(await screen.findByRole('heading', { name: '내 평가 화면' })).toBeInTheDocument()
  })

  it('이미 로그인한 사람이 로그인 화면에 오면 자기 화면군으로 보낸다', async () => {
    mockApi.me.mockResolvedValue(ADMIN)
    renderAt('/login')
    expect(await screen.findByRole('heading', { name: '관리자 첫 화면' })).toBeInTheDocument()
  })

  it('로그인하면 원래 가려던 주소로 돌아간다', async () => {
    mockApi.me.mockResolvedValue(null)
    mockApi.login.mockResolvedValue(ADMIN)
    renderAt('/admin/projects')
    await userEvent.click(await screen.findByRole('button', { name: '로그인' }))
    expect(await screen.findByRole('heading', { name: '사업 목록 화면' })).toBeInTheDocument()
    expect(mockApi.login).toHaveBeenCalledWith('admin', 'pw')
  })

  it('돌아갈 주소가 다른 화면군이면 쓰지 않고 자기 첫 화면으로 보낸다', async () => {
    mockApi.me.mockResolvedValue(EVALUATOR)
    renderAt('/login', { from: '/admin/projects' })
    expect(await screen.findByRole('heading', { name: '내 평가 화면' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/eval$/))
  })
})
