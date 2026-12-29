/**
 * 도메인 타입. docs/04-erd.md의 테이블과 1:1로 대응한다(컬럼 snake_case → 필드 camelCase).
 * 이 파일은 React, 브라우저 API에 의존하지 않는다. 3단계에서 백엔드와 공유한다.
 *
 * tsconfig의 erasableSyntaxOnly 때문에 enum을 쓰지 않고 문자열 유니온을 쓴다.
 */

export type Id = number
/** UTC ISO 8601 문자열 */
export type IsoDateTime = string

// ---------------------------------------------------------------------------
// 선택값
// ---------------------------------------------------------------------------

/**
 * ADMIN: 전체관리자(모든 부서). DEPT_ADMIN: 부서관리자(소속 부서의 사업만). EVALUATOR: 평가위원.
 * 두 관리자를 함께 가리킬 때는 isAdminRole을 쓴다.
 */
export type Role = 'ADMIN' | 'DEPT_ADMIN' | 'EVALUATOR'
export type EvaluatorType = 'INTERNAL' | 'EXTERNAL'

export type ProjectStatus = 'DRAFT' | 'OPEN' | 'CONFIRMED'
/** 정성 문항의 입력 방식. 문항마다 정한다. */
export type ScoringMethod = 'GRADE' | 'DIRECT'
/** 평가등급의 점수를 정하는 방법. RATIO: 배점 대비 비율(%), SCORE: 문항마다 등급별 점수를 직접 적는다. */
export type GradeInputMode = 'RATIO' | 'SCORE'
/** SIMULATED: 프로토타입에서 발송 내용만 기록(실제로 보내지 않음). SENT, FAILED는 3단계의 메일 서버 연동에서 쓴다. */
export type MailStatus = 'SIMULATED' | 'SENT' | 'FAILED'
export type TrimMode = 'NONE' | 'TOTAL' | 'CRITERION'
export type RoundingMode = 'ROUND' | 'FLOOR' | 'CEIL'
export type TieBreakRule = 'TECH_SCORE' | 'NONE'

export type EvalType = 'QUAL' | 'QUANT' | 'PRICE'
export type ParticipationStatus = 'ACTIVE' | 'EXCLUDED'
export type ProposalDocType = 'PROPOSAL' | 'SUMMARY' | 'PRICE' | 'ETC'
export type PledgeType = 'SECURITY' | 'CONFLICT'

export type EvaluationStatus = 'DRAFT' | 'SUBMITTED' | 'REOPENED'
/** CANCELLED: 관리자가 그 위원의 평가를 초기화해 처리할 것이 없어짐 */
export type ChangeRequestStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'CANCELLED'
export type ResultVersionStatus = 'CONFIRMED' | 'CANCELLED'
export type NegotiationStatus = 'WAITING' | 'IN_PROGRESS' | 'AGREED' | 'FAILED'

/** 화면 표시명. 코드에는 영문 값을, 화면에는 이 표시명을 쓴다. */
export const LABELS = {
  role: { ADMIN: '전체관리자', DEPT_ADMIN: '부서관리자', EVALUATOR: '평가위원' },
  evaluatorType: { INTERNAL: '내부', EXTERNAL: '외부' },
  projectStatus: { DRAFT: '준비', OPEN: '평가중', CONFIRMED: '확정' },
  scoringMethod: { GRADE: '등급 선택', DIRECT: '점수 직접 입력' },
  gradeInputMode: { RATIO: '배점 대비 비율(%)', SCORE: '점수로 입력' },
  mailStatus: { SIMULATED: '시연(발송 안 함)', SENT: '발송', FAILED: '실패' },
  trimMode: { NONE: '제외 안 함', TOTAL: '위원 합계 기준', CRITERION: '항목 기준' },
  roundingMode: { ROUND: '반올림', FLOOR: '버림', CEIL: '올림' },
  tieBreakRule: { TECH_SCORE: '기술점수 우선', NONE: '동순위(관리자 지정)' },
  evalType: { QUAL: '정성', QUANT: '정량', PRICE: '가격' },
  participationStatus: { ACTIVE: '참여', EXCLUDED: '제외' },
  proposalDocType: { PROPOSAL: '제안서', SUMMARY: '요약서', PRICE: '가격제안서', ETC: '기타' },
  pledgeType: { SECURITY: '보안서약서', CONFLICT: '이해충돌 확인서' },
  evaluationStatus: { DRAFT: '작성중', SUBMITTED: '제출', REOPENED: '재평가중' },
  changeRequestStatus: {
    REQUESTED: '승인 대기',
    APPROVED: '재평가중',
    REJECTED: '반려',
    COMPLETED: '완료',
    CANCELLED: '초기화로 종료',
  },
  resultVersionStatus: { CONFIRMED: '확정', CANCELLED: '취소' },
  negotiationStatus: { WAITING: '대기', IN_PROGRESS: '협상중', AGREED: '타결', FAILED: '결렬' },
} as const

// ---------------------------------------------------------------------------
// 사용자와 업체
// ---------------------------------------------------------------------------

/** 부서관리자까지 포함한 관리자인가 */
export function isAdminRole(role: Role): boolean {
  return role === 'ADMIN' || role === 'DEPT_ADMIN'
}

/**
 * 이 위원을 그 부서의 사업에 배정할 수 있는지. 공용 위원과 그 부서 소속 위원만 된다.
 * 다른 부서 소속 위원을 배정하면, 그 부서의 관리자가 비밀번호를 초기화하고 위원으로 들어가 남의 사업을 볼 수 있다.
 */
export function canEvaluateFor(user: Pick<User, 'departmentId'>, projectDepartmentId: Id): boolean {
  return user.departmentId === null || user.departmentId === projectDepartmentId
}

/** 부서. 사업은 부서에 속하고, 부서관리자는 소속 부서의 사업만 관리한다. */
export interface Department {
  id: Id
  name: string
  /** false면 새 사업과 새 계정에 고를 수 없다. 기존 사업은 그대로다. */
  isActive: boolean
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
}

export interface User {
  id: Id
  loginId: string
  name: string
  role: Role
  /** 평가위원만 값이 있다. */
  evaluatorType: EvaluatorType | null
  /**
   * DEPT_ADMIN: 소속 부서(필수). EVALUATOR: 이 위원을 관리하는 부서이며 null이면 모든 부서가 쓰는 공용 위원.
   * ADMIN: 항상 null.
   */
  departmentId: Id | null
  affiliation: string | null
  position: string | null
  phone: string | null
  email: string | null
  mustChangePassword: boolean
  isActive: boolean
  lastLoginAt: IsoDateTime | null
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
}

export interface Vendor {
  id: Id
  name: string
  businessNo: string | null
  ceoName: string | null
  contactName: string | null
  contactPhone: string | null
  contactEmail: string | null
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
}

// ---------------------------------------------------------------------------
// 가격 산식 (관리자 정의). 구조, 문법, 계산 규칙은 docs/05-price-formula.md를 따른다.
// ---------------------------------------------------------------------------

/** 보조 값. 여러 번 쓰는 값에 이름을 붙인다. 위에서부터 계산하며 앞에서 정의한 것만 쓸 수 있다. */
export interface PriceFormulaDefinition {
  name: string
  expression: string
}

/** 가격 산식의 한 구간. 위에서부터 차례로 조건을 검사해 처음 참인 구간의 수식을 쓴다. */
export interface PriceFormulaBranch {
  /** 조건식. null이면 "그 밖의 경우". 마지막 구간만, 그리고 반드시 null이다. */
  condition: string | null
  /** 가격점수를 계산하는 수식 */
  expression: string
}

export interface PriceFormula {
  /** FORMULA: 수식으로 계산. MANUAL: 관리자가 업체별 가격점수를 직접 입력. */
  mode: 'FORMULA' | 'MANUAL'
  /** 산식 이름. 보고서에 표시한다. */
  name: string
  /** 설명(근거 규정 등). MANUAL이면 직접 입력하는 사유이며 필수다. */
  description: string | null
  /** MANUAL이면 빈 배열 */
  definitions: PriceFormulaDefinition[]
  /** MANUAL이면 빈 배열 */
  branches: PriceFormulaBranch[]
  /** true면 결과를 0점 이상 배점 이하로 맞춘다. false면 범위 밖 결과는 계산 불가다. */
  clampToRange: boolean
  grammarVersion: 1
}

/** 가격점수 한 건의 계산 과정. 십진수는 문자열로 담는다. */
export interface PriceCalcTrace {
  /** 산식이 실제로 쓴 변수와 값 */
  variables: { name: string; value: string }[]
  /** 보조 값. 끝자리 오차를 정리해 적은 값이며, 계산에는 정리하지 않은 값을 쓴다. */
  definitions: { name: string; value: string }[]
  /** 적용된 구간의 순번(0부터) */
  branchIndex: number
  /** 자릿수 처리 전 값. 끝자리 오차를 정리한 것으로, 이 값의 자릿수를 맞추면 roundedValue가 된다. */
  rawValue: string
  /** 자릿수 처리 후, 범위 제한 전 값 */
  roundedValue: number
  /** 범위 제한으로 맞춰졌는지 */
  clamped: 'NONE' | 'MIN' | 'MAX'
}

/** 평가중(OPEN)에 가격 산식을 바꾼 기록. 추가만 가능하다. */
export interface PriceFormulaChange {
  id: Id
  projectId: Id
  reason: string
  before: PriceFormula | null
  after: PriceFormula | null
  /** 변경 시점에 입찰가격이 입력되어 있던 업체의 변경 전·후 가격점수. 없으면 null */
  scoreComparison:
    | { projectVendorId: Id; vendorName: string; before: number | null; after: number | null }[]
    | null
  changedBy: Id
  changedAt: IsoDateTime
}

/** 산식 보관함에 저장해 두고 사업에서 불러 쓰는 산식 */
export interface PriceFormulaTemplate {
  id: Id
  name: string
  formula: PriceFormula
  /** 시스템이 기본 제공하는 예시면 true. 수정·삭제할 수 없고 복사해서 쓴다. */
  isBuiltin: boolean
  createdBy: Id | null
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
}

// ---------------------------------------------------------------------------
// 사업과 평가기준
// ---------------------------------------------------------------------------

/** 사업별 집계 설정. projects 테이블의 설정 컬럼 묶음이다. */
export interface ProjectSettings {
  /** 사업 총점. 최하위 항목 배점 합계와 같아야 개시된다. */
  totalScore: number
  /** 평가등급의 점수를 정하는 방법. 사업 전체에 하나다. saveGradeLevels로 바꾼다. */
  gradeInputMode: GradeInputMode
  /** 업체별 종합의견 필수 여부 */
  commentRequired: boolean
  trimMode: TrimMode
  /** 0~4 */
  decimalPlaces: number
  roundingMode: RoundingMode
  tieBreakRule: TieBreakRule
  /** 협상적격 기준(기술 배점 대비 %). null이면 전 업체 적격. */
  negotiationThresholdRate: number | null
  /** 가격 항목이 없으면 null */
  priceFormula: PriceFormula | null
}

export interface Project extends ProjectSettings {
  id: Id
  code: string
  name: string
  /** 발주부서. 부서관리자의 접근 범위를 정한다. */
  departmentId: Id
  description: string | null
  budgetAmount: number | null
  estimatedPrice: number | null
  evalAt: IsoDateTime | null
  evalPlace: string | null
  status: ProjectStatus
  /**
   * 평가위원에게 게시 중인지. 개시하면 true이고, 관리자가 평가중·확정 상태에서 중지했다가 다시 시작할 수 있다.
   * false면 평가위원은 사업명과 중지 안내만 본다. 입력한 평가는 그대로 남는다.
   */
  isPublished: boolean
  openedAt: IsoDateTime | null
  createdBy: Id
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
}

export interface Criterion {
  id: Id
  projectId: Id
  /** 평가부문(상위)은 null */
  parentId: Id | null
  evalType: EvalType
  name: string
  /** 평가 착안사항 */
  description: string | null
  /** 배점. 하위 항목이 있으면 null(하위 합계로 계산). */
  maxScore: number | null
  sortOrder: number
  /** 정성(QUAL) 최하위 문항만 값이 있다. 상위 항목, 정량, 가격은 null */
  scoringMethod: ScoringMethod | null
  /**
   * 등급별 점수. gradeInputMode가 SCORE이고 scoringMethod가 GRADE인 문항만 값이 있다.
   * 아직 정하지 않았으면 null이며, 이 상태로는 개시할 수 없다. RATIO면 항상 null(배점 × 비율로 계산).
   */
  gradeScores: { gradeLevelId: Id; score: number }[] | null
}

export interface GradeLevel {
  id: Id
  projectId: Id
  label: string
  /** 배점 대비 비율(%) 0~100. gradeInputMode가 SCORE면 계산에 쓰지 않는다. */
  ratio: number
  sortOrder: number
}

// ---------------------------------------------------------------------------
// 참가업체와 제안서
// ---------------------------------------------------------------------------

export interface ProjectVendor {
  id: Id
  projectId: Id
  vendorId: Id
  orderNo: number
  /** 입찰가격(원). 평가위원에게 내려보내지 않는다. */
  bidPrice: number | null
  /** 가격 방식이 MANUAL일 때 직접 입력한 가격점수 */
  manualPriceScore: number | null
  /** 직접 입력한 가격점수의 산정 근거 */
  manualPriceBasis: string | null
  status: ParticipationStatus
  excludeReason: string | null
}

export interface Proposal {
  id: Id
  projectVendorId: Id
  docType: ProposalDocType
  /** 평가위원 공개 여부. PRICE는 항상 false. */
  evaluatorVisible: boolean
  originalName: string
  storedName: string
  fileSize: number
  mimeType: string
  sha256: string
  uploadedBy: Id
  uploadedAt: IsoDateTime
}

// ---------------------------------------------------------------------------
// 평가위원과 서약
// ---------------------------------------------------------------------------

export interface ProjectEvaluator {
  id: Id
  projectId: Id
  userId: Id
  status: ParticipationStatus
  excludeReason: string | null
  /** 처음 최종제출한 시각 */
  submittedAt: IsoDateTime | null
  assignedBy: Id
  assignedAt: IsoDateTime
}

export interface PledgeTemplate {
  id: Id
  pledgeType: PledgeType
  version: number
  title: string
  body: string
  isActive: boolean
  createdBy: Id
  createdAt: IsoDateTime
}

export interface Pledge {
  id: Id
  projectEvaluatorId: Id
  templateId: Id
  pledgeType: PledgeType
  signerName: string
  /** CONFLICT만 값이 있다. */
  hasConflict: boolean | null
  conflictDetail: string | null
  signedAt: IsoDateTime
  ipAddress: string | null
  /** 관리자가 서약을 초기화한 시각. null이면 유효. */
  voidedAt: IsoDateTime | null
}

/** 평가위원에게 보낸 안내 메일 한 통의 기록. 추가만 가능하다. 발송은 선택 기능이며 개시·확정 조건이 아니다. */
export interface EvaluatorMail {
  id: Id
  projectId: Id
  projectEvaluatorId: Id
  /** 발송 시점의 주소 */
  toEmail: string
  subject: string
  body: string
  status: MailStatus
  errorMessage: string | null
  sentBy: Id
  sentAt: IsoDateTime
}

// ---------------------------------------------------------------------------
// 평가와 점수
// ---------------------------------------------------------------------------

export interface Evaluation {
  id: Id
  projectEvaluatorId: Id
  projectVendorId: Id
  status: EvaluationStatus
  overallComment: string | null
  savedAt: IsoDateTime | null
  submittedAt: IsoDateTime | null
  submitCount: number
}

export interface Score {
  id: Id
  evaluationId: Id
  criterionId: Id
  /** 직접 입력 방식이면 null */
  gradeLevelId: Id | null
  score: number
  comment: string | null
  updatedAt: IsoDateTime
}

export interface QuantScore {
  id: Id
  projectVendorId: Id
  criterionId: Id
  score: number
  basis: string | null
  enteredBy: Id
  updatedAt: IsoDateTime
}

/** 초기화한 평가표 한 장(업체 1곳)의 초기화 전 내용. 업체나 평가항목이 바뀌어도 읽을 수 있게 이름을 함께 둔다. */
export interface EvaluationResetItem {
  evaluationId: Id
  projectVendorId: Id
  vendorName: string
  /** 초기화 전의 상태 */
  status: EvaluationStatus
  submittedAt: IsoDateTime | null
  /** 입력되어 있던 정성 항목 수 */
  filled: number
  /**
   * 초기화 전에 제출되어 있던 점수와 의견. 재평가 중이었으면 재평가를 승인한 시점의 값이다.
   * 한 번도 제출하지 않은 평가는 관리자가 점수를 볼 수 없으므로 null이다.
   */
  submitted: {
    overallComment: string | null
    scores: { criterionId: Id; criterionName: string; gradeLabel: string | null; score: number; comment: string | null }[]
  } | null
}

/** 관리자가 위원 한 명의 평가를 초기화한 기록. 추가만 가능하다. */
export interface EvaluationReset {
  id: Id
  projectId: Id
  projectEvaluatorId: Id
  evaluatorName: string
  reason: string
  items: EvaluationResetItem[]
  resetBy: Id
  resetAt: IsoDateTime
}

// ---------------------------------------------------------------------------
// 변경 요청과 이력
// ---------------------------------------------------------------------------

export interface ChangeRequest {
  id: Id
  evaluationId: Id
  requestedBy: Id
  reason: string
  status: ChangeRequestStatus
  requestedAt: IsoDateTime
  reviewedBy: Id | null
  reviewComment: string | null
  reviewedAt: IsoDateTime | null
  completedAt: IsoDateTime | null
}

export interface ScoreChange {
  id: Id
  changeRequestId: Id
  /** 종합의견이 바뀐 것이면 null */
  criterionId: Id | null
  oldScore: number | null
  newScore: number | null
  oldGradeLabel: string | null
  newGradeLabel: string | null
  oldComment: string | null
  newComment: string | null
  changedBy: Id
  changedAt: IsoDateTime
}

// ---------------------------------------------------------------------------
// 집계 (계산 결과. 확정 전에는 저장하지 않는다)
// ---------------------------------------------------------------------------

/** 위원 1명이 업체 1곳에 준 정성 합계 */
export interface EvaluatorTotal {
  projectEvaluatorId: Id
  evaluatorName: string
  /** 정성 항목 점수의 합 */
  total: number
  /** TOTAL 방식에서 최고·최저로 제외되었으면 표시 */
  trimmed: 'HIGH' | 'LOW' | null
}

/** 항목별 위원 평균(CRITERION 방식의 제외 표시 포함) */
export interface CriterionAverage {
  criterionId: Id
  /** 자릿수 처리 전의 평균 */
  average: number
  /** CRITERION 방식에서 제외된 위원 */
  trimmedHighEvaluatorId: Id | null
  trimmedLowEvaluatorId: Id | null
}

export interface VendorAggregate {
  projectVendorId: Id
  vendorId: Id
  vendorName: string
  orderNo: number
  evaluatorTotals: EvaluatorTotal[]
  criterionAverages: CriterionAverage[]
  /** 정성점수(자릿수 처리 후) */
  qualScore: number
  /** 정량점수. 미입력 항목이 있으면 입력된 것만 더하고 quantMissing에 표시한다. */
  quantScore: number
  quantMissing: boolean
  /** 기술점수 = 정성 + 정량 */
  techScore: number
  /** 가격점수(자릿수 처리 후). 가격 항목이 없으면 0, 계산할 수 없으면 null. */
  priceScore: number | null
  /** 가격점수를 계산하지 못한 이유(입찰가격 미입력, 산식 오류 등) */
  priceError: string | null
  /** 가격점수 계산 과정. MANUAL이거나 계산 불가면 null. */
  priceTrace: PriceCalcTrace | null
  /** 종합점수. 가격점수가 null이면 null. */
  totalScore: number | null
  /** 순위. 종합점수가 null이면 null. */
  rank: number | null
  /** 동점 기준을 다 적용하고도 같은 순위인 업체가 있으면 true */
  tied: boolean
  isNegotiationEligible: boolean
  negotiationRank: number | null
}

export interface AggregateResult {
  vendors: VendorAggregate[]
  /** 집계에 들어간 위원 수(제외되지 않고 제출한 위원) */
  evaluatorCount: number
  /** 정성 배점 합계 */
  qualMax: number
  quantMax: number
  /** 기술 배점 합계 = 정성 + 정량 */
  techMax: number
  priceMax: number
  /** 최고·최저 제외를 실제로 적용했는지. 위원이 3명 미만이면 false. */
  trimApplied: boolean
  /** 집계표에 표시할 안내(제외 미적용 사유 등) */
  notices: string[]
}

// ---------------------------------------------------------------------------
// 확정 결과
// ---------------------------------------------------------------------------

export interface ResultVersion {
  id: Id
  projectId: Id
  versionNo: number
  status: ResultVersionStatus
  /** 확정 시점의 평가기준과 집계 설정 */
  settingsSnapshot: {
    settings: ProjectSettings
    criteria: Criterion[]
    gradeLevels: GradeLevel[]
    estimatedPrice: number | null
    budgetAmount: number | null
  }
  evaluatorCount: number
  confirmedBy: Id
  confirmedAt: IsoDateTime
  cancelledBy: Id | null
  cancelledAt: IsoDateTime | null
  cancelReason: string | null
}

export interface ResultItem {
  id: Id
  resultVersionId: Id
  projectVendorId: Id
  qualScore: number
  quantScore: number
  techScore: number
  priceScore: number
  totalScore: number
  rank: number
  isNegotiationEligible: boolean
  negotiationRank: number | null
  /** 순위나 적격 여부를 관리자가 지정한 경우의 사유 */
  adjustNote: string | null
  /** 확정 시점의 집계 상세(위원별 합계, 제외 표시, 항목별 평균) */
  detail: VendorAggregate
  /** 적격 업체만 값이 있다. */
  negotiationStatus: NegotiationStatus | null
  negotiationNote: string | null
}

// ---------------------------------------------------------------------------
// 기록
// ---------------------------------------------------------------------------

export type AuditAction =
  | 'LOGIN'
  | 'LOGIN_FAIL'
  | 'LOGOUT'
  | 'PASSWORD_CHANGE'
  | 'PASSWORD_RESET'
  | 'DEPARTMENT_CREATE'
  | 'DEPARTMENT_UPDATE'
  | 'USER_CREATE'
  | 'USER_UPDATE'
  | 'VENDOR_CREATE'
  | 'VENDOR_UPDATE'
  | 'PLEDGE_TEMPLATE_CREATE'
  | 'PRICE_FORMULA_TEMPLATE_SAVE'
  | 'PRICE_FORMULA_TEMPLATE_DELETE'
  | 'PROJECT_CREATE'
  | 'PROJECT_UPDATE'
  | 'CRITERIA_UPDATE'
  | 'PRICE_FORMULA_UPDATE'
  | 'PROJECT_OPEN'
  | 'PROJECT_OPEN_CANCEL'
  | 'PROJECT_PUBLISH_STOP'
  | 'PROJECT_PUBLISH_START'
  | 'PROJECT_VENDOR_ADD'
  | 'PROJECT_VENDOR_REMOVE'
  | 'PROJECT_VENDOR_EXCLUDE'
  | 'PROJECT_VENDOR_RESTORE'
  | 'PROPOSAL_UPLOAD'
  | 'PROPOSAL_DELETE'
  | 'PROPOSAL_DOWNLOAD'
  | 'EVALUATOR_ASSIGN'
  | 'EVALUATOR_UNASSIGN'
  | 'EVALUATOR_EXCLUDE'
  | 'EVALUATOR_RESTORE'
  | 'EVALUATOR_MAIL_SEND'
  | 'PLEDGE_SIGN'
  | 'PLEDGE_RESET'
  | 'QUANT_SCORE_SAVE'
  | 'BID_PRICE_SAVE'
  | 'MANUAL_PRICE_SAVE'
  | 'EVALUATION_SUBMIT'
  | 'EVALUATION_RESUBMIT'
  | 'EVALUATION_RESET'
  | 'CHANGE_REQUEST_CREATE'
  | 'CHANGE_REQUEST_APPROVE'
  | 'CHANGE_REQUEST_REJECT'
  | 'RESULT_CONFIRM'
  | 'RESULT_CANCEL'
  | 'NEGOTIATION_UPDATE'
  | 'EXPORT'

export interface AuditLog {
  id: Id
  actorId: Id | null
  actorName: string | null
  action: AuditAction
  projectId: Id | null
  entityType: string | null
  entityId: Id | null
  before: unknown
  after: unknown
  ipAddress: string | null
  userAgent: string | null
  createdAt: IsoDateTime
}
