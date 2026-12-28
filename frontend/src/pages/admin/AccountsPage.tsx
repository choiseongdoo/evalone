/** A-16 관리자 계정: 전체관리자와 부서관리자 계정을 등록·수정하고 정지한다. 전체관리자만 쓴다. */
import { UserManager } from '../../features/masters/users/UserManager'
import type { Role } from '../../domain/types'

const ROLES: Role[] = ['ADMIN', 'DEPT_ADMIN']

export default function AccountsPage() {
  return (
    <UserManager
      roles={ROLES}
      noun="관리자"
      title="관리자 계정"
      description="부서관리자는 소속 부서의 사업만 관리합니다. 관리자가 평가위원을 겸하면 평가위원 계정을 따로 만듭니다."
    />
  )
}
