/**
 * 대시보드(A-01)의 진행 중 사업 카드: 제출 현황 막대, 아직 제출하지 않은 위원, 승인 대기 건수.
 * 사용 예: <OpenProjectCard summary={projectSummary} />
 */
import { Link } from 'react-router'
import { api } from '../../api'
import type { ProjectSummary } from '../../api'
import { paths } from '../../app'
import { useApiQuery } from '../../hooks'
import { Badge, ButtonLink, Card, formatDateTime, StatusBadge } from '../../ui'
import { SubmitBar } from './SubmitBar'
import './results.css'

export function OpenProjectCard({ summary }: { summary: ProjectSummary }) {
  const { project } = summary
  // 미제출 위원의 이름을 보여주기 위해 진행현황을 읽는다(점수는 들어 있지 않다).
  const progress = useApiQuery(() => api.getProgress(project.id), [project.id])
  const waiting = progress.data?.rows.filter((row) => row.projectEvaluator.status === 'ACTIVE' && !row.allSubmitted)
  const conflictCount =
    progress.data?.rows.filter((row) => row.projectEvaluator.status === 'ACTIVE' && row.pledgeState === 'CONFLICT').length ?? 0
  const allSubmitted = summary.evaluatorCount > 0 && summary.submittedCount >= summary.evaluatorCount

  return (
    <Card
      headingLevel={3}
      title={
        <Link to={paths.admin.project(project.id, 'progress')} className="results-project-card__name">
          {project.name}
        </Link>
      }
      description={`사업번호 ${project.code} · ${summary.departmentName} · 평가 일시 ${formatDateTime(project.evalAt, '미정')}`}
      actions={
        <>
          <StatusBadge kind="projectStatus" value={project.status} />
          {!project.isPublished && <Badge tone="warning">게시 중지</Badge>}
        </>
      }
      footer={
        <div className="row">
          <ButtonLink to={paths.admin.project(project.id, 'progress')} size="sm">
            진행현황
          </ButtonLink>
          <ButtonLink to={paths.admin.project(project.id, 'results')} size="sm" variant={allSubmitted ? 'primary' : 'secondary'}>
            집계·순위
          </ButtonLink>
          {summary.pendingRequestCount > 0 && (
            <ButtonLink to={paths.admin.project(project.id, 'changes')} size="sm">
              변경 요청 {summary.pendingRequestCount}건
            </ButtonLink>
          )}
        </div>
      }
    >
      <div className="stack stack--sm">
        <SubmitBar submitted={summary.submittedCount} total={summary.evaluatorCount} />
        <div className="text-sm">
          <span className="text-muted">미제출 위원 </span>
          {summary.evaluatorCount === 0 ? (
            <span className="text-danger">평가에 참여하는 위원이 없습니다</span>
          ) : waiting === undefined ? (
            <span>{summary.evaluatorCount - summary.submittedCount}명</span>
          ) : waiting.length === 0 ? (
            <span className="text-success">없음(전원 제출)</span>
          ) : (
            <span>
              {waiting.length}명: {waiting.map((row) => row.userName).join(', ')}
            </span>
          )}
        </div>
        {(conflictCount > 0 || summary.pendingRequestCount > 0) && (
          <div className="row">
            {conflictCount > 0 && <Badge tone="danger">이해충돌 신고 {conflictCount}명</Badge>}
            {summary.pendingRequestCount > 0 && <Badge tone="warning">승인 대기 {summary.pendingRequestCount}건</Badge>}
          </div>
        )}
      </div>
    </Card>
  )
}
