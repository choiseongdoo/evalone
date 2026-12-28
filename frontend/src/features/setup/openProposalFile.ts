/**
 * 제안서 파일 열기. api.openProposal이 열람을 기록하고 새 창에서 열 수 있는 주소를 돌려준다.
 * 브라우저가 그대로 보여줄 수 있는 형식(PDF, 그림, HTML)은 새 창으로 열고, 그 밖의 형식은 원래 파일 이름으로 내려받는다.
 * 일반 글 파일(text/plain)은 문자 인코딩 정보가 없어 새 창에서 글자가 깨질 수 있으므로 내려받게 한다.
 * 사용 예: await run(() => openProposalFile(proposal))
 */
import { api } from '../../api'
import type { Proposal } from '../../domain/types'

function opensInBrowser(mimeType: string): boolean {
  const type = mimeType.split(';')[0].trim().toLowerCase()
  return type === 'application/pdf' || type === 'text/html' || type.startsWith('image/')
}

function clickLink(url: string, options: { download?: string; newWindow?: boolean }): void {
  const link = document.createElement('a')
  link.href = url
  if (options.download !== undefined) link.download = options.download
  if (options.newWindow) {
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  }
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export async function openProposalFile(proposal: Pick<Proposal, 'id' | 'mimeType'>): Promise<void> {
  if (!opensInBrowser(proposal.mimeType)) {
    const file = await api.openProposal(proposal.id)
    clickLink(file.url, { download: file.fileName })
    return
  }
  // 주소를 받은 뒤에 창을 열면 팝업 차단에 걸릴 수 있어, 누른 즉시 빈 창을 열어 두고 주소가 오면 그 창을 보낸다.
  const opened = window.open('', '_blank')
  try {
    const file = await api.openProposal(proposal.id)
    if (opened) {
      opened.opener = null
      opened.location.replace(file.url)
    } else {
      clickLink(file.url, { newWindow: true })
    }
  } catch (error) {
    opened?.close()
    throw error
  }
}
