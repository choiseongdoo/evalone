/**
 * A-04 평가기준 ④ 가격 산식: 방식과 현재 산식의 요약문, [보관함에서 고르기] [편집].
 * 가격평가 항목이 있을 때만 그린다(부르는 쪽에서 판단).
 * 가격 산식은 평가중에도 사유를 적고 바꿀 수 있고, 확정 후에는 바꿀 수 없다(docs/05-price-formula.md 5.6).
 */
import { useState } from 'react'
import { api } from '../../api'
import type { CriteriaBundle } from '../../api'
import { emptyPriceFormula, validatePriceFormula } from '../../domain/priceFormula'
import type { PriceFormula } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { Badge, Button, Card, formatDateTime, formatNumber, formatScore, Notice, TableScroll } from '../../ui'
import { issueLocation } from './formulaEditorModel'
import { FormulaStructure, FormulaSummary } from './FormulaSummary'
import { PriceFormulaEditorModal } from './PriceFormulaEditorModal'
import { TemplatePickerModal } from './TemplatePickerModal'
import './criteria.css'

export interface PriceFormulaCardProps {
  bundle: CriteriaBundle
}

function formulaLabel(formula: PriceFormula | null): string {
  if (formula === null) return '없음'
  return formula.mode === 'MANUAL' ? '직접 입력' : formula.name || '(이름 없음)'
}

export function PriceFormulaCard({ bundle }: PriceFormulaCardProps) {
  const { project } = bundle
  const formula = project.priceFormula
  const confirmed = project.status === 'CONFIRMED'
  const lockedReason = confirmed ? '결과가 확정되어 가격 산식을 바꿀 수 없습니다. 바꾸려면 먼저 확정을 취소하세요.' : undefined

  const [editor, setEditor] = useState<{ title: string; initial: PriceFormula } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [showStructure, setShowStructure] = useState(false)

  const changes = useApiQuery(() => api.listPriceFormulaChanges(project.id), [project.id], {
    enabled: project.status !== 'DRAFT',
  })
  const changeList = changes.data ?? []

  const storedErrors = formula === null ? [] : validatePriceFormula(formula).filter((issue) => issue.level === 'error')

  return (
    <Card
      title="④ 가격 산식"
      description={`가격 배점 ${formatNumber(bundle.totals.price, 2)}점. 입찰가격에서 가격점수를 계산하는 방법을 정합니다.`}
      actions={
        <>
          <Button onClick={() => setPickerOpen(true)} disabled={confirmed} title={lockedReason}>
            보관함에서 고르기
          </Button>
          <Button
            variant="primary"
            onClick={() => setEditor({ title: '가격 산식 편집', initial: formula ?? emptyPriceFormula() })}
            disabled={confirmed}
            title={lockedReason}
          >
            {formula === null ? '산식 만들기' : '편집'}
          </Button>
        </>
      }
    >
      <div className="stack">
        {confirmed && <Notice tone="warning">{lockedReason}</Notice>}
        {project.status === 'OPEN' && (
          <Notice tone="info">
            평가중에도 가격 산식은 바꿀 수 있습니다. 저장할 때 사유를 적어야 하고, 변경 내용은 기록되어 결과보고서에 실립니다.
          </Notice>
        )}

        {formula === null ? (
          <Notice tone="warning" title="가격 산식이 정해지지 않았습니다">
            가격평가 항목이 있으면 가격 산식을 저장해야 평가를 개시할 수 있습니다. 보관함에서 고르거나 직접 만드세요.
          </Notice>
        ) : (
          <>
            <dl className="crit-kv">
              <dt>방식</dt>
              <dd>
                <Badge tone={formula.mode === 'MANUAL' ? 'warning' : 'info'}>
                  {formula.mode === 'MANUAL' ? '직접 입력' : '산식으로 계산'}
                </Badge>
              </dd>
              <dt>요약</dt>
              <dd>
                <FormulaSummary formula={formula} />
              </dd>
            </dl>
            {formula.mode === 'FORMULA' && (
              <div>
                <Button size="sm" variant="ghost" aria-expanded={showStructure} onClick={() => setShowStructure((open) => !open)}>
                  {showStructure ? '보조 값과 구간 접기' : '보조 값과 구간 보기'}
                </Button>
              </div>
            )}
            {showStructure && <FormulaStructure formula={formula} />}
            {storedErrors.length > 0 && (
              <Notice tone="danger" title="저장된 산식에 오류가 있습니다">
                <ul className="crit-error-list">
                  {storedErrors.map((issue, index) => (
                    <li key={index}>
                      {issueLocation(issue)}: {issue.message}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
          </>
        )}

        {changeList.length > 0 && (
          <TableScroll label="평가중 가격 산식 변경 기록">
            <table className="ui-table ui-table--dense">
              <caption>평가중 가격 산식 변경 기록 {changeList.length}건 (결과보고서에 실립니다)</caption>
              <thead>
                <tr>
                  <th scope="col">변경 일시</th>
                  <th scope="col">변경자</th>
                  <th scope="col">사유</th>
                  <th scope="col">산식</th>
                  <th scope="col">업체별 가격점수 (변경 전 → 후)</th>
                </tr>
              </thead>
              <tbody>
                {changeList.map((change) => (
                  <tr key={change.id}>
                    <td className="is-nowrap">{formatDateTime(change.changedAt)}</td>
                    <td className="is-nowrap">{change.changedByName}</td>
                    <td>{change.reason}</td>
                    <td>
                      {formulaLabel(change.before)} → {formulaLabel(change.after)}
                    </td>
                    <td>
                      {change.scoreComparison === null || change.scoreComparison.length === 0
                        ? '입력된 입찰가격 없음'
                        : change.scoreComparison.map((row) => (
                            <div key={row.projectVendorId}>
                              {row.vendorName}: {formatScore(row.before, project.decimalPlaces, '계산 불가')} →{' '}
                              {formatScore(row.after, project.decimalPlaces, '계산 불가')}
                            </div>
                          ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>

      <TemplatePickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(template) => {
          setPickerOpen(false)
          setEditor({
            title: `가격 산식 편집 — 보관함의 '${template.name}'을(를) 가져왔습니다. 저장해야 사업에 적용됩니다`,
            initial: template.formula,
          })
        }}
      />
      {editor !== null && (
        <PriceFormulaEditorModal
          open
          title={editor.title}
          initial={editor.initial}
          target={{ kind: 'project', project, maxScore: bundle.totals.price }}
          onClose={() => setEditor(null)}
        />
      )}
    </Card>
  )
}
