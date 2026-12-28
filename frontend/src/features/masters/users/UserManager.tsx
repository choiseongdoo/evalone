/**
 * 계정 목록과 등록·수정·비밀번호 초기화·정지. A-12 평가위원 관리와 A-16 관리자 계정이 함께 쓴다.
 * 사용 예: <UserManager role="EVALUATOR" title="평가위원 관리" description="..." allowEdit allowResetPassword />
 */
import { useMemo, useState } from 'react'
import { api } from '../../../api'
import type { IssuedAccount } from '../../../api'
import { useAuth } from '../../../app'
import { LABELS } from '../../../domain/types'
import type { EvaluatorType, Role, User } from '../../../domain/types'
import { useApiQuery, useRunAction } from '../../../hooks'
import {
  Badge,
  Button,
  Card,
  Field,
  formatDateTime,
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
import '../masters.css'

export interface UserManagerProps {
  role: Role
  title: string
  description: string
  /** 정보 수정 버튼을 둔다 */
  allowEdit?: boolean
  /** 비밀번호 초기화 버튼을 둔다 */
  allowResetPassword?: boolean
}

type TypeFilter = 'ALL' | EvaluatorType

export function UserManager({ role, title, description, allowEdit = false, allowResetPassword = false }: UserManagerProps) {
  const { user: me } = useAuth()
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const isEvaluator = role === 'EVALUATOR'
  const roleLabel = LABELS.role[role]

  const usersQuery = useApiQuery(() => api.listUsers({ role }), [role])
  const [keyword, setKeyword] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [issued, setIssued] = useState<{ account: IssuedAccount; reason: 'created' | 'reset' } | null>(null)

  const filtered = useMemo(
    () =>
      (usersQuery.data ?? []).filter(
        (row) =>
          (typeFilter === 'ALL' || row.evaluatorType === typeFilter) &&
          matchesKeyword(keyword, [row.name, row.loginId, row.affiliation, row.position, row.email]),
      ),
    [usersQuery.data, keyword, typeFilter],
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

  const columns: TableColumn<User>[] = [
    { key: 'name', header: '성명', nowrap: true, render: (row) => row.name },
    { key: 'loginId', header: '아이디', nowrap: true, render: (row) => row.loginId },
  ]
  if (isEvaluator) {
    columns.push({
      key: 'type',
      header: '구분',
      align: 'center',
      nowrap: true,
      render: (row) => (row.evaluatorType ? LABELS.evaluatorType[row.evaluatorType] : '-'),
    })
  }
  columns.push(
    { key: 'affiliation', header: '소속', render: (row) => row.affiliation ?? '-' },
    { key: 'position', header: '직위', render: (row) => row.position ?? '-' },
    { key: 'phone', header: '연락처', nowrap: true, render: (row) => row.phone ?? '-' },
    { key: 'email', header: '이메일', render: (row) => row.email ?? '-' },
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
    { key: 'lastLogin', header: '최근 로그인', nowrap: true, render: (row) => formatDateTime(row.lastLoginAt, '없음') },
    {
      key: 'actions',
      header: '관리',
      nowrap: true,
      render: (row) => {
        const isMe = me?.id === row.id
        const isSso = row.authProvider !== 'LOCAL'
        return (
          <span className="masters-actions">
            {allowEdit && (
              <Button size="sm" onClick={() => openEdit(row)}>
                수정
              </Button>
            )}
            {allowResetPassword && (
              <Button
                size="sm"
                disabled={pending || isSso}
                title={isSso ? '통합인증(SSO) 계정은 비밀번호를 초기화할 수 없습니다.' : undefined}
                onClick={() => void resetPassword(row)}
              >
                비밀번호 초기화
              </Button>
            )}
            {row.isActive ? (
              <Button
                size="sm"
                variant="danger"
                disabled={pending || isMe}
                title={isMe ? '지금 로그인한 본인 계정은 정지할 수 없습니다.' : undefined}
                onClick={() => void setActive(row, false)}
              >
                정지
              </Button>
            ) : (
              <Button size="sm" disabled={pending} onClick={() => void setActive(row, true)}>
                정지 해제
              </Button>
            )}
            {isMe && row.isActive && <span className="masters-reason">본인 계정</span>}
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
          <Button variant="primary" onClick={openCreate}>
            {roleLabel} 등록
          </Button>
        }
      />

      <QueryView query={usersQuery} loadingLabel="계정 목록을 불러오는 중입니다">
        {(users) => (
          <Card>
            <div className="stack">
              <div className="masters-filter">
                <Field label="검색" hint="성명, 아이디, 소속, 직위, 이메일">
                  <TextInput value={keyword} onChange={setKeyword} type="search" placeholder="검색어" />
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
              <p className="text-muted text-sm">
                {filtered.length === users.length ? `전체 ${users.length}명` : `전체 ${users.length}명 중 ${filtered.length}명`}
              </p>
              <Table
                caption={`${roleLabel} 계정`}
                columns={columns}
                rows={filtered}
                rowKey={(row) => row.id}
                stickyFirstColumn
                empty={users.length === 0 ? `등록된 ${roleLabel} 계정이 없습니다.` : '조건에 맞는 계정이 없습니다.'}
              />
            </div>
          </Card>
        )}
      </QueryView>

      <UserFormModal
        open={formOpen}
        role={role}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onCreated={(account) => setIssued({ account, reason: 'created' })}
      />
      <IssuedAccountModal issued={issued?.account ?? null} reason={issued?.reason ?? 'created'} onClose={() => setIssued(null)} />
    </div>
  )
}
