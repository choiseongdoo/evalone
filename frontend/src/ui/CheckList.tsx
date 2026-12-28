/** 사용 예: <CheckList items={checks} onGo={(item) => navigate(`../${item.target?.tab}`)} goLabel="해당 탭으로 가기" /> */
import type { CheckItem } from '../api/contract'
import { Button } from './Button'
import { cx } from './cx'

export interface CheckListProps {
  /** 개시 전 점검, 확정 전 점검, 최종제출 점검의 결과 */
  items: CheckItem[]
  /** 통과하지 못한 항목만 보여준다. 기본 false(통과한 항목도 함께 보여준다) */
  failedOnly?: boolean
  /** 주면, 통과하지 못했고 target이 있는 항목에 "가기" 버튼이 붙는다 */
  onGo?: (item: CheckItem) => void
  /** 가기 버튼 문구. 기본 "해당 위치로 가기" */
  goLabel?: string
  className?: string
}

export function CheckList({ items, failedOnly = false, onGo, goLabel = '해당 위치로 가기', className }: CheckListProps) {
  const visible = failedOnly ? items.filter((item) => !item.ok) : items
  if (visible.length === 0) return null
  return (
    <ul className={cx('ui-checklist', className)}>
      {visible.map((item) => (
        <li key={item.key} className={cx('ui-checklist__item', item.ok ? 'ui-checklist__item--ok' : 'ui-checklist__item--fail')}>
          <span className="ui-checklist__icon" aria-hidden="true">
            {item.ok ? '✓' : '!'}
          </span>
          <span className="visually-hidden">{item.ok ? '통과:' : '확인 필요:'}</span>
          <span className="ui-checklist__message">{item.message}</span>
          {!item.ok && item.target && onGo && (
            <Button size="sm" onClick={() => onGo(item)}>
              {goLabel}
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}
