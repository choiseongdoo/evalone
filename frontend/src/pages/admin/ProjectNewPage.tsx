/** 새 사업 등록: 기본정보를 입력해 준비(DRAFT) 상태의 사업을 만든다. 만든 뒤에는 사업 상세로 간다. */
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../../api'
import { paths } from '../../app'
import { ProjectBasicFields } from '../../features/setup/ProjectBasicFields'
import { EMPTY_PROJECT_FORM, formToInput, remainingErrors, validateProjectForm } from '../../features/setup/projectForm'
import type { ProjectFormErrors, ProjectFormValue } from '../../features/setup/projectForm'
import { useRunAction } from '../../hooks'
import { Button, ButtonLink, Card, Notice, PageHeader } from '../../ui'
import '../../features/setup/setup.css'

export default function ProjectNewPage() {
  const navigate = useNavigate()
  const { run, pending } = useRunAction()
  const [form, setForm] = useState<ProjectFormValue>(EMPTY_PROJECT_FORM)
  const [errors, setErrors] = useState<ProjectFormErrors>({})

  function change(next: ProjectFormValue) {
    setForm(next)
    // 고친 입력란의 오류는 바로 지운다.
    if (Object.keys(errors).length > 0) setErrors(remainingErrors(next, errors))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = validateProjectForm(form)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    const result = await run(() => api.createProject(formToInput(form)), { successMessage: '사업을 등록했습니다.' })
    if (result.ok) navigate(paths.admin.project(result.data.id, 'info'))
  }

  return (
    <div className="stack">
      <PageHeader
        title="새 사업 등록"
        description="기본정보를 입력하면 준비 상태의 사업이 만들어집니다."
        back={{ to: paths.admin.projects, label: '사업 목록' }}
      />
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
              <Button type="submit" variant="primary" loading={pending}>
                사업 등록
              </Button>
            </div>
          }
        >
          <ProjectBasicFields value={form} onChange={change} errors={errors} status="DRAFT" busy={pending} />
        </Card>
      </form>
    </div>
  )
}
