/** 사용 예: useUiScope('eval') — 이 화면이 떠 있는 동안 평가위원용 큰 글씨·큰 버튼 토큰을 쓴다(창과 알림에도 적용된다). */
import { useLayoutEffect } from 'react'

export type UiScope = 'admin' | 'eval'

export function useUiScope(scope: UiScope): void {
  useLayoutEffect(() => {
    const root = document.documentElement
    const previous = root.dataset.scope
    root.dataset.scope = scope
    return () => {
      if (previous === undefined) delete root.dataset.scope
      else root.dataset.scope = previous
    }
  }, [scope])
}
