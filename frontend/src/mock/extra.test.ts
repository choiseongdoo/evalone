/**
 * 점수 직접 입력 방식, 동점 순위 지정과 협상적격 조정, 업체 제외, 기록 조회 조건.
 */
import { describe, expect, it } from 'vitest'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1

describe('점수 직접 입력과 동점 처리', () => {
  it('직접 입력 방식으로 평가하고, 동점이면 순위를 지정해야 확정된다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const project = await admin.createProject({
      code: '2027-020',
      name: '연구실 안전관리 시스템 구축',
      departmentId: 1,
      description: null,
      budgetAmount: null,
      estimatedPrice: null,
      evalAt: null,
      evalPlace: null,
    })
    // 정성 60점(직접 입력) + 정량 40점. 가격 항목은 없다.
    const bundle = await admin.saveCriteria(project.id, [
      { evalType: 'QUAL', name: '기술', description: null, maxScore: 60, scoringMethod: 'DIRECT' },
      { evalType: 'QUANT', name: '실적', description: null, maxScore: 40, scoringMethod: null },
    ])
    const qualId = bundle.criteria.find((row) => row.evalType === 'QUAL')!.id
    const quantId = bundle.criteria.find((row) => row.evalType === 'QUANT')!.id
    await admin.saveSettings(project.id, {
      totalScore: 100,
      commentRequired: false,
      trimMode: 'NONE',
      decimalPlaces: 2,
      roundingMode: 'ROUND',
      tieBreakRule: 'TECH_SCORE',
      negotiationThresholdRate: 78,
    })
    // 가격 항목이 없으면 가격 산식을 저장할 수 없다.
    const [template] = await admin.listPriceFormulaTemplates()
    await expectApiError(admin.savePriceFormula(project.id, template.formula), 'VALIDATION')

    const projectVendorIds: number[] = []
    for (const vendorId of [1, 2, 3]) {
      const view = await admin.addProjectVendor(project.id, vendorId)
      projectVendorIds.push(view.projectVendor.id)
      await admin.uploadProposal(view.projectVendor.id, new File(['본문'], `제안서${vendorId}.txt`, { type: 'text/plain' }), 'PROPOSAL', true)
    }
    const [vendorA, vendorB, vendorC] = projectVendorIds
    await admin.assignEvaluator(project.id, 3)
    // 직접 입력 방식이면 평가등급이 없어도 개시된다.
    expect((await admin.checkOpen(project.id)).map((item) => item.key)).not.toContain('grade-levels')
    await admin.openProject(project.id)

    const evaluator = await browser.as('eval1')
    await evaluator.signPledge(project.id, 'SECURITY', { templateId: 1, signerName: '평가위원1' })
    await evaluator.signPledge(project.id, 'CONFLICT', { templateId: 2, signerName: '평가위원1', hasConflict: false })
    await expectApiError(evaluator.saveScore(project.id, vendorA, qualId, { score: 61 }), 'VALIDATION')
    await expectApiError(evaluator.saveScore(project.id, vendorA, qualId, { score: -1 }), 'VALIDATION')
    await expectApiError(evaluator.saveScore(project.id, vendorA, qualId, { score: 50.123 }), 'VALIDATION')
    // 점수 없이 의견만 먼저 저장할 수는 없다. 정량 항목에는 평가위원이 점수를 줄 수 없다.
    await expectApiError(evaluator.saveScore(project.id, vendorA, qualId, { comment: '의견만' }), 'VALIDATION')
    await expectApiError(evaluator.saveScore(project.id, vendorA, quantId, { score: 10 }), 'NOT_FOUND')
    await evaluator.saveScore(project.id, vendorA, qualId, { score: 50 })
    await evaluator.saveScore(project.id, vendorB, qualId, { score: 50, comment: '무난함' })
    const view = await evaluator.saveScore(project.id, vendorC, qualId, { score: 40.5 })
    expect(view.step).toBe('REVIEW')
    expect(view.evaluations.map((row) => row.scores[0])).toMatchObject([
      { score: 50, gradeLevelId: null, comment: null },
      { score: 50, gradeLevelId: null, comment: '무난함' },
      { score: 40.5, gradeLevelId: null },
    ])
    // 종합의견이 필수가 아닌 사업이므로 의견 없이 제출된다.
    expect((await evaluator.submit(project.id)).step).toBe('DONE')

    // 정량점수가 없으면 확정 전 점검에 걸린다.
    let failed = await expectApiError(admin.confirmResults(project.id), 'CHECK_FAILED')
    expect(failed.details.map((item) => item.key)).toEqual(['quant-scores'])
    await admin.saveQuantScore(vendorA, quantId, { score: 30, basis: '실적 3건' })
    await admin.saveQuantScore(vendorB, quantId, { score: 30, basis: '실적 3건' })
    await admin.saveQuantScore(vendorC, quantId, { score: 35, basis: '실적 4건' })

    // 가나정보기술과 다라시스템즈가 80점 동점이고 기술점수와 항목 점수까지 같다.
    const results = await admin.getResults(project.id)
    expect(results.aggregate.vendors.map((row) => [row.totalScore, row.rank, row.tied, row.priceScore, row.isNegotiationEligible])).toEqual([
      [80, 1, true, 0, true],
      [80, 1, true, 0, true],
      [75.5, 3, false, 0, false],
    ])
    expect(results.confirmChecks.every((item) => item.ok)).toBe(true)

    const note = '평가위원회 의결로 순위를 정함.'
    failed = await expectApiError(admin.confirmResults(project.id), 'VALIDATION')
    expect(failed.message).toContain('가나정보기술, 다라시스템즈')
    await expectApiError(admin.confirmResults(project.id, [{ projectVendorId: vendorA, rank: 1, note }]), 'VALIDATION')
    await expectApiError(
      admin.confirmResults(project.id, [
        { projectVendorId: vendorA, rank: 1, note: '' },
        { projectVendorId: vendorB, rank: 2, note },
      ]),
      'VALIDATION',
    )
    await expectApiError(
      admin.confirmResults(project.id, [
        { projectVendorId: vendorA, rank: 1, note },
        { projectVendorId: vendorB, rank: 1, note },
      ]),
      'VALIDATION',
    )
    // 동점이 아닌 업체의 순위는 지정할 수 없다.
    await expectApiError(
      admin.confirmResults(project.id, [
        { projectVendorId: vendorA, rank: 2, note },
        { projectVendorId: vendorB, rank: 1, note },
        { projectVendorId: vendorC, rank: 3, note },
      ]),
      'VALIDATION',
    )
    expect(browser.db().resultVersions).toEqual([])

    // 다라시스템즈를 1위로 지정하고, 마바소프트의 협상적격 여부를 사유와 함께 바꾼다.
    const confirmed = await admin.confirmResults(project.id, [
      { projectVendorId: vendorA, rank: 2, note },
      { projectVendorId: vendorB, rank: 1, note },
      { projectVendorId: vendorC, isNegotiationEligible: true, note: '기준 미달이나 위원회가 협상 대상에 포함함.' },
    ])
    expect(confirmed.confirmed?.items.map((item) => [item.detail.vendorName, item.rank, item.negotiationRank, item.isNegotiationEligible, item.adjustNote])).toEqual([
      ['다라시스템즈', 1, 1, true, note],
      ['가나정보기술', 2, 2, true, note],
      ['마바소프트', 3, 3, true, '기준 미달이나 위원회가 협상 대상에 포함함.'],
    ])
    expect(confirmed.confirmed?.items.map((item) => [item.detail.rank, item.detail.negotiationRank])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ])
    // 확정 상태의 집계는 조정된 순위를 보여준다.
    expect(confirmed.aggregate.vendors.map((row) => [row.vendorName, row.rank])).toEqual([
      ['가나정보기술', 2],
      ['다라시스템즈', 1],
      ['마바소프트', 3],
    ])
    const [log] = await admin.listAuditLogs({ action: 'RESULT_CONFIRM' })
    expect((log.after as { adjustments: unknown[] }).adjustments).toHaveLength(3)
  })
})

describe('업체 제외', () => {
  it('제외된 업체는 평가위원 화면과 집계에서 빠지고, 남은 업체의 가격점수가 달라진다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const submitted = await browser.as('eval1')
    const writing = await browser.as('eval6')

    await expectApiError(admin.excludeProjectVendor(3, ' '), 'VALIDATION')
    const excluded = await admin.excludeProjectVendor(3, '입찰 포기')
    expect(excluded.projectVendor).toMatchObject({ status: 'EXCLUDED', excludeReason: '입찰 포기' })
    await expectApiError(admin.excludeProjectVendor(3, '다시'), 'CONFLICT')

    // 최저입찰가격이 432,000,000원으로 바뀐다: 20 × 432 ÷ 470 = 18.38, 20 × 432 ÷ 432 = 20
    const base = await admin.getBaseScores(PROJECT)
    expect(base.vendors.map((row) => [row.vendorName, row.priceScore, row.priceError])).toEqual([
      ['가나정보기술', 18.38, null],
      ['다라시스템즈', 20, null],
      ['마바소프트', null, null],
    ])
    const results = await admin.getResults(PROJECT)
    expect(results.aggregate.vendors.map((row) => row.vendorName)).toEqual(['가나정보기술', '다라시스템즈'])
    expect((await admin.getProject(PROJECT)).vendorCount).toBe(2)
    expect((await admin.getProgress(PROJECT)).vendors).toHaveLength(2)

    const view = await submitted.getMyProject(PROJECT)
    expect(view.vendors.map((row) => row.vendorName)).toEqual(['가나정보기술', '다라시스템즈'])
    expect(view.evaluations).toHaveLength(2)
    expect(view.step).toBe('DONE')
    await expectApiError(writing.saveOverallComment(PROJECT, 3, '제외된 업체'), 'NOT_FOUND')
    expect((await writing.listMyProjects())[0]).toMatchObject({ vendorCount: 2, completedVendorCount: 1, step: 'EVALUATE' })

    const restored = await admin.restoreProjectVendor(3)
    expect(restored.projectVendor).toMatchObject({ status: 'ACTIVE', excludeReason: null })
    expect((await submitted.getMyProject(PROJECT)).evaluations).toHaveLength(3)
    expect((await admin.getBaseScores(PROJECT)).vendors.map((row) => row.priceScore)).toEqual([16.94, 18.43, 19.98])
    const actions = (await admin.listAuditLogs({ projectId: PROJECT })).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['PROJECT_VENDOR_EXCLUDE', 'PROJECT_VENDOR_RESTORE']))
  })
})

describe('접속·변경 기록 조회', () => {
  it('사업, 행위자, 행위, 기간으로 좁혀 최신부터 보여준다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const all = await admin.listAuditLogs()
    expect(all.length).toBeGreaterThan(10)
    // 최신부터
    expect(all.map((row) => row.id)).toEqual([...all.map((row) => row.id)].sort((a, b) => b - a))
    expect(all[0]).toMatchObject({ action: 'LOGIN', actorId: 1, actorName: '전체관리자1', projectId: null })

    const byActor = await admin.listAuditLogs({ actorId: 3 })
    expect(byActor.map((row) => row.action).sort()).toEqual(['EVALUATION_SUBMIT', 'PLEDGE_SIGN', 'PLEDGE_SIGN'])
    expect((await admin.listAuditLogs({ projectId: PROJECT, action: 'EVALUATION_SUBMIT' })).map((row) => row.actorName)).toEqual([
      '평가위원5',
      '평가위원4',
      '평가위원3',
      '평가위원2',
      '평가위원1',
    ])
    expect(await admin.listAuditLogs({ projectId: 999 })).toEqual([])

    const opened = all.find((row) => row.action === 'PROJECT_OPEN')!
    const until = await admin.listAuditLogs({ to: opened.createdAt })
    expect(until[0].id).toBe(opened.id)
    const since = await admin.listAuditLogs({ from: opened.createdAt })
    expect(since[since.length - 1].id).toBe(opened.id)
    expect(until.length + since.length).toBe(all.length + 1)
  })
})
