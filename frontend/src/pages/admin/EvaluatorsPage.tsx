/** A-12 평가위원 관리: 내부·외부 평가위원을 등록·수정하고, 임시 비밀번호를 발급하고, 계정을 정지한다. */
import { UserManager } from '../../features/masters/users/UserManager'

export default function EvaluatorsPage() {
  return (
    <UserManager
      role="EVALUATOR"
      title="평가위원 관리"
      description="내부·외부 평가위원을 등록하고 계정을 발급·정지합니다. 사업에 배정하는 일은 각 사업의 평가위원 탭에서 합니다."
      allowEdit
      allowResetPassword
    />
  )
}
