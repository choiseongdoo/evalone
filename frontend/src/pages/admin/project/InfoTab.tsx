/** A-03 기본정보: 사업 기본정보 저장, 개시 전 점검 표시, 평가 개시, 개시 취소 */
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../../api'
import { useAuth, useProjectContext } from '../../../app'
import type { Department, Project } from '../../../domain/types'
import { DraftConflictNotice } from '../../../features/criteria/DraftConflictNotice'
import { useDraft } from '../../../features/criteria/useDraft'
import { OpenControlCard } from '../../../features/setup/OpenControlCard'
import { ProjectBasicFields } from '../../../features/setup/ProjectBasicFields'
import { PublishCard } from '../../../features/setup/PublishCard'
import {
  formFromProject,
  formToInput,
  isSameForm,
  moneyChanged,
  remainingErrors,
  validateProjectForm,
} from '../../../features/setup/projectForm'
import type { ProjectFormErrors, ProjectFormValue } from '../../../features/setup/projectForm'
import { useApiQuery, useRunAction, useUnsavedChanges } from '../../../hooks'
import { Button, Card, Notice, QueryView, useConfirm } from '../../../ui'
import '../../../features/setup/setup.css'

export default function InfoTab() {
  const { summary } = useProjectContext()
  const departments = useApiQuery(() => api.listDepartments(), [])
  return (
    <QueryView query={departments} loadingLabel="부서 목록을 불러오는 중입니다">
      {/* 다른 사업으로 넘어가면 입력 상태를 새로 시작한다. */}
      {(rows) => <InfoForm key={summary.project.id} project={summary.project} departments={rows} />}
    </QueryView>
  )
}

function InfoForm({ project, departments }: { project: Project; departments: Department[] }) {
  const { user } = useAuth()
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const formRef = useRef<HTMLFormElement>(null)

  const draft = useDraft<ProjectFormValue>(formFromProject(project), isSameForm)
  const { value: form, base: baseline, dirty } = draft
  const [errors, setErrors] = useState<ProjectFormErrors>({})

  const readOnly = project.status === 'CONFIRMED'
  useUnsavedChanges(dirty && !readOnly)

  function change(next: ProjectFormValue) {
    draft.set(next)
    if (Object.keys(errors).length > 0) setErrors(remainingErrors(next, errors))
  }

  function reset() {
    draft.reset()
    setErrors({})
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (readOnly || !dirty) return
    const found = validateProjectForm(form)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    let reason: string | undefined
    if (project.status === 'OPEN' && moneyChanged(form, baseline)) {
      const answer = await confirm({
        title: '추정가격·사업예산 변경',
        message:
          '평가중에 추정가격이나 사업예산을 바꾸면 가격 산식의 계산 결과(가격점수)가 달라질 수 있습니다.\n변경 전후 값과 사유는 접속·변경 기록에 남습니다.',
        confirmLabel: '저장',
        reason: { label: '변경 사유', placeholder: '예: 추정가격 산정 오류 정정' },
      })
      if (!answer.confirmed) return
      reason = answer.reason
    }
    const result = await run(() => api.updateProject(project.id, formToInput(form), reason), {
      successMessage: '기본정보를 저장했습니다.',
    })
    if (result.ok) {
      // 저장된 값(앞뒤 공백이 정리된 값)을 기준값으로 삼는다. 사업 정보(project)는 조금 뒤에 다시 불려 온다.
      draft.commit(form, formFromProject(result.data))
      setErrors({})
    } else if (result.code === 'CONFLICT' && form.departmentId !== baseline.departmentId) {
      // 배정된 위원 때문에 발주부서를 바꿀 수 없는 경우다. 할 일이 여러 가지라 알림이 사라진 뒤에도 남긴다.
      setErrors({ departmentId: result.message })
    }
  }

  function goToForm() {
    formRef.current?.scrollIntoView({ block: 'start' })
    // 비어 있는 금액 입력란이 있으면 그곳에 초점을 둔다.
    const inputs = formRef.current?.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]')
    const empty = Array.from(inputs ?? []).find((input) => input.value === '' && !input.disabled)
    empty?.focus()
  }

  return (
    <div className="stack">
      {project.status === 'OPEN' && (
        <Notice tone="warning" title="평가중인 사업입니다">
          평가 일시·장소와 추정가격·사업예산만 바꿀 수 있고, 금액을 바꾸면 사유를 적어야 합니다. 사업번호, 사업명, 발주부서, 사업 개요를 바꿔야 하면 입력된
          평가가 없을 때 개시를 취소하세요.
        </Notice>
      )}
      {readOnly && (
        <Notice tone="warning" title="결과가 확정된 사업입니다">
          기본정보를 바꿀 수 없습니다. 바꿔야 하면 먼저 집계·순위에서 확정을 취소하세요.
        </Notice>
      )}
      {draft.conflict && !readOnly && <DraftConflictNotice onLoad={reset} />}
      <form ref={formRef} onSubmit={save} noValidate>
        <Card
          title="기본정보"
          footer={
            <div className="row row--end">
              <span className="setup-reason grow">
                {readOnly
                  ? '결과가 확정되어 조회만 할 수 있습니다.'
                  : dirty
                    ? '저장하지 않은 변경이 있습니다.'
                    : '바뀐 내용이 없습니다.'}
              </span>
              <Button onClick={reset} disabled={readOnly || !dirty || pending}>
                되돌리기
              </Button>
              {/* 준비 중에는 이 화면의 주요 버튼이 [평가 개시]다(DESIGN.md 6). */}
              <Button
                type="submit"
                variant={project.status === 'DRAFT' ? 'secondary' : 'primary'}
                loading={pending}
                disabled={readOnly || !dirty}
              >
                저장
              </Button>
            </div>
          }
        >
          <ProjectBasicFields
            value={form}
            onChange={change}
            errors={errors}
            status={project.status}
            departments={departments}
            savedDepartmentId={project.departmentId}
            departmentLockedReason={user?.role === 'ADMIN' ? undefined : '발주부서는 전체관리자만 바꿀 수 있습니다.'}
            busy={pending}
          />
        </Card>
      </form>
      <PublishCard project={project} />
      <OpenControlCard project={project} unsaved={dirty} onGoInfo={goToForm} />
    </div>
  )
}
