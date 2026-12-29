/**
 * A-08 진행현황: 위원 × 업체 진행상태 표. 10초마다 자동으로 갱신한다.
 * 칸에는 점수가 아니라 상태와 입력한 항목 수만 보인다(docs/02-process.md 2.2 다).
 */
import { useState } from 'react'
import { api } from '../../../api'
import type { ProgressRow, ProgressView } from '../../../api'
import { useProjectContext } from '../../../app'
import { LABELS } from '../../../domain/types'
import { unsubmittedMailPath } from '../../../features/mail/mailModel'
import '../../../features/results/results.css'
import { SubmitBar } from '../../../features/results/SubmitBar'
import { PublishCard } from '../../../features/setup/PublishCard'
import { useApiQuery, useRunAction } from '../../../hooks'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  cx,
  formatDateTime,
  formatTime,
  Notice,
  QueryView,
  StatusBadge,
  TableScroll,
  useConfirm,
} from '../../../ui'

const POLL_MS = 10_000

export default function ProgressTab() {
  const { summary } = useProjectContext()
  const projectId = summary.project.id
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null)
  const progress = useApiQuery(
    async () => {
      const view = await api.getProgress(projectId)
      setRefreshedAt(new Date())
      return view
    },
    [projectId],
    { pollMs: POLL_MS },
  )

  return (
    <QueryView query={progress} loadingLabel="진행현황을 불러오는 중입니다">
      {(view) => <ProgressBody view={view} refreshedAt={refreshedAt} stale={progress.error !== null} />}
    </QueryView>
  )
}

function ProgressBody({ view, refreshedAt, stale }: { view: ProgressView; refreshedAt: Date | null; stale: boolean }) {
  const { project } = view
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const locked = project.status === 'CONFIRMED'
  const conflictRows = view.rows.filter(
    (row) => row.pledgeState === 'CONFLICT' && row.projectEvaluator.status === 'ACTIVE',
  )
  // 이해충돌 신고 내용을 보여주기 위해, 신고한 위원이 있을 때만 서약 내용을 읽는다.
  const evaluators = useApiQuery(() => api.listProjectEvaluators(project.id), [project.id], {
    enabled: conflictRows.length > 0,
  })
  const conflictDetail = (projectEvaluatorId: number): string | null => {
    const found = evaluators.data?.find((item) => item.projectEvaluator.id === projectEvaluatorId)
    const pledge = found?.pledges.find((item) => item.pledgeType === 'CONFLICT' && item.hasConflict === true)
    return pledge?.conflictDetail ?? null
  }

  async function exclude(row: ProgressRow) {
    const { confirmed, reason } = await confirm({
      title: '평가위원 제외',
      message: `${row.userName} 위원을 이 사업의 평가에서 제외합니다.\n제외된 위원의 평가는 집계에서 빠지고 기록은 남습니다.`,
      tone: 'danger',
      confirmLabel: '제외',
      reason: { label: '제외 사유', placeholder: '예: 이해충돌 신고(참가업체 자문 이력)' },
    })
    if (!confirmed) return
    await run(() => api.excludeEvaluator(row.projectEvaluator.id, reason), {
      successMessage: `${row.userName} 위원을 제외했습니다.`,
    })
  }

  async function resetPledges(row: ProgressRow) {
    const { confirmed } = await confirm({
      title: '서약 초기화',
      message: `${row.userName} 위원이 낸 보안서약서와 이해충돌 확인서를 무효로 하고 다시 받습니다.\n잘못 골라 "해당 있음"으로 제출한 경우에 씁니다. 초기화한 사실은 기록에 남습니다.`,
      confirmLabel: '서약 초기화',
    })
    if (!confirmed) return
    await run(() => api.resetPledges(row.projectEvaluator.id), {
      successMessage: `${row.userName} 위원의 서약을 초기화했습니다. 위원이 다시 서약해야 합니다.`,
    })
  }

  async function resetEvaluations(row: ProgressRow) {
    const { confirmed, reason } = await confirm({
      title: '평가 초기화',
      message: `${row.userName} 위원이 이 사업에서 입력한 모든 업체의 점수, 의견, 최종제출을 지우고 처음부터 다시 평가하게 합니다. 되돌릴 수 없습니다.\n진행 중인 변경 요청은 끝나고, 서약서는 그대로 유효합니다.\n제출되어 있던 점수와 사유는 변경요청·이력에 기록으로 남습니다.`,
      tone: 'danger',
      confirmLabel: '평가 초기화',
      cancelLabel: '닫기',
      reason: { label: '초기화 사유', placeholder: '예: 다른 업체의 제안서를 보고 평가함' },
    })
    if (!confirmed) return
    await run(() => api.resetEvaluations(row.projectEvaluator.id, reason), {
      successMessage: `${row.userName} 위원의 평가를 초기화했습니다. 위원이 처음부터 다시 평가해야 합니다.`,
    })
  }

  const lockedReason = '결과가 확정된 사업입니다. 먼저 확정을 취소해야 합니다.'

  return (
    <div className="stack">
      <Card>
        <div className="results-progress-head">
          <div className="stack stack--sm grow">
            <div className="results-progress-head__count">
              제출 {view.submittedCount} / {view.activeCount}명
            </div>
            <SubmitBar submitted={view.submittedCount} total={view.activeCount} labelHidden />
            {project.status === 'OPEN' && view.submittedCount < view.activeCount && (
              <div>
                <ButtonLink to={unsubmittedMailPath(project.id)} size="sm" variant="ghost">
                  아직 제출하지 않은 위원에게 안내 메일 쓰기(선택)
                </ButtonLink>
              </div>
            )}
          </div>
          <div className="text-muted text-sm text-right" aria-live="off">
            <div>10초마다 갱신</div>
            <div>마지막 갱신 {refreshedAt ? formatTime(refreshedAt) : '-'}</div>
          </div>
        </div>
      </Card>

      <PublishCard project={project} />

      {stale && (
        <Notice tone="warning" title="최신 상태를 불러오지 못했습니다.">
          아래 표는 마지막으로 불러온 내용입니다. 잠시 후 자동으로 다시 시도합니다.
        </Notice>
      )}

      {conflictRows.length > 0 && (
        <Notice tone="danger" title={`이해충돌 "해당 있음"으로 제출한 평가위원이 ${conflictRows.length}명 있습니다.`}>
          <p>
            이 위원은 평가 화면으로 넘어가지 못하고 기다리고 있습니다. 내용을 확인해 위원을 제외하거나, 잘못 고른 경우 서약을
            초기화해 다시 받으세요.
          </p>
          <ul>
            {conflictRows.map((row) => (
              <li key={row.projectEvaluator.id}>
                <strong>{row.userName}</strong>
                {': '}
                <span className="results-wrap">
                  {conflictDetail(row.projectEvaluator.id) ?? (evaluators.loading ? '내용을 불러오는 중입니다' : '(내용 없음)')}
                </span>
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <TableScroll stickyFirstColumn label="위원별 진행상태">
        <table className="ui-table">
          <caption className="visually-hidden">위원별·업체별 평가 진행상태. 점수는 표시하지 않습니다.</caption>
          <thead>
            <tr>
              <th scope="col">위원</th>
              <th scope="col" className="is-center">
                구분
              </th>
              <th scope="col" className="is-center">
                서약
              </th>
              {view.vendors.map((vendor) => (
                <th key={vendor.projectVendorId} scope="col" className="is-center">
                  {vendor.vendorName}
                </th>
              ))}
              <th scope="col" className="is-center">
                제출
              </th>
              <th scope="col">최근 접속</th>
              <th scope="col">조치</th>
            </tr>
          </thead>
          <tbody>
            {view.rows.length === 0 && (
              <tr>
                <td colSpan={view.vendors.length + 6} className="ui-table__empty">
                  배정된 평가위원이 없습니다.
                </td>
              </tr>
            )}
            {view.rows.map((row) => {
              const excluded = row.projectEvaluator.status === 'EXCLUDED'
              const conflict = !excluded && row.pledgeState === 'CONFLICT'
              return (
                <tr
                  key={row.projectEvaluator.id}
                  className={cx(conflict && 'results-row--conflict', excluded && 'results-row--excluded') || undefined}
                >
                  <th scope="row" className="is-nowrap">
                    {row.userName}
                    {row.affiliation && <span className="results-cell-sub">{row.affiliation}</span>}
                  </th>
                  <td className="is-center is-nowrap">
                    {row.evaluatorType ? LABELS.evaluatorType[row.evaluatorType] : '-'}
                  </td>
                  <td className="is-center">
                    <StatusBadge kind="pledgeState" value={row.pledgeState} />
                  </td>
                  {view.vendors.map((vendor) => {
                    const cell = row.cells.find((item) => item.projectVendorId === vendor.projectVendorId)
                    return (
                      <td key={vendor.projectVendorId} className="is-center is-nowrap">
                        {excluded || !cell || (conflict && cell.state === 'NOT_STARTED') ? (
                          <span className="text-muted">-</span>
                        ) : cell.state === 'DRAFT' ? (
                          <>
                            <StatusBadge kind="evaluationStatus" value="DRAFT" />{' '}
                            <span className="num" aria-label={`전체 ${cell.total}개 항목 중 ${cell.filled}개 입력`}>
                              {cell.filled}/{cell.total}
                            </span>
                          </>
                        ) : (
                          <StatusBadge kind="evaluationStatus" value={cell.state} />
                        )}
                      </td>
                    )
                  })}
                  <td className="is-center is-nowrap">
                    {excluded ? (
                      <StatusBadge kind="participationStatus" value="EXCLUDED" />
                    ) : row.allSubmitted ? (
                      <>
                        <Badge tone="success">완료</Badge>
                        <span className="results-cell-sub nowrap">{formatDateTime(row.projectEvaluator.submittedAt, '')}</span>
                      </>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </td>
                  <td className="is-nowrap">{formatDateTime(row.lastSeenAt)}</td>
                  <td>
                    {excluded ? (
                      <span className="results-cell-sub">제외 사유: {row.projectEvaluator.excludeReason ?? '-'}</span>
                    ) : conflict ? (
                      <div className="stack stack--sm">
                        <div className="row">
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={locked || pending}
                            title={locked ? lockedReason : undefined}
                            onClick={() => void exclude(row)}
                          >
                            제외
                          </Button>
                          <Button
                            size="sm"
                            disabled={locked || row.allSubmitted || pending}
                            title={locked ? lockedReason : undefined}
                            onClick={() => void resetPledges(row)}
                          >
                            서약 초기화
                          </Button>
                        </div>
                        {locked && <span className="results-cell-sub">{lockedReason}</span>}
                      </div>
                    ) : row.hasInput ? (
                      <Button
                        size="sm"
                        disabled={locked || pending}
                        title={locked ? lockedReason : undefined}
                        aria-label={`${row.userName} 위원의 평가 초기화`}
                        onClick={() => void resetEvaluations(row)}
                      >
                        평가 초기화
                      </Button>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>

      <div className="results-legend">
        <span>
          <StatusBadge kind="evaluationStatus" value="NOT_STARTED" /> 아직 입력하지 않음
        </span>
        <span>
          <StatusBadge kind="evaluationStatus" value="DRAFT" /> 입력한 항목 수 / 전체 정성 항목 수
        </span>
        <span>
          <StatusBadge kind="evaluationStatus" value="SUBMITTED" /> 최종제출함
        </span>
        <span>
          <StatusBadge kind="evaluationStatus" value="REOPENED" /> 변경 요청이 승인되어 다시 평가하는 중
        </span>
        <span>제출 전 평가의 점수는 관리자에게 보이지 않습니다. 진행 정도만 볼 수 있습니다.</span>
      </div>
    </div>
  )
}
