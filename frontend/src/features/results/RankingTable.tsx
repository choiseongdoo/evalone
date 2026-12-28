/**
 * 종합점수와 순위: 순위, 업체, 기술·가격·종합점수, 협상적격, 협상순위.
 * 가격점수를 계산할 수 없는 업체는 0점으로 채우지 않고 사유를 보여준다.
 * 사용 예: <RankingTable vendors={aggregate.vendors} decimalPlaces={2} techMax={80} priceMax={20} />
 */
import type { ResultItem, VendorAggregate } from '../../domain/types'
import { Badge, formatNumber, TableScroll } from '../../ui'
import { scoreText, sortByRank, sumClean } from './resultHelpers'
import './results.css'

export interface RankingTableProps {
  vendors: VendorAggregate[]
  decimalPlaces: number
  techMax: number
  priceMax: number
  /** 확정 버전의 업체별 결과. 주면 관리자가 지정한 사유(조정 사유) 열이 생긴다. */
  items?: ResultItem[]
  /** 확정 전 미리보기면 true. 순위가 갈리지 않은 업체에 "동점" 표시를 붙인다. */
  provisional?: boolean
}

export function RankingTable({ vendors, decimalPlaces, techMax, priceMax, items, provisional = false }: RankingTableProps) {
  const rows = sortByRank(vendors)
  const noteByVendor = new Map((items ?? []).map((item) => [item.projectVendorId, item.adjustNote]))
  const showNote = (items ?? []).some((item) => item.adjustNote !== null && item.adjustNote !== '')
  const hasPrice = priceMax > 0

  return (
    <TableScroll label="종합점수와 순위">
      <table className="ui-table">
        <caption className="visually-hidden">종합점수와 순위</caption>
        <thead>
          <tr>
            <th scope="col" className="is-center">
              순위
            </th>
            <th scope="col">업체</th>
            <th scope="col" className="is-right">
              기술
              <span className="results-cell-sub">{formatNumber(techMax)}점 만점</span>
            </th>
            <th scope="col" className="is-right">
              가격
              <span className="results-cell-sub">{hasPrice ? `${formatNumber(priceMax)}점 만점` : '가격평가 없음'}</span>
            </th>
            <th scope="col" className="is-right results-col-strong">
              종합
              <span className="results-cell-sub">{formatNumber(sumClean([techMax, priceMax]))}점 만점</span>
            </th>
            <th scope="col" className="is-center">
              협상적격
            </th>
            <th scope="col" className="is-center">
              협상순위
            </th>
            {showNote && <th scope="col">조정 사유</th>}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={showNote ? 8 : 7} className="ui-table__empty">
                집계할 업체가 없습니다.
              </td>
            </tr>
          )}
          {rows.map((vendor) => (
            <tr key={vendor.projectVendorId}>
              <td className="is-center is-nowrap">
                {vendor.rank === null ? (
                  <span className="text-muted">-</span>
                ) : (
                  <>
                    <span className="results-rank">{vendor.rank}</span>
                    {provisional && vendor.tied && (
                      <>
                        {' '}
                        <Badge tone="warning">동점</Badge>
                      </>
                    )}
                  </>
                )}
              </td>
              <th scope="row" className="is-nowrap">
                {vendor.vendorName}
              </th>
              <td className="is-right">{scoreText(vendor.techScore, decimalPlaces)}</td>
              <td className={vendor.priceScore === null ? undefined : 'is-right'}>
                {vendor.priceScore === null ? (
                  <>
                    <Badge tone="danger">계산 불가</Badge>
                    <span className="results-cell-sub text-danger">
                      {vendor.priceError ?? '가격점수를 계산할 수 없습니다.'}
                    </span>
                  </>
                ) : hasPrice ? (
                  scoreText(vendor.priceScore, decimalPlaces)
                ) : (
                  <span className="text-muted">-</span>
                )}
              </td>
              <td className="is-right results-col-strong">
                {vendor.totalScore === null ? (
                  <span className="text-muted">-</span>
                ) : (
                  scoreText(vendor.totalScore, decimalPlaces)
                )}
              </td>
              <td className="is-center">
                {vendor.isNegotiationEligible ? <Badge tone="success">적격</Badge> : <Badge tone="danger">부적격</Badge>}
              </td>
              <td className="is-center">
                {vendor.negotiationRank === null ? <span className="text-muted">-</span> : vendor.negotiationRank}
              </td>
              {showNote && <td className="results-reason">{noteByVendor.get(vendor.projectVendorId) ?? ''}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}
