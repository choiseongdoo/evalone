/**
 * 완료된 변경 요청의 항목별 변경 전·후 비교(변경이력). 변경이력은 고치거나 지울 수 없으므로 보기만 한다.
 * 사용 예: <ScoreChangeHistory items={requests.filter((r) => r.request.status === 'COMPLETED')} />
 */
import type { ChangeRequestView } from '../../api'
import { EmptyState, formatDateTime, formatNumber, TableScroll } from '../../ui'
import './results.css'

type Change = ChangeRequestView['changes'][number]

function scoreCell(score: number | null, gradeLabel: string | null): string {
  if (score === null) return '미입력'
  return gradeLabel ? `${gradeLabel} · ${formatNumber(score)}점` : `${formatNumber(score)}점`
}

function ChangeRows({ change }: { change: Change }) {
  const isOverall = change.criterionId === null
  const scoreChanged = change.oldScore !== change.newScore || change.oldGradeLabel !== change.newGradeLabel
  const commentChanged = (change.oldComment ?? '') !== (change.newComment ?? '')
  return (
    <tr>
      <th scope="row">{isOverall ? '종합의견' : (change.criterionName ?? `항목 #${change.criterionId}`)}</th>
      <td className="is-nowrap">{isOverall ? <span className="text-muted">-</span> : scoreCell(change.oldScore, change.oldGradeLabel)}</td>
      <td className={scoreChanged && !isOverall ? 'is-nowrap results-changed' : 'is-nowrap'}>
        {isOverall ? <span className="text-muted">-</span> : scoreCell(change.newScore, change.newGradeLabel)}
      </td>
      <td className="results-reason">{change.oldComment ?? ''}</td>
      <td className={commentChanged ? 'results-reason results-changed' : 'results-reason'}>
        {commentChanged ? (change.newComment ?? '(지움)') : <span className="text-muted">바뀌지 않음</span>}
      </td>
    </tr>
  )
}

export function ScoreChangeTable({ changes }: { changes: Change[] }) {
  return (
    <TableScroll label="항목별 변경 전·후">
      <table className="ui-table ui-table--dense">
        <caption className="visually-hidden">항목별 변경 전·후</caption>
        <thead>
          <tr>
            <th scope="col">평가항목</th>
            <th scope="col">변경 전 점수</th>
            <th scope="col">변경 후 점수</th>
            <th scope="col">변경 전 의견</th>
            <th scope="col">변경 후 의견</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => (
            <ChangeRows key={change.id} change={change} />
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

export function ScoreChangeHistory({ items }: { items: ChangeRequestView[] }) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="변경이력이 없습니다."
        description="변경 요청이 승인되고 평가위원이 다시 제출하면, 바뀐 항목의 변경 전·후 값이 여기에 남습니다."
      />
    )
  }
  return (
    <div>
      {items.map((item) => {
        const changedAt = item.changes[0]?.changedAt ?? item.request.completedAt
        return (
          <section key={item.request.id} className="results-request-block stack stack--sm">
            <h3 className="text-bold">
              요청 {item.request.id} · {item.evaluatorName} → {item.vendorName}
            </h3>
            <dl className="results-meta text-sm">
              <div>
                <dt>요청자</dt>
                <dd>
                  {item.requestedByName} ({formatDateTime(item.request.requestedAt)})
                </dd>
              </div>
              <div>
                <dt>승인자</dt>
                <dd>
                  {item.reviewedByName ?? '-'} ({formatDateTime(item.request.reviewedAt)})
                </dd>
              </div>
              <div>
                <dt>변경자</dt>
                <dd>
                  {item.evaluatorName} ({formatDateTime(changedAt)})
                </dd>
              </div>
            </dl>
            <div className="text-sm">
              <span className="text-muted">요청 사유</span> <span className="results-wrap">{item.request.reason}</span>
            </div>
            <div className="text-sm">
              <span className="text-muted">검토 의견</span>{' '}
              <span className="results-wrap">{item.request.reviewComment ?? '-'}</span>
            </div>
            {item.changes.length === 0 ? (
              <p className="text-muted">점수와 의견을 바꾸지 않고 다시 제출했습니다.</p>
            ) : (
              <ScoreChangeTable changes={item.changes} />
            )}
          </section>
        )
      })}
    </div>
  )
}
