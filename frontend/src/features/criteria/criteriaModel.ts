/**
 * A-04 평가기준 화면의 편집 모델. 화면(React)과 분리된 순수 함수만 둔다.
 * - 평가항목은 평가부문(상위)과 세부항목(하위)의 2단이다. 세부항목의 유형은 평가부문을 따른다.
 * - 부문에 세부항목이 없으면 부문 자체가 점수를 매기는 항목이다(예: 가격평가 20점).
 * - 정성 문항마다 입력 방식(등급 선택, 점수 직접 입력)을 정하고, 등급 선택 문항은 평가등급의 점수를 쓴다.
 */
import type { CriterionInput, GradeLevelInput, GradeSettingsInput } from '../../api'
import { gradeToScore, leafCriteria, roundScore } from '../../domain/scoring'
import type { Criterion, EvalType, GradeInputMode, GradeLevel, Id, ProjectSettings, ScoringMethod } from '../../domain/types'

export interface DraftChild {
  /** 화면에서만 쓰는 열쇠(행 식별) */
  key: string
  id?: Id
  name: string
  description: string
  maxScore: number | null
  /** 정성 문항의 입력 방식. 점수를 매기는 정성 문항이 아닌 행에도 값은 있지만 저장할 때 비운다. null이면 아직 정하지 않음 */
  scoringMethod: ScoringMethod | null
}

export interface DraftGroup extends DraftChild {
  evalType: EvalType
  children: DraftChild[]
}

export interface DraftGrade {
  key: string
  id?: Id
  label: string
  ratio: number | null
}

/** 집계 방식 편집값. 입력 중에는 숫자 칸이 비어 있을 수 있다. */
export interface SettingsDraft {
  totalScore: number | null
  commentRequired: boolean
  trimMode: ProjectSettings['trimMode']
  decimalPlaces: number
  roundingMode: ProjectSettings['roundingMode']
  tieBreakRule: ProjectSettings['tieBreakRule']
  negotiationThresholdRate: number | null
}

export interface TypeTotals {
  qual: number
  quant: number
  price: number
  all: number
}

let keySeq = 0
/** 새 행의 열쇠. 저장된 행의 열쇠(c-1, g-1)와 겹치지 않는다. */
export function newKey(): string {
  keySeq += 1
  return `new-${keySeq}`
}

// ---------------------------------------------------------------------------
// 평가항목
// ---------------------------------------------------------------------------

/** 새 정성 문항의 입력 방식 */
export const DEFAULT_SCORING_METHOD: ScoringMethod = 'GRADE'

export function toDraftGroups(criteria: Criterion[]): DraftGroup[] {
  const methodOf = (row: Criterion, isLeaf: boolean): ScoringMethod | null =>
    row.scoringMethod ?? (isLeaf && row.evalType === 'QUAL' ? null : DEFAULT_SCORING_METHOD)
  const inOrder = (a: Criterion, b: Criterion): number => a.sortOrder - b.sortOrder || a.id - b.id
  const roots = criteria.filter((row) => row.parentId === null).sort(inOrder)
  return roots.map((root) => ({
    key: `c-${root.id}`,
    id: root.id,
    evalType: root.evalType,
    name: root.name,
    description: root.description ?? '',
    maxScore: root.maxScore,
    scoringMethod: methodOf(root, !criteria.some((row) => row.parentId === root.id)),
    children: criteria
      .filter((row) => row.parentId === root.id)
      .sort(inOrder)
      .map((child) => ({
        key: `c-${child.id}`,
        id: child.id,
        name: child.name,
        description: child.description ?? '',
        maxScore: child.maxScore,
        scoringMethod: methodOf(child, true),
      })),
  }))
}

function blankToNull(text: string): string | null {
  const trimmed = text.trim()
  return trimmed === '' ? null : trimmed
}

export function toCriterionInputs(groups: DraftGroup[]): CriterionInput[] {
  return groups.map((group) => {
    const hasChildren = group.children.length > 0
    const input: CriterionInput = {
      evalType: group.evalType,
      name: group.name.trim(),
      description: blankToNull(group.description),
      maxScore: hasChildren ? null : group.maxScore,
      scoringMethod: !hasChildren && group.evalType === 'QUAL' ? group.scoringMethod : null,
    }
    if (group.id !== undefined) input.id = group.id
    if (hasChildren) {
      input.children = group.children.map((child) => {
        const item: Omit<CriterionInput, 'children'> = {
          evalType: group.evalType,
          name: child.name.trim(),
          description: blankToNull(child.description),
          maxScore: child.maxScore,
          scoringMethod: group.evalType === 'QUAL' ? child.scoringMethod : null,
        }
        if (child.id !== undefined) item.id = child.id
        return item
      })
    }
    return input
  })
}

/** 배점은 소수 둘째 자리까지이므로 100배 한 정수로 더해 부동소수 오차를 피한다. */
function sumScores(values: (number | null)[]): number {
  let cents = 0
  for (const value of values) {
    if (value !== null && Number.isFinite(value)) cents += Math.round(value * 100)
  }
  return cents / 100
}

/** 부문의 배점. 세부항목이 있으면 그 합계, 없으면 부문에 직접 적은 배점 */
export function groupScore(group: DraftGroup): number {
  return group.children.length > 0 ? sumScores(group.children.map((child) => child.maxScore)) : sumScores([group.maxScore])
}

export function draftTotals(groups: DraftGroup[]): TypeTotals {
  const of = (type: EvalType): number =>
    sumScores(groups.filter((group) => group.evalType === type).map((group) => groupScore(group)))
  const qual = of('QUAL')
  const quant = of('QUANT')
  const price = of('PRICE')
  return { qual, quant, price, all: sumScores([qual, quant, price]) }
}

/** 점수를 매기는 가격 항목의 수(한 사업에 1개만 둘 수 있다) */
export function priceLeafCount(groups: DraftGroup[]): number {
  return groups
    .filter((group) => group.evalType === 'PRICE')
    .reduce((count, group) => count + Math.max(1, group.children.length), 0)
}

/** 점수를 매기는 정성 문항(세부항목, 세부항목이 없으면 부문 자체) */
function qualLeaves(groups: DraftGroup[]): DraftChild[] {
  return groups
    .filter((group) => group.evalType === 'QUAL')
    .flatMap((group) => (group.children.length > 0 ? group.children : [group]))
}

export function methodCounts(groups: DraftGroup[]): { all: number; grade: number; direct: number } {
  const leaves = qualLeaves(groups)
  return {
    all: leaves.length,
    grade: leaves.filter((leaf) => leaf.scoringMethod === 'GRADE').length,
    direct: leaves.filter((leaf) => leaf.scoringMethod === 'DIRECT').length,
  }
}

/** 정성 문항의 입력 방식을 한 번에 바꾼다. 정량·가격 항목은 그대로 둔다. */
export function setAllMethods(groups: DraftGroup[], scoringMethod: ScoringMethod): DraftGroup[] {
  return groups.map((group) => {
    if (group.evalType !== 'QUAL') return group
    if (group.children.length === 0) return { ...group, scoringMethod }
    return { ...group, children: group.children.map((child) => ({ ...child, scoringMethod })) }
  })
}

/** 저장하면 등급별 점수가 지워지는 문항의 이름(입력 방식을 바꿨거나 배점을 점수보다 낮춘 문항). 서버의 saveCriteria와 같은 기준이다. */
export function clearedGradeScoreNames(criteria: Criterion[], groups: DraftGroup[]): string[] {
  const leaves = qualLeaves(groups)
  return criteria.flatMap((row) => {
    if (row.gradeScores === null) return []
    const leaf = leaves.find((item) => item.id === row.id)
    // 없앤 문항은 점수가 지워지는 것이 당연하므로 알리지 않는다.
    if (leaf === undefined) return []
    const kept = leaf.scoringMethod === 'GRADE' && row.gradeScores.every((entry) => entry.score <= (leaf.maxScore ?? 0))
    return kept ? [] : [leaf.name.trim() === '' ? row.name : leaf.name.trim()]
  })
}

/** 저장하지 않은 평가항목 변경 때문에 평가등급 표의 문항이나 배점이 달라지는지 */
export function gradeItemsChanged(saved: DraftGroup[], draft: DraftGroup[]): boolean {
  const signature = (groups: DraftGroup[]): string =>
    JSON.stringify(
      qualLeaves(groups)
        .filter((leaf) => leaf.scoringMethod === 'GRADE')
        .map((leaf) => [leaf.key, leaf.maxScore]),
    )
  return signature(saved) !== signature(draft)
}

export function decimalsOf(value: number): number {
  const text = String(value)
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

export interface RowErrors {
  name?: string
  maxScore?: string
  scoringMethod?: string
}

export interface CriteriaValidation {
  /** 행 열쇠 → 칸별 오류 */
  rows: Map<string, RowErrors>
  /** 행에 붙일 수 없는 오류 */
  general: string[]
  ok: boolean
}

function checkScore(value: number | null): string | undefined {
  if (value === null || !Number.isFinite(value) || value <= 0) return '배점을 0보다 큰 숫자로 입력하세요.'
  if (decimalsOf(value) > 2) return '배점은 소수 둘째 자리까지만 입력하세요.'
  return undefined
}

/** 저장 전 검사. 서버(API)가 같은 내용을 다시 검사한다. */
export function validateCriteria(groups: DraftGroup[]): CriteriaValidation {
  const rows = new Map<string, RowErrors>()
  const general: string[] = []
  const put = (key: string, errors: RowErrors): void => {
    if (errors.name !== undefined || errors.maxScore !== undefined || errors.scoringMethod !== undefined) rows.set(key, errors)
  }

  const needMethod = '입력 방식을 고르세요.'

  for (const group of groups) {
    const errors: RowErrors = {}
    if (group.name.trim() === '') errors.name = '평가부문 이름을 입력하세요.'
    if (group.children.length === 0) {
      errors.maxScore = checkScore(group.maxScore)
      if (group.evalType === 'QUAL' && group.scoringMethod === null) errors.scoringMethod = needMethod
    }
    put(group.key, errors)
    for (const child of group.children) {
      const childErrors: RowErrors = {}
      if (child.name.trim() === '') childErrors.name = '항목명을 입력하세요.'
      childErrors.maxScore = checkScore(child.maxScore)
      if (group.evalType === 'QUAL' && child.scoringMethod === null) childErrors.scoringMethod = needMethod
      put(child.key, childErrors)
    }
  }

  if (priceLeafCount(groups) > 1) {
    general.push('가격평가 항목은 한 사업에 1개만 둘 수 있습니다. 가격 유형의 항목을 하나만 남기세요.')
  }
  return { rows, general, ok: rows.size === 0 && general.length === 0 }
}

/** 목록에서 한 칸 위(-1)나 아래(+1)로 옮긴다. 옮길 수 없으면 그대로 돌려준다. */
export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return list
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

// ---------------------------------------------------------------------------
// 평가등급
// ---------------------------------------------------------------------------

export function toDraftGrades(gradeLevels: GradeLevel[]): DraftGrade[] {
  return [...gradeLevels]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .map((grade) => ({ key: `g-${grade.id}`, id: grade.id, label: grade.label, ratio: grade.ratio }))
}

function isRatio(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100
}

export interface GradeErrors {
  label?: string
  ratio?: string
}

/** 등급명과 비율(범위, 앞 등급보다 높지 않음)을 검사한다. "점수로 입력"이면 비율은 계산에 쓰지 않고 화면에도 없으므로 보지 않는다. */
export function validateGrades(grades: DraftGrade[], mode: GradeInputMode): { rows: Map<string, GradeErrors>; ok: boolean } {
  const rows = new Map<string, GradeErrors>()
  const seen = new Set<string>()
  let previous: { label: string; ratio: number } | null = null
  for (const [index, grade] of grades.entries()) {
    const errors: GradeErrors = {}
    const label = grade.label.trim()
    if (label === '') errors.label = '등급명을 입력하세요.'
    else if (seen.has(label)) errors.label = '등급명이 겹칩니다. 서로 다른 이름을 입력하세요.'
    seen.add(label)
    if (mode === 'RATIO') {
      if (!isRatio(grade.ratio)) errors.ratio = '비율을 0 이상 100 이하로 입력하세요.'
      else {
        if (previous !== null && grade.ratio > previous.ratio) {
          errors.ratio = `앞 등급(${previous.label} ${previous.ratio}%)보다 높습니다.`
        }
        previous = { label: label || `${index + 1}번째`, ratio: grade.ratio }
      }
    }
    if (errors.label !== undefined || errors.ratio !== undefined) rows.set(grade.key, errors)
  }
  return { rows, ok: rows.size === 0 }
}

/** 설계 문서(docs/03-screens.md A-04)의 예시 등급 */
export function exampleGrades(): DraftGrade[] {
  const rows: [string, number][] = [
    ['수', 100],
    ['우', 90],
    ['미', 80],
    ['양', 70],
    ['가', 60],
  ]
  return rows.map(([label, ratio]) => ({ key: newKey(), label, ratio }))
}

// ---------------------------------------------------------------------------
// 등급별 점수표 ("점수로 입력")
// ---------------------------------------------------------------------------

export interface GradeDraft {
  mode: GradeInputMode
  grades: DraftGrade[]
}

/** 점수표의 한 줄: 저장되어 있는 등급 선택 문항 */
export interface GradeTableItem {
  id: Id
  name: string
  /** 평가부문 이름. 문항이 곧 부문이면 null */
  groupName: string | null
  maxScore: number
  /** 저장된 등급별 점수(등급 열쇠 → 점수). 아직 정하지 않았으면 null */
  saved: Record<string, number> | null
}

/** 점수표에서 고친 칸(칸 열쇠 → 값). 고치지 않은 칸은 저장된 점수나 비율로 계산한 값을 보여준다. */
export type ScoreEdits = Record<string, number | null>

export function scoreCellKey(criterionId: Id, gradeKey: string): string {
  return `${criterionId}:${gradeKey}`
}

export function gradeTableItems(criteria: Criterion[]): GradeTableItem[] {
  return leafCriteria(criteria)
    .filter((row) => row.evalType === 'QUAL' && row.scoringMethod === 'GRADE')
    .map((row) => ({
      id: row.id,
      name: row.name,
      groupName: criteria.find((parent) => parent.id === row.parentId)?.name ?? null,
      maxScore: row.maxScore ?? 0,
      saved: row.gradeScores === null ? null : Object.fromEntries(row.gradeScores.map((entry) => [`g-${entry.gradeLevelId}`, entry.score])),
    }))
}

/**
 * 점수표 한 칸의 값: 고친 값 → 저장된 점수 → 비율로 계산한 값(비율 방식에서 바꾸는 중일 때).
 * 저장된 방식이 이미 점수인데 값이 없으면(새 문항, 배점을 낮춘 문항, 새 등급) 다시 정해야 하므로 비워 둔다.
 */
export function scoreCellValue(item: GradeTableItem, grade: DraftGrade, savedMode: GradeInputMode, edits: ScoreEdits): number | null {
  const key = scoreCellKey(item.id, grade.key)
  if (Object.hasOwn(edits, key)) return edits[key]
  if (savedMode === 'SCORE') return item.saved?.[grade.key] ?? null
  return isRatio(grade.ratio) ? roundScore(gradeToScore(item.maxScore, grade.ratio), 2, 'ROUND') : null
}

/** 칸마다의 오류(칸 열쇠 → 문장). 서버의 saveGradeLevels와 같은 기준이다. */
export function validateScoreTable(
  items: GradeTableItem[],
  grades: DraftGrade[],
  savedMode: GradeInputMode,
  edits: ScoreEdits,
): Map<string, string> {
  const errors = new Map<string, string>()
  for (const item of items) {
    let previous: { label: string; score: number } | null = null
    for (const [index, grade] of grades.entries()) {
      const key = scoreCellKey(item.id, grade.key)
      const score = scoreCellValue(item, grade, savedMode, edits)
      if (score === null) errors.set(key, '점수를 입력하세요.')
      else if (score < 0 || score > item.maxScore) errors.set(key, `0점 이상 ${item.maxScore}점 이하로 입력하세요.`)
      else if (decimalsOf(score) > 2) errors.set(key, '소수 둘째 자리까지만 입력하세요.')
      else if (previous !== null && score > previous.score) {
        errors.set(key, `앞 등급(${previous.label} ${previous.score}점)보다 높습니다.`)
      }
      if (score !== null) previous = { label: grade.label.trim() || `${index + 1}번째`, score }
    }
  }
  return errors
}

export function scoreTableDirty(items: GradeTableItem[], grades: DraftGrade[], savedMode: GradeInputMode, edits: ScoreEdits): boolean {
  if (savedMode !== 'SCORE') return false // 방식이 바뀌었으므로 방식 쪽에서 이미 변경으로 본다.
  return items.some((item) =>
    grades.some((grade) => scoreCellValue(item, grade, savedMode, edits) !== (item.saved?.[grade.key] ?? null)),
  )
}

/** 저장된 점수가 바뀐 문항의 고친 칸을 버린다. 다른 구역을 저장해도 나머지 문항에 적던 점수는 남는다. */
export function pruneScoreEdits(
  edits: ScoreEdits,
  before: { mode: GradeInputMode; items: GradeTableItem[] },
  after: { mode: GradeInputMode; items: GradeTableItem[] },
): ScoreEdits {
  if (before.mode !== after.mode) return {}
  const savedOf = (items: GradeTableItem[], id: string): string =>
    JSON.stringify(items.find((item) => String(item.id) === id)?.saved ?? null)
  return Object.fromEntries(
    Object.entries(edits).filter(([key]) => {
      const id = key.slice(0, key.indexOf(':'))
      return savedOf(before.items, id) === savedOf(after.items, id)
    }),
  )
}

/** 평가등급 저장에 보낼 값 */
export function toGradeSettingsInput(
  draft: GradeDraft,
  items: GradeTableItem[],
  savedMode: GradeInputMode,
  edits: ScoreEdits,
): GradeSettingsInput {
  const value = (item: GradeTableItem, grade: DraftGrade): number => scoreCellValue(item, grade, savedMode, edits) ?? 0
  const allMax = sumScores(items.map((item) => item.maxScore))
  /** 점수로 입력할 때 새로 만든 등급에는 비율이 없다. 나중에 비율 방식으로 되돌려도 말이 되게 점수에서 거꾸로 구해 둔다. */
  const ratioOf = (grade: DraftGrade): number => {
    if (isRatio(grade.ratio)) return grade.ratio
    if (draft.mode !== 'SCORE' || allMax <= 0) return 0
    return roundScore((sumScores(items.map((item) => value(item, grade))) / allMax) * 100, 2, 'ROUND')
  }
  return {
    mode: draft.mode,
    levels: draft.grades.map((grade) => {
      const input: GradeLevelInput = { label: grade.label.trim(), ratio: ratioOf(grade) }
      if (grade.id !== undefined) input.id = grade.id
      return input
    }),
    scores:
      draft.mode === 'SCORE'
        ? items.map((item) => ({ criterionId: item.id, scores: draft.grades.map((grade) => value(item, grade)) }))
        : [],
  }
}

// ---------------------------------------------------------------------------
// 집계 방식
// ---------------------------------------------------------------------------

export function toSettingsDraft(settings: ProjectSettings): SettingsDraft {
  return {
    totalScore: settings.totalScore,
    commentRequired: settings.commentRequired,
    trimMode: settings.trimMode,
    decimalPlaces: settings.decimalPlaces,
    roundingMode: settings.roundingMode,
    tieBreakRule: settings.tieBreakRule,
    negotiationThresholdRate: settings.negotiationThresholdRate,
  }
}

export interface SettingsErrors {
  totalScore?: string
  negotiationThresholdRate?: string
}

export function validateSettings(draft: SettingsDraft): SettingsErrors {
  const errors: SettingsErrors = {}
  if (draft.totalScore === null || !Number.isFinite(draft.totalScore) || draft.totalScore <= 0) {
    errors.totalScore = '사업 총점을 0보다 큰 숫자로 입력하세요.'
  }
  const rate = draft.negotiationThresholdRate
  if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
    errors.negotiationThresholdRate = '협상적격 기준은 0 이상 100 이하로 입력하거나 비워 두세요.'
  }
  return errors
}
