/** 사용 예: <UiProviders><App /></UiProviders> — useToast, useConfirm을 쓰는 화면을 감싼다. 테스트에서도 이것으로 감싼다. */
import type { ReactNode } from 'react'
import { ConfirmProvider } from './ConfirmDialog'
import { ToastProvider } from './Toast'

export function UiProviders({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <ConfirmProvider>{children}</ConfirmProvider>
    </ToastProvider>
  )
}
