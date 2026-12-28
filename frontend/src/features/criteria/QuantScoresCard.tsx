/**
 * A-07 정량·가격평가의 위쪽: 업체 × 정량항목 입력표. 칸마다 점수와 산정 근거를 넣는다.
 * 점수를 비워 저장하면 저장된 점수와 산정 근거를 지운다("입력하지 않음"으로 돌아간다).
 * 정량점수는 객관 지표로 산정해 관리자가 입력하며 모든 위원에게 같은 값이다(docs/02-process.md 2.4).
 */
import { api } from '../../api'
import type { BaseScoresView } from '../../api'
import { paths } from '../../app'
import type { Id } from '../../domain/types'
import { notifyDataChanged, useRunAction, useUnsavedChanges } from '../../hooks'
import { Badge, Button, ButtonLink, Card, EmptyState, formatNumber, NumberInput, TableScroll, TextInput } from '../../ui'
import { decimalsOf } from './criteriaModel'
import { DraftConflictNotice } from './DraftConflictNotice'
import { useEdits } from './useEdits'
import './criteria.css'

interface Cell {
  score: number | null
  basis: string
}

export interface QuantScoresCardProps {
  view: BaseScoresView
  /** 확정 상태면 true */
  locked: boolean
}

function cellKey(projectVendorId: Id, criterionId: Id): string {
  return `${projectVendorId}:${criterionId}`
}

/** 칸마다 저장된 값. 저장된 점수가 없으면 score가 null이다. */
function quantRows(view: BaseScoresView): Record<string, Cell> {
  const rows: Record<string, Cell> = {}
  for (const vendor of view.vendors) {
    for (const criterion of view.quantCriteria) {
      const saved = vendor.quantScores.find((row) => row.criterionId === criterion.id)
      rows[cellKey(vendor.projectVendor.id, criterion.id)] = { score: saved?.score ?? null, basis: saved?.basis ?? '' }
    }
  }
  return rows
}

export function QuantScoresCard({ view, locked }: QuantScoresCardProps) {
  const { project, quantCriteria, vendors } = view
  const edits = useEdits(view, quantRows)
  const { run, pending } = useRunAction()

  /** 고친 칸의 오류. 고치지 않은 칸은 검사하지 않는다. */
  function cellError(cell: Cell, maxScore: number, existed: boolean): string | undefined {
    // 저장된 점수를 비우면 지우는 것이다. 점수 없이 근거만 새로 저장할 수는 없다.
    if (cell.score === null) return existed ? undefined : '점수를 입력하세요. 산정 근거만 저장할 수는 없습니다.'
    if (cell.score < 0 || cell.score > maxScore) return `0점 이상 ${formatNumber(maxScore, 2)}점 이하로 입력하세요.`
    if (decimalsOf(cell.score) > project.decimalPlaces) return `소수 ${project.decimalPlaces}자리까지만 입력하세요.`
    return undefined
  }

  interface Pending {
    key: string
    label: string
    projectVendorId: Id
    criterionId: Id
    cell: Cell
    error: string | undefined
  }
  const changed: Pending[] = []
  for (const vendor of vendors) {
    for (const criterion of quantCriteria) {
      const key = cellKey(vendor.projectVendor.id, criterion.id)
      if (!edits.has(key)) continue
      const cell = edits.get(key)
      changed.push({
        key,
        label: `${vendor.vendorName} ${criterion.name}`,
        projectVendorId: vendor.projectVendor.id,
        criterionId: criterion.id,
        cell,
        error: cellError(cell, criterion.maxScore ?? 0, edits.stored(key).score !== null),
      })
    }
  }
  useUnsavedChanges(changed.length > 0 && !locked)
  const hasError = changed.some((item) => item.error !== undefined)
  const removeCount = changed.filter((item) => item.cell.score === null).length
  const saveCount = changed.length - removeCount

  async function save() {
    if (changed.length === 0 || hasError) return
    const saved: Record<string, Cell> = {}
    edits.begin(changed.map((item) => item.key))
    await run(
      async () => {
        try {
          for (const item of changed) {
            const basis = item.cell.basis.trim()
            const next = await api.saveQuantScore(item.projectVendorId, item.criterionId, {
              score: item.cell.score,
              basis: item.cell.score === null || basis === '' ? null : basis,
            })
            saved[item.key] = quantRows(next)[item.key]
          }
        } finally {
          // 중간에 실패해도 저장된 칸은 저장한 값으로 두고, 남은 칸의 입력은 그대로 둔다.
          edits.finish(saved)
          notifyDataChanged()
        }
      },
      {
        successMessage: [saveCount > 0 && `정량점수 ${saveCount}건을 저장했습니다.`, removeCount > 0 && `정량점수 ${removeCount}건을 지웠습니다.`]
          .filter(Boolean)
          .join(' '),
      },
    )
  }

  if (quantCriteria.length === 0) {
    return (
      <Card title="정량평가">
        <EmptyState
          title="정량평가 항목이 없습니다."
          description="정량평가를 하려면 평가기준에서 정량 유형의 평가항목을 추가하세요."
          action={<ButtonLink to={paths.admin.project(project.id, 'criteria')}>평가기준으로 가기</ButtonLink>}
        />
      </Card>
    )
  }
  if (vendors.length === 0) {
    return (
      <Card title="정량평가">
        <EmptyState
          title="참가업체가 없습니다."
          description="참가업체를 먼저 등록하세요."
          action={<ButtonLink to={paths.admin.project(project.id, 'vendors')}>참가업체·제안서로 가기</ButtonLink>}
        />
      </Card>
    )
  }

  const quantMax = quantCriteria.reduce((sum, criterion) => sum + Math.round((criterion.maxScore ?? 0) * 10000), 0) / 10000

  return (
    <Card
      title="정량평가"
      description={`객관 지표로 산정한 점수와 근거를 업체별로 입력합니다. 점수는 소수 ${project.decimalPlaces}자리까지 입력할 수 있고, 비워서 저장하면 지워집니다.`}
      actions={
        locked ? undefined : (
          <>
            {changed.length > 0 && <Badge tone="warning">저장하지 않은 칸 {changed.length}개</Badge>}
            <Button onClick={() => edits.clear(edits.keys)} disabled={changed.length === 0 || pending}>
              되돌리기
            </Button>
            <Button
              variant="primary"
              onClick={() => void save()}
              loading={pending}
              disabled={changed.length === 0 || hasError}
              title={hasError ? '오류를 고쳐야 저장할 수 있습니다.' : undefined}
            >
              정량점수 저장
            </Button>
          </>
        )
      }
    >
      <div className="stack">
        {edits.conflicts.length > 0 && !locked && (
          <DraftConflictNotice
            cells={changed.filter((item) => edits.conflicts.includes(item.key)).map((item) => item.label)}
            onLoad={() => edits.clear(edits.conflicts)}
          />
        )}
        <TableScroll stickyFirstColumn label="정량평가 입력표">
          <table className="ui-table crit-table">
            <caption>업체별 정량평가 점수와 산정 근거</caption>
            <thead>
              <tr>
                <th scope="col">업체</th>
                {quantCriteria.map((criterion) => (
                  <th key={criterion.id} scope="col" title={criterion.description ?? undefined}>
                    {criterion.name}
                    <div className="text-muted text-sm">배점 {formatNumber(criterion.maxScore ?? 0, 2)}점</div>
                  </th>
                ))}
                <th scope="col" className="is-right">
                  정량 합계
                  <div className="text-muted text-sm">배점 {formatNumber(quantMax, 2)}점</div>
                </th>
              </tr>
            </thead>
            <tbody>
              {vendors.map((vendor) => {
                const excluded = vendor.projectVendor.status !== 'ACTIVE'
                const disabled = locked || excluded
                let sum = 0
                let missing = false
                const cells = quantCriteria.map((criterion) => {
                  const key = cellKey(vendor.projectVendor.id, criterion.id)
                  const cell = edits.get(key)
                  const exists = edits.stored(key).score !== null
                  const error = edits.has(key) ? cellError(cell, criterion.maxScore ?? 0, exists) : undefined
                  if (cell.score === null) missing = true
                  else sum += Math.round(cell.score * 10000)
                  return (
                    <td key={criterion.id}>
                      <div className="crit-cell">
                        <NumberInput
                          aria-label={`${vendor.vendorName} ${criterion.name} 점수`}
                          value={cell.score}
                          onChange={(score) => edits.set(key, { score })}
                          min={0}
                          max={criterion.maxScore ?? undefined}
                          decimals={project.decimalPlaces}
                          suffix="점"
                          disabled={disabled}
                          invalid={error !== undefined}
                        />
                        <TextInput
                          aria-label={`${vendor.vendorName} ${criterion.name} 산정 근거`}
                          value={cell.basis}
                          onChange={(basis) => edits.set(key, { basis })}
                          placeholder="산정 근거"
                          maxLength={300}
                          disabled={disabled}
                        />
                        {error !== undefined && (
                          <div className="crit-issue crit-issue--error" role="alert">
                            {error}
                          </div>
                        )}
                        {edits.has(key) && exists && cell.score === null && (
                          <div className="crit-issue crit-issue--warning">주의: 저장하면 점수와 산정 근거가 지워집니다.</div>
                        )}
                      </div>
                    </td>
                  )
                })
                return (
                  <tr key={vendor.projectVendor.id} className={excluded ? 'is-excluded' : undefined}>
                    <th scope="row" className="is-nowrap">
                      {vendor.vendorName}
                      {excluded && (
                        <div>
                          <Badge tone="neutral">제외</Badge>
                        </div>
                      )}
                    </th>
                    {cells}
                    <td className="is-right crit-table__sum">
                      {formatNumber(sum / 10000, 4)}점
                      {missing && !excluded && <div className="text-sm text-danger">미입력 항목 있음</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </Card>
  )
}
