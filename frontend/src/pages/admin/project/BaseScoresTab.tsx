/**
 * A-07 정량·가격평가 (docs/03-screens.md 3.3).
 * 위쪽은 업체 × 정량항목 입력표, 아래쪽은 가격평가(입찰가격 입력과 가격점수).
 * 준비·평가중에는 입력할 수 있고, 확정 후에는 조회만 한다(docs/01-menu.md 1.2).
 */
import { api } from '../../../api'
import { useProjectContext } from '../../../app'
import { PriceScoresCard } from '../../../features/criteria/PriceScoresCard'
import { QuantScoresCard } from '../../../features/criteria/QuantScoresCard'
import { useApiQuery } from '../../../hooks'
import { Notice, QueryView } from '../../../ui'

export default function BaseScoresTab() {
  const { summary } = useProjectContext()
  const projectId = summary.project.id
  const baseScores = useApiQuery(() => api.getBaseScores(projectId), [projectId])

  return (
    <QueryView query={baseScores} loadingLabel="정량·가격평가를 불러오는 중입니다">
      {(view) => {
        const locked = view.project.status === 'CONFIRMED'
        return (
          <div className="stack stack--lg">
            {locked ? (
              <Notice tone="warning" title="입력 잠금">
                결과가 확정되어 정량점수와 입찰가격을 바꿀 수 없습니다. 바꾸려면 집계·순위에서 먼저 확정을 취소하세요.
              </Notice>
            ) : (
              <Notice tone="info">
                정량점수는 저장하면 평가위원의 평가표와 합계에 바로 나옵니다. 정량점수의 산정 근거와 입찰가격은 평가위원에게 보이지 않습니다. 구역마다 따로
                저장합니다.
              </Notice>
            )}
            <QuantScoresCard view={view} locked={locked} />
            <PriceScoresCard view={view} locked={locked} />
          </div>
        )
      }}
    </QueryView>
  )
}
