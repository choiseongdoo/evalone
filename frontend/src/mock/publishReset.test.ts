/** 사업번호 자동 부여, 게시 중지·시작, 평가 초기화의 업무 규칙(AGENTS.md 5장 3번, 12번) */
import { describe, expect, it } from 'vitest'
import type { Api } from '../api/contract'
import { mutateDb } from './store'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1
const BASIC = { name: '새 사업', departmentId: 1, description: null, budgetAmount: null, estimatedPrice: null, evalAt: null, evalPlace: null }

/** 배정 순서대로 붙은 id라 평가위원N의 배정 id는 N이다. */
const EVAL1 = 1
const EVAL6 = 6

async function scoreAll(api: Api): Promise<void> {
  const view = await api.getMyProject(PROJECT)
  const parents = new Set(view.criteria.map((row) => row.parentId))
  for (const vendor of view.vendors) {
    for (const leaf of view.criteria.filter((row) => !parents.has(row.id))) {
      await api.saveScore(PROJECT, vendor.projectVendorId, leaf.id, { gradeLevelId: view.gradeLevels[1].id })
    }
    await api.saveOverallComment(PROJECT, vendor.projectVendorId, '다시 본 의견')
  }
}

describe('사업번호 자동 부여', () => {
  it('비워 두면 다음 연번을 매기고, 직접 적은 번호도 쓸 수 있으며, 수정할 때는 비울 수 없다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    const dept = await browser.as('dept1')
    const first = await admin.createProject({ ...BASIC, code: '  ' })
    expect(first.code).toBe('20270002')
    expect((await dept.createProject({ ...BASIC, departmentId: 2, code: '' })).code).toBe('20270003')
    expect((await admin.createProject({ ...BASIC, code: '연구-7' })).code).toBe('연구-7')
    expect((await admin.createProject({ ...BASIC, code: '' })).code).toBe('20270004')
    await expectApiError(admin.updateProject(first.id, { ...BASIC, code: '' }), 'VALIDATION')
  })
})

describe('게시 중지와 시작', () => {
  it('중지하면 평가위원은 아무것도 할 수 없고, 다시 시작하면 입력한 내용에서 이어 간다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const writing = await browser.as('eval6')
    const submitted = await browser.as('eval1')
    const unsigned = await browser.as('eval7')
    const before = await writing.getMyProject(PROJECT)
    const mine = await submitted.getMyProject(PROJECT)
    const request = await submitted.createChangeRequest(mine.evaluations[0].id, '사유')

    await expectApiError(admin.setPublished(PROJECT, true), 'CONFLICT')
    await expectApiError(admin.setPublished(PROJECT, false, ' '), 'VALIDATION')
    expect(await admin.setPublished(PROJECT, false, '파일 확인')).toMatchObject({ status: 'OPEN', isPublished: false })

    const stopped = await writing.getMyProject(PROJECT)
    expect(stopped).toMatchObject({ step: 'SUSPENDED', vendors: [], criteria: [], quantCriteria: [], quantScores: [], gradeLevels: [], evaluations: [], changeRequests: [] })
    expect(JSON.stringify(stopped)).not.toContain('파일 확인')
    expect((await writing.listMyProjects())[0]).toMatchObject({ step: 'SUSPENDED', vendorCount: 0 })
    expect(await submitted.listChangeRequests()).toEqual([])
    const vendorId = before.vendors[0].projectVendorId
    const leafId = before.criteria.find((row) => row.maxScore !== null)!.id
    const template = (await unsigned.getMyProject(PROJECT)).pledgeTemplates[0]
    for (const blocked of [
      () => writing.saveScore(PROJECT, vendorId, leafId, { gradeLevelId: before.gradeLevels[0].id }),
      () => writing.saveOverallComment(PROJECT, vendorId, '의견'),
      () => writing.checkSubmit(PROJECT),
      () => writing.submit(PROJECT),
      () => writing.openProposal(before.vendors[0].proposals[0].id),
      () => submitted.createChangeRequest(mine.evaluations[1].id, '사유'),
      () => submitted.logExport(PROJECT, 'EVALUATION_SHEET', 'PDF'),
      () => unsigned.signPledge(PROJECT, template.pledgeType, { templateId: template.id, signerName: '평가위원7' }),
    ]) {
      expect((await expectApiError(blocked(), 'CONFLICT')).message).toContain('게시를 중지')
    }
    await expectApiError(
      admin.sendEvaluatorMail(PROJECT, { projectEvaluatorIds: [EVAL6], subject: '제목', body: '본문', appBaseUrl: 'https://eval.example.com' }),
      'CONFLICT',
    )
    // 관리자의 일은 막지 않는다.
    await admin.rejectChangeRequest(request.request.id, '유지')

    await admin.setPublished(PROJECT, true)
    const resumed = await writing.getMyProject(PROJECT)
    expect(resumed.step).toBe(before.step)
    expect(resumed.evaluations).toEqual(before.evaluations)
    const actions = (await admin.listAuditLogs({ projectId: PROJECT })).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['PROJECT_PUBLISH_STOP', 'PROJECT_PUBLISH_START']))
  })

  it('준비 상태에서는 쓸 수 없고, 확정한 뒤에는 쓸 수 있으며, 평가위원은 쓸 수 없다', async () => {
    const ready = await openBrowser('READY')
    await expectApiError((await ready.as('admin1')).setPublished(PROJECT, false, '사유'), 'CONFLICT')
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    await admin.setPublished(PROJECT, false, '확정 준비')
    await admin.confirmResults(PROJECT)
    expect((await admin.getProject(PROJECT)).project).toMatchObject({ status: 'CONFIRMED', isPublished: false })
    await admin.setPublished(PROJECT, true)
    const evaluator = await browser.as('eval1')
    await expectApiError(evaluator.setPublished(PROJECT, false, '사유'), 'FORBIDDEN')
    expect((await evaluator.getMyProject(PROJECT)).step).toBe('DONE')
  })

  it('이 기능이 생기기 전에 저장한 자료는 게시 중으로 읽는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    mutateDb(browser.storage, (db) => {
      delete (db.projects[0] as { isPublished?: boolean }).isPublished
    })
    expect(browser.db().projects[0].isPublished).toBe(true)
  })
})

describe('평가 초기화', () => {
  it('제출한 평가를 지우고 처음부터 다시 받으며, 지운 점수는 기록에 남는다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval1')
    const other = await browser.as('eval2')
    const otherBefore = await other.getMyProject(PROJECT)
    const before = await evaluator.getMyProject(PROJECT)
    const request = await evaluator.createChangeRequest(before.evaluations[0].id, '사유')

    await expectApiError(admin.resetEvaluations(EVAL1, ' '), 'VALIDATION')
    const { reset } = await admin.resetEvaluations(EVAL1, '가나정보기술 제안서를 잘못 봄')
    expect(reset.items).toHaveLength(3)
    expect(reset.items[0]).toMatchObject({ vendorName: '가나정보기술', status: 'SUBMITTED', filled: 8 })
    expect(reset.items[0].submitted!.scores.map((row) => row.score)).toEqual(before.evaluations[0].scores.map((row) => row.score))
    expect(reset.items[0].submitted!.overallComment).toBe(before.evaluations[0].overallComment)

    const after = await evaluator.getMyProject(PROJECT)
    expect(after).toMatchObject({ step: 'EVALUATE', evaluations: [], resetAt: reset.resetAt })
    expect(after.pledges).toHaveLength(2)
    expect(after.changeRequests[0].request).toMatchObject({ id: request.request.id, status: 'CANCELLED', completedAt: reset.resetAt })
    // 사유에는 업체명이 들어갈 수 있으므로 위원에게 보내지 않는다.
    expect(JSON.stringify(after)).not.toContain('가나정보기술')
    expect(await other.getMyProject(PROJECT)).toEqual(otherBefore)

    const row = (await admin.getProgress(PROJECT)).rows.find((item) => item.projectEvaluator.id === EVAL1)!
    expect(row.cells.every((cell) => cell.state === 'NOT_STARTED' && cell.filled === 0)).toBe(true)
    expect(row.projectEvaluator.submittedAt).toBeNull()
    await expectApiError(admin.approveChangeRequest(request.request.id, '확인'), 'CONFLICT')
    await expectApiError(admin.confirmResults(PROJECT), 'CHECK_FAILED')
    await expectApiError(admin.resetEvaluations(EVAL1, '사유'), 'CONFLICT')

    await scoreAll(evaluator)
    expect(await evaluator.submit(PROJECT)).toMatchObject({ step: 'DONE', resetAt: null })
    expect((await admin.confirmResults(PROJECT)).confirmed).not.toBeNull()
    await expectApiError(admin.resetEvaluations(EVAL1, '사유'), 'CONFLICT')
    expect(await admin.listEvaluationResets(PROJECT)).toHaveLength(1)
    expect((await admin.listAuditLogs({ action: 'EVALUATION_RESET' }))[0].after).toMatchObject({ evaluatorName: '평가위원1', cancelledRequestCount: 1 })
  })

  it('초기화하기 전의 화면에서 보낸 저장은 거부한다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const evaluator = await browser.as('eval6')
    const old = await evaluator.getMyProject(PROJECT)
    const vendorId = old.vendors[0].projectVendorId
    const score = old.evaluations[0].scores[0]
    const save = (resetAt: string | null) =>
      evaluator.saveScore(PROJECT, vendorId, score.criterionId, { gradeLevelId: score.gradeLevelId }, resetAt)
    await save(old.resetAt)
    await admin.resetEvaluations(EVAL6, '사유')
    await expectApiError(save(old.resetAt), 'CONFLICT')
    await expectApiError(evaluator.saveOverallComment(PROJECT, vendorId, '옛 의견', old.resetAt), 'CONFLICT')
    const now = await evaluator.getMyProject(PROJECT)
    expect(now.evaluations).toEqual([])
    expect((await save(now.resetAt)).evaluations).toHaveLength(1)
  })

  it('제출하지 않은 점수는 기록에 남기지 않고, 재평가 중이면 승인 시점의 점수만 남긴다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const draft = await admin.resetEvaluations(EVAL6, '다시 평가')
    expect(draft.reset.items.length).toBeGreaterThan(0)
    expect(draft.reset.items.every((item) => item.submitted === null)).toBe(true)

    const evaluator = await browser.as('eval1')
    const before = await evaluator.getMyProject(PROJECT)
    const target = before.evaluations[0]
    const request = await evaluator.createChangeRequest(target.id, '사유')
    await admin.approveChangeRequest(request.request.id, '확인')
    await evaluator.saveOverallComment(PROJECT, target.projectVendorId, '제출하지 않은 의견')
    const reopened = await admin.resetEvaluations(EVAL1, '다시 평가')
    const item = reopened.reset.items.find((row) => row.evaluationId === target.id)!
    expect(item.status).toBe('REOPENED')
    expect(item.submitted!.overallComment).toBe(target.overallComment)
    expect(JSON.stringify(browser.db().evaluationResets)).not.toContain('제출하지 않은 의견')
  })

  it('입력이 없는 위원과 제외된 위원은 초기화할 수 없고, 평가위원은 쓸 수 없다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    await expectApiError(admin.resetEvaluations(7, '사유'), 'CONFLICT')
    await admin.excludeEvaluator(EVAL1, '사유')
    await expectApiError(admin.resetEvaluations(EVAL1, '사유'), 'CONFLICT')
    await expectApiError((await browser.as('eval2')).resetEvaluations(2, '사유'), 'FORBIDDEN')
  })

  it('제외된 업체에만 입력한 위원도 초기화할 수 있다고 알리고, 고른 것을 모두 지운 위원은 없다고 알린다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    const rowOf = async (id: number) => (await admin.getProgress(PROJECT)).rows.find((row) => row.projectEvaluator.id === id)!
    expect((await rowOf(7)).hasInput).toBe(false)
    const evaluator = await browser.as('eval6')
    for (const evaluation of (await evaluator.getMyProject(PROJECT)).evaluations) {
      await admin.excludeProjectVendor(evaluation.projectVendorId, '포기')
    }
    const row = await rowOf(EVAL6)
    expect(row.cells.every((cell) => cell.state === 'NOT_STARTED')).toBe(true)
    expect(row.hasInput).toBe(true)
    await admin.resetEvaluations(EVAL6, '사유')
    expect((await rowOf(EVAL6)).hasInput).toBe(false)
  })

  it('제외된 업체의 평가도 지워 복구해도 예전 점수가 되살아나지 않는다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const admin = await browser.as('admin1')
    await admin.excludeProjectVendor(2, '포기')
    expect((await admin.resetEvaluations(EVAL1, '사유')).reset.items).toHaveLength(3)
    await admin.restoreProjectVendor(2)
    expect((await (await browser.as('eval1')).getMyProject(PROJECT)).evaluations).toEqual([])
  })

  it('저장소는 기록 없는 초기화와 초기화 기록의 수정을 거부한다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const clear = () =>
      mutateDb(browser.storage, (db) => {
        db.scores = db.scores.filter((row) => row.evaluationId !== 1)
        Object.assign(db.evaluations[0], { status: 'DRAFT', overallComment: null })
      })
    expect(clear).toThrow('초기화 기록 없이')
    await (await browser.as('admin1')).resetEvaluations(EVAL1, '사유')
    expect(() => mutateDb(browser.storage, (db) => void (db.evaluationResets[0].reason = '다른 사유'))).toThrow('추가만')
  })

  it('모두 초기화하면 개시를 취소할 수 있지만, 변경 요청 기록이 있으면 취소할 수 없다', async () => {
    for (const withRequest of [false, true]) {
      const browser = await openBrowser('IN_PROGRESS')
      const admin = await browser.as('admin1')
      if (withRequest) {
        const evaluator = await browser.as('eval1')
        await evaluator.createChangeRequest((await evaluator.getMyProject(PROJECT)).evaluations[0].id, '사유')
      }
      for (const row of (await admin.getProgress(PROJECT)).rows) {
        if (row.cells.some((cell) => cell.state !== 'NOT_STARTED')) await admin.resetEvaluations(row.projectEvaluator.id, '기준을 고침')
      }
      if (withRequest) expect((await expectApiError(admin.cancelOpen(PROJECT), 'CONFLICT')).message).toContain('변경 요청 기록')
      else expect((await admin.cancelOpen(PROJECT)).status).toBe('DRAFT')
    }
  })
})
