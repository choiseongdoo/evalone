/** 사용 예: <Stepper label="평가 단계" current="evaluate" steps={[{ key: 'pledge', label: '서약', to: 'pledge' }, { key: 'guide', label: '안내·제안서', to: 'guide' }, { key: 'evaluate', label: '평가' }]} /> */
import { Link } from 'react-router'
import { cx } from './cx'

export type StepState = 'done' | 'current' | 'todo'

export interface StepItem {
  key: string
  label: string
  /** 주면 그 단계로 가는 링크가 된다. 아직 갈 수 없는 단계는 주지 않는다. */
  to?: string
  /** 기본은 current 앞이면 done, 뒤면 todo. 직접 정하려면 준다. */
  state?: StepState
}

export interface StepperProps {
  /** 표시줄의 이름(화면낭독기용). 예: "평가 단계" */
  label: string
  steps: StepItem[]
  /** 지금 단계의 key */
  current: string
  className?: string
}

const STATE_TEXT: Record<StepState, string> = { done: '완료', current: '지금 단계', todo: '남은 단계' }

/** 단계 표시줄. 지금 어디인지, 다음에 무엇을 하는지 보여준다. */
export function Stepper({ label, steps, current, className }: StepperProps) {
  const currentIndex = steps.findIndex((step) => step.key === current)
  return (
    <nav aria-label={label}>
      <ol className={cx('ui-stepper', className)}>
        {steps.map((step, index) => {
          const state: StepState =
            step.state ?? (index === currentIndex ? 'current' : currentIndex >= 0 && index < currentIndex ? 'done' : 'todo')
          const content = (
            <>
              <span className="ui-stepper__number" aria-hidden="true">
                {state === 'done' ? '✓' : index + 1}
              </span>
              <span>{step.label}</span>
              <span className="visually-hidden"> ({STATE_TEXT[state]})</span>
            </>
          )
          return (
            <li
              key={step.key}
              className={cx('ui-stepper__step', `ui-stepper__step--${state}`)}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              {step.to !== undefined && state !== 'current' ? (
                <Link to={step.to} className="ui-stepper__link">
                  {content}
                </Link>
              ) : (
                <span className="ui-stepper__link">{content}</span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
