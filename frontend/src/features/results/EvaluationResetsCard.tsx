/**
 * A-10의 평가 초기화 기록: 누가, 언제, 왜 초기화했는지와 그때 지워진 제출 점수. 기록은 고치거나 지울 수 없다.
 * 제출하지 않은 평가의 점수는 관리자가 볼 수 없으므로 입력했던 항목 수만 보여준다.
 * 사용 예: <EvaluationResetsCard projectId={project.id} />
 */
import { api } from '../../api'
import type { EvaluationResetView } from '../../api'
import type { Id } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { Card, EmptyState, formatDateTime, formatNumber, QueryView, statusLabel, TableScroll } from '../../ui'
import { sumClean } from './resultHelpers'
import './results.css'

type ResetItem = EvaluationResetView['reset']['items'][number]

function ItemDetail({ item }: { item: ResetItem }) {
  const { submitted } = item
  if (submitted === null) {
    return (
      <p>
        <strong>{item.vendorName}</strong> · 제출 전 평가(정성 항목 {item.filled}개 입력). 제출하지 않은 점수는 기록하지 않습니다.
      </p>
    )
  }
  return (
    <details>
      <summary>
        <strong>{item.vendorName}</strong> · 초기화 전 {statusLabel('evaluationStatus', item.status)} · {formatDateTime(item.submittedAt)} 제출 · 정성
        합계 {formatNumber(sumClean(submitted.scores.map((row) => row.score)))}점
      </summary>
      <TableScroll label={`${item.vendorName} 초기화 전 점수`}>
        <table className="ui-table ui-table--dense">
          <caption className="visually-hidden">{item.vendorName} 초기화 전 점수</caption>
          <thead>
            <tr>
              <th scope="col">평가항목</th>
              <th scope="col">초기화 전 점수</th>
              <th scope="col">초기화 전 의견</th>
            </tr>
          </thead>
          <tbody>
            {submitted.scores.map((row) => (
              <tr key={row.criterionId}>
                <th scope="row">{row.criterionName}</th>
                <td className="is-nowrap">
                  {row.gradeLabel !== null && `${row.gradeLabel} · `}
                  {formatNumber(row.score)}점
                </td>
                <td className="results-reason">{row.comment ?? ''}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">종합의견</th>
              <td>
                <span className="text-muted">-</span>
              </td>
              <td className="results-reason">{submitted.overallComment ?? '(없음)'}</td>
            </tr>
          </tbody>
        </table>
      </TableScroll>
    </details>
  )
}

export function EvaluationResetsCard({ projectId }: { projectId: Id }) {
  const query = useApiQuery(() => api.listEvaluationResets(projectId), [projectId])
  return (
    <Card
      title="평가 초기화 기록"
      description="진행현황에서 위원의 평가를 초기화한 기록과, 그때 지워진 제출 점수입니다. 기록은 고치거나 지울 수 없습니다."
    >
      <QueryView query={query} loadingLabel="초기화 기록을 불러오는 중입니다">
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="평가를 초기화한 기록이 없습니다." />
          ) : (
            <div>
              {rows.map(({ reset, resetByName }) => (
                <section key={reset.id} className="results-request-block stack stack--sm">
                  <h3 className="text-bold">{reset.evaluatorName} 위원의 평가 초기화</h3>
                  <dl className="results-meta text-sm">
                    <div>
                      <dt>초기화한 사람</dt>
                      <dd>
                        {resetByName} ({formatDateTime(reset.resetAt)})
                      </dd>
                    </div>
                    <div>
                      <dt>사유</dt>
                      <dd className="results-wrap">{reset.reason}</dd>
                    </div>
                  </dl>
                  {reset.items.map((item) => (
                    <ItemDetail key={item.evaluationId} item={item} />
                  ))}
                </section>
              ))}
            </div>
          )
        }
      </QueryView>
    </Card>
  )
}
