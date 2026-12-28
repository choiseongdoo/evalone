/**
 * 수식에서 쓸 수 있는 변수와 함수의 고정 목록(docs/05-price-formula.md 5.3).
 * 이름은 반드시 Map에서 찾는다. 객체 속성 조회로 찾지 않으므로
 * constructor, __proto__ 같은 이름은 "없는 이름"이 된다.
 */
import type { PriceFunctionInfo, PriceVariableInfo } from '../priceFormula'

export type ValueType = 'number' | 'boolean'

export const VARIABLES: PriceVariableInfo[] = [
  { name: '배점', alias: 'MAX_SCORE', description: '가격 평가항목의 배점', unit: '점' },
  { name: '입찰가격', alias: 'BID_PRICE', description: '계산 대상 업체의 입찰가격', unit: '원' },
  { name: '최저입찰가격', alias: 'MIN_BID_PRICE', description: '유효 업체의 입찰가격 중 가장 낮은 값', unit: '원' },
  { name: '최고입찰가격', alias: 'MAX_BID_PRICE', description: '유효 업체의 입찰가격 중 가장 높은 값', unit: '원' },
  { name: '평균입찰가격', alias: 'AVG_BID_PRICE', description: '유효 업체 입찰가격의 평균', unit: '원' },
  { name: '유효업체수', alias: 'VENDOR_COUNT', description: '유효 업체의 수', unit: '곳' },
  { name: '추정가격', alias: 'ESTIMATED_PRICE', description: '사업의 추정가격', unit: '원' },
  { name: '사업예산', alias: 'BUDGET_AMOUNT', description: '사업의 사업예산', unit: '원' },
]

export interface FunctionSpec {
  info: PriceFunctionInfo
  params: ValueType[]
  returns: ValueType
}

function fn(
  name: string,
  alias: string,
  params: ValueType[],
  returns: ValueType,
  signature: string,
  description: string,
): FunctionSpec {
  return { info: { name, alias, arity: params.length, signature, description }, params, returns }
}

export const FUNCTION_SPECS: FunctionSpec[] = [
  fn('최대', 'MAX', ['number', 'number'], 'number', '최대(값, 값)', '두 값 중 큰 값'),
  fn('최소', 'MIN', ['number', 'number'], 'number', '최소(값, 값)', '두 값 중 작은 값'),
  fn(
    '반올림',
    'ROUND',
    ['number', 'number'],
    'number',
    '반올림(값, 소수 자릿수)',
    '값을 소수 자릿수에 맞춰 반올림한다. 자릿수는 0~10의 정수',
  ),
  fn(
    '버림',
    'ROUNDDOWN',
    ['number', 'number'],
    'number',
    '버림(값, 소수 자릿수)',
    '값을 소수 자릿수에 맞춰 0 쪽으로 버린다. 자릿수는 0~10의 정수',
  ),
  fn(
    '올림',
    'ROUNDUP',
    ['number', 'number'],
    'number',
    '올림(값, 소수 자릿수)',
    '값을 소수 자릿수에 맞춰 0에서 먼 쪽으로 올린다. 자릿수는 0~10의 정수',
  ),
  fn('절대값', 'ABS', ['number'], 'number', '절대값(값)', '부호를 뗀 값'),
  fn(
    '만약',
    'IF',
    ['boolean', 'number', 'number'],
    'number',
    '만약(조건, 참일 때 값, 거짓일 때 값)',
    '조건이 참이면 앞의 값, 거짓이면 뒤의 값. 고른 쪽만 계산한다',
  ),
  fn('그리고', 'AND', ['boolean', 'boolean'], 'boolean', '그리고(조건, 조건)', '두 조건이 모두 참이면 참'),
  fn('또는', 'OR', ['boolean', 'boolean'], 'boolean', '또는(조건, 조건)', '두 조건 중 하나라도 참이면 참'),
  fn('아님', 'NOT', ['boolean'], 'boolean', '아님(조건)', '조건이 참이면 거짓, 거짓이면 참'),
]

export const FUNCTIONS: PriceFunctionInfo[] = FUNCTION_SPECS.map((spec) => spec.info)

/**
 * 이름을 비교할 때 쓰는 열쇠. 영문은 대소문자를 가리지 않는다(엑셀과 같다).
 * 한글 자모가 풀어진 형태(NFD)로 들어와도 같은 이름으로 본다.
 */
export function nameKey(name: string): string {
  return name.normalize('NFC').toUpperCase()
}

const VARIABLE_BY_KEY = new Map<string, PriceVariableInfo>()
for (const variable of VARIABLES) {
  VARIABLE_BY_KEY.set(nameKey(variable.name), variable)
  VARIABLE_BY_KEY.set(nameKey(variable.alias), variable)
}

const FUNCTION_BY_KEY = new Map<string, FunctionSpec>()
for (const spec of FUNCTION_SPECS) {
  FUNCTION_BY_KEY.set(nameKey(spec.info.name), spec)
  FUNCTION_BY_KEY.set(nameKey(spec.info.alias), spec)
}

/** 한글 이름이나 영문 별칭으로 변수를 찾는다. 없으면 undefined */
export function findVariable(name: string): PriceVariableInfo | undefined {
  return VARIABLE_BY_KEY.get(nameKey(name))
}

/** 한글 이름이나 영문 별칭으로 함수를 찾는다. 없으면 undefined */
export function findFunction(name: string): FunctionSpec | undefined {
  return FUNCTION_BY_KEY.get(nameKey(name))
}

/** 집계 변수(다른 유효 업체의 입찰가격이 모두 있어야 정해지는 값) */
export const AGGREGATE_VARIABLE_NAMES: readonly string[] = ['최저입찰가격', '최고입찰가격', '평균입찰가격']

function editDistance(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  let prev: number[] = []
  for (let j = 0; j < cols; j += 1) prev.push(j)
  for (let i = 1; i < rows; i += 1) {
    const current: number[] = [i]
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current.push(Math.min(prev[j] + 1, current[j - 1] + 1, prev[j - 1] + cost))
    }
    prev = current
  }
  return prev[cols - 1]
}

/**
 * 잘못 쓴 이름과 비슷한 이름을 후보에서 고른다. 없으면 null.
 * 예: "최저입찰가" → "최저입찰가격"
 */
export function suggestName(typed: string, candidates: string[]): string | null {
  const key = nameKey(typed)
  if (key.length === 0) return null
  let best: string | null = null
  let bestScore = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    const candidateKey = nameKey(candidate)
    if (candidateKey === key) continue
    const distance = editDistance(key, candidateKey)
    const limit = Math.max(1, Math.floor(Math.max(key.length, candidateKey.length) / 3))
    const contains = key.length >= 2 && (candidateKey.includes(key) || key.includes(candidateKey))
    if (distance > limit && !contains) continue
    if (distance < bestScore) {
      bestScore = distance
      best = candidate
    }
  }
  return best
}

export function variableCandidates(): string[] {
  const out: string[] = []
  for (const variable of VARIABLES) out.push(variable.name)
  for (const variable of VARIABLES) out.push(variable.alias)
  return out
}

export function functionCandidates(): string[] {
  const out: string[] = []
  for (const spec of FUNCTION_SPECS) out.push(spec.info.name)
  for (const spec of FUNCTION_SPECS) out.push(spec.info.alias)
  return out
}
