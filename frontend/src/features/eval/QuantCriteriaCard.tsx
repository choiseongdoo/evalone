/**
 * 담당 부서가 평가하는 정량평가 항목과 이 업체의 점수(읽기 전용). 위원이 입력하는 것은 없다.
 * 사용 예: <QuantCriteriaCard criteria={view.quantCriteria} quant={vendorQuant(view, id)} />   // 정량 항목이 없으면 그리지 않는다
 */
import type { Criterion } from '../../domain/types'
import { Card, TableScroll, formatNumber } from '../../ui'
import { QUANT_MISSING_NOTE, buildSections } from './model'
import type { VendorQuant } from './model'

export function QuantCriteriaCard({ criteria, quant }: { criteria: Criterion[]; quant: VendorQuant }) {
  if (criteria.length === 0) return null
  return (
    <Card
      title="정량평가 항목(입력하지 않습니다)"
      description={`담당 부서가 입력한 점수이며 합계에 함께 들어갑니다.${quant.missing > 0 ? ` ${QUANT_MISSING_NOTE}` : ''}`}
      headingLevel={3}
    >
      <TableScroll label="정량평가 항목과 점수">
        <table className="ui-table">
          <caption className="visually-hidden">정량평가 항목과 점수</caption>
          <thead>
            <tr>
              <th scope="col">평가항목</th>
              <th scope="col" className="is-right">
                배점
              </th>
              <th scope="col" className="is-right">
                점수
              </th>
            </tr>
          </thead>
          <tbody>
            {buildSections(criteria).flatMap((section) =>
              section.leaves.map((leaf) => (
                <tr key={leaf.id}>
                  <th scope="row">
                    {section.title !== null && `${section.title} - `}
                    {leaf.name}
                    {leaf.description !== null && <span className="eval-quant__description">{leaf.description}</span>}
                  </th>
                  <td className="is-right">{formatNumber(leaf.maxScore ?? 0)}</td>
                  <td className="is-right">{quant.scores.has(leaf.id) ? formatNumber(quant.scores.get(leaf.id)) : '미입력'}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  )
}
