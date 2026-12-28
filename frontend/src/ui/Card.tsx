/** 사용 예: <Card title="평가등급" description="배점 대비 비율" actions={<Button>추가</Button>}>...</Card> */
import type { ReactNode } from 'react'
import { cx } from './cx'

export interface CardProps {
  title?: ReactNode
  description?: ReactNode
  /** 제목 오른쪽에 두는 버튼들 */
  actions?: ReactNode
  footer?: ReactNode
  /** 안쪽 여백을 없앤다(표를 카드에 꽉 채울 때) */
  flush?: boolean
  /** 제목의 수준. 기본 h2. 화면 제목으로 쓸 때만 1 */
  headingLevel?: 1 | 2 | 3 | 4
  className?: string
  children?: ReactNode
}

export function Card({
  title,
  description,
  actions,
  footer,
  flush = false,
  headingLevel = 2,
  className,
  children,
}: CardProps) {
  const Heading = `h${headingLevel}` as 'h1' | 'h2' | 'h3' | 'h4'
  const hasHeader = title !== undefined || actions !== undefined
  return (
    <section className={cx('ui-card', flush && 'ui-card--flush', className)}>
      {hasHeader && (
        <div className="ui-card__header">
          <div>
            {title !== undefined && <Heading className="ui-card__title">{title}</Heading>}
            {description !== undefined && <p className="ui-card__description">{description}</p>}
          </div>
          {actions !== undefined && <div className="ui-card__actions">{actions}</div>}
        </div>
      )}
      <div className="ui-card__body">{children}</div>
      {footer !== undefined && <div className="ui-card__footer">{footer}</div>}
    </section>
  )
}
