/** 제출 현황 막대. 사용 예: <SubmitBar submitted={4} total={7} /> */
import { cx } from '../../ui'
import './results.css'

export interface SubmitBarProps {
  /** 최종제출한 위원 수 */
  submitted: number
  /** 제외되지 않은 위원 수 */
  total: number
  /** 막대 위 문구를 숨긴다(옆에 따로 적을 때) */
  labelHidden?: boolean
}

export function SubmitBar({ submitted, total, labelHidden = false }: SubmitBarProps) {
  const percent = total > 0 ? Math.min(100, Math.round((submitted / total) * 100)) : 0
  const done = total > 0 && submitted >= total
  const text = `제출 ${submitted} / ${total}명`
  return (
    <div className="results-bar">
      {!labelHidden && (
        <div className="results-bar__label">
          <span>{text}</span>
          <span className="text-muted">{percent}%</span>
        </div>
      )}
      <div
        className="results-bar__track"
        role="progressbar"
        aria-label="최종제출 현황"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={Math.min(submitted, total)}
        aria-valuetext={text}
      >
        <div className={cx('results-bar__fill', done && 'results-bar__fill--done')} style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}
