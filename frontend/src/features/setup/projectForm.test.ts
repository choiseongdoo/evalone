import { describe, expect, it } from 'vitest'
import type { Project } from '../../domain/types'
import {
  departmentOptions,
  EMPTY_PROJECT_FORM,
  fieldHint,
  formFromProject,
  formToInput,
  isFieldLocked,
  isSameForm,
  moneyChanged,
  OPEN_LOCK_HINT,
  remainingErrors,
  validateProjectForm,
} from './projectForm'
import type { ProjectFormField } from './projectForm'

const project: Project = {
  id: 1,
  code: '20270001',
  name: '학사정보시스템 고도화',
  departmentId: 2,
  description: null,
  budgetAmount: 500_000_000,
  estimatedPrice: null,
  // 한국 시간 2027-03-15 14:00
  evalAt: '2027-03-15T05:00:00.000Z',
  evalPlace: '본관 회의실',
  status: 'DRAFT',
  isPublished: true,
  openedAt: null,
  createdBy: 1,
  createdAt: '2027-03-01T00:00:00.000Z',
  updatedAt: '2027-03-01T00:00:00.000Z',
  totalScore: 100,
  gradeInputMode: 'RATIO',
  commentRequired: true,
  trimMode: 'NONE',
  decimalPlaces: 2,
  roundingMode: 'ROUND',
  tieBreakRule: 'TECH_SCORE',
  negotiationThresholdRate: 85,
  priceFormula: null,
}

describe('formFromProject / formToInput', () => {
  it('사업을 입력값으로 바꿨다가 되돌리면 같은 값이 된다', () => {
    const form = formFromProject(project)
    expect(form.departmentId).toBe(2)
    expect(form.evalAtInput).toBe('2027-03-15T14:00')
    expect(formToInput(form)).toEqual({
      code: '20270001',
      name: '학사정보시스템 고도화',
      departmentId: 2,
      description: null,
      budgetAmount: 500_000_000,
      estimatedPrice: null,
      evalAt: '2027-03-15T05:00:00.000Z',
      evalPlace: '본관 회의실',
    })
  })

  it('앞뒤 공백을 떼고, 빈 글은 null로 보낸다', () => {
    const input = formToInput({ ...EMPTY_PROJECT_FORM, code: ' 20270002 ', name: ' 새 사업 ', departmentId: 1, evalPlace: '   ' })
    expect(input.code).toBe('20270002')
    expect(input.name).toBe('새 사업')
    expect(input.departmentId).toBe(1)
    expect(input.evalPlace).toBeNull()
    expect(input.evalAt).toBeNull()
  })
})

describe('validateProjectForm', () => {
  it('사업번호, 사업명, 발주부서가 비어 있으면 오류다', () => {
    const errors = validateProjectForm({ ...EMPTY_PROJECT_FORM, code: '  ' })
    expect(Object.keys(errors).sort()).toEqual(['code', 'departmentId', 'name'])
  })

  it('새 사업은 사업번호를 비워 둘 수 있다(자동으로 매긴다)', () => {
    const form = { ...EMPTY_PROJECT_FORM, name: 'B', departmentId: 1 }
    expect(validateProjectForm(form, { isNew: true })).toEqual({})
    expect(Object.keys(validateProjectForm(form))).toEqual(['code'])
  })

  it('금액은 비워 두거나 1원 이상이어야 한다', () => {
    const base = { ...EMPTY_PROJECT_FORM, code: 'A', name: 'B', departmentId: 1 }
    expect(validateProjectForm(base)).toEqual({})
    expect(validateProjectForm({ ...base, budgetAmount: 0 }).budgetAmount).toBeDefined()
    expect(validateProjectForm({ ...base, estimatedPrice: 0 }).estimatedPrice).toBeDefined()
    expect(validateProjectForm({ ...base, budgetAmount: 1, estimatedPrice: 1 })).toEqual({})
  })

  it('평가 일시가 날짜 모양이 아니면 오류다', () => {
    const base = { ...EMPTY_PROJECT_FORM, code: 'A', name: 'B', departmentId: 1 }
    expect(validateProjectForm({ ...base, evalAtInput: '내일' }).evalAtInput).toBeDefined()
    expect(validateProjectForm({ ...base, evalAtInput: '2027-03-15T14:00' })).toEqual({})
  })
})

describe('remainingErrors', () => {
  it('표시된 오류 중 고친 것만 지우고, 새 오류는 더하지 않는다', () => {
    const shown = { code: '사업번호를 입력해 주세요.', name: '사업명을 입력해 주세요.' }
    const next = remainingErrors({ ...EMPTY_PROJECT_FORM, code: 'A', budgetAmount: 0 }, shown)
    expect(Object.keys(next)).toEqual(['name'])
  })
})

describe('departmentOptions', () => {
  const at = '2027-01-01T00:00:00.000Z'
  const departments = [
    { id: 1, name: '총무처', isActive: true, createdAt: at, updatedAt: at },
    { id: 2, name: '정보전산원', isActive: false, createdAt: at, updatedAt: at },
  ]

  it('새 사업에는 사용 중인 부서만 고를 수 있다', () => {
    expect(departmentOptions(departments, null)).toEqual([{ value: '1', label: '총무처' }])
  })

  it('이미 정해진 부서는 사용 중지되었어도 선택지에 남고, 중지된 것을 알린다', () => {
    expect(departmentOptions(departments, 2).map((option) => option.label)).toEqual(['총무처', '정보전산원 (사용 중지)'])
  })
})

describe('isSameForm / moneyChanged', () => {
  it('앞뒤 공백 차이는 같은 값으로 본다', () => {
    const form = formFromProject(project)
    expect(isSameForm(form, { ...form, name: `${form.name}  ` })).toBe(true)
    expect(isSameForm(form, { ...form, evalPlace: '별관' })).toBe(false)
    expect(isSameForm(form, { ...form, estimatedPrice: 1 })).toBe(false)
    expect(isSameForm(form, { ...form, departmentId: 1 })).toBe(false)
  })

  it('추정가격이나 사업예산이 달라졌는지 본다', () => {
    const form = formFromProject(project)
    expect(moneyChanged(form, { ...form, evalPlace: '별관' })).toBe(false)
    expect(moneyChanged(form, { ...form, estimatedPrice: 450_000_000 })).toBe(true)
    expect(moneyChanged(form, { ...form, budgetAmount: null })).toBe(true)
  })
})

describe('상태별 잠금 (docs/01-menu.md 1.2 기본정보)', () => {
  const fields: ProjectFormField[] = [
    'code',
    'name',
    'departmentId',
    'description',
    'budgetAmount',
    'estimatedPrice',
    'evalAtInput',
    'evalPlace',
  ]

  it('준비 상태에서는 전부 고칠 수 있다', () => {
    expect(fields.filter((field) => isFieldLocked('DRAFT', field))).toEqual([])
  })

  it('평가중에는 평가 일시·장소와 추정가격·사업예산만 고칠 수 있다', () => {
    expect(fields.filter((field) => isFieldLocked('OPEN', field))).toEqual(['code', 'name', 'departmentId', 'description'])
  })

  it('확정 상태에서는 전부 잠긴다', () => {
    expect(fields.filter((field) => !isFieldLocked('CONFIRMED', field))).toEqual([])
  })

  it('평가중에 잠긴 입력란에는 잠긴 이유를, 열린 입력란에는 평소 도움말을 보여준다', () => {
    expect(fieldHint('OPEN', 'code', '도움말')).toBe(OPEN_LOCK_HINT)
    expect(fieldHint('OPEN', 'evalPlace', '도움말')).toBe('도움말')
    expect(fieldHint('DRAFT', 'code', '도움말')).toBe('도움말')
    expect(fieldHint('CONFIRMED', 'code', '도움말')).toBeUndefined()
  })
})
