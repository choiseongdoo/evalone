/** 새 사업 등록: 기본정보를 입력해 준비(DRAFT) 상태의 사업을 만든다. 만든 뒤에는 사업 상세로 간다. */
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../../api'
import { paths, useAuth } from '../../app'
import type { Department, Id } from '../../domain/types'
import { ProjectBasicFields } from '../../features/setup/ProjectBasicFields'
import { EMPTY_PROJECT_FORM, formToInput, isSameForm, remainingErrors, validateProjectForm } from '../../features/setup/projectForm'
import type { ProjectFormErrors, ProjectFormValue } from '../../features/setup/projectForm'
import { useApiQuery, useRunAction, useUnsavedChanges } from '../../hooks'
import { Button, ButtonLink, Card, Notice, PageHeader, QueryView } from '../../ui'
import '../../features/setup/setup.css'

export default function ProjectNewPage() {
  const { user } = useAuth()
  const departments = useApiQuery(() => api.listDepartments(), [])
  return (
    <div className="stack">
      <PageHeader
        title="새 사업 등록"
        description="기본정보를 입력하면 준비 상태의 사업이 만들어집니다."
        back={{ to: paths.admin.projects, label: '사업 목록' }}
      />
      <QueryView query={departments} loadingLabel="부서 목록을 불러오는 중입니다">
        {(rows) => <NewProjectForm departments={rows} ownDepartmentId={user?.departmentId ?? null} />}
      </QueryView>
    </div>
  )
}

interface NewProjectFormProps {
  departments: Department[]
  /** 부서관리자의 소속 부서. 전체관리자면 null */
  ownDepartmentId: Id | null
}

function NewProjectForm({ departments, ownDepartmentId }: NewProjectFormProps) {
  const navigate = useNavigate()
  const { run, pending } = useRunAction()
  const [initial] = useState<ProjectFormValue>({ ...EMPTY_PROJECT_FORM, departmentId: ownDepartmentId })
  const [form, setForm] = useState<ProjectFormValue>(initial)
  const unsaved = useUnsavedChanges(!isSameForm(form, initial))
  const [errors, setErrors] = useState<ProjectFormErrors>({})

  function change(next: ProjectFormValue) {
    setForm(next)
    // 고친 입력란의 오류는 바로 지운다.
    if (Object.keys(errors).length > 0) setErrors(remainingErrors(next, errors, { isNew: true }))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = validateProjectForm(form, { isNew: true })
    setErrors(found)
    if (Object.keys(found).length > 0) return
    const result = await run(() => api.createProject(formToInput(form)), {
      successMessage: (project) => `사업을 등록했습니다. 사업번호는 ${project.code}입니다.`,
    })
    if (!result.ok) return
    // 저장하는 동안 다른 메뉴를 눌러 두었으면 그리로 가고, 이미 떠났으면 그대로 둔다.
    if (unsaved.release()) return
    navigate(paths.admin.project(result.data.id, 'info'))
  }

  const usable = departments.filter((row) => row.isActive)
  const blocked =
    ownDepartmentId !== null
      ? !usable.some((row) => row.id === ownDepartmentId)
      : usable.length === 0

  return (
    <>
      {blocked && (
        <Notice
          tone="warning"
          title={ownDepartmentId !== null ? '소속 부서가 사용 중지되어 새 사업을 등록할 수 없습니다' : '사용 중인 부서가 없습니다'}
          actions={ownDepartmentId === null ? <ButtonLink to={paths.admin.departments}>부서 등록하기</ButtonLink> : undefined}
        >
          {ownDepartmentId !== null
            ? '이미 등록한 사업은 그대로 관리할 수 있습니다. 새 사업이 필요하면 전체관리자에게 문의하세요.'
            : '사업마다 발주부서를 정해야 합니다. 부서를 먼저 등록하세요.'}
        </Notice>
      )}
      <Notice title="등록한 뒤에 할 일">
        평가기준 설정 → 참가업체·제안서 등록 → 평가위원 배정 → 평가 개시 순서로 진행합니다. 기본정보는 평가를 개시하기
        전까지 자유롭게 고칠 수 있습니다.
      </Notice>
      <form onSubmit={submit} noValidate>
        <Card
          title="기본정보"
          footer={
            <div className="row row--end">
              <ButtonLink to={paths.admin.projects}>취소</ButtonLink>
              <Button type="submit" variant="primary" loading={pending} disabled={blocked}>
                사업 등록
              </Button>
            </div>
          }
        >
          <ProjectBasicFields
            value={form}
            onChange={change}
            errors={errors}
            status="DRAFT"
            isNew
            departments={departments}
            departmentLockedReason={ownDepartmentId !== null ? '소속 부서의 사업으로 등록됩니다.' : undefined}
            busy={pending}
          />
        </Card>
      </form>
    </>
  )
}
