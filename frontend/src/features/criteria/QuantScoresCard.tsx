/**
 * A-07 정량·가격평가의 위쪽: 업체 × 정량항목 입력표. 칸마다 점수와 산정 근거를 넣는다.
 * 정량점수는 객관 지표로 산정해 관리자가 입력하며 모든 위원에게 같은 값이다(docs/02-process.md 2.4).
 */
import { api } from '../../api'
import type { BaseScoresView } from '../../api'
import { paths } from '../../app'
import type { Id } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Badge, Button, ButtonLink, Card, EmptyState, formatNumber, NumberInput, TableScroll, TextInput } from '../../ui'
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

function decimalsOf(value: number): number {
  const text = String(value)
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

export function QuantScoresCard({ view, locked }: QuantScoresCardProps) {
  const { project, quantCriteria, vendors } = view
  const edits = useEdits<Cell>()
  const { run, pending } = useRunAction()

  function savedCell(vendor: BaseScoresView['vendors'][number], criterionId: Id): { cell: Cell; exists: boolean } {
    const saved = vendor.quantScores.find((row) => row.criterionId === criterionId)
    return saved
      ? { cell: { score: saved.score, basis: saved.basis ?? '' }, exists: true }
      : { cell: { score: null, basis: '' }, exists: false }
  }

  /** 고친 칸의 오류. 고치지 않은 칸은 검사하지 않는다. */
  function cellError(cell: Cell, maxScore: number, existed: boolean): string | undefined {
    if (cell.score === null) {
      return existed ? '저장된 점수는 지울 수 없습니다. 0점이면 0을 입력하세요.' : '점수를 입력하세요.'
    }
    if (cell.score < 0 || cell.score > maxScore) return `0점 이상 ${formatNumber(maxScore, 2)}점 이하로 입력하세요.`
    if (decimalsOf(cell.score) > project.decimalPlaces) return `소수 ${project.decimalPlaces}자리까지만 입력하세요.`
    return undefined
  }

  interface Pending {
    key: string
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
      const saved = savedCell(vendor, criterion.id)
      const cell = edits.get(key, saved.cell)
      changed.push({
        key,
        projectVendorId: vendor.projectVendor.id,
        criterionId: criterion.id,
        cell,
        error: cellError(cell, criterion.maxScore ?? 0, saved.exists),
      })
    }
  }
  const hasError = changed.some((item) => item.error !== undefined)

  async function save() {
    if (changed.length === 0 || hasError) return
    const done: string[] = []
    await run(
      async () => {
        try {
          for (const item of changed) {
            const basis = item.cell.basis.trim()
            await api.saveQuantScore(item.projectVendorId, item.criterionId, {
              score: item.cell.score ?? 0,
              basis: basis === '' ? null : basis,
            })
            done.push(item.key)
          }
        } finally {
          // 중간에 실패해도 저장된 칸은 편집 목록에서 빼고, 남은 칸의 입력은 그대로 둔다.
          edits.clear(done)
        }
      },
      { successMessage: `정량점수 ${changed.length}건을 저장했습니다.` },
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
      description={`객관 지표로 산정한 점수와 근거를 업체별로 입력합니다. 점수는 소수 ${project.decimalPlaces}자리까지 입력할 수 있습니다.`}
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
                const saved = savedCell(vendor, criterion.id)
                const base = saved.cell
                const cell = edits.get(key, base)
                const error = edits.has(key) ? cellError(cell, criterion.maxScore ?? 0, saved.exists) : undefined
                if (cell.score === null) missing = true
                else sum += Math.round(cell.score * 10000)
                return (
                  <td key={criterion.id}>
                    <div className="crit-cell">
                      <NumberInput
                        aria-label={`${vendor.vendorName} ${criterion.name} 점수`}
                        value={cell.score}
                        onChange={(score) => edits.set(key, { ...cell, score }, base)}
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
                        onChange={(basis) => edits.set(key, { ...cell, basis }, base)}
                        placeholder="산정 근거"
                        maxLength={300}
                        disabled={disabled}
                      />
                      {error !== undefined && (
                        <div className="crit-issue crit-issue--error" role="alert">
                          {error}
                        </div>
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
    </Card>
  )
}
