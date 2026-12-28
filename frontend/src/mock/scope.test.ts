/**
 * 부서관리자의 접근 범위. 계약의 모든 메서드를 분류표에 올리고 자동으로 돌며 확인한다.
 * 계약에 메서드를 더하고 이 표에 올리지 않으면 첫 테스트가 실패하므로, 범위 검사를 빠뜨린 채 넘어갈 수 없다.
 *
 * 샘플 사업(id 1)은 정보전산원(부서 2)의 사업이다. dept1은 정보전산원, dept2는 총무처 구매팀(부서 1)의 부서관리자다.
 */
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/contract'
import type { Api } from '../api/contract'
import { BUILTIN_PRICE_FORMULAS } from '../domain/priceFormula'
import { DB_KEY, mutateDb } from './store'
import { expectApiError, openBrowser } from './testkit'
import type { TestBrowser } from './testkit'

type Method = keyof Api

/** 다른 부서의 자료를 가리키는 id 묶음 */
interface Ids {
  project: number
  projectVendor: number
  projectEvaluator: number
  proposal: number
  evaluation: number
  changeRequest: number
  resultVersion: number
  resultItem: number
  /** 다른 부서에 속한 평가위원 */
  user: number
}

const MISSING: Ids = {
  project: 9999,
  projectVendor: 9999,
  projectEvaluator: 9999,
  proposal: 9999,
  evaluation: 9999,
  changeRequest: 9999,
  resultVersion: 9999,
  resultItem: 9999,
  user: 9999,
}

const BASIC = {
  code: '2027-900',
  name: '이름',
  departmentId: 1,
  description: null,
  budgetAmount: null,
  estimatedPrice: null,
  evalAt: null,
  evalPlace: null,
}
const USER = { name: '이름', evaluatorType: 'INTERNAL', departmentId: 1, affiliation: null, position: null, phone: null, email: null }
const VENDOR = { name: '차카솔루션', businessNo: null, ceoName: null, contactName: null, contactPhone: null, contactEmail: null }
const SETTINGS = {
  totalScore: 100,
  commentRequired: true,
  trimMode: 'NONE',
  decimalPlaces: 2,
  roundingMode: 'ROUND',
  tieBreakRule: 'NONE',
  negotiationThresholdRate: null,
}
const FORMULA = BUILTIN_PRICE_FORMULAS[0].formula

/** 사업이나 사업에 딸린 자료, 다른 부서의 위원을 가리키는 메서드. 다른 부서의 것이면 모두 NOT_FOUND */
const SCOPED: [Method, (ids: Ids, ownProject: number) => unknown[]][] = [
  ['updateUser', (ids) => [ids.user, USER]],
  ['resetPassword', (ids) => [ids.user]],
  ['setUserActive', (ids) => [ids.user, false]],
  ['getProject', (ids) => [ids.project]],
  ['updateProject', (ids) => [ids.project, BASIC, '사유']],
  ['getCriteria', (ids) => [ids.project]],
  ['saveCriteria', (ids) => [ids.project, []]],
  ['saveGradeLevels', (ids) => [ids.project, { mode: 'RATIO', levels: [], scores: [] }]],
  ['saveSettings', (ids) => [ids.project, SETTINGS]],
  ['savePriceFormula', (ids) => [ids.project, FORMULA, '사유']],
  ['listPriceFormulaChanges', (ids) => [ids.project]],
  ['copyCriteriaFrom', (ids, own) => [ids.project, own]],
  // 내 사업으로 다른 부서 사업의 기준을 복사해 오는 것도 막는다.
  ['copyCriteriaFrom', (ids, own) => [own, ids.project]],
  ['checkOpen', (ids) => [ids.project]],
  ['openProject', (ids) => [ids.project]],
  ['cancelOpen', (ids) => [ids.project]],
  ['listProjectVendors', (ids) => [ids.project]],
  ['addProjectVendor', (ids) => [ids.project, 1]],
  ['removeProjectVendor', (ids) => [ids.projectVendor]],
  ['reorderProjectVendors', (ids) => [ids.project, [3, 2, 1]]],
  ['excludeProjectVendor', (ids) => [ids.projectVendor, '사유']],
  ['restoreProjectVendor', (ids) => [ids.projectVendor]],
  ['uploadProposal', (ids) => [ids.projectVendor, new File(['본문'], '제안서.txt', { type: 'text/plain' }), 'PROPOSAL', true]],
  ['deleteProposal', (ids) => [ids.proposal]],
  ['setProposalVisibility', (ids) => [ids.proposal, false]],
  ['openProposal', (ids) => [ids.proposal]],
  ['listProjectEvaluators', (ids) => [ids.project]],
  ['assignEvaluator', (ids) => [ids.project, 3]],
  // 내 사업에 다른 부서의 위원을 배정하는 것도 막는다.
  ['assignEvaluator', (ids, own) => [own, ids.user]],
  ['unassignEvaluator', (ids) => [ids.projectEvaluator]],
  ['excludeEvaluator', (ids) => [ids.projectEvaluator, '사유']],
  ['restoreEvaluator', (ids) => [ids.projectEvaluator]],
  ['resetPledges', (ids) => [ids.projectEvaluator]],
  [
    'sendEvaluatorMail',
    (ids) => [ids.project, { projectEvaluatorIds: [ids.projectEvaluator], subject: '제목', body: '본문', appBaseUrl: 'https://eval.example.com' }],
  ],
  ['listEvaluatorMails', (ids) => [ids.project]],
  ['getBaseScores', (ids) => [ids.project]],
  ['saveQuantScore', (ids) => [ids.projectVendor, 13, { score: 1, basis: null }]],
  ['saveBidPrice', (ids) => [ids.projectVendor, 1000]],
  ['saveManualPriceScore', (ids) => [ids.projectVendor, { score: 1, basis: null }]],
  ['getProgress', (ids) => [ids.project]],
  ['getResults', (ids) => [ids.project]],
  ['getResultVersion', (ids) => [ids.resultVersion]],
  ['getEvaluationSheet', (ids) => [ids.evaluation]],
  ['confirmResults', (ids) => [ids.project]],
  ['cancelConfirm', (ids) => [ids.project, '사유']],
  ['updateNegotiation', (ids) => [ids.resultItem, { status: 'IN_PROGRESS', note: null }]],
  ['listChangeRequests', (ids) => [{ projectId: ids.project }]],
  ['createChangeRequest', (ids) => [ids.evaluation, '사유']],
  ['approveChangeRequest', (ids) => [ids.changeRequest, '의견']],
  ['rejectChangeRequest', (ids) => [ids.changeRequest, '의견']],
  ['getEvaluationSheets', (ids) => [ids.project]],
  ['getReportData', (ids) => [ids.project]],
  ['logExport', (ids) => [ids.project, 'TALLY', 'PDF']],
]

/** 전체관리자만 쓰는 메서드 */
const SYSTEM_ONLY: [Method, unknown[]][] = [
  ['createDepartment', [{ name: '도서관' }]],
  ['updateDepartment', [1, { name: '총무처', isActive: true }]],
  ['updateVendor', [1, VENDOR]],
  ['createPledgeTemplateVersion', ['SECURITY', { title: '제목', body: '본문' }]],
  ['listAuditLogs', []],
  ['logAuditExport', []],
]

/** 사업을 가리키지 않아 부서관리자도 쓰는 메서드. 응답에 다른 부서의 것이 섞이지 않는지는 아래에서 따로 본다. */
const COMMON: [Method, unknown[]][] = [
  ['listDepartments', []],
  ['listUsers', []],
  ['createUser', [{ ...USER, loginId: 'newone', role: 'EVALUATOR' }]],
  ['listVendors', []],
  ['createVendor', [VENDOR]],
  ['listPledgeTemplates', []],
  ['listPriceFormulaTemplates', []],
  ['savePriceFormulaTemplate', [{ name: '새 산식', formula: FORMULA }]],
  ['deletePriceFormulaTemplate', [3]],
  ['listProjects', []],
  ['createProject', [BASIC]],
  ['getDashboard', []],
]

/** 관리자와 평가위원이 함께 쓰는 메서드 */
const SHARED: Method[] = ['openProposal', 'listChangeRequests', 'createChangeRequest', 'logExport']

const EVALUATOR_ONLY: [Method, unknown[]][] = [
  ['listMyProjects', []],
  ['getMyProject', [1]],
  ['signPledge', [1, 'SECURITY', { templateId: 1, signerName: '이름' }]],
  ['saveScore', [1, 1, 2, { gradeLevelId: 1 }]],
  ['saveOverallComment', [1, 1, '의견']],
  ['checkSubmit', [1]],
  ['submit', [1]],
]

const NO_ROLE: Method[] = ['login', 'logout', 'me', 'changePassword', 'onDataChanged']

function call(api: Api, method: Method, args: unknown[]): Promise<unknown> {
  return (api[method] as unknown as (...values: unknown[]) => Promise<unknown>)(...args)
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    return 'OK'
  } catch (error) {
    if (error instanceof ApiError) return error.code
    throw error
  }
}

const raw = (browser: TestBrowser): string => browser.storage.getItem(DB_KEY) ?? ''

/**
 * 샘플 사업(정보전산원)이 확정까지 끝났고 변경 요청 1건이 대기 중이며, 총무처 구매팀은 자기 사업 1건을 준비 중인 상태.
 * 정보전산원 소속 위원 1명과 dept1이 만든 산식도 하나 있다.
 */
async function openScoped() {
  const browser = await openBrowser('ALL_SUBMITTED')
  const admin = await browser.as('admin1')
  const dept1 = await browser.as('dept1')
  const dept2 = await browser.as('dept2')
  const issued = await dept1.createUser({
    loginId: 'inner1',
    name: '전산원위원',
    role: 'EVALUATOR',
    evaluatorType: 'INTERNAL',
    departmentId: 2,
    affiliation: null,
    position: null,
    phone: null,
    email: null,
  })
  const own = await dept2.createProject({ ...BASIC, code: '2027-100', name: '총무처 자체 사업' })
  const confirmed = await dept1.confirmResults(1)
  const evaluator = await browser.as('eval1')
  const evaluationId = (await evaluator.getMyProject(1)).evaluations[0].id
  const request = await evaluator.createChangeRequest(evaluationId, '다시 보고 싶습니다.')
  const ids: Ids = {
    project: 1,
    projectVendor: 1,
    projectEvaluator: 1,
    proposal: 1,
    evaluation: evaluationId,
    changeRequest: request.request.id,
    resultVersion: confirmed.confirmed!.version.id,
    resultItem: confirmed.confirmed!.items[0].id,
    user: issued.user.id,
  }
  return { browser, admin, dept1, dept2, evaluator, ids, ownProject: own.id }
}

describe('부서관리자의 접근 범위', () => {
  it('계약의 모든 메서드가 분류표에 있다', async () => {
    const browser = await openBrowser('READY')
    const listed = [...SCOPED, ...SYSTEM_ONLY, ...COMMON, ...EVALUATOR_ONLY].map(([method]) => method)
    const expected = new Set<string>([...listed, ...NO_ROLE])
    expect(Object.keys(browser.tab()).sort()).toEqual([...expected].sort())
  })

  it('다른 부서의 자료는 없는 것과 똑같은 오류로 거부되고 저장된 자료가 바뀌지 않는다', async () => {
    const { browser, dept2, ids, ownProject } = await openScoped()
    const before = raw(browser)
    for (const [method, argsOf] of SCOPED) {
      const denied = await expectApiError(call(dept2, method, argsOf(ids, ownProject)), 'NOT_FOUND').catch((error: Error) => {
        throw new Error(`${method}: ${error.message}`)
      })
      const missing = await expectApiError(call(dept2, method, argsOf(MISSING, ownProject)), 'NOT_FOUND')
      expect([method, denied.message, denied.details]).toEqual([method, missing.message, missing.details])
      expect(raw(browser) === before, `${method}이(가) 자료를 바꿨다`).toBe(true)
    }
  })

  it('같은 호출이 그 부서의 관리자와 전체관리자에게는 막히지 않는다', async () => {
    const { browser, admin, dept1, ids } = await openScoped()
    // dept1의 준비 상태 사업 하나를 "내 사업" 자리에 쓴다.
    const own = await dept1.createProject({ ...BASIC, departmentId: 2, code: '2027-200' })
    const before = raw(browser)
    for (const api of [dept1, admin]) {
      for (const [method, argsOf] of SCOPED) {
        const code = await codeOf(call(api, method, argsOf(ids, own.id)))
        // 상태나 입력값 때문에 거부될 수는 있지만(확정된 사업 등) 권한이나 없는 자료로 거부되지는 않는다.
        // updateProject는 부서관리자가 발주부서를 바꾸려 한 것이므로 확정 잠금(CONFLICT)이 먼저 걸린다.
        expect([method, ['OK', 'CONFLICT', 'VALIDATION', 'CHECK_FAILED'].includes(code) ? 'allowed' : code]).toEqual([method, 'allowed'])
        browser.storage.setItem(DB_KEY, before)
      }
    }
  })

  it('전체관리자 전용 기능은 부서관리자에게 거부되고 자료가 바뀌지 않는다', async () => {
    const { browser, admin, dept1, dept2 } = await openScoped()
    const before = raw(browser)
    for (const [method, args] of SYSTEM_ONLY) {
      for (const api of [dept1, dept2]) {
        const error = await expectApiError(call(api, method, args), 'FORBIDDEN')
        expect(error.message).toContain('전체관리자')
      }
      expect(raw(browser)).toBe(before)
      expect([method, await codeOf(call(admin, method, args))]).toEqual([method, 'OK'])
      browser.storage.setItem(DB_KEY, before)
    }
  })

  it('관리자용 기능은 평가위원에게 FORBIDDEN, 로그인하지 않으면 UNAUTHENTICATED이고, 평가위원용 기능은 관리자에게 FORBIDDEN이다', async () => {
    const { browser, admin, dept1, evaluator, ids, ownProject } = await openScoped()
    const anonymous = browser.tab()
    const before = raw(browser)
    const adminCalls: [Method, unknown[]][] = [
      ...SCOPED.map(([method, argsOf]): [Method, unknown[]] => [method, argsOf(ids, ownProject)]),
      ...SYSTEM_ONLY,
      ...COMMON,
    ]
    for (const [method, args] of [...adminCalls, ...EVALUATOR_ONLY]) {
      expect([method, await codeOf(call(anonymous, method, args))]).toEqual([method, 'UNAUTHENTICATED'])
    }
    for (const [method, args] of adminCalls) {
      if (SHARED.includes(method)) continue
      expect([method, await codeOf(call(evaluator, method, args))]).toEqual([method, 'FORBIDDEN'])
    }
    for (const [method, args] of EVALUATOR_ONLY) {
      for (const api of [admin, dept1]) expect([method, await codeOf(call(api, method, args))]).toEqual([method, 'FORBIDDEN'])
    }
    expect(raw(browser)).toBe(before)
  })

  it('목록, 대시보드, 변경 요청, 이름 조회에 다른 부서의 것이 섞이지 않는다', async () => {
    const { browser, admin, dept1, dept2, ownProject } = await openScoped()
    const secrets = ['학사정보시스템', '2027-001', '전산원위원', '전체관리자', '부서관리자1', '다시 보고 싶습니다']
    const responses = [
      await dept2.listProjects(),
      await dept2.getDashboard(),
      await dept2.listChangeRequests(),
      await dept2.listChangeRequests({ status: 'REQUESTED' }),
      await dept2.listUsers(),
      await dept2.listUsers({ role: 'ADMIN' }),
      await dept2.listUsers({ role: 'DEPT_ADMIN' }),
      await dept2.getProject(ownProject),
    ]
    const text = JSON.stringify(responses)
    for (const secret of secrets) expect(text).not.toContain(secret)

    expect((await dept2.listProjects()).map((row) => row.project.id)).toEqual([ownProject])
    const dashboard = await dept2.getDashboard()
    expect(dashboard.projects.map((row) => row.project.id)).toEqual([ownProject])
    expect(dashboard.pendingRequests).toEqual([])
    expect(dashboard.recentLogs.map((row) => [row.action, row.projectId])).toEqual([['PROJECT_CREATE', ownProject]])
    // 부서관리자에게 보이는 계정은 공용 위원 7명과 자기 부서 위원뿐이다.
    expect((await dept2.listUsers()).map((row) => row.loginId)).toEqual(['eval1', 'eval2', 'eval3', 'eval4', 'eval5', 'eval6', 'eval7'])
    expect((await dept1.listUsers()).map((row) => row.loginId)).toContain('inner1')

    // 정보전산원의 부서관리자에게는 같은 조회에 샘플 사업이 나온다.
    expect((await dept1.listProjects()).map((row) => [row.project.id, row.departmentName])).toEqual([[1, '정보전산원']])
    const mine = await dept1.getDashboard()
    expect(mine.pendingRequests).toHaveLength(1)
    expect(mine.recentLogs.length).toBeGreaterThan(5)
    expect(mine.recentLogs.every((row) => row.projectId === 1 && row.before === null && row.after === null)).toBe(true)
    expect(await dept1.listChangeRequests({ projectId: 1 })).toHaveLength(1)
    // 전체관리자는 모두 본다.
    expect((await admin.listProjects()).map((row) => row.departmentName)).toEqual(['총무처 구매팀', '정보전산원'])
    expect(await admin.listUsers()).toHaveLength(12)
    expect(browser.db().projects).toHaveLength(2)
  })

  it('부서관리자는 자기 부서의 사업만 등록하고, 발주부서를 바꿀 수 없으며, 남의 사업번호와 겹쳐도 그 사실을 알 수 없다', async () => {
    const { browser, admin, dept2, ownProject } = await openScoped()
    await expectApiError(dept2.createProject({ ...BASIC, departmentId: 2 }), 'FORBIDDEN')
    await expectApiError(dept2.createProject({ ...BASIC, departmentId: 77 }), 'FORBIDDEN')
    const own = (await dept2.getProject(ownProject)).project
    await expectApiError(dept2.updateProject(ownProject, { ...own, departmentId: 2 }), 'FORBIDDEN')
    expect(await dept2.updateProject(ownProject, { ...own, name: '고친 이름' })).toMatchObject({ name: '고친 이름', departmentId: 1 })

    // 자기 사업의 번호와 겹칠 때나 다른 부서 사업의 번호와 겹칠 때나 문장이 같다.
    const other = await expectApiError(dept2.createProject({ ...BASIC, code: '2027-001' }), 'VALIDATION')
    const mine = await expectApiError(dept2.createProject({ ...BASIC, code: '2027-100' }), 'VALIDATION')
    expect(other.message.replace('2027-001', '')).toBe(mine.message.replace('2027-100', ''))
    expect(other.message).not.toMatch(/이미|다른 부서/)

    // 전체관리자는 준비 상태에서 부서를 바꿀 수 있고, 바꾸면 보이는 사람도 바뀐다.
    await expectApiError(admin.updateProject(ownProject, { ...own, departmentId: 77 }), 'VALIDATION')
    await admin.updateProject(ownProject, { ...own, departmentId: 2 })
    expect(await dept2.listProjects()).toEqual([])
    await expectApiError(dept2.getProject(ownProject), 'NOT_FOUND')
    expect(await (await browser.as('dept1')).listProjects()).toHaveLength(2)
  })
})

describe('부서, 계정, 공용 자료의 권한', () => {
  const NEW_USER = { loginId: 'newone', name: '새 사람', evaluatorType: 'INTERNAL' as const, affiliation: null, position: null, phone: null, email: null }

  it('전체관리자가 부서와 부서관리자를 등록하고, 그 부서관리자는 자기 부서의 사업을 처음부터 끝까지 관리한다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    await expectApiError(admin.createDepartment({ name: '  ' }), 'VALIDATION')
    await expectApiError(admin.createDepartment({ name: '정보전산원' }), 'VALIDATION')
    const library = await admin.createDepartment({ name: '도서관' })
    expect((await admin.listDepartments()).map((row) => row.name)).toEqual(['도서관', '정보전산원', '총무처 구매팀'])

    await expectApiError(admin.createUser({ ...NEW_USER, role: 'DEPT_ADMIN', departmentId: null }), 'VALIDATION')
    await expectApiError(admin.createUser({ ...NEW_USER, role: 'DEPT_ADMIN', departmentId: 77 }), 'VALIDATION')
    const issued = await admin.createUser({ ...NEW_USER, role: 'DEPT_ADMIN', departmentId: library.id })
    expect(issued.user).toMatchObject({ role: 'DEPT_ADMIN', departmentId: library.id, evaluatorType: null })
    // 전체관리자 계정에는 부서를 두지 않는다.
    const system = await admin.createUser({ ...NEW_USER, loginId: 'admin3', role: 'ADMIN', departmentId: library.id })
    expect(system.user.departmentId).toBeNull()

    const manager = browser.tab()
    await manager.login('newone', issued.tempPassword)
    const session = await manager.changePassword(issued.tempPassword, 'new-password-1')
    expect(session).toMatchObject({ role: 'DEPT_ADMIN', departmentId: library.id, departmentName: '도서관' })
    expect(await manager.me()).toEqual(session)
    expect(await manager.listProjects()).toEqual([])
    const project = await manager.createProject({ ...BASIC, departmentId: library.id })
    await manager.addProjectVendor(project.id, 1)
    // 공용 위원은 배정할 수 있다. 관리자 계정은 없는 계정과 같다.
    await manager.assignEvaluator(project.id, 3)
    const denied = await expectApiError(manager.assignEvaluator(project.id, 2), 'NOT_FOUND')
    expect(denied.message).toBe((await expectApiError(manager.assignEvaluator(project.id, 9999), 'NOT_FOUND')).message)
    expect((await manager.getProject(project.id)).evaluatorCount).toBe(1)

    // 사용하지 않는 부서는 새로 고를 수 없지만 기존 사업과 계정은 그대로 쓴다.
    await expectApiError(admin.updateDepartment(library.id, { name: '정보전산원', isActive: true }), 'VALIDATION')
    await expectApiError(admin.updateDepartment(77, { name: '없는 부서', isActive: true }), 'NOT_FOUND')
    await admin.updateDepartment(library.id, { name: '중앙도서관', isActive: false })
    await expectApiError(admin.createProject({ ...BASIC, code: '2027-901', departmentId: library.id }), 'VALIDATION')
    await expectApiError(admin.createUser({ ...NEW_USER, loginId: 'newtwo', role: 'EVALUATOR', departmentId: library.id }), 'VALIDATION')
    // 그 부서의 부서관리자도 새 계정을 만들 수 없다.
    const stopped = await expectApiError(manager.createUser({ ...NEW_USER, loginId: 'newtwo', role: 'EVALUATOR', departmentId: null }), 'VALIDATION')
    expect(stopped.message).toContain('중앙도서관')
    expect(stopped.message).toContain('전체관리자')
    expect(browser.db().users.some((row) => row.loginId === 'newtwo')).toBe(false)
    expect(await manager.updateProject(project.id, { ...project, name: '열람실 개선' })).toMatchObject({ name: '열람실 개선' })
    expect((await manager.me())?.departmentName).toBe('중앙도서관')
    const actions = (await admin.listAuditLogs()).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['DEPARTMENT_CREATE', 'DEPARTMENT_UPDATE']))
  })

  it('부서관리자는 자기 부서의 평가위원만 등록·수정하고, 공용 위원은 고칠 수 없다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const dept1 = await browser.as('dept1')
    const dept2 = await browser.as('dept2')
    for (const role of ['ADMIN', 'DEPT_ADMIN'] as const) {
      await expectApiError(dept1.createUser({ ...NEW_USER, role, departmentId: 2 }), 'FORBIDDEN')
    }
    // 다른 부서나 공용으로 적어 보내도 자기 부서의 위원이 된다.
    const mine = (await dept1.createUser({ ...NEW_USER, role: 'EVALUATOR', departmentId: 1 })).user
    expect(mine.departmentId).toBe(2)
    const kept = await dept1.updateUser(mine.id, { ...NEW_USER, name: '고친 이름', departmentId: null })
    expect(kept.user).toMatchObject({ name: '고친 이름', departmentId: 2 })
    expect((await dept1.resetPassword(mine.id)).user.mustChangePassword).toBe(true)
    expect((await dept1.setUserActive(mine.id, false)).isActive).toBe(false)

    const before = raw(browser)
    // 공용 위원(eval1)은 목록에 보이므로 "권한 없음", 관리자 계정은 "없음"이다.
    for (const [userId, code] of [[3, 'FORBIDDEN'], [1, 'NOT_FOUND'], [11, 'NOT_FOUND']] as const) {
      await expectApiError(dept1.updateUser(userId, { ...NEW_USER, departmentId: 2 }), code)
      await expectApiError(dept1.resetPassword(userId), code)
      await expectApiError(dept1.setUserActive(userId, false), code)
    }
    await expectApiError(dept2.updateUser(mine.id, { ...NEW_USER, departmentId: 1 }), 'NOT_FOUND')
    expect(raw(browser)).toBe(before)

    // 전체관리자는 위원을 공용으로 돌릴 수 있다. 그러면 다른 부서에도 보인다.
    await admin.updateUser(mine.id, { ...NEW_USER, departmentId: null })
    expect((await dept2.listUsers()).map((row) => row.loginId)).toContain('newone')
    // 메일을 보낼 주소이므로 형식이 틀리면 저장하지 않는다.
    await expectApiError(admin.updateUser(mine.id, { ...NEW_USER, departmentId: null, email: 'a@example.com, b@example.com' }), 'VALIDATION')
  })

  it('부서관리자는 업체를 등록하고, 산식은 본인이 만든 것만 고치거나 지운다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const dept1 = await browser.as('dept1')
    const dept2 = await browser.as('dept2')
    const vendor = await dept1.createVendor({ ...VENDOR, businessNo: '000-00-00099' })
    await expectApiError(dept1.updateVendor(vendor.id, VENDOR), 'FORBIDDEN')
    expect((await dept2.listVendors()).map((row) => row.name)).toContain('차카솔루션')

    const mine = await dept1.savePriceFormulaTemplate({ name: '전산원 산식', formula: FORMULA })
    await expectApiError(dept2.savePriceFormulaTemplate({ id: mine.id, name: '남의 산식', formula: FORMULA }), 'FORBIDDEN')
    await expectApiError(dept2.deletePriceFormulaTemplate(mine.id), 'FORBIDDEN')
    expect((await dept1.savePriceFormulaTemplate({ id: mine.id, name: '전산원 산식 2', formula: FORMULA })).name).toBe('전산원 산식 2')
    await dept1.deletePriceFormulaTemplate(mine.id)
    const byAdmin = await admin.savePriceFormulaTemplate({ name: '공통 산식', formula: FORMULA })
    await expectApiError(dept1.deletePriceFormulaTemplate(byAdmin.id), 'FORBIDDEN')
    expect((await dept1.listPledgeTemplates()).map((row) => row.createdByName)).toEqual(['전체관리자1', '전체관리자1'])
  })

  it('부서관리자가 등록한 변경 요청은 본인이 승인할 수 없고 전체관리자가 처리한다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const dept1 = await browser.as('dept1')
    const requested = await dept1.createChangeRequest(1, '위원이 정정을 요청함.')
    await expectApiError(dept1.approveChangeRequest(requested.request.id, '직접 승인'), 'FORBIDDEN')
    const approved = await (await browser.as('admin1')).approveChangeRequest(requested.request.id, '확인함.')
    expect(approved).toMatchObject({ requestedByName: '부서관리자1', reviewedByName: '전체관리자1', request: { status: 'APPROVED' } })
  })
})

describe('부서 소속 위원은 그 부서의 사업에만 배정된다', () => {
  const PERSON = { name: '총무처위원', evaluatorType: 'INTERNAL' as const, affiliation: null, position: null, phone: null, email: null }

  /** 총무처 구매팀(부서 1) 소속 위원 1명과, 정보전산원(부서 2)의 준비 중인 사업(id 1) */
  async function openWithForeigner() {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const dept2 = await browser.as('dept2')
    const { user } = await dept2.createUser({ ...PERSON, loginId: 'inner2', role: 'EVALUATOR', departmentId: 1 })
    return { browser, admin, dept2, user }
  }

  it('전체관리자도 다른 부서 소속 위원은 배정할 수 없고, 공용으로 바꾸면 배정할 수 있다', async () => {
    const { browser, admin, dept2, user } = await openWithForeigner()
    const before = raw(browser)
    const denied = await expectApiError(admin.assignEvaluator(1, user.id), 'VALIDATION')
    for (const text of ['총무처위원', '총무처 구매팀', '정보전산원', '공용']) expect(denied.message).toContain(text)
    expect(raw(browser)).toBe(before)

    await admin.updateUser(user.id, { ...PERSON, departmentId: null })
    const assigned = await admin.assignEvaluator(1, user.id)
    expect(assigned.user.departmentId).toBeNull()
    // 배정된 뒤에는 원래 부서의 관리자가 비밀번호를 초기화해 그 위원으로 들어갈 수 없다.
    await expectApiError(dept2.resetPassword(user.id), 'FORBIDDEN')
  })

  it('다른 부서 사업의 배정 기록이 있는 위원은 그 부서 소속으로 바꿀 수 없다. 제외된 배정도 같다', async () => {
    const { browser, admin, dept2, user } = await openWithForeigner()
    await admin.updateUser(user.id, { ...PERSON, departmentId: null })
    const { projectEvaluator } = await admin.assignEvaluator(1, user.id)
    const denied = await expectApiError(admin.updateUser(user.id, { ...PERSON, departmentId: 1 }), 'CONFLICT')
    for (const text of ['총무처위원', '학사정보시스템', '정보전산원', '공용']) expect(denied.message).toContain(text)
    await admin.excludeEvaluator(projectEvaluator.id, '불참')
    await expectApiError(admin.updateUser(user.id, { ...PERSON, departmentId: 1 }), 'CONFLICT')
    expect(browser.db().users.find((row) => row.id === user.id)?.departmentId).toBeNull()
    // 공용인 채로 다른 값을 고치는 것과, 배정된 사업의 부서 소속으로 바꾸는 것은 된다. 다시 공용으로 돌릴 수도 있다.
    expect((await admin.updateUser(user.id, { ...PERSON, name: '고친 이름', departmentId: null })).user.name).toBe('고친 이름')
    expect((await admin.updateUser(user.id, { ...PERSON, departmentId: 2 })).user.departmentId).toBe(2)
    expect((await admin.updateUser(user.id, { ...PERSON, departmentId: null })).user.departmentId).toBeNull()

    // 배정을 취소하면 기록이 없으므로 바꿀 수 있다.
    await admin.unassignEvaluator(projectEvaluator.id)
    expect((await admin.updateUser(user.id, { ...PERSON, departmentId: 1 })).user.departmentId).toBe(1)
    expect((await dept2.resetPassword(user.id)).user.id).toBe(user.id)
  })

  it('새 부서에서 쓸 수 없는 위원이 배정되어 있으면 발주부서를 바꿀 수 없다', async () => {
    const { browser, admin, dept2, user } = await openWithForeigner()
    const own = await dept2.createProject({ ...BASIC, code: '2027-100', name: '총무처 자체 사업' })
    await dept2.assignEvaluator(own.id, 3)
    const { projectEvaluator } = await dept2.assignEvaluator(own.id, user.id)
    await dept2.excludeEvaluator(projectEvaluator.id, '불참')
    const denied = await expectApiError(admin.updateProject(own.id, { ...own, departmentId: 2 }), 'CONFLICT')
    for (const text of ['총무처위원', '총무처 구매팀', '공용']) expect(denied.message).toContain(text)
    // 공용 위원은 어느 부서에서나 쓰므로 걸리지 않는다.
    expect(denied.message).not.toContain('평가위원1')
    expect(browser.db().projects.find((row) => row.id === own.id)?.departmentId).toBe(1)
    expect((await admin.updateProject(own.id, { ...own, name: '고친 이름' })).name).toBe('고친 이름')

    await admin.updateUser(user.id, { ...PERSON, departmentId: null })
    expect((await admin.updateProject(own.id, { ...own, departmentId: 2 })).departmentId).toBe(2)
  })
})

describe('위원의 관리 부서가 바뀌면 이전 비밀번호와 로그인을 쓸 수 없다', () => {
  const PERSON = { name: '옮길위원', evaluatorType: 'INTERNAL' as const, affiliation: null, position: null, phone: null, email: null }
  const PASSWORD = 'known-to-dept2'

  /** 부서 1의 관리자가 자기 위원으로 먼저 로그인해 비밀번호를 정하고, 그 탭을 열어 둔다. */
  async function openWithKnownPassword() {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const dept2 = await browser.as('dept2')
    const issued = await dept2.createUser({ ...PERSON, loginId: 'mover', role: 'EVALUATOR', departmentId: 1 })
    const oldTab = browser.tab()
    await oldTab.login('mover', issued.tempPassword)
    await oldTab.changePassword(issued.tempPassword, PASSWORD)
    expect(await oldTab.listMyProjects()).toEqual([])
    return { browser, admin, dept2, id: issued.user.id, oldTab }
  }

  it.each([
    ['부서에서 다른 부서로', 1, 2],
    ['부서에서 공용으로', 1, null],
    ['공용에서 부서로', null, 2],
  ])('%s 바꾸면 새 임시 비밀번호가 나오고 열린 로그인이 끊긴다', async (_, from, to) => {
    const { browser, admin, id, oldTab } = await openWithKnownPassword()
    if (from === null) {
      mutateDb(browser.storage, (db) => {
        db.users.find((row) => row.id === id)!.departmentId = null
      })
      expect(await oldTab.me()).not.toBeNull()
    }
    const moved = await admin.updateUser(id, { ...PERSON, departmentId: to })
    expect(moved.user).toMatchObject({ departmentId: to, mustChangePassword: true })
    expect(moved.tempPassword).toMatch(/^[A-Za-z][0-9][A-Za-z0-9]{8}$/)
    expect(moved.user).not.toHaveProperty('passwordHash')
    expect(JSON.stringify(browser.db())).not.toContain(moved.tempPassword)

    await expectApiError(browser.tab().login('mover', PASSWORD), 'UNAUTHENTICATED')
    expect(await oldTab.me()).toBeNull()
    await expectApiError(oldTab.listMyProjects(), 'UNAUTHENTICATED')

    const tab = browser.tab()
    expect((await tab.login('mover', moved.tempPassword!)).mustChangePassword).toBe(true)
    await expectApiError(tab.listMyProjects(), 'FORBIDDEN')
    await tab.changePassword(moved.tempPassword!, 'chosen-by-owner')
    expect(await tab.listMyProjects()).toEqual([])
    // 본인이 새 비밀번호를 정한 뒤에도 옛 로그인은 되살아나지 않는다.
    expect(await oldTab.me()).toBeNull()
    const actions = (await admin.listAuditLogs()).filter((row) => row.entityId === id && row.actorName === '전체관리자1').map((row) => row.action)
    expect(actions.sort()).toEqual(['PASSWORD_RESET', 'USER_UPDATE'])
  })

  it('정지된 위원도 옮기면 옛 비밀번호가 무효가 되어, 정지를 풀어도 쓸 수 없다', async () => {
    const { browser, admin, id, oldTab } = await openWithKnownPassword()
    await admin.setUserActive(id, false)
    await admin.updateUser(id, { ...PERSON, departmentId: null })
    await admin.setUserActive(id, true)
    await expectApiError(browser.tab().login('mover', PASSWORD), 'UNAUTHENTICATED')
    expect(await oldTab.me()).toBeNull()
  })

  it('관리 부서가 그대로거나 저장이 거부되면 비밀번호와 로그인은 그대로다', async () => {
    const { browser, admin, dept2, id, oldTab } = await openWithKnownPassword()
    expect(await admin.updateUser(id, { ...PERSON, name: '고친 이름', departmentId: 1 })).toMatchObject({ user: { name: '고친 이름' }, tempPassword: null })
    // 부서관리자가 보낸 부서는 쓰지 않으므로 바뀐 것이 아니다.
    expect((await dept2.updateUser(id, { ...PERSON, departmentId: null })).tempPassword).toBeNull()
    await expectApiError(admin.updateUser(id, { ...PERSON, name: '', departmentId: 2 }), 'VALIDATION')
    expect((await oldTab.me())?.mustChangePassword).toBe(false)
    expect((await browser.tab().login('mover', PASSWORD)).loginId).toBe('mover')
  })

  it('부서관리자의 소속 부서를 바꾸는 것은 비밀번호와 로그인을 건드리지 않는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const manager = await browser.as('dept2')
    const { id } = (await manager.me())!
    const moved = await admin.updateUser(id, { ...PERSON, evaluatorType: null, departmentId: 2 })
    expect(moved).toMatchObject({ user: { departmentId: 2, mustChangePassword: false }, tempPassword: null })
    expect(await manager.me()).toMatchObject({ departmentId: 2 })
  })

  it('통합인증(SSO) 위원은 비밀번호가 없으므로 부서만 바뀐다', async () => {
    const { browser, admin, id } = await openWithKnownPassword()
    mutateDb(browser.storage, (db) => {
      Object.assign(db.users.find((row) => row.id === id)!, { authProvider: 'SSO', externalId: 'sso-mover', passwordHash: null, passwordSalt: null })
    })
    const moved = await admin.updateUser(id, { ...PERSON, departmentId: null })
    expect(moved).toMatchObject({ user: { departmentId: null, mustChangePassword: false }, tempPassword: null })
    expect(browser.db().users.find((row) => row.id === id)?.passwordHash).toBeNull()
  })

  it('비밀번호를 초기화하거나 본인이 바꾸면 옛 비밀번호로 연 다른 로그인이 끊긴다', async () => {
    const { browser, admin, id, oldTab } = await openWithKnownPassword()
    const mine = browser.tab()
    await mine.login('mover', PASSWORD)
    await mine.changePassword(PASSWORD, 'changed-by-owner')
    expect((await mine.me())?.loginId).toBe('mover')
    expect(await oldTab.me()).toBeNull()

    const reset = await admin.resetPassword(id)
    expect(await mine.me()).toBeNull()
    const next = browser.tab()
    await next.login('mover', reset.tempPassword)
    await next.changePassword(reset.tempPassword, 'chosen-after-reset')
    for (const tab of [oldTab, mine]) await expectApiError(tab.listMyProjects(), 'UNAUTHENTICATED')
  })

  it('비밀번호 변경을 저장하지 못하면 비밀번호도 로그인도 그대로다', async () => {
    const { browser, oldTab } = await openWithKnownPassword()
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    const full = vi.spyOn(browser.storage, 'setItem').mockImplementation(() => {
      throw new Error('저장 공간 부족')
    })
    await expect(oldTab.changePassword(PASSWORD, 'never-saved-1')).rejects.toThrow()
    full.mockRestore()
    silent.mockRestore()
    expect((await oldTab.me())?.loginId).toBe('mover')
    expect((await browser.tab().login('mover', PASSWORD)).loginId).toBe('mover')
  })

  it('비밀번호를 확인하는 사이에 비밀번호가 바뀌면 로그인되지 않는다', async () => {
    const { browser, id } = await openWithKnownPassword()
    const tab = browser.tab()
    // 로그인이 입력한 비밀번호의 해시를 계산하는 동안, 저장된 비밀번호가 바뀐 상황을 만든다.
    const digest = crypto.subtle.digest.bind(crypto.subtle)
    const spy = vi.spyOn(crypto.subtle, 'digest').mockImplementationOnce((...args) => {
      mutateDb(browser.storage, (db) => {
        Object.assign(db.users.find((row) => row.id === id)!, { passwordHash: 'other', passwordSalt: 'other' })
      })
      return digest(...args)
    })
    try {
      await expectApiError(tab.login('mover', PASSWORD), 'UNAUTHENTICATED')
      expect(spy).toHaveBeenCalledTimes(1)
      expect(await tab.me()).toBeNull()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('접근권한과 인증 계층(AGENTS.md 5장 6, 8번)', () => {
  it('배정되지 않은 평가위원은 사업과 제안서에 접근할 수 없고, 사업이 있는지도 알 수 없다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const issued = await admin.createUser({
      loginId: 'outsider',
      name: '배정 안 된 위원',
      role: 'EVALUATOR',
      evaluatorType: 'EXTERNAL',
      departmentId: null,
      affiliation: null,
      position: null,
      phone: null,
      email: null,
    })
    const outsider = browser.tab()
    await outsider.login('outsider', issued.tempPassword)
    await outsider.changePassword(issued.tempPassword, 'new-password-1')
    const before = raw(browser)

    const publicProposal = browser.db().proposals.find((row) => row.evaluatorVisible)!
    const denied = await expectApiError(outsider.openProposal(publicProposal.id), 'FORBIDDEN')
    expect(denied.message).toBe((await expectApiError(outsider.openProposal(9999), 'FORBIDDEN')).message)
    expect(await outsider.listMyProjects()).toEqual([])
    for (const method of ['getMyProject', 'checkSubmit', 'submit'] as const) {
      const real = await expectApiError(outsider[method](1), 'NOT_FOUND')
      expect(real.message).toBe((await expectApiError(outsider[method](9999), 'NOT_FOUND')).message)
    }
    const exported = await expectApiError(outsider.logExport(1, 'EVALUATION_SHEET', 'PDF'), 'NOT_FOUND')
    expect(exported.message).toBe((await expectApiError(outsider.logExport(9999, 'EVALUATION_SHEET', 'PDF'), 'NOT_FOUND')).message)
    // 개인정보가 든 대장도 볼 수 없다.
    await expectApiError(outsider.listUsers(), 'FORBIDDEN')
    await expectApiError(outsider.listVendors(), 'FORBIDDEN')
    expect(raw(browser)).toBe(before)
  })

  it('업무 기능은 로그인 방식에 의존하지 않는다: 통합인증 계정으로도 똑같이 동작한다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval6')
    const local = await evaluator.getMyProject(1)
    // 통합인증으로 바뀐 계정: 비밀번호가 없고 외부 식별자가 있다. 세션은 인증 계층이 만든 것을 그대로 쓴다.
    mutateDb(browser.storage, (db) => {
      const user = db.users.find((row) => row.loginId === 'eval6')!
      Object.assign(user, { authProvider: 'SSO', externalId: 'sso-0006', passwordHash: null, passwordSalt: null })
    })
    expect(await evaluator.getMyProject(1)).toEqual(local)
    expect((await evaluator.me())?.loginId).toBe('eval6')
    const saved = await evaluator.saveScore(1, 2, local.criteria.find((row) => row.name === '투입 인력')!.id, { gradeLevelId: 1 })
    expect(saved.evaluations[1].scores).toHaveLength(6)
    await expectApiError(evaluator.getResults(1), 'FORBIDDEN')
    // 비밀번호를 쓰는 기능만 막힌다.
    await expectApiError(browser.tab().login('eval6', 'demo1234!'), 'UNAUTHENTICATED')
    await expectApiError(evaluator.changePassword('demo1234!', 'new-password-1'), 'CONFLICT')
    await expectApiError((await browser.as('admin1')).resetPassword(8), 'CONFLICT')
  })
})
