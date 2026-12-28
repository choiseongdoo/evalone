/**
 * 화면 경로(docs/01-menu.md). 화면에서 주소를 직접 이어 붙이지 말고 여기 것을 쓴다.
 * 사용 예: navigate(paths.admin.project(project.id, 'criteria')), <Link to={paths.eval.vendor(projectId, pvId)}>
 */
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

/** 역할의 첫 화면. 관리자는 /admin, 평가위원은 /eval */
export function homePathFor(role: Role): string {
  return role === 'ADMIN' ? paths.admin.home : paths.eval.home
}
