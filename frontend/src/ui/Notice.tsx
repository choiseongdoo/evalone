/** 사용 예: <Notice tone="warning" title="평가기준 잠금">평가가 시작되어 평가기준을 바꿀 수 없습니다.</Notice> */
import type { ReactNode } from 'react'
import { cx } from './cx'

export interface NoticeProps {
  /** info(기본): 안내, success: 완료, warning: 주의·잠금 사유, danger: 오류, neutral: 덜 중요한 참고 */
  tone?: 'info' | 'success' | 'warning' | 'danger' | 'neutral'
  title?: ReactNode
  /** 오른쪽에 두는 버튼이나 링크 */
  actions?: ReactNode
  className?: string
  children?: ReactNode
}

/** 화면 안에 계속 보이는 안내문. 잠긴 이유, 다음에 할 일, 오류를 알릴 때 쓴다. */
export function Notice({ tone = 'info', title, actions, className, children }: NoticeProps) {
  return (
    <div
      className={cx('ui-notice', tone !== 'info' && `ui-notice--${tone}`, className)}
      role={tone === 'danger' ? 'alert' : undefined}
    >
      <div className="ui-notice__body">
        {title !== undefined && <div className="ui-notice__title">{title}</div>}
        {children}
      </div>
      {actions !== undefined && <div className="ui-notice__actions">{actions}</div>}
    </div>
  )
}
