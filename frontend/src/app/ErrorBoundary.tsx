/** 사용 예: <ErrorBoundary resetKey={location.pathname}><Outlet /></ErrorBoundary> — 화면 하나가 깨져도 틀(메뉴)은 남긴다. */
import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { Button } from '../ui/Button'
import { Notice } from '../ui/Notice'

interface Props {
  /** 값이 바뀌면 오류 상태를 풀고 다시 그린다(다른 화면으로 이동했을 때) */
  resetKey?: string
  children: ReactNode
}

interface State {
  error: Error | null
  resetKey: string | undefined
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey }
    return null
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <Notice
        tone="danger"
        title="화면을 표시하지 못했습니다."
        actions={<Button onClick={() => window.location.reload()}>새로 고침</Button>}
      >
        잠시 후 다시 시도해 주세요. 계속되면 담당자에게 알려 주세요.
        <div className="text-sm text-muted">{this.state.error.message}</div>
      </Notice>
    )
  }
}
