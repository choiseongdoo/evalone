/** A-16 관리자 계정: 관리자 계정을 등록하고 정지한다(docs/03-screens.md 3.2). */
import { UserManager } from '../../features/masters/users/UserManager'

export default function AccountsPage() {
  return (
    <UserManager
      role="ADMIN"
      title="관리자 계정"
      description="관리자(구매 담당자) 계정을 등록하고 정지합니다. 한 계정은 한 가지 역할만 가지므로, 관리자가 평가위원을 겸하면 평가위원 계정을 따로 만듭니다."
    />
  )
}
