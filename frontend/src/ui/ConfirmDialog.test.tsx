import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, ConfirmProvider, useConfirm } from './ConfirmDialog'
import type { ConfirmOptions, ConfirmResult } from './ConfirmDialog'

afterEach(cleanup)

/** useConfirm을 불러 결과를 화면에 적는 시험용 컴포넌트 */
function Harness({ options, onResult }: { options: ConfirmOptions; onResult?: (r: ConfirmResult) => void }) {
  const confirm = useConfirm()
  const [result, setResult] = useState<ConfirmResult | null>(null)
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          void confirm(options).then((r) => {
            setResult(r)
            onResult?.(r)
          })
        }}
      >
        열기
      </button>
      <output data-testid="result">{result ? JSON.stringify(result) : ''}</output>
    </div>
  )
}

function renderHarness(options: ConfirmOptions, onResult?: (r: ConfirmResult) => void) {
  return render(
    <ConfirmProvider>
      <Harness options={options} onResult={onResult} />
    </ConfirmProvider>,
  )
}

describe('useConfirm', () => {
  it('확인을 누르면 confirmed: true로 끝나고 창이 닫힌다', async () => {
    renderHarness({ title: '최종제출', message: '제출하면 수정할 수 없습니다. 제출하시겠습니까?', confirmLabel: '최종제출' })
    await userEvent.click(screen.getByRole('button', { name: '열기' }))

    const dialog = screen.getByRole('dialog', { name: '최종제출' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveTextContent('제출하면 수정할 수 없습니다.')

    await userEvent.click(screen.getByRole('button', { name: '최종제출' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('result')).toHaveTextContent('{"confirmed":true,"reason":""}')
  })

  it('취소를 누르면 confirmed: false로 끝난다', async () => {
    renderHarness({ title: '삭제', tone: 'danger' })
    await userEvent.click(screen.getByRole('button', { name: '열기' }))
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('result')).toHaveTextContent('{"confirmed":false,"reason":""}')
  })

  it('Esc를 누르면 취소로 끝나고, 열기 전의 버튼으로 초점이 돌아간다', async () => {
    renderHarness({ title: '확정 취소' })
    const opener = screen.getByRole('button', { name: '열기' })
    await userEvent.click(opener)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('result')).toHaveTextContent('"confirmed":false')
    expect(opener).toHaveFocus()
  })

  it('사유가 필수면 비워 둔 채로는 확인되지 않고 오류를 보여준다', async () => {
    const onResult = vi.fn()
    renderHarness({ title: '업체 제외', tone: 'danger', confirmLabel: '제외', reason: true }, onResult)
    await userEvent.click(screen.getByRole('button', { name: '열기' }))

    const reason = screen.getByRole('textbox', { name: /사유/ })
    expect(reason).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: '제외' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('사유를 입력해 주세요.')
    expect(reason).toHaveAttribute('aria-invalid', 'true')
    expect(onResult).not.toHaveBeenCalled()

    // 공백만 넣어도 통과하지 않는다.
    await userEvent.type(reason, '   ')
    await userEvent.click(screen.getByRole('button', { name: '제외' }))
    expect(onResult).not.toHaveBeenCalled()

    await userEvent.type(reason, '입찰 포기서 제출 ')
    await userEvent.click(screen.getByRole('button', { name: '제외' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onResult).toHaveBeenCalledWith({ confirmed: true, reason: '입찰 포기서 제출' })
  })

  it('사유가 선택이면 비워 둔 채 확인할 수 있고, 입력란 이름을 바꿀 수 있다', async () => {
    const onResult = vi.fn()
    renderHarness({ title: '승인', reason: { label: '검토 의견', required: false } }, onResult)
    await userEvent.click(screen.getByRole('button', { name: '열기' }))
    expect(screen.getByRole('textbox', { name: '검토 의견' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '확인' }))
    expect(onResult).toHaveBeenCalledWith({ confirmed: true, reason: '' })
  })

  it('Tab으로 초점이 창 밖으로 나가지 않는다', async () => {
    renderHarness({ title: '확인 창' })
    await userEvent.click(screen.getByRole('button', { name: '열기' }))
    const dialog = screen.getByRole('dialog')
    for (let i = 0; i < 6; i += 1) {
      await userEvent.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }
  })

  it('Provider 밖에서 쓰면 알기 쉬운 오류를 낸다', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Harness options={{ title: 'x' }} />)).toThrow(/UiProviders/)
    spy.mockRestore()
  })
})

describe('ConfirmDialog', () => {
  it('open이 false면 아무것도 그리지 않는다', () => {
    render(<ConfirmDialog open={false} options={{ title: '숨김' }} onResult={() => {}} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
