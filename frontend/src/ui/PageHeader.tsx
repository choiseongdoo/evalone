/** 사용 예: <PageHeader title="평가사업" description="사업을 검색하고 상태별로 봅니다." actions={<ButtonLink to="new" variant="primary">새 사업 등록</ButtonLink>} /> */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { cx } from './cx'

export interface PageHeaderProps {
  title: ReactNode
  /** 제목 옆에 붙는 배지 등 */
  badge?: ReactNode
  description?: ReactNode
  /** 오른쪽 버튼들 */
  actions?: ReactNode
  /** 제목 위의 "돌아가기" 링크 */
  back?: { to: string; label: string }
  className?: string
}

/** 화면 제목(h1). 한 화면에 한 번 쓴다. */
export function PageHeader({ title, badge, description, actions, back, className }: PageHeaderProps) {
  return (
    <header className={cx('ui-page-header', className)}>
      <div>
        {back && (
          <Link to={back.to} className="ui-page-header__back">
            ‹ {back.label}
          </Link>
        )}
        <div className="ui-page-header__title">
          <h1>{title}</h1>
          {badge}
        </div>
        {description !== undefined && <p className="ui-page-header__description">{description}</p>}
      </div>
      {actions !== undefined && <div className="ui-page-header__actions">{actions}</div>}
    </header>
  )
}
