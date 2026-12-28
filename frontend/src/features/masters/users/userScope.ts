/**
 * 계정의 부서 표시와 부서별 거르기, 부서관리자가 고칠 수 있는 계정인지의 판단.
 * 권한은 API가 다시 검사한다. 여기서는 버튼을 잠그고 이유를 보여주는 데만 쓴다.
 */
import type { Department, Id, Role, User } from '../../../domain/types'

/** 관리 부서가 없는 평가위원(모든 부서가 함께 쓴다) */
export const COMMON_POOL_LABEL = '공용(모든 부서)'
export const COMMON_POOL_LOCKED_REASON = '공용 위원의 계정은 전체관리자만 고칠 수 있습니다.'

/** 부서 필터 값: 전체, 부서 없음(공용 위원 또는 전체관리자), 부서 id */
export type DepartmentFilter = 'ALL' | 'NONE' | `${number}`

export function matchesDepartment(user: Pick<User, 'departmentId'>, filter: DepartmentFilter): boolean {
  if (filter === 'ALL') return true
  if (filter === 'NONE') return user.departmentId === null
  return String(user.departmentId) === filter
}

/** 표의 부서 칸. 전체관리자는 부서가 없고, 부서가 없는 평가위원은 공용 위원이다. */
export function departmentText(user: Pick<User, 'role' | 'departmentId'>, departments: Department[]): string {
  if (user.departmentId === null) return user.role === 'EVALUATOR' ? COMMON_POOL_LABEL : '-'
  return departments.find((row) => row.id === user.departmentId)?.name ?? '-'
}

/** 이 계정을 고칠 수 없으면 그 이유 */
export function manageLockedReason(
  me: { role: Role; departmentId: Id | null } | null,
  target: Pick<User, 'departmentId'>,
): string | undefined {
  if (me === null || me.role === 'ADMIN') return undefined
  return target.departmentId !== null && target.departmentId === me.departmentId ? undefined : COMMON_POOL_LOCKED_REASON
}
