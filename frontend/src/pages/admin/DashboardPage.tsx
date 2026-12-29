/**
 * A-01 대시보드: 진행 중인 사업(제출 현황), 미제출 위원, 승인 대기 건, 최근 활동을 한눈에 본다.
 * 부서관리자에게는 API가 자기 부서 사업의 것만 준다.
 */
import { Link } from 'react-router'
import { api } from '../../api'
import type { ProjectSummary } from '../../api'
import { paths, useAuth } from '../../app'
import { auditActionLabel } from '../../features/results/auditLabels'
import { OpenProjectCard } from '../../features/results/OpenProjectCard'
import '../../features/results/results.css'
import { useApiQuery } from '../../hooks'
import {
  Badge,
  ButtonLink,
  Card,
  cx,
  EmptyState,
  formatDateTime,
  PageHeader,
  QueryView,
  StatusBadge,
  Table,
} from '../../ui'

/** 승인 대기 목록은 몇 건만 보여주고 나머지는 A-15에서 본다. */
const PENDING_PREVIEW = 5
/** 최근 활동은 최근 몇 건만 보여주고 나머지는 A-17에서 본다. */
const RECENT_LOGS = 10

export default function DashboardPage() {
  const { user } = useAuth()
  const deptAdmin = user?.role === 'DEPT_ADMIN'
  const dashboard = useApiQuery(() => api.getDashboard(), [])

  return (
    <div className="stack stack--lg">
      <PageHeader
        title="대시보드"
        description={
          deptAdmin
            ? `${user.departmentName ?? '우리 부서'} 사업의 진행 상황, 아직 제출하지 않은 위원, 승인 대기 건을 한눈에 봅니다.`
            : '진행 중인 사업, 아직 제출하지 않은 위원, 승인 대기 건을 한눈에 봅니다.'
        }
      />
      <QueryView query={dashboard} loadingLabel="대시보드를 불러오는 중입니다">
        {({ projects, pendingRequests, recentLogs }) => {
          const openProjects = projects.filter((item) => item.project.status === 'OPEN')
          const otherProjects = projects.filter((item) => item.project.status !== 'OPEN')
          const draftCount = projects.filter((item) => item.project.status === 'DRAFT').length
          const waitingCount = openProjects.reduce(
            (sum, item) => sum + Math.max(0, item.evaluatorCount - item.submittedCount),
            0,
          )
          const projectName = new Map(projects.map((item) => [item.project.id, item.project.name]))

          return (
            <>
              <div className="results-tiles">
                <Link to={paths.admin.projects} className="results-tile">
                  <span className="results-tile__label">평가중인 사업</span>
                  <span className="results-tile__value">{openProjects.length}건</span>
                </Link>
                <div className="results-tile">
                  <span className="results-tile__label">미제출 위원(평가중인 사업)</span>
                  <span className={cx('results-tile__value', waitingCount > 0 && 'results-tile__value--warning')}>
                    {waitingCount}명
                  </span>
                </div>
                <Link to={paths.admin.changeRequests} className="results-tile">
                  <span className="results-tile__label">승인 대기 변경 요청</span>
                  <span className={cx('results-tile__value', pendingRequests.length > 0 && 'results-tile__value--warning')}>
                    {pendingRequests.length}건
                  </span>
                </Link>
                <Link to={paths.admin.projects} className="results-tile">
                  <span className="results-tile__label">준비 중인 사업</span>
                  <span className="results-tile__value">{draftCount}건</span>
                </Link>
              </div>

              <section className="stack stack--sm" aria-labelledby="dashboard-open-projects">
                <h2 id="dashboard-open-projects">진행 중인 사업</h2>
                {openProjects.length === 0 ? (
                  <EmptyState
                    title="평가중인 사업이 없습니다."
                    description="사업을 준비한 뒤 기본정보에서 평가를 개시하면 여기에 제출 현황이 나타납니다."
                    action={<ButtonLink to={paths.admin.projects}>사업 목록으로 가기</ButtonLink>}
                  />
                ) : (
                  <div className="results-project-grid">
                    {openProjects.map((item) => (
                      <OpenProjectCard key={item.project.id} summary={item} />
                    ))}
                  </div>
                )}
              </section>

              {otherProjects.length > 0 && (
                <Card title="그 밖의 사업" description="준비 중이거나 결과가 확정된 사업입니다." flush>
                  <Table
                    caption="준비 중이거나 확정된 사업"
                    rows={otherProjects}
                    rowKey={(item) => item.project.id}
                    columns={[
                      {
                        key: 'name',
                        header: '사업명',
                        render: (item) => <Link to={paths.admin.project(item.project.id)}>{item.project.name}</Link>,
                      },
                      { key: 'code', header: '사업번호', nowrap: true, render: (item) => item.project.code },
                      ...(deptAdmin
                        ? []
                        : [{ key: 'department', header: '발주부서', render: (item: ProjectSummary) => item.departmentName }]),
                      {
                        key: 'status',
                        header: '상태',
                        align: 'center',
                        render: (item) => (
                          <>
                            <StatusBadge kind="projectStatus" value={item.project.status} />
                            {!item.project.isPublished && (
                              <>
                                {' '}
                                <Badge tone="warning">게시 중지</Badge>
                              </>
                            )}
                          </>
                        ),
                      },
                      {
                        key: 'evalAt',
                        header: '평가 일시',
                        nowrap: true,
                        render: (item) => formatDateTime(item.project.evalAt, '미정'),
                      },
                      { key: 'vendors', header: '참가업체', align: 'right', render: (item) => `${item.vendorCount}곳` },
                      { key: 'evaluators', header: '평가위원', align: 'right', render: (item) => `${item.evaluatorCount}명` },
                    ]}
                  />
                </Card>
              )}

              <div className="split">
                <Card
                  title={`승인 대기 변경 요청 ${pendingRequests.length}건`}
                  description="평가위원이 제출한 평가를 고치려면 관리자의 승인이 필요합니다."
                  actions={
                    <ButtonLink to={paths.admin.changeRequests} size="sm" variant={pendingRequests.length > 0 ? 'primary' : 'secondary'}>
                      변경요청 승인으로 가기
                    </ButtonLink>
                  }
                  flush
                >
                  <Table
                    caption="승인 대기 변경 요청"
                    rows={pendingRequests.slice(0, PENDING_PREVIEW)}
                    rowKey={(item) => item.request.id}
                    empty="승인을 기다리는 변경 요청이 없습니다."
                    columns={[
                      {
                        key: 'project',
                        header: '사업',
                        render: (item) => <Link to={paths.admin.project(item.projectId, 'changes')}>{item.projectName}</Link>,
                      },
                      {
                        key: 'target',
                        header: '대상 평가',
                        nowrap: true,
                        render: (item) => `${item.evaluatorName} → ${item.vendorName}`,
                      },
                      { key: 'by', header: '요청자', nowrap: true, render: (item) => item.requestedByName },
                      {
                        key: 'at',
                        header: '요청 시각',
                        nowrap: true,
                        render: (item) => formatDateTime(item.request.requestedAt),
                      },
                    ]}
                    footer={
                      pendingRequests.length > PENDING_PREVIEW ? (
                        <tr>
                          <td colSpan={4}>그 밖에 {pendingRequests.length - PENDING_PREVIEW}건이 더 있습니다.</td>
                        </tr>
                      ) : undefined
                    }
                  />
                </Card>

                <Card
                  title="최근 활동"
                  actions={
                    // 접속·변경 기록(A-17)은 전체관리자만 볼 수 있다.
                    deptAdmin ? undefined : (
                      <ButtonLink to={paths.admin.auditLogs} size="sm">
                        전체 기록
                      </ButtonLink>
                    )
                  }
                >
                  {recentLogs.length === 0 ? (
                    <p className="text-muted">아직 기록이 없습니다.</p>
                  ) : (
                    <ul className="results-log-list">
                      {recentLogs.slice(0, RECENT_LOGS).map((log) => (
                        <li key={log.id}>
                          <span className="results-log-list__time">{formatDateTime(log.createdAt)}</span>
                          <span>
                            <strong>{log.actorName ?? '(알 수 없음)'}</strong> {auditActionLabel(log.action)}
                            {log.projectId !== null && projectName.has(log.projectId) && (
                              <span className="results-cell-sub">{projectName.get(log.projectId)}</span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </>
          )
        }}
      </QueryView>
    </div>
  )
}
