/**
 * 점수 집계. 규칙은 docs/02-process.md 2.4.
 * React, 브라우저 API에 의존하지 않는 순수 함수다. 계산은 decimal.js로 한다.
 *
 * 이 파일의 export 이름과 시그니처는 화면과 mock 구현이 함께 쓰는 계약이다.
 * 구현을 채울 때 시그니처를 바꾸지 않는다(필드를 더하는 것은 괜찮다).
 */

import { D, roundDecimal, sumDec, ZERO } from './formula/decimal'
import type { Dec } from './formula/decimal'
import { computePriceScores } from './priceFormula'
import type {
  AggregateResult,
  Criterion,
  CriterionAverage,
  EvaluatorTotal,
  GradeInputMode,
  GradeLevel,
  Id,
  PriceCalcTrace,
  ProjectSettings,
  RoundingMode,
  VendorAggregate,
} from './types'

/** 최고·최저 제외를 적용하는 데 필요한 평가표 수. 이보다 적으면 제외하지 않고 평균한다. */
const MIN_SHEETS_FOR_TRIM = 3

/** 사업 설정의 자릿수와 방식으로 값을 맞춘다. ROUND는 5에서 올림, FLOOR는 0 쪽, CEIL은 0에서 먼 쪽. */
export function roundScore(value: number | string, decimalPlaces: number, mode: RoundingMode): number {
  return roundDecimal(new D(typeof value === 'number' ? String(value) : value), decimalPlaces, mode).toNumber()
}

/** 등급 방식의 항목 점수 = 배점 × 등급 비율(%) ÷ 100. 자릿수를 맞추지 않는다. */
export function gradeToScore(maxScore: number, ratio: number): number {
  return new D(String(maxScore)).times(String(ratio)).div(100).toNumber()
}

/**
 * 이 문항에서 이 등급을 골랐을 때의 점수. 등급 점수는 화면과 서버가 모두 이 함수로만 구한다.
 * RATIO: 배점 × 등급 비율. SCORE: 문항에 적어 둔 등급별 점수. 정할 수 없으면 null.
 */
export function gradeScoreOf(
  criterion: Pick<Criterion, 'maxScore' | 'gradeScores'>,
  grade: Pick<GradeLevel, 'id' | 'ratio'>,
  mode: GradeInputMode,
): number | null {
  if (mode === 'SCORE') return criterion.gradeScores?.find((entry) => entry.gradeLevelId === grade.id)?.score ?? null
  return criterion.maxScore === null ? null : gradeToScore(criterion.maxScore, grade.ratio)
}

/** 부동소수 오차 없이 점수를 더한다. */
export function sumScores(values: number[]): number {
  return sumDec(values.map((value) => new D(String(value)))).toNumber()
}

/**
 * 직접 입력한 가격점수(MANUAL)를 사업의 자릿수로 맞춘다.
 * 비어 있거나 0점 미만·배점 초과면 점수를 내지 않고 이유를 돌려준다(그 상태로는 확정할 수 없다).
 */
export function manualPriceScoreOf(
  score: number | null,
  priceMax: number,
  settings: Pick<ProjectSettings, 'decimalPlaces' | 'roundingMode'>,
): { score: number | null; error: string | null } {
  if (score === null || score === undefined) {
    return { score: null, error: '가격점수가 입력되지 않았습니다. 가격점수와 산정 근거를 입력하세요.' }
  }
  const rounded = Number.isFinite(score) ? roundScore(score, settings.decimalPlaces, settings.roundingMode) : Number.NaN
  if (!(score >= 0 && score <= priceMax && rounded <= priceMax)) {
    const shown = score > priceMax || !(score >= 0) ? score : rounded
    return { score: null, error: `직접 입력한 가격점수 ${shown}점이 0점 이상 ${priceMax}점 이하의 범위를 벗어납니다. 가격점수를 다시 입력하세요.` }
  }
  return { score: rounded, error: null }
}

/** 하위 항목이 없는 항목(점수를 매기는 항목)만 고른다. sortOrder 순(상위의 순서, 그 안에서 하위의 순서). */
export function leafCriteria(criteria: Criterion[]): Criterion[] {
  const ids = new Set(criteria.map((criterion) => criterion.id))
  const children = new Map<Id, Criterion[]>()
  const roots: Criterion[] = []
  for (const criterion of criteria) {
    // 상위가 목록에 없는 항목은 최상위로 본다.
    if (criterion.parentId === null || !ids.has(criterion.parentId) || criterion.parentId === criterion.id) {
      roots.push(criterion)
      continue
    }
    const siblings = children.get(criterion.parentId)
    if (siblings) siblings.push(criterion)
    else children.set(criterion.parentId, [criterion])
  }

  const inOrder = (a: Criterion, b: Criterion): number => a.sortOrder - b.sortOrder || a.id - b.id
  const leaves: Criterion[] = []
  const visited = new Set<Id>()
  const visit = (criterion: Criterion): void => {
    if (visited.has(criterion.id)) return
    visited.add(criterion.id)
    const kids = children.get(criterion.id)
    if (!kids || kids.length === 0) {
      leaves.push(criterion)
      return
    }
    for (const kid of [...kids].sort(inOrder)) visit(kid)
  }
  for (const root of [...roots].sort(inOrder)) visit(root)
  return leaves
}

function maxScoreOf(criterion: Criterion): Dec {
  return criterion.maxScore === null ? ZERO : new D(String(criterion.maxScore))
}

/** 유형별 최하위 배점 합계 */
export function criteriaTotals(criteria: Criterion[]): { qual: number; quant: number; price: number; all: number } {
  let qual: Dec = ZERO
  let quant: Dec = ZERO
  let price: Dec = ZERO
  for (const criterion of leafCriteria(criteria)) {
    const max = maxScoreOf(criterion)
    if (criterion.evalType === 'QUAL') qual = qual.plus(max)
    else if (criterion.evalType === 'QUANT') quant = quant.plus(max)
    else price = price.plus(max)
  }
  return {
    qual: qual.toNumber(),
    quant: quant.toNumber(),
    price: price.toNumber(),
    all: qual.plus(quant).plus(price).toNumber(),
  }
}

/** 제출된 평가표 한 장(위원 1명 × 업체 1곳)의 정성 점수 */
export interface SubmittedSheet {
  projectEvaluatorId: Id
  evaluatorName: string
  projectVendorId: Id
  scores: { criterionId: Id; score: number }[]
}

export interface AggregateInput {
  settings: ProjectSettings
  estimatedPrice: number | null
  budgetAmount: number | null
  /** 사업의 평가항목 전체(상위 포함) */
  criteria: Criterion[]
  gradeLevels: GradeLevel[]
  /** 유효(제외되지 않은) 업체만 */
  vendors: {
    projectVendorId: Id
    vendorId: Id
    vendorName: string
    orderNo: number
    bidPrice: number | null
    manualPriceScore: number | null
  }[]
  /**
   * 집계에 넣을 평가표. 호출하는 쪽이 "제외되지 않은 위원의 SUBMITTED 상태 평가"만 골라 넣는다.
   * 업체마다 들어온 평가표의 위원 수가 다를 수 있다(재평가 중인 평가는 빠진다).
   */
  sheets: SubmittedSheet[]
  quantScores: { projectVendorId: Id; criterionId: Id; score: number }[]
}

/** 여러 값에서 최고 1개와 최저 1개를 고른다. 같은 값이 여럿이면 위원 번호가 가장 작은 쪽을 고른다. */
function pickHighLow(entries: { evaluatorId: Id; value: Dec }[]): { high: Id; low: Id } {
  let high = entries[0]
  for (const entry of entries) {
    const order = entry.value.cmp(high.value)
    if (order > 0 || (order === 0 && entry.evaluatorId < high.evaluatorId)) high = entry
  }
  const rest = entries.filter((entry) => entry !== high)
  let low = rest[0]
  for (const entry of rest) {
    const order = entry.value.cmp(low.value)
    if (order < 0 || (order === 0 && entry.evaluatorId < low.evaluatorId)) low = entry
  }
  return { high: high.evaluatorId, low: low.evaluatorId }
}

interface QualResult {
  evaluatorTotals: EvaluatorTotal[]
  criterionAverages: CriterionAverage[]
  /** 항목별 평균(자릿수 처리 전). 동점 비교에 쓴다. */
  itemAverages: Map<Id, Dec>
  /** 정성점수(자릿수 처리 전) */
  raw: Dec
  sheetCount: number
  trimmed: boolean
}

/** 업체 한 곳의 정성점수를 trim_mode에 따라 계산한다. */
function aggregateQual(
  sheets: SubmittedSheet[],
  qualLeaves: Criterion[],
  trimMode: ProjectSettings['trimMode'],
): QualResult {
  const count = sheets.length
  // 평가표마다 항목 점수를 찾기 쉽게 정리한다. 점수가 없는 항목은 0으로 본다.
  const scoreMaps = sheets.map((sheet) => {
    const map = new Map<Id, Dec>()
    for (const entry of sheet.scores) map.set(entry.criterionId, new D(String(entry.score)))
    return map
  })
  const scoreOf = (sheetIndex: number, criterionId: Id): Dec => scoreMaps[sheetIndex].get(criterionId) ?? ZERO
  const totals = sheets.map((_, i) => sumDec(qualLeaves.map((criterion) => scoreOf(i, criterion.id))))

  const canTrim = trimMode !== 'NONE' && count >= MIN_SHEETS_FOR_TRIM
  const itemAverages = new Map<Id, Dec>()
  const criterionAverages: CriterionAverage[] = []
  const trimmedByEvaluator = new Map<Id, 'HIGH' | 'LOW'>()
  let raw: Dec = ZERO
  if (count === 0) {
    for (const criterion of qualLeaves) {
      itemAverages.set(criterion.id, ZERO)
      criterionAverages.push({
        criterionId: criterion.id,
        average: 0,
        trimmedHighEvaluatorId: null,
        trimmedLowEvaluatorId: null,
      })
    }
  } else if (canTrim && trimMode === 'CRITERION') {
    // 항목마다 최고 1개, 최저 1개를 빼고 평균한 뒤 항목 평균을 더한다.
    // 다만 끝자리가 끊긴 평균을 더하면 25/3 × 6 = 50이 49.99…9가 되므로, 정성점수는 남은 점수를
    // 모두 정확히 더한 뒤 한 번만 나누어 구한다. 항목 평균은 표시와 동점 비교에만 쓴다.
    let keptSum: Dec = ZERO
    for (const criterion of qualLeaves) {
      const entries = sheets.map((sheet, i) => ({
        evaluatorId: sheet.projectEvaluatorId,
        value: scoreOf(i, criterion.id),
      }))
      const { high, low } = pickHighLow(entries)
      const kept = entries.filter((entry) => entry.evaluatorId !== high && entry.evaluatorId !== low)
      const sum = sumDec(kept.map((entry) => entry.value))
      const average = sum.div(kept.length)
      keptSum = keptSum.plus(sum)
      itemAverages.set(criterion.id, average)
      criterionAverages.push({
        criterionId: criterion.id,
        average: average.toNumber(),
        trimmedHighEvaluatorId: high,
        trimmedLowEvaluatorId: low,
      })
    }
    // 항목마다 똑같이 2개씩 빼므로 남은 점수의 수는 모든 항목이 같다.
    raw = keptSum.div(count - 2)
  } else {
    // NONE이거나 TOTAL. TOTAL이면 위원 합계가 최고·최저인 위원 1명씩을 빼고 평균한다.
    let keptIndexes = sheets.map((_, i) => i)
    if (canTrim && trimMode === 'TOTAL') {
      const { high, low } = pickHighLow(
        sheets.map((sheet, i) => ({ evaluatorId: sheet.projectEvaluatorId, value: totals[i] })),
      )
      trimmedByEvaluator.set(high, 'HIGH')
      trimmedByEvaluator.set(low, 'LOW')
      keptIndexes = keptIndexes.filter((i) => !trimmedByEvaluator.has(sheets[i].projectEvaluatorId))
    }
    raw = sumDec(keptIndexes.map((i) => totals[i])).div(keptIndexes.length)
    // 항목별 평균도 남은 위원으로 구한다. 항목별 평균을 더하면 정성점수(자릿수 처리 전)가 된다.
    for (const criterion of qualLeaves) {
      const average = sumDec(keptIndexes.map((i) => scoreOf(i, criterion.id))).div(keptIndexes.length)
      itemAverages.set(criterion.id, average)
      criterionAverages.push({
        criterionId: criterion.id,
        average: average.toNumber(),
        trimmedHighEvaluatorId: null,
        trimmedLowEvaluatorId: null,
      })
    }
  }

  const evaluatorTotals: EvaluatorTotal[] = sheets.map((sheet, i) => ({
    projectEvaluatorId: sheet.projectEvaluatorId,
    evaluatorName: sheet.evaluatorName,
    total: totals[i].toNumber(),
    trimmed: trimmedByEvaluator.get(sheet.projectEvaluatorId) ?? null,
  }))

  return { evaluatorTotals, criterionAverages, itemAverages, raw, sheetCount: count, trimmed: canTrim && count > 0 }
}

/** 순위를 매길 때 견주는 값 */
interface RankKey {
  total: Dec
  tech: Dec
  /** 배점이 큰 기술 항목부터의 항목 점수(정성은 위원 평균, 정량은 입력 점수) */
  items: Dec[]
}

/** a가 앞서면 음수, b가 앞서면 양수, 가릴 수 없으면 0 */
function compareRank(a: RankKey, b: RankKey, rule: ProjectSettings['tieBreakRule']): number {
  const byTotal = b.total.cmp(a.total)
  if (byTotal !== 0) return byTotal
  if (rule !== 'TECH_SCORE') return 0
  const byTech = b.tech.cmp(a.tech)
  if (byTech !== 0) return byTech
  for (let i = 0; i < a.items.length; i += 1) {
    const byItem = b.items[i].cmp(a.items[i])
    if (byItem !== 0) return byItem
  }
  return 0
}

/**
 * 업체별 정성·정량·가격·종합점수, 순위, 협상적격, 협상순위를 계산한다.
 * - 평가표가 하나도 없는 업체의 정성점수는 0으로 두고 notices에 알린다.
 * - evaluatorCount는 모든 유효 업체에 평가표가 들어온 위원의 수다.
 * - 가격 항목이 없으면 priceScore는 0, 가격점수를 계산할 수 없으면 null이고 totalScore와 rank도 null이다.
 */
export function aggregate(input: AggregateInput): AggregateResult {
  const { settings, vendors } = input
  const leaves = leafCriteria(input.criteria)
  const qualLeaves = leaves.filter((criterion) => criterion.evalType === 'QUAL')
  const quantLeaves = leaves.filter((criterion) => criterion.evalType === 'QUANT')
  const priceLeaves = leaves.filter((criterion) => criterion.evalType === 'PRICE')
  const totals = criteriaTotals(input.criteria)
  const techMax = new D(String(totals.qual)).plus(String(totals.quant))
  const notices: string[] = []

  // 평가표를 업체별로 나눈다. 유효 업체가 아닌 업체의 평가표는 쓰지 않는다.
  // 같은 위원의 평가표가 두 장 들어오면 뒤의 것을 쓴다.
  const vendorIds = new Set(vendors.map((vendor) => vendor.projectVendorId))
  const sheetsByVendor = new Map<Id, SubmittedSheet[]>()
  for (const sheet of input.sheets) {
    if (!vendorIds.has(sheet.projectVendorId)) continue
    const list = sheetsByVendor.get(sheet.projectVendorId) ?? []
    const existing = list.findIndex((other) => other.projectEvaluatorId === sheet.projectEvaluatorId)
    if (existing >= 0) list[existing] = sheet
    else list.push(sheet)
    sheetsByVendor.set(sheet.projectVendorId, list)
  }

  // 모든 유효 업체에 평가표가 들어온 위원의 수
  const sheetCountByEvaluator = new Map<Id, number>()
  for (const list of sheetsByVendor.values()) {
    for (const sheet of list) {
      sheetCountByEvaluator.set(sheet.projectEvaluatorId, (sheetCountByEvaluator.get(sheet.projectEvaluatorId) ?? 0) + 1)
    }
  }
  let evaluatorCount = 0
  for (const count of sheetCountByEvaluator.values()) {
    if (vendors.length > 0 && count === vendors.length) evaluatorCount += 1
  }

  // 가격점수
  const priceByVendor = new Map<Id, { score: number | null; error: string | null; trace: PriceCalcTrace | null }>()
  if (priceLeaves.length === 0) {
    for (const vendor of vendors) priceByVendor.set(vendor.projectVendorId, { score: 0, error: null, trace: null })
  } else if (settings.priceFormula === null) {
    for (const vendor of vendors) {
      priceByVendor.set(vendor.projectVendorId, {
        score: null,
        error: '가격 산식이 정해지지 않았습니다. 평가기준에서 가격 산식을 저장하세요.',
        trace: null,
      })
    }
  } else if (settings.priceFormula.mode === 'MANUAL') {
    for (const vendor of vendors) {
      priceByVendor.set(vendor.projectVendorId, {
        ...manualPriceScoreOf(vendor.manualPriceScore, totals.price, settings),
        trace: null,
      })
    }
  } else {
    const results = computePriceScores(settings.priceFormula, {
      maxScore: totals.price,
      estimatedPrice: input.estimatedPrice,
      budgetAmount: input.budgetAmount,
      bids: vendors.map((vendor) => ({
        key: vendor.projectVendorId,
        label: vendor.vendorName,
        bidPrice: vendor.bidPrice,
      })),
      decimalPlaces: settings.decimalPlaces,
      roundingMode: settings.roundingMode,
    })
    for (const result of results) {
      priceByVendor.set(result.key, {
        score: result.score,
        error: result.score === null ? (result.error ?? '가격점수를 계산할 수 없습니다.') : null,
        // 계산 불가면 계산 과정을 싣지 않는다.
        trace: result.score === null ? null : result.trace,
      })
    }
  }

  // 업체별 부문 점수
  const untrimmed: { name: string; count: number }[] = []
  let trimApplied = false
  const rankKeys = new Map<Id, RankKey>()
  const techByVendor = new Map<Id, Dec>()
  // 동점일 때 견줄 항목: 기술(정성·정량) 최하위 항목을 배점이 큰 순으로. 배점이 같으면 평가기준의 순서대로.
  const tieItems = [...qualLeaves, ...quantLeaves]
    .map((criterion, order) => ({ criterion, order }))
    .sort((a, b) => maxScoreOf(b.criterion).cmp(maxScoreOf(a.criterion)) || a.order - b.order)
    .map((entry) => entry.criterion)

  const rows: VendorAggregate[] = vendors.map((vendor) => {
    const sheets = sheetsByVendor.get(vendor.projectVendorId) ?? []
    const qual = aggregateQual(sheets, qualLeaves, settings.trimMode)
    if (qual.sheetCount === 0) {
      notices.push(`${vendor.vendorName}: 제출된 평가표가 없어 정성점수를 0점으로 표시했습니다.`)
    } else if (qual.trimmed) {
      trimApplied = true
    } else if (settings.trimMode !== 'NONE') {
      untrimmed.push({ name: vendor.vendorName, count: qual.sheetCount })
    }

    // 정성점수는 여기서 한 번만 자릿수를 맞춘다. 그 전의 평균은 맞추지 않는다.
    const qualScore = roundDecimal(qual.raw, settings.decimalPlaces, settings.roundingMode)

    const quantValues = new Map<Id, Dec>()
    for (const entry of input.quantScores) {
      if (entry.projectVendorId === vendor.projectVendorId) {
        quantValues.set(entry.criterionId, new D(String(entry.score)))
      }
    }
    const quantScore = sumDec(quantLeaves.map((criterion) => quantValues.get(criterion.id) ?? ZERO))
    const quantMissing = quantLeaves.some((criterion) => !quantValues.has(criterion.id))

    const techScore = qualScore.plus(quantScore)
    techByVendor.set(vendor.projectVendorId, techScore)

    const price = priceByVendor.get(vendor.projectVendorId) ?? {
      score: null,
      error: '가격점수를 계산할 수 없습니다.',
      trace: null,
    }
    const totalScore = price.score === null ? null : techScore.plus(String(price.score))
    if (totalScore !== null) {
      rankKeys.set(vendor.projectVendorId, {
        total: totalScore,
        tech: techScore,
        items: tieItems.map((criterion) =>
          criterion.evalType === 'QUAL'
            ? (qual.itemAverages.get(criterion.id) ?? ZERO)
            : (quantValues.get(criterion.id) ?? ZERO),
        ),
      })
    }

    return {
      projectVendorId: vendor.projectVendorId,
      vendorId: vendor.vendorId,
      vendorName: vendor.vendorName,
      orderNo: vendor.orderNo,
      evaluatorTotals: qual.evaluatorTotals,
      criterionAverages: qual.criterionAverages,
      qualScore: qualScore.toNumber(),
      quantScore: quantScore.toNumber(),
      quantMissing,
      techScore: techScore.toNumber(),
      priceScore: price.score,
      priceError: price.error,
      priceTrace: price.trace,
      totalScore: totalScore === null ? null : totalScore.toNumber(),
      rank: null,
      tied: false,
      isNegotiationEligible: false,
      negotiationRank: null,
    }
  })

  // 순위: 앞선 업체 수 + 1. 동순위 다음 순위는 건너뛴다(1, 1, 3).
  const threshold =
    settings.negotiationThresholdRate === null || settings.negotiationThresholdRate === undefined
      ? null
      : techMax.times(String(settings.negotiationThresholdRate)).div(100)
  for (const row of rows) {
    const tech = techByVendor.get(row.projectVendorId) ?? ZERO
    row.isNegotiationEligible = threshold === null || tech.gte(threshold)
  }
  for (const row of rows) {
    const mine = rankKeys.get(row.projectVendorId)
    if (mine === undefined) continue
    let ahead = 0
    let aheadEligible = 0
    let tied = false
    for (const other of rows) {
      if (other === row) continue
      const theirs = rankKeys.get(other.projectVendorId)
      if (theirs === undefined) continue
      const order = compareRank(mine, theirs, settings.tieBreakRule)
      if (order > 0) {
        ahead += 1
        if (other.isNegotiationEligible) aheadEligible += 1
      } else if (order === 0) {
        tied = true
      }
    }
    row.rank = ahead + 1
    row.tied = tied
    row.negotiationRank = row.isNegotiationEligible ? aheadEligible + 1 : null
  }

  // 최고·최저 제외를 적용하지 못한 업체를 알린다.
  if (untrimmed.length > 0) {
    const sameCount = untrimmed.every((entry) => entry.count === untrimmed[0].count)
    if (!trimApplied && sameCount && untrimmed.length === vendors.length) {
      notices.push(
        `제출된 평가표가 업체마다 ${untrimmed[0].count}장이어서 최고·최저점을 제외하지 않고 평균했습니다. 제외는 평가표가 ${MIN_SHEETS_FOR_TRIM}장 이상일 때 적용합니다.`,
      )
    } else {
      for (const entry of untrimmed) {
        notices.push(
          `${entry.name}: 제출된 평가표가 ${entry.count}장이어서 최고·최저점을 제외하지 않고 평균했습니다. 제외는 평가표가 ${MIN_SHEETS_FOR_TRIM}장 이상일 때 적용합니다.`,
        )
      }
    }
  }

  return {
    vendors: rows,
    evaluatorCount,
    qualMax: totals.qual,
    quantMax: totals.quant,
    techMax: techMax.toNumber(),
    priceMax: totals.price,
    trimApplied,
    notices,
  }
}
