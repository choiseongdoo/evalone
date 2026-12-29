/**
 * 변경 요청 목록과 승인·반려. A-10(사업별)과 A-15(전체 사업의 승인 대기)가 함께 쓴다.
 * 사용 예: <ChangeRequestTable items={requests} showProject empty="승인 대기 중인 요청이 없습니다." />
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { api } from '../../api'
import type { ChangeRequestView } from '../../api'
import { paths, useAuth } from '../../app'
import { useRunAction } from '../../hooks'
import { Button, formatDateTime, StatusBadge, TableScroll, useConfirm } from '../../ui'
import './results.css'

export interface ChangeRequestTableProps {
  items: ChangeRequestView[]
  /** 사업 열을 보여준다(A-15) */
  showProject?: boolean
  /** 요청이 없을 때의 문구 */
  empty?: ReactNode
}

const OWN_REQUEST_REASON = '본인이 등록한 요청은 다른 관리자가 처리합니다.'
const OWN_REQUEST_DEPT_HINT = '우리 부서에 다른 관리자가 없으면 전체관리자가 처리합니다.'
const CONFIRMED_REASON = '결과가 확정된 사업입니다. 승인하려면 먼저 집계·순위에서 확정을 취소하세요.'

export function ChangeRequestTable({ items, showProject = false, empty = '변경 요청이 없습니다.' }: ChangeRequestTableProps) {
  const { user } = useAuth()
  const confirm = useConfirm()
  const { run, pending } = useRunAction()

  async function approve(item: ChangeRequestView) {
    const { confirmed, reason } = await confirm({
      title: '변경 요청 승인',
      message: [
        `${item.evaluatorName} 위원의 ${item.vendorName} 평가를 다시 열어 점수를 고칠 수 있게 합니다.`,
        '위원이 다시 제출할 때까지 이 평가는 집계에서 빠지고, 결과를 확정할 수 없습니다.',
        `요청 사유: ${item.request.reason}`,
      ].join('\n'),
      confirmLabel: '승인',
      reason: { label: '검토 의견', placeholder: '승인하는 이유를 적어 주세요. 위원에게 보이므로 업체명은 적지 마세요.' },
    })
    if (!confirmed) return
    await run(() => api.approveChangeRequest(item.request.id, reason), {
      successMessage: '변경 요청을 승인했습니다. 해당 평가가 재평가중으로 바뀌었습니다.',
    })
  }

  async function reject(item: ChangeRequestView) {
    const { confirmed, reason } = await confirm({
      title: '변경 요청 반려',
      message: [
        `${item.evaluatorName} 위원의 ${item.vendorName} 평가에 대한 변경 요청을 반려합니다. 평가는 그대로 잠겨 있습니다.`,
        `요청 사유: ${item.request.reason}`,
      ].join('\n'),
      tone: 'danger',
      confirmLabel: '반려',
      reason: { label: '반려 사유', placeholder: '반려하는 이유를 적어 주세요. 위원에게 보이므로 업체명은 적지 마세요.' },
    })
    if (!confirmed) return
    await run(() => api.rejectChangeRequest(item.request.id, reason), { successMessage: '변경 요청을 반려했습니다.' })
  }

  const columnCount = showProject ? 8 : 7

  return (
    <TableScroll label="변경 요청 목록">
      <table className="ui-table">
        <caption className="visually-hidden">변경 요청 목록</caption>
        <thead>
          <tr>
            <th scope="col" className="is-center">
              번호
            </th>
            {showProject && <th scope="col">사업</th>}
            <th scope="col">요청</th>
            <th scope="col">대상 평가</th>
            <th scope="col">사유</th>
            <th scope="col" className="is-center">
              상태
            </th>
            <th scope="col">처리</th>
            <th scope="col">승인·반려</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && (
            <tr>
              <td colSpan={columnCount} className="ui-table__empty">
                {empty}
              </td>
            </tr>
          )}
          {items.map((item) => {
            const { request } = item
            const waiting = request.status === 'REQUESTED'
            const own = user !== null && request.requestedBy === user.id
            const confirmedProject = item.projectStatus === 'CONFIRMED'
            const requestedByEvaluator = item.requestedByName === item.evaluatorName
            return (
              <tr key={request.id}>
                <td className="is-center is-nowrap">{request.id}</td>
                {showProject && (
                  <td>
                    <Link to={paths.admin.project(item.projectId, 'changes')}>{item.projectName}</Link>
                    <span className="results-cell-sub">
                      <StatusBadge kind="projectStatus" value={item.projectStatus} />
                    </span>
                  </td>
                )}
                <td className="is-nowrap">
                  {item.requestedByName}
                  {!requestedByEvaluator && <span className="results-cell-sub nowrap">관리자가 대신 등록</span>}
                  <span className="results-cell-sub nowrap">{formatDateTime(request.requestedAt)}</span>
                </td>
                <td className="is-nowrap">
                  {item.evaluatorName}
                  <span className="results-cell-sub nowrap">업체: {item.vendorName}</span>
                </td>
                <td className="results-reason">{request.reason}</td>
                <td className="is-center">
                  <StatusBadge kind="changeRequestStatus" value={request.status} />
                </td>
                <td>
                  {request.reviewedBy === null ? (
                    request.status !== 'CANCELLED' && <span className="text-muted">-</span>
                  ) : (
                    <>
                      <span className="nowrap">
                        {item.reviewedByName ?? '-'} · {formatDateTime(request.reviewedAt)}
                      </span>
                      <span className="results-cell-sub results-wrap">
                        {request.status === 'REJECTED' ? '반려 사유' : '검토 의견'}: {request.reviewComment ?? '-'}
                      </span>
                      {request.status === 'COMPLETED' && (
                        <span className="results-cell-sub">다시 제출 {formatDateTime(request.completedAt)}</span>
                      )}
                    </>
                  )}
                  {request.status === 'CANCELLED' && (
                    <span className="results-cell-sub">평가 초기화로 종료 {formatDateTime(request.completedAt)}</span>
                  )}
                </td>
                <td>
                  {waiting && own ? (
                    <span className="results-cell-sub">
                      {OWN_REQUEST_REASON}
                      {user?.role === 'DEPT_ADMIN' && ` ${OWN_REQUEST_DEPT_HINT}`}
                    </span>
                  ) : waiting ? (
                    <div className="stack stack--sm">
                      <div className="row">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={confirmedProject || pending}
                          title={confirmedProject ? CONFIRMED_REASON : undefined}
                          onClick={() => void approve(item)}
                        >
                          승인
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={pending}
                          onClick={() => void reject(item)}
                        >
                          반려
                        </Button>
                      </div>
                      {confirmedProject && <span className="results-cell-sub">{CONFIRMED_REASON}</span>}
                    </div>
                  ) : request.status === 'APPROVED' ? (
                    <span className="results-cell-sub">위원이 다시 제출하면 완료됩니다.</span>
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
  )
}
