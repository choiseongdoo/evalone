/**
 * 화면이 쓰는 API 계약.
 *
 * 2단계 프로토타입에서는 src/mock 아래의 브라우저 내 구현이 이 계약을 구현하고,
 * 3단계에서는 같은 계약을 HTTP 호출로 구현한 것으로 바꾼다. 화면 코드는 이 파일의
 * 타입과 src/api/index.ts의 `api` 객체만 쓴다. mock 구현을 직접 import하지 않는다.
 *
 * 규칙
 * - 모든 함수는 Promise를 돌려준다.
 * - "누가 호출했는가"는 인자로 받지 않는다. 로그인 세션에서 정해진다(실제 API의 쿠키와 같다).
 * - 권한과 업무 규칙(AGENTS.md 5장)은 구현 쪽에서 검사하고, 어기면 ApiError를 던진다.
 *   화면에서 버튼을 숨겼더라도 구현은 반드시 다시 검사한다.
 * - 관리자용 API는 전체관리자(ADMIN)와 부서관리자(DEPT_ADMIN)가 함께 쓴다. 부서관리자는 소속 부서의
 *   사업만 다룰 수 있고, 다른 부서의 사업과 그에 딸린 자료(업체, 제안서, 위원, 평가, 변경 요청, 결과)는
 *   없는 것과 똑같이 ApiError('NOT_FOUND')로 응답한다. "전체관리자만"이라고 적은 것은 부서관리자에게 FORBIDDEN이다.
 * - 평가위원용 응답에는 다른 위원의 점수, 집계, 순위, 입찰가격을 넣지 않는다.
 */

import type {
  AggregateResult,
  AuditAction,
  AuditLog,
  ChangeRequest,
  ChangeRequestStatus,
  Criterion,
  Department,
  EvalType,
  Evaluation,
  EvaluationReset,
  EvaluationStatus,
  EvaluatorMail,
  EvaluatorType,
  GradeInputMode,
  GradeLevel,
  Id,
  IsoDateTime,
  NegotiationStatus,
  ParticipationStatus,
  Pledge,
  PledgeTemplate,
  PledgeType,
  PriceCalcTrace,
  PriceFormula,
  PriceFormulaChange,
  PriceFormulaTemplate,
  Project,
  ProjectEvaluator,
  ProjectSettings,
  ProjectStatus,
  ProjectVendor,
  Proposal,
  ProposalDocType,
  QuantScore,
  ResultItem,
  ResultVersion,
  Role,
  Score,
  ScoreChange,
  ScoringMethod,
  User,
  Vendor,
} from '../domain/types'

// ---------------------------------------------------------------------------
// 오류
// ---------------------------------------------------------------------------

export type ApiErrorCode =
  /** 로그인이 필요함 */
  | 'UNAUTHENTICATED'
  /** 권한 없음(역할이 다르거나 본인 것이 아님) */
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  /** 입력값이 잘못됨 */
  | 'VALIDATION'
  /** 현재 상태에서는 할 수 없음(잠금, 상태 전이 불가 등) */
  | 'CONFLICT'
  /** 점검 항목을 통과하지 못함. details에 CheckItem[]이 들어 있다. */
  | 'CHECK_FAILED'

/** 개시 전 점검, 확정 전 점검, 최종제출 점검의 한 항목 */
export interface CheckItem {
  key: string
  ok: boolean
  /** 사용자에게 보여줄 문장. 무엇이 문제이고 어떻게 하면 되는지를 적는다. */
  message: string
  /** 화면이 "해당 위치로 가기"를 만들 때 쓰는 대상 */
  target?: { projectVendorId?: Id; criterionId?: Id; tab?: string }
}

export class ApiError extends Error {
  code: ApiErrorCode
  details: CheckItem[]
  constructor(code: ApiErrorCode, message: string, details: CheckItem[] = []) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.details = details
  }
}

// ---------------------------------------------------------------------------
// 인증
// ---------------------------------------------------------------------------

export interface SessionUser {
  id: Id
  loginId: string
  name: string
  role: Role
  evaluatorType: EvaluatorType | null
  /** 부서관리자만 값이 있다. */
  departmentId: Id | null
  departmentName: string | null
  mustChangePassword: boolean
}

export interface AuthApi {
  /** 실패하면 ApiError('UNAUTHENTICATED'). 정지된 계정도 같은 오류로 응답한다. */
  login(loginId: string, password: string): Promise<SessionUser>
  logout(): Promise<void>
  /** 로그인하지 않았으면 null */
  me(): Promise<SessionUser | null>
  /** 지금 로그인은 이어지고, 옛 비밀번호로 연 같은 계정의 다른 로그인은 끊긴다. */
  changePassword(currentPassword: string, newPassword: string): Promise<SessionUser>
}

// ---------------------------------------------------------------------------
// 관리자: 사용자, 업체, 서약서 양식, 가격 산식 보관함
// ---------------------------------------------------------------------------

export interface UserInput {
  loginId: string
  name: string
  role: Role
  evaluatorType: EvaluatorType | null
  /** DEPT_ADMIN은 필수. EVALUATOR는 null이면 공용 위원. ADMIN은 null */
  departmentId: Id | null
  affiliation: string | null
  position: string | null
  phone: string | null
  email: string | null
}

export interface IssuedAccount {
  user: User
  /** 한 번만 보여주는 임시 비밀번호 */
  tempPassword: string
}

export interface UpdatedUser {
  user: User
  /** 관리 부서가 바뀌어 새로 발급한, 한 번만 보여주는 임시 비밀번호. 발급하지 않았으면 null */
  tempPassword: string | null
}

export interface VendorInput {
  name: string
  businessNo: string | null
  ceoName: string | null
  contactName: string | null
  contactPhone: string | null
  contactEmail: string | null
}

export interface AdminMasterApi {
  /** 활성·비활성 모두, 이름순. 관리자는 누구나 볼 수 있다. */
  listDepartments(): Promise<Department[]>
  /** 전체관리자만. 이름은 겹칠 수 없다. */
  createDepartment(input: { name: string }): Promise<Department>
  /** 전체관리자만 */
  updateDepartment(id: Id, input: { name: string; isActive: boolean }): Promise<Department>

  /**
   * 전체관리자: 전체. 부서관리자: 평가위원 중 공용 위원과 자기 부서 위원만(관리자 계정은 볼 수 없다).
   */
  listUsers(filter?: { role?: Role }): Promise<User[]>
  /**
   * 전체관리자: 모든 역할을 등록한다. 부서관리자: 자기 부서의 평가위원만 등록하며 departmentId는 자기 부서로 정해진다.
   * 사용하지 않는 부서에는 누구도 새 계정을 만들 수 없다(VALIDATION).
   * 아래 수정, 비밀번호 초기화, 정지도 부서관리자는 자기 부서 위원에게만 할 수 있다(공용 위원은 FORBIDDEN).
   */
  createUser(input: UserInput): Promise<IssuedAccount>
  /**
   * 위원의 관리 부서는 전체관리자만 바꾼다. 다른 부서의 사업에 배정된 기록(제외된 배정 포함)이 있으면
   * 그 부서 소속으로 바꿀 수 없다(CONFLICT). 공용(null)으로 바꾸는 것은 언제나 된다.
   * 위원의 관리 부서가 실제로 바뀌면(공용으로, 공용에서 바꾸는 것 포함) 비밀번호 초기화(resetPassword)와 똑같이
   * 새 임시 비밀번호를 발급하고 열려 있던 로그인을 끊는다. 이전 부서의 관리자가 알던 비밀번호를 쓸 수 없게 하기 위해서다.
   * 관리 부서가 그대로이거나 부서관리자의 소속 부서를 바꾸면 비밀번호와 로그인을 건드리지 않는다.
   */
  updateUser(id: Id, input: Omit<UserInput, 'loginId' | 'role'>): Promise<UpdatedUser>
  /** 새 임시 비밀번호를 발급하고 첫 로그인 때 바꾸게 한다. 옛 비밀번호로 연 로그인은 끊긴다. */
  resetPassword(id: Id): Promise<IssuedAccount>
  setUserActive(id: Id, isActive: boolean): Promise<User>

  listVendors(): Promise<Vendor[]>
  createVendor(input: VendorInput): Promise<Vendor>
  /** 전체관리자만(여러 부서가 함께 쓰는 자료다). 등록은 부서관리자도 할 수 있다. */
  updateVendor(id: Id, input: VendorInput): Promise<Vendor>

  /** 종류별 전체 버전. 최신 버전부터. */
  listPledgeTemplates(): Promise<(PledgeTemplate & { createdByName: string })[]>
  /** 전체관리자만. 새 버전을 추가하고 그 버전을 현재 버전으로 삼는다. */
  createPledgeTemplateVersion(
    pledgeType: PledgeType,
    input: { title: string; body: string },
  ): Promise<PledgeTemplate>

  listPriceFormulaTemplates(): Promise<PriceFormulaTemplate[]>
  /** id가 없으면 새로 만든다. 기본 제공 산식(isBuiltin)은 수정할 수 없다. 부서관리자는 본인이 만든 것만 수정·삭제한다. */
  savePriceFormulaTemplate(input: {
    id?: Id
    name: string
    formula: PriceFormula
  }): Promise<PriceFormulaTemplate>
  deletePriceFormulaTemplate(id: Id): Promise<void>
}

// ---------------------------------------------------------------------------
// 관리자: 사업
// ---------------------------------------------------------------------------

export interface ProjectSummary {
  project: Project
  departmentName: string
  vendorCount: number
  /** 제외되지 않은 위원 수 */
  evaluatorCount: number
  /** 그중 최종제출을 마친 위원 수(재평가 중인 위원은 빼고 센다) */
  submittedCount: number
  /** 승인 대기 중인 변경 요청 수 */
  pendingRequestCount: number
}

export interface ProjectBasicInput {
  /** 새 사업을 등록할 때 비워 두면 등록하는 해의 다음 연번(예: 20270001)을 매긴다. 수정할 때는 비울 수 없다(VALIDATION). */
  code: string
  name: string
  /**
   * 부서관리자가 등록하면 자기 부서여야 한다. 등록 뒤에는 전체관리자만, 준비 상태에서만 바꿀 수 있다.
   * 새 부서에서 쓸 수 없는 위원(다른 부서 소속)이 배정되어 있으면 바꿀 수 없다(CONFLICT).
   */
  departmentId: Id
  description: string | null
  budgetAmount: number | null
  estimatedPrice: number | null
  evalAt: IsoDateTime | null
  evalPlace: string | null
}

export interface CriterionInput {
  /** 기존 항목이면 id, 새 항목이면 생략 */
  id?: Id
  evalType: EvalType
  name: string
  description: string | null
  /** 하위 항목이 있으면 null */
  maxScore: number | null
  /** 정성 최하위 문항은 필수, 그 밖에는 null */
  scoringMethod: ScoringMethod | null
  /** 세부항목. 2단까지만 허용한다. */
  children?: Omit<CriterionInput, 'children'>[]
}

export interface GradeLevelInput {
  id?: Id
  label: string
  ratio: number
}

/** 평가등급과 등급 점수를 한 번에 저장한다. */
export interface GradeSettingsInput {
  mode: GradeInputMode
  /** 높은 등급부터. mode가 RATIO면 비율이 앞 등급보다 높을 수 없다(같은 것은 된다). */
  levels: GradeLevelInput[]
  /**
   * mode가 SCORE일 때만 쓴다. 입력 방식이 GRADE인 문항 전부에 대해, levels와 같은 순서로 등급별 점수를 적는다.
   * 점수는 0 이상 배점 이하, 소수 둘째 자리까지이고 앞 등급보다 높을 수 없다.
   */
  scores: { criterionId: Id; scores: number[] }[]
}

/** A-04 평가기준 화면이 한 번에 읽는 묶음 */
export interface CriteriaBundle {
  project: Project
  /** sortOrder 순. 상위·하위 모두 들어 있다. */
  criteria: Criterion[]
  gradeLevels: GradeLevel[]
  /** 유형별 최하위 배점 합계 */
  totals: { qual: number; quant: number; price: number; all: number }
}

export interface AdminProjectApi {
  listProjects(): Promise<ProjectSummary[]>
  getProject(projectId: Id): Promise<ProjectSummary>
  createProject(input: ProjectBasicInput): Promise<Project>
  /**
   * OPEN에서는 evalAt, evalPlace, estimatedPrice, budgetAmount만 바꿀 수 있다
   * (그 밖의 필드가 달라져 있으면 ApiError('CONFLICT')). CONFIRMED에서는 바꿀 수 없다.
   * 금액은 1 이상이어야 한다. OPEN에서 금액이 바뀌면 reason이 필수이며 접속·변경 기록에 남는다.
   */
  updateProject(projectId: Id, input: ProjectBasicInput, reason?: string): Promise<Project>

  getCriteria(projectId: Id): Promise<CriteriaBundle>
  /**
   * 평가항목 전체를 바꿔 넣는다. DRAFT에서만. 문항별 입력 방식도 여기서 저장한다.
   * 남아 있는 문항의 gradeScores는 유지하되, 입력 방식이 DIRECT가 되거나 점수가 새 배점을 넘으면 null로 비운다(다시 정해야 한다).
   * 저장된 정량점수나 직접 입력한 가격점수보다 배점을 낮출 수 없다.
   */
  saveCriteria(projectId: Id, items: CriterionInput[]): Promise<CriteriaBundle>
  /** DRAFT에서만. */
  saveGradeLevels(projectId: Id, input: GradeSettingsInput): Promise<CriteriaBundle>
  /** 가격 산식과 등급 점수 방식을 뺀 집계 설정. DRAFT에서만. */
  saveSettings(projectId: Id, settings: Omit<ProjectSettings, 'priceFormula' | 'gradeInputMode'>): Promise<Project>
  /**
   * 가격 산식 저장(docs/05-price-formula.md 5.6).
   * - 구현은 domain/priceFormula의 validatePriceFormula로 다시 검사하고, 오류가 있으면 ApiError('VALIDATION').
   * - DRAFT: 자유롭게 저장. OPEN: reason 필수(없으면 ApiError('VALIDATION')), PriceFormulaChange를 남긴다.
   *   CONFIRMED: ApiError('CONFLICT').
   * - 화면의 실시간 검사와 예시 계산은 API를 거치지 않고 domain/priceFormula 함수를 직접 쓴다.
   */
  savePriceFormula(projectId: Id, formula: PriceFormula | null, reason?: string): Promise<Project>
  /** 평가중에 가격 산식을 바꾼 기록, 최신부터 */
  listPriceFormulaChanges(projectId: Id): Promise<(PriceFormulaChange & { changedByName: string })[]>
  /** 다른 사업의 평가항목, 등급, 집계 설정, 가격 산식을 복사해 온다. DRAFT에서만. */
  copyCriteriaFrom(projectId: Id, sourceProjectId: Id): Promise<CriteriaBundle>

  /** 개시 전 점검 결과 */
  checkOpen(projectId: Id): Promise<CheckItem[]>
  /** 점검을 통과하지 못하면 ApiError('CHECK_FAILED') */
  openProject(projectId: Id): Promise<Project>
  /**
   * 평가위원에게 게시를 중지하거나 다시 시작한다. OPEN, CONFIRMED에서만. 중지할 때는 reason이 필수다.
   * 중지하면 평가위원은 사업명과 중지 안내만 보고, 서약, 입력, 제출, 제안서 열람, 변경 요청, 출력을 할 수 없다(CONFLICT).
   * 입력한 내용은 그대로 남는다. 사업 상태는 바뀌지 않고 관리자의 일은 막지 않는다. 안내 메일만 보낼 수 없다.
   */
  setPublished(projectId: Id, published: boolean, reason?: string): Promise<Project>
  /**
   * 점수나 의견이 입력된 평가와 변경 요청 기록이 하나도 없을 때만. 내용이 빈 평가표 행은 함께 지운다.
   * 업체 구성이 바뀔 수 있으므로 유효한 이해충돌 확인서를 무효로 하고 다시 받는다.
   */
  cancelOpen(projectId: Id): Promise<Project>
}

// ---------------------------------------------------------------------------
// 관리자: 참가업체, 제안서, 평가위원, 정량·가격
// ---------------------------------------------------------------------------

export interface ProjectVendorView {
  projectVendor: ProjectVendor
  vendor: Vendor
  /** 평가위원 화면에 업체명 대신 나오는 이름(A업체 …). 참가업체가 1곳이라 가리지 않으면 null */
  evaluatorLabel: string | null
  proposals: Proposal[]
}

export type PledgeState = 'NONE' | 'PARTIAL' | 'DONE' | 'CONFLICT'

export interface ProjectEvaluatorView {
  projectEvaluator: ProjectEvaluator
  user: User
  /** NONE: 미제출, PARTIAL: 일부 제출, DONE: 모두 제출(충돌 없음), CONFLICT: 이해충돌 "해당 있음" */
  pledgeState: PledgeState
  /** 유효한 서약(초기화되지 않은 것) */
  pledges: Pledge[]
}

export interface EvaluatorMailView {
  mail: EvaluatorMail
  evaluatorName: string
  sentByName: string
}

export interface BaseScoresView {
  project: Project
  /** QUANT 최하위 항목 */
  quantCriteria: Criterion[]
  /** PRICE 항목. 없으면 null */
  priceCriterion: Criterion | null
  vendors: {
    projectVendor: ProjectVendor
    vendorName: string
    quantScores: QuantScore[]
    /** 현재 산식으로 계산한 가격점수. 계산할 수 없으면 null. 제외된 업체는 계산하지 않는다. */
    priceScore: number | null
    priceError: string | null
    priceTrace: PriceCalcTrace | null
  }[]
}

export interface AdminParticipantApi {
  listProjectVendors(projectId: Id): Promise<ProjectVendorView[]>
  /** DRAFT에서만 */
  addProjectVendor(projectId: Id, vendorId: Id): Promise<ProjectVendorView>
  /** DRAFT에서만. 제안서도 함께 지운다. */
  removeProjectVendor(projectVendorId: Id): Promise<void>
  /** DRAFT에서만. 주어진 순서대로 orderNo를 다시 매긴다. */
  reorderProjectVendors(projectId: Id, projectVendorIds: Id[]): Promise<ProjectVendorView[]>
  /** 사유 필수. CONFIRMED에서는 불가. */
  excludeProjectVendor(projectVendorId: Id, reason: string): Promise<ProjectVendorView>
  restoreProjectVendor(projectVendorId: Id): Promise<ProjectVendorView>

  /** DRAFT에서만. docType이 PRICE면 evaluatorVisible은 항상 false로 저장한다. */
  uploadProposal(
    projectVendorId: Id,
    file: File,
    docType: ProposalDocType,
    evaluatorVisible: boolean,
  ): Promise<Proposal>
  /** DRAFT에서만 */
  deleteProposal(proposalId: Id): Promise<void>
  /** DRAFT에서만 */
  setProposalVisibility(proposalId: Id, evaluatorVisible: boolean): Promise<Proposal>
  /**
   * 제안서 파일을 연다. 관리자와 평가위원이 함께 쓰며, 평가위원은 배정된 사업의
   * 공개 파일만 열 수 있다. 업체명을 가리는 사업이면 평가위원에게는 fileName도 가린 이름으로 준다.
   * 열람을 기록한다. 돌려주는 URL은 새 창에서 열 수 있는 주소다.
   */
  openProposal(proposalId: Id): Promise<{ url: string; fileName: string; mimeType: string }>

  listProjectEvaluators(projectId: Id): Promise<ProjectEvaluatorView[]>
  /**
   * DRAFT, OPEN에서 가능. 공용 위원과 그 사업의 발주부서 소속 위원만 배정할 수 있다(전체관리자도 같다. VALIDATION).
   * 화면은 domain/types의 canEvaluateFor로 후보를 거른다.
   */
  assignEvaluator(projectId: Id, userId: Id): Promise<ProjectEvaluatorView>
  /** DRAFT에서만 */
  unassignEvaluator(projectEvaluatorId: Id): Promise<void>
  /** 사유 필수. CONFIRMED에서는 불가. */
  excludeEvaluator(projectEvaluatorId: Id, reason: string): Promise<ProjectEvaluatorView>
  restoreEvaluator(projectEvaluatorId: Id): Promise<ProjectEvaluatorView>
  /** 유효한 서약을 모두 무효로 하고 다시 받게 한다. 최종제출 전에만. */
  resetPledges(projectEvaluatorId: Id): Promise<ProjectEvaluatorView>

  /**
   * 평가위원 안내 메일(선택 기능). OPEN이고 게시 중일 때만. 제외된 위원과 이메일이 없는 위원에게는 보낼 수 없다(VALIDATION, 한 통도 보내지 않는다).
   * subject와 body의 치환 자리({성명} 등)는 구현이 domain/mailTemplate의 renderMail로 위원마다 채운다.
   * 모르는 이름이나 괄호가 맞지 않는 자리가 있으면 VALIDATION(domain/mailRules의 mailTemplateProblems).
   * 링크는 로그인이 필요한 평가 화면 주소다. 비밀번호, 업체명, 입찰가격은 넣지 않는다.
   * 프로토타입은 보내지 않고 SIMULATED로 기록만 한다.
   */
  sendEvaluatorMail(
    projectId: Id,
    input: { projectEvaluatorIds: Id[]; subject: string; body: string; appBaseUrl: string },
  ): Promise<EvaluatorMailView[]>
  /** 최신부터 */
  listEvaluatorMails(projectId: Id): Promise<EvaluatorMailView[]>

  getBaseScores(projectId: Id): Promise<BaseScoresView>
  /** CONFIRMED에서는 불가. 사업의 소수점 자릿수까지만 받는다. score가 null이면 지운다. */
  saveQuantScore(
    projectVendorId: Id,
    criterionId: Id,
    input: { score: number | null; basis: string | null },
  ): Promise<BaseScoresView>
  /** CONFIRMED에서는 불가. null이면 지운다. */
  saveBidPrice(projectVendorId: Id, bidPrice: number | null): Promise<BaseScoresView>
  /** 가격 방식이 MANUAL일 때만. 0 이상 가격 배점 이하. CONFIRMED에서는 불가. */
  saveManualPriceScore(
    projectVendorId: Id,
    input: { score: number | null; basis: string | null },
  ): Promise<BaseScoresView>
}

// ---------------------------------------------------------------------------
// 관리자: 진행현황, 집계, 확정
// ---------------------------------------------------------------------------

export type ProgressCellState = 'NOT_STARTED' | EvaluationStatus

export interface ProgressRow {
  projectEvaluator: ProjectEvaluator
  userName: string
  evaluatorType: EvaluatorType | null
  affiliation: string | null
  pledgeState: PledgeState
  /** 제외되지 않은 업체마다 한 칸. 점수는 들어 있지 않다. */
  cells: {
    projectVendorId: Id
    state: ProgressCellState
    /** 입력한 정성 항목 수. 종합의견은 세지 않는다. */
    filled: number
    /** 전체 정성 항목 수 */
    total: number
  }[]
  /** 모든 칸이 SUBMITTED면 true */
  allSubmitted: boolean
  /** 초기화할 입력이 있는지. 칸이 없는 제외된 업체에 입력한 것도 포함한다. */
  hasInput: boolean
  lastSeenAt: IsoDateTime | null
}

export interface ProgressView {
  project: Project
  vendors: { projectVendorId: Id; vendorName: string; orderNo: number }[]
  rows: ProgressRow[]
  /** 제외되지 않은 위원 수 */
  activeCount: number
  submittedCount: number
}

/** 관리자가 보는 평가표 한 장(제출된 것만 볼 수 있다) */
export interface EvaluationSheet {
  project: Project
  evaluation: Evaluation
  evaluatorName: string
  evaluatorAffiliation: string | null
  vendorName: string
  /** QUAL 항목 전체(상위 포함), sortOrder 순 */
  criteria: Criterion[]
  /** QUANT 항목 전체(상위 포함), sortOrder 순. 가격 항목은 싣지 않는다. */
  quantCriteria: Criterion[]
  /** 담당 부서가 이 업체에 입력한 정량 점수. 아직 입력하지 않은 항목은 없다. */
  quantScores: { criterionId: Id; score: number }[]
  gradeLevels: GradeLevel[]
  scores: Score[]
  /** 이 위원이 준 정성 점수의 합 */
  qualTotal: number
  /** 입력된 정량 점수의 합 */
  quantTotal: number
  /** 정성 + 정량 */
  total: number
  qualMax: number
  quantMax: number
}

export interface ResultsView {
  project: Project
  /** 제출된 평가로 지금 계산한 집계. CONFIRMED면 확정 버전과 같은 값이다. */
  aggregate: AggregateResult
  /** 확정 전 점검 결과. 모두 ok여야 확정할 수 있다. */
  confirmChecks: CheckItem[]
  /** 유효한 확정 버전. 없으면 null */
  confirmed: { version: ResultVersion; items: ResultItem[] } | null
  /** 전체 버전(취소된 것 포함), 최신부터 */
  versions: ResultVersion[]
  /** 집계표의 칸을 눌렀을 때 평가표를 열기 위한 대응표(제출된 평가만) */
  evaluationIndex: { projectEvaluatorId: Id; projectVendorId: Id; evaluationId: Id }[]
  /** versions의 확정자·취소자 이름 */
  userNames: Record<Id, string>
}

export interface EvaluationResetView {
  reset: EvaluationReset
  resetByName: string
}

/** 확정할 때 관리자가 지정하는 조정. 동점 순위 지정과 협상적격 조정에 쓴다. */
export interface ConfirmAdjustment {
  projectVendorId: Id
  /** 동점인 업체의 순위를 지정 */
  rank?: number
  /** 자동 산정된 협상적격 여부를 바꿈 */
  isNegotiationEligible?: boolean
  /** 조정했으면 사유 필수 */
  note: string
}

export interface AdminResultApi {
  /** A-01 대시보드 */
  getDashboard(): Promise<{
    projects: ProjectSummary[]
    pendingRequests: ChangeRequestView[]
    recentLogs: AuditLog[]
  }>
  getProgress(projectId: Id): Promise<ProgressView>
  getResults(projectId: Id): Promise<ResultsView>
  /** 특정 확정 버전의 업체별 결과 */
  getResultVersion(resultVersionId: Id): Promise<{ version: ResultVersion; items: ResultItem[] }>
  /** 제출된 평가만. 작성 중인 평가는 ApiError('FORBIDDEN') */
  getEvaluationSheet(evaluationId: Id): Promise<EvaluationSheet>
  /**
   * 위원 한 명의 이 사업 평가(전 업체, 제외된 업체 포함)를 처음 상태로 되돌린다. OPEN에서만, 제외되지 않은 위원만, 사유 필수.
   * 점수, 의견, 제출을 지우고 진행 중인 변경 요청은 CANCELLED로 끝낸다. 서약은 그대로 둔다.
   * 제출되어 있던 점수는 EvaluationReset 기록에 남는다. 입력한 평가가 없으면 ApiError('CONFLICT').
   */
  resetEvaluations(projectEvaluatorId: Id, reason: string): Promise<EvaluationResetView>
  /** 평가 초기화 기록, 최신부터 */
  listEvaluationResets(projectId: Id): Promise<EvaluationResetView[]>
  /**
   * 확정 전 점검을 통과하지 못하면 ApiError('CHECK_FAILED').
   * 동점으로 순위가 갈리지 않았는데 지정하지 않았으면 ApiError('VALIDATION').
   */
  confirmResults(projectId: Id, adjustments?: ConfirmAdjustment[]): Promise<ResultsView>
  /** 사유 필수 */
  cancelConfirm(projectId: Id, reason: string): Promise<ResultsView>
  /** 확정 후 협상 진행 기록 */
  updateNegotiation(
    resultItemId: Id,
    input: { status: NegotiationStatus; note: string | null },
  ): Promise<ResultItem>
}

// ---------------------------------------------------------------------------
// 변경 요청 (관리자와 평가위원이 함께 쓴다)
// ---------------------------------------------------------------------------

export interface ChangeRequestView {
  request: ChangeRequest
  projectId: Id
  projectName: string
  projectStatus: ProjectStatus
  evaluatorName: string
  /** 평가위원에게는 가린 이름(MyProjectView.vendorsBlinded) */
  vendorName: string
  requestedByName: string
  reviewedByName: string | null
  /** 완료된 건의 항목별 변경 전후. 평가위원에게는 본인 것만. */
  changes: (ScoreChange & { criterionName: string | null })[]
}

export interface ChangeRequestApi {
  /** 관리자: 조건에 맞는 전체. 평가위원: 본인 평가에 대한 것만(제외된 사업의 것은 빼고). */
  listChangeRequests(filter?: {
    projectId?: Id
    status?: ChangeRequestStatus
  }): Promise<ChangeRequestView[]>
  /**
   * 제출된 평가에 대해서만. 평가위원은 본인 평가만, 관리자는 대신 등록할 수 있다.
   * 같은 평가에 진행 중인 요청이 있으면 ApiError('CONFLICT').
   */
  createChangeRequest(evaluationId: Id, reason: string): Promise<ChangeRequestView>
  /**
   * 관리자만. 본인이 등록한 요청은 승인할 수 없다(ApiError('FORBIDDEN')).
   * 사업이 CONFIRMED면 먼저 확정을 취소해야 한다(ApiError('CONFLICT')).
   * 승인하면 해당 평가가 REOPENED가 된다.
   */
  approveChangeRequest(requestId: Id, comment: string): Promise<ChangeRequestView>
  rejectChangeRequest(requestId: Id, comment: string): Promise<ChangeRequestView>
}

// ---------------------------------------------------------------------------
// 관리자: 출력, 기록
// ---------------------------------------------------------------------------

export type ReportKind = 'EVALUATION_SHEET' | 'TALLY' | 'RESULT_REPORT'
export type ReportFormat = 'PDF' | 'XLSX'

/** 평가집계표와 결과보고서에 필요한 자료 묶음 */
export interface ReportData {
  project: Project
  departmentName: string
  criteria: Criterion[]
  gradeLevels: GradeLevel[]
  evaluators: { projectEvaluatorId: Id; name: string; affiliation: string | null; evaluatorType: EvaluatorType | null; status: ParticipationStatus }[]
  vendors: {
    projectVendorId: Id
    vendorName: string
    orderNo: number
    status: ParticipationStatus
    bidPrice: number | null
    /** 가격 방식이 MANUAL일 때 관리자가 적은 가격점수의 산정 근거. 결과보고서에 싣는다. */
    manualPriceBasis: string | null
  }[]
  /** 확정 상태면 확정 버전의 값, 아니면 현재 계산값 */
  aggregate: AggregateResult
  /** 확정 상태가 아니면 null. 출력물에 "미확정"을 표시한다. */
  confirmed: { version: ResultVersion; items: ResultItem[]; confirmedByName: string } | null
  /** 가격 산식을 사람이 읽을 수 있게 풀어 쓴 문장들(domain/priceFormula의 describePriceFormula) */
  priceFormulaText: string[]
  /** 평가중에 가격 산식을 바꾼 기록 */
  priceFormulaChanges: (PriceFormulaChange & { changedByName: string })[]
}

export interface AdminReportApi {
  /** 제출된 평가표. 위원이나 업체로 좁힐 수 있다. */
  getEvaluationSheets(
    projectId: Id,
    filter?: { projectEvaluatorId?: Id; projectVendorId?: Id },
  ): Promise<EvaluationSheet[]>
  getReportData(projectId: Id): Promise<ReportData>
  /** 출력한 사실을 기록한다. 내려받기 직전에 부른다. 평가위원은 최종제출한 본인 평가표(EVALUATION_SHEET)만. */
  logExport(projectId: Id, kind: ReportKind, format: ReportFormat): Promise<void>

  /** 접속·변경 기록을 내려받은 사실을 기록한다. 전체관리자만. */
  logAuditExport(): Promise<void>
  /** 전체관리자만 */
  listAuditLogs(filter?: {
    projectId?: Id
    actorId?: Id
    action?: AuditAction
    from?: IsoDateTime
    to?: IsoDateTime
  }): Promise<AuditLog[]>
}

// ---------------------------------------------------------------------------
// 평가위원
// ---------------------------------------------------------------------------

export type EvaluatorStep = 'PLEDGE' | 'CONFLICT_HOLD' | 'EVALUATE' | 'REVIEW' | 'DONE' | 'REEVALUATE' | 'SUSPENDED' | 'EXCLUDED'

/** E-01 내 평가의 카드 한 장 */
export interface MyProjectCard {
  projectId: Id
  projectName: string
  evalAt: IsoDateTime | null
  evalPlace: string | null
  projectStatus: ProjectStatus
  /**
   * 지금 해야 할 일.
   * PLEDGE: 서약 필요 / CONFLICT_HOLD: 이해충돌 신고 후 담당자 확인 대기 /
   * EVALUATE: 평가 입력 중 / REVIEW: 전 항목과 필수 종합의견 입력 완료, 제출 전 /
   * DONE: 제출 완료 / REEVALUATE: 변경 요청이 승인되어 다시 평가 /
   * SUSPENDED: 관리자가 게시를 중지함(업체 수는 0) / EXCLUDED: 제외됨
   */
  step: EvaluatorStep
  vendorCount: number
  /** 모든 정성 항목과, 필수이면 종합의견까지 입력한 업체 수 */
  completedVendorCount: number
  submittedAt: IsoDateTime | null
}

/**
 * 평가위원이 한 사업에서 보는 전부. 입찰가격, 가격 항목, 정량점수의 산정 근거, 다른 위원의 정보는 없다.
 * 제외되었거나 게시가 중지되었으면 업체, 평가항목, 평가, 변경 요청이 모두 빈 배열이다.
 */
export interface MyProjectView {
  project: {
    id: Id
    code: string
    name: string
    departmentName: string
    description: string | null
    evalAt: IsoDateTime | null
    evalPlace: string | null
    status: ProjectStatus
    gradeInputMode: GradeInputMode
    commentRequired: boolean
    decimalPlaces: number
  }
  step: EvaluatorStep
  projectEvaluatorId: Id
  /** 현재 유효한 양식(종류별 1개) */
  pledgeTemplates: PledgeTemplate[]
  /** 내가 낸 유효한 서약 */
  pledges: Pledge[]
  /**
   * 참가업체가 2곳 이상(제외된 업체 포함)이면 true. 업체명 대신 평가 순서대로 A업체, B업체 …를 내려보낸다.
   * vendors, changeRequests, 점검·오류 문구, 제안서 파일 이름에 모두 적용한다.
   */
  vendorsBlinded: boolean
  /**
   * 이해충돌 확인서에 보여줄 실제 업체명. 보안서약서를 내고 이해충돌 확인서를 내기 전에만 담고, 그 밖에는 빈 배열이다.
   * 업체명을 가리는 사업에서도 담는다. A업체, B업체와의 짝을 알 수 없게 이름순이며, 제외된 업체도 넣는다.
   */
  conflictVendorNames: string[]
  /** 제외되지 않은 업체, 평가 순서대로. 제안서는 공개된 것만. */
  vendors: {
    projectVendorId: Id
    vendorName: string
    orderNo: number
    proposals: Pick<Proposal, 'id' | 'docType' | 'originalName' | 'fileSize' | 'mimeType'>[]
  }[]
  /** 위원이 평가하는 QUAL 항목만(상위 포함), sortOrder 순 */
  criteria: Criterion[]
  /** 담당 부서가 평가하는 QUANT 항목(상위 포함), sortOrder 순. 위원은 입력하지 않는다. */
  quantCriteria: Criterion[]
  /**
   * 담당 부서가 입력한 정량 점수(vendors의 업체 것만). 서약을 마친 뒤에만 담는다. 아직 입력하지 않은 항목은 없다.
   * 산정 근거에는 업체명이 적힐 수 있으므로 내려보내지 않는다.
   */
  quantScores: { projectVendorId: Id; criterionId: Id; score: number }[]
  gradeLevels: GradeLevel[]
  /** 정성 배점 합계 */
  qualMax: number
  /** 정량 배점 합계 */
  quantMax: number
  /** 내 평가. 아직 입력하지 않은 업체는 없다. */
  evaluations: (Evaluation & { scores: Score[] })[]
  /** 내 평가에 대한 변경 요청 */
  changeRequests: ChangeRequestView[]
  /** 관리자가 내 평가를 초기화한 시각. 초기화된 적이 없거나 그 뒤에 다시 최종제출했으면 null */
  resetAt: IsoDateTime | null
}

export interface EvaluatorApi {
  listMyProjects(): Promise<MyProjectCard[]>
  getMyProject(projectId: Id): Promise<MyProjectView>
  /**
   * templateId는 위원이 읽은 양식이다. 그 사이 새 양식이 등록되었으면 ApiError('CONFLICT').
   * signerName이 계정의 성명과 다르면 ApiError('VALIDATION').
   * CONFLICT 양식은 hasConflict가 필수이고, true면 conflictDetail도 필수다.
   */
  signPledge(
    projectId: Id,
    pledgeType: PledgeType,
    input: { templateId: Id; signerName: string; hasConflict?: boolean; conflictDetail?: string | null },
  ): Promise<MyProjectView>
  /**
   * 항목 점수 임시저장. 서약을 마친 뒤에만, 평가가 DRAFT 또는 REOPENED일 때만.
   * 문항의 scoringMethod가 GRADE면 gradeLevelId를, DIRECT면 score를 준다.
   * 둘 다 null이면 그 항목의 입력을 지운다.
   * resetAt은 화면이 보고 있는 MyProjectView.resetAt이다. 그 뒤에 평가가 초기화되었으면 CONFLICT로 거부해,
   * 초기화 전에 적은 값이 늦게 도착해 되살아나지 않게 한다. 주지 않으면 견주지 않는다.
   */
  saveScore(
    projectId: Id,
    projectVendorId: Id,
    criterionId: Id,
    input: { gradeLevelId?: Id | null; score?: number | null; comment?: string | null },
    resetAt?: IsoDateTime | null,
  ): Promise<MyProjectView>
  /** resetAt은 saveScore와 같다. */
  saveOverallComment(projectId: Id, projectVendorId: Id, comment: string, resetAt?: IsoDateTime | null): Promise<MyProjectView>
  /** 최종제출 점검 결과(빠진 항목, 빠진 종합의견) */
  checkSubmit(projectId: Id): Promise<CheckItem[]>
  /**
   * 최종제출. 처음에는 전 업체 평가를 한꺼번에 SUBMITTED로 바꾼다.
   * 재평가 중이면 REOPENED인 평가만 다시 제출하고 변경이력을 남긴다.
   * 점검을 통과하지 못하면 ApiError('CHECK_FAILED').
   */
  submit(projectId: Id): Promise<MyProjectView>
}

// ---------------------------------------------------------------------------
// 전체
// ---------------------------------------------------------------------------

export interface Api
  extends AuthApi,
    AdminMasterApi,
    AdminProjectApi,
    AdminParticipantApi,
    AdminResultApi,
    ChangeRequestApi,
    AdminReportApi,
    EvaluatorApi {
  /**
   * 데이터가 바뀌었을 때(다른 탭 포함) 부른다. 해제 함수를 돌려준다.
   * 프로토타입에서는 localStorage 변경을, 실제 API에서는 주기적 조회를 쓴다.
   */
  onDataChanged(listener: () => void): () => void
}
