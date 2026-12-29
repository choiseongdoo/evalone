/**
 * 사업 상세의 틀: 사업명, 상태 배지, 다음에 할 일, 탭(A-03 ~ A-11). 탭 화면은 Outlet 자리에 그려진다.
 * 탭 화면에서는 const { summary, reload } = useProjectContext() 로 사업 정보를 받는다.
 */
import { Suspense, useMemo } from 'react'
import { Link, Outlet, useLocation, useParams } from 'react-router'
import { api } from '../api'
import { ApiError } from '../api/contract'
import { useApiQuery } from '../hooks/useApiQuery'
import { Badge, StatusBadge } from '../ui/Badge'
import { Button, ButtonLink } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { formatDateTime } from '../ui/format'
import { Notice } from '../ui/Notice'
import { Spinner } from '../ui/Spinner'
import { NavTabs } from '../ui/Tabs'
import { paths } from './paths'
import { ProjectContext } from './projectContext'
import type { ProjectContextValue } from './projectContext'
import { nextActionFor, projectTabsFor, TAB_LOCKED_REASON } from './projectTabs'

export function ProjectLayout() {
  const params = useParams()
  const location = useLocation()
  const projectId = Number(params.id)
  const validId = Number.isInteger(projectId) && projectId > 0

  const query = useApiQuery(() => api.getProject(projectId), [projectId], { enabled: validId })
  const summary = query.data
  const reload = query.reload

  const contextValue = useMemo<ProjectContextValue | null>(
    () => (summary ? { summary, reload } : null),
    [summary, reload],
  )

  const backLink = (
    <Link to={paths.admin.projects} className="app-project__back">
      ‹ 사업 목록
    </Link>
  )

  // 보고 있던 사업이 다른 부서로 넘어가면 이전 자료가 남아 있어도 더 보여주지 않는다.
  // 없는 사업과 볼 수 없는 사업을 구별해 알리지 않는다(docs/01-menu.md 1.4).
  if (!validId || (query.error instanceof ApiError && query.error.code === 'NOT_FOUND')) {
    return (
      <EmptyState
        title="사업을 찾을 수 없습니다."
        description="주소가 잘못되었거나 관리하는 사업이 아닙니다."
        action={<ButtonLink to={paths.admin.projects}>사업 목록으로 가기</ButtonLink>}
      />
    )
  }

  if (!summary || !contextValue) {
    if (query.error) {
      return (
        <div className="stack">
          {backLink}
          <Notice
            tone="danger"
            title="사업 정보를 불러오지 못했습니다."
            actions={<Button onClick={() => void reload()}>다시 시도</Button>}
          >
            {query.error.message}
          </Notice>
        </div>
      )
    }
    return <Spinner block label="사업 정보를 불러오는 중입니다" />
  }

  const { project } = summary
  const tabs = projectTabsFor(project.status)
  const next = nextActionFor(summary)
  // /admin/projects/:id/<탭>
  const currentTabKey = location.pathname.split('/')[4] ?? ''
  const currentTab = tabs.find((tab) => tab.key === currentTabKey)

  return (
    <ProjectContext.Provider value={contextValue}>
      <div className="app-project">
        <header className="app-project__header">
          {backLink}
          <div className="app-project__title">
            <h1>{project.name}</h1>
            <StatusBadge kind="projectStatus" value={project.status} />
            {!project.isPublished && <Badge tone="warning">게시 중지</Badge>}
          </div>
          <div className="app-project__meta">
            <span>사업번호 {project.code}</span>
            <span>발주부서 {summary.departmentName}</span>
            <span>평가 일시 {formatDateTime(project.evalAt, '미정')}</span>
            <span>참가업체 {summary.vendorCount}곳</span>
            <span>
              평가위원 {summary.evaluatorCount}명
              {project.status !== 'DRAFT' && ` (제출 ${summary.submittedCount}명)`}
            </span>
          </div>
          <Notice
            tone={next.tone}
            title="다음에 할 일"
            actions={
              next.tab && next.tab !== currentTabKey ? (
                <ButtonLink to={paths.admin.project(project.id, next.tab)} size="sm">
                  {next.linkLabel}
                </ButtonLink>
              ) : undefined
            }
          >
            {next.text}
          </Notice>
        </header>

        <NavTabs
          label="사업 상세 메뉴"
          items={tabs.map((tab) => ({
            to: paths.admin.project(project.id, tab.key),
            label: tab.label,
            disabled: tab.disabled,
            disabledReason: tab.disabledReason,
          }))}
        />

        <div className="app-project__body">
          {currentTab?.disabled ? (
            <EmptyState
              title={`${currentTab.label} 탭은 아직 쓸 수 없습니다.`}
              description={TAB_LOCKED_REASON}
              action={<ButtonLink to={paths.admin.project(project.id, 'info')}>기본정보로 가기</ButtonLink>}
            />
          ) : (
            <Suspense fallback={<Spinner block />}>
              <Outlet />
            </Suspense>
          )}
        </div>
      </div>
    </ProjectContext.Provider>
  )
}
