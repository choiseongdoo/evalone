import { describe, expect, it } from 'vitest'
import { BUILTIN_PRICE_FORMULAS, emptyPriceFormula, validatePriceFormula } from '../../domain/priceFormula'
import type { PriceFormula } from '../../domain/types'
import {
  branchLabel,
  computeExample,
  defaultExampleRows,
  groupDigits,
  groupIssues,
  insertSnippet,
  issueLocation,
  shortDecimal,
  toFormulaDraft,
  toPriceFormula,
} from './formulaEditorModel'

const BASE80 = BUILTIN_PRICE_FORMULAS[1].formula
const LOWEST = BUILTIN_PRICE_FORMULAS[0].formula

describe('커서 위치에 넣기', () => {
  it('이름은 앞 글자와 한 칸 띄워 넣고 커서를 그 뒤에 둔다', () => {
    expect(insertSnippet('배점 ×', 4, 4, { kind: 'name', text: '입찰가격' })).toEqual({ value: '배점 × 입찰가격', caret: 9 })
    expect(insertSnippet('', 0, 0, { kind: 'name', text: '배점' })).toEqual({ value: '배점', caret: 2 })
    expect(insertSnippet('최대(', 3, 3, { kind: 'name', text: '배점' })).toEqual({ value: '최대(배점', caret: 5 })
  })

  it('커서가 가운데 있으면 그 자리에 넣는다', () => {
    // "배점 × |÷ 입찰가격"의 | 자리에 넣는다
    const result = insertSnippet('배점 × ÷ 입찰가격', 5, 5, { kind: 'name', text: '최저입찰가격' })
    expect(result.value).toBe('배점 × 최저입찰가격÷ 입찰가격')
    expect(result.caret).toBe(11)
  })

  it('선택한 글자는 넣는 글자로 바뀐다', () => {
    const result = insertSnippet('배점 × 추정가격', 5, 9, { kind: 'name', text: '사업예산' })
    expect(result).toEqual({ value: '배점 × 사업예산', caret: 9 })
  })

  it('함수는 괄호와 인자 자리를 함께 넣고 커서를 괄호 안에 둔다', () => {
    expect(insertSnippet('', 0, 0, { kind: 'function', name: '최대', arity: 2 })).toEqual({ value: '최대(, )', caret: 3 })
    expect(insertSnippet('배점 ×', 4, 4, { kind: 'function', name: '만약', arity: 3 })).toEqual({
      value: '배점 × 만약(, , )',
      caret: 8,
    })
    expect(insertSnippet('', 0, 0, { kind: 'function', name: '절대값', arity: 1 })).toEqual({ value: '절대값()', caret: 4 })
  })

  it('연산 기호는 앞뒤를 한 칸씩 띄우고, 괄호와 %는 붙여 넣는다', () => {
    expect(insertSnippet('배점', 2, 2, { kind: 'operator', text: '×' })).toEqual({ value: '배점 × ', caret: 5 })
    expect(insertSnippet('배점  입찰가격', 3, 3, { kind: 'operator', text: '÷' })).toEqual({ value: '배점 ÷ 입찰가격', caret: 4 })
    expect(insertSnippet('기준가격 × 80', 9, 9, { kind: 'raw', text: '%' })).toEqual({ value: '기준가격 × 80%', caret: 10 })
  })

  it('범위가 어긋나면 끝에 붙인다', () => {
    expect(insertSnippet('배점', 99, 120, { kind: 'raw', text: ')' })).toEqual({ value: '배점)', caret: 3 })
  })
})

describe('편집값과 산식의 변환', () => {
  it('기본 제공 산식을 편집값으로 바꿨다가 되돌리면 같은 산식이다', () => {
    expect(toPriceFormula(toFormulaDraft(BASE80))).toEqual(BASE80)
    expect(toPriceFormula(toFormulaDraft(LOWEST))).toEqual(LOWEST)
  })

  it('마지막 구간의 조건은 항상 비운다', () => {
    const draft = toFormulaDraft(LOWEST)
    draft.branches[0].condition = '입찰가격 > 0'
    expect(toPriceFormula(draft).branches[0].condition).toBeNull()
  })

  it('빈 산식도 구간 하나로 시작한다', () => {
    const draft = toFormulaDraft(emptyPriceFormula('MANUAL'))
    expect(draft.mode).toBe('MANUAL')
    expect(draft.branches).toHaveLength(1)
  })

  it('직접 입력 방식은 사유를 설명에 담고 수식을 비운다', () => {
    const draft = { ...toFormulaDraft(BASE80), mode: 'MANUAL' as const, manualReason: '  외부 기관이 가격점수를 통보함 ' }
    const formula = toPriceFormula(draft)
    expect(formula).toEqual({
      mode: 'MANUAL',
      name: '직접 입력',
      description: '외부 기관이 가격점수를 통보함',
      definitions: [],
      branches: [],
      clampToRange: false,
      grammarVersion: 1,
    })
    expect(validatePriceFormula(formula)).toEqual([])
    // 사유가 비면 저장할 수 없다
    const blank = toPriceFormula({ ...draft, manualReason: '  ' })
    expect(validatePriceFormula(blank).some((issue) => issue.level === 'error')).toBe(true)
    // 방식을 되돌리면 적어 둔 수식이 그대로 남아 있다
    expect(toPriceFormula({ ...draft, mode: 'FORMULA' })).toEqual(BASE80)
  })

  it('직접 입력으로 저장된 산식을 열면 사유가 사유 칸에 들어간다', () => {
    const manual: PriceFormula = { ...emptyPriceFormula('MANUAL'), name: '직접 입력', description: '규정상 순위별 배점' }
    const draft = toFormulaDraft(manual)
    expect(draft.manualReason).toBe('규정상 순위별 배점')
    expect(draft.description).toBe('')
  })
})

describe('검사 결과 나누기', () => {
  it('칸별로 나누고 위치를 말로 풀어 쓴다', () => {
    const formula: PriceFormula = {
      ...BASE80,
      definitions: [...BASE80.definitions, { name: '기준80', expression: '1 +' }],
      branches: [
        { condition: '입찰가격', expression: '배점 × (30%' },
        { condition: null, expression: '배점' },
      ],
    }
    const issues = validatePriceFormula(formula)
    const grouped = groupIssues(issues)
    expect(grouped.definitions.get(4)?.length).toBeGreaterThan(0)
    expect(grouped.conditions.get(0)?.[0].level).toBe('error')
    expect(grouped.expressions.get(0)?.[0].level).toBe('error')
    const first = grouped.expressions.get(0)?.[0]
    expect(first && issueLocation(first)).toBe('1번째 구간의 수식')
    const def = grouped.definitions.get(4)?.[0]
    expect(def && issueLocation(def)).toBe('5번째 보조 값')
  })
})

describe('예시 계산', () => {
  it('추정가격이 있으면 100·90·80·75·65%로 채우고, 없으면 빈 줄로 시작한다', () => {
    expect(defaultExampleRows(100_000_000).map((row) => row.price)).toEqual([
      100_000_000, 90_000_000, 80_000_000, 75_000_000, 65_000_000,
    ])
    expect(defaultExampleRows(null).map((row) => row.price)).toEqual([null, null, null])
  })

  it('문서 5.7의 검산용 예시와 같은 값이 나온다', () => {
    const rows = [95_000_000, 85_000_000, 75_000_000].map((price, i) => ({ key: i + 1, price }))
    const outcome = computeExample(
      BASE80,
      { maxScore: 20, estimatedPrice: 100_000_000, budgetAmount: null, decimalPlaces: 4, roundingMode: 'ROUND' },
      rows,
    )
    expect(outcome.results.get(1)?.score).toBe(15.7895)
    expect(outcome.results.get(2)?.score).toBe(17.6471)
    expect(outcome.results.get(3)?.score).toBe(19.75)
    expect(outcome.results.get(3)?.trace?.branchIndex).toBe(1)
    expect(outcome.warnings).toEqual([])
  })

  it('입찰가격이 빈 줄은 계산에서 빼고, 남은 줄만으로 최저입찰가격을 구한다', () => {
    const rows = [
      { key: 1, price: 450_000_000 },
      { key: 2, price: null },
      { key: 3, price: 280_000_000 },
    ]
    const outcome = computeExample(
      LOWEST,
      { maxScore: 10, estimatedPrice: null, budgetAmount: null, decimalPlaces: 2, roundingMode: 'ROUND' },
      rows,
    )
    expect(outcome.results.has(2)).toBe(false)
    expect(outcome.results.get(1)?.score).toBe(6.22)
    expect(outcome.results.get(3)?.score).toBe(10)
  })

  it('배점이 없거나 직접 입력 방식이면 계산하지 않는다', () => {
    const rows = [{ key: 1, price: 100 }]
    const settings = { maxScore: null, estimatedPrice: null, budgetAmount: null, decimalPlaces: 2, roundingMode: 'ROUND' } as const
    expect(computeExample(LOWEST, settings, rows).results.size).toBe(0)
    expect(computeExample(emptyPriceFormula('MANUAL'), { ...settings, maxScore: 10 }, rows).results.size).toBe(0)
  })

  it('배점을 넘는 예시는 경고로 알려준다', () => {
    // 배점 10점이면 기준가격 80% 구간 산식은 70% 지점에서 10.75점이 된다(문서 5.7)
    const rows = [{ key: 1, price: 70_000_000 }]
    const outcome = computeExample(
      BASE80,
      { maxScore: 10, estimatedPrice: 100_000_000, budgetAmount: null, decimalPlaces: 2, roundingMode: 'ROUND' },
      rows,
    )
    expect(outcome.results.get(1)?.score).toBeNull()
    expect(outcome.results.get(1)?.error).toContain('10.75')
    expect(outcome.warnings.join(' ')).toContain('배점 10점을 넘습니다')
  })
})

describe('표시 도우미', () => {
  it('긴 소수를 줄이고 천 단위 쉼표를 넣는다', () => {
    expect(shortDecimal('15.789473684210526315')).toBe('15.78947368…')
    expect(shortDecimal('19.75')).toBe('19.75')
    expect(shortDecimal('20')).toBe('20')
    expect(groupDigits('80000000')).toBe('80,000,000')
    expect(groupDigits('-1234567.891')).toBe('-1,234,567.891')
    expect(groupDigits('999')).toBe('999')
  })

  it('마지막 구간은 "그 밖의 경우"로 표시한다', () => {
    expect(branchLabel(0, 3)).toBe('1')
    expect(branchLabel(2, 3)).toBe('3 그 밖의 경우')
  })
})
