import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { BUILTIN_PRICE_FORMULAS, validatePriceFormula } from '../../domain/priceFormula'
import type { PriceFormula } from '../../domain/types'
import { toFormulaDraft, toPriceFormula } from './formulaEditorModel'
import type { ExampleSettings } from './formulaEditorModel'
import { PriceFormulaEditor } from './PriceFormulaEditor'

afterEach(cleanup)

const BASE80 = BUILTIN_PRICE_FORMULAS[1].formula
const LOWEST = BUILTIN_PRICE_FORMULAS[0].formula

const EXAMPLE: ExampleSettings = {
  maxScore: 20,
  estimatedPrice: 100_000_000,
  budgetAmount: null,
  decimalPlaces: 4,
  roundingMode: 'ROUND',
}

function Harness({ initial, allowManual = true }: { initial: PriceFormula; allowManual?: boolean }) {
  const [draft, setDraft] = useState(() => toFormulaDraft(initial))
  return (
    <PriceFormulaEditor
      draft={draft}
      onChange={setDraft}
      issues={validatePriceFormula(toPriceFormula(draft))}
      allowManual={allowManual}
      exampleDefaults={EXAMPLE}
      exampleScope="project"
    />
  )
}

function input(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement
}

describe('가격 산식 편집기', () => {
  it('칸을 고르지 않았으면 마지막 구간의 수식 끝에 넣는다', async () => {
    const user = userEvent.setup()
    render(<Harness initial={LOWEST} />)
    expect(screen.getByText('1번째 구간의 수식', { selector: 'strong' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '+' }))
    await user.click(screen.getByRole('button', { name: '유효업체수' }))
    expect(input('1번째 구간의 수식').value).toBe('배점 × 최저입찰가격 ÷ 입찰가격 + 유효업체수')
  })

  it('마지막으로 커서가 있던 칸의 커서 위치에 넣고, 초점과 커서를 그 칸에 되돌린다', async () => {
    const user = userEvent.setup()
    render(<Harness initial={BASE80} />)
    const target = input('2번째 보조 값의 수식') // "기준가격 × 80%"
    await user.click(target)
    target.setSelectionRange(4, 4)
    fireEvent.select(target)
    await user.click(screen.getByRole('button', { name: '÷' }))
    await user.click(screen.getByRole('button', { name: '최대' }))
    expect(target.value).toBe('기준가격 ÷ 최대(, ) × 80%')
    expect(document.activeElement).toBe(target)
    expect(target.selectionStart).toBe('기준가격 ÷ 최대('.length)
    // 다른 칸은 그대로다
    expect(input('3번째 구간의 수식').value).toBe('배점 × 평가최저가 ÷ 입찰가격')
    expect(screen.getByText('2번째 보조 값의 수식', { selector: 'strong' })).toBeTruthy()
  })

  it('보조 값의 이름도 버튼으로 넣을 수 있다', async () => {
    const user = userEvent.setup()
    render(<Harness initial={BASE80} />)
    const target = input('1번째 구간의 조건')
    await user.clear(target)
    await user.click(screen.getByRole('button', { name: '입찰가격' }))
    await user.click(screen.getByRole('button', { name: '≤' }))
    await user.click(screen.getByRole('button', { name: '기준70' }))
    expect(target.value).toBe('입찰가격 <= 기준70')
  })

  it('입력할 때마다 검사해 오류를 해당 칸 아래에 보여주고, 해석을 함께 보여준다', async () => {
    const user = userEvent.setup()
    render(<Harness initial={LOWEST} />)
    const target = input('1번째 구간의 수식')
    const branch = target.closest('.crit-branch') as HTMLElement
    expect(within(branch).getByText('(배점 × 최저입찰가격) ÷ 입찰가격')).toBeTruthy()
    expect(within(branch).queryByRole('alert')).toBeNull()

    await user.clear(target)
    await user.type(target, '배점 × (최저입찰가 ÷ 입찰가격')
    expect(within(branch).getAllByRole('alert').length).toBeGreaterThan(0)

    await user.clear(target)
    await user.type(target, '배점 × 최저입찰가 ÷ 입찰가격')
    expect(within(branch).getByRole('alert').textContent).toContain('최저입찰가격')
  })

  it('예시 계산표가 문서 5.7의 검산 값과 같고, 예시 값을 고치면 다시 계산한다', async () => {
    const user = userEvent.setup()
    render(<Harness initial={BASE80} />)
    // 처음에는 추정가격의 100·90·80·75·65%
    expect(input('예시 입찰가격 1').value).toBe('100,000,000')
    expect(input('예시 입찰가격 5').value).toBe('65,000,000')
    for (const [label, price] of [
      ['예시 입찰가격 1', '95000000'],
      ['예시 입찰가격 2', '85000000'],
      ['예시 입찰가격 3', '75000000'],
    ]) {
      await user.clear(input(label))
      await user.type(input(label), price)
    }
    await user.click(screen.getByRole('button', { name: '예시 줄 5 삭제' }))
    await user.click(screen.getByRole('button', { name: '예시 줄 4 삭제' }))
    const table = screen.getByRole('table', { name: '예시 계산표' })
    expect(within(table).getByText('15.7895')).toBeTruthy()
    expect(within(table).getByText('17.6471')).toBeTruthy()
    expect(within(table).getByText('19.7500')).toBeTruthy()
    expect(within(table).getAllByText('3 그 밖의 경우')).toHaveLength(2)
  })

  it('구간을 추가하면 "그 밖의 경우" 위에 들어가고, "그 밖의 경우"는 지우거나 옮길 수 없다', async () => {
    const user = userEvent.setup()
    render(<Harness initial={LOWEST} />)
    await user.click(screen.getByRole('button', { name: '+ 구간' }))
    expect(input('1번째 구간의 조건').value).toBe('')
    expect(input('2번째 구간의 수식').value).toBe('배점 × 최저입찰가격 ÷ 입찰가격')
    expect(screen.queryByLabelText('2번째 구간의 조건')).toBeNull()
    expect(screen.queryByRole('button', { name: '2번째 구간 삭제' })).toBeNull()
    expect((screen.getByRole('button', { name: '1번째 구간을 아래로' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('직접 입력 방식에서는 사유만 받고, 사유가 비면 오류를 보여준다', async () => {
    const user = userEvent.setup()
    render(<Harness initial={LOWEST} />)
    await user.click(screen.getByRole('radio', { name: /직접 입력/ }))
    expect(screen.queryByLabelText('1번째 구간의 수식')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('사유가 비어 있습니다')
    await user.type(screen.getByRole('textbox', { name: /직접 입력하는 사유/ }), '외부 통보')
    expect(screen.queryByRole('alert')).toBeNull()
    // 방식을 되돌리면 적어 둔 수식이 남아 있다
    await user.click(screen.getByRole('radio', { name: /산식으로 계산/ }))
    expect(input('1번째 구간의 수식').value).toBe('배점 × 최저입찰가격 ÷ 입찰가격')
  })

  it('보관함용 편집기에는 방식 선택이 없다', () => {
    render(<Harness initial={LOWEST} allowManual={false} />)
    expect(screen.queryByRole('radio')).toBeNull()
  })
})
