/**
 * E-07 변경 요청: 고칠 업체를 고르고 사유를 적어 요청한다. 요청한 뒤에는 처리 상태를 보여준다.
 * 승인되면 그 업체만 평가 화면에서 고칠 수 있고, 다시 제출하면 잠긴다.
 */
import { useState } from 'react'
import { api } from '../../api'
import type { ChangeRequestView } from '../../api'
import { paths } from '../../app'
import { useEvalProject } from '../../features/eval/evalContext'
import '../../features/eval/eval.css'
import { vendorProgressList } from '../../features/eval/model'
import { useRunAction } from '../../hooks'
import {
  BottomBar,
  Button,
  ButtonLink,
  Card,
  Field,
  Notice,
  RadioGroup,
  StatusBadge,
  Textarea,
  formatDateTimeLong,
  useConfirm,
} from '../../ui'

function RequestItem({ row }: { row: ChangeRequestView }) {
  const { request } = row
  return (
    <li className="eval-request">
      <div className="eval-request__head">
        <strong>{row.vendorName}</strong>
        <StatusBadge kind="changeRequestStatus" value={request.status} />
        <span className="text-muted">{formatDateTimeLong(request.requestedAt)} 요청</span>
      </div>
      <p className="eval-request__text">요청 사유: {request.reason}</p>
      {request.status === 'REQUESTED' && <p>담당자가 검토하고 있습니다. 승인되면 이 업체의 점수를 고칠 수 있습니다.</p>}
      {request.status === 'APPROVED' && (
        <>
          <p>승인되었습니다. 아래의 [다시 평가하기]를 눌러 이 업체의 점수를 고친 뒤 다시 제출해 주세요.</p>
          {request.reviewComment !== null && <p className="eval-request__text">담당자 의견: {request.reviewComment}</p>}
        </>
      )}
      {request.status === 'REJECTED' && (
        <>
          <p>요청이 받아들여지지 않았습니다. 제출한 점수는 그대로 유지됩니다.</p>
          <p className="eval-request__text">반려 사유: {request.reviewComment ?? '(적혀 있지 않음)'}</p>
        </>
      )}
      {request.status === 'CANCELLED' && <p>담당자가 평가를 초기화해 이 요청은 끝났습니다.</p>}
      {request.status === 'COMPLETED' && <p>{formatDateTimeLong(request.completedAt)}에 다시 제출해 처리가 끝났습니다.</p>}
    </li>
  )
}

export default function ChangeRequestPage() {
  const { view, projectId, reload } = useEvalProject()
  const { run, pending } = useRunAction()
  const confirm = useConfirm()
  const [evaluationId, setEvaluationId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const vendors = vendorProgressList(view)
  const openStatusOf = (id: number | null) =>
    view.changeRequests.find((row) => row.request.evaluationId === id && (row.request.status === 'REQUESTED' || row.request.status === 'APPROVED'))
      ?.request.status ?? null

  // 제출한 평가만 요청할 수 있다. 이미 요청이 진행 중인 업체는 고를 수 없고 그 이유를 보여준다.
  const options = vendors
    .filter((vendor) => vendor.evaluationId !== null)
    .map((vendor) => {
      const open = openStatusOf(vendor.evaluationId)
      const blocked =
        open === 'REQUESTED'
          ? '이미 요청해 담당자가 검토하고 있습니다.'
          : open === 'APPROVED' || vendor.evaluationStatus === 'REOPENED'
            ? '승인되어 다시 평가하는 중입니다.'
            : vendor.evaluationStatus !== 'SUBMITTED'
              ? '아직 제출하지 않은 평가입니다.'
              : null
      return { value: String(vendor.evaluationId), label: vendor.vendorName, description: blocked ?? undefined, disabled: blocked !== null }
    })
  const selectable = options.filter((option) => !option.disabled)
  const selected = selectable.find((option) => option.value === evaluationId) ?? null
  const closed = view.project.status !== 'OPEN'
  const reevaluating = view.step === 'REEVALUATE'

  const todo: string[] = []
  if (selectable.length === 0) todo.push('지금 변경을 요청할 수 있는 업체가 없습니다.')
  else if (selected === null) todo.push('고칠 업체를 골라 주세요.')
  if (reason.trim() === '') todo.push('고쳐야 하는 사유를 적어 주세요.')
  const ready = todo.length === 0

  async function submit() {
    if (!ready || selected === null) return
    const { confirmed } = await confirm({
      title: '변경 요청',
      message: `${selected.label}의 점수를 고칠 수 있게 해 달라고 담당자에게 요청합니다.\n담당자가 승인하면 그 업체만 다시 평가할 수 있습니다.`,
      confirmLabel: '요청 보내기',
    })
    if (!confirmed) return
    setError(null)
    const result = await run(() => api.createChangeRequest(Number(selected.value), reason.trim()), {
      silentError: true,
      successMessage: '변경 요청을 보냈습니다.',
    })
    if (result.ok) {
      setEvaluationId(null)
      setReason('')
      void reload()
    } else {
      setError(result.message)
    }
  }

  return (
    <>
      <div className="stack">
        <div className="eval-intro">
          <h2 className="eval-intro__title">변경 요청</h2>
          <p>제출한 점수를 고쳐야 하면 업체를 고르고 사유를 적어 요청해 주세요. 담당자가 승인하면 그 업체만 다시 평가할 수 있습니다.</p>
        </div>

        {closed && (
          <Notice tone="warning" title="평가 결과가 확정된 사업입니다.">
            요청을 보내도 담당자가 확정을 취소해야 승인할 수 있습니다. 급한 경우 구매 담당자에게 직접 알려 주세요.
          </Notice>
        )}

        <Card title="새 요청" headingLevel={3}>
          <div className="stack">
            {options.length === 0 ? (
              <p>제출한 평가가 없습니다.</p>
            ) : (
              <RadioGroup
                label="고칠 업체"
                value={selected?.value ?? null}
                onChange={(value) => {
                  setEvaluationId(value)
                  setError(null)
                }}
                direction="column"
                options={options}
              />
            )}
            <Field label="고쳐야 하는 사유" required hint="어느 항목을 왜 고쳐야 하는지 적어 주세요. 담당자가 이 내용을 보고 승인합니다.">
              <Textarea
                value={reason}
                onChange={(value) => {
                  setReason(value)
                  setError(null)
                }}
                rows={4}
                maxLength={500}
                disabled={selectable.length === 0}
              />
            </Field>
            {error !== null && (
              <Notice tone="danger" title="요청을 보내지 못했습니다.">
                {error}
              </Notice>
            )}
          </div>
        </Card>

        <Card title="요청 처리 상태" headingLevel={3}>
          {view.changeRequests.length === 0 ? (
            <p className="text-muted">보낸 요청이 없습니다.</p>
          ) : (
            <ul className="eval-requests">
              {view.changeRequests.map((row) => (
                <RequestItem key={row.request.id} row={row} />
              ))}
            </ul>
          )}
        </Card>
      </div>

      <BottomBar
        info={
          <div className="eval-bar-info">
            <span className="eval-bar-info__main">{ready ? '요청을 보낼 수 있습니다.' : todo[0]}</span>
          </div>
        }
      >
        {/* 화면마다 강조 버튼은 하나: 다시 평가할 업체가 있으면 그것이 먼저다. */}
        {!reevaluating && (
          <ButtonLink to={paths.eval.project(projectId)} size="lg">
            돌아가기
          </ButtonLink>
        )}
        <Button variant={reevaluating ? 'secondary' : 'primary'} size="lg" disabled={!ready} loading={pending} onClick={() => void submit()}>
          변경 요청 보내기
        </Button>
        {reevaluating && (
          <ButtonLink to={paths.eval.project(projectId)} variant="primary" size="lg">
            다시 평가하기
          </ButtonLink>
        )}
      </BottomBar>
    </>
  )
}
