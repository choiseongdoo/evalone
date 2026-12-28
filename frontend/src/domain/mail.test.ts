/** 평가위원 안내 메일의 문안 치환(mailTemplate)과 입력 규칙(mailRules) */
import { describe, expect, it } from 'vitest'
import {
  MAIL_BODY_MAX_LENGTH,
  MAIL_SUBJECT_MAX_LENGTH,
  evaluatorMailLink,
  isEmailAddress,
  mailTemplateProblems,
  mailValuesOf,
  renderEvaluatorMail,
} from './mailRules'
import { DEFAULT_MAIL_BODY, DEFAULT_MAIL_SUBJECT, MAIL_FIELDS, brokenMailFields, renderMail, unknownMailFields } from './mailTemplate'
import type { MailValues } from './mailTemplate'

const VALUES: MailValues = {
  성명: '평가위원1',
  아이디: 'eval1',
  사업명: '학사정보시스템 고도화',
  평가일시: '2027년 1월 12일(화) 14:00',
  평가장소: '본관 3층 회의실',
  담당부서: '정보전산원',
  링크: 'https://eval.example.com/eval/projects/1',
}

describe('문안 치환', () => {
  it('기본 문안의 자리를 모두 채우고, 비밀번호·업체명·가격 자리는 두지 않는다', () => {
    const subject = renderMail(DEFAULT_MAIL_SUBJECT, VALUES)
    const body = renderMail(DEFAULT_MAIL_BODY, VALUES)
    expect(subject).toBe('[울산대학교] 제안서 평가 안내 - 학사정보시스템 고도화')
    expect(`${subject}${body}`).not.toMatch(/[{}]/)
    for (const value of Object.values(VALUES)) expect(body).toContain(value)
    expect(unknownMailFields(`${DEFAULT_MAIL_SUBJECT}${DEFAULT_MAIL_BODY}`)).toEqual([])
    expect(MAIL_FIELDS.filter((name) => /비밀번호|업체|가격/.test(name))).toEqual([])
  })

  it('같은 자리를 여러 번 쓰면 모두 바꾸고, 모르는 자리는 그대로 두고 알려준다', () => {
    expect(renderMail('{성명} {성명}님 {입찰가격}', VALUES)).toBe('평가위원1 평가위원1님 {입찰가격}')
    expect(unknownMailFields('{성명} {입찰가격} {업체명} {입찰가격} { 성명 }')).toEqual(['입찰가격', '업체명', ' 성명 '])
    expect(unknownMailFields('{} {줄\n바꿈} 중괄호 없음')).toEqual([])
  })

  it('괄호가 빠지거나 전각인 치환 자리를 그 부분과 함께 알려준다', () => {
    expect(brokenMailFields(`${DEFAULT_MAIL_SUBJECT}${DEFAULT_MAIL_BODY}`)).toEqual([])
    // 이름이 틀린 것은 unknownMailFields가 알린다. 두 번 알리지 않는다.
    expect(brokenMailFields('{성명}님 {이름} { 성명 }')).toEqual([])
    const cases: [string, string[]][] = [
      ['{성명 위원님께 {링크}', ['{성명 위원님께 ']],
      ['{성명\n위원님께', ['{성명']],
      ['안녕하세요, 성명}님', ['안녕하세요, 성명}']],
      ['｛성명｝님', ['｛성명｝']],
      ['{성명｝님 ｛링크}', ['{성명｝', '｛링크}']],
      ['{}', ['{}']],
      ['{{성명}}', ['{', '}']],
      ['{성명 {성명 ', ['{성명 ']],
    ]
    for (const [template, broken] of cases) expect([template, brokenMailFields(template)]).toEqual([template, broken])
  })

  it('채운 값 안의 중괄호는 다시 치환하지 않는다', () => {
    expect(renderMail('{사업명} / {아이디}', { ...VALUES, 사업명: '{아이디} 사업 $& $1' })).toBe('{아이디} 사업 $& $1 / eval1')
  })
})

describe('입력 규칙', () => {
  it('제목과 본문의 빈 값, 길이, 줄바꿈, 모르는 자리를 알려준다', () => {
    const ok = { subject: DEFAULT_MAIL_SUBJECT, body: DEFAULT_MAIL_BODY }
    expect(mailTemplateProblems(ok)).toEqual([])
    expect(mailTemplateProblems({ subject: '가'.repeat(MAIL_SUBJECT_MAX_LENGTH), body: '나'.repeat(MAIL_BODY_MAX_LENGTH) })).toEqual([])
    const problemsOf = (extra: Partial<typeof ok>): string => mailTemplateProblems({ ...ok, ...extra }).join(' ')
    expect(problemsOf({ subject: '  ' })).toContain('제목을 입력')
    expect(problemsOf({ body: '\n ' })).toContain('본문을 입력')
    expect(problemsOf({ subject: '가'.repeat(MAIL_SUBJECT_MAX_LENGTH + 1) })).toContain('200자 이하')
    expect(problemsOf({ body: '가'.repeat(MAIL_BODY_MAX_LENGTH + 1) })).toContain('5000자 이하')
    for (const lineBreak of ['\n', '\r', '\r\n', '\u2028']) {
      expect(problemsOf({ subject: `제목${lineBreak}Bcc: someone@example.com` })).toContain('줄바꿈')
    }
    expect(problemsOf({ subject: '{업체명}', body: '{입찰가격} {성명}' })).toContain('{업체명}, {입찰가격}')
    for (const body of ['{성명 위원님', '성명} 위원님', '｛성명｝ 위원님']) {
      expect(problemsOf({ body })).toContain('괄호')
      expect(problemsOf({ subject: body })).toContain('괄호')
    }
  })

  it('한 사람의 메일 주소만 받는다', () => {
    for (const address of ['eval1@example.com', 'a.b+c@mail.example.co.kr', 'x_1@ex-ample.com']) expect(isEmailAddress(address)).toBe(true)
    for (const address of [
      '',
      'eval1',
      'eval1@',
      '@example.com',
      'eval1@example',
      'a b@example.com',
      'a@example.com,b@example.com',
      'a@example.com;b@example.com',
      'a@example.com\nBcc: b@example.com',
      '이름 <a@example.com>',
      'a@example..com',
      `${'a'.repeat(250)}@example.com`,
    ]) {
      expect([address, isEmailAddress(address)]).toEqual([address, false])
    }
  })

  it('링크는 http/https 주소에서만 만들고, 하위 경로는 지키며 검색 문자열은 버린다', () => {
    expect(evaluatorMailLink('https://eval.example.com', 7)).toBe('https://eval.example.com/eval/projects/7')
    expect(evaluatorMailLink('http://localhost:5174/', 7)).toBe('http://localhost:5174/eval/projects/7')
    expect(evaluatorMailLink('https://example.com/app/?a=1#b', 7)).toBe('https://example.com/app/eval/projects/7')
    for (const base of ['', 'eval.example.com', '/eval', 'javascript:alert(1)', 'ftp://example.com', 'data:text/html,x', 'https://user:pw@example.com']) {
      expect([base, evaluatorMailLink(base, 7)]).toEqual([base, null])
    }
  })

  it('일시는 한국 시간으로 풀어 쓰고, 비어 있으면 "미정"으로 채우며, 값의 줄바꿈은 제목을 나누지 못한다', () => {
    const base = { evaluatorName: '평가위원1', loginId: 'eval1', projectName: '사업\r\nBcc: x@example.com', departmentName: '정보전산원', link: 'https://a.example.com' }
    // UTC 15:30은 한국 시간으로 다음 날 00:30이다.
    expect(mailValuesOf({ ...base, evalAt: '2027-01-12T15:30:00.000Z', evalPlace: ' 본관 ' })).toMatchObject({ 평가일시: '2027년 1월 13일(수) 00:30', 평가장소: '본관' })
    const values = mailValuesOf({ ...base, evalAt: null, evalPlace: null })
    expect(values).toMatchObject({ 평가일시: '미정', 평가장소: '미정' })
    expect(renderEvaluatorMail({ subject: ' 안내 - {사업명} ', body: '{성명}' }, values)).toEqual({ subject: '안내 - 사업 Bcc: x@example.com', body: '평가위원1' })
  })
})
