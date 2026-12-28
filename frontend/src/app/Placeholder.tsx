/** 아직 만들지 않은 화면의 자리 표시자. 사용 예: <Placeholder screenId="A-05" title="참가업체·제안서" /> */
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'

export function Placeholder({ screenId, title }: { screenId: string; title: string }) {
  return (
    <Card>
      <EmptyState title={`${title} 화면은 준비 중입니다.`} description={`화면 ID ${screenId}`} />
    </Card>
  )
}
