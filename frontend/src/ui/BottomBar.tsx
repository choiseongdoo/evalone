/** 사용 예: <BottomBar info="입력 9 / 15 항목 · 14:32 자동 저장됨"><Button variant="primary" size="lg" onClick={next}>다음 업체</Button></BottomBar> */
import type { ReactNode } from 'react'
import { cx } from './cx'

export interface BottomBarProps {
  /** 왼쪽의 진행 상황 문구 */
  info?: ReactNode
  /** warning, danger: 저장 실패처럼 주의가 필요할 때 막대 색을 바꾼다 */
  tone?: 'default' | 'warning' | 'danger'
  className?: string
  /** 오른쪽 버튼. 가장 중요한 버튼 하나만 primary로 둔다. */
  children?: ReactNode
}

/** 화면 아래에 붙어 있는 막대. 평가위원 화면에서 진행 상황과 다음 단계 버튼을 둔다. 화면 내용의 맨 끝에 둔다. */
export function BottomBar({ info, tone = 'default', className, children }: BottomBarProps) {
  return (
    <div className={cx('ui-bottom-bar', tone !== 'default' && `ui-bottom-bar--${tone}`, className)}>
      <div className="ui-bottom-bar__info" aria-live="polite">
        {info}
      </div>
      <div className="ui-bottom-bar__actions">{children}</div>
    </div>
  )
}
