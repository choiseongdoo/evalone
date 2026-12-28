import { describe, it, expect } from 'vitest'
import { BUILTIN_PRICE_FORMULAS, emptyPriceFormula } from './priceFormula'
import { aggregate, criteriaTotals, gradeScoreOf, gradeToScore, leafCriteria, manualPriceScoreOf, roundScore, sumScores } from './scoring'
import type { AggregateInput, SubmittedSheet } from './scoring'
import type { Criterion, EvalType, PriceFormula, ProjectSettings } from './types'

function criterion(
  id: number,
  parentId: number | null,
  evalType: EvalType,
  name: string,
  maxScore: number | null,
  sortOrder: number,
): Criterion {
  const scoringMethod = evalType === 'QUAL' && maxScore !== null ? 'DIRECT' : null
  return { id, projectId: 1, parentId, evalType, name, description: null, maxScore, sortOrder, scoringMethod, gradeScores: null }
}

/** 정성 70(30 + 20 + 20), 정량 10, 가격 20 = 100점 */
const FULL: Criterion[] = [
  criterion(1, null, 'QUAL', '기술 부문', null, 1),
  criterion(11, 1, 'QUAL', '사업 이해도', 30, 2),
  criterion(12, 1, 'QUAL', '수행 계획', 20, 1),
  criterion(2, null, 'QUAL', '지원 체계', 20, 2),
  criterion(3, null, 'QUANT', '정량 부문', null, 3),
  criterion(31, 3, 'QUANT', '수행 실적', 10, 1),
  criterion(4, null, 'PRICE', '입찰가격', 20, 4),
]

/** 정성 항목만: 11(30점), 12(20점), 2(20점) */
const QUAL_ONLY: Criterion[] = FULL.filter((c) => c.evalType === 'QUAL')

/** 정성 항목 하나(100점). 위원 합계를 마음대로 정하는 데 쓴다. */
const ONE_ITEM: Criterion[] = [criterion(2, null, 'QUAL', '종합 평가', 100, 1)]

const MANUAL: PriceFormula = { ...emptyPriceFormula('MANUAL'), description: '시험용 직접 입력' }

function settings(extra: Partial<ProjectSettings> = {}): ProjectSettings {
  return {
    totalScore: 100,
    gradeInputMode: 'RATIO',
    commentRequired: true,
    trimMode: 'NONE',
    decimalPlaces: 2,
    roundingMode: 'ROUND',
    tieBreakRule: 'TECH_SCORE',
    negotiationThresholdRate: null,
    priceFormula: null,
    ...extra,
  }
}

type VendorInput = AggregateInput['vendors'][number]

function vendor(projectVendorId: number, name: string, extra: Partial<VendorInput> = {}): VendorInput {
  return {
    projectVendorId,
    vendorId: projectVendorId + 1000,
    vendorName: name,
    orderNo: projectVendorId,
    bidPrice: null,
    manualPriceScore: null,
    ...extra,
  }
}

function sheet(evaluatorId: number, vendorId: number, scores: Record<number, number>): SubmittedSheet {
  return {
    projectEvaluatorId: evaluatorId,
    evaluatorName: `위원${evaluatorId}`,
    projectVendorId: vendorId,
    scores: Object.entries(scores).map(([criterionId, score]) => ({ criterionId: Number(criterionId), score })),
  }
}

function input(extra: Partial<AggregateInput>): AggregateInput {
  return {
    settings: settings(),
    estimatedPrice: null,
    budgetAmount: null,
    criteria: QUAL_ONLY,
    gradeLevels: [],
    vendors: [],
    sheets: [],
    quantScores: [],
    ...extra,
  }
}

describe('roundScore', () => {
  it('반올림은 5에서 올린다(0에서 먼 쪽)', () => {
    expect(roundScore(2.345, 2, 'ROUND')).toBe(2.35)
    expect(roundScore(1.005, 2, 'ROUND')).toBe(1.01) // 부동소수로 계산하면 1.00이 된다
    expect(roundScore(-2.345, 2, 'ROUND')).toBe(-2.35)
    expect(roundScore(2.344, 2, 'ROUND')).toBe(2.34)
    expect(roundScore(2.5, 0, 'ROUND')).toBe(3)
  })

  it('버림은 0 쪽으로, 올림은 0에서 먼 쪽으로', () => {
    expect(roundScore(2.349, 2, 'FLOOR')).toBe(2.34)
    expect(roundScore(-2.349, 2, 'FLOOR')).toBe(-2.34)
    expect(roundScore(2.341, 2, 'CEIL')).toBe(2.35)
    expect(roundScore(-2.341, 2, 'CEIL')).toBe(-2.35)
    expect(roundScore(7, 2, 'CEIL')).toBe(7)
    expect(roundScore(2.34, 2, 'CEIL')).toBe(2.34)
  })

  it('문자열로 받은 긴 십진수도 처리한다', () => {
    expect(roundScore('15.78947368421052631579', 4, 'ROUND')).toBe(15.7895)
    expect(roundScore('61.333333333333333333', 2, 'CEIL')).toBe(61.34)
  })
})

describe('gradeToScore', () => {
  it('배점 × 등급 비율 ÷ 100, 자릿수를 맞추지 않는다', () => {
    expect(gradeToScore(10, 90)).toBe(9)
    expect(gradeToScore(30, 85)).toBe(25.5)
    expect(gradeToScore(7, 70)).toBe(4.9) // 7 × 0.7을 부동소수로 계산하면 4.8999999999999995
    expect(gradeToScore(3, 33.3)).toBe(0.999)
    expect(gradeToScore(20, 100)).toBe(20)
    expect(gradeToScore(20, 0)).toBe(0)
  })
})

describe('leafCriteria와 criteriaTotals', () => {
  it('하위 항목이 없는 항목만, 상위의 순서 → 그 안에서 하위의 순서로 고른다', () => {
    // 상위 순서: 1(기술 부문) → 2(지원 체계) → 3(정량 부문) → 4(입찰가격)
    // 1의 하위: 12(순서 1) → 11(순서 2)
    const shuffled = [FULL[6], FULL[2], FULL[5], FULL[0], FULL[3], FULL[1], FULL[4]]
    expect(leafCriteria(shuffled).map((c) => c.id)).toEqual([12, 11, 2, 31, 4])
  })

  it('유형별 최하위 배점 합계', () => {
    // 정성 30 + 20 + 20 = 70, 정량 10, 가격 20
    expect(criteriaTotals(FULL)).toEqual({ qual: 70, quant: 10, price: 20, all: 100 })
    expect(criteriaTotals([])).toEqual({ qual: 0, quant: 0, price: 0, all: 0 })
  })
})

describe('최고·최저점 제외', () => {
  // 위원 5명이 업체 1곳을 평가했다. 항목 11(30점), 12(20점), 2(20점)
  //          11   12    2   합계
  // 위원101  27   18   16    61
  // 위원102  24   16   18    58
  // 위원103  30   20   14    64
  // 위원104  21   14   12    47
  // 위원105  27   20   20    67
  const SHEETS = [
    sheet(101, 1, { 11: 27, 12: 18, 2: 16 }),
    sheet(102, 1, { 11: 24, 12: 16, 2: 18 }),
    sheet(103, 1, { 11: 30, 12: 20, 2: 14 }),
    sheet(104, 1, { 11: 21, 12: 14, 2: 12 }),
    sheet(105, 1, { 11: 27, 12: 20, 2: 20 }),
  ]
  const run = (trimMode: ProjectSettings['trimMode']) =>
    aggregate(input({ settings: settings({ trimMode }), vendors: [vendor(1, '가업체')], sheets: SHEETS }))

  it('NONE: 위원별 합계의 평균', () => {
    // (61 + 58 + 64 + 47 + 67) ÷ 5 = 297 ÷ 5 = 59.4
    const result = run('NONE')
    const row = result.vendors[0]
    expect(row.qualScore).toBe(59.4)
    expect(row.evaluatorTotals.map((t) => [t.projectEvaluatorId, t.total, t.trimmed])).toEqual([
      [101, 61, null],
      [102, 58, null],
      [103, 64, null],
      [104, 47, null],
      [105, 67, null],
    ])
    // 항목별 평균: 12 = 88 ÷ 5 = 17.6, 11 = 129 ÷ 5 = 25.8, 2 = 80 ÷ 5 = 16 (합 59.4)
    expect(row.criterionAverages).toEqual([
      { criterionId: 12, average: 17.6, trimmedHighEvaluatorId: null, trimmedLowEvaluatorId: null },
      { criterionId: 11, average: 25.8, trimmedHighEvaluatorId: null, trimmedLowEvaluatorId: null },
      { criterionId: 2, average: 16, trimmedHighEvaluatorId: null, trimmedLowEvaluatorId: null },
    ])
    expect(result.trimApplied).toBe(false)
    expect(result.notices).toEqual([])
    expect(result.evaluatorCount).toBe(5)
  })

  it('TOTAL: 합계가 최고인 위원 1명과 최저인 위원 1명을 빼고 평균', () => {
    // 최고 67(위원105), 최저 47(위원104) 제외 → (61 + 58 + 64) ÷ 3 = 183 ÷ 3 = 61
    const result = run('TOTAL')
    const row = result.vendors[0]
    expect(row.qualScore).toBe(61)
    expect(row.evaluatorTotals.map((t) => [t.projectEvaluatorId, t.total, t.trimmed])).toEqual([
      [101, 61, null],
      [102, 58, null],
      [103, 64, null],
      [104, 47, 'LOW'],
      [105, 67, 'HIGH'],
    ])
    // 남은 위원(101, 102, 103)의 항목별 평균: 12 = 54 ÷ 3 = 18, 11 = 81 ÷ 3 = 27, 2 = 48 ÷ 3 = 16 (합 61)
    expect(row.criterionAverages.map((a) => [a.criterionId, a.average])).toEqual([
      [12, 18],
      [11, 27],
      [2, 16],
    ])
    expect(row.criterionAverages.every((a) => a.trimmedHighEvaluatorId === null && a.trimmedLowEvaluatorId === null)).toBe(true)
    expect(result.trimApplied).toBe(true)
    expect(result.notices).toEqual([])
  })

  it('CRITERION: 항목마다 최고 1개, 최저 1개를 빼고 평균한 뒤 더한다', () => {
    // 항목 12: 18, 16, 20, 14, 20 → 최고 20(위원103과 105가 같아 번호가 작은 103), 최저 14(위원104)
    //          남은 값 18, 16, 20 → 54 ÷ 3 = 18
    // 항목 11: 27, 24, 30, 21, 27 → 최고 30(위원103), 최저 21(위원104) → (27 + 24 + 27) ÷ 3 = 26
    // 항목 2 : 16, 18, 14, 12, 20 → 최고 20(위원105), 최저 12(위원104) → (16 + 18 + 14) ÷ 3 = 16
    // 정성점수 = 18 + 26 + 16 = 60
    const result = run('CRITERION')
    const row = result.vendors[0]
    expect(row.qualScore).toBe(60)
    expect(row.criterionAverages).toEqual([
      { criterionId: 12, average: 18, trimmedHighEvaluatorId: 103, trimmedLowEvaluatorId: 104 },
      { criterionId: 11, average: 26, trimmedHighEvaluatorId: 103, trimmedLowEvaluatorId: 104 },
      { criterionId: 2, average: 16, trimmedHighEvaluatorId: 105, trimmedLowEvaluatorId: 104 },
    ])
    // 항목 기준에서는 위원 단위의 제외 표시가 없다.
    expect(row.evaluatorTotals.map((t) => t.trimmed)).toEqual([null, null, null, null, null])
    expect(row.evaluatorTotals.map((t) => t.total)).toEqual([61, 58, 64, 47, 67])
    expect(result.trimApplied).toBe(true)
  })

  it('세 방식의 결과가 서로 다르다(같은 자료)', () => {
    expect([run('NONE'), run('TOTAL'), run('CRITERION')].map((r) => r.vendors[0].qualScore)).toEqual([59.4, 61, 60])
  })
})

describe('최고·최저점 제외: 동점자가 있어도 1명씩만 뺀다', () => {
  const totalsOf = (values: number[]): SubmittedSheet[] => values.map((value, i) => sheet(201 + i, 1, { 2: value }))
  const run = (values: number[], trimMode: ProjectSettings['trimMode']) =>
    aggregate(
      input({
        settings: settings({ trimMode }),
        criteria: ONE_ITEM,
        vendors: [vendor(1, '가업체')],
        sheets: totalsOf(values),
      }),
    )

  it('TOTAL: 최고점 2명, 최저점 2명이어도 각각 1명만 뺀다', () => {
    // 70, 70, 60, 60, 62 → 70 하나와 60 하나를 뺀다 → (70 + 60 + 62) ÷ 3 = 192 ÷ 3 = 64
    // (동점자를 모두 빼면 62가 된다)
    const row = run([70, 70, 60, 60, 62], 'TOTAL').vendors[0]
    expect(row.qualScore).toBe(64)
    // 같은 점수면 위원 번호가 작은 쪽에 표시한다.
    expect(row.evaluatorTotals.map((t) => t.trimmed)).toEqual(['HIGH', null, 'LOW', null, null])
  })

  it('CRITERION: 항목 점수가 같아도 각각 1개만 뺀다', () => {
    const row = run([70, 70, 60, 60, 62], 'CRITERION').vendors[0]
    expect(row.qualScore).toBe(64)
    expect(row.criterionAverages).toEqual([
      { criterionId: 2, average: 64, trimmedHighEvaluatorId: 201, trimmedLowEvaluatorId: 203 },
    ])
  })

  it('모든 위원의 점수가 같으면 서로 다른 위원 2명을 빼고 나머지를 평균한다', () => {
    // 50, 50, 50 → 한 명씩 빼고 남은 50 하나의 평균 = 50
    const row = run([50, 50, 50], 'TOTAL').vendors[0]
    expect(row.qualScore).toBe(50)
    expect(row.evaluatorTotals.map((t) => t.trimmed)).toEqual(['HIGH', 'LOW', null])
  })

  it('위원이 딱 3명이면 가운데 1명의 점수가 정성점수다', () => {
    // 90, 60, 30 → 60
    const result = run([90, 60, 30], 'TOTAL')
    expect(result.vendors[0].qualScore).toBe(60)
    expect(result.trimApplied).toBe(true)
  })
})

describe('최고·최저점 제외: 평가표가 3장 미만이면 적용하지 않는다', () => {
  it('위원 2명: 제외하지 않고 평균하며 안내를 남긴다', () => {
    // (60 + 50) ÷ 2 = 55
    for (const trimMode of ['TOTAL', 'CRITERION'] as const) {
      const result = aggregate(
        input({
          settings: settings({ trimMode }),
          criteria: ONE_ITEM,
          vendors: [vendor(1, '가업체')],
          sheets: [sheet(201, 1, { 2: 60 }), sheet(202, 1, { 2: 50 })],
        }),
      )
      const row = result.vendors[0]
      expect(row.qualScore).toBe(55)
      expect(row.evaluatorTotals.map((t) => t.trimmed)).toEqual([null, null])
      expect(row.criterionAverages[0]).toEqual({
        criterionId: 2,
        average: 55,
        trimmedHighEvaluatorId: null,
        trimmedLowEvaluatorId: null,
      })
      expect(result.trimApplied).toBe(false)
      expect(result.notices).toHaveLength(1)
      expect(result.notices[0]).toContain('2장')
      expect(result.notices[0]).toContain('최고·최저점을 제외하지 않고 평균했습니다')
    }
  })

  it('NONE이면 위원이 2명이어도 안내가 없다', () => {
    const result = aggregate(
      input({
        criteria: ONE_ITEM,
        vendors: [vendor(1, '가업체')],
        sheets: [sheet(201, 1, { 2: 60 }), sheet(202, 1, { 2: 50 })],
      }),
    )
    expect(result.vendors[0].qualScore).toBe(55)
    expect(result.notices).toEqual([])
  })

  it('업체마다 평가표 수가 다르면 3장 미만인 업체만 제외하지 않고 그 업체를 안내한다', () => {
    // 가업체: 90, 60, 30 → 최고·최저 제외 → 60
    // 나업체: 위원203의 평가가 재평가 중이라 2장만 들어왔다 → (80 + 70) ÷ 2 = 75
    const result = aggregate(
      input({
        settings: settings({ trimMode: 'TOTAL' }),
        criteria: ONE_ITEM,
        vendors: [vendor(1, '가업체'), vendor(2, '나업체')],
        sheets: [
          sheet(201, 1, { 2: 90 }),
          sheet(202, 1, { 2: 60 }),
          sheet(203, 1, { 2: 30 }),
          sheet(201, 2, { 2: 80 }),
          sheet(202, 2, { 2: 70 }),
        ],
      }),
    )
    expect(result.vendors.map((v) => v.qualScore)).toEqual([60, 75])
    expect(result.vendors[1].evaluatorTotals.map((t) => t.trimmed)).toEqual([null, null])
    expect(result.trimApplied).toBe(true)
    expect(result.notices).toHaveLength(1)
    expect(result.notices[0]).toContain('나업체')
    expect(result.notices[0]).toContain('2장')
    // 모든 유효 업체에 평가표가 들어온 위원은 201, 202 두 명이다.
    expect(result.evaluatorCount).toBe(2)
  })

  it('평가표가 하나도 없는 업체의 정성점수는 0이고 안내를 남긴다', () => {
    const result = aggregate(input({ criteria: ONE_ITEM, vendors: [vendor(1, '가업체')], sheets: [] }))
    expect(result.vendors[0].qualScore).toBe(0)
    expect(result.vendors[0].evaluatorTotals).toEqual([])
    expect(result.notices).toHaveLength(1)
    expect(result.notices[0]).toContain('가업체')
    expect(result.notices[0]).toContain('제출된 평가표가 없어')
    expect(result.evaluatorCount).toBe(0)
  })
})

describe('소수점 처리: 부문 점수를 먼저 맞춘 뒤 더한다', () => {
  /** 정성 70(항목 하나), 정량 10, 가격 10 */
  const CRITERIA: Criterion[] = [
    criterion(2, null, 'QUAL', '정성 평가', 70, 1),
    criterion(31, null, 'QUANT', '수행 실적', 10, 2),
    criterion(4, null, 'PRICE', '입찰가격', 10, 3),
  ]
  const run = (roundingMode: ProjectSettings['roundingMode'], decimalPlaces = 2) =>
    aggregate(
      input({
        settings: settings({ roundingMode, decimalPlaces, priceFormula: BUILTIN_PRICE_FORMULAS[0].formula }),
        criteria: CRITERIA,
        vendors: [
          vendor(1, '가업체', { bidPrice: 450_000_000 }),
          vendor(2, '나업체', { bidPrice: 280_000_000 }),
        ],
        sheets: [
          sheet(301, 1, { 2: 61 }),
          sheet(302, 1, { 2: 61 }),
          sheet(303, 1, { 2: 62 }),
          sheet(301, 2, { 2: 50 }),
          sheet(302, 2, { 2: 50 }),
          sheet(303, 2, { 2: 50 }),
        ],
        quantScores: [
          { projectVendorId: 1, criterionId: 31, score: 8.1 },
          { projectVendorId: 2, criterionId: 31, score: 7 },
        ],
      }),
    )

  it('반올림: 부문 점수의 합이 종합점수와 정확히 같다', () => {
    // 가업체
    //   정성: (61 + 61 + 62) ÷ 3 = 61.3333… → 61.33
    //   정량: 8.1
    //   기술: 61.33 + 8.1 = 69.43 (부동소수로 더하면 69.42999999999999)
    //   가격: 산식 가, 최저입찰가격 280,000,000 → 10 × 280 ÷ 450 = 6.2222… → 6.22
    //   종합: 69.43 + 6.22 = 75.65
    //   (자릿수를 맞추지 않고 더한 뒤 반올림하면 61.3333 + 8.1 + 6.2222 = 75.6555… → 75.66이 되어 부문 합과 어긋난다)
    const row = run('ROUND').vendors[0]
    expect(row.qualScore).toBe(61.33)
    expect(row.quantScore).toBe(8.1)
    expect(row.techScore).toBe(69.43)
    expect(row.priceScore).toBe(6.22)
    expect(row.totalScore).toBe(75.65)
    expect(row.priceError).toBeNull()
    expect(row.priceTrace).toMatchObject({ branchIndex: 0, roundedValue: 6.22, clamped: 'NONE' })
  })

  it('중간 계산(항목별 평균)은 자릿수를 맞추지 않는다', () => {
    const row = run('ROUND').vendors[0]
    // 184 ÷ 3 = 61.333…  소수 둘째 자리로 맞춘 61.33이 아니다.
    expect(row.criterionAverages[0].average).toBeCloseTo(61.33333333333333, 12)
    expect(row.criterionAverages[0].average).not.toBe(61.33)
  })

  it('올림과 버림도 부문마다 따로 적용한다', () => {
    // 올림: 정성 61.34, 가격 6.23 → 기술 61.34 + 8.1 = 69.44, 종합 69.44 + 6.23 = 75.67
    const ceil = run('CEIL').vendors[0]
    expect([ceil.qualScore, ceil.techScore, ceil.priceScore, ceil.totalScore]).toEqual([61.34, 69.44, 6.23, 75.67])
    // 버림: 정성 61.33, 가격 6.22 → 종합 75.65
    const floor = run('FLOOR').vendors[0]
    expect([floor.qualScore, floor.techScore, floor.priceScore, floor.totalScore]).toEqual([61.33, 69.43, 6.22, 75.65])
  })

  it('자릿수 0이면 정수로 맞춘다', () => {
    // 정성 61.33… → 61, 가격 6.22… → 6, 정량 8.1(입력값 그대로) → 기술 69.1, 종합 75.1
    const row = run('ROUND', 0).vendors[0]
    expect([row.qualScore, row.quantScore, row.techScore, row.priceScore, row.totalScore]).toEqual([61, 8.1, 69.1, 6, 75.1])
  })

  it('최저가 업체는 가격 만점이고 배점 합계가 맞다', () => {
    // 나업체: 정성 50, 정량 7, 가격 10 × 280 ÷ 280 = 10 → 종합 67
    const result = run('ROUND')
    const row = result.vendors[1]
    expect([row.qualScore, row.quantScore, row.techScore, row.priceScore, row.totalScore]).toEqual([50, 7, 57, 10, 67])
    expect([result.qualMax, result.quantMax, result.techMax, result.priceMax]).toEqual([70, 10, 80, 10])
    // 가업체 75.65 > 나업체 67
    expect(result.vendors.map((v) => v.rank)).toEqual([1, 2])
  })
})

describe('가격점수의 출처', () => {
  const SHEETS = [sheet(301, 1, { 11: 27, 12: 18, 2: 16 }), sheet(301, 2, { 11: 27, 12: 18, 2: 16 })]
  const QUANT = [
    { projectVendorId: 1, criterionId: 31, score: 5 },
    { projectVendorId: 2, criterionId: 31, score: 5 },
  ]

  it('가격 항목이 없으면 가격점수는 0이고 종합점수는 기술점수다', () => {
    const result = aggregate(
      input({ criteria: QUAL_ONLY, vendors: [vendor(1, '가업체')], sheets: [SHEETS[0]] }),
    )
    // 27 + 18 + 16 = 61
    expect(result.vendors[0]).toMatchObject({ qualScore: 61, priceScore: 0, priceError: null, priceTrace: null, totalScore: 61, rank: 1 })
    expect(result.priceMax).toBe(0)
  })

  it('가격 항목이 있는데 산식이 없으면 계산 불가다', () => {
    const result = aggregate(
      input({ criteria: FULL, vendors: [vendor(1, '가업체', { bidPrice: 100 })], sheets: [SHEETS[0]], quantScores: [QUANT[0]] }),
    )
    expect(result.vendors[0]).toMatchObject({ priceScore: null, totalScore: null, rank: null, negotiationRank: null })
    expect(result.vendors[0].priceError).toContain('가격 산식이 정해지지 않았습니다')
  })

  it('MANUAL: 직접 입력한 가격점수를 쓰고, 없는 업체는 계산 불가다', () => {
    const result = aggregate(
      input({
        settings: settings({ priceFormula: MANUAL }),
        criteria: FULL,
        vendors: [vendor(1, '가업체', { manualPriceScore: 18.5 }), vendor(2, '나업체')],
        sheets: SHEETS,
        quantScores: QUANT,
      }),
    )
    // 가업체: 정성 61 + 정량 5 = 66, 가격 18.5 → 84.5
    expect(result.vendors[0]).toMatchObject({ techScore: 66, priceScore: 18.5, priceError: null, priceTrace: null, totalScore: 84.5, rank: 1 })
    expect(result.vendors[1]).toMatchObject({ techScore: 66, priceScore: null, priceTrace: null, totalScore: null, rank: null, tied: false })
    expect(result.vendors[1].priceError).toContain('가격점수가 입력되지 않았습니다')
  })

  it('FORMULA: 입찰가격이 빠진 업체가 있으면 집계 변수를 쓰는 산식은 모두 계산 불가다', () => {
    const result = aggregate(
      input({
        settings: settings({ priceFormula: BUILTIN_PRICE_FORMULAS[0].formula }),
        criteria: FULL,
        vendors: [vendor(1, '가업체', { bidPrice: 450_000_000 }), vendor(2, '나업체')],
        sheets: SHEETS,
        quantScores: QUANT,
      }),
    )
    expect(result.vendors.map((v) => [v.priceScore, v.totalScore, v.rank])).toEqual([
      [null, null, null],
      [null, null, null],
    ])
    expect(result.vendors[0].priceError).toBe('나업체의 입찰가격이 없어 최저입찰가격을 정할 수 없습니다.')
    expect(result.vendors[1].priceError).toBe('입찰가격이 입력되지 않았습니다.')
    // 기술점수는 그대로 계산한다.
    expect(result.vendors.map((v) => v.techScore)).toEqual([66, 66])
  })

  it('정량점수가 빠진 항목이 있으면 입력된 것만 더하고 표시한다', () => {
    const result = aggregate(
      input({
        settings: settings({ priceFormula: MANUAL }),
        criteria: FULL,
        vendors: [vendor(1, '가업체', { manualPriceScore: 10 }), vendor(2, '나업체', { manualPriceScore: 10 })],
        sheets: SHEETS,
        quantScores: [QUANT[0]],
      }),
    )
    expect(result.vendors.map((v) => [v.quantScore, v.quantMissing])).toEqual([
      [5, false],
      [0, true],
    ])
  })
})

describe('순위와 동점', () => {
  /** 정성 11(30점), 12(20점) + 정량 31(10점) + 가격 4(20점) */
  const CRITERIA: Criterion[] = [
    criterion(1, null, 'QUAL', '기술 부문', null, 1),
    criterion(12, 1, 'QUAL', '수행 계획', 20, 1),
    criterion(11, 1, 'QUAL', '사업 이해도', 30, 2),
    criterion(3, null, 'QUANT', '정량 부문', null, 2),
    criterion(31, 3, 'QUANT', '수행 실적', 10, 1),
    criterion(4, null, 'PRICE', '입찰가격', 20, 3),
  ]

  /** 위원 1명, 직접 입력 가격. [항목11, 항목12, 정량31, 가격] */
  const run = (
    tieBreakRule: ProjectSettings['tieBreakRule'],
    rows: [number, number, number, number][],
    criteria: Criterion[] = CRITERIA,
  ) =>
    aggregate(
      input({
        settings: settings({ tieBreakRule, priceFormula: MANUAL }),
        criteria,
        vendors: rows.map((row, i) => vendor(i + 1, `${'가나다라'[i]}업체`, { manualPriceScore: row[3] })),
        sheets: rows.map((row, i) => sheet(301, i + 1, { 11: row[0], 12: row[1] })),
        quantScores: rows.map((row, i) => ({ projectVendorId: i + 1, criterionId: 31, score: row[2] })),
      }),
    )

  it('종합점수가 높은 순', () => {
    // 가: 45 + 5 + 10 = 60 / 나: 46 + 6 + 20 = 72 / 다: 30 + 5 + 20 = 55
    const result = run('TECH_SCORE', [
      [27, 18, 5, 10],
      [28, 18, 6, 20],
      [20, 10, 5, 20],
    ])
    expect(result.vendors.map((v) => v.totalScore)).toEqual([60, 72, 55])
    expect(result.vendors.map((v) => v.rank)).toEqual([2, 1, 3])
    expect(result.vendors.map((v) => v.tied)).toEqual([false, false, false])
  })

  const SAME_TOTAL: [number, number, number, number][] = [
    // 가: 기술 45 + 5 = 50, 가격 20 → 70
    [27, 18, 5, 20],
    // 나: 기술 46 + 6 = 52, 가격 18 → 70
    [28, 18, 6, 18],
    // 다: 기술 30 + 5 = 35, 가격 20 → 55
    [20, 10, 5, 20],
  ]

  it('TECH_SCORE: 종합점수가 같으면 기술점수가 높은 업체가 앞선다', () => {
    const result = run('TECH_SCORE', SAME_TOTAL)
    expect(result.vendors.map((v) => v.totalScore)).toEqual([70, 70, 55])
    expect(result.vendors.map((v) => v.techScore)).toEqual([50, 52, 35])
    expect(result.vendors.map((v) => v.rank)).toEqual([2, 1, 3])
    expect(result.vendors.map((v) => v.tied)).toEqual([false, false, false])
  })

  it('NONE: 종합점수가 같으면 같은 순위로 두고 다음 순위는 건너뛴다(1, 1, 3)', () => {
    const result = run('NONE', SAME_TOTAL)
    expect(result.vendors.map((v) => v.rank)).toEqual([1, 1, 3])
    expect(result.vendors.map((v) => v.tied)).toEqual([true, true, false])
  })

  it('TECH_SCORE: 기술점수도 같으면 배점이 큰 항목의 점수가 높은 업체가 앞선다', () => {
    // 가: 항목11 26, 항목12 19 → 정성 45 / 나: 항목11 27, 항목12 18 → 정성 45. 정량 5, 가격 20으로 같다.
    // 종합 70, 기술 50으로 같다. 배점이 가장 큰 항목11(30점)에서 나 27 > 가 26 → 나업체가 앞선다.
    const result = run('TECH_SCORE', [
      [26, 19, 5, 20],
      [27, 18, 5, 20],
    ])
    expect(result.vendors.map((v) => [v.totalScore, v.techScore])).toEqual([
      [70, 50],
      [70, 50],
    ])
    expect(result.vendors.map((v) => v.rank)).toEqual([2, 1])
    expect(result.vendors.map((v) => v.tied)).toEqual([false, false])
  })

  it('TECH_SCORE: 가장 큰 항목이 같으면 그다음으로 배점이 큰 항목을 본다', () => {
    // 항목11(30점)은 27로 같다. 항목12(20점)은 가 17, 나 18. 정량은 가 6, 나 5 → 기술 50으로 같다.
    // 배점 순서: 항목11(30) → 항목12(20) → 정량31(10). 항목12에서 나 18 > 가 17 → 나업체가 앞선다.
    const result = run('TECH_SCORE', [
      [27, 17, 6, 20],
      [27, 18, 5, 20],
    ])
    expect(result.vendors.map((v) => v.techScore)).toEqual([50, 50])
    expect(result.vendors.map((v) => v.rank)).toEqual([2, 1])
  })

  it('TECH_SCORE: 정량 항목도 배점 순서에 넣어 견준다', () => {
    // 정량 항목이 둘이고 32번의 배점(40점)이 가장 크다.
    const criteria = [...CRITERIA, criterion(32, 3, 'QUANT', '기술 인력', 40, 2)]
    // 나(먼저 넣은 업체): 정성 27 + 18 = 45, 정량31 6, 정량32 29 → 기술 80
    // 가(나중에 넣은 업체): 정성 45, 정량31 5, 정량32 30 → 기술 80
    // 가격 20으로 같아 종합 100. 정성 항목은 모두 같아 정성만 보면 가릴 수 없다.
    // 배점이 가장 큰 정량32(40점)에서 가 30 > 나 29 → 가업체가 앞선다.
    const result = aggregate(
      input({
        settings: settings({ tieBreakRule: 'TECH_SCORE', priceFormula: MANUAL }),
        criteria,
        vendors: [vendor(1, '나업체', { manualPriceScore: 20 }), vendor(2, '가업체', { manualPriceScore: 20 })],
        sheets: [sheet(301, 1, { 11: 27, 12: 18 }), sheet(301, 2, { 11: 27, 12: 18 })],
        quantScores: [
          { projectVendorId: 1, criterionId: 31, score: 6 },
          { projectVendorId: 1, criterionId: 32, score: 29 },
          { projectVendorId: 2, criterionId: 31, score: 5 },
          { projectVendorId: 2, criterionId: 32, score: 30 },
        ],
      }),
    )
    expect(result.vendors.map((v) => [v.totalScore, v.techScore])).toEqual([
      [100, 80],
      [100, 80],
    ])
    expect(result.vendors.map((v) => v.rank)).toEqual([2, 1])
    expect(result.vendors.map((v) => v.tied)).toEqual([false, false])
  })

  it('TECH_SCORE: 모든 기준이 같으면 같은 순위이고 tied가 true다. 다음 순위는 건너뛴다', () => {
    const result = run('TECH_SCORE', [
      [27, 18, 5, 20],
      [20, 10, 5, 20],
      [27, 18, 5, 20],
    ])
    expect(result.vendors.map((v) => v.rank)).toEqual([1, 3, 1])
    expect(result.vendors.map((v) => v.tied)).toEqual([true, false, true])
  })

  it('세 업체가 모두 같으면 모두 1위다', () => {
    const result = run('TECH_SCORE', [
      [27, 18, 5, 20],
      [27, 18, 5, 20],
      [27, 18, 5, 20],
    ])
    expect(result.vendors.map((v) => v.rank)).toEqual([1, 1, 1])
    expect(result.vendors.map((v) => v.tied)).toEqual([true, true, true])
  })

  it('가격점수를 계산할 수 없는 업체는 순위에서 빠지고 나머지끼리 순위를 매긴다', () => {
    const result = aggregate(
      input({
        settings: settings({ priceFormula: MANUAL }),
        criteria: CRITERIA,
        vendors: [vendor(1, '가업체'), vendor(2, '나업체', { manualPriceScore: 10 }), vendor(3, '다업체', { manualPriceScore: 20 })],
        sheets: [
          sheet(301, 1, { 11: 30, 12: 20 }),
          sheet(301, 2, { 11: 27, 12: 18 }),
          sheet(301, 3, { 11: 27, 12: 18 }),
        ],
        quantScores: [1, 2, 3].map((id) => ({ projectVendorId: id, criterionId: 31, score: 5 })),
      }),
    )
    // 나: 45 + 5 + 10 = 60 / 다: 45 + 5 + 20 = 70
    expect(result.vendors.map((v) => v.totalScore)).toEqual([null, 60, 70])
    expect(result.vendors.map((v) => v.rank)).toEqual([null, 2, 1])
    expect(result.vendors.map((v) => v.negotiationRank)).toEqual([null, 2, 1])
  })
})

describe('협상적격과 협상순위', () => {
  /** 기술 배점 60(정성 30 + 20, 정량 10), 가격 20 */
  const CRITERIA: Criterion[] = [
    criterion(11, null, 'QUAL', '사업 이해도', 30, 1),
    criterion(12, null, 'QUAL', '수행 계획', 20, 2),
    criterion(31, null, 'QUANT', '수행 실적', 10, 3),
    criterion(4, null, 'PRICE', '입찰가격', 20, 4),
  ]
  const run = (negotiationThresholdRate: number | null) =>
    aggregate(
      input({
        settings: settings({ negotiationThresholdRate, priceFormula: MANUAL }),
        criteria: CRITERIA,
        vendors: [
          vendor(1, '가업체', { manualPriceScore: 10 }),
          vendor(2, '나업체', { manualPriceScore: 20 }),
          vendor(3, '다업체', { manualPriceScore: 5 }),
        ],
        sheets: [
          sheet(301, 1, { 11: 27, 12: 18 }),
          sheet(301, 2, { 11: 27, 12: 18 }),
          sheet(301, 3, { 11: 30, 12: 20 }),
        ],
        quantScores: [
          { projectVendorId: 1, criterionId: 31, score: 6 },
          { projectVendorId: 2, criterionId: 31, score: 5.99 },
          { projectVendorId: 3, criterionId: 31, score: 10 },
        ],
      }),
    )

  it('기술점수가 기술 배점 × 기준% 이상이면 적격이다(경계값 포함)', () => {
    // 기준: 60 × 85 ÷ 100 = 51
    // 가: 45 + 6 = 51 → 딱 기준, 적격 / 가격 10 → 종합 61
    // 나: 45 + 5.99 = 50.99 → 0.01 모자라 부적격 / 가격 20 → 종합 70.99
    // 다: 50 + 10 = 60 → 적격 / 가격 5 → 종합 65
    const result = run(85)
    expect(result.techMax).toBe(60)
    expect(result.vendors.map((v) => v.techScore)).toEqual([51, 50.99, 60])
    expect(result.vendors.map((v) => v.totalScore)).toEqual([61, 70.99, 65])
    expect(result.vendors.map((v) => v.isNegotiationEligible)).toEqual([true, false, true])
  })

  it('협상순위는 적격 업체만 놓고 매긴다', () => {
    // 순위: 나(70.99) 1위, 다(65) 2위, 가(61) 3위. 적격 업체만 보면 다 1위, 가 2위.
    const result = run(85)
    expect(result.vendors.map((v) => v.rank)).toEqual([3, 1, 2])
    expect(result.vendors.map((v) => v.negotiationRank)).toEqual([2, null, 1])
  })

  it('기준이 비어 있으면 모든 업체가 적격이고 협상순위는 순위와 같다', () => {
    const result = run(null)
    expect(result.vendors.map((v) => v.isNegotiationEligible)).toEqual([true, true, true])
    expect(result.vendors.map((v) => v.negotiationRank)).toEqual([3, 1, 2])
  })

  it('기준이 100%면 기술 만점 업체만 적격이다', () => {
    const result = run(100)
    expect(result.vendors.map((v) => v.isNegotiationEligible)).toEqual([false, false, true])
    expect(result.vendors.map((v) => v.negotiationRank)).toEqual([null, null, 1])
  })

  it('기준에 소수가 있어도 십진으로 견준다', () => {
    // 60 × 84.99 ÷ 100 = 50.994 → 나업체 50.99는 부적격, 가업체 51은 적격
    expect(run(84.99).vendors.map((v) => v.isNegotiationEligible)).toEqual([true, false, true])
    // 60 × 84.98 ÷ 100 = 50.988 → 나업체 50.99도 적격
    expect(run(84.98).vendors.map((v) => v.isNegotiationEligible)).toEqual([true, true, true])
  })

  it('적격 업체끼리 동점이면 협상순위도 같다', () => {
    const result = aggregate(
      input({
        settings: settings({ negotiationThresholdRate: 85, priceFormula: MANUAL }),
        criteria: CRITERIA,
        vendors: [
          vendor(1, '가업체', { manualPriceScore: 10 }),
          vendor(2, '나업체', { manualPriceScore: 10 }),
          vendor(3, '다업체', { manualPriceScore: 5 }),
        ],
        sheets: [
          sheet(301, 1, { 11: 30, 12: 20 }),
          sheet(301, 2, { 11: 30, 12: 20 }),
          sheet(301, 3, { 11: 30, 12: 20 }),
        ],
        quantScores: [1, 2, 3].map((id) => ({ projectVendorId: id, criterionId: 31, score: 10 })),
      }),
    )
    // 가, 나: 60 + 10 = 70 (모든 기준이 같다) / 다: 60 + 5 = 65
    expect(result.vendors.map((v) => v.rank)).toEqual([1, 1, 3])
    expect(result.vendors.map((v) => v.negotiationRank)).toEqual([1, 1, 3])
    expect(result.vendors.map((v) => v.tied)).toEqual([true, true, false])
  })
})

describe('gradeScoreOf', () => {
  const item = { maxScore: 30, gradeScores: [{ gradeLevelId: 1, score: 28.5 }, { gradeLevelId: 2, score: 0 }] }

  it('비율 방식이면 배점 × 비율, 점수 방식이면 문항에 적은 점수다', () => {
    expect(gradeScoreOf(item, { id: 1, ratio: 90 }, 'RATIO')).toBe(27)
    expect(gradeScoreOf(item, { id: 1, ratio: 90 }, 'SCORE')).toBe(28.5)
    // 0점은 "정하지 않음"이 아니다.
    expect(gradeScoreOf(item, { id: 2, ratio: 90 }, 'SCORE')).toBe(0)
  })

  it('정해지지 않은 점수는 null이다. 비율로 대신 계산하지 않는다', () => {
    expect(gradeScoreOf(item, { id: 3, ratio: 90 }, 'SCORE')).toBeNull()
    expect(gradeScoreOf({ maxScore: 30, gradeScores: null }, { id: 1, ratio: 90 }, 'SCORE')).toBeNull()
    expect(gradeScoreOf({ maxScore: null, gradeScores: null }, { id: 1, ratio: 90 }, 'RATIO')).toBeNull()
  })
})

describe('항목 기준 제외의 정밀도', () => {
  /** 10점 항목 6개와 그 밖의 항목. 위원 5명이 모든 10점 항목에 grades의 점수를 준다. */
  function qualOf(grades: number[], extra: Partial<ProjectSettings>, others: { max: number; score: number }[] = []) {
    const tens = Array.from({ length: 6 }, (_, i) => criterion(i + 1, null, 'QUAL', `항목${i + 1}`, 10, i + 1))
    const rest = others.map((row, i) => criterion(i + 7, null, 'QUAL', `항목${i + 7}`, row.max, i + 7))
    const sheets = grades.map((grade, i) =>
      sheet(i + 1, 1, Object.fromEntries([...tens.map((row) => [row.id, grade]), ...rest.map((row, j) => [row.id, others[j].score])])),
    )
    const result = aggregate(
      input({ settings: settings({ trimMode: 'CRITERION', ...extra }), criteria: [...tens, ...rest], vendors: [vendor(1, '가업체')], sheets }),
    )
    return result.vendors[0]
  }

  it('나누어떨어지지 않는 항목 평균이 모여 정수가 되면 끝자리가 어긋나지 않는다', () => {
    // 항목마다 10과 8을 하나씩 빼면 9, 8, 8 → 25/3. 여섯 항목이면 정확히 50.
    for (const decimalPlaces of [0, 2, 4]) {
      for (const roundingMode of ['FLOOR', 'ROUND', 'CEIL'] as const) {
        expect(qualOf([10, 9, 8, 8, 8], { decimalPlaces, roundingMode }).qualScore).toBe(50)
      }
    }
    // 26/3 × 6 = 52
    expect(qualOf([10, 9, 9, 8, 8], { roundingMode: 'CEIL' }).qualScore).toBe(52)
    expect(qualOf([10, 9, 8, 8, 8], {}).criterionAverages[0].average).toBeCloseTo(25 / 3, 12)
  })

  it('반올림 경계와 협상적격 기준에서도 참값으로 판단한다', () => {
    // 50 + 4.5 = 54.5 → 55, 50 + 2.125 = 52.125 → 52.13
    expect(qualOf([10, 9, 8, 8, 8], { decimalPlaces: 0 }, [{ max: 5, score: 4.5 }]).qualScore).toBe(55)
    expect(qualOf([10, 9, 8, 8, 8], {}, [{ max: 2.5, score: 2.125 }]).qualScore).toBe(52.13)
    // 기술 배점 80점의 62.5% = 50점
    const boundary = qualOf([10, 9, 8, 8, 8], { roundingMode: 'FLOOR', negotiationThresholdRate: 62.5 }, [{ max: 10, score: 0 }, { max: 10, score: 0 }])
    expect(boundary).toMatchObject({ qualScore: 50, isNegotiationEligible: true })
  })
})

describe('직접 입력한 가격점수의 범위', () => {
  const CRITERIA_PRICE = [criterion(2, null, 'QUAL', '종합 평가', 80, 1), criterion(4, null, 'PRICE', '입찰가격', 20, 2)]
  const run = (score: number | null, extra: Partial<ProjectSettings> = {}) =>
    aggregate(
      input({
        settings: settings({ priceFormula: MANUAL, ...extra }),
        criteria: CRITERIA_PRICE,
        vendors: [vendor(1, '가업체', { manualPriceScore: score })],
        sheets: [sheet(1, 1, { 2: 70 })],
      }),
    ).vendors[0]

  it('0점 이상 배점 이하만 점수로 쓰고, 벗어나면 이유와 함께 계산 불가로 둔다', () => {
    expect(run(20)).toMatchObject({ priceScore: 20, priceError: null, totalScore: 90, rank: 1 })
    expect(run(0)).toMatchObject({ priceScore: 0, priceError: null, totalScore: 70 })
    for (const score of [20.01, 25, -1]) {
      const row = run(score)
      expect(row).toMatchObject({ priceScore: null, totalScore: null, rank: null })
      expect(row.priceError).toContain('범위를 벗어납니다')
    }
    expect(run(null).priceError).toContain('입력되지 않았습니다')
  })

  it('자릿수를 맞춘 값이 배점을 넘어도 계산 불가다', () => {
    expect(manualPriceScoreOf(19.6, 19.7, { decimalPlaces: 0, roundingMode: 'CEIL' }).score).toBeNull()
    expect(manualPriceScoreOf(19.6, 20, { decimalPlaces: 0, roundingMode: 'CEIL' })).toEqual({ score: 20, error: null })
  })
})

describe('sumScores', () => {
  it('부동소수 오차 없이 더한다', () => {
    expect(sumScores([0.1, 0.2])).toBe(0.3)
    expect(sumScores([4.35, 2.675, 0.0000001])).toBe(7.0250001)
    expect(sumScores([])).toBe(0)
  })
})
