/** A-04 평가기준의 [다른 사업에서 복사]: 다른 사업의 평가항목, 평가등급, 집계 방식, 가격 산식을 통째로 가져온다. 준비 상태에서만. */
import { useState } from 'react'
import { api } from '../../api'
import type { CriteriaBundle } from '../../api'
import { LABELS } from '../../domain/types'
import type { Id } from '../../domain/types'
import { useApiQuery, useRunAction } from '../../hooks'
import { Button, Field, Modal, Notice, QueryView, Select, useConfirm } from '../../ui'

export interface CopyCriteriaModalProps {
  open: boolean
  projectId: Id
  onClose: () => void
  /** 복사한 뒤의 평가기준을 넘긴다. */
  onCopied: (bundle: CriteriaBundle) => void
}

export function CopyCriteriaModal({ open, ...rest }: CopyCriteriaModalProps) {
  if (!open) return null
  return <CopyCriteriaBody {...rest} />
}

function CopyCriteriaBody({ projectId, onClose, onCopied }: Omit<CopyCriteriaModalProps, 'open'>) {
  const projects = useApiQuery(() => api.listProjects(), [])
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const [sourceId, setSourceId] = useState('')

  async function copy() {
    if (sourceId === '') return
    const source = projects.data?.find((item) => String(item.project.id) === sourceId)
    const { confirmed } = await confirm({
      title: '평가기준 복사',
      message: `'${source?.project.name ?? ''}'의 평가기준을 가져옵니다.\n이 사업의 평가항목, 평가등급, 집계 방식, 가격 산식이 모두 바뀌고, 입력해 둔 정량점수와 직접 입력한 가격점수는 지워집니다.`,
      confirmLabel: '복사',
      tone: 'danger',
    })
    if (!confirmed) return
    const result = await run(() => api.copyCriteriaFrom(projectId, Number(sourceId)), {
      successMessage: '평가기준을 복사했습니다.',
    })
    if (!result.ok) return
    onClose()
    onCopied(result.data)
  }

  return (
    <Modal
      open
      title="다른 사업에서 평가기준 복사"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            취소
          </Button>
          <Button variant="primary" onClick={() => void copy()} disabled={sourceId === ''} loading={pending}>
            복사
          </Button>
        </>
      }
    >
      <QueryView query={projects} loadingLabel="사업 목록을 불러오는 중입니다">
        {(list) => {
          const others = list.filter((item) => item.project.id !== projectId)
          if (others.length === 0) {
            return <Notice tone="neutral">복사해 올 다른 사업이 없습니다. 이 사업 말고 등록된 사업이 있어야 합니다.</Notice>
          }
          return (
            <div className="stack">
              <Field label="복사해 올 사업" required hint="평가항목과 문항별 입력 방식, 평가등급과 등급별 점수, 집계 방식, 가격 산식을 그대로 가져옵니다.">
                <Select
                  value={sourceId}
                  onChange={setSourceId}
                  placeholder="사업을 선택하세요"
                  options={others.map((item) => ({
                    value: String(item.project.id),
                    label: `${item.project.code} ${item.project.name} (${LABELS.projectStatus[item.project.status]})`,
                  }))}
                />
              </Field>
              <Notice tone="warning">
                복사하면 이 사업에 지금 있는 평가기준이 모두 바뀝니다. 입력해 둔 정량점수와 직접 입력한 가격점수도 지워집니다.
              </Notice>
            </div>
          )
        }}
      </QueryView>
    </Modal>
  )
}
