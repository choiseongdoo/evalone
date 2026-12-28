/**
 * 가격 산식 편집기의 편집 모델(순수 함수). 규칙은 docs/05-price-formula.md.
 * 검사와 계산은 domain/priceFormula의 함수를 그대로 쓴다.
 */
import { checkPricePreview, computePriceScores } from '../../domain/priceFormula'
import type { FormulaIssue, PriceContext, PriceResult } from '../../domain/priceFormula'
import type { PriceFormula, RoundingMode } from '../../domain/types'

export const MAX_DEFINITIONS = 10
export const MAX_BRANCHES = 10
export const MAX_EXPRESSION_LENGTH = 500

export interface DraftDefinition {
  key: string
  name: string
  expression: string
}

export interface DraftBranch {
  key: string
  /** 마지막 구간("그 밖의 경우")의 조건은 쓰지 않는다 */
  condition: string
  expression: string
}

export interface FormulaDraft {
  mode: PriceFormula['mode']
  name: string
  /** 산식 설명(근거 규정 등) */
  description: string
  /** 직접 입력 방식을 쓰는 사유 */
  manualReason: string
  definitions: DraftDefinition[]
  branches: DraftBranch[]
  clampToRange: boolean
}

let keySeq = 0
export function newFormulaKey(): string {
  keySeq += 1
  return `f-${keySeq}`
}

export function toFormulaDraft(formula: PriceFormula): FormulaDraft {
  const manual = formula.mode === 'MANUAL'
  const branches = formula.branches.map((branch) => ({
    key: newFormulaKey(),
    condition: branch.condition ?? '',
    expression: branch.expression,
  }))
  return {
    mode: manual ? 'MANUAL' : 'FORMULA',
    name: manual ? '' : formula.name,
    description: manual ? '' : (formula.description ?? ''),
    manualReason: manual ? (formula.description ?? '') : '',
    definitions: formula.definitions.map((definition) => ({
      key: newFormulaKey(),
      name: definition.name,
      expression: definition.expression,
    })),
    // 구간은 적어도 하나("그 밖의 경우")가 있어야 한다.
    branches: branches.length > 0 ? branches : [{ key: newFormulaKey(), condition: '', expression: '' }],
    clampToRange: manual ? false : formula.clampToRange,
  }
}

/** 직접 입력 방식으로 저장할 때 붙이는 산식 이름(보고서 표시용) */
export const MANUAL_FORMULA_NAME = '직접 입력'

export function toPriceFormula(draft: FormulaDraft): PriceFormula {
  if (draft.mode === 'MANUAL') {
    const reason = draft.manualReason.trim()
    return {
      mode: 'MANUAL',
      name: MANUAL_FORMULA_NAME,
      description: reason === '' ? null : reason,
      definitions: [],
      branches: [],
      clampToRange: false,
      grammarVersion: 1,
    }
  }
  const description = draft.description.trim()
  const last = draft.branches.length - 1
  return {
    mode: 'FORMULA',
    name: draft.name.trim(),
    description: description === '' ? null : description,
    definitions: draft.definitions.map((definition) => ({ name: definition.name, expression: definition.expression })),
    branches: draft.branches.map((branch, index) => ({
      condition: index === last ? null : branch.condition,
      expression: branch.expression,
    })),
    clampToRange: draft.clampToRange,
    grammarVersion: 1,
  }
}

// ---------------------------------------------------------------------------
// 커서 위치에 글자 넣기
// ---------------------------------------------------------------------------

export type Snippet =
  /** 변수나 보조 값의 이름 */
  | { kind: 'name'; text: string }
  /** 함수. 괄호와 인자 자리(쉼표)를 함께 넣고 커서를 괄호 안에 둔다 */
  | { kind: 'function'; name: string; arity: number }
  /** 연산 기호. 앞뒤를 한 칸씩 띄운다 */
  | { kind: 'operator'; text: string }
  /** 괄호, % 처럼 붙여 쓰는 글자 */
  | { kind: 'raw'; text: string }

export interface InsertResult {
  value: string
  /** 넣은 뒤의 커서 위치 */
  caret: number
}

/** value의 [start, end) 자리를 snippet으로 바꾼다. 범위가 어긋나면 끝에 붙인다. */
export function insertSnippet(value: string, start: number, end: number, snippet: Snippet): InsertResult {
  const from = Math.max(0, Math.min(start, value.length))
  const to = Math.max(from, Math.min(end, value.length))
  const before = value.slice(0, from)
  const after = value.slice(to)
  const lastChar = before.slice(-1)
  const needsLeftSpace = lastChar !== '' && !/\s/.test(lastChar) && lastChar !== '('

  let text: string
  let caretInText: number
  switch (snippet.kind) {
    case 'name':
      text = `${needsLeftSpace ? ' ' : ''}${snippet.text}`
      caretInText = text.length
      break
    case 'function': {
      const head = `${needsLeftSpace ? ' ' : ''}${snippet.name}(`
      const holes = Array.from({ length: Math.max(1, snippet.arity) }, () => '').join(', ')
      text = `${head}${holes})`
      caretInText = head.length
      break
    }
    case 'operator': {
      const right = after.startsWith(' ') ? '' : ' '
      text = `${needsLeftSpace ? ' ' : ''}${snippet.text}${right}`
      caretInText = text.length
      break
    }
    default:
      text = snippet.text
      caretInText = text.length
  }
  return { value: `${before}${text}${after}`, caret: before.length + caretInText }
}

// ---------------------------------------------------------------------------
// 검사 결과를 칸별로 나누기
// ---------------------------------------------------------------------------

export interface GroupedIssues {
  definitions: Map<number, FormulaIssue[]>
  conditions: Map<number, FormulaIssue[]>
  expressions: Map<number, FormulaIssue[]>
  /** 산식 전체에 대한 것 */
  formula: FormulaIssue[]
}

export function groupIssues(issues: FormulaIssue[]): GroupedIssues {
  const grouped: GroupedIssues = { definitions: new Map(), conditions: new Map(), expressions: new Map(), formula: [] }
  const push = (map: Map<number, FormulaIssue[]>, index: number, issue: FormulaIssue): void => {
    const list = map.get(index)
    if (list) list.push(issue)
    else map.set(index, [issue])
  }
  for (const issue of issues) {
    const { kind, index } = issue.where
    if (index === null || kind === 'formula') grouped.formula.push(issue)
    else if (kind === 'definition') push(grouped.definitions, index, issue)
    else if (kind === 'condition') push(grouped.conditions, index, issue)
    else push(grouped.expressions, index, issue)
  }
  return grouped
}

/** 예: "2번째 구간의 수식" */
export function issueLocation(issue: FormulaIssue): string {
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

// ---------------------------------------------------------------------------
// 예시 계산
// ---------------------------------------------------------------------------

export interface ExampleRow {
  key: number
  price: number | null
}

export interface ExampleSettings {
  /** 가격 배점 */
  maxScore: number | null
  estimatedPrice: number | null
  budgetAmount: number | null
  decimalPlaces: number
  roundingMode: RoundingMode
}

/** 예시 입찰가격을 처음 채울 때 쓰는 추정가격 대비 비율(문서 5.5) */
export const EXAMPLE_RATES = [100, 90, 80, 75, 65]

let exampleSeq = 0
export function newExampleKey(): number {
  exampleSeq += 1
  return exampleSeq
}

/** 추정가격이 있으면 그 100·90·80·75·65%로, 없으면 빈 줄로 시작한다. */
export function defaultExampleRows(estimatedPrice: number | null): ExampleRow[] {
  if (estimatedPrice === null || !Number.isFinite(estimatedPrice) || estimatedPrice < 1) {
    return [1, 2, 3].map(() => ({ key: newExampleKey(), price: null }))
  }
  return EXAMPLE_RATES.map((rate) => ({ key: newExampleKey(), price: Math.round((estimatedPrice * rate) / 100) }))
}

export interface ExampleOutcome {
  /** 예시 줄의 key → 계산 결과. 입찰가격이 비어 있는 줄은 없다. */
  results: Map<number, PriceResult>
  /** 예시에서만 알 수 있는 경고(배점 초과, 음수, 가격이 낮은데 점수도 낮아짐) */
  warnings: string[]
}

/**
 * 예시 줄 전체를 한 번의 입찰로 보고 계산한다(최저·최고·평균입찰가격은 예시 줄들에서 구한다).
 * 실제 입찰가격은 쓰지 않는다.
 */
export function computeExample(formula: PriceFormula, settings: ExampleSettings, rows: ExampleRow[]): ExampleOutcome {
  const filled = rows.filter((row) => row.price !== null)
  if (formula.mode !== 'FORMULA' || settings.maxScore === null || filled.length === 0) {
    return { results: new Map(), warnings: [] }
  }
  const context: PriceContext = {
    maxScore: settings.maxScore,
    estimatedPrice: settings.estimatedPrice,
    budgetAmount: settings.budgetAmount,
    bids: filled.map((row, index) => ({ key: row.key, label: `예시 ${index + 1}`, bidPrice: row.price })),
    decimalPlaces: settings.decimalPlaces,
    roundingMode: settings.roundingMode,
  }
  const results = new Map<number, PriceResult>()
  for (const result of computePriceScores(formula, context)) results.set(result.key, result)
  return { results, warnings: checkPricePreview(formula, context) }
}

/** 긴 십진수 문자열을 화면에 맞게 줄인다. 예: 15.789473684210526… → 15.78947368… */
export function shortDecimal(text: string, fractionDigits = 8): string {
  const dot = text.indexOf('.')
  if (dot < 0 || text.length - dot - 1 <= fractionDigits) return text
  return `${text.slice(0, dot + 1 + fractionDigits)}…`
}

/** 정수 부분에 천 단위 쉼표를 넣는다. 십진수 문자열을 숫자로 바꾸지 않는다(정밀도 유지). */
export function groupDigits(text: string): string {
  const negative = text.startsWith('-')
  const body = negative ? text.slice(1) : text
  const dot = body.indexOf('.')
  const intPart = dot < 0 ? body : body.slice(0, dot)
  const rest = dot < 0 ? '' : body.slice(dot)
  return `${negative ? '-' : ''}${intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${rest}`
}

/** 구간 순번의 표시. 마지막 구간은 "그 밖의 경우" */
export function branchLabel(index: number, branchCount: number): string {
  return index === branchCount - 1 ? `${index + 1} 그 밖의 경우` : `${index + 1}`
}
