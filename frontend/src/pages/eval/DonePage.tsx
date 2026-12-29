/**
 * E-06 완료: 제출 완료 안내와 제출 시각, 읽기 전용 내 평가표, [내 평가표 출력], 변경 요청으로 가는 길.
 * 평가표에는 내가 입력한 점수와 의견, 담당 부서가 입력한 정량 점수가 있다. 출력한 사실은 인쇄 창을 열기 직전에 기록한다.
 */
import { api } from '../../api'
import { useAuth, paths } from '../../app'
import { useEvalProject } from '../../features/eval/evalContext'
import '../../features/eval/eval.css'
import { ScoreSheet } from '../../features/eval/ScoreSheet'
import { useRunAction } from '../../hooks'
import { BottomBar, Button, ButtonLink, Notice, formatDateTimeLong, statusLabel } from '../../ui'

export default function DonePage() {
  const { view, projectId } = useEvalProject()
  const { user } = useAuth()
  const { run, pending } = useRunAction()

  /** 기록하지 못하면(제외되었거나 로그인이 끊긴 경우 등) 출력하지 않고 이유를 알린다. */
  async function print() {
    const result = await run(() => api.logExport(projectId, 'EVALUATION_SHEET', 'PDF'), { notify: false })
    if (result.ok) window.print()
  }

  const submittedTimes = view.evaluations
    .map((evaluation) => evaluation.submittedAt)
    .filter((value): value is string => value !== null)
    .sort()
  const lastSubmittedAt = submittedTimes.length > 0 ? submittedTimes[submittedTimes.length - 1] : null
  const openRequests = view.changeRequests.filter((row) => row.request.status === 'REQUESTED' || row.request.status === 'APPROVED')

  return (
    <>
      <div className="stack">
        <Notice tone="success" title="최종제출을 마쳤습니다. 수고하셨습니다." className="no-print">
          제출 시각: {formatDateTimeLong(lastSubmittedAt)}. 제출한 평가는 고칠 수 없습니다.
        </Notice>

        {openRequests.length > 0 && (
          <Notice
            tone="info"
            title="처리 중인 변경 요청이 있습니다."
            className="no-print"
            actions={<ButtonLink to={paths.eval.project(projectId, 'change-request')}>처리 상태 보기</ButtonLink>}
          >
            {openRequests
              .map((row) => `${row.vendorName}: ${statusLabel('changeRequestStatus', row.request.status)}`)
              .join(', ')}
          </Notice>
        )}

        <div className="eval-intro no-print">
          <h2 className="eval-intro__title">내 평가표</h2>
          <p>
            내가 제출한 점수와 의견입니다.{view.quantCriteria.length > 0 && ' 정량평가는 담당 부서가 입력한 점수이며 합계에 들어 있습니다.'} 아래의 [내 평가표 출력]으로 인쇄하거나 PDF로 저장할 수 있습니다.
          </p>
        </div>

        {view.vendors.map((vendor, index) => (
          <ScoreSheet
            key={vendor.projectVendorId}
            view={view}
            projectVendorId={vendor.projectVendorId}
            evaluatorName={user?.name ?? ''}
            pageBreak={index > 0}
          />
        ))}
      </div>

      <BottomBar info={<span className="eval-bar-info__main">평가를 모두 마쳤습니다.</span>}>
        <ButtonLink to={paths.eval.project(projectId, 'change-request')} size="lg">
          점수를 고쳐야 합니다(변경 요청)
        </ButtonLink>
        <Button variant="primary" size="lg" loading={pending} onClick={() => void print()}>
          내 평가표 출력
        </Button>
      </BottomBar>
    </>
  )
}
