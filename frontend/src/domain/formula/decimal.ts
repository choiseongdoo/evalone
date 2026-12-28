/**
 * 십진 연산 설정. 점수 계산은 모두 이 생성자로 만든 값으로 한다.
 * 전역 Decimal 설정을 건드리지 않도록 사본(clone)을 쓴다.
 */
import Decimal from 'decimal.js'
import type { RoundingMode } from '../types'

/** 중간 계산의 유효 자릿수(docs/05-price-formula.md 5.4) */
export const PRECISION = 40

export const D = Decimal.clone({ precision: PRECISION, rounding: Decimal.ROUND_HALF_UP })

export type Dec = Decimal

export const ZERO: Dec = new D(0)

/**
 * 사업의 소수점 설정으로 자릿수를 맞춘다.
 * ROUND는 5에서 올림(0에서 먼 쪽), FLOOR는 0 쪽으로 버림, CEIL은 0에서 먼 쪽으로 올림.
 */
export function roundDecimal(value: Dec, decimalPlaces: number, mode: RoundingMode): Dec {
  const rounding =
    mode === 'FLOOR' ? Decimal.ROUND_DOWN : mode === 'CEIL' ? Decimal.ROUND_UP : Decimal.ROUND_HALF_UP
  return value.toDecimalPlaces(decimalPlaces, rounding)
}

/** 지수 표기 없이 문자열로 바꾼다. 끝의 0은 붙지 않는다. */
export function decToString(value: Dec): string {
  return value.toFixed()
}

export function sumDec(values: Dec[]): Dec {
  let total: Dec = ZERO
  for (const v of values) total = total.plus(v)
  return total
}
