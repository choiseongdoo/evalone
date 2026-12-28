/** 사용 예: <NumberInput value={score} onChange={setScore} min={0} max={10} decimals={1} suffix="점" /> */
import { useState } from 'react'
import type { InputHTMLAttributes, Ref } from 'react'
import { cx } from './cx'
import { useControlProps } from './fieldContext'

export interface NumberInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> {
  /** 비어 있으면 null */
  value: number | null
  onChange: (value: number | null) => void
  /** 범위를 벗어나면 오류 표시만 한다. 값을 몰래 고치지 않는다. */
  min?: number
  max?: number
  /** 입력할 수 있는 소수 자릿수. 기본 2, 0이면 정수만 */
  decimals?: number
  /** 음수 입력 허용. 기본 false */
  allowNegative?: boolean
  /** 입력란 뒤에 붙는 단위. 예: "점", "%" */
  suffix?: string
  invalid?: boolean
  ref?: Ref<HTMLInputElement>
}

function sanitize(raw: string, decimals: number, allowNegative: boolean): string {
  let text = raw.replace(/[^\d.-]/g, '')
  const negative = allowNegative && text.startsWith('-')
  text = text.replace(/-/g, '')
  const dot = text.indexOf('.')
  if (dot >= 0) {
    const intPart = text.slice(0, dot)
    const fraction = text
      .slice(dot + 1)
      .replace(/\./g, '')
      .slice(0, decimals)
    text = decimals > 0 ? `${intPart}.${fraction}` : intPart
  }
  return `${negative ? '-' : ''}${text}`
}

function parse(text: string): number | null {
  if (text === '' || text === '-' || text === '.' || text === '-.') return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

function toText(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '' : String(value)
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  decimals = 2,
  allowNegative = false,
  suffix,
  invalid,
  className,
  ...rest
}: NumberInputProps) {
  // 입력 중인 글자("12." 같은 중간 상태)를 따로 들고 있다가, 바깥 값이 달라지면 맞춘다.
  const [text, setText] = useState(() => toText(value))
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) {
    setLastValue(value)
    if (parse(text) !== value) setText(toText(value))
  }

  const outOfRange = value !== null && ((min !== undefined && value < min) || (max !== undefined && value > max))
  const control = useControlProps({ ...rest, invalid: invalid === true || outOfRange })

  const input = (
    <input
      {...rest}
      {...control}
      type="text"
      inputMode={decimals > 0 ? 'decimal' : 'numeric'}
      autoComplete="off"
      className={cx('ui-input', 'ui-input--number', className)}
      value={text}
      onChange={(e) => {
        const next = sanitize(e.target.value, decimals, allowNegative)
        setText(next)
        const parsed = parse(next)
        if (parsed !== value) {
          setLastValue(parsed)
          onChange(parsed)
        }
      }}
      onBlur={(e) => {
        // "12." 처럼 끝나지 않은 입력을 정리한다.
        setText(toText(parse(text)))
        rest.onBlur?.(e)
      }}
    />
  )

  if (suffix === undefined) return input
  return (
    <span className="ui-input-group">
      {input}
      <span className="ui-input-group__suffix" aria-hidden="true">
        {suffix}
      </span>
    </span>
  )
}
