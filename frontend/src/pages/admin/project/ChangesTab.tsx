/**
 * A-10 변경요청·이력: 이 사업의 변경 요청 목록, 관리자가 대신 요청 등록, 승인·반려(검토 의견),
 * 완료된 건의 변경 전·후 비교, 평가 초기화 기록, 가격 산식 변경 기록. 절차는 docs/02-process.md 2.5.
 */
import { useState } from 'react'
import { api } from '../../../api'
import { useProjectContext } from '../../../app'
import { ChangeRequestTable } from '../../../features/results/ChangeRequestTable'
import { EvaluationResetsCard } from '../../../features/results/EvaluationResetsCard'
import { NewChangeRequestModal } from '../../../features/results/NewChangeRequestModal'
import { PriceFormulaChangesCard } from '../../../features/results/PriceFormulaChangesCard'
import { ScoreChangeHistory } from '../../../features/results/ScoreChangeHistory'
import { useApiQuery } from '../../../hooks'
import { Button, Card, Notice, QueryView } from '../../../ui'

export default function ChangesTab() {
  const { summary } = useProjectContext()
  const { project } = summary
  const requests = useApiQuery(() => api.listChangeRequests({ projectId: project.id }), [project.id])
  const [creating, setCreating] = useState(false)

  const isOpen = project.status === 'OPEN'
  const lockedReason = '결과가 확정된 사업에서는 변경 요청을 등록할 수 없습니다. 집계·순위에서 확정을 먼저 취소하세요.'

  return (
    <div className="stack stack--lg">
      {project.status === 'CONFIRMED' && (
        <Notice tone="warning" title="결과가 확정된 사업입니다.">
          변경 요청은 조회와 반려만 할 수 있습니다. 요청을 승인하거나 새로 등록하려면 집계·순위에서 확정을 먼저 취소하세요.
        </Notice>
      )}

      <Card
        title="변경 요청"
        description="최종제출된 평가는 변경 요청이 승인되어야 고칠 수 있습니다. 요청 단위는 평가표 하나(위원 1명 × 업체 1곳)입니다."
        actions={
          <Button variant="primary" disabled={!isOpen} title={isOpen ? undefined : lockedReason} onClick={() => setCreating(true)}>
            변경 요청 등록
          </Button>
        }
      >
        <QueryView query={requests} loadingLabel="변경 요청을 불러오는 중입니다">
          {(items) => (
            <ChangeRequestTable items={items} empty="이 사업에는 변경 요청이 없습니다." />
          )}
        </QueryView>
      </Card>

      <Card
        title="점수 변경이력"
        description="재평가로 다시 제출된 평가의 항목별 변경 전·후 값입니다. 변경이력은 고치거나 지울 수 없습니다."
      >
        <QueryView query={requests}>
          {(items) => <ScoreChangeHistory items={items.filter((item) => item.request.status === 'COMPLETED')} />}
        </QueryView>
      </Card>

      <EvaluationResetsCard projectId={project.id} />

      <PriceFormulaChangesCard projectId={project.id} decimalPlaces={project.decimalPlaces} />

      {creating && requests.data !== undefined && (
        <NewChangeRequestModal projectId={project.id} requests={requests.data} onClose={() => setCreating(false)} />
      )}
    </div>
  )
}
