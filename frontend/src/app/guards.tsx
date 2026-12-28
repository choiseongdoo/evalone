/**
 * 역할 가드. 라우터에서 화면군을 감싼다.
 * 사용 예: <Route path="/admin" element={<RequireRole role="ADMIN" />}>...</Route>
 * 화면에서 메뉴를 숨기는 것과 별개로 권한은 API가 다시 검사한다(docs/01-menu.md 1.4).
 */
import { Navigate, Outlet, useLocation } from 'react-router'
import type { Role } from '../domain/types'
import { Spinner } from '../ui/Spinner'
import { useAuth } from './authContext'
import { homePathFor, paths } from './paths'

function CheckingSession() {
  return <Spinner block label="로그인 상태를 확인하는 중입니다" />
}

/** 로그인한 뒤 돌아갈 주소. 자기 화면군의 주소일 때만 쓴다. */
function returnPathFor(role: Role, state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from
  if (typeof from !== 'string') return null
  const home = homePathFor(role)
  return from === home || from.startsWith(`${home}/`) ? from : null
}

/**
 * 해당 역할만 들어갈 수 있는 화면군.
 * - 로그인하지 않았으면 /login 으로 보낸다(로그인 후 원래 주소로 돌아온다).
 * - 비밀번호를 바꿔야 하는 계정은 /password 로 보낸다.
 * - 다른 역할이면 자기 화면군의 첫 화면으로 보낸다.
 */
export function RequireRole({ role }: { role: Role }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <CheckingSession />
  if (!user) {
    return <Navigate to={paths.login} replace state={{ from: `${location.pathname}${location.search}` }} />
  }
  if (user.mustChangePassword) return <Navigate to={paths.password} replace />
  if (user.role !== role) return <Navigate to={homePathFor(user.role)} replace />
  return <Outlet />
}

/** 로그인만 하면 되는 화면(비밀번호 변경). */
export function RequireAuth() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <CheckingSession />
  if (!user) {
    return <Navigate to={paths.login} replace state={{ from: `${location.pathname}${location.search}` }} />
  }
  return <Outlet />
}

/** 로그인하지 않은 사람만 보는 화면(로그인). 이미 로그인했으면 자기 화면군으로 보낸다. */
export function GuestOnly() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <CheckingSession />
  if (user) {
    if (user.mustChangePassword) return <Navigate to={paths.password} replace />
    return <Navigate to={returnPathFor(user.role, location.state) ?? homePathFor(user.role)} replace />
  }
  return <Outlet />
}

/** 첫 주소(/): 역할에 맞는 화면군으로 보낸다. */
export function RoleHome() {
  const { user, loading } = useAuth()
  if (loading) return <CheckingSession />
  if (!user) return <Navigate to={paths.login} replace />
  if (user.mustChangePassword) return <Navigate to={paths.password} replace />
  return <Navigate to={homePathFor(user.role)} replace />
}
