/** 안내 메일 발송 기록(최신부터)과 본문 보기. 기록은 고치거나 지울 수 없다. 사용 예: <MailRecords items={mails} /> */
import { useState } from 'react'
import type { EvaluatorMailView } from '../../api'
import type { Id } from '../../domain/types'
import { Button, formatDateTime, Modal, StatusBadge, Table } from '../../ui'
import { MailContent } from './MailComposer'

export function MailRecords({ items }: { items: EvaluatorMailView[] }) {
  const [openId, setOpenId] = useState<Id | null>(null)
  const opened = items.find((item) => item.mail.id === openId)
  // 선택 기능이므로 기록이 없으면 아무 말도 하지 않는다.
  if (items.length === 0) return null

  return (
    <div className="stack stack--sm">
      <h3 className="text-bold">발송 기록 {items.length}건</h3>
      <Table
        caption="안내 메일 발송 기록"
        dense
        rows={items}
        rowKey={(item) => item.mail.id}
        columns={[
          {
            key: 'at',
            header: '시각 / 보낸 사람',
            nowrap: true,
            render: (item) => (
              <>
                <div>{formatDateTime(item.mail.sentAt)}</div>
                <div className="text-sm text-muted">{item.sentByName}</div>
              </>
            ),
          },
          {
            key: 'evaluator',
            header: '위원 / 주소',
            render: (item) => (
              <>
                <div>{item.evaluatorName}</div>
                <div className="mail-address">{item.mail.toEmail}</div>
              </>
            ),
          },
          { key: 'subject', header: '제목', render: (item) => <span className="mail-wrap">{item.mail.subject}</span> },
          {
            key: 'status',
            header: '상태',
            render: (item) => (
              <>
                <StatusBadge kind="mailStatus" value={item.mail.status} />
                {item.mail.errorMessage !== null && <span className="mail-error">{item.mail.errorMessage}</span>}
              </>
            ),
          },
          {
            key: 'open',
            header: <span className="visually-hidden">본문 보기</span>,
            nowrap: true,
            render: (item) => (
              <Button
                size="sm"
                onClick={() => setOpenId(item.mail.id)}
                aria-label={`${item.evaluatorName} ${formatDateTime(item.mail.sentAt)} 본문 보기`}
              >
                본문 보기
              </Button>
            ),
          },
        ]}
      />
      {opened !== undefined && (
        <Modal
          open
          size="lg"
          title={`${opened.evaluatorName} 위원 안내 메일 내용`}
          onClose={() => setOpenId(null)}
          footer={
            <Button onClick={() => setOpenId(null)} data-autofocus="">
              닫기
            </Button>
          }
        >
          <div className="stack">
            <div className="row">
              <StatusBadge kind="mailStatus" value={opened.mail.status} />
              <span className="text-muted">
                {formatDateTime(opened.mail.sentAt)} · {opened.sentByName}
              </span>
            </div>
            <MailContent to={opened.mail.toEmail} subject={opened.mail.subject} body={opened.mail.body} />
          </div>
        </Modal>
      )}
    </div>
  )
}
