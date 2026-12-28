/**
 * 계정을 만들거나 비밀번호를 초기화한 직후, 임시 비밀번호를 한 번만 보여주는 창.
 * 사용 예: <IssuedAccountModal issued={issued} reason="created" onClose={() => setIssued(null)} />
 */
import { useState } from 'react'
import type { IssuedAccount } from '../../../api'
import { Button, Modal, Notice } from '../../../ui'
import '../masters.css'

export interface IssuedAccountModalProps {
  /** null이면 창을 닫는다 */
  issued: IssuedAccount | null
  /** created: 새 계정, reset: 비밀번호 초기화(관리 부서를 바꾸어 초기화된 것 포함) */
  reason: 'created' | 'reset'
  onClose: () => void
}

export function IssuedAccountModal({ issued, reason, onClose }: IssuedAccountModalProps) {
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)

  if (issued === null) return null

  function close() {
    setCopied(null)
    onClose()
  }

  async function copy() {
    if (issued === null) return
    try {
      await navigator.clipboard.writeText(issued.tempPassword)
      setCopied('ok')
    } catch {
      setCopied('fail')
    }
  }

  return (
    <Modal
      open
      size="sm"
      title={reason === 'created' ? '계정을 만들었습니다' : '비밀번호를 초기화했습니다'}
      onClose={close}
      disableOverlayClose
      footer={
        <Button variant="primary" onClick={close} data-autofocus="">
          전달했습니다(닫기)
        </Button>
      }
    >
      <div className="stack">
        <p>
          {issued.user.name} 님의 임시 비밀번호입니다. 본인에게 안전한 방법으로 전달해 주세요.
        </p>
        <dl className="masters-secret">
          <dt>아이디</dt>
          <dd>{issued.user.loginId}</dd>
          <dt>임시 비밀번호</dt>
          <dd data-testid="temp-password">{issued.tempPassword}</dd>
        </dl>
        <div className="row">
          <Button size="sm" onClick={() => void copy()}>
            임시 비밀번호 복사
          </Button>
          {copied === 'ok' && <span className="text-success text-sm">복사했습니다.</span>}
          {copied === 'fail' && <span className="text-danger text-sm">복사하지 못했습니다. 직접 옮겨 적어 주세요.</span>}
        </div>
        <Notice tone="warning" title="임시 비밀번호는 지금 한 번만 보여줍니다">
          이 창을 닫으면 다시 볼 수 없습니다. 잊었으면 비밀번호를 다시 초기화해야 합니다. 첫 로그인 때 새 비밀번호로 바꾸게
          됩니다.
        </Notice>
      </div>
    </Modal>
  )
}
