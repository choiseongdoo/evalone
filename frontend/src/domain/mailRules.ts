/**
 * 평가위원 안내 메일의 입력 규칙: 길이 한도, 주소 형식, 링크 주소, 치환 값.
 * 화면의 미리보기와 서버(프로토타입에서는 mock)가 같은 함수를 쓴다. 문안과 치환은 mailTemplate.ts에 있다.
 */
import { brokenMailFields, renderMail, unknownMailFields } from './mailTemplate'
import type { MailValues } from './mailTemplate'
import type { Id, IsoDateTime } from './types'

export const MAIL_SUBJECT_MAX_LENGTH = 200
export const MAIL_BODY_MAX_LENGTH = 5000

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/
/** 제목에 넣을 수 없는 줄바꿈과 제어 문자. 머리글을 덧붙이는 공격을 막는다. */
// oxlint-disable-next-line no-control-regex
const HEADER_BREAK_PATTERN = /[\u0000-\u001f\u007f\u0085\u2028\u2029]+/

/** 받는 사람 한 명의 주소인지. 쉼표나 줄바꿈으로 여러 명을 넣을 수 없다. */
export function isEmailAddress(text: string): boolean {
  return text.length <= 254 && EMAIL_PATTERN.test(text)
}

/** 문안의 문제를 사용자에게 보여줄 문장으로 돌려준다. 문제가 없으면 빈 배열 */
export function mailTemplateProblems(input: { subject: string; body: string }): string[] {
  const problems: string[] = []
  if (input.subject.trim() === '') problems.push('메일 제목을 입력해 주세요.')
  if (HEADER_BREAK_PATTERN.test(input.subject)) problems.push('메일 제목에는 줄바꿈을 넣을 수 없습니다. 한 줄로 적어 주세요.')
  if (input.subject.length > MAIL_SUBJECT_MAX_LENGTH) problems.push(`메일 제목은 ${MAIL_SUBJECT_MAX_LENGTH}자 이하로 입력해 주세요.`)
  if (input.body.trim() === '') problems.push('메일 본문을 입력해 주세요.')
  if (input.body.length > MAIL_BODY_MAX_LENGTH) problems.push(`메일 본문은 ${MAIL_BODY_MAX_LENGTH}자 이하로 입력해 주세요.`)
  const unknown = [...new Set([...unknownMailFields(input.subject), ...unknownMailFields(input.body)])]
  if (unknown.length > 0) {
    problems.push(`쓸 수 없는 치환 자리가 있습니다: ${unknown.map((name) => `{${name}}`).join(', ')}. 고치거나 지워 주세요.`)
  }
  const broken = [...new Set([...brokenMailFields(input.subject), ...brokenMailFields(input.body)])]
  if (broken.length > 0) {
    problems.push(`치환 자리의 괄호가 맞지 않습니다: ${broken.map((part) => `'${part.trim()}'`).join(', ')}. {성명}처럼 반각 중괄호로 열고 닫아 주세요.`)
  }
  return problems
}

/** 평가 화면 주소. 기준 주소가 http/https가 아니거나 잘못되었으면 null */
export function evaluatorMailLink(appBaseUrl: string, projectId: Id): string | null {
  let url: URL
  try {
    url = new URL(appBaseUrl)
  } catch {
    return null
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username !== '' || url.password !== '') return null
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/eval/projects/${projectId}`
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

/** 한국 시간으로 풀어 쓴 평가 일시. 예: 2027년 1월 12일(화) 14:00 */
function evalAtText(evalAt: IsoDateTime | null): string {
  const time = evalAt === null ? Number.NaN : Date.parse(evalAt)
  if (Number.isNaN(time)) return '미정'
  const kst = new Date(time + 9 * 60 * 60 * 1000)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${kst.getUTCFullYear()}년 ${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일(${WEEKDAYS[kst.getUTCDay()]}) ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
}

/** 위원 한 명의 치환 값. 정하지 않은 일시와 장소는 "미정"으로 채운다. */
export function mailValuesOf(input: {
  evaluatorName: string
  loginId: string
  projectName: string
  departmentName: string
  evalAt: IsoDateTime | null
  evalPlace: string | null
  link: string
}): MailValues {
  // 제목에도 들어가는 값이므로 줄바꿈을 공백으로 바꾼다.
  const oneLine = (text: string): string => text.replace(new RegExp(HEADER_BREAK_PATTERN, 'g'), ' ').trim()
  return {
    성명: oneLine(input.evaluatorName),
    아이디: input.loginId,
    사업명: oneLine(input.projectName),
    평가일시: evalAtText(input.evalAt),
    평가장소: input.evalPlace === null || input.evalPlace.trim() === '' ? '미정' : oneLine(input.evalPlace),
    담당부서: oneLine(input.departmentName),
    링크: input.link,
  }
}

/** 문안을 위원 한 명의 값으로 채운다. */
export function renderEvaluatorMail(template: { subject: string; body: string }, values: MailValues): { subject: string; body: string } {
  return { subject: renderMail(template.subject.trim(), values), body: renderMail(template.body, values) }
}
