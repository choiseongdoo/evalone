/**
 * A-03 기본정보의 "평가 개시" 구역: 개시 전 점검 표시, 평가 개시, 개시 취소.
 * 사용 예: <OpenControlCard project={project} unsaved={dirty} onGoInfo={() => formRef.current?.scrollIntoView()} />
 */
import { useNavigate } from 'react-router'
import { api } from '../../api'
import type { CheckItem } from '../../api'
import { paths } from '../../app'
import type { ProjectTabKey } from '../../app'
import type { Project } from '../../domain/types'
import { useApiQuery, useRunAction } from '../../hooks'
import { Button, Card, CheckList, formatDateTime, Notice, QueryView, Spinner, useConfirm } from '../../ui'

const TAB_KEYS: ProjectTabKey[] = [
  'info',
  'criteria',
  'vendors',
  'evaluators',
  'base-scores',
  'progress',
  'results',
  'changes',
  'reports',
]

function isTabKey(tab: string | undefined): tab is ProjectTabKey {
  return tab !== undefined && (TAB_KEYS as string[]).includes(tab)
}

export interface OpenControlCardProps {
  project: Project
  /** 기본정보에 저장하지 않은 변경이 있으면 true. 저장하기 전에는 개시할 수 없다. */
  unsaved: boolean
  /** 점검 항목이 이 화면(기본정보)을 가리킬 때 입력란으로 보내는 함수 */
  onGoInfo: () => void
}

export function OpenControlCard({ project, unsaved, onGoInfo }: OpenControlCardProps) {
  if (project.status === 'DRAFT') return <DraftOpenCard project={project} unsaved={unsaved} onGoInfo={onGoInfo} />
  if (project.status === 'OPEN') return <CancelOpenCard project={project} />
  return (
    <Card title="평가 개시">
      <div className="stack">
        <Notice tone="neutral">
          {formatDateTime(project.openedAt)}에 평가를 개시했고, 지금은 결과가 확정된 상태입니다.
        </Notice>
        <div className="setup-open-bar">
          <span className="setup-reason">
            결과가 확정된 사업은 개시를 취소할 수 없습니다. 바꿔야 하면 먼저 집계·순위에서 확정을 취소하세요.
          </span>
          <Button variant="danger" disabled>
            개시 취소
          </Button>
        </div>
      </div>
    </Card>
  )
}

/** 준비 상태: 개시 전 점검과 평가 개시 */
function DraftOpenCard({ project, unsaved, onGoInfo }: OpenControlCardProps) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const checks = useApiQuery(() => api.checkOpen(project.id), [project.id])

  function go(item: CheckItem) {
    const tab = item.target?.tab
    if (!isTabKey(tab)) return
    if (tab === 'info') {
      onGoInfo()
      return
    }
    const hash = tab === 'vendors' && item.target?.projectVendorId !== undefined ? `#pv-${item.target.projectVendorId}` : ''
    navigate(`${paths.admin.project(project.id, tab)}${hash}`)
  }

  async function open() {
    const { confirmed } = await confirm({
      title: '평가 개시',
      message:
        '평가를 개시합니다.\n개시하면 평가항목, 배점, 입력 방식, 평가등급, 집계 방식이 잠기고, 배정된 평가위원이 로그인해 평가를 시작할 수 있습니다.\n참가업체와 제안서도 더 바꿀 수 없습니다(업체 제외는 가능).',
      confirmLabel: '평가 개시',
    })
    if (!confirmed) return
    const result = await run(() => api.openProject(project.id), { successMessage: '평가를 개시했습니다.' })
    // 그 사이에 점검 결과가 달라졌으면 다시 불러와 보여준다.
    if (!result.ok) void checks.reload()
  }

  return (
    <Card
      title="평가 개시"
      description="아래 점검을 모두 통과하면 평가를 개시할 수 있습니다. 개시하면 평가기준이 잠기고 평가위원이 평가를 시작합니다."
    >
      <QueryView query={checks} loadingLabel="개시 전 점검을 하는 중입니다">
        {(items) => {
          const failed = items.filter((item) => !item.ok)
          const reason =
            failed.length > 0
              ? `점검 ${items.length}건 중 ${failed.length}건이 통과하지 못했습니다. 해당 항목을 해결하면 개시할 수 있습니다.`
              : unsaved
                ? '기본정보에 저장하지 않은 변경이 있습니다. 먼저 저장하세요.'
                : `점검 ${items.length}건을 모두 통과했습니다. 평가를 개시할 수 있습니다.`
          return (
            <div className="stack">
              <CheckList items={items} onGo={go} goLabel="해당 위치로 가기" />
              <div className="setup-open-bar">
                <span className={failed.length > 0 || unsaved ? 'setup-reason' : 'text-success'}>{reason}</span>
                <Button variant="primary" onClick={open} loading={pending} disabled={failed.length > 0 || unsaved}>
                  평가 개시
                </Button>
              </div>
            </div>
          )
        }}
      </QueryView>
    </Card>
  )
}

/** 평가중: 개시 시각과 개시 취소 */
function CancelOpenCard({ project }: { project: Project }) {
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  // 입력된 평가가 있는지는 진행현황으로 미리 본다(점수는 들어 있지 않다). 최종 판단은 API가 한다.
  const progress = useApiQuery(() => api.getProgress(project.id), [project.id])

  // 입력했다가 모두 지운 평가표(작성 중이지만 채운 문항이 없음)는 입력된 평가로 보지 않는다.
  // 의견만 적힌 평가는 여기서 알 수 없어 API가 거부한다.
  const started =
    progress.data?.rows.some((row) =>
      row.cells.some((cell) => cell.state === 'SUBMITTED' || cell.state === 'REOPENED' || cell.filled > 0),
    ) ?? false
  const checking = progress.data === undefined && progress.loading

  async function cancel() {
    const { confirmed } = await confirm({
      title: '개시 취소',
      message:
        '평가 개시를 취소하고 준비 상태로 되돌립니다.\n평가위원에게는 이 사업이 보이지 않게 되고, 평가기준과 참가업체를 다시 고칠 수 있습니다.\n이미 받은 이해충돌 확인서는 무효가 되어 다시 개시한 뒤에 새로 받습니다. 보안서약서는 그대로 유효합니다.',
      tone: 'danger',
      confirmLabel: '개시 취소',
      cancelLabel: '닫기',
    })
    if (!confirmed) return
    await run(() => api.cancelOpen(project.id), { successMessage: '평가 개시를 취소했습니다. 준비 상태로 돌아왔습니다.' })
  }

  return (
    <Card title="평가 개시">
      <div className="stack">
        <Notice tone="success">
          {formatDateTime(project.openedAt)}에 평가를 개시했습니다. 평가항목, 배점, 입력 방식, 평가등급, 집계 방식은 잠겨 있습니다.
        </Notice>
        <div className="setup-open-bar">
          <span className="setup-reason">
            {checking ? (
              <Spinner label="평가 입력 여부를 확인하는 중입니다" />
            ) : started ? (
              '평가위원이 이미 평가를 입력해 개시를 취소할 수 없습니다.'
            ) : (
              '점수나 의견이 입력된 평가가 하나도 없을 때만 취소할 수 있습니다. 취소하면 준비 상태로 돌아가 평가기준을 다시 고칠 수 있습니다.'
            )}
          </span>
          <Button variant="danger" onClick={cancel} loading={pending} disabled={checking || started}>
            개시 취소
          </Button>
        </div>
      </div>
    </Card>
  )
}
