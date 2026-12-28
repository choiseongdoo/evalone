/** 클래스 이름을 이어 붙인다. 사용 예: cx('ui-button', primary && 'ui-button--primary', className) */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}
