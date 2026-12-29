/**
 * 평가위원 화면이 함께 쓰는 계산(순수 함수). React와 API 구현에 의존하지 않는다.
 * - 평가항목을 평가부문별로 묶기
 * - 업체별 입력 진행 상태
 * - 지금 단계에서 갈 수 있는 화면과, 이어서 할 화면의 주소
 */
import type { CheckItem, EvaluatorStep, MyProjectView } from '../../api/contract'
import { paths } from '../../app/paths'
import { gradeScoreOf, sumScores } from '../../domain/scoring'
import type { Criterion, EvaluationStatus, GradeInputMode, GradeLevel, Id, Score } from '../../domain/types'

// ---------------------------------------------------------------------------
// 평가항목 묶음
// ---------------------------------------------------------------------------

/** 평가부문 하나와 그 안의 점수를 매기는 항목들 */
export interface CriteriaSection {
  key: string
  /** 평가부문 이름. 하위 항목이 없는 최상위 항목이면 null(항목 자체가 한 묶음이다) */
  title: string | null
  description: string | null
  /** 묶음 안 항목의 배점 합계 */
  maxScore: number
  /** 점수를 매기는 항목(최하위), 표시 순서대로 */
  leaves: Criterion[]
}

function inOrder(a: Criterion, b: Criterion): number {
  return a.sortOrder - b.sortOrder || a.id - b.id
}

export function buildSections(criteria: Criterion[]): CriteriaSection[] {
  const ids = new Set(criteria.map((criterion) => criterion.id))
  const roots = criteria
    .filter((criterion) => criterion.parentId === null || !ids.has(criterion.parentId))
    .sort(inOrder)
  return roots.map((root) => {
    const children = criteria.filter((criterion) => criterion.parentId === root.id && criterion.id !== root.id).sort(inOrder)
    const leaves = children.length > 0 ? children : [root]
    return {
      key: `section-${root.id}`,
      title: children.length > 0 ? root.name : null,
      description: children.length > 0 ? root.description : null,
      maxScore: sumScores(leaves.map((leaf) => leaf.maxScore ?? 0)),
      leaves,
    }
  })
}

/** 점수를 매기는 항목 전체(표시 순서대로) */
export function leavesOf(sections: CriteriaSection[]): Criterion[] {
  return sections.flatMap((section) => section.leaves)
}

// ---------------------------------------------------------------------------
// 업체별 진행 상태
// ---------------------------------------------------------------------------

export type VendorProgressState = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETE'

export interface VendorProgress {
  projectVendorId: Id
  vendorName: string
  /** 평가표가 아직 없으면 null */
  evaluationId: Id | null
  evaluationStatus: EvaluationStatus | null
  /** 점수를 넣은 항목 수 */
  filled: number
  /** 전체 항목 수 */
  total: number
  /** 종합의견을 적었는지 */
  hasOverallComment: boolean
  /** 종합의견이 필수인데 비어 있으면 true */
  commentMissing: boolean
  /** 넣은 점수의 합 */
  sum: number
  /** NOT_STARTED: 아무것도 없음, COMPLETE: 모든 항목(과 필수 종합의견)을 채움 */
  state: VendorProgressState
  /** 고칠 수 있는 평가인지(제출된 평가는 false) */
  editable: boolean
}

export function isBlank(text: string | null | undefined): boolean {
  return text === null || text === undefined || text.trim() === ''
}

export function progressState(filled: number, total: number, hasComment: boolean, commentRequired: boolean): VendorProgressState {
  if (filled === 0 && !hasComment) return 'NOT_STARTED'
  if (total > 0 && filled >= total && (!commentRequired || hasComment)) return 'COMPLETE'
  return 'IN_PROGRESS'
}

export function vendorProgressList(view: MyProjectView): VendorProgress[] {
  const leaves = leavesOf(buildSections(view.criteria))
  const leafIds = new Set(leaves.map((leaf) => leaf.id))
  return view.vendors.map((vendor) => {
    const evaluation = view.evaluations.find((row) => row.projectVendorId === vendor.projectVendorId)
    const scores = (evaluation?.scores ?? []).filter((score) => leafIds.has(score.criterionId))
    const hasOverallComment = !isBlank(evaluation?.overallComment)
    return {
      projectVendorId: vendor.projectVendorId,
      vendorName: vendor.vendorName,
      evaluationId: evaluation?.id ?? null,
      evaluationStatus: evaluation?.status ?? null,
      filled: scores.length,
      total: leaves.length,
      hasOverallComment,
      commentMissing: view.project.commentRequired && !hasOverallComment,
      sum: sumScores(scores.map((score) => score.score)),
      state: progressState(scores.length, leaves.length, hasOverallComment, view.project.commentRequired),
      editable: view.project.status === 'OPEN' && evaluation?.status !== 'SUBMITTED',
    }
  })
}

/** 담당 부서가 입력한 이 업체의 정량 점수 */
export interface VendorQuant {
  /** 항목 id → 점수. 아직 입력하지 않은 항목은 없다. */
  scores: Map<Id, number>
  /** 입력된 점수의 합 */
  sum: number
  /** 담당 부서가 아직 입력하지 않은 항목 수 */
  missing: number
}

export function vendorQuant(view: Pick<MyProjectView, 'quantCriteria' | 'quantScores'>, projectVendorId: Id): VendorQuant {
  const scores = new Map(view.quantScores.filter((row) => row.projectVendorId === projectVendorId).map((row) => [row.criterionId, row.score]))
  return {
    scores,
    sum: sumScores([...scores.values()]),
    missing: leavesOf(buildSections(view.quantCriteria)).filter((leaf) => !scores.has(leaf.id)).length,
  }
}

/** 정량 점수가 비어 있을 때의 안내 */
export const QUANT_MISSING_NOTE = '담당 부서가 아직 입력하지 않은 정량 항목은 합계에 들어 있지 않습니다.'

/** 진행 상태를 한 마디로. 예: "입력 완료", "5 / 8 항목", "미시작" */
export function progressLabel(progress: Pick<VendorProgress, 'state' | 'filled' | 'total' | 'commentMissing'>): string {
  if (progress.state === 'NOT_STARTED') return '미시작'
  if (progress.state === 'COMPLETE') return '입력 완료'
  if (progress.filled >= progress.total && progress.commentMissing) return '종합의견 남음'
  return `${progress.filled} / ${progress.total} 항목`
}

// ---------------------------------------------------------------------------
// 점수 표시
// ---------------------------------------------------------------------------

/** 등급을 고르는 문항인지. 아니면 점수를 직접 적는 문항이다. 입력 방식은 문항마다 다를 수 있다. */
export function isGradeItem(criterion: Pick<Criterion, 'scoringMethod'>): boolean {
  return criterion.scoringMethod === 'GRADE'
}

/** 평가 화면에 입력되어 있는 항목 한 칸의 값 */
export interface ItemValue {
  gradeLevelId: Id | null
  score: number | null
  comment: string
}

/** 입력값의 점수. 아직 넣지 않았거나 범위(0 ~ 배점)를 벗어났으면 null */
export function itemScore(criterion: Criterion, value: ItemValue, gradeLevels: GradeLevel[], mode: GradeInputMode): number | null {
  if (isGradeItem(criterion)) {
    const grade = gradeLevels.find((row) => row.id === value.gradeLevelId)
    return grade ? gradeScoreOf(criterion, grade, mode) : null
  }
  const max = criterion.maxScore ?? 0
  if (value.score === null || value.score < 0 || value.score > max) return null
  return value.score
}

/**
 * 이대로는 저장할 수 없는 입력인지. 저장된 점수와 의견은 그대로 두고 위원이 고치게 한다.
 * OUT_OF_RANGE: 점수가 범위(0 ~ 배점)를 벗어남. COMMENT_ONLY: 의견을 남긴 채 점수를 비움(점수 없이 의견만 저장할 수 없다).
 */
export function unsettledReason(criterion: Criterion, value: ItemValue): 'OUT_OF_RANGE' | 'COMMENT_ONLY' | null {
  if (isGradeItem(criterion)) return null
  if (value.score === null) return isBlank(value.comment) ? null : 'COMMENT_ONLY'
  return value.score < 0 || value.score > (criterion.maxScore ?? 0) ? 'OUT_OF_RANGE' : null
}

/** 점수 한 칸의 등급 이름. 점수를 직접 적은 문항이거나 등급을 못 찾으면 null */
export function gradeLabelOf(score: Score | undefined, gradeLevels: GradeLevel[]): string | null {
  if (!score || score.gradeLevelId === null) return null
  return gradeLevels.find((grade) => grade.id === score.gradeLevelId)?.label ?? null
}

// ---------------------------------------------------------------------------
// 단계와 화면 이동
// ---------------------------------------------------------------------------

/** 사업 안의 화면(주소의 마지막 부분) */
export type EvalRoute = 'index' | 'pledge' | 'guide' | 'vendor' | 'review' | 'done' | 'change-request' | 'unknown'

/** 단계 표시줄의 칸 */
export type StepperKey = 'pledge' | 'guide' | 'evaluate' | 'review' | 'done'

/** /eval/projects/:id 뒤의 주소를 읽어 어느 화면인지 알아낸다. */
export function parseEvalRoute(pathname: string): { route: EvalRoute; projectVendorId: Id | null } {
  const match = /^\/eval\/projects\/[^/]+\/?(.*)$/.exec(pathname)
  const parts = (match?.[1] ?? '').split('/').filter((part) => part !== '')
  if (parts.length === 0) return { route: 'index', projectVendorId: null }
  const [head, second] = parts
  if (head === 'vendors' && parts.length === 2) {
    const id = Number(second)
    return Number.isInteger(id) && id > 0 ? { route: 'vendor', projectVendorId: id } : { route: 'unknown', projectVendorId: null }
  }
  if (parts.length === 1 && (head === 'pledge' || head === 'guide' || head === 'review' || head === 'done' || head === 'change-request')) {
    return { route: head, projectVendorId: null }
  }
  return { route: 'unknown', projectVendorId: null }
}

const ALLOWED: Record<EvaluatorStep, EvalRoute[]> = {
  PLEDGE: ['pledge'],
  CONFLICT_HOLD: ['pledge'],
  EVALUATE: ['guide', 'vendor', 'review'],
  REVIEW: ['guide', 'vendor', 'review'],
  DONE: ['done', 'change-request'],
  REEVALUATE: ['guide', 'vendor', 'review', 'change-request'],
  SUSPENDED: [],
  EXCLUDED: [],
}

/** 지금 단계에서 볼 수 있는 화면인지. 앞 단계를 마쳐야 다음 단계로 넘어간다. */
export function isRouteAllowed(view: MyProjectView, route: EvalRoute, projectVendorId: Id | null): boolean {
  // 제외되었던 업체가 복구되면 제출한 평가와 남은 평가가 함께 있다. 제출한 것은 그때도 변경을 요청할 수 있다.
  if (route === 'change-request' && (view.step === 'EVALUATE' || view.step === 'REVIEW')) {
    return view.evaluations.some((evaluation) => evaluation.status === 'SUBMITTED')
  }
  if (!ALLOWED[view.step].includes(route)) return false
  if (route === 'vendor') return view.vendors.some((vendor) => vendor.projectVendorId === projectVendorId)
  return true
}

/** 평가 화면에 들어갈 때 먼저 보여줄 업체: 다시 평가할 업체, 없으면 덜 채운 업체, 없으면 첫 업체 */
export function nextVendorToEvaluate(view: MyProjectView): Id | null {
  const list = vendorProgressList(view)
  if (list.length === 0) return null
  const reopened = list.find((row) => row.evaluationStatus === 'REOPENED')
  if (reopened) return reopened.projectVendorId
  const incomplete = list.find((row) => row.editable && row.state !== 'COMPLETE')
  return (incomplete ?? list[0]).projectVendorId
}

/** 지금 이어서 해야 할 화면의 주소. 제외되었거나 게시가 중지되었으면 갈 곳이 없어 null */
export function resumePath(view: MyProjectView): string | null {
  const projectId = view.project.id
  const vendorPath = (): string => {
    const target = nextVendorToEvaluate(view)
    return target === null ? paths.eval.project(projectId, 'guide') : paths.eval.vendor(projectId, target)
  }
  switch (view.step) {
    case 'SUSPENDED':
    case 'EXCLUDED':
      return null
    case 'PLEDGE':
    case 'CONFLICT_HOLD':
      return paths.eval.project(projectId, 'pledge')
    case 'EVALUATE':
      // 아직 아무것도 입력하지 않았으면 안내부터 본다.
      return view.evaluations.length === 0 ? paths.eval.project(projectId, 'guide') : vendorPath()
    case 'REVIEW':
      return paths.eval.project(projectId, 'review')
    case 'DONE':
      return paths.eval.project(projectId, 'done')
    case 'REEVALUATE':
      return vendorPath()
  }
}

const STEPPER_ORDER: StepperKey[] = ['pledge', 'guide', 'evaluate', 'review', 'done']

/** 지금 화면이 단계 표시줄의 어느 칸인지. 변경 요청 화면은 어느 칸도 아니다. */
export function stepperKeyOf(route: EvalRoute): StepperKey | null {
  if (route === 'pledge' || route === 'guide' || route === 'review' || route === 'done') return route
  if (route === 'vendor') return 'evaluate'
  return null
}

/** 이미 마친 단계 */
export function finishedSteps(view: MyProjectView): Set<StepperKey> {
  switch (view.step) {
    case 'PLEDGE':
    case 'CONFLICT_HOLD':
    case 'SUSPENDED':
    case 'EXCLUDED':
      return new Set()
    case 'EVALUATE':
      return new Set<StepperKey>(view.evaluations.length > 0 ? ['pledge', 'guide'] : ['pledge'])
    case 'REEVALUATE':
      return new Set<StepperKey>(['pledge', 'guide'])
    case 'REVIEW':
      return new Set<StepperKey>(['pledge', 'guide', 'evaluate'])
    case 'DONE':
      return new Set(STEPPER_ORDER)
  }
}

/** 단계 표시줄에서 눌러서 갈 수 있는 칸의 주소. 갈 수 없는 칸은 undefined */
export function stepperLink(view: MyProjectView, key: StepperKey): string | undefined {
  const projectId = view.project.id
  const allowed = ALLOWED[view.step]
  if (key === 'evaluate') {
    if (!allowed.includes('vendor')) return undefined
    const target = nextVendorToEvaluate(view)
    return target === null ? undefined : paths.eval.vendor(projectId, target)
  }
  return allowed.includes(key) ? paths.eval.project(projectId, key) : undefined
}

// ---------------------------------------------------------------------------
// 빠진 곳
// ---------------------------------------------------------------------------

/** 평가 화면에서 항목 위치로 바로 가기 위한 표시(#c-12, #overall) */
export function criterionAnchor(criterionId: Id): string {
  return `c-${criterionId}`
}
export const OVERALL_ANCHOR = 'overall'

/** 점검 항목이 가리키는 곳의 주소. 가리키는 업체가 없으면 null */
export function checkTargetPath(projectId: Id, item: CheckItem): string | null {
  const projectVendorId = item.target?.projectVendorId
  if (projectVendorId === undefined) return null
  const anchor = item.target?.criterionId !== undefined ? criterionAnchor(item.target.criterionId) : OVERALL_ANCHOR
  return `${paths.eval.vendor(projectId, projectVendorId)}#${anchor}`
}

export interface MissingGroup {
  projectVendorId: Id
  vendorName: string
  /** 아직 아무것도 입력하지 않은 업체면 true. 항목을 하나하나 늘어놓지 않고 한 줄로 안내한다. */
  notStarted: boolean
  items: CheckItem[]
}

/** 통과하지 못한 점검 항목을 업체별로 묶는다. 업체는 평가 순서대로. */
export function groupMissing(view: MyProjectView, checks: CheckItem[]): MissingGroup[] {
  const progress = vendorProgressList(view)
  const groups: MissingGroup[] = []
  for (const vendor of progress) {
    const items = checks.filter((item) => !item.ok && item.target?.projectVendorId === vendor.projectVendorId)
    if (items.length === 0) continue
    groups.push({
      projectVendorId: vendor.projectVendorId,
      vendorName: vendor.vendorName,
      notStarted: vendor.state === 'NOT_STARTED',
      items,
    })
  }
  return groups
}
