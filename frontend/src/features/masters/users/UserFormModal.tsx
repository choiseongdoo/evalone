/**
 * 계정 등록·수정 창. 평가위원(A-12)과 관리자(A-16)가 함께 쓴다.
 * 사용 예: <UserFormModal open role="EVALUATOR" editing={null} onClose={close} onCreated={setIssued} />
 */
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../../api'
import type { IssuedAccount } from '../../../api'
import { LABELS } from '../../../domain/types'
import type { EvaluatorType, Role, User } from '../../../domain/types'
import { useRunAction } from '../../../hooks'
import { Button, Field, Modal, Notice, RadioGroup, TextInput } from '../../../ui'
import { blankToNull } from '../formHelpers'

export interface UserFormModalProps {
  open: boolean
  role: Role
  /** 수정할 계정. null이면 새로 등록한다. */
  editing: User | null
  onClose: () => void
  /** 새 계정을 만든 뒤. 임시 비밀번호를 보여줄 때 쓴다. */
  onCreated: (issued: IssuedAccount) => void
}

export function UserFormModal({ open, ...rest }: UserFormModalProps) {
  if (!open) return null
  // 열 때마다 입력란을 새로 채우도록 대상이 바뀌면 다시 만든다.
  return <UserFormBody key={rest.editing?.id ?? 'new'} {...rest} />
}

const LOGIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/

function UserFormBody({ role, editing, onClose, onCreated }: Omit<UserFormModalProps, 'open'>) {
  const formId = useId()
  const { run, pending } = useRunAction()
  const isEvaluator = role === 'EVALUATOR'
  const roleLabel = LABELS.role[role]

  const [loginId, setLoginId] = useState(editing?.loginId ?? '')
  const [name, setName] = useState(editing?.name ?? '')
  const [evaluatorType, setEvaluatorType] = useState<EvaluatorType | null>(editing?.evaluatorType ?? null)
  const [affiliation, setAffiliation] = useState(editing?.affiliation ?? '')
  const [position, setPosition] = useState(editing?.position ?? '')
  const [phone, setPhone] = useState(editing?.phone ?? '')
  const [email, setEmail] = useState(editing?.email ?? '')
  const [errors, setErrors] = useState<{ loginId?: string; name?: string; evaluatorType?: string }>({})
  const [serverError, setServerError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const nextErrors: typeof errors = {}
    if (editing === null && !LOGIN_ID_PATTERN.test(loginId.trim())) {
      nextErrors.loginId = '영문자나 숫자로 시작하고, 영문자·숫자·마침표·밑줄·붙임표만 써서 3~30자로 입력해 주세요.'
    }
    if (name.trim() === '') nextErrors.name = '성명을 입력해 주세요.'
    if (isEvaluator && evaluatorType === null) nextErrors.evaluatorType = '내부·외부 구분을 선택해 주세요.'
    setErrors(nextErrors)
    setServerError(null)
    if (Object.keys(nextErrors).length > 0) return

    const fields = {
      name: name.trim(),
      evaluatorType: isEvaluator ? evaluatorType : null,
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
      onCreated(result.data)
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
    }
  }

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
