/**
 * A-09의 "결과 확정" 구역: 확정 전 점검, 동점 순위 지정과 협상적격 조정(사유), [결과 확정] 버튼.
 * 사용 예: <ConfirmCard view={resultsView} />
 */
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../../api'
import type { CheckItem, ResultsView } from '../../api'
import { paths } from '../../app'
import type { ProjectTabKey } from '../../app'
import type { Id } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Badge, Button, Card, CheckList, Notice, Select, TableScroll, TextInput, useConfirm } from '../../ui'
import { buildAdjustments, EMPTY_DRAFT, sortByRank, tiedGroups } from './resultHelpers'
import type { AdjustDraft, AdjustDrafts } from './resultHelpers'
import './results.css'

const TAB_KEYS: ProjectTabKey[] = [
  'info',
  'criteria',
  'vendors',
  'evaluators',
  'base-scores',
  'progress',
  'results',
  'changes',
  'reports',
]

type EligibleChoice = 'AUTO' | 'CHANGE'

export function ConfirmCard({ view }: { view: ResultsView }) {
  const { project, aggregate, confirmChecks } = view
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const [drafts, setDrafts] = useState<AdjustDrafts>({})
  const [adjustOpen, setAdjustOpen] = useState(false)

  const isOpen = project.status === 'OPEN'
  const groups = tiedGroups(aggregate.vendors)
  const hasTie = groups.length > 0
  const showAdjust = isOpen && (hasTie || adjustOpen)
  const failed = confirmChecks.filter((item) => !item.ok)
  const build = buildAdjustments(aggregate.vendors, showAdjust ? drafts : {})
  const canConfirm = isOpen && failed.length === 0 && build.errors.length === 0
  const nextVersionNo = Math.max(0, ...view.versions.map((version) => version.versionNo)) + 1

  function patchDraft(projectVendorId: Id, patch: Partial<AdjustDraft>) {
    setDrafts((prev) => ({ ...prev, [projectVendorId]: { ...(prev[projectVendorId] ?? EMPTY_DRAFT), ...patch } }))
  }

  function goToCheck(item: CheckItem) {
    const tab = item.target?.tab
    if (tab && (TAB_KEYS as string[]).includes(tab)) navigate(paths.admin.project(project.id, tab as ProjectTabKey))
  }

  async function confirmNow() {
    const lines = build.adjustments.map((adjustment) => {
      const vendor = aggregate.vendors.find((item) => item.projectVendorId === adjustment.projectVendorId)
      const parts: string[] = []
      if (adjustment.rank !== undefined) parts.push(`${adjustment.rank}위로 지정`)
      if (adjustment.isNegotiationEligible !== undefined) {
        parts.push(adjustment.isNegotiationEligible ? '협상적격으로 변경' : '협상 부적격으로 변경')
      }
      return `· ${vendor?.vendorName ?? ''}: ${parts.join(', ')} (사유: ${adjustment.note})`
    })
    const { confirmed } = await confirm({
      title: '결과 확정',
      message: [
        `지금의 집계 결과를 확정 버전 ${nextVersionNo}(으)로 저장하고 사업을 확정 상태로 바꿉니다.`,
        '확정하면 점수와 순위가 고정됩니다. 바꾸려면 사유를 적고 확정을 취소해야 합니다.',
        ...(lines.length > 0 ? ['', '관리자 지정 내용', ...lines] : []),
      ].join('\n'),
      confirmLabel: '결과 확정',
    })
    if (!confirmed) return
    const result = await run(() => api.confirmResults(project.id, build.adjustments), {
      successMessage: `결과를 확정했습니다(확정 버전 ${nextVersionNo}).`,
    })
    if (result.ok) {
      setDrafts({})
      setAdjustOpen(false)
    }
  }

  if (!isOpen) {
    return (
      <Card title="결과 확정">
        <div className="row row--between">
          <span className="text-muted">
            이미 결과가 확정되었습니다. 다시 확정하려면 화면 위쪽의 [확정 취소]로 확정을 먼저 취소하세요.
          </span>
          <Button variant="primary" disabled>
            결과 확정
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <Card
      title="결과 확정"
      description="아래 점검을 모두 통과해야 확정할 수 있습니다. 확정하면 지금의 집계 결과가 결과 버전으로 저장됩니다."
    >
      <div className="stack">
        <div>
          <h3 className="text-bold">확정 전 점검</h3>
          <CheckList items={confirmChecks} onGo={goToCheck} goLabel="해당 탭으로 가기" />
        </div>

        {hasTie && (
          <Notice tone="warning" title="동점으로 순위가 갈리지 않은 업체가 있습니다.">
            {groups.map((group) => (
              <div key={group.rank}>
                {group.vendors.map((vendor) => vendor.vendorName).join(', ')}: {group.ranks[0]}위부터{' '}
                {group.ranks[group.ranks.length - 1]}위까지를 겹치지 않게 지정하고 사유를 적어 주세요.
              </div>
            ))}
          </Notice>
        )}

        {showAdjust && (
          <div className="stack stack--sm">
            <h3 className="text-bold">순위·협상적격 지정</h3>
            <p className="text-muted text-sm">
              지정한 내용과 사유는 확정 버전과 접속·변경 기록에 남습니다. 협상순위는 지정이 끝난 순위로 협상적격 업체만 놓고
              다시 매깁니다.
            </p>
            <TableScroll label="순위·협상적격 지정">
              <table className="ui-table">
                <caption className="visually-hidden">순위·협상적격 지정</caption>
                <thead>
                  <tr>
                    <th scope="col">업체</th>
                    <th scope="col" className="is-center">
                      자동 산정 순위
                    </th>
                    <th scope="col">지정 순위</th>
                    <th scope="col" className="is-center">
                      자동 산정 협상적격
                    </th>
                    <th scope="col">협상적격 조정</th>
                    <th scope="col">사유</th>
                  </tr>
                </thead>
                <tbody>
                  {sortByRank(aggregate.vendors).map((vendor) => {
                    const draft = drafts[vendor.projectVendorId] ?? EMPTY_DRAFT
                    const group = groups.find((item) => item.vendors.includes(vendor))
                    const eligibleChanged = draft.eligible !== null && draft.eligible !== vendor.isNegotiationEligible
                    const adjusted = (group !== undefined && draft.rank !== null) || eligibleChanged
                    const choice: EligibleChoice = eligibleChanged ? 'CHANGE' : 'AUTO'
                    return (
                      <tr key={vendor.projectVendorId}>
                        <th scope="row" className="is-nowrap">
                          {vendor.vendorName}
                        </th>
                        <td className="is-center is-nowrap">
                          {vendor.rank ?? '-'}
                          {vendor.tied && (
                            <>
                              {' '}
                              <Badge tone="warning">동점</Badge>
                            </>
                          )}
                        </td>
                        <td>
                          {group ? (
                            <Select
                              aria-label={`${vendor.vendorName}의 지정 순위`}
                              value={draft.rank !== null ? String(draft.rank) : ''}
                              onChange={(value) => patchDraft(vendor.projectVendorId, { rank: Number(value) })}
                              placeholder="순위 선택"
                              options={group.ranks.map((rank) => ({ value: String(rank), label: `${rank}위` }))}
                            />
                          ) : (
                            <span className="text-muted">동점이 아니어서 지정하지 않습니다</span>
                          )}
                        </td>
                        <td className="is-center">
                          {vendor.isNegotiationEligible ? <Badge tone="success">적격</Badge> : <Badge tone="danger">부적격</Badge>}
                        </td>
                        <td>
                          <Select<EligibleChoice>
                            aria-label={`${vendor.vendorName}의 협상적격 조정`}
                            value={choice}
                            onChange={(value) =>
                              patchDraft(vendor.projectVendorId, {
                                eligible: value === 'CHANGE' ? !vendor.isNegotiationEligible : null,
                              })
                            }
                            options={[
                              { value: 'AUTO', label: '자동 산정대로' },
                              {
                                value: 'CHANGE',
                                label: vendor.isNegotiationEligible ? '부적격으로 변경' : '적격으로 변경',
                              },
                            ]}
                          />
                        </td>
                        <td>
                          <TextInput
                            className="results-adjust-note"
                            aria-label={`${vendor.vendorName}의 지정 사유`}
                            value={draft.note}
                            onChange={(value) => patchDraft(vendor.projectVendorId, { note: value })}
                            disabled={!adjusted}
                            invalid={adjusted && draft.note.trim() === ''}
                            placeholder={adjusted ? '사유(필수)' : '지정한 업체만 입력합니다'}
                            maxLength={500}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </TableScroll>
          </div>
        )}

        <div className="row row--between row--top">
          <div>
            {!hasTie && (
              <Button
                onClick={() => {
                  setAdjustOpen((open) => !open)
                  setDrafts({})
                }}
              >
                {adjustOpen ? '협상적격 조정 닫기' : '협상적격 조정'}
              </Button>
            )}
          </div>
          <div className="results-confirm-action">
            <Button variant="primary" size="lg" disabled={!canConfirm} loading={pending} onClick={() => void confirmNow()}>
              결과 확정
            </Button>
            {!canConfirm && (
              <ul className="text-danger text-sm" aria-label="결과를 확정할 수 없는 이유">
                {failed.length > 0 && (
                  <li>확정 전 점검 {failed.length}건을 통과하지 못했습니다. 위의 점검 목록에서 확인하세요.</li>
                )}
                {build.errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Card>
  )
}
