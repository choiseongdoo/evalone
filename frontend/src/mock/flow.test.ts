/**
 * 완료 기준 시나리오: 준비 완료 상태에서 평가를 개시하고, 평가위원 7명이 각자 서약·입력·제출한 뒤,
 * 관리자가 집계를 확인하고 결과를 확정한다. 계정 발급과 새 사업 등록의 흐름도 함께 본다.
 */
import { describe, expect, it } from 'vitest'
import { leafCriteria } from '../domain/scoring'
import { SAMPLE_GRADES } from './seed'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1

describe('평가 개시부터 결과 확정까지', () => {
  it('7명이 서약·입력·제출하면 종합점수와 순위가 산정되고 확정된다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')

    // 준비 상태: 평가위원에게는 아직 보이지 않고, 관리자는 개시 전 점검을 통과한다.
    const before = await admin.getProject(PROJECT)
    expect(before).toMatchObject({ project: { status: 'DRAFT' }, vendorCount: 3, evaluatorCount: 7, submittedCount: 0 })
    expect((await admin.getBaseScores(PROJECT)).vendors.map((row) => [row.vendorName, row.projectVendor.bidPrice, row.priceScore])).toEqual([
      ['가나정보기술', 470_000_000, 16.94],
      ['다라시스템즈', 432_000_000, 18.43],
      ['마바소프트', 398_000_000, 19.98],
    ])
    const opened = await admin.openProject(PROJECT)
    expect(opened.status).toBe('OPEN')
    expect(opened.openedAt).not.toBeNull()

    // 위원 7명이 탭을 따로 열어 로그인하고, 서약 → 입력 → 확인 → 최종제출을 한다.
    for (let evaluatorIndex = 0; evaluatorIndex < 7; evaluatorIndex += 1) {
      const name = `평가위원${evaluatorIndex + 1}`
      const evaluator = await browser.as(`eval${evaluatorIndex + 1}`)
      const cards = await evaluator.listMyProjects()
      expect(cards).toHaveLength(1)
      expect(cards[0]).toMatchObject({ projectId: PROJECT, step: 'PLEDGE', vendorCount: 3, completedVendorCount: 0, submittedAt: null })

      await evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName: name })
      let view = await evaluator.signPledge(PROJECT, 'CONFLICT', { templateId: 2, signerName: name, hasConflict: false })
      expect(view.step).toBe('EVALUATE')
      expect(view.evaluations).toEqual([])

      const leaves = leafCriteria(view.criteria)
      expect(leaves).toHaveLength(8)
      const grades = [...view.gradeLevels].sort((a, b) => a.sortOrder - b.sortOrder)
      for (const [vendorIndex, vendor] of view.vendors.entries()) {
        // 제안서를 열어 본 뒤 항목마다 등급을 고르고 종합의견을 적는다.
        await evaluator.openProposal(vendor.proposals[0].id)
        const pattern = SAMPLE_GRADES[vendorIndex][evaluatorIndex]
        for (const [itemIndex, leaf] of leaves.entries()) {
          view = await evaluator.saveScore(PROJECT, vendor.projectVendorId, leaf.id, { gradeLevelId: grades[Number(pattern[itemIndex]) - 1].id })
        }
        if (vendorIndex === 2) {
          // 항목은 다 채웠지만 종합의견(필수)이 빠져 있으면 평가 단계에 머물고 제출되지 않는다.
          expect(view.step).toBe('EVALUATE')
          const failed = await expectApiError(evaluator.submit(PROJECT), 'CHECK_FAILED')
          expect(failed.details.map((item) => item.key)).toEqual([`comment-${vendor.projectVendorId}`])
        }
        await evaluator.saveOverallComment(PROJECT, vendor.projectVendorId, `${vendor.vendorName}에 대한 ${name}의 종합의견`)
      }
      view = await evaluator.getMyProject(PROJECT)
      expect(view.step).toBe('REVIEW')
      expect((await evaluator.checkSubmit(PROJECT)).every((item) => item.ok)).toBe(true)

      view = await evaluator.submit(PROJECT)
      expect(view.step).toBe('DONE')
      expect(view.evaluations.map((row) => [row.status, row.submitCount])).toEqual([
        ['SUBMITTED', 1],
        ['SUBMITTED', 1],
        ['SUBMITTED', 1],
      ])
      expect((await evaluator.listMyProjects())[0]).toMatchObject({ step: 'DONE', completedVendorCount: 3 })
      // 평가위원 본인 평가표 출력은 기록되고, 집계표 출력은 거부된다.
      await evaluator.logExport(PROJECT, 'EVALUATION_SHEET', 'PDF')
      await expectApiError(evaluator.logExport(PROJECT, 'TALLY', 'PDF'), 'FORBIDDEN')

      const progress = await admin.getProgress(PROJECT)
      expect(progress.submittedCount).toBe(evaluatorIndex + 1)
      if (evaluatorIndex < 6) await expectApiError(admin.confirmResults(PROJECT), 'CHECK_FAILED')
    }

    // 집계: 위원 합계 기준으로 최고·최저 1명씩을 빼고 평균한다.
    const results = await admin.getResults(PROJECT)
    expect(results.confirmChecks.every((item) => item.ok)).toBe(true)
    expect(results.aggregate).toMatchObject({ evaluatorCount: 7, qualMax: 70, quantMax: 10, techMax: 80, priceMax: 20, trimApplied: true })
    const [vendorA, vendorB, vendorC] = results.aggregate.vendors
    expect(vendorA.evaluatorTotals.map((row) => [row.total, row.trimmed])).toEqual([
      [65.5, null],
      [63, null],
      [69, 'HIGH'],
      [62, null],
      [60.5, null],
      [53.5, 'LOW'],
      [64, null],
    ])
    expect(vendorB.evaluatorTotals.map((row) => row.total)).toEqual([62, 60.5, 63, 57, 67.5, 56, 61.5])
    expect(vendorB.evaluatorTotals.filter((row) => row.trimmed !== null).map((row) => [row.evaluatorName, row.trimmed])).toEqual([
      ['평가위원5', 'HIGH'],
      ['평가위원6', 'LOW'],
    ])
    expect(vendorC.evaluatorTotals.filter((row) => row.trimmed !== null).map((row) => [row.evaluatorName, row.trimmed])).toEqual([
      ['평가위원4', 'LOW'],
      ['평가위원7', 'HIGH'],
    ])
    // 정성 63.00 / 60.80 / 55.40, 정량 9.5 / 8 / 7.5, 가격 16.94 / 18.43 / 19.98
    expect(results.aggregate.vendors.map((row) => [row.vendorName, row.qualScore, row.quantScore, row.techScore, row.priceScore, row.totalScore])).toEqual([
      ['가나정보기술', 63, 9.5, 72.5, 16.94, 89.44],
      ['다라시스템즈', 60.8, 8, 68.8, 18.43, 87.23],
      ['마바소프트', 55.4, 7.5, 62.9, 19.98, 82.88],
    ])
    // 협상적격은 기술 배점 80점의 85%(68점) 이상: 마바소프트(62.90)는 부적격이다.
    expect(results.aggregate.vendors.map((row) => [row.rank, row.isNegotiationEligible, row.negotiationRank, row.tied])).toEqual([
      [1, true, 1, false],
      [2, true, 2, false],
      [3, false, null, false],
    ])
    expect(results.evaluationIndex).toHaveLength(21)

    // 확정: 그 시점의 결과가 버전으로 저장되고 사업이 확정 상태가 된다.
    const confirmed = await admin.confirmResults(PROJECT)
    expect(confirmed.project.status).toBe('CONFIRMED')
    expect(confirmed.confirmed?.version.versionNo).toBe(1)
    expect(confirmed.confirmed?.items.map((item) => [item.rank, item.detail.vendorName, item.totalScore])).toEqual([
      [1, '가나정보기술', 89.44],
      [2, '다라시스템즈', 87.23],
      [3, '마바소프트', 82.88],
    ])
    // 계산 과정이 함께 저장되어 검산할 수 있다(마바소프트는 2번째 구간).
    const traceC = confirmed.confirmed?.items[2].detail.priceTrace
    expect(traceC).toMatchObject({ branchIndex: 1, roundedValue: 19.98, clamped: 'NONE' })
    expect((await admin.getProject(PROJECT)).submittedCount).toBe(7)

    // 평가위원 화면에는 확정 후에도 집계나 순위가 나오지 않는다.
    const evaluator = await browser.as('eval3')
    const text = JSON.stringify([await evaluator.getMyProject(PROJECT), await evaluator.listMyProjects()])
    for (const forbidden of ['89.44', '87.23', '82.88', 'rank', 'totalScore', 'bidPrice']) expect(text).not.toContain(forbidden)

    // 기록: 개시, 서약 14건, 최종제출 7건, 확정
    const logs = await admin.listAuditLogs({ projectId: PROJECT })
    const count = (action: string) => logs.filter((row) => row.action === action).length
    expect(count('PROJECT_OPEN')).toBe(1)
    expect(count('PLEDGE_SIGN')).toBe(14)
    expect(count('EVALUATION_SUBMIT')).toBe(7)
    expect(count('PROPOSAL_DOWNLOAD')).toBe(21)
    expect(count('RESULT_CONFIRM')).toBe(1)
    expect(count('EXPORT')).toBe(7)
  })

  it('전원 제출 시나리오의 자료는 직접 입력해 만든 결과와 같다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const results = await admin.getResults(PROJECT)
    expect(results.confirmChecks.every((item) => item.ok)).toBe(true)
    expect(results.aggregate.vendors.map((row) => [row.qualScore, row.totalScore, row.rank])).toEqual([
      [63, 89.44, 1],
      [60.8, 87.23, 2],
      [55.4, 82.88, 3],
    ])
    const dashboard = await admin.getDashboard()
    expect(dashboard.projects[0]).toMatchObject({ evaluatorCount: 7, submittedCount: 7, pendingRequestCount: 0 })
    expect(dashboard.pendingRequests).toEqual([])
    expect(dashboard.recentLogs.length).toBeGreaterThan(0)
  })
})

describe('사업 등록과 참가자 관리', () => {
  it('새 사업을 등록하고 업체, 제안서, 위원을 넣어 개시할 수 있다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const project = await admin.createProject({
      code: '2027-010',
      name: '도서관 좌석 예약 시스템 구축',
      departmentId: 1,
      description: null,
      budgetAmount: 120_000_000,
      estimatedPrice: 110_000_000,
      evalAt: '2027-03-02T05:00:00.000Z',
      evalPlace: null,
    })

    // 평가기준: 정성 80(40 + 40), 가격 20. 등급 3단계.
    const criteria = await admin.saveCriteria(project.id, [
      {
        evalType: 'QUAL',
        name: '기술',
        description: null,
        maxScore: null,
        scoringMethod: null,
        children: [
          { evalType: 'QUAL', name: '구성', description: '구성이 적정한가', maxScore: 40, scoringMethod: 'GRADE' },
          { evalType: 'QUAL', name: '관리', description: null, maxScore: 40, scoringMethod: 'GRADE' },
        ],
      },
      { evalType: 'PRICE', name: '가격', description: null, maxScore: 20, scoringMethod: null },
    ])
    expect(criteria.totals).toEqual({ qual: 80, quant: 0, price: 20, all: 100 })
    await admin.saveGradeLevels(project.id, {
      mode: 'RATIO',
      levels: [
        { label: '상', ratio: 100 },
        { label: '중', ratio: 80 },
        { label: '하', ratio: 60 },
      ],
      scores: [],
    })
    await expectApiError(
      admin.saveGradeLevels(project.id, { mode: 'RATIO', levels: [{ label: '상', ratio: 100 }, { label: '상', ratio: 80 }], scores: [] }),
      'VALIDATION',
    )
    const { priceFormula: _formula, ...settings } = (await admin.getProject(project.id)).project
    await expectApiError(admin.saveSettings(project.id, { ...settings, decimalPlaces: 5 }), 'VALIDATION')
    await admin.saveSettings(project.id, { ...settings, trimMode: 'NONE', decimalPlaces: 1, negotiationThresholdRate: null })
    const [lowest] = await admin.listPriceFormulaTemplates()
    await admin.savePriceFormula(project.id, lowest.formula)

    // 업체와 제안서
    const newVendor = await admin.createVendor({ name: '사아테크', businessNo: '000-00-00004', ceoName: null, contactName: null, contactPhone: null, contactEmail: null })
    await expectApiError(admin.createVendor({ name: '겹치는 업체', businessNo: '000-00-00004', ceoName: null, contactName: null, contactPhone: null, contactEmail: null }), 'VALIDATION')
    const first = await admin.addProjectVendor(project.id, newVendor.id)
    const second = await admin.addProjectVendor(project.id, 1)
    await expectApiError(admin.addProjectVendor(project.id, 1), 'CONFLICT')
    const reordered = await admin.reorderProjectVendors(project.id, [second.projectVendor.id, first.projectVendor.id])
    expect(reordered.map((row) => [row.vendor.name, row.projectVendor.orderNo])).toEqual([
      ['가나정보기술', 1],
      ['사아테크', 2],
    ])
    const file = new File(['제안서 본문'], '사아테크 제안서.txt', { type: 'text/plain' })
    const uploaded = await admin.uploadProposal(first.projectVendor.id, file, 'PROPOSAL', true)
    expect(uploaded).toMatchObject({ originalName: '사아테크 제안서.txt', mimeType: 'text/plain', evaluatorVisible: true, uploadedBy: 1 })
    expect(uploaded.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(uploaded.fileSize).toBe(new TextEncoder().encode('제안서 본문').length)
    // 가격제안서는 공개로 올려도 비공개로 저장되고, 공개로 바꿀 수 없다.
    const price = await admin.uploadProposal(first.projectVendor.id, new File(['가격'], '가격.txt', { type: 'text/plain' }), 'PRICE', true)
    expect(price.evaluatorVisible).toBe(false)
    await expectApiError(admin.setProposalVisibility(price.id, true), 'VALIDATION')
    await expectApiError(admin.uploadProposal(first.projectVendor.id, new File([], '빈 파일.txt'), 'ETC', true), 'VALIDATION')

    // 업체 한 곳에 공개 제안서가 없고 위원도 없어서 개시할 수 없다.
    let failed = await expectApiError(admin.openProject(project.id), 'CHECK_FAILED')
    expect(failed.details.map((item) => item.key)).toEqual(['proposals', 'evaluators'])
    expect(failed.details[0].message).toContain('가나정보기술')
    await admin.removeProjectVendor(second.projectVendor.id)
    expect((await admin.listProjectVendors(project.id)).map((row) => row.projectVendor.orderNo)).toEqual([1])

    // 위원: 관리자 계정은 배정할 수 없다.
    await expectApiError(admin.assignEvaluator(project.id, 2), 'VALIDATION')
    const assigned = await admin.assignEvaluator(project.id, 3)
    expect(assigned).toMatchObject({ pledgeState: 'NONE', user: { name: '평가위원1' } })
    expect(JSON.stringify(assigned)).not.toContain('passwordHash')
    await expectApiError(admin.assignEvaluator(project.id, 3), 'CONFLICT')
    await admin.assignEvaluator(project.id, 4)
    await admin.unassignEvaluator((await admin.listProjectEvaluators(project.id))[1].projectEvaluator.id)

    expect((await admin.listProjectEvaluators(project.id)).map((row) => row.user.name)).toEqual(['평가위원1'])

    // 개시 → 위원 1명이 평가(상 40점 + 중 32점 = 72점) → 입찰가격 입력 → 확정
    expect((await admin.openProject(project.id)).status).toBe('OPEN')
    const evaluator = await browser.as('eval1')
    expect((await evaluator.listMyProjects()).map((card) => card.projectId)).toEqual([project.id])
    await evaluator.signPledge(project.id, 'SECURITY', { templateId: 1, signerName: '평가위원1' })
    const view = await evaluator.signPledge(project.id, 'CONFLICT', { templateId: 2, signerName: '평가위원1', hasConflict: false })
    const leaves = leafCriteria(view.criteria)
    const pv = view.vendors[0].projectVendorId
    await evaluator.saveScore(project.id, pv, leaves[0].id, { gradeLevelId: view.gradeLevels[0].id })
    await evaluator.saveScore(project.id, pv, leaves[1].id, { gradeLevelId: view.gradeLevels[1].id })
    await evaluator.saveOverallComment(project.id, pv, '요구사항을 충족함.')
    await evaluator.submit(project.id)

    failed = await expectApiError(admin.confirmResults(project.id), 'CHECK_FAILED')
    expect(failed.details.map((item) => item.key)).toEqual(['price-scores'])
    await admin.saveBidPrice(pv, 100_000_000)
    const confirmed = await admin.confirmResults(project.id)
    // 업체가 한 곳이면 최저입찰가격이 곧 그 업체의 가격이므로 가격점수는 배점 20점이다.
    expect(confirmed.confirmed?.items).toHaveLength(1)
    expect(confirmed.confirmed?.items[0]).toMatchObject({
      qualScore: 72,
      quantScore: 0,
      priceScore: 20,
      totalScore: 92,
      rank: 1,
      isNegotiationEligible: true,
      negotiationRank: 1,
    })
    // 샘플 사업에는 영향이 없다.
    expect((await admin.getProject(PROJECT)).project.status).toBe('DRAFT')
  })
})
