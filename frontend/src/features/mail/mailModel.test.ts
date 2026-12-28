import { describe, expect, it } from 'vitest'
import { DEFAULT_MAIL_BODY, DEFAULT_MAIL_SUBJECT } from '../../domain/mailTemplate'
import { openBrowser } from '../../mock/testkit'
import {
  insertAt,
  isLocalOnlyUrl,
  MAILTO_MAX_LENGTH,
  mailRecipientsOf,
  mailtoLink,
  mailtoWithFallback,
  renderFor,
  selectableIds,
  SHORT_MAIL_BODY,
  unsubmittedMailPath,
  wantsUnsubmittedMail,
} from './mailModel'

describe('mailtoLink', () => {
  it('제목과 본문을 인코딩하고 줄바꿈은 CRLF로 적는다', () => {
    const { href, includesBody } = mailtoLink('a.b+c@example.com', { subject: '안내 & 확인? 100%', body: '첫 줄\n둘째=1&x\r\n셋째\r끝' })
    expect(includesBody).toBe(true)
    expect(href.startsWith('mailto:a.b%2Bc@example.com?subject=')).toBe(true)
    // 인코딩되지 않은 구분 문자가 값 안에 남지 않는다.
    expect(href.split('?')).toHaveLength(2)
    expect(href.split('&')).toHaveLength(2)
    expect(href).not.toMatch(/\s|\+/)
    expect(href.match(/%0D%0A/g)).toHaveLength(3)
    expect(href.replace(/%0D%0A/g, '')).not.toMatch(/%0[AD]/)
    const [, query] = href.split('?')
    const [subject, body] = query.split('&').map((part) => decodeURIComponent(part.slice(part.indexOf('=') + 1)))
    expect(subject).toBe('안내 & 확인? 100%')
    expect(body).toBe('첫 줄\r\n둘째=1&x\r\n셋째\r\n끝')
  })

  it('한도를 넘으면 본문을 빼고 알려준다. 한도까지는 본문을 넣는다', () => {
    const base = mailtoLink('a@example.com', { subject: 's', body: '' }).href.length
    const fits = mailtoLink('a@example.com', { subject: 's', body: 'x'.repeat(MAILTO_MAX_LENGTH - base) })
    expect(fits.includesBody).toBe(true)
    expect(fits.href).toHaveLength(MAILTO_MAX_LENGTH)
    const over = mailtoLink('a@example.com', { subject: 's', body: 'x'.repeat(MAILTO_MAX_LENGTH - base + 1) })
    expect(over).toEqual({ href: 'mailto:a@example.com?subject=s', includesBody: false })
  })

  it('짝이 잘린 문자가 있어도 예외를 내지 않는다', () => {
    expect(mailtoLink('a@example.com', { subject: '\uD83D', body: '정상 \u{1F600}' }).includesBody).toBe(true)
  })
})

describe('mailtoWithFallback', () => {
  const project = { id: 1, name: '2027학년도 대학 통합정보시스템 재구축 및 클라우드 전환 사업', evalAt: '2027-01-12T05:00:00.000Z', evalPlace: '본관 3층 회의실' }
  const open = (subject: string, body: string, name = project.name) => {
    const context = { project: { ...project, name }, departmentName: '정보전산원', appBaseUrl: 'https://eval.example.ac.kr' }
    const recipient = { name: '평가위원1', loginId: 'eval1' }
    const link = mailtoWithFallback('eval1@example.com', renderFor({ subject, body }, recipient, context), renderFor({ subject, body: SHORT_MAIL_BODY }, recipient, context).body)
    return { ...link, text: new URLSearchParams(link.href.slice(link.href.indexOf('?'))).get('body') }
  }

  it('한도 안이면 적은 본문을 그대로 넣는다', () => {
    expect(open('안내', '{성명} 위원님')).toMatchObject({ body: 'FULL', text: '평가위원1 위원님' })
  })

  it('한도를 넘으면 사업명, 평가 화면 링크, 비밀번호 안내만 담은 짧은 본문으로 대신한다', () => {
    const link = open(DEFAULT_MAIL_SUBJECT, `${DEFAULT_MAIL_BODY}${'가'.repeat(100)}`)
    expect(link.body).toBe('SHORT')
    expect(link.href.length).toBeLessThanOrEqual(MAILTO_MAX_LENGTH)
    expect(link.text).toContain(project.name)
    expect(link.text).toContain('https://eval.example.ac.kr/eval/projects/1')
    expect(link.text).toContain('비밀번호는 메일로 보내지 않습니다')
    expect(link.text).not.toContain('가가가')
  })

  it('짧은 본문도 넘을 때만 본문을 뺀다', () => {
    const link = open(DEFAULT_MAIL_SUBJECT, DEFAULT_MAIL_BODY, '가'.repeat(150))
    expect(link).toMatchObject({ body: 'NONE', text: null })
    expect(link.href).toContain('subject=')
  })
})

describe('받는 위원', () => {
  it('제외된 위원과 이메일이 없는 위원은 이유와 함께 막고, 제출 여부는 진행현황을 따른다', async () => {
    const admin = await (await openBrowser('IN_PROGRESS')).as('dept1')
    await admin.excludeEvaluator(2, '불참')
    const recipients = mailRecipientsOf(await admin.listProjectEvaluators(1), await admin.getProgress(1))
    const reason = (id: number) => recipients.find((row) => row.projectEvaluatorId === id)?.blockedReason
    expect(reason(1)).toBeNull()
    expect(reason(2)).toContain('제외된 위원')
    expect(reason(7)).toContain('이메일이 등록되어 있지 않습니다')
    expect(selectableIds(recipients)).toEqual([1, 3, 4, 5, 6])
    // 위원7도 제출 전이지만 이메일이 없어 고를 수 없다.
    expect(recipients.filter((row) => row.unsubmitted).map((row) => row.projectEvaluatorId)).toEqual([6, 7])
    expect(selectableIds(recipients, true)).toEqual([6])
  })

  it('재평가 중인 위원은 아직 제출하지 않은 위원이다', async () => {
    const browser = await openBrowser('ALL_SUBMITTED')
    const dept = await browser.as('dept1')
    const sheet = (await dept.getEvaluationSheets(1, { projectEvaluatorId: 3 }))[0]
    const request = await dept.createChangeRequest(sheet.evaluation.id, '잘못 입력')
    await (await browser.as('admin1')).approveChangeRequest(request.request.id, '확인')
    const recipients = mailRecipientsOf(await dept.listProjectEvaluators(1), await dept.getProgress(1))
    expect(selectableIds(recipients, true)).toEqual([3])
  })

  it('미리보기는 서버가 기록하는 내용과 같다', async () => {
    const admin = await (await openBrowser('IN_PROGRESS')).as('dept1')
    const summary = await admin.getProject(1)
    const recipients = mailRecipientsOf(await admin.listProjectEvaluators(1), await admin.getProgress(1))
    const template = { subject: ` ${DEFAULT_MAIL_SUBJECT}`, body: DEFAULT_MAIL_BODY }
    const appBaseUrl = 'https://eval.example.com'
    const [sent] = await admin.sendEvaluatorMail(1, { projectEvaluatorIds: [1], ...template, appBaseUrl })
    const preview = renderFor(template, recipients[0], { project: summary.project, departmentName: summary.departmentName, appBaseUrl })
    expect(preview).toEqual({ subject: sent.mail.subject, body: sent.mail.body })
  })
})

describe('도우미', () => {
  it('선택 구간을 바꿔 넣고 커서 위치를 돌려준다', () => {
    expect(insertAt('가나다', '{성명}', 1, 2)).toEqual({ text: '가{성명}다', caret: 5 })
    expect(insertAt('가', '{링크}', 99, 99)).toEqual({ text: '가{링크}', caret: 5 })
  })

  it('이 PC에서만 열리는 주소를 가린다', () => {
    expect(['http://localhost:5173', 'http://127.0.0.1:80', 'http://[::1]:80'].map(isLocalOnlyUrl)).toEqual([true, true, true])
    expect(isLocalOnlyUrl('https://eval.example.com')).toBe(false)
  })

  it('진행현황에서 여는 주소를 알아본다', () => {
    const url = new URL(unsubmittedMailPath(3), 'http://localhost')
    expect(url.pathname).toBe('/admin/projects/3/evaluators')
    expect(wantsUnsubmittedMail(url.searchParams)).toBe(true)
    expect(wantsUnsubmittedMail(new URLSearchParams())).toBe(false)
  })
})
