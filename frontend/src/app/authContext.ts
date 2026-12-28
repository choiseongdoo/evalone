/**
 * 로그인 상태를 읽는 훅. 사용 예: const { user, logout } = useAuth()
 * 로그인 방식(아이디·비밀번호, 향후 UWIN·SSO)은 AuthProvider와 src/api 뒤에 있고, 화면은 이 훅만 쓴다.
 */
import { createContext, useContext } from 'react'
import type { SessionUser } from '../api/contract'

export interface AuthContextValue {
  /** 로그인하지 않았으면 null */
  user: SessionUser | null
  /** 처음에 로그인 상태를 확인하는 동안 true */
  loading: boolean
  /** 실패하면 ApiError를 던진다 */
  login: (loginId: string, password: string) => Promise<SessionUser>
  logout: () => Promise<void>
  /** 실패하면 ApiError를 던진다. 성공하면 mustChangePassword가 풀린 사용자를 돌려준다. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<SessionUser>
  /** 서버(프로토타입에서는 브라우저 저장소)의 로그인 상태를 다시 읽는다 */
  refresh: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth는 <AuthProvider> 안에서만 쓸 수 있습니다.')
  return value
}
