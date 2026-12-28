/**
 * 평가중에 가격 산식을 바꾼 기록(A-10). 사유, 변경 전·후 산식, 변경 시점의 가격점수 비교를 보여준다.
 * 기록은 추가만 되며 고치거나 지울 수 없다(docs/05-price-formula.md 5.6).
 * 사용 예: <PriceFormulaChangesCard projectId={project.id} decimalPlaces={project.decimalPlaces} />
 */
import { api } from '../../api'
import { describePriceFormula } from '../../domain/priceFormula'
import type { Id, PriceFormula } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { Card, EmptyState, formatDateTime, QueryView, Table } from '../../ui'
import { scoreText } from './resultHelpers'
import './results.css'

function FormulaBox({ title, formula }: { title: string; formula: PriceFormula | null }) {
  return (
    <div className="results-formula-box">
      <div className="results-formula-box__title">{title}</div>
      <ul>
        {describePriceFormula(formula).map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </div>
  )
}

export function PriceFormulaChangesCard({ projectId, decimalPlaces }: { projectId: Id; decimalPlaces: number }) {
  const changes = useApiQuery(() => api.listPriceFormulaChanges(projectId), [projectId])
  return (
    <Card
      title="가격 산식 변경 기록"
      description="평가중에 가격 산식을 바꾼 기록입니다. 결과보고서에도 함께 실립니다."
    >
      <QueryView query={changes}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title="평가중에 가격 산식을 바꾼 기록이 없습니다." />
          ) : (
            <div>
              {items.map((change) => (
                <section key={change.id} className="results-request-block stack stack--sm">
                  <h3 className="text-bold">
                    {formatDateTime(change.changedAt)} · {change.changedByName}
                  </h3>
                  <div>
                    <span className="text-muted">변경 사유</span> <span className="results-wrap">{change.reason}</span>
                  </div>
                  <div className="results-formula-compare">
                    <FormulaBox title="변경 전" formula={change.before} />
                    <FormulaBox title="변경 후" formula={change.after} />
                  </div>
                  {change.scoreComparison !== null && change.scoreComparison.length > 0 ? (
                    <Table
                      caption="변경 시점의 가격점수 비교"
                      captionVisible
                      dense
                      rows={change.scoreComparison}
                      rowKey={(row) => row.projectVendorId}
                      columns={[
                        { key: 'vendor', header: '업체', render: (row) => row.vendorName },
                        {
                          key: 'before',
                          header: '변경 전 가격점수',
                          align: 'right',
                          render: (row) => scoreText(row.before, decimalPlaces, '계산 불가'),
                        },
                        {
                          key: 'after',
                          header: '변경 후 가격점수',
                          align: 'right',
                          render: (row) => scoreText(row.after, decimalPlaces, '계산 불가'),
                        },
                      ]}
                    />
                  ) : (
                    <p className="text-muted text-sm">변경 시점에 입찰가격이 입력된 업체가 없어 가격점수 비교가 없습니다.</p>
                  )}
                </section>
              ))}
            </div>
          )
        }
      </QueryView>
    </Card>
  )
}
