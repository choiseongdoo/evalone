/** A-12 평가위원 관리: 내부·외부 평가위원을 등록·수정하고, 임시 비밀번호를 발급하고, 계정을 정지한다. */
import { useAuth } from '../../app'
import { UserManager } from '../../features/masters/users/UserManager'
import type { Role } from '../../domain/types'

const ROLES: Role[] = ['EVALUATOR']

export default function EvaluatorsPage() {
  const { user } = useAuth()
  return (
    <UserManager
      roles={ROLES}
      noun="평가위원"
      title="평가위원 관리"
      description={
        user?.role === 'ADMIN'
          ? '내부·외부 평가위원을 등록하고 계정을 발급·정지합니다. 사업에 배정하는 일은 각 사업의 평가위원 탭에서 합니다.'
          : '공용 위원과 소속 부서 위원이 나옵니다. 사업에 배정하는 일은 각 사업의 평가위원 탭에서 합니다.'
      }
    />
  )
}
