/**
 * A-04 평가기준 화면의 편집 모델. 화면(React)과 분리된 순수 함수만 둔다.
 * - 평가항목은 평가부문(상위)과 세부항목(하위)의 2단이다. 세부항목의 유형은 평가부문을 따른다.
 * - 부문에 세부항목이 없으면 부문 자체가 점수를 매기는 항목이다(예: 가격평가 20점).
 */
import type { CriterionInput, GradeLevelInput } from '../../api'
import type { Criterion, EvalType, GradeLevel, Id, ProjectSettings } from '../../domain/types'

export interface DraftChild {
  /** 화면에서만 쓰는 열쇠(행 식별) */
  key: string
  id?: Id
  name: string
  description: string
  maxScore: number | null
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
  scoringMethod: ProjectSettings['scoringMethod']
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

export function toDraftGroups(criteria: Criterion[]): DraftGroup[] {
  const inOrder = (a: Criterion, b: Criterion): number => a.sortOrder - b.sortOrder || a.id - b.id
  const roots = criteria.filter((row) => row.parentId === null).sort(inOrder)
  return roots.map((root) => ({
    key: `c-${root.id}`,
    id: root.id,
    evalType: root.evalType,
    name: root.name,
    description: root.description ?? '',
    maxScore: root.maxScore,
    children: criteria
      .filter((row) => row.parentId === root.id)
      .sort(inOrder)
      .map((child) => ({
        key: `c-${child.id}`,
        id: child.id,
        name: child.name,
        description: child.description ?? '',
        maxScore: child.maxScore,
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
    }
    if (group.id !== undefined) input.id = group.id
    if (hasChildren) {
      input.children = group.children.map((child) => {
        const item: Omit<CriterionInput, 'children'> = {
          evalType: group.evalType,
          name: child.name.trim(),
          description: blankToNull(child.description),
          maxScore: child.maxScore,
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

function decimalsOf(value: number): number {
  const text = String(value)
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

export interface RowErrors {
  name?: string
  maxScore?: string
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
    if (errors.name !== undefined || errors.maxScore !== undefined) rows.set(key, errors)
  }

  for (const group of groups) {
    const errors: RowErrors = {}
    if (group.name.trim() === '') errors.name = '평가부문 이름을 입력하세요.'
    if (group.children.length === 0) errors.maxScore = checkScore(group.maxScore)
    put(group.key, errors)
    for (const child of group.children) {
      const childErrors: RowErrors = {}
      if (child.name.trim() === '') childErrors.name = '항목명을 입력하세요.'
      childErrors.maxScore = checkScore(child.maxScore)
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

export function toGradeInputs(grades: DraftGrade[]): GradeLevelInput[] {
  return grades.map((grade) => {
    const input: GradeLevelInput = { label: grade.label.trim(), ratio: grade.ratio ?? 0 }
    if (grade.id !== undefined) input.id = grade.id
    return input
  })
}

export interface GradeErrors {
  label?: string
  ratio?: string
}

export function validateGrades(grades: DraftGrade[]): { rows: Map<string, GradeErrors>; ok: boolean } {
  const rows = new Map<string, GradeErrors>()
  const seen = new Set<string>()
  for (const grade of grades) {
    const errors: GradeErrors = {}
    const label = grade.label.trim()
    if (label === '') errors.label = '등급명을 입력하세요.'
    else if (seen.has(label)) errors.label = '등급명이 겹칩니다. 서로 다른 이름을 입력하세요.'
    seen.add(label)
    if (grade.ratio === null || !Number.isFinite(grade.ratio) || grade.ratio < 0 || grade.ratio > 100) {
      errors.ratio = '비율을 0 이상 100 이하로 입력하세요.'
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
// 집계 방식
// ---------------------------------------------------------------------------

export function toSettingsDraft(settings: ProjectSettings): SettingsDraft {
  return {
    totalScore: settings.totalScore,
    scoringMethod: settings.scoringMethod,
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
