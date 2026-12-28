import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChangeRequestView, SessionUser } from '../../api/contract'
import { AuthContext } from '../../app/authContext'
import type { AuthContextValue } from '../../app/authContext'
import { UiProviders } from '../../ui'
import { ChangeRequestTable } from './ChangeRequestTable'

const mockApi = vi.hoisted(() => ({
  approveChangeRequest: vi.fn(),
  rejectChangeRequest: vi.fn(),
  onDataChanged: vi.fn(() => () => {}),
}))

// src/api는 불러오는 순간 mock 구현을 만들기 때문에, 시험에서는 필요한 함수만 가진 가짜로 바꾼다.
vi.mock('../../api', async () => {
  const contract = await vi.importActual<typeof import('../../api/contract')>('../../api/contract')
  return { ...contract, api: mockApi, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

const ADMIN: SessionUser = { id: 1, loginId: 'admin1', name: '관리자1', role: 'ADMIN', evaluatorType: null, departmentId: null, departmentName: null, mustChangePassword: false }
const DEPT_ADMIN: SessionUser = { ...ADMIN, id: 3, loginId: 'dept1', name: '부서관리자1', role: 'DEPT_ADMIN', departmentId: 1, departmentName: '정보전산원' }

function request(patch: Partial<ChangeRequestView> = {}, requestPatch: Partial<ChangeRequestView['request']> = {}): ChangeRequestView {
  return {
    request: {
      id: 7,
      evaluationId: 31,
      requestedBy: 11,
      reason: '등급을 잘못 골랐음',
      status: 'REQUESTED',
      requestedAt: '2027-01-12T05:10:00.000Z',
      reviewedBy: null,
      reviewComment: null,
      reviewedAt: null,
      completedAt: null,
      ...requestPatch,
    },
    projectId: 1,
    projectName: '시험 사업',
    projectStatus: 'OPEN',
    evaluatorName: '위원1',
    vendorName: '가업체',
    requestedByName: '위원1',
    reviewedByName: null,
    changes: [],
    ...patch,
  }
}

function renderTable(items: ChangeRequestView[], showProject = false, user: SessionUser = ADMIN) {
  const auth: AuthContextValue = {
    user,
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    changePassword: vi.fn(),
    refresh: vi.fn(),
  }
  return render(
    <UiProviders>
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <ChangeRequestTable items={items} showProject={showProject} />
        </AuthContext.Provider>
      </MemoryRouter>
    </UiProviders>,
  )
}

beforeEach(() => {
  mockApi.approveChangeRequest.mockReset().mockResolvedValue(request())
  mockApi.rejectChangeRequest.mockReset().mockResolvedValue(request())
})
afterEach(cleanup)

describe('ChangeRequestTable', () => {
  it('승인은 검토 의견을 적어야 실행된다', async () => {
    const user = userEvent.setup()
    renderTable([request()])
    await user.click(screen.getByRole('button', { name: '승인' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '승인' }))
    expect(within(dialog).getByText('검토 의견을 입력해 주세요.')).toBeInTheDocument()
    expect(mockApi.approveChangeRequest).not.toHaveBeenCalled()

    await user.type(within(dialog).getByRole('textbox'), '입력 실수 확인')
    await user.click(within(dialog).getByRole('button', { name: '승인' }))
    await waitFor(() => expect(mockApi.approveChangeRequest).toHaveBeenCalledWith(7, '입력 실수 확인'))
  })

  it('반려는 사유를 적어야 실행된다', async () => {
    const user = userEvent.setup()
    renderTable([request()])
    await user.click(screen.getByRole('button', { name: '반려' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByRole('textbox'), '근거 부족')
    await user.click(within(dialog).getByRole('button', { name: '반려' }))
    await waitFor(() => expect(mockApi.rejectChangeRequest).toHaveBeenCalledWith(7, '근거 부족'))
  })

  it('본인이 등록한 요청에는 승인·반려 버튼 대신 이유를 보여준다', () => {
    renderTable([request({ requestedByName: '관리자1' }, { requestedBy: ADMIN.id })])
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('본인이 등록한 요청은 다른 관리자가 처리합니다.')).toBeInTheDocument()
    expect(screen.queryByText(/전체관리자가 처리합니다/)).not.toBeInTheDocument()
    expect(screen.getByText('관리자가 대신 등록')).toBeInTheDocument()
  })

  it('부서관리자가 등록한 요청은 전체관리자가 처리할 수 있다고 알려준다', () => {
    renderTable([request({ requestedByName: '부서관리자1' }, { requestedBy: DEPT_ADMIN.id })], false, DEPT_ADMIN)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText(/우리 부서에 다른 관리자가 없으면 전체관리자가 처리합니다/)).toBeInTheDocument()
  })

  it('부서관리자도 남이 등록한 요청은 승인·반려할 수 있다', () => {
    renderTable([request()], false, DEPT_ADMIN)
    expect(screen.getByRole('button', { name: '승인' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '반려' })).toBeEnabled()
  })

  it('확정된 사업의 요청은 승인만 막고 반려는 할 수 있다', () => {
    renderTable([request({ projectStatus: 'CONFIRMED' })], true)
    expect(screen.getByRole('button', { name: '승인' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '반려' })).toBeEnabled()
    expect(screen.getByText(/먼저 집계·순위에서 확정을 취소하세요/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '시험 사업' })).toHaveAttribute('href', '/admin/projects/1/changes')
  })

  it('처리된 요청에는 버튼이 없고 처리자와 의견을 보여준다', () => {
    renderTable([
      request(
        { reviewedByName: '관리자2' },
        { status: 'REJECTED', reviewedBy: 2, reviewComment: '근거 부족', reviewedAt: '2027-01-12T06:00:00.000Z' },
      ),
    ])
    expect(screen.queryByRole('button', { name: '승인' })).not.toBeInTheDocument()
    expect(screen.getByText(/반려 사유: 근거 부족/)).toBeInTheDocument()
    expect(screen.getByText(/관리자2/)).toBeInTheDocument()
  })
})
