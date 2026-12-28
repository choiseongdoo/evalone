import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Field } from './Field'
import { MoneyInput } from './MoneyInput'

afterEach(cleanup)

function Harness({ initial = null, onChange }: { initial?: number | null; onChange?: (v: number | null) => void }) {
  const [value, setValue] = useState<number | null>(initial)
  return (
    <Field label="추정가격" hint="부가가치세 포함">
      <MoneyInput
        value={value}
        onChange={(v) => {
          setValue(v)
          onChange?.(v)
        }}
      />
    </Field>
  )
}

describe('MoneyInput', () => {
  it('천 단위 쉼표와 한글 읽기를 보여준다', () => {
    render(<Harness initial={450000000} />)
    const input = screen.getByRole('textbox', { name: '추정가격' })
    expect(input).toHaveValue('450,000,000')
    expect(screen.getByText('4억 5,000만 원')).toBeInTheDocument()
    expect(screen.getByText('원')).toBeInTheDocument()
  })

  it('입력하면 숫자로 바꿔 onChange에 넘기고 쉼표를 다시 넣는다', async () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    const input = screen.getByRole('textbox', { name: '추정가격' })
    await userEvent.type(input, '100000000')
    expect(input).toHaveValue('100,000,000')
    expect(onChange).toHaveBeenLastCalledWith(100000000)
    expect(screen.getByText('1억 원')).toBeInTheDocument()
  })

  it('숫자가 아닌 글자는 버린다', async () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    const input = screen.getByRole('textbox', { name: '추정가격' })
    await userEvent.type(input, '12a,3원4-5.6')
    expect(input).toHaveValue('123,456')
    expect(onChange).toHaveBeenLastCalledWith(123456)
  })

  it('모두 지우면 null을 넘긴다', async () => {
    const onChange = vi.fn()
    render(<Harness initial={5000} onChange={onChange} />)
    const input = screen.getByRole('textbox', { name: '추정가격' })
    await userEvent.clear(input)
    expect(input).toHaveValue('')
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it('가운데를 고쳐도 커서가 끝으로 튀지 않는다', async () => {
    render(<Harness initial={1234567} />)
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: '추정가격' })
    // "1,234,567"에서 "1,2" 뒤(숫자 2개 뒤)에 9를 넣는다 → "12,934,567"
    await userEvent.type(input, '9', { initialSelectionStart: 3, initialSelectionEnd: 3 })
    expect(input).toHaveValue('12,934,567')
    expect(input.selectionStart).toBe(4)
  })

  it('한글 읽기와 Field의 도움말이 입력란 설명으로 연결된다', () => {
    render(<Harness initial={5000} />)
    const input = screen.getByRole('textbox', { name: '추정가격' })
    expect(input).toHaveAccessibleDescription('5,000원 부가가치세 포함')
  })
})
