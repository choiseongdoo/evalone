/**
 * A-04 평가기준 ① 평가항목: 평가부문(상위)과 세부항목(하위)의 2단 트리 편집.
 * 부문 배점은 세부항목 합계로 자동 표시하고, 표 아래에 유형별 소계와 전체 합계를 보여준다.
 */
import { api } from '../../api'
import type { CriteriaBundle } from '../../api'
import { LABELS } from '../../domain/types'
import type { EvalType } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Badge, Button, Card, formatNumber, Notice, NumberInput, Select, TableScroll, TextInput } from '../../ui'
import {
  draftTotals,
  groupScore,
  moveItem,
  newKey,
  priceLeafCount,
  toCriterionInputs,
  toDraftGroups,
  validateCriteria,
} from './criteriaModel'
import type { DraftChild, DraftGroup } from './criteriaModel'
import { useDraft } from './useDraft'
import './criteria.css'

const TYPE_OPTIONS: { value: EvalType; label: string }[] = [
  { value: 'QUAL', label: LABELS.evalType.QUAL },
  { value: 'QUANT', label: LABELS.evalType.QUANT },
  { value: 'PRICE', label: LABELS.evalType.PRICE },
]

export interface CriteriaTreeCardProps {
  bundle: CriteriaBundle
  /** 준비 상태가 아니면 true. 입력란을 비활성으로 보여준다. */
  locked: boolean
}

function FieldError({ message }: { message: string | undefined }) {
  if (message === undefined) return null
  return (
    <div className="crit-issue crit-issue--error" role="alert">
      {message}
    </div>
  )
}

export function CriteriaTreeCard({ bundle, locked }: CriteriaTreeCardProps) {
  const { project } = bundle
  const savedGroups = toDraftGroups(bundle.criteria)
  const draft = useDraft<DraftGroup[]>(savedGroups)
  const groups = draft.value
  const { run, pending } = useRunAction()

  const validation = validateCriteria(groups)
  const totals = draftTotals(groups)
  const totalMismatch = totals.all !== project.totalScore
  const savedHasPrice = bundle.totals.price > 0 || bundle.criteria.some((row) => row.evalType === 'PRICE')
  const willDropFormula = savedHasPrice && project.priceFormula !== null && priceLeafCount(groups) === 0

  function updateGroup(key: string, change: Partial<DraftGroup>) {
    draft.set((current) => current.map((group) => (group.key === key ? { ...group, ...change } : group)))
  }
  function updateChild(groupKey: string, childKey: string, change: Partial<DraftChild>) {
    draft.set((current) =>
      current.map((group) =>
        group.key === groupKey
          ? { ...group, children: group.children.map((child) => (child.key === childKey ? { ...child, ...change } : child)) }
          : group,
      ),
    )
  }
  function addGroup() {
    draft.set((current) => [
      ...current,
      { key: newKey(), evalType: 'QUAL', name: '', description: '', maxScore: null, children: [] },
    ])
  }
  function addChild(groupKey: string) {
    draft.set((current) =>
      current.map((group) =>
        group.key === groupKey
          ? {
              ...group,
              // 세부항목이 생기면 부문의 배점은 세부항목 합계가 된다.
              maxScore: null,
              children: [...group.children, { key: newKey(), name: '', description: '', maxScore: null }],
            }
          : group,
      ),
    )
  }

  async function save() {
    if (!validation.ok) return
    await run(() => api.saveCriteria(project.id, toCriterionInputs(groups)), { successMessage: '평가항목을 저장했습니다.' })
  }

  return (
    <Card
      title="① 평가항목"
      description="평가부문 아래에 세부항목을 둡니다. 세부항목의 유형은 평가부문을 따르고, 부문 배점은 세부항목 합계로 자동 계산됩니다. 정성은 평가위원이 평가하고, 정량은 관리자가 입력하며, 가격은 가격 산식으로 계산합니다."
      actions={
        locked ? undefined : (
          <>
            {draft.dirty && <Badge tone="warning">저장하지 않은 변경</Badge>}
            <Button onClick={draft.reset} disabled={!draft.dirty || pending}>
              되돌리기
            </Button>
            <Button
              variant="primary"
              onClick={() => void save()}
              loading={pending}
              disabled={!draft.dirty || !validation.ok}
              title={!validation.ok ? '오류를 고쳐야 저장할 수 있습니다.' : undefined}
            >
              평가항목 저장
            </Button>
          </>
        )
      }
    >
      <div className="stack">
        <TableScroll label="평가항목">
          <table className="ui-table crit-table crit-table--tree">
            <caption>평가항목과 배점</caption>
            <thead>
              <tr>
                <th scope="col" style={{ width: '5.5rem' }}>
                  순서
                </th>
                <th scope="col" style={{ width: '7.5rem' }}>
                  유형
                </th>
                <th scope="col" style={{ width: '26%' }}>
                  항목명
                </th>
                <th scope="col">평가 착안사항</th>
                <th scope="col" style={{ width: '8.5rem' }}>
                  배점
                </th>
                <th scope="col" style={{ width: '5rem' }}>
                  <span className="visually-hidden">삭제</span>
                </th>
              </tr>
            </thead>
            {groups.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={6} className="ui-table__empty">
                    평가항목이 없습니다. {locked ? '' : '[+ 평가부문]을 눌러 추가하세요.'}
                  </td>
                </tr>
              </tbody>
            )}
            {groups.map((group, groupIndex) => {
              const groupErrors = validation.rows.get(group.key)
              const hasChildren = group.children.length > 0
              const groupLabel = group.name.trim() === '' ? `${groupIndex + 1}번째 평가부문` : group.name.trim()
              return (
                <tbody key={group.key}>
                  <tr className="crit-table__group">
                    <td>
                      <span className="crit-order">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${groupLabel} 위로`}
                          title="위로"
                          disabled={locked || groupIndex === 0}
                          onClick={() => draft.set((current) => moveItem(current, groupIndex, -1))}
                        >
                          ▲
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${groupLabel} 아래로`}
                          title="아래로"
                          disabled={locked || groupIndex === groups.length - 1}
                          onClick={() => draft.set((current) => moveItem(current, groupIndex, 1))}
                        >
                          ▼
                        </Button>
                      </span>
                    </td>
                    <td>
                      <Select
                        aria-label={`${groupLabel} 유형`}
                        value={group.evalType}
                        onChange={(evalType) => updateGroup(group.key, { evalType })}
                        options={TYPE_OPTIONS}
                        disabled={locked}
                      />
                    </td>
                    <td>
                      <TextInput
                        aria-label={`${groupIndex + 1}번째 평가부문 이름`}
                        value={group.name}
                        onChange={(name) => updateGroup(group.key, { name })}
                        placeholder="평가부문 이름"
                        maxLength={100}
                        disabled={locked}
                        invalid={groupErrors?.name !== undefined}
                      />
                      <FieldError message={groupErrors?.name} />
                    </td>
                    <td>
                      <TextInput
                        aria-label={`${groupLabel} 평가 착안사항`}
                        value={group.description}
                        onChange={(description) => updateGroup(group.key, { description })}
                        placeholder={hasChildren ? '부문 설명(선택)' : '평가 착안사항'}
                        maxLength={300}
                        disabled={locked}
                      />
                    </td>
                    <td>
                      {hasChildren ? (
                        <div className="crit-table__sum" title="세부항목 배점의 합계">
                          {formatNumber(groupScore(group), 2)}점 <span className="text-muted text-sm">(합계)</span>
                        </div>
                      ) : (
                        <>
                          <NumberInput
                            aria-label={`${groupLabel} 배점`}
                            value={group.maxScore}
                            onChange={(maxScore) => updateGroup(group.key, { maxScore })}
                            decimals={2}
                            suffix="점"
                            disabled={locked}
                            invalid={groupErrors?.maxScore !== undefined}
                          />
                          <FieldError message={groupErrors?.maxScore} />
                        </>
                      )}
                    </td>
                    <td>
                      <Button
                        size="sm"
                        aria-label={`${groupLabel} 삭제`}
                        disabled={locked}
                        onClick={() => draft.set((current) => current.filter((item) => item.key !== group.key))}
                      >
                        삭제
                      </Button>
                    </td>
                  </tr>
                  {group.children.map((child, childIndex) => {
                    const childErrors = validation.rows.get(child.key)
                    const childLabel = child.name.trim() === '' ? `${groupLabel}의 ${childIndex + 1}번째 세부항목` : child.name.trim()
                    return (
                      <tr key={child.key}>
                        <td>
                          <span className="crit-order">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${childLabel} 위로`}
                              title="위로"
                              disabled={locked || childIndex === 0}
                              onClick={() => updateGroup(group.key, { children: moveItem(group.children, childIndex, -1) })}
                            >
                              ▲
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${childLabel} 아래로`}
                              title="아래로"
                              disabled={locked || childIndex === group.children.length - 1}
                              onClick={() => updateGroup(group.key, { children: moveItem(group.children, childIndex, 1) })}
                            >
                              ▼
                            </Button>
                          </span>
                        </td>
                        <td className="text-muted">{LABELS.evalType[group.evalType]}</td>
                        <td className="crit-table__child-name">
                          <TextInput
                            aria-label={`${groupLabel}의 ${childIndex + 1}번째 세부항목 이름`}
                            value={child.name}
                            onChange={(name) => updateChild(group.key, child.key, { name })}
                            placeholder="세부항목 이름"
                            maxLength={100}
                            disabled={locked}
                            invalid={childErrors?.name !== undefined}
                          />
                          <FieldError message={childErrors?.name} />
                        </td>
                        <td>
                          <TextInput
                            aria-label={`${childLabel} 평가 착안사항`}
                            value={child.description}
                            onChange={(description) => updateChild(group.key, child.key, { description })}
                            placeholder="평가 착안사항"
                            maxLength={300}
                            disabled={locked}
                          />
                        </td>
                        <td>
                          <NumberInput
                            aria-label={`${childLabel} 배점`}
                            value={child.maxScore}
                            onChange={(maxScore) => updateChild(group.key, child.key, { maxScore })}
                            decimals={2}
                            suffix="점"
                            disabled={locked}
                            invalid={childErrors?.maxScore !== undefined}
                          />
                          <FieldError message={childErrors?.maxScore} />
                        </td>
                        <td>
                          <Button
                            size="sm"
                            aria-label={`${childLabel} 삭제`}
                            disabled={locked}
                            onClick={() =>
                              updateGroup(group.key, { children: group.children.filter((item) => item.key !== child.key) })
                            }
                          >
                            삭제
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                  <tr className="crit-table__add">
                    <td />
                    <td />
                    <td colSpan={4} className="crit-table__child-name">
                      <Button size="sm" variant="ghost" disabled={locked} onClick={() => addChild(group.key)}>
                        + 세부항목
                      </Button>
                    </td>
                  </tr>
                </tbody>
              )
            })}
          </table>
        </TableScroll>

        <div>
          <Button onClick={addGroup} disabled={locked} title={locked ? '평가가 시작되어 평가항목을 바꿀 수 없습니다.' : undefined}>
            + 평가부문
          </Button>
        </div>

        <dl className="crit-totals" aria-label="유형별 소계와 합계">
          <div className="crit-totals__item">
            <dt>정성 소계</dt>
            <dd>{formatNumber(totals.qual, 2)}점</dd>
          </div>
          <div className="crit-totals__item">
            <dt>정량 소계</dt>
            <dd>{formatNumber(totals.quant, 2)}점</dd>
          </div>
          <div className="crit-totals__item">
            <dt>가격 소계</dt>
            <dd>{formatNumber(totals.price, 2)}점</dd>
          </div>
          <div className="crit-totals__item">
            <dt>전체 합계</dt>
            <dd>{formatNumber(totals.all, 2)}점</dd>
          </div>
          <div className="crit-totals__item">
            <dt>사업 총점</dt>
            <dd>{formatNumber(project.totalScore, 2)}점</dd>
          </div>
        </dl>

        {totalMismatch && (
          <Notice tone="warning" title="배점 합계가 사업 총점과 다릅니다">
            배점 합계는 {formatNumber(totals.all, 2)}점인데 사업 총점은 {formatNumber(project.totalScore, 2)}점입니다. 합계가 사업
            총점과 같아야 평가를 개시할 수 있습니다. 배점을 고치거나, 아래 "집계 방식"에서 사업 총점을 고치세요.
          </Notice>
        )}
        {validation.general.map((message) => (
          <Notice key={message} tone="danger">
            {message}
          </Notice>
        ))}
        {willDropFormula && (
          <Notice tone="warning">가격평가 항목을 없앤 채 저장하면, 저장되어 있는 가격 산식도 함께 지워집니다.</Notice>
        )}
      </div>
    </Card>
  )
}
