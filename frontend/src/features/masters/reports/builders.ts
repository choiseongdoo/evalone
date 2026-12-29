/**
 * API가 준 자료(EvaluationSheet, ReportData)로 출력물 모형(DocPage)을 만든다.
 * 점수는 다시 계산하지 않는다. 집계 결과와 확정 결과에 들어 있는 값을 그대로 옮긴다.
 * 서식은 기존 수기·엑셀 서식을 받기 전까지 쓰는 기본 서식이다(docs/03-screens.md A-11).
 */
import type { EvaluationSheet, ReportData } from '../../../api'
import { criteriaTotals, gradeScoreOf, leafCriteria, sumScores } from '../../../domain/scoring'
import { LABELS } from '../../../domain/types'
import type { Criterion, GradeLevel, Id, PriceCalcTrace, PriceFormula, ProjectSettings, VendorAggregate } from '../../../domain/types'
import { formatDateTime, formatMoney, formatMoneyKorean, formatNumber, formatScore } from '../../../ui/format'
import type { DocBlock, DocCell, DocColumn, DocPage, DocRow, DocTable } from './docModel'

/** 출력물 끝에 적는 출력 일시와 출력자 */
export interface PrintStamp {
  printedAt: Date
  printedBy: string | null
}

export const REPORT_TITLES = {
  EVALUATION_SHEET: '제안서 평가표',
  TALLY: '제안서 평가집계표',
  RESULT_REPORT: '제안서 평가 결과보고서',
} as const

const UNCONFIRMED_TEXT = '미확정 — 결과를 확정하기 전의 자료입니다. 확정하면 값이 달라질 수 있습니다.'

function footerText(stamp: PrintStamp): string {
  return `출력 일시 ${formatDateTime(stamp.printedAt)}${stamp.printedBy ? ` · 출력자 ${stamp.printedBy}` : ''}`
}

function orDash(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  return text === '' ? '-' : text
}

function moneyText(value: number | null): string {
  if (value === null) return '-'
  return `${formatMoney(value)} (${formatMoneyKorean(value)})`
}

/** 십진수 문자열의 정수 부분에 천 단위 쉼표를 넣는다. 숫자가 아니면 그대로 둔다. */
export function groupDecimalText(value: string): string {
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(value.trim())
  if (!match) return value
  return `${match[1]}${match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${match[3] ?? ''}`
}

/** 계산 과정에 적는 소수 자릿수 한도. 계산기로 검산하기에 충분하고 표가 넘치지 않는 길이다. */
const TRACE_DECIMALS = 10

/** 소수가 길면 TRACE_DECIMALS 자리에서 끊고 말줄임표를 붙인다(반올림하지 않는다). 천 단위 쉼표도 넣는다. */
export function shortDecimalText(value: string): string {
  const match = /^(-?\d+)\.(\d+)$/.exec(value.trim())
  if (!match || match[2].length <= TRACE_DECIMALS) return groupDecimalText(value)
  return `${groupDecimalText(match[1])}.${match[2].slice(0, TRACE_DECIMALS)}…`
}

/** 평가부문(상위)의 이름. 상위가 없는 항목은 자기 이름이 부문이다. */
function sectionNameOf(criterion: Criterion, all: Criterion[]): string {
  if (criterion.parentId === null) return criterion.name
  return all.find((item) => item.id === criterion.parentId)?.name ?? criterion.name
}

/**
 * 최하위 항목을 "평가부문, 평가항목" 두 칸으로 편다.
 * 같은 부문이 이어지면 부문 칸을 null로 두어 표에서 위 칸과 합쳐지게 한다.
 */
function criterionRows(criteria: Criterion[]): { criterion: Criterion; section: string | null; item: string }[] {
  let previousSection: Id | null = null
  return leafCriteria(criteria).map((criterion) => {
    const sectionId = criterion.parentId ?? criterion.id
    const sameAsPrevious = previousSection === sectionId
    previousSection = sectionId
    return {
      criterion,
      section: sameAsPrevious ? null : sectionNameOf(criterion, criteria),
      // 하위 항목이 없는 부문은 항목 칸에 같은 이름을 다시 적지 않는다.
      item: criterion.parentId === null ? '-' : criterion.name,
    }
  })
}

// ---------------------------------------------------------------------------
// 평가표
// ---------------------------------------------------------------------------

/** 평가표 한 장(위원 1명 × 업체 1곳) */
export function buildEvaluationSheetPage(sheet: EvaluationSheet, stamp: PrintStamp): DocPage {
  const { project, evaluation } = sheet
  // 입력 방식은 문항마다 다르다. 등급을 고르는 문항이 하나라도 있으면 등급 열을 두고, 직접 입력 문항은 "-"로 둔다.
  const byGrade = sheet.criteria.some((criterion) => criterion.scoringMethod === 'GRADE')
  const scoreByCriterion = new Map(sheet.scores.map((score) => [score.criterionId, score]))
  const gradeLabel = new Map(sheet.gradeLevels.map((grade) => [grade.id, grade.label]))

  const columns: DocColumn[] = [
    { header: '평가부문' },
    { header: '평가항목' },
    { header: '배점', align: 'right' },
    ...(byGrade ? [{ header: '등급', align: 'center' } satisfies DocColumn] : []),
    { header: '점수', align: 'right' },
    { header: '의견', wide: true },
  ]

  const rows: DocRow[] = criterionRows(sheet.criteria).map(({ criterion, section, item }) => {
    const score = scoreByCriterion.get(criterion.id)
    const cells: DocCell[] = [section, item, { kind: 'number', value: criterion.maxScore }]
    if (byGrade) cells.push(score?.gradeLevelId != null ? (gradeLabel.get(score.gradeLevelId) ?? '-') : '-')
    cells.push({ kind: 'number', value: score?.score ?? null }, orDash(score?.comment))
    return { cells }
  })
  // 정량 항목은 담당 부서가 입력한 점수를 싣는다. 가격 항목은 평가표에 싣지 않는다.
  const quantScores = new Map(sheet.quantScores.map((row) => [row.criterionId, row.score]))
  const quantLeaves = leafCriteria(sheet.quantCriteria)
  for (const { criterion, section, item } of criterionRows(sheet.quantCriteria)) {
    const cells: DocCell[] = [section, item, { kind: 'number', value: criterion.maxScore }]
    if (byGrade) cells.push('-')
    const score = quantScores.get(criterion.id)
    cells.push(score === undefined ? '미입력' : { kind: 'number', value: score }, '정량평가(담당 부서 평가)')
    rows.push({ cells })
  }
  const addTotal = (label: string, max: number, score: number) => {
    const cells: DocCell[] = [label, '', { kind: 'number', value: max }]
    if (byGrade) cells.push('')
    cells.push({ kind: 'number', value: score }, '')
    rows.push({ cells, bold: true })
  }
  if (quantLeaves.length > 0) {
    addTotal('정성 소계', sheet.qualMax, sheet.qualTotal)
    addTotal('정량 소계', sheet.quantMax, sheet.quantTotal)
  }
  addTotal('합계', sumScores([sheet.qualMax, sheet.quantMax]), sheet.total)

  const info = [
    { label: '사업명', value: project.name },
    { label: '사업번호', value: project.code },
    {
      label: '평가위원',
      value: sheet.evaluatorAffiliation ? `${sheet.evaluatorName} (${sheet.evaluatorAffiliation})` : sheet.evaluatorName,
    },
    { label: '평가 대상 업체', value: sheet.vendorName },
    { label: '제출 시각', value: formatDateTime(evaluation.submittedAt) },
  ]
  if (evaluation.submitCount > 1) {
    info.push({ label: '제출 횟수', value: `${evaluation.submitCount}회 (재평가 후 다시 제출한 평가표입니다)` })
  }

  return {
    sheetName: `${sheet.evaluatorName}-${sheet.vendorName}`,
    title: REPORT_TITLES.EVALUATION_SHEET,
    unconfirmedNote: project.status === 'CONFIRMED' ? null : UNCONFIRMED_TEXT,
    blocks: [
      { type: 'keyValues', items: info },
      { type: 'heading', text: '항목별 점수' },
      { type: 'table', table: { columns, rows, mergeFirstColumn: true } },
      ...(quantScores.size < quantLeaves.length
        ? [{ type: 'paragraph' as const, text: '※ 아직 입력하지 않은 정량 항목은 합계에 들어 있지 않습니다.' }]
        : []),
      { type: 'heading', text: '종합의견' },
      { type: 'paragraph', text: orDash(evaluation.overallComment) },
    ],
    footer: footerText(stamp),
  }
}

export function buildEvaluationSheetPages(sheets: EvaluationSheet[], stamp: PrintStamp): DocPage[] {
  return sheets.map((sheet) => buildEvaluationSheetPage(sheet, stamp))
}

// ---------------------------------------------------------------------------
// 집계표와 결과보고서가 함께 쓰는 부분
// ---------------------------------------------------------------------------

/** 확정 상태면 확정할 때 저장한 설정, 아니면 지금의 사업 설정 */
function settingsOf(data: ReportData): ProjectSettings {
  return data.confirmed?.version.settingsSnapshot.settings ?? data.project
}

function unconfirmedNoteOf(data: ReportData): string | null {
  if (data.confirmed !== null) return null
  const active = data.evaluators.filter((evaluator) => evaluator.status === 'ACTIVE').length
  return `${UNCONFIRMED_TEXT} (집계에 들어간 위원 ${data.aggregate.evaluatorCount}명 / 평가위원 ${active}명)`
}

function vendorsInOrder(data: ReportData): VendorAggregate[] {
  return [...data.aggregate.vendors].sort((a, b) => a.orderNo - b.orderNo)
}

function rankCell(data: ReportData, vendor: VendorAggregate): DocCell {
  const item = data.confirmed?.items.find((row) => row.projectVendorId === vendor.projectVendorId)
  if (item) return String(item.rank)
  if (vendor.rank === null) return '-'
  return vendor.tied ? `${vendor.rank} (동점)` : String(vendor.rank)
}

function maxLabel(name: string, max: number): string {
  return `${name} (${formatNumber(max)}점)`
}

/** 평가집계표: 업체 × 위원 정성 합계, 제외 표시, 부문 점수, 종합점수, 순위 */
export function buildTallyTable(data: ReportData): DocTable {
  const { aggregate } = data
  const decimals = settingsOf(data).decimalPlaces
  const vendors = vendorsInOrder(data)
  const hasQuant = aggregate.quantMax > 0
  const hasPrice = aggregate.priceMax > 0

  // 집계에 들어간 위원만 열로 둔다. 순서는 배정 순서를 따른다.
  const namesInAggregate = new Map<Id, string>()
  for (const vendor of vendors) {
    for (const total of vendor.evaluatorTotals) namesInAggregate.set(total.projectEvaluatorId, total.evaluatorName)
  }
  const order = new Map(data.evaluators.map((evaluator, index) => [evaluator.projectEvaluatorId, index]))
  const evaluatorIds = [...namesInAggregate.keys()].sort(
    (a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER) || a - b,
  )

  const columns: DocColumn[] = [
    { header: '업체', nowrap: true },
    ...evaluatorIds.map((id) => ({ header: namesInAggregate.get(id) ?? '-', align: 'right' }) satisfies DocColumn),
    { header: maxLabel('정성', aggregate.qualMax), align: 'right' },
    ...(hasQuant ? [{ header: maxLabel('정량', aggregate.quantMax), align: 'right' } satisfies DocColumn] : []),
    { header: maxLabel('기술', aggregate.techMax), align: 'right' },
    ...(hasPrice ? [{ header: maxLabel('가격', aggregate.priceMax), align: 'right' } satisfies DocColumn] : []),
    { header: '종합', align: 'right' },
    { header: '순위', align: 'center' },
  ]

  let anyTrimmed = false
  const quantMissing: string[] = []
  const priceErrors: string[] = []
  const rows: DocRow[] = vendors.map((vendor) => {
    const cells: DocCell[] = [vendor.vendorName]
    for (const id of evaluatorIds) {
      const total = vendor.evaluatorTotals.find((row) => row.projectEvaluatorId === id)
      if (total?.trimmed) anyTrimmed = true
      // 위원 합계는 자릿수를 맞추지 않는 값이다. 화면의 집계표와 같게 있는 자릿수를 그대로 보여준다.
      cells.push({ kind: 'number', value: total?.total ?? null, paren: total?.trimmed != null })
    }
    cells.push({ kind: 'score', value: vendor.qualScore, decimals })
    if (hasQuant) {
      cells.push({ kind: 'score', value: vendor.quantScore, decimals })
      if (vendor.quantMissing) quantMissing.push(vendor.vendorName)
    }
    cells.push({ kind: 'score', value: vendor.techScore, decimals })
    if (hasPrice) {
      cells.push({ kind: 'score', value: vendor.priceScore, decimals, fallback: '계산 불가' })
      if (vendor.priceScore === null) priceErrors.push(`${vendor.vendorName}: ${vendor.priceError ?? '가격점수를 계산할 수 없습니다.'}`)
    }
    cells.push({ kind: 'score', value: vendor.totalScore, decimals, fallback: '-' }, rankCell(data, vendor))
    return { cells }
  })

  const settings = settingsOf(data)
  const notes: string[] = []
  if (anyTrimmed) notes.push('( ) 안은 최고·최저점으로 제외된 점수입니다.')
  if (settings.trimMode === 'CRITERION' && aggregate.trimApplied) {
    notes.push('최고·최저점은 평가항목마다 제외했습니다. 제외된 위원은 "항목별 평균 점수" 표에 적었습니다.')
  }
  if (quantMissing.length > 0) {
    notes.push(`정량점수에 입력하지 않은 항목이 있는 업체: ${quantMissing.join(', ')} (입력된 항목만 더한 값입니다)`)
  }
  for (const text of priceErrors) notes.push(`가격점수 계산 불가 — ${text}`)
  const excluded = data.vendors.filter((vendor) => vendor.status === 'EXCLUDED').map((vendor) => vendor.vendorName)
  if (excluded.length > 0) notes.push(`평가에서 제외된 업체: ${excluded.join(', ')} (집계에 들어가지 않습니다)`)
  notes.push(...aggregate.notices)

  return {
    caption: `위원별 정성 합계와 부문 점수 (집계에 들어간 위원 ${aggregate.evaluatorCount}명)`,
    columns,
    rows,
    notes,
    emptyText: '집계할 업체가 없습니다.',
  }
}

/** 정성 항목별 위원 평균. 항목 기준으로 최고·최저점을 제외한 사업이면 제외된 위원도 적는다. */
export function buildCriterionAverageTable(data: ReportData): DocTable {
  const vendors = vendorsInOrder(data)
  const settings = settingsOf(data)
  const showTrimmed = settings.trimMode === 'CRITERION' && data.aggregate.trimApplied
  const evaluatorName = new Map(data.evaluators.map((evaluator) => [evaluator.projectEvaluatorId, evaluator.name]))
  const qual = data.criteria.filter((criterion) => criterion.evalType === 'QUAL')

  const columns: DocColumn[] = [{ header: '평가부문' }, { header: '평가항목' }, { header: '배점', align: 'right' }]
  for (const vendor of vendors) {
    columns.push({ header: vendor.vendorName, align: 'right' })
    if (showTrimmed) columns.push({ header: `${vendor.vendorName} 제외 위원` })
  }

  const rows: DocRow[] = criterionRows(qual).map(({ criterion, section, item }) => {
    const cells: DocCell[] = [section, item, { kind: 'number', value: criterion.maxScore }]
    for (const vendor of vendors) {
      const average = vendor.criterionAverages.find((row) => row.criterionId === criterion.id)
      cells.push({ kind: 'number', value: average?.average ?? null, maxDecimals: 4 })
      if (showTrimmed) {
        const high = average?.trimmedHighEvaluatorId != null ? evaluatorName.get(average.trimmedHighEvaluatorId) : undefined
        const low = average?.trimmedLowEvaluatorId != null ? evaluatorName.get(average.trimmedLowEvaluatorId) : undefined
        cells.push(high || low ? `최고 ${high ?? '-'} / 최저 ${low ?? '-'}` : '-')
      }
    }
    return { cells }
  })

  return {
    caption: '항목별 평균 점수 (정성평가)',
    columns,
    rows,
    mergeFirstColumn: true,
    notes: ['항목별 평균은 소수점 처리를 하기 전의 값입니다(소수 넷째 자리까지 표시).'],
    emptyText: '정성평가 항목이 없습니다.',
  }
}

/** 종합점수와 순위, 협상적격과 협상순위. 확정 상태면 확정 결과의 순위와 협상 진행을 쓴다. */
export function buildRankingTable(data: ReportData): DocTable {
  const decimals = settingsOf(data).decimalPlaces
  const hasPrice = data.aggregate.priceMax > 0
  const itemByVendor = new Map((data.confirmed?.items ?? []).map((item) => [item.projectVendorId, item]))
  const confirmed = data.confirmed !== null

  const sortKey = (vendor: VendorAggregate): number =>
    itemByVendor.get(vendor.projectVendorId)?.rank ?? vendor.rank ?? Number.MAX_SAFE_INTEGER
  const vendors = [...data.aggregate.vendors].sort((a, b) => sortKey(a) - sortKey(b) || a.orderNo - b.orderNo)

  const columns: DocColumn[] = [
    { header: '순위', align: 'center' },
    { header: '업체', nowrap: true },
    { header: '기술', align: 'right' },
    ...(hasPrice ? [{ header: '가격', align: 'right' } satisfies DocColumn] : []),
    { header: '종합', align: 'right' },
    { header: '협상적격', align: 'center' },
    { header: '협상순위', align: 'center' },
    ...(confirmed ? [{ header: '협상 진행', align: 'center' } satisfies DocColumn] : []),
    { header: '비고', wide: true },
  ]

  const rows: DocRow[] = vendors.map((vendor) => {
    const item = itemByVendor.get(vendor.projectVendorId)
    const eligible = item ? item.isNegotiationEligible : vendor.isNegotiationEligible
    const negotiationRank = item ? item.negotiationRank : vendor.negotiationRank
    const cells: DocCell[] = [
      rankCell(data, vendor),
      vendor.vendorName,
      { kind: 'score', value: item ? item.techScore : vendor.techScore, decimals },
    ]
    if (hasPrice) cells.push({ kind: 'score', value: item ? item.priceScore : vendor.priceScore, decimals, fallback: '계산 불가' })
    cells.push(
      { kind: 'score', value: item ? item.totalScore : vendor.totalScore, decimals },
      eligible ? '적격' : '부적격',
      negotiationRank === null ? '-' : String(negotiationRank),
    )
    if (confirmed) {
      cells.push(item?.negotiationStatus ? LABELS.negotiationStatus[item.negotiationStatus] : '-')
    }
    const remarks = [item?.adjustNote, item?.negotiationNote].map((text) => (text ?? '').trim()).filter((text) => text !== '')
    cells.push(remarks.length > 0 ? remarks.join(' / ') : '')
    return { cells }
  })

  const settings = settingsOf(data)
  const notes: string[] = []
  if (settings.negotiationThresholdRate === null) {
    notes.push('협상적격 기준을 두지 않은 사업입니다. 모든 업체가 협상적격입니다.')
  } else {
    const threshold = (data.aggregate.techMax * settings.negotiationThresholdRate) / 100
    notes.push(
      `협상적격 기준: 기술점수가 기술 배점(${formatNumber(data.aggregate.techMax)}점)의 ${formatNumber(settings.negotiationThresholdRate)}%(${formatNumber(threshold)}점) 이상`,
    )
  }
  notes.push(`동점 처리 기준: ${LABELS.tieBreakRule[settings.tieBreakRule]}`)

  return { columns, rows, notes, emptyText: '집계할 업체가 없습니다.' }
}

function branchLabel(formula: PriceFormula | null, trace: PriceCalcTrace): string {
  const count = formula?.branches.length ?? 0
  if (count <= 1) return '단일 산식'
  const branch = formula?.branches[trace.branchIndex]
  return `${trace.branchIndex + 1}구간${branch && branch.condition === null ? '\n(그 밖의 경우)' : ''}`
}

function namedValues(items: { name: string; value: string }[]): string {
  if (items.length === 0) return '-'
  return items.map((item) => `${item.name} = ${groupDecimalText(item.value)}`).join('\n')
}

const CLAMP_TEXT = { NONE: '적용 안 됨', MIN: '0점으로 맞춤', MAX: '배점으로 맞춤' } as const

/** 업체별 가격점수 계산 과정. 보고서를 받은 사람이 계산기로 검산할 수 있게 값을 모두 적는다. */
export function buildPriceTraceTable(data: ReportData): DocTable {
  const settings = settingsOf(data)
  const formula = settings.priceFormula
  const decimals = settings.decimalPlaces
  const bidByVendor = new Map(data.vendors.map((vendor) => [vendor.projectVendorId, vendor.bidPrice]))
  const manual = formula?.mode === 'MANUAL'
  const basisByVendor = new Map(data.vendors.map((vendor) => [vendor.projectVendorId, vendor.manualPriceBasis]))

  const columns: DocColumn[] = manual
    ? [{ header: '업체', nowrap: true }, { header: '입찰가격', align: 'right' }, { header: '가격점수', align: 'right' }, { header: '산정 근거(관리자 직접 입력)', wide: true }]
    : [
        { header: '업체', nowrap: true },
        { header: '입찰가격', align: 'right' },
        { header: '적용 구간', align: 'center', nowrap: true },
        { header: '산식에 쓴 값', wide: true },
        { header: '보조 값', wide: true },
        { header: '자릿수 처리 전 값', align: 'right' },
        { header: '자릿수 처리 후 값', align: 'right' },
        { header: '범위 제한', align: 'center', nowrap: true },
        { header: '가격점수', align: 'right' },
      ]

  const errors: string[] = []
  const rows: DocRow[] = vendorsInOrder(data).map((vendor) => {
    const bid: DocCell = { kind: 'money', value: bidByVendor.get(vendor.projectVendorId) ?? null, fallback: '미입력' }
    const score: DocCell = { kind: 'score', value: vendor.priceScore, decimals, fallback: '계산 불가' }
    if (vendor.priceScore === null) errors.push(`${vendor.vendorName}: ${vendor.priceError ?? '가격점수를 계산할 수 없습니다.'}`)
    if (manual) return { cells: [vendor.vendorName, bid, score, basisByVendor.get(vendor.projectVendorId) ?? '산정 근거 미입력'] }
    const trace = vendor.priceTrace
    if (trace === null) return { cells: [vendor.vendorName, bid, '-', '-', '-', '-', '-', '-', score] }
    return {
      cells: [
        vendor.vendorName,
        bid,
        branchLabel(formula, trace),
        namedValues(trace.variables),
        namedValues(trace.definitions),
        shortDecimalText(trace.rawValue),
        { kind: 'score', value: trace.roundedValue, decimals },
        CLAMP_TEXT[trace.clamped],
        score,
      ],
    }
  })

  const notes = errors.map((text) => `계산 불가 — ${text}`)
  if (!manual) {
    notes.push(
      `자릿수 처리: 소수 ${decimals}자리, ${LABELS.roundingMode[settings.roundingMode]}. 자릿수 처리 후 값에 범위 제한을 적용한 것이 가격점수입니다. 자릿수 처리 전 값은 소수 ${TRACE_DECIMALS}자리까지만 적었습니다(더 있으면 …).`,
    )
  }
  return { caption: '업체별 가격점수 계산 과정', columns, rows, notes, emptyText: '집계할 업체가 없습니다.' }
}

/** 평가중에 가격 산식을 바꾼 기록 */
export function buildPriceChangeTable(data: ReportData): DocTable {
  const decimals = settingsOf(data).decimalPlaces
  const formulaName = (formula: PriceFormula | null): string => {
    if (formula === null) return '(산식 없음)'
    const name = formula.name.trim()
    return `${name === '' ? '(이름 없음)' : name}${formula.mode === 'MANUAL' ? ' [직접 입력]' : ''}`
  }
  const scoreText = (value: number | null): string => formatScore(value, decimals, '계산 불가')

  return {
    columns: [
      { header: '번호', align: 'center' },
      { header: '변경 일시' },
      { header: '변경자' },
      { header: '사유', wide: true },
      { header: '변경 전 산식' },
      { header: '변경 후 산식' },
      { header: '가격점수 변화', wide: true },
    ],
    rows: data.priceFormulaChanges.map((change, index) => ({
      cells: [
        String(index + 1),
        formatDateTime(change.changedAt),
        change.changedByName,
        change.reason,
        formulaName(change.before),
        formulaName(change.after),
        change.scoreComparison && change.scoreComparison.length > 0
          ? change.scoreComparison
              .map((row) => `${row.vendorName}: ${scoreText(row.before)} → ${scoreText(row.after)}`)
              .join('\n')
          : '변경 시점에 입찰가격이 입력된 업체 없음',
      ],
    })),
  }
}

function priceBlocks(data: ReportData): DocBlock[] {
  if (data.aggregate.priceMax <= 0) {
    return [{ type: 'paragraph', text: '이 사업에는 가격평가 항목이 없습니다.' }]
  }
  const blocks: DocBlock[] = [
    { type: 'paragraph', text: '적용한 가격 산식', tone: 'strong' },
    { type: 'list', items: data.priceFormulaText },
    { type: 'table', table: buildPriceTraceTable(data) },
    { type: 'paragraph', text: `가격 산식 변경 ${data.priceFormulaChanges.length}건`, tone: 'strong' },
  ]
  if (data.priceFormulaChanges.length === 0) {
    blocks.push({ type: 'paragraph', text: '평가중에 가격 산식을 바꾼 기록이 없습니다.' })
  } else {
    blocks.push({ type: 'table', table: buildPriceChangeTable(data) })
  }
  return blocks
}

// ---------------------------------------------------------------------------
// 평가집계표
// ---------------------------------------------------------------------------

function trimText(data: ReportData): string {
  const settings = settingsOf(data)
  if (settings.trimMode === 'NONE') return LABELS.trimMode.NONE
  return `${LABELS.trimMode[settings.trimMode]}${data.aggregate.trimApplied ? '' : ' (이번 집계에는 적용하지 않음)'}`
}

export function buildTallyPage(data: ReportData, stamp: PrintStamp): DocPage {
  const settings = settingsOf(data)
  const blocks: DocBlock[] = [
    {
      type: 'keyValues',
      items: [
        { label: '사업명', value: data.project.name },
        { label: '사업번호', value: data.project.code },
        { label: '발주부서', value: orDash(data.departmentName) },
        { label: '평가 일시', value: formatDateTime(data.project.evalAt, '미정') },
        { label: '최고·최저점 제외', value: trimText(data) },
        { label: '소수점 처리', value: `소수 ${settings.decimalPlaces}자리, ${LABELS.roundingMode[settings.roundingMode]}` },
      ],
    },
    { type: 'heading', text: '1. 평가집계표' },
    { type: 'table', table: buildTallyTable(data) },
    { type: 'table', table: buildCriterionAverageTable(data) },
    { type: 'heading', text: '2. 종합점수와 순위' },
    { type: 'table', table: buildRankingTable(data) },
  ]
  if (data.confirmed !== null) blocks.push(...confirmBlocks(data, '3. 확정 정보'))
  return {
    sheetName: '평가집계표',
    title: REPORT_TITLES.TALLY,
    unconfirmedNote: unconfirmedNoteOf(data),
    blocks,
    footer: footerText(stamp),
  }
}

// ---------------------------------------------------------------------------
// 결과보고서
// ---------------------------------------------------------------------------

function confirmBlocks(data: ReportData, heading: string): DocBlock[] {
  if (data.confirmed === null) {
    return [
      { type: 'heading', text: heading },
      { type: 'paragraph', text: '결과가 확정되지 않았습니다. 이 문서의 점수와 순위는 확정 전의 값입니다.', tone: 'strong' },
    ]
  }
  const { version, confirmedByName } = data.confirmed
  return [
    { type: 'heading', text: heading },
    {
      type: 'keyValues',
      items: [
        { label: '확정 버전', value: `제${version.versionNo}차` },
        { label: '확정자', value: confirmedByName },
        { label: '확정 시각', value: formatDateTime(version.confirmedAt) },
        { label: '집계 위원 수', value: `${version.evaluatorCount}명` },
      ],
    },
  ]
}

function sortedGrades(data: ReportData): GradeLevel[] {
  return [...data.gradeLevels].sort((a, b) => a.sortOrder - b.sortOrder)
}

/** 등급을 골라 점수를 주는 정성 문항 */
function gradeLeaves(data: ReportData): Criterion[] {
  return leafCriteria(data.criteria).filter((criterion) => criterion.scoringMethod === 'GRADE')
}

/** 평가항목, 배점, 정성 문항의 입력 방식과 등급별 점수 */
export function buildCriteriaTable(data: ReportData): DocTable {
  const { gradeInputMode } = settingsOf(data)
  const grades = gradeLeaves(data).length > 0 ? sortedGrades(data) : []
  const rows: DocRow[] = criterionRows(data.criteria).map(({ criterion, section, item }) => ({
    cells: [
      section,
      item,
      LABELS.evalType[criterion.evalType],
      { kind: 'number', value: criterion.maxScore },
      criterion.scoringMethod === null ? '-' : LABELS.scoringMethod[criterion.scoringMethod],
      ...grades.map((grade): DocCell => {
        if (criterion.scoringMethod !== 'GRADE') return '-'
        return { kind: 'number', value: gradeScoreOf(criterion, grade, gradeInputMode) }
      }),
    ],
  }))
  const { qualMax, quantMax, priceMax } = data.aggregate
  rows.push({
    cells: ['합계', `정성 ${formatNumber(qualMax)} / 정량 ${formatNumber(quantMax)} / 가격 ${formatNumber(priceMax)}`, '', { kind: 'number', value: criteriaTotals(data.criteria).all }, '', ...grades.map(() => '')],
    bold: true,
  })
  return {
    caption: '평가항목과 배점',
    columns: [
      { header: '평가부문' },
      { header: '평가항목' },
      { header: '유형', align: 'center' },
      { header: '배점', align: 'right' },
      { header: '입력 방식', align: 'center' },
      ...grades.map((grade) => ({ header: grade.label, align: 'right' }) satisfies DocColumn),
    ],
    rows,
    mergeFirstColumn: true,
    notes: grades.length > 0 ? ['등급 이름 아래의 숫자는 그 등급을 골랐을 때 문항마다 받는 점수입니다.'] : [],
  }
}

/** 예: 등급 선택 5문항, 점수 직접 입력 2문항 */
function scoringMethodText(data: ReportData): string {
  const leaves = leafCriteria(data.criteria).filter((criterion) => criterion.evalType === 'QUAL')
  const parts = (['GRADE', 'DIRECT'] as const)
    .map((method) => ({ method, count: leaves.filter((criterion) => criterion.scoringMethod === method).length }))
    .filter((part) => part.count > 0)
    .map((part) => `${LABELS.scoringMethod[part.method]} ${part.count}문항`)
  return parts.length > 0 ? parts.join(', ') : '정성 문항 없음'
}

export function buildResultReportPage(data: ReportData, stamp: PrintStamp): DocPage {
  const { project } = data
  const settings = settingsOf(data)
  const snapshot = data.confirmed?.version.settingsSnapshot ?? null
  const budgetAmount = snapshot ? snapshot.budgetAmount : project.budgetAmount
  const estimatedPrice = snapshot ? snapshot.estimatedPrice : project.estimatedPrice

  const overview = [
    { label: '사업번호', value: project.code },
    { label: '사업명', value: project.name },
    { label: '발주부서', value: orDash(data.departmentName) },
    { label: '사업예산', value: moneyText(budgetAmount) },
    { label: '추정가격', value: moneyText(estimatedPrice) },
    { label: '평가 일시', value: formatDateTime(project.evalAt, '미정') },
    { label: '평가 장소', value: orDash(project.evalPlace) },
  ]
  if ((project.description ?? '').trim() !== '') overview.push({ label: '사업 개요', value: (project.description ?? '').trim() })

  const criteriaSummary = [
    { label: '총점', value: `${formatNumber(settings.totalScore)}점` },
    { label: '정성 문항 입력 방식', value: scoringMethodText(data) },
    { label: '최고·최저점 제외', value: trimText(data) },
    { label: '소수점 처리', value: `소수 ${settings.decimalPlaces}자리, ${LABELS.roundingMode[settings.roundingMode]}` },
    { label: '동점 처리 기준', value: LABELS.tieBreakRule[settings.tieBreakRule] },
    {
      label: '협상적격 기준',
      value:
        settings.negotiationThresholdRate === null
          ? '기준 없음(모든 업체 적격)'
          : `기술 배점의 ${formatNumber(settings.negotiationThresholdRate)}% 이상`,
    },
  ]
  if (gradeLeaves(data).length > 0) {
    const grades = sortedGrades(data)
    criteriaSummary.push({
      label: '평가등급',
      // 점수로 입력한 사업에서는 비율을 계산에 쓰지 않으므로 적지 않는다.
      value:
        settings.gradeInputMode === 'RATIO'
          ? `${LABELS.gradeInputMode.RATIO}: ${grades.map((grade) => `${grade.label} ${formatNumber(grade.ratio)}%`).join(', ')}`
          : `${LABELS.gradeInputMode.SCORE}: ${grades.map((grade) => grade.label).join(', ')} (문항별 점수는 아래 표)`,
    })
  }

  const blocks: DocBlock[] = [
    { type: 'heading', text: '1. 사업 개요' },
    { type: 'keyValues', items: overview },
    {
      type: 'table',
      table: {
        caption: '참가업체',
        columns: [{ header: '평가 순서', align: 'center' }, { header: '업체' }, { header: '참여 여부', align: 'center' }],
        rows: [...data.vendors]
          .sort((a, b) => a.orderNo - b.orderNo)
          .map((vendor) => ({ cells: [String(vendor.orderNo), vendor.vendorName, LABELS.participationStatus[vendor.status]] })),
        emptyText: '참가업체가 없습니다.',
      },
    },
    { type: 'heading', text: '2. 평가위원 명단' },
    {
      type: 'table',
      table: {
        columns: [
          { header: '번호', align: 'center' },
          { header: '성명' },
          { header: '구분', align: 'center' },
          { header: '소속' },
          { header: '참여 여부', align: 'center' },
        ],
        rows: data.evaluators.map((evaluator, index) => ({
          cells: [
            String(index + 1),
            evaluator.name,
            evaluator.evaluatorType ? LABELS.evaluatorType[evaluator.evaluatorType] : '-',
            orDash(evaluator.affiliation),
            LABELS.participationStatus[evaluator.status],
          ],
        })),
        notes: [`집계에 들어간 위원: ${data.aggregate.evaluatorCount}명`],
        emptyText: '배정된 평가위원이 없습니다.',
      },
    },
    { type: 'heading', text: '3. 평가기준 요약' },
    { type: 'keyValues', items: criteriaSummary },
    { type: 'table', table: buildCriteriaTable(data) },
    { type: 'heading', text: '4. 집계 결과' },
    { type: 'table', table: buildTallyTable(data) },
    { type: 'table', table: buildCriterionAverageTable(data) },
    { type: 'heading', text: '5. 종합점수, 순위, 협상적격' },
    { type: 'table', table: buildRankingTable(data) },
    { type: 'heading', text: '6. 가격평가' },
    ...priceBlocks(data),
    ...confirmBlocks(data, '7. 확정 정보'),
  ]

  return {
    sheetName: '결과보고서',
    title: REPORT_TITLES.RESULT_REPORT,
    unconfirmedNote: unconfirmedNoteOf(data),
    blocks,
    footer: footerText(stamp),
  }
}
