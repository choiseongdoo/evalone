/** A-02 사업 목록: 검색, 상태 필터, 사업 표, 새 사업 등록으로 가기 */
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api } from '../../api'
import type { ProjectSummary } from '../../api'
import { paths, useAuth } from '../../app'
import { LABELS } from '../../domain/types'
import type { ProjectStatus } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  Field,
  formatDateTime,
  PageHeader,
  QueryView,
  Select,
  StatusBadge,
  Table,
  TextInput,
} from '../../ui'
import type { SelectOption, TableColumn } from '../../ui'
import '../../features/setup/setup.css'

type StatusFilter = 'ALL' | ProjectStatus
const ALL_DEPARTMENTS = 'ALL'

const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: 'ALL', label: '전체' },
  { value: 'DRAFT', label: LABELS.projectStatus.DRAFT },
  { value: 'OPEN', label: LABELS.projectStatus.OPEN },
  { value: 'CONFIRMED', label: LABELS.projectStatus.CONFIRMED },
]

function matchesKeyword(summary: ProjectSummary, keyword: string): boolean {
  if (keyword === '') return true
  const { code, name } = summary.project
  return [code, name, summary.departmentName].some((text) => text.toLowerCase().includes(keyword))
}

export default function ProjectListPage() {
  const { user } = useAuth()
  const isSystemAdmin = user?.role === 'ADMIN'
  const query = useApiQuery(() => api.listProjects(), [])
  const newButton = (
    <ButtonLink to={paths.admin.projectNew} variant="primary">
      새 사업 등록
    </ButtonLink>
  )
  return (
    <div className="stack">
      <PageHeader
        title="평가사업"
        description={
          isSystemAdmin
            ? '사업을 검색하고 상태별로 봅니다. 사업을 누르면 사업 상세로 들어갑니다.'
            : `소속 부서(${user?.departmentName ?? '-'})의 사업만 나옵니다. 사업을 누르면 사업 상세로 들어갑니다.`
        }
        actions={newButton}
      />
      <QueryView query={query} loadingLabel="사업 목록을 불러오는 중입니다">
        {(projects) =>
          projects.length === 0 ? (
            <Card>
              <EmptyState
                title="등록된 사업이 없습니다."
                description="새 사업을 등록해 평가를 준비하세요."
                action={newButton}
              />
            </Card>
          ) : (
            <ProjectList projects={projects} showDepartmentFilter={isSystemAdmin} />
          )
        }
      </QueryView>
    </div>
  )
}

function ProjectList({ projects, showDepartmentFilter }: { projects: ProjectSummary[]; showDepartmentFilter: boolean }) {
  const navigate = useNavigate()
  const [keywordInput, setKeywordInput] = useState('')
  const [status, setStatus] = useState<StatusFilter>('ALL')
  const [department, setDepartment] = useState<string>(ALL_DEPARTMENTS)

  // 사업이 있는 부서만 고를 수 있게 한다.
  const departmentOptions = useMemo(() => {
    const names = new Map(projects.map((row) => [String(row.project.departmentId), row.departmentName]))
    return [
      { value: ALL_DEPARTMENTS, label: '전체' },
      ...[...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'ko')),
    ]
  }, [projects])

  const keyword = keywordInput.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      projects.filter(
        (summary) =>
          (status === 'ALL' || summary.project.status === status) &&
          (department === ALL_DEPARTMENTS || String(summary.project.departmentId) === department) &&
          matchesKeyword(summary, keyword),
      ),
    [projects, status, department, keyword],
  )
  const filtering = keyword !== '' || status !== 'ALL' || department !== ALL_DEPARTMENTS

  const columns: TableColumn<ProjectSummary>[] = [
    { key: 'code', header: '사업번호', nowrap: true, render: (row) => row.project.code },
    {
      key: 'name',
      header: '사업명',
      render: (row) => (
        // 행 전체를 눌러도 들어가지만, 키보드와 화면낭독기를 위해 링크도 둔다.
        <Link to={paths.admin.project(row.project.id)} onClick={(e) => e.stopPropagation()}>
          {row.project.name}
        </Link>
      ),
    },
    {
      key: 'status',
      header: '상태',
      nowrap: true,
      render: (row) => (
        <>
          <StatusBadge kind="projectStatus" value={row.project.status} />
          {!row.project.isPublished && (
            <>
              {' '}
              <Badge tone="warning">게시 중지</Badge>
            </>
          )}
        </>
      ),
    },
    { key: 'department', header: '발주부서', render: (row) => row.departmentName },
    { key: 'evalAt', header: '평가 일시', nowrap: true, render: (row) => formatDateTime(row.project.evalAt, '미정') },
    { key: 'vendors', header: '참가업체', align: 'right', nowrap: true, render: (row) => `${row.vendorCount}곳` },
    {
      key: 'evaluators',
      header: '평가위원',
      align: 'right',
      nowrap: true,
      render: (row) =>
        row.project.status === 'DRAFT'
          ? `${row.evaluatorCount}명`
          : `제출 ${row.submittedCount} / ${row.evaluatorCount}명`,
    },
    {
      key: 'pending',
      header: '승인 대기',
      align: 'right',
      nowrap: true,
      render: (row) =>
        row.pendingRequestCount > 0 ? <Badge tone="warning">{row.pendingRequestCount}건</Badge> : '-',
    },
  ]

  return (
    <Card>
      <div className="stack">
        <div className="setup-filters">
          <Field className="setup-filters__search" label="검색">
            <TextInput
              type="search"
              value={keywordInput}
              onChange={setKeywordInput}
              placeholder="사업번호, 사업명, 발주부서"
            />
          </Field>
          <Field className="setup-filters__status" label="상태">
            <Select value={status} onChange={setStatus} options={STATUS_OPTIONS} />
          </Field>
          {showDepartmentFilter && (
            <Field className="setup-filters__department" label="발주부서">
              <Select value={department} onChange={setDepartment} options={departmentOptions} />
            </Field>
          )}
          <div className="setup-filters__count" aria-live="polite">
            {filtering ? `${projects.length}건 중 ${filtered.length}건` : `전체 ${projects.length}건`}
          </div>
        </div>
        <Table
          caption="평가사업 목록"
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.project.id}
          onRowClick={(row) => navigate(paths.admin.project(row.project.id))}
          empty={
            <EmptyState
              title="조건에 맞는 사업이 없습니다."
              description="검색어나 조건을 바꿔 보세요."
              action={
                <Button
                  onClick={() => {
                    setKeywordInput('')
                    setStatus('ALL')
                    setDepartment(ALL_DEPARTMENTS)
                  }}
                >
                  조건 지우기
                </Button>
              }
            />
          }
        />
      </div>
    </Card>
  )
}
