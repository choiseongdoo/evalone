import { describe, expect, it } from 'vitest'
import type { CheckItem, EvaluatorStep, MyProjectView } from '../../api/contract'
import type { Criterion, EvaluationStatus, GradeLevel, Score } from '../../domain/types'
import {
  buildSections,
  checkTargetPath,
  finishedSteps,
  groupMissing,
  isRouteAllowed,
  itemScore,
  leavesOf,
  nextVendorToEvaluate,
  parseEvalRoute,
  progressLabel,
  resumePath,
  stepperKeyOf,
  stepperLink,
  vendorProgressList,
} from './model'

const criterion = (id: number, parentId: number | null, name: string, maxScore: number | null, sortOrder: number): Criterion => ({
  id,
  projectId: 1,
  parentId,
  evalType: 'QUAL',
  name,
  description: null,
  maxScore,
  sortOrder,
  scoringMethod: maxScore === null ? null : 'GRADE',
  gradeScores: null,
})

// 부문 2개(항목 2 + 1)와 하위 항목이 없는 최상위 항목 1개
const CRITERIA: Criterion[] = [
  criterion(1, null, '1. 이해', null, 1),
  criterion(2, 1, '이해도', 10, 1),
  criterion(3, 1, '전략', 10, 2),
  criterion(4, null, '2. 기술', null, 2),
  criterion(5, 4, '구성', 5, 1),
  criterion(6, null, '발표', 2.5, 3),
]
const GRADES: GradeLevel[] = [
  { id: 1, projectId: 1, label: '수', ratio: 100, sortOrder: 1 },
  { id: 2, projectId: 1, label: '우', ratio: 90, sortOrder: 2 },
]

const score = (evaluationId: number, criterionId: number, value: number): Score => ({
  id: evaluationId * 100 + criterionId,
  evaluationId,
  criterionId,
  gradeLevelId: null,
  score: value,
  comment: null,
  updatedAt: '2027-01-12T05:00:00.000Z',
})

interface EvalSpec {
  pv: number
  status: EvaluationStatus
  filled: number[]
  comment?: string | null
}

function makeView(step: EvaluatorStep, evaluations: EvalSpec[], overrides: Partial<MyProjectView['project']> = {}): MyProjectView {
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
      ...overrides,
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
    criteria: CRITERIA,
    quantCriteria: [],
    quantScores: [],
    quantMax: 0,
    gradeLevels: GRADES,
    qualMax: 27.5,
    evaluations: evaluations.map((spec, index) => ({
      id: index + 1,
      projectEvaluatorId: 3,
      projectVendorId: spec.pv,
      status: spec.status,
      overallComment: spec.comment ?? null,
      savedAt: null,
      submittedAt: null,
      submitCount: 0,
      scores: spec.filled.map((criterionId) => score(index + 1, criterionId, 1)),
    })),
    changeRequests: [],
    resetAt: null,
  }
}

const ALL = [2, 3, 5, 6]

describe('평가항목 묶기', () => {
  it('평가부문별로 묶고, 하위 항목이 없는 최상위 항목은 그 자체가 한 묶음이다', () => {
    const sections = buildSections(CRITERIA)
    expect(sections.map((section) => section.title)).toEqual(['1. 이해', '2. 기술', null])
    expect(sections.map((section) => section.maxScore)).toEqual([20, 5, 2.5])
    expect(leavesOf(sections).map((leaf) => leaf.id)).toEqual(ALL)
  })

  it('표시 순서(sortOrder)를 따른다', () => {
    const shuffled = [CRITERIA[5], CRITERIA[2], CRITERIA[3], CRITERIA[1], CRITERIA[4], CRITERIA[0]]
    expect(leavesOf(buildSections(shuffled)).map((leaf) => leaf.id)).toEqual(ALL)
  })

  it('표시용 합계의 부동소수 오차를 없앤다', () => {
    const criteria = [criterion(1, null, '가', null, 1), criterion(2, 1, '나', 0.1, 1), criterion(3, 1, '다', 0.2, 2)]
    expect(buildSections(criteria)[0].maxScore).toBe(0.3)
    const view = { ...makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', filled: [2, 3] }]), criteria }
    view.evaluations[0].scores[0].score = 0.1
    view.evaluations[0].scores[1].score = 0.2
    expect(vendorProgressList(view)[0].sum).toBe(0.3)
  })
})

describe('입력값의 점수', () => {
  const graded = CRITERIA[1]
  const leaf: Criterion = { ...graded, scoringMethod: 'DIRECT' }
  it('등급 선택 문항: 배점 × 비율', () => {
    expect(itemScore(graded, { gradeLevelId: 2, score: null, comment: '' }, GRADES, 'RATIO')).toBe(9)
    expect(itemScore(graded, { gradeLevelId: null, score: null, comment: '' }, GRADES, 'RATIO')).toBeNull()
  })
  it('등급 선택 문항: 점수로 입력한 사업이면 문항에 적어 둔 점수. 정하지 않았으면 없음', () => {
    const scored: Criterion = { ...graded, gradeScores: [{ gradeLevelId: 1, score: 10 }, { gradeLevelId: 2, score: 8.5 }] }
    expect(itemScore(scored, { gradeLevelId: 2, score: null, comment: '' }, GRADES, 'SCORE')).toBe(8.5)
    expect(itemScore(graded, { gradeLevelId: 2, score: null, comment: '' }, GRADES, 'SCORE')).toBeNull()
  })
  it('직접 입력 문항: 0 이상 배점 이하만 점수로 본다', () => {
    expect(itemScore(leaf, { gradeLevelId: null, score: 0, comment: '' }, GRADES, 'RATIO')).toBe(0)
    expect(itemScore(leaf, { gradeLevelId: null, score: 10, comment: '' }, GRADES, 'RATIO')).toBe(10)
    expect(itemScore(leaf, { gradeLevelId: null, score: 10.01, comment: '' }, GRADES, 'RATIO')).toBeNull()
    expect(itemScore(leaf, { gradeLevelId: null, score: -1, comment: '' }, GRADES, 'RATIO')).toBeNull()
    expect(itemScore(leaf, { gradeLevelId: null, score: null, comment: '' }, GRADES, 'RATIO')).toBeNull()
  })
})

describe('업체별 진행 상태', () => {
  it('미시작, 입력 중, 종합의견 남음, 입력 완료를 구분한다', () => {
    const view = makeView('EVALUATE', [
      { pv: 11, status: 'DRAFT', filled: ALL, comment: '좋음' },
      { pv: 12, status: 'DRAFT', filled: ALL },
    ])
    const [first, second] = vendorProgressList(view)
    expect(first.state).toBe('COMPLETE')
    expect(progressLabel(first)).toBe('입력 완료')
    expect(first.sum).toBe(4)
    expect(second.state).toBe('IN_PROGRESS')
    expect(progressLabel(second)).toBe('종합의견 남음')

    const partial = vendorProgressList(makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', filled: [2] }]))
    expect(progressLabel(partial[0])).toBe('1 / 4 항목')
    expect(progressLabel(partial[1])).toBe('미시작')
    expect(partial[1].evaluationId).toBeNull()
  })

  it('종합의견이 필수가 아니면 항목만 채워도 완료다', () => {
    const view = makeView('REVIEW', [{ pv: 11, status: 'DRAFT', filled: ALL }], { commentRequired: false })
    expect(vendorProgressList(view)[0].state).toBe('COMPLETE')
  })

  it('제출한 평가와 평가가 끝난 사업의 평가는 고칠 수 없다', () => {
    const view = makeView('REEVALUATE', [
      { pv: 11, status: 'SUBMITTED', filled: ALL, comment: '가' },
      { pv: 12, status: 'REOPENED', filled: ALL, comment: '나' },
    ])
    expect(vendorProgressList(view).map((row) => row.editable)).toEqual([false, true])
    const closed = makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', filled: [] }], { status: 'CONFIRMED' })
    expect(vendorProgressList(closed).every((row) => !row.editable)).toBe(true)
  })
})

describe('주소 읽기', () => {
  it('사업 안의 화면을 알아낸다', () => {
    expect(parseEvalRoute('/eval/projects/7')).toEqual({ route: 'index', projectVendorId: null })
    expect(parseEvalRoute('/eval/projects/7/')).toEqual({ route: 'index', projectVendorId: null })
    expect(parseEvalRoute('/eval/projects/7/pledge').route).toBe('pledge')
    expect(parseEvalRoute('/eval/projects/7/change-request').route).toBe('change-request')
    expect(parseEvalRoute('/eval/projects/7/vendors/12')).toEqual({ route: 'vendor', projectVendorId: 12 })
    expect(parseEvalRoute('/eval/projects/7/vendors/abc').route).toBe('unknown')
    expect(parseEvalRoute('/eval/projects/7/elsewhere').route).toBe('unknown')
  })

  it('단계 표시줄의 칸으로 바꾼다', () => {
    expect(stepperKeyOf('vendor')).toBe('evaluate')
    expect(stepperKeyOf('review')).toBe('review')
    expect(stepperKeyOf('change-request')).toBeNull()
    expect(stepperKeyOf('index')).toBeNull()
  })
})

describe('단계에 맞는 화면', () => {
  it('서약 전과 이해충돌 대기 중에는 서약 화면만 볼 수 있다', () => {
    for (const step of ['PLEDGE', 'CONFLICT_HOLD'] as const) {
      const view = makeView(step, [])
      expect(isRouteAllowed(view, 'pledge', null)).toBe(true)
      for (const route of ['guide', 'vendor', 'review', 'done', 'change-request', 'index'] as const) {
        expect(isRouteAllowed(view, route, 11)).toBe(false)
      }
      expect(resumePath(view)).toBe('/eval/projects/7/pledge')
    }
  })

  it('평가 중에는 안내, 평가, 확인 화면을 오갈 수 있고 완료 화면은 못 본다', () => {
    const view = makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', filled: ALL, comment: '가' }])
    expect(isRouteAllowed(view, 'guide', null)).toBe(true)
    expect(isRouteAllowed(view, 'vendor', 12)).toBe(true)
    expect(isRouteAllowed(view, 'review', null)).toBe(true)
    expect(isRouteAllowed(view, 'pledge', null)).toBe(false)
    expect(isRouteAllowed(view, 'done', null)).toBe(false)
    expect(isRouteAllowed(view, 'change-request', null)).toBe(false)
  })

  it('복구된 업체의 평가가 남아 있어도, 제출한 평가가 있으면 변경을 요청할 수 있다', () => {
    for (const step of ['EVALUATE', 'REVIEW'] as const) {
      const view = makeView(step, [{ pv: 11, status: 'SUBMITTED', filled: ALL, comment: '가' }])
      expect(isRouteAllowed(view, 'change-request', null)).toBe(true)
      expect(isRouteAllowed(view, 'done', null)).toBe(false)
    }
  })

  it('없는 업체의 평가 주소는 허용하지 않는다', () => {
    const view = makeView('EVALUATE', [])
    expect(isRouteAllowed(view, 'vendor', 99)).toBe(false)
    expect(isRouteAllowed(view, 'vendor', null)).toBe(false)
  })

  it('제출 후에는 완료와 변경 요청 화면만 볼 수 있다', () => {
    const view = makeView('DONE', [
      { pv: 11, status: 'SUBMITTED', filled: ALL, comment: '가' },
      { pv: 12, status: 'SUBMITTED', filled: ALL, comment: '나' },
    ])
    expect(isRouteAllowed(view, 'done', null)).toBe(true)
    expect(isRouteAllowed(view, 'change-request', null)).toBe(true)
    expect(isRouteAllowed(view, 'vendor', 11)).toBe(false)
    expect(isRouteAllowed(view, 'review', null)).toBe(false)
    expect(resumePath(view)).toBe('/eval/projects/7/done')
  })

  it('제외된 위원은 어느 화면도 볼 수 없다', () => {
    const view = makeView('EXCLUDED', [])
    expect(isRouteAllowed(view, 'pledge', null)).toBe(false)
    expect(resumePath(view)).toBeNull()
  })

  it('이어서 할 화면: 아직 입력이 없으면 안내, 있으면 덜 채운 업체, 다 채웠으면 확인', () => {
    expect(resumePath(makeView('EVALUATE', []))).toBe('/eval/projects/7/guide')
    const started = makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', filled: ALL, comment: '가' }])
    expect(nextVendorToEvaluate(started)).toBe(12)
    expect(resumePath(started)).toBe('/eval/projects/7/vendors/12')
    const review = makeView('REVIEW', [
      { pv: 11, status: 'DRAFT', filled: ALL, comment: '가' },
      { pv: 12, status: 'DRAFT', filled: ALL, comment: '나' },
    ])
    expect(resumePath(review)).toBe('/eval/projects/7/review')
  })

  it('재평가 중에는 다시 열린 업체로 간다', () => {
    const view = makeView('REEVALUATE', [
      { pv: 11, status: 'SUBMITTED', filled: ALL, comment: '가' },
      { pv: 12, status: 'REOPENED', filled: ALL, comment: '나' },
    ])
    expect(resumePath(view)).toBe('/eval/projects/7/vendors/12')
    expect(isRouteAllowed(view, 'change-request', null)).toBe(true)
    expect(isRouteAllowed(view, 'done', null)).toBe(false)
  })
})

describe('단계 표시줄', () => {
  it('마친 단계를 표시한다', () => {
    expect([...finishedSteps(makeView('PLEDGE', []))]).toEqual([])
    expect([...finishedSteps(makeView('EVALUATE', []))]).toEqual(['pledge'])
    expect([...finishedSteps(makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', filled: [2] }]))]).toEqual(['pledge', 'guide'])
    expect(finishedSteps(makeView('REVIEW', [])).has('evaluate')).toBe(true)
    expect(finishedSteps(makeView('DONE', [])).size).toBe(5)
  })

  it('갈 수 있는 단계에만 연결을 준다', () => {
    const pledge = makeView('PLEDGE', [])
    expect(stepperLink(pledge, 'guide')).toBeUndefined()
    expect(stepperLink(pledge, 'evaluate')).toBeUndefined()
    const evaluating = makeView('EVALUATE', [])
    expect(stepperLink(evaluating, 'guide')).toBe('/eval/projects/7/guide')
    expect(stepperLink(evaluating, 'evaluate')).toBe('/eval/projects/7/vendors/11')
    expect(stepperLink(evaluating, 'review')).toBe('/eval/projects/7/review')
    expect(stepperLink(evaluating, 'done')).toBeUndefined()
    expect(stepperLink(evaluating, 'pledge')).toBeUndefined()
  })
})

describe('빠진 곳', () => {
  const checks: CheckItem[] = [
    { key: 'vendor-11', ok: true, message: '가 업체: 모든 항목을 입력했습니다.' },
    { key: 'score-12-2', ok: false, message: '나 업체의 이해도 항목이 비어 있습니다.', target: { projectVendorId: 12, criterionId: 2 } },
    { key: 'comment-12', ok: false, message: '나 업체의 종합의견이 비어 있습니다.', target: { projectVendorId: 12 } },
  ]

  it('업체별로 묶고, 통과한 항목은 뺀다', () => {
    const view = makeView('EVALUATE', [
      { pv: 11, status: 'DRAFT', filled: ALL, comment: '가' },
      { pv: 12, status: 'DRAFT', filled: [3, 5, 6] },
    ])
    const groups = groupMissing(view, checks)
    expect(groups).toHaveLength(1)
    expect(groups[0].projectVendorId).toBe(12)
    expect(groups[0].notStarted).toBe(false)
    expect(groups[0].items.map((item) => item.key)).toEqual(['score-12-2', 'comment-12'])
  })

  it('아직 시작하지 않은 업체를 표시한다', () => {
    const view = makeView('EVALUATE', [{ pv: 11, status: 'DRAFT', filled: ALL, comment: '가' }])
    expect(groupMissing(view, checks)[0].notStarted).toBe(true)
  })

  it('빠진 곳으로 가는 주소: 항목이면 그 항목, 아니면 종합의견', () => {
    expect(checkTargetPath(7, checks[1])).toBe('/eval/projects/7/vendors/12#c-2')
    expect(checkTargetPath(7, checks[2])).toBe('/eval/projects/7/vendors/12#overall')
    expect(checkTargetPath(7, checks[0])).toBeNull()
  })
})
