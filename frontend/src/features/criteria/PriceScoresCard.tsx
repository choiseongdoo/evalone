/**
 * A-07 정량·가격평가의 아래쪽: 가격평가.
 * - 산식으로 계산: 업체별 입찰가격을 입력하면 가격점수와 적용 구간을 바로 보여주고, [계산 과정]으로 펼쳐 본다.
 *   계산할 수 없는 업체는 점수 자리에 사유를 보여준다(0점으로 채우지 않는다).
 * - 직접 입력: 입찰가격, 가격점수, 산정 근거를 업체별로 입력한다.
 * 입찰가격이 추정가격의 10% 미만이거나 200%를 넘으면 단위를 확인하라고 경고한다.
 */
import { Fragment, useMemo, useState } from 'react'
import { api } from '../../api'
import type { BaseScoresView } from '../../api'
import { paths } from '../../app'
import { computePriceScores } from '../../domain/priceFormula'
import { LABELS } from '../../domain/types'
import type { Id, PriceCalcTrace } from '../../domain/types'
import { useRunAction } from '../../hooks'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  formatMoney,
  formatNumber,
  formatScore,
  MoneyInput,
  Notice,
  NumberInput,
  TableScroll,
  TextInput,
} from '../../ui'
import { branchLabel } from './formulaEditorModel'
import { FormulaSummary } from './FormulaSummary'
import { PriceFormulaViewModal } from './PriceFormulaViewModal'
import { PriceTraceDetail } from './PriceTraceDetail'
import { useEdits } from './useEdits'
import './criteria.css'

export interface PriceScoresCardProps {
  view: BaseScoresView
  /** 확정 상태면 true */
  locked: boolean
}

interface ManualCell {
  score: number | null
  basis: string
}

interface RowResult {
  score: number | null
  error: string | null
  trace: PriceCalcTrace | null
}

function decimalsOf(value: number): number {
  const text = String(value)
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

/** 단위(천원)를 잘못 넣은 것으로 의심되는 입찰가격인지 */
function unitWarning(bidPrice: number | null, estimatedPrice: number | null): string | undefined {
  if (bidPrice === null || estimatedPrice === null || estimatedPrice < 1 || bidPrice < 1) return undefined
  if (bidPrice < estimatedPrice * 0.1) {
    return `추정가격(${formatMoney(estimatedPrice)})의 10%보다 작습니다. 천원 단위로 입력하지 않았는지 확인해 주세요.`
  }
  if (bidPrice > estimatedPrice * 2) {
    return `추정가격(${formatMoney(estimatedPrice)})의 200%를 넘습니다. 천원 단위로 입력하지 않았는지 확인해 주세요.`
  }
  return undefined
}

export function PriceScoresCard({ view, locked }: PriceScoresCardProps) {
  const { project, priceCriterion, vendors } = view
  const formula = project.priceFormula
  const bidEdits = useEdits<number | null>()
  const manualEdits = useEdits<ManualCell>()
  const { run, pending } = useRunAction()
  const [openTraces, setOpenTraces] = useState<Set<Id>>(() => new Set())
  const [viewOpen, setViewOpen] = useState(false)

  const priceMax = priceCriterion?.maxScore ?? 0
  const manual = formula?.mode === 'MANUAL'
  const bidDirty = bidEdits.keys.length > 0

  const currentBid = (vendor: BaseScoresView['vendors'][number]): number | null =>
    bidEdits.get(String(vendor.projectVendor.id), vendor.projectVendor.bidPrice)

  // 저장하지 않은 입찰가격이 있으면, 화면에 입력된 값으로 가격점수를 미리 계산해 보여준다.
  const preview = useMemo(() => {
    if (!bidDirty || formula === null || formula.mode !== 'FORMULA' || priceCriterion === null) return null
    const active = vendors.filter((vendor) => vendor.projectVendor.status === 'ACTIVE')
    const results = computePriceScores(formula, {
      maxScore: priceCriterion.maxScore ?? 0,
      estimatedPrice: project.estimatedPrice,
      budgetAmount: project.budgetAmount,
      bids: active.map((vendor) => ({
        key: vendor.projectVendor.id,
        label: vendor.vendorName,
        bidPrice: bidEdits.get(String(vendor.projectVendor.id), vendor.projectVendor.bidPrice),
      })),
      decimalPlaces: project.decimalPlaces,
      roundingMode: project.roundingMode,
    })
    return new Map<Id, RowResult>(results.map((row) => [row.key, { score: row.score, error: row.error, trace: row.trace }]))
  }, [bidDirty, bidEdits, formula, priceCriterion, vendors, project])

  if (priceCriterion === null) {
    return (
      <Card title="가격평가">
        <EmptyState
          title="가격평가 항목이 없습니다."
          description="가격평가를 하려면 평가기준에서 가격 유형의 평가항목을 추가하세요."
          action={<ButtonLink to={paths.admin.project(project.id, 'criteria')}>평가기준으로 가기</ButtonLink>}
        />
      </Card>
    )
  }

  function savedManual(vendor: BaseScoresView['vendors'][number]): ManualCell {
    return { score: vendor.projectVendor.manualPriceScore, basis: vendor.projectVendor.manualPriceBasis ?? '' }
  }
  function bidError(bidPrice: number | null): string | undefined {
    return bidPrice !== null && bidPrice < 1 ? '입찰가격은 1원 이상이어야 합니다.' : undefined
  }
  function manualError(cell: ManualCell): string | undefined {
    if (cell.score === null) return undefined
    if (cell.score < 0 || cell.score > priceMax) return `0점 이상 ${formatNumber(priceMax, 2)}점 이하로 입력하세요.`
    if (decimalsOf(cell.score) > project.decimalPlaces) return `소수 ${project.decimalPlaces}자리까지만 입력하세요.`
    return undefined
  }

  const changedBids = vendors.filter((vendor) => bidEdits.has(String(vendor.projectVendor.id)))
  const changedManual = manual ? vendors.filter((vendor) => manualEdits.has(String(vendor.projectVendor.id))) : []
  const changeCount = changedBids.length + changedManual.length
  const hasError =
    changedBids.some((vendor) => bidError(currentBid(vendor)) !== undefined) ||
    changedManual.some(
      (vendor) => manualError(manualEdits.get(String(vendor.projectVendor.id), savedManual(vendor))) !== undefined,
    )

  async function save() {
    if (changeCount === 0 || hasError) return
    const doneBids: string[] = []
    const doneManual: string[] = []
    await run(
      async () => {
        try {
          for (const vendor of changedBids) {
            const key = String(vendor.projectVendor.id)
            await api.saveBidPrice(vendor.projectVendor.id, currentBid(vendor))
            doneBids.push(key)
          }
          for (const vendor of changedManual) {
            const key = String(vendor.projectVendor.id)
            const cell = manualEdits.get(key, savedManual(vendor))
            const basis = cell.basis.trim()
            await api.saveManualPriceScore(vendor.projectVendor.id, { score: cell.score, basis: basis === '' ? null : basis })
            doneManual.push(key)
          }
        } finally {
          // 중간에 실패해도 저장된 칸은 편집 목록에서 빼고, 남은 칸의 입력은 그대로 둔다.
          bidEdits.clear(doneBids)
          manualEdits.clear(doneManual)
        }
      },
      { successMessage: manual ? '입찰가격과 가격점수를 저장했습니다.' : '입찰가격을 저장했습니다.' },
    )
  }

  function toggleTrace(id: Id) {
    setOpenTraces((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function resultOf(vendor: BaseScoresView['vendors'][number]): RowResult {
    if (preview !== null) {
      return preview.get(vendor.projectVendor.id) ?? { score: null, error: null, trace: null }
    }
    return { score: vendor.priceScore, error: vendor.priceError, trace: vendor.priceTrace }
  }

  /** 계산 불가 사유에 맞는 "고치러 가기" */
  function errorLink(error: string) {
    if (formula === null || error.includes('산식')) {
      return (
        <ButtonLink size="sm" to={paths.admin.project(project.id, 'criteria')}>
          평가기준으로 가기
        </ButtonLink>
      )
    }
    if (
      (error.includes('추정가격') && project.estimatedPrice === null) ||
      (error.includes('사업예산') && project.budgetAmount === null)
    ) {
      return (
        <ButtonLink size="sm" to={paths.admin.project(project.id, 'info')}>
          기본정보로 가기
        </ButtonLink>
      )
    }
    return null
  }

  const columnCount = manual ? 4 : 5
  const branchCount = formula?.branches.length ?? 0

  return (
    <Card
      title="가격평가"
      description={`가격 배점 ${formatNumber(priceMax, 2)}점 · 소수 ${project.decimalPlaces}자리 ${LABELS.roundingMode[project.roundingMode]} · 추정가격 ${formatMoney(project.estimatedPrice, '미입력')} · 사업예산 ${formatMoney(project.budgetAmount, '미입력')}`}
      actions={
        locked ? undefined : (
          <>
            {changeCount > 0 && <Badge tone="warning">저장하지 않은 칸 {changeCount}개</Badge>}
            <Button
              onClick={() => {
                bidEdits.clear(bidEdits.keys)
                manualEdits.clear(manualEdits.keys)
              }}
              disabled={changeCount === 0 || pending}
            >
              되돌리기
            </Button>
            <Button
              variant="primary"
              onClick={() => void save()}
              loading={pending}
              disabled={changeCount === 0 || hasError}
              title={hasError ? '오류를 고쳐야 저장할 수 있습니다.' : undefined}
            >
              {manual ? '입찰가격·가격점수 저장' : '입찰가격 저장'}
            </Button>
          </>
        )
      }
    >
      <div className="stack">
        {formula === null ? (
          <Notice
            tone="warning"
            title="가격 산식이 정해지지 않았습니다"
            actions={<ButtonLink to={paths.admin.project(project.id, 'criteria')}>평가기준으로 가기</ButtonLink>}
          >
            입찰가격은 먼저 입력해 둘 수 있습니다. 가격점수는 평가기준에서 가격 산식을 저장한 뒤에 계산됩니다.
          </Notice>
        ) : (
          <dl className="crit-kv">
            <dt>적용 산식</dt>
            <dd>
              <span className="row">
                <strong>{manual ? '직접 입력' : formula.name || '(이름 없음)'}</strong>
                <Badge tone={manual ? 'warning' : 'info'}>{manual ? '직접 입력' : '산식으로 계산'}</Badge>
                {!manual && (
                  <Button size="sm" onClick={() => setViewOpen(true)}>
                    산식 보기
                  </Button>
                )}
              </span>
            </dd>
            <dt>요약</dt>
            <dd>
              <FormulaSummary formula={formula} />
            </dd>
          </dl>
        )}

        {manual && (
          <Notice tone="info">
            직접 입력 방식입니다. 업체별 가격점수와 산정 근거를 모두 입력해야 결과를 확정할 수 있습니다. 시스템은 가격점수를
            계산하지 않습니다.
          </Notice>
        )}
        {preview !== null && (
          <Notice tone="warning">
            저장하지 않은 입찰가격으로 계산한 미리보기입니다. [입찰가격 저장]을 눌러야 집계에 반영됩니다.
          </Notice>
        )}

        {vendors.length === 0 ? (
          <EmptyState
            title="참가업체가 없습니다."
            description="참가업체를 먼저 등록하세요."
            action={<ButtonLink to={paths.admin.project(project.id, 'vendors')}>참가업체·제안서로 가기</ButtonLink>}
          />
        ) : (
          <TableScroll stickyFirstColumn label="가격평가 입력표">
            <table className="ui-table crit-table">
              <caption>업체별 입찰가격과 가격점수</caption>
              <thead>
                <tr>
                  <th scope="col">업체</th>
                  <th scope="col">입찰가격</th>
                  <th scope="col">가격점수</th>
                  {manual ? (
                    <th scope="col">산정 근거</th>
                  ) : (
                    <>
                      <th scope="col">적용 구간</th>
                      <th scope="col">
                        <span className="visually-hidden">계산 과정</span>
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {vendors.map((vendor) => {
                  const id = vendor.projectVendor.id
                  const key = String(id)
                  const excluded = vendor.projectVendor.status !== 'ACTIVE'
                  const disabled = locked || excluded
                  const bid = currentBid(vendor)
                  const bidProblem = bidError(bid)
                  const unit = excluded ? undefined : unitWarning(bid, project.estimatedPrice)
                  const result = resultOf(vendor)
                  const traceOpen = openTraces.has(id) && result.trace !== null && formula !== null
                  const manualSaved = savedManual(vendor)
                  const manualCell = manualEdits.get(key, manualSaved)
                  const manualProblem = manualError(manualCell)

                  return (
                    <Fragment key={id}>
                      <tr className={excluded ? 'is-excluded' : undefined}>
                        <th scope="row" className="is-nowrap">
                          {vendor.vendorName}
                          {excluded && (
                            <div>
                              <Badge tone="neutral">제외</Badge>
                            </div>
                          )}
                        </th>
                        <td>
                          <div className="crit-cell crit-cell--money">
                            <MoneyInput
                              aria-label={`${vendor.vendorName} 입찰가격`}
                              value={bid}
                              onChange={(value) => bidEdits.set(key, value, vendor.projectVendor.bidPrice)}
                              disabled={disabled}
                              invalid={bidProblem !== undefined}
                            />
                            {bidProblem !== undefined && (
                              <div className="crit-issue crit-issue--error" role="alert">
                                {bidProblem}
                              </div>
                            )}
                            {unit !== undefined && <div className="crit-issue crit-issue--warning">주의: {unit}</div>}
                          </div>
                        </td>
                        {excluded ? (
                          <td colSpan={columnCount - 2} className="text-muted">
                            제외된 업체는 가격점수를 계산하지 않고, 입찰가격도 최저입찰가격 같은 집계 값에 넣지 않습니다.
                          </td>
                        ) : manual ? (
                          <>
                            <td>
                              <div className="crit-cell">
                                <NumberInput
                                  aria-label={`${vendor.vendorName} 가격점수`}
                                  value={manualCell.score}
                                  onChange={(score) => manualEdits.set(key, { ...manualCell, score }, manualSaved)}
                                  min={0}
                                  max={priceMax}
                                  decimals={project.decimalPlaces}
                                  suffix="점"
                                  disabled={disabled}
                                  invalid={manualProblem !== undefined}
                                />
                                {manualProblem !== undefined && (
                                  <div className="crit-issue crit-issue--error" role="alert">
                                    {manualProblem}
                                  </div>
                                )}
                                {manualCell.score === null && (
                                  <div className="crit-issue crit-issue--warning">주의: 가격점수를 입력해야 결과를 확정할 수 있습니다.</div>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="crit-cell">
                                <TextInput
                                  aria-label={`${vendor.vendorName} 가격점수 산정 근거`}
                                  value={manualCell.basis}
                                  onChange={(basis) => manualEdits.set(key, { ...manualCell, basis }, manualSaved)}
                                  placeholder="산정 근거"
                                  maxLength={300}
                                  disabled={disabled}
                                />
                                {manualCell.score !== null && manualCell.basis.trim() === '' && (
                                  <div className="crit-issue crit-issue--warning">
                                    주의: 산정 근거를 입력해야 결과를 확정할 수 있습니다.
                                  </div>
                                )}
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td>
                              {result.score !== null ? (
                                <>
                                  <strong>{formatScore(result.score, project.decimalPlaces)}점</strong>
                                  {result.trace?.clamped === 'MAX' && <div className="text-sm text-muted">배점으로 맞춤</div>}
                                  {result.trace?.clamped === 'MIN' && <div className="text-sm text-muted">0점으로 맞춤</div>}
                                </>
                              ) : (
                                <div className="stack stack--sm">
                                  <span className="text-danger">
                                    <strong>계산 불가</strong> — {result.error ?? '가격점수를 계산할 수 없습니다.'}
                                  </span>
                                  {result.error !== null && errorLink(result.error)}
                                </div>
                              )}
                            </td>
                            <td className="is-nowrap">
                              {result.trace !== null ? branchLabel(result.trace.branchIndex, branchCount) : '-'}
                            </td>
                            <td>
                              <Button
                                size="sm"
                                aria-expanded={traceOpen}
                                disabled={result.trace === null}
                                title={result.trace === null ? '계산된 뒤에 볼 수 있습니다.' : undefined}
                                onClick={() => toggleTrace(id)}
                              >
                                계산 과정
                              </Button>
                            </td>
                          </>
                        )}
                      </tr>
                      {traceOpen && result.trace !== null && formula !== null && (
                        <tr>
                          <td colSpan={columnCount} className="crit-table__trace">
                            <PriceTraceDetail
                              trace={result.trace}
                              formula={formula}
                              score={result.score}
                              maxScore={priceMax}
                              decimalPlaces={project.decimalPlaces}
                              roundingLabel={LABELS.roundingMode[project.roundingMode]}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>

      <PriceFormulaViewModal
        open={viewOpen}
        title={`가격 산식 — ${formula?.name ?? ''}`}
        formula={formula}
        onClose={() => setViewOpen(false)}
        actions={<ButtonLink to={paths.admin.project(project.id, 'criteria')}>평가기준에서 편집</ButtonLink>}
      />
    </Card>
  )
}
