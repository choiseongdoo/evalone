/**
 * 프로토타입의 저장소 계층. 전체 자료를 localStorage의 한 키에 JSON으로 두고,
 * 저장할 때마다 docs/04-erd.md 4.4의 "DB에서 강제하는 규칙"을 검사한다(트리거와 UNIQUE 인덱스의 대역).
 *
 * 3단계에서는 이 파일 대신 SQLite의 제약과 트리거가 같은 일을 한다.
 */
import type {
  AuditLog,
  ChangeRequest,
  Criterion,
  Evaluation,
  GradeLevel,
  Id,
  IsoDateTime,
  Pledge,
  PledgeTemplate,
  PriceFormulaChange,
  PriceFormulaTemplate,
  Project,
  ProjectEvaluator,
  ProjectVendor,
  Proposal,
  QuantScore,
  ResultItem,
  ResultVersion,
  Score,
  ScoreChange,
  User,
  Vendor,
} from '../domain/types'

/** localStorage, sessionStorage와 모양이 같은 최소 인터페이스. 테스트에서는 메모리 구현을 넣는다. */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export function createMemoryStorage(): KeyValueStore {
  const map = new Map<string, string>()
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, String(value))
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
}

/** 전체 자료를 담는 localStorage 키 */
export const DB_KEY = 'evalone:db:v1'
/** 로그인 세션을 담는 sessionStorage 키(탭마다 따로) */
export const SESSION_KEY = 'evalone:session:v1'

/**
 * users 행. 비밀번호는 솔트를 넣은 SHA-256 해시로 둔다.
 * 프로토타입 한정이다. 실제 시스템은 서버에서 argon2id를 쓴다(docs/04-erd.md users.password_hash).
 */
export interface UserRow extends User {
  passwordHash: string | null
  passwordSalt: string | null
}

/** 변경 요청을 승인한 시점의 평가 내용. 다시 제출할 때 이 값과 견주어 변경이력을 만든다. */
export interface ReopenSnapshot {
  changeRequestId: Id
  overallComment: string | null
  scores: {
    criterionId: Id
    gradeLevelId: Id | null
    gradeLabel: string | null
    score: number
    comment: string | null
  }[]
}

/** 확정 버전에 함께 보관하는 집계표 머리 정보(배점 합계, 제외 적용 여부, 안내 문구) */
export interface ResultExtra {
  resultVersionId: Id
  qualMax: number
  quantMax: number
  techMax: number
  priceMax: number
  trimApplied: boolean
  notices: string[]
}

export interface Db {
  schemaVersion: 1
  /** 테이블별로 마지막에 쓴 id */
  seq: Record<string, number>
  users: UserRow[]
  vendors: Vendor[]
  projects: Project[]
  criteria: Criterion[]
  gradeLevels: GradeLevel[]
  priceFormulaTemplates: PriceFormulaTemplate[]
  priceFormulaChanges: PriceFormulaChange[]
  projectVendors: ProjectVendor[]
  proposals: Proposal[]
  projectEvaluators: ProjectEvaluator[]
  pledgeTemplates: PledgeTemplate[]
  pledges: Pledge[]
  evaluations: Evaluation[]
  scores: Score[]
  quantScores: QuantScore[]
  changeRequests: ChangeRequest[]
  scoreChanges: ScoreChange[]
  resultVersions: ResultVersion[]
  resultItems: ResultItem[]
  auditLogs: AuditLog[]
  // 아래는 ERD에 없는 프로토타입 보조 자료다.
  reopenSnapshots: ReopenSnapshot[]
  resultExtras: ResultExtra[]
  /** 평가위원(projectEvaluatorId)의 마지막 접속 시각 */
  lastSeen: Record<string, IsoDateTime>
}

export function emptyDb(): Db {
  return {
    schemaVersion: 1,
    seq: {},
    users: [],
    vendors: [],
    projects: [],
    criteria: [],
    gradeLevels: [],
    priceFormulaTemplates: [],
    priceFormulaChanges: [],
    projectVendors: [],
    proposals: [],
    projectEvaluators: [],
    pledgeTemplates: [],
    pledges: [],
    evaluations: [],
    scores: [],
    quantScores: [],
    changeRequests: [],
    scoreChanges: [],
    resultVersions: [],
    resultItems: [],
    auditLogs: [],
    reopenSnapshots: [],
    resultExtras: [],
    lastSeen: {},
  }
}

/** 새 행의 id. 테이블마다 1부터 차례로 매기고, 지운 행의 id는 다시 쓰지 않는다. */
export function nextId(db: Db, table: string): Id {
  const next = (db.seq[table] ?? 0) + 1
  db.seq[table] = next
  return next
}

/** 저장된 문자열을 읽는다. 비어 있거나 읽을 수 없으면 null */
export function parseDb(raw: string | null): Db | null {
  if (raw === null || raw === '') return null
  try {
    const parsed = JSON.parse(raw) as Partial<Db> | null
    if (parsed === null || typeof parsed !== 'object' || parsed.schemaVersion !== 1) return null
    // 빠진 테이블이 있어도 읽을 수 있게 빈 값으로 채운다.
    return { ...emptyDb(), ...parsed } as Db
  } catch {
    return null
  }
}

/** 저장소 규칙(DB 제약)을 어겼을 때. 이 오류가 나면 API 구현에 결함이 있는 것이다. */
export class StorageRuleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageRuleError'
  }
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string | number): Map<string | number, T[]> {
  const map = new Map<string | number, T[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const list = map.get(key)
    if (list) list.push(row)
    else map.set(key, [row])
  }
  return map
}

function assertUnique<T>(rows: T[], keyOf: (row: T) => string | null, message: string): void {
  const seen = new Set<string>()
  for (const row of rows) {
    const key = keyOf(row)
    if (key === null) continue
    if (seen.has(key)) throw new StorageRuleError(`${message} (${key})`)
    seen.add(key)
  }
}

const APPEND_ONLY_TABLES = ['scoreChanges', 'priceFormulaChanges', 'auditLogs'] as const

const SETTING_KEYS = [
  'totalScore',
  'scoringMethod',
  'commentRequired',
  'trimMode',
  'decimalPlaces',
  'roundingMode',
  'tieBreakRule',
  'negotiationThresholdRate',
] as const

/**
 * 저장 직전에 부른다. prev는 저장되어 있던 자료, next는 저장하려는 자료다.
 * docs/04-erd.md 4.4의 규칙을 하나라도 어기면 StorageRuleError를 던지고 저장하지 않는다.
 */
export function assertStorageRules(prev: Db, next: Db): void {
  // 1. 변경이력, 가격 산식 변경 기록, 접속·변경 기록은 추가만 할 수 있다.
  for (const table of APPEND_ONLY_TABLES) {
    const before: unknown[] = prev[table]
    const after: unknown[] = next[table]
    if (after.length < before.length || !same(before, after.slice(0, before.length))) {
      throw new StorageRuleError(`${table}: 기록은 추가만 할 수 있습니다. 수정하거나 삭제할 수 없습니다.`)
    }
  }

  // 2. 확정 결과는 협상 진행 컬럼(negotiationStatus, negotiationNote)만 바꿀 수 있다.
  const nextItems = new Map(next.resultItems.map((item) => [item.id, item]))
  for (const item of prev.resultItems) {
    const after = nextItems.get(item.id)
    if (after === undefined) throw new StorageRuleError('resultItems: 확정 결과는 삭제할 수 없습니다.')
    const strip = (row: ResultItem) => ({ ...row, negotiationStatus: null, negotiationNote: null })
    if (!same(strip(item), strip(after))) {
      throw new StorageRuleError('resultItems: 확정 결과의 점수와 순위는 바꿀 수 없습니다. 협상 진행 상태와 비고만 바꿀 수 있습니다.')
    }
  }

  // 3. 제출된 평가의 점수와 종합의견은 바꿀 수 없다(재평가는 승인으로 REOPENED가 된 뒤에만).
  const prevScores = groupBy(prev.scores, (score) => score.evaluationId)
  const nextScores = groupBy(next.scores, (score) => score.evaluationId)
  const nextEvaluations = new Map(next.evaluations.map((evaluation) => [evaluation.id, evaluation]))
  for (const evaluation of prev.evaluations) {
    if (evaluation.status !== 'SUBMITTED') continue
    const after = nextEvaluations.get(evaluation.id)
    if (after === undefined) throw new StorageRuleError('evaluations: 제출된 평가는 삭제할 수 없습니다.')
    if (
      !same(prevScores.get(evaluation.id) ?? [], nextScores.get(evaluation.id) ?? []) ||
      evaluation.overallComment !== after.overallComment
    ) {
      throw new StorageRuleError('scores: 제출된 평가의 점수와 의견은 바꿀 수 없습니다.')
    }
  }

  // 4. 평가 개시 후에는 평가항목, 평가등급, 집계 설정을 바꿀 수 없다.
  // 5. 확정된 사업의 가격 산식은 바꿀 수 없다.
  const nextProjects = new Map(next.projects.map((project) => [project.id, project]))
  for (const project of prev.projects) {
    if (project.status === 'DRAFT') continue
    const after = nextProjects.get(project.id)
    if (after === undefined) throw new StorageRuleError('projects: 평가가 시작된 사업은 삭제할 수 없습니다.')
    const ofProject = <T extends { projectId: Id }>(rows: T[]) => rows.filter((row) => row.projectId === project.id)
    if (
      !same(ofProject(prev.criteria), ofProject(next.criteria)) ||
      !same(ofProject(prev.gradeLevels), ofProject(next.gradeLevels)) ||
      SETTING_KEYS.some((key) => project[key] !== after[key])
    ) {
      throw new StorageRuleError('criteria: 평가 개시 후에는 평가항목, 평가등급, 집계 방식을 바꿀 수 없습니다.')
    }
    if (project.status === 'CONFIRMED' && !same(project.priceFormula, after.priceFormula)) {
      throw new StorageRuleError('projects: 확정된 사업의 가격 산식은 바꿀 수 없습니다.')
    }
  }

  // 6. UNIQUE 제약
  assertUnique(next.users, (user) => user.loginId.toLowerCase(), 'users: 로그인 아이디가 겹칩니다.')
  assertUnique(next.projects, (project) => project.code, 'projects: 사업번호가 겹칩니다.')
  assertUnique(
    next.projectVendors,
    (row) => `${row.projectId}:${row.vendorId}`,
    'project_vendors: 같은 업체를 한 사업에 두 번 넣을 수 없습니다.',
  )
  assertUnique(
    next.projectEvaluators,
    (row) => `${row.projectId}:${row.userId}`,
    'project_evaluators: 같은 위원을 한 사업에 두 번 배정할 수 없습니다.',
  )
  assertUnique(
    next.evaluations,
    (row) => `${row.projectEvaluatorId}:${row.projectVendorId}`,
    'evaluations: 위원 1명이 업체 1곳에 평가표를 두 장 가질 수 없습니다.',
  )
  assertUnique(
    next.scores,
    (row) => `${row.evaluationId}:${row.criterionId}`,
    'scores: 한 평가표의 같은 항목에 점수가 두 개일 수 없습니다.',
  )
  assertUnique(
    next.quantScores,
    (row) => `${row.projectVendorId}:${row.criterionId}`,
    'quant_scores: 같은 업체의 같은 항목에 정량점수가 두 개일 수 없습니다.',
  )
  assertUnique(
    next.resultVersions,
    (row) => (row.status === 'CONFIRMED' ? String(row.projectId) : null),
    'result_versions: 한 사업에 유효한 확정은 1건이어야 합니다.',
  )
  assertUnique(
    next.resultVersions,
    (row) => `${row.projectId}:${row.versionNo}`,
    'result_versions: 확정 버전 번호가 겹칩니다.',
  )
  assertUnique(
    next.changeRequests,
    (row) => (row.status === 'REQUESTED' || row.status === 'APPROVED' ? String(row.evaluationId) : null),
    'change_requests: 한 평가에 진행 중인 변경 요청은 1건이어야 합니다.',
  )
  assertUnique(
    next.pledges,
    (row) => (row.voidedAt === null ? `${row.projectEvaluatorId}:${row.pledgeType}` : null),
    'pledges: 위원 한 명에 종류별 유효한 서약은 1건이어야 합니다.',
  )
}

// ---------------------------------------------------------------------------
// 자료 변경 알림
// ---------------------------------------------------------------------------

type Listener = () => void

/** 같은 저장소를 쓰는 API 인스턴스끼리 변경을 알린다(같은 탭 안). 다른 탭은 storage 이벤트로 안다. */
const listenersByStorage = new WeakMap<KeyValueStore, Set<Listener>>()

function listenersOf(storage: KeyValueStore): Set<Listener> {
  let set = listenersByStorage.get(storage)
  if (set === undefined) {
    set = new Set()
    listenersByStorage.set(storage, set)
  }
  return set
}

export function subscribeLocalChanges(storage: KeyValueStore, listener: Listener): () => void {
  const set = listenersOf(storage)
  set.add(listener)
  return () => {
    set.delete(listener)
  }
}

export function emitLocalChange(storage: KeyValueStore): void {
  for (const listener of Array.from(listenersOf(storage))) {
    try {
      listener()
    } catch (error) {
      console.error(error)
    }
  }
}

// ---------------------------------------------------------------------------
// 읽기와 쓰기
// ---------------------------------------------------------------------------

/** 저장된 자료를 읽는다. 호출마다 다시 읽으므로 다른 탭이 바꾼 내용이 보인다. */
export function loadDb(storage: KeyValueStore): Db {
  return parseDb(storage.getItem(DB_KEY)) ?? emptyDb()
}

export function hasDb(storage: KeyValueStore): boolean {
  return parseDb(storage.getItem(DB_KEY)) !== null
}

/**
 * 읽기, 고치기, 규칙 검사, 저장을 한 번에 한다(트랜잭션의 대역).
 * fn이 오류를 던지거나 규칙을 어기면 아무것도 저장하지 않는다.
 * silent면 같은 탭의 화면에 변경을 알리지 않는다(마지막 접속 시각처럼 화면을 다시 그릴 필요가 없는 변경).
 */
export function mutateDb<T>(storage: KeyValueStore, fn: (db: Db) => T, options: { silent?: boolean } = {}): T {
  const raw = storage.getItem(DB_KEY)
  const prev = parseDb(raw) ?? emptyDb()
  const next = parseDb(raw) ?? emptyDb()
  const result = fn(next)
  assertStorageRules(prev, next)
  saveRaw(storage, next)
  if (!options.silent) emitLocalChange(storage)
  return result
}

function saveRaw(storage: KeyValueStore, db: Db): void {
  try {
    storage.setItem(DB_KEY, JSON.stringify(db))
  } catch (error) {
    console.error(error)
    throw new Error('브라우저 저장 공간이 부족하거나 저장이 막혀 있어 저장하지 못했습니다. 시연 자료를 초기화한 뒤 다시 시도하세요.')
  }
}

/** 전체 자료를 통째로 바꿔 넣는다. 시연 자료 초기화에만 쓴다(규칙 검사를 하지 않는다). */
export function replaceDb(storage: KeyValueStore, db: Db): void {
  saveRaw(storage, db)
  emitLocalChange(storage)
}
