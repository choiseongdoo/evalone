/**
 * A-05 참가업체·제안서의 업체별 제안서 구역: 파일 목록, 평가위원 공개 여부, 열기, 삭제, 올리기.
 * 사용 예: <ProposalCard view={projectVendorView} projectStatus={project.status} />
 */
import { useId, useState } from 'react'
import { api } from '../../api'
import type { ProjectVendorView } from '../../api'
import { LABELS } from '../../domain/types'
import type { ProjectStatus, Proposal, ProposalDocType } from '../../domain/types'
import { useRunAction } from '../../hooks'
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  formatDateTime,
  formatFileSize,
  Notice,
  Select,
  StatusBadge,
  Table,
  useConfirm,
} from '../../ui'
import type { SelectOption, TableColumn } from '../../ui'
import { openProposalFile } from './openProposalFile'

const DOC_TYPE_OPTIONS: SelectOption<ProposalDocType>[] = (
  ['PROPOSAL', 'SUMMARY', 'PRICE', 'ETC'] as const
).map((value) => ({ value, label: LABELS.proposalDocType[value] }))

const PRICE_HIDDEN_HINT = '가격제안서는 평가위원에게 공개하지 않습니다.'

export interface ProposalCardProps {
  view: ProjectVendorView
  projectStatus: ProjectStatus
}

export function ProposalCard({ view, projectStatus }: ProposalCardProps) {
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const { projectVendor, vendor, proposals } = view

  const editable = projectStatus === 'DRAFT'
  const lockedReason = editable
    ? undefined
    : projectStatus === 'OPEN'
      ? '평가가 시작되어 제안서를 바꿀 수 없습니다.'
      : '결과가 확정되어 제안서를 바꿀 수 없습니다.'
  const visibleCount = proposals.filter((proposal) => proposal.evaluatorVisible).length
  const excluded = projectVendor.status === 'EXCLUDED'

  async function open(proposal: Proposal) {
    await run(() => openProposalFile(proposal), { notify: false })
  }

  async function setVisible(proposal: Proposal, evaluatorVisible: boolean) {
    await run(() => api.setProposalVisibility(proposal.id, evaluatorVisible), {
      successMessage: evaluatorVisible
        ? `평가위원 공개로 바꿨습니다: ${proposal.originalName}`
        : `평가위원 비공개로 바꿨습니다: ${proposal.originalName}`,
    })
  }

  async function remove(proposal: Proposal) {
    const { confirmed } = await confirm({
      title: '제안서 파일 삭제',
      message: `${vendor.name}의 제안서 파일을 삭제합니다.\n파일: ${proposal.originalName}\n삭제한 파일은 되돌릴 수 없습니다.`,
      tone: 'danger',
      confirmLabel: '삭제',
    })
    if (!confirmed) return
    await run(() => api.deleteProposal(proposal.id), { successMessage: '제안서 파일을 삭제했습니다.' })
  }

  const columns: TableColumn<Proposal>[] = [
    {
      key: 'docType',
      header: '종류',
      nowrap: true,
      render: (proposal) => LABELS.proposalDocType[proposal.docType],
    },
    { key: 'name', header: '파일 이름', render: (proposal) => proposal.originalName },
    {
      key: 'size',
      header: '크기',
      align: 'right',
      nowrap: true,
      render: (proposal) => formatFileSize(proposal.fileSize),
    },
    { key: 'uploadedAt', header: '올린 시각', nowrap: true, render: (proposal) => formatDateTime(proposal.uploadedAt) },
    {
      key: 'visible',
      header: '평가위원 공개',
      render: (proposal) => {
        const isPrice = proposal.docType === 'PRICE'
        return (
          <Checkbox
            checked={proposal.evaluatorVisible}
            onChange={(checked) => void setVisible(proposal, checked)}
            disabled={!editable || isPrice || pending}
            title={isPrice ? PRICE_HIDDEN_HINT : lockedReason}
            hint={isPrice ? PRICE_HIDDEN_HINT : undefined}
          >
            <span className="visually-hidden">{proposal.originalName} </span>
            {proposal.evaluatorVisible ? '공개' : '비공개'}
          </Checkbox>
        )
      },
    },
    {
      key: 'actions',
      header: '동작',
      nowrap: true,
      render: (proposal) => (
        <span className="setup-actions">
          <Button size="sm" onClick={() => void open(proposal)} aria-label={`${proposal.originalName} 열기`}>
            열기
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => void remove(proposal)}
            disabled={!editable || pending}
            title={lockedReason}
            aria-label={`${proposal.originalName} 삭제`}
          >
            삭제
          </Button>
        </span>
      ),
    },
  ]

  return (
    <Card
      headingLevel={3}
      title={
        <span className="row">
          <span>
            {projectVendor.orderNo}. {vendor.name}
          </span>
          {excluded && <StatusBadge kind="participationStatus" value="EXCLUDED" />}
          {!excluded && proposals.length > 0 && visibleCount === 0 && <Badge tone="warning">공개 제안서 없음</Badge>}
        </span>
      }
      description={`제안서 ${proposals.length}건 · 평가위원 공개 ${visibleCount}건`}
    >
      <div className="stack">
        {editable && !excluded && visibleCount === 0 && (
          <Notice tone="warning">
            평가위원에게 공개된 제안서가 없습니다. 평가를 개시하려면 업체마다 공개 제안서가 1건 이상 있어야 합니다.
          </Notice>
        )}
        <Table
          caption={`${vendor.name} 제안서 파일`}
          columns={columns}
          rows={proposals}
          rowKey={(proposal) => proposal.id}
          dense
          empty="올린 제안서 파일이 없습니다."
        />
        <UploadForm
          projectVendorId={projectVendor.id}
          vendorName={vendor.name}
          editable={editable}
          lockedReason={lockedReason}
        />
      </div>
    </Card>
  )
}

interface UploadFormProps {
  projectVendorId: number
  vendorName: string
  editable: boolean
  lockedReason: string | undefined
}

/** 파일 올리기: 문서 종류, 파일, 평가위원 공개 여부 */
function UploadForm({ projectVendorId, vendorName, editable, lockedReason }: UploadFormProps) {
  const fileInputId = useId()
  const { run, pending } = useRunAction()
  const [docType, setDocType] = useState<ProposalDocType>('PROPOSAL')
  const [visible, setVisible] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  /** 올린 뒤 파일 선택란을 비우기 위해 다시 그린다. */
  const [inputKey, setInputKey] = useState(0)

  const isPrice = docType === 'PRICE'

  async function upload() {
    if (file === null) return
    const result = await run(() => api.uploadProposal(projectVendorId, file, docType, isPrice ? false : visible), {
      successMessage: `${vendorName}의 ${LABELS.proposalDocType[docType]} 파일을 올렸습니다.`,
    })
    if (result.ok) {
      setFile(null)
      setInputKey((key) => key + 1)
    }
  }

  return (
    <div className="setup-upload">
      <Field className="setup-upload__type" label="문서 종류">
        <Select value={docType} onChange={setDocType} options={DOC_TYPE_OPTIONS} disabled={!editable || pending} />
      </Field>
      <div className="ui-field setup-upload__file">
        <label className="ui-field__label" htmlFor={fileInputId}>
          올릴 파일
        </label>
        <input
          key={inputKey}
          id={fileInputId}
          type="file"
          className="setup-file-input"
          disabled={!editable || pending}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <div className="setup-upload__visible">
        <Checkbox
          checked={isPrice ? false : visible}
          onChange={setVisible}
          disabled={!editable || isPrice || pending}
          hint={isPrice ? PRICE_HIDDEN_HINT : undefined}
        >
          평가위원에게 공개
        </Checkbox>
      </div>
      <Button onClick={() => void upload()} loading={pending} disabled={!editable || file === null}>
        올리기
      </Button>
      {lockedReason !== undefined && <span className="setup-reason">{lockedReason}</span>}
    </div>
  )
}
