/** 사용 예: <EmptyState title="등록된 사업이 없습니다" description="새 사업을 등록해 평가를 준비하세요." action={<ButtonLink to="new" variant="primary">새 사업 등록</ButtonLink>} /> */
import type { ReactNode } from 'react'
import { cx } from './cx'

export interface EmptyStateProps {
  title: ReactNode
  description?: ReactNode
  /** 다음에 할 일 버튼 */
  action?: ReactNode
  className?: string
}

export function EmptyState({ title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cx('ui-empty', className)}>
      <div className="ui-empty__title">{title}</div>
      {description !== undefined && <div>{description}</div>}
      {action !== undefined && <div className="ui-empty__action">{action}</div>}
    </div>
  )
}
