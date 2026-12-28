/**
 * 평가위원 안내 메일 화면(A-06)의 계산: 받을 수 있는 위원 가리기, mailto 링크 만들기, 치환 자리 넣기.
 * 문안의 규칙과 치환은 domain/mailRules, domain/mailTemplate의 것을 그대로 쓴다. React에 의존하지 않는다.
 */
import type { ProgressView, ProjectEvaluatorView } from '../../api/contract'
import { paths } from '../../app/paths'
import { evaluatorMailLink, isEmailAddress, mailValuesOf, renderEvaluatorMail } from '../../domain/mailRules'
import type { Id, Project } from '../../domain/types'

export interface MailTemplate {
  subject: string
  body: string
}

/** 안내 메일을 받을 수 있는지 가린 위원 한 명 */
export interface MailRecipient {
  projectEvaluatorId: Id
  name: string
  loginId: string
  /** 앞뒤 공백을 뗀 주소. 받을 수 없으면 비어 있을 수 있다. */
  email: string
  /** 고를 수 없는 이유. 고를 수 있으면 null */
  blockedReason: string | null
  /** 제외되지 않았고 아직 모든 업체를 제출하지 않은 위원(재평가 중인 위원도 여기에 든다) */
  unsubmitted: boolean
}

/** 제출 여부는 진행현황(A-08)과 같은 자료로 판단한다. */
export function mailRecipientsOf(rows: ProjectEvaluatorView[], progress: Pick<ProgressView, 'rows'>): MailRecipient[] {
  const submitted = new Map(progress.rows.map((row) => [row.projectEvaluator.id, row.allSubmitted]))
  return rows.map(({ projectEvaluator, user }) => {
    const email = (user.email ?? '').trim()
    const active = projectEvaluator.status === 'ACTIVE'
    let blockedReason: string | null = null
    if (!active) blockedReason = '평가에서 제외된 위원입니다.'
    else if (email === '') blockedReason = '이메일이 등록되어 있지 않습니다.'
    else if (!isEmailAddress(email)) blockedReason = `이메일 주소 형식이 올바르지 않습니다(${email}).`
    return {
      projectEvaluatorId: projectEvaluator.id,
      name: user.name,
      loginId: user.loginId,
      email,
      blockedReason,
      unsubmitted: active && submitted.get(projectEvaluator.id) !== true,
    }
  })
}

/** 고를 수 있는 위원의 번호. unsubmittedOnly면 아직 제출하지 않은 위원만 */
export function selectableIds(recipients: MailRecipient[], unsubmittedOnly = false): Id[] {
  return recipients
    .filter((row) => row.blockedReason === null && (!unsubmittedOnly || row.unsubmitted))
    .map((row) => row.projectEvaluatorId)
}

/** 문안을 위원 한 명의 값으로 채운다. 서버가 기록하는 내용과 같다. */
export function renderFor(
  template: MailTemplate,
  recipient: Pick<MailRecipient, 'name' | 'loginId'>,
  context: { project: Pick<Project, 'id' | 'name' | 'evalAt' | 'evalPlace'>; departmentName: string; appBaseUrl: string },
): MailTemplate {
  const { project, departmentName, appBaseUrl } = context
  return renderEvaluatorMail(
    template,
    mailValuesOf({
      evaluatorName: recipient.name,
      loginId: recipient.loginId,
      projectName: project.name,
      departmentName,
      evalAt: project.evalAt,
      evalPlace: project.evalPlace,
      link: evaluatorMailLink(appBaseUrl, project.id) ?? '',
    }),
  )
}

/**
 * 메일 프로그램으로 넘기는 주소의 길이 한도. Windows의 브라우저는 2,048자를 넘는 주소를 메일 프로그램에
 * 넘기지 않고 아무 반응도 하지 않는 일이 있어 조금 짧게 잡는다. 한글은 한 글자가 9자를 차지한다.
 */
export const MAILTO_MAX_LENGTH = 2000

export interface MailtoLink {
  href: string
  /** 본문까지 넣으면 한도를 넘어 본문을 뺐으면 false */
  includesBody: boolean
}

function encode(text: string): string {
  // 짝이 잘린 문자(잘린 그림 문자 등)가 있으면 encodeURIComponent가 예외를 낸다.
  return encodeURIComponent(text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD'))
}

/** 받는 사람, 제목, 본문을 채운 mailto 주소(RFC 6068). 본문의 줄바꿈은 CRLF(%0D%0A)로 적는다. */
export function mailtoLink(to: string, mail: MailTemplate): MailtoLink {
  const base = `mailto:${encode(to).replace(/%40/g, '@')}?subject=${encode(mail.subject)}`
  const full = `${base}&body=${encode(mail.body.replace(/\r\n|\r|\n/g, '\r\n'))}`
  return full.length <= MAILTO_MAX_LENGTH ? { href: full, includesBody: true } : { href: base, includesBody: false }
}

/** 본문이 길어 다 넘길 수 없을 때 대신 넣는 본문. 평가 화면으로 들어오는 데 꼭 필요한 것만 담는다. */
export const SHORT_MAIL_BODY = `{사업명}

평가 화면: {링크}

비밀번호는 메일로 보내지 않습니다. 모르시면 담당부서로 문의해 주세요.`

/** 메일 프로그램에 넘긴 본문. FULL: 적은 본문 그대로, SHORT: 짧은 본문, NONE: 본문 없음 */
export type MailtoBody = 'FULL' | 'SHORT' | 'NONE'

/** 적은 본문을 넣고, 길이 한도를 넘으면 짧은 본문으로 대신한다. 그래도 넘으면 본문을 뺀다. */
export function mailtoWithFallback(to: string, mail: MailTemplate, shortBody: string): { href: string; body: MailtoBody } {
  const full = mailtoLink(to, mail)
  if (full.includesBody) return { href: full.href, body: 'FULL' }
  const short = mailtoLink(to, { subject: mail.subject, body: shortBody })
  return { href: short.href, body: short.includesBody ? 'SHORT' : 'NONE' }
}

/** 글의 선택 구간을 바꿔 넣고, 넣은 글 바로 뒤의 커서 위치를 함께 돌려준다. */
export function insertAt(text: string, insert: string, start: number, end: number): { text: string; caret: number } {
  const from = Math.min(Math.max(0, start), text.length)
  const to = Math.min(Math.max(from, end), text.length)
  return { text: text.slice(0, from) + insert + text.slice(to), caret: from + insert.length }
}

/** 다른 PC에서 열 수 없는 주소인지(이 PC를 가리키는 이름) */
export function isLocalOnlyUrl(baseUrl: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseUrl).hostname)
  } catch {
    return false
  }
}

const COMPOSE_PARAM = 'mail'
const UNSUBMITTED = 'unsubmitted'

/** 아직 제출하지 않은 위원을 고른 채로 메일 쓰기를 여는 주소(A-08에서 쓴다) */
export function unsubmittedMailPath(projectId: Id): string {
  return `${paths.admin.project(projectId, 'evaluators')}?${COMPOSE_PARAM}=${UNSUBMITTED}`
}

/** 주소가 unsubmittedMailPath로 열린 것인지 */
export function wantsUnsubmittedMail(params: URLSearchParams): boolean {
  return params.get(COMPOSE_PARAM) === UNSUBMITTED
}
