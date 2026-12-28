/** 없는 주소로 들어왔을 때 보여주는 화면 */
import { ButtonLink } from '../ui/Button'
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'

export function NotFoundPage() {
  return (
    <div className="app-not-found">
      <Card>
        <EmptyState
          title="화면을 찾을 수 없습니다."
          description="주소가 잘못되었거나 없어진 화면입니다."
          action={
            <ButtonLink to="/" variant="primary">
              첫 화면으로 가기
            </ButtonLink>
          }
        />
      </Card>
    </div>
  )
}
