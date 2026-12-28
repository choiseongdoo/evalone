/** 사용 예: <AuthProvider><AppRoutes /></AuthProvider> — 로그인 상태를 들고 있고 useAuth로 내려준다. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../api'
import type { SessionUser } from '../api/contract'
import { onUnauthenticated } from '../hooks/events'
import { discardUnsavedChanges } from '../hooks/useUnsavedChanges'
import { useDismissConfirm } from '../ui/ConfirmDialog'
import { AuthContext } from './authContext'
import type { AuthContextValue } from './authContext'

function sameUser(a: SessionUser | null, b: SessionUser | null): boolean {
  if (a === null || b === null) return a === b
  return (
    a.id === b.id &&
    a.role === b.role &&
    a.name === b.name &&
    a.loginId === b.loginId &&
    a.evaluatorType === b.evaluatorType &&
    a.departmentId === b.departmentId &&
    a.departmentName === b.departmentName &&
    a.mustChangePassword === b.mustChangePassword
  )
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [signedOut, setSignedOut] = useState(false)
  /** 로그인·로그아웃이 끝난 뒤에 늦게 도착한 me() 응답을 버리기 위한 번호 */
  const seq = useRef(0)

  const refresh = useCallback(async () => {
    const mine = ++seq.current
    let next: SessionUser | null = null
    try {
      next = await api.me()
    } catch {
      next = null
    }
    if (mine !== seq.current) return
    setUser((prev) => (sameUser(prev, next) ? prev : next))
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
    // 다른 탭에서 로그인·로그아웃하거나 시연 자료를 초기화하면 로그인 상태가 달라질 수 있다.
    let timer: ReturnType<typeof setTimeout> | null = null
    const offData = api.onDataChanged(() => {
      if (timer !== null) return
      timer = setTimeout(() => {
        timer = null
        void refresh()
      }, 50)
    })
    const offAuth = onUnauthenticated(() => {
      seq.current += 1
      discardUnsavedChanges()
      setUser(null)
      setLoading(false)
    })
    return () => {
      offData()
      offAuth()
      if (timer !== null) clearTimeout(timer)
    }
  }, [refresh])

  // 확인 창은 화면 밖(UiProviders)에 떠 있어, 닫지 않으면 로그인 화면에 남는다.
  const dismissConfirm = useDismissConfirm()
  const signedIn = loading || user !== null
  useEffect(() => {
    if (!signedIn) dismissConfirm()
  }, [signedIn, dismissConfirm])

  const login = useCallback(async (loginId: string, password: string) => {
    const next = await api.login(loginId, password)
    seq.current += 1
    setUser(next)
    setSignedOut(false)
    setLoading(false)
    return next
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      seq.current += 1
      // 화면이 사라지기 전에 로그인 화면으로 옮겨도 "저장하지 않은 내용"을 묻지 않게 한다.
      discardUnsavedChanges()
      setSignedOut(true)
      setUser(null)
      setLoading(false)
    }
  }, [])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const next = await api.changePassword(currentPassword, newPassword)
    seq.current += 1
    setUser(next)
    return next
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, signedOut, login, logout, changePassword, refresh }),
    [user, loading, signedOut, login, logout, changePassword, refresh],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
