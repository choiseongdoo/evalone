/** 평가위원 안내 메일(선택 기능). 프로토타입은 보내지 않고 기록만 한다. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_MAIL_BODY, DEFAULT_MAIL_SUBJECT } from '../domain/mailTemplate'
import { StorageRuleError, mutateDb } from './store'
import { expectApiError, openBrowser } from './testkit'

const PROJECT = 1
const INPUT = { projectEvaluatorIds: [1, 5], subject: DEFAULT_MAIL_SUBJECT, body: DEFAULT_MAIL_BODY, appBaseUrl: 'https://eval.example.com/' }

describe('평가위원 안내 메일', () => {
  it('위원마다 문안을 채워 기록하고, 접속·변경 기록에는 본문을 남기지 않는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const dept1 = await browser.as('dept1')
    const sent = await dept1.sendEvaluatorMail(PROJECT, INPUT)
    expect(sent.map((row) => [row.evaluatorName, row.sentByName, row.mail.toEmail, row.mail.status])).toEqual([
      ['평가위원1', '부서관리자1', 'eval1@example.com', 'SIMULATED'],
      ['평가위원5', '부서관리자1', 'eval5@example.com', 'SIMULATED'],
    ])
    expect(sent[0].mail.subject).toBe('[울산대학교] 제안서 평가 안내 - 2027학년도 학사정보시스템 고도화 사업')
    for (const text of ['평가위원1 위원님', '울산대학교 정보전산원입니다', '2027년 1월 12일(화) 14:00', '본관 3층 회의실', '로그인 아이디: eval1', 'https://eval.example.com/eval/projects/1']) {
      expect(sent[0].mail.body).toContain(text)
    }
    // 비밀번호, 업체명, 입찰가격은 들어 있지 않다.
    expect(JSON.stringify(sent)).not.toMatch(/demo1234|가나정보기술|470,?000,?000/)

    await dept1.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [2], subject: '다시 안내' })
    expect((await dept1.listEvaluatorMails(PROJECT)).map((row) => row.evaluatorName)).toEqual(['평가위원2', '평가위원5', '평가위원1'])
    const logs = await (await browser.as('admin1')).listAuditLogs({ action: 'EVALUATOR_MAIL_SEND' })
    expect(logs).toHaveLength(3)
    expect(logs[0]).toMatchObject({ actorName: '부서관리자1', entityType: 'evaluator_mails', entityId: 3, projectId: PROJECT })
    expect(logs[0].after).toEqual({ evaluatorName: '평가위원2', subject: '다시 안내' })
    // 보낸 기록은 고치거나 지울 수 없다.
    expect(() => mutateDb(browser.storage, (db) => db.evaluatorMails.pop())).toThrow(StorageRuleError)
    expect(() => mutateDb(browser.storage, (db) => (db.evaluatorMails[0].body = '바꿈'))).toThrow(StorageRuleError)
  })

  it('한 명이라도 보낼 수 없으면 한 통도 보내지 않는다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    await admin.excludeEvaluator(6, '불참')
    // eval7은 이메일이 없고, eval6은 제외되었다.
    const noEmail = await expectApiError(admin.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [1, 7] }), 'VALIDATION')
    expect(noEmail.message).toContain('평가위원7 위원은 이메일이 등록되어 있지 않습니다')
    const excluded = await expectApiError(admin.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [1, 6] }), 'VALIDATION')
    expect(excluded.message).toContain('평가위원6')
    await expectApiError(admin.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [1, 99] }), 'NOT_FOUND')
    await expectApiError(admin.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [] }), 'VALIDATION')
    await expectApiError(admin.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [1, 1] }), 'VALIDATION')
    // 예전에 저장된 잘못된 주소도 보내기 직전에 걸러진다.
    mutateDb(browser.storage, (db) => (db.users.find((row) => row.loginId === 'eval2')!.email = 'a@example.com, b@example.com'))
    await expectApiError(admin.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [1, 2] }), 'VALIDATION')
    expect(await admin.listEvaluatorMails(PROJECT)).toEqual([])
    expect(await admin.listAuditLogs({ action: 'EVALUATOR_MAIL_SEND' })).toEqual([])
  })

  it('문안, 링크 주소, 사업 상태를 검사한다', async () => {
    const browser = await openBrowser('IN_PROGRESS')
    const admin = await browser.as('admin1')
    for (const extra of [
      { subject: ' ' },
      { subject: '제목\nBcc: x@example.com' },
      { subject: '가'.repeat(201) },
      { body: '' },
      { body: '가'.repeat(5001) },
      { body: '{성명}님, {입찰가격}' },
      { body: '{성명 위원님께 {링크}' },
      { subject: '안내 - ｛사업명｝' },
      { appBaseUrl: 'javascript:alert(1)' },
      { appBaseUrl: '' },
    ]) {
      await expectApiError(admin.sendEvaluatorMail(PROJECT, { ...INPUT, ...extra }), 'VALIDATION')
    }
    const ready = await openBrowser('READY')
    const readyAdmin = await ready.as('admin1')
    await expectApiError(readyAdmin.sendEvaluatorMail(PROJECT, INPUT), 'CONFLICT')
    // 선택 기능이므로 개시 전 점검에 나오지 않는다.
    expect((await readyAdmin.checkOpen(PROJECT)).map((item) => item.key).filter((key) => key.includes('mail'))).toEqual([])

    const done = await openBrowser('ALL_SUBMITTED')
    const doneAdmin = await done.as('admin1')
    const confirmed = await doneAdmin.confirmResults(PROJECT)
    expect(confirmed.confirmChecks.map((item) => item.key).filter((key) => key.includes('mail'))).toEqual([])
    await expectApiError(doneAdmin.sendEvaluatorMail(PROJECT, INPUT), 'CONFLICT')
    expect(await doneAdmin.listEvaluatorMails(PROJECT)).toEqual([])
  })

  it('메일을 보낸 기록이 있는 위원은 개시를 취소한 뒤에도 배정을 지울 수 없다', async () => {
    const browser = await openBrowser('READY')
    const admin = await browser.as('admin1')
    await admin.openProject(PROJECT)
    await admin.sendEvaluatorMail(PROJECT, { ...INPUT, projectEvaluatorIds: [1] })
    await admin.cancelOpen(PROJECT)
    const error = await expectApiError(admin.unassignEvaluator(1), 'CONFLICT')
    expect(error.message).toContain('안내 메일')
    await admin.unassignEvaluator(2)
    expect((await admin.listEvaluatorMails(PROJECT)).map((row) => row.evaluatorName)).toEqual(['평가위원1'])
  })
})
