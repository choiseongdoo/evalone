/** A-03 기본정보: 사업 기본정보 저장, 개시 전 점검 표시, 평가 개시, 개시 취소 */
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../../api'
import { useProjectContext } from '../../../app'
import type { Project } from '../../../domain/types'
import { OpenControlCard } from '../../../features/setup/OpenControlCard'
import { ProjectBasicFields } from '../../../features/setup/ProjectBasicFields'
import {
  formFromProject,
  formToInput,
  isSameForm,
  moneyChanged,
  remainingErrors,
  validateProjectForm,
} from '../../../features/setup/projectForm'
import type { ProjectFormErrors, ProjectFormValue } from '../../../features/setup/projectForm'
import { useRunAction } from '../../../hooks'
import { Button, Card, Notice, useConfirm } from '../../../ui'
import '../../../features/setup/setup.css'

export default function InfoTab() {
  const { summary } = useProjectContext()
  // 다른 사업으로 넘어가면 입력 상태를 새로 시작한다.
  return <InfoForm key={summary.project.id} project={summary.project} />
}

function InfoForm({ project }: { project: Project }) {
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const formRef = useRef<HTMLFormElement>(null)

  const [baseline, setBaseline] = useState<ProjectFormValue>(() => formFromProject(project))
  const [form, setForm] = useState<ProjectFormValue>(baseline)
  const [seenUpdatedAt, setSeenUpdatedAt] = useState(project.updatedAt)
  const [errors, setErrors] = useState<ProjectFormErrors>({})

  // 사업 정보가 다시 불려 와 값이 달라졌으면(다른 탭에서 저장 등) 기준값을 바꾼다.
  // 고치던 내용이 있으면 입력값은 그대로 둔다.
  if (project.updatedAt !== seenUpdatedAt) {
    const next = formFromProject(project)
    setSeenUpdatedAt(project.updatedAt)
    if (isSameForm(form, baseline)) setForm(next)
    setBaseline(next)
  }

  const readOnly = project.status === 'CONFIRMED'
  const dirty = !isSameForm(form, baseline)

  function change(next: ProjectFormValue) {
    setForm(next)
    if (Object.keys(errors).length > 0) setErrors(remainingErrors(next, errors))
  }

  function reset() {
    setForm(baseline)
    setErrors({})
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (readOnly || !dirty) return
    const found = validateProjectForm(form)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    if (project.status === 'OPEN' && moneyChanged(form, baseline)) {
      const { confirmed } = await confirm({
        title: '추정가격·사업예산 변경',
        message:
          '평가중에 추정가격이나 사업예산을 바꾸면 가격 산식의 계산 결과(가격점수)가 달라질 수 있습니다.\n변경 전후 값은 접속·변경 기록에 남습니다. 저장하시겠습니까?',
        confirmLabel: '저장',
      })
      if (!confirmed) return
    }
    const result = await run(() => api.updateProject(project.id, formToInput(form)), {
      successMessage: '기본정보를 저장했습니다.',
    })
    if (result.ok) {
      // 저장된 값(앞뒤 공백이 정리된 값)을 기준값으로 삼는다. seenUpdatedAt은 건드리지 않는다.
      // 사업 정보(project)는 조금 뒤에 다시 불려 오므로, 여기서 앞질러 바꾸면 그 사이에 옛 값으로 되돌아간다.
      const saved = formFromProject(result.data)
      setBaseline(saved)
      setForm(saved)
      setErrors({})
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
          평가 일시·장소와 추정가격·사업예산만 바꿀 수 있습니다. 사업번호, 사업명, 발주부서, 사업 개요를 바꿔야 하면 입력된
          평가가 없을 때 개시를 취소하세요.
        </Notice>
      )}
      {readOnly && (
        <Notice tone="warning" title="결과가 확정된 사업입니다">
          기본정보를 바꿀 수 없습니다. 바꿔야 하면 먼저 집계·순위에서 확정을 취소하세요.
        </Notice>
      )}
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
              <Button type="submit" variant="primary" loading={pending} disabled={readOnly || !dirty}>
                저장
              </Button>
            </div>
          }
        >
          <ProjectBasicFields value={form} onChange={change} errors={errors} status={project.status} busy={pending} />
        </Card>
      </form>
      <OpenControlCard project={project} unsaved={dirty} onGoInfo={goToForm} />
    </div>
  )
}
