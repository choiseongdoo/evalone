/** A-15 변경요청 승인: 전체 사업의 승인 대기 요청을 모아 승인·반려한다. */
import { api } from '../../api'
import { ChangeRequestTable } from '../../features/results/ChangeRequestTable'
import { useApiQuery } from '../../hooks'
import { Badge, Card, PageHeader, QueryView } from '../../ui'

export default function ChangeRequestsPage() {
  const requests = useApiQuery(() => api.listChangeRequests({ status: 'REQUESTED' }), [])
  const count = requests.data?.length

  return (
    <div className="stack">
      <PageHeader
        title="변경요청 승인"
        badge={count !== undefined && count > 0 ? <Badge tone="warning">승인 대기 {count}건</Badge> : undefined}
        description="전체 사업에서 승인을 기다리는 재평가·점수 변경 요청입니다. 처리가 끝난 요청과 변경이력은 각 사업의 변경요청·이력 탭에서 볼 수 있습니다."
      />
      <Card
        title="승인 대기 목록"
        description="승인과 반려에는 검토 의견이 필요합니다. 관리자가 직접 등록한 요청은 다른 관리자가 처리해야 합니다."
      >
        <QueryView query={requests} loadingLabel="승인 대기 목록을 불러오는 중입니다">
          {(items) => (
            // 오래 기다린 요청부터 처리하도록 요청 순으로 보여준다.
            <ChangeRequestTable
              items={[...items].sort(
                (a, b) => a.request.requestedAt.localeCompare(b.request.requestedAt) || a.request.id - b.request.id,
              )}
              showProject
              empty="승인을 기다리는 변경 요청이 없습니다."
            />
          )}
        </QueryView>
      </Card>
    </div>
  )
}
