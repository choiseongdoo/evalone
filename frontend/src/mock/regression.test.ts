/** 검토에서 찾은 결함이 다시 생기지 않는지 본다. */
import { describe, expect, it } from 'vitest'
import { leafCriteria } from '../domain/scoring'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1
const SECURITY = { templateId: 1, signerName: '평가위원1' }
const CONFLICT = { templateId: 2, signerName: '평가위원1', hasConflict: false }

describe('항목 기준 제외의 정밀도', () => {
  it('버림이어도 정성점수가 0.01점 낮아지지 않는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const { priceFormula: _formula, gradeInputMode: _mode, ...settings } = (await admin.getProject(PROJECT)).project
    await admin.saveSettings(PROJECT, { ...settings, trimMode: 'CRITERION', roundingMode: 'FLOOR' })
    await admin.excludeEvaluator(6, '불참')
    await admin.excludeEvaluator(7, '불참')
    await admin.openProject(PROJECT)
    // 10점 항목 6개: 위원1 수, 위원2 우, 위원3~5 미. 5점 항목 2개: 전원 우
    for (const [index, grade] of [1, 2, 3, 3, 3].entries()) {
      const evaluator = await browser.as(`eval${index + 1}`)
      const signerName = `평가위원${index + 1}`
      await evaluator.signPledge(PROJECT, 'SECURITY', { ...SECURITY, signerName })
      const view = await evaluator.signPledge(PROJECT, 'CONFLICT', { ...CONFLICT, signerName })
      for (const vendor of view.vendors) {
        for (const leaf of leafCriteria(view.criteria)) {
          await evaluator.saveScore(PROJECT, vendor.projectVendorId, leaf.id, { gradeLevelId: leaf.maxScore === 10 ? grade : 2 })
        }
        await evaluator.saveOverallComment(PROJECT, vendor.projectVendorId, '의견')
      }
      await evaluator.submit(PROJECT)
    }
    // 25/3 × 6 + 4.5 × 2 = 59
    const { aggregate } = await admin.getResults(PROJECT)
    expect(aggregate.vendors.map((row) => row.qualScore)).toEqual([59, 59, 59])
    expect(aggregate.vendors[0].techScore).toBe(68.5)
  })
})

describe('제외된 위원에게 내려보내는 것', () => {
  it('변경 요청에 담긴 업체명과 평가항목명도 내려보내지 않고, 복구하면 다시 보인다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval1')
    // 승인하고 다시 제출한 요청(항목별 변경 내역이 있다) 1건
    const own = await evaluator.getMyProject(PROJECT)
    const { request } = await evaluator.createChangeRequest(own.evaluations[0].id, '점수를 잘못 골랐습니다.')
    await admin.approveChangeRequest(request.id, '확인함')
    const leaf = leafCriteria(own.criteria)[0]
    const grade = own.evaluations[0].scores.find((row) => row.criterionId === leaf.id)!.gradeLevelId === 1 ? 2 : 1
    await evaluator.saveScore(PROJECT, own.evaluations[0].projectVendorId, leaf.id, { gradeLevelId: grade })
    await evaluator.submit(PROJECT)
    const before = await evaluator.listChangeRequests()
    expect(before[0]).toMatchObject({ vendorName: 'A업체', changes: [{ criterionName: leaf.name }] })

    await admin.excludeEvaluator(1, '이해충돌 확인')
    const view = await evaluator.getMyProject(PROJECT)
    expect(view).toMatchObject({ step: 'EXCLUDED', vendors: [], criteria: [], evaluations: [], changeRequests: [] })
    for (const filter of [undefined, { projectId: PROJECT }, { status: 'COMPLETED' as const }]) {
      expect(await evaluator.listChangeRequests(filter)).toEqual([])
    }
    expect(JSON.stringify([view, await evaluator.listMyProjects()])).not.toMatch(new RegExp(`가나정보기술|A업체|${leaf.name}`))
    // 관리자가 보는 이력은 그대로다.
    expect(await admin.listChangeRequests({ projectId: PROJECT })).toHaveLength(1)

    await admin.restoreEvaluator(1)
    expect(await evaluator.listChangeRequests()).toEqual(before)
    expect((await evaluator.getMyProject(PROJECT)).changeRequests).toEqual(before)
  })
})

describe('필수 종합의견과 평가 단계', () => {
  it('점수를 다 넣어도 필수 종합의견이 비어 있으면 입력을 마친 업체로 세지 않는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval6')
    let view = await evaluator.getMyProject(PROJECT)
    for (const vendor of view.vendors.slice(1)) {
      for (const leaf of leafCriteria(view.criteria)) {
        view = await evaluator.saveScore(PROJECT, vendor.projectVendorId, leaf.id, { gradeLevelId: 1 })
      }
    }
    // 종합의견은 첫 업체에만 있다.
    const card = async () => (await evaluator.listMyProjects())[0]
    expect(view.step).toBe('EVALUATE')
    expect(await card()).toMatchObject({ step: 'EVALUATE', vendorCount: 3, completedVendorCount: 1 })
    // 관리자의 진행현황은 입력한 항목 수를 세므로 종합의견과 상관없다.
    const cells = (await admin.getProgress(PROJECT)).rows.find((row) => row.userName === '평가위원6')!.cells
    expect(cells.map((cell) => [cell.state, cell.filled, cell.total])).toEqual([['DRAFT', 8, 8], ['DRAFT', 8, 8], ['DRAFT', 8, 8]])

    await evaluator.saveOverallComment(PROJECT, 2, '의견')
    expect(await card()).toMatchObject({ step: 'EVALUATE', completedVendorCount: 2 })
    expect((await evaluator.saveOverallComment(PROJECT, 3, '의견')).step).toBe('REVIEW')
    expect(await card()).toMatchObject({ step: 'REVIEW', completedVendorCount: 3 })
    // 의견을 지우면 다시 평가 단계다.
    expect((await evaluator.saveOverallComment(PROJECT, 3, ' ')).step).toBe('EVALUATE')
  })
})

describe('확정 보고서는 확정 시점의 이름으로 나온다', () => {
  it('확정한 뒤 업체, 위원, 부서, 관리자의 이름을 고쳐도 보고서와 평가표가 바뀌지 않는다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const admin2 = await browser.as('admin2')
    await admin.savePriceFormula(PROJECT, (await admin.listPriceFormulaTemplates())[0].formula, '규정 확인')
    await admin.confirmResults(PROJECT)
    const report = await admin.getReportData(PROJECT)
    const sheets = await admin.getEvaluationSheets(PROJECT)
    expect(report).toMatchObject({ departmentName: '정보전산원', confirmed: { confirmedByName: '전체관리자1' } })

    const rename = { evaluatorType: 'EXTERNAL' as const, departmentId: null, affiliation: '바뀐 소속', position: null, phone: null, email: null }
    await admin2.updateVendor(1, { name: '바뀐 상호', businessNo: null, ceoName: null, contactName: null, contactPhone: null, contactEmail: null })
    await admin2.updateUser(3, { ...rename, name: '바뀐 위원' })
    await admin2.updateUser(1, { ...rename, name: '바뀐 관리자' })
    await admin2.updateDepartment(2, { name: '바뀐 부서', isActive: true })

    expect(await admin.getReportData(PROJECT)).toEqual(report)
    expect(await admin.getEvaluationSheets(PROJECT)).toEqual(sheets)
    expect(await admin.getEvaluationSheet(sheets[0].evaluation.id)).toEqual(sheets[0])
    expect(report.priceFormulaChanges[0].changedByName).toBe('전체관리자1')
    expect(JSON.stringify([report, sheets])).toContain('가나정보기술')

    // 확정을 취소하면 미확정 상태이므로 지금 이름이 나오고, 다시 확정하면 그때의 이름을 보관한다.
    await admin.cancelConfirm(PROJECT, '다시 확인')
    const current = await admin.getReportData(PROJECT)
    expect(current).toMatchObject({ departmentName: '바뀐 부서', confirmed: null })
    expect(current.vendors[0].vendorName).toBe('바뀐 상호')
    expect(current.evaluators[0]).toMatchObject({ name: '바뀐 위원', affiliation: '바뀐 소속' })
    const again = await admin2.confirmResults(PROJECT)
    expect((await admin.getReportData(PROJECT)).vendors[0].vendorName).toBe('바뀐 상호')
    // 확정자와 취소자의 이름도 함께 준다.
    expect(again.userNames).toEqual({ 1: '바뀐 관리자', 2: '전체관리자2' })
  })
})

describe('제외된 위원과 출력 기록', () => {
  it('제외된 위원은 제출 점검과 출력이 거부된다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const submitted = await browser.as('eval1')
    const writing = await browser.as('eval6')
    await submitted.logExport(PROJECT, 'EVALUATION_SHEET', 'PDF')
    // 아직 제출하지 않은 위원은 출력할 것이 없다.
    await expectApiError(writing.logExport(PROJECT, 'EVALUATION_SHEET', 'PDF'), 'FORBIDDEN')
    await admin.excludeEvaluator(1, '이해충돌')
    await admin.excludeEvaluator(6, '불참')
    const denied = await expectApiError(writing.checkSubmit(PROJECT), 'FORBIDDEN')
    expect(denied.details).toEqual([])
    expect(denied.message).not.toMatch(/가나정보기술|사업 이해도/)
    await expectApiError(submitted.logExport(PROJECT, 'EVALUATION_SHEET', 'PDF'), 'FORBIDDEN')
    expect(await admin.listAuditLogs({ action: 'EXPORT' })).toHaveLength(1)
  })

  it('평가위원의 출력 기록 요청으로 준비 중인 사업이 있는지 알 수 없다', async () => {
    const browser = await openBrowser('READY')
    const evaluator = await browser.as('eval1')
    const draft = await expectApiError(evaluator.logExport(PROJECT, 'EVALUATION_SHEET', 'PDF'), 'NOT_FOUND')
    const missing = await expectApiError(evaluator.logExport(999, 'EVALUATION_SHEET', 'PDF'), 'NOT_FOUND')
    expect(draft.message).toBe(missing.message)
  })

  it('접속·변경 기록을 내려받은 사실이 남는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    await admin.logAuditExport()
    const [log] = await admin.listAuditLogs({ action: 'EXPORT' })
    expect(log).toMatchObject({ projectId: null, entityType: 'audit_logs', after: { kind: 'AUDIT_LOG', format: 'XLSX' } })
  })
})

describe('개시 취소', () => {
  it('입력했다가 모두 지운 평가는 개시 취소를 막지 않고, 빈 행과 이해충돌 확인서를 정리한다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval1')
    await admin.openProject(PROJECT)
    await evaluator.signPledge(PROJECT, 'SECURITY', SECURITY)
    await evaluator.signPledge(PROJECT, 'CONFLICT', CONFLICT)
    await evaluator.saveScore(PROJECT, 1, 2, { gradeLevelId: 1 })
    await expectApiError(admin.cancelOpen(PROJECT), 'CONFLICT')
    await evaluator.saveScore(PROJECT, 1, 2, { gradeLevelId: null })
    await evaluator.saveOverallComment(PROJECT, 1, '의견만')
    await expectApiError(admin.cancelOpen(PROJECT), 'CONFLICT')
    await evaluator.saveOverallComment(PROJECT, 1, '  ')
    expect(browser.db().evaluations).toHaveLength(1)

    expect((await admin.cancelOpen(PROJECT)).status).toBe('DRAFT')
    expect(browser.db().evaluations).toEqual([])
    expect(browser.db().pledges.map((row) => [row.pledgeType, row.voidedAt !== null])).toEqual([
      ['SECURITY', false],
      ['CONFLICT', true],
    ])
    const [log] = await admin.listAuditLogs({ action: 'PROJECT_OPEN_CANCEL' })
    expect(log.after).toEqual({ deletedEmptyEvaluationCount: 1, voidedConflictPledgeCount: 1 })

    // 다시 개시하면 이해충돌 확인서만 새로 내면 된다.
    await admin.openProject(PROJECT)
    expect((await evaluator.getMyProject(PROJECT)).step).toBe('PLEDGE')
    await expectApiError(evaluator.saveScore(PROJECT, 1, 2, { gradeLevelId: 1 }), 'CONFLICT')
    expect((await evaluator.signPledge(PROJECT, 'CONFLICT', CONFLICT)).step).toBe('EVALUATE')
  })
})

describe('서약과 기록의 대상', () => {
  it('읽는 사이 양식이 바뀌었으면 서약을 받지 않고, 기록은 실제 서약 행을 가리킨다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval7')
    const signerName = '평가위원7'
    const created = await admin.createPledgeTemplateVersion('SECURITY', { title: '보안서약서', body: '새 문안' })
    const error = await expectApiError(evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName }), 'CONFLICT')
    expect(error.message).toContain('새로 바뀌었습니다')
    // 다른 종류의 양식 번호로도 서약할 수 없다.
    await expectApiError(evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 2, signerName }), 'CONFLICT')
    await evaluator.signPledge(PROJECT, 'SECURITY', { templateId: created.id, signerName })
    const pledge = browser.db().pledges.at(-1)!
    expect(pledge).toMatchObject({ templateId: created.id, projectEvaluatorId: 7 })
    const [log] = await admin.listAuditLogs({ action: 'PLEDGE_SIGN' })
    expect(log).toMatchObject({ entityType: 'pledges', entityId: pledge.id })
  })

  it('정량점수와 직접 입력한 가격점수의 기록은 실제 행과 제 행위 코드로 남고, 정량점수를 지울 수 있다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const row = browser.db().quantScores.find((item) => item.projectVendorId === 3 && item.criterionId === 14)!
    await admin.saveQuantScore(3, 14, { score: 2.5, basis: '정정' })
    let [log] = await admin.listAuditLogs({ action: 'QUANT_SCORE_SAVE' })
    expect(log).toMatchObject({ entityType: 'quant_scores', entityId: row.id, before: { score: 3 }, after: { score: 2.5, basis: '정정' } })

    const cleared = await admin.saveQuantScore(3, 14, { score: null, basis: null })
    expect(cleared.vendors[2].quantScores.map((item) => item.criterionId)).toEqual([13])
    ;[log] = await admin.listAuditLogs({ action: 'QUANT_SCORE_SAVE' })
    expect(log).toMatchObject({ entityId: row.id, before: { score: 2.5 }, after: { score: null } })
    expect((await admin.getResults(PROJECT)).aggregate.vendors[2].quantMissing).toBe(true)
    // 지울 것이 없으면 기록하지 않는다.
    await admin.saveQuantScore(3, 14, { score: null, basis: null })
    expect(await admin.listAuditLogs({ action: 'QUANT_SCORE_SAVE' })).toHaveLength(2)

    const { priceFormula } = (await admin.getProject(PROJECT)).project
    await admin.savePriceFormula(PROJECT, { ...priceFormula!, mode: 'MANUAL', description: '외부 통보' })
    await admin.saveManualPriceScore(1, { score: 18, basis: '공문' })
    ;[log] = await admin.listAuditLogs({ action: 'MANUAL_PRICE_SAVE' })
    expect(log).toMatchObject({ entityType: 'project_vendors', entityId: 1, after: { manualPriceScore: 18 } })
    expect(await admin.listAuditLogs({ action: 'BID_PRICE_SAVE' })).toEqual([])
  })
})
