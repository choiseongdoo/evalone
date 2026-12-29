/**
 * 제출된 평가표 한 장(위원 1명 × 업체 1곳)을 창으로 보여준다. 집계표의 칸을 눌렀을 때 쓴다.
 * 사용 예: <EvaluationSheetModal evaluationId={id} onClose={() => setId(null)} />  (id가 null이면 그리지 않는다)
 */
import { api } from '../../api'
import type { EvaluationSheet } from '../../api'
import type { Criterion } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { Button, formatDateTime, formatNumber, Modal, QueryView, TableScroll } from '../../ui'
import { sumClean } from './resultHelpers'
import './results.css'

export interface EvaluationSheetModalProps {
  /** 볼 평가표. null이면 창을 닫은 상태다. */
  evaluationId: number | null
  onClose: () => void
}

export function EvaluationSheetModal({ evaluationId, onClose }: EvaluationSheetModalProps) {
  const query = useApiQuery(() => api.getEvaluationSheet(evaluationId as number), [evaluationId], {
    enabled: evaluationId !== null,
  })
  if (evaluationId === null) return null
  const sheet = query.data
  return (
    <Modal
      open
      size="lg"
      title={sheet ? `평가표 · ${sheet.evaluatorName} → ${sheet.vendorName}` : '평가표'}
      onClose={onClose}
      footer={
        <Button onClick={onClose} data-autofocus="">
          닫기
        </Button>
      }
    >
      <QueryView query={query} loadingLabel="평가표를 불러오는 중입니다">
        {(data) => <EvaluationSheetBody sheet={data} />}
      </QueryView>
    </Modal>
  )
}

interface SheetGroup {
  /** 평가부문(상위). 하위 없이 혼자 점수를 받는 항목이면 null */
  parent: Criterion | null
  leaves: Criterion[]
}

function inOrder(a: Criterion, b: Criterion): number {
  return a.sortOrder - b.sortOrder || a.id - b.id
}

/** 평가항목을 평가부문별로 묶는다. */
function groupCriteria(criteria: Criterion[]): SheetGroup[] {
  const ids = new Set(criteria.map((criterion) => criterion.id))
  const roots = criteria.filter((criterion) => criterion.parentId === null || !ids.has(criterion.parentId)).sort(inOrder)
  return roots.map((root) => {
    const children = criteria.filter((criterion) => criterion.parentId === root.id).sort(inOrder)
    return children.length === 0 ? { parent: null, leaves: [root] } : { parent: root, leaves: children }
  })
}

/** 평가표 본문. 항목별 등급·점수·의견과 종합의견. */
export function EvaluationSheetBody({ sheet }: { sheet: EvaluationSheet }) {
  const { evaluation } = sheet
  const groups = groupCriteria(sheet.criteria)
  const quantLeaves = groupCriteria(sheet.quantCriteria).flatMap((group) => group.leaves.map((leaf) => ({ leaf, parent: group.parent })))
  const quantScores = new Map(sheet.quantScores.map((row) => [row.criterionId, row.score]))
  const totals = [
    ...(quantLeaves.length > 0
      ? [
          { label: '정성 소계', max: sheet.qualMax, score: sheet.qualTotal },
          { label: '정량 소계', max: sheet.quantMax, score: sheet.quantTotal },
        ]
      : []),
    { label: '합계', max: sumClean([sheet.qualMax, sheet.quantMax]), score: sheet.total },
  ]
  const scoreByCriterion = new Map(sheet.scores.map((score) => [score.criterionId, score]))
  const gradeLabel = new Map(sheet.gradeLevels.map((grade) => [grade.id, grade.label]))
  // 입력 방식은 문항마다 다르다. 등급을 고르는 문항이 하나라도 있으면 등급 열을 두고, 직접 입력 문항은 "-"로 둔다.
  const byGrade = sheet.criteria.some((criterion) => criterion.scoringMethod === 'GRADE')

  return (
    <div className="stack">
      <dl className="results-meta">
        <div>
          <dt>평가위원</dt>
          <dd>
            {sheet.evaluatorName}
            {sheet.evaluatorAffiliation ? ` (${sheet.evaluatorAffiliation})` : ''}
          </dd>
        </div>
        <div>
          <dt>업체</dt>
          <dd>{sheet.vendorName}</dd>
        </div>
        <div>
          <dt>제출 시각</dt>
          <dd>{formatDateTime(evaluation.submittedAt)}</dd>
        </div>
        {evaluation.submitCount > 1 && (
          <div>
            <dt>제출 횟수</dt>
            <dd>{evaluation.submitCount}회(재평가 포함)</dd>
          </div>
        )}
      </dl>

      <TableScroll label="항목별 점수">
        <table className="ui-table">
          <caption className="visually-hidden">항목별 점수</caption>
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
          <tbody>
            {groups.map((group) => {
              const leafRows = group.leaves.map((leaf) => {
                const score = scoreByCriterion.get(leaf.id)
                return (
                  <tr key={leaf.id}>
                    <th scope="row">
                      {leaf.name}
                      {leaf.description && <span className="results-cell-sub">{leaf.description}</span>}
                    </th>
                    <td className="is-right">{formatNumber(leaf.maxScore)}</td>
                    {byGrade && (
                      <td className="is-center">
                        {score?.gradeLevelId != null ? (gradeLabel.get(score.gradeLevelId) ?? '-') : '-'}
                      </td>
                    )}
                    <td className="is-right">{score ? formatNumber(score.score) : '미입력'}</td>
                    <td className="results-wrap">{score?.comment ?? ''}</td>
                  </tr>
                )
              })
              if (group.parent === null) return leafRows
              const subtotal = sumClean(group.leaves.map((leaf) => scoreByCriterion.get(leaf.id)?.score ?? 0))
              const subMax = sumClean(group.leaves.map((leaf) => leaf.maxScore ?? 0))
              return [
                <tr key={`group-${group.parent.id}`} className="results-sheet__group">
                  <th scope="rowgroup">{group.parent.name}</th>
                  <td className="is-right">{formatNumber(subMax)}</td>
                  {byGrade && <td />}
                  <td className="is-right">{formatNumber(subtotal)}</td>
                  <td />
                </tr>,
                ...leafRows,
              ]
            })}
            {quantLeaves.map(({ leaf, parent }) => (
              <tr key={leaf.id}>
                <th scope="row">
                  {parent !== null && `${parent.name} - `}
                  {leaf.name}
                </th>
                <td className="is-right">{formatNumber(leaf.maxScore)}</td>
                {byGrade && <td className="is-center">-</td>}
                <td className="is-right">{quantScores.has(leaf.id) ? formatNumber(quantScores.get(leaf.id)) : '미입력'}</td>
                <td>정량평가(담당 부서 평가)</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {totals.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="is-right">{formatNumber(row.max)}</td>
                {byGrade && <td />}
                <td className="is-right">{formatNumber(row.score)}</td>
                <td />
              </tr>
            ))}
          </tfoot>
        </table>
      </TableScroll>
      {quantScores.size < quantLeaves.length && <p className="text-muted">아직 입력하지 않은 정량 항목은 합계에 들어 있지 않습니다.</p>}

      <div>
        <div className="text-bold">종합의견</div>
        <p className="results-wrap">{evaluation.overallComment?.trim() ? evaluation.overallComment : '(없음)'}</p>
      </div>
    </div>
  )
}
