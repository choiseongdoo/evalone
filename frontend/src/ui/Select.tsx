/** 사용 예: <Select value={status} onChange={setStatus} options={[{ value: 'ALL', label: '전체' }, { value: 'OPEN', label: '평가중' }]} /> */
import type { Ref, SelectHTMLAttributes } from 'react'
import { cx } from './cx'
import { useControlProps } from './fieldContext'

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
}

export interface SelectProps<T extends string = string>
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'children'> {
  /** 아직 고르지 않았으면 ''. 숫자 id는 String(id)로 바꿔 쓴다. */
  value: T | ''
  onChange: (value: T) => void
  options: SelectOption<T>[]
  /** 값이 ''일 때 보이는 안내 문구(고를 수는 없다). 예: "선택하세요" */
  placeholder?: string
  invalid?: boolean
  ref?: Ref<HTMLSelectElement>
}

export function Select<T extends string = string>({
  value,
  onChange,
  options,
  placeholder,
  invalid,
  className,
  ...rest
}: SelectProps<T>) {
  const control = useControlProps({ ...rest, invalid })
  return (
    <select
      {...rest}
      {...control}
      className={cx('ui-select', className)}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {placeholder !== undefined && (
        <option value="" disabled>
          {placeholder}
        </option>
      )}
      {options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </option>
      ))}
    </select>
  )
}
