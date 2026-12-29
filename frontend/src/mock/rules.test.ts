/**
 * 업무 규칙과 권한 검사(AGENTS.md 5장, docs/01-menu.md 1.4, docs/02-process.md).
 * 샘플 자료의 id는 고정이다: 사업 1, 참가업체 1~3(가나정보기술, 다라시스템즈, 마바소프트), 위원 배정 1~7.
 */
import { describe, expect, it } from 'vitest'
import type { Api } from '../api/contract'
import { BUILTIN_PRICE_FORMULAS } from '../domain/priceFormula'
import { leafCriteria } from '../domain/scoring'
import type { PriceFormula } from '../domain/types'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1
const VENDOR_A = 1
const VENDOR_B = 2
const VENDOR_C = 3

/** 평가위원 화면의 자료에서 항목 이름과 등급 이름으로 id를 찾는다. */
async function lookup(api: Api) {
  const view = await api.getMyProject(PROJECT)
  const leaves = leafCriteria(view.criteria)
  return {
    view,
    leaves,
    criterion: (name: string) => {
      const found = leaves.find((row) => row.name === name)
      if (!found) throw new Error(`항목 없음: ${name}`)
      return found.id
    },
    grade: (label: string) => {
      const found = view.gradeLevels.find((row) => row.label === label)
      if (!found) throw new Error(`등급 없음: ${label}`)
      return found.id
    },
  }
}

describe('평가위원은 본인 평가만 본다', () => {
  it('관리자용 조회(집계, 순위, 입찰가격, 진행현황, 다른 위원의 평가표)는 평가위원에게 거부된다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval1')
    const othersEvaluation = browser.db().evaluations.find((row) => row.projectEvaluatorId === 2)
    expect(othersEvaluation).toBeDefined()

    await expectApiError(evaluator.getResults(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.getBaseScores(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.getProgress(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.getReportData(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.getEvaluationSheets(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.getEvaluationSheet(othersEvaluation!.id), 'FORBIDDEN')
    await expectApiError(evaluator.listProjectVendors(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.listProjectEvaluators(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.getProject(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.getCriteria(PROJECT), 'FORBIDDEN')
    await expectApiError(evaluator.listAuditLogs(), 'FORBIDDEN')
    await expectApiError(evaluator.getDashboard(), 'FORBIDDEN')
    await expectApiError(evaluator.saveBidPrice(VENDOR_A, 1000), 'FORBIDDEN')
    await expectApiError(evaluator.confirmResults(PROJECT), 'FORBIDDEN')
  })

  it('평가위원용 응답에는 입찰가격, 가격 항목, 정량점수의 산정 근거, 가격 산식, 다른 위원의 정보, 비공개 제안서가 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval1')
    const view = await evaluator.getMyProject(PROJECT)
    const cards = await evaluator.listMyProjects()
    const text = JSON.stringify([view, cards, await evaluator.listChangeRequests()])

    // 입찰가격 470,000,000 / 432,000,000 / 398,000,000원과 그 필드 이름
    for (const forbidden of ['470000000', '432000000', '398000000', 'bidPrice', 'manualPriceScore', 'priceFormula', 'estimatedPrice', 'budgetAmount']) {
      expect(text).not.toContain(forbidden)
    }
    // 가격 항목, 정량점수의 산정 근거, 다른 위원의 이름
    for (const forbidden of ['입찰가격', 'PRICE', 'basis', 'enteredBy', '평가위원2', '평가위원6']) {
      expect(text).not.toContain(forbidden)
    }
    // 정량 점수는 담당 부서가 입력한 값 그대로이고, 서약을 마치기 전에는 보내지 않는다.
    const base = await (await browser.as('admin1')).getBaseScores(PROJECT)
    expect(view.quantScores).toHaveLength(6)
    for (const vendor of base.vendors) {
      for (const row of vendor.quantScores) {
        expect(view.quantScores).toContainEqual({ projectVendorId: row.projectVendorId, criterionId: row.criterionId, score: row.score })
      }
    }
    expect(view.quantMax).toBe(10)
    expect(await (await browser.as('eval7')).getMyProject(PROJECT)).toMatchObject({ step: 'PLEDGE', quantScores: [] })
    expect(view.quantCriteria.map((row) => row.name)).toEqual(expect.arrayContaining(['경영 상태', '유사 사업 실적']))
    expect(view.quantCriteria.every((row) => row.evalType === 'QUANT')).toBe(true)
    expect(view.criteria.length).toBeGreaterThan(0)
    expect(view.criteria.every((row) => row.evalType === 'QUAL')).toBe(true)
    expect(view.qualMax).toBe(70)
    expect(view.evaluations).toHaveLength(3)
    expect(view.evaluations.every((row) => row.projectEvaluatorId === view.projectEvaluatorId)).toBe(true)
    const proposals = view.vendors.flatMap((vendor) => vendor.proposals)
    expect(proposals).toHaveLength(3)
    expect(proposals.every((row) => row.docType === 'PROPOSAL')).toBe(true)
    expect(text).not.toContain('가격제안서')
  })

  it('비공개(가격) 제안서는 열 수 없고, 공개 제안서를 열면 열람 기록이 남는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval1')
    const [vendorA] = await admin.listProjectVendors(PROJECT)
    const priceProposal = vendorA.proposals.find((row) => row.docType === 'PRICE')!
    const openProposal = vendorA.proposals.find((row) => row.docType === 'PROPOSAL')!
    expect(priceProposal.evaluatorVisible).toBe(false)

    await expectApiError(evaluator.openProposal(priceProposal.id), 'FORBIDDEN')
    const opened = await evaluator.openProposal(openProposal.id)
    expect(opened).toEqual({ url: 'blob:test', fileName: 'A업체_제안서.html', mimeType: 'text/html' })

    const logs = await admin.listAuditLogs({ action: 'PROPOSAL_DOWNLOAD' })
    expect(logs).toHaveLength(1)
    expect(logs[0].actorName).toBe('평가위원1')
    expect(logs[0].entityId).toBe(openProposal.id)

    // 관리자는 가격제안서도 열 수 있다.
    await expect(admin.openProposal(priceProposal.id)).resolves.toMatchObject({ fileName: '가나정보기술_가격제안서.html' })
  })

  it('서약 전에는 제안서 목록을 받지 못하고 제안서를 열 수 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval7')
    const view = await evaluator.getMyProject(PROJECT)
    expect(view.step).toBe('PLEDGE')
    expect(view.vendors).toHaveLength(3)
    expect(view.vendors.flatMap((vendor) => vendor.proposals)).toEqual([])
    const publicProposal = browser.db().proposals.find((row) => row.evaluatorVisible)!
    await expectApiError(evaluator.openProposal(publicProposal.id), 'FORBIDDEN')
  })

  it('다른 위원의 평가에는 변경 요청을 낼 수 없고, 변경 요청 목록에는 본인 것만 나온다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const first = await browser.as('eval1')
    const second = await browser.as('eval2')
    const mine = (await first.getMyProject(PROJECT)).evaluations[0]

    await expectApiError(second.createChangeRequest(mine.id, '남의 평가를 고치려는 요청'), 'FORBIDDEN')
    await first.createChangeRequest(mine.id, '등급을 잘못 골랐습니다.')
    expect(await first.listChangeRequests()).toHaveLength(1)
    expect(await second.listChangeRequests()).toEqual([])
    expect((await second.getMyProject(PROJECT)).changeRequests).toEqual([])
  })

  it('로그인하지 않으면 UNAUTHENTICATED, 관리자는 평가 점수를 입력할 수 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const anonymous = browser.tab()
    expect(await anonymous.me()).toBeNull()
    await expectApiError(anonymous.listProjects(), 'UNAUTHENTICATED')
    await expectApiError(anonymous.getMyProject(PROJECT), 'UNAUTHENTICATED')
    await expectApiError(anonymous.listMyProjects(), 'UNAUTHENTICATED')

    const admin = await browser.as('admin1')
    await expectApiError(admin.getMyProject(PROJECT), 'FORBIDDEN')
    await expectApiError(admin.saveScore(PROJECT, VENDOR_A, 2, { gradeLevelId: 1 }), 'FORBIDDEN')
    await expectApiError(admin.submit(PROJECT), 'FORBIDDEN')
  })

  it('준비 상태의 사업은 평가위원에게 보이지 않는다', async () => {
    const browser = await openBrowser('READY')
    const evaluator = await browser.as('eval1')
    expect(await evaluator.listMyProjects()).toEqual([])
    await expectApiError(evaluator.getMyProject(PROJECT), 'NOT_FOUND')
  })
})

describe('최종제출 후 잠금', () => {
  it('최종제출한 평가는 점수와 의견을 고칠 수 없고 다시 제출할 수도 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval1')
    const { view, criterion, grade } = await lookup(evaluator)
    expect(view.step).toBe('DONE')
    const before = JSON.stringify(browser.db().scores)

    const error = await expectApiError(
      evaluator.saveScore(PROJECT, VENDOR_A, criterion('사업 이해도'), { gradeLevelId: grade('가') }),
      'CONFLICT',
    )
    expect(error.message).toContain('최종제출한 평가는 고칠 수 없습니다')
    await expectApiError(evaluator.saveScore(PROJECT, VENDOR_B, criterion('추진 전략'), { gradeLevelId: null }), 'CONFLICT')
    await expectApiError(evaluator.saveOverallComment(PROJECT, VENDOR_C, '고친 의견'), 'CONFLICT')
    await expectApiError(evaluator.submit(PROJECT), 'CONFLICT')
    expect(JSON.stringify(browser.db().scores)).toBe(before)
  })

  it('작성 중인 위원은 고칠 수 있고, 빠진 항목이 있으면 제출되지 않는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval6')
    const { view, criterion, grade } = await lookup(evaluator)
    expect(view.step).toBe('EVALUATE')
    expect((await evaluator.listMyProjects())[0]).toMatchObject({ step: 'EVALUATE', vendorCount: 3, completedVendorCount: 1 })

    const checks = await evaluator.checkSubmit(PROJECT)
    // 다라시스템즈: 항목 3개와 종합의견, 마바소프트: 항목 8개와 종합의견이 비어 있다. 가나정보기술은 통과.
    expect(checks.filter((item) => !item.ok)).toHaveLength(3 + 1 + 8 + 1)
    expect(checks.filter((item) => item.ok)).toHaveLength(1)
    expect(checks.find((item) => !item.ok)?.target).toEqual({ projectVendorId: VENDOR_B, criterionId: criterion('일정·품질 관리') })
    const error = await expectApiError(evaluator.submit(PROJECT), 'CHECK_FAILED')
    expect(error.details).toHaveLength(13)
    expect(error.details.every((item) => !item.ok)).toBe(true)

    // 등급을 고르면 점수는 서버가 배점 × 비율로 계산한다(배점 5점, 우 90% → 4.5점).
    const saved = await evaluator.saveScore(PROJECT, VENDOR_B, criterion('투입 인력'), { gradeLevelId: grade('우'), comment: '경력이 충분함' })
    const score = saved.evaluations
      .find((row) => row.projectVendorId === VENDOR_B)!
      .scores.find((row) => row.criterionId === criterion('투입 인력'))!
    expect(score).toMatchObject({ score: 4.5, gradeLevelId: grade('우'), comment: '경력이 충분함' })

    // 의견만 보내면 등급은 그대로 두고, 등급에 null을 보내면 그 항목의 입력을 지운다.
    await evaluator.saveScore(PROJECT, VENDOR_B, criterion('투입 인력'), { comment: null })
    const cleared = await evaluator.saveScore(PROJECT, VENDOR_B, criterion('사업 이해도'), { gradeLevelId: null })
    const evaluationB = cleared.evaluations.find((row) => row.projectVendorId === VENDOR_B)!
    expect(evaluationB.scores.find((row) => row.criterionId === criterion('투입 인력'))).toMatchObject({ score: 4.5, comment: null })
    expect(evaluationB.scores.find((row) => row.criterionId === criterion('사업 이해도'))).toBeUndefined()
    expect(evaluationB.status).toBe('DRAFT')
  })
})

describe('재평가와 점수 변경', () => {
  it('변경 요청 → 승인 → 다시 제출하면 변경 전후 값이 변경이력에 남는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval1')
    const admin = await browser.as('admin1')
    const { view, criterion, grade } = await lookup(evaluator)
    const target = view.evaluations.find((row) => row.projectVendorId === VENDOR_A)!

    await expectApiError(evaluator.createChangeRequest(target.id, '   '), 'VALIDATION')
    const requested = await evaluator.createChangeRequest(target.id, '사업 이해도 등급을 잘못 골랐습니다.')
    expect(requested).toMatchObject({
      request: { status: 'REQUESTED', evaluationId: target.id },
      evaluatorName: '평가위원1',
      vendorName: 'A업체',
      requestedByName: '평가위원1',
      changes: [],
    })
    // 한 평가에 진행 중인 요청은 1건
    await expectApiError(evaluator.createChangeRequest(target.id, '한 번 더'), 'CONFLICT')
    // 평가위원은 승인할 수 없고, 승인 전에는 여전히 잠겨 있다.
    await expectApiError(evaluator.approveChangeRequest(requested.request.id, '직접 승인'), 'FORBIDDEN')
    await expectApiError(evaluator.saveScore(PROJECT, VENDOR_A, criterion('사업 이해도'), { gradeLevelId: grade('미') }), 'CONFLICT')
    expect((await admin.getProject(PROJECT)).pendingRequestCount).toBe(1)

    await expectApiError(admin.approveChangeRequest(requested.request.id, ''), 'VALIDATION')
    const approved = await admin.approveChangeRequest(requested.request.id, '사유를 확인했습니다.')
    expect(approved.request).toMatchObject({ status: 'APPROVED', reviewComment: '사유를 확인했습니다.' })
    expect(approved.reviewedByName).toBe('전체관리자1')
    await expectApiError(admin.approveChangeRequest(requested.request.id, '다시 승인'), 'CONFLICT')

    // 재평가 중: 해당 평가만 열리고, 관리자는 그 평가표를 볼 수 없으며, 집계에서 빠지고 확정할 수 없다.
    const reopened = await evaluator.getMyProject(PROJECT)
    expect(reopened.step).toBe('REEVALUATE')
    expect(reopened.evaluations.map((row) => row.status)).toEqual(['REOPENED', 'SUBMITTED', 'SUBMITTED'])
    await expectApiError(admin.getEvaluationSheet(target.id), 'FORBIDDEN')
    await expectApiError(evaluator.saveScore(PROJECT, VENDOR_B, criterion('사업 이해도'), { gradeLevelId: grade('미') }), 'CONFLICT')
    const progress = await admin.getProgress(PROJECT)
    expect(progress.rows[0].cells[0].state).toBe('REOPENED')
    expect(progress.rows[0].allSubmitted).toBe(false)
    expect(progress.submittedCount).toBe(4)

    // 사업 이해도: 수(10점) → 미(8점), 종합의견도 고친다. 추진 전략은 같은 등급을 다시 골라 바뀌지 않는다.
    await evaluator.saveScore(PROJECT, VENDOR_A, criterion('사업 이해도'), { gradeLevelId: grade('미') })
    await evaluator.saveScore(PROJECT, VENDOR_A, criterion('추진 전략'), { gradeLevelId: grade('우') })
    await evaluator.saveOverallComment(PROJECT, VENDOR_A, '사업 이해도 평가를 바로잡음.')
    const resubmitted = await evaluator.submit(PROJECT)
    expect(resubmitted.step).toBe('DONE')
    expect(resubmitted.evaluations[0]).toMatchObject({ status: 'SUBMITTED', submitCount: 2 })

    const [completed] = await admin.listChangeRequests({ projectId: PROJECT })
    expect(completed.request.status).toBe('COMPLETED')
    expect(completed.request.completedAt).not.toBeNull()
    expect(completed.changes).toHaveLength(2)
    expect(completed.changes[0]).toMatchObject({
      criterionId: criterion('사업 이해도'),
      criterionName: '사업 이해도',
      oldScore: 10,
      newScore: 8,
      oldGradeLabel: '수',
      newGradeLabel: '미',
      changedBy: 3,
    })
    expect(completed.changes[1]).toMatchObject({
      criterionId: null,
      criterionName: null,
      oldComment: '사업 범위를 정확히 이해하고 있으며 시스템 구성안이 구체적임.',
      newComment: '사업 이해도 평가를 바로잡음.',
    })
    // 평가위원도 본인 요청의 변경 내역을 본다.
    expect((await evaluator.listChangeRequests())[0].changes).toHaveLength(2)

    // 다시 잠긴다.
    await expectApiError(evaluator.saveScore(PROJECT, VENDOR_A, criterion('사업 이해도'), { gradeLevelId: grade('수') }), 'CONFLICT')
    // 제출된 평가표에 바뀐 점수가 반영되어 있다(65.5 - 2 = 63.5).
    expect((await admin.getEvaluationSheet(target.id)).qualTotal).toBe(63.5)

    const actions = (await admin.listAuditLogs({ projectId: PROJECT })).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['CHANGE_REQUEST_CREATE', 'CHANGE_REQUEST_APPROVE', 'EVALUATION_RESUBMIT']))
  })

  it('관리자가 등록한 요청은 본인이 승인·반려할 수 없고 다른 관리자가 처리한다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin1 = await browser.as('admin1')
    const admin2 = await browser.as('admin2')
    const index = (await admin1.getResults(PROJECT)).evaluationIndex.find((row) => row.projectEvaluatorId === 2 && row.projectVendorId === VENDOR_C)!

    const requested = await admin1.createChangeRequest(index.evaluationId, '위원이 전화로 정정을 요청함.')
    expect(requested.requestedByName).toBe('전체관리자1')
    const error = await expectApiError(admin1.approveChangeRequest(requested.request.id, '직접 승인'), 'FORBIDDEN')
    expect(error.message).toContain('다른 관리자')
    await expectApiError(admin1.rejectChangeRequest(requested.request.id, '직접 반려'), 'FORBIDDEN')

    const approved = await admin2.approveChangeRequest(requested.request.id, '확인함.')
    expect(approved.request.status).toBe('APPROVED')
    expect(approved.reviewedByName).toBe('전체관리자2')
    expect((await (await browser.as('eval2')).getMyProject(PROJECT)).step).toBe('REEVALUATE')
  })

  it('반려하면 평가는 잠긴 채로 남고 반려 사유가 위원에게 보인다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval3')
    const admin = await browser.as('admin1')
    const target = (await evaluator.getMyProject(PROJECT)).evaluations[0]
    const requested = await evaluator.createChangeRequest(target.id, '다시 보고 싶습니다.')

    await expectApiError(admin.rejectChangeRequest(requested.request.id, ' '), 'VALIDATION')
    await admin.rejectChangeRequest(requested.request.id, '사유가 구체적이지 않습니다.')
    const view = await evaluator.getMyProject(PROJECT)
    expect(view.step).toBe('DONE')
    expect(view.changeRequests[0].request).toMatchObject({ status: 'REJECTED', reviewComment: '사유가 구체적이지 않습니다.' })
    expect(view.evaluations[0].status).toBe('SUBMITTED')
    // 반려된 뒤에는 다시 요청할 수 있다.
    await expect(evaluator.createChangeRequest(target.id, '2번 항목의 등급을 잘못 골랐습니다.')).resolves.toMatchObject({
      request: { status: 'REQUESTED' },
    })
  })
})

describe('결과 확정', () => {
  it('전원이 제출하기 전에는 확정할 수 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const results = await admin.getResults(PROJECT)
    expect(results.confirmChecks.find((item) => item.key === 'all-submitted')?.ok).toBe(false)
    expect(results.confirmed).toBeNull()

    const error = await expectApiError(admin.confirmResults(PROJECT), 'CHECK_FAILED')
    expect(error.details.map((item) => item.key)).toEqual(['all-submitted'])
    expect(error.details[0].message).toContain('평가위원6, 평가위원7')
    expect((await admin.getProject(PROJECT)).project.status).toBe('OPEN')
    expect(browser.db().resultVersions).toEqual([])
  })

  it('처리되지 않은 변경 요청이나 재평가 중인 평가가 있으면 확정할 수 없다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval4')
    const target = (await evaluator.getMyProject(PROJECT)).evaluations[0]
    const requested = await evaluator.createChangeRequest(target.id, '점수를 다시 확인하고 싶습니다.')

    let error = await expectApiError(admin.confirmResults(PROJECT), 'CHECK_FAILED')
    expect(error.details.map((item) => item.key)).toEqual(['change-requests'])

    await admin.approveChangeRequest(requested.request.id, '승인합니다.')
    error = await expectApiError(admin.confirmResults(PROJECT), 'CHECK_FAILED')
    expect(error.details.map((item) => item.key)).toEqual(['all-submitted', 'change-requests'])

    await evaluator.submit(PROJECT)
    await expect(admin.confirmResults(PROJECT)).resolves.toMatchObject({ project: { status: 'CONFIRMED' } })
  })

  it('정량점수나 입찰가격이 빠지면 확정할 수 없고, 계산 불가 사유를 알려준다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const base = await admin.saveBidPrice(VENDOR_B, null)
    // 산식이 최저입찰가격을 쓰므로 한 업체의 입찰가격이 빠지면 모든 업체의 가격점수를 정할 수 없다.
    expect(base.vendors.map((row) => row.priceScore)).toEqual([null, null, null])
    expect(base.vendors[1].priceError).toBe('입찰가격이 입력되지 않았습니다.')
    expect(base.vendors[0].priceError).toContain('다라시스템즈')

    const error = await expectApiError(admin.confirmResults(PROJECT), 'CHECK_FAILED')
    expect(error.details.map((item) => item.key)).toEqual(['price-scores'])
    expect(error.details[0].message).toContain('다라시스템즈: 입찰가격이 입력되지 않았습니다.')

    await expectApiError(admin.saveBidPrice(VENDOR_B, 0), 'VALIDATION')
    await expectApiError(admin.saveBidPrice(VENDOR_B, 1000.5), 'VALIDATION')
    await expectApiError(admin.saveQuantScore(VENDOR_B, 13, { score: 5.5, basis: null }), 'VALIDATION')
    await expectApiError(admin.saveQuantScore(VENDOR_B, 13, { score: 4.125, basis: null }), 'VALIDATION')
    await expectApiError(admin.saveQuantScore(VENDOR_B, 2, { score: 3, basis: null }), 'VALIDATION')
  })

  it('확정하면 점수를 고칠 수 없고, 확정을 취소하고 다시 확정하면 버전이 올라간다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const admin2 = await browser.as('admin2')
    const evaluator = await browser.as('eval1')
    const { view, criterion, grade } = await lookup(evaluator)

    const confirmed = await admin.confirmResults(PROJECT)
    expect(confirmed.project.status).toBe('CONFIRMED')
    expect(confirmed.confirmed?.version).toMatchObject({ versionNo: 1, status: 'CONFIRMED', evaluatorCount: 7, confirmedBy: 1 })
    expect(confirmed.confirmed?.version.settingsSnapshot.settings.trimMode).toBe('TOTAL')
    expect(confirmed.confirmed?.version.settingsSnapshot.criteria).toHaveLength(15)
    // 가나정보기술 89.44(1위), 다라시스템즈 87.23(2위), 마바소프트 82.88(3위, 협상 부적격)
    expect(confirmed.confirmed?.items.map((item) => [item.detail.vendorName, item.totalScore, item.rank, item.negotiationRank, item.negotiationStatus])).toEqual([
      ['가나정보기술', 89.44, 1, 1, 'WAITING'],
      ['다라시스템즈', 87.23, 2, 2, 'WAITING'],
      ['마바소프트', 82.88, 3, null, null],
    ])
    await expectApiError(admin.confirmResults(PROJECT), 'CONFLICT')

    // 확정 후에는 점수에 영향을 주는 것을 아무도 바꿀 수 없다.
    await expectApiError(admin.saveQuantScore(VENDOR_A, 13, { score: 1, basis: null }), 'CONFLICT')
    await expectApiError(admin.saveBidPrice(VENDOR_A, 100_000_000), 'CONFLICT')
    await expectApiError(admin.savePriceFormula(PROJECT, BUILTIN_PRICE_FORMULAS[0].formula, '사유'), 'CONFLICT')
    await expectApiError(admin.updateProject(PROJECT, { ...confirmed.project, estimatedPrice: 1 }), 'CONFLICT')
    await expectApiError(admin.excludeEvaluator(1, '불참'), 'CONFLICT')
    await expectApiError(admin.excludeProjectVendor(VENDOR_C, '포기'), 'CONFLICT')
    await expectApiError(evaluator.saveScore(PROJECT, VENDOR_A, criterion('사업 이해도'), { gradeLevelId: grade('가') }), 'CONFLICT')
    // 확정 상태에서는 변경 요청을 승인할 수 없다(먼저 확정 취소). 반려는 할 수 있다.
    const requested = await evaluator.createChangeRequest(view.evaluations[0].id, '확정 후 요청')
    const blocked = await expectApiError(admin2.approveChangeRequest(requested.request.id, '승인'), 'CONFLICT')
    expect(blocked.message).toContain('확정을 취소')
    await admin2.rejectChangeRequest(requested.request.id, '확정된 결과입니다.')

    // 협상 진행 상태와 비고만 기록할 수 있다.
    const first = confirmed.confirmed!.items[0]
    const third = confirmed.confirmed!.items[2]
    const negotiated = await admin.updateNegotiation(first.id, { status: 'AGREED', note: '1차 협상에서 타결' })
    expect(negotiated).toMatchObject({ negotiationStatus: 'AGREED', negotiationNote: '1차 협상에서 타결', totalScore: 89.44, rank: 1 })
    await expectApiError(admin.updateNegotiation(third.id, { status: 'IN_PROGRESS', note: null }), 'CONFLICT')

    // 확정 취소: 사유 필수. 버전은 취소 상태로 남는다.
    await expectApiError(admin.cancelConfirm(PROJECT, ''), 'VALIDATION')
    const cancelled = await admin.cancelConfirm(PROJECT, '입찰가격 입력 오류를 발견함.')
    expect(cancelled.project.status).toBe('OPEN')
    expect(cancelled.confirmed).toBeNull()
    expect(cancelled.versions).toHaveLength(1)
    expect(cancelled.versions[0]).toMatchObject({ versionNo: 1, status: 'CANCELLED', cancelReason: '입찰가격 입력 오류를 발견함.', cancelledBy: 1 })
    await expectApiError(admin.cancelConfirm(PROJECT, '또 취소'), 'CONFLICT')
    await expectApiError(admin.updateNegotiation(first.id, { status: 'FAILED', note: null }), 'CONFLICT')

    // 다라시스템즈 입찰가격을 400,000,000원으로 고치면 가격점수 20 × 398 ÷ 400 = 19.90, 종합 68.80 + 19.90 = 88.70
    await admin.saveBidPrice(VENDOR_B, 400_000_000)
    const again = await admin.confirmResults(PROJECT)
    expect(again.confirmed?.version).toMatchObject({ versionNo: 2, status: 'CONFIRMED' })
    expect(again.versions.map((row) => [row.versionNo, row.status])).toEqual([
      [2, 'CONFIRMED'],
      [1, 'CANCELLED'],
    ])
    expect(again.confirmed?.items.map((item) => item.totalScore)).toEqual([89.44, 88.7, 82.88])
    // 취소된 1판의 저장본은 그대로다.
    const versionOne = await admin.getResultVersion(cancelled.versions[0].id)
    expect(versionOne.items.map((item) => item.totalScore)).toEqual([89.44, 87.23, 82.88])
    expect(versionOne.items[0].negotiationStatus).toBe('AGREED')

    const actions = (await admin.listAuditLogs({ projectId: PROJECT })).map((row) => row.action)
    expect(actions.filter((action) => action === 'RESULT_CONFIRM')).toHaveLength(2)
    expect(actions).toEqual(expect.arrayContaining(['RESULT_CANCEL', 'NEGOTIATION_UPDATE', 'BID_PRICE_SAVE']))
  })

  it('확정 상태의 집계와 보고서는 저장된 확정 버전의 값으로 만든다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    await expectApiError(admin.logExport(PROJECT, 'RESULT_REPORT', 'PDF'), 'CONFLICT')
    const before = await admin.getResults(PROJECT)
    const confirmed = await admin.confirmResults(PROJECT)
    expect(confirmed.aggregate).toEqual(before.aggregate)

    const report = await admin.getReportData(PROJECT)
    expect(report.confirmed?.confirmedByName).toBe('전체관리자1')
    expect(report.aggregate).toEqual(before.aggregate)
    expect(report.evaluators).toHaveLength(7)
    expect(report.vendors.map((row) => row.bidPrice)).toEqual([470_000_000, 432_000_000, 398_000_000])
    expect(report.priceFormulaText[0]).toContain('기준가격 80% 구간')
    await admin.logExport(PROJECT, 'RESULT_REPORT', 'PDF')
    await admin.logExport(PROJECT, 'TALLY', 'XLSX')
    const exports = await admin.listAuditLogs({ action: 'EXPORT' })
    expect(exports.map((row) => row.after)).toEqual([
      { kind: 'TALLY', format: 'XLSX' },
      { kind: 'RESULT_REPORT', format: 'PDF' },
    ])
  })
})

describe('서약 선행과 이해충돌', () => {
  it('서약 전에는 평가할 수 없고, 이해충돌 "해당 있음"이면 담당자가 처리할 때까지 막힌다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const evaluator = await browser.as('eval7')
    const admin = await browser.as('admin1')
    const { view, criterion, grade } = await lookup(evaluator)
    const save = () => evaluator.saveScore(PROJECT, VENDOR_A, criterion('사업 이해도'), { gradeLevelId: grade('우') })

    expect(view.step).toBe('PLEDGE')
    expect(view.pledgeTemplates.map((row) => row.pledgeType)).toEqual(['SECURITY', 'CONFLICT'])
    let error = await expectApiError(save(), 'CONFLICT')
    expect(error.message).toContain('먼저 제출해야')
    await expectApiError(evaluator.saveOverallComment(PROJECT, VENDOR_A, '의견'), 'CONFLICT')
    await expectApiError(evaluator.submit(PROJECT), 'CONFLICT')

    // 성명이 계정과 다르면 제출되지 않는다.
    await expectApiError(evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName: '평가위원1' }), 'VALIDATION')
    expect((await evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName: '평가위원7' })).step).toBe('PLEDGE')
    await expectApiError(evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName: '평가위원7' }), 'CONFLICT')
    // 한 가지만 내서는 평가할 수 없다.
    await expectApiError(save(), 'CONFLICT')

    await expectApiError(evaluator.signPledge(PROJECT, 'CONFLICT', { templateId: 2, signerName: '평가위원7' }), 'VALIDATION')
    await expectApiError(evaluator.signPledge(PROJECT, 'CONFLICT', { templateId: 2, signerName: '평가위원7', hasConflict: true, conflictDetail: ' ' }), 'VALIDATION')
    const held = await evaluator.signPledge(PROJECT, 'CONFLICT', { templateId: 2,
      signerName: '평가위원7',
      hasConflict: true,
      conflictDetail: '2년 전 참가업체의 자문을 수행함.',
    })
    expect(held.step).toBe('CONFLICT_HOLD')
    error = await expectApiError(save(), 'CONFLICT')
    expect(error.message).toContain('이해충돌')
    expect((await evaluator.listMyProjects())[0].step).toBe('CONFLICT_HOLD')

    const row = (await admin.getProgress(PROJECT)).rows.find((item) => item.userName === '평가위원7')!
    expect(row.pledgeState).toBe('CONFLICT')

    // 잘못 고른 경우: 관리자가 서약을 초기화하면 다시 서약할 수 있다.
    const reset = await admin.resetPledges(row.projectEvaluator.id)
    expect(reset).toMatchObject({ pledgeState: 'NONE', pledges: [] })
    expect((await evaluator.getMyProject(PROJECT)).step).toBe('PLEDGE')
    await evaluator.signPledge(PROJECT, 'SECURITY', { templateId: 1, signerName: '평가위원7' })
    const ready = await evaluator.signPledge(PROJECT, 'CONFLICT', { templateId: 2, signerName: '평가위원7', hasConflict: false })
    expect(ready.step).toBe('EVALUATE')
    expect(ready.vendors[0].proposals).toHaveLength(1)
    await expect(save()).resolves.toMatchObject({ step: 'EVALUATE' })

    // 초기화된 서약은 지워지지 않고 무효 표시로 남는다.
    expect(browser.db().pledges.filter((pledge) => pledge.projectEvaluatorId === 7 && pledge.voidedAt !== null)).toHaveLength(2)
    const actions = (await admin.listAuditLogs({ projectId: PROJECT })).map((item) => item.action)
    expect(actions).toEqual(expect.arrayContaining(['PLEDGE_SIGN', 'PLEDGE_RESET']))
  })

  it('제외된 위원은 평가할 수 없고 집계와 확정 점검에서 빠진다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval6')
    const { criterion, grade } = await lookup(evaluator)

    await expectApiError(admin.excludeEvaluator(6, ''), 'VALIDATION')
    await admin.excludeEvaluator(6, '이해충돌 확인')
    await admin.excludeEvaluator(7, '불참')
    await expectApiError(admin.excludeEvaluator(7, '다시 제외'), 'CONFLICT')

    const view = await evaluator.getMyProject(PROJECT)
    expect(view).toMatchObject({ step: 'EXCLUDED', vendors: [], criteria: [], evaluations: [] })
    await expectApiError(evaluator.saveScore(PROJECT, VENDOR_B, criterion('일정·품질 관리'), { gradeLevelId: grade('우') }), 'FORBIDDEN')

    // 남은 5명이 모두 제출했으므로 확정할 수 있다.
    const results = await admin.getResults(PROJECT)
    expect(results.confirmChecks.every((item) => item.ok)).toBe(true)
    expect(results.aggregate.evaluatorCount).toBe(5)
    expect((await admin.getProject(PROJECT)).evaluatorCount).toBe(5)
    await expect(admin.confirmResults(PROJECT)).resolves.toMatchObject({ project: { status: 'CONFIRMED' } })
  })
})

describe('평가 개시 후 평가기준 잠금', () => {
  it('평가중에는 평가항목, 등급, 집계 설정, 참가업체 구성을 바꿀 수 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const bundle = await admin.getCriteria(PROJECT)
    const before = JSON.stringify([browser.db().criteria, browser.db().gradeLevels])

    const error = await expectApiError(admin.saveCriteria(PROJECT, [{ evalType: 'QUAL', name: '새 항목', description: null, maxScore: 100, scoringMethod: 'GRADE' }]), 'CONFLICT')
    expect(error.message).toContain('평가가 시작되어 평가기준을 바꿀 수 없습니다')
    await expectApiError(admin.saveGradeLevels(PROJECT, { mode: 'RATIO', levels: [{ label: '상', ratio: 100 }, { label: '하', ratio: 50 }], scores: [] }), 'CONFLICT')
    const { priceFormula: _formula, ...settings } = bundle.project
    await expectApiError(admin.saveSettings(PROJECT, { ...settings, trimMode: 'NONE' }), 'CONFLICT')
    await expectApiError(admin.copyCriteriaFrom(PROJECT, 99), 'CONFLICT')
    await expectApiError(admin.addProjectVendor(PROJECT, 1), 'CONFLICT')
    await expectApiError(admin.removeProjectVendor(VENDOR_A), 'CONFLICT')
    await expectApiError(admin.deleteProposal(1), 'CONFLICT')
    await expectApiError(admin.unassignEvaluator(7), 'CONFLICT')
    // 평가가 입력된 뒤에는 개시를 취소할 수 없다.
    await expectApiError(admin.cancelOpen(PROJECT), 'CONFLICT')
    expect(JSON.stringify([browser.db().criteria, browser.db().gradeLevels])).toBe(before)
    expect(browser.db().projects[0].trimMode).toBe('TOTAL')
  })

  it('평가중에는 기본정보 중 평가 일시·장소와 추정가격·사업예산만 바꿀 수 있고 전후 값이 기록된다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const { project } = await admin.getProject(PROJECT)

    await expectApiError(admin.updateProject(PROJECT, { ...project, name: '다른 사업명' }), 'CONFLICT')
    await expectApiError(admin.updateProject(PROJECT, { ...project, departmentId: 1 }), 'CONFLICT')
    await expectApiError(admin.updateProject(PROJECT, { ...project, estimatedPrice: 0 }, '정정'), 'VALIDATION')
    // 일시와 장소만 바꾸면 사유가 필요 없고, 금액을 바꾸려면 사유를 적어야 한다.
    await admin.updateProject(PROJECT, { ...project, evalPlace: '본관 4층 회의실' })
    for (const amounts of [{ estimatedPrice: 480_000_000 }, { budgetAmount: 600_000_000 }]) {
      const error = await expectApiError(admin.updateProject(PROJECT, { ...project, ...amounts }, '  '), 'VALIDATION')
      expect(error.message).toContain('변경 사유')
    }
    const updated = await admin.updateProject(PROJECT, { ...project, estimatedPrice: 480_000_000, evalPlace: '본관 5층 회의실' }, '추정가격 산정 오류를 바로잡음.')
    expect(updated).toMatchObject({ estimatedPrice: 480_000_000, evalPlace: '본관 5층 회의실', name: project.name })

    const [log] = await admin.listAuditLogs({ action: 'PROJECT_UPDATE' })
    expect(log.before).toMatchObject({ estimatedPrice: 500_000_000 })
    expect(log.after).toMatchObject({ estimatedPrice: 480_000_000, reason: '추정가격 산정 오류를 바로잡음.' })
  })

  it('준비 상태에서는 평가기준을 고칠 수 있고, 입력된 평가가 없으면 개시를 취소할 수 있다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const bundle = await admin.getCriteria(PROJECT)
    expect(bundle.totals).toEqual({ qual: 70, quant: 10, price: 20, all: 100 })

    // 기존 항목을 그대로 다시 저장하면 id가 유지된다.
    const tops = bundle.criteria.filter((row) => row.parentId === null)
    const items = tops.map((top) => {
      const children = bundle.criteria.filter((row) => row.parentId === top.id)
      return {
        id: top.id,
        evalType: top.evalType,
        name: top.name,
        description: top.description,
        maxScore: top.maxScore,
        scoringMethod: top.scoringMethod,
        children: children.map((row) => ({
          id: row.id,
          evalType: row.evalType,
          name: row.name,
          description: row.description,
          maxScore: row.maxScore,
          scoringMethod: row.scoringMethod,
        })),
      }
    })
    const resaved = await admin.saveCriteria(PROJECT, items)
    expect(resaved.criteria).toEqual(bundle.criteria)

    // 배점을 고쳐 합계가 총점과 달라지면 개시 전 점검에 걸린다.
    items[0].children[0].maxScore = 15
    expect((await admin.saveCriteria(PROJECT, items)).totals.all).toBe(105)
    const failed = await expectApiError(admin.openProject(PROJECT), 'CHECK_FAILED')
    expect(failed.details.map((item) => item.key)).toEqual(['criteria-total'])
    expect(failed.details[0].target).toEqual({ tab: 'criteria' })
    items[0].children[0].maxScore = 10
    await admin.saveCriteria(PROJECT, items)

    // 세부항목의 유형이 평가부문과 다르거나 가격 항목이 2개면 저장되지 않는다.
    await expectApiError(
      admin.saveCriteria(PROJECT, [{ evalType: 'QUAL', name: '부문', description: null, maxScore: null, scoringMethod: null, children: [{ evalType: 'QUANT', name: '세부', description: null, maxScore: 10, scoringMethod: null }] }]),
      'VALIDATION',
    )
    await expectApiError(
      admin.saveCriteria(PROJECT, [
        { evalType: 'PRICE', name: '가격1', description: null, maxScore: 10, scoringMethod: null },
        { evalType: 'PRICE', name: '가격2', description: null, maxScore: 10, scoringMethod: null },
      ]),
      'VALIDATION',
    )

    expect((await admin.checkOpen(PROJECT)).every((item) => item.ok)).toBe(true)
    expect((await admin.openProject(PROJECT)).status).toBe('OPEN')
    await expectApiError(admin.openProject(PROJECT), 'CONFLICT')
    await expectApiError(admin.saveCriteria(PROJECT, items), 'CONFLICT')
    const cancelled = await admin.cancelOpen(PROJECT)
    expect(cancelled).toMatchObject({ status: 'DRAFT', openedAt: null })
    await expect(admin.saveCriteria(PROJECT, items)).resolves.toMatchObject({ totals: { all: 100 } })

    const actions = (await admin.listAuditLogs({ projectId: PROJECT })).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['CRITERIA_UPDATE', 'PROJECT_OPEN', 'PROJECT_OPEN_CANCEL']))
  })

  it('개시 전 점검은 어긋난 항목을 모두 알려준다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const created = await admin.createProject({
      code: '20270002',
      name: '새 사업',
      departmentId: 1,
      description: null,
      budgetAmount: null,
      estimatedPrice: null,
      evalAt: null,
      evalPlace: null,
    })
    expect(created).toMatchObject({ status: 'DRAFT', totalScore: 100, decimalPlaces: 2, priceFormula: null })
    await expectApiError(admin.createProject({ ...created, code: '20270001' }), 'VALIDATION')

    let checks = await admin.checkOpen(created.id)
    expect(checks.filter((item) => !item.ok).map((item) => item.key)).toEqual(['criteria-total', 'qual-criteria', 'vendors', 'evaluators'])

    // 샘플 사업의 평가기준을 복사해 오면 가격 산식도 따라오고, 추정가격이 없어서 걸린다.
    const copied = await admin.copyCriteriaFrom(created.id, PROJECT)
    expect(copied.totals.all).toBe(100)
    expect(copied.project.priceFormula?.name).toBe('기준가격 80% 구간')
    expect(copied.criteria.every((row) => row.projectId === created.id)).toBe(true)
    checks = await admin.checkOpen(created.id)
    const inputs = checks.find((item) => item.key === 'price-inputs')
    expect(inputs).toMatchObject({ ok: false, target: { tab: 'info' } })
    expect(inputs?.message).toContain('추정가격')
    expect(inputs?.message).not.toContain('사업예산')
    // 사본이므로 원본 사업의 평가기준은 그대로다.
    expect((await admin.getCriteria(PROJECT)).criteria).toHaveLength(15)
  })
})

describe('가격 산식 변경', () => {
  const lowestRatio: PriceFormula = { ...BUILTIN_PRICE_FORMULAS[0].formula, name: '최저가 비율(수정)' }

  it('평가중에는 사유가 있어야 바뀌고, 변경 전후 산식과 가격점수가 기록된다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const current = (await admin.getProject(PROJECT)).project.priceFormula!

    const noReason = await expectApiError(admin.savePriceFormula(PROJECT, lowestRatio), 'VALIDATION')
    expect(noReason.message).toContain('변경 사유')
    await expectApiError(admin.savePriceFormula(PROJECT, lowestRatio, '   '), 'VALIDATION')
    // 오류가 있는 산식은 사유가 있어도 저장되지 않는다.
    const broken: PriceFormula = { ...lowestRatio, branches: [{ condition: null, expression: '배점 × (최저입찰가 ÷ 입찰가격' }] }
    await expectApiError(admin.savePriceFormula(PROJECT, broken, '고침'), 'VALIDATION')
    await expectApiError(admin.savePriceFormula(PROJECT, null, '비움'), 'VALIDATION')
    expect((await admin.getProject(PROJECT)).project.priceFormula).toEqual(current)
    expect(await admin.listPriceFormulaChanges(PROJECT)).toEqual([])

    // 같은 산식을 다시 저장하는 것은 변경이 아니다.
    await admin.savePriceFormula(PROJECT, current)
    expect(await admin.listPriceFormulaChanges(PROJECT)).toEqual([])

    const saved = await admin.savePriceFormula(PROJECT, lowestRatio, '대학 규정이 최저가 비율 방식임을 확인함.')
    expect(saved.priceFormula?.name).toBe('최저가 비율(수정)')
    const changes = await admin.listPriceFormulaChanges(PROJECT)
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      projectId: PROJECT,
      reason: '대학 규정이 최저가 비율 방식임을 확인함.',
      changedBy: 1,
      changedByName: '전체관리자1',
      before: { name: '기준가격 80% 구간' },
      after: { name: '최저가 비율(수정)' },
    })
    // 가나정보기술 16.94, 다라시스템즈 18.43은 그대로이고 마바소프트만 19.98 → 20.00으로 달라진다.
    expect(changes[0].scoreComparison).toEqual([
      { projectVendorId: VENDOR_A, vendorName: '가나정보기술', before: 16.94, after: 16.94 },
      { projectVendorId: VENDOR_B, vendorName: '다라시스템즈', before: 18.43, after: 18.43 },
      { projectVendorId: VENDOR_C, vendorName: '마바소프트', before: 19.98, after: 20 },
    ])
    expect((await admin.getBaseScores(PROJECT)).vendors.map((row) => row.priceScore)).toEqual([16.94, 18.43, 20])

    const [log] = await admin.listAuditLogs({ action: 'PRICE_FORMULA_UPDATE' })
    expect(log).toMatchObject({ actorName: '전체관리자1', projectId: PROJECT })
    expect(log.after).toMatchObject({ reason: '대학 규정이 최저가 비율 방식임을 확인함.' })
    // 보고서에도 변경 기록이 실린다.
    expect((await admin.getReportData(PROJECT)).priceFormulaChanges).toHaveLength(1)
    // 평가위원은 가격 산식을 바꿀 수 없다.
    await expectApiError((await browser.as('eval1')).savePriceFormula(PROJECT, current, '사유'), 'FORBIDDEN')
  })

  it('준비 상태에서는 사유 없이 바뀌고 변경 기록 대신 접속·변경 기록에만 남는다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const saved = await admin.savePriceFormula(PROJECT, lowestRatio)
    expect(saved.priceFormula?.name).toBe('최저가 비율(수정)')
    expect(await admin.listPriceFormulaChanges(PROJECT)).toEqual([])
    expect(await admin.listAuditLogs({ action: 'PRICE_FORMULA_UPDATE' })).toHaveLength(1)
  })

  it('직접 입력 방식은 사유가 있어야 저장되고, 가격점수와 산정 근거를 업체별로 입력한다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const manual: PriceFormula = { mode: 'MANUAL', name: '직접 입력', description: null, definitions: [], branches: [], clampToRange: false, grammarVersion: 1 }
    // 산식 방식일 때는 가격점수를 직접 넣을 수 없다.
    await expectApiError(admin.saveManualPriceScore(VENDOR_A, { score: 18, basis: '통보' }), 'CONFLICT')
    await expectApiError(admin.savePriceFormula(PROJECT, manual), 'VALIDATION')
    await admin.savePriceFormula(PROJECT, { ...manual, description: '조달청에서 가격점수를 통보받는 사업' })

    await expectApiError(admin.saveManualPriceScore(VENDOR_A, { score: 20.5, basis: '통보' }), 'VALIDATION')
    await admin.saveManualPriceScore(VENDOR_A, { score: 18, basis: '통보 공문' })
    await admin.saveManualPriceScore(VENDOR_B, { score: 19, basis: null })
    const base = await admin.getBaseScores(PROJECT)
    expect(base.vendors.map((row) => row.priceScore)).toEqual([18, 19, null])
    expect(base.vendors[2].priceError).toContain('가격점수가 입력되지 않았습니다')
    const check = (await admin.getResults(PROJECT)).confirmChecks.find((item) => item.key === 'price-scores')
    expect(check?.ok).toBe(false)
    expect(check?.message).toContain('다라시스템즈: 가격점수의 산정 근거가 입력되지 않았습니다.')
    expect(check?.message).toContain('마바소프트: 가격점수가 입력되지 않았습니다.')
  })

  it('보관함의 기본 제공 산식은 고치거나 지울 수 없고, 사본은 저장할 수 있다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const templates = await admin.listPriceFormulaTemplates()
    expect(templates.map((row) => [row.name, row.isBuiltin])).toEqual([
      ['최저가 비율', true],
      ['기준가격 80% 구간', true],
    ])
    await expectApiError(admin.savePriceFormulaTemplate({ id: templates[0].id, name: '고친 이름', formula: templates[0].formula }), 'CONFLICT')
    await expectApiError(admin.deletePriceFormulaTemplate(templates[1].id), 'CONFLICT')
    await expectApiError(admin.savePriceFormulaTemplate({ name: '최저가 비율', formula: templates[0].formula }), 'VALIDATION')

    const copy = await admin.savePriceFormulaTemplate({ name: '우리 대학 산식', formula: { ...templates[1].formula, clampToRange: true } })
    expect(copy).toMatchObject({ isBuiltin: false, createdBy: 1, formula: { clampToRange: true } })
    // 사업은 보관함을 참조하지 않고 복사해 두므로, 보관함을 고쳐도 사업의 산식은 바뀌지 않는다.
    expect((await admin.getProject(PROJECT)).project.priceFormula?.clampToRange).toBe(false)
    await admin.deletePriceFormulaTemplate(copy.id)
    expect(await admin.listPriceFormulaTemplates()).toHaveLength(2)
    const actions = (await admin.listAuditLogs()).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['PRICE_FORMULA_TEMPLATE_SAVE', 'PRICE_FORMULA_TEMPLATE_DELETE']))
  })
})

describe('제출 전 점수 비공개', () => {
  it('관리자는 작성 중인 평가표를 볼 수 없고 진행률만 본다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const drafts = browser.db().evaluations.filter((row) => row.status === 'DRAFT')
    expect(drafts).toHaveLength(2)
    for (const draft of drafts) {
      const error = await expectApiError(admin.getEvaluationSheet(draft.id), 'FORBIDDEN')
      expect(error.message).toContain('제출되지 않은 평가는 볼 수 없습니다')
    }

    const progress = await admin.getProgress(PROJECT)
    // 진행현황에는 점수가 한 글자도 실리지 않는다.
    expect(JSON.stringify(progress)).not.toMatch(/"score"|"scores"|"total":\s*\d+\.\d|overallComment/)
    expect(progress).toMatchObject({ activeCount: 7, submittedCount: 5 })
    const sixth = progress.rows.find((row) => row.userName === '평가위원6')!
    expect(sixth.cells).toEqual([
      { projectVendorId: VENDOR_A, state: 'DRAFT', filled: 8, total: 8 },
      { projectVendorId: VENDOR_B, state: 'DRAFT', filled: 5, total: 8 },
      { projectVendorId: VENDOR_C, state: 'NOT_STARTED', filled: 0, total: 8 },
    ])
    expect(sixth).toMatchObject({ pledgeState: 'DONE', allSubmitted: false })
    const seventh = progress.rows.find((row) => row.userName === '평가위원7')!
    expect(seventh).toMatchObject({ pledgeState: 'NONE', allSubmitted: false, lastSeenAt: null })

    // 평가표 목록, 집계표의 대응표, 집계에도 제출된 15장(5명 × 3곳)만 들어간다.
    const sheets = await admin.getEvaluationSheets(PROJECT)
    expect(sheets).toHaveLength(15)
    expect(sheets.some((sheet) => sheet.evaluatorName === '평가위원6')).toBe(false)
    expect(await admin.getEvaluationSheets(PROJECT, { projectEvaluatorId: 6 })).toEqual([])
    const results = await admin.getResults(PROJECT)
    expect(results.evaluationIndex).toHaveLength(15)
    expect(results.aggregate.evaluatorCount).toBe(5)
    expect(results.aggregate.vendors.every((vendor) => vendor.evaluatorTotals.length === 5)).toBe(true)
    // 5명 중 최고·최저를 뺀 3명의 평균: 63.50, 61.83, 55.00
    expect(results.aggregate.vendors.map((vendor) => vendor.qualScore)).toEqual([63.5, 61.83, 55])
    expect(results.aggregate.vendors.map((vendor) => vendor.totalScore)).toEqual([89.94, 88.26, 82.48])

    // 제출된 평가표는 볼 수 있다.
    const sheet = await admin.getEvaluationSheet(results.evaluationIndex[0].evaluationId)
    expect(sheet).toMatchObject({ evaluatorName: '평가위원1', vendorName: '가나정보기술', qualTotal: 65.5, qualMax: 70 })
    expect(sheet.scores).toHaveLength(8)
    expect(sheet.criteria.every((row) => row.evalType === 'QUAL')).toBe(true)
  })
})
