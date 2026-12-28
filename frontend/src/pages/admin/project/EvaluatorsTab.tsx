/** A-06 평가위원: 위원 배정, 제외·복구, 서약 상태, 서약 초기화, 안내 메일(선택) */
import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../../api'
import type { ProjectEvaluatorView } from '../../../api'
import { paths, useProjectContext } from '../../../app'
import { canEvaluateFor, LABELS } from '../../../domain/types'
import type { Id, Project } from '../../../domain/types'
import { EvaluatorMailCard } from '../../../features/mail/EvaluatorMailCard'
import { useApiQuery, useRunAction } from '../../../hooks'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  formatDateTime,
  Notice,
  QueryView,
  Select,
  StatusBadge,
  Table,
  useConfirm,
} from '../../../ui'
import type { TableColumn } from '../../../ui'
import '../../../features/setup/setup.css'

export default function EvaluatorsTab() {
  const { summary } = useProjectContext()
  const project = summary.project
  const query = useApiQuery(() => api.listProjectEvaluators(project.id), [project.id])
  return (
    <QueryView query={query} loadingLabel="평가위원을 불러오는 중입니다">
      {(rows) => (
        <div className="stack">
          <EvaluatorsContent project={project} departmentName={summary.departmentName} rows={rows} />
          <EvaluatorMailCard project={project} departmentName={summary.departmentName} rows={rows} />
        </div>
      )}
    </QueryView>
  )
}

/** 서약 초기화를 할 수 없으면 그 이유. 할 수 있으면 undefined */
function resetBlockedReason(row: ProjectEvaluatorView, confirmed: boolean): string | undefined {
  if (confirmed) return '결과가 확정되어 바꿀 수 없습니다.'
  if (row.projectEvaluator.submittedAt !== null) return '이미 최종제출한 위원의 서약은 초기화할 수 없습니다.'
  if (row.pledges.length === 0) return '아직 서약서를 제출하지 않아 초기화할 서약이 없습니다.'
  return undefined
}

interface EvaluatorsContentProps {
  project: Project
  departmentName: string
  rows: ProjectEvaluatorView[]
}

function EvaluatorsContent({ project, departmentName, rows }: EvaluatorsContentProps) {
  const confirm = useConfirm()
  const { run, pending } = useRunAction()

  const draft = project.status === 'DRAFT'
  const confirmed = project.status === 'CONFIRMED'
  const confirmedReason = confirmed ? '결과가 확정되어 바꿀 수 없습니다.' : undefined
  const unassignReason = draft
    ? undefined
    : confirmed
      ? '결과가 확정되어 바꿀 수 없습니다.'
      : '평가가 시작된 뒤에는 배정을 취소할 수 없습니다. 위원을 빼야 하면 제외 처리를 하세요.'

  async function exclude(row: ProjectEvaluatorView) {
    const name = row.user.name
    const { confirmed: ok, reason } = await confirm({
      title: '평가위원 제외',
      message: `${name} 위원을 이 사업의 평가에서 제외합니다.\n제외된 위원의 평가는 집계에서 빠지고, 제외한 기록은 남습니다.`,
      tone: 'danger',
      confirmLabel: '제외',
      reason: { label: '제외 사유', placeholder: '예: 이해충돌, 불참' },
    })
    if (!ok) return
    await run(() => api.excludeEvaluator(row.projectEvaluator.id, reason), {
      successMessage: `${name} 위원을 제외했습니다.`,
    })
  }

  async function restore(row: ProjectEvaluatorView) {
    const name = row.user.name
    const { confirmed: ok } = await confirm({
      title: '평가위원 복구',
      message: `${name} 위원을 다시 평가에 참여시킵니다. 이 위원이 제출한 평가는 다시 집계에 들어갑니다.\n제외 사유: ${row.projectEvaluator.excludeReason ?? '-'}`,
      confirmLabel: '복구',
    })
    if (!ok) return
    await run(() => api.restoreEvaluator(row.projectEvaluator.id), { successMessage: `${name} 위원을 복구했습니다.` })
  }

  async function resetPledges(row: ProjectEvaluatorView) {
    const name = row.user.name
    const { confirmed: ok } = await confirm({
      title: '서약 초기화',
      message: `${name} 위원이 제출한 서약을 무효로 하고 다시 받습니다.\n이 위원은 보안서약서와 이해충돌 확인서를 다시 제출해야 평가를 이어갈 수 있습니다. 초기화한 기록은 남습니다.`,
      tone: 'danger',
      confirmLabel: '서약 초기화',
    })
    if (!ok) return
    await run(() => api.resetPledges(row.projectEvaluator.id), {
      successMessage: `${name} 위원의 서약을 초기화했습니다.`,
    })
  }

  async function unassign(row: ProjectEvaluatorView) {
    const name = row.user.name
    const { confirmed: ok } = await confirm({
      title: '배정 취소',
      message: `${name} 위원의 배정을 취소하고 이 사업의 평가위원 목록에서 뺍니다.\n평가위원 계정은 그대로 남습니다.`,
      tone: 'danger',
      confirmLabel: '배정 취소',
      cancelLabel: '닫기',
    })
    if (!ok) return
    await run(() => api.unassignEvaluator(row.projectEvaluator.id), {
      successMessage: `${name} 위원의 배정을 취소했습니다.`,
    })
  }

  const columns: TableColumn<ProjectEvaluatorView>[] = [
    {
      key: 'name',
      header: '성명',
      nowrap: true,
      render: (row) => (
        <>
          {row.user.name}
          <span className="setup-sub">{row.user.loginId}</span>
        </>
      ),
    },
    {
      key: 'type',
      header: '구분',
      nowrap: true,
      render: (row) =>
        row.user.evaluatorType === null ? (
          '-'
        ) : (
          <Badge tone={row.user.evaluatorType === 'INTERNAL' ? 'info' : 'neutral'}>
            {LABELS.evaluatorType[row.user.evaluatorType]}
          </Badge>
        ),
    },
    {
      key: 'affiliation',
      header: '소속·이메일',
      render: (row) => (
        <>
          {row.user.affiliation ?? '-'}
          {row.user.position && <span className="setup-sub">{row.user.position}</span>}
          <span className="setup-sub">{row.user.email ?? '이메일 없음'}</span>
        </>
      ),
    },
    {
      key: 'pledge',
      header: '서약 상태',
      render: (row) => (
        <>
          <StatusBadge kind="pledgeState" value={row.pledgeState} />
          {row.pledges.map((pledge) => (
            <span key={pledge.id} className="setup-sub">
              {LABELS.pledgeType[pledge.pledgeType]} <span className="setup-nowrap">{formatDateTime(pledge.signedAt)}</span>
              {pledge.pledgeType === 'CONFLICT' && pledge.hasConflict === false && ' · 해당 없음'}
            </span>
          ))}
          {row.pledges
            .filter((pledge) => pledge.hasConflict === true)
            .map((pledge) => (
              <span key={`conflict-${pledge.id}`} className="setup-sub setup-sub--danger">
                해당 있음: {pledge.conflictDetail ?? '(내용 없음)'}
              </span>
            ))}
        </>
      ),
    },
    {
      key: 'status',
      header: '참여',
      render: (row) => (
        <>
          <StatusBadge kind="participationStatus" value={row.projectEvaluator.status} />
          {row.projectEvaluator.status === 'EXCLUDED' && (
            <span className="setup-sub setup-sub--danger">제외 사유: {row.projectEvaluator.excludeReason ?? '-'}</span>
          )}
        </>
      ),
    },
    {
      key: 'submittedAt',
      header: '최종제출',
      nowrap: true,
      render: (row) => formatDateTime(row.projectEvaluator.submittedAt, draft ? '-' : '미제출'),
    },
    {
      key: 'actions',
      header: '동작',
      nowrap: true,
      render: (row) => {
        const resetReason = resetBlockedReason(row, confirmed)
        return (
          <span className="setup-actions">
            {row.projectEvaluator.status === 'ACTIVE' ? (
              <Button
                size="sm"
                variant="danger"
                onClick={() => void exclude(row)}
                disabled={confirmed || pending}
                title={confirmedReason}
                aria-label={`${row.user.name} 제외`}
              >
                제외
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => void restore(row)}
                disabled={confirmed || pending}
                title={confirmedReason}
                aria-label={`${row.user.name} 복구`}
              >
                복구
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => void resetPledges(row)}
              disabled={resetReason !== undefined || pending}
              title={resetReason}
              aria-label={`${row.user.name} 서약 초기화`}
            >
              서약 초기화
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => void unassign(row)}
              disabled={!draft || pending}
              title={unassignReason}
              aria-label={`${row.user.name} 배정 취소`}
            >
              배정 취소
            </Button>
          </span>
        )
      },
    },
  ]

  const active = rows.filter((row) => row.projectEvaluator.status === 'ACTIVE')
  const pledgeDone = active.filter((row) => row.pledgeState === 'DONE').length
  const conflicts = active.filter((row) => row.pledgeState === 'CONFLICT')

  return (
    <div className="stack">
      {project.status === 'OPEN' && (
        <Notice tone="warning" title="평가중인 사업입니다">
          위원을 추가로 배정하거나, 사유를 적고 제외할 수 있습니다. 배정 취소는 할 수 없습니다. 새로 배정한 위원은 서약부터
          시작합니다.
        </Notice>
      )}
      {confirmed && (
        <Notice tone="warning" title="결과가 확정되어 조회만 할 수 있습니다">
          위원 배정, 제외·복구, 서약 초기화를 할 수 없습니다. 바꿔야 하면 먼저 집계·순위에서 확정을 취소하세요.
        </Notice>
      )}

      {conflicts.map((row) => (
        <Notice
          key={row.projectEvaluator.id}
          tone="danger"
          title={`${row.user.name} 위원이 이해충돌 확인서에 "해당 있음"으로 제출했습니다`}
          actions={
            <span className="setup-actions">
              <Button size="sm" variant="danger" onClick={() => void exclude(row)} disabled={confirmed || pending}>
                제외
              </Button>
              <Button
                size="sm"
                onClick={() => void resetPledges(row)}
                disabled={resetBlockedReason(row, confirmed) !== undefined || pending}
                title={resetBlockedReason(row, confirmed)}
              >
                서약 초기화
              </Button>
            </span>
          }
        >
          내용:{' '}
          {row.pledges.find((pledge) => pledge.hasConflict === true)?.conflictDetail ?? '(내용 없음)'}
          <br />
          이 위원은 평가를 진행할 수 없습니다. 위원을 제외하거나, 잘못 고른 것이면 서약을 초기화해 다시 받으세요.
        </Notice>
      ))}

      <Card
        title="평가위원"
        description={`배정 ${rows.length}명 · 참여 ${active.length}명 · 제외 ${rows.length - active.length}명 · 서약 완료 ${pledgeDone}명`}
      >
        <div className="stack">
          <AssignForm
            project={project}
            departmentName={departmentName}
            assignedUserIds={rows.map((row) => row.user.id)}
            lockedReason={confirmedReason}
          />
          <Table
            caption="배정된 평가위원"
            columns={columns}
            rows={rows}
            rowKey={(row) => row.projectEvaluator.id}
            empty={
              <EmptyState
                title="배정된 평가위원이 없습니다."
                description={confirmed ? undefined : '위에서 위원을 골라 배정하세요.'}
              />
            }
          />
          <p className="setup-reason">
            서약 초기화는 서약서를 제출했고 아직 최종제출하지 않은 위원에게만 할 수 있습니다. 배정 취소는 준비 상태에서 서약
            기록과 안내 메일 기록이 없는 위원에게만 할 수 있고, 그 밖에는 사유를 적어 제외합니다.
          </p>
        </div>
      </Card>
    </div>
  )
}

interface AssignFormProps {
  project: Project
  departmentName: string
  assignedUserIds: Id[]
  /** 배정할 수 없는 상태면 그 이유 */
  lockedReason: string | undefined
}

/** 등록된 평가위원 계정 중에서 골라 이 사업에 배정한다. 공용 위원과 발주부서 위원만 배정할 수 있다. */
function AssignForm({ project, departmentName, assignedUserIds, lockedReason }: AssignFormProps) {
  const users = useApiQuery(() => api.listUsers({ role: 'EVALUATOR' }), [])
  const { run, pending } = useRunAction()
  const [selected, setSelected] = useState('')

  const locked = lockedReason !== undefined
  const candidates = (users.data ?? []).filter(
    (user) => !assignedUserIds.includes(user.id) && canEvaluateFor(user, project.departmentId),
  )
  const options = candidates.map((user) => ({
    value: String(user.id),
    label:
      [user.name, user.evaluatorType ? LABELS.evaluatorType[user.evaluatorType] : null, user.affiliation]
        .filter(Boolean)
        .join(' · ') + (user.isActive ? '' : ' (계정 정지)'),
    // 정지된 계정은 배정할 수 없다.
    disabled: !user.isActive,
  }))
  const selectable = options.filter((option) => !option.disabled)
  // 고른 위원이 이미 배정되었으면 선택을 비운 것으로 본다.
  const value = selectable.some((option) => option.value === selected) ? selected : ''

  async function assign() {
    if (value === '') return
    const user = candidates.find((item) => String(item.id) === value)
    const result = await run(() => api.assignEvaluator(project.id, Number(value)), {
      successMessage: user ? `${user.name} 위원을 배정했습니다.` : '평가위원을 배정했습니다.',
    })
    if (result.ok) setSelected('')
  }

  const hint = locked ? (
    lockedReason
  ) : users.error ? (
    `평가위원 목록을 불러오지 못했습니다. ${users.error.message}`
  ) : (
    <>
      {users.data !== undefined && selectable.length === 0 && '배정할 수 있는 평가위원이 없습니다. '}
      여러 부서가 함께 쓰는 공용 위원과 발주부서({departmentName}) 위원만 나옵니다.{' '}
      목록에 없는 위원은 <Link to={paths.admin.evaluators}>평가위원 관리</Link>에서 먼저 등록합니다.
    </>
  )

  return (
    <div className="stack stack--sm">
      <div className="setup-inline-form">
        <Field className="setup-inline-form__field" label="배정할 평가위원">
          <Select
            value={value}
            onChange={setSelected}
            options={options}
            placeholder={users.loading ? '평가위원 목록을 불러오는 중입니다' : '평가위원을 선택하세요'}
            disabled={locked || pending || selectable.length === 0}
          />
        </Field>
        <Button variant="primary" onClick={() => void assign()} loading={pending} disabled={locked || value === ''}>
          위원 배정
        </Button>
      </div>
      <p className="setup-reason">{hint}</p>
    </div>
  )
}
