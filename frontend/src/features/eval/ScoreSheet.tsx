/**
 * 내 평가표 한 장(업체 1곳): 항목별 등급·점수·의견, 합계, 종합의견, 제출 시각. 읽기 전용이며 인쇄에도 쓴다.
 * 사용 예: <ScoreSheet view={view} projectVendorId={vendor.projectVendorId} evaluatorName={user.name} />
 */
import type { MyProjectView } from '../../api'
import { sumScores } from '../../domain/scoring'
import type { Id } from '../../domain/types'
import { Card, TableScroll, cx, formatDateTimeLong, formatNumber } from '../../ui'
import { QUANT_MISSING_NOTE, buildSections, gradeLabelOf, isBlank, isGradeItem, leavesOf, vendorQuant } from './model'

export interface ScoreSheetProps {
  view: MyProjectView
  projectVendorId: Id
  evaluatorName: string
  /** 인쇄할 때 이 평가표를 새 쪽에서 시작한다 */
  pageBreak?: boolean
}

export function ScoreSheet({ view, projectVendorId, evaluatorName, pageBreak = false }: ScoreSheetProps) {
  const vendor = view.vendors.find((row) => row.projectVendorId === projectVendorId)
  const evaluation = view.evaluations.find((row) => row.projectVendorId === projectVendorId)
  if (!vendor) return null
  const sections = buildSections(view.criteria)
  const quantSections = buildSections(view.quantCriteria)
  // 등급을 고른 문항이 하나라도 있으면 등급 열을 둔다. 점수를 직접 적은 문항은 "-"로 둔다.
  const byGrade = leavesOf(sections).some(isGradeItem)
  const columns = byGrade ? 5 : 4
  const scores = evaluation?.scores ?? []
  const qualTotal = sumScores(scores.map((score) => score.score))
  const quant = vendorQuant(view, projectVendorId)
  const totals = [
    ...(quantSections.length > 0
      ? [
          { label: '정성 소계', max: view.qualMax, score: qualTotal },
          { label: '정량 소계', max: view.quantMax, score: quant.sum },
        ]
      : []),
    { label: '합계', max: sumScores([view.qualMax, view.quantMax]), score: sumScores([qualTotal, quant.sum]) },
  ]

  return (
    <Card title={vendor.vendorName} headingLevel={2} className={cx('eval-sheet', pageBreak && 'print-page-break')}>
      <div className="stack">
        {/* 인쇄물의 머리글: 화면에는 사업 틀이 사업명을 이미 보여준다. */}
        <div className="print-only">
          <p className="eval-print-title">제안서 평가표</p>
        </div>
        <dl className="eval-sheet__meta">
          <div className="print-only">
            <dt>사업명</dt>
            <dd>{view.project.name}</dd>
          </div>
          <div>
            <dt>평가 대상</dt>
            <dd>{vendor.vendorName}</dd>
          </div>
          <div>
            <dt>평가위원</dt>
            <dd>{evaluatorName}</dd>
          </div>
          <div>
            <dt>제출 시각</dt>
            <dd>{formatDateTimeLong(evaluation?.submittedAt, '제출 전')}</dd>
          </div>
        </dl>

        <TableScroll label={`${vendor.vendorName} 평가표`}>
          <table className="ui-table eval-sheet__table">
            <caption className="visually-hidden">{vendor.vendorName} 평가표</caption>
            <thead>
              <tr>
                <th scope="col">평가항목</th>
                <th scope="col" className="is-right">
                  배점
                </th>
                {byGrade && (
                  <th scope="col" className="is-center">
                    등급
                  </th>
                )}
                <th scope="col" className="is-right">
                  점수
                </th>
                <th scope="col">의견</th>
              </tr>
            </thead>
            {sections.map((section) => (
              <tbody key={section.key}>
                {section.title !== null && (
                  <tr className="eval-sheet__section">
                    <th scope="rowgroup" colSpan={columns}>
                      {section.title}
                    </th>
                  </tr>
                )}
                {section.leaves.map((leaf) => {
                  const score = scores.find((row) => row.criterionId === leaf.id)
                  return (
                    <tr key={leaf.id}>
                      <th scope="row">{leaf.name}</th>
                      <td className="is-right">{formatNumber(leaf.maxScore ?? 0)}</td>
                      {byGrade && <td className="is-center">{gradeLabelOf(score, view.gradeLevels) ?? '-'}</td>}
                      <td className="is-right">{formatNumber(score?.score)}</td>
                      <td className="eval-sheet__comment">{score?.comment ?? ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
            {quantSections.map((section) => (
              <tbody key={section.key}>
                {section.title !== null && (
                  <tr className="eval-sheet__section">
                    <th scope="rowgroup" colSpan={columns}>
                      {section.title}
                    </th>
                  </tr>
                )}
                {section.leaves.map((leaf) => (
                  <tr key={leaf.id}>
                    <th scope="row">{leaf.name}</th>
                    <td className="is-right">{formatNumber(leaf.maxScore ?? 0)}</td>
                    {byGrade && <td className="is-center">-</td>}
                    <td className="is-right">{quant.scores.has(leaf.id) ? formatNumber(quant.scores.get(leaf.id)) : '미입력'}</td>
                    <td className="eval-sheet__comment">정량평가(담당 부서 평가)</td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              {totals.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td className="is-right">{formatNumber(row.max)}</td>
                  {byGrade && <td />}
                  <td className="is-right">{formatNumber(row.score)}</td>
                  <td />
                </tr>
              ))}
            </tfoot>
          </table>
        </TableScroll>
        {quant.missing > 0 && <p className="text-muted">{QUANT_MISSING_NOTE}</p>}

        <div>
          <h3>종합의견</h3>
          <p className="eval-sheet__overall">{isBlank(evaluation?.overallComment) ? '(없음)' : evaluation?.overallComment}</p>
        </div>
      </div>
    </Card>
  )
}
