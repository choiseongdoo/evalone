/**
 * 화면 경로(docs/01-menu.md). 화면에서 주소를 직접 이어 붙이지 말고 여기 것을 쓴다.
 * 사용 예: navigate(paths.admin.project(project.id, 'criteria')), <Link to={paths.eval.vendor(projectId, pvId)}>
 */
import { isAdminRole } from '../domain/types'
import type { Id, Role } from '../domain/types'

/** 사업 상세의 탭(A-03 ~ A-11) */
export type ProjectTabKey =
  | 'info'
  | 'criteria'
  | 'vendors'
  | 'evaluators'
  | 'base-scores'
  | 'progress'
  | 'results'
  | 'changes'
  | 'reports'

/** 평가위원의 사업 안 단계(E-02 ~ E-07). 업체별 평가 화면은 paths.eval.vendor를 쓴다. */
export type EvalStepKey = 'pledge' | 'guide' | 'review' | 'done' | 'change-request'

export const paths = {
  login: '/login',
  password: '/password',
  admin: {
    home: '/admin',
    projects: '/admin/projects',
    projectNew: '/admin/projects/new',
    project: (projectId: Id, tab: ProjectTabKey = 'info') => `/admin/projects/${projectId}/${tab}`,
    evaluators: '/admin/evaluators',
    vendors: '/admin/vendors',
    pledgeTemplates: '/admin/pledge-templates',
    priceFormulas: '/admin/price-formulas',
    changeRequests: '/admin/change-requests',
    departments: '/admin/departments',
    accounts: '/admin/accounts',
    auditLogs: '/admin/audit-logs',
  },
  eval: {
    home: '/eval',
    /** 단계를 주지 않으면 사업의 첫 주소(/eval/projects/:id) */
    project: (projectId: Id, step?: EvalStepKey) => `/eval/projects/${projectId}${step ? `/${step}` : ''}`,
    /** E-04 평가: 업체별 주소 */
    vendor: (projectId: Id, projectVendorId: Id) => `/eval/projects/${projectId}/vendors/${projectVendorId}`,
  },
} as const

/** 역할의 첫 화면. 전체관리자와 부서관리자는 /admin, 평가위원은 /eval */
export function homePathFor(role: Role): string {
  return isAdminRole(role) ? paths.admin.home : paths.eval.home
}

/**
 * 로그인(또는 첫 비밀번호 변경)을 마친 뒤 돌아갈 주소. 라우터의 state에 { from: 주소 }로 넘어온다.
 * 자기 화면군의 주소일 때만 쓰고, 아니면 null. 안내 메일의 평가 화면 링크로 들어온 위원이 그 화면으로 가게 한다.
 */
export function returnPathFor(role: Role, state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from
  if (typeof from !== 'string') return null
  const home = homePathFor(role)
  return from === home || from.startsWith(`${home}/`) ? from : null
}
