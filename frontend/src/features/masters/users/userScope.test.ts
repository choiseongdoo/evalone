import { describe, expect, it } from 'vitest'
import type { Department } from '../../../domain/types'
import { COMMON_POOL_LABEL, COMMON_POOL_LOCKED_REASON, departmentText, manageLockedReason, matchesDepartment } from './userScope'

const at = '2027-01-01T00:00:00.000Z'
const departments: Department[] = [{ id: 2, name: '정보전산원', isActive: true, createdAt: at, updatedAt: at }]

describe('계정의 부서', () => {
  it('부서가 없는 평가위원은 공용 위원, 전체관리자는 부서 없음으로 보여준다', () => {
    expect(departmentText({ role: 'EVALUATOR', departmentId: null }, departments)).toBe(COMMON_POOL_LABEL)
    expect(departmentText({ role: 'ADMIN', departmentId: null }, departments)).toBe('-')
    expect(departmentText({ role: 'DEPT_ADMIN', departmentId: 2 }, departments)).toBe('정보전산원')
  })

  it('전체, 부서 없음, 부서별로 거른다', () => {
    const rows = [{ departmentId: null }, { departmentId: 2 }, { departmentId: 3 }]
    expect(rows.filter((row) => matchesDepartment(row, 'ALL'))).toHaveLength(3)
    expect(rows.filter((row) => matchesDepartment(row, 'NONE'))).toEqual([{ departmentId: null }])
    expect(rows.filter((row) => matchesDepartment(row, '2'))).toEqual([{ departmentId: 2 }])
  })

  it('부서관리자는 자기 부서 위원만 고칠 수 있고, 전체관리자는 모두 고칠 수 있다', () => {
    const dept = { role: 'DEPT_ADMIN' as const, departmentId: 2 }
    expect(manageLockedReason(dept, { departmentId: 2 })).toBeUndefined()
    expect(manageLockedReason(dept, { departmentId: null })).toBe(COMMON_POOL_LOCKED_REASON)
    expect(manageLockedReason({ role: 'ADMIN', departmentId: null }, { departmentId: null })).toBeUndefined()
  })
})
