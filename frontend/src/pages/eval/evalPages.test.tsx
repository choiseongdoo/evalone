import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EvaluatorStep, MyProjectView } from '../../api/contract'
import type { Criterion, EvaluationStatus } from '../../domain/types'
import { UiProviders } from '../../ui'
import EvalProjectLayout from './EvalProjectLayout'
import EvaluatePage from './EvaluatePage'
import ReviewPage from './ReviewPage'

const mockApi = vi.hoisted(() => ({
  getMyProject: vi.fn(),
  saveScore: vi.fn(),
  saveOverallComment: vi.fn(),
  checkSubmit: vi.fn(),
  submit: vi.fn(),
  onDataChanged: vi.fn(() => () => {}),
}))

// src/api는 불러오는 순간 mock 구현을 만들기 때문에, 시험에서는 필요한 함수만 가진 가짜로 바꾼다.
vi.mock('../../api', async () => {
  const contract = await vi.importActual<typeof import('../../api/contract')>('../../api/contract')
  return { ...contract, api: mockApi, demo: { accounts: [], scenarios: [], reset: vi.fn() } }
})

const criterion = (id: number, parentId: number | null, name: string, maxScore: number | null, sortOrder: number): Criterion => ({
  id,
  projectId: 7,
  parentId,
  evalType: 'QUAL',
  name,
  description: null,
  maxScore,
  sortOrder,
})

interface EvalSpec {
  pv: number
  status: EvaluationStatus
  scores: Record<number, number>
  comment?: string
}

function makeView(step: EvaluatorStep, evaluations: EvalSpec[] = []): MyProjectView {
  return {
    project: {
      id: 7,
      code: '2027-001',
      name: '시험 사업',
      department: null,
      description: null,
      evalAt: null,
      evalPlace: null,
      status: 'OPEN',
      scoringMethod: 'DIRECT',
      commentRequired: true,
      decimalPlaces: 2,
    },
    step,
    projectEvaluatorId: 3,
    pledgeTemplates: [],
    pledges: [],
    vendors: [
      { projectVendorId: 11, vendorName: '가 업체', orderNo: 1, proposals: [] },
      { projectVendorId: 12, vendorName: '나 업체', orderNo: 2, proposals: [] },
    ],
    criteria: [criterion(1, null, '1. 이해', null, 1), criterion(2, 1, '이해도', 10, 1), criterion(3, 1, '전략', 5, 2)],
    gradeLevels: [],
    qualMax: 15,
    evaluations: evaluations.map((spec, index) => ({
      id: index + 1,
      projectEvaluatorId: 3,
      projectVendorId: spec.pv,
      status: spec.status,
      overallComment: spec.comment ?? null,
      savedAt: null,
      submittedAt: null,
      submitCount: 0,
      scores: Object.entries(spec.scores).map(([criterionId, value]) => ({
        id: (index + 1) * 100 + Number(criterionId),
        evaluationId: index + 1,
        criterionId: Number(criterionId),
        gradeLevelId: null,
        score: value,
        comment: null,
        updatedAt: '2027-01-12T05:00:00.000Z',
      })),
    })),
    changeRequests: [],
  }
}

function Where() {
  const location = useLocation()
  return <div data-testid="where">{`${location.pathname}${location.hash}`}</div>
}

function renderAt(path: string) {
  return render(
    <UiProviders>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/eval/projects/:id" element={<EvalProjectLayout />}>
            <Route index element={null} />
            <Route path="pledge" element={<h2>서약 화면</h2>} />
            <Route path="guide" element={<h2>안내 화면</h2>} />
            <Route path="vendors/:pvId" element={<EvaluatePage />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="done" element={<h2>완료 화면</h2>} />
            <Route path="change-request" element={<h2>변경 요청 화면</h2>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </UiProviders>,
  )
}

const where = () => screen.getByTestId('where').textContent

beforeEach(() => {
  vi.clearAllMocks()
  mockApi.onDataChanged.mockImplementation(() => () => {})
  mockApi.checkSubmit.mockResolvedValue([])
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(cleanup)

describe('사업 틀: 단계에 맞지 않는 주소', () => {
  it('서약 전에 확인·제출 주소로 오면 서약 단계로 보낸다', async () => {
    mockApi.getMyProject.mockResolvedValue(makeView('PLEDGE'))
    renderAt('/eval/projects/7/review')
    expect(await screen.findByRole('heading', { name: '서약 화면' })).toBeInTheDocument()
    expect(where()).toBe('/eval/projects/7/pledge')
  })

  it('단계 없는 주소로 오면 이어서 할 화면으로 보낸다', async () => {
    mockApi.getMyProject.mockResolvedValue(makeView('EVALUATE'))
    renderAt('/eval/projects/7')
    expect(await screen.findByRole('heading', { name: '안내 화면' })).toBeInTheDocument()
    expect(where()).toBe('/eval/projects/7/guide')
  })

  it('제출을 마친 뒤 평가 주소로 오면 완료 화면으로 보낸다', async () => {
    mockApi.getMyProject.mockResolvedValue(
      makeView('DONE', [
        { pv: 11, status: 'SUBMITTED', scores: { 2: 9, 3: 4 }, comment: '가' },
        { pv: 12, status: 'SUBMITTED', scores: { 2: 8, 3: 4 }, comment: '나' },
      ]),
    )
    renderAt('/eval/projects/7/vendors/11')
    expect(await screen.findByRole('heading', { name: '완료 화면' })).toBeInTheDocument()
  })

  it('없는 업체의 평가 주소는 평가할 업체로 보낸다', async () => {
    mockApi.getMyProject.mockResolvedValue(makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 9 } }]))
    renderAt('/eval/projects/7/vendors/99')
    expect(await screen.findByRole('heading', { name: '가 업체 평가' })).toBeInTheDocument()
    expect(where()).toBe('/eval/projects/7/vendors/11')
  })

  it('제외된 위원에게는 안내만 보여준다', async () => {
    mockApi.getMyProject.mockResolvedValue({ ...makeView('EXCLUDED'), vendors: [], criteria: [] })
    renderAt('/eval/projects/7/guide')
    expect(await screen.findByText('이 사업의 평가에서 제외되었습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '안내 화면' })).not.toBeInTheDocument()
  })

  it('사업을 열 수 없으면 API의 문장을 그대로 보여준다', async () => {
    const { ApiError } = await import('../../api/contract')
    mockApi.getMyProject.mockRejectedValue(new ApiError('NOT_FOUND', '배정된 평가사업을 찾을 수 없습니다.'))
    renderAt('/eval/projects/7/guide')
    expect(await screen.findByText('배정된 평가사업을 찾을 수 없습니다.')).toBeInTheDocument()
  })
})

describe('E-04 평가: 점수 직접 입력 방식', () => {
  it('점수를 입력하면 자동으로 저장하고 진행 상황을 보여준다', async () => {
    const user = userEvent.setup()
    const view = makeView('EVALUATE')
    mockApi.getMyProject.mockResolvedValue(view)
    mockApi.saveScore.mockResolvedValue(view)
    renderAt('/eval/projects/7/vendors/11')

    const inputs = await screen.findAllByLabelText(/^점수/)
    expect(inputs).toHaveLength(2)
    expect(screen.getByText('입력하면 자동으로 저장됩니다.')).toBeInTheDocument()
    // 점수를 넣기 전에는 의견을 적을 수 없다.
    expect(screen.getAllByLabelText('의견(선택)')[0]).toBeDisabled()

    await user.type(inputs[0], '8.5')
    await user.tab()
    await waitFor(() => expect(mockApi.saveScore).toHaveBeenCalledWith(7, 11, 2, { score: 8.5, comment: '' }))
    expect(await screen.findByText(/자동 저장됨/)).toBeInTheDocument()
    expect(screen.getByText('입력 1 / 2 항목 · 합계 8.5 / 15점')).toBeInTheDocument()
    expect(screen.getAllByLabelText('의견(선택)')[0]).toBeEnabled()
  })

  it('배점을 벗어난 점수는 저장하지 않고(저장된 값을 지우고) 어떻게 하면 되는지 알려준다', async () => {
    const user = userEvent.setup()
    const view = makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 9 } }])
    mockApi.getMyProject.mockResolvedValue(view)
    mockApi.saveScore.mockResolvedValue(view)
    renderAt('/eval/projects/7/vendors/11')

    const input = (await screen.findAllByLabelText(/^점수/))[0]
    expect(input).toHaveValue('9')
    await user.clear(input)
    await user.type(input, '90')
    await user.tab()
    expect(await screen.findByText(/0점 이상 10점 이하로 입력해 주세요/)).toBeInTheDocument()
    await waitFor(() => expect(mockApi.saveScore).toHaveBeenLastCalledWith(7, 11, 2, { gradeLevelId: null, score: null }))
    expect(screen.getByText('입력 0 / 2 항목 · 합계 0 / 15점')).toBeInTheDocument()
  })

  it('저장하지 못하면 막대에 이유와 [다시 저장]을 보여주고, 다음 업체로 넘어가지 않는다', async () => {
    const user = userEvent.setup()
    const { ApiError } = await import('../../api/contract')
    const view = makeView('EVALUATE')
    mockApi.getMyProject.mockResolvedValue(view)
    mockApi.saveScore.mockRejectedValue(new ApiError('CONFLICT', '아직 평가가 시작되지 않았습니다.'))
    renderAt('/eval/projects/7/vendors/11')

    await user.type((await screen.findAllByLabelText(/^점수/))[0], '7')
    await user.tab()
    expect(await screen.findByText('저장하지 못했습니다. 아직 평가가 시작되지 않았습니다.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '다음 업체' }))
    await waitFor(() => expect(mockApi.saveScore).toHaveBeenCalledTimes(2))
    expect(where()).toBe('/eval/projects/7/vendors/11')

    mockApi.saveScore.mockResolvedValue(view)
    await user.click(screen.getByRole('button', { name: '다시 저장' }))
    expect(await screen.findByText(/자동 저장됨/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '다시 저장' })).not.toBeInTheDocument()
  })

  it('제출한 평가는 입력란이 모두 잠긴다', async () => {
    mockApi.getMyProject.mockResolvedValue(
      makeView('REEVALUATE', [
        { pv: 11, status: 'SUBMITTED', scores: { 2: 9, 3: 4 }, comment: '가' },
        { pv: 12, status: 'REOPENED', scores: { 2: 8, 3: 4 }, comment: '나' },
      ]),
    )
    renderAt('/eval/projects/7/vendors/11')
    expect(await screen.findByText('이 업체의 평가는 제출을 마쳐 고칠 수 없습니다.')).toBeInTheDocument()
    for (const input of screen.getAllByLabelText(/^점수/)) expect(input).toBeDisabled()
    expect(screen.getByLabelText(/종합의견/)).toBeDisabled()
    expect(screen.getByRole('button', { name: '다시 평가할 업체로 가기' })).toBeInTheDocument()
  })
})

describe('E-05 확인·제출', () => {
  it('빠진 곳이 있으면 최종제출을 누를 수 없고, 빠진 곳으로 가는 길을 보여준다', async () => {
    mockApi.getMyProject.mockResolvedValue(
      makeView('EVALUATE', [
        { pv: 11, status: 'DRAFT', scores: { 2: 9, 3: 4 }, comment: '가' },
        { pv: 12, status: 'DRAFT', scores: { 2: 8 }, comment: '나' },
      ]),
    )
    mockApi.checkSubmit.mockResolvedValue([
      { key: 'vendor-11', ok: true, message: '가 업체: 모든 항목을 입력했습니다.' },
      { key: 'score-12-3', ok: false, message: "나 업체의 '전략' 항목이 비어 있습니다. 점수를 입력해 주세요.", target: { projectVendorId: 12, criterionId: 3 } },
    ])
    renderAt('/eval/projects/7/review')

    expect(await screen.findByText('빠진 곳이 1건 있습니다.')).toBeInTheDocument()
    expect(screen.getByText("나 업체의 '전략' 항목이 비어 있습니다. 점수를 입력해 주세요.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '입력하러 가기' })).toHaveAttribute('href', '/eval/projects/7/vendors/12#c-3')
    expect(screen.getByRole('button', { name: '최종제출(이후 수정 불가)' })).toBeDisabled()
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.getByText('빠진 곳 1건을 채워야 제출할 수 있습니다.')).toBeInTheDocument()
  })

  it('확인 칸에 표시하고 확인 창에서 한 번 더 확인해야 제출된다', async () => {
    const user = userEvent.setup()
    const ready = makeView('REVIEW', [
      { pv: 11, status: 'DRAFT', scores: { 2: 9, 3: 4 }, comment: '가' },
      { pv: 12, status: 'DRAFT', scores: { 2: 8, 3: 4 }, comment: '나' },
    ])
    mockApi.getMyProject.mockResolvedValue(ready)
    const done: MyProjectView = {
      ...ready,
      step: 'DONE',
      evaluations: ready.evaluations.map((row) => ({ ...row, status: 'SUBMITTED' as const })),
    }
    mockApi.submit.mockImplementation(async () => {
      // 제출한 뒤에 다시 불러오면 서버도 제출된 상태를 돌려준다.
      mockApi.getMyProject.mockResolvedValue(done)
      return done
    })
    renderAt('/eval/projects/7/review')

    const button = await screen.findByRole('button', { name: '최종제출(이후 수정 불가)' })
    expect(await screen.findByText('빠진 곳이 없습니다.')).toBeInTheDocument()
    expect(button).toBeDisabled()
    await user.click(screen.getByRole('checkbox'))
    expect(button).toBeEnabled()

    await user.click(button)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('제출하면 수정할 수 없습니다. 제출하시겠습니까?')
    await user.click(screen.getByRole('button', { name: '취소' }))
    expect(mockApi.submit).not.toHaveBeenCalled()

    await user.click(button)
    await user.click(await screen.findByRole('button', { name: '최종제출' }))
    await waitFor(() => expect(mockApi.submit).toHaveBeenCalledWith(7))
    // 제출되면 사업 틀이 완료 화면으로 보낸다.
    expect(await screen.findByRole('heading', { name: '완료 화면' })).toBeInTheDocument()
  })
})
