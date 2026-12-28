/**
 * 저장소 계층(추가만 되는 기록, 확정 결과 잠금), 로그인 세션과 계정, 자료 변경 알림, 샘플 자료.
 */
import { describe, expect, it } from 'vitest'
import { hashPassword, sha256Hex, sha256HexJs, utf8Bytes } from './crypto'
import { createMemoryFileStore } from './files'
import { createMockApi, demoAccounts, demoScenarios, seedDemoData } from './index'
import { regenerateSampleProposal } from './seed'
import { DB_KEY, StorageRuleError, createMemoryStorage, loadDb, mutateDb } from './store'
import type { Db } from './store'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1

describe('저장소 규칙', () => {
  it('접속·변경 기록은 추가만 할 수 있다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const count = browser.db().auditLogs.length
    expect(count).toBeGreaterThan(0)

    expect(() => mutateDb(browser.storage, (db) => db.auditLogs.pop())).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.auditLogs[0].actorName = '다른 사람'
      }),
    ).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.auditLogs = []
      }),
    ).toThrow(StorageRuleError)
    // 어긴 변경은 하나도 저장되지 않는다.
    expect(browser.db().auditLogs).toHaveLength(count)

    mutateDb(browser.storage, (db) => {
      db.auditLogs.push({ ...db.auditLogs[0], id: count + 1 })
    })
    expect(browser.db().auditLogs).toHaveLength(count + 1)
  })

  it('점수 변경이력과 가격 산식 변경 기록은 고치거나 지울 수 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval1')
    const view = await evaluator.getMyProject(PROJECT)
    const requested = await evaluator.createChangeRequest(view.evaluations[0].id, '등급을 잘못 골랐습니다.')
    await admin.approveChangeRequest(requested.request.id, '승인')
    await evaluator.saveOverallComment(PROJECT, view.evaluations[0].projectVendorId, '고친 의견')
    await evaluator.submit(PROJECT)
    const formula = (await admin.listPriceFormulaTemplates())[0].formula
    await admin.savePriceFormula(PROJECT, formula, '규정 확인')
    expect(browser.db().scoreChanges).toHaveLength(1)
    expect(browser.db().priceFormulaChanges).toHaveLength(1)

    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.scoreChanges[0].oldComment = '바꿔치기'
      }),
    ).toThrow(StorageRuleError)
    expect(() => mutateDb(browser.storage, (db) => db.scoreChanges.splice(0, 1))).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.priceFormulaChanges[0].reason = '다른 사유'
      }),
    ).toThrow(StorageRuleError)
    expect(() => mutateDb(browser.storage, (db) => db.priceFormulaChanges.shift())).toThrow(StorageRuleError)
    expect(browser.db().scoreChanges[0].oldComment).not.toBe('바꿔치기')
    expect(browser.db().priceFormulaChanges[0].reason).toBe('규정 확인')
  })

  it('확정 결과는 협상 진행 컬럼만 바꿀 수 있다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    await admin.confirmResults(PROJECT)

    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.resultItems[0].totalScore = 100
      }),
    ).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.resultItems[1].rank = 1
      }),
    ).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.resultItems[0].detail.evaluatorTotals[0].total = 70
      }),
    ).toThrow(StorageRuleError)
    expect(() => mutateDb(browser.storage, (db) => db.resultItems.pop())).toThrow(StorageRuleError)
    // 확정된 사업의 가격 산식도 바꿀 수 없다.
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.projects[0].priceFormula = null
      }),
    ).toThrow(StorageRuleError)

    mutateDb(browser.storage, (db) => {
      db.resultItems[0].negotiationStatus = 'IN_PROGRESS'
      db.resultItems[0].negotiationNote = '1차 협상 진행'
    })
    expect(browser.db().resultItems[0]).toMatchObject({ negotiationStatus: 'IN_PROGRESS', negotiationNote: '1차 협상 진행', totalScore: 89.44 })
    // 유효한 확정은 사업마다 1건뿐이다.
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.resultVersions.push({ ...db.resultVersions[0], id: 99, versionNo: 2 })
      }),
    ).toThrow(StorageRuleError)
  })

  it('확정 버전은 취소만 기록할 수 있고 확정 시점의 평가기준과 설정은 바꾸거나 지울 수 없다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    await admin.confirmResults(PROJECT)
    const before = browser.db().resultVersions
    const changes: ((db: Db) => void)[] = [
      (db) => (db.resultVersions[0].settingsSnapshot.criteria[1].maxScore = 1),
      (db) => (db.resultVersions[0].settingsSnapshot.settings.trimMode = 'NONE'),
      (db) => (db.resultVersions[0].evaluatorCount = 3),
      (db) => (db.resultVersions[0].confirmedAt = '2020-01-01T00:00:00.000Z'),
      (db) => db.resultVersions.pop(),
    ]
    for (const change of changes) {
      expect(() => mutateDb(browser.storage, change)).toThrow(StorageRuleError)
      expect(() => mutateDb(browser.storage, change)).toThrow('resultVersions:')
    }
    expect(browser.db().resultVersions).toEqual(before)

    await admin.cancelConfirm(PROJECT, '입찰가격 오기')
    expect(browser.db().resultVersions[0]).toMatchObject({ ...before[0], status: 'CANCELLED', cancelReason: '입찰가격 오기', cancelledBy: expect.anything(), cancelledAt: expect.any(String) })
  })

  it('제출된 평가의 점수와 개시 후의 평가기준은 저장소에서도 막는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const submitted = browser.db().evaluations.find((row) => row.status === 'SUBMITTED')!
    const draft = browser.db().evaluations.find((row) => row.status === 'DRAFT')!

    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.scores.find((row) => row.evaluationId === submitted.id)!.score = 1
      }),
    ).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.scores = db.scores.filter((row) => row.evaluationId !== submitted.id)
      }),
    ).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.criteria[1].maxScore = 20
      }),
    ).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.gradeLevels[0].ratio = 50
      }),
    ).toThrow(StorageRuleError)
    expect(() =>
      mutateDb(browser.storage, (db) => {
        db.projects[0].trimMode = 'NONE'
      }),
    ).toThrow(StorageRuleError)
    // 작성 중인 평가의 점수는 바꿀 수 있다.
    mutateDb(browser.storage, (db) => {
      db.scores.find((row) => row.evaluationId === draft.id)!.comment = '메모'
    })
    expect(browser.db().scores.find((row) => row.evaluationId === draft.id)?.comment).toBe('메모')
  })
})

describe('저장소의 CHECK와 UNIQUE 제약', () => {
  it('음수 점수, 정해지지 않은 선택값, 부서가 맞지 않는 관리자는 저장되지 않는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const before = browser.storage.getItem(DB_KEY)
    const draftScore = (db: Db) => db.scores.find((row) => db.evaluations.some((item) => item.id === row.evaluationId && item.status === 'DRAFT'))!
    const changes: [string, (db: Db) => void][] = [
      ['scores.score', (db) => (draftScore(db).score = -1)],
      ['quant_scores.score', (db) => (db.quantScores[0].score = -0.5)],
      ['quant_scores.score', (db) => (db.quantScores[0].score = Number.NaN)],
      ['manual_price_score', (db) => (db.projectVendors[0].manualPriceScore = -1)],
      ['users.role', (db) => ((db.users[0] as { role: string }).role = 'OWNER')],
      ['project_vendors.status', (db) => ((db.projectVendors[0] as { status: string }).status = 'GONE')],
      ['evaluations.status', (db) => ((db.evaluations.at(-1) as { status: string }).status = 'DONE')],
      ['users.department_id', (db) => (db.users.find((row) => row.role === 'DEPT_ADMIN')!.departmentId = null)],
      ['users.department_id', (db) => (db.users.find((row) => row.role === 'ADMIN')!.departmentId = 1)],
    ]
    for (const [column, change] of changes) {
      expect(() => mutateDb(browser.storage, change), column).toThrow(StorageRuleError)
      expect(() => mutateDb(browser.storage, change)).toThrow(column)
    }
    expect(browser.storage.getItem(DB_KEY)).toBe(before)
  })

  it('부서명, 사업자등록번호, 산식 이름, 서약 양식의 버전, 외부 인증 식별자는 겹칠 수 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const before = browser.storage.getItem(DB_KEY)
    const changes: [string, (db: Db) => void][] = [
      ['departments', (db) => (db.departments[0].name = db.departments[1].name)],
      ['vendors', (db) => (db.vendors[0].businessNo = db.vendors[1].businessNo)],
      ['price_formula_templates', (db) => (db.priceFormulaTemplates[0].name = db.priceFormulaTemplates[1].name)],
      ['pledge_templates', (db) => db.pledgeTemplates.push({ ...db.pledgeTemplates[0], id: 99, isActive: false })],
      ['users', (db) => db.users.slice(0, 2).forEach((row) => Object.assign(row, { authProvider: 'SSO', externalId: 'same' }))],
    ]
    for (const [table, change] of changes) {
      expect(() => mutateDb(browser.storage, change), table).toThrow(StorageRuleError)
      expect(() => mutateDb(browser.storage, change)).toThrow(`${table}:`)
    }
    expect(browser.storage.getItem(DB_KEY)).toBe(before)
    // 비어 있는 사업자등록번호는 여러 곳이어도 된다.
    mutateDb(browser.storage, (db) => db.vendors.forEach((row) => (row.businessNo = null)))
    expect(browser.db().vendors.map((row) => row.businessNo)).toEqual([null, null, null])
  })

  it('개시한 사업의 발주부서와 등급 점수 방식은 바꿀 수 없고, 확정 시점에 보관한 이름도 고칠 수 없다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    expect(() => mutateDb(browser.storage, (db) => (db.projects[0].departmentId = 1))).toThrow(StorageRuleError)
    expect(() => mutateDb(browser.storage, (db) => (db.projects[0].gradeInputMode = 'SCORE'))).toThrow(StorageRuleError)
    expect(() => mutateDb(browser.storage, (db) => (db.criteria[1].scoringMethod = 'DIRECT'))).toThrow(StorageRuleError)
    await (await browser.as('admin1')).confirmResults(PROJECT)
    expect(() => mutateDb(browser.storage, (db) => (db.resultExtras[0].vendors[0].vendorName = '바꿈'))).toThrow(StorageRuleError)
  })

  it('부서 소속 위원과 사업의 부서가 어긋나는 배정, 계정 변경, 발주부서 변경은 저장되지 않는다', async () => {
    const browser = await openBrowser('READY')
    // 샘플 사업(id 1)은 정보전산원(부서 2)의 사업이고, 평가위원1(userId 3)이 배정되어 있다.
    const before = browser.storage.getItem(DB_KEY)
    const user = (db: Db) => db.users.find((row) => row.id === 3)!
    const changes: ((db: Db) => void)[] = [
      (db) => (user(db).departmentId = 1),
      (db) => {
        db.projectEvaluators.find((row) => row.userId === 3)!.status = 'EXCLUDED'
        user(db).departmentId = 1
      },
      (db) => {
        user(db).departmentId = 2
        db.projects[0].departmentId = 1
      },
    ]
    for (const change of changes) {
      expect(() => mutateDb(browser.storage, change)).toThrow('project_evaluators: ')
      expect(browser.storage.getItem(DB_KEY)).toBe(before)
    }
    mutateDb(browser.storage, (db) => (user(db).departmentId = 2))
    expect(user(browser.db()).departmentId).toBe(2)
  })

  it('이전 형식(v1)의 자료는 읽지 않고 그대로 남겨 둔다', async () => {
    const storage = createMemoryStorage()
    const old = JSON.stringify({ schemaVersion: 1, users: [] })
    storage.setItem('evalone:db:v1', old)
    // 새 키에 옛 형식이 들어 있어도 읽지 않는다.
    storage.setItem(DB_KEY, old)
    expect(DB_KEY).toBe('evalone:db:v2')
    const api = createMockApi({ storage, sessionStorage: createMemoryStorage(), fileStore: createMemoryFileStore(), delayMs: false })
    expect(await api.me()).toBeNull()
    expect(loadDb(storage)).toMatchObject({ schemaVersion: 2, departments: [{ name: '총무처 구매팀' }, { name: '정보전산원' }] })
    expect(storage.getItem('evalone:db:v1')).toBe(old)
  })
})

describe('해시', () => {
  it('자바스크립트 SHA-256은 표준 값과 같고 WebCrypto 경로와 같은 값을 낸다', async () => {
    expect(sha256HexJs(utf8Bytes(''))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256HexJs(utf8Bytes('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    // 블록 경계(55, 56, 64바이트)와 한글
    for (const text of ['a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), '제안서 평가 관리 시스템'.repeat(20)]) {
      expect(await sha256Hex(text)).toBe(sha256HexJs(utf8Bytes(text)))
    }
    // 두 블록에 걸치는 표준 시험 값(56바이트)
    expect(sha256HexJs(utf8Bytes('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
    expect(await hashPassword('demo1234!', 'salt-a')).not.toBe(await hashPassword('demo1234!', 'salt-b'))
  })
})

describe('로그인과 계정', () => {
  it('탭마다 다른 사용자로 로그인하고, 로그아웃은 그 탭에만 적용된다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const adminTab = await browser.as('admin1')
    const evaluatorTab = await browser.as('eval2')
    expect(await adminTab.me()).toMatchObject({ loginId: 'admin1', name: '전체관리자1', role: 'ADMIN', evaluatorType: null, mustChangePassword: false })
    expect(await evaluatorTab.me()).toMatchObject({ loginId: 'eval2', name: '평가위원2', role: 'EVALUATOR', evaluatorType: 'INTERNAL' })

    await evaluatorTab.logout()
    expect(await evaluatorTab.me()).toBeNull()
    expect((await adminTab.me())?.loginId).toBe('admin1')
    const actions = (await adminTab.listAuditLogs()).map((row) => row.action)
    expect(actions.filter((action) => action === 'LOGIN')).toHaveLength(2)
    expect(actions).toContain('LOGOUT')
  })

  it('틀린 비밀번호와 정지된 계정은 같은 오류로 거부되고 실패가 기록된다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const tab = browser.tab()
    const wrong = await expectApiError(tab.login('eval1', 'wrong-password'), 'UNAUTHENTICATED')
    await expectApiError(tab.login('nobody', 'demo1234!'), 'UNAUTHENTICATED')
    expect(await tab.me()).toBeNull()

    const evaluatorTab = await browser.as('eval5')
    const user = (await admin.listUsers({ role: 'EVALUATOR' })).find((row) => row.loginId === 'eval5')!
    expect(user).not.toHaveProperty('passwordHash')
    await admin.setUserActive(user.id, false)
    const stopped = await expectApiError(tab.login('eval5', 'demo1234!'), 'UNAUTHENTICATED')
    expect(stopped.message).toBe(wrong.message)
    // 이미 로그인해 있던 탭도 더는 쓸 수 없다.
    expect(await evaluatorTab.me()).toBeNull()
    await expectApiError(evaluatorTab.listMyProjects(), 'UNAUTHENTICATED')
    await expectApiError(admin.setUserActive(1, false), 'CONFLICT')

    const fails = await admin.listAuditLogs({ action: 'LOGIN_FAIL' })
    expect(fails.map((row) => [row.actorId, row.actorName])).toEqual([
      [null, 'eval5'],
      [null, 'nobody'],
      [null, 'eval1'],
    ])
  })

  it('새 계정은 임시 비밀번호로 로그인해 비밀번호를 바꾼 뒤에야 쓸 수 있다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const input = { loginId: 'eval8', name: '평가위원8', role: 'EVALUATOR' as const, evaluatorType: 'EXTERNAL' as const, departmentId: null, affiliation: '△△대학교 통계학과', position: null, phone: null, email: null }
    await expectApiError(admin.createUser({ ...input, loginId: 'eval1' }), 'VALIDATION')
    await expectApiError(admin.createUser({ ...input, evaluatorType: null }), 'VALIDATION')
    const issued = await admin.createUser(input)
    expect(issued.user).toMatchObject({ loginId: 'eval8', mustChangePassword: true, isActive: true, authProvider: 'LOCAL' })
    expect(issued.tempPassword).toMatch(/^[A-Za-z][0-9][A-Za-z0-9]{8}$/)
    expect(JSON.stringify(browser.db().users)).not.toContain(issued.tempPassword)

    const tab = browser.tab()
    expect((await tab.login('eval8', issued.tempPassword)).mustChangePassword).toBe(true)
    // 비밀번호를 바꾸기 전에는 다른 기능을 쓸 수 없다.
    await expectApiError(tab.listMyProjects(), 'FORBIDDEN')
    await expectApiError(tab.changePassword('틀린 비밀번호', 'new-password-1'), 'VALIDATION')
    await expectApiError(tab.changePassword(issued.tempPassword, 'short'), 'VALIDATION')
    await expectApiError(tab.changePassword(issued.tempPassword, issued.tempPassword), 'VALIDATION')
    expect((await tab.changePassword(issued.tempPassword, 'new-password-1')).mustChangePassword).toBe(false)
    expect(await tab.listMyProjects()).toEqual([])
    await expectApiError(browser.tab().login('eval8', issued.tempPassword), 'UNAUTHENTICATED')

    // 비밀번호 초기화: 새 임시 비밀번호가 나오고 다시 바꾸게 된다.
    const reset = await admin.resetPassword(issued.user.id)
    expect(reset.tempPassword).not.toBe(issued.tempPassword)
    expect(reset.user.mustChangePassword).toBe(true)
    await expectApiError(browser.tab().login('eval8', 'new-password-1'), 'UNAUTHENTICATED')
    expect((await browser.tab().login('eval8', reset.tempPassword)).mustChangePassword).toBe(true)

    const updated = await admin.updateUser(issued.user.id, { name: '평가위원8', evaluatorType: 'INTERNAL', departmentId: null, affiliation: '통계학과', position: '교수', phone: null, email: null })
    expect(updated.user).toMatchObject({ evaluatorType: 'INTERNAL', position: '교수' })
    const actions = (await admin.listAuditLogs()).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['USER_CREATE', 'USER_UPDATE', 'PASSWORD_CHANGE', 'PASSWORD_RESET']))
  })

  it('서약서 양식은 새 버전을 추가하고 이전 버전을 남긴다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    await expectApiError(admin.createPledgeTemplateVersion('SECURITY', { title: '보안서약서', body: ' ' }), 'VALIDATION')
    const created = await admin.createPledgeTemplateVersion('SECURITY', { title: '보안서약서', body: '새 문안' })
    expect(created).toMatchObject({ version: 2, isActive: true })
    const templates = await admin.listPledgeTemplates()
    expect(templates.map((row) => [row.pledgeType, row.version, row.isActive])).toEqual([
      ['SECURITY', 2, true],
      ['SECURITY', 1, false],
      ['CONFLICT', 1, true],
    ])
    // 아직 서약하지 않은 위원은 새 문안을 본다. 이미 낸 서약은 낸 때의 문안을 가리킨다.
    const view = await (await browser.as('eval7')).getMyProject(PROJECT)
    expect(view.pledgeTemplates.find((row) => row.pledgeType === 'SECURITY')?.body).toBe('새 문안')
    expect(browser.db().pledges.every((pledge) => pledge.templateId <= 2)).toBe(true)
  })
})

describe('자료 변경 알림과 샘플 자료', () => {
  it('저장하면 같은 저장소를 보는 모든 탭에 알리고, 조회는 알리지 않는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval6')
    let adminSeen = 0
    let evaluatorSeen = 0
    const offAdmin = admin.onDataChanged(() => {
      adminSeen += 1
    })
    const offEvaluator = evaluator.onDataChanged(() => {
      evaluatorSeen += 1
    })

    await admin.getProgress(PROJECT)
    await admin.getResults(PROJECT)
    await evaluator.getMyProject(PROJECT)
    await evaluator.listMyProjects()
    expect([adminSeen, evaluatorSeen]).toEqual([0, 0])

    await evaluator.saveOverallComment(PROJECT, 2, '입력 중')
    expect([adminSeen, evaluatorSeen]).toEqual([1, 1])
    // 다른 탭이 저장한 내용은 다음 조회에서 바로 보인다.
    const row = (await admin.getProgress(PROJECT)).rows.find((item) => item.userName === '평가위원6')!
    expect(row.lastSeenAt).not.toBeNull()

    offAdmin()
    await admin.saveBidPrice(1, 471_000_000)
    expect([adminSeen, evaluatorSeen]).toEqual([1, 2])
    offEvaluator()
  })

  it('저장소가 비어 있으면 "평가 진행 중" 시나리오로 채운다', async () => {
    const storage = createMemoryStorage()
    const fileStore = createMemoryFileStore()
    expect(storage.getItem(DB_KEY)).toBeNull()
    const api = createMockApi({ storage, sessionStorage: createMemoryStorage(), fileStore, delayMs: false, createObjectUrl: () => 'blob:test' })
    expect(await api.me()).toBeNull()
    const db = loadDb(storage)
    expect(db.projects).toHaveLength(1)
    expect(db.projects[0]).toMatchObject({ code: '2027-001', name: '2027학년도 학사정보시스템 고도화 사업', status: 'OPEN', estimatedPrice: 500_000_000, budgetAmount: 550_000_000 })
    expect(db.evaluations.filter((row) => row.status === 'SUBMITTED')).toHaveLength(15)

    // 부서관리자 두 명 중 한 명(dept1)만 샘플 사업의 부서에 속한다. 평가위원7만 이메일이 없다.
    expect(db.projects[0].departmentId).toBe(db.users.find((row) => row.loginId === 'dept1')?.departmentId)
    expect(db.users.filter((row) => row.email === null).map((row) => row.loginId)).toEqual(['eval7'])
    expect(demoAccounts.map((account) => account.roleLabel).slice(0, 5)).toEqual([
      '전체관리자',
      '전체관리자',
      '부서관리자(정보전산원)',
      '부서관리자(총무처 구매팀)',
      '평가위원(내부)',
    ])
    // 시연 계정 11개가 모두 비밀번호 변경 없이 로그인된다.
    expect(demoAccounts.map((account) => account.loginId)).toEqual(['admin1', 'admin2', 'dept1', 'dept2', 'eval1', 'eval2', 'eval3', 'eval4', 'eval5', 'eval6', 'eval7'])
    for (const account of demoAccounts) {
      const session = await api.login(account.loginId, account.password)
      expect(session).toMatchObject({ name: account.name, mustChangePassword: false })
    }
    expect(JSON.stringify(db.users)).not.toContain('demo1234!')
    // 제안서 파일 본문은 파일 저장소에 있고 해시가 맞는다.
    for (const proposal of db.proposals) {
      const blob = await fileStore.get(proposal.storedName)
      expect(blob).not.toBeNull()
      expect(regenerateSampleProposal(proposal.storedName)).not.toBeNull()
    }
    expect(db.proposals.map((row) => [row.docType, row.evaluatorVisible])).toEqual([
      ['PROPOSAL', true],
      ['PRICE', false],
      ['PROPOSAL', true],
      ['PRICE', false],
      ['PROPOSAL', true],
      ['PRICE', false],
    ])
  })

  it('시나리오 3종은 설명한 상태 그대로 만들어진다', async () => {
    expect(demoScenarios.map((item) => [item.key, item.label])).toEqual([
      ['READY', '준비 완료'],
      ['IN_PROGRESS', '평가 진행 중'],
      ['ALL_SUBMITTED', '전원 제출'],
    ])
    const summary: Record<string, unknown> = {}
    for (const scenario of demoScenarios) {
      const storage = createMemoryStorage()
      await seedDemoData(scenario.key, { storage, fileStore: createMemoryFileStore(), now: () => new Date('2027-01-12T01:00:00.000Z') })
      const db = loadDb(storage)
      expect(db.users).toHaveLength(11)
      expect(db.departments.map((row) => row.name)).toEqual(['총무처 구매팀', '정보전산원'])
      expect(db.vendors.map((row) => row.name)).toEqual(['가나정보기술', '다라시스템즈', '마바소프트'])
      expect(db.projectVendors.map((row) => row.bidPrice)).toEqual([470_000_000, 432_000_000, 398_000_000])
      expect(db.projectEvaluators).toHaveLength(7)
      expect(db.quantScores).toHaveLength(6)
      expect(db.pledgeTemplates.map((row) => [row.pledgeType, row.version])).toEqual([
        ['SECURITY', 1],
        ['CONFLICT', 1],
      ])
      expect(db.priceFormulaTemplates.every((row) => row.isBuiltin)).toBe(true)
      summary[scenario.key] = {
        status: db.projects[0].status,
        pledges: db.pledges.length,
        submitted: db.evaluations.filter((row) => row.status === 'SUBMITTED').length,
        drafts: db.evaluations.filter((row) => row.status === 'DRAFT').length,
        scores: db.scores.length,
      }
    }
    expect(summary).toEqual({
      READY: { status: 'DRAFT', pledges: 0, submitted: 0, drafts: 0, scores: 0 },
      IN_PROGRESS: { status: 'OPEN', pledges: 12, submitted: 15, drafts: 2, scores: 15 * 8 + 8 + 5 },
      ALL_SUBMITTED: { status: 'OPEN', pledges: 14, submitted: 21, drafts: 0, scores: 21 * 8 },
    })
  })
})
