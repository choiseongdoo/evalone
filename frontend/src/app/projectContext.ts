/**
 * 사업 상세 탭(A-03 ~ A-11)이 사업 정보를 받는 훅.
 * 사용 예: const { summary, reload } = useProjectContext(); const project = summary.project
 */
import { createContext, useContext } from 'react'
import type { ProjectSummary } from '../api/contract'

export interface ProjectContextValue {
  /** 사업 기본정보와 업체·위원·제출·승인 대기 수 */
  summary: ProjectSummary
  /** 사업 정보를 다시 불러온다(상태가 바뀌는 동작 뒤에. useRunAction으로 실행한 동작은 자동으로 반영된다) */
  reload: () => Promise<void>
}

export const ProjectContext = createContext<ProjectContextValue | null>(null)

export function useProjectContext(): ProjectContextValue {
  const value = useContext(ProjectContext)
  if (!value) throw new Error('useProjectContext는 사업 상세(ProjectLayout) 안의 화면에서만 쓸 수 있습니다.')
  return value
}
