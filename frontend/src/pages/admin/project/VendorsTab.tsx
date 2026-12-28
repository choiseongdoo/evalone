/** A-05 참가업체·제안서: 참가업체 추가·순서·제외·복구, 업체별 제안서 올리기·공개 여부·열기 */
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { api } from '../../../api'
import type { ProjectVendorView } from '../../../api'
import { paths, useProjectContext } from '../../../app'
import { josa } from '../../../domain/formula/josa'
import type { Id, Project } from '../../../domain/types'
import { ProposalCard } from '../../../features/setup/ProposalCard'
import { useApiQuery, useRunAction } from '../../../hooks'
import {
  Badge,
  Button,
  Card,
  cx,
  EmptyState,
  Field,
  Notice,
  QueryView,
  Select,
  StatusBadge,
  Table,
  useConfirm,
} from '../../../ui'
import type { TableColumn } from '../../../ui'
import '../../../features/setup/setup.css'

export default function VendorsTab() {
  const { summary } = useProjectContext()
  const project = summary.project
  const query = useApiQuery(() => api.listProjectVendors(project.id), [project.id])
  return (
    <QueryView query={query} loadingLabel="참가업체를 불러오는 중입니다">
      {(rows) => <VendorsContent project={project} rows={rows} />}
    </QueryView>
  )
}

function VendorsContent({ project, rows }: { project: Project; rows: ProjectVendorView[] }) {
  const location = useLocation()
  const confirm = useConfirm()
  const { run, pending } = useRunAction()

  const editable = project.status === 'DRAFT'
  const confirmed = project.status === 'CONFIRMED'
  const draftOnlyReason = editable
    ? undefined
    : confirmed
      ? '결과가 확정되어 바꿀 수 없습니다.'
      : '평가가 시작되어 바꿀 수 없습니다.'
  const confirmedReason = confirmed ? '결과가 확정되어 바꿀 수 없습니다.' : undefined

  // 개시 전 점검의 "해당 위치로 가기"로 넘어오면 주소 끝에 #pv-<참가업체 id>가 붙는다.
  const highlightId = /^#pv-(\d+)$/.exec(location.hash)?.[1] ?? null
  useEffect(() => {
    if (highlightId === null) return
    document.getElementById(`pv-${highlightId}`)?.scrollIntoView({ block: 'center' })
  }, [highlightId])

  async function move(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= rows.length) return
    const ids = rows.map((row) => row.projectVendor.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    await run(() => api.reorderProjectVendors(project.id, ids))
  }

  async function exclude(row: ProjectVendorView) {
    const name = row.vendor.name
    const { confirmed: ok, reason } = await confirm({
      title: '업체 제외',
      message: `${name}${josa(name, '을를')} 평가에서 제외합니다.\n제외된 업체는 평가위원 화면과 집계에서 빠지고, 제외한 기록은 남습니다.`,
      tone: 'danger',
      confirmLabel: '제외',
      reason: { label: '제외 사유', placeholder: '예: 입찰 포기, 참가자격 미달' },
    })
    if (!ok) return
    await run(() => api.excludeProjectVendor(row.projectVendor.id, reason), {
      successMessage: `${name}${josa(name, '을를')} 제외했습니다.`,
    })
  }

  async function restore(row: ProjectVendorView) {
    const name = row.vendor.name
    const { confirmed: ok } = await confirm({
      title: '업체 복구',
      message: `${name}${josa(name, '을를')} 다시 평가 대상에 넣습니다.\n제외 사유: ${row.projectVendor.excludeReason ?? '-'}`,
      confirmLabel: '복구',
    })
    if (!ok) return
    await run(() => api.restoreProjectVendor(row.projectVendor.id), {
      successMessage: `${name}${josa(name, '을를')} 복구했습니다.`,
    })
  }

  async function remove(row: ProjectVendorView) {
    const name = row.vendor.name
    const { confirmed: ok } = await confirm({
      title: '참가업체 삭제',
      message:
        `${name}${josa(name, '을를')} 이 사업의 참가업체에서 삭제합니다.\n` +
        (row.proposals.length > 0 ? `올려 둔 제안서 파일 ${row.proposals.length}건도 함께 삭제됩니다.\n` : '') +
        '업체 관리에 등록된 업체 정보는 그대로 남습니다.',
      tone: 'danger',
      confirmLabel: '삭제',
    })
    if (!ok) return
    await run(() => api.removeProjectVendor(row.projectVendor.id), {
      successMessage: `${name}${josa(name, '을를')} 참가업체에서 삭제했습니다.`,
    })
  }

  const columns: TableColumn<ProjectVendorView>[] = [
    {
      key: 'order',
      header: '평가 순서',
      nowrap: true,
      render: (row, index) => (
        <span className="setup-order">
          <span className="setup-order__no">{row.projectVendor.orderNo}</span>
          <Button
            size="sm"
            onClick={() => void move(index, -1)}
            disabled={!editable || pending || index === 0}
            title={draftOnlyReason}
            aria-label={`${row.vendor.name} 순서를 위로`}
          >
            <span aria-hidden="true">▲</span>
          </Button>
          <Button
            size="sm"
            onClick={() => void move(index, 1)}
            disabled={!editable || pending || index === rows.length - 1}
            title={draftOnlyReason}
            aria-label={`${row.vendor.name} 순서를 아래로`}
          >
            <span aria-hidden="true">▼</span>
          </Button>
        </span>
      ),
    },
    {
      key: 'name',
      header: '업체',
      render: (row) => (
        <>
          {row.vendor.name}
          {row.evaluatorLabel !== null && <span className="setup-sub">평가위원에게는 {row.evaluatorLabel}</span>}
          {row.projectVendor.status === 'EXCLUDED' && (
            <span className="setup-sub setup-sub--danger">제외 사유: {row.projectVendor.excludeReason ?? '-'}</span>
          )}
        </>
      ),
    },
    { key: 'businessNo', header: '사업자등록번호', nowrap: true, render: (row) => row.vendor.businessNo ?? '-' },
    {
      key: 'contact',
      header: '담당자',
      render: (row) => (
        <>
          {row.vendor.contactName ?? '-'}
          {row.vendor.contactPhone && <span className="setup-sub nowrap">{row.vendor.contactPhone}</span>}
        </>
      ),
    },
    {
      key: 'proposals',
      header: '제안서',
      nowrap: true,
      render: (row) => {
        const visible = row.proposals.filter((proposal) => proposal.evaluatorVisible).length
        return (
          <>
            <Link to={{ hash: `#pv-${row.projectVendor.id}` }}>
              {row.proposals.length}건 (공개 {visible}건)
            </Link>
            {row.projectVendor.status === 'ACTIVE' && visible === 0 && (
              <>
                {' '}
                <Badge tone="warning">공개 제안서 없음</Badge>
              </>
            )}
          </>
        )
      },
    },
    {
      key: 'status',
      header: '상태',
      nowrap: true,
      render: (row) => <StatusBadge kind="participationStatus" value={row.projectVendor.status} />,
    },
    {
      key: 'actions',
      header: '동작',
      nowrap: true,
      render: (row) => (
        <span className="setup-actions">
          {row.projectVendor.status === 'ACTIVE' ? (
            <Button
              size="sm"
              variant="danger"
              onClick={() => void exclude(row)}
              disabled={confirmed || pending}
              title={confirmedReason}
            >
              제외
            </Button>
          ) : (
            <Button size="sm" onClick={() => void restore(row)} disabled={confirmed || pending} title={confirmedReason}>
              복구
            </Button>
          )}
          <Button
            size="sm"
            variant="danger"
            onClick={() => void remove(row)}
            disabled={!editable || pending}
            title={draftOnlyReason}
          >
            삭제
          </Button>
        </span>
      ),
    },
  ]

  const activeCount = rows.filter((row) => row.projectVendor.status === 'ACTIVE').length

  return (
    <div className="stack">
      {project.status === 'OPEN' && (
        <Notice tone="warning" title="평가가 시작되어 참가업체와 제안서를 바꿀 수 없습니다">
          업체 추가·삭제, 평가 순서 변경, 제안서 올리기·삭제·공개 여부 변경은 잠겨 있습니다. 포기나 결격으로 업체를 빼야 하면
          사유를 적고 제외 처리를 하세요. 바꿔야 하면 입력된 평가가 없을 때 기본정보에서 개시를 취소하세요.
        </Notice>
      )}
      {confirmed && (
        <Notice tone="warning" title="결과가 확정되어 조회만 할 수 있습니다">
          참가업체와 제안서를 바꿀 수 없고 업체 제외·복구도 할 수 없습니다. 바꿔야 하면 먼저 집계·순위에서 확정을 취소하세요.
        </Notice>
      )}

      <Card
        title="참가업체"
        description={`참가 ${activeCount}곳${rows.length > activeCount ? ` · 제외 ${rows.length - activeCount}곳` : ''}. 평가 순서대로 평가위원 화면과 집계표에 나옵니다.`}
      >
        <div className="stack">
          <AddVendorForm
            projectId={project.id}
            usedVendorIds={rows.map((row) => row.vendor.id)}
            lockedReason={draftOnlyReason}
          />
          <Table
            caption="참가업체"
            columns={columns}
            rows={rows}
            rowKey={(row) => row.projectVendor.id}
            empty={
              <EmptyState
                title="참가업체가 없습니다."
                description={editable ? '위에서 업체를 골라 추가하세요.' : undefined}
              />
            }
          />
          <p className="setup-reason">
            삭제는 준비 상태에서 잘못 추가한 업체를 빼는 것이고(제안서 파일도 함께 삭제), 제외는 포기·결격 업체를 사유와 함께
            기록으로 남기고 평가에서 빼는 것입니다.
          </p>
        </div>
      </Card>

      {rows.length > 0 && (
        <section className="stack" aria-labelledby="setup-proposals-heading">
          <h2 id="setup-proposals-heading">업체별 제안서</h2>
          <p className="setup-reason">
            평가위원에게는 "공개"로 지정한 파일만 보입니다. 가격제안서는 공개할 수 없습니다. 파일을 열면 열람 기록이 남습니다.
          </p>
          {rows.some((row) => row.evaluatorLabel !== null) && (
            <Notice tone="info" title="평가위원에게는 업체명을 가립니다">
              참가업체가 2곳 이상이면 평가위원 화면에는 업체명과 제안서의 파일 이름 대신 A업체, B업체로 나옵니다. 업체명은 이해충돌 확인서에서만 이름순으로 보여줍니다. 파일 안에 적힌 업체명과
              로고는 가려지지 않으니, 공개할 제안서는 업체를 알아볼 수 있는 표시를 지운 파일로 올리세요.
            </Notice>
          )}
          {rows.map((row) => (
            <div
              key={row.projectVendor.id}
              id={`pv-${row.projectVendor.id}`}
              className={cx(String(row.projectVendor.id) === highlightId && 'setup-highlight')}
            >
              <ProposalCard view={row} projectStatus={project.status} />
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

interface AddVendorFormProps {
  projectId: Id
  usedVendorIds: Id[]
  /** 추가할 수 없는 상태면 그 이유 */
  lockedReason: string | undefined
}

/** 등록된 업체 중에서 골라 이 사업의 참가업체로 추가한다. */
function AddVendorForm({ projectId, usedVendorIds, lockedReason }: AddVendorFormProps) {
  const vendors = useApiQuery(() => api.listVendors(), [])
  const { run, pending } = useRunAction()
  const [selected, setSelected] = useState('')

  const locked = lockedReason !== undefined
  const candidates = (vendors.data ?? []).filter((vendor) => !usedVendorIds.includes(vendor.id))
  const options = candidates.map((vendor) => ({
    value: String(vendor.id),
    label: vendor.businessNo ? `${vendor.name} (${vendor.businessNo})` : vendor.name,
  }))
  // 고른 업체가 이미 추가되었으면 선택을 비운 것으로 본다.
  const value = options.some((option) => option.value === selected) ? selected : ''

  async function add() {
    if (value === '') return
    const vendor = candidates.find((item) => String(item.id) === value)
    const result = await run(() => api.addProjectVendor(projectId, Number(value)), {
      successMessage: vendor ? `${vendor.name}${josa(vendor.name, '을를')} 참가업체로 추가했습니다.` : '참가업체를 추가했습니다.',
    })
    if (result.ok) setSelected('')
  }

  const hint = locked ? (
    lockedReason
  ) : vendors.error ? (
    `업체 목록을 불러오지 못했습니다. ${vendors.error.message}`
  ) : (
    <>
      {vendors.data !== undefined && candidates.length === 0 && '추가할 수 있는 업체가 없습니다. '}
      목록에 없는 업체는 <Link to={paths.admin.vendors}>업체 관리</Link>에서 먼저 등록합니다.
    </>
  )

  return (
    <div className="stack stack--sm">
      <div className="setup-inline-form">
        <Field className="setup-inline-form__field" label="추가할 업체">
          <Select
            value={value}
            onChange={setSelected}
            options={options}
            placeholder={vendors.loading ? '업체 목록을 불러오는 중입니다' : '업체를 선택하세요'}
            disabled={locked || pending || options.length === 0}
          />
        </Field>
        <Button variant="primary" onClick={() => void add()} loading={pending} disabled={locked || value === ''}>
          업체 추가
        </Button>
      </div>
      <p className="setup-reason">{hint}</p>
    </div>
  )
}
