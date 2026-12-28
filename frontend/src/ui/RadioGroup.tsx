/** 사용 예: <RadioGroup label="입력 방식" value={method} onChange={setMethod} options={[{ value: 'GRADE', label: '등급 선택' }, { value: 'DIRECT', label: '점수 직접 입력' }]} /> */
import { useContext, useId } from 'react'
import type { ReactNode } from 'react'
import { cx } from './cx'
import { FieldContext } from './fieldContext'

export interface RadioOption<T extends string = string> {
  value: T
  label: ReactNode
  /** 라벨 아래의 작은 설명 */
  description?: ReactNode
  disabled?: boolean
}

export interface RadioGroupProps<T extends string = string> {
  /** 아직 고르지 않았으면 null */
  value: T | null
  onChange: (value: T) => void
  options: RadioOption<T>[]
  /** 묶음의 이름. Field 안에 두면 Field의 라벨을 쓰므로 생략한다. */
  label?: ReactNode
  /** label을 화면에서 숨긴다(화면낭독기에는 읽힌다) */
  labelHidden?: boolean
  /** default: 동그란 라디오. button: 크게 누르는 버튼 모양(등급 선택 등) */
  variant?: 'default' | 'button'
  direction?: 'row' | 'column'
  disabled?: boolean
  className?: string
}

export function RadioGroup<T extends string = string>({
  value,
  onChange,
  options,
  label,
  labelHidden = false,
  variant = 'default',
  direction = 'row',
  disabled = false,
  className,
}: RadioGroupProps<T>) {
  const name = useId()
  const field = useContext(FieldContext)
  const labelledBy = label === undefined ? field?.labelId : undefined
  return (
    <fieldset
      id={label === undefined ? field?.id : undefined}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      aria-required={field?.required || undefined}
      className={cx(
        'ui-radio-group',
        variant === 'button' && 'ui-radio-group--button',
        direction === 'column' && 'ui-radio-group--column',
        className,
      )}
      disabled={disabled}
    >
      {label !== undefined && (
        <legend className={cx('ui-radio-group__legend', labelHidden && 'visually-hidden')}>{label}</legend>
      )}
      {options.map((option) => {
        const optionDisabled = disabled || option.disabled === true
        return (
          <label key={option.value} className={cx('ui-radio', optionDisabled && 'ui-radio--disabled')}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={optionDisabled}
              onChange={() => onChange(option.value)}
            />
            <span>
              {option.label}
              {option.description !== undefined && (
                <span className="ui-radio__description">{option.description}</span>
              )}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}
