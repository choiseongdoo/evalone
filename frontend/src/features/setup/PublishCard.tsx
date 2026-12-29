/**
 * 평가위원에게 게시하는 것을 중지하거나 다시 시작한다(A-03 기본정보, A-08 진행현황).
 * 개시한 사업에서만 보인다. 사업 상태와 입력된 평가는 바뀌지 않는다.
 * 사용 예: <PublishCard project={project} />
 */
import { api } from '../../api'
import type { Project } from '../../domain/types'
import { useRunAction } from '../../hooks'
import { Badge, Button, Card, useConfirm } from '../../ui'
import './setup.css'

export function PublishCard({ project }: { project: Project }) {
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  if (project.status === 'DRAFT') return null

  async function stop() {
    const { confirmed, reason } = await confirm({
      title: '게시 중지',
      message:
        '평가위원 화면에서 이 사업을 멈춥니다.\n평가위원은 다시 게시할 때까지 서약, 점수 입력, 제출, 제안서 열람, 변경 요청, 평가표 출력을 할 수 없습니다.\n입력한 내용은 그대로 남습니다. 다만 중지하는 순간에 쓰고 있던 내용은 저장되지 않을 수 있으니, 평가중이면 위원에게 먼저 알려 주세요.',
      tone: 'danger',
      confirmLabel: '게시 중지',
      cancelLabel: '닫기',
      reason: { label: '중지 사유', placeholder: '예: 제안서 파일 오류 확인. 위원에게는 보이지 않습니다.' },
    })
    if (!confirmed) return
    await run(() => api.setPublished(project.id, false, reason), { successMessage: '게시를 중지했습니다.' })
  }

  async function start() {
    const { confirmed } = await confirm({
      title: '게시 시작',
      message: '평가위원에게 이 사업을 다시 게시합니다.\n평가위원은 멈춘 곳부터 이어서 할 수 있습니다.',
      confirmLabel: '게시 시작',
      cancelLabel: '닫기',
    })
    if (!confirmed) return
    await run(() => api.setPublished(project.id, true), { successMessage: '게시를 시작했습니다. 평가위원이 이어서 할 수 있습니다.' })
  }

  return (
    <Card title="평가위원 게시">
      <div className="setup-open-bar">
        <div className="row">
          {project.isPublished ? <Badge tone="success">게시 중</Badge> : <Badge tone="warning">게시 중지</Badge>}
          <span className="setup-reason">
            {project.isPublished
              ? '평가위원이 이 사업을 볼 수 있습니다. 중지해도 입력된 평가는 지워지지 않고 언제든 다시 시작할 수 있습니다.'
              : '평가위원에게는 중지 안내만 보입니다. 다시 시작하면 멈춘 곳부터 이어서 할 수 있습니다.'}
          </span>
        </div>
        {project.isPublished ? (
          <Button variant="danger" onClick={() => void stop()} loading={pending}>
            게시 중지
          </Button>
        ) : (
          <Button onClick={() => void start()} loading={pending}>
            게시 시작
          </Button>
        )}
      </div>
    </Card>
  )
}
