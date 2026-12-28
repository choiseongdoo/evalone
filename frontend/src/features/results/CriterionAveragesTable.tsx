/**
 * 정성 항목별 위원 평균(자릿수 처리 전). 항목 기준 제외(CRITERION)면 항목마다 제외된 위원을 함께 보여준다.
 * 사용 예: <CriterionAveragesTable vendors={aggregate.vendors} criteria={criteria} decimalPlaces={2} />
 */
import { leafCriteria } from '../../domain/scoring'
import type { Criterion, VendorAggregate } from '../../domain/types'
import { formatNumber, TableScroll } from '../../ui'
import { scoreText, sortByOrder } from './resultHelpers'
import './results.css'

export interface CriterionAveragesTableProps {
  vendors: VendorAggregate[]
  /** 사업의 평가항목 전체(상위 포함). 정성 항목만 골라 쓴다. */
  criteria: Criterion[]
  decimalPlaces: number
}

export function CriterionAveragesTable({ vendors, criteria, decimalPlaces }: CriterionAveragesTableProps) {
  const rows = sortByOrder(vendors)
  const leaves = leafCriteria(criteria).filter((criterion) => criterion.evalType === 'QUAL')
  const parentName = new Map(criteria.map((criterion) => [criterion.id, criterion.name]))

  return (
    <TableScroll stickyFirstColumn label="항목별 평균">
      <table className="ui-table ui-table--dense">
        <caption className="visually-hidden">정성 항목별 위원 평균</caption>
        <thead>
          <tr>
            <th scope="col">평가항목</th>
            <th scope="col" className="is-right">
              배점
            </th>
            {rows.map((vendor) => (
              <th key={vendor.projectVendorId} scope="col" className="is-right">
                {vendor.vendorName}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {leaves.length === 0 && (
            <tr>
              <td colSpan={rows.length + 2} className="ui-table__empty">
                정성평가 항목이 없습니다.
              </td>
            </tr>
          )}
          {leaves.map((leaf) => (
            <tr key={leaf.id}>
              <th scope="row">
                {leaf.name}
                {leaf.parentId !== null && parentName.has(leaf.parentId) && (
                  <span className="results-cell-sub">{parentName.get(leaf.parentId)}</span>
                )}
              </th>
              <td className="is-right">{formatNumber(leaf.maxScore)}</td>
              {rows.map((vendor) => {
                const entry = vendor.criterionAverages.find((item) => item.criterionId === leaf.id)
                const names = new Map(vendor.evaluatorTotals.map((total) => [total.projectEvaluatorId, total.evaluatorName]))
                const high = entry?.trimmedHighEvaluatorId ?? null
                const low = entry?.trimmedLowEvaluatorId ?? null
                return (
                  <td key={vendor.projectVendorId} className="is-right">
                    {entry ? formatNumber(entry.average, 4) : '-'}
                    {(high !== null || low !== null) && (
                      <span className="results-cell-sub">
                        제외: 최고 {high !== null ? (names.get(high) ?? '-') : '-'}, 최저{' '}
                        {low !== null ? (names.get(low) ?? '-') : '-'}
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>정성점수(자릿수 처리 후)</td>
            {rows.map((vendor) => (
              <td key={vendor.projectVendorId} className="is-right">
                {scoreText(vendor.qualScore, decimalPlaces)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </TableScroll>
  )
}
