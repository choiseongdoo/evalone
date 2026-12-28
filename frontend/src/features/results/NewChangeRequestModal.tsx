/**
 * 관리자가 평가위원을 대신해 변경 요청을 등록하는 창(A-10).
 * 요청 단위는 평가표 하나(위원 1명 × 업체 1곳)이고, 제출된 평가에 대해서만 등록할 수 있다.
 * 사용 예: {open && <NewChangeRequestModal projectId={id} requests={requests} onClose={() => setOpen(false)} />}
 */
import { useId, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import type { ChangeRequestView } from '../../api'
import type { Id } from '../../domain/types'
import { useApiQuery, useRunAction } from '../../hooks'
import { Button, Field, Modal, Notice, QueryView, Select, Textarea } from '../../ui'

export interface NewChangeRequestModalProps {
  projectId: Id
  /** 이 사업의 변경 요청 전체. 진행 중인 요청이 있는 평가를 고르지 못하게 하는 데 쓴다. */
  requests: ChangeRequestView[]
  onClose: () => void
}

export function NewChangeRequestModal({ projectId, requests, onClose }: NewChangeRequestModalProps) {
  const formId = useId()
  // 제출된 평가표(제외되지 않은 위원·업체)만 온다.
  const sheets = useApiQuery(() => api.getEvaluationSheets(projectId), [projectId])
  const { run, pending } = useRunAction()
  const [evaluatorId, setEvaluatorId] = useState('')
  const [evaluationId, setEvaluationId] = useState('')
  const [reason, setReason] = useState('')
  const [showErrors, setShowErrors] = useState(false)

  const busyEvaluationIds = useMemo(
    () =>
      new Set(
        requests
          .filter((item) => item.request.status === 'REQUESTED' || item.request.status === 'APPROVED')
          .map((item) => item.request.evaluationId),
      ),
    [requests],
  )

  const evaluatorOptions = useMemo(() => {
    const names = new Map<Id, string>()
    for (const sheet of sheets.data ?? []) names.set(sheet.evaluation.projectEvaluatorId, sheet.evaluatorName)
    return [...names.entries()].sort((a, b) => a[0] - b[0]).map(([id, name]) => ({ value: String(id), label: name }))
  }, [sheets.data])

  const vendorOptions = (sheets.data ?? [])
    .filter((sheet) => String(sheet.evaluation.projectEvaluatorId) === evaluatorId)
    .map((sheet) => {
      const busy = busyEvaluationIds.has(sheet.evaluation.id)
      return {
        value: String(sheet.evaluation.id),
        label: busy ? `${sheet.vendorName} (요청 진행 중)` : sheet.vendorName,
        disabled: busy,
      }
    })

  const errors = {
    evaluator: evaluatorId === '' ? '대상 평가위원을 선택해 주세요.' : null,
    evaluation: evaluationId === '' ? '대상 업체를 선택해 주세요.' : null,
    reason: reason.trim() === '' ? '변경을 요청하는 사유를 적어 주세요.' : null,
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (errors.evaluator || errors.evaluation || errors.reason) {
      setShowErrors(true)
      return
    }
    const result = await run(() => api.createChangeRequest(Number(evaluationId), reason.trim()), {
      successMessage: '변경 요청을 등록했습니다. 다른 관리자가 승인해야 합니다.',
    })
    if (result.ok) onClose()
  }

  return (
    <Modal
      open
      title="변경 요청 등록"
      onClose={onClose}
      disableOverlayClose
      footer={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending} disabled={sheets.data === undefined || sheets.data.length === 0}>
            요청 등록
          </Button>
        </>
      }
    >
      <QueryView query={sheets} loadingLabel="제출된 평가를 불러오는 중입니다">
        {(data) => (
          <form id={formId} className="stack" onSubmit={(e) => void submit(e)} noValidate>
            <Notice tone="info">
              평가위원을 대신해 등록하는 요청입니다. 관리자가 등록한 요청은 <strong>다른 관리자</strong>가 승인해야 하며(부서에
              관리자가 한 명이면 전체관리자가 승인합니다), 승인되면 해당 평가가 다시 열려 위원이 점수를 고칠 수 있습니다.
            </Notice>
            {data.length === 0 ? (
              <Notice tone="warning">최종제출된 평가가 없어 변경 요청을 등록할 수 없습니다.</Notice>
            ) : (
              <>
                <Field label="대상 평가위원" required error={showErrors ? errors.evaluator : null}>
                  <Select
                    data-autofocus=""
                    value={evaluatorId}
                    onChange={(value) => {
                      setEvaluatorId(value)
                      setEvaluationId('')
                    }}
                    options={evaluatorOptions}
                    placeholder="평가위원을 선택하세요"
                  />
                </Field>
                <Field
                  label="대상 업체"
                  required
                  hint="최종제출된 평가만 고를 수 있습니다. 진행 중인 요청이 있는 평가는 고를 수 없습니다."
                  error={showErrors ? errors.evaluation : null}
                >
                  <Select
                    value={evaluationId}
                    onChange={setEvaluationId}
                    options={vendorOptions}
                    placeholder={evaluatorId === '' ? '평가위원을 먼저 선택하세요' : '업체를 선택하세요'}
                    disabled={evaluatorId === ''}
                  />
                </Field>
                <Field label="요청 사유" required hint="평가위원에게도 보이므로 업체명은 적지 마세요." error={showErrors ? errors.reason : null}>
                  <Textarea
                    value={reason}
                    onChange={setReason}
                    rows={4}
                    maxLength={500}
                    placeholder="예: 평가위원이 3번 항목의 등급을 잘못 선택했다고 알려 옴"
                  />
                </Field>
              </>
            )}
          </form>
        )}
      </QueryView>
    </Modal>
  )
}
