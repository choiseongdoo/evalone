/** C-02 비밀번호 변경. 첫 로그인(임시 비밀번호)이면 바꿔야만 다음으로 갈 수 있다. */
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError } from '../api/contract'
import { useAuth } from '../app/authContext'
import { homePathFor, paths, returnPathFor } from '../app/paths'
import { SYSTEM_NAME, SYSTEM_SUBTITLE } from '../app/systemName'
import { useUiScope } from '../app/useUiScope'
import { isAdminRole } from '../domain/types'
import { Button, ButtonLink } from '../ui/Button'
import { Card } from '../ui/Card'
import { Field } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { TextInput } from '../ui/TextInput'
import { useToast } from '../ui/Toast'

/** 화면에서 먼저 걸러 주는 최소 길이. 실제 규칙은 API가 검사한다. */
const MIN_LENGTH = 8

interface Errors {
  current?: string
  next?: string
  confirm?: string
}

export default function PasswordPage() {
  const { user, changePassword, logout } = useAuth()
  useUiScope(user && isAdminRole(user.role) ? 'admin' : 'eval')
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (!user) return null
  const forced = user.mustChangePassword
  const home = homePathFor(user.role)

  function validate(): Errors {
    const result: Errors = {}
    if (current === '') result.current = '현재 비밀번호를 입력해 주세요.'
    if (next.length < MIN_LENGTH) result.next = `새 비밀번호는 ${MIN_LENGTH}자 이상으로 입력해 주세요.`
    else if (next === current) result.next = '현재 비밀번호와 다른 비밀번호를 입력해 주세요.'
    if (confirm === '') result.confirm = '새 비밀번호를 한 번 더 입력해 주세요.'
    else if (confirm !== next) result.confirm = '새 비밀번호와 같지 않습니다. 다시 입력해 주세요.'
    return result
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const found = validate()
    setErrors(found)
    setFormError(null)
    if (found.current || found.next || found.confirm) return
    setPending(true)
    try {
      const updated = await changePassword(current, next)
      toast.success('비밀번호를 바꿨습니다.')
      // 안내 메일의 링크처럼 가려던 화면이 있었으면 그리로 보낸다.
      navigate(returnPathFor(updated.role, location.state) ?? homePathFor(updated.role), { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message || '비밀번호를 바꾸지 못했습니다. 입력한 내용을 확인해 주세요.')
      } else {
        console.error(err)
        setFormError('비밀번호를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.')
      }
    } finally {
      setPending(false)
    }
  }

  async function handleLogout() {
    try {
      await logout()
    } finally {
      navigate(paths.login, { replace: true })
    }
  }

  return (
    <div className="app-auth">
      <div className="app-auth__brand">
        <p className="app-auth__brand-name">{SYSTEM_NAME}</p>
        <p className="app-auth__brand-subtitle">{SYSTEM_SUBTITLE}</p>
      </div>
      <div className="app-auth__panel">
        <Card title="비밀번호 변경" headingLevel={1} description={`${user.name} 님 (${user.loginId})`}>
          <form className="stack" onSubmit={(e) => void handleSubmit(e)} noValidate>
            {forced && (
              <Notice tone="warning" title="비밀번호를 바꿔 주세요.">
                처음 로그인했거나 비밀번호가 초기화되었습니다. 새 비밀번호로 바꾼 뒤에 계속할 수 있습니다.
              </Notice>
            )}
            {formError && <Notice tone="danger">{formError}</Notice>}
            {/* 비밀번호 관리 프로그램이 계정을 알아보도록 아이디를 숨긴 칸으로 둔다 */}
            <input type="text" name="username" autoComplete="username" value={user.loginId} readOnly hidden />
            <Field
              label="현재 비밀번호"
              error={errors.current}
              hint={forced ? '안내받은 임시 비밀번호를 입력합니다.' : undefined}
            >
              <TextInput type="password" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
            </Field>
            <Field label="새 비밀번호" error={errors.next} hint={`${MIN_LENGTH}자 이상`}>
              <TextInput type="password" value={next} onChange={setNext} autoComplete="new-password" />
            </Field>
            <Field label="새 비밀번호 확인" error={errors.confirm}>
              <TextInput type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
            </Field>
            <div className="row row--between">
              {forced ? (
                <Button onClick={() => void handleLogout()}>로그아웃</Button>
              ) : (
                <ButtonLink to={home}>돌아가기</ButtonLink>
              )}
              <Button type="submit" variant="primary" loading={pending}>
                비밀번호 변경
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  )
}
