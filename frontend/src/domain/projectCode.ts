/** 사업번호 자동 부여: 등록하는 해(한국 시간) 네 자리 + 그해의 연번 네 자리. 예: 20270001 */

const MAX_SEQUENCE = 9999
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

/**
 * 다음 사업번호. 같은 해의 "연도+네 자리" 번호 중 가장 큰 것의 다음 번호다. 직접 적은 다른 모양의 번호는 세지 않는다.
 * 9999번까지 썼으면 비어 있는 가장 작은 번호를 쓰고, 그것도 없으면 null이다.
 */
export function nextProjectCode(codes: string[], now: Date): string | null {
  const year = String(new Date(now.getTime() + KST_OFFSET_MS).getUTCFullYear())
  const used = new Set(codes.filter((code) => code.startsWith(year) && /^\d{8}$/.test(code)).map((code) => Number(code.slice(4))))
  let next = Math.max(0, ...used) + 1
  if (next > MAX_SEQUENCE) {
    next = 1
    while (used.has(next)) next += 1
    if (next > MAX_SEQUENCE) return null
  }
  return `${year}${String(next).padStart(4, '0')}`
}
