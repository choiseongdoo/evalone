/** C-01 로그인. 아이디·비밀번호 로그인, SSO 버튼 자리, 프로토타입 전용 시연 구역. */
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, demo } from '../api'
import { useAuth } from '../app/authContext'
import { SYSTEM_NAME } from '../app/systemName'
import { useUiScope } from '../app/useUiScope'
import { notifyDataChanged } from '../hooks/events'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { useConfirm } from '../ui/ConfirmDialog'
import { Field } from '../ui/Field'
import { Notice } from '../ui/Notice'
import { RadioGroup } from '../ui/RadioGroup'
import { TextInput } from '../ui/TextInput'
import { useToast } from '../ui/Toast'

type ScenarioKey = (typeof demo.scenarios)[number]['key']

/**
 * 시연 계정을 역할별로 묶는다. roleLabel은 "평가위원(내부)"처럼 괄호 안에 부서나 구분이 붙는다.
 * 묶음 제목에 역할이 있으므로 버튼에는 괄호 안의 말만 적는다.
 */
function groupAccounts() {
  const groups = new Map<string, { account: (typeof demo.accounts)[number]; detail: string | null }[]>()
  for (const account of demo.accounts) {
    const [, role, detail] = /^([^(]+)(?:\((.+)\))?$/.exec(account.roleLabel) ?? [null, account.roleLabel, undefined]
    groups.set(role, [...(groups.get(role) ?? []), { account, detail: detail ?? null }])
  }
  return [...groups].map(([role, items]) => ({ role, items }))
}

const LOGIN_FAILED = '아이디 또는 비밀번호가 맞지 않습니다. 다시 확인해 주세요.'
const UNKNOWN_ERROR = '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.'

export default function LoginPage() {
  // 평가위원도 쓰는 화면이라 큰 글씨·큰 버튼으로 보여준다.
  useUiScope('eval')
  const { login, refresh } = useAuth()
  const toast = useToast()
  const confirm = useConfirm()
  const demoTitleId = useId()

  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ loginId?: string; password?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [scenario, setScenario] = useState<ScenarioKey | null>(demo.scenarios[0]?.key ?? null)
  const [resetting, setResetting] = useState(false)

  // 로그인에 성공하면 라우터의 GuestOnly 가드가 역할에 맞는 화면군으로 보낸다.
  async function doLogin(id: string, pw: string) {
    setPending(true)
    setError(null)
    try {
      await login(id, pw)
    } catch (e) {
      if (e instanceof ApiError) setError(e.code === 'UNAUTHENTICATED' ? LOGIN_FAILED : e.message || UNKNOWN_ERROR)
      else {
        console.error(e)
        setError(UNKNOWN_ERROR)
      }
    } finally {
      setPending(false)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const errors: typeof fieldErrors = {}
    if (loginId.trim() === '') errors.loginId = '아이디를 입력해 주세요.'
    if (password === '') errors.password = '비밀번호를 입력해 주세요.'
    setFieldErrors(errors)
    if (errors.loginId || errors.password) return
    void doLogin(loginId.trim(), password)
  }

  async function handleReset() {
    const selected = demo.scenarios.find((item) => item.key === scenario)
    if (!selected) return
    const { confirmed } = await confirm({
      title: '시연 자료 초기화',
      message: `지금까지 입력한 내용을 모두 지우고 "${selected.label}" 상태의 샘플 자료로 다시 채웁니다.\n되돌릴 수 없습니다. 초기화하시겠습니까?`,
      tone: 'danger',
      confirmLabel: '초기화',
    })
    if (!confirmed) return
    setResetting(true)
    try {
      await demo.reset(selected.key)
      await refresh()
      notifyDataChanged()
      toast.success(`시연 자료를 "${selected.label}" 상태로 초기화했습니다.`)
    } catch (e) {
      console.error(e)
      toast.error('시연 자료를 초기화하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="app-auth">
      <div className="app-auth__brand">
        <h1 className="app-auth__brand-name">{SYSTEM_NAME}</h1>
      </div>

      <div className="app-auth__panel">
        <Card title="로그인">
          <form className="stack" onSubmit={handleSubmit} noValidate>
            {error && <Notice tone="danger">{error}</Notice>}
            <Field label="아이디" error={fieldErrors.loginId}>
              <TextInput
                value={loginId}
                onChange={setLoginId}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
              />
            </Field>
            <Field label="비밀번호" error={fieldErrors.password}>
              <TextInput type="password" value={password} onChange={setPassword} autoComplete="current-password" />
            </Field>
            <Button type="submit" variant="primary" size="lg" block loading={pending}>
              로그인
            </Button>
          </form>
          <div className="app-auth__divider">또는</div>
          {/* SSO 버튼 자리. 3단계 이후 UWIN·SSO를 연계하면 활성화한다(AGENTS.md 5장 8번). */}
          <Button block disabled aria-describedby="sso-note">
            통합 로그인(SSO)
          </Button>
          <p id="sso-note" className="text-sm text-muted text-center">
            향후 UWIN·SSO 연계 예정
          </p>
        </Card>
      </div>

      <div className="app-auth__panel app-auth__panel--wide">
        <section className="app-demo stack" aria-labelledby={demoTitleId}>
          <div>
            <h2 id={demoTitleId} className="app-demo__title">
              시연용
              <Badge tone="warning">프로토타입 전용</Badge>
            </h2>
            <p className="text-sm">
              이 구역은 프로토타입을 시연하기 위한 것으로, 실제 운영 시스템에는 없습니다. 자료는 이 브라우저에만 저장됩니다.
            </p>
          </div>

          <div className="stack stack--sm">
            <h3>시연용 계정으로 바로 로그인</h3>
            {demo.accounts.length === 0 ? (
              <p className="text-muted">시연용 계정이 없습니다.</p>
            ) : (
              groupAccounts().map((group) => (
                <div key={group.role} className="stack stack--sm">
                  <h4 className="text-sm text-muted">{group.role}</h4>
                  <div className="app-demo__accounts">
                    {group.items.map(({ account, detail }) => (
                      <Button
                        key={account.loginId}
                        className="app-demo__account"
                        disabled={pending || resetting}
                        onClick={() => void doLogin(account.loginId, account.password)}
                      >
                        <span>{account.name}</span>
                        <span className="app-demo__account-role">
                          {detail === null ? account.loginId : `${detail} · ${account.loginId}`}
                        </span>
                      </Button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="stack stack--sm">
            <h3>시연 자료 초기화</h3>
            {demo.scenarios.length === 0 ? (
              <p className="text-muted">고를 수 있는 시연 상황이 없습니다.</p>
            ) : (
              <>
                <RadioGroup
                  label="초기화할 상황"
                  labelHidden
                  direction="column"
                  value={scenario}
                  onChange={setScenario}
                  options={demo.scenarios.map((item) => ({
                    value: item.key,
                    label: item.label,
                    description: item.description,
                  }))}
                />
                <div>
                  <Button variant="danger" loading={resetting} disabled={scenario === null} onClick={() => void handleReset()}>
                    고른 상황으로 초기화
                  </Button>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
