/**
 * 가격 산식 엔진. 규격은 docs/05-price-formula.md.
 * React, 브라우저 API에 의존하지 않는다. eval / Function 생성자를 쓰지 않는다.
 *
 * 이 파일의 export 이름과 시그니처는 화면과 mock 구현이 함께 쓰는 계약이다.
 * 구현을 채울 때 시그니처를 바꾸지 않는다(필드를 더하는 것은 괜찮다).
 *
 * 파서와 계산기는 ./formula 아래에 있다.
 *   lexer → parser(구문 트리) → analyze(저장 전 검사) → evaluate(십진 계산) / print(해석, 요약문)
 */

import { analyze, collectReferences, walk } from './formula/analyze'
import type { AnalyzeIssue, Scope } from './formula/analyze'
import { CalcError, FormulaError } from './formula/ast'
import type { Node } from './formula/ast'
import { D, decToString, roundDecimal, settle } from './formula/decimal'
import type { Dec } from './formula/decimal'
import { displayValue, divide, evaluate, exact } from './formula/evaluate'
import type { Num } from './formula/evaluate'
import { josa, withJosa } from './formula/josa'
import { tokenize } from './formula/lexer'
import {
  AGGREGATE_VARIABLE_NAMES,
  FUNCTIONS,
  VARIABLES,
  findFunction,
  findVariable,
  nameKey,
} from './formula/names'
import { parseExpression } from './formula/parser'
import { printExplained, printPlain } from './formula/print'
import type { Id, PriceCalcTrace, PriceFormula, PriceFormulaTemplate, RoundingMode } from './types'

/** 수식에 쓸 수 있는 변수 목록(편집기의 [값 넣기] 버튼에 쓴다) */
export interface PriceVariableInfo {
  /** 한국어 이름. 수식에 이 이름을 쓴다. */
  name: string
  /** 영문 별칭 */
  alias: string
  description: string
  unit: string
}

export interface PriceFunctionInfo {
  name: string
  alias: string
  /** 인자 개수 */
  arity: number
  /** 예: "최대(값, 값)" */
  signature: string
  description: string
}

// 화면이 목록을 고쳐도 계산에 쓰는 고정 목록이 바뀌지 않도록 사본을 내보낸다.
export const PRICE_VARIABLES: PriceVariableInfo[] = VARIABLES.map((variable) => ({ ...variable }))
export const PRICE_FUNCTIONS: PriceFunctionInfo[] = FUNCTIONS.map((info) => ({ ...info }))

/** 산식의 문제 한 건 */
export interface FormulaIssue {
  level: 'error' | 'warning'
  /** 어디의 문제인가. index는 보조 값 또는 구간의 순번(0부터), 산식 전체면 null */
  where: { kind: 'definition' | 'condition' | 'expression' | 'formula'; index: number | null }
  /** 수식 안의 글자 위치(0부터). 알 수 없으면 null */
  position: number | null
  /** 사용자에게 보여줄 문장. 무엇이 문제이고 어떻게 고치는지 */
  message: string
}

/** 보조 값과 구간의 개수 한도(문서 5.2) */
const MAX_DEFINITIONS = 10
const MAX_BRANCHES = 10
/** 이 값 이상의 숫자가 수식에 있으면 금액을 직접 적은 것으로 보고 경고한다(문서 5.5). */
const LARGE_NUMBER = 100000

// ---------------------------------------------------------------------------
// 해석(원문 → 구문 트리)과 저장 전 검사
// ---------------------------------------------------------------------------

interface CompiledDefinition {
  /** 화면에 보여줄 이름(전각 문자를 반각으로 바꾼 것) */
  name: string
  /** 쓸 수 있는 이름이면 열쇠, 아니면 null */
  key: string | null
  node: Node | null
}

interface CompiledBranch {
  condition: Node | null
  expression: Node | null
}

interface Compiled {
  issues: FormulaIssue[]
  definitions: CompiledDefinition[]
  branches: CompiledBranch[]
  /** 산식 전체가 참조하는 변수(한글 이름) */
  variables: Set<string>
}

type DefinitionName = { ok: true; name: string } | { ok: false; message: string }

function readDefinitionName(raw: string): DefinitionName {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, message: '보조 값의 이름이 비어 있습니다. 이름을 적으세요.' }
  const invalid: DefinitionName = {
    ok: false,
    message: `'${trimmed}'${josa(trimmed, '은는')} 보조 값의 이름으로 쓸 수 없습니다. 이름은 한글이나 영문자로 시작하고, 한글·영문자·숫자·밑줄(_)만 띄어쓰기 없이 쓰세요.`,
  }
  try {
    const tokens = tokenize(trimmed)
    if (tokens.length !== 2 || tokens[0].type !== 'name') return invalid
    return { ok: true, name: tokens[0].text }
  } catch (error) {
    if (error instanceof FormulaError) return invalid
    throw error
  }
}

function isBlank(text: string | null | undefined): boolean {
  return text === null || text === undefined || text.trim() === ''
}

function compile(formula: PriceFormula): Compiled {
  const issues: FormulaIssue[] = []
  const variables = new Set<string>()
  const add = (
    level: FormulaIssue['level'],
    kind: FormulaIssue['where']['kind'],
    index: number | null,
    position: number | null,
    message: string,
  ): void => {
    issues.push({ level, where: { kind, index }, position, message })
  }

  /** 수식 하나를 해석하고 검사한다. 해석하지 못하면 null */
  const read = (
    text: string,
    kind: 'definition' | 'condition' | 'expression',
    index: number,
    scope: Scope,
    wanted: 'number' | 'boolean',
  ): Node | null => {
    let node: Node
    try {
      node = parseExpression(text ?? '')
    } catch (error) {
      if (!(error instanceof FormulaError)) throw error
      add('error', kind, index, error.position, error.message)
      return null
    }

    const found: AnalyzeIssue[] = []
    const type = analyze(node, scope, found)
    for (const issue of found) add('error', kind, index, issue.position, issue.message)
    if (type !== null && type !== wanted) {
      if (wanted === 'boolean') {
        add(
          'error',
          kind,
          index,
          node.pos,
          '조건 칸에는 참·거짓이 나오는 비교식을 써야 하는데 숫자가 나오는 수식입니다. 예: 입찰가격 < 추정가격 × 80%',
        )
      } else if (kind === 'definition') {
        add(
          'error',
          kind,
          index,
          node.pos,
          '보조 값은 숫자여야 하는데 참·거짓이 나오는 비교식입니다. 비교는 구간의 조건 칸에 쓰거나 만약(조건, 값, 값)으로 감싸세요.',
        )
      } else {
        add(
          'error',
          kind,
          index,
          node.pos,
          '수식 칸에는 숫자가 나와야 하는데 참·거짓이 나오는 비교식입니다. 비교는 조건 칸에 쓰거나 만약(조건, 값, 값)으로 감싸세요.',
        )
      }
    }

    for (const name of collectReferences(node).variables) variables.add(name)

    // 경고: 조건 안의 나눗셈, 금액을 숫자로 직접 적은 경우
    const soleNumber = kind === 'definition' && node.kind === 'num'
    let divisionWarned = false
    walk(node, (current) => {
      if (kind === 'condition' && current.kind === 'bin' && current.op === '/' && !divisionWarned) {
        divisionWarned = true
        add(
          'warning',
          kind,
          index,
          current.pos,
          '조건에 나눗셈이 있습니다. 나눗셈은 경계값에서 판정이 달라질 수 있으니 곱셈으로 바꾸세요. 예: 입찰가격 ÷ 추정가격 >= 80% → 입찰가격 >= 추정가격 × 80%',
        )
      }
      if (current.kind === 'num' && !current.percent && !soleNumber && new D(current.text).gte(LARGE_NUMBER)) {
        add(
          'warning',
          kind,
          index,
          current.pos,
          `수식에 큰 숫자 ${current.text}${josa(current.text, '이가')} 있습니다. 금액은 숫자로 적지 말고 추정가격이나 사업예산 변수를 쓰세요. 예정가격처럼 변수에 없는 금액은 보조 값에 따로 적으세요.`,
        )
      }
    })
    return node
  }

  // 개수
  if (formula.definitions.length > MAX_DEFINITIONS) {
    add(
      'error',
      'formula',
      null,
      null,
      `보조 값은 ${MAX_DEFINITIONS}개까지 둘 수 있습니다(지금 ${formula.definitions.length}개). 쓰지 않는 보조 값을 지우세요.`,
    )
  }
  if (formula.branches.length === 0) {
    add('error', 'formula', null, null, "구간이 없습니다. 조건이 없는 '그 밖의 경우' 구간을 하나 두고 수식을 적으세요.")
  }
  if (formula.branches.length > MAX_BRANCHES) {
    add(
      'error',
      'formula',
      null,
      null,
      `구간은 ${MAX_BRANCHES}개까지 둘 수 있습니다(지금 ${formula.branches.length}개). 구간을 합치거나 지우세요.`,
    )
  }

  // 보조 값: 위에서부터, 앞에서 정의한 것만 쓸 수 있다.
  const names = formula.definitions.map((definition) => readDefinitionName(definition.name ?? ''))
  const earlier = new Map<string, string>()
  const definitions: CompiledDefinition[] = []

  formula.definitions.forEach((definition, i) => {
    const parsed = names[i]
    let key: string | null = null
    let displayName = (definition.name ?? '').trim()

    if (!parsed.ok) {
      add('error', 'definition', i, null, parsed.message)
    } else {
      displayName = parsed.name
      const candidate = nameKey(parsed.name)
      const variable = findVariable(parsed.name)
      const func = findFunction(parsed.name)
      if (variable !== undefined) {
        add(
          'error',
          'definition',
          i,
          null,
          `'${parsed.name}'${josa(parsed.name, '은는')} 이미 있는 변수(${variable.name}, ${variable.alias})의 이름입니다. 보조 값에는 다른 이름을 붙이세요.`,
        )
      } else if (func !== undefined) {
        add(
          'error',
          'definition',
          i,
          null,
          `'${parsed.name}'${josa(parsed.name, '은는')} 함수(${func.info.name}, ${func.info.alias})의 이름입니다. 보조 값에는 다른 이름을 붙이세요.`,
        )
      } else if (earlier.has(candidate)) {
        add(
          'error',
          'definition',
          i,
          null,
          `보조 값의 이름 '${parsed.name}'${josa(parsed.name, '이가')} 위의 보조 값과 겹칩니다. 서로 다른 이름을 붙이세요.`,
        )
      } else {
        key = candidate
      }
    }

    const later = new Map<string, string>()
    for (let j = i + 1; j < names.length; j += 1) {
      const other = names[j]
      if (!other.ok) continue
      const otherKey = nameKey(other.name)
      if (otherKey !== key && !earlier.has(otherKey) && !later.has(otherKey)) later.set(otherKey, other.name)
    }

    const node = read(
      definition.expression,
      'definition',
      i,
      { definitions: earlier, laterDefinitions: later, selfKey: key },
      'number',
    )
    definitions.push({ name: displayName, key, node })
    if (key !== null) earlier.set(key, displayName)
  })

  // 구간: 마지막만 조건이 없다.
  const branchScope: Scope = { definitions: earlier, laterDefinitions: new Map(), selfKey: null }
  const branches: CompiledBranch[] = formula.branches.map((branch, i) => {
    const isLast = i === formula.branches.length - 1
    let condition: Node | null = null
    if (isBlank(branch.condition)) {
      if (!isLast) {
        add(
          'error',
          'condition',
          i,
          null,
          "조건이 비어 있습니다. 조건을 적으세요. 조건이 없는 '그 밖의 경우'는 마지막 구간에만 둘 수 있습니다.",
        )
      }
    } else {
      if (isLast) {
        add(
          'error',
          'condition',
          i,
          null,
          "마지막 구간은 조건이 없는 '그 밖의 경우'여야 합니다. 이 조건을 지우거나, 아래에 '그 밖의 경우' 구간을 추가하세요.",
        )
      }
      condition = read(branch.condition ?? '', 'condition', i, branchScope, 'boolean')
    }
    const expression = read(branch.expression, 'expression', i, branchScope, 'number')
    return { condition, expression }
  })

  // 경고: 입찰가격이나 배점을 쓰지 않는 산식. 구간에서 직접 또는 보조 값을 거쳐 닿는 변수만 센다.
  // 오류가 남아 있는 동안에는 판단이 부정확하므로 내지 않는다.
  const everythingParsed =
    !issues.some((issue) => issue.level === 'error') &&
    branches.length > 0 &&
    definitions.every((definition) => definition.node !== null) &&
    formula.branches.every((branch, i) => branches[i].expression !== null && (isBlank(branch.condition) || branches[i].condition !== null))
  if (everythingParsed) {
    const byKey = new Map<string, Node>()
    for (const definition of definitions) {
      if (definition.key !== null && definition.node !== null) byKey.set(definition.key, definition.node)
    }
    const reachable = new Set<string>()
    const visited = new Set<string>()
    const follow = (node: Node): void => {
      const refs = collectReferences(node)
      for (const name of refs.variables) reachable.add(name)
      for (const key of refs.others) {
        if (visited.has(key)) continue
        visited.add(key)
        const target = byKey.get(key)
        if (target !== undefined) follow(target)
      }
    }
    for (const branch of branches) {
      if (branch.condition !== null) follow(branch.condition)
      if (branch.expression !== null) follow(branch.expression)
    }
    if (!reachable.has('입찰가격')) {
      add(
        'warning',
        'formula',
        null,
        null,
        '산식이 입찰가격을 쓰지 않습니다. 모든 업체의 가격점수가 같아집니다. 의도한 것이 아니면 수식에 입찰가격을 넣으세요.',
      )
    }
    if (!reachable.has('배점')) {
      add(
        'warning',
        'formula',
        null,
        null,
        '산식이 배점을 쓰지 않습니다. 가격 배점을 바꿔도 가격점수가 따라 바뀌지 않습니다. 의도한 것이 아니면 수식에 배점을 넣으세요.',
      )
    }
  }

  return { issues, definitions, branches, variables }
}

/**
 * 저장 전 검사(문서 5.5의 "오류"와, 예시 계산 없이 판단할 수 있는 "경고").
 * error가 하나도 없어야 저장할 수 있다. MANUAL이면 description(사유)이 비어 있을 때만 error.
 */
export function validatePriceFormula(formula: PriceFormula): FormulaIssue[] {
  if (formula.mode === 'MANUAL') {
    if (isBlank(formula.description)) {
      return [
        {
          level: 'error',
          where: { kind: 'formula', index: null },
          position: null,
          message: '직접 입력 방식을 쓰는 사유가 비어 있습니다. 산식으로 계산하지 않는 사유를 설명에 적으세요.',
        },
      ]
    }
    return []
  }
  return compile(formula).issues
}

/** 수식 하나를 괄호를 모두 친 형태로 다시 쓴다(편집기의 "해석"). 해석할 수 없으면 null */
export function explainExpression(expression: string): string | null {
  try {
    return printExplained(parseExpression(expression))
  } catch {
    return null
  }
}

function plainText(expression: string | null): string {
  const text = (expression ?? '').trim()
  try {
    return printPlain(parseExpression(text))
  } catch {
    return text === '' ? '(비어 있음)' : text
  }
}

/** 산식을 사람이 읽는 문장으로 풀어 쓴다. 화면의 요약과 보고서에 같은 문장을 쓴다. */
export function describePriceFormula(formula: PriceFormula | null): string[] {
  if (formula === null) return ['가격 산식이 정해지지 않았습니다.']

  if (formula.mode === 'MANUAL') {
    const lines = ['가격점수는 산식으로 계산하지 않고 관리자가 업체별로 직접 입력합니다.']
    if (!isBlank(formula.description)) lines.push(`직접 입력 사유: ${(formula.description ?? '').trim()}`)
    return lines
  }

  const lines: string[] = []
  if (!isBlank(formula.name)) lines.push(`산식 이름: ${formula.name.trim()}`)
  if (!isBlank(formula.description)) lines.push(`설명: ${(formula.description ?? '').trim()}`)

  for (const definition of formula.definitions) {
    lines.push(`보조 값: ${(definition.name ?? '').trim()} = ${plainText(definition.expression)}`)
  }

  if (formula.branches.length === 1 && isBlank(formula.branches[0].condition)) {
    lines.push(`가격점수 = ${plainText(formula.branches[0].expression)}`)
  } else {
    formula.branches.forEach((branch, i) => {
      const when = isBlank(branch.condition) ? '그 밖의 경우' : `${plainText(branch.condition)} 이면`
      lines.push(`${i + 1}구간: ${when} 가격점수 = ${plainText(branch.expression)}`)
    })
    if (formula.branches.length > 1) {
      lines.push('구간은 위에서부터 조건을 검사해 처음 맞는 구간의 수식으로 계산합니다.')
    }
  }

  lines.push('계산한 값에 사업의 소수점 설정을 한 번 적용한 것이 가격점수입니다.')
  lines.push(
    formula.clampToRange
      ? '가격점수가 0점보다 작으면 0점으로, 배점을 넘으면 배점으로 맞춥니다.'
      : '가격점수가 0점보다 작거나 배점을 넘으면 계산 불가로 처리합니다.',
  )
  return lines
}

// ---------------------------------------------------------------------------
// 계산
// ---------------------------------------------------------------------------

export interface PriceContext {
  /** 가격 평가항목의 배점 */
  maxScore: number
  estimatedPrice: number | null
  budgetAmount: number | null
  /** 유효(제외되지 않은) 업체만 넣는다. 집계 변수는 이 목록으로 계산한다. */
  bids: { key: Id; label: string; bidPrice: number | null }[]
  decimalPlaces: number
  roundingMode: RoundingMode
}

export interface PriceResult {
  key: Id
  /** 가격점수(자릿수 처리와 범위 제한 후). 계산할 수 없으면 null */
  score: number | null
  /** 계산 불가 사유(문서 5.4). 계산됐으면 null */
  error: string | null
  /**
   * 계산 과정. 계산하지 못했으면 null.
   * 다만 결과가 범위 밖이어서 계산 불가가 된 경우에는 어디까지 계산됐는지 볼 수 있게 채워 둔다.
   */
  trace: PriceCalcTrace | null
}

/** 한 업체의 계산 결과(범위 제한을 적용하기 전) */
interface Row {
  key: Id
  bidPrice: number | null
  error: string | null
  trace: PriceCalcTrace | null
  rounded: Dec | null
  range: 'LOW' | 'HIGH' | null
}

function isAmount(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 1
}

function issueLocation(issue: FormulaIssue): string {
  const order = issue.where.index === null ? '' : `${issue.where.index + 1}번째 `
  switch (issue.where.kind) {
    case 'definition':
      return `${order}보조 값`
    case 'condition':
      return `${order}구간의 조건`
    case 'expression':
      return `${order}구간의 수식`
    default:
      return '산식'
  }
}

function formatMoney(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function calculate(formula: PriceFormula, ctx: PriceContext): Row[] {
  const failAll = (message: string): Row[] =>
    ctx.bids.map((bid) => ({ key: bid.key, bidPrice: bid.bidPrice, error: message, trace: null, rounded: null, range: null }))

  if (formula.mode !== 'FORMULA') {
    return failAll('직접 입력 방식이어서 산식으로 계산하지 않습니다. 업체별 가격점수를 직접 입력하세요.')
  }

  const compiled = compile(formula)
  const firstError = compiled.issues.find((issue) => issue.level === 'error')
  if (firstError !== undefined) {
    return failAll(`가격 산식에 오류가 있어 계산할 수 없습니다. ${issueLocation(firstError)}: ${firstError.message}`)
  }
  if (!Number.isFinite(ctx.maxScore) || ctx.maxScore < 0) {
    return failAll('가격 배점이 올바르지 않아 계산할 수 없습니다. 평가기준에서 가격 항목의 배점을 확인하세요.')
  }

  const maxScore = new D(String(ctx.maxScore))
  const uses = (name: string): boolean => compiled.variables.has(name)
  const usedAggregates = AGGREGATE_VARIABLE_NAMES.filter(uses)
  const withoutPrice = ctx.bids.filter((bid) => !isAmount(bid.bidPrice))

  // 1. 유효 업체의 입찰가격으로 집계 변수를 구한다. 하나라도 비어 있으면 정하지 않는다.
  const shared = new Map<string, Num>()
  shared.set(nameKey('배점'), exact(maxScore))
  shared.set(nameKey('유효업체수'), exact(new D(ctx.bids.length)))
  if (isAmount(ctx.estimatedPrice)) shared.set(nameKey('추정가격'), exact(new D(String(ctx.estimatedPrice))))
  if (isAmount(ctx.budgetAmount)) shared.set(nameKey('사업예산'), exact(new D(String(ctx.budgetAmount))))
  if (withoutPrice.length === 0 && ctx.bids.length > 0) {
    const prices = ctx.bids.map((bid) => new D(String(bid.bidPrice)))
    let total: Dec = new D(0)
    for (const price of prices) total = total.plus(price)
    shared.set(nameKey('최저입찰가격'), exact(D.min(...prices)))
    shared.set(nameKey('최고입찰가격'), exact(D.max(...prices)))
    shared.set(nameKey('평균입찰가격'), divide(exact(total), exact(new D(prices.length))))
  }

  const missingProjectValues: string[] = []
  if (uses('추정가격') && !isAmount(ctx.estimatedPrice)) missingProjectValues.push('추정가격')
  if (uses('사업예산') && !isAmount(ctx.budgetAmount)) missingProjectValues.push('사업예산')

  return ctx.bids.map((bid): Row => {
    const fail = (message: string): Row => ({
      key: bid.key,
      bidPrice: bid.bidPrice,
      error: message,
      trace: null,
      rounded: null,
      range: null,
    })

    if (bid.bidPrice === null || bid.bidPrice === undefined) return fail('입찰가격이 입력되지 않았습니다.')
    if (!isAmount(bid.bidPrice)) return fail('입찰가격은 1원 이상이어야 합니다. 입찰가격을 다시 입력하세요.')
    if (usedAggregates.length > 0 && withoutPrice.length > 0) {
      const labels = withoutPrice.map((other) => other.label).join(', ')
      return fail(`${labels}의 입찰가격이 없어 ${withJosa(usedAggregates[0], '을를')} 정할 수 없습니다.`)
    }
    if (missingProjectValues.length > 0) {
      const joined = missingProjectValues.join('과 ')
      return fail(`${withJosa(joined, '이가')} 입력되지 않았습니다.`)
    }

    const env = new Map<string, Num>(shared)
    env.set(nameKey('입찰가격'), exact(new D(String(bid.bidPrice))))

    // 2. 보조 값을 위에서부터, 3. 구간을 위에서부터 검사해 처음 참인 구간의 수식을 계산한다.
    const definitionValues: { name: string; value: string }[] = []
    let stage = '산식'
    let raw: Dec | null = null
    let branchIndex = -1
    try {
      compiled.definitions.forEach((definition, i) => {
        stage = `${i + 1}번째 보조 값 '${definition.name}'`
        if (definition.node === null || definition.key === null) {
          throw new CalcError('INTERNAL', '보조 값을 해석할 수 없습니다.')
        }
        const value = evaluate(definition.node, env)
        if (typeof value === 'boolean') throw new CalcError('INTERNAL', '보조 값이 숫자가 아닙니다.')
        env.set(definition.key, value)
        // 적는 값만 정리한다. 다음 계산에는 정리하지 않은 값을 쓴다.
        definitionValues.push({ name: definition.name, value: decToString(displayValue(value)) })
      })

      for (let i = 0; i < compiled.branches.length; i += 1) {
        const branch = compiled.branches[i]
        if (branch.condition !== null) {
          stage = `${i + 1}번째 구간의 조건`
          if (evaluate(branch.condition, env) !== true) continue
        }
        stage = `${i + 1}번째 구간의 수식`
        if (branch.expression === null) throw new CalcError('INTERNAL', '수식을 해석할 수 없습니다.')
        const value = evaluate(branch.expression, env)
        if (typeof value === 'boolean') throw new CalcError('INTERNAL', '수식의 결과가 숫자가 아닙니다.')
        raw = value.value
        branchIndex = i
        break
      }
    } catch (error) {
      if (error instanceof CalcError && error.code === 'DIV_ZERO') {
        return fail(`${stage}에서 0으로 나누었습니다. 나누는 값이 0이 되지 않도록 산식을 고치세요.`)
      }
      const detail = error instanceof Error ? error.message : String(error)
      return fail(`${stage}에서 계산할 수 없습니다. ${detail}`)
    }
    if (raw === null) return fail('맞는 구간이 없어 계산할 수 없습니다. 마지막 구간을 조건 없는 "그 밖의 경우"로 두세요.')

    // 4. 사업의 소수점 설정을 한 번 적용한다.
    const rounded = roundDecimal(raw, ctx.decimalPlaces, ctx.roundingMode)
    const variables: { name: string; value: string }[] = []
    for (const variable of VARIABLES) {
      if (!uses(variable.name)) continue
      const value = env.get(nameKey(variable.name))
      if (value !== undefined) variables.push({ name: variable.name, value: decToString(value.value) })
    }
    const trace: PriceCalcTrace = {
      variables,
      definitions: definitionValues,
      branchIndex,
      // 자릿수를 맞출 때 실제로 쓴 값이다. 적힌 값으로 검산하면 roundedValue가 나와야 한다.
      rawValue: decToString(settle(raw)),
      roundedValue: rounded.toNumber(),
      clamped: 'NONE',
    }
    const range = rounded.lt(0) ? 'LOW' : rounded.gt(maxScore) ? 'HIGH' : null
    return { key: bid.key, bidPrice: bid.bidPrice, error: null, trace, rounded, range }
  })
}

/**
 * FORMULA 방식의 가격점수를 유효 업체 전체에 대해 계산한다. bids와 같은 순서로 돌려준다.
 * 산식에 오류가 있으면 모든 업체가 error가 된다. 예외를 던지지 않는다.
 */
export function computePriceScores(formula: PriceFormula, ctx: PriceContext): PriceResult[] {
  let rows: Row[]
  try {
    rows = calculate(formula, ctx)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return ctx.bids.map((bid) => ({
      key: bid.key,
      score: null,
      error: `가격점수를 계산하는 중 문제가 생겼습니다. 산식과 사업의 소수점 설정을 확인하세요. (${detail})`,
      trace: null,
    }))
  }

  return rows.map((row): PriceResult => {
    if (row.error !== null || row.trace === null || row.rounded === null) {
      return { key: row.key, score: null, error: row.error ?? '가격점수를 계산할 수 없습니다.', trace: null }
    }
    if (row.range === null) {
      return { key: row.key, score: row.trace.roundedValue, error: null, trace: row.trace }
    }
    // 5. 범위 밖: 범위 제한이 켜져 있으면 0점 또는 배점으로 맞추고, 꺼져 있으면 계산 불가다.
    if (formula.clampToRange) {
      return row.range === 'LOW'
        ? { key: row.key, score: 0, error: null, trace: { ...row.trace, clamped: 'MIN' } }
        : { key: row.key, score: ctx.maxScore, error: null, trace: { ...row.trace, clamped: 'MAX' } }
    }
    const value = decToString(row.rounded)
    const message =
      row.range === 'HIGH'
        ? `계산 결과 ${value}점이 배점 ${ctx.maxScore}점을 넘습니다. 산식을 고치거나 범위 제한을 켜세요.`
        : `계산 결과 ${value}점이 0점보다 작습니다. 산식을 고치거나 범위 제한을 켜세요.`
    return { key: row.key, score: null, error: message, trace: row.trace }
  })
}

/**
 * 예시 계산에서만 알 수 있는 경고(배점 초과·음수, 입찰가격이 낮은데 점수가 낮아짐).
 * 편집기가 예시 계산표와 함께 보여준다.
 */
export function checkPricePreview(formula: PriceFormula, ctx: PriceContext): string[] {
  let rows: Row[]
  try {
    rows = calculate(formula, ctx)
  } catch {
    return []
  }

  const warnings: string[] = []
  const computed: { bidPrice: number; rounded: Dec; effective: Dec }[] = []
  const maxScore = new D(String(Number.isFinite(ctx.maxScore) ? ctx.maxScore : 0))

  for (const row of rows) {
    if (row.error !== null || row.rounded === null || row.bidPrice === null) continue
    const price = formatMoney(row.bidPrice)
    const value = decToString(row.rounded)
    let effective = row.rounded
    if (row.range === 'HIGH') {
      warnings.push(
        formula.clampToRange
          ? `예시 입찰가격 ${price}원에서 ${value}점이 나와 배점 ${ctx.maxScore}점을 넘습니다. 범위 제한이 켜져 있어 ${ctx.maxScore}점으로 맞춥니다.`
          : `예시 입찰가격 ${price}원에서 ${value}점이 나와 배점 ${ctx.maxScore}점을 넘습니다. 산식을 고치거나 범위 제한을 켜세요.`,
      )
      if (formula.clampToRange) effective = maxScore
    } else if (row.range === 'LOW') {
      warnings.push(
        formula.clampToRange
          ? `예시 입찰가격 ${price}원에서 ${value}점이 나와 0점보다 작습니다. 범위 제한이 켜져 있어 0점으로 맞춥니다.`
          : `예시 입찰가격 ${price}원에서 ${value}점이 나와 0점보다 작습니다. 산식을 고치거나 범위 제한을 켜세요.`,
      )
      if (formula.clampToRange) effective = new D(0)
    }
    computed.push({ bidPrice: row.bidPrice, rounded: row.rounded, effective })
  }

  // 입찰가격이 낮아지는데 점수도 낮아지는 곳. 가격순으로 이웃한 예시끼리 견준다.
  const sorted = [...computed].sort((a, b) => b.bidPrice - a.bidPrice)
  for (let i = 0; i + 1 < sorted.length; i += 1) {
    const higher = sorted[i]
    const lower = sorted[i + 1]
    if (lower.bidPrice === higher.bidPrice) continue
    if (lower.effective.lt(higher.effective)) {
      warnings.push(
        `예시에서 입찰가격이 ${formatMoney(higher.bidPrice)}원에서 ${formatMoney(lower.bidPrice)}원으로 낮아지는데 가격점수도 ${decToString(higher.effective)}점에서 ${decToString(lower.effective)}점으로 낮아집니다. 의도한 것인지 확인하세요.`,
      )
    }
  }
  return warnings
}

/** 새 산식을 만들 때의 빈 산식 */
export function emptyPriceFormula(mode: PriceFormula['mode'] = 'FORMULA'): PriceFormula {
  return {
    mode,
    name: '',
    description: null,
    definitions: [],
    branches: mode === 'FORMULA' ? [{ condition: null, expression: '' }] : [],
    clampToRange: false,
    grammarVersion: 1,
  }
}

/** 기본 제공 산식(문서 5.7). 보관함의 초기 자료로 쓴다. */
export const BUILTIN_PRICE_FORMULAS: Pick<PriceFormulaTemplate, 'name' | 'formula'>[] = [
  {
    name: '최저가 비율',
    formula: {
      mode: 'FORMULA',
      name: '최저가 비율',
      description: '가장 낮은 입찰가격에 배점 전부를 주고, 나머지는 최저입찰가격 대비 비율로 점수를 줍니다.',
      definitions: [],
      branches: [{ condition: null, expression: '배점 × 최저입찰가격 ÷ 입찰가격' }],
      clampToRange: false,
      grammarVersion: 1,
    },
  },
  {
    name: '기준가격 80% 구간',
    formula: {
      mode: 'FORMULA',
      name: '기준가격 80% 구간',
      description:
        '계약예규 「협상에 의한 계약체결기준」의 입찰가격 평점 계산식 형태입니다. 기관 규정 확인 후 사용하세요. 기준가격의 종류, 하한 비율(70%), 가산 계수(2), 하한 미만일 때의 점수(배점의 30%)는 기관 규정에 맞게 고칩니다.',
      definitions: [
        { name: '기준가격', expression: '추정가격' },
        { name: '기준80', expression: '기준가격 × 80%' },
        { name: '기준70', expression: '기준가격 × 70%' },
        { name: '평가최저가', expression: '최대(최저입찰가격, 기준70)' },
      ],
      branches: [
        { condition: '입찰가격 < 기준70', expression: '배점 × 30%' },
        {
          condition: '입찰가격 < 기준80',
          expression: '배점 × 평가최저가 ÷ 기준80 + 2 × (기준80 − 입찰가격) ÷ (기준80 − 기준70)',
        },
        { condition: null, expression: '배점 × 평가최저가 ÷ 입찰가격' },
      ],
      clampToRange: false,
      grammarVersion: 1,
    },
  },
]
