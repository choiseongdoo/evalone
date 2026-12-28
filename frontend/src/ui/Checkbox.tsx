/** 사용 예: <Checkbox checked={agreed} onChange={setAgreed}>최종제출 후에는 점수를 고칠 수 없음을 확인했습니다.</Checkbox> */
import type { InputHTMLAttributes, ReactNode, Ref } from 'react'
import { cx } from './cx'

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'checked' | 'onChange' | 'type' | 'children'> {
  checked: boolean
  onChange: (checked: boolean) => void
  /** 체크박스 옆의 문구 */
  children: ReactNode
  /** 문구 아래의 작은 설명 */
  hint?: ReactNode
  ref?: Ref<HTMLInputElement>
}

export function Checkbox({ checked, onChange, children, hint, disabled, className, ...rest }: CheckboxProps) {
  return (
    <label className={cx('ui-checkbox', disabled && 'ui-checkbox--disabled', className)}>
      <input
        {...rest}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {children}
        {hint !== undefined && <span className="ui-checkbox__hint">{hint}</span>}
      </span>
    </label>
  )
}
