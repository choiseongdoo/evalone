/**
 * 계정 목록과 등록·수정·비밀번호 초기화·정지. A-12 평가위원 관리와 A-16 관리자 계정이 함께 쓴다.
 * 사용 예: <UserManager roles={['EVALUATOR']} noun="평가위원" title="평가위원 관리" description="..." />
 */
import { useMemo, useState } from 'react'
import { api } from '../../../api'
import type { IssuedAccount } from '../../../api'
import { useAuth } from '../../../app'
import { josa } from '../../../domain/formula/josa'
import { LABELS } from '../../../domain/types'
import type { EvaluatorType, Role, User } from '../../../domain/types'
import { useApiQuery, useRunAction } from '../../../hooks'
import {
  Badge,
  Button,
  Card,
  Field,
  formatDate,
  formatTime,
  Notice,
  PageHeader,
  QueryView,
  Select,
  Table,
  TextInput,
  useConfirm,
} from '../../../ui'
import type { TableColumn } from '../../../ui'
import { matchesKeyword } from '../formHelpers'
import { IssuedAccountModal } from './IssuedAccountModal'
import { UserFormModal } from './UserFormModal'
import { COMMON_POOL_LABEL, COMMON_POOL_LOCKED_REASON, departmentText, manageLockedReason, matchesDepartment } from './userScope'
import type { DepartmentFilter } from './userScope'
import '../masters.css'

export interface UserManagerProps {
  /** 이 화면에서 다루는 역할. 등록할 때도 이 가운데서 고른다. */
  roles: Role[]
  /** 버튼과 안내에 쓰는 이름. 예: 평가위원, 관리자 */
  noun: string
  title: string
  description: string
}

type TypeFilter = 'ALL' | EvaluatorType
type RoleFilter = 'ALL' | Role

/** 표 한 칸에 두 값을 위아래로 보여준다. 둘 다 없으면 - */
function TwoLines({ first, second }: { first: string | null; second: string | null }) {
  if (first === null && second === null) return '-'
  return (
    <>
      {first !== null && <div>{first}</div>}
      {second !== null && <div className="masters-reason">{second}</div>}
    </>
  )
}

export function UserManager({ roles, noun, title, description }: UserManagerProps) {
  const { user: me } = useAuth()
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const isEvaluator = roles.includes('EVALUATOR')
  const isSystemAdmin = me?.role === 'ADMIN'
  const rolesKey = roles.join(',')

  const usersQuery = useApiQuery(async () => {
    const [departments, ...lists] = await Promise.all([
      api.listDepartments(),
      ...roles.map((role) => api.listUsers({ role })),
    ])
    return { departments, users: lists.flat() }
  }, [rolesKey])
  const [keyword, setKeyword] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL')
  const [departmentFilter, setDepartmentFilter] = useState<DepartmentFilter>('ALL')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [issued, setIssued] = useState<{ account: IssuedAccount; reason: 'created' | 'reset' } | null>(null)

  const filtered = useMemo(
    () =>
      (usersQuery.data?.users ?? []).filter(
        (row) =>
          (roleFilter === 'ALL' || row.role === roleFilter) &&
          matchesDepartment(row, departmentFilter) &&
          (typeFilter === 'ALL' || row.evaluatorType === typeFilter) &&
          matchesKeyword(keyword, [row.name, row.loginId, row.affiliation, row.position, row.email]),
      ),
    [usersQuery.data, keyword, typeFilter, roleFilter, departmentFilter],
  )

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(row: User) {
    setEditing(row)
    setFormOpen(true)
  }

  async function resetPassword(row: User) {
    const { confirmed } = await confirm({
      title: '비밀번호 초기화',
      message: `${row.name}(${row.loginId}) 님의 비밀번호를 초기화합니다.\n지금 쓰는 비밀번호는 더 쓸 수 없고, 새 임시 비밀번호가 한 번만 표시됩니다.`,
      confirmLabel: '초기화',
    })
    if (!confirmed) return
    const result = await run(() => api.resetPassword(row.id))
    if (result.ok) setIssued({ account: result.data, reason: 'reset' })
  }

  async function setActive(row: User, isActive: boolean) {
    const { confirmed } = await confirm(
      isActive
        ? {
            title: '정지 해제',
            message: `${row.name}(${row.loginId}) 계정의 정지를 풉니다.\n다시 로그인할 수 있게 됩니다.`,
            confirmLabel: '정지 해제',
          }
        : {
            title: '계정 정지',
            message: `${row.name}(${row.loginId}) 계정을 정지합니다.\n정지된 계정은 로그인할 수 없습니다. 이미 입력한 자료는 지워지지 않습니다.`,
            tone: 'danger',
            confirmLabel: '정지',
          },
    )
    if (!confirmed) return
    await run(() => api.setUserActive(row.id, isActive), {
      successMessage: isActive ? '정지를 풀었습니다.' : '계정을 정지했습니다.',
    })
  }

  const departments = usersQuery.data?.departments ?? []
  // 사용 중지된 부서에는 위원을 새로 등록할 수 없다. 부서관리자는 다른 부서를 고를 수 없으므로 등록 자체를 막는다.
  const departmentClosed =
    me?.role === 'DEPT_ADMIN' && departments.some((row) => row.id === me.departmentId && !row.isActive)
  // 부서관리자에게는 자기 부서만 보인다(다른 부서의 위원은 목록에 없다).
  const departmentFilterOptions: { value: DepartmentFilter; label: string }[] = [
    { value: 'ALL', label: '전체' },
    ...(isEvaluator ? [{ value: 'NONE' as const, label: COMMON_POOL_LABEL }] : []),
    ...departments
      .filter((row) => isSystemAdmin || row.id === me?.departmentId)
      .map((row) => ({ value: `${row.id}` as const, label: row.name })),
  ]

  const columns: TableColumn<User>[] = [
    // 관리 버튼이 가로 스크롤 없이 보이도록 두 가지씩 한 칸에 쌓는다.
    {
      key: 'name',
      header: '성명 / 아이디',
      nowrap: true,
      render: (row) => <TwoLines first={me?.id === row.id ? `${row.name} (본인)` : row.name} second={row.loginId} />,
    },
  ]
  if (isEvaluator) {
    columns.push({
      key: 'type',
      header: '구분',
      align: 'center',
      nowrap: true,
      render: (row) => (row.evaluatorType ? LABELS.evaluatorType[row.evaluatorType] : '-'),
    })
    columns.push({ key: 'department', header: '관리 부서', nowrap: true, render: (row) => departmentText(row, departments) })
  } else {
    columns.push({
      key: 'role',
      header: '역할 / 소속 부서',
      nowrap: true,
      render: (row) => (
        <TwoLines first={LABELS.role[row.role]} second={row.departmentId === null ? null : departmentText(row, departments)} />
      ),
    })
  }
  columns.push(
    { key: 'affiliation', header: '소속 / 직위', render: (row) => <TwoLines first={row.affiliation} second={row.position} /> },
    { key: 'contact', header: '연락처 / 이메일', render: (row) => <TwoLines first={row.phone} second={row.email} /> },
    {
      key: 'status',
      header: '계정 상태',
      nowrap: true,
      render: (row) => (
        <span className="row">
          {row.isActive ? <Badge tone="success">사용</Badge> : <Badge tone="danger">정지</Badge>}
          {row.isActive && row.mustChangePassword && <Badge tone="warning">임시 비밀번호</Badge>}
          {row.authProvider === 'SSO' && <Badge tone="info">통합인증</Badge>}
        </span>
      ),
    },
    {
      key: 'lastLogin',
      header: '최근 로그인',
      nowrap: true,
      render: (row) =>
        row.lastLoginAt === null ? '없음' : <TwoLines first={formatDate(row.lastLoginAt)} second={formatTime(row.lastLoginAt)} />,
    },
    {
      key: 'actions',
      header: '관리',
      nowrap: true,
      render: (row) => {
        const isMe = me?.id === row.id
        const isSso = row.authProvider !== 'LOCAL'
        const locked = manageLockedReason(me, row)
        const resetReason =
          locked ??
          (isMe
            ? '본인 비밀번호는 화면 위쪽의 [비밀번호 변경]에서 바꿉니다.'
            : isSso
              ? '통합인증(SSO) 계정은 비밀번호를 초기화할 수 없습니다.'
              : undefined)
        return (
          <span className="masters-actions">
            <Button size="sm" disabled={locked !== undefined} title={locked} onClick={() => openEdit(row)}>
              수정
            </Button>
            <Button
              size="sm"
              disabled={pending || resetReason !== undefined}
              title={resetReason}
              onClick={() => void resetPassword(row)}
            >
              비밀번호 초기화
            </Button>
            {row.isActive ? (
              <Button
                size="sm"
                variant="danger"
                disabled={pending || isMe || locked !== undefined}
                title={locked ?? (isMe ? '지금 로그인한 본인 계정은 정지할 수 없습니다.' : undefined)}
                onClick={() => void setActive(row, false)}
              >
                정지
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={pending || locked !== undefined}
                title={locked}
                onClick={() => void setActive(row, true)}
              >
                정지 해제
              </Button>
            )}
          </span>
        )
      },
    },
  )

  return (
    <div className="stack">
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button
            variant="primary"
            onClick={openCreate}
            disabled={departmentClosed}
            title={departmentClosed ? '소속 부서가 사용 중지되어 등록할 수 없습니다.' : undefined}
          >
            {noun} 등록
          </Button>
        }
      />
      {departmentClosed && (
        <Notice tone="warning" title={`소속 부서가 사용 중지되어 새 ${noun}${josa(noun, '을를')} 등록할 수 없습니다`}>
          이미 등록한 위원은 그대로 관리하고 배정할 수 있습니다. 새로 등록해야 하면 전체관리자에게 문의하세요.
        </Notice>
      )}

      <QueryView query={usersQuery} loadingLabel="계정 목록을 불러오는 중입니다">
        {({ users }) => (
          <Card>
            <div className="stack">
              <div className="masters-filter">
                <Field label="검색">
                  <TextInput value={keyword} onChange={setKeyword} type="search" placeholder="성명, 아이디, 소속, 직위, 이메일" />
                </Field>
                {!isEvaluator && roles.length > 1 && (
                  <Field label="역할">
                    <Select<RoleFilter>
                      value={roleFilter}
                      onChange={setRoleFilter}
                      options={[
                        { value: 'ALL', label: '전체' },
                        ...roles.map((value) => ({ value, label: LABELS.role[value] })),
                      ]}
                    />
                  </Field>
                )}
                <Field label={isEvaluator ? '관리 부서' : '소속 부서'}>
                  <Select<DepartmentFilter>
                    value={departmentFilter}
                    onChange={setDepartmentFilter}
                    options={departmentFilterOptions}
                  />
                </Field>
                {isEvaluator && (
                  <Field label="구분">
                    <Select<TypeFilter>
                      value={typeFilter}
                      onChange={setTypeFilter}
                      options={[
                        { value: 'ALL', label: '전체' },
                        { value: 'INTERNAL', label: LABELS.evaluatorType.INTERNAL },
                        { value: 'EXTERNAL', label: LABELS.evaluatorType.EXTERNAL },
                      ]}
                    />
                  </Field>
                )}
              </div>
              {!isSystemAdmin && <p className="text-muted text-sm">{COMMON_POOL_LOCKED_REASON}</p>}
              <p className="text-muted text-sm">
                {filtered.length === users.length ? `전체 ${users.length}명` : `전체 ${users.length}명 중 ${filtered.length}명`}
              </p>
              <Table
                caption={`${noun} 계정`}
                columns={columns}
                rows={filtered}
                rowKey={(row) => row.id}
                stickyFirstColumn
                empty={users.length === 0 ? `등록된 ${noun} 계정이 없습니다.` : '조건에 맞는 계정이 없습니다.'}
              />
            </div>
          </Card>
        )}
      </QueryView>

      <UserFormModal
        open={formOpen}
        roles={roles}
        departments={departments}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onCreated={(account, reason) => setIssued({ account, reason })}
      />
      <IssuedAccountModal issued={issued?.account ?? null} reason={issued?.reason ?? 'created'} onClose={() => setIssued(null)} />
    </div>
  )
}
