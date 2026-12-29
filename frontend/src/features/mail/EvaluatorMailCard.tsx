/**
 * A-06의 "안내 메일(선택)" 구역. 메일 쓰기와 발송 기록을 묶는다.
 * 선택 기능이므로 보내지 않았다는 경고는 어디에도 두지 않는다(docs/02-process.md 2.2 마).
 * 사용 예: <EvaluatorMailCard project={project} departmentName={summary.departmentName} rows={rows} />
 */
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api } from '../../api'
import type { ProjectEvaluatorView } from '../../api'
import type { Project } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { Button, Card, QueryView } from '../../ui'
import { MailComposer } from './MailComposer'
import { MailRecords } from './MailRecords'
import { mailRecipientsOf, selectableIds, wantsUnsubmittedMail } from './mailModel'
import './mail.css'

export interface EvaluatorMailCardProps {
  project: Project
  departmentName: string
  rows: ProjectEvaluatorView[]
}

export function EvaluatorMailCard({ project, departmentName, rows }: EvaluatorMailCardProps) {
  const [params] = useSearchParams()
  const isOpen = project.status === 'OPEN' && project.isPublished
  // 진행현황의 "안내 메일" 링크로 왔으면 아직 제출하지 않은 위원을 고른 채로 연다.
  const [fromProgress, setFromProgress] = useState(() => wantsUnsubmittedMail(params))
  const [composing, setComposing] = useState(fromProgress)
  const sectionRef = useRef<HTMLDivElement>(null)
  const showComposer = isOpen && composing

  const mails = useApiQuery(() => api.listEvaluatorMails(project.id), [project.id])
  const progress = useApiQuery(() => api.getProgress(project.id), [project.id], { enabled: showComposer })
  const progressReady = progress.data !== undefined

  useEffect(() => {
    if (fromProgress && progressReady) sectionRef.current?.scrollIntoView?.({ block: 'start' })
  }, [fromProgress, progressReady])

  function close() {
    setComposing(false)
    setFromProgress(false)
  }

  return (
    <div ref={sectionRef} className="mail-section">
      <Card
        title="안내 메일(선택)"
        description="평가위원에게 사업 안내와 평가 화면 링크를 보냅니다. 선택 기능이며, 보내지 않아도 평가를 진행할 수 있습니다."
        actions={isOpen && !composing ? <Button onClick={() => setComposing(true)}>안내 메일 쓰기</Button> : undefined}
      >
        <div className="stack">
          {project.status === 'DRAFT' && <p className="text-muted">안내 메일은 평가를 개시한 뒤에 쓸 수 있습니다.</p>}
          {project.status === 'OPEN' && !project.isPublished && (
            <p className="text-muted">게시를 중지한 동안에는 보낼 수 없습니다. 기본정보나 진행현황에서 게시를 시작한 뒤에 보내세요.</p>
          )}
          {project.status === 'CONFIRMED' && (
            <p className="text-muted">결과가 확정된 사업에서는 새로 보내지 않습니다. 지난 기록만 볼 수 있습니다.</p>
          )}
          {showComposer && (
            <QueryView query={progress} loadingLabel="제출 현황을 불러오는 중입니다">
              {(view) => {
                const recipients = mailRecipientsOf(rows, view)
                return (
                  <MailComposer
                    project={project}
                    departmentName={departmentName}
                    recipients={recipients}
                    initialSelected={fromProgress ? selectableIds(recipients, true) : []}
                    onClose={close}
                  />
                )
              }}
            </QueryView>
          )}
          <QueryView query={mails} loadingLabel="발송 기록을 불러오는 중입니다">
            {(items) => <MailRecords items={items} />}
          </QueryView>
        </div>
      </Card>
    </div>
  )
}
