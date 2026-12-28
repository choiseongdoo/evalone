/** 사용 예: <Button variant="primary" loading={pending} onClick={save}>저장</Button> / <ButtonLink to="/admin/projects/new" variant="primary">새 사업 등록</ButtonLink> */
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Link } from 'react-router'
import type { To } from 'react-router'
import { cx } from './cx'

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: 화면에서 가장 중요한 동작 하나. danger: 제외·취소처럼 되돌리기 어려운 동작. 기본값 secondary */
  variant?: ButtonVariant
  size?: ButtonSize
  /** 처리 중이면 true. 버튼이 비활성이 되고 돌아가는 표시가 붙는다. */
  loading?: boolean
  /** 가로를 꽉 채운다 */
  block?: boolean
  ref?: Ref<HTMLButtonElement>
}

function buttonClass(variant: ButtonVariant, size: ButtonSize, block: boolean, className?: string): string {
  return cx(
    'ui-button',
    `ui-button--${variant}`,
    size !== 'md' && `ui-button--${size}`,
    block && 'ui-button--block',
    className,
  )
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  block = false,
  type = 'button',
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, block, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="ui-button__spinner" aria-hidden="true" />}
      {children}
    </button>
  )
}

export interface ButtonLinkProps {
  to: To
  variant?: ButtonVariant
  size?: ButtonSize
  block?: boolean
  className?: string
  /** 새 창으로 열 때 '_blank' */
  target?: string
  children: ReactNode
}

/** 버튼 모양의 링크. 화면 이동에 쓴다. */
export function ButtonLink({
  to,
  variant = 'secondary',
  size = 'md',
  block = false,
  className,
  target,
  children,
}: ButtonLinkProps) {
  return (
    <Link
      to={to}
      target={target}
      rel={target === '_blank' ? 'noopener noreferrer' : undefined}
      className={buttonClass(variant, size, block, className)}
    >
      {children}
    </Link>
  )
}
