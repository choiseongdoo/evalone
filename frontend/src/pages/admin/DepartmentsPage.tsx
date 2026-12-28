/** A-19 부서: 부서를 등록하고 이름과 사용 여부를 바꾼다. 부서관리자도 여기서 바로 등록할 수 있다. 전체관리자만 쓴다. */
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import type { IssuedAccount } from '../../api'
import { josa } from '../../domain/formula/josa'
import type { Department, Id, Role, User } from '../../domain/types'
import { IssuedAccountModal } from '../../features/masters/users/IssuedAccountModal'
import { UserFormModal } from '../../features/masters/users/UserFormModal'
import '../../features/masters/masters.css'
import { useApiQuery, useRunAction } from '../../hooks'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  formatDate,
  Modal,
  Notice,
  PageHeader,
  QueryView,
  Table,
  TextInput,
  useConfirm,
} from '../../ui'
import type { TableColumn } from '../../ui'

const DEPT_ADMIN_ROLES: Role[] = ['DEPT_ADMIN']

interface DepartmentRow {
  department: Department
  admins: User[]
  projectCount: number
}

export default function DepartmentsPage() {
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const query = useApiQuery(async () => {
    const [departments, admins, projects] = await Promise.all([
      api.listDepartments(),
      api.listUsers({ role: 'DEPT_ADMIN' }),
      api.listProjects(),
    ])
    const rows: DepartmentRow[] = departments.map((department) => ({
      department,
      admins: admins.filter((user) => user.departmentId === department.id),
      projectCount: projects.filter((row) => row.project.departmentId === department.id).length,
    }))
    return { departments, rows }
  }, [])

  /** 열려 있는 부서 창. 'new'면 등록, 부서면 이름 수정 */
  const [form, setForm] = useState<Department | 'new' | null>(null)
  /** 부서관리자를 등록할 부서 */
  const [adminFor, setAdminFor] = useState<Id | null>(null)
  const [issued, setIssued] = useState<IssuedAccount | null>(null)

  async function setActive({ department, projectCount, admins }: DepartmentRow, isActive: boolean) {
    const { name } = department
    const { confirmed } = await confirm(
      isActive
        ? {
            title: '부서 사용 재개',
            message: `${name}${josa(name, '을를')} 다시 사용합니다.\n새 사업과 새 계정에 이 부서를 고를 수 있게 됩니다.`,
            confirmLabel: '사용 재개',
          }
        : {
            title: '부서 사용 중지',
            message: `${name}${josa(name, '을를')} 사용 중지합니다.\n새 사업과 새 계정에 이 부서를 고를 수 없게 됩니다.\n이미 등록된 사업 ${projectCount}건과 부서관리자 ${admins.length}명은 그대로이고, 부서관리자는 계속 로그인할 수 있습니다.`,
            tone: 'danger',
            confirmLabel: '사용 중지',
          },
    )
    if (!confirmed) return
    await run(() => api.updateDepartment(department.id, { name, isActive }), {
      successMessage: isActive ? '부서를 다시 사용합니다.' : '부서를 사용 중지했습니다.',
    })
  }

  const columns: TableColumn<DepartmentRow>[] = [
    { key: 'name', header: '부서 이름', render: (row) => row.department.name },
    {
      key: 'status',
      header: '상태',
      nowrap: true,
      render: (row) =>
        row.department.isActive ? <Badge tone="success">사용</Badge> : <Badge tone="neutral">사용 중지</Badge>,
    },
    {
      key: 'admins',
      header: '부서관리자',
      render: ({ admins }) =>
        admins.length === 0 ? (
          <span className="text-muted">없음</span>
        ) : (
          <>
            {admins.length}명{' '}
            <span className="masters-reason">
              ({admins.map((user) => (user.isActive ? user.name : `${user.name} 정지`)).join(', ')})
            </span>
          </>
        ),
    },
    { key: 'projects', header: '사업', align: 'right', nowrap: true, render: (row) => `${row.projectCount}건` },
    { key: 'createdAt', header: '등록일', nowrap: true, render: (row) => formatDate(row.department.createdAt) },
    {
      key: 'actions',
      header: '관리',
      nowrap: true,
      render: (row) => (
        <span className="masters-actions">
          <Button
            size="sm"
            disabled={!row.department.isActive}
            title={row.department.isActive ? undefined : '사용 중지된 부서에는 새 계정을 등록할 수 없습니다.'}
            onClick={() => setAdminFor(row.department.id)}
          >
            부서관리자 등록
          </Button>
          <Button size="sm" onClick={() => setForm(row.department)}>
            이름 수정
          </Button>
          {row.department.isActive ? (
            <Button size="sm" variant="danger" disabled={pending} onClick={() => void setActive(row, false)}>
              사용 중지
            </Button>
          ) : (
            <Button size="sm" disabled={pending} onClick={() => void setActive(row, true)}>
              사용 재개
            </Button>
          )}
        </span>
      ),
    },
  ]

  return (
    <div className="stack">
      <PageHeader
        title="부서"
        description="사업을 발주하는 부서를 등록합니다. 부서관리자는 소속 부서의 사업만 관리합니다. 부서는 지우지 않고 사용을 중지합니다."
        actions={
          <Button variant="primary" onClick={() => setForm('new')}>
            부서 등록
          </Button>
        }
      />

      <QueryView query={query} loadingLabel="부서 목록을 불러오는 중입니다">
        {({ rows }) => (
          <Card>
            <Table
              caption="부서"
              columns={columns}
              rows={rows}
              rowKey={(row) => row.department.id}
              stickyFirstColumn
              empty={<EmptyState title="등록된 부서가 없습니다." description="[부서 등록]으로 첫 부서를 등록하세요." />}
            />
          </Card>
        )}
      </QueryView>

      {form !== null && <DepartmentFormModal editing={form === 'new' ? null : form} onClose={() => setForm(null)} />}
      <UserFormModal
        open={adminFor !== null}
        roles={DEPT_ADMIN_ROLES}
        departments={query.data?.departments ?? []}
        initialDepartmentId={adminFor}
        editing={null}
        onClose={() => setAdminFor(null)}
        onCreated={setIssued}
      />
      <IssuedAccountModal issued={issued} reason="created" onClose={() => setIssued(null)} />
    </div>
  )
}

/** 부서 등록과 이름 수정. 이름이 겹치는지는 API가 검사한다. */
function DepartmentFormModal({ editing, onClose }: { editing: Department | null; onClose: () => void }) {
  const formId = useId()
  const { run, pending } = useRunAction()
  const [name, setName] = useState(editing?.name ?? '')
  const [nameError, setNameError] = useState<string | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setServerError(null)
    const next = name.trim()
    if (next === '') {
      setNameError('부서 이름을 입력해 주세요.')
      return
    }
    setNameError(null)
    const result = await run(
      () =>
        editing === null
          ? api.createDepartment({ name: next })
          : api.updateDepartment(editing.id, { name: next, isActive: editing.isActive }),
      { silentError: true, successMessage: editing === null ? '부서를 등록했습니다.' : '저장했습니다.' },
    )
    if (!result.ok) {
      setServerError(result.message)
      return
    }
    onClose()
  }

  return (
    <Modal
      open
      size="sm"
      title={editing === null ? '부서 등록' : '부서 이름 수정'}
      onClose={onClose}
      disableOverlayClose
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            {editing === null ? '등록' : '저장'}
          </Button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={(e) => void submit(e)} noValidate>
        {serverError !== null && <Notice tone="danger">{serverError}</Notice>}
        <Field label="부서 이름" required error={nameError} hint="사업의 발주부서로 표시됩니다. 다른 부서와 겹칠 수 없습니다.">
          <TextInput value={name} onChange={setName} maxLength={50} data-autofocus="" />
        </Field>
      </form>
    </Modal>
  )
}
