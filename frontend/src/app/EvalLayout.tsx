/** 평가위원 화면의 틀: 위쪽 막대(시스템 이름, 이름, 비밀번호 변경, 로그아웃)만 있고 메뉴는 없다. 큰 글씨·큰 버튼. */
import { Suspense, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { Button, ButtonLink } from '../ui/Button'
import { Spinner } from '../ui/Spinner'
import { useAuth } from './authContext'
import { ErrorBoundary } from './ErrorBoundary'
import { paths } from './paths'
import { SYSTEM_NAME, SYSTEM_SUBTITLE } from './systemName'
import { useUiScope } from './useUiScope'

export function EvalLayout() {
  useUiScope('eval')
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [loggingOut, setLoggingOut] = useState(false)

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await logout()
    } finally {
      navigate(paths.login, { replace: true })
    }
  }

  return (
    <div className="app-eval">
      <header className="app-eval__topbar">
        <div className="app-eval__topbar-inner">
          <Link to={paths.eval.home} className="app-eval__brand">
            <span>{SYSTEM_NAME}</span> <span className="app-brand-subtitle">{SYSTEM_SUBTITLE}</span>
          </Link>
          <span className="app-topbar__spacer" />
          <div className="app-topbar__user">
            <span className="app-topbar__user-name">{user?.name} 님</span>
            <ButtonLink to={paths.password} variant="ghost">
              비밀번호 변경
            </ButtonLink>
            <Button loading={loggingOut} onClick={() => void handleLogout()}>
              로그아웃
            </Button>
          </div>
        </div>
      </header>
      <main className="app-eval__main">
        <ErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<Spinner block />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  )
}
