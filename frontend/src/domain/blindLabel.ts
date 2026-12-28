/**
 * 평가위원에게 업체명 대신 보여줄 이름(A업체, B업체 …). 규칙은 docs/02-process.md 2.2 나.
 * React, 브라우저 API에 의존하지 않는 순수 함수다.
 */

/** 등록된 참가업체가 이 수 이상이면 업체명을 가린다. */
export const BLIND_MIN_VENDORS = 2

/** 0 → A업체, 25 → Z업체, 26 → AA업체 */
export function blindVendorLabel(index: number): string {
  let letters = ''
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters
  }
  return `${letters}업체`
}
