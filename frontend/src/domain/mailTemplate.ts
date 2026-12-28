/**
 * 평가위원 안내 메일의 기본 문안과 치환. React와 브라우저에 의존하지 않는 순수 함수다.
 * 비밀번호, 업체명, 입찰가격은 메일에 넣지 않으므로 치환 자리도 두지 않는다.
 */

export interface MailValues {
  성명: string
  아이디: string
  사업명: string
  평가일시: string
  평가장소: string
  담당부서: string
  링크: string
}

export const MAIL_FIELDS: (keyof MailValues)[] = ['성명', '아이디', '사업명', '평가일시', '평가장소', '담당부서', '링크']

export const DEFAULT_MAIL_SUBJECT = '[울산대학교] 제안서 평가 안내 - {사업명}'

export const DEFAULT_MAIL_BODY = `{성명} 위원님, 안녕하세요.
울산대학교 {담당부서}입니다.

아래 사업의 제안서 평가를 부탁드립니다.

- 사업명: {사업명}
- 평가일시: {평가일시}
- 평가장소: {평가장소}
- 로그인 아이디: {아이디}

아래 링크에서 로그인하면 바로 평가 화면으로 이동합니다.
{링크}

비밀번호는 메일로 보내지 않습니다. 비밀번호를 모르시면 담당부서로 문의해 주세요.`

/** {이름} 모양의 치환 자리 */
const FIELD_PATTERN = /\{([^{}｛｝\n]+)\}/g
/** 짝이 맞지 않거나 전각인 중괄호와, 알아볼 수 있을 만큼의 앞뒤 글자 */
const STRAY_BRACE_PATTERN = /[{｛][^{}｛｝\n]{0,10}[}｝]?|[^{}｛｝\n]{0,10}[}｝]/g

/** 아는 치환 자리만 바꾼다. 모르는 이름은 그대로 둔다. 채운 값 안의 중괄호는 다시 치환하지 않는다. */
export function renderMail(template: string, values: MailValues): string {
  return template.replace(FIELD_PATTERN, (whole, name: string) =>
    (MAIL_FIELDS as string[]).includes(name) ? values[name as keyof MailValues] : whole,
  )
}

/** 문안에 적힌 치환 자리 중 쓸 수 없는 이름 */
export function unknownMailFields(template: string): string[] {
  const names = [...template.matchAll(FIELD_PATTERN)].map((match) => match[1])
  return [...new Set(names.filter((name) => !(MAIL_FIELDS as string[]).includes(name)))]
}

/** 치환 자리로 읽을 수 없는 중괄호가 있는 부분. 닫는 괄호를 빠뜨렸거나 전각 괄호로 쓴 경우다. */
export function brokenMailFields(template: string): string[] {
  return [...new Set(template.replace(FIELD_PATTERN, '\n').match(STRAY_BRACE_PATTERN) ?? [])]
}
