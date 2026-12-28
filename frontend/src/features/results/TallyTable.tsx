/**
 * 평가집계표: 업체 × 위원 정성 합계와 정성·정량·기술 점수. 최고·최저점으로 제외된 점수는 ( )로 표시한다.
 * 사용 예: <TallyTable vendors={aggregate.vendors} qualMax={70} quantMax={10} techMax={80} decimalPlaces={2} trimMode="TOTAL" canOpen={...} onOpen={...} />
 */
import type { Id, TrimMode, VendorAggregate } from '../../domain/types'
import { cx, formatNumber, TableScroll } from '../../ui'
import { evaluatorColumns, scoreText, sortByOrder } from './resultHelpers'
import './results.css'

export interface TallyTableProps {
  vendors: VendorAggregate[]
  qualMax: number
  quantMax: number
  techMax: number
  decimalPlaces: number
  trimMode: TrimMode
  /** 그 칸의 평가표를 열 수 있는지(제출된 평가표가 있는지) */
  canOpen?: (projectEvaluatorId: Id, projectVendorId: Id) => boolean
  /** 칸을 눌렀을 때 */
  onOpen?: (projectEvaluatorId: Id, projectVendorId: Id) => void
}

const TRIM_LABEL = { HIGH: '최고', LOW: '최저' } as const

export function TallyTable({
  vendors,
  qualMax,
  quantMax,
  techMax,
  decimalPlaces,
  trimMode,
  canOpen,
  onOpen,
}: TallyTableProps) {
  const rows = sortByOrder(vendors)
  const columns = evaluatorColumns(rows)
  const anyTrimmed = rows.some((vendor) => vendor.evaluatorTotals.some((entry) => entry.trimmed !== null))
  const anyQuantMissing = rows.some((vendor) => vendor.quantMissing)

  return (
    <div className="stack stack--sm">
      <TableScroll stickyFirstColumn label="평가집계표">
        <table className="ui-table">
          <caption className="visually-hidden">평가집계표: 업체별 위원 정성 합계와 정성·정량·기술 점수</caption>
          <thead>
            <tr>
              <th scope="col">업체</th>
              {columns.map((column) => (
                <th key={column.projectEvaluatorId} scope="col" className="is-right">
                  {column.evaluatorName}
                </th>
              ))}
              {columns.length === 0 && <th scope="col">위원별 정성 합계</th>}
              <th scope="col" className="is-right results-col-strong">
                정성
                <span className="results-cell-sub">{formatNumber(qualMax)}점 만점</span>
              </th>
              <th scope="col" className="is-right results-col-strong">
                정량
                <span className="results-cell-sub">{formatNumber(quantMax)}점 만점</span>
              </th>
              <th scope="col" className="is-right results-col-strong">
                기술
                <span className="results-cell-sub">{formatNumber(techMax)}점 만점</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length + 5} className="ui-table__empty">
                  집계할 업체가 없습니다.
                </td>
              </tr>
            )}
            {rows.map((vendor) => {
              const totals = new Map(vendor.evaluatorTotals.map((entry) => [entry.projectEvaluatorId, entry]))
              return (
                <tr key={vendor.projectVendorId}>
                  <th scope="row" className="is-nowrap">
                    {vendor.vendorName}
                  </th>
                  {columns.map((column) => {
                    const entry = totals.get(column.projectEvaluatorId)
                    if (!entry) {
                      return (
                        <td key={column.projectEvaluatorId} className="is-right text-muted" title="제출된 평가표가 없습니다">
                          -
                        </td>
                      )
                    }
                    const text = formatNumber(entry.total)
                    const shown = entry.trimmed ? `(${text})` : text
                    const openable =
                      onOpen !== undefined && (canOpen?.(column.projectEvaluatorId, vendor.projectVendorId) ?? true)
                    return (
                      <td key={column.projectEvaluatorId} className={cx('is-right', entry.trimmed && 'results-trimmed')}>
                        {openable ? (
                          <button
                            type="button"
                            className="results-cell-button"
                            onClick={() => onOpen(column.projectEvaluatorId, vendor.projectVendorId)}
                            aria-label={`${column.evaluatorName}의 ${vendor.vendorName} 평가표 보기, 정성 합계 ${text}점${
                              entry.trimmed ? `, ${TRIM_LABEL[entry.trimmed]}점으로 제외됨` : ''
                            }`}
                          >
                            {shown}
                          </button>
                        ) : (
                          shown
                        )}
                        {/* 제외 표시가 있는 표에서는 표시가 없는 칸도 같은 폭을 비워 숫자 줄을 맞춘다 */}
                        {anyTrimmed && (
                          <span className="results-trimmed__mark">{entry.trimmed ? TRIM_LABEL[entry.trimmed] : ''}</span>
                        )}
                      </td>
                    )
                  })}
                  {columns.length === 0 && <td className="text-muted">제출된 평가표가 없습니다</td>}
                  <td className="is-right results-col-strong">{scoreText(vendor.qualScore, decimalPlaces)}</td>
                  <td className="is-right results-col-strong">
                    {scoreText(vendor.quantScore, decimalPlaces)}
                    {vendor.quantMissing && <span title="입력되지 않은 정량 항목이 있습니다"> *</span>}
                  </td>
                  <td className="is-right results-col-strong">{scoreText(vendor.techScore, decimalPlaces)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableScroll>
      <div className="results-legend">
        {trimMode === 'TOTAL' &&
          (anyTrimmed ? (
            <span>( ) 안은 최고·최저점으로 제외된 점수입니다. 제외된 점수는 정성점수 평균에 들어가지 않습니다.</span>
          ) : (
            <span>최고·최저점 제외(위원 합계 기준)를 쓰는 사업이지만 지금은 제외된 점수가 없습니다.</span>
          ))}
        {trimMode === 'CRITERION' && (
          <span>
            이 사업은 항목마다 최고·최저점을 제외합니다. 위원 합계에는 제외 표시가 없으며, 제외 내역은 아래 "항목별 평균"에서
            볼 수 있습니다.
          </span>
        )}
        {trimMode === 'NONE' && <span>최고·최저점을 제외하지 않고 평균합니다.</span>}
        {anyQuantMissing && <span>* 입력되지 않은 정량 항목이 있어 입력된 점수만 더했습니다.</span>}
        {onOpen !== undefined && <span>위원별 점수를 누르면 그 위원의 평가표를 볼 수 있습니다.</span>}
      </div>
    </div>
  )
}
