/** 사용 예: <MoneyInput value={estimatedPrice} onChange={setEstimatedPrice} /> — 천 단위 쉼표, "원", 한글 읽기(4억 5,000만 원)를 보여준다. */
import { useId, useLayoutEffect, useRef } from 'react'
import type { InputHTMLAttributes } from 'react'
import { cx } from './cx'
import { useControlProps } from './fieldContext'
import { formatMoneyKorean } from './format'

export interface MoneyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'ref'> {
  /** 원 단위 정수. 비어 있으면 null */
  value: number | null
  onChange: (value: number | null) => void
  /** 한글 읽기를 입력란 아래에 보여준다. 기본 true */
  showReading?: boolean
  invalid?: boolean
}

/** 숫자 15자리까지만 받는다(정수를 정확히 다룰 수 있는 범위). */
const MAX_DIGITS = 15

function formatDigits(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return ''
  return String(Math.trunc(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function countDigits(text: string): number {
  return text.replace(/\D/g, '').length
}

export function MoneyInput({ value, onChange, showReading = true, invalid, className, ...rest }: MoneyInputProps) {
  const readingId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  /** 쉼표를 다시 넣은 뒤 커서를 되돌릴 자리(커서 앞의 숫자 개수) */
  const pendingCaret = useRef<number | null>(null)

  const text = formatDigits(value)
  const reading = showReading ? formatMoneyKorean(value) : ''
  const control = useControlProps({
    ...rest,
    invalid,
    'aria-describedby': [rest['aria-describedby'], showReading ? readingId : null].filter(Boolean).join(' ') || undefined,
  })

  useLayoutEffect(() => {
    const digitsBefore = pendingCaret.current
    const input = inputRef.current
    if (digitsBefore === null || !input) return
    pendingCaret.current = null
    let position = 0
    let seen = 0
    while (position < text.length && seen < digitsBefore) {
      if (/\d/.test(text[position])) seen += 1
      position += 1
    }
    if (document.activeElement === input) input.setSelectionRange(position, position)
  })

  return (
    <div>
      <span className="ui-input-group">
        <input
          {...rest}
          {...control}
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className={cx('ui-input', 'ui-input--number', className)}
          value={text}
          onChange={(e) => {
            const raw = e.target.value
            const caret = e.target.selectionStart ?? raw.length
            const digits = raw.replace(/\D/g, '').slice(0, MAX_DIGITS)
            pendingCaret.current = Math.min(countDigits(raw.slice(0, caret)), digits.length)
            onChange(digits === '' ? null : Number(digits))
          }}
        />
        <span className="ui-input-group__suffix" aria-hidden="true">
          원
        </span>
      </span>
      {showReading && (
        <div id={readingId} className="ui-money__reading">
          {reading}
        </div>
      )}
    </div>
  )
}
