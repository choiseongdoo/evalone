import { describe, expect, it } from 'vitest'
import { nextProjectCode } from './projectCode'

const NOW = new Date('2027-03-02T05:00:00.000Z')

describe('사업번호 자동 부여', () => {
  it('그해의 첫 번호는 0001이고, 가장 큰 번호의 다음을 준다', () => {
    expect(nextProjectCode([], NOW)).toBe('20270001')
    expect(nextProjectCode(['20270001', '20270007', '20270003'], NOW)).toBe('20270008')
  })

  it('다른 해의 번호와 직접 적은 다른 모양의 번호는 세지 않는다', () => {
    expect(nextProjectCode(['20260042', '2027-009', '202700050', '2027A001', 'SRC-1'], NOW)).toBe('20270001')
  })

  it('해는 한국 시간으로 정한다', () => {
    expect(nextProjectCode(['20270005'], new Date('2027-12-31T14:59:59.000Z'))).toBe('20270006')
    expect(nextProjectCode(['20270005'], new Date('2027-12-31T15:00:00.000Z'))).toBe('20280001')
  })

  it('9999번을 썼으면 비어 있는 가장 작은 번호를, 모두 썼으면 null을 준다', () => {
    expect(nextProjectCode(['20279999', '20270001'], NOW)).toBe('20270002')
    const all = Array.from({ length: 9999 }, (_, index) => `2027${String(index + 1).padStart(4, '0')}`)
    expect(nextProjectCode(all, NOW)).toBeNull()
  })
})
