import { describe, expect, it } from 'vitest'
import type { VendorAggregate } from '../../domain/types'
import {
  buildAdjustments,
  evaluatorColumns,
  negotiationThreshold,
  scoreText,
  sortByRank,
  sumClean,
  tiedGroups,
} from './resultHelpers'

function vendor(id: number, patch: Partial<VendorAggregate> = {}): VendorAggregate {
  return {
    projectVendorId: id,
    vendorId: id + 100,
    vendorName: `업체${id}`,
    orderNo: id,
    evaluatorTotals: [],
    criterionAverages: [],
    qualScore: 60,
    quantScore: 8,
    quantMissing: false,
    techScore: 68,
    priceScore: 18,
    priceError: null,
    priceTrace: null,
    totalScore: 86,
    rank: id,
    tied: false,
    isNegotiationEligible: true,
    negotiationRank: id,
    ...patch,
  }
}

describe('evaluatorColumns', () => {
  it('업체마다 평가표가 들어온 위원이 달라도 합쳐서 위원 번호순으로 만든다', () => {
    const columns = evaluatorColumns([
      vendor(1, {
        evaluatorTotals: [
          { projectEvaluatorId: 3, evaluatorName: '위원3', total: 60, trimmed: null },
          { projectEvaluatorId: 1, evaluatorName: '위원1', total: 62, trimmed: null },
        ],
      }),
      vendor(2, { evaluatorTotals: [{ projectEvaluatorId: 2, evaluatorName: '위원2', total: 55, trimmed: null }] }),
    ])
    expect(columns.map((column) => column.evaluatorName)).toEqual(['위원1', '위원2', '위원3'])
  })
})

describe('sortByRank', () => {
  it('순위가 없는 업체(가격점수 계산 불가)는 뒤에 둔다', () => {
    const sorted = sortByRank([vendor(1, { rank: null }), vendor(2, { rank: 2 }), vendor(3, { rank: 1 })])
    expect(sorted.map((item) => item.projectVendorId)).toEqual([3, 2, 1])
  })
})

describe('tiedGroups', () => {
  it('같은 순위로 묶인 동점 업체와 나눠 줄 순위를 돌려준다', () => {
    const groups = tiedGroups([
      vendor(1, { rank: 1 }),
      vendor(2, { rank: 2, tied: true }),
      vendor(3, { rank: 2, tied: true }),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].rank).toBe(2)
    expect(groups[0].ranks).toEqual([2, 3])
    expect(groups[0].vendors.map((item) => item.projectVendorId)).toEqual([2, 3])
  })

  it('동점이 없으면 빈 배열이다', () => {
    expect(tiedGroups([vendor(1), vendor(2)])).toEqual([])
  })
})

describe('buildAdjustments', () => {
  const tiedVendors = [vendor(1, { rank: 1, tied: true }), vendor(2, { rank: 1, tied: true }), vendor(3, { rank: 3 })]

  it('조정이 없으면 빈 목록이고 오류도 없다', () => {
    expect(buildAdjustments([vendor(1), vendor(2)], {})).toEqual({ adjustments: [], errors: [] })
  })

  it('동점인데 순위를 지정하지 않으면 확정을 막는다', () => {
    const result = buildAdjustments(tiedVendors, { 1: { rank: 1, eligible: null, note: '추첨' } })
    expect(result.adjustments).toEqual([])
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toContain('업체1, 업체2')
  })

  it('동점 업체에 같은 순위를 지정하면 확정을 막는다', () => {
    const result = buildAdjustments(tiedVendors, {
      1: { rank: 1, eligible: null, note: '추첨' },
      2: { rank: 1, eligible: null, note: '추첨' },
    })
    expect(result.errors[0]).toContain('겹칩니다')
  })

  it('동점 순위를 지정했는데 사유가 없으면 확정을 막는다', () => {
    const result = buildAdjustments(tiedVendors, {
      1: { rank: 2, eligible: null, note: '추첨 결과' },
      2: { rank: 1, eligible: null, note: '   ' },
    })
    expect(result.errors).toEqual(['업체2: 순위나 협상적격 여부를 지정한 사유를 적어 주세요.'])
  })

  it('동점 순위와 사유를 모두 적으면 조정 목록을 만든다', () => {
    const result = buildAdjustments(tiedVendors, {
      1: { rank: 2, eligible: null, note: ' 추첨 결과 ' },
      2: { rank: 1, eligible: null, note: '추첨 결과' },
    })
    expect(result.errors).toEqual([])
    expect(result.adjustments).toEqual([
      { projectVendorId: 1, rank: 2, note: '추첨 결과' },
      { projectVendorId: 2, rank: 1, note: '추첨 결과' },
    ])
  })

  it('자동 산정과 같은 협상적격 값은 조정으로 보지 않는다', () => {
    const result = buildAdjustments([vendor(1), vendor(2, { isNegotiationEligible: false })], {
      1: { rank: null, eligible: true, note: '' },
      2: { rank: null, eligible: false, note: '' },
    })
    expect(result).toEqual({ adjustments: [], errors: [] })
  })

  it('협상적격을 바꾸면 사유가 필수이고, 동점이 아닌 업체에는 순위를 넣지 않는다', () => {
    const vendors = [vendor(1), vendor(2, { isNegotiationEligible: false })]
    expect(buildAdjustments(vendors, { 2: { rank: 1, eligible: true, note: '' } }).errors).toHaveLength(1)
    expect(buildAdjustments(vendors, { 2: { rank: 1, eligible: true, note: '평가위원회 의결' } })).toEqual({
      adjustments: [{ projectVendorId: 2, isNegotiationEligible: true, note: '평가위원회 의결' }],
      errors: [],
    })
  })
})

describe('scoreText', () => {
  it('사업의 자릿수에 맞추되 더 잘게 나뉜 값은 잘라내지 않는다', () => {
    expect(scoreText(79.4, 2)).toBe('79.40')
    expect(scoreText(63, 2)).toBe('63.00')
    expect(scoreText(4.125, 2)).toBe('4.125')
    expect(scoreText(65.5, 0)).toBe('65.5')
    expect(scoreText(null, 2)).toBe('-')
    expect(scoreText(null, 2, '계산 불가')).toBe('계산 불가')
  })
})

describe('sumClean, negotiationThreshold', () => {
  it('부동소수 오차 없이 더한다', () => {
    expect(sumClean([0.1, 0.2])).toBe(0.3)
    expect(sumClean([70, 10])).toBe(80)
  })

  it('협상적격 기준 점수를 구한다', () => {
    expect(negotiationThreshold(80, 85)).toBe(68)
    expect(negotiationThreshold(80, null)).toBeNull()
  })
})
