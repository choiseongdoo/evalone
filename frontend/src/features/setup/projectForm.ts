/**
 * 사업 기본정보 입력값(A-03, 새 사업 등록)의 모양, 변환, 검사.
 * 화면 입력값(문자열, datetime-local) ↔ API 입력(ProjectBasicInput)을 오간다.
 */
import type { ProjectBasicInput } from '../../api'
import type { Department, Id, Project, ProjectStatus } from '../../domain/types'
import { isoToKstInput, kstInputToIso } from '../../ui'

export interface ProjectFormValue {
  code: string
  name: string
  /** 발주부서. 아직 고르지 않았으면 null */
  departmentId: Id | null
  description: string
  budgetAmount: number | null
  estimatedPrice: number | null
  /** datetime-local 입력값(한국 시간). 비어 있으면 '' */
  evalAtInput: string
  evalPlace: string
}

export type ProjectFormField = keyof ProjectFormValue
export type ProjectFormErrors = Partial<Record<ProjectFormField, string>>

export const EMPTY_PROJECT_FORM: ProjectFormValue = {
  code: '',
  name: '',
  departmentId: null,
  description: '',
  budgetAmount: null,
  estimatedPrice: null,
  evalAtInput: '',
  evalPlace: '',
}

export function formFromProject(project: Project): ProjectFormValue {
  return {
    code: project.code,
    name: project.name,
    departmentId: project.departmentId,
    description: project.description ?? '',
    budgetAmount: project.budgetAmount,
    estimatedPrice: project.estimatedPrice,
    evalAtInput: isoToKstInput(project.evalAt),
    evalPlace: project.evalPlace ?? '',
  }
}

function textOrNull(text: string): string | null {
  const trimmed = text.trim()
  return trimmed === '' ? null : trimmed
}

export function formToInput(form: ProjectFormValue): ProjectBasicInput {
  return {
    code: form.code.trim(),
    name: form.name.trim(),
    // 고르지 않은 채로는 저장하지 않는다(validateProjectForm). 0번 부서는 없으므로 API도 거부한다.
    departmentId: form.departmentId ?? 0,
    description: textOrNull(form.description),
    budgetAmount: form.budgetAmount,
    estimatedPrice: form.estimatedPrice,
    evalAt: kstInputToIso(form.evalAtInput),
    evalPlace: textOrNull(form.evalPlace),
  }
}

/**
 * 저장 전에 화면에서 먼저 보는 검사. 같은 규칙을 API가 다시 검사한다.
 * 새 사업(isNew)은 사업번호를 비워 둘 수 있다. 비워 두면 API가 연번을 매긴다.
 */
export function validateProjectForm(form: ProjectFormValue, { isNew = false }: { isNew?: boolean } = {}): ProjectFormErrors {
  const errors: ProjectFormErrors = {}
  if (!isNew && form.code.trim() === '') errors.code = '사업번호를 입력해 주세요.'
  if (form.name.trim() === '') errors.name = '사업명을 입력해 주세요.'
  if (form.departmentId === null) errors.departmentId = '발주부서를 선택해 주세요.'
  if (form.budgetAmount !== null && form.budgetAmount < 1) {
    errors.budgetAmount = '사업예산은 1원 이상으로 입력해 주세요. 정하지 않았으면 비워 둡니다.'
  }
  if (form.estimatedPrice !== null && form.estimatedPrice < 1) {
    errors.estimatedPrice = '추정가격은 1원 이상으로 입력해 주세요. 정하지 않았으면 비워 둡니다.'
  }
  if (form.evalAtInput.trim() !== '' && kstInputToIso(form.evalAtInput) === null) {
    errors.evalAtInput = '평가 일시가 올바르지 않습니다. 날짜와 시각을 다시 입력해 주세요.'
  }
  return errors
}

/** 저장했을 때 같은 값이 되는지(앞뒤 공백 차이는 같은 것으로 본다) */
export function isSameForm(a: ProjectFormValue, b: ProjectFormValue): boolean {
  const x = formToInput(a)
  const y = formToInput(b)
  return (
    x.code === y.code &&
    x.name === y.name &&
    x.departmentId === y.departmentId &&
    x.description === y.description &&
    x.budgetAmount === y.budgetAmount &&
    x.estimatedPrice === y.estimatedPrice &&
    a.evalAtInput === b.evalAtInput &&
    x.evalPlace === y.evalPlace
  )
}

/** 추정가격이나 사업예산이 달라졌는지(평가중에 바꾸면 가격점수가 달라진다) */
export function moneyChanged(a: ProjectFormValue, b: ProjectFormValue): boolean {
  return a.budgetAmount !== b.budgetAmount || a.estimatedPrice !== b.estimatedPrice
}

/**
 * 사업 상태별 잠금(docs/01-menu.md 1.2 "기본정보").
 * 준비: 전부 수정, 평가중: 평가 일시·장소와 추정가격·사업예산만 수정, 확정: 조회만.
 */
const OPEN_EDITABLE: ProjectFormField[] = ['budgetAmount', 'estimatedPrice', 'evalAtInput', 'evalPlace']

export function isFieldLocked(status: ProjectStatus, field: ProjectFormField): boolean {
  if (status === 'DRAFT') return false
  if (status === 'CONFIRMED') return true
  return !OPEN_EDITABLE.includes(field)
}

export const OPEN_LOCK_HINT = '평가중에는 바꿀 수 없습니다.'

/**
 * 입력란 아래 도움말. 평가중에 잠긴 입력란에는 잠긴 이유를 보여준다.
 * 확정 상태는 전부 잠기므로 입력란마다 적지 않고 화면 위의 안내문 하나로 알린다.
 */
export function fieldHint(status: ProjectStatus, field: ProjectFormField, normal?: string): string | undefined {
  if (!isFieldLocked(status, field)) return normal
  return status === 'OPEN' ? OPEN_LOCK_HINT : undefined
}

/** 발주부서 입력란의 선택지. 사용 중인 부서와, 이미 이 사업에 정해진 부서(사용 중지되었어도 그대로 둘 수 있다) */
export function departmentOptions(departments: Department[], currentId: Id | null): { value: string; label: string }[] {
  return departments
    .filter((row) => row.isActive || row.id === currentId)
    .map((row) => ({ value: String(row.id), label: row.isActive ? row.name : `${row.name} (사용 중지)` }))
}

/**
 * 입력을 고칠 때 쓴다. 이미 표시된 오류 중에서 아직 남아 있는 것만 남긴다
 * (입력 도중에 새 오류를 띄우지는 않는다. 새 오류는 저장을 누를 때 검사한다).
 */
export function remainingErrors(form: ProjectFormValue, shown: ProjectFormErrors, options: { isNew?: boolean } = {}): ProjectFormErrors {
  const current = validateProjectForm(form, options)
  const next: ProjectFormErrors = {}
  for (const key of Object.keys(shown) as ProjectFormField[]) {
    if (current[key] !== undefined) next[key] = current[key]
  }
  return next
}
