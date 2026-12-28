/**
 * 업체 한 곳의 제안서 파일을 여는 버튼들. 파일은 새 창에서 열린다.
 * 사용 예: <ProposalButtons vendorName="가나정보기술" proposals={vendor.proposals} />
 */
import { useState } from 'react'
import { api } from '../../api'
import type { MyProjectView } from '../../api'
import { LABELS } from '../../domain/types'
import type { Id } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Button, formatFileSize, useToast } from '../../ui'

type ProposalItem = MyProjectView['vendors'][number]['proposals'][number]

export interface ProposalButtonsProps {
  vendorName: string
  proposals: ProposalItem[]
}

export function ProposalButtons({ vendorName, proposals }: ProposalButtonsProps) {
  const { run } = useRunAction()
  const toast = useToast()
  const [openingId, setOpeningId] = useState<Id | null>(null)

  async function open(proposal: ProposalItem) {
    // 버튼을 누른 그 자리에서 빈 창을 먼저 열어야 브라우저가 새 창을 막지 않는다.
    const opened = window.open('', '_blank')
    if (opened) opened.opener = null
    setOpeningId(proposal.id)
    const result = await run(() => api.openProposal(proposal.id), { notify: false })
    setOpeningId(null)
    if (!result.ok) {
      opened?.close()
      return
    }
    if (opened) {
      opened.location.href = result.data.url
    } else {
      toast.error('새 창이 열리지 않았습니다. 브라우저 주소창 옆의 "팝업 차단" 표시를 눌러 허용한 뒤 다시 눌러 주세요.')
    }
  }

  if (proposals.length === 0) {
    return <p className="text-muted">볼 수 있는 제안서 파일이 없습니다. 담당자에게 문의해 주세요.</p>
  }

  return (
    <ul className="eval-proposals" aria-label={`${vendorName} 제안서`}>
      {proposals.map((proposal) => (
        <li key={proposal.id} className="eval-proposals__item">
          <span className="eval-proposals__name">
            <strong>{LABELS.proposalDocType[proposal.docType]}</strong> {proposal.originalName}{' '}
            <span className="text-muted">({formatFileSize(proposal.fileSize)})</span>
          </span>
          <Button loading={openingId === proposal.id} onClick={() => void open(proposal)}>
            {LABELS.proposalDocType[proposal.docType]} 보기
            <span className="visually-hidden"> (새 창)</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}
