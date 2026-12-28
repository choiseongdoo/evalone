/** 사용 예: <Spinner block label="불러오는 중입니다" /> */
import { cx } from './cx'

export interface SpinnerProps {
  /** 화면낭독기와 화면에 보이는 문구. 기본 "불러오는 중입니다" */
  label?: string
  /** 문구를 화면에서 숨긴다 */
  labelHidden?: boolean
  /** 한 줄을 차지하고 가운데에 둔다(화면이나 카드 전체를 불러올 때) */
  block?: boolean
  className?: string
}

export function Spinner({ label = '불러오는 중입니다', labelHidden = false, block = false, className }: SpinnerProps) {
  return (
    <span className={cx('ui-spinner', block && 'ui-spinner--block', className)} role="status">
      <span className="ui-spinner__ring" aria-hidden="true" />
      <span className={labelHidden ? 'visually-hidden' : undefined}>{label}</span>
    </span>
  )
}
