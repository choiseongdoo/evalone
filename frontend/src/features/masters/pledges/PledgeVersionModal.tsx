/**
 * 서약서 양식의 새 버전을 등록하는 창(A-14). 현재 문안을 채워 두고 고쳐서 등록한다.
 * 사용 예: <PledgeVersionModal open pledgeType="SECURITY" current={current} onClose={close} />
 */
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../../api'
import { LABELS } from '../../../domain/types'
import type { PledgeTemplate, PledgeType } from '../../../domain/types'
import { useRunAction } from '../../../hooks'
import { Button, Field, Modal, Notice, Textarea, TextInput } from '../../../ui'

export interface PledgeVersionModalProps {
  open: boolean
  pledgeType: PledgeType
  /** 현재 문안. 없으면 첫 버전을 등록한다. */
  current: PledgeTemplate | null
  onClose: () => void
}

export function PledgeVersionModal({ open, ...rest }: PledgeVersionModalProps) {
  if (!open) return null
  return <PledgeVersionBody key={`${rest.pledgeType}-${rest.current?.id ?? 'new'}`} {...rest} />
}

function PledgeVersionBody({ pledgeType, current, onClose }: Omit<PledgeVersionModalProps, 'open'>) {
  const formId = useId()
  const { run, pending } = useRunAction()
  const typeLabel = LABELS.pledgeType[pledgeType]
  const [title, setTitle] = useState(current?.title ?? typeLabel)
  const [body, setBody] = useState(current?.body ?? '')
  const [errors, setErrors] = useState<{ title?: string; body?: string }>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const nextVersion = (current?.version ?? 0) + 1

  async function submit(e: FormEvent) {
    e.preventDefault()
    setServerError(null)
    const nextErrors: typeof errors = {}
    if (title.trim() === '') nextErrors.title = '제목을 입력해 주세요.'
    if (body.trim() === '') nextErrors.body = '문안을 입력해 주세요.'
    else if (current !== null && title.trim() === current.title && body.trim() === current.body) {
      nextErrors.body = '현재 문안과 같습니다. 바꿀 곳을 고친 뒤 등록해 주세요.'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    const result = await run(() => api.createPledgeTemplateVersion(pledgeType, { title: title.trim(), body: body.trim() }), {
      silentError: true,
      successMessage: `${typeLabel} 버전 ${nextVersion}을(를) 등록했습니다.`,
    })
    if (!result.ok) {
      setServerError(result.message)
      return
    }
    onClose()
  }

  return (
    <Modal
      open
      size="lg"
      title={`${typeLabel} 새 버전 등록 (버전 ${nextVersion})`}
      onClose={onClose}
      disableOverlayClose
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            새 버전 등록
          </Button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={(e) => void submit(e)} noValidate>
        {serverError !== null && <Notice tone="danger">{serverError}</Notice>}
        <Notice tone="warning" title="등록하면 이 문안이 현재 문안이 됩니다">
          등록한 뒤부터 평가위원이 제출하는 서약에 새 문안이 쓰입니다. 이전 버전은 지워지지 않으며, 이미 제출된 서약은 제출
          당시의 문안 그대로 남습니다. 등록한 버전은 고치거나 지울 수 없습니다.
        </Notice>
        <Field label="제목" required error={errors.title}>
          <TextInput value={title} onChange={setTitle} maxLength={100} />
        </Field>
        <Field label="문안" required error={errors.body} hint="평가위원 화면에 줄바꿈 그대로 보입니다.">
          <Textarea value={body} onChange={setBody} rows={14} data-autofocus="" />
        </Field>
      </form>
    </Modal>
  )
}
