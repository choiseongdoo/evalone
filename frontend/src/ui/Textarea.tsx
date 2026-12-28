/** 사용 예: <Textarea value={comment} onChange={setComment} rows={4} maxLength={1000} /> */
import type { Ref, TextareaHTMLAttributes } from 'react'
import { cx } from './cx'
import { useControlProps } from './fieldContext'

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
  value: string
  onChange: (value: string) => void
  invalid?: boolean
  /** maxLength가 있을 때 "입력 글자 수 / 최대"를 보여준다. 기본 true */
  showCount?: boolean
  ref?: Ref<HTMLTextAreaElement>
}

export function Textarea({
  value,
  onChange,
  invalid,
  showCount = true,
  rows = 3,
  className,
  maxLength,
  ...rest
}: TextareaProps) {
  const control = useControlProps({ ...rest, invalid })
  return (
    <div>
      <textarea
        {...rest}
        {...control}
        rows={rows}
        maxLength={maxLength}
        className={cx('ui-textarea', className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {maxLength !== undefined && showCount && (
        <div className="ui-textarea__count" aria-hidden="true">
          {value.length} / {maxLength}
        </div>
      )}
    </div>
  )
}
