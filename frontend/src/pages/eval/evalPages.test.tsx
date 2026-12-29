import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EvaluatorStep, MyProjectView, SessionUser } from '../../api/contract'
import { AuthContext } from '../../app/authContext'
import { AuthProvider } from '../../app/AuthProvider'
import { EvalLayout } from '../../app/EvalLayout'
import { RequireRole } from '../../app/guards'
import { UnsavedChangesGuard } from '../../app/UnsavedChangesGuard'
import type { Criterion, EvaluationStatus, Id, PledgeTemplate, PledgeType } from '../../domain/types'
import { createSaveLine } from '../../features/eval/saveLine'
import { notifyUnauthenticated } from '../../hooks/events'
import { UiProviders } from '../../ui'
import DonePage from './DonePage'
import EvalProjectLayout from './EvalProjectLayout'
import EvaluatePage from './EvaluatePage'
import GuidePage from './GuidePage'
import PledgePage from './PledgePage'
import ReviewPage from './ReviewPage'

const mockApi = vi.hoisted(() => ({
  getMyProject: vi.fn(),
  saveScore: vi.fn(),
  saveOverallComment: vi.fn(),
  checkSubmit: vi.fn(),
  submit: vi.fn(),
  signPledge: vi.fn(),
  logExport: vi.fn(),
  onDataChanged: vi.fn(() => () => {}),
  me: vi.fn(),
  logout: vi.fn(),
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
  scoringMethod: maxScore === null ? null : 'DIRECT',
  gradeScores: null,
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
      code: '20270001',
      name: '시험 사업',
      departmentName: '정보전산원',
      description: null,
      evalAt: null,
      evalPlace: null,
      status: 'OPEN',
      gradeInputMode: 'RATIO',
      commentRequired: true,
      decimalPlaces: 2,
    },
    step,
    projectEvaluatorId: 3,
    pledgeTemplates: [],
    pledges: [],
    vendorsBlinded: true,
    conflictVendorNames: [],
    vendors: [
      { projectVendorId: 11, vendorName: '가 업체', orderNo: 1, proposals: [] },
      { projectVendorId: 12, vendorName: '나 업체', orderNo: 2, proposals: [] },
    ],
    criteria: [criterion(1, null, '1. 이해', null, 1), criterion(2, 1, '이해도', 10, 1), criterion(3, 1, '전략', 5, 2)],
    quantCriteria: [],
    quantScores: [],
    quantMax: 0,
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
    resetAt: null,
  }
}

function Where() {
  const location = useLocation()
  return <div data-testid="where">{`${location.pathname}${location.hash}`}</div>
}

function renderAt(path: string) {
  return render(
    <UiProviders>
      <AuthContext.Provider
        value={{ user: null, loading: false, login: vi.fn(), logout: vi.fn(), changePassword: vi.fn(), refresh: vi.fn() }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="/eval/projects/:id" element={<EvalProjectLayout />}>
              <Route index element={null} />
              <Route path="pledge" element={<PledgePage />} />
              <Route path="guide" element={<GuidePage />} />
              <Route path="vendors/:pvId" element={<EvaluatePage />} />
              <Route path="review" element={<ReviewPage />} />
              <Route path="done" element={<DonePage />} />
              <Route path="change-request" element={<h2>변경 요청 화면</h2>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </UiProviders>,
  )
}

const where = () => screen.getByTestId('where').textContent
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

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
    expect(await screen.findByText('보안서약서 양식이 등록되어 있지 않습니다.')).toBeInTheDocument()
    expect(where()).toBe('/eval/projects/7/pledge')
  })

  it('단계 없는 주소로 오면 이어서 할 화면으로 보낸다', async () => {
    mockApi.getMyProject.mockResolvedValue(makeView('EVALUATE'))
    renderAt('/eval/projects/7')
    expect(await screen.findByRole('heading', { name: '평가 방법 안내' })).toBeInTheDocument()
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
    expect(await screen.findByRole('heading', { name: '내 평가표' })).toBeInTheDocument()
  })

  it('복구된 업체의 평가가 남아 있어도 제출한 평가의 변경 요청 화면으로 갈 수 있다', async () => {
    const user = userEvent.setup()
    mockApi.getMyProject.mockResolvedValue(makeView('EVALUATE', [{ pv: 11, status: 'SUBMITTED', scores: { 2: 9, 3: 4 }, comment: '가' }]))
    renderAt('/eval/projects/7/vendors/11')
    await user.click(await screen.findByRole('link', { name: '점수를 고쳐야 합니다(변경 요청)' }))
    expect(await screen.findByRole('heading', { name: '변경 요청 화면' })).toBeInTheDocument()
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
    expect(screen.queryByRole('heading', { name: '평가 방법 안내' })).not.toBeInTheDocument()
  })

  it('게시를 중지하면 단계와 평가표 대신 안내만 보여준다', async () => {
    mockApi.getMyProject.mockResolvedValue(makeView('SUSPENDED'))
    renderAt('/eval/projects/7/vendors/11')
    expect(await screen.findByText('담당자가 평가를 잠시 멈췄습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '평가 단계' })).not.toBeInTheDocument()
    expect(document.querySelector('.eval-item')).toBeNull()
  })

  it('평가를 초기화하면 다시 평가하라고 알린다', async () => {
    mockApi.getMyProject.mockResolvedValue({ ...makeView('EVALUATE'), resetAt: '2027-01-12T05:00:00.000Z' })
    renderAt('/eval/projects/7/vendors/11')
    expect(await screen.findByText('담당자가 평가를 초기화했습니다.')).toBeInTheDocument()
  })

  describe('정량평가 점수', () => {
    const quant = (id: number, name: string, max: number): Criterion => ({ ...criterion(id, null, name, max, id), evalType: 'QUANT', scoringMethod: null })
    const withQuant = (step: EvaluatorStep, status: EvaluationStatus): MyProjectView => ({
      ...makeView(step, [
        { pv: 11, status, scores: { 2: 9, 3: 4.1 }, comment: '가' },
        { pv: 12, status, scores: { 2: 8, 3: 4 }, comment: '나' },
      ]),
      quantCriteria: [quant(8, '경영 상태', 5), quant(9, '유사 실적', 20)],
      quantMax: 25,
      // 업체 12의 유사 실적은 담당 부서가 아직 입력하지 않았다.
      quantScores: [
        { projectVendorId: 11, criterionId: 8, score: 4.2 },
        { projectVendorId: 11, criterionId: 9, score: 15 },
        { projectVendorId: 12, criterionId: 8, score: 3 },
      ],
    })

    it('평가 화면에 담당 부서가 입력한 점수를 읽기 전용으로 보여주고 합계에 넣는다', async () => {
      mockApi.getMyProject.mockResolvedValue(withQuant('EVALUATE', 'DRAFT'))
      renderAt('/eval/projects/7/vendors/11')
      const table = await screen.findByRole('table', { name: '정량평가 항목과 점수' })
      expect(within(table).getByRole('row', { name: /유사 실적/ })).toHaveTextContent(/2015$/)
      expect(table.querySelector('input, textarea')).toBeNull()
      expect(screen.getByText(/입력 2 \/ 2 항목/)).toHaveTextContent('합계 32.3 / 40점 (정성 13.1 + 정량 19.2)')
      expect(screen.queryByText(/아직 입력하지 않은 정량/)).not.toBeInTheDocument()
    })

    it('확인 화면은 업체마다 정량 점수를 더하고, 빠진 정량 점수는 합계에 없다고 알린다', async () => {
      mockApi.getMyProject.mockResolvedValue(withQuant('REVIEW', 'DRAFT'))
      mockApi.checkSubmit.mockResolvedValue([])
      renderAt('/eval/projects/7/review')
      const table = await screen.findByRole('table', { name: '업체별 내 점수' })
      const cells = (name: RegExp) => within(within(table).getByRole('row', { name })).getAllByRole('cell').map((cell) => cell.textContent)
      expect(cells(/^유사 실적/)).toEqual(['20', '15', '담당 부서 미입력'])
      expect(cells(/^합계/)).toEqual(['40', '32.3', '15'])
      expect(screen.getByText(/아직 입력하지 않은 정량/)).toBeInTheDocument()
    })

    it('완료 화면의 평가표는 정성·정량 소계와 합계를 보여준다', async () => {
      mockApi.getMyProject.mockResolvedValue(withQuant('DONE', 'SUBMITTED'))
      renderAt('/eval/projects/7/done')
      const table = await screen.findByRole('table', { name: '가 업체 평가표' })
      const cells = (name: RegExp) => within(within(table).getByRole('row', { name })).getAllByRole('cell').map((cell) => cell.textContent)
      expect(cells(/^정성 소계/)).toEqual(['15', '13.1', ''])
      expect(cells(/^정량 소계/)).toEqual(['25', '19.2', ''])
      expect(cells(/^합계/)).toEqual(['40', '32.3', ''])
    })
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
    await waitFor(() => expect(mockApi.saveScore).toHaveBeenCalledWith(7, 11, 2, { score: 8.5, comment: '' }, null))
    expect(await screen.findByText(/자동 저장됨/)).toBeInTheDocument()
    expect(screen.getByText('입력 1 / 2 항목 · 합계 8.5 / 15점')).toBeInTheDocument()
    expect(screen.getAllByLabelText('의견(선택)')[0]).toBeEnabled()
  })

  it('배점을 벗어난 점수는 저장하지 않고 저장된 점수를 그대로 두며, 어떻게 하면 되는지 알려준다', async () => {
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
    expect(screen.getByText('입력 0 / 2 항목 · 합계 0 / 15점')).toBeInTheDocument()
    expect(screen.getByText(/저장하지 않은 문항이 1개 있습니다/)).toBeInTheDocument()
    expect(screen.queryByText(/자동 저장됨/)).not.toBeInTheDocument()
    await wait(700)
    expect(mockApi.saveScore).not.toHaveBeenCalled()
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

  it('다른 업체로 넘어가는 동안에는 앞 업체의 입력란을 만질 수 없다', async () => {
    const view = makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 8, 3: 4 }, comment: '좋음' }])
    mockApi.getMyProject.mockResolvedValue(view)
    renderAt('/eval/projects/7/vendors/11')
    const field = (await screen.findAllByLabelText(/^점수/))[0]
    expect(field.closest('[inert]')).toBeNull()

    // 넘어가기 전에 다시 불러오는 응답을 붙들어 둔다.
    let release = () => {}
    mockApi.getMyProject.mockReturnValue(new Promise((resolve) => (release = () => resolve(view))))
    await userEvent.setup().click(screen.getByRole('button', { name: '다음 업체' }))
    await waitFor(() => expect(field.closest('[inert]')).not.toBeNull())
    expect(where()).toBe('/eval/projects/7/vendors/11')

    release()
    await screen.findByRole('heading', { name: '나 업체 평가' })
    expect(where()).toBe('/eval/projects/7/vendors/12')
    expect(screen.getAllByLabelText(/^점수/)[0].closest('[inert]')).toBeNull()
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

/** 저장한 값을 기억하고 최신 자료를 돌려주는 서버 대역. 서버처럼 점수가 null이면 의견까지 지운다. */
function fakeServer(start: MyProjectView) {
  let view = start
  const listeners = new Set<() => void>()
  type Input = { gradeLevelId?: Id | null; score?: number | null; comment?: string | null }
  /** 이 업체의 평가표(없으면 만든다)를 고칠 수 있게 꺼낸다 */
  function open(pv: Id) {
    const evaluations = [...view.evaluations]
    let index = evaluations.findIndex((row) => row.projectVendorId === pv)
    if (index < 0) {
      index = evaluations.length
      const made = makeView('EVALUATE', [{ pv, status: 'DRAFT', scores: {} }]).evaluations[0]
      evaluations.push({ ...made, id: 100 + pv })
    }
    return { evaluations, index, evaluation: evaluations[index] }
  }
  function apply(pv: Id, criterionId: Id, input: Input) {
    const { evaluations, index, evaluation } = open(pv)
    const before = evaluation.scores.find((row) => row.criterionId === criterionId)
    const rest = evaluation.scores.filter((row) => row !== before)
    const score = input.score === undefined ? before?.score : input.score
    if (score === undefined) throw new Error('점수를 먼저 입력해야 합니다.')
    evaluations[index] = {
      ...evaluation,
      scores:
        score === null
          ? rest
          : [
              ...rest,
              {
                id: 1000 + criterionId,
                evaluationId: evaluation.id,
                criterionId,
                gradeLevelId: null,
                score,
                comment: input.comment === undefined ? (before?.comment ?? null) : input.comment?.trim() || null,
                updatedAt: '2027-01-12T05:00:00.000Z',
              },
            ],
    }
    view = { ...view, evaluations }
  }
  mockApi.getMyProject.mockImplementation(async () => view)
  mockApi.saveScore.mockImplementation(async (_project: Id, pv: Id, criterionId: Id, input: Input) => {
    apply(pv, criterionId, input)
    return view
  })
  mockApi.saveOverallComment.mockImplementation(async (_project: Id, pv: Id, comment: string) => {
    const { evaluations, index, evaluation } = open(pv)
    evaluations[index] = { ...evaluation, overallComment: comment.trim() || null }
    view = { ...view, evaluations }
    return view
  })
  mockApi.onDataChanged.mockImplementation(((listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }) as never)
  /** 다른 탭에서 바꾼 것을 이 탭에 알린다 */
  const announce = () =>
    act(async () => {
      listeners.forEach((listener) => listener())
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
  return {
    savedOverall: (pv: Id) => view.evaluations.find((it) => it.projectVendorId === pv)?.overallComment ?? null,
    /** 다른 탭에서 최종제출하거나 담당자가 평가를 끝낸 것처럼 자료를 통째로 바꾸고 알린다 */
    replace: async (next: (before: MyProjectView) => MyProjectView) => {
      view = next(view)
      await announce()
    },
    saved: (pv: Id, criterionId: Id) => {
      const row = view.evaluations.find((it) => it.projectVendorId === pv)?.scores.find((it) => it.criterionId === criterionId)
      return row === undefined ? null : { score: row.score, comment: row.comment }
    },
    /** 다른 탭에서 저장한 것처럼 값을 바꾸고 알린다 */
    changeElsewhere: async (pv: Id, criterionId: Id, input: Input) => {
      apply(pv, criterionId, input)
      await announce()
    },
  }
}

const item = (criterionId: Id) => within(document.getElementById(`c-${criterionId}`) as HTMLElement)
const scoreOf = (criterionId: Id) => item(criterionId).getByLabelText(/^점수/)
const commentOf = (criterionId: Id) => item(criterionId).getByLabelText('의견(선택)')
/** 화면을 떠나려 할 때 브라우저가 묻게 되는지 */
function warnsBeforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  act(() => void window.dispatchEvent(event))
  return event.defaultPrevented
}

describe('E-04 자동 저장이 입력을 잃지 않는다', () => {
  it('쉬지 않고 적어도 일정 시간이 지나면 저장하고, 그동안 저장된 것처럼 보이지 않는다', async () => {
    fakeServer(makeView('EVALUATE'))
    renderAt('/eval/projects/7/vendors/11')
    const box = await screen.findByLabelText(/종합의견/)
    vi.useFakeTimers()
    try {
      let text = ''
      // 0.4초마다 한 글자씩, 4초 동안 한 번도 쉬지 않는다.
      for (let i = 0; i < 10; i += 1) {
        text += '가'
        fireEvent.change(box, { target: { value: text } })
        if (i === 0) expect(screen.getByText('저장하는 중입니다…')).toBeInTheDocument()
        await act(() => vi.advanceTimersByTimeAsync(400))
      }
      expect(mockApi.saveOverallComment).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['화면을 닫거나 새로 고칠 때(pagehide)', () => void window.dispatchEvent(new Event('pagehide'))],
    [
      '화면이 가려질 때(visibilitychange)',
      () => {
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        document.dispatchEvent(new Event('visibilitychange'))
        hidden.mockRestore()
      },
    ],
  ])('%s 남은 저장을 바로 보낸다', async (_name, leave) => {
    fakeServer(makeView('EVALUATE'))
    renderAt('/eval/projects/7/vendors/11')
    fireEvent.change(await screen.findByLabelText(/종합의견/), { target: { value: '적던 글' } })
    expect(mockApi.saveOverallComment).not.toHaveBeenCalled()
    await act(async () => leave())
    expect(mockApi.saveOverallComment).toHaveBeenCalledWith(7, 11, '적던 글', null)
  })

  it('끝나지 않은 저장이 있을 때만 떠나기 전에 묻는다', async () => {
    fakeServer(makeView('EVALUATE'))
    renderAt('/eval/projects/7/vendors/11')
    const box = await screen.findByLabelText(/종합의견/)
    expect(warnsBeforeUnload()).toBe(false)
    fireEvent.change(box, { target: { value: '적던 글' } })
    expect(warnsBeforeUnload()).toBe(true)
    expect(await screen.findByText(/자동 저장됨/)).toBeInTheDocument()
    expect(warnsBeforeUnload()).toBe(false)
  })
})

describe('E-04 담당자가 평가를 초기화했을 때', () => {
  const reset = (view: MyProjectView): MyProjectView => ({ ...view, step: 'EVALUATE', evaluations: [], resetAt: '2027-01-12T06:00:00.000Z' })

  async function hideTab() {
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    hidden.mockRestore()
  }

  it('적던 값을 화면에서 지우고, 기다리던 저장도 보내지 않는다', async () => {
    const server = fakeServer(makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 9 } }]))
    renderAt('/eval/projects/7/vendors/11')
    fireEvent.change(await screen.findByLabelText(/종합의견/), { target: { value: '옛 의견' } })
    await server.replace(reset)
    expect(await screen.findByText('담당자가 평가를 초기화했습니다.')).toBeInTheDocument()
    expect(screen.getByLabelText(/종합의견/)).toHaveValue('')
    expect(scoreOf(2)).toHaveValue('')
    await hideTab()
    expect(mockApi.saveOverallComment).not.toHaveBeenCalled()
  })

  it('초기화를 안 뒤에도 옛 화면에서 온 값은 버리고, 새 화면에서 적은 값은 남긴다', () => {
    const line = createSaveLine<void>({ isOwner: async () => true })
    const job = (key: string, resetAt: string | null) => ({ scope: '11', key, patch: { comment: key }, send: async () => {}, resetAt })
    line.noteReset('2027-01-12T06:00:00.000Z')
    line.schedule(job('옛 값', null), 10_000)
    line.schedule(job('새 값', '2027-01-12T06:00:00.000Z'), 10_000)
    line.noteReset('2027-01-12T06:00:00.000Z')
    expect(line.unsaved('11', '옛 값')).toBeNull()
    expect(line.unsaved('11', '새 값')).toEqual({ comment: '새 값' })
    line.cancel('11', '새 값')
  })

  it('게시를 중지할 때 저장하지 못한 값이 초기화한 뒤에 다시 저장되지 않는다', async () => {
    const server = fakeServer(makeView('EVALUATE'))
    renderAt('/eval/projects/7/vendors/11')
    const box = await screen.findByLabelText(/종합의견/)
    const save = mockApi.saveOverallComment.getMockImplementation()!
    mockApi.saveOverallComment.mockRejectedValue(new Error('중지됨'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fireEvent.change(box, { target: { value: '옛 의견' } })
    await server.replace((view) => ({ ...view, step: 'SUSPENDED' }))
    await waitFor(() => expect(mockApi.saveOverallComment).toHaveBeenCalledTimes(1))
    mockApi.saveOverallComment.mockImplementation(save)
    await server.replace(reset)
    expect(await screen.findByLabelText(/종합의견/)).toHaveValue('')
    await hideTab()
    expect(mockApi.saveOverallComment).toHaveBeenCalledTimes(1)
    expect(server.savedOverall(11)).toBeNull()
  })
})

describe('E-04 같은 계정으로 탭을 두 개 열었을 때', () => {
  const start = () => makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 8.5 } }])

  it('의견만 고치면 점수를 보내지 않아, 다른 탭에서 고친 점수가 되돌아가지 않는다', async () => {
    const server = fakeServer(start())
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    // 알림이 오기 전(화면은 아직 8.5)에 의견을 적는 경우
    fireEvent.change(commentOf(2), { target: { value: '탭1 의견' } })
    await server.changeElsewhere(11, 2, { score: 3 })
    await waitFor(() => expect(server.saved(11, 2)).toEqual({ score: 3, comment: '탭1 의견' }), { timeout: 2000 })
    expect(mockApi.saveScore).toHaveBeenCalledWith(7, 11, 2, { comment: '탭1 의견' }, null)
    await waitFor(() => expect(scoreOf(2)).toHaveValue('3'))
  })

  it('고치는 중이 아닌 문항은 새로 읽은 값으로 맞추고, 고치는 중인 문항은 덮어쓰지 않는다', async () => {
    const server = fakeServer(start())
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    fireEvent.change(scoreOf(3), { target: { value: '4' } })
    await server.changeElsewhere(11, 2, { score: 3 })
    await server.changeElsewhere(11, 3, { score: 1 })
    expect(scoreOf(2)).toHaveValue('3')
    expect(scoreOf(3)).toHaveValue('4')
    await waitFor(() => expect(server.saved(11, 3)?.score).toBe(4), { timeout: 2000 })
  })

  it('의견을 적다가 잠시 멈춰 저장되어도(앞뒤 공백은 떼고 저장된다) 적던 글을 고치지 않는다', async () => {
    const errors = vi.spyOn(console, 'error')
    const server = fakeServer(start())
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    fireEvent.change(commentOf(2), { target: { value: '앞 말 ' } })
    await waitFor(() => expect(server.saved(11, 2)?.comment).toBe('앞 말'), { timeout: 2000 })
    await wait(50)
    expect(commentOf(2)).toHaveValue('앞 말 ')
    // 적는 중에 다른 탭에서 바꾼 점수만 따라간다.
    await server.changeElsewhere(11, 2, { score: 3 })
    expect(scoreOf(2)).toHaveValue('3')
    expect(commentOf(2)).toHaveValue('앞 말 ')
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it('저장하지 못한 점수가 있는 문항에 의견을 적으면 점수와 의견을 함께 보낸다', async () => {
    const server = fakeServer(makeView('EVALUATE'))
    mockApi.saveScore.mockRejectedValueOnce(new Error('연결 끊김'))
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    fireEvent.change(scoreOf(2), { target: { value: '7' } })
    expect(await screen.findByText(/저장하지 못했습니다/)).toBeInTheDocument()
    silent.mockRestore()
    fireEvent.change(commentOf(2), { target: { value: '의견' } })
    await waitFor(() => expect(server.saved(11, 2)).toEqual({ score: 7, comment: '의견' }), { timeout: 2000 })
    expect(await screen.findByText(/자동 저장됨/)).toBeInTheDocument()
  })

  it('저장하는 사이에 읽기 시작한 옛 자료가 늦게 와도 방금 저장한 값을 되돌리지 않는다', async () => {
    const server = fakeServer(start())
    const old = start()
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    let release = () => {}
    mockApi.getMyProject.mockReturnValueOnce(new Promise((resolve) => (release = () => resolve(old))))
    await server.changeElsewhere(11, 3, { score: 2 })
    fireEvent.change(scoreOf(2), { target: { value: '6' } })
    fireEvent.blur(scoreOf(2))
    await waitFor(() => expect(server.saved(11, 2)?.score).toBe(6))
    await act(async () => release())
    await wait(20)
    expect(scoreOf(2)).toHaveValue('6')
    expect(scoreOf(3)).toHaveValue('2')
  })
})

describe('E-04 점수를 잘못 치거나 지웠을 때 의견이 말없이 사라지지 않는다', () => {
  async function open() {
    const view = makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 5 } }])
    view.evaluations[0].scores[0].comment = '항목 의견'
    const server = fakeServer(view)
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    return server
  }
  const kept = { score: 5, comment: '항목 의견' }

  it('배점보다 크게 치면 저장된 값을 두고, 업체를 옮기려 하면 그 문항으로 데려간다', async () => {
    const user = userEvent.setup()
    const server = await open()
    fireEvent.change(scoreOf(2), { target: { value: '55' } })
    await wait(700)
    expect(server.saved(11, 2)).toEqual(kept)
    for (const name of ['다음 업체', /^나 업체/]) {
      await user.click(screen.getByRole('button', { name }))
      expect(where()).toBe('/eval/projects/7/vendors/11')
      expect(scoreOf(2)).toHaveFocus()
    }
    // 단계 표시줄과 목록 링크로 떠나려 할 때도 같다.
    for (const name of [/확인·제출/, /내 평가 목록/]) {
      await user.click(screen.getByRole('link', { name }))
      expect(where()).toBe('/eval/projects/7/vendors/11')
      expect(scoreOf(2)).toHaveFocus()
    }

    await user.clear(scoreOf(2))
    await user.type(scoreOf(2), '5.5')
    await user.click(screen.getByRole('button', { name: '다음 업체' }))
    await waitFor(() => expect(where()).toBe('/eval/projects/7/vendors/12'))
    expect(server.saved(11, 2)).toEqual({ score: 5.5, comment: '항목 의견' })
  })

  it('저장된 점수로 되돌릴 수 있다', async () => {
    const user = userEvent.setup()
    const server = await open()
    fireEvent.change(scoreOf(2), { target: { value: '55' } })
    await user.click(screen.getByRole('button', { name: '저장된 점수 5점으로 되돌리기' }))
    expect(scoreOf(2)).toHaveValue('5')
    expect(scoreOf(2)).toHaveFocus()
    await user.click(screen.getByRole('link', { name: /확인·제출/ }))
    expect(await screen.findByRole('heading', { name: '내가 입력한 점수를 확인해 주세요.' })).toBeInTheDocument()
    expect(server.saved(11, 2)).toEqual(kept)
  })

  it('의견이 있는 점수를 비우면 의견도 지워진다고 알리고, 확인해야 지운다', async () => {
    const user = userEvent.setup()
    const server = await open()
    await user.clear(scoreOf(2))
    await wait(700)
    expect(server.saved(11, 2)).toEqual(kept)
    expect(item(2).getByText(/점수를 비우면 이 문항의 의견도 지워집니다/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '다음 업체' }))
    expect(where()).toBe('/eval/projects/7/vendors/11')

    await user.click(screen.getByRole('button', { name: '점수와 의견 모두 지우기' }))
    await waitFor(() => expect(server.saved(11, 2)).toBeNull())
    expect(commentOf(2)).toHaveValue('')
    await user.click(screen.getByRole('button', { name: '다음 업체' }))
    await waitFor(() => expect(where()).toBe('/eval/projects/7/vendors/12'))
  })

  it('의견이 없는 문항은 점수를 비우면 바로 지운다', async () => {
    const user = userEvent.setup()
    const server = fakeServer(makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 5 } }]))
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    await user.clear(scoreOf(2))
    await waitFor(() => expect(server.saved(11, 2)).toBeNull(), { timeout: 2000 })
    expect(mockApi.saveScore).toHaveBeenLastCalledWith(7, 11, 2, { gradeLevelId: null, score: null }, null)
  })

  it.each([
    ['저장을 기다리는', false],
    ['저장하지 못한', true],
  ])('%s 의견이 남은 문항도 다른 탭에서 고친 점수는 바로 따라간다', async (_name, fails) => {
    const server = await open()
    if (fails) mockApi.saveScore.mockRejectedValue(new Error('연결 끊김'))
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    fireEvent.change(commentOf(2), { target: { value: '고친 의견' } })
    if (fails) expect(await screen.findByText(/저장하지 못했습니다/)).toBeInTheDocument()
    await server.changeElsewhere(11, 2, { score: 3 })
    expect(scoreOf(2)).toHaveValue('3')
    expect(commentOf(2)).toHaveValue('고친 의견')
    silent.mockRestore()
  })

  it.each([
    ['저장을 기다리는 중에', 0],
    ['저장하지 못한 뒤에', 900],
  ])('의견을 %s 다른 탭에서 점수를 비우면 점수 칸도 비우고, 점수를 다시 넣으면 의견과 함께 저장한다', async (_name, pause) => {
    const user = userEvent.setup()
    const server = fakeServer(makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 6 } }]))
    renderAt('/eval/projects/7/vendors/11')
    await screen.findAllByLabelText(/^점수/)
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    fireEvent.change(commentOf(2), { target: { value: '적던 의견' } })
    // 알림보다 의견 저장이 먼저 나가면 서버가 거절한다.
    if (pause > 0) mockApi.saveScore.mockRejectedValueOnce(new Error('점수를 먼저 입력한 뒤에 의견을 적어 주세요.'))
    await wait(pause)
    await server.changeElsewhere(11, 2, { gradeLevelId: null, score: null })
    expect(scoreOf(2)).toHaveValue('')
    expect(commentOf(2)).toHaveValue('적던 의견')
    expect(item(2).getByText(/점수를 비우면 이 문항의 의견도 지워집니다/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '점수와 의견 모두 지우기' })).toBeInTheDocument()
    expect(screen.getByText(/저장하지 않은 문항이 1개 있습니다/)).toBeInTheDocument()
    expect(screen.queryByText(/저장하지 못했습니다/)).not.toBeInTheDocument()
    silent.mockRestore()

    await user.type(scoreOf(2), '6')
    await user.tab()
    await waitFor(() => expect(server.saved(11, 2)).toEqual({ score: 6, comment: '적던 의견' }))
    expect(await screen.findByText(/자동 저장됨/)).toBeInTheDocument()
  })
})

const evaluator = (id: Id): SessionUser => ({
  id,
  loginId: `eval${id}`,
  name: `평가위원${id}`,
  role: 'EVALUATOR',
  evaluatorType: 'INTERNAL',
  departmentId: null,
  departmentName: null,
  mustChangePassword: false,
})

/** 실제 라우터, 로그인 상태, 이동 확인까지 갖춰 띄운다. */
async function openApp(path = '/eval/projects/7/vendors/11') {
  const session = { user: evaluator(1) as SessionUser | null }
  mockApi.me.mockImplementation(async () => session.user)
  mockApi.logout.mockImplementation(async () => {
    session.user = null
  })
  const element = (
    <UiProviders>
      <AuthProvider>
        <Routes>
          <Route element={<RequireRole roles={['EVALUATOR']} />}>
            <Route element={<EvalLayout />}>
              <Route path="/eval/projects" element={<h2>목록 화면</h2>} />
              <Route path="/eval/projects/:id" element={<EvalProjectLayout />}>
                <Route path="guide" element={<GuidePage />} />
                <Route path="vendors/:pvId" element={<EvaluatePage />} />
                <Route path="review" element={<ReviewPage />} />
                <Route path="done" element={<DonePage />} />
              </Route>
            </Route>
          </Route>
          <Route path="/password" element={<h2>비밀번호 화면</h2>} />
          <Route path="/login" element={<h2>로그인 화면</h2>} />
        </Routes>
        <UnsavedChangesGuard />
      </AuthProvider>
    </UiProviders>
  )
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: ['/eval/projects/7/guide', path], initialIndex: 1 })
  render(<RouterProvider router={router} />)
  await screen.findAllByLabelText(/^점수/, undefined, { timeout: 5000 })
  return {
    session,
    user: userEvent.setup(),
    path: () => router.state.location.pathname,
    go: (to: string | number) => act(() => router.navigate(to as string)),
  }
}

const leaveDialog = () => screen.queryByRole('dialog', { name: '화면 이동' })
const oneScore = () => makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', scores: { 2: 8 } }])

describe('E-04 저장할 수 없는 문항이 있으면 어떤 길로도 말없이 떠나지 않는다', () => {
  it('뒤로가기와 위쪽 막대 링크는 확인받고, 새로고침은 브라우저가 묻는다', async () => {
    const server = fakeServer(oneScore())
    const { user, path, go } = await openApp()
    expect(warnsBeforeUnload()).toBe(false)
    fireEvent.change(scoreOf(2), { target: { value: '85' } })
    fireEvent.blur(scoreOf(2))
    expect(warnsBeforeUnload()).toBe(true)

    await go(-1)
    expect(leaveDialog()).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '계속 편집' }))
    expect(path()).toBe('/eval/projects/7/vendors/11')
    expect(scoreOf(2)).toHaveValue('85')

    await user.click(screen.getByRole('link', { name: '비밀번호 변경' }))
    expect(leaveDialog()).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    expect(await screen.findByRole('heading', { name: '비밀번호 화면' })).toBeInTheDocument()
    expect(warnsBeforeUnload()).toBe(false)
    expect(server.saved(11, 2)?.score).toBe(8)
  })

  it('저장에 실패한 문항이 있을 때도 확인받고, 저장하지 않고 이동하면 버린다', async () => {
    fakeServer(oneScore())
    const { user, path, go } = await openApp()
    mockApi.saveScore.mockRejectedValue(new Error('연결 끊김'))
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    fireEvent.change(scoreOf(2), { target: { value: '5' } })
    expect(await screen.findByText(/저장하지 못했습니다/)).toBeInTheDocument()
    await go(-1)
    expect(path()).toBe('/eval/projects/7/vendors/11')
    const sent = mockApi.saveScore.mock.calls.length
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    expect(await screen.findByRole('heading', { name: '평가 방법 안내' })).toBeInTheDocument()
    await wait(20)
    expect(mockApi.saveScore).toHaveBeenCalledTimes(sent)
    expect(warnsBeforeUnload()).toBe(false)
    silent.mockRestore()
  })

  /** 문항 2의 저장이 실패한 화면. 다음 저장 요청은 돌려준 answer로 답할 때까지 붙들어 둔다. */
  async function openFailed() {
    const server = fakeServer(oneScore())
    const save = mockApi.saveScore.getMockImplementation()!
    const app = await openApp()
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockApi.saveScore.mockRejectedValueOnce(new Error('연결 끊김'))
    fireEvent.change(scoreOf(2), { target: { value: '5' } })
    expect(await screen.findByText(/저장하지 못했습니다/)).toBeInTheDocument()
    let answer: (ok: boolean) => void = () => {}
    const answered = new Promise<boolean>((resolve) => {
      answer = resolve
    })
    mockApi.saveScore.mockImplementation(async (...args) => {
      if (!(await answered)) throw new Error('연결 끊김')
      return save(...args)
    })
    return { ...app, server, silent, answer: (ok: boolean) => act(async () => answer(ok)) }
  }
  const hidePage = () =>
    act(async () => {
      const spy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      spy.mockRestore()
    })

  it('저장에 실패한 문항이 있으면 다른 저장을 보내는 중에 떠나도 확인받는다', async () => {
    const { path, go, silent } = await openFailed()
    let finish = () => {}
    mockApi.saveOverallComment.mockImplementation(() => new Promise((_resolve, reject) => (finish = () => reject(new Error('연결 끊김')))))
    const overall = screen.getByLabelText(/종합의견/)
    fireEvent.change(overall, { target: { value: '전체 의견' } })
    fireEvent.blur(overall)
    expect(screen.getByText(/저장하는 중입니다/)).toBeInTheDocument()
    await go(-1)
    expect(leaveDialog()).toBeInTheDocument()
    expect(path()).toBe('/eval/projects/7/vendors/11')
    await act(async () => finish())
    silent.mockRestore()
  })

  it('확인 창이 떠 있는 동안 다시 보낸 저장이 또 실패하면 창과 입력이 그대로 남는다', async () => {
    const { path, go, answer, silent } = await openFailed()
    await go(-1)
    expect(leaveDialog()).toBeInTheDocument()
    await hidePage()
    await wait(20)
    expect(leaveDialog()).toBeInTheDocument()
    await answer(false)
    await wait(20)
    expect(leaveDialog()).toBeInTheDocument()
    expect(path()).toBe('/eval/projects/7/vendors/11')
    expect(scoreOf(2)).toHaveValue('5')
    silent.mockRestore()
  })

  it('다시 보내는 중에 저장하지 않고 이동했으면, 또 실패해도 남겨 두지 않는다', async () => {
    const { user, go, answer, silent } = await openFailed()
    await user.click(screen.getByRole('button', { name: '다시 저장' }))
    await go(-1)
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    expect(await screen.findByRole('heading', { name: '평가 방법 안내' })).toBeInTheDocument()
    await answer(false)
    await wait(20)
    expect(warnsBeforeUnload()).toBe(false)
    const sent = mockApi.saveScore.mock.calls.length
    await hidePage()
    await wait(20)
    expect(mockApi.saveScore).toHaveBeenCalledTimes(sent)
    await go(1)
    expect(scoreOf(2)).toHaveValue('8')
    silent.mockRestore()
  })

  it('[다시 저장]이 끝나기 전에 떠나면 확인받고, 저장되면 가려던 곳으로 간다', async () => {
    const { user, path, go, answer, server, silent } = await openFailed()
    await user.click(screen.getByRole('button', { name: '다시 저장' }))
    await go(-1)
    expect(leaveDialog()).toBeInTheDocument()
    await answer(true)
    await waitFor(() => expect(path()).toBe('/eval/projects/7/guide'))
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(server.saved(11, 2)?.score).toBe(5)
    silent.mockRestore()
  })

  it('다음 업체로 가려고 저장하는 사이에 다른 화면으로 떠났으면 끌고 오지 않는다', async () => {
    const { user, path, go, answer, silent } = await openFailed()
    await user.click(screen.getByRole('button', { name: '다음 업체' }))
    await go('/eval/projects')
    await user.click(screen.getByRole('button', { name: '저장하지 않고 이동' }))
    expect(await screen.findByRole('heading', { name: '목록 화면' })).toBeInTheDocument()
    await answer(true)
    await wait(50)
    expect(path()).toBe('/eval/projects')
    silent.mockRestore()
  })

  it('고쳐서 저장되었거나 저장을 기다리는 중이면 묻지 않고, 떠난 뒤에도 저장된다', async () => {
    const server = fakeServer(oneScore())
    const { path, go } = await openApp()
    fireEvent.change(scoreOf(2), { target: { value: '85' } })
    fireEvent.change(scoreOf(2), { target: { value: '8.5' } })
    await go(-1)
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(path()).toBe('/eval/projects/7/guide')
    await waitFor(() => expect(server.saved(11, 2)?.score).toBe(8.5))
    expect(warnsBeforeUnload()).toBe(false)

    await go(1)
    expect(scoreOf(2)).toHaveValue('8.5')
    fireEvent.change(scoreOf(2), { target: { value: '7' } })
    await waitFor(() => expect(server.saved(11, 2)?.score).toBe(7), { timeout: 2000 })
    await wait(20)
    expect(warnsBeforeUnload()).toBe(false)
    await go(-1)
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(path()).toBe('/eval/projects/7/guide')
  })

  it.each([
    ['로그아웃하면', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: '로그아웃' }))],
    ['로그인이 풀리면', async () => act(() => notifyUnauthenticated())],
  ])('%s 묻지 않는다', async (_name, leave) => {
    fakeServer(oneScore())
    const { user, path } = await openApp()
    fireEvent.change(scoreOf(2), { target: { value: '85' } })
    await leave(user)
    expect(await screen.findByRole('heading', { name: '로그인 화면' })).toBeInTheDocument()
    expect(path()).toBe('/login')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(warnsBeforeUnload()).toBe(false)
  })

  it.each([
    ['저장할 수 없는 점수', false],
    ['저장하지 못한 점수', true],
  ])('다른 탭에서 최종제출하면 %s가 남아 있어도 묻지 않고 완료 화면으로 간다', async (_name, fails) => {
    const server = fakeServer(oneScore())
    const { path, go } = await openApp()
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    if (fails) mockApi.saveScore.mockRejectedValue(new Error('연결 끊김'))
    fireEvent.change(scoreOf(2), { target: { value: fails ? '5' : '85' } })
    if (fails) expect(await screen.findByText(/저장하지 못했습니다/)).toBeInTheDocument()
    await server.replace((before) => ({
      ...before,
      step: 'DONE',
      evaluations: [11, 12].map((pv) => ({ ...before.evaluations[0], id: pv, projectVendorId: pv, status: 'SUBMITTED' as const })),
    }))
    expect(await screen.findByRole('heading', { name: '내 평가표' })).toBeInTheDocument()
    expect(path()).toBe('/eval/projects/7/done')
    expect(leaveDialog()).not.toBeInTheDocument()
    expect(warnsBeforeUnload()).toBe(false)
    await go('/eval/projects')
    expect(leaveDialog()).not.toBeInTheDocument()
    silent.mockRestore()
  })
})

describe('E-04 화면을 나갔다 돌아와도 저장이 차례로 나간다', () => {
  const overall = () => screen.getByLabelText(/종합의견/)
  /** 첫 저장만 응답이 늦은 서버. 늦은 저장은 release()로 끝낸다. */
  function slowFirst(name: 'saveOverallComment' | 'saveScore') {
    const real = mockApi[name].getMockImplementation() as (...args: unknown[]) => Promise<MyProjectView>
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    mockApi[name].mockImplementationOnce(async (...args: unknown[]) => {
      await gate
      return real(...args)
    })
    return () => act(async () => release())
  }

  it.each([
    ['단계 표시줄로', '/eval/projects/7/guide'],
    ['내 평가 목록으로', '/eval/projects'],
  ])('%s 나갔다 와서 고친 글을 늦게 끝난 앞 저장이 덮지 않는다', async (_name, away) => {
    const server = fakeServer(oneScore())
    const { go } = await openApp()
    const release = slowFirst('saveOverallComment')
    fireEvent.change(overall(), { target: { value: '첫 글' } })
    await go(away)
    await waitFor(() => expect(mockApi.saveOverallComment).toHaveBeenCalledTimes(1))
    await go('/eval/projects/7/vendors/11')
    await screen.findByLabelText(/종합의견/)
    // 아직 저장 중인 글도 그대로 보인다.
    expect(overall()).toHaveValue('첫 글')
    fireEvent.change(overall(), { target: { value: '고친 글' } })
    fireEvent.blur(overall())
    await wait(50)
    expect(mockApi.saveOverallComment).toHaveBeenCalledTimes(1)
    await release()
    await waitFor(() => expect(server.savedOverall(11)).toBe('고친 글'))
    await wait(50)
    expect(server.savedOverall(11)).toBe('고친 글')
    expect(overall()).toHaveValue('고친 글')
    expect(screen.getByText(/자동 저장됨/)).toBeInTheDocument()
  })

  it('떠난 뒤에 실패한 저장은 돌아왔을 때 화면에 남아 있고 다시 저장할 수 있다', async () => {
    const server = fakeServer(oneScore())
    const { user, go } = await openApp()
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    const save = mockApi.saveScore.getMockImplementation() as () => Promise<MyProjectView>
    mockApi.saveScore.mockRejectedValue(new Error('연결 끊김'))
    fireEvent.change(scoreOf(2), { target: { value: '5' } })
    await go('/eval/projects/7/vendors/12')
    await wait(20)
    // 다른 업체의 화면은 그 업체의 저장만 말한다.
    expect(screen.queryByText(/저장하지 못했습니다/)).not.toBeInTheDocument()
    expect(warnsBeforeUnload()).toBe(true)
    await go('/eval/projects/7/vendors/11')
    expect(scoreOf(2)).toHaveValue('5')
    silent.mockRestore()
    mockApi.saveScore.mockImplementation(save)
    await user.click(await screen.findByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(server.saved(11, 2)?.score).toBe(5))
  })

  it('앞사람이 남긴 저장을 다음 사람의 이름으로 보내지 않는다', async () => {
    const server = fakeServer(oneScore())
    const { session, user } = await openApp()
    const release = slowFirst('saveScore')
    fireEvent.change(scoreOf(2), { target: { value: '5' } })
    fireEvent.blur(scoreOf(2))
    await waitFor(() => expect(mockApi.saveScore).toHaveBeenCalledTimes(1))
    // 첫 저장이 끝나기 전에 하나 더 적고 로그아웃한다.
    fireEvent.change(overall(), { target: { value: '1번 위원의 글' } })
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await screen.findByRole('heading', { name: '로그인 화면' })
    session.user = evaluator(2)
    await release()
    await wait(50)
    expect(mockApi.saveOverallComment).not.toHaveBeenCalled()
    expect(server.savedOverall(11)).toBeNull()
  })

  it('화면을 둔 채 사용자가 바뀌면 앞사람이 적던 것을 버리고 새로 읽는다', async () => {
    fakeServer(oneScore())
    const { session } = await openApp()
    fireEvent.change(overall(), { target: { value: '1번 위원의 글' } })
    session.user = evaluator(2)
    await act(async () => {
      mockApi.onDataChanged.mock.calls.forEach((call) => (call as unknown as [() => void])[0]())
      await new Promise((resolve) => setTimeout(resolve, 200))
    })
    expect(await screen.findByText('평가위원2 님')).toBeInTheDocument()
    await waitFor(() => expect(overall()).toHaveValue(''))
    await wait(900)
    expect(mockApi.saveOverallComment).not.toHaveBeenCalled()
  })
})

/** 이해도(10점)는 등급 선택, 전략(5점)은 점수 직접 입력이고 등급 점수를 문항마다 적은 사업 */
function mixedView(step: EvaluatorStep, evaluations: EvalSpec[] = []): MyProjectView {
  const view = makeView(step, evaluations)
  return {
    ...view,
    project: { ...view.project, gradeInputMode: 'SCORE' },
    gradeLevels: [
      { id: 1, projectId: 7, label: '수', ratio: 100, sortOrder: 1 },
      { id: 2, projectId: 7, label: '우', ratio: 90, sortOrder: 2 },
    ],
    criteria: view.criteria.map((row) =>
      row.id === 2
        ? { ...row, scoringMethod: 'GRADE' as const, gradeScores: [{ gradeLevelId: 1, score: 10 }, { gradeLevelId: 2, score: 8.5 }] }
        : row,
    ),
  }
}

describe('문항마다 입력 방식이 다른 사업', () => {
  it('등급 문항은 문항에 정한 점수의 등급 버튼, 직접 입력 문항은 점수 칸을 보여주고 각각 맞는 값으로 저장한다', async () => {
    const user = userEvent.setup()
    const view = mixedView('EVALUATE')
    mockApi.getMyProject.mockResolvedValue(view)
    mockApi.saveScore.mockResolvedValue(view)
    renderAt('/eval/projects/7/vendors/11')

    // 비율(90% = 9점)이 아니라 문항에 적어 둔 8.5점이다.
    await user.click(await screen.findByRole('radio', { name: /^우\s*8.5점/ }))
    expect(screen.getByText('선택: 우 → 8.5점')).toBeInTheDocument()
    await waitFor(() => expect(mockApi.saveScore).toHaveBeenCalledWith(7, 11, 2, { gradeLevelId: 2, comment: '' }, null))

    const inputs = screen.getAllByLabelText(/^점수/)
    expect(inputs).toHaveLength(1)
    await user.type(inputs[0], '4.5')
    await user.tab()
    await waitFor(() => expect(mockApi.saveScore).toHaveBeenLastCalledWith(7, 11, 3, { score: 4.5, comment: '' }, null))
    expect(screen.getByText('입력 2 / 2 항목 · 합계 13 / 15점')).toBeInTheDocument()
  })

  it('안내 화면은 두 방식을 모두 알리고, 점수로 정한 사업에서는 비율을 보여주지 않는다', async () => {
    mockApi.getMyProject.mockResolvedValue(mixedView('EVALUATE'))
    renderAt('/eval/projects/7/guide')
    expect(await screen.findByText(/항목에 따라 등급을 고르거나 점수를 직접 적습니다/)).toBeInTheDocument()
    expect(screen.getByText('우')).toBeInTheDocument()
    expect(screen.queryByText(/배점의 \d/)).not.toBeInTheDocument()
  })
})

describe('E-02 서약', () => {
  const template = (id: number, body: string, pledgeType: PledgeType = 'SECURITY'): PledgeTemplate => ({
    id,
    pledgeType,
    version: id,
    title: pledgeType === 'SECURITY' ? '보안서약서' : '이해충돌 확인서',
    body,
    isActive: true,
    createdBy: 1,
    createdAt: '2027-01-01T00:00:00.000Z',
  })

  it('읽은 양식의 id로 제출하고, 그 사이 양식이 바뀌었으면 바뀐 문안을 처음부터 다시 읽게 한다', async () => {
    const user = userEvent.setup()
    const { ApiError } = await import('../../api/contract')
    mockApi.getMyProject.mockResolvedValue({ ...makeView('PLEDGE'), pledgeTemplates: [template(1, '처음 문안')] })
    mockApi.signPledge.mockImplementation(async () => {
      mockApi.getMyProject.mockResolvedValue({ ...makeView('PLEDGE'), pledgeTemplates: [template(3, '바뀐 문안')] })
      throw new ApiError('CONFLICT', '서약서 양식이 새로 바뀌었습니다.')
    })
    renderAt('/eval/projects/7/pledge')
    expect(await screen.findByText('처음 문안')).toBeInTheDocument()
    expect(screen.queryByText('서약서 양식이 바뀌었습니다.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText(/^성명/), '평가위원1')
    await user.click(screen.getByRole('button', { name: '동의하고 제출' }))
    expect(mockApi.signPledge).toHaveBeenCalledWith(7, 'SECURITY', { templateId: 1, signerName: '평가위원1' })

    expect(await screen.findByText('바뀐 문안')).toBeInTheDocument()
    expect(screen.getByText('서약서 양식이 바뀌었습니다.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    expect(screen.getByLabelText(/^성명/)).toHaveValue('평가위원1')
  })

  it('다음 서약서가 나오면 맨 위로 올리고 제목으로 초점을 옮긴다', async () => {
    const user = userEvent.setup()
    const first: MyProjectView = { ...makeView('PLEDGE'), pledgeTemplates: [template(1, '첫 문안'), template(2, '둘째 문안', 'CONFLICT')] }
    const second: MyProjectView = {
      ...first,
      pledges: [
        {
          id: 1,
          projectEvaluatorId: 3,
          templateId: 1,
          pledgeType: 'SECURITY',
          signerName: '평가위원1',
          hasConflict: null,
          conflictDetail: null,
          signedAt: '2027-01-12T05:00:00.000Z',
          ipAddress: null,
          voidedAt: null,
        },
      ],
    }
    mockApi.getMyProject.mockResolvedValue(first)
    mockApi.signPledge.mockImplementation(async () => {
      mockApi.getMyProject.mockResolvedValue(second)
      return second
    })
    renderAt('/eval/projects/7/pledge')
    expect(await screen.findByText('첫 문안')).toBeInTheDocument()
    // 처음 들어왔을 때는 초점을 옮기지 않는다.
    expect(screen.getByRole('heading', { name: /서약서 1 \/ 2/ })).not.toHaveFocus()
    await user.click(screen.getByRole('checkbox'))
    await user.type(screen.getByLabelText(/^성명/), '평가위원1')
    vi.mocked(window.scrollTo).mockClear()
    await user.click(screen.getByRole('button', { name: '동의하고 제출' }))
    expect(await screen.findByText('둘째 문안')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /서약서 2 \/ 2/ })).toHaveFocus()
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })
})

describe('E-06 완료', () => {
  const done = () =>
    makeView('DONE', [
      { pv: 11, status: 'SUBMITTED', scores: { 2: 9, 3: 4 }, comment: '가' },
      { pv: 12, status: 'SUBMITTED', scores: { 2: 8, 3: 4 }, comment: '나' },
    ])

  it('출력을 기록한 뒤에 인쇄하고, 기록하지 못하면 인쇄하지 않는다', async () => {
    const user = userEvent.setup()
    const { ApiError } = await import('../../api/contract')
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      expect(mockApi.logExport).toHaveBeenCalledWith(7, 'EVALUATION_SHEET', 'PDF')
    })
    mockApi.getMyProject.mockResolvedValue(done())
    mockApi.logExport.mockRejectedValueOnce(new ApiError('FORBIDDEN', '이 사업의 평가에서 제외되었습니다.'))
    renderAt('/eval/projects/7/done')
    const button = await screen.findByRole('button', { name: '내 평가표 출력' })
    await user.click(button)
    expect(await screen.findByText('이 사업의 평가에서 제외되었습니다.')).toBeInTheDocument()
    expect(print).not.toHaveBeenCalled()

    mockApi.logExport.mockResolvedValue(undefined)
    await user.click(button)
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    print.mockRestore()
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
    expect(await screen.findByRole('heading', { name: '내 평가표' })).toBeInTheDocument()
  })
})
