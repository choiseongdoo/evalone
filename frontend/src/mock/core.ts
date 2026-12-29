/**
 * mock API의 공통 부분: 실행 환경(저장소, 세션, 시각), 로그인 확인과 권한 검사,
 * 기록 남기기, 여러 API가 함께 쓰는 조회·점검·집계 함수.
 *
 * 이 구현은 3단계의 서버 역할을 대신한다. 권한과 업무 규칙(AGENTS.md 5장)을 모두 여기서 검사한다.
 *
 * 부서 범위: 관리자용 메서드는 requireAdmin이 돌려주는 AdminScope로만 사업과 딸린 자료를 찾는다.
 * 범위를 거치지 않는 찾기 함수(findProject 등)는 이 파일 밖으로 내보내지 않는다.
 */
import { ApiError } from '../api/contract'
import type {
  ApiErrorCode,
  ChangeRequestView,
  CheckItem,
  CriteriaBundle,
  EvaluationSheet,
  EvaluatorStep,
  MyProjectView,
  PledgeState,
  ProjectEvaluatorView,
  ProjectSummary,
  ProjectVendorView,
  SessionUser,
} from '../api/contract'
import { BLIND_MIN_VENDORS, blindVendorLabel } from '../domain/blindLabel'
import { computePriceScores, validatePriceFormula } from '../domain/priceFormula'
import type { PriceResult } from '../domain/priceFormula'
import { aggregate, criteriaTotals, gradeScoreOf, leafCriteria, sumScores } from '../domain/scoring'
import { isAdminRole, LABELS } from '../domain/types'
import type {
  AggregateResult,
  AuditAction,
  ChangeRequest,
  Criterion,
  Evaluation,
  GradeLevel,
  Id,
  IsoDateTime,
  PriceFormula,
  Project,
  ProjectEvaluator,
  ProjectSettings,
  ProjectVendor,
  Proposal,
  ResultItem,
  ResultVersion,
  Score,
  User,
} from '../domain/types'
import type { FileStore } from './files'
import { SESSION_KEY, loadDb, mutateDb } from './store'
import type { Db, KeyValueStore, ResultExtra, UserRow } from './store'

// ---------------------------------------------------------------------------
// 실행 환경
// ---------------------------------------------------------------------------

export interface Ctx {
  storage: KeyValueStore
  session: KeyValueStore
  files: FileStore
  now(): Date
  /** 현재 시각(UTC ISO 8601) */
  iso(): IsoDateTime
  /** 저장된 자료를 다시 읽는다. */
  read(): Db
  /** 읽기, 고치기, 저장소 규칙 검사, 저장을 한 번에 한다. */
  write<T>(fn: (db: Db) => T, options?: { silent?: boolean }): T
  /** 파일을 새 창에서 열 수 있는 주소로 바꾼다. */
  toUrl(blob: Blob): Promise<string>
  userAgent: string | null
}

export function createCtx(parts: {
  storage: KeyValueStore
  session: KeyValueStore
  files: FileStore
  now: () => Date
  toUrl: (blob: Blob) => Promise<string>
}): Ctx {
  return {
    ...parts,
    iso: () => parts.now().toISOString(),
    read: () => loadDb(parts.storage),
    write: (fn, options) => mutateDb(parts.storage, fn, options),
    userAgent: typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : null,
  }
}

// ---------------------------------------------------------------------------
// 작은 도구
// ---------------------------------------------------------------------------

export function fail(code: ApiErrorCode, message: string, details: CheckItem[] = []): never {
  throw new ApiError(code, message, details)
}

export function isBlank(text: string | null | undefined): boolean {
  return text === null || text === undefined || String(text).trim() === ''
}

/** 앞뒤 공백을 떼고, 비어 있으면 null */
export function clean(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null
  const trimmed = String(text).trim()
  return trimmed === '' ? null : trimmed
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** 소수 자릿수(문자열 표기 기준). 1e-7 같은 지수 표기는 자릿수가 많은 것으로 본다. */
export function decimalsOf(value: number): number {
  const text = String(value)
  if (text.includes('e') || text.includes('E')) return 99
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

export function formatWon(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 1원 이상의 정수 금액인지 */
export function isMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

// ---------------------------------------------------------------------------
// 로그인 세션과 권한
// ---------------------------------------------------------------------------

interface SessionData {
  userId: Id
  loginId: string
  /** 로그인할 때의 비밀번호 솔트. 비밀번호를 정할 때마다 새로 만들므로, 달라졌으면 옛 비밀번호로 연 로그인이다. */
  passwordSalt: string
}

export function setSession(ctx: Ctx, user: UserRow | null): void {
  if (user === null) {
    ctx.session.removeItem(SESSION_KEY)
    return
  }
  const data: SessionData = { userId: user.id, loginId: user.loginId, passwordSalt: user.passwordSalt }
  ctx.session.setItem(SESSION_KEY, JSON.stringify(data))
}

/** 이 탭에 로그인한 사용자. 로그인하지 않았거나, 계정이 정지·삭제되었거나, 로그인한 뒤 비밀번호가 바뀌었으면 null */
export function currentUser(ctx: Ctx, db: Db): UserRow | null {
  const raw = ctx.session.getItem(SESSION_KEY)
  if (raw === null) return null
  let data: Partial<SessionData> | null
  try {
    data = JSON.parse(raw) as Partial<SessionData> | null
  } catch {
    return null
  }
  if (data === null || typeof data !== 'object') return null
  const user = db.users.find((row) => row.id === data.userId && row.loginId === data.loginId)
  if (user === undefined || !user.isActive) return null
  if (user.passwordSalt !== data.passwordSalt) return null
  return user
}

/** 로그인해야 쓸 수 있는 기능의 첫머리에서 부른다. 임시 비밀번호 상태면 비밀번호부터 바꿔야 한다. */
export function requireUser(ctx: Ctx, db: Db, options: { allowMustChange?: boolean } = {}): UserRow {
  const user = currentUser(ctx, db)
  if (user === null) fail('UNAUTHENTICATED', '로그인이 필요합니다. 다시 로그인해 주세요.')
  if (user.mustChangePassword && !options.allowMustChange) {
    fail('FORBIDDEN', '비밀번호를 먼저 바꿔야 합니다. 비밀번호 변경 화면에서 새 비밀번호를 정해 주세요.')
  }
  return user
}

/**
 * 관리자(전체관리자, 부서관리자) 한 명이 다룰 수 있는 범위.
 * 사업과 딸린 자료를 찾는 함수는 모두 사업의 부서를 확인하고, 범위 밖이면 없는 것과 똑같은 오류를 낸다.
 * 문장까지 같아야 다른 부서에 그런 사업이 있는지 알 수 없으므로, 찾기와 범위 검사를 한 곳에서 한다.
 */
export interface AdminScope {
  me: UserRow
  /** null이면 전체관리자(모든 부서) */
  departmentId: Id | null
  /** 범위 안의 사업 */
  projects(): Project[]
  project(projectId: Id): Project
  projectVendor(projectVendorId: Id): { projectVendor: ProjectVendor; project: Project }
  projectEvaluator(projectEvaluatorId: Id): { projectEvaluator: ProjectEvaluator; project: Project }
  proposal(proposalId: Id): { proposal: Proposal; projectVendor: ProjectVendor; project: Project }
  evaluation(evaluationId: Id): {
    evaluation: Evaluation
    projectEvaluator: ProjectEvaluator
    projectVendor: ProjectVendor
    project: Project
  }
  /** 범위 안의 변경 요청 */
  changeRequests(): ChangeRequest[]
  changeRequest(requestId: Id): { request: ChangeRequest; evaluation: Evaluation; project: Project }
  resultVersion(resultVersionId: Id): { version: ResultVersion; project: Project }
  resultItem(resultItemId: Id): { item: ResultItem; version: ResultVersion; project: Project }
  /** 볼 수 있는 계정. 부서관리자는 공용 위원과 자기 부서 위원만 본다. */
  users(): UserRow[]
  /** 볼 수 있는 계정 하나. 범위 밖의 계정은 없는 것과 같다. */
  user(userId: Id): UserRow
  /** 고칠 수 있는 계정 하나. 부서관리자에게 공용 위원은 보이지만 고칠 수 없다(FORBIDDEN). */
  manageableUser(userId: Id): UserRow
}

function createAdminScope(db: Db, me: UserRow): AdminScope {
  const departmentId = me.role === 'ADMIN' ? null : me.departmentId
  // 소속 부서가 없는 부서관리자(있을 수 없는 자료)는 아무 사업도 볼 수 없다.
  const sees = (project: Project | undefined): project is Project =>
    project !== undefined && (me.role === 'ADMIN' || (departmentId !== null && project.departmentId === departmentId))
  const seesUser = (user: UserRow | undefined): user is UserRow =>
    user !== undefined &&
    (me.role === 'ADMIN' || (user.role === 'EVALUATOR' && (user.departmentId === null || user.departmentId === departmentId)))
  const projectOf = (projectId: Id | undefined): Project | undefined => db.projects.find((row) => row.id === projectId)

  const requestTarget = (request: ChangeRequest | undefined) => {
    const evaluation = db.evaluations.find((row) => row.id === request?.evaluationId)
    const projectEvaluator = db.projectEvaluators.find((row) => row.id === evaluation?.projectEvaluatorId)
    return { evaluation, project: projectOf(projectEvaluator?.projectId) }
  }

  const user = (userId: Id): UserRow => {
    const row = db.users.find((item) => item.id === userId)
    if (!seesUser(row)) fail('NOT_FOUND', '계정을 찾을 수 없습니다.')
    return row
  }

  return {
    me,
    departmentId,
    projects: () => db.projects.filter(sees),
    project(projectId) {
      const project = projectOf(projectId)
      if (!sees(project)) fail('NOT_FOUND', '사업을 찾을 수 없습니다.')
      return project
    },
    projectVendor(projectVendorId) {
      const projectVendor = db.projectVendors.find((row) => row.id === projectVendorId)
      const project = projectOf(projectVendor?.projectId)
      if (projectVendor === undefined || !sees(project)) fail('NOT_FOUND', '참가업체를 찾을 수 없습니다.')
      return { projectVendor, project }
    },
    projectEvaluator(projectEvaluatorId) {
      const projectEvaluator = db.projectEvaluators.find((row) => row.id === projectEvaluatorId)
      const project = projectOf(projectEvaluator?.projectId)
      if (projectEvaluator === undefined || !sees(project)) fail('NOT_FOUND', '배정된 평가위원을 찾을 수 없습니다.')
      return { projectEvaluator, project }
    },
    proposal(proposalId) {
      const proposal = db.proposals.find((row) => row.id === proposalId)
      const projectVendor = db.projectVendors.find((row) => row.id === proposal?.projectVendorId)
      const project = projectOf(projectVendor?.projectId)
      if (proposal === undefined || projectVendor === undefined || !sees(project)) fail('NOT_FOUND', '제안서 파일을 찾을 수 없습니다.')
      return { proposal, projectVendor, project }
    },
    evaluation(evaluationId) {
      const evaluation = db.evaluations.find((row) => row.id === evaluationId)
      const projectEvaluator = db.projectEvaluators.find((row) => row.id === evaluation?.projectEvaluatorId)
      const projectVendor = db.projectVendors.find((row) => row.id === evaluation?.projectVendorId)
      const project = projectOf(projectEvaluator?.projectId)
      if (evaluation === undefined || projectEvaluator === undefined || projectVendor === undefined || !sees(project)) {
        fail('NOT_FOUND', '평가표를 찾을 수 없습니다.')
      }
      return { evaluation, projectEvaluator, projectVendor, project }
    },
    changeRequests: () => db.changeRequests.filter((row) => sees(requestTarget(row).project)),
    changeRequest(requestId) {
      const request = db.changeRequests.find((row) => row.id === requestId)
      const { evaluation, project } = requestTarget(request)
      if (request === undefined || evaluation === undefined || !sees(project)) fail('NOT_FOUND', '변경 요청을 찾을 수 없습니다.')
      return { request, evaluation, project }
    },
    resultVersion(resultVersionId) {
      const version = db.resultVersions.find((row) => row.id === resultVersionId)
      const project = projectOf(version?.projectId)
      if (version === undefined || !sees(project)) fail('NOT_FOUND', '확정 버전을 찾을 수 없습니다.')
      return { version, project }
    },
    resultItem(resultItemId) {
      const item = db.resultItems.find((row) => row.id === resultItemId)
      const version = db.resultVersions.find((row) => row.id === item?.resultVersionId)
      const project = projectOf(version?.projectId)
      if (item === undefined || version === undefined || !sees(project)) fail('NOT_FOUND', '확정 결과를 찾을 수 없습니다.')
      return { item, version, project }
    },
    users: () => db.users.filter(seesUser),
    user,
    manageableUser(userId) {
      const row = user(userId)
      if (me.role !== 'ADMIN' && row.departmentId !== departmentId) {
        fail('FORBIDDEN', '여러 부서가 함께 쓰는 공용 평가위원의 계정은 전체관리자만 고칠 수 있습니다.')
      }
      return row
    },
  }
}

/** 관리자용 기능의 첫머리에서 부른다. 부서관리자도 쓸 수 있으며, 돌려주는 범위로만 자료를 찾는다. */
export function requireAdmin(ctx: Ctx, db: Db): AdminScope {
  const user = requireUser(ctx, db)
  if (!isAdminRole(user.role)) fail('FORBIDDEN', '관리자만 쓸 수 있는 기능입니다.')
  return createAdminScope(db, user)
}

/** 전체관리자만 쓰는 기능의 첫머리에서 부른다. */
export function requireSystemAdmin(ctx: Ctx, db: Db): AdminScope {
  const scope = requireAdmin(ctx, db)
  if (scope.me.role !== 'ADMIN') fail('FORBIDDEN', '전체관리자만 쓸 수 있는 기능입니다.')
  return scope
}

export function requireEvaluator(ctx: Ctx, db: Db): UserRow {
  const user = requireUser(ctx, db)
  if (user.role !== 'EVALUATOR') fail('FORBIDDEN', '평가위원만 쓸 수 있는 기능입니다.')
  return user
}

export function toUser(row: UserRow): User {
  const { passwordHash: _hash, passwordSalt: _salt, ...user } = row
  return user
}

export function toSessionUser(db: Db, row: UserRow): SessionUser {
  const departmentId = row.role === 'DEPT_ADMIN' ? row.departmentId : null
  return {
    id: row.id,
    loginId: row.loginId,
    name: row.name,
    role: row.role,
    evaluatorType: row.evaluatorType,
    departmentId,
    departmentName: departmentId === null ? null : departmentNameOf(db, departmentId),
    mustChangePassword: row.mustChangePassword,
  }
}

// ---------------------------------------------------------------------------
// 접속·변경 기록
// ---------------------------------------------------------------------------

export interface AuditExtra {
  projectId?: Id | null
  entityType?: string | null
  entityId?: Id | null
  before?: unknown
  after?: unknown
  /** 로그인 실패처럼 행위자를 알 수 없을 때 입력한 아이디 */
  actorName?: string | null
}

/**
 * 기록 한 건을 덧붙인다(docs/02-process.md 2.7).
 * 프로토타입은 브라우저 안에서 돌아 접속 IP를 알 수 없으므로 ipAddress는 null이다.
 */
export function audit(ctx: Ctx, db: Db, actor: UserRow | null, action: AuditAction, extra: AuditExtra = {}): void {
  const id = (db.seq.auditLogs ?? 0) + 1
  db.seq.auditLogs = id
  db.auditLogs.push({
    id,
    actorId: actor?.id ?? null,
    actorName: actor?.name ?? extra.actorName ?? null,
    action,
    projectId: extra.projectId ?? null,
    entityType: extra.entityType ?? null,
    entityId: extra.entityId ?? null,
    before: extra.before === undefined ? null : clone(extra.before),
    after: extra.after === undefined ? null : clone(extra.after),
    ipAddress: null,
    userAgent: ctx.userAgent,
    createdAt: ctx.iso(),
  })
}

// ---------------------------------------------------------------------------
// 행 찾기
// ---------------------------------------------------------------------------

export function departmentNameOf(db: Db, departmentId: Id): string {
  return db.departments.find((row) => row.id === departmentId)?.name ?? '(알 수 없음)'
}

export function userName(db: Db, userId: Id | null): string {
  if (userId === null) return ''
  return db.users.find((row) => row.id === userId)?.name ?? '(알 수 없음)'
}

export function vendorNameOf(db: Db, projectVendor: ProjectVendor): string {
  return db.vendors.find((row) => row.id === projectVendor.vendorId)?.name ?? '(알 수 없음)'
}

/** 평가위원에게 업체명을 가리는 사업인지. 제외된 업체도 세어, 평가중에 업체를 제외해도 이름이 드러나지 않게 한다. */
export function vendorsBlinded(db: Db, projectId: Id): boolean {
  return projectVendorsOf(db, projectId).length >= BLIND_MIN_VENDORS
}

/**
 * 평가위원에게 보여줄 업체 이름. 평가위원에게 내려보내는 값에는 vendorNameOf 대신 이것을 쓴다.
 * 글자는 제외된 업체까지 넣은 평가 순서로 정하므로, 업체를 제외하거나 복구해도 바뀌지 않는다.
 */
export function evaluatorVendorName(db: Db, projectVendor: ProjectVendor): string {
  if (!vendorsBlinded(db, projectVendor.projectId)) return vendorNameOf(db, projectVendor)
  return blindVendorLabel(projectVendorsOf(db, projectVendor.projectId).findIndex((row) => row.id === projectVendor.id))
}

/**
 * 이해충돌 확인서에 보여줄 실제 업체명. 확인서를 쓰는 동안(보안서약서를 낸 뒤, 확인서를 내기 전)에만 준다.
 * 평가 순서가 아니라 이름순으로 주어 A업체, B업체와의 짝을 밝히지 않는다. 제외된 업체를 빼면 한 곳만 남았을 때
 * 짝이 드러나고 복구한 업체의 확인이 빠지므로, 등록된 업체를 모두 넣는다.
 */
function conflictVendorNames(db: Db, project: Project, projectEvaluator: ProjectEvaluator): string[] {
  if (project.status !== 'OPEN' || !project.isPublished || projectEvaluator.status !== 'ACTIVE') return []
  const signed = new Set(validPledges(db, projectEvaluator.id).map((row) => row.pledgeType))
  if (!signed.has('SECURITY') || signed.has('CONFLICT')) return []
  return projectVendorsOf(db, project.id)
    .map((row) => vendorNameOf(db, row))
    .sort((a, b) => a.localeCompare(b, 'ko'))
}

/** 평가위원이 볼 수 있는 제안서 파일(가격제안서 제외) */
function evaluatorProposals(db: Db, projectVendorId: Id): Proposal[] {
  return db.proposals
    .filter((row) => row.projectVendorId === projectVendorId && row.evaluatorVisible && row.docType !== 'PRICE')
    .sort((a, b) => a.id - b.id)
}

/** 평가위원에게 보여줄 파일 이름. 올린 파일의 이름에는 업체명이 들어 있기 쉬우므로, 업체명을 가리는 사업에서는 새로 짓는다. */
export function evaluatorFileName(db: Db, projectVendor: ProjectVendor, proposal: Proposal): string {
  if (!vendorsBlinded(db, projectVendor.projectId)) return proposal.originalName
  const sameType = evaluatorProposals(db, projectVendor.id).filter((row) => row.docType === proposal.docType)
  const no = sameType.length > 1 ? `_${sameType.findIndex((row) => row.id === proposal.id) + 1}` : ''
  const extension = /\.[A-Za-z0-9]{1,5}$/.exec(proposal.originalName)?.[0] ?? ''
  return `${evaluatorVendorName(db, projectVendor)}_${LABELS.proposalDocType[proposal.docType]}${no}${extension}`
}

export function projectCriteria(db: Db, projectId: Id): Criterion[] {
  return db.criteria.filter((row) => row.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
}

export function projectGradeLevels(db: Db, projectId: Id): GradeLevel[] {
  return db.gradeLevels.filter((row) => row.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
}

export function projectVendorsOf(db: Db, projectId: Id): ProjectVendor[] {
  return db.projectVendors.filter((row) => row.projectId === projectId).sort((a, b) => a.orderNo - b.orderNo || a.id - b.id)
}

export function activeVendors(db: Db, projectId: Id): ProjectVendor[] {
  return projectVendorsOf(db, projectId).filter((row) => row.status === 'ACTIVE')
}

export function projectEvaluatorsOf(db: Db, projectId: Id): ProjectEvaluator[] {
  return db.projectEvaluators.filter((row) => row.projectId === projectId).sort((a, b) => a.id - b.id)
}

export function activeEvaluators(db: Db, projectId: Id): ProjectEvaluator[] {
  return projectEvaluatorsOf(db, projectId).filter((row) => row.status === 'ACTIVE')
}

/** 정성(QUAL) 최하위 항목 */
export function qualLeavesOf(db: Db, projectId: Id): Criterion[] {
  return leafCriteria(projectCriteria(db, projectId)).filter((row) => row.evalType === 'QUAL')
}

export function leavesOfType(db: Db, projectId: Id, evalType: Criterion['evalType']): Criterion[] {
  return leafCriteria(projectCriteria(db, projectId)).filter((row) => row.evalType === evalType)
}

export function settingsOf(project: Project): ProjectSettings {
  return {
    totalScore: project.totalScore,
    gradeInputMode: project.gradeInputMode,
    commentRequired: project.commentRequired,
    trimMode: project.trimMode,
    decimalPlaces: project.decimalPlaces,
    roundingMode: project.roundingMode,
    tieBreakRule: project.tieBreakRule,
    negotiationThresholdRate: project.negotiationThresholdRate,
    priceFormula: project.priceFormula,
  }
}

// ---------------------------------------------------------------------------
// 서약, 평가 진행 상태
// ---------------------------------------------------------------------------

export function validPledges(db: Db, projectEvaluatorId: Id) {
  return db.pledges.filter((row) => row.projectEvaluatorId === projectEvaluatorId && row.voidedAt === null)
}

export function pledgeStateOf(db: Db, projectEvaluatorId: Id): PledgeState {
  const pledges = validPledges(db, projectEvaluatorId)
  if (pledges.some((row) => row.pledgeType === 'CONFLICT' && row.hasConflict === true)) return 'CONFLICT'
  const hasSecurity = pledges.some((row) => row.pledgeType === 'SECURITY')
  const hasConflict = pledges.some((row) => row.pledgeType === 'CONFLICT')
  if (hasSecurity && hasConflict) return 'DONE'
  return hasSecurity || hasConflict ? 'PARTIAL' : 'NONE'
}

export function findEvaluation(db: Db, projectEvaluatorId: Id, projectVendorId: Id): Evaluation | undefined {
  return db.evaluations.find(
    (row) => row.projectEvaluatorId === projectEvaluatorId && row.projectVendorId === projectVendorId,
  )
}

export function scoresOf(db: Db, evaluationId: Id): Score[] {
  return db.scores.filter((row) => row.evaluationId === evaluationId)
}

/** 입력한 정성 항목 수 */
export function filledCount(db: Db, evaluation: Evaluation | undefined, qualLeaves: Criterion[]): number {
  if (evaluation === undefined) return 0
  const ids = new Set(scoresOf(db, evaluation.id).map((row) => row.criterionId))
  return qualLeaves.filter((leaf) => ids.has(leaf.id)).length
}

/** 제출할 만큼 다 입력했는지: 모든 정성 항목과, 필수이면 종합의견 */
export function isFilledIn(db: Db, project: Project, evaluation: Evaluation | undefined, qualLeaves: Criterion[]): boolean {
  return (
    evaluation !== undefined &&
    qualLeaves.length > 0 &&
    filledCount(db, evaluation, qualLeaves) === qualLeaves.length &&
    !(project.commentRequired && isBlank(evaluation.overallComment))
  )
}

/** 위원이 제외되지 않은 모든 업체의 평가를 최종제출했는지(재평가 중이면 false) */
export function hasSubmittedAll(db: Db, projectEvaluator: ProjectEvaluator, vendors: ProjectVendor[]): boolean {
  return (
    vendors.length > 0 &&
    vendors.every((vendor) => findEvaluation(db, projectEvaluator.id, vendor.id)?.status === 'SUBMITTED')
  )
}

/** 평가위원에게 게시를 중지했을 때의 안내 */
export const SUSPENDED_MESSAGE = '담당자가 평가 게시를 중지했습니다. 다시 시작하면 이어서 할 수 있습니다. 입력해 둔 내용은 그대로 남아 있습니다.'

/** 관리자가 초기화한 뒤 아직 아무것도 입력하지 않은 평가표인지. 화면에는 "미시작"과 똑같이 보인다. */
export function isUntouched(evaluation: Evaluation): boolean {
  return evaluation.status === 'DRAFT' && evaluation.savedAt === null
}

export function evaluatorStep(db: Db, project: Project, projectEvaluator: ProjectEvaluator): EvaluatorStep {
  if (projectEvaluator.status === 'EXCLUDED') return 'EXCLUDED'
  if (!project.isPublished) return 'SUSPENDED'
  const pledgeState = pledgeStateOf(db, projectEvaluator.id)
  if (pledgeState === 'CONFLICT') return 'CONFLICT_HOLD'
  if (pledgeState !== 'DONE') return 'PLEDGE'
  const vendors = activeVendors(db, project.id)
  const evaluations = vendors.map((vendor) => findEvaluation(db, projectEvaluator.id, vendor.id))
  if (evaluations.some((row) => row?.status === 'REOPENED')) return 'REEVALUATE'
  if (vendors.length > 0 && evaluations.every((row) => row?.status === 'SUBMITTED')) return 'DONE'
  const leaves = qualLeavesOf(db, project.id)
  const complete = vendors.length > 0 && evaluations.every((row) => isFilledIn(db, project, row, leaves))
  return complete ? 'REVIEW' : 'EVALUATE'
}

// ---------------------------------------------------------------------------
// 관리자 화면의 조회 묶음
// ---------------------------------------------------------------------------

export function projectSummary(db: Db, project: Project): ProjectSummary {
  const vendors = activeVendors(db, project.id)
  const evaluators = activeEvaluators(db, project.id)
  const evaluationIds = projectEvaluationIds(db, project.id)
  return {
    project: clone(project),
    departmentName: departmentNameOf(db, project.departmentId),
    vendorCount: vendors.length,
    evaluatorCount: evaluators.length,
    submittedCount: evaluators.filter((row) => hasSubmittedAll(db, row, vendors)).length,
    pendingRequestCount: db.changeRequests.filter(
      (row) => row.status === 'REQUESTED' && evaluationIds.has(row.evaluationId),
    ).length,
  }
}

/** 사업에 속한 평가표의 id */
export function projectEvaluationIds(db: Db, projectId: Id): Set<Id> {
  const evaluatorIds = new Set(projectEvaluatorsOf(db, projectId).map((row) => row.id))
  return new Set(db.evaluations.filter((row) => evaluatorIds.has(row.projectEvaluatorId)).map((row) => row.id))
}

export function criteriaBundle(db: Db, project: Project): CriteriaBundle {
  const criteria = projectCriteria(db, project.id)
  return {
    project: clone(project),
    criteria: clone(criteria),
    gradeLevels: clone(projectGradeLevels(db, project.id)),
    totals: criteriaTotals(criteria),
  }
}

export function projectVendorView(db: Db, projectVendor: ProjectVendor): ProjectVendorView {
  const vendor = db.vendors.find((row) => row.id === projectVendor.vendorId)
  if (vendor === undefined) fail('NOT_FOUND', '업체를 찾을 수 없습니다.')
  return {
    projectVendor: clone(projectVendor),
    vendor: clone(vendor),
    evaluatorLabel: vendorsBlinded(db, projectVendor.projectId) ? evaluatorVendorName(db, projectVendor) : null,
    proposals: clone(db.proposals.filter((row) => row.projectVendorId === projectVendor.id).sort((a, b) => a.id - b.id)),
  }
}

export function projectEvaluatorView(db: Db, projectEvaluator: ProjectEvaluator): ProjectEvaluatorView {
  const user = db.users.find((row) => row.id === projectEvaluator.userId)
  if (user === undefined) fail('NOT_FOUND', '평가위원 계정을 찾을 수 없습니다.')
  return {
    projectEvaluator: clone(projectEvaluator),
    user: clone(toUser(user)),
    pledgeState: pledgeStateOf(db, projectEvaluator.id),
    pledges: clone(validPledges(db, projectEvaluator.id)),
  }
}

/** viewer가 평가위원이면 업체명을 가린다. */
export function changeRequestView(db: Db, request: ChangeRequest, viewer: 'ADMIN' | 'EVALUATOR'): ChangeRequestView {
  const evaluation = db.evaluations.find((row) => row.id === request.evaluationId)
  const projectEvaluator = db.projectEvaluators.find((row) => row.id === evaluation?.projectEvaluatorId)
  const projectVendor = db.projectVendors.find((row) => row.id === evaluation?.projectVendorId)
  const project = db.projects.find((row) => row.id === projectEvaluator?.projectId)
  if (!evaluation || !projectEvaluator || !projectVendor || !project) fail('NOT_FOUND', '변경 요청의 대상 평가를 찾을 수 없습니다.')
  return {
    request: clone(request),
    projectId: project.id,
    projectName: project.name,
    projectStatus: project.status,
    evaluatorName: userName(db, projectEvaluator.userId),
    vendorName: viewer === 'EVALUATOR' ? evaluatorVendorName(db, projectVendor) : vendorNameOf(db, projectVendor),
    requestedByName: userName(db, request.requestedBy),
    reviewedByName: request.reviewedBy === null ? null : userName(db, request.reviewedBy),
    changes: db.scoreChanges
      .filter((row) => row.changeRequestId === request.id)
      .map((row) => ({
        ...clone(row),
        criterionName: row.criterionId === null ? null : (db.criteria.find((item) => item.id === row.criterionId)?.name ?? null),
      })),
  }
}

/** 담당 부서가 이 업체에 입력한 정량 점수. 평가위원에게도 보내므로 산정 근거와 입력한 사람은 뺀다. */
function quantScoresOf(db: Db, quantCriteria: Criterion[], projectVendorId: Id): { projectVendorId: Id; criterionId: Id; score: number }[] {
  return leafCriteria(quantCriteria).flatMap((leaf) => {
    const row = db.quantScores.find((item) => item.projectVendorId === projectVendorId && item.criterionId === leaf.id)
    return row === undefined ? [] : [{ projectVendorId, criterionId: leaf.id, score: row.score }]
  })
}

/** 제출된 평가표 한 장(관리자용). 확정된 사업이면 이름과 소속은 확정 시점의 값이다. */
export function evaluationSheet(db: Db, project: Project, evaluation: Evaluation): EvaluationSheet {
  const parties = confirmedExtraOf(db, project) ?? projectParties(db, project)
  const evaluator = parties.evaluators.find((row) => row.projectEvaluatorId === evaluation.projectEvaluatorId)
  const vendor = parties.vendors.find((row) => row.projectVendorId === evaluation.projectVendorId)
  const criteria = projectCriteria(db, project.id).filter((row) => row.evalType === 'QUAL')
  const leafIds = new Set(leafCriteria(criteria).map((row) => row.id))
  const scores = scoresOf(db, evaluation.id).filter((row) => leafIds.has(row.criterionId))
  const quantCriteria = projectCriteria(db, project.id).filter((row) => row.evalType === 'QUANT')
  const quantScores = quantScoresOf(db, quantCriteria, evaluation.projectVendorId).map(({ criterionId, score }) => ({ criterionId, score }))
  const qualTotal = sumScores(scores.map((row) => row.score))
  const quantTotal = sumScores(quantScores.map((row) => row.score))
  return {
    project: clone(project),
    evaluation: clone(evaluation),
    evaluatorName: evaluator?.name ?? '(알 수 없음)',
    evaluatorAffiliation: evaluator?.affiliation ?? null,
    vendorName: vendor?.vendorName ?? '(알 수 없음)',
    criteria: clone(criteria),
    quantCriteria: clone(quantCriteria),
    quantScores,
    gradeLevels: clone(projectGradeLevels(db, project.id)),
    scores: clone(scores),
    qualTotal,
    quantTotal,
    total: sumScores([qualTotal, quantTotal]),
    qualMax: criteriaTotals(criteria).qual,
    quantMax: criteriaTotals(quantCriteria).quant,
  }
}

/** 보고서에 싣는 부서, 위원, 업체의 지금 이름과 값. 확정할 때 이 값을 함께 저장한다. */
export function projectParties(db: Db, project: Project): Pick<ResultExtra, 'departmentName' | 'evaluators' | 'vendors'> {
  return {
    departmentName: departmentNameOf(db, project.departmentId),
    evaluators: projectEvaluatorsOf(db, project.id).map((row) => {
      const user = db.users.find((item) => item.id === row.userId)
      return {
        projectEvaluatorId: row.id,
        name: user?.name ?? '(알 수 없음)',
        affiliation: user?.affiliation ?? null,
        evaluatorType: user?.evaluatorType ?? null,
        status: row.status,
      }
    }),
    vendors: projectVendorsOf(db, project.id).map((row) => ({
      projectVendorId: row.id,
      vendorName: vendorNameOf(db, row),
      orderNo: row.orderNo,
      status: row.status,
      bidPrice: row.bidPrice,
      manualPriceBasis: row.manualPriceBasis,
    })),
  }
}

/** 확정된 사업이면 확정 시점에 보관한 이름과 머리 정보. 아니면 null */
export function confirmedExtraOf(db: Db, project: Project): ResultExtra | null {
  if (project.status !== 'CONFIRMED') return null
  const version = confirmedVersionOf(db, project.id)?.version
  return db.resultExtras.find((row) => row.resultVersionId === version?.id) ?? null
}

// ---------------------------------------------------------------------------
// 집계와 가격점수
// ---------------------------------------------------------------------------

/** 제외되지 않은 위원이 제출한 평가로 지금 집계한다. 결과는 저장하지 않는다(docs/04-erd.md 4.6). */
export function computeAggregate(db: Db, project: Project): AggregateResult {
  const vendors = activeVendors(db, project.id)
  const vendorIds = new Set(vendors.map((row) => row.id))
  const evaluators = new Map(activeEvaluators(db, project.id).map((row) => [row.id, row]))
  const sheets = db.evaluations
    .filter((row) => row.status === 'SUBMITTED' && evaluators.has(row.projectEvaluatorId) && vendorIds.has(row.projectVendorId))
    .sort((a, b) => a.projectEvaluatorId - b.projectEvaluatorId || a.projectVendorId - b.projectVendorId)
    .map((row) => ({
      projectEvaluatorId: row.projectEvaluatorId,
      evaluatorName: userName(db, evaluators.get(row.projectEvaluatorId)?.userId ?? null),
      projectVendorId: row.projectVendorId,
      scores: scoresOf(db, row.id).map((score) => ({ criterionId: score.criterionId, score: score.score })),
    }))
  return aggregate({
    settings: settingsOf(project),
    estimatedPrice: project.estimatedPrice,
    budgetAmount: project.budgetAmount,
    criteria: projectCriteria(db, project.id),
    gradeLevels: projectGradeLevels(db, project.id),
    vendors: vendors.map((row) => ({
      projectVendorId: row.id,
      vendorId: row.vendorId,
      vendorName: vendorNameOf(db, row),
      orderNo: row.orderNo,
      bidPrice: row.bidPrice,
      manualPriceScore: row.manualPriceScore,
    })),
    sheets,
    quantScores: db.quantScores
      .filter((row) => vendorIds.has(row.projectVendorId))
      .map((row) => ({ projectVendorId: row.projectVendorId, criterionId: row.criterionId, score: row.score })),
  })
}

/** 확정 버전에 저장해 둔 값으로 집계 결과를 다시 만든다. 다시 계산하지 않는다. */
export function aggregateOfVersion(db: Db, version: ResultVersion, items: ResultItem[]): AggregateResult {
  const extra = db.resultExtras.find((row) => row.resultVersionId === version.id)
  const totals = criteriaTotals(version.settingsSnapshot.criteria)
  return {
    vendors: clone(items.map((item) => item.detail).sort((a, b) => a.orderNo - b.orderNo)),
    evaluatorCount: version.evaluatorCount,
    qualMax: extra?.qualMax ?? totals.qual,
    quantMax: extra?.quantMax ?? totals.quant,
    techMax: extra?.techMax ?? sumScores([totals.qual, totals.quant]),
    priceMax: extra?.priceMax ?? totals.price,
    trimApplied: extra?.trimApplied ?? false,
    notices: clone(extra?.notices ?? []),
  }
}

export function confirmedVersionOf(db: Db, projectId: Id): { version: ResultVersion; items: ResultItem[] } | null {
  const version = db.resultVersions.find((row) => row.projectId === projectId && row.status === 'CONFIRMED')
  if (version === undefined) return null
  return { version, items: resultItemsOf(db, version.id) }
}

export function resultItemsOf(db: Db, resultVersionId: Id): ResultItem[] {
  return db.resultItems.filter((row) => row.resultVersionId === resultVersionId).sort((a, b) => a.rank - b.rank || a.id - b.id)
}

/**
 * 산식 하나로 유효 업체의 가격점수를 계산한다(FORMULA 방식만).
 * 범위 밖이어서 계산 불가인 경우에도 어디까지 계산됐는지 보이도록 계산 과정을 그대로 돌려준다.
 */
export function priceResults(db: Db, project: Project, formula: PriceFormula): PriceResult[] {
  const priceMax = criteriaTotals(projectCriteria(db, project.id)).price
  return computePriceScores(formula, {
    maxScore: priceMax,
    estimatedPrice: project.estimatedPrice,
    budgetAmount: project.budgetAmount,
    bids: activeVendors(db, project.id).map((row) => ({ key: row.id, label: vendorNameOf(db, row), bidPrice: row.bidPrice })),
    decimalPlaces: project.decimalPlaces,
    roundingMode: project.roundingMode,
  })
}

/** 산식이 추정가격·사업예산을 쓰는데 그 값이 비어 있는지 알아낸다. */
export function missingPriceInputs(db: Db, project: Project, formula: PriceFormula): string[] {
  if (formula.mode !== 'FORMULA') return []
  const priceMax = criteriaTotals(projectCriteria(db, project.id)).price
  // 값이 있을 때와 없을 때의 결과가 달라지면 산식이 그 값을 쓰는 것이다.
  const probe = (estimatedPrice: number | null, budgetAmount: number | null): string | null =>
    computePriceScores(formula, {
      maxScore: priceMax,
      estimatedPrice,
      budgetAmount,
      bids: [{ key: 0, label: '점검', bidPrice: 100_000_000 }],
      decimalPlaces: project.decimalPlaces,
      roundingMode: project.roundingMode,
    })[0]?.error ?? null
  const base = probe(project.estimatedPrice, project.budgetAmount)
  const missing: string[] = []
  if (!isMoney(project.estimatedPrice) && probe(100_000_000, project.budgetAmount) !== base) missing.push('추정가격')
  if (!isMoney(project.budgetAmount) && probe(project.estimatedPrice, 100_000_000) !== base) missing.push('사업예산')
  return missing
}

// ---------------------------------------------------------------------------
// 점검
// ---------------------------------------------------------------------------

function check(key: string, ok: boolean, okMessage: string, failMessage: string, target?: CheckItem['target']): CheckItem {
  return ok ? { key, ok, message: okMessage } : { key, ok, message: failMessage, ...(target ? { target } : {}) }
}

/** 등급은 높은 것부터 적는다. 비율이 앞 등급보다 높은 등급이 있으면 그 문장, 없으면 null. 같은 비율은 된다. */
export function ratioOrderProblem(levels: Pick<GradeLevel, 'label' | 'ratio'>[]): string | null {
  const index = levels.findIndex((level, i) => i > 0 && level.ratio > levels[i - 1].ratio)
  if (index < 0) return null
  const [before, level] = [levels[index - 1], levels[index]]
  return `'${level.label}' 등급의 비율(${level.ratio}%)이 앞 등급 '${before.label}'의 비율(${before.ratio}%)보다 높습니다.`
}

/** 개시 전 점검(docs/02-process.md 2.2 가, docs/05-price-formula.md 5.6) */
export function openChecks(db: Db, project: Project): CheckItem[] {
  const items: CheckItem[] = []
  const criteria = projectCriteria(db, project.id)
  const leaves = leafCriteria(criteria)
  const totals = criteriaTotals(criteria)
  const vendors = activeVendors(db, project.id)
  const evaluators = activeEvaluators(db, project.id)

  items.push(
    check(
      'criteria-total',
      leaves.length > 0 && totals.all === project.totalScore,
      `최하위 평가항목의 배점 합계가 사업 총점 ${project.totalScore}점과 같습니다.`,
      `최하위 평가항목의 배점 합계(${totals.all}점)가 사업 총점(${project.totalScore}점)과 다릅니다. 평가기준에서 배점을 맞추세요.`,
      { tab: 'criteria' },
    ),
  )
  items.push(
    check(
      'qual-criteria',
      leaves.some((row) => row.evalType === 'QUAL'),
      '정성평가 항목이 있습니다.',
      '정성평가 항목이 없습니다. 평가기준에서 정성평가 항목을 1개 이상 등록하세요.',
      { tab: 'criteria' },
    ),
  )
  const qualLeaves = leaves.filter((row) => row.evalType === 'QUAL')
  const gradeLeaves = qualLeaves.filter((row) => row.scoringMethod === 'GRADE')
  if (qualLeaves.length > 0) {
    const undecided = qualLeaves.filter((row) => row.scoringMethod === null)
    items.push(
      check(
        'scoring-methods',
        undecided.length === 0,
        '정성평가 문항마다 입력 방식이 정해져 있습니다.',
        `입력 방식이 정해지지 않은 정성평가 문항이 있습니다: ${undecided.map((row) => row.name).join(', ')}. 평가기준에서 등급 선택과 점수 직접 입력 중 하나를 고르세요.`,
        { tab: 'criteria', criterionId: undecided[0]?.id },
      ),
    )
  }
  // 등급을 고르는 문항이 없으면 평가등급은 필요 없다.
  if (gradeLeaves.length > 0) {
    const levels = projectGradeLevels(db, project.id)
    const count = levels.length
    const disorder = project.gradeInputMode === 'RATIO' ? ratioOrderProblem(levels) : null
    items.push(
      check(
        'grade-levels',
        count >= 2 && disorder === null,
        `평가등급이 ${count}개 등록되어 있습니다.`,
        count < 2
          ? `등급을 고르는 문항이 있는데 평가등급이 ${count}개뿐입니다. 평가기준에서 평가등급을 2개 이상 등록하세요.`
          : `${disorder ?? ''} 평가기준에서 등급의 비율이나 순서를 고치세요.`,
        { tab: 'criteria' },
      ),
    )
    if (project.gradeInputMode === 'SCORE') {
      const missing = gradeLeaves.filter(
        (leaf) =>
          levels.length === 0 ||
          levels.some((level) => {
            const score = gradeScoreOf(leaf, level, 'SCORE')
            return score === null || score < 0 || score > (leaf.maxScore ?? 0)
          }),
      )
      items.push(
        check(
          'grade-scores',
          missing.length === 0,
          '등급을 고르는 모든 문항에 등급별 점수가 정해져 있습니다.',
          `등급별 점수가 정해지지 않은 문항이 있습니다: ${missing.map((row) => row.name).join(', ')}. 평가기준의 평가등급에서 점수를 입력하세요.`,
          { tab: 'criteria', criterionId: missing[0]?.id },
        ),
      )
    }
  }
  items.push(
    check(
      'vendors',
      vendors.length >= 1,
      `참가업체가 ${vendors.length}곳 등록되어 있습니다.`,
      '참가업체가 없습니다. 참가업체·제안서에서 업체를 1곳 이상 추가하세요.',
      { tab: 'vendors' },
    ),
  )
  if (vendors.length > 0) {
    const withoutProposal = vendors.filter(
      (vendor) => !db.proposals.some((row) => row.projectVendorId === vendor.id && row.evaluatorVisible),
    )
    items.push(
      check(
        'proposals',
        withoutProposal.length === 0,
        '모든 참가업체에 평가위원 공개 제안서가 있습니다.',
        `평가위원에게 공개된 제안서가 없는 업체가 있습니다: ${withoutProposal.map((row) => vendorNameOf(db, row)).join(', ')}. 참가업체·제안서에서 제안서를 올리세요.`,
        { tab: 'vendors', projectVendorId: withoutProposal[0]?.id },
      ),
    )
  }
  const needed = project.trimMode === 'NONE' ? 1 : 3
  items.push(
    check(
      'evaluators',
      evaluators.length >= needed,
      `평가위원이 ${evaluators.length}명 배정되어 있습니다.`,
      project.trimMode === 'NONE'
        ? '배정된 평가위원이 없습니다. 평가위원 탭에서 1명 이상 배정하세요.'
        : `최고·최저점 제외를 쓰려면 평가위원이 3명 이상이어야 하는데 ${evaluators.length}명입니다. 평가위원 탭에서 더 배정하세요.`,
      { tab: 'evaluators' },
    ),
  )
  const missingTemplates = (['SECURITY', 'CONFLICT'] as const).filter(
    (type) => !db.pledgeTemplates.some((row) => row.pledgeType === type && row.isActive),
  )
  items.push(
    check(
      'pledge-templates',
      missingTemplates.length === 0,
      '보안서약서와 이해충돌 확인서 양식이 등록되어 있습니다.',
      `${missingTemplates.map((type) => (type === 'SECURITY' ? '보안서약서' : '이해충돌 확인서')).join(', ')} 양식이 없습니다. 서약서 양식 메뉴에서 등록하세요.`,
    ),
  )

  if (leaves.some((row) => row.evalType === 'PRICE')) {
    const formula = project.priceFormula
    const errors = formula === null ? [] : validatePriceFormula(formula).filter((issue) => issue.level === 'error')
    items.push(
      check(
        'price-formula',
        formula !== null && errors.length === 0,
        formula?.mode === 'MANUAL' ? '가격점수를 직접 입력하는 방식이며 사유가 적혀 있습니다.' : '가격 산식이 오류 없이 저장되어 있습니다.',
        formula === null
          ? '가격평가 항목이 있는데 가격 산식이 없습니다. 평가기준에서 가격 산식을 저장하세요.'
          : `가격 산식에 오류가 있습니다. 평가기준에서 산식을 고치세요. (${errors[0]?.message ?? ''})`,
        { tab: 'criteria' },
      ),
    )
    if (formula !== null && formula.mode === 'FORMULA' && errors.length === 0) {
      const missing = missingPriceInputs(db, project, formula)
      items.push(
        check(
          'price-inputs',
          missing.length === 0,
          '가격 산식에 필요한 추정가격·사업예산이 입력되어 있습니다.',
          `가격 산식이 쓰는 ${missing.join(', ')}이(가) 입력되지 않았습니다. 기본정보에서 입력하세요.`,
          { tab: 'info' },
        ),
      )
    }
  }
  return items
}

/** 확정 전 점검(docs/02-process.md 2.2 라) */
export function confirmChecks(db: Db, project: Project, result: AggregateResult): CheckItem[] {
  const items: CheckItem[] = []
  const vendors = activeVendors(db, project.id)
  const evaluators = activeEvaluators(db, project.id)
  const leaves = leafCriteria(projectCriteria(db, project.id))

  const waiting = evaluators.filter((row) => !hasSubmittedAll(db, row, vendors))
  const everyoneSubmitted = evaluators.length > 0 && vendors.length > 0 && waiting.length === 0
  items.push(
    check(
      'all-submitted',
      everyoneSubmitted,
      `평가위원 ${evaluators.length}명이 모든 업체의 평가를 최종제출했습니다.`,
      evaluators.length === 0
        ? '제외되지 않은 평가위원이 없습니다. 평가위원 탭을 확인하세요.'
        : vendors.length === 0
          ? '제외되지 않은 참가업체가 없습니다. 참가업체·제안서 탭을 확인하세요.'
          : `아직 최종제출하지 않은 평가위원이 ${waiting.length}명 있습니다: ${waiting.map((row) => userName(db, row.userId)).join(', ')}. 진행현황에서 확인하세요.`,
      { tab: evaluators.length === 0 ? 'evaluators' : vendors.length === 0 ? 'vendors' : 'progress' },
    ),
  )

  // 제외된 위원이나 업체의 요청은 다시 제출될 수 없으므로 세지 않는다.
  const vendorIds = new Set(vendors.map((row) => row.id))
  const evaluatorIds = new Set(evaluators.map((row) => row.id))
  const open = db.changeRequests.filter((row) => {
    if (row.status !== 'REQUESTED' && row.status !== 'APPROVED') return false
    const evaluation = db.evaluations.find((item) => item.id === row.evaluationId)
    return evaluation !== undefined && evaluatorIds.has(evaluation.projectEvaluatorId) && vendorIds.has(evaluation.projectVendorId)
  })
  const requested = open.filter((row) => row.status === 'REQUESTED').length
  items.push(
    check(
      'change-requests',
      open.length === 0,
      '승인 대기 중이거나 재평가가 진행 중인 변경 요청이 없습니다.',
      `처리되지 않은 변경 요청이 있습니다(승인 대기 ${requested}건, 재평가 진행 중 ${open.length - requested}건). 변경요청·이력에서 처리하세요.`,
      { tab: 'changes' },
    ),
  )

  const quantLeaves = leaves.filter((row) => row.evalType === 'QUANT')
  if (quantLeaves.length > 0) {
    const missing: string[] = []
    for (const vendor of vendors) {
      for (const leaf of quantLeaves) {
        if (!db.quantScores.some((row) => row.projectVendorId === vendor.id && row.criterionId === leaf.id)) {
          missing.push(`${vendorNameOf(db, vendor)} - ${leaf.name}`)
        }
      }
    }
    items.push(
      check(
        'quant-scores',
        missing.length === 0,
        '정량평가 점수가 모든 업체에 입력되어 있습니다.',
        `정량평가 점수가 입력되지 않은 곳이 ${missing.length}건 있습니다: ${missing.join(', ')}. 정량·가격평가에서 입력하세요.`,
        { tab: 'base-scores' },
      ),
    )
  }

  if (leaves.some((row) => row.evalType === 'PRICE')) {
    const problems: string[] = []
    for (const vendor of vendors) {
      const row = result.vendors.find((item) => item.projectVendorId === vendor.id)
      if (row === undefined || row.priceScore === null) {
        problems.push(`${vendorNameOf(db, vendor)}: ${row?.priceError ?? '가격점수를 계산할 수 없습니다.'}`)
      } else if (project.priceFormula?.mode === 'MANUAL' && isBlank(vendor.manualPriceBasis)) {
        problems.push(`${vendorNameOf(db, vendor)}: 가격점수의 산정 근거가 입력되지 않았습니다.`)
      }
    }
    items.push(
      check(
        'price-scores',
        problems.length === 0,
        '모든 업체의 가격점수가 계산되었습니다.',
        `가격점수를 정할 수 없는 업체가 있습니다. ${problems.join(' / ')}`,
        { tab: 'base-scores' },
      ),
    )
  }
  return items
}

/**
 * 최종제출 점검. 아직 제출하지 않은(작성 중이거나 재평가 중인) 업체마다 빠진 항목과 빠진 종합의견을 알린다.
 * 다 채운 업체는 통과 항목 한 줄로 돌려준다.
 */
export function submitChecks(db: Db, project: Project, projectEvaluator: ProjectEvaluator): CheckItem[] {
  const items: CheckItem[] = []
  const leaves = qualLeavesOf(db, project.id)
  for (const vendor of activeVendors(db, project.id)) {
    const evaluation = findEvaluation(db, projectEvaluator.id, vendor.id)
    if (evaluation?.status === 'SUBMITTED') continue
    const name = evaluatorVendorName(db, vendor)
    const filled = new Set(evaluation === undefined ? [] : scoresOf(db, evaluation.id).map((row) => row.criterionId))
    let complete = true
    for (const leaf of leaves) {
      if (filled.has(leaf.id)) continue
      complete = false
      items.push({
        key: `score-${vendor.id}-${leaf.id}`,
        ok: false,
        message: `${name}의 '${leaf.name}' 항목이 비어 있습니다. 점수를 입력해 주세요.`,
        target: { projectVendorId: vendor.id, criterionId: leaf.id },
      })
    }
    if (project.commentRequired && isBlank(evaluation?.overallComment)) {
      complete = false
      items.push({
        key: `comment-${vendor.id}`,
        ok: false,
        message: `${name}의 종합의견이 비어 있습니다. 종합의견을 적어 주세요.`,
        target: { projectVendorId: vendor.id },
      })
    }
    if (complete) {
      items.push({ key: `vendor-${vendor.id}`, ok: true, message: `${name}: 모든 항목을 입력했습니다.` })
    }
  }
  return items
}

// ---------------------------------------------------------------------------
// 평가위원 화면의 조회 묶음
// ---------------------------------------------------------------------------

/** 평가위원 본인의 배정 행. 배정되지 않았거나 사업이 아직 준비 중이면 없는 사업으로 응답한다. */
export function myAssignment(db: Db, user: UserRow, projectId: Id): { project: Project; projectEvaluator: ProjectEvaluator } {
  const project = db.projects.find((row) => row.id === projectId)
  const projectEvaluator = db.projectEvaluators.find((row) => row.projectId === projectId && row.userId === user.id)
  if (project === undefined || projectEvaluator === undefined || project.status === 'DRAFT') {
    fail('NOT_FOUND', '배정된 평가사업을 찾을 수 없습니다.')
  }
  return { project, projectEvaluator }
}

/**
 * 배정 행들의 평가에 대한 변경 요청. 평가위원에게 내려보낼 때 쓴다.
 * 요청에는 업체명과 평가항목명이 들어 있으므로 제외된 배정과 게시를 중지한 사업의 것은 뺀다.
 */
export function changeRequestsOf(db: Db, assignments: ProjectEvaluator[]): ChangeRequest[] {
  const published = new Set(db.projects.filter((row) => row.isPublished).map((row) => row.id))
  const active = new Set(assignments.filter((row) => row.status === 'ACTIVE' && published.has(row.projectId)).map((row) => row.id))
  const evaluationIds = new Set(db.evaluations.filter((row) => active.has(row.projectEvaluatorId)).map((row) => row.id))
  return db.changeRequests.filter((row) => evaluationIds.has(row.evaluationId))
}

/** 위원의 평가를 마지막으로 초기화한 시각. 초기화한 적이 없거나 그 뒤에 다시 최종제출했으면 null이다. */
export function pendingResetAt(db: Db, projectEvaluator: ProjectEvaluator): string | null {
  if (projectEvaluator.submittedAt !== null) return null
  return db.evaluationResets.filter((row) => row.projectEvaluatorId === projectEvaluator.id).at(-1)?.resetAt ?? null
}

/**
 * 평가위원이 한 사업에서 보는 전부. 본인의 평가만 담는다.
 * 입찰가격, 가격 항목, 가격 산식, 정량점수의 산정 근거, 다른 위원의 정보, 비공개 제안서는 넣지 않는다.
 * 참가업체가 2곳 이상이면 업체명과 제안서의 원래 파일 이름도 넣지 않는다(이해충돌 확인서의 업체 목록만 예외).
 */
export function myProjectView(db: Db, project: Project, projectEvaluator: ProjectEvaluator): MyProjectView {
  const step = evaluatorStep(db, project, projectEvaluator)
  // 제외되었거나 게시가 중지되었으면 사업의 이름과 일정만 준다.
  const hidden = step === 'EXCLUDED' || step === 'SUSPENDED'
  const pledged = pledgeStateOf(db, projectEvaluator.id) === 'DONE'
  const vendors = hidden ? [] : activeVendors(db, project.id)
  const vendorIds = new Set(vendors.map((row) => row.id))
  const allCriteria = hidden ? [] : projectCriteria(db, project.id)
  const criteria = allCriteria.filter((row) => row.evalType === 'QUAL')
  const quantCriteria = allCriteria.filter((row) => row.evalType === 'QUANT')
  const leafIds = new Set(leafCriteria(criteria).map((row) => row.id))
  const evaluations = db.evaluations
    .filter((row) => row.projectEvaluatorId === projectEvaluator.id && vendorIds.has(row.projectVendorId) && !isUntouched(row))
    .sort((a, b) => a.projectVendorId - b.projectVendorId)
  return {
    project: {
      id: project.id,
      code: project.code,
      name: project.name,
      departmentName: departmentNameOf(db, project.departmentId),
      description: project.description,
      evalAt: project.evalAt,
      evalPlace: project.evalPlace,
      status: project.status,
      gradeInputMode: project.gradeInputMode,
      commentRequired: project.commentRequired,
      decimalPlaces: project.decimalPlaces,
    },
    step,
    projectEvaluatorId: projectEvaluator.id,
    pledgeTemplates: clone(db.pledgeTemplates.filter((row) => row.isActive).sort((a, b) => a.id - b.id)),
    pledges: clone(validPledges(db, projectEvaluator.id)),
    vendorsBlinded: vendorsBlinded(db, project.id),
    conflictVendorNames: conflictVendorNames(db, project, projectEvaluator),
    vendors: vendors.map((vendor) => ({
      projectVendorId: vendor.id,
      vendorName: evaluatorVendorName(db, vendor),
      orderNo: vendor.orderNo,
      // 서약을 마치기 전에는 제안서 목록을 내려보내지 않는다.
      proposals: pledged
        ? evaluatorProposals(db, vendor.id).map((row) => ({
            id: row.id,
            docType: row.docType,
            originalName: evaluatorFileName(db, vendor, row),
            fileSize: row.fileSize,
            mimeType: row.mimeType,
          }))
        : [],
    })),
    criteria: clone(criteria),
    // 가격 항목은 있다는 사실도 내려보내지 않는다.
    quantCriteria: clone(quantCriteria),
    quantScores: pledged ? vendors.flatMap((vendor) => quantScoresOf(db, quantCriteria, vendor.id)) : [],
    gradeLevels: hidden ? [] : clone(projectGradeLevels(db, project.id)),
    qualMax: criteriaTotals(criteria).qual,
    quantMax: criteriaTotals(quantCriteria).quant,
    evaluations: evaluations.map((row) => ({
      ...clone(row),
      scores: clone(scoresOf(db, row.id).filter((score) => leafIds.has(score.criterionId))),
    })),
    changeRequests: changeRequestsOf(db, [projectEvaluator])
      .sort((a, b) => b.id - a.id)
      .map((row) => changeRequestView(db, row, 'EVALUATOR')),
    resetAt: hidden ? null : pendingResetAt(db, projectEvaluator),
  }
}
