/** 관리자 화면의 틀: 위쪽 막대 + 왼쪽 메뉴(docs/01-menu.md 1.2) + 본문. 사용 예: <Route element={<AdminLayout />}>...</Route> */
import { Suspense, useEffect, useId, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { LABELS } from '../domain/types'
import { Button, ButtonLink } from '../ui/Button'
import { cx } from '../ui/cx'
import { Spinner } from '../ui/Spinner'
import { useAuth } from './authContext'
import { ErrorBoundary } from './ErrorBoundary'
import { paths } from './paths'
import { SYSTEM_NAME, SYSTEM_SUBTITLE } from './systemName'
import { useUiScope } from './useUiScope'
import './app.css'

interface MenuLink {
  to: string
  label: string
  /** 하위 주소에서는 선택 표시를 하지 않는다 */
  end?: boolean
}

interface MenuGroup {
  label: string
  children: MenuLink[]
  /** true면 전체관리자에게만 보인다. 주소로 들어오는 것은 AppRoutes의 가드가 막는다. */
  systemAdminOnly?: boolean
}

/** 1차 메뉴. 순서와 이름은 docs/01-menu.md 1.2를 따른다. */
const MENU: (MenuLink | MenuGroup)[] = [
  { to: paths.admin.home, label: '대시보드', end: true },
  { to: paths.admin.projects, label: '평가사업' },
  { to: paths.admin.evaluators, label: '평가위원 관리' },
  { to: paths.admin.vendors, label: '업체 관리' },
  { to: paths.admin.pledgeTemplates, label: '서약서 양식' },
  { to: paths.admin.priceFormulas, label: '가격 산식 보관함' },
  { to: paths.admin.changeRequests, label: '변경요청 승인' },
  {
    label: '시스템 관리',
    systemAdminOnly: true,
    children: [
      { to: paths.admin.departments, label: '부서' },
      { to: paths.admin.accounts, label: '관리자 계정' },
      { to: paths.admin.auditLogs, label: '접속·변경 기록' },
    ],
  },
]

function MenuItem({ item, child = false }: { item: MenuLink; child?: boolean }) {
  return (
    <li>
      <NavLink
        to={item.to}
        end={item.end}
        className={({ isActive }) =>
          cx('app-sidebar__link', child && 'app-sidebar__link--child', isActive && 'app-sidebar__link--active')
        }
      >
        {item.label}
      </NavLink>
    </li>
  )
}

export function AdminLayout() {
  useUiScope('admin')
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const sidebarId = useId()
  // 메뉴를 연 주소를 기억해 둔다. 다른 화면으로 가면 주소가 달라져 저절로 닫힌다(태블릿).
  const [menuOpenAt, setMenuOpenAt] = useState<string | null>(null)
  const menuOpen = menuOpenAt === location.pathname
  const setMenuOpen = (open: boolean) => setMenuOpenAt(open ? location.pathname : null)
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenAt(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [menuOpen])

  const menu = MENU.filter((item) => !('children' in item && item.systemAdminOnly) || user?.role === 'ADMIN')
  // 역할과, 부서관리자면 소속 부서
  const roleText = user ? [LABELS.role[user.role], user.departmentName].filter(Boolean).join(' · ') : ''

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await logout()
    } finally {
      navigate(paths.login, { replace: true })
    }
  }

  return (
    <div className="app-admin">
      <header className="app-topbar">
        <button
          type="button"
          className="app-topbar__menu-button"
          aria-label={menuOpen ? '메뉴 닫기' : '메뉴 열기'}
          aria-expanded={menuOpen}
          aria-controls={sidebarId}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <span className="app-topbar__menu-icon" aria-hidden="true" />
        </button>
        <Link to={paths.admin.home} className="app-topbar__brand">
          <span>{SYSTEM_NAME}</span> <span className="app-brand-subtitle">{SYSTEM_SUBTITLE}</span>
        </Link>
        <span className="app-topbar__spacer" />
        <div className="app-topbar__user">
          <span className="app-topbar__identity" title={roleText}>
            <span className="app-topbar__user-name">{user?.name} 님</span>
            <span className="app-topbar__user-role">{roleText}</span>
          </span>
          <ButtonLink to={paths.password} variant="ghost" size="sm">
            비밀번호 변경
          </ButtonLink>
          <Button size="sm" loading={loggingOut} onClick={() => void handleLogout()}>
            로그아웃
          </Button>
        </div>
      </header>

      {menuOpen && (
        <button
          type="button"
          className="app-sidebar__backdrop"
          aria-label="메뉴 닫기"
          tabIndex={-1}
          onClick={() => setMenuOpen(false)}
        />
      )}
      <nav id={sidebarId} className={cx('app-sidebar', menuOpen && 'app-sidebar--open')} aria-label="관리자 메뉴">
        <ul className="app-sidebar__list">
          {menu.map((item) =>
            'children' in item ? (
              <li key={item.label}>
                <div className="app-sidebar__group-title">{item.label}</div>
                <ul className="app-sidebar__list">
                  {item.children.map((child) => (
                    <MenuItem key={child.to} item={child} child />
                  ))}
                </ul>
              </li>
            ) : (
              <MenuItem key={item.to} item={item} />
            ),
          )}
        </ul>
      </nav>

      <div className="app-admin__content">
        <main className="app-admin__main">
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<Spinner block />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  )
}
