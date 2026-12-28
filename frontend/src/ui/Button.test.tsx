import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, ButtonLink } from './Button'

afterEach(cleanup)

describe('Button', () => {
  it('기본은 type="button"이라 폼을 제출하지 않고, 누르면 onClick을 부른다', async () => {
    const onClick = vi.fn()
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <Button onClick={onClick}>저장</Button>
      </form>,
    )
    const button = screen.getByRole('button', { name: '저장' })
    expect(button).toHaveAttribute('type', 'button')
    await userEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('variant와 size에 맞는 클래스를 붙인다', () => {
    render(
      <Button variant="danger" size="lg" block>
        제외
      </Button>,
    )
    const button = screen.getByRole('button', { name: '제외' })
    expect(button).toHaveClass('ui-button', 'ui-button--danger', 'ui-button--lg', 'ui-button--block')
  })

  it('loading이면 비활성이 되고 눌러도 onClick을 부르지 않는다', async () => {
    const onClick = vi.fn()
    render(
      <Button loading onClick={onClick}>
        저장
      </Button>,
    )
    const button = screen.getByRole('button', { name: '저장' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('키보드(Enter, Space)로 누를 수 있다', async () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>확인</Button>)
    await userEvent.tab()
    expect(screen.getByRole('button', { name: '확인' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(2)
  })
})

describe('ButtonLink', () => {
  it('버튼 모양의 링크를 그린다', () => {
    render(
      <MemoryRouter>
        <ButtonLink to="/admin/projects/new" variant="primary">
          새 사업 등록
        </ButtonLink>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: '새 사업 등록' })
    expect(link).toHaveAttribute('href', '/admin/projects/new')
    expect(link).toHaveClass('ui-button', 'ui-button--primary')
  })
})
