/**
 * A-09 집계·순위: 평가집계표, 종합점수·순위·협상적격, 확정 전 점검과 결과 확정, 확정 취소,
 * 협상 진행 기록, 확정 이력. 규칙은 docs/02-process.md 2.2 라, 2.4, 2.6.
 */
import { useMemo, useState } from 'react'
import { api } from '../../../api'
import type { ResultsView } from '../../../api'
import { useProjectContext } from '../../../app'
import { LABELS } from '../../../domain/types'
import type { Id } from '../../../domain/types'
import { ConfirmCard } from '../../../features/results/ConfirmCard'
import { CriterionAveragesTable } from '../../../features/results/CriterionAveragesTable'
import { EvaluationSheetModal } from '../../../features/results/EvaluationSheetModal'
import { NegotiationCard } from '../../../features/results/NegotiationCard'
import { RankingTable } from '../../../features/results/RankingTable'
import { negotiationThreshold } from '../../../features/results/resultHelpers'
import { TallyTable } from '../../../features/results/TallyTable'
import { VersionHistoryCard } from '../../../features/results/VersionHistoryCard'
import '../../../features/results/results.css'
import { useApiQuery, useRunAction } from '../../../hooks'
import { Badge, Button, Card, formatDateTime, formatNumber, Notice, QueryView, Spinner, useConfirm } from '../../../ui'

export default function ResultsTab() {
  const { summary } = useProjectContext()
  const projectId = summary.project.id
  const results = useApiQuery(() => api.getResults(projectId), [projectId])
  // 확정자·취소자의 이름을 보여주기 위해 관리자 목록을 읽는다.
  const admins = useApiQuery(() => api.listUsers({ role: 'ADMIN' }), [])
  const userName = useMemo(() => {
    const names = new Map((admins.data ?? []).map((user) => [user.id, user.name]))
    return (userId: Id | null) => (userId === null ? undefined : names.get(userId))
  }, [admins.data])

  return (
    <QueryView query={results} loadingLabel="집계 결과를 불러오는 중입니다">
      {(view) => (
        <ResultsBody
          view={view}
          activeEvaluatorCount={summary.evaluatorCount}
          submittedCount={summary.submittedCount}
          userName={userName}
        />
      )}
    </QueryView>
  )
}

function ResultsBody({
  view,
  activeEvaluatorCount,
  submittedCount,
  userName,
}: {
  view: ResultsView
  activeEvaluatorCount: number
  submittedCount: number
  userName: (userId: Id | null) => string | undefined
}) {
  const { project, aggregate, confirmed } = view
  const confirm = useConfirm()
  const { run, pending } = useRunAction()
  const [sheetId, setSheetId] = useState<Id | null>(null)
  const [averagesOpen, setAveragesOpen] = useState(false)

  const isConfirmed = project.status === 'CONFIRMED' && confirmed !== null
  // 확정 상태면 확정할 때 저장한 평가기준과 설정으로 보여준다.
  const snapshot = isConfirmed ? confirmed.version.settingsSnapshot : null
  const settings = snapshot?.settings ?? project
  const decimalPlaces = settings.decimalPlaces
  const trimMode = settings.trimMode

  // 항목별 평균은 펼쳤을 때만 평가항목 이름을 읽어 온다(확정 상태면 저장본에 들어 있다).
  const criteriaQuery = useApiQuery(() => api.getCriteria(project.id), [project.id], {
    enabled: averagesOpen && snapshot === null,
  })
  const criteria = snapshot?.criteria ?? criteriaQuery.data?.criteria

  const evaluationIds = useMemo(() => {
    const map = new Map<string, Id>()
    for (const entry of view.evaluationIndex) {
      map.set(`${entry.projectEvaluatorId}:${entry.projectVendorId}`, entry.evaluationId)
    }
    return map
  }, [view.evaluationIndex])

  const threshold = negotiationThreshold(aggregate.techMax, settings.negotiationThresholdRate)

  async function cancelConfirm() {
    if (!confirmed) return
    const { confirmed: ok, reason } = await confirm({
      title: '확정 취소',
      message: [
        `확정 버전 ${confirmed.version.versionNo}을(를) 취소하고 사업을 평가중 상태로 되돌립니다.`,
        '취소한 버전은 지워지지 않고 확정 이력에 남습니다. 다시 확정하면 다음 번호의 버전이 생깁니다.',
        '협상 진행 기록은 취소된 버전에 남고, 새 버전에는 옮겨지지 않습니다.',
      ].join('\n'),
      tone: 'danger',
      confirmLabel: '확정 취소',
      cancelLabel: '닫기',
      reason: { label: '취소 사유', placeholder: '확정을 취소하는 이유를 적어 주세요.' },
    })
    if (!ok) return
    await run(() => api.cancelConfirm(project.id, reason), { successMessage: '확정을 취소했습니다.' })
  }

  return (
    <div className="stack stack--lg">
      {isConfirmed ? (
        <Notice
          tone="success"
          title={`확정 버전 ${confirmed.version.versionNo}`}
          actions={
            <Button variant="danger" loading={pending} onClick={() => void cancelConfirm()}>
              확정 취소
            </Button>
          }
        >
          <dl className="results-meta">
            <div>
              <dt>확정자</dt>
              <dd>{userName(confirmed.version.confirmedBy) ?? `사용자 #${confirmed.version.confirmedBy}`}</dd>
            </div>
            <div>
              <dt>확정 시각</dt>
              <dd>{formatDateTime(confirmed.version.confirmedAt)}</dd>
            </div>
            <div>
              <dt>집계 위원</dt>
              <dd>{confirmed.version.evaluatorCount}명</dd>
            </div>
          </dl>
          <div className="text-sm text-muted">
            확정할 때 저장한 결과입니다. 다시 계산하지 않으므로 값이 달라지지 않습니다.
          </div>
        </Notice>
      ) : (
        <Notice tone="warning" title={`미확정 · ${submittedCount} / ${activeEvaluatorCount}명 제출`}>
          최종제출된 평가만으로 지금 계산한 미리보기입니다. 작성 중이거나 재평가 중인 평가는 들어 있지 않습니다.
          {submittedCount < activeEvaluatorCount && ' 모든 평가위원이 제출하면 결과를 확정할 수 있습니다.'}
        </Notice>
      )}

      {aggregate.notices.length > 0 && (
        <Notice tone="info" title="집계 안내">
          <ul>
            {aggregate.notices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>
        </Notice>
      )}

      <Card
        title="평가집계표"
        description={`집계에 들어간 평가위원 ${aggregate.evaluatorCount}명 · 최고·최저점 제외: ${LABELS.trimMode[trimMode]} · 소수점 ${decimalPlaces}자리 ${LABELS.roundingMode[settings.roundingMode]}`}
        actions={isConfirmed ? <Badge tone="success">확정</Badge> : <Badge tone="warning">미확정</Badge>}
      >
        <div className="stack">
          <TallyTable
            vendors={aggregate.vendors}
            qualMax={aggregate.qualMax}
            quantMax={aggregate.quantMax}
            techMax={aggregate.techMax}
            decimalPlaces={decimalPlaces}
            trimMode={trimMode}
            canOpen={(projectEvaluatorId, projectVendorId) => evaluationIds.has(`${projectEvaluatorId}:${projectVendorId}`)}
            onOpen={(projectEvaluatorId, projectVendorId) =>
              setSheetId(evaluationIds.get(`${projectEvaluatorId}:${projectVendorId}`) ?? null)
            }
          />
          <details
            className="results-details"
            open={averagesOpen}
            onToggle={(e) => setAveragesOpen(e.currentTarget.open)}
          >
            <summary>항목별 평균{trimMode === 'CRITERION' ? '과 제외 내역' : ''}</summary>
            {averagesOpen &&
              (criteria ? (
                <CriterionAveragesTable vendors={aggregate.vendors} criteria={criteria} decimalPlaces={decimalPlaces} />
              ) : criteriaQuery.error ? (
                <Notice tone="danger" title="평가항목을 불러오지 못했습니다.">
                  {criteriaQuery.error.message}
                </Notice>
              ) : (
                <Spinner block />
              ))}
          </details>
        </div>
      </Card>

      <Card
        title="종합점수와 순위"
        description={
          threshold === null
            ? '협상적격 기준이 정해져 있지 않아 모든 업체가 협상적격입니다.'
            : `협상적격 기준: 기술점수가 기술 배점 ${formatNumber(aggregate.techMax)}점의 ${formatNumber(settings.negotiationThresholdRate)}%(${formatNumber(threshold)}점) 이상 · 동점 기준: ${LABELS.tieBreakRule[settings.tieBreakRule]}`
        }
        actions={isConfirmed ? <Badge tone="success">확정</Badge> : <Badge tone="warning">미확정</Badge>}
      >
        <RankingTable
          vendors={aggregate.vendors}
          items={isConfirmed ? confirmed.items : undefined}
          provisional={!isConfirmed}
          decimalPlaces={decimalPlaces}
          techMax={aggregate.techMax}
          priceMax={aggregate.priceMax}
        />
      </Card>

      <ConfirmCard view={view} />

      <NegotiationCard items={isConfirmed ? confirmed.items : null} decimalPlaces={decimalPlaces} />

      <VersionHistoryCard versions={view.versions} userName={userName} />

      <EvaluationSheetModal evaluationId={sheetId} onClose={() => setSheetId(null)} />
    </div>
  )
}
