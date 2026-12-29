/**
 * 시연용 샘플 자료. 부서 2곳, 관리자 4명(전체관리자 2, 부서관리자 2), 가상의 평가사업 1건, 참가업체 3곳, 평가위원 7명.
 * 업체명, 성명, 소속, 연락처는 모두 지어낸 값이다.
 */
import { BUILTIN_PRICE_FORMULAS } from '../domain/priceFormula'
import { gradeToScore } from '../domain/scoring'
import { LABELS } from '../domain/types'
import type {
  AuditAction,
  Criterion,
  EvalType,
  EvaluatorType,
  Id,
  IsoDateTime,
  PledgeType,
  PriceFormula,
  ProposalDocType,
  Role,
} from '../domain/types'
import { hashPassword, sha256Hex, utf8Bytes } from './crypto'
import { emptyDb } from './store'
import type { Db } from './store'

export interface DemoAccount {
  loginId: string
  password: string
  name: string
  roleLabel: string
}

export type DemoScenarioKey = 'READY' | 'IN_PROGRESS' | 'ALL_SUBMITTED'

export interface DemoScenario {
  key: DemoScenarioKey
  label: string
  description: string
}

export const DEMO_PASSWORD = 'demo1234!'

/** 샘플 부서. 순서대로 id 1, 2 */
const SEED_DEPARTMENTS = ['총무처 구매팀', '정보전산원'] as const
type SeedDepartment = (typeof SEED_DEPARTMENTS)[number]
/** 샘플 사업의 발주부서 */
const PROJECT_DEPARTMENT: SeedDepartment = '정보전산원'

function departmentIdOf(name: SeedDepartment): Id {
  return SEED_DEPARTMENTS.indexOf(name) + 1
}

interface SeedUser {
  loginId: string
  name: string
  role: Role
  evaluatorType: EvaluatorType | null
  /** 부서관리자의 소속 부서. 샘플 평가위원은 모두 공용 위원이라 없다. */
  department?: SeedDepartment
  affiliation: string
  position: string
  /** 이메일을 등록하지 않은 계정(메일을 보낼 수 없는 경우의 시연용) */
  noEmail?: true
}

const SEED_USERS: SeedUser[] = [
  { loginId: 'admin1', name: '전체관리자1', role: 'ADMIN', evaluatorType: null, affiliation: '총무처 구매팀', position: '주무관' },
  { loginId: 'admin2', name: '전체관리자2', role: 'ADMIN', evaluatorType: null, affiliation: '총무처 구매팀', position: '팀장' },
  { loginId: 'eval1', name: '평가위원1', role: 'EVALUATOR', evaluatorType: 'INTERNAL', affiliation: '컴퓨터공학과', position: '교수' },
  { loginId: 'eval2', name: '평가위원2', role: 'EVALUATOR', evaluatorType: 'INTERNAL', affiliation: '경영학과', position: '교수' },
  { loginId: 'eval3', name: '평가위원3', role: 'EVALUATOR', evaluatorType: 'INTERNAL', affiliation: '정보전산원', position: '팀장' },
  { loginId: 'eval4', name: '평가위원4', role: 'EVALUATOR', evaluatorType: 'INTERNAL', affiliation: '교무처 학사지원팀', position: '팀장' },
  { loginId: 'eval5', name: '평가위원5', role: 'EVALUATOR', evaluatorType: 'EXTERNAL', affiliation: '△△대학교 소프트웨어학과', position: '교수' },
  { loginId: 'eval6', name: '평가위원6', role: 'EVALUATOR', evaluatorType: 'EXTERNAL', affiliation: '□□대학교 정보보호학과', position: '교수' },
  { loginId: 'eval7', name: '평가위원7', role: 'EVALUATOR', evaluatorType: 'EXTERNAL', affiliation: '◇◇정보기술연구원', position: '책임연구원', noEmail: true },
  { loginId: 'dept1', name: '부서관리자1', role: 'DEPT_ADMIN', evaluatorType: null, department: '정보전산원', affiliation: '정보전산원', position: '주무관' },
  { loginId: 'dept2', name: '부서관리자2', role: 'DEPT_ADMIN', evaluatorType: null, department: '총무처 구매팀', affiliation: '총무처 구매팀', position: '주무관' },
]

function roleLabelOf(user: SeedUser): string {
  const detail = user.role === 'DEPT_ADMIN' ? user.department : user.evaluatorType === null ? undefined : LABELS.evaluatorType[user.evaluatorType]
  return detail === undefined ? LABELS.role[user.role] : `${LABELS.role[user.role]}(${detail})`
}

/** 로그인 화면에 보여주는 시연 계정: 전체관리자, 부서관리자, 평가위원 순 */
export const demoAccounts: DemoAccount[] = (['ADMIN', 'DEPT_ADMIN', 'EVALUATOR'] as const).flatMap((role) =>
  SEED_USERS.filter((user) => user.role === role).map((user) => ({
    loginId: user.loginId,
    password: DEMO_PASSWORD,
    name: user.name,
    roleLabel: roleLabelOf(user),
  })),
)

export const demoScenarios: DemoScenario[] = [
  {
    key: 'READY',
    label: '준비 완료',
    description:
      '사업이 준비 상태입니다. 평가기준, 참가업체, 제안서, 평가위원 배정, 정량점수와 입찰가격이 들어 있어 바로 평가를 개시할 수 있습니다.',
  },
  {
    key: 'IN_PROGRESS',
    label: '평가 진행 중',
    description:
      '사업이 평가중입니다. 평가위원1~5는 최종제출했고, 평가위원6은 서약 후 업체 2곳을 입력하는 중이며, 평가위원7은 아직 시작하지 않았습니다.',
  },
  {
    key: 'ALL_SUBMITTED',
    label: '전원 제출',
    description: '평가위원 7명이 모두 최종제출했습니다. 집계·순위를 확인하고 결과를 확정할 수 있습니다.',
  },
]

/** 샘플 업체. 입찰가격은 평가 순서대로 470,000,000 / 432,000,000 / 398,000,000원 */
export const SAMPLE_VENDORS = [
  { name: '가나정보기술', bidPrice: 470_000_000, quant: [4.5, 5] },
  { name: '다라시스템즈', bidPrice: 432_000_000, quant: [4, 4] },
  { name: '마바소프트', bidPrice: 398_000_000, quant: [4.5, 3] },
] as const

/**
 * 샘플 평가 점수. [업체][위원] = 정성 세부항목 8개의 등급(1 수, 2 우, 3 미, 4 양, 5 가).
 * 항목 순서: 사업 이해도, 추진 전략, 시스템 구성, 기능 구현 방안, 보안 및 표준 준수, 일정·품질 관리, 투입 인력, 유지보수·교육
 * (앞의 6개는 배점 10점, 뒤의 2개는 5점)
 *
 * 위원별 정성 합계(70점 만점)
 *   가나정보기술: 65.5, 63, 69, 62, 60.5, 53.5, 64   → 최고 위원3, 최저 위원6을 빼면 평균 63.00
 *   다라시스템즈: 62, 60.5, 63, 57, 67.5, 56, 61.5   → 최고 위원5, 최저 위원6을 빼면 평균 60.80
 *   마바소프트:   56, 54, 57.5, 50, 55, 54.5, 62     → 최고 위원7, 최저 위원4를 빼면 평균 55.40
 */
export const SAMPLE_GRADES: string[][] = [
  ['12122221', '22222222', '11112111', '22232222', '23223232', '43334334', '21222222'],
  ['22223222', '23222332', '22222222', '33233333', '11212112', '33333333', '22322223'],
  ['33333333', '34334333', '23333332', '44344444', '33343333', '33433343', '22223222'],
]

const OVERALL_COMMENTS: string[][] = [
  [
    '사업 범위를 정확히 이해하고 있으며 시스템 구성안이 구체적임.',
    '추진 전략과 일정 계획이 현실적이고 유사 사업 경험이 잘 반영됨.',
    '기술 제안이 전반적으로 우수함. 보안 대책도 충분히 제시함.',
    '기능 구현 방안 일부가 추상적이나 전체적으로 양호함.',
    '추진 전략의 근거와 보안 대책의 구체성이 다소 부족함.',
    '사업 이해도와 보안 항목의 설명이 기대에 미치지 못함.',
    '전략이 명확하고 투입 인력 구성이 적정함.',
  ],
  [
    '전반적으로 무난한 제안이나 보안 항목의 구체성이 부족함.',
    '추진 전략과 일정 관리 계획이 평이함.',
    '요구사항을 충실히 반영한 균형 잡힌 제안임.',
    '시스템 구성은 양호하나 나머지 항목은 보통 수준임.',
    '기능 구현 방안이 매우 구체적이고 사업 이해도가 높음.',
    '모든 항목이 보통 수준으로 차별점이 뚜렷하지 않음.',
    '시스템 구성 설명이 부족하나 관리 계획은 양호함.',
  ],
  [
    '요구사항은 충족하나 차별화된 제안이 보이지 않음.',
    '추진 전략과 보안 대책이 미흡함.',
    '사업 이해도는 양호하나 기술 제안이 평이함.',
    '전반적으로 구체성이 부족하고 투입 인력 계획이 미흡함.',
    '기능 구현 방안의 실현 가능성에 의문이 있음.',
    '시스템 구성과 인력 계획에 보완이 필요함.',
    '가격 대비 제안 내용이 충실하고 구성도 양호함.',
  ],
]

const QUANT_BASIS = [
  ['신용평가등급 기준 환산', '최근 3년 유사 사업 실적 건수 기준 환산'],
  ['신용평가등급 기준 환산', '최근 3년 유사 사업 실적 건수 기준 환산'],
  ['신용평가등급 기준 환산', '최근 3년 유사 사업 실적 건수 기준 환산'],
]

interface SeedCriterion {
  evalType: EvalType
  name: string
  description: string
  maxScore?: number
  children?: { name: string; description: string; maxScore: number }[]
}

const SEED_CRITERIA: SeedCriterion[] = [
  {
    evalType: 'QUAL',
    name: '1. 사업 이해 및 전략',
    description: '사업의 목적과 범위를 이해하고 실현 가능한 전략을 제시하였는가',
    children: [
      { name: '사업 이해도', description: '사업 목적, 범위, 현황을 정확히 이해하고 있는가', maxScore: 10 },
      { name: '추진 전략', description: '추진 전략과 방법론이 구체적이고 실현 가능한가', maxScore: 10 },
    ],
  },
  {
    evalType: 'QUAL',
    name: '2. 기술 및 기능',
    description: '요구한 기능과 기술 요건을 충족하는가',
    children: [
      { name: '시스템 구성', description: '시스템 구조와 구성 요소가 적정하고 확장할 수 있는가', maxScore: 10 },
      { name: '기능 구현 방안', description: '요구 기능의 구현 방안이 구체적이고 타당한가', maxScore: 10 },
      { name: '보안 및 표준 준수', description: '보안 대책과 표준·법규 준수 방안이 충분한가', maxScore: 10 },
    ],
  },
  {
    evalType: 'QUAL',
    name: '3. 사업 관리',
    description: '사업을 기한 안에 안정적으로 수행할 수 있는가',
    children: [
      { name: '일정·품질 관리', description: '일정 계획과 품질 관리 방안이 현실적인가', maxScore: 10 },
      { name: '투입 인력', description: '투입 인력의 구성과 경력이 적정한가', maxScore: 5 },
      { name: '유지보수·교육', description: '유지보수와 사용자 교육 계획이 충실한가', maxScore: 5 },
    ],
  },
  {
    evalType: 'QUANT',
    name: '4. 수행 능력',
    description: '객관 지표로 산정한다',
    children: [
      { name: '경영 상태', description: '신용평가등급에 따른 배점표로 산정한다', maxScore: 5 },
      { name: '유사 사업 실적', description: '최근 3년 유사 사업 실적 건수에 따른 배점표로 산정한다', maxScore: 5 },
    ],
  },
  {
    evalType: 'PRICE',
    name: '5. 입찰가격',
    description: '입찰가격을 가격 산식으로 환산한다',
    maxScore: 20,
  },
]

const GRADE_LEVELS = [
  { label: '수', ratio: 100 },
  { label: '우', ratio: 90 },
  { label: '미', ratio: 80 },
  { label: '양', ratio: 70 },
  { label: '가', ratio: 60 },
]

const PLEDGE_TEMPLATES: { pledgeType: PledgeType; title: string; body: string }[] = [
  {
    pledgeType: 'SECURITY',
    title: '보안서약서',
    body: [
      '본인은 제안서 평가위원으로서 다음 사항을 지킬 것을 서약합니다.',
      '1. 평가 과정에서 알게 된 제안서의 내용, 업체의 영업상 비밀, 평가위원 명단과 평가 내용을 외부에 누설하지 않겠습니다.',
      '2. 제안서와 평가 자료를 복사하거나 촬영하거나 외부로 가지고 나가지 않겠습니다.',
      '3. 평가가 끝난 뒤에도 평가와 관련된 사항을 다른 사람에게 알리지 않겠습니다.',
      '4. 참가업체나 그 관계자와 평가에 관하여 개별적으로 접촉하지 않겠습니다.',
      '위 사항을 어겨 생기는 모든 책임은 본인에게 있음을 확인합니다.',
    ].join('\n\n'),
  },
  {
    pledgeType: 'CONFLICT',
    title: '이해충돌 확인서',
    body: [
      '본인은 이 사업의 참가업체와 아래와 같은 관계가 있는지 확인합니다.',
      '1. 최근 3년 안에 참가업체에 재직하였거나 자문·용역을 수행한 사실',
      '2. 참가업체의 주식이나 지분을 본인 또는 가족이 가지고 있는 사실',
      '3. 참가업체의 임직원과 친족 관계이거나 금전 거래가 있는 사실',
      '4. 그 밖에 공정한 평가를 해칠 수 있는 사정',
      '위 사항 중 하나라도 해당하면 "해당 있음"을 고르고 내용을 적어 주십시오. 해당 있음으로 제출하면 담당자가 확인할 때까지 평가를 진행하지 않습니다.',
    ].join('\n\n'),
  },
]

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function formatWon(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const PROJECT_NAME = '2027학년도 학사정보시스템 고도화 사업'

/** 샘플 제안서 본문(간단한 HTML 문서). 평가위원에게 공개하는 제안서에는 업체명을 적지 않는다. */
export function sampleProposalHtml(vendorName: string, docType: ProposalDocType, bidPrice: number): string {
  const title = docType === 'PRICE' ? '가격제안서' : '제안서'
  const body =
    docType === 'PRICE'
      ? [
          '<h2>1. 입찰가격</h2>',
          `<p>금 <strong>${formatWon(bidPrice)}원</strong> (부가가치세 포함)</p>`,
          '<h2>2. 산출 내역</h2>',
          '<table border="1" cellpadding="6" style="border-collapse:collapse">',
          '<tr><th>구분</th><th>비율</th></tr>',
          '<tr><td>소프트웨어 개발비</td><td>70%</td></tr>',
          '<tr><td>장비·라이선스</td><td>20%</td></tr>',
          '<tr><td>교육·유지보수</td><td>10%</td></tr>',
          '</table>',
        ]
      : [
          '<h2>1. 사업 이해 및 전략</h2>',
          '<p>현행 학사정보시스템의 수강신청, 성적, 학적 업무를 분석하고 단계별 전환 전략을 제안합니다.</p>',
          '<h2>2. 기술 및 기능</h2>',
          '<p>웹 표준 기반의 시스템 구성, 요구 기능별 구현 방안, 개인정보 보호와 접근 통제 대책을 제시합니다.</p>',
          '<h2>3. 사업 관리</h2>',
          '<p>일정 계획, 품질 관리 절차, 투입 인력, 유지보수와 사용자 교육 계획을 제시합니다.</p>',
          '<p style="color:#666">이 문서는 시연용으로 만든 가상의 제안서입니다.</p>',
        ]
  return [
    '<!doctype html>',
    '<html lang="ko">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${docType === 'PRICE' ? `${escapeHtml(vendorName)} ` : ''}${title}</title>`,
    '<style>body{font-family:sans-serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.7}h1{border-bottom:2px solid #333;padding-bottom:8px}</style>',
    '</head>',
    '<body>',
    `<h1>${escapeHtml(PROJECT_NAME)} ${title}</h1>`,
    docType === 'PRICE' ? `<p>제안사: ${escapeHtml(vendorName)}</p>` : '<p>제안사: 블라인드 평가를 위해 적지 않음</p>',
    ...body,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

/** 샘플 제안서의 저장 이름. 파일 본문이 사라졌을 때 이 이름으로 다시 만든다. */
function sampleStoredName(vendorIndex: number, docType: ProposalDocType): string {
  return `sample-${vendorIndex + 1}-${docType.toLowerCase()}.html`
}

/** 저장 이름이 샘플 제안서의 것이면 본문을 다시 만들어 준다. 아니면 null */
export function regenerateSampleProposal(storedName: string): Blob | null {
  const match = /^sample-(\d+)-(proposal|price)\.html$/.exec(storedName)
  if (match === null) return null
  const vendor = SAMPLE_VENDORS[Number(match[1]) - 1]
  if (vendor === undefined) return null
  const docType: ProposalDocType = match[2] === 'price' ? 'PRICE' : 'PROPOSAL'
  return new Blob([sampleProposalHtml(vendor.name, docType, vendor.bidPrice)], { type: 'text/html' })
}

function clonePriceFormula(formula: PriceFormula): PriceFormula {
  return JSON.parse(JSON.stringify(formula)) as PriceFormula
}

export interface SeedOutput {
  db: Db
  files: { key: string; blob: Blob }[]
}

/**
 * 시나리오의 샘플 자료를 만든다. 같은 시나리오와 같은 시각이면 항상 같은 자료가 나온다.
 * 시각은 now를 기준으로 과거로 거슬러 정한다(등록 10일 전, 개시 3시간 전 등).
 */
export async function buildSeed(scenario: DemoScenarioKey, now: Date): Promise<SeedOutput> {
  const db = emptyDb()
  const files: SeedOutput['files'] = []
  const at = (minutesAgo: number): IsoDateTime => new Date(now.getTime() - minutesAgo * 60_000).toISOString()
  const DAY = 24 * 60
  const createdAt = at(10 * DAY)

  // 부서
  for (const [index, name] of SEED_DEPARTMENTS.entries()) {
    db.departments.push({ id: index + 1, name, isActive: true, createdAt, updatedAt: createdAt })
  }

  // 사용자
  for (const [index, user] of SEED_USERS.entries()) {
    const salt = `sample-${user.loginId}`
    db.users.push({
      id: index + 1,
      loginId: user.loginId,
      name: user.name,
      role: user.role,
      evaluatorType: user.evaluatorType,
      departmentId: user.department === undefined ? null : departmentIdOf(user.department),
      affiliation: user.affiliation,
      position: user.position,
      phone: `010-0000-${String(index + 1).padStart(4, '0')}`,
      email: user.noEmail ? null : `${user.loginId}@example.com`,
      mustChangePassword: false,
      isActive: true,
      lastLoginAt: null,
      createdAt,
      updatedAt: createdAt,
      passwordHash: await hashPassword(DEMO_PASSWORD, salt),
      passwordSalt: salt,
    })
  }
  const adminId = 1
  const evaluatorUserIds = db.users.filter((user) => user.role === 'EVALUATOR').map((user) => user.id)

  // 업체
  for (const [index, vendor] of SAMPLE_VENDORS.entries()) {
    db.vendors.push({
      id: index + 1,
      name: vendor.name,
      businessNo: `000-00-${String(index + 1).padStart(5, '0')}`,
      ceoName: `대표자${index + 1}`,
      contactName: `담당자${index + 1}`,
      contactPhone: `02-0000-${String(index + 1).padStart(4, '0')}`,
      contactEmail: `vendor${index + 1}@example.com`,
      createdAt,
      updatedAt: createdAt,
    })
  }

  // 서약서 양식, 가격 산식 보관함
  for (const [index, template] of PLEDGE_TEMPLATES.entries()) {
    db.pledgeTemplates.push({
      id: index + 1,
      pledgeType: template.pledgeType,
      version: 1,
      title: template.title,
      body: template.body,
      isActive: true,
      createdBy: adminId,
      createdAt,
    })
  }
  for (const [index, builtin] of BUILTIN_PRICE_FORMULAS.entries()) {
    db.priceFormulaTemplates.push({
      id: index + 1,
      name: builtin.name,
      formula: clonePriceFormula(builtin.formula),
      isBuiltin: true,
      createdBy: null,
      createdAt,
      updatedAt: createdAt,
    })
  }

  // 사업
  const builtinFormula = BUILTIN_PRICE_FORMULAS.find((item) => item.name === '기준가격 80% 구간')
  if (builtinFormula === undefined) throw new Error('기본 제공 산식 "기준가격 80% 구간"을 찾을 수 없습니다.')
  const isOpen = scenario !== 'READY'
  const openedAt = at(180)
  const projectId = 1
  db.projects.push({
    id: projectId,
    code: '20270001',
    name: PROJECT_NAME,
    departmentId: departmentIdOf(PROJECT_DEPARTMENT),
    description: '노후한 학사정보시스템의 수강신청, 성적, 학적 관리 기능을 개선하고 모바일 환경을 지원한다.',
    budgetAmount: 550_000_000,
    estimatedPrice: 500_000_000,
    evalAt: '2027-01-12T05:00:00.000Z',
    evalPlace: '본관 3층 회의실',
    status: isOpen ? 'OPEN' : 'DRAFT',
    isPublished: true,
    openedAt: isOpen ? openedAt : null,
    createdBy: adminId,
    createdAt,
    updatedAt: isOpen ? openedAt : at(DAY),
    totalScore: 100,
    gradeInputMode: 'RATIO',
    commentRequired: true,
    trimMode: 'TOTAL',
    decimalPlaces: 2,
    roundingMode: 'ROUND',
    tieBreakRule: 'TECH_SCORE',
    negotiationThresholdRate: 85,
    priceFormula: clonePriceFormula(builtinFormula.formula),
  })

  // 평가항목(상위와 하위를 나무 순서대로 번호 매긴다)
  const qualLeaves: Criterion[] = []
  const quantLeaves: Criterion[] = []
  let criterionId = 0
  for (const group of SEED_CRITERIA) {
    criterionId += 1
    const parent: Criterion = {
      id: criterionId,
      projectId,
      parentId: null,
      evalType: group.evalType,
      name: group.name,
      description: group.description,
      maxScore: group.children ? null : (group.maxScore ?? null),
      sortOrder: criterionId,
      scoringMethod: null,
      gradeScores: null,
    }
    db.criteria.push(parent)
    for (const child of group.children ?? []) {
      criterionId += 1
      const leaf: Criterion = {
        id: criterionId,
        projectId,
        parentId: parent.id,
        evalType: group.evalType,
        name: child.name,
        description: child.description,
        maxScore: child.maxScore,
        sortOrder: criterionId,
        scoringMethod: group.evalType === 'QUAL' ? 'GRADE' : null,
        gradeScores: null,
      }
      db.criteria.push(leaf)
      if (group.evalType === 'QUAL') qualLeaves.push(leaf)
      if (group.evalType === 'QUANT') quantLeaves.push(leaf)
    }
  }
  for (const [index, grade] of GRADE_LEVELS.entries()) {
    db.gradeLevels.push({ id: index + 1, projectId, label: grade.label, ratio: grade.ratio, sortOrder: index + 1 })
  }

  // 참가업체, 제안서, 정량점수
  for (const [index, vendor] of SAMPLE_VENDORS.entries()) {
    const projectVendorId = index + 1
    db.projectVendors.push({
      id: projectVendorId,
      projectId,
      vendorId: index + 1,
      orderNo: index + 1,
      bidPrice: vendor.bidPrice,
      manualPriceScore: null,
      manualPriceBasis: null,
      status: 'ACTIVE',
      excludeReason: null,
    })
    for (const docType of ['PROPOSAL', 'PRICE'] as const) {
      const bytes = utf8Bytes(sampleProposalHtml(vendor.name, docType, vendor.bidPrice))
      const storedName = sampleStoredName(index, docType)
      files.push({ key: storedName, blob: new Blob([sampleProposalHtml(vendor.name, docType, vendor.bidPrice)], { type: 'text/html' }) })
      db.proposals.push({
        id: db.proposals.length + 1,
        projectVendorId,
        docType,
        evaluatorVisible: docType === 'PROPOSAL',
        originalName: `${vendor.name}_${docType === 'PRICE' ? '가격제안서' : '제안서'}.html`,
        storedName,
        fileSize: bytes.length,
        mimeType: 'text/html',
        sha256: await sha256Hex(bytes),
        uploadedBy: adminId,
        uploadedAt: at(4 * DAY),
      })
    }
    for (const [quantIndex, leaf] of quantLeaves.entries()) {
      db.quantScores.push({
        id: db.quantScores.length + 1,
        projectVendorId,
        criterionId: leaf.id,
        score: vendor.quant[quantIndex],
        basis: QUANT_BASIS[index][quantIndex],
        enteredBy: adminId,
        updatedAt: at(2 * DAY),
      })
    }
  }

  // 평가위원 배정
  for (const [index, userId] of evaluatorUserIds.entries()) {
    db.projectEvaluators.push({
      id: index + 1,
      projectId,
      userId,
      status: 'ACTIVE',
      excludeReason: null,
      submittedAt: null,
      assignedBy: adminId,
      assignedAt: at(3 * DAY),
    })
  }

  const log = (
    minutesAgo: number,
    actorId: Id,
    action: AuditAction,
    entityType: string,
    entityId: Id,
    after: unknown = null,
  ): void => {
    const actor = db.users.find((user) => user.id === actorId)
    db.auditLogs.push({
      id: db.auditLogs.length + 1,
      actorId,
      actorName: actor?.name ?? null,
      action,
      projectId,
      entityType,
      entityId,
      before: null,
      after,
      ipAddress: null,
      userAgent: null,
      createdAt: at(minutesAgo),
    })
  }
  log(10 * DAY, adminId, 'PROJECT_CREATE', 'projects', projectId, { code: '20270001', name: PROJECT_NAME })
  log(9 * DAY, adminId, 'CRITERIA_UPDATE', 'projects', projectId)

  if (isOpen) {
    log(180, adminId, 'PROJECT_OPEN', 'projects', projectId)

    /** 위원 한 명의 서약 두 건 */
    const signPledges = (evaluatorIndex: number, minutesAgo: number): void => {
      const projectEvaluatorId = evaluatorIndex + 1
      const signer = db.users.find((user) => user.id === evaluatorUserIds[evaluatorIndex])
      for (const template of db.pledgeTemplates) {
        db.pledges.push({
          id: db.pledges.length + 1,
          projectEvaluatorId,
          templateId: template.id,
          pledgeType: template.pledgeType,
          signerName: signer?.name ?? '',
          hasConflict: template.pledgeType === 'CONFLICT' ? false : null,
          conflictDetail: null,
          signedAt: at(minutesAgo),
          ipAddress: null,
          voidedAt: null,
        })
        log(minutesAgo, evaluatorUserIds[evaluatorIndex], 'PLEDGE_SIGN', 'pledges', db.pledges.length, { pledgeType: template.pledgeType })
      }
    }

    /** 위원 한 명이 업체 한 곳에 입력한 평가표. itemCount만큼만 입력한다. */
    const addEvaluation = (
      evaluatorIndex: number,
      vendorIndex: number,
      itemCount: number,
      submittedMinutesAgo: number | null,
      savedMinutesAgo: number,
    ): void => {
      const evaluationId = db.evaluations.length + 1
      const grades = SAMPLE_GRADES[vendorIndex][evaluatorIndex]
      const complete = itemCount >= qualLeaves.length
      db.evaluations.push({
        id: evaluationId,
        projectEvaluatorId: evaluatorIndex + 1,
        projectVendorId: vendorIndex + 1,
        status: submittedMinutesAgo === null ? 'DRAFT' : 'SUBMITTED',
        overallComment: complete ? OVERALL_COMMENTS[vendorIndex][evaluatorIndex] : null,
        savedAt: at(savedMinutesAgo),
        submittedAt: submittedMinutesAgo === null ? null : at(submittedMinutesAgo),
        submitCount: submittedMinutesAgo === null ? 0 : 1,
      })
      for (const [itemIndex, leaf] of qualLeaves.slice(0, itemCount).entries()) {
        const gradeLevelId = Number(grades[itemIndex])
        const grade = GRADE_LEVELS[gradeLevelId - 1]
        db.scores.push({
          id: db.scores.length + 1,
          evaluationId,
          criterionId: leaf.id,
          gradeLevelId,
          score: gradeToScore(leaf.maxScore ?? 0, grade.ratio),
          comment: null,
          updatedAt: at(savedMinutesAgo),
        })
      }
    }

    const submittedCount = scenario === 'ALL_SUBMITTED' ? 7 : 5
    for (let evaluatorIndex = 0; evaluatorIndex < submittedCount; evaluatorIndex += 1) {
      // 위원1이 가장 먼저(약 100분 전), 뒤 위원일수록 늦게 제출한 것으로 둔다.
      const submittedMinutesAgo = 100 - evaluatorIndex * 10
      signPledges(evaluatorIndex, 170 - evaluatorIndex * 3)
      for (let vendorIndex = 0; vendorIndex < SAMPLE_VENDORS.length; vendorIndex += 1) {
        addEvaluation(evaluatorIndex, vendorIndex, qualLeaves.length, submittedMinutesAgo, submittedMinutesAgo + 5)
      }
      db.projectEvaluators[evaluatorIndex].submittedAt = at(submittedMinutesAgo)
      db.lastSeen[String(evaluatorIndex + 1)] = at(submittedMinutesAgo)
      log(submittedMinutesAgo, evaluatorUserIds[evaluatorIndex], 'EVALUATION_SUBMIT', 'project_evaluators', evaluatorIndex + 1)
    }

    if (scenario === 'IN_PROGRESS') {
      // 위원6: 서약 후 가나정보기술은 모두 입력, 다라시스템즈는 5개 항목만 입력, 마바소프트는 미시작
      signPledges(5, 40)
      addEvaluation(5, 0, qualLeaves.length, null, 25)
      addEvaluation(5, 1, 5, null, 12)
      db.lastSeen['6'] = at(12)
      // 위원7: 서약도 하지 않았다.
    }
  }

  db.auditLogs.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  db.auditLogs.forEach((entry, index) => {
    entry.id = index + 1
  })

  db.seq = {
    departments: db.departments.length,
    users: db.users.length,
    vendors: db.vendors.length,
    projects: db.projects.length,
    criteria: db.criteria.length,
    gradeLevels: db.gradeLevels.length,
    priceFormulaTemplates: db.priceFormulaTemplates.length,
    projectVendors: db.projectVendors.length,
    proposals: db.proposals.length,
    projectEvaluators: db.projectEvaluators.length,
    pledgeTemplates: db.pledgeTemplates.length,
    pledges: db.pledges.length,
    evaluations: db.evaluations.length,
    scores: db.scores.length,
    quantScores: db.quantScores.length,
    auditLogs: db.auditLogs.length,
  }

  return { db, files }
}
