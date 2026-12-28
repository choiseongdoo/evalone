import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Modal } from './Modal'

afterEach(cleanup)

/** 창 위에 창이 하나 더 뜨는 화면 */
function Nested({ onOuterClose }: { onOuterClose: () => void }) {
  const [inner, setInner] = useState(false)
  return (
    <>
      <Modal open title="아래 창" onClose={onOuterClose}>
        <button type="button" onClick={() => setInner(true)}>
          위 창 열기
        </button>
      </Modal>
      <Modal open={inner} title="위 창" onClose={() => setInner(false)}>
        내용
      </Modal>
    </>
  )
}

/** 누르고 있던 버튼이 비활성이 되는 것처럼 초점이 창 밖(body)으로 빠진 상태 */
function loseFocus() {
  act(() => (document.activeElement as HTMLElement).blur())
  expect(document.body).toHaveFocus()
}

describe('Modal의 Esc', () => {
  it('초점이 창 밖으로 빠져 있어도 Esc로 닫힌다', async () => {
    const onClose = vi.fn()
    render(
      <Modal open title="제안서" onClose={onClose}>
        내용
      </Modal>,
    )
    loseFocus()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('창이 겹쳐 있으면 초점이 어디에 있든 위 창만 닫힌다', async () => {
    const user = userEvent.setup()
    const onOuterClose = vi.fn()
    render(<Nested onOuterClose={onOuterClose} />)
    await user.click(screen.getByRole('button', { name: '위 창 열기' }))
    expect(screen.getByRole('dialog', { name: '위 창' })).toBeInTheDocument()
    loseFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '위 창' })).not.toBeInTheDocument()
    expect(onOuterClose).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    expect(onOuterClose).toHaveBeenCalledTimes(1)
  })

  it('한글을 조합하는 중에 누른 Esc로는 닫히지 않는다', () => {
    const onClose = vi.fn()
    render(
      <Modal open title="제안서" onClose={onClose}>
        내용
      </Modal>,
    )
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Modal의 Tab', () => {
  it('초점이 창 밖으로 빠져 있으면 Tab으로 창 안으로 돌아온다', async () => {
    render(
      <>
        <button type="button">바탕 버튼</button>
        <Modal open title="제안서" onClose={() => {}}>
          <button type="button">안쪽 버튼</button>
        </Modal>
      </>,
    )
    loseFocus()
    await userEvent.tab()
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
  })
})
