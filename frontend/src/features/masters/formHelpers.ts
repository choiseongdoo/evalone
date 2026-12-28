/** masters 묶음의 입력 창이 함께 쓰는 작은 도우미 */

/** 앞뒤 공백을 떼고, 비어 있으면 null로 바꾼다(선택 입력란을 API에 넘길 때). */
export function blankToNull(value: string): string | null {
  const text = value.trim()
  return text === '' ? null : text
}

/** 검색어가 주어진 값들 중 하나에 들어 있는지(대소문자 구분 없음). 검색어가 비어 있으면 true */
export function matchesKeyword(keyword: string, values: (string | null | undefined)[]): boolean {
  const needle = keyword.trim().toLowerCase()
  if (needle === '') return true
  return values.some((value) => (value ?? '').toLowerCase().includes(needle))
}
