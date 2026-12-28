/** 앱 본체. 라우터 안에 둔다(router.tsx). 테스트에서는 <MemoryRouter><App /></MemoryRouter> */
import type { ReactNode } from 'react'
import { UiProviders } from '../ui/UiProviders'
import { AppRoutes } from './AppRoutes'
import { AuthProvider } from './AuthProvider'

export function App({ children }: { children?: ReactNode }) {
  return (
    <UiProviders>
      <AuthProvider>
        <AppRoutes />
        {children}
      </AuthProvider>
    </UiProviders>
  )
}
