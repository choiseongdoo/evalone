/**
 * 평가위원 사업 화면의 틀: 사업명, 단계 표시줄(① 서약 ② 안내·제안서 ③ 평가 ④ 확인·제출 ⑤ 완료), 본문.
 * 지금 단계에 맞지 않는 주소로 들어오면 맞는 단계로 보낸다(앞 단계를 마쳐야 다음 단계로 넘어간다).
 * 아래 고정 막대는 각 화면이 본문 끝에 둔다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { Link, Navigate, Outlet, useLocation, useParams } from 'react-router'
import { api } from '../../api'
import type { MyProjectView } from '../../api'
import { paths, useAuth } from '../../app'
import type { EvalProjectContext } from '../../features/eval/evalContext'
import {
  finishedSteps,
  isRouteAllowed,
  parseEvalRoute,
  resumePath,
  stepperKeyOf,
  stepperLink,
  vendorProgressList,
} from '../../features/eval/model'
import type { StepperKey } from '../../features/eval/model'
import '../../features/eval/eval.css'
import { openSaveLine } from '../../features/eval/saveLine'
import type { Id } from '../../domain/types'
import { useApiQuery } from '../../hooks'
import { ButtonLink, Notice, Spinner, Stepper, formatDateTimeLong } from '../../ui'

const STEPS: { key: StepperKey; label: string }[] = [
  { key: 'pledge', label: '서약' },
  { key: 'guide', label: '안내·제안서' },
  { key: 'evaluate', label: '평가' },
  { key: 'review', label: '확인·제출' },
  { key: 'done', label: '완료' },
]

/** 목록 화면이 사업 하나뿐일 때 바로 사업으로 들어오지 않게 하는 표시 */
const LIST_LINK_STATE = { showList: true }

export default function EvalProjectLayout() {
  const { id } = useParams()
  const { user } = useAuth()
  // 사람이나 사업이 바뀌면 읽은 자료와 저장 줄을 모두 새로 만든다.
  return <ProjectFrame key={`${user?.id}:${id}`} userId={user?.id ?? null} projectId={Number(id)} />
}

function ProjectFrame({ userId, projectId }: { userId: Id | null; projectId: Id }) {
  const location = useLocation()
  const validId = Number.isInteger(projectId) && projectId > 0
  const [saveLine] = useState(() => openSaveLine(userId, projectId))

  // 읽는 사이에 저장이 끝났으면 읽은 것이 저장 전의 값일 수 있으므로 다시 읽는다.
  const saveCount = useRef(0)
  const loadLatest = useCallback(async (): Promise<MyProjectView> => {
    for (;;) {
      const before = saveCount.current
      const data = await api.getMyProject(projectId)
      if (before !== saveCount.current) continue
      saveLine.noteReset(data.resetAt)
      return data
    }
  }, [projectId, saveLine])
  const query = useApiQuery(loadLatest, [projectId], { enabled: validId })

  // 저장 API가 돌려준 자료를 바로 쓴다. 서버에서 새로 불러오면(query.data가 바뀌면) 그쪽을 쓴다.
  const [local, setLocal] = useState<MyProjectView | null>(null)
  const [seen, setSeen] = useState(query.data)
  if (seen !== query.data) {
    setSeen(query.data)
    setLocal(null)
  }
  const setView = useCallback(
    (next: MyProjectView) => {
      if (next.project.id !== projectId) return
      saveCount.current += 1
      saveLine.noteReset(next.resetAt)
      setLocal(next)
    },
    [projectId, saveLine],
  )
  const view = local !== null && local.project.id === projectId ? local : query.data

  useEffect(() => saveLine.attach(setView), [saveLine, setView])
  // 다른 탭에서 제출했거나 평가가 끝난 업체에 남은 저장은 보낼 수 없으므로 버린다.
  useEffect(() => {
    // 게시가 중지된 동안에는 업체를 받지 않는다. 다시 시작하면 이어서 저장할 수 있게 남은 저장을 버리지 않는다.
    if (view === undefined || view.step === 'SUSPENDED') return
    const open = new Set(vendorProgressList(view).flatMap((row) => (row.editable ? [String(row.projectVendorId)] : [])))
    saveLine.setOpen((scope) => open.has(scope))
  }, [saveLine, view])

  const leaveGuard = useRef<(() => boolean) | null>(null)
  const setLeaveGuard = useCallback((guard: (() => boolean) | null) => {
    leaveGuard.current = guard
  }, [])
  /** 새 탭으로 여는 누르기(Ctrl 등)는 이 화면을 떠나지 않으므로 그대로 둔다. */
  function guardLinks(event: MouseEvent<HTMLElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    if (!(event.target instanceof Element) || event.target.closest('a[href]') === null) return
    if (leaveGuard.current?.() === true) event.preventDefault()
  }

  const context = useMemo<EvalProjectContext | null>(
    () => (view === undefined ? null : { projectId, view, setView, reload: query.reload, saveLine, setLeaveGuard }),
    [projectId, view, setView, query.reload, saveLine, setLeaveGuard],
  )

  const listLink = (
    <Link to={paths.eval.home} state={LIST_LINK_STATE} className="eval-back-link no-print">
      ‹ 내 평가 목록
    </Link>
  )

  if (!validId || (view === undefined && !query.loading)) {
    return (
      <div className="stack">
        {listLink}
        <Notice
          tone="danger"
          title="평가사업을 열 수 없습니다."
          actions={
            validId ? (
              <ButtonLink to={paths.eval.home} variant="primary">
                내 평가 목록으로 가기
              </ButtonLink>
            ) : undefined
          }
        >
          {validId
            ? (query.error?.message ?? '잠시 후 다시 시도해 주세요.')
            : '주소가 올바르지 않습니다. 내 평가 목록에서 다시 들어와 주세요.'}
        </Notice>
      </div>
    )
  }
  if (view === undefined || context === null) return <Spinner block />

  const { route, projectVendorId } = parseEvalRoute(location.pathname)
  const currentKey = stepperKeyOf(route)
  const finished = finishedSteps(view)

  let body
  if (view.step === 'EXCLUDED') {
    body = (
      <Notice tone="warning" title="이 사업의 평가에서 제외되었습니다.">
        평가를 진행할 수 없습니다. 궁금한 점은 구매 담당자에게 문의해 주세요.
      </Notice>
    )
  } else if (view.step === 'SUSPENDED') {
    body = (
      <Notice tone="warning" title="담당자가 평가를 잠시 멈췄습니다.">
        저장된 내용은 그대로 남아 있습니다. 다시 시작하면 이 화면에서 멈춘 곳부터 이어서 할 수 있습니다. 궁금한 점은 구매 담당자에게 문의해 주세요.
      </Notice>
    )
  } else if (!isRouteAllowed(view, route, projectVendorId)) {
    // 지금 단계에 맞지 않는 주소: 이어서 할 화면으로 보낸다.
    const target = resumePath(view)
    body = target === null || target === location.pathname ? null : <Navigate to={target} replace />
  } else {
    body = (
      <>
        {view.resetAt !== null && (
          <Notice tone="warning" title="담당자가 평가를 초기화했습니다." className="eval-reset-notice no-print">
            {formatDateTimeLong(view.resetAt)}에 앞서 입력한 점수와 의견이 모두 지워졌습니다. 처음부터 다시 평가한 뒤 최종제출해 주세요.
          </Notice>
        )}
        <Outlet context={context} />
      </>
    )
  }

  return (
    <>
      <header className="eval-project-header" onClickCapture={guardLinks}>
        {listLink}
        <h1 className="eval-project-header__title">{view.project.name}</h1>
        {(view.project.evalAt !== null || view.project.evalPlace !== null) && (
          <p className="text-muted no-print">
            {view.project.evalAt !== null && <>평가 일시 {formatDateTimeLong(view.project.evalAt)}</>}
            {view.project.evalAt !== null && view.project.evalPlace !== null && ' · '}
            {view.project.evalPlace !== null && <>장소 {view.project.evalPlace}</>}
          </p>
        )}
        {view.step !== 'EXCLUDED' && view.step !== 'SUSPENDED' && (
          <Stepper
            label="평가 단계"
            className="eval-stepper"
            current={currentKey ?? ''}
            steps={STEPS.map((step) => ({
              key: step.key,
              label: step.label,
              to: stepperLink(view, step.key),
              state: step.key === currentKey ? 'current' : finished.has(step.key) ? 'done' : 'todo',
            }))}
          />
        )}
      </header>
      {body}
    </>
  )
}
