import { describe, it, expect } from 'vitest'
import {
  BUILTIN_PRICE_FORMULAS,
  PRICE_FUNCTIONS,
  PRICE_VARIABLES,
  checkPricePreview,
  computePriceScores,
  describePriceFormula,
  emptyPriceFormula,
  explainExpression,
  validatePriceFormula,
} from './priceFormula'
import type { FormulaIssue, PriceContext } from './priceFormula'
import { evaluate } from './formula/evaluate'
import { parseExpression } from './formula/parser'
import type { PriceFormula } from './types'

const LOWEST_RATIO = BUILTIN_PRICE_FORMULAS[0].formula // 문서 5.7 가. 최저가 비율
const BASE_80 = BUILTIN_PRICE_FORMULAS[1].formula // 문서 5.7 나. 기준가격 80% 구간

/** 구간이 하나뿐인 산식 */
function single(expression: string, extra: Partial<PriceFormula> = {}): PriceFormula {
  return { ...emptyPriceFormula(), name: '시험 산식', branches: [{ condition: null, expression }], ...extra }
}

function context(bidPrices: (number | null)[], extra: Partial<PriceContext> = {}): PriceContext {
  return {
    maxScore: 20,
    estimatedPrice: 100_000_000,
    budgetAmount: null,
    bids: bidPrices.map((bidPrice, i) => ({ key: i + 1, label: `${'가나다라마'[i]}업체`, bidPrice })),
    decimalPlaces: 4,
    roundingMode: 'ROUND',
    ...extra,
  }
}

/** 수식 하나를 입찰가격 1건(1,000원)으로 계산해 자릿수 처리 전 값을 돌려준다. */
function rawOf(expression: string): string | null {
  const [result] = computePriceScores(single(expression), context([1000], { maxScore: 1000 }))
  return result.trace?.rawValue ?? null
}

function errors(issues: FormulaIssue[]): FormulaIssue[] {
  return issues.filter((issue) => issue.level === 'error')
}

function warnings(issues: FormulaIssue[]): FormulaIssue[] {
  return issues.filter((issue) => issue.level === 'warning')
}

describe('변수와 함수 목록', () => {
  it('문서 5.3의 변수 8개와 함수 10개를 제공한다', () => {
    expect(PRICE_VARIABLES.map((v) => v.name)).toEqual([
      '배점',
      '입찰가격',
      '최저입찰가격',
      '최고입찰가격',
      '평균입찰가격',
      '유효업체수',
      '추정가격',
      '사업예산',
    ])
    expect(PRICE_VARIABLES.map((v) => v.alias)).toEqual([
      'MAX_SCORE',
      'BID_PRICE',
      'MIN_BID_PRICE',
      'MAX_BID_PRICE',
      'AVG_BID_PRICE',
      'VENDOR_COUNT',
      'ESTIMATED_PRICE',
      'BUDGET_AMOUNT',
    ])
    expect(PRICE_FUNCTIONS.map((f) => [f.name, f.alias, f.arity])).toEqual([
      ['최대', 'MAX', 2],
      ['최소', 'MIN', 2],
      ['반올림', 'ROUND', 2],
      ['버림', 'ROUNDDOWN', 2],
      ['올림', 'ROUNDUP', 2],
      ['절대값', 'ABS', 1],
      ['만약', 'IF', 3],
      ['그리고', 'AND', 2],
      ['또는', 'OR', 2],
      ['아님', 'NOT', 1],
    ])
  })
})

describe('검산용 예시 (문서 5.7) — 고정 테스트', () => {
  it('산식 나: 기준가격 1억 원, 배점 20점, 소수 넷째 자리 반올림', () => {
    // 기준가격 = 추정가격 = 100,000,000
    // 기준80 = 80,000,000 / 기준70 = 70,000,000
    // 최저입찰가격 = 75,000,000 → 평가최저가 = 최대(75,000,000, 70,000,000) = 75,000,000
    //
    // 95,000,000: 기준80 이상 → 3구간. 20 × 75,000,000 ÷ 95,000,000 = 1500 ÷ 95 = 15.789473… → 15.7895
    // 85,000,000: 기준80 이상 → 3구간. 20 × 75,000,000 ÷ 85,000,000 = 1500 ÷ 85 = 17.647058… → 17.6471
    // 75,000,000: 기준70 이상 기준80 미만 → 2구간.
    //   20 × 75,000,000 ÷ 80,000,000 = 18.75
    //   2 × (80,000,000 − 75,000,000) ÷ (80,000,000 − 70,000,000) = 2 × 0.5 = 1
    //   18.75 + 1 = 19.75 → 19.7500
    const results = computePriceScores(BASE_80, context([95_000_000, 85_000_000, 75_000_000]))
    expect(results.map((r) => r.error)).toEqual([null, null, null])
    expect(results.map((r) => r.score)).toEqual([15.7895, 17.6471, 19.75])
    expect(results.map((r) => r.trace?.branchIndex)).toEqual([2, 2, 1])
    expect(results.map((r) => r.key)).toEqual([1, 2, 3])
  })

  it('산식 가: 배점 10점, 소수 둘째 자리 반올림', () => {
    // 최저입찰가격 = 280,000,000
    // 450,000,000: 10 × 280 ÷ 450 = 6.2222… → 6.22
    // 380,000,000: 10 × 280 ÷ 380 = 7.3684… → 7.37
    // 280,000,000: 10 × 280 ÷ 280 = 10 → 10.00
    const results = computePriceScores(
      LOWEST_RATIO,
      context([450_000_000, 380_000_000, 280_000_000], { maxScore: 10, decimalPlaces: 2, estimatedPrice: null }),
    )
    expect(results.map((r) => r.error)).toEqual([null, null, null])
    expect(results.map((r) => r.score)).toEqual([6.22, 7.37, 10])
  })

  it('계산 과정에 변수, 보조 값, 적용 구간, 자릿수 처리 전·후 값을 남긴다', () => {
    const results = computePriceScores(BASE_80, context([95_000_000, 85_000_000, 75_000_000]))
    expect(results[2].trace).toEqual({
      variables: [
        { name: '배점', value: '20' },
        { name: '입찰가격', value: '75000000' },
        { name: '최저입찰가격', value: '75000000' },
        { name: '추정가격', value: '100000000' },
      ],
      definitions: [
        { name: '기준가격', value: '100000000' },
        { name: '기준80', value: '80000000' },
        { name: '기준70', value: '70000000' },
        { name: '평가최저가', value: '75000000' },
      ],
      branchIndex: 1,
      rawValue: '19.75',
      roundedValue: 19.75,
      clamped: 'NONE',
    })
    // 1500 ÷ 95 = 300 ÷ 19 = 15 + 15/19. 15/19 = 0.789473684210526315(18자리 순환).
    // 자릿수를 맞출 때 쓴 값(소수 20자리): 순환마디 18자리 + "78", 그 다음 자리가 9여서 올림 → …79
    expect(results[0].trace?.rawValue).toBe('15.78947368421052631579')
    expect(results[0].trace?.roundedValue).toBe(15.7895)
  })
})

describe('십진 계산', () => {
  it('우선순위대로 계산한다', () => {
    expect(rawOf('1 + 2 * 3')).toBe('7')
    expect(rawOf('(1 + 2) * 3')).toBe('9')
    expect(rawOf('10 - 4 - 3')).toBe('3') // 오른쪽부터 묶으면 9가 된다
    expect(rawOf('24 / 4 / 2')).toBe('3') // 오른쪽부터 묶으면 12가 된다
    expect(rawOf('-2 * 3 + 10')).toBe('4')
    expect(rawOf('10 - -3')).toBe('13')
    expect(rawOf('200 * 12.5%')).toBe('25')
  })

  it('부동소수 오차가 없다', () => {
    expect(rawOf('0.1 + 0.2')).toBe('0.3')
    expect(rawOf('1.1 * 3')).toBe('3.3')
  })

  it('중간 계산은 유효 자릿수 40자리로 하고 자릿수를 맞추지 않는다', () => {
    const valueOf = (expression: string): string => {
      const result = evaluate(parseExpression(expression), new Map())
      return typeof result === 'boolean' ? String(result) : result.value.toFixed()
    }
    // 1 ÷ 3 = 0.333…(3이 40개), 거기에 3을 곱하면 0.999…(9가 40개)
    expect(valueOf('1 / 3')).toBe('0.' + '3'.repeat(40))
    expect(valueOf('1 / 3 * 3')).toBe('0.' + '9'.repeat(40))
    // 계산 과정에는 끝자리 오차를 정리한 값을 적는다.
    expect(rawOf('1 / 3')).toBe('0.' + '3'.repeat(20))
    expect(rawOf('1 / 3 * 3')).toBe('1')
  })

  it('함수', () => {
    expect(rawOf('최대(3, 5)')).toBe('5')
    expect(rawOf('최소(3, 5)')).toBe('3')
    expect(rawOf('절대값(-3)')).toBe('3')
    expect(rawOf('반올림(2.345, 2)')).toBe('2.35')
    expect(rawOf('반올림(-2.345, 2)')).toBe('-2.35') // 5는 0에서 먼 쪽으로
    expect(rawOf('버림(2.349, 2)')).toBe('2.34')
    expect(rawOf('버림(-2.349, 2)')).toBe('-2.34') // 0 쪽으로
    expect(rawOf('올림(2.341, 2)')).toBe('2.35')
    expect(rawOf('올림(-2.341, 2)')).toBe('-2.35') // 0에서 먼 쪽으로
    expect(rawOf('반올림(1234.5, 0)')).toBe('1235')
    expect(rawOf('ROUND(2.345, 2) + ABS(-1)')).toBe('3.35')
  })

  it('조건과 비교', () => {
    expect(rawOf('만약(1 < 2, 10, 20)')).toBe('10')
    expect(rawOf('만약(2 >= 2, 1, 0)')).toBe('1')
    expect(rawOf('만약(2 <= 1, 1, 0)')).toBe('0')
    expect(rawOf('만약(2 = 2, 1, 0)')).toBe('1')
    expect(rawOf('만약(2 <> 2, 1, 0)')).toBe('0')
    expect(rawOf('만약(0.1 + 0.2 = 0.3, 1, 0)')).toBe('1')
    expect(rawOf('만약(그리고(1 < 2, 2 < 1), 10, 20)')).toBe('20')
    expect(rawOf('만약(또는(1 < 2, 2 < 1), 10, 20)')).toBe('10')
    expect(rawOf('만약(아님(1 < 2), 10, 20)')).toBe('20')
    expect(rawOf('IF(AND(1 < 2, NOT(2 < 1)), 10, 20)')).toBe('10')
  })

  it('만약은 고른 쪽만 계산한다', () => {
    // 입찰가격 1000: 조건이 참이므로 0으로 나누는 쪽은 계산하지 않는다.
    expect(rawOf('만약(입찰가격 = 1000, 7, 1 / (입찰가격 - 1000))')).toBe('7')
  })

  it('집계 변수', () => {
    // 입찰가격 100, 200, 400 → 최저 100, 최고 400, 평균 700 ÷ 3 = 233.333…, 유효업체수 3
    const ctx = context([100, 200, 400], { maxScore: 1000, decimalPlaces: 2 })
    expect(computePriceScores(single('최저입찰가격'), ctx).map((r) => r.score)).toEqual([100, 100, 100])
    expect(computePriceScores(single('최고입찰가격'), ctx).map((r) => r.score)).toEqual([400, 400, 400])
    expect(computePriceScores(single('평균입찰가격'), ctx).map((r) => r.score)).toEqual([233.33, 233.33, 233.33])
    expect(computePriceScores(single('유효업체수'), ctx).map((r) => r.score)).toEqual([3, 3, 3])
    // 입찰가격은 업체마다 다르다: 100 × 2 = 200, 200 × 2 = 400, 400 × 2 = 800
    expect(computePriceScores(single('입찰가격 × 2'), ctx).map((r) => r.score)).toEqual([200, 400, 800])
  })

  it('영문 별칭으로 써도 같은 값이다', () => {
    const korean = computePriceScores(single('배점 × 최저입찰가격 ÷ 입찰가격'), context([450, 380, 280], { decimalPlaces: 2 }))
    const english = computePriceScores(single('max_score * MIN_BID_PRICE / Bid_Price'), context([450, 380, 280], { decimalPlaces: 2 }))
    // 20 × 280 ÷ 450 = 12.444… → 12.44 / 20 × 280 ÷ 380 = 14.736… → 14.74 / 20
    expect(korean.map((r) => r.score)).toEqual([12.44, 14.74, 20])
    expect(english.map((r) => r.score)).toEqual([12.44, 14.74, 20])
  })

  it('사업의 소수점 설정을 결과에 한 번 적용한다', () => {
    // 10 × 280 ÷ 450 = 6.2222…
    const run = (decimalPlaces: number, roundingMode: PriceContext['roundingMode']): number | null =>
      computePriceScores(LOWEST_RATIO, context([450, 280], { maxScore: 10, decimalPlaces, roundingMode }))[0].score
    expect(run(2, 'ROUND')).toBe(6.22)
    expect(run(2, 'FLOOR')).toBe(6.22)
    expect(run(2, 'CEIL')).toBe(6.23)
    expect(run(0, 'ROUND')).toBe(6)
    expect(run(0, 'CEIL')).toBe(7)
    expect(run(4, 'ROUND')).toBe(6.2222)
  })
})

describe('계산 불가 (문서 5.4)', () => {
  /** 집계 변수를 쓰지 않는 산식. 입찰가격이 추정가격의 80% 이하면 만점, 아니면 비율 */
  const NO_AGGREGATE = single('만약(입찰가격 <= 추정가격 × 80%, 배점, 배점 × 추정가격 × 80% ÷ 입찰가격)')

  it('입찰가격 미입력: 그 업체만 계산 불가다(집계 변수를 쓰지 않는 산식)', () => {
    // 가업체 100,000,000: 20 × 100,000,000 × 0.8 ÷ 100,000,000 = 16
    const results = computePriceScores(NO_AGGREGATE, context([100_000_000, null]))
    expect(results[0]).toMatchObject({ score: 16, error: null })
    expect(results[1]).toEqual({ key: 2, score: null, error: '입찰가격이 입력되지 않았습니다.', trace: null })
  })

  it('집계 변수를 쓰는데 다른 유효 업체의 입찰가격이 없으면 모두 계산 불가다', () => {
    const results = computePriceScores(LOWEST_RATIO, context([450_000_000, null, 280_000_000], { maxScore: 10 }))
    expect(results[0].score).toBeNull()
    expect(results[0].error).toBe('나업체의 입찰가격이 없어 최저입찰가격을 정할 수 없습니다.')
    expect(results[1].error).toBe('입찰가격이 입력되지 않았습니다.')
    expect(results[2].error).toBe('나업체의 입찰가격이 없어 최저입찰가격을 정할 수 없습니다.')
    expect(results.every((r) => r.trace === null)).toBe(true)
  })

  it('산식이 참조하는 추정가격이 없으면 계산 불가다', () => {
    const results = computePriceScores(BASE_80, context([95_000_000, 75_000_000], { estimatedPrice: null }))
    expect(results.map((r) => r.score)).toEqual([null, null])
    expect(results.map((r) => r.error)).toEqual(['추정가격이 입력되지 않았습니다.', '추정가격이 입력되지 않았습니다.'])
  })

  it('산식이 참조하는 사업예산이 없으면 계산 불가다', () => {
    const formula = single('배점 × 사업예산 × 70% ÷ 입찰가격')
    const missing = computePriceScores(formula, context([100], { budgetAmount: null }))
    expect(missing[0].error).toBe('사업예산이 입력되지 않았습니다.')
    // 20 × 100 × 0.7 ÷ 100 = 14
    const present = computePriceScores(formula, context([100], { budgetAmount: 100, estimatedPrice: null }))
    expect(present[0]).toMatchObject({ score: 14, error: null })
  })

  it('참조하지 않는 추정가격·사업예산은 없어도 된다', () => {
    const results = computePriceScores(
      LOWEST_RATIO,
      context([450_000_000, 280_000_000], { maxScore: 10, estimatedPrice: null, budgetAmount: null }),
    )
    expect(results.map((r) => r.error)).toEqual([null, null])
  })

  it('추정가격과 사업예산이 둘 다 필요한데 둘 다 없으면 함께 알린다', () => {
    const formula = single('배점 × 최소(추정가격, 사업예산) ÷ 입찰가격')
    const results = computePriceScores(formula, context([100], { estimatedPrice: null, budgetAmount: null }))
    expect(results[0].error).toBe('추정가격과 사업예산이 입력되지 않았습니다.')
  })

  it('0으로 나누기: 어느 구간의 수식인지 알린다', () => {
    // 가업체(100원)는 최저가여서 분모가 0. 나업체(200원)는 20 ÷ (200 − 100) = 0.2
    const results = computePriceScores(single('배점 ÷ (입찰가격 − 최저입찰가격)'), context([100, 200]))
    expect(results[0].score).toBeNull()
    expect(results[0].error).toContain('1번째 구간의 수식에서 0으로 나누었습니다')
    expect(results[1]).toMatchObject({ score: 0.2, error: null })
  })

  it('0으로 나누기: 어느 보조 값인지, 어느 조건인지 알린다', () => {
    const inDefinition: PriceFormula = {
      ...emptyPriceFormula(),
      definitions: [
        { name: '차이', expression: '입찰가격 − 최저입찰가격' },
        { name: '비율', expression: '배점 ÷ 차이' },
      ],
      branches: [{ condition: null, expression: '비율' }],
    }
    expect(computePriceScores(inDefinition, context([100, 200]))[0].error).toContain(
      "2번째 보조 값 '비율'에서 0으로 나누었습니다",
    )

    const inCondition: PriceFormula = {
      ...emptyPriceFormula(),
      branches: [
        { condition: '배점 ÷ (입찰가격 − 최저입찰가격) > 1', expression: '배점' },
        { condition: null, expression: '배점 × 최저입찰가격 ÷ 입찰가격' },
      ],
    }
    expect(computePriceScores(inCondition, context([100, 200]))[0].error).toContain(
      '1번째 구간의 조건에서 0으로 나누었습니다',
    )
  })

  it('결과가 배점을 넘으면(범위 제한 끔) 계산 불가다 — 문서의 10.75점 예', () => {
    // 배점 10, 기준가격 1억, 입찰가격 = 최저입찰가격 = 70,000,000
    // 평가최저가 = 최대(70,000,000, 70,000,000) = 70,000,000. 기준70 이상 기준80 미만 → 2구간
    // 10 × 70 ÷ 80 = 8.75, 2 × (80 − 70) ÷ (80 − 70) = 2 → 10.75
    const [result] = computePriceScores(BASE_80, context([70_000_000], { maxScore: 10 }))
    expect(result.score).toBeNull()
    expect(result.error).toBe('계산 결과 10.75점이 배점 10점을 넘습니다. 산식을 고치거나 범위 제한을 켜세요.')
    expect(result.trace?.roundedValue).toBe(10.75)
  })

  it('결과가 0점보다 작으면(범위 제한 끔) 계산 불가다', () => {
    // 10 − 30000 ÷ 1000 = −20
    const [result] = computePriceScores(single('배점 − 입찰가격 ÷ 1000'), context([30000], { maxScore: 10 }))
    expect(result.score).toBeNull()
    expect(result.error).toBe('계산 결과 -20점이 0점보다 작습니다. 산식을 고치거나 범위 제한을 켜세요.')
  })

  it('산식에 오류가 있으면 모든 업체가 계산 불가이고 예외를 던지지 않는다', () => {
    const results = computePriceScores(single('배점 × (입찰가격'), context([100, 200]))
    expect(results.map((r) => r.score)).toEqual([null, null])
    expect(results[0].error).toContain('가격 산식에 오류가 있어 계산할 수 없습니다')
    expect(results[0].error).toContain('1번째 구간의 수식')
    expect(results[0].error).toContain('닫는 괄호가 하나 모자랍니다')
  })

  it('직접 입력 방식의 산식은 계산하지 않는다', () => {
    const results = computePriceScores({ ...emptyPriceFormula('MANUAL'), description: '외부 통보' }, context([100]))
    expect(results[0].score).toBeNull()
    expect(results[0].error).toContain('직접 입력 방식')
  })

  it('반올림 자릿수가 계산해 보니 0~10의 정수가 아니면 계산 불가다', () => {
    const [result] = computePriceScores(single('반올림(배점, 입찰가격)'), context([12]))
    expect(result.score).toBeNull()
    expect(result.error).toContain('자릿수는 0~10의 정수여야 합니다')
  })
})

describe('범위 제한', () => {
  it('켜면 배점을 넘는 값을 배점으로 맞추고 표시한다', () => {
    // 위의 10.75점 예
    const formula: PriceFormula = { ...BASE_80, clampToRange: true }
    const [result] = computePriceScores(formula, context([70_000_000], { maxScore: 10 }))
    expect(result.score).toBe(10)
    expect(result.error).toBeNull()
    expect(result.trace).toMatchObject({ rawValue: '10.75', roundedValue: 10.75, clamped: 'MAX' })
  })

  it('켜면 0점보다 작은 값을 0점으로 맞추고 표시한다', () => {
    const formula = single('배점 − 입찰가격 ÷ 1000', { clampToRange: true })
    const [result] = computePriceScores(formula, context([30000], { maxScore: 10 }))
    expect(result.score).toBe(0)
    expect(result.trace).toMatchObject({ rawValue: '-20', roundedValue: -20, clamped: 'MIN' })
  })

  it('범위 안의 값은 건드리지 않는다. 0점과 배점은 범위 안이다', () => {
    const on = { clampToRange: true }
    expect(computePriceScores(single('배점 + 입찰가격 × 0', on), context([100]))[0]).toMatchObject({
      score: 20,
      trace: { clamped: 'NONE' },
    })
    expect(computePriceScores(single('입찰가격 × 0 × 배점', on), context([100]))[0]).toMatchObject({
      score: 0,
      trace: { clamped: 'NONE' },
    })
    expect(computePriceScores(single('배점 + 입찰가격 × 0'), context([100]))[0]).toMatchObject({ score: 20, error: null })
  })

  it('범위는 자릿수를 맞춘 값으로 판단한다', () => {
    // 10 + 0.004 = 10.004. 소수 둘째 자리 반올림이면 10.00이어서 범위 안이고, 올림이면 10.01이어서 범위 밖이다.
    const formula = single('배점 + 0.004 + 입찰가격 × 0')
    const rounded = computePriceScores(formula, context([100], { maxScore: 10, decimalPlaces: 2, roundingMode: 'ROUND' }))
    expect(rounded[0]).toMatchObject({ score: 10, error: null })
    const ceiled = computePriceScores(formula, context([100], { maxScore: 10, decimalPlaces: 2, roundingMode: 'CEIL' }))
    expect(ceiled[0].score).toBeNull()
    expect(ceiled[0].error).toContain('계산 결과 10.01점이 배점 10점을 넘습니다')
  })
})

describe('끊긴 나눗셈의 끝자리 오차', () => {
  /** 추정가격 9억, 입찰 3곳 모두 3억. 분모는 1 − 1/3 − 1/3 − 1/3 = 0이다. */
  const zeroBids = context([300_000_000, 300_000_000, 300_000_000], { estimatedPrice: 900_000_000, decimalPlaces: 2 })
  const ratioDivisor = '(1 − 최저입찰가격 ÷ 추정가격 − 평균입찰가격 ÷ 추정가격 − 최고입찰가격 ÷ 추정가격)'

  it('수학적으로 0인 분모는 오차가 남아 있어도 0으로 나눈 것이다', () => {
    for (const clampToRange of [true, false]) {
      const formulas = [
        single(`배점 × (1 − 입찰가격 ÷ 추정가격) ÷ ${ratioDivisor}`, { clampToRange }),
        // 보조 값을 거치거나, 곱하거나, 큰 값을 더했다 빼도 오차의 크기를 따라간다.
        { ...single('배점 × 입찰가격 ÷ 분모', { clampToRange }), definitions: [{ name: '분모', expression: ratioDivisor }] },
        single(`배점 ÷ (${ratioDivisor} × 추정가격 × 추정가격)`, { clampToRange }),
        single('배점 × 입찰가격 ÷ (추정가격 × 추정가격 ÷ 7 + 1 − 추정가격 × 추정가격 ÷ 7 − 1)', { clampToRange }),
        single('배점 ÷ 최대(추정가격 ÷ 7 × 7 − 추정가격, 절대값(추정가격 ÷ 3 × 3 − 추정가격))', { clampToRange }),
      ]
      for (const formula of formulas) {
        const results = computePriceScores(formula, zeroBids)
        for (const result of results) {
          expect(result.score, formula.branches[0].expression).toBeNull()
          expect(result.error, formula.branches[0].expression).toContain('0으로 나누었습니다')
        }
      }
    }
  })

  it('정상으로 아주 작은 분모는 막지 않는다', () => {
    // 1 ÷ 금액²의 크기는 1e-18 안팎이고, 금액⁴이면 1e-34 안팎이다.
    expect(rawOf('100 ÷ (1 ÷ (추정가격 × 추정가격)) ÷ (추정가격 × 추정가격)')).toBe('100')
    expect(rawOf('100 ÷ (1 ÷ (추정가격 × 추정가격 × 추정가격 × 추정가격)) ÷ (추정가격 × 추정가격 × 추정가격 × 추정가격)')).toBe('100')
    // 9억 원과 899,999,999원처럼 1원 차이인 비율의 차(약 1e-9)와, 그 제곱의 역수의 차도 0이 아니다.
    const near = context([899_999_999, 900_000_000], { estimatedPrice: 900_000_000 })
    expect(computePriceScores(single('배점 × 0 + 1 ÷ (최고입찰가격 ÷ 추정가격 − 최저입찰가격 ÷ 추정가격) ÷ 추정가격'), near).map((row) => row.score)).toEqual([1, 1])
    const inverse = '(1 ÷ (최저입찰가격 × 최저입찰가격) − 1 ÷ (최고입찰가격 × 최고입찰가격))'
    expect(computePriceScores(single(`배점 × ${inverse} ÷ ${inverse}`), near).map((row) => row.score)).toEqual([20, 20])
    // 끊기지 않은 뺄셈은 아무리 작아도 정확하다.
    expect(rawOf(`0.${'0'.repeat(38)}1 ÷ (1 − 0.${'9'.repeat(39)})`)).toBe('1')
  })

  it('상수만으로 된 분모도 저장 전에 같은 기준으로 막는다', () => {
    const issues = errors(validatePriceFormula(single('배점 × 입찰가격 ÷ (1 − 1 ÷ 3 − 1 ÷ 3 − 1 ÷ 3)')))
    expect(issues.map((issue) => issue.message)).toEqual([expect.stringContaining('0으로 나누는 수식입니다')])
    expect(errors(validatePriceFormula(single('배점 × 입찰가격 ÷ (1 ÷ 3 − 0.3333333333)')))).toEqual([])
  })

  it('계산 과정의 처리 전 값과 보조 값은 정리한 값이어서, 적힌 값으로 검산하면 점수가 나온다', () => {
    const bids = context([210_000_000, 630_000_000], { maxScore: 30, decimalPlaces: 2, roundingMode: 'FLOOR' })
    const [, result] = computePriceScores(single('최저입찰가격 ÷ 입찰가격 × 배점'), bids)
    expect(result.trace).toMatchObject({ rawValue: '10', roundedValue: 10 })
    expect(result.score).toBe(10)

    const [, viaDefinition] = computePriceScores(
      {
        ...single('기본점수 + 잔차 × 0 + 역수 × 0'),
        definitions: [
          { name: '비율', expression: '최저입찰가격 ÷ 입찰가격' },
          { name: '기본점수', expression: '비율 × 배점' },
          { name: '잔차', expression: '1 − 비율 × 3' },
          { name: '역수', expression: '1 ÷ (입찰가격 × 입찰가격 × 입찰가격)' },
        ],
      },
      bids,
    )
    expect(viaDefinition.trace?.definitions).toEqual([
      { name: '비율', value: '0.33333333333333333333' },
      { name: '기본점수', value: '10' },
      { name: '잔차', value: '0' },
      // 정상으로 아주 작은 값을 0으로 적지 않는다. 1 ÷ 6.3억³
      { name: '역수', value: expect.stringMatching(/^0\.0{26}39992\d+$/) },
    ])
    expect(viaDefinition.score).toBe(10)
  })
})

describe('저장 전 검사: 오류', () => {
  it('기본 제공 산식에는 오류도 경고도 없다', () => {
    expect(validatePriceFormula(LOWEST_RATIO)).toEqual([])
    expect(validatePriceFormula(BASE_80)).toEqual([])
  })

  it('문법 오류는 위치와 함께 알린다', () => {
    const issues = validatePriceFormula(single('배점 × (입찰가격'))
    expect(errors(issues)).toHaveLength(1)
    expect(issues[0]).toMatchObject({ level: 'error', where: { kind: 'expression', index: 0 } })
    expect(issues[0].message).toContain('닫는 괄호가 하나 모자랍니다')
  })

  it('없는 이름에는 비슷한 이름을 알려 준다', () => {
    const issues = errors(validatePriceFormula(single('배점 × 최저입찰가 ÷ 입찰가격')))
    expect(issues).toHaveLength(1)
    expect(issues[0].message).toContain('최저입찰가 → 최저입찰가격')
    // "배점 × " 다섯 글자 뒤
    expect(issues[0].position).toBe(5)
    expect(issues[0].where).toEqual({ kind: 'expression', index: 0 })
  })

  it('객체의 속성 이름은 없는 이름이다', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'prototype', 'valueOf']) {
      const asValue = errors(validatePriceFormula(single(`배점 × ${name} ÷ 입찰가격`)))
      expect(asValue, name).toHaveLength(1)
      expect(asValue[0].message, name).toContain('이름이 없습니다')
      const asCall = errors(validatePriceFormula(single(`배점 × ${name}(1) ÷ 입찰가격`)))
      expect(asCall, name).toHaveLength(1)
      expect(asCall[0].message, name).toContain('함수가 없습니다')
      expect(computePriceScores(single(`배점 × ${name} ÷ 입찰가격`), context([100]))[0].score, name).toBeNull()
    }
  })

  it('보조 값의 이름이 __proto__나 constructor여도 보통 이름처럼 동작한다', () => {
    const formula: PriceFormula = {
      ...emptyPriceFormula(),
      definitions: [
        { name: '__proto__', expression: '5' },
        { name: 'constructor', expression: '__proto__ × 2' },
      ],
      branches: [{ condition: null, expression: 'constructor + 배점 + 입찰가격 × 0' }],
    }
    expect(errors(validatePriceFormula(formula))).toEqual([])
    // 5 × 2 + 20 = 30
    const [result] = computePriceScores(formula, context([100], { maxScore: 20 }))
    expect(result.trace?.rawValue).toBe('30')
  })

  it('함수의 인자 개수가 고정이다. 숫자에 쉼표를 넣은 실수를 잡는다', () => {
    const issues = errors(validatePriceFormula(single('배점 × 최대(입찰가격, 1,500) ÷ 입찰가격')))
    expect(issues).toHaveLength(1)
    expect(issues[0].message).toContain('최대의 인자는 2개여야 하는데 3개입니다')
    expect(issues[0].message).toContain('숫자에 쉼표를 넣었다면 빼세요')
    expect(errors(validatePriceFormula(single('절대값(배점, 입찰가격)')))[0].message).toContain('인자는 1개여야 하는데 2개')
    expect(errors(validatePriceFormula(single('만약(입찰가격 > 1, 배점)')))[0].message).toContain('인자는 3개여야 하는데 2개')
  })

  it('함수를 값처럼, 값을 함수처럼 쓰면 오류다', () => {
    expect(errors(validatePriceFormula(single('배점 × 최대 ÷ 입찰가격')))[0].message).toContain('함수입니다')
    expect(errors(validatePriceFormula(single('배점(입찰가격)')))[0].message).toContain('함수가 아니라 값입니다')
    expect(errors(validatePriceFormula(single('배점 × 최데(입찰가격, 1)')))[0].message).toContain('최데 → 최대')
  })

  it('보조 값 이름: 겹침, 변수·함수 이름, 쓸 수 없는 이름', () => {
    const withDefinitions = (definitions: PriceFormula['definitions']): FormulaIssue[] =>
      errors(validatePriceFormula({ ...single('배점 × 최저입찰가격 ÷ 입찰가격'), definitions }))

    const duplicated = withDefinitions([
      { name: '기준', expression: '1' },
      { name: '기준', expression: '2' },
    ])
    expect(duplicated).toHaveLength(1)
    expect(duplicated[0].where).toEqual({ kind: 'definition', index: 1 })
    expect(duplicated[0].message).toContain('겹칩니다')

    expect(withDefinitions([{ name: '배점', expression: '1' }])[0].message).toContain('이미 있는 변수')
    expect(withDefinitions([{ name: 'bid_price', expression: '1' }])[0].message).toContain('이미 있는 변수')
    expect(withDefinitions([{ name: '최대', expression: '1' }])[0].message).toContain('함수')
    expect(withDefinitions([{ name: '', expression: '1' }])[0].message).toContain('이름이 비어 있습니다')
    expect(withDefinitions([{ name: '1등', expression: '1' }])[0].message).toContain('이름으로 쓸 수 없습니다')
    expect(withDefinitions([{ name: '기준 가격', expression: '1' }])[0].message).toContain('이름으로 쓸 수 없습니다')
    expect(withDefinitions([{ name: '기준-가격', expression: '1' }])[0].message).toContain('이름으로 쓸 수 없습니다')
    // 영문 이름은 대소문자를 가리지 않으므로 겹친다
    expect(
      withDefinitions([
        { name: 'base', expression: '1' },
        { name: 'BASE', expression: '2' },
      ])[0].message,
    ).toContain('겹칩니다')
  })

  it('보조 값은 앞에서 정의한 것만 쓸 수 있다', () => {
    const forward = errors(
      validatePriceFormula({
        ...single('배점 × 최저입찰가격 ÷ 입찰가격'),
        definitions: [
          { name: '기준80', expression: '기준가격 × 80%' },
          { name: '기준가격', expression: '추정가격' },
        ],
      }),
    )
    expect(forward).toHaveLength(1)
    expect(forward[0].where).toEqual({ kind: 'definition', index: 0 })
    expect(forward[0].message).toContain('아래에서 정의됩니다')

    const self = errors(
      validatePriceFormula({
        ...single('배점 × 최저입찰가격 ÷ 입찰가격'),
        definitions: [{ name: '누적', expression: '누적 + 1' }],
      }),
    )
    expect(self).toHaveLength(1)
    expect(self[0].message).toContain('자기 자신')
  })

  it('조건 칸은 참·거짓, 수식 칸과 보조 값은 숫자여야 한다', () => {
    const numericCondition = errors(
      validatePriceFormula({
        ...emptyPriceFormula(),
        branches: [
          { condition: '입찰가격 × 2', expression: '배점' },
          { condition: null, expression: '배점 × 50%' },
        ],
      }),
    )
    expect(numericCondition).toHaveLength(1)
    expect(numericCondition[0].where).toEqual({ kind: 'condition', index: 0 })
    expect(numericCondition[0].message).toContain('조건 칸에는 참·거짓')

    const booleanExpression = errors(validatePriceFormula(single('입찰가격 < 배점')))
    expect(booleanExpression).toHaveLength(1)
    expect(booleanExpression[0].where).toEqual({ kind: 'expression', index: 0 })
    expect(booleanExpression[0].message).toContain('수식 칸에는 숫자')

    const booleanDefinition = errors(
      validatePriceFormula({
        ...single('배점 × 최저입찰가격 ÷ 입찰가격'),
        definitions: [{ name: '저가', expression: '입찰가격 < 추정가격 × 70%' }],
      }),
    )
    expect(booleanDefinition).toHaveLength(1)
    expect(booleanDefinition[0].message).toContain('보조 값은 숫자여야')

    // 함수 인자와 연산의 형식도 본다
    expect(errors(validatePriceFormula(single('만약(입찰가격, 배점, 0)')))[0].message).toContain('만약의 1번째 인자')
    expect(errors(validatePriceFormula(single('배점 × (입찰가격 < 1)')))[0].message).toContain('×의 오른쪽')
    expect(errors(validatePriceFormula(single('최대(입찰가격 < 1, 배점)')))[0].message).toContain('최대의 1번째 인자')
  })

  it('마지막 구간에는 조건이 없고, 그 밖의 구간에는 조건이 있어야 한다', () => {
    const lastHasCondition = errors(
      validatePriceFormula({
        ...emptyPriceFormula(),
        branches: [{ condition: '입찰가격 < 추정가격', expression: '배점 × 최저입찰가격 ÷ 입찰가격' }],
      }),
    )
    expect(lastHasCondition).toHaveLength(1)
    expect(lastHasCondition[0].where).toEqual({ kind: 'condition', index: 0 })
    expect(lastHasCondition[0].message).toContain("마지막 구간은 조건이 없는 '그 밖의 경우'")

    const middleHasNone = errors(
      validatePriceFormula({
        ...emptyPriceFormula(),
        branches: [
          { condition: null, expression: '배점' },
          { condition: null, expression: '배점 × 최저입찰가격 ÷ 입찰가격' },
        ],
      }),
    )
    expect(middleHasNone).toHaveLength(1)
    expect(middleHasNone[0].where).toEqual({ kind: 'condition', index: 0 })
    expect(middleHasNone[0].message).toContain('조건이 비어 있습니다')
  })

  it('구간은 1~10개, 보조 값은 10개까지다', () => {
    expect(errors(validatePriceFormula({ ...emptyPriceFormula(), branches: [] }))[0].message).toContain('구간이 없습니다')

    const eleven = Array.from({ length: 10 }, (_, i) => ({ condition: `입찰가격 < ${i + 1}`, expression: '배점' }))
    const tooManyBranches = errors(
      validatePriceFormula({ ...emptyPriceFormula(), branches: [...eleven, { condition: null, expression: '배점' }] }),
    )
    expect(tooManyBranches).toHaveLength(1)
    expect(tooManyBranches[0].message).toContain('구간은 10개까지')

    const definitions = Array.from({ length: 11 }, (_, i) => ({ name: `값${i + 1}`, expression: '1' }))
    const tooManyDefinitions = errors(validatePriceFormula({ ...single('배점 × 최저입찰가격 ÷ 입찰가격'), definitions }))
    expect(tooManyDefinitions).toHaveLength(1)
    expect(tooManyDefinitions[0].message).toContain('보조 값은 10개까지')
  })

  it('숫자 0으로 직접 나누는 수식은 저장할 수 없다', () => {
    expect(errors(validatePriceFormula(single('배점 × 입찰가격 ÷ 0')))[0].message).toContain('0으로 나누는 수식')
    expect(errors(validatePriceFormula(single('배점 × 입찰가격 ÷ 0%')))[0].message).toContain('0으로 나누는 수식')
    expect(errors(validatePriceFormula(single('배점 × 입찰가격 ÷ (1 − 1)')))[0].message).toContain('0으로 나누는 수식')
    // 값에 따라 0이 되는 것은 저장 전에는 알 수 없다(계산할 때 계산 불가가 된다).
    expect(errors(validatePriceFormula(single('배점 ÷ (입찰가격 − 최저입찰가격)')))).toEqual([])
  })

  it('반올림 자릿수가 숫자로 적혀 있으면 0~10의 정수인지 본다', () => {
    expect(errors(validatePriceFormula(single('반올림(배점 ÷ 입찰가격, 11)')))[0].message).toContain('0~10의 정수')
    expect(errors(validatePriceFormula(single('버림(배점 ÷ 입찰가격, 1.5)')))[0].message).toContain('0~10의 정수')
    expect(errors(validatePriceFormula(single('올림(배점 ÷ 입찰가격, -1)')))[0].message).toContain('0~10의 정수')
    expect(errors(validatePriceFormula(single('반올림(배점 ÷ 입찰가격, 10)')))).toEqual([])
  })

  it('직접 입력 방식은 사유가 비어 있을 때만 오류다', () => {
    const manual = emptyPriceFormula('MANUAL')
    expect(manual).toMatchObject({ mode: 'MANUAL', definitions: [], branches: [] })
    expect(validatePriceFormula(manual)).toHaveLength(1)
    expect(validatePriceFormula({ ...manual, description: '   ' })).toHaveLength(1)
    expect(validatePriceFormula(manual)[0]).toMatchObject({ level: 'error', where: { kind: 'formula', index: null } })
    expect(validatePriceFormula({ ...manual, description: '조달청이 통보한 점수를 쓴다.' })).toEqual([])
  })

  it('빈 산식은 수식이 비어 있다는 오류가 난다', () => {
    const issues = errors(validatePriceFormula(emptyPriceFormula()))
    expect(issues).toHaveLength(1)
    expect(issues[0].where).toEqual({ kind: 'expression', index: 0 })
    expect(issues[0].message).toContain('수식이 비어 있습니다')
  })
})

describe('저장 전 검사: 경고', () => {
  it('입찰가격이나 배점을 쓰지 않는 산식', () => {
    const noBid = validatePriceFormula(single('배점 × 50%'))
    expect(errors(noBid)).toEqual([])
    expect(warnings(noBid)).toHaveLength(1)
    expect(noBid[0].message).toContain('입찰가격을 쓰지 않습니다')
    expect(noBid[0].where).toEqual({ kind: 'formula', index: null })

    const noMax = warnings(validatePriceFormula(single('최저입찰가격 ÷ 입찰가격')))
    expect(noMax).toHaveLength(1)
    expect(noMax[0].message).toContain('배점을 쓰지 않습니다')
  })

  it('보조 값을 거쳐 쓰는 것도 쓰는 것으로 본다. 쓰이지 않는 보조 값은 세지 않는다', () => {
    const through: PriceFormula = {
      ...single('배점 × 최저입찰가격 ÷ 기준'),
      definitions: [{ name: '기준', expression: '입찰가격' }],
    }
    expect(validatePriceFormula(through)).toEqual([])

    const unused: PriceFormula = {
      ...single('배점 × 50%'),
      definitions: [{ name: '안쓰는값', expression: '입찰가격' }],
    }
    expect(warnings(validatePriceFormula(unused)).map((w) => w.message)[0]).toContain('입찰가격을 쓰지 않습니다')
  })

  it('조건 안의 나눗셈', () => {
    const issues = validatePriceFormula({
      ...emptyPriceFormula(),
      branches: [
        { condition: '입찰가격 ÷ 추정가격 >= 80%', expression: '배점 × 최저입찰가격 ÷ 입찰가격' },
        { condition: null, expression: '배점' },
      ],
    })
    expect(errors(issues)).toEqual([])
    expect(warnings(issues)).toHaveLength(1)
    expect(issues[0]).toMatchObject({ level: 'warning', where: { kind: 'condition', index: 0 }, position: 5 })
    expect(issues[0].message).toContain('조건에 나눗셈이 있습니다')
  })

  it('수식 안의 100,000 이상 숫자', () => {
    const big = warnings(validatePriceFormula(single('배점 × 100000 ÷ 입찰가격')))
    expect(big).toHaveLength(1)
    expect(big[0].message).toContain('추정가격이나 사업예산 변수를 쓰세요')
    expect(warnings(validatePriceFormula(single('배점 × 99999 ÷ 입찰가격')))).toEqual([])
    // 100000%는 금액이 아니라 비율이다
    expect(warnings(validatePriceFormula(single('배점 × 최저입찰가격 ÷ 입찰가격 × 100000%')))).toEqual([])
  })

  it('보조 값에 금액만 적은 것(예정가격)은 경고하지 않는다', () => {
    const base = single('배점 × 최소(입찰가격, 예정가격) ÷ 예정가격')
    expect(validatePriceFormula({ ...base, definitions: [{ name: '예정가격', expression: '95000000' }] })).toEqual([])
    const mixed = validatePriceFormula({ ...base, definitions: [{ name: '예정가격', expression: '95000000 × 1' }] })
    expect(warnings(mixed)).toHaveLength(1)
    expect(mixed[0].where).toEqual({ kind: 'definition', index: 0 })
  })
})

describe('해석 결과와 요약문', () => {
  it('explainExpression은 괄호를 모두 친 형태를 돌려주고, 해석할 수 없으면 null이다', () => {
    expect(explainExpression('배점 × 최저입찰가격 ÷ 추정가격 × 80%')).toBe('((배점 × 최저입찰가격) ÷ 추정가격) × 0.8')
    expect(explainExpression('배점 × 평가최저가 ÷ 기준80 + 2 × (기준80 − 입찰가격) ÷ (기준80 − 기준70)')).toBe(
      '((배점 × 평가최저가) ÷ 기준80) + ((2 × (기준80 − 입찰가격)) ÷ (기준80 − 기준70))',
    )
    expect(explainExpression('배점 × (입찰가격')).toBeNull()
    expect(explainExpression('')).toBeNull()
  })

  it('산식이 없으면 없다고 적는다', () => {
    expect(describePriceFormula(null)).toEqual(['가격 산식이 정해지지 않았습니다.'])
  })

  it('직접 입력 방식의 요약문', () => {
    expect(describePriceFormula({ ...emptyPriceFormula('MANUAL'), description: '조달청 통보 점수 사용' })).toEqual([
      '가격점수는 산식으로 계산하지 않고 관리자가 업체별로 직접 입력합니다.',
      '직접 입력 사유: 조달청 통보 점수 사용',
    ])
  })

  it('구간이 하나인 산식의 요약문', () => {
    const lines = describePriceFormula(LOWEST_RATIO)
    expect(lines[0]).toBe('산식 이름: 최저가 비율')
    expect(lines).toContain('가격점수 = 배점 × 최저입찰가격 ÷ 입찰가격')
    expect(lines).toContain('가격점수가 0점보다 작거나 배점을 넘으면 계산 불가로 처리합니다.')
  })

  it('보조 값과 구간이 있는 산식의 요약문', () => {
    const lines = describePriceFormula({ ...BASE_80, clampToRange: true })
    expect(lines).toContain('보조 값: 기준가격 = 추정가격')
    expect(lines).toContain('보조 값: 기준80 = 기준가격 × 80%')
    expect(lines).toContain('보조 값: 평가최저가 = 최대(최저입찰가격, 기준70)')
    expect(lines).toContain('1구간: 입찰가격 < 기준70 이면 가격점수 = 배점 × 30%')
    expect(lines).toContain(
      '2구간: 입찰가격 < 기준80 이면 가격점수 = 배점 × 평가최저가 ÷ 기준80 + 2 × (기준80 − 입찰가격) ÷ (기준80 − 기준70)',
    )
    expect(lines).toContain('3구간: 그 밖의 경우 가격점수 = 배점 × 평가최저가 ÷ 입찰가격')
    expect(lines).toContain('가격점수가 0점보다 작으면 0점으로, 배점을 넘으면 배점으로 맞춥니다.')
  })
})

describe('예시 계산의 경고', () => {
  it('산식 가는 경고가 없다', () => {
    expect(checkPricePreview(LOWEST_RATIO, context([100_000_000, 90_000_000, 80_000_000], { maxScore: 10 }))).toEqual([])
  })

  it('입찰가격이 낮아지는데 점수도 낮아지는 곳을 알린다', () => {
    // 산식 나, 배점 10, 기준가격 1억. 예시 100%, 90%, 80%, 75%, 65%
    // 최저입찰가격 = 65,000,000 → 평가최저가 = 최대(65,000,000, 70,000,000) = 70,000,000
    // 100,000,000: 3구간 10 × 70 ÷ 100 = 7
    //  90,000,000: 3구간 10 × 70 ÷ 90 = 7.7777… → 7.7778
    //  80,000,000: 기준80 미만이 아니므로 3구간 10 × 70 ÷ 80 = 8.75
    //  75,000,000: 2구간 10 × 70 ÷ 80 + 2 × (80 − 75) ÷ (80 − 70) = 8.75 + 1 = 9.75
    //  65,000,000: 기준70 미만 → 1구간 10 × 30% = 3
    const ctx = context([100_000_000, 90_000_000, 80_000_000, 75_000_000, 65_000_000], { maxScore: 10 })
    expect(computePriceScores(BASE_80, ctx).map((r) => r.score)).toEqual([7, 7.7778, 8.75, 9.75, 3])
    expect(checkPricePreview(BASE_80, ctx)).toEqual([
      '예시에서 입찰가격이 75,000,000원에서 65,000,000원으로 낮아지는데 가격점수도 9.75점에서 3점으로 낮아집니다. 의도한 것인지 확인하세요.',
    ])
  })

  it('배점을 넘는 예시를 알린다', () => {
    // 100,000,000: 10 × 70 ÷ 100 = 7 / 70,000,000: 10.75(위의 예)
    const ctx = context([100_000_000, 70_000_000], { maxScore: 10 })
    expect(checkPricePreview(BASE_80, ctx)).toEqual([
      '예시 입찰가격 70,000,000원에서 10.75점이 나와 배점 10점을 넘습니다. 산식을 고치거나 범위 제한을 켜세요.',
    ])
    expect(checkPricePreview({ ...BASE_80, clampToRange: true }, ctx)).toEqual([
      '예시 입찰가격 70,000,000원에서 10.75점이 나와 배점 10점을 넘습니다. 범위 제한이 켜져 있어 10점으로 맞춥니다.',
    ])
  })

  it('음수가 나오는 예시를 알린다', () => {
    // 5,000: 10 − 5 = 5 / 30,000: 10 − 30 = −20. 가격이 낮은 쪽 점수가 높으므로 점수 역전 경고는 없다.
    const ctx = context([5000, 30000], { maxScore: 10 })
    expect(checkPricePreview(single('배점 − 입찰가격 ÷ 1000'), ctx)).toEqual([
      '예시 입찰가격 30,000원에서 -20점이 나와 0점보다 작습니다. 산식을 고치거나 범위 제한을 켜세요.',
    ])
  })

  it('산식에 오류가 있으면 경고를 내지 않는다(오류는 저장 전 검사가 알린다)', () => {
    expect(checkPricePreview(single('배점 × (입찰가격'), context([100, 200]))).toEqual([])
  })
})

describe('끊긴 나눗셈의 끝자리', () => {
  it('비율을 먼저 나누어도 버림·올림·비교가 참값대로 나온다', () => {
    // 최저 1억, 입찰 3억: 30 × (1 ÷ 3) = 10
    const bids = [300_000_000, 100_000_000]
    for (const expression of ['배점 × (최저입찰가격 ÷ 입찰가격)', '배점 × 최저입찰가격 ÷ 입찰가격', '버림(배점 × (최저입찰가격 ÷ 입찰가격), 2)', '올림(배점 × (최저입찰가격 ÷ 입찰가격), 2)']) {
      for (const roundingMode of ['FLOOR', 'ROUND', 'CEIL'] as const) {
        const results = computePriceScores(single(expression), context(bids, { maxScore: 30, decimalPlaces: 2, roundingMode }))
        expect([expression, roundingMode, results.map((row) => row.score)]).toEqual([expression, roundingMode, [10, 30]])
      }
    }
    const branched: PriceFormula = {
      ...single('0'),
      branches: [
        { condition: '최저입찰가격 ÷ 입찰가격 × 3 >= 1', expression: '배점' },
        { condition: null, expression: '0' },
      ],
    }
    expect(computePriceScores(branched, context(bids, { maxScore: 30 })).map((row) => row.score)).toEqual([30, 30])
  })
})
