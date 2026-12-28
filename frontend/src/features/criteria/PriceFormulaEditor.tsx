/**
 * 가격 산식 편집기의 본문. A-04(사업의 산식)와 A-18(보관함)이 함께 쓴다.
 * 배치와 규칙은 docs/03-screens.md "가격 산식 편집기", docs/05-price-formula.md.
 *
 * - 편집값(draft)은 바깥(PriceFormulaEditorModal)이 들고, 검사 결과(issues)도 바깥에서 받는다.
 * - [값 넣기]·[함수]·[기호] 버튼은 마지막으로 커서가 있던 수식 칸의 커서 위치에 글자를 넣는다.
 * - 예시 계산은 이 안에서만 쓰는 값이다. 실제 입찰가격은 쓰지 않는다.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { explainExpression, PRICE_FUNCTIONS, PRICE_VARIABLES } from '../../domain/priceFormula'
import type { FormulaIssue } from '../../domain/priceFormula'
import { LABELS } from '../../domain/types'
import type { PriceFormula, RoundingMode } from '../../domain/types'
import {
  Button,
  Checkbox,
  cx,
  Field,
  formatScore,
  MoneyInput,
  Notice,
  NumberInput,
  RadioGroup,
  Select,
  TableScroll,
  Textarea,
  TextInput,
} from '../../ui'
import { moveItem } from './criteriaModel'
import {
  branchLabel,
  computeExample,
  defaultExampleRows,
  EXAMPLE_RATES,
  groupDigits,
  groupIssues,
  insertSnippet,
  MAX_BRANCHES,
  MAX_DEFINITIONS,
  MAX_EXPRESSION_LENGTH,
  newExampleKey,
  newFormulaKey,
  shortDecimal,
  toPriceFormula,
} from './formulaEditorModel'
import type { ExampleRow, ExampleSettings, FormulaDraft, Snippet } from './formulaEditorModel'
import './criteria.css'

export interface PriceFormulaEditorProps {
  draft: FormulaDraft
  onChange: (update: (current: FormulaDraft) => FormulaDraft) => void
  /** validatePriceFormula(toPriceFormula(draft))의 결과 */
  issues: FormulaIssue[]
  /** 산식 이름의 오류(이름은 산식 문법 검사에 들어 있지 않아 따로 받는다) */
  nameError?: string
  /** 방식(산식으로 계산 / 직접 입력)을 고르게 한다. 보관함에서는 false */
  allowManual: boolean
  /** 예시 계산의 처음 값 */
  exampleDefaults: ExampleSettings
  /** 사업의 산식이면 배점과 소수점 설정은 사업의 값으로 고정한다. 보관함이면 예시 값으로 고칠 수 있다. */
  exampleScope: 'project' | 'library'
}

/** 수식 칸의 식별자. 예: def:f-3, cond:f-5, expr:f-5 */
type FieldId = string

interface Selection {
  id: FieldId
  start: number
  end: number
}

const OPERATORS: { label: string; text: string; title: string }[] = [
  { label: '+', text: '+', title: '더하기' },
  { label: '−', text: '−', title: '빼기' },
  { label: '×', text: '×', title: '곱하기' },
  { label: '÷', text: '÷', title: '나누기' },
]
const RAW_SYMBOLS: { label: string; text: string; title: string }[] = [
  { label: '(', text: '(', title: '여는 괄호' },
  { label: ')', text: ')', title: '닫는 괄호' },
  { label: '%', text: '%', title: '퍼센트. 80%는 0.8입니다' },
]
const COMPARISONS: { label: string; text: string; title: string }[] = [
  { label: '<', text: '<', title: '보다 작다' },
  { label: '≤', text: '<=', title: '작거나 같다' },
  { label: '>', text: '>', title: '보다 크다' },
  { label: '≥', text: '>=', title: '크거나 같다' },
  { label: '=', text: '=', title: '같다' },
  { label: '≠', text: '<>', title: '같지 않다' },
]

function readField(draft: FormulaDraft, id: FieldId): string | null {
  const [kind, key] = id.split(':')
  if (kind === 'def') return draft.definitions.find((row) => row.key === key)?.expression ?? null
  const index = draft.branches.findIndex((row) => row.key === key)
  if (index < 0) return null
  if (kind === 'cond') return index === draft.branches.length - 1 ? null : draft.branches[index].condition
  return draft.branches[index].expression
}

function writeField(draft: FormulaDraft, id: FieldId, value: string): FormulaDraft {
  const [kind, key] = id.split(':')
  if (kind === 'def') {
    return { ...draft, definitions: draft.definitions.map((row) => (row.key === key ? { ...row, expression: value } : row)) }
  }
  return {
    ...draft,
    branches: draft.branches.map((row) =>
      row.key === key ? (kind === 'cond' ? { ...row, condition: value } : { ...row, expression: value }) : row,
    ),
  }
}

function fieldLabel(draft: FormulaDraft, id: FieldId): string {
  const [kind, key] = id.split(':')
  if (kind === 'def') {
    const index = draft.definitions.findIndex((row) => row.key === key)
    return `${index + 1}번째 보조 값의 수식`
  }
  const index = draft.branches.findIndex((row) => row.key === key)
  return `${index + 1}번째 구간의 ${kind === 'cond' ? '조건' : '수식'}`
}

function IssueLines({ issues }: { issues: FormulaIssue[] | undefined }) {
  if (!issues || issues.length === 0) return null
  return (
    <>
      {issues.map((issue, index) => (
        <div
          key={index}
          className={cx('crit-issue', issue.level === 'error' ? 'crit-issue--error' : 'crit-issue--warning')}
          role={issue.level === 'error' ? 'alert' : undefined}
        >
          {issue.level === 'error' ? '오류: ' : '주의: '}
          {issue.message}
        </div>
      ))}
    </>
  )
}

function Explain({ text }: { text: string }) {
  if (text.trim() === '') return null
  const explained = explainExpression(text)
  if (explained === null) return null
  return (
    <div className="crit-explain">
      <span className="crit-explain__label">해석</span>
      {explained}
    </div>
  )
}

/**
 * 보조 값의 문제 중 이름에 대한 것(비어 있음, 쓸 수 없는 이름, 겹침)을 가려낸다.
 * 검사 결과에는 이름과 수식의 구분이 없어, 글자 위치가 없고 문장이 이름을 말하는 것을 이름 문제로 본다.
 * 잘못 가려도 같은 줄의 다른 칸 아래에 보일 뿐 빠지지는 않는다.
 */
function isNameIssue(issue: FormulaIssue): boolean {
  return issue.position === null && issue.message.includes('이름')
}

function hasError(issues: FormulaIssue[] | undefined): boolean {
  return issues !== undefined && issues.some((issue) => issue.level === 'error')
}

export function PriceFormulaEditor({
  draft,
  onChange,
  issues,
  nameError,
  allowManual,
  exampleDefaults,
  exampleScope,
}: PriceFormulaEditorProps) {
  const grouped = useMemo(() => groupIssues(issues), [issues])

  // --- 커서 위치에 넣기 ---
  const inputs = useRef(new Map<FieldId, HTMLInputElement>())
  const selection = useRef<Selection | null>(null)
  const pendingFocus = useRef<{ id: FieldId; caret: number } | null>(null)
  const [targetId, setTargetId] = useState<FieldId | null>(null)

  const lastBranch = draft.branches[draft.branches.length - 1]
  const defaultTarget: FieldId = `expr:${lastBranch.key}`
  const activeTarget: FieldId = targetId !== null && readField(draft, targetId) !== null ? targetId : defaultTarget

  useLayoutEffect(() => {
    const pending = pendingFocus.current
    if (pending === null) return
    pendingFocus.current = null
    const input = inputs.current.get(pending.id)
    if (!input) return
    input.focus()
    input.setSelectionRange(pending.caret, pending.caret)
  })

  function track(id: FieldId, input: HTMLInputElement) {
    selection.current = {
      id,
      start: input.selectionStart ?? input.value.length,
      end: input.selectionEnd ?? input.value.length,
    }
    if (targetId !== id) setTargetId(id)
  }

  function insert(snippet: Snippet) {
    const id = activeTarget
    const current = readField(draft, id) ?? ''
    const at =
      selection.current !== null && selection.current.id === id
        ? selection.current
        : { id, start: current.length, end: current.length }
    const result = insertSnippet(current, at.start, at.end, snippet)
    if (result.value.length > MAX_EXPRESSION_LENGTH) return
    onChange((prev) => writeField(prev, id, result.value))
    selection.current = { id, start: result.caret, end: result.caret }
    pendingFocus.current = { id, caret: result.caret }
    setTargetId(id)
  }

  function formulaInput(id: FieldId, value: string, label: string, fieldIssues: FormulaIssue[] | undefined, placeholder?: string) {
    return (
      <TextInput
        mono
        value={value}
        onChange={(next) => onChange((prev) => writeField(prev, id, next))}
        aria-label={label}
        placeholder={placeholder}
        maxLength={MAX_EXPRESSION_LENGTH}
        invalid={hasError(fieldIssues)}
        autoComplete="off"
        spellCheck={false}
        ref={(element) => {
          if (element) inputs.current.set(id, element)
          else inputs.current.delete(id)
        }}
        onFocus={(e) => track(id, e.currentTarget)}
        onSelect={(e) => track(id, e.currentTarget)}
        onKeyUp={(e) => track(id, e.currentTarget)}
        onClick={(e) => track(id, e.currentTarget)}
        onBlur={(e) => track(id, e.currentTarget)}
      />
    )
  }

  function paletteButton(label: ReactNode, title: string, snippet: Snippet, key: string) {
    return (
      <Button
        key={key}
        size="sm"
        title={title}
        // 누르는 동안 수식 칸의 커서(선택 영역)를 잃지 않게 한다.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => insert(snippet)}
      >
        {label}
      </Button>
    )
  }

  // --- 예시 계산 ---
  const [exampleEstimated, setExampleEstimated] = useState<number | null>(exampleDefaults.estimatedPrice)
  const [exampleBudget, setExampleBudget] = useState<number | null>(exampleDefaults.budgetAmount)
  const [exampleMaxScore, setExampleMaxScore] = useState<number | null>(exampleDefaults.maxScore)
  const [exampleDecimals, setExampleDecimals] = useState<number>(exampleDefaults.decimalPlaces)
  const [exampleRounding, setExampleRounding] = useState<RoundingMode>(exampleDefaults.roundingMode)
  const [rows, setRows] = useState<ExampleRow[]>(() => defaultExampleRows(exampleDefaults.estimatedPrice))

  const formula: PriceFormula = useMemo(() => toPriceFormula(draft), [draft])
  const example = useMemo(
    () =>
      computeExample(
        formula,
        {
          maxScore: exampleMaxScore,
          estimatedPrice: exampleEstimated,
          budgetAmount: exampleBudget,
          decimalPlaces: exampleDecimals,
          roundingMode: exampleRounding,
        },
        rows,
      ),
    [formula, exampleMaxScore, exampleEstimated, exampleBudget, exampleDecimals, exampleRounding, rows],
  )

  const modeField = allowManual && (
    <RadioGroup
      label="방식"
      value={draft.mode}
      onChange={(mode) => onChange((prev) => ({ ...prev, mode }))}
      direction="column"
      options={[
        {
          value: 'FORMULA',
          label: '산식으로 계산',
          description: '입찰가격을 입력하면 아래 산식으로 가격점수를 계산합니다.',
        },
        {
          value: 'MANUAL',
          label: '직접 입력',
          description:
            '산식으로 표현할 수 없는 규정이거나 외부에서 점수를 통보받는 사업에만 씁니다. 업체별 가격점수와 산정 근거를 정량·가격평가에서 직접 입력합니다.',
        },
      ]}
    />
  )

  if (draft.mode === 'MANUAL') {
    return (
      <div className="crit-editor">
        {modeField}
        <Field
          label="직접 입력하는 사유"
          required
          hint="왜 산식으로 계산하지 않는지 적습니다. 결과보고서에 실립니다."
          error={grouped.formula.find((issue) => issue.level === 'error')?.message}
        >
          <Textarea
            value={draft.manualReason}
            onChange={(manualReason) => onChange((prev) => ({ ...prev, manualReason }))}
            rows={3}
            maxLength={500}
          />
        </Field>
        <Notice tone="warning">
          직접 입력 방식에서는 시스템이 가격점수를 계산하지 않습니다. 산식으로 계산한 값을 업체별로 덮어쓰는 것은 허용하지
          않으므로, 사업 하나는 한 가지 방식만 씁니다.
        </Notice>
      </div>
    )
  }

  const definitionNames = draft.definitions
    .map((definition, index) => ({ name: definition.name.trim(), index }))
    .filter((item) => item.name !== '' && !hasError(grouped.definitions.get(item.index)?.filter(isNameIssue)))

  const branchCount = draft.branches.length

  return (
    <div className="crit-editor">
      {modeField}

      <div className="form-grid">
        <Field label="산식 이름" required error={nameError} hint="보고서와 보관함에 이 이름으로 표시됩니다.">
          <TextInput value={draft.name} onChange={(name) => onChange((prev) => ({ ...prev, name }))} maxLength={100} />
        </Field>
        <Field label="설명" hint="근거 규정이나 주의할 점을 적습니다.">
          <TextInput
            value={draft.description}
            onChange={(description) => onChange((prev) => ({ ...prev, description }))}
            maxLength={500}
          />
        </Field>
      </div>

      {/* 보조 값 */}
      <section className="crit-editor__section" aria-label="보조 값">
        <h3 className="crit-editor__heading">
          <span>
            보조 값 <small>여러 번 쓰는 값에 이름을 붙입니다. 위에서부터 계산하며 앞에서 정의한 것만 쓸 수 있습니다.</small>
          </span>
          <Button
            size="sm"
            disabled={draft.definitions.length >= MAX_DEFINITIONS}
            title={draft.definitions.length >= MAX_DEFINITIONS ? `보조 값은 ${MAX_DEFINITIONS}개까지 둘 수 있습니다.` : undefined}
            onClick={() =>
              onChange((prev) => ({
                ...prev,
                definitions: [...prev.definitions, { key: newFormulaKey(), name: '', expression: '' }],
              }))
            }
          >
            + 보조 값
          </Button>
        </h3>
        {draft.definitions.length === 0 && <p className="text-muted">보조 값이 없습니다. 없어도 됩니다.</p>}
        {draft.definitions.map((definition, index) => {
          const id: FieldId = `def:${definition.key}`
          const rowIssues = grouped.definitions.get(index)
          const nameIssues = rowIssues?.filter(isNameIssue)
          const expressionIssues = rowIssues?.filter((issue) => !isNameIssue(issue))
          return (
            <div key={definition.key} className={cx('crit-def', activeTarget === id && 'is-target')}>
              <div>
                <TextInput
                  value={definition.name}
                  onChange={(name) =>
                    onChange((prev) => ({
                      ...prev,
                      definitions: prev.definitions.map((row) => (row.key === definition.key ? { ...row, name } : row)),
                    }))
                  }
                  aria-label={`${index + 1}번째 보조 값의 이름`}
                  placeholder="이름"
                  maxLength={30}
                  invalid={hasError(nameIssues)}
                  autoComplete="off"
                />
                <IssueLines issues={nameIssues} />
              </div>
              <span className="crit-def__equals" aria-hidden="true">
                =
              </span>
              <div>
                {formulaInput(id, definition.expression, `${index + 1}번째 보조 값의 수식`, expressionIssues, '예: 추정가격 × 80%')}
                <IssueLines issues={expressionIssues} />
                <Explain text={definition.expression} />
              </div>
              <div className="crit-branch__tools">
                <span className="crit-order">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${index + 1}번째 보조 값을 위로`}
                    title="위로"
                    disabled={index === 0}
                    onClick={() => onChange((prev) => ({ ...prev, definitions: moveItem(prev.definitions, index, -1) }))}
                  >
                    ▲
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${index + 1}번째 보조 값을 아래로`}
                    title="아래로"
                    disabled={index === draft.definitions.length - 1}
                    onClick={() => onChange((prev) => ({ ...prev, definitions: moveItem(prev.definitions, index, 1) }))}
                  >
                    ▼
                  </Button>
                </span>
                <Button
                  size="sm"
                  aria-label={`${index + 1}번째 보조 값 삭제`}
                  onClick={() =>
                    onChange((prev) => ({
                      ...prev,
                      definitions: prev.definitions.filter((row) => row.key !== definition.key),
                    }))
                  }
                >
                  삭제
                </Button>
              </div>
            </div>
          )
        })}
      </section>

      {/* 구간 */}
      <section className="crit-editor__section" aria-label="구간">
        <h3 className="crit-editor__heading">
          <span>
            구간 <small>위에서부터 처음 맞는 구간을 씁니다. 마지막 구간은 조건이 없는 "그 밖의 경우"입니다.</small>
          </span>
          <Button
            size="sm"
            disabled={branchCount >= MAX_BRANCHES}
            title={branchCount >= MAX_BRANCHES ? `구간은 ${MAX_BRANCHES}개까지 둘 수 있습니다.` : undefined}
            onClick={() =>
              onChange((prev) => {
                // 새 구간은 "그 밖의 경우" 바로 위에 넣는다.
                const next = [...prev.branches]
                next.splice(next.length - 1, 0, { key: newFormulaKey(), condition: '', expression: '' })
                return { ...prev, branches: next }
              })
            }
          >
            + 구간
          </Button>
        </h3>
        {draft.branches.map((branch, index) => {
          const isLast = index === branchCount - 1
          const conditionId: FieldId = `cond:${branch.key}`
          const expressionId: FieldId = `expr:${branch.key}`
          const conditionIssues = grouped.conditions.get(index)
          const expressionIssues = grouped.expressions.get(index)
          return (
            <div
              key={branch.key}
              className={cx('crit-branch', (activeTarget === conditionId || activeTarget === expressionId) && 'is-target')}
            >
              <div className="crit-branch__no">{index + 1}</div>
              <div className="crit-branch__lines">
                {isLast ? (
                  <div className="crit-branch__else">그 밖의 경우</div>
                ) : (
                  <div className="crit-branch__line">
                    <span className="crit-branch__label">조건</span>
                    <div>
                      {formulaInput(conditionId, branch.condition, `${index + 1}번째 구간의 조건`, conditionIssues, '예: 입찰가격 < 추정가격 × 80%')}
                      <IssueLines issues={conditionIssues} />
                      <Explain text={branch.condition} />
                    </div>
                  </div>
                )}
                <div className="crit-branch__line">
                  <span className="crit-branch__label">점수</span>
                  <div>
                    {formulaInput(expressionId, branch.expression, `${index + 1}번째 구간의 수식`, expressionIssues, '예: 배점 × 최저입찰가격 ÷ 입찰가격')}
                    <IssueLines issues={expressionIssues} />
                    <Explain text={branch.expression} />
                  </div>
                </div>
              </div>
              <div className="crit-branch__tools">
                {!isLast && (
                  <>
                    <span className="crit-order">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${index + 1}번째 구간을 위로`}
                        title="위로"
                        disabled={index === 0}
                        onClick={() => onChange((prev) => ({ ...prev, branches: moveItem(prev.branches, index, -1) }))}
                      >
                        ▲
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${index + 1}번째 구간을 아래로`}
                        title="아래로"
                        // "그 밖의 경우"는 항상 마지막이다.
                        disabled={index >= branchCount - 2}
                        onClick={() => onChange((prev) => ({ ...prev, branches: moveItem(prev.branches, index, 1) }))}
                      >
                        ▼
                      </Button>
                    </span>
                    <Button
                      size="sm"
                      aria-label={`${index + 1}번째 구간 삭제`}
                      onClick={() =>
                        onChange((prev) => ({ ...prev, branches: prev.branches.filter((row) => row.key !== branch.key) }))
                      }
                    >
                      삭제
                    </Button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </section>

      {/* 넣기 버튼 */}
      <section className="crit-palette" aria-label="수식에 넣기">
        <div className="crit-palette__target">
          지금 넣는 칸: <strong>{fieldLabel(draft, activeTarget)}</strong>
          <span className="text-muted"> — 다른 칸에 넣으려면 그 칸을 먼저 누르세요.</span>
        </div>
        <div className="crit-palette__row">
          <span className="crit-palette__label">값 넣기</span>
          <div className="crit-palette__buttons">
            {PRICE_VARIABLES.map((variable) =>
              paletteButton(
                variable.name,
                `${variable.description} (${variable.unit}) · 영문 ${variable.alias}`,
                { kind: 'name', text: variable.name },
                variable.name,
              ),
            )}
            {definitionNames.length > 0 && <span className="crit-palette__sub">보조 값:</span>}
            {definitionNames.map((item) =>
              paletteButton(item.name, `${item.index + 1}번째 보조 값`, { kind: 'name', text: item.name }, `def-${item.index}`),
            )}
          </div>
        </div>
        <div className="crit-palette__row">
          <span className="crit-palette__label">함수</span>
          <div className="crit-palette__buttons">
            {PRICE_FUNCTIONS.map((info) =>
              paletteButton(
                info.name,
                `${info.signature} — ${info.description}`,
                { kind: 'function', name: info.name, arity: info.arity },
                info.name,
              ),
            )}
          </div>
        </div>
        <div className="crit-palette__row">
          <span className="crit-palette__label">기호</span>
          <div className="crit-palette__buttons">
            {OPERATORS.map((item) => paletteButton(item.label, item.title, { kind: 'operator', text: item.text }, item.label))}
            {RAW_SYMBOLS.map((item) => paletteButton(item.label, item.title, { kind: 'raw', text: item.text }, item.label))}
            <span className="crit-palette__sub">비교:</span>
            {COMPARISONS.map((item) =>
              paletteButton(item.label, item.title, { kind: 'operator', text: item.text }, `cmp-${item.label}`),
            )}
          </div>
        </div>
      </section>

      <div>
        <Checkbox
          checked={draft.clampToRange}
          onChange={(clampToRange) => onChange((prev) => ({ ...prev, clampToRange }))}
          hint="끄면 0점 미만이거나 배점을 넘는 결과는 계산 불가로 처리합니다."
        >
          결과를 0점 이상 배점 이하로 맞춘다
        </Checkbox>
      </div>

      {grouped.formula.length > 0 && (
        <div>
          <IssueLines issues={grouped.formula} />
        </div>
      )}

      {/* 예시 계산 */}
      <section className="crit-editor__section" aria-label="예시 계산">
        <h3 className="crit-editor__heading">
          <span>
            예시 계산{' '}
            <small>
              예시 줄 전체를 한 번의 입찰로 보고 최저·최고·평균입찰가격을 구합니다. 실제 입찰가격은 여기에 쓰지 않습니다.
            </small>
          </span>
        </h3>
        <div className="crit-example-inputs">
          <Field label="추정가격(예시)">
            <MoneyInput value={exampleEstimated} onChange={setExampleEstimated} />
          </Field>
          <Field label="사업예산(예시)">
            <MoneyInput value={exampleBudget} onChange={setExampleBudget} />
          </Field>
          {exampleScope === 'library' ? (
            <>
              <Field label="배점(예시)">
                <NumberInput value={exampleMaxScore} onChange={setExampleMaxScore} min={0} suffix="점" />
              </Field>
              <Field label="소수점(예시)" hint="사업에서는 사업의 소수점 설정을 씁니다.">
                <span className="row">
                  <Select
                    aria-label="소수점 자릿수(예시)"
                    value={String(exampleDecimals)}
                    onChange={(value) => setExampleDecimals(Number(value))}
                    options={[0, 1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n}자리` }))}
                  />
                  <Select
                    aria-label="소수점 처리 방식(예시)"
                    value={exampleRounding}
                    onChange={setExampleRounding}
                    options={(['ROUND', 'FLOOR', 'CEIL'] as const).map((mode) => ({
                      value: mode,
                      label: LABELS.roundingMode[mode],
                    }))}
                  />
                </span>
              </Field>
            </>
          ) : (
            <>
              <Field label="배점" hint="평가기준의 가격 항목 배점입니다.">
                <TextInput value={exampleMaxScore === null ? '' : `${exampleMaxScore}점`} onChange={() => undefined} readOnly />
              </Field>
              <Field label="소수점" hint="사업의 집계 방식 설정입니다.">
                <TextInput
                  value={`${exampleDecimals}자리 ${LABELS.roundingMode[exampleRounding]}`}
                  onChange={() => undefined}
                  readOnly
                />
              </Field>
            </>
          )}
        </div>
        {exampleScope === 'project' && exampleDefaults.estimatedPrice === null && (
          <Notice tone="neutral">
            사업의 추정가격이 입력되지 않아 예시 값을 직접 넣어야 합니다. 추정가격(예시)을 적고 [추정가격 비율로 채우기]를 누르면
            예시 입찰가격이 채워집니다.
          </Notice>
        )}

        <TableScroll label="예시 계산표">
          <table className="ui-table ui-table--dense crit-table">
            <caption>예시 계산표</caption>
            <thead>
              <tr>
                <th scope="col">예시 입찰가격</th>
                <th scope="col">적용 구간</th>
                <th scope="col">보조 값</th>
                <th scope="col" className="is-right">
                  계산 전 값
                </th>
                <th scope="col" className="is-right">
                  가격점수
                </th>
                <th scope="col">
                  <span className="visually-hidden">삭제</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="ui-table__empty">
                    예시 줄이 없습니다. [+ 예시 줄]을 눌러 입찰가격을 넣어 보세요.
                  </td>
                </tr>
              )}
              {rows.map((row, index) => {
                const result = example.results.get(row.key)
                const trace = result?.trace ?? null
                return (
                  <tr key={row.key}>
                    <td>
                      <div className="crit-cell crit-cell--money">
                        <MoneyInput
                          value={row.price}
                          onChange={(price) =>
                            setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, price } : item)))
                          }
                          aria-label={`예시 입찰가격 ${index + 1}`}
                        />
                      </div>
                    </td>
                    {result === undefined ? (
                      <td colSpan={4} className="text-muted">
                        {row.price === null ? '입찰가격을 넣으면 계산합니다.' : '계산하려면 배점과 산식이 필요합니다.'}
                      </td>
                    ) : result.error !== null && trace === null ? (
                      <td colSpan={4} className="text-danger">
                        계산 불가: {result.error}
                      </td>
                    ) : (
                      <>
                        <td className="is-nowrap">{trace ? branchLabel(trace.branchIndex, branchCount) : '-'}</td>
                        <td>
                          <div className="crit-defs-inline crit-mono">
                            {trace && trace.definitions.length > 0
                              ? trace.definitions.map((item) => (
                                  <span key={item.name}>
                                    {item.name} = {groupDigits(shortDecimal(item.value, 4))}
                                  </span>
                                ))
                              : '-'}
                          </div>
                        </td>
                        <td className="is-right" title={trace?.rawValue}>
                          {trace ? shortDecimal(trace.rawValue) : '-'}
                        </td>
                        <td className="is-right">
                          {result.error !== null ? (
                            <span className="text-danger">계산 불가: {result.error}</span>
                          ) : (
                            <>
                              <strong>{formatScore(result.score, exampleDecimals)}</strong>
                              {trace?.clamped === 'MAX' && <div className="text-sm text-muted">배점으로 맞춤</div>}
                              {trace?.clamped === 'MIN' && <div className="text-sm text-muted">0점으로 맞춤</div>}
                            </>
                          )}
                        </td>
                      </>
                    )}
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`예시 줄 ${index + 1} 삭제`}
                        onClick={() => setRows((prev) => prev.filter((item) => item.key !== row.key))}
                      >
                        삭제
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
        <div className="row">
          <Button size="sm" onClick={() => setRows((prev) => [...prev, { key: newExampleKey(), price: null }])}>
            + 예시 줄
          </Button>
          <Button
            size="sm"
            disabled={exampleEstimated === null || exampleEstimated < 1}
            title={
              exampleEstimated === null || exampleEstimated < 1
                ? '추정가격(예시)을 먼저 입력하세요.'
                : `추정가격의 ${EXAMPLE_RATES.join('·')}%로 예시 입찰가격을 다시 채웁니다.`
            }
            onClick={() => setRows(defaultExampleRows(exampleEstimated))}
          >
            추정가격 비율로 채우기
          </Button>
        </div>
        {example.warnings.map((warning, index) => (
          <div key={index} className="crit-issue crit-issue--warning">
            주의: {warning}
          </div>
        ))}
      </section>
    </div>
  )
}
