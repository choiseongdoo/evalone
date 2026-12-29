/**
 * 담당 부서가 평가하는 정량평가 항목과 배점(읽기 전용). 위원이 입력하는 것은 없고 점수도 보여주지 않는다.
 * 사용 예: <QuantCriteriaCard criteria={view.quantCriteria} />   // 정량 항목이 없으면 그리지 않는다
 */
import type { Criterion } from '../../domain/types'
import { Card, TableScroll, formatNumber } from '../../ui'
import { buildSections } from './model'

export function QuantCriteriaCard({ criteria }: { criteria: Criterion[] }) {
  if (criteria.length === 0) return null
  return (
    <Card title="정량평가 항목(입력하지 않습니다)" description="담당 부서가 평가하는 항목입니다. 참고로 항목과 배점만 보여드립니다." headingLevel={3}>
      <TableScroll label="정량평가 항목과 배점">
        <table className="ui-table">
          <caption className="visually-hidden">정량평가 항목과 배점</caption>
          <thead>
            <tr>
              <th scope="col">평가항목</th>
              <th scope="col" className="is-right">
                배점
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
                </tr>
              )),
            )}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  )
}
