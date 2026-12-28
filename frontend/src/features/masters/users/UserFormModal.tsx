/**
 * 계정 등록·수정 창. 평가위원(A-12), 관리자 계정(A-16), 부서 화면의 부서관리자 등록(A-19)이 함께 쓴다.
 * 사용 예: <UserFormModal open roles={['EVALUATOR']} departments={departments} editing={null} onClose={close} onCreated={setIssued} />
 */
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../../api'
import type { IssuedAccount } from '../../../api'
import { useAuth } from '../../../app'
import { LABELS } from '../../../domain/types'
import type { Department, EvaluatorType, Id, Role, User } from '../../../domain/types'
import { useRunAction } from '../../../hooks'
import { Button, Field, Modal, Notice, RadioGroup, Select, TextInput } from '../../../ui'
import { blankToNull } from '../formHelpers'
import { COMMON_POOL_LABEL } from './userScope'

export interface UserFormModalProps {
  open: boolean
  /** 등록할 수 있는 역할. 둘 이상이면 창에서 고른다. */
  roles: Role[]
  /** 전체 부서(사용 중지 포함) */
  departments: Department[]
  /** 새로 등록할 때 미리 골라 둘 부서 */
  initialDepartmentId?: Id | null
  /** 수정할 계정. null이면 새로 등록한다. */
  editing: User | null
  onClose: () => void
  /** 임시 비밀번호가 나온 뒤: 새 계정을 만들었거나(created), 위원의 관리 부서를 바꾸었을 때(reset). 한 번만 보여줘야 한다. */
  onCreated: (issued: IssuedAccount, reason: 'created' | 'reset') => void
}

export function UserFormModal({ open, ...rest }: UserFormModalProps) {
  if (!open) return null
  // 열 때마다 입력란을 새로 채우도록 대상이 바뀌면 다시 만든다.
  return <UserFormBody key={rest.editing?.id ?? 'new'} {...rest} />
}

const COMMON_POOL = 'COMMON'

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  ADMIN: '모든 부서의 사업과 계정, 부서를 관리합니다.',
  DEPT_ADMIN: '소속 부서의 사업만 관리합니다.',
  EVALUATOR: '배정된 사업을 평가합니다.',
}

const LOGIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/

function UserFormBody({
  roles,
  departments,
  initialDepartmentId = null,
  editing,
  onClose,
  onCreated,
}: Omit<UserFormModalProps, 'open'>) {
  const { user: me } = useAuth()
  const formId = useId()
  const { run, pending } = useRunAction()
  // 역할이 하나뿐이면 정해진 것이고, 여럿이면 등록할 때 고르게 한다. 등록한 뒤에는 바꿀 수 없다.
  const [role, setRole] = useState<Role | null>(editing?.role ?? (roles.length === 1 ? roles[0] : null))
  const isEvaluator = role === 'EVALUATOR'
  const roleLabel = role === null ? '관리자 계정' : LABELS.role[role]
  // 부서관리자가 등록하는 위원은 자기 부서 위원으로 정해진다.
  const fixedDepartmentId = me?.role === 'DEPT_ADMIN' ? me.departmentId : null

  const [loginId, setLoginId] = useState(editing?.loginId ?? '')
  const [name, setName] = useState(editing?.name ?? '')
  const [evaluatorType, setEvaluatorType] = useState<EvaluatorType | null>(editing?.evaluatorType ?? null)
  const [departmentId, setDepartmentId] = useState<Id | null>(
    editing ? editing.departmentId : (fixedDepartmentId ?? initialDepartmentId),
  )
  const [affiliation, setAffiliation] = useState(editing?.affiliation ?? '')
  const [position, setPosition] = useState(editing?.position ?? '')
  const [phone, setPhone] = useState(editing?.phone ?? '')
  const [email, setEmail] = useState(editing?.email ?? '')
  const [errors, setErrors] = useState<{
    role?: string
    loginId?: string
    name?: string
    evaluatorType?: string
    departmentId?: string
  }>({})
  const [serverError, setServerError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const nextErrors: typeof errors = {}
    if (role === null) nextErrors.role = '역할을 선택해 주세요.'
    if (role === 'DEPT_ADMIN' && departmentId === null) nextErrors.departmentId = '소속 부서를 선택해 주세요.'
    if (editing === null && !LOGIN_ID_PATTERN.test(loginId.trim())) {
      nextErrors.loginId = '영문자나 숫자로 시작하고, 영문자·숫자·마침표·밑줄·붙임표만 써서 3~30자로 입력해 주세요.'
    }
    if (name.trim() === '') nextErrors.name = '성명을 입력해 주세요.'
    if (isEvaluator && evaluatorType === null) nextErrors.evaluatorType = '내부·외부 구분을 선택해 주세요.'
    setErrors(nextErrors)
    setServerError(null)
    if (role === null || Object.keys(nextErrors).length > 0) return

    const fields = {
      name: name.trim(),
      evaluatorType: isEvaluator ? evaluatorType : null,
      departmentId: role === 'ADMIN' ? null : departmentId,
      affiliation: blankToNull(affiliation),
      position: blankToNull(position),
      phone: blankToNull(phone),
      email: blankToNull(email),
    }
    if (editing === null) {
      const result = await run(() => api.createUser({ loginId: loginId.trim(), role, ...fields }), { silentError: true })
      if (!result.ok) {
        setServerError(result.message)
        return
      }
      onClose()
      onCreated(result.data, 'created')
    } else {
      const result = await run(() => api.updateUser(editing.id, fields), {
        silentError: true,
        successMessage: '저장했습니다.',
      })
      if (!result.ok) {
        setServerError(result.message)
        return
      }
      onClose()
      const { user, tempPassword } = result.data
      if (tempPassword !== null) onCreated({ user, tempPassword }, 'reset')
    }
  }

  const willResetPassword =
    editing !== null && isEvaluator && editing.authProvider === 'LOCAL' && departmentId !== editing.departmentId

  const departmentOptions = departments
    .filter((row) => row.isActive || row.id === editing?.departmentId || row.id === fixedDepartmentId)
    .map((row) => ({ value: String(row.id), label: row.isActive ? row.name : `${row.name} (사용 중지)` }))

  return (
    <Modal
      open
      title={editing === null ? `${roleLabel} 등록` : `${roleLabel} 정보 수정`}
      onClose={onClose}
      disableOverlayClose
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            {editing === null ? '등록' : '저장'}
          </Button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={(e) => void submit(e)} noValidate>
        {serverError !== null && <Notice tone="danger">{serverError}</Notice>}
        {editing === null && (
          <Notice tone="info">
            등록하면 임시 비밀번호가 만들어져 한 번만 표시됩니다. 첫 로그인 때 본인이 비밀번호를 바꿉니다.
          </Notice>
        )}
        <div className="form-grid">
          {editing === null && roles.length > 1 && (
            <Field label="역할" required error={errors.role} className="form-grid__full" hint="등록한 뒤에는 바꿀 수 없습니다.">
              <RadioGroup
                value={role}
                onChange={setRole}
                options={roles.map((value) => ({ value, label: LABELS.role[value], description: ROLE_DESCRIPTIONS[value] }))}
              />
            </Field>
          )}
          {role === 'DEPT_ADMIN' && (
            <Field
              label="소속 부서"
              required
              error={errors.departmentId}
              className="form-grid__full"
              hint="이 부서에서 발주하는 사업만 관리할 수 있습니다."
            >
              <Select
                value={departmentId === null ? '' : String(departmentId)}
                onChange={(value) => setDepartmentId(Number(value))}
                options={departmentOptions}
                placeholder="부서를 선택하세요"
              />
            </Field>
          )}
          <Field
            label="아이디"
            required={editing === null}
            error={errors.loginId}
            hint={editing === null ? '등록한 뒤에는 바꿀 수 없습니다.' : '아이디는 바꿀 수 없습니다.'}
          >
            <TextInput
              value={loginId}
              onChange={setLoginId}
              disabled={editing !== null}
              maxLength={30}
              autoComplete="off"
              data-autofocus={editing === null ? '' : undefined}
            />
          </Field>
          <Field label="성명" required error={errors.name}>
            <TextInput value={name} onChange={setName} maxLength={50} data-autofocus={editing !== null ? '' : undefined} />
          </Field>
          {isEvaluator && (
            <Field label="구분" required error={errors.evaluatorType} className="form-grid__full">
              <RadioGroup
                value={evaluatorType}
                onChange={setEvaluatorType}
                options={[
                  { value: 'INTERNAL', label: LABELS.evaluatorType.INTERNAL, description: '학내 평가위원' },
                  { value: 'EXTERNAL', label: LABELS.evaluatorType.EXTERNAL, description: '학외 평가위원' },
                ]}
              />
            </Field>
          )}
          {isEvaluator && (
            <Field
              label="관리 부서"
              className="form-grid__full"
              hint={
                fixedDepartmentId !== null
                  ? '소속 부서에서 관리하는 위원으로 등록됩니다.'
                  : `공용 위원은 모든 부서가 배정할 수 있고 전체관리자만 고칩니다. 부서를 고르면 그 부서의 사업에만 배정할 수 있고, 그 부서와 전체관리자만 보고 고칩니다.${
                      editing === null ? '' : ' 다른 부서 사업에 배정된 기록이 있으면 공용이나 그 사업의 부서로만 바꿀 수 있습니다.'
                    }`
              }
            >
              <Select
                value={departmentId === null ? COMMON_POOL : String(departmentId)}
                onChange={(value) => setDepartmentId(value === COMMON_POOL ? null : Number(value))}
                options={[{ value: COMMON_POOL, label: COMMON_POOL_LABEL }, ...departmentOptions]}
                disabled={fixedDepartmentId !== null}
              />
            </Field>
          )}
          {willResetPassword && (
            <div className="form-grid__full" role="status">
              <Notice tone="warning" title="저장하면 비밀번호도 초기화됩니다">
                관리 부서가 바뀌므로 지금 비밀번호는 더 쓸 수 없고, 열려 있는 로그인은 끊깁니다. 새 임시 비밀번호가 한 번만
                표시되니 본인에게 전달해 주세요.
              </Notice>
            </div>
          )}
          <Field label="소속">
            <TextInput value={affiliation} onChange={setAffiliation} maxLength={100} />
          </Field>
          <Field label="직위">
            <TextInput value={position} onChange={setPosition} maxLength={50} />
          </Field>
          <Field label="연락처">
            <TextInput value={phone} onChange={setPhone} maxLength={30} inputMode="tel" />
          </Field>
          <Field label="이메일">
            <TextInput value={email} onChange={setEmail} maxLength={100} type="email" />
          </Field>
        </div>
      </form>
    </Modal>
  )
}
