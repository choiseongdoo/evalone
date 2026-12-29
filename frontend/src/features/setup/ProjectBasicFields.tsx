/**
 * 사업 기본정보 입력란 묶음. 새 사업 등록과 A-03 기본정보가 함께 쓴다.
 * 사용 예: <ProjectBasicFields value={form} onChange={setForm} errors={errors} status="DRAFT" departments={departments} />
 */
import type { Department, Id, ProjectStatus } from '../../domain/types'
import { Field, MoneyInput, Select, Textarea, TextInput } from '../../ui'
import { departmentOptions, fieldHint, isFieldLocked } from './projectForm'
import type { ProjectFormErrors, ProjectFormField, ProjectFormValue } from './projectForm'

export interface ProjectBasicFieldsProps {
  value: ProjectFormValue
  onChange: (value: ProjectFormValue) => void
  errors: ProjectFormErrors
  /** 사업 상태. 상태에 따라 잠기는 입력란이 달라진다. 새 사업이면 'DRAFT' */
  status: ProjectStatus
  /** 전체 부서(사용 중지 포함) */
  departments: Department[]
  /** 저장되어 있는 발주부서. 새 사업이면 null */
  savedDepartmentId?: Id | null
  /** 발주부서를 바꿀 수 없는 사람이면 그 이유(부서관리자) */
  departmentLockedReason?: string
  /** 새 사업이면 true. 사업번호를 비워 둘 수 있다(자동으로 매긴다). */
  isNew?: boolean
  /** 저장 중이면 true(전부 비활성) */
  busy?: boolean
}

export function ProjectBasicFields({
  value,
  onChange,
  errors,
  status,
  departments,
  savedDepartmentId = null,
  departmentLockedReason,
  isNew = false,
  busy = false,
}: ProjectBasicFieldsProps) {
  function set<K extends ProjectFormField>(field: K, next: ProjectFormValue[K]) {
    onChange({ ...value, [field]: next })
  }
  const locked = (field: ProjectFormField) => busy || isFieldLocked(status, field)
  /** 잠긴 입력란이면 잠긴 이유를, 아니면 평소 도움말을 보여준다. */
  const hint = (field: ProjectFormField, normal?: string) => fieldHint(status, field, normal)

  return (
    <div className="form-grid">
      <Field
        label="사업번호"
        required={status === 'DRAFT' && !isNew}
        error={errors.code}
        hint={hint(
          'code',
          isNew
            ? '비워 두면 등록할 때 올해의 다음 번호를 자동으로 매깁니다(예: 20270001). 직접 적으면 그 번호를 씁니다.'
            : '예: 20270001. 다른 사업과 겹치지 않아야 합니다.',
        )}
      >
        <TextInput
          value={value.code}
          onChange={(v) => set('code', v)}
          disabled={locked('code')}
          maxLength={30}
          placeholder={isNew ? '자동으로 매김' : undefined}
        />
      </Field>
      <Field
        label="발주부서"
        required={status === 'DRAFT' && departmentLockedReason === undefined}
        error={errors.departmentId}
        hint={hint('departmentId', departmentLockedReason ?? '이 부서의 부서관리자가 사업을 관리할 수 있습니다.')}
      >
        <Select
          value={value.departmentId === null ? '' : String(value.departmentId)}
          onChange={(v) => set('departmentId', Number(v))}
          options={departmentOptions(departments, savedDepartmentId ?? value.departmentId)}
          placeholder="부서를 선택하세요"
          disabled={locked('departmentId') || departmentLockedReason !== undefined}
        />
      </Field>
      <Field
        className="form-grid__full"
        label="사업명"
        required={status === 'DRAFT'}
        error={errors.name}
        hint={hint('name', '평가위원 화면과 출력물에 그대로 나옵니다.')}
      >
        <TextInput value={value.name} onChange={(v) => set('name', v)} disabled={locked('name')} maxLength={200} />
      </Field>
      <Field className="form-grid__full" label="사업 개요" hint={hint('description')}>
        <Textarea
          value={value.description}
          onChange={(v) => set('description', v)}
          disabled={locked('description')}
          rows={3}
          maxLength={1000}
        />
      </Field>
      <Field
        label="사업예산"
        error={errors.budgetAmount}
        hint={hint('budgetAmount', '원 단위로 입력합니다. 가격 산식이 사업예산을 쓰면 꼭 입력해야 합니다.')}
      >
        <MoneyInput value={value.budgetAmount} onChange={(v) => set('budgetAmount', v)} disabled={locked('budgetAmount')} />
      </Field>
      <Field
        label="추정가격"
        error={errors.estimatedPrice}
        hint={hint('estimatedPrice', '원 단위로 입력합니다. 가격 산식이 추정가격을 쓰면 꼭 입력해야 합니다.')}
      >
        <MoneyInput
          value={value.estimatedPrice}
          onChange={(v) => set('estimatedPrice', v)}
          disabled={locked('estimatedPrice')}
        />
      </Field>
      <Field label="평가 일시" error={errors.evalAtInput} hint={hint('evalAtInput', '한국 시간 기준입니다.')}>
        <TextInput
          type="datetime-local"
          value={value.evalAtInput}
          onChange={(v) => set('evalAtInput', v)}
          disabled={locked('evalAtInput')}
        />
      </Field>
      <Field label="평가 장소" hint={hint('evalPlace')}>
        <TextInput
          value={value.evalPlace}
          onChange={(v) => set('evalPlace', v)}
          disabled={locked('evalPlace')}
          maxLength={100}
        />
      </Field>
    </div>
  )
}
