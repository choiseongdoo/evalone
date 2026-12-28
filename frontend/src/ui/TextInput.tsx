/** 사용 예: <TextInput value={name} onChange={setName} placeholder="사업명" maxLength={100} /> */
import type { InputHTMLAttributes, Ref } from 'react'
import { cx } from './cx'
import { useControlProps } from './fieldContext'

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string
  /** 바뀐 문자열을 그대로 받는다(이벤트가 아니다) */
  onChange: (value: string) => void
  /** Field 밖에서 오류 표시가 필요할 때 */
  invalid?: boolean
  /** 고정폭 글꼴(산식 입력란 등) */
  mono?: boolean
  ref?: Ref<HTMLInputElement>
}

export function TextInput({ value, onChange, invalid, mono = false, className, type = 'text', ...rest }: TextInputProps) {
  const control = useControlProps({ ...rest, invalid })
  return (
    <input
      {...rest}
      {...control}
      type={type}
      className={cx('ui-input', mono && 'ui-input--mono', className)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}
